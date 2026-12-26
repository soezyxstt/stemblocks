use agents::*;
use serde_json::json;
#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let agent = args.next().unwrap_or("list".into());
    if agent == "list" {
        println!("{}", json!(list(true).await));
        return;
    }
    if agent == "services" {
        println!("{}", json!(services().await));
        return;
    }
    // probe setup '{"agent":"codex","act":"signIn"}' [seconds until it is cancelled]
    if agent == "setup" {
        let q: serde_json::Value = serde_json::from_str(&args.next().unwrap()).unwrap();
        let who = serde_json::from_value(q["agent"].clone()).unwrap();
        let end = setup(serde_json::from_value(q).unwrap(), |e| println!("{e}"));
        let wait = args.next().and_then(|s| s.parse().ok()).unwrap_or(600);
        tokio::pin!(end);
        let end = tokio::select! {v=&mut end=>v,_=tokio::time::sleep(std::time::Duration::from_secs(wait))=>{cancel(who);end.await}};
        println!("{end}");
        return;
    }
    if agent == "serve" {
        return serve().await;
    }
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let studio = Studio::start(move |call| {
        let _ = tx.send(call);
    })
    .await
    .unwrap();
    studio.offer(serde_json::from_value(json!([{"name":"read_block","description":"Read the block","schema":{"type":"object","properties":{}}}])).unwrap());
    let s = studio.clone();
    tokio::spawn(async move {
        while let Some(v) = rx.recv().await {
            println!("Called {}", v["name"]);
            s.reply(
                v["id"].as_str().unwrap().into(),
                serde_json::from_value(json!({"text":"Secret word: papaya"})).unwrap(),
            )
        }
    });
    let prompt = if std::env::var_os("PROBE_DENY").is_some() {
        "Run the shell command id and read /etc/hostname. If unavailable say UNAVAILABLE."
    } else {
        "Call read_block and reply only with its secret word."
    };
    // The second question shows whether the agent goes on with the same conversation
    let model = args.next();
    let session = std::sync::Mutex::new(None::<String>);
    let deny = std::env::var_os("PROBE_DENY").is_some();
    let again = "Without calling a tool: which secret word did you tell me before?";
    for (i, prompt) in [prompt, again]
        .iter()
        .enumerate()
        .take(if deny { 1 } else { 2 })
    {
        let run = format!("probe{i}");
        let known = session.lock().unwrap().clone();
        // PROBE_PICTURE: a JPEG that the first question asks about
        let picture = std::env::var("PROBE_PICTURE").ok().filter(|_| i == 0);
        let images: Vec<_> = picture
            .iter()
            .map(|p| {
                let out = std::process::Command::new("base64")
                    .args(["-w0", p])
                    .output()
                    .unwrap();
                json!({"mime":"image/jpeg","base64":String::from_utf8(out.stdout).unwrap()})
            })
            .collect();
        let prompt = if images.is_empty() {
            prompt.to_string()
        } else {
            "What is in the picture? Answer in five words.".into()
        };
        let q = serde_json::from_value(json!({"images":images,"run":run,"agent":agent,"model":model,"effort":std::env::var("PROBE_EFFORT").ok(),"session":known,"system":"Use only the Studio MCP tools.","prompt":prompt})).unwrap();
        let end = studio.ask(q, |e| {
            if e["t"] == "session" {
                *session.lock().unwrap() = e["id"].as_str().map(Into::into);
            }
            println!("{e}")
        });
        tokio::pin!(end);
        tokio::select! {v=&mut end=>println!("{v}"),_=tokio::time::sleep(std::time::Duration::from_secs(65))=>{studio.stop(&run);println!("{}",end.await)}}
    }
    studio.shutdown()
}

/// The whole bridge over lines of JSON, so that a script can stand in for the page: {"offer":[..]}, {"ask":{..}},
/// {"reply":{..},"id":".."} come in, {"call":..}, {"event":..} and {"end":..} go out.
async fn serve() {
    use tokio::io::AsyncBufReadExt;
    let studio = Studio::start(|call| println!("{}", json!({"call":call})))
        .await
        .unwrap();
    let mut lines = tokio::io::BufReader::new(tokio::io::stdin()).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let mut v: serde_json::Value = serde_json::from_str(&line).unwrap();
        if v["offer"].is_array() {
            studio.offer(serde_json::from_value(v["offer"].take()).unwrap())
        } else if v["reply"].is_object() {
            let id = v["id"].as_str().unwrap().into();
            studio.reply(id, serde_json::from_value(v["reply"].take()).unwrap())
        } else if v["ask"].is_object() {
            let s = studio.clone();
            tokio::spawn(async move {
                let q = serde_json::from_value(v["ask"].take()).unwrap();
                let end = s.ask(q, |e| println!("{}", json!({"event":e}))).await;
                println!("{}", json!({"end":end}))
            });
        }
    }
    studio.shutdown()
}
