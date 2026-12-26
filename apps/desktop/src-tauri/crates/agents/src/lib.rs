mod runner;
use axum::{
    Router,
    extract::{Request, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rmcp::{
    ServerHandler,
    model::*,
    service::{RequestContext, RoleServer},
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
    },
};
pub use runner::{
    Agent, Ask,
    connect::{Setup, cancel, enter, services, setup},
    list,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;
use tower::ServiceExt;

#[derive(Deserialize)]
pub struct Spec {
    name: String,
    description: String,
    schema: JsonObject,
}
#[derive(Deserialize)]
pub struct Reply {
    text: String,
    image: Option<Image>,
    #[serde(default)]
    error: bool,
}
#[derive(Deserialize)]
struct Image {
    mime: String,
    base64: String,
}
struct Page {
    tools: Mutex<Vec<Spec>>,
    calls: Mutex<HashMap<String, oneshot::Sender<Reply>>>,
    emit: Box<dyn Fn(Value) + Send + Sync>,
}
#[derive(Clone)]
struct Handler {
    page: Arc<Page>,
    run: Option<String>,
    stop: CancellationToken,
}
struct Pending<'a>(&'a Page, String);
impl Drop for Pending<'_> {
    fn drop(&mut self) {
        self.0.calls.lock().unwrap().remove(&self.1);
    }
}
impl ServerHandler for Handler {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }
    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, rmcp::ErrorData> {
        Ok(ListToolsResult::with_all_items(
            self.page
                .tools
                .lock()
                .unwrap()
                .iter()
                .map(|s| {
                    Tool::new(
                        s.name.clone(),
                        s.description.clone(),
                        Arc::new(s.schema.clone()),
                    )
                })
                .collect(),
        ))
    }
    async fn call_tool(
        &self,
        q: CallToolRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, rmcp::ErrorData> {
        if self.stop.is_cancelled()
            || !self
                .page
                .tools
                .lock()
                .unwrap()
                .iter()
                .any(|s| s.name == q.name)
        {
            return Err(rmcp::ErrorData::invalid_params("Unknown tool", None));
        }
        let id = key();
        let (tx, rx) = oneshot::channel();
        self.page.calls.lock().unwrap().insert(id.clone(), tx);
        let _pending = Pending(&self.page, id.clone());
        (self.page.emit)(
            json!({"id":id,"run":self.run,"name":q.name,"input":q.arguments.unwrap_or_default()}),
        );
        let reply = tokio::select! { _=self.stop.cancelled()=>None,r=tokio::time::timeout(Duration::from_secs(120),rx)=>r.ok().and_then(Result::ok)};
        let Some(reply) = reply else {
            return Ok(CallToolResult::error(vec![ContentBlock::text(
                "Studio stopped or did not answer in time.",
            )])
            .into());
        };
        let mut blocks = vec![ContentBlock::text(reply.text)];
        if let Some(i) = reply.image {
            blocks.push(ContentBlock::image(i.base64, i.mime))
        }
        Ok(if reply.error {
            CallToolResult::error(blocks)
        } else {
            CallToolResult::success(blocks)
        }
        .into())
    }
}
fn key() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
struct Access {
    process: Arc<runner::Process>,
    token: String,
    handler: Handler,
    service: StreamableHttpService<Handler, LocalSessionManager>,
}
impl Access {
    fn new(page: Arc<Page>, run: Option<String>, stop: CancellationToken) -> Self {
        let handler = Handler { page, run, stop };
        let h = handler.clone();
        // Let pending HTTP calls return the cancellation before closing their sessions.
        let transport = CancellationToken::new();
        let close = transport.clone();
        let stopped = handler.stop.clone();
        tokio::spawn(async move {
            stopped.cancelled().await;
            tokio::time::sleep(Duration::from_secs(1)).await;
            close.cancel();
        });
        let service = StreamableHttpService::new(
            move || Ok(h.clone()),
            Arc::new(LocalSessionManager::default()),
            StreamableHttpServerConfig::default().with_cancellation_token(transport),
        );
        Self {
            token: key(),
            process: Arc::default(),
            handler,
            service,
        }
    }
    fn matches(&self, t: &str) -> bool {
        !self.handler.stop.is_cancelled() && bool::from(t.as_bytes().ct_eq(self.token.as_bytes()))
    }
}
#[derive(Clone)]
pub struct Studio(Arc<Inner>);
struct Inner {
    host: String,
    outside: Access,
    active: Mutex<Option<Arc<Access>>>,
    /// How to stop each run, also one that still waits for its turn
    stops: Mutex<HashMap<String, CancellationToken>>,
}
async fn route(State(s): State<Studio>, req: Request) -> Response {
    let h = req.headers();
    if h.get("host").and_then(|v| v.to_str().ok()) != Some(&s.0.host) || h.contains_key("origin") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(token) = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
    else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let active = s.0.active.lock().unwrap().clone();
    let service = if s.0.outside.matches(token) {
        &s.0.outside.service
    } else if let Some(a) = active.as_ref().filter(|a| a.matches(token)) {
        &a.service
    } else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    service.clone().oneshot(req).await.unwrap().into_response()
}
impl Studio {
    pub async fn start(emit: impl Fn(Value) + Send + Sync + 'static) -> std::io::Result<Self> {
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let page = Arc::new(Page {
            tools: Mutex::default(),
            calls: Mutex::default(),
            emit: Box::new(emit),
        });
        let s = Self(Arc::new(Inner {
            host: socket.local_addr()?.to_string(),
            outside: Access::new(page, None, CancellationToken::new()),
            active: Mutex::default(),
            stops: Mutex::default(),
        }));
        let router = Router::new()
            .route("/mcp", axum::routing::any(route))
            .with_state(s.clone());
        let shutdown = s.0.outside.handler.stop.clone();
        tokio::spawn(async move {
            let _ = axum::serve(socket, router)
                .with_graceful_shutdown(shutdown.cancelled_owned())
                .await;
        });
        Ok(s)
    }
    fn page(&self) -> &Arc<Page> {
        &self.0.outside.handler.page
    }
    fn url(&self) -> String {
        format!("http://{}/mcp", self.0.host)
    }
    pub fn address(&self) -> Value {
        json!({"url":self.url(),"token":self.0.outside.token})
    }
    pub fn offer(&self, tools: Vec<Spec>) {
        *self.page().tools.lock().unwrap() = tools
    }
    pub fn reply(&self, id: String, reply: Reply) {
        if let Some(tx) = self.page().calls.lock().unwrap().remove(&id) {
            let _ = tx.send(reply);
        }
    }
    /// Made by whichever comes first, so a stop that overtakes its question still counts
    fn token(&self, run: &str) -> CancellationToken {
        let mut stops = self.0.stops.lock().unwrap();
        stops.entry(run.into()).or_default().clone()
    }
    pub fn stop(&self, run: &str) {
        self.token(run).cancel()
    }
    pub fn shutdown(&self) {
        runner::connect::cancel_all();
        self.0.outside.handler.stop.cancel();
        for stop in self.0.stops.lock().unwrap().values() {
            stop.cancel()
        }
        if let Some(a) = self.0.active.lock().unwrap().as_ref() {
            a.handler.stop.cancel();
            a.process.kill()
        }
    }
    fn begin(&self, run: String) -> Option<Arc<Access>> {
        let mut active = self.0.active.lock().unwrap();
        if active.is_some() {
            return None;
        }
        let stop = self.token(&run);
        let a = Arc::new(Access::new(self.page().clone(), Some(run), stop));
        *active = Some(a.clone());
        Some(a)
    }
    pub async fn ask(&self, q: Ask, on: impl Fn(Value) + Send + Sync) -> Value {
        let run = q.run.clone();
        let end = self.answer(q, on).await;
        self.0.stops.lock().unwrap().remove(&run);
        end
    }
    async fn answer(&self, q: Ask, on: impl Fn(Value) + Send + Sync) -> Value {
        let stop = self.token(&q.run);
        let mut access = self.begin(q.run.clone());
        // An answer that was just stopped needs a moment to end
        for _ in 0..20 {
            if access.is_some() || stop.is_cancelled() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
            access = self.begin(q.run.clone());
        }
        if stop.is_cancelled() {
            if access.is_some() {
                self.0.active.lock().unwrap().take();
            }
            return json!({"why":"stopped"});
        }
        let Some(a) = access else {
            return json!({"why":"error","message":"Stop the current answer first."});
        };
        let result = runner::run(
            q,
            &self.url(),
            &a.token,
            &a.handler.stop,
            a.process.clone(),
            on,
        )
        .await;
        let stopped = a.handler.stop.is_cancelled();
        a.handler.stop.cancel();
        self.0.active.lock().unwrap().take();
        if stopped {
            json!({"why":"stopped"})
        } else {
            match result {
                Ok(()) => json!({"why":"done"}),
                Err(message) => json!({"why":"error","message":message}),
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use rmcp::{
        ServiceExt as _,
        transport::{
            StreamableHttpClientTransport,
            streamable_http_client::StreamableHttpClientTransportConfig,
        },
    };
    #[tokio::test]
    async fn http_round_trip() {
        tokio::time::timeout(Duration::from_secs(12), round_trip())
            .await
            .unwrap();
    }
    async fn round_trip() {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let s = Studio::start(move |call| {
            tx.send(call).unwrap();
        })
        .await
        .unwrap();
        let a = s.begin("lesson".into()).unwrap();
        assert!(s.begin("lesson".into()).is_none());
        assert!(!a.matches("bad"));
        let http = reqwest::Client::new();
        assert_eq!(http.post(s.url()).send().await.unwrap().status(), 401);
        for header in ["Host", "Origin"] {
            assert_eq!(
                http.post(s.url())
                    .bearer_auth(&a.token)
                    .header(header, "example.com")
                    .send()
                    .await
                    .unwrap()
                    .status(),
                403
            )
        }
        s.offer(
            serde_json::from_value(
                json!([{"name":"read_block","description":"Read","schema":{"type":"object"}}]),
            )
            .unwrap(),
        );
        let transport = StreamableHttpClientTransport::from_config(
            StreamableHttpClientTransportConfig::with_uri(s.url()).auth_header(a.token.clone()),
        );
        let client = ().serve(transport).await.unwrap();
        assert_eq!(client.list_all_tools().await.unwrap()[0].name, "read_block");
        let call = || client.call_tool(CallToolRequestParams::new("read_block"));
        let (r, _) = tokio::join!(call(), async {
            let c = rx.recv().await.unwrap();
            assert_eq!(c["run"], "lesson");
            s.reply(
                c["id"].as_str().unwrap().into(),
                serde_json::from_value(
                    json!({"text":"ok","image":{"base64":"YQ==","mime":"image/png"}}),
                )
                .unwrap(),
            );
        });
        assert_eq!(r.unwrap().content.len(), 2);
        let (r, _) = tokio::join!(call(), async {
            rx.recv().await.unwrap();
            s.stop("lesson")
        });
        assert!(r.is_err() || r.unwrap().is_error == Some(true));
        assert!(!a.matches(&a.token));
        // Stopped while it waits for its turn, and before it was even asked
        for early in [false, true] {
            let q = serde_json::from_value(
                json!({"agent":"claude","run":"next","system":"","prompt":""}),
            )
            .unwrap();
            if early {
                s.stop("next")
            }
            let (end, _) = tokio::join!(s.ask(q, |_| {}), async {
                tokio::time::sleep(Duration::from_millis(50)).await;
                if !early {
                    s.stop("next")
                }
            });
            assert_eq!(end["why"], "stopped");
            assert!(s.0.stops.lock().unwrap().get("next").is_none());
        }
        s.shutdown();
    }
}
