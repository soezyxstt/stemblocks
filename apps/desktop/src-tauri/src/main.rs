#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use agents::{Agent, Ask, Reply, Setup, Spec, Studio};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State, ipc::Channel};

#[tauri::command]
async fn agents_list(again: bool) -> Vec<Value> {
    agents::list(again).await
}
#[tauri::command]
fn agents_offer(s: State<Studio>, tools: Vec<Spec>) {
    s.offer(tools)
}
#[tauri::command]
async fn agents_ask(s: State<'_, Studio>, q: Ask, on: Channel<Value>) -> Result<Value, String> {
    Ok(s.ask(q, move |v| {
        let _ = on.send(v);
    })
    .await)
}
#[tauri::command]
fn agents_stop(s: State<Studio>, run: String) {
    s.stop(&run)
}
#[tauri::command]
fn agents_reply(s: State<Studio>, id: String, reply: Reply) {
    s.reply(id, reply)
}
#[tauri::command]
fn agents_address(s: State<Studio>) -> Value {
    s.address()
}

#[tauri::command]
async fn agents_setup(q: Setup, on: Channel<Value>) -> Value {
    agents::setup(q, move |v| {
        let _ = on.send(v);
    })
    .await
}
#[tauri::command]
fn agents_enter(agent: Agent, text: String) {
    agents::enter(agent, text)
}
#[tauri::command]
async fn agents_cancel(agent: Agent) {
    agents::cancel(agent)
}
#[tauri::command]
async fn agents_services() -> Result<Vec<Value>, String> {
    agents::services().await
}

/// The key of a provider, in the password store of the computer. `owner` is the address it belongs to
async fn key(
    owner: String,
    f: impl FnOnce(keyring::Entry) -> keyring::Result<Option<String>> + Send + 'static,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match keyring::Entry::new("com.stemblocks.studio", &owner).and_then(f) {
            Err(keyring::Error::NoEntry) => Ok(None),
            r => r.map_err(err),
        }
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn key_get(owner: String) -> Result<Option<String>, String> {
    key(owner, |e| e.get_password().map(Some)).await
}
#[tauri::command]
async fn key_set(owner: String, value: Option<String>) -> Result<(), String> {
    key(owner, |e| match value {
        Some(v) => e.set_password(&v).map(|_| None),
        None => e.delete_credential().map(|_| None),
    })
    .await
    .map(|_| ())
}

const LIMIT: usize = 20 * 1024 * 1024;
#[derive(Default)]
struct Files {
    paths: Mutex<HashSet<PathBuf>>,
    /// True once the page listens, and what was opened before that
    pending: Mutex<(bool, Vec<Value>)>,
}
fn valid(p: &Path) -> bool {
    p.is_absolute()
        && p.to_str().is_some()
        && p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("json") || e.eq_ignore_ascii_case("stemlesson"))
}
fn info(p: &Path) -> Value {
    json!({"path":p,"name":p.file_name().unwrap().to_str()})
}
fn err(e: impl ToString) -> String {
    e.to_string()
}
impl Files {
    fn read(&self, p: PathBuf) -> Result<Value, String> {
        if !valid(&p) || !p.is_file() {
            return Err("Choose a JSON file or a StemBlocks lesson.".into());
        }
        let mut text = String::new();
        std::fs::File::open(&p)
            .map_err(err)?
            .take(LIMIT as u64 + 1)
            .read_to_string(&mut text)
            .map_err(err)?;
        if text.len() > LIMIT {
            return Err("Choose a file up to 20 MB.".into());
        }
        let mut v = info(&p);
        v["text"] = Value::String(text);
        self.paths.lock().unwrap().insert(p);
        Ok(v)
    }
    fn save(&self, p: PathBuf, text: String, dialog: bool) -> Result<Value, String> {
        if !valid(&p) || (!dialog && !self.paths.lock().unwrap().contains(&p)) {
            return Err("Choose a JSON or lesson file with Save As.".into());
        }
        if text.len() > LIMIT {
            return Err("The file is larger than 20 MB.".into());
        }
        // A new file gets the rights that the person's umask leaves, an old one keeps its own
        // Until then its text is private, so the rights are read from an empty file.
        let folder = p.parent().unwrap();
        #[cfg(unix)]
        let rights = match std::fs::metadata(&p) {
            Ok(old) => old.permissions(),
            Err(_) => tempfile::Builder::new()
                .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o666))
                .tempfile_in(folder)
                .and_then(|f| f.as_file().metadata())
                .map_err(err)?
                .permissions(),
        };
        let mut tmp = tempfile::NamedTempFile::new_in(folder).map_err(err)?;
        tmp.write_all(text.as_bytes()).map_err(err)?;
        tmp.as_file().sync_all().map_err(err)?;
        #[cfg(unix)]
        tmp.as_file().set_permissions(rights).map_err(err)?;
        tmp.persist(&p).map_err(err)?;
        let v = info(&p);
        self.paths.lock().unwrap().insert(p);
        Ok(v)
    }
}
/// A folder that is gone leaves the choice to the computer
fn dialog(folder: Option<String>) -> rfd::AsyncFileDialog {
    let d = rfd::AsyncFileDialog::new();
    match folder.map(PathBuf::from).filter(|p| p.is_dir()) {
        Some(p) => d.set_directory(p),
        None => d,
    }
}
fn blocks(folder: Option<String>) -> rfd::AsyncFileDialog {
    dialog(folder).add_filter("StemBlocks", &["json", "stemlesson"])
}
#[tauri::command]
async fn folder_pick(folder: Option<String>) -> Option<String> {
    let p = dialog(folder).pick_folder().await?;
    p.path().to_str().map(String::from)
}
#[tauri::command]
async fn file_open(f: State<'_, Files>, folder: Option<String>) -> Result<Option<Value>, String> {
    blocks(folder)
        .pick_file()
        .await
        .map(|p| f.read(p.path().into()))
        .transpose()
}
#[tauri::command]
async fn file_save(
    f: State<'_, Files>,
    path: Option<String>,
    name: String,
    text: String,
    folder: Option<String>,
) -> Result<Option<Value>, String> {
    if let Some(p) = path {
        return f.save(p.into(), text, false).map(Some);
    }
    let name = Path::new(&name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("block.stem.json");
    blocks(folder)
        .set_file_name(name)
        .save_file()
        .await
        .map(|p| {
            let mut p = p.path().to_path_buf();
            // Some dialogs leave the ending to the person
            if !valid(&p) {
                let end = Path::new(name).extension().unwrap_or("json".as_ref());
                p = PathBuf::from(format!("{}.{}", p.display(), end.display()));
                if p.exists() {
                    return Err(format!(
                        "{} is there already. Choose another name.",
                        p.display()
                    ));
                }
            }
            f.save(p, text, true)
        })
        .transpose()
}
#[tauri::command]
fn file_pending(f: State<Files>) -> Vec<Value> {
    let mut state = f.pending.lock().unwrap();
    state.0 = true;
    std::mem::take(&mut state.1)
}
fn opened(app: &AppHandle, path: PathBuf) {
    let f = app.state::<Files>();
    if let Ok(v) = f.read(path) {
        let mut pending = f.pending.lock().unwrap();
        if pending.0 {
            let _ = app.emit_to("main", "file-opened", v);
        } else {
            pending.1.push(v)
        }
    }
}
fn launch(app: &AppHandle, args: impl Iterator<Item = String>, cwd: &Path) {
    if let Some(p) = args.skip(1).find(|a| !a.starts_with('-')) {
        opened(app, cwd.join(p))
    }
}
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let u = tauri::Url::parse(&url).map_err(err)?;
    if u.scheme() != "https" || u.host().is_none() {
        return Err("Only HTTPS links can open.".into());
    }
    open::that(u.as_str()).map_err(err)
}
#[tauri::command]
fn set_fullscreen(window: tauri::Window, on: bool) -> Result<(), String> {
    window.set_fullscreen(on).map_err(err)
}
/// The page has written all that was waiting
#[tauri::command]
fn close(w: tauri::WebviewWindow) {
    let _ = w.destroy();
}

fn main() {
    tauri::Builder::default()
        .on_window_event(|w, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // The page may still have to write the last words of a conversation. One that hangs does not keep the window open
                api.prevent_close();
                let _ = w.emit("closing", ());
                let w = w.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1500));
                    let _ = w.destroy();
                });
            }
        })
        .manage(Files::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            launch(app, args.into_iter(), Path::new(&cwd));
        }))
        .setup(|app| {
            let h = app.handle().clone();
            let studio = tauri::async_runtime::block_on(Studio::start(move |call| {
                let _ = h.emit_to("main", "agents-call", call);
            }))?;
            app.manage(studio);
            launch(app.handle(), std::env::args(), &std::env::current_dir()?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            agents_list,
            agents_offer,
            agents_ask,
            agents_stop,
            agents_reply,
            agents_address,
            agents_setup,
            agents_enter,
            agents_cancel,
            agents_services,
            key_get,
            key_set,
            folder_pick,
            file_open,
            file_save,
            file_pending,
            open_url,
            close,
            set_fullscreen
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Studio")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { ref urls } = event {
                for url in urls {
                    if let Ok(p) = url.to_file_path() {
                        opened(app, p)
                    }
                }
            }
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<Studio>().shutdown()
            }
        })
}
#[test]
fn dialog_grants_only_its_path() {
    let d = tempfile::tempdir().unwrap();
    let f = Files::default();
    let p = d.path().join("a.stem.json");
    assert!(f.save(p.clone(), "{}".into(), false).is_err());
    assert!(f.save(d.path().join("b.txt"), "".into(), true).is_err());
    f.save(p.clone(), "{}".into(), true).unwrap();
    f.save(p.clone(), "[]".into(), false).unwrap();
    assert_eq!(f.read(p).unwrap()["text"], "[]");
    assert!(f.save(d.path().join("b.json"), "".into(), false).is_err());
}
