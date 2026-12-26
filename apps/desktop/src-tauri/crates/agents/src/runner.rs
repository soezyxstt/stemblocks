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
/// How long an AI model thinks. In the order from short to long.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Effort {
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}
impl Effort {
    const ALL: [Self; 5] = [Self::Low, Self::Medium, Self::High, Self::Xhigh, Self::Max];
    fn id(self) -> &'static str {
        ["low", "medium", "high", "xhigh", "max"][self as usize]
    }
    /// The nearest level that a program offers, the lower one of two.
    fn nearest(self, offered: &[&str]) -> Option<&'static str> {
        Self::ALL
            .into_iter()
            .filter(|e| offered.contains(&e.id()))
            .min_by_key(|e| (*e as i32 - self as i32).abs())
            .map(Self::id)
    }
}
#[derive(Deserialize)]
pub struct Ask {
    pub run: String,
    agent: Agent,
    model: Option<String>,
    session: Option<String>,
    effort: Option<Effort>,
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
    let Ok(dir) = tempfile::tempdir() else {
        return vec![];
    };
    let dir = dir.path();
    // At the same time: a program can need many seconds for its first start
    let (a, b, c, d) = tokio::join!(
        look(Claude, dir),
        look(Codex, dir),
        look(Antigravity, dir),
        look(Opencode, dir)
    );
    let result = vec![a, b, c, d];
    *cache = Some(result.clone());
    result
}
/// How long a program gets to say what it has. A virus scanner can hold up its first start
const PATIENCE: Duration = Duration::from_secs(25);
async fn look(a: Agent, dir: &Path) -> Value {
    let (id, name, _, install) = a.info();
    let file = find(a).await;
    let mut row = json!({"id":id,"name":name,"found":file.is_some(),"signedIn":"unknown","install":install,"models":[]});
    let Some(f) = file else {
        return row;
    };
    let output = |args: &'static [&'static str]| {
        let f = &f;
        async move {
            timeout(PATIENCE, command(f, dir).await.args(args).output())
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
    // What is known without the list of AI models. That list can fail alone
    match a {
        Claude => {
            if let Some(out) = output(&["auth", "status"]).await
                && let Ok(v) = serde_json::from_slice::<Value>(&out.stdout)
            {
                row["signedIn"] = json!(if v["loggedIn"] == true { "yes" } else { "no" });
                row["account"] = v["email"].clone()
            }
        }
        Codex => {
            if let Some(out) = output(&["login", "status"]).await {
                let said = [out.stdout, out.stderr].concat();
                let said = String::from_utf8_lossy(&said).to_lowercase();
                if said.contains("not logged in") {
                    row["signedIn"] = json!("no")
                } else if out.status.success() && said.contains("logged in") {
                    row["signedIn"] = json!("yes")
                }
            }
        }
        Antigravity => {
            if let Some(out) = output(&["login", "--status"]).await {
                // An older version does not know the question and answers with its help
                let said = String::from_utf8_lossy(&out.stderr);
                if out.status.success() {
                    row["signedIn"] = json!("yes")
                } else if said.contains("not signed in") {
                    row["signedIn"] = json!("no")
                }
            }
        }
        Opencode => {}
    }
    if row["signedIn"] == "no" {
        return row;
    }
    let ask = async {
        let c = command(&f, dir).await;
        match a {
            Claude => claude::discover(c).await,
            Codex => codex::discover(c, &mut row).await,
            Antigravity => antigravity::discover(c, dir).await,
            Opencode => {
                let out = output(&["models", "--standalone"])
                    .await
                    .ok_or("It did not answer in time.")?;
                Ok(String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .filter(|s| s.contains('/') && !s.contains(' '))
                    .map(|s| json!({"id":s,"name":s}))
                    .collect())
            }
        }
    };
    let models = timeout(PATIENCE, ask)
        .await
        .unwrap_or_else(|_| Err("It did not answer in time.".into()));
    match models {
        Ok(models) => row["models"] = Value::Array(models),
        Err(why) => row["problem"] = json!(why.chars().take(200).collect::<String>()),
    }
    // An older Antigravity cannot say who is signed in, but it opens a conversation only for them
    if a == Antigravity && row["signedIn"] == "unknown" {
        let refused = row["problem"].as_str().map(str::to_lowercase);
        match refused {
            None => row["signedIn"] = json!("yes"),
            Some(why) if why.contains("auth") || why.contains("sign") => {
                row["signedIn"] = json!("no");
                row["problem"] = Value::Null
            }
            _ => {}
        }
    }
    let any = row["models"].as_array().is_some_and(|m| !m.is_empty());
    match a {
        // These short names always mean the newest one of each
        Claude if !any => {
            row["models"] = json!([{"id":"opus","name":"Opus"},{"id":"sonnet","name":"Sonnet"},{"id":"haiku","name":"Haiku"}])
        }
        // Some of its AI models need no account, so it is ready when it has any
        Opencode => row["signedIn"] = json!(if any { "yes" } else { "no" }),
        _ => {}
    }
    row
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
                let kind = if ours(&params["toolCall"]) {
                    "allow_once"
                } else {
                    "reject_once"
                };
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
/// Whether a request for permission is about a tool of the Studio. Some versions of Antigravity
/// name the server, others only the tool. The title is not read: words of the AI model can be in it
fn ours(call: &Value) -> bool {
    let server = &call["_meta"]["mcp"]["serverName"];
    if !server.is_null() {
        return server == "stemblocks";
    }
    // The program makes this name, and it is given no other server
    call["name"]
        .as_str()
        .is_some_and(|name| name.starts_with("mcp_stemblocks_"))
}
/// Why a turn that ended by itself is still not an answer
fn cut_short(reason: &Value) -> Option<&'static str> {
    match reason.as_str()? {
        "refusal" => Some("The AI model declined to answer this. Ask in another way."),
        "max_tokens" => Some("The answer became too long and was cut off. Ask for less at once."),
        "max_turn_requests" => Some("The assistant stopped after too many steps. Ask it to go on."),
        _ => None,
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
    /// What it thinks, as far as the program tells. It is shown while it works, and not kept
    fn thought(&self, v: &Value) {
        if let Some(s) = v.as_str().filter(|s| !s.is_empty()) {
            (self.on)(json!({"t":"thought","s":s}))
        }
    }
    /// A tool call that is being written. A whole block takes minutes, and a person wants to see that it grows
    fn writing(&self, name: &Value, s: &Value) {
        let name = name
            .as_str()
            .map(|n| n.trim_start_matches("mcp__stemblocks__"));
        (self.on)(json!({"t":"writing","name":name,"s":s.as_str().unwrap_or("")}))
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
    let mut session = p.rpc(2, method, params).await?;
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
                let offered = acp_models(&session);
                if !offered.is_empty() && !offered.iter().any(|m| m["id"] == *model) {
                    return Err("This AI model is no longer offered. Choose another one.".into());
                }
                let setting = json!({"sessionId":id,"configId":"model","value":model});
                let now = p.rpc(3, "session/set_config_option", setting).await?;
                // Another model has other thinking levels
                if now["configOptions"].is_array() {
                    session["configOptions"] = now["configOptions"].clone()
                }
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
    if let Some((option, level)) = q
        .effort
        .and_then(|e| thinking(&session["configOptions"], e))
    {
        let setting = json!({"sessionId":id,"configId":option,"value":level});
        p.rpc(5, "session/set_config_option", setting).await?;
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
            return match cut_short(&result["stopReason"]) {
                Some(why) => Err(why.into()),
                None => Ok(()),
            };
        }
    }
}
/// The AI models that a new conversation offers. The levels are those of the one in use
fn acp_models(session: &Value) -> Vec<Value> {
    let options = &session["configOptions"];
    let older = session["models"]["availableModels"].as_array();
    let (now, models) = match acp_option(options, "model") {
        Some((row, models)) => (row["currentValue"].clone(), models),
        None => (
            session["models"]["currentModelId"].clone(),
            older.cloned().unwrap_or_default(),
        ),
    };
    let levels = acp_option(options, "thought_level").map(|(_, all)| {
        let ids = Effort::ALL.iter().map(|e| e.id());
        ids.filter(|id| all.iter().any(|o| o["value"] == *id))
            .collect::<Vec<_>>()
    });
    models
        .iter()
        .map(|m| {
            let id = if m["value"].is_string() {
                &m["value"]
            } else {
                &m["modelId"]
            };
            let mut row = json!({"id":id,"name":m["name"]});
            // The level option is about the model in use. Antigravity also names each pair: "model-high"
            let pairs: Vec<_> = Effort::ALL
                .iter()
                .map(|e| e.id())
                .filter(|level| {
                    let pair = format!("{}-{level}", id.as_str().unwrap_or(""));
                    older.is_some_and(|all| all.iter().any(|o| o["modelId"] == *pair))
                })
                .collect();
            if !pairs.is_empty() {
                row["levels"] = json!(pairs)
            } else if let Some(levels) = levels.as_ref().filter(|_| *id == now) {
                row["levels"] = json!(levels)
            }
            row
        })
        .collect()
}
/// One setting of a conversation, and its values. They can stand in groups.
fn acp_option<'a>(options: &'a Value, category: &str) -> Option<(&'a Value, Vec<Value>)> {
    let row = options
        .as_array()?
        .iter()
        .find(|r| r["category"] == category || r["id"] == category)?;
    let flat = row["options"].as_array()?.iter().flat_map(|o| {
        o["options"]
            .as_array()
            .cloned()
            .unwrap_or_else(|| vec![o.clone()])
    });
    Some((row, flat.collect()))
}
/// The setting of a program for the thinking level, and the value to give it.
fn thinking(options: &Value, want: Effort) -> Option<(Value, &'static str)> {
    let (row, all) = acp_option(options, "thought_level")?;
    let offered: Vec<_> = all.iter().filter_map(|o| o["value"].as_str()).collect();
    let level = want.nearest(&offered)?;
    (row["currentValue"] != level).then(|| (row["id"].clone(), level))
}
fn acp_update(u: &Value, e: &mut Events<'_>) {
    match u["sessionUpdate"].as_str() {
        Some("agent_message_chunk") => e.text(&u["content"]["text"]),
        Some("agent_thought_chunk") => e.thought(&u["content"]["text"]),
        Some("tool_call") => e.end(),
        _ => {}
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn thinking_levels() {
        let q: Ask = serde_json::from_value(
            json!({"run":"a","agent":"claude","system":"","prompt":"","effort":"xhigh"}),
        )
        .unwrap();
        assert_eq!(q.effort, Some(Effort::Xhigh));
        let options = json!([{"id":"model","category":"model","options":[]},{"id":"effort","category":"thought_level","currentValue":"default","options":[{"value":"low"},{"value":"high"},{"value":"default"}]}]);
        assert_eq!(
            thinking(&options, Effort::Max),
            Some((json!("effort"), "high"))
        );
        assert_eq!(thinking(&options, Effort::Medium).unwrap().1, "low");
        assert_eq!(thinking(&json!([]), Effort::Low), None);
        let models = acp_models(&json!({"configOptions":[
            {"id":"model","category":"model","currentValue":"a","options":[{"group":"g","name":"G","options":[{"value":"a","name":"A"}]},{"value":"b","name":"B"}]},
            {"id":"effort","category":"thought_level","options":[{"value":"low"},{"value":"none"}]}
        ]}));
        assert_eq!(
            models,
            [
                json!({"id":"a","name":"A","levels":["low"]}),
                json!({"id":"b","name":"B"})
            ]
        );
        // The older list of Antigravity has each model with each of its levels
        let models = acp_models(&json!({
            "models":{"availableModels":[{"modelId":"a-low"},{"modelId":"a-xhigh"},{"modelId":"b-high"}]},
            "configOptions":[
                {"id":"model","currentValue":"a","options":[{"value":"a","name":"A"},{"value":"b","name":"B"}]},
                {"id":"thought_level","options":[{"options":[{"value":"low"},{"value":"xhigh"}]}]}
            ]
        }));
        assert_eq!(models[0]["levels"], json!(["low", "xhigh"]));
        assert_eq!(models[1]["levels"], json!(["high"]));
        let grouped = json!([{"id":"thought_level","options":[{"options":[{"value":"low"}]}]}]);
        assert_eq!(thinking(&grouped, Effort::High).unwrap().1, "low");
        let models = claude::models(
            &json!([{"value":"default","displayName":"Default"},{"value":"opus","displayName":"Opus 5.6","supportedEffortLevels":["low","max"]},{"value":"old","displayName":"Old","overflow":true},{"value":"small","displayName":"Small"}]),
        );
        assert_eq!(
            models,
            [
                json!({"id":"opus","name":"Opus 5.6","levels":["low","max"]}),
                json!({"id":"small","name":"Small","levels":[]})
            ]
        );
    }
    #[test]
    fn permission_and_end() {
        // As Antigravity 1.6.4 asks, and as versions that name the server do
        assert!(ours(
            &json!({"name":"mcp_stemblocks_read_block","title":"Run mcp_stemblocks_read_block"})
        ));
        assert!(ours(&json!({"_meta":{"mcp":{"serverName":"stemblocks"}}})));
        assert!(!ours(
            &json!({"name":"write_to_file","title":"mcp_stemblocks_read_block"})
        ));
        assert!(!ours(&json!({"name":"mcp_other_read_block"})));
        assert!(!ours(
            &json!({"name":"mcp_stemblocks_read_block","_meta":{"mcp":{"serverName":"other"}}})
        ));
        assert!(!ours(&json!({})));
        assert!(cut_short(&json!("max_tokens")).is_some());
        assert_eq!(cut_short(&json!("end_turn")), None);
        assert_eq!(cut_short(&Value::Null), None);
    }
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
    #[test]
    fn thoughts_and_tool_calls_that_grow() {
        let output = std::sync::Mutex::new(vec![]);
        let on = |v: Value| output.lock().unwrap().push(v);
        let mut e = Events {
            on: &on,
            wrote: false,
            partial: false,
            paragraph: false,
        };
        for event in [
            json!({"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"a"}}),
            json!({"type":"content_block_start","content_block":{"type":"tool_use","name":"mcp__stemblocks__write_block","input":{}}}),
            json!({"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{"}}),
        ] {
            claude::parse(&json!({"type":"stream_event","event":event}), &mut e).unwrap();
        }
        codex::parse(
            &json!({"method":"item/reasoning/summaryTextDelta","params":{"delta":"b"}}),
            &mut e,
        )
        .unwrap();
        acp_update(
            &json!({"sessionUpdate":"agent_thought_chunk","content":{"type":"text","text":"c"}}),
            &mut e,
        );
        assert_eq!(
            *output.lock().unwrap(),
            [
                json!({"t":"thought","s":"a"}),
                json!({"t":"writing","name":"write_block","s":""}),
                json!({"t":"writing","name":null,"s":"{"}),
                json!({"t":"thought","s":"b"}),
                json!({"t":"thought","s":"c"}),
            ]
        );
    }
}
