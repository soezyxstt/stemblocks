mod antigravity;
mod claude;
mod codex;
pub mod connect;
mod opencode;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    env,
    ffi::OsString,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    sync::{Mutex, OnceCell},
    time::timeout,
};
use tokio_util::sync::CancellationToken;

#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
    Opencode,
}
use Agent::*;
impl Agent {
    fn info(self) -> (&'static str, &'static str, &'static str, &'static str) {
        match self {
            Claude => (
                "claude",
                "Claude Code",
                "claude",
                "https://code.claude.com/docs/en/setup",
            ),
            Codex => (
                "codex",
                "Codex",
                "codex",
                "https://developers.openai.com/codex/cli/",
            ),
            Antigravity => (
                "antigravity",
                "Antigravity",
                "agy",
                "https://antigravity.google/docs/cli/",
            ),
            Opencode => (
                "opencode",
                "OpenCode",
                "opencode",
                "https://opencode.ai/docs/",
            ),
        }
    }
}
#[derive(Deserialize)]
pub struct Ask {
    pub run: String,
    agent: Agent,
    model: Option<String>,
    session: Option<String>,
    system: String,
    prompt: String,
    #[serde(default)]
    images: Vec<Picture>,
}
#[derive(Deserialize)]
struct Picture {
    mime: String,
    base64: String,
}

static PATH: OnceCell<OsString> = OnceCell::const_new();
async fn path() -> &'static OsString {
    PATH.get_or_init(|| async {
        let mut paths: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
            .filter(|p| p.is_absolute())
            .collect();
        if let Some(home) = dirs::home_dir() {
            for p in [
                ".local/bin",
                ".opencode/bin",
                ".npm-global/bin",
                ".volta/bin",
                ".bun/bin",
                "AppData/Roaming/npm",
                "AppData/Local/agy/bin",
                "AppData/Local/Programs/OpenAI/Codex/bin",
            ] {
                paths.push(home.join(p))
            }
            if let Ok(versions) = home.join(".nvm/versions/node").read_dir() {
                for dir in versions.flatten() {
                    paths.push(dir.path().join("bin"))
                }
            }
        }
        #[cfg(unix)]
        {
            paths.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
            if let Ok(Ok(out)) = timeout(
                Duration::from_secs(3),
                Command::new(env::var_os("SHELL").unwrap_or("/bin/sh".into()))
                    .args(["-lc", "printf '%s' \"$PATH\""])
                    .kill_on_drop(true)
                    .output(),
            )
            .await
            {
                paths.extend(
                    env::split_paths(&OsString::from(
                        String::from_utf8_lossy(&out.stdout).into_owned(),
                    ))
                    .filter(|p| p.is_absolute()),
                )
            }
        }
        env::join_paths(paths).unwrap_or_default()
    })
    .await
}
async fn find(a: Agent) -> Option<PathBuf> {
    for dir in env::split_paths(path().await) {
        for ext in if cfg!(windows) {
            &[".exe", ".cmd"][..]
        } else {
            &[""][..]
        } {
            let file = dir.join(format!("{}{ext}", a.info().2));
            if file.is_file() {
                return Some(file);
            }
        }
    }
    None
}
async fn command(file: &Path, dir: &Path) -> Command {
    let mut c = Command::new(file);
    c.current_dir(dir)
        .env("PATH", path().await)
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for key in [
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "OPENCODE_API_KEY",
        "CLAUDECODE",
    ] {
        c.env_remove(key);
    }
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    #[cfg(unix)]
    c.process_group(0);
    c
}
static CACHE: Mutex<Option<Vec<Value>>> = Mutex::const_new(None);
pub async fn list(again: bool) -> Vec<Value> {
    let mut cache = CACHE.lock().await;
    if !again && let Some(v) = cache.as_ref() {
        return v.clone();
    }
    let mut result = vec![];
    let Ok(dir) = tempfile::tempdir() else {
        return result;
    };
    for a in [Claude, Codex, Antigravity, Opencode] {
        let (id, name, _, install) = a.info();
        let file = find(a).await;
        let mut row = json!({"id":id,"name":name,"found":file.is_some(),"signedIn":"unknown","install":install,"models":[]});
        if let Some(f) = file {
            let output = |args: &'static [&'static str]| {
                let p = dir.path();
                let f = &f;
                async move {
                    timeout(
                        Duration::from_secs(6),
                        command(f, p).await.args(args).output(),
                    )
                    .await
                    .ok()?
                    .ok()
                }
            };
            if let Some(out) = output(&["--version"]).await {
                // Only the number: "codex-cli 0.179.0" and "2.1.358 (Claude Code)" say the name again
                row["version"] = json!(
                    String::from_utf8_lossy(&out.stdout)
                        .split_whitespace()
                        .map(|s| s.trim_start_matches('v'))
                        .find(|s| s.starts_with(|c: char| c.is_ascii_digit()))
                        .unwrap_or("")
                )
            }
            if a == Claude
                && let Some(out) = output(&["auth", "status"]).await
                && let Ok(v) = serde_json::from_slice::<Value>(&out.stdout)
            {
                row["signedIn"] = json!(if v["loggedIn"] == true { "yes" } else { "no" });
                // The program has no list. These short names always mean the newest one of each
                row["models"] = json!([{"id":"opus","name":"Opus"},{"id":"sonnet","name":"Sonnet"},{"id":"haiku","name":"Haiku"}])
            }
            if a == Codex
                && let Ok(Ok((signed, models))) = timeout(
                    Duration::from_secs(8),
                    codex::discover(command(&f, dir.path()).await),
                )
                .await
            {
                row["signedIn"] = signed;
                row["models"] = models
            }
            if a == Antigravity
                && let Some(out) = output(&["login", "--status"]).await
            {
                // An older version does not know the question and answers with its help
                let said = String::from_utf8_lossy(&out.stderr);
                if out.status.success() {
                    row["signedIn"] = json!("yes")
                } else if said.contains("not signed in") {
                    row["signedIn"] = json!("no")
                }
            }
            if a == Opencode
                && let Some(out) = output(&["models", "--standalone"]).await
            {
                row["models"] = Value::Array(
                    String::from_utf8_lossy(&out.stdout)
                        .lines()
                        .filter(|s| s.contains('/') && !s.contains(' '))
                        .map(|s| json!({"id":s,"name":s}))
                        .collect(),
                );
                // Some of its AI models need no account, so it is ready when it has any
                let any = row["models"].as_array().is_some_and(|m| !m.is_empty());
                row["signedIn"] = json!(if any { "yes" } else { "no" })
            }
        }
        result.push(row)
    }
    *cache = Some(result.clone());
    result
}
#[derive(Default)]
pub(super) struct Process(std::sync::Mutex<Option<u32>>);
impl Process {
    pub(super) fn kill(&self) {
        if let Some(pid) = self.0.lock().unwrap().take() {
            kill_tree(pid)
        }
    }
}
struct Tree(u32, Option<std::sync::Arc<Process>>);
impl Drop for Tree {
    fn drop(&mut self) {
        if let Some(process) = &self.1 {
            process.kill()
        } else {
            kill_tree(self.0)
        }
    }
}
fn kill_tree(pid: u32) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(pid as i32), libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .creation_flags(0x08000000)
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .output();
    }
}
type Result<T> = std::result::Result<T, String>;
struct Pipe {
    input: tokio::process::ChildStdin,
    lines: tokio::io::Lines<BufReader<tokio::process::ChildStdout>>,
    tree: Tree,
    _child: tokio::process::Child,
    stderr: tokio::task::JoinHandle<String>,
}
impl Pipe {
    fn start(c: &mut Command) -> Result<Self> {
        let mut child = c.spawn().map_err(|e| e.to_string())?;
        let mut errors = BufReader::new(child.stderr.take().unwrap()).lines();
        let stderr = tokio::spawn(async move {
            let mut last = String::new();
            while let Ok(Some(line)) = errors.next_line().await {
                if !line.trim().is_empty() {
                    last = line
                }
            }
            last
        });
        Ok(Self {
            input: child.stdin.take().unwrap(),
            lines: BufReader::new(child.stdout.take().unwrap()).lines(),
            tree: Tree(child.id().unwrap(), None),
            _child: child,
            stderr,
        })
    }
    async fn send(&mut self, v: Value) -> Result<()> {
        self.input
            .write_all(format!("{v}\n").as_bytes())
            .await
            .map_err(|e| e.to_string())
    }
    async fn next(&mut self) -> Result<Value> {
        while let Some(line) = self.lines.next_line().await.map_err(|e| e.to_string())? {
            if let Ok(v) = serde_json::from_str(&line) {
                return Ok(v);
            }
        }
        Err(timeout(Duration::from_millis(300), &mut self.stderr)
            .await
            .ok()
            .and_then(|r| r.ok())
            .filter(|s| !s.is_empty())
            .unwrap_or("The agent closed before it answered.".into()))
    }
    async fn rpc(&mut self, id: u32, method: &str, params: Value) -> Result<Value> {
        self.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))
            .await?;
        loop {
            let v = self.next().await?;
            if v["method"].is_string() {
                self.permission(&v).await?;
                continue;
            }
            if v["id"] == id {
                return response(v);
            }
        }
    }
    async fn permission(&mut self, v: &Value) -> Result<()> {
        if v["id"].is_null() {
            return Ok(());
        }
        let id = &v["id"];
        let params = &v["params"];
        let result = match v["method"].as_str().unwrap_or("") {
            "session/request_permission" => {
                let studio = params["toolCall"]["_meta"]["mcp"]["serverName"] == "stemblocks";
                let kind = if studio { "allow_once" } else { "reject_once" };
                let selected = params["options"]
                    .as_array()
                    .and_then(|options| options.iter().find(|o| o["kind"] == kind));
                match selected {
                    Some(o) => json!({"outcome":{"outcome":"selected","optionId":o["optionId"]}}),
                    None => json!({"outcome":{"outcome":"cancelled"}}),
                }
            }
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
                json!({"decision":"decline"})
            }
            "mcpServer/elicitation/request" => {
                let action = if params["serverName"] == "stemblocks" {
                    "accept"
                } else {
                    "decline"
                };
                json!({"action":action,"content":null,"_meta":null})
            }
            _ => {
                let error = json!({"code":-32601,"message":"Unavailable in Studio"});
                return self
                    .send(json!({"jsonrpc":"2.0","id":id,"error":error}))
                    .await;
            }
        };
        self.send(json!({"jsonrpc":"2.0","id":id,"result":result}))
            .await
    }
}
fn response(v: Value) -> Result<Value> {
    if v["error"].is_null() {
        Ok(v["result"].clone())
    } else {
        Err(v["error"]["message"]
            .as_str()
            .unwrap_or("The agent refused the request.")
            .into())
    }
}
struct Events<'a> {
    on: &'a (dyn Fn(Value) + Sync),
    wrote: bool,
    paragraph: bool,
    partial: bool,
}
impl Events<'_> {
    fn text(&mut self, v: &Value) {
        if let Some(s) = v.as_str().filter(|s| !s.is_empty()) {
            let prefix = if self.wrote && self.paragraph {
                "\n\n"
            } else {
                ""
            };
            (self.on)(json!({"t":"text","s":format!("{prefix}{s}")}));
            self.wrote = true;
            self.paragraph = false;
            self.partial = true;
        }
    }
    fn end(&mut self) {
        self.paragraph = true;
        self.partial = false
    }
    fn session(&self, id: &Value) {
        if id.is_string() {
            (self.on)(json!({"t":"session","id":id}))
        }
    }
    fn usage(&self, input: u64, cached: u64, out: u64) {
        (self.on)(json!({"t":"usage","in":input,"cached":cached,"out":out}))
    }
}
fn n(v: &Value) -> u64 {
    v.as_u64().unwrap_or_default()
}
/// Agents keep a conversation with the folder it began in, so all runs share one. Nothing is ever written there.
fn work() -> std::io::Result<PathBuf> {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(env::temp_dir)
        .join("com.stemblocks.studio/agents");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}
pub(super) async fn run(
    q: Ask,
    url: &str,
    token: &str,
    stop: &CancellationToken,
    process: std::sync::Arc<Process>,
    on: impl Fn(Value) + Sync,
) -> Result<()> {
    let name = q.agent.info().1;
    for option in [&q.model, &q.session].into_iter().flatten() {
        if option.starts_with('-') || option.chars().any(char::is_control) {
            return Err("Choose a valid model or session.".into());
        }
    }
    let f = find(q.agent)
        .await
        .ok_or_else(|| format!("{name} is not installed. Install it in Settings."))?;
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let work = work().map_err(|e| e.to_string())?;
    let mut c = command(&f, &work).await;
    let mut events = Events {
        on: &on,
        wrote: false,
        paragraph: false,
        partial: false,
    };
    if stop.is_cancelled() {
        return Ok(());
    }
    let task = async {
        let mut pipe = match q.agent {
            Claude => claude::start(&mut c, &q, dir.path(), url, token)?,
            Codex => codex::start(&mut c, url, token)?,
            Opencode => opencode::start(&mut c, dir.path(), url, token, &q.model)?,
            Antigravity => antigravity::start(&mut c)?,
        };
        *process.0.lock().unwrap() = Some(pipe.tree.0);
        pipe.tree.1 = Some(process);
        if stop.is_cancelled() {
            return Ok(());
        }
        match q.agent {
            Claude => claude::chat(&mut pipe, &q, &mut events, stop).await,
            Codex => codex::chat(&mut pipe, &q, &mut events, stop).await,
            _ => acp(&mut pipe, &q, &work, url, token, &mut events, stop).await,
        }
    };
    tokio::pin!(task);
    let r = tokio::select! {r=&mut task=>r,_=stop.cancelled()=>{let _=timeout(Duration::from_millis(400),task).await;return Ok(())}};
    r.map_err(|s| {
        let lower = s.to_lowercase();
        if [
            "unauth",
            "login",
            "log in",
            "sign in",
            "not logged",
            "auth required",
            "authentication",
            "api key",
            "401",
        ]
        .iter()
        .any(|k| lower.contains(k))
        {
            format!("{name} is not signed in. Sign in under Settings, then try again.")
        } else if ["quota", "usage limit", "usagelimit", "rate limit", "429"]
            .iter()
            .any(|k| lower.contains(k))
        {
            format!("{name} has reached its usage limit. Try again later.")
        } else if s.contains(token)
            || s.contains(&q.prompt)
            || (!q.system.is_empty() && s.contains(&q.system))
        {
            format!("{name} could not answer. Check it in Settings.")
        } else {
            s.chars().take(300).collect()
        }
    })
}
async fn acp(
    p: &mut Pipe,
    q: &Ask,
    dir: &Path,
    url: &str,
    token: &str,
    e: &mut Events<'_>,
    stop: &CancellationToken,
) -> Result<()> {
    let hello = json!({
        "protocolVersion":1,
        "clientCapabilities":{},
        "clientInfo":{"name":"stemblocks","version":"1"}
    });
    let init = p.rpc(1, "initialize", hello).await?;
    let mut params = json!({"cwd":dir,"mcpServers":[]});
    if q.agent == Antigravity {
        if init["agentCapabilities"]["mcpCapabilities"]["http"] != true {
            return Err("This version of Antigravity is too old. Update it in Settings.".into());
        }
        params["mcpServers"] = json!([{"type":"http","name":"stemblocks","url":url,"headers":[{"name":"Authorization","value":format!("Bearer {token}")}]}]);
        params["_meta"] = json!({"antigravity":{"eagerMcpServers":["stemblocks"]}});
    }
    let method = if let Some(id) = &q.session {
        params["sessionId"] = json!(id);
        "session/load"
    } else {
        "session/new"
    };
    let session = p.rpc(2, method, params).await?;
    let id = q
        .session
        .clone()
        .map(Value::String)
        .unwrap_or_else(|| session["sessionId"].clone());
    e.session(&id);
    if let Some(model) = &q.model {
        let options = session["configOptions"].as_array();
        if let Some(option) = options.and_then(|rows| rows.iter().find(|row| row["id"] == "model"))
        {
            if option["currentValue"] != *model {
                let setting = json!({"sessionId":id,"configId":"model","value":model});
                p.rpc(3, "session/set_config_option", setting).await?;
            }
        } else {
            p.rpc(
                3,
                "session/set_model",
                json!({"sessionId":id,"modelId":model}),
            )
            .await?;
        }
    }
    let mut prompt = vec![json!({"type":"text","text":format!("{}\n\n{}",q.system,q.prompt)})];
    if !q.images.is_empty() {
        if init["agentCapabilities"]["promptCapabilities"]["image"] != true {
            return Err(
                "This assistant cannot see pictures here. Remove them, or choose another one."
                    .into(),
            );
        }
        prompt.extend(
            q.images
                .iter()
                .map(|i| json!({"type":"image","mimeType":i.mime,"data":i.base64})),
        )
    }
    p.send(json!({
        "jsonrpc":"2.0","id":4,"method":"session/prompt",
        "params":{"sessionId":id,"prompt":prompt}
    }))
    .await?;
    loop {
        let v = tokio::select! {v=p.next()=>v?,_=stop.cancelled()=>return p.send(json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":id}})).await};
        if v["method"] == "session/update" {
            acp_update(&v["params"]["update"], e)
        } else if v["method"].is_string() {
            p.permission(&v).await?
        } else if v["id"] == 4 {
            let result = response(v)?;
            let u = &result["usage"];
            if u.is_object() {
                e.usage(
                    n(&u["inputTokens"]),
                    n(&u["cachedReadTokens"]),
                    n(&u["outputTokens"]),
                )
            }
            return Ok(());
        }
    }
}
fn acp_update(u: &Value, e: &mut Events<'_>) {
    match u["sessionUpdate"].as_str() {
        Some("agent_message_chunk") => e.text(&u["content"]["text"]),
        Some("tool_call") => e.end(),
        _ => {}
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn streams() {
        let output = std::sync::Mutex::new(String::new());
        let on = |v: Value| output.lock().unwrap().push_str(v["s"].as_str().unwrap());
        let mut e = Events {
            on: &on,
            wrote: false,
            partial: false,
            paragraph: false,
        };
        claude::parse(
            &json!({"type":"stream_event","event":{"delta":{"type":"text_delta","text":"one"}}}),
            &mut e,
        )
        .unwrap();
        claude::parse(
            &json!({"type":"assistant","message":{"content":[{"text":"one"}]}}),
            &mut e,
        )
        .unwrap();
        codex::parse(
            &json!({"method":"item/agentMessage/delta","params":{"delta":"two"}}),
            &mut e,
        )
        .unwrap();
        codex::parse(&json!({"method":"item/completed","params":{"item":{"type":"agentMessage","text":"two"}}}),&mut e).unwrap();
        acp_update(
            &json!({"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"three"}}),
            &mut e,
        );
        assert_eq!(*output.lock().unwrap(), "one\n\ntwo\n\nthree");
    }
}
