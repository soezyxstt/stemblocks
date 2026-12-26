//! Installs the programs of the agents and signs in to them, so that nobody needs a terminal.
//! Each program keeps its own sign-in. Nothing of it is read here, only the page to open and the codes a person types.
use super::*;
use std::sync::{Arc, Mutex as Lock};
use tokio::sync::mpsc;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Act {
    Install,
    SignIn,
    SignOut,
}
#[derive(Deserialize)]
pub struct Setup {
    agent: Agent,
    act: Act,
    /// The service that OpenCode should use, and a key for it. Without a key its sign-in page opens
    service: Option<String>,
    key: Option<String>,
}

struct Job {
    agent: Agent,
    stop: CancellationToken,
    process: Arc<Process>,
    input: mpsc::UnboundedSender<String>,
}
static JOBS: Lock<Vec<Job>> = Lock::new(vec![]);
fn end(agent: Option<Agent>) {
    JOBS.lock().unwrap().retain(|j| {
        let ends = agent.is_none_or(|a| a == j.agent);
        if ends {
            j.stop.cancel();
            j.process.kill()
        }
        !ends
    })
}
/// A code from the sign-in page
pub fn enter(agent: Agent, text: String) {
    for j in JOBS.lock().unwrap().iter().filter(|j| j.agent == agent) {
        let _ = j.input.send(text.trim().replace(['\r', '\n'], ""));
    }
}
pub fn cancel(agent: Agent) {
    end(Some(agent))
}
pub(crate) fn cancel_all() {
    end(None)
}

/// What a running job needs: the ways to stop it and to type into it
struct Desk {
    stop: CancellationToken,
    process: Arc<Process>,
    typed: mpsc::UnboundedReceiver<String>,
}
pub async fn setup(q: Setup, on: impl Fn(Value) + Send + Sync) -> Value {
    let (input, typed) = mpsc::unbounded_channel();
    let stop = CancellationToken::new();
    let process = Arc::<Process>::default();
    {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.iter().any(|j| j.agent == q.agent) {
            return json!({"why":"error","message":format!("{} is already being set up.", q.agent.info().1)});
        }
        jobs.push(Job {
            agent: q.agent,
            stop: stop.clone(),
            process: process.clone(),
            input,
        });
    }
    let mut desk = Desk {
        stop: stop.clone(),
        process: process.clone(),
        typed,
    };
    let minutes = if q.act == Act::Install { 20 } else { 10 };
    let work = timeout(Duration::from_secs(minutes * 60), act(&q, &mut desk, &on));
    let result = tokio::select! {
        r = work => r.unwrap_or_else(|_| Err("This took too long. Try again.".into())),
        _ = stop.cancelled() => Ok(()),
    };
    // Whatever is still running belongs to a job that has ended
    process.kill();
    if !stop.is_cancelled() {
        JOBS.lock().unwrap().retain(|j| j.agent != q.agent);
    }
    match result {
        _ if stop.is_cancelled() => json!({"why":"stopped"}),
        Ok(()) => json!({"why":"done"}),
        Err(message) => json!({"why":"error","message":message}),
    }
}
async fn act(q: &Setup, desk: &mut Desk, on: &(dyn Fn(Value) + Send + Sync)) -> Result<()> {
    let name = q.agent.info().1;
    if q.act == Act::Install {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let mut c = installer(q.agent, dir.path()).await;
        c.stdin(Stdio::null());
        let (good, last) = talk(&mut c, desk, &|_| {}).await?;
        return if !good {
            Err(format!("{name} could not be installed. {last}"))
        } else if find(q.agent).await.is_none() {
            Err(format!(
                "{name} was installed, but Studio cannot find it. Restart Studio."
            ))
        } else {
            Ok(())
        };
    }
    let file = find(q.agent)
        .await
        .ok_or_else(|| format!("{name} is not installed."))?;
    if q.agent == Opencode {
        return opencode(q, &file, desk, on).await;
    }
    let args: &[&str] = match (q.agent, q.act) {
        (Claude, Act::SignIn) => &["auth", "login"],
        (Claude, _) => &["auth", "logout"],
        (_, Act::SignIn) => &["login"],
        _ => &["logout"],
    };
    let shown = Lock::new(false);
    let page = |line: &str| {
        let mut shown = shown.lock().unwrap();
        if let Some(url) = link(line)
            && !*shown
            && q.act == Act::SignIn
        {
            *shown = true;
            // These programs open the browser themselves, and hear from the page. Only Claude can also take a code
            on(json!({"t":"page","url":url,"opened":true,"paste":q.agent == Claude}))
        }
    };
    let mut c = command(&file, &work().map_err(|e| e.to_string())?).await;
    c.args(args);
    // What it says can hold a code, so none of it is shown
    let (good, _) = talk(&mut c, desk, &page).await?;
    match (good, q.act) {
        (true, _) => Ok(()),
        (_, Act::SignIn) => Err(format!("The sign-in to {name} did not finish. Try again.")),
        _ => Err(format!("{name} could not sign out. Try again.")),
    }
}

/// The first web address in a line that a program wrote
fn link(line: &str) -> Option<&str> {
    let from = line.find("https://")?;
    let rest = &line[from..];
    let to = rest
        .find(|c: char| c.is_whitespace() || c.is_control() || "\"'<>".contains(c))
        .unwrap_or(rest.len());
    Some(rest[..to].trim_end_matches(['.', ',', ')']))
}
/// A line that can stand in a message: without colours, addresses and codes
fn plain(line: &str) -> String {
    let mut out = String::new();
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
        } else if !c.is_control() {
            out.push(c)
        }
    }
    let words: Vec<_> = out
        .split_whitespace()
        .filter(|w| !w.contains("://") && w.len() < 40)
        .collect();
    words.join(" ").chars().take(240).collect()
}
/// Runs a program to its end. True when it went well, and the last thing it said
async fn talk(
    c: &mut Command,
    desk: &mut Desk,
    line: &(dyn Fn(&str) + Send + Sync),
) -> Result<(bool, String)> {
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let _tree = hold(&child, desk);
    let mut input = child.stdin.take();
    let (tx, mut said) = mpsc::unbounded_channel();
    fn read(
        from: impl tokio::io::AsyncRead + Unpin + Send + 'static,
        tx: mpsc::UnboundedSender<String>,
    ) {
        let mut lines = BufReader::new(from).lines();
        tokio::spawn(async move {
            while let Ok(Some(s)) = lines.next_line().await {
                let _ = tx.send(s);
            }
        });
    }
    read(child.stdout.take().unwrap(), tx.clone());
    read(child.stderr.take().unwrap(), tx);
    let mut last = String::new();
    let mut hear = |s: String| {
        line(&s);
        let s = plain(&s);
        if !s.is_empty() {
            last = s
        }
    };
    let status = loop {
        tokio::select! {
            Some(s) = said.recv() => hear(s),
            Some(s) = desk.typed.recv() => if let Some(input) = &mut input {
                input.write_all(format!("{s}\n").as_bytes()).await.map_err(|e| e.to_string())?
            },
            status = child.wait() => break status.map_err(|e| e.to_string())?,
        }
    };
    // What it said just before it ended. A program it left behind can keep the pipe open
    while let Ok(Some(s)) = timeout(Duration::from_millis(200), said.recv()).await {
        hear(s)
    }
    Ok((status.success(), last))
}
fn hold(child: &tokio::process::Child, desk: &Desk) -> Tree {
    let pid = child.id().unwrap_or_default();
    *desk.process.0.lock().unwrap() = Some(pid);
    // The job may have been stopped while the program began
    if desk.stop.is_cancelled() {
        desk.process.kill()
    }
    Tree(pid, Some(desk.process.clone()))
}

/// The installer of each maker, as their own pages give it. It is loaded whole before it runs
async fn installer(a: Agent, dir: &Path) -> Command {
    if cfg!(windows) {
        let script = match a {
            Claude => "irm https://claude.ai/install.ps1 | iex",
            Codex => {
                "$env:CODEX_NON_INTERACTIVE='1'; irm https://chatgpt.com/codex/install.ps1 | iex"
            }
            Antigravity => "irm https://antigravity.google/cli/install.ps1 | iex",
            // There is no installer for Windows, only the program itself
            Opencode => {
                r#"$release = irm https://api.github.com/repos/anomalyco/opencode/releases/latest
$kind = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64-baseline' }
$asset = $release.assets | where name -eq "opencode-windows-$kind.zip"
if (!$asset) { throw 'There is no OpenCode for this computer.' }
iwr $asset.browser_download_url -OutFile opencode.zip -UseBasicParsing
if ("sha256:$((Get-FileHash opencode.zip -Algorithm SHA256).Hash)" -ne $asset.digest) { throw 'The download was damaged. Try again.' }
$to = Join-Path $env:USERPROFILE '.opencode\bin'
New-Item -ItemType Directory -Force $to | Out-Null
Expand-Archive opencode.zip $to -Force"#
            }
        };
        let mut c = command(Path::new("powershell.exe"), dir).await;
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
        ])
        .arg(format!(
            "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; \
             [Net.ServicePointManager]::SecurityProtocol='Tls12'\n{script}"
        ));
        return c;
    }
    let (shell, from) = match a {
        Claude => ("bash", "https://claude.ai/install.sh"),
        Codex => ("sh", "https://chatgpt.com/codex/install.sh"),
        Antigravity => ("bash", "https://antigravity.google/cli/install.sh"),
        Opencode => ("bash", "https://opencode.ai/install"),
    };
    let mut c = command(Path::new("/bin/sh"), dir).await;
    c.env("CODEX_NON_INTERACTIVE", "1").args([
        "-c",
        "curl -fsSL \"$1\" -o install.sh && exec \"$0\" install.sh",
        shell,
        from,
    ]);
    c
}

// ---------------------------------------------------------------- OpenCode

/// OpenCode asks for its sign-in only in a real terminal. Its own server, which its app uses, has the same questions
struct Server {
    url: String,
    password: String,
    http: reqwest::Client,
    _tree: Tree,
    _child: tokio::process::Child,
}
impl Server {
    async fn start(file: &Path, desk: &Desk) -> Result<Self> {
        let password = uuid::Uuid::new_v4().simple().to_string();
        let mut c = command(file, &work().map_err(|e| e.to_string())?).await;
        c.args(["serve", "--hostname", "127.0.0.1", "--port", "0"])
            .env("OPENCODE_SERVER_PASSWORD", &password)
            .env("OPENCODE_SERVER_USERNAME", "opencode")
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        let mut child = c.spawn().map_err(|e| e.to_string())?;
        let tree = hold(&child, desk);
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let url = timeout(Duration::from_secs(20), async {
            while let Ok(Some(line)) = lines.next_line().await {
                // Only the port is taken, so a key can never go to another address
                if let Some((_, rest)) = line.split_once("http://127.0.0.1:") {
                    let end = rest.find(|c: char| !c.is_ascii_digit());
                    let port: u16 = rest[..end.unwrap_or(rest.len())].parse().ok()?;
                    return Some(format!("http://127.0.0.1:{port}"));
                }
            }
            None
        })
        .await
        .ok()
        .flatten()
        .ok_or("OpenCode did not start. Update it, then try again.")?;
        // Its pipe must stay open and empty
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
        Ok(Self {
            url,
            password,
            http: reqwest::Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(20))
                .build()
                .map_err(|e| e.to_string())?,
            _tree: tree,
            _child: child,
        })
    }
    async fn call(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value> {
        let mut q = self
            .http
            .request(method, format!("{}/api/{path}", self.url))
            .basic_auth("opencode", Some(&self.password));
        if let Some(body) = body {
            q = q.json(&body)
        }
        let answer = q
            .send()
            .await
            .map_err(|_| "OpenCode stopped answering. Try again.")?;
        let good = answer.status().is_success();
        let v: Value = answer.json().await.unwrap_or_default();
        if good {
            Ok(v["data"].clone())
        } else {
            Err("OpenCode did not accept this. Check the key, or update OpenCode.".into())
        }
    }
    /// The list grows for a moment after the server has started, so it is whole when it stays the same
    async fn integrations(&self) -> Result<Vec<Value>> {
        let mut before = vec![];
        for _ in 0..30 {
            match self.call(reqwest::Method::GET, "integration", None).await? {
                Value::Array(all) if !all.is_empty() && all == before => return Ok(all),
                Value::Array(all) => before = all,
                _ => {}
            }
            tokio::time::sleep(Duration::from_millis(600)).await
        }
        Err("OpenCode did not list its services. Check your connection, or update OpenCode.".into())
    }
}
/// The sign-in page of a service: its way, and the answers it wants. None when a person would have to answer
fn way(service: &Value) -> Option<(&Value, Value)> {
    service["methods"].as_array()?.iter().find_map(|m| {
        if m["type"] != "oauth" {
            return None;
        }
        let mut answers = json!({});
        for field in m["form"].as_array().into_iter().flatten() {
            let first = [&field["default"], &field["options"][0]["value"]]
                .into_iter()
                .find(|v| !v.is_null());
            match first {
                // A question that only comes after another answer than the first
                _ if !field["when"].is_null() => {}
                Some(v) => answers[field["key"].as_str()?] = v.clone(),
                None if field["required"] == true => return None,
                None => {}
            }
        }
        Some((&m["id"], answers))
    })
}
fn takes_key(service: &Value) -> bool {
    service["methods"]
        .as_array()
        .is_some_and(|all| all.iter().any(|m| m["type"] == "key"))
}
/// The services that OpenCode can use, the known ones first
pub async fn services() -> Result<Vec<Value>> {
    let file = find(Opencode).await.ok_or("OpenCode is not installed.")?;
    let desk = Desk {
        stop: CancellationToken::new(),
        process: Arc::default(),
        typed: mpsc::unbounded_channel().1,
    };
    let server = Server::start(&file, &desk).await?;
    let mut all: Vec<_> = server
        .integrations()
        .await?
        .iter()
        .map(|s| {
            json!({
                "id":s["id"],"name":s["name"],"key":takes_key(s),"page":way(s).is_some(),
                "connected":s["connections"].as_array().is_some_and(|all| all.iter().any(|c| c["type"] != "env")),
            })
        })
        .filter(|s| s["key"] == true || s["page"] == true)
        .collect();
    const KNOWN: [&str; 7] = [
        "opencode",
        "openai",
        "github-copilot",
        "anthropic",
        "google",
        "xai",
        "openrouter",
    ];
    all.sort_by_cached_key(|s| {
        let id = s["id"].as_str().unwrap_or_default();
        let place = KNOWN.iter().position(|k| *k == id).unwrap_or(KNOWN.len());
        (place, s["name"].as_str().unwrap_or_default().to_lowercase())
    });
    Ok(all)
}
async fn opencode(
    q: &Setup,
    file: &Path,
    desk: &mut Desk,
    on: &(dyn Fn(Value) + Send + Sync),
) -> Result<()> {
    use reqwest::Method;
    let id = q.service.as_deref().unwrap_or("opencode");
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    {
        return Err("Choose a service from the list.".into());
    }
    let server = Server::start(file, desk).await?;
    if q.act == Act::SignOut {
        let all = server.call(Method::GET, "credential", None).await?;
        for c in all.as_array().into_iter().flatten() {
            if c["integrationID"] == id
                && let Some(c) = c["id"].as_str()
            {
                server
                    .call(Method::DELETE, &format!("credential/{c}"), None)
                    .await?;
            }
        }
        return Ok(());
    }
    let all = server.integrations().await?;
    let service = all
        .iter()
        .find(|s| s["id"] == id)
        .ok_or("OpenCode does not know this service. Update OpenCode.")?;
    let at = format!("integration/{id}/connect");
    if let Some(key) = &q.key {
        let body = Some(json!({"key":key.trim()}));
        return server
            .call(Method::POST, &format!("{at}/key"), body)
            .await
            .map(|_| ());
    }
    let (method, answer) = way(service).ok_or("This service needs a key.")?;
    let body = Some(json!({"methodID":method,"answer":answer}));
    let attempt = server
        .call(Method::POST, &format!("{at}/oauth"), body)
        .await?;
    let code = attempt["mode"] == "code";
    on(json!({
        "t":"page","url":attempt["url"],"opened":false,
        "paste":code || attempt["paste"] == true,"say":attempt["instructions"],
    }));
    let at = format!("{at}/oauth/{}", attempt["attemptID"].as_str().unwrap_or(""));
    loop {
        tokio::select! {
            Some(code) = desk.typed.recv() => {
                let body = Some(json!({"code":code}));
                server.call(Method::POST, &format!("{at}/complete"), body).await?;
            }
            _ = tokio::time::sleep(Duration::from_millis(1500)) => {}
        }
        let state = server.call(Method::GET, &at, None).await?;
        match state["status"].as_str() {
            Some("pending") => {}
            Some("complete") => return Ok(()),
            Some("expired") => return Err("The sign-in page has expired. Try again.".into()),
            _ => {
                let why = plain(state["message"].as_str().unwrap_or(""));
                return Err(format!("The sign-in did not finish. {why}"));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_the_page_and_hides_codes() {
        assert_eq!(
            link("visit: \u{1b}[34mhttps://a.example/x?y=1\u{1b}[0m now"),
            Some("https://a.example/x?y=1")
        );
        assert_eq!(link("Listening on http://localhost:1455."), None);
        let secret = "x".repeat(60);
        assert_eq!(
            plain(&format!(
                "\u{1b}[31mFailed\u{1b}[0m at https://a.example {secret} here"
            )),
            "Failed at here"
        );
    }
    #[test]
    fn answers_the_questions_of_a_service() {
        let s = json!({"methods":[{"type":"key"},{"type":"oauth","id":"device","form":[
            {"key":"kind","required":true,"options":[{"value":"one"},{"value":"two"}]},
            {"key":"url","required":true,"when":[{"key":"kind"}]},
            {"key":"server","default":"https://a.example"}]}]});
        let (id, answers) = way(&s).unwrap();
        assert_eq!(id, "device");
        assert_eq!(answers, json!({"kind":"one","server":"https://a.example"}));
        assert!(takes_key(&s));
        let s =
            json!({"methods":[{"type":"oauth","id":"x","form":[{"key":"team","required":true}]}]});
        assert!(way(&s).is_none());
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn talks_to_a_program_and_stops_it() {
        let (tx, typed) = mpsc::unbounded_channel();
        let mut desk = Desk {
            stop: CancellationToken::new(),
            process: Arc::default(),
            typed,
        };
        let sh = async |script: &str| {
            let mut c = command(Path::new("/bin/sh"), Path::new("/")).await;
            c.args(["-c", script]);
            c
        };
        let seen = Lock::new(vec![]);
        let line = |s: &str| seen.lock().unwrap().extend(link(s).map(String::from));
        tx.send("papaya".into()).unwrap();
        let mut c =
            sh("echo go to https://a.example/in; read code; echo got $code >&2; exit 3").await;
        let (good, last) = talk(&mut c, &mut desk, &line).await.unwrap();
        assert!(!good);
        assert_eq!(last, "got papaya");
        assert_eq!(*seen.lock().unwrap(), ["https://a.example/in"]);
        let mut c = sh("sleep 60").await;
        let process = desk.process.clone();
        let (r, _) = tokio::join!(
            timeout(Duration::from_secs(5), talk(&mut c, &mut desk, &|_| {})),
            async {
                tokio::time::sleep(Duration::from_millis(200)).await;
                process.kill()
            }
        );
        assert!(!r.unwrap().unwrap().0);
    }
}
