use super::*;
pub(super) fn start(c: &mut Command) -> Result<Pipe> {
    let settings = json!({"toolPermission":"request-review","permissions":{"deny":["command(*)","unsandboxed(*)","write_file(*)","read_file(*)","read_url(*)","execute_url(*)","download_url(*)"],"allow":["mcp(stemblocks/*)"]}});
    c.arg("--settings").arg(settings.to_string()).args([
        "acp",
        "--include-default-customizations=false",
        "--sandbox",
    ]);
    Pipe::start(c)
}
/// A new conversation names the AI models. Nothing is asked in it.
pub(super) async fn discover(mut c: Command, dir: &Path) -> Result<Vec<Value>> {
    let mut p = start(&mut c)?;
    let hello = json!({"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"stemblocks","version":"1"}});
    p.rpc(1, "initialize", hello).await?;
    let session = p
        .rpc(2, "session/new", json!({"cwd":dir,"mcpServers":[]}))
        .await?;
    Ok(acp_models(&session))
}
