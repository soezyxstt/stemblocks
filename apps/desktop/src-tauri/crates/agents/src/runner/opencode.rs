use super::*;
pub(super) fn start(
    c: &mut Command,
    dir: &Path,
    url: &str,
    token: &str,
    model: &Option<String>,
) -> Result<Pipe> {
    let mut config = json!({"permission":{"*":"deny","stemblocks_*":"allow"},"mcp":{"stemblocks":{"type":"remote","url":url,"oauth":false,"headers":{"Authorization":format!("Bearer {token}")}}}});
    if let Some(model) = model {
        config["model"] = json!(model);
    }
    c.arg("acp")
        .env("XDG_CONFIG_HOME", dir)
        .env("OPENCODE_CONFIG_DIR", dir)
        .env_remove("OPENCODE_CONFIG")
        .env("OPENCODE_DISABLE_PROJECT_CONFIG", "1")
        .env("OPENCODE_DISABLE_CLAUDE_CODE", "1")
        .env("OPENCODE_DISABLE_DEFAULT_PLUGINS", "1")
        .env("OPENCODE_CONFIG_CONTENT", config.to_string());
    Pipe::start(c)
}
