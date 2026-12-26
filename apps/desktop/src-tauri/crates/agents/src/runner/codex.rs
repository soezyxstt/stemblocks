use super::*;
fn base(c: &mut Command) {
    // Codex takes a value that is no TOML as text. Without quotes no script of Windows can break them
    c.args([
        "app-server",
        "-c",
        "mcp_servers={}",
        "-c",
        "features.shell_tool=false",
        "-c",
        "features.unified_exec=false",
        "-c",
        "features.hooks=false",
        "-c",
        "features.apps=false",
        "-c",
        "features.view_image=false",
        "-c",
        "features.image_generation=false",
        "-c",
        "features.plugins=false",
        "-c",
        "features.browser_use=false",
        "-c",
        "features.browser_use_external=false",
        "-c",
        "features.in_app_browser=false",
        "-c",
        "features.computer_use=false",
        "-c",
        "features.multi_agent=false",
        "-c",
        "web_search=disabled",
        "-c",
        "project_doc_max_bytes=0",
        "-c",
        "sandbox_mode=read-only",
        "-c",
        "approval_policy=on-request",
        "-c",
        "model_reasoning_summary=auto",
    ]);
}
pub(super) fn start(c: &mut Command, url: &str, token: &str) -> Result<Pipe> {
    base(c);
    c.env("STEMBLOCKS_BEARER",token).arg("-c").arg(format!(r#"mcp_servers.stemblocks={{url="{url}",bearer_token_env_var="STEMBLOCKS_BEARER",default_tools_approval_mode="approve"}}"#));
    Pipe::start(c)
}
async fn init(p: &mut Pipe) -> Result<()> {
    p.rpc(
        1,
        "initialize",
        json!({"clientInfo":{"name":"stemblocks","version":"1.0"}}),
    )
    .await?;
    p.send(json!({"method":"initialized"})).await
}
pub(super) async fn discover(mut c: Command, row: &mut Value) -> Result<Vec<Value>> {
    base(&mut c);
    let mut p = Pipe::start(&mut c)?;
    init(&mut p).await?;
    let account = p
        .rpc(2, "account/read", json!({"refreshToken":false}))
        .await?;
    let account = &account["account"];
    row["signedIn"] = json!(if account.is_null() { "no" } else { "yes" });
    row["account"] = account["email"].clone();
    let models = p.rpc(3, "model/list", json!({})).await?;
    Ok(models["data"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|m| {
            let levels: Vec<_> = m["supportedReasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|l| &l["reasoningEffort"])
                .collect();
            json!({"id":m["id"],"name":m["displayName"],"levels":levels})
        })
        .collect())
}
// Machine settings can add servers even when the user table is empty.
async fn inventory(p: &mut Pipe, thread: &Value) -> Result<Vec<Value>> {
    let mut cursor = Value::Null;
    let mut rows = vec![];
    loop {
        let result = p
            .rpc(
                6,
                "mcpServerStatus/list",
                json!({"threadId":thread,"cursor":cursor,"detail":"toolsAndAuthOnly"}),
            )
            .await?;
        rows.extend(
            result["data"]
                .as_array()
                .ok_or("Update Codex to check MCP permissions.")?
                .iter()
                .cloned(),
        );
        cursor = result["nextCursor"].clone();
        if cursor.is_null() {
            return Ok(rows);
        }
    }
}
pub(super) async fn chat(
    p: &mut Pipe,
    q: &Ask,
    e: &mut Events<'_>,
    stop: &CancellationToken,
) -> Result<()> {
    init(p).await?;
    let account = p
        .rpc(2, "account/read", json!({"refreshToken":false}))
        .await?;
    if account["account"].is_null() {
        return Err("Not logged in".into());
    }
    let mut params = json!({"model":q.model,"developerInstructions":q.system,"sandbox":"read-only","approvalPolicy":"on-request"});
    let mut config = json!({});
    for row in inventory(p, &Value::Null).await? {
        let name = row["name"].as_str().ok_or("Unknown Codex MCP server.")?;
        if name != "stemblocks" {
            config[format!("mcp_servers.{name}.enabled")] = json!(false);
        }
    }
    params["config"] = config;
    let method = if let Some(id) = &q.session {
        params["threadId"] = json!(id);
        "thread/resume"
    } else {
        "thread/start"
    };
    let thread = p.rpc(3, method, params).await?;
    let id = &thread["thread"]["id"];
    for row in inventory(p, id).await? {
        if row["name"] != "stemblocks" && row["runtimeStatus"] != "disabled" {
            return Err(
                "Codex could not disable all other MCP servers. Update Codex and try again.".into(),
            );
        }
    }
    e.session(id);
    let mut input = vec![json!({"type":"text","text":q.prompt})];
    input.extend(
        q.images
            .iter()
            .map(|i| json!({"type":"image","url":format!("data:{};base64,{}",i.mime,i.base64)})),
    );
    let mut start = json!({"threadId":id,"input":input});
    if let Some(effort) = q.effort {
        // The account or the program can have changed since the level was chosen
        let known = p.rpc(7, "model/list", json!({})).await?;
        let used = known["data"]
            .as_array()
            .and_then(|all| all.iter().find(|m| m["id"] == thread["model"]));
        let offered: Option<Vec<_>> = used
            .and_then(|m| m["supportedReasoningEfforts"].as_array())
            .map(|all| {
                all.iter()
                    .filter_map(|l| l["reasoningEffort"].as_str())
                    .collect()
            });
        let level = match &offered {
            Some(offered) => effort.nearest(offered),
            None => Some(effort.id()),
        };
        if let Some(level) = level {
            start["effort"] = json!(level)
        }
    }
    let turn = p.rpc(4, "turn/start", start).await?;
    loop {
        let v = tokio::select! {v=p.next()=>v?,_=stop.cancelled()=>return p.send(json!({"id":5,"method":"turn/interrupt","params":{"threadId":id,"turnId":turn["turn"]["id"]}})).await};
        if v["id"].is_number() || v["id"].is_string() {
            p.permission(&v).await?;
            continue;
        }
        if parse(&v, e)? {
            return Ok(());
        }
    }
}
pub(super) fn parse(v: &Value, e: &mut Events<'_>) -> Result<bool> {
    let p = &v["params"];
    match v["method"].as_str() {
        Some("item/agentMessage/delta") => e.text(&p["delta"]),
        Some("item/reasoning/summaryTextDelta") => e.thought(&p["delta"]),
        Some("item/reasoning/summaryPartAdded") => e.thought(&json!("\n")),
        Some("item/completed") if p["item"]["type"] == "agentMessage" => {
            if !e.partial {
                e.text(&p["item"]["text"])
            }
            e.end()
        }
        Some("thread/tokenUsage/updated") => {
            let u = &p["tokenUsage"]["last"];
            e.usage(
                n(&u["inputTokens"]),
                n(&u["cachedInputTokens"]),
                n(&u["outputTokens"]),
            )
        }
        Some("turn/completed") => {
            let t = &p["turn"];
            if t["status"] != "completed" {
                return Err(t["error"]["message"]
                    .as_str()
                    .unwrap_or("Codex stopped.")
                    .into());
            }
            return Ok(true);
        }
        Some("error") if p["willRetry"] != true => {
            return Err(p["error"]["message"]
                .as_str()
                .unwrap_or("Codex could not answer.")
                .into());
        }
        _ => {}
    }
    Ok(false)
}
#[test]
fn no_shell_or_user_hooks() {
    let mut c = Command::new("codex");
    base(&mut c);
    let args: Vec<_> = c.as_std().get_args().map(|s| s.to_str().unwrap()).collect();
    for flag in [
        "features.hooks=false",
        "features.shell_tool=false",
        "features.unified_exec=false",
        "web_search=disabled",
        "sandbox_mode=read-only",
    ] {
        assert!(args.contains(&flag))
    }
    assert!(!args.iter().any(|a| a.contains("dangerously")));
}
