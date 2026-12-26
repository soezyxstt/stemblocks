use super::*;
fn base(c: &mut Command) {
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
        "web_search=\"disabled\"",
        "-c",
        "project_doc_max_bytes=0",
        "-c",
        "sandbox_mode=\"read-only\"",
        "-c",
        "approval_policy=\"on-request\"",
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
pub(super) async fn discover(mut c: Command) -> Result<(Value, Value)> {
    base(&mut c);
    let mut p = Pipe::start(&mut c)?;
    init(&mut p).await?;
    let account = p
        .rpc(2, "account/read", json!({"refreshToken":false}))
        .await?;
    let models = p.rpc(3, "model/list", json!({})).await?;
    Ok((
        json!(if account["account"].is_null() {
            "no"
        } else {
            "yes"
        }),
        Value::Array(
            models["data"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|m| json!({"id":m["id"],"name":m["displayName"]}))
                .collect(),
        ),
    ))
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
    let turn = p
        .rpc(4, "turn/start", json!({"threadId":id,"input":input}))
        .await?;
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
        "web_search=\"disabled\"",
        "sandbox_mode=\"read-only\"",
    ] {
        assert!(args.contains(&flag))
    }
    assert!(!args.iter().any(|a| a.contains("dangerously")));
}
