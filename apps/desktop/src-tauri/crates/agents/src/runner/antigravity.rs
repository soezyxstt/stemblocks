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
