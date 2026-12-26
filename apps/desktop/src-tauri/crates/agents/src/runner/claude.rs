use super::*;
pub(super) fn start(c: &mut Command, q: &Ask, dir: &Path, url: &str, token: &str) -> Result<Pipe> {
    let write = |name: &str, data: &str| -> Result<PathBuf> {
        use std::io::Write;
        let path = dir.join(name);
        let mut options = std::fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options
            .open(&path)
            .and_then(|mut f| f.write_all(data.as_bytes()))
            .map_err(|e| e.to_string())?;
        Ok(path)
    };
    let cfg = json!({"mcpServers":{"stemblocks":{"type":"http","url":url,"headers":{"Authorization":format!("Bearer {token}")}}}});
    c.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--tools",
        "",
        "--strict-mcp-config",
        "--allowedTools",
        "mcp__stemblocks__*",
        "--setting-sources",
        "",
        "--permission-mode",
        "dontAsk",
        "--disable-slash-commands",
        "--mcp-config",
    ])
    .arg(write("mcp.json", &cfg.to_string())?)
    .arg("--system-prompt-file")
    .arg(write("instructions", &q.system)?);
    if let Some(model) = &q.model {
        c.arg("--model").arg(model);
    }
    if let Some(effort) = q.effort {
        c.arg("--effort").arg(effort.id());
    }
    if let Some(id) = &q.session {
        c.arg("--resume").arg(id);
    }
    Pipe::start(c)
}
/// The AI models that the program offers, with their thinking levels. It asks nothing of the plan.
pub(super) async fn discover(mut c: Command) -> Result<Vec<Value>> {
    c.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
    ]);
    let mut p = Pipe::start(&mut c)?;
    p.send(json!({"type":"control_request","request_id":"1","request":{"subtype":"initialize"}}))
        .await?;
    loop {
        let v = p.next().await?;
        if v["type"] == "control_response" {
            return Ok(models(&v["response"]["response"]["models"]));
        }
    }
}
pub(super) fn models(list: &Value) -> Vec<Value> {
    list.as_array()
        .into_iter()
        .flatten()
        // The first is "whatever is best now", which the Studio has itself. The last ones are older
        .filter(|m| m["value"] != "default" && m["overflow"] != true)
        .map(|m| {
            let levels = m["supportedEffortLevels"].as_array().cloned();
            json!({"id":m["value"],"name":m["displayName"],"levels":levels.unwrap_or_default()})
        })
        .collect()
}
pub(super) async fn chat(
    p: &mut Pipe,
    q: &Ask,
    e: &mut Events<'_>,
    stop: &CancellationToken,
) -> Result<()> {
    let mut content: Vec<_> = q
        .images
        .iter()
        .map(|i| json!({"type":"image","source":{"type":"base64","media_type":i.mime,"data":i.base64}}))
        .collect();
    content.push(json!({"type":"text","text":q.prompt}));
    p.send(json!({"type":"user","message":{"role":"user","content":content}}))
        .await?;
    loop {
        let v = tokio::select! {v=p.next()=>v?,_=stop.cancelled()=>return Ok(())};
        if parse(&v, e)? {
            return Ok(());
        }
    }
}
pub(super) fn parse(v: &Value, e: &mut Events<'_>) -> Result<bool> {
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => e.session(&v["session_id"]),
        Some("stream_event") if v["event"]["delta"]["type"] == "text_delta" => {
            e.text(&v["event"]["delta"]["text"])
        }
        Some("stream_event") if v["event"]["delta"]["type"] == "thinking_delta" => {
            e.thought(&v["event"]["delta"]["thinking"])
        }
        Some("stream_event") if v["event"]["content_block"]["type"] == "tool_use" => {
            e.writing(&v["event"]["content_block"]["name"], &Value::Null)
        }
        Some("stream_event") if v["event"]["delta"]["type"] == "input_json_delta" => {
            e.writing(&Value::Null, &v["event"]["delta"]["partial_json"])
        }
        Some("assistant") => {
            if !e.partial
                && let Some(parts) = v["message"]["content"].as_array()
            {
                for part in parts {
                    e.text(&part["text"])
                }
            }
            e.end()
        }
        Some("result") => {
            if v["is_error"] == true {
                return Err(v["result"]
                    .as_str()
                    .or_else(|| v["errors"][0].as_str())
                    .unwrap_or("Claude could not answer.")
                    .into());
            }
            if !e.wrote {
                e.text(&v["result"])
            }
            let u = &v["usage"];
            let cached = n(&u["cache_read_input_tokens"]);
            e.usage(
                n(&u["input_tokens"]) + cached + n(&u["cache_creation_input_tokens"]),
                cached,
                n(&u["output_tokens"]),
            );
            return Ok(true);
        }
        _ => {}
    }
    Ok(false)
}
