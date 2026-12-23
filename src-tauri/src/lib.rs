mod metrics;
mod weights;

use std::net::TcpStream;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{Manager, RunEvent};

const MODEL: &str = "mannix/llama3.1-8b-lexi";
const NO_WINDOW: u32 = 0x0800_0000;

// Holds the server only if STELLA started it
struct Server(Mutex<Option<Child>>);

fn ollama(args: &[&str]) -> Command {
    let mut command = Command::new("ollama");
    command.args(args).creation_flags(NO_WINDOW);
    command
}

// Saves a chat as a Markdown file in Downloads
#[tauri::command]
fn export_chat(app: tauri::AppHandle, name: String, text: String) -> Result<String, String> {
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect();
    let stamp = std::time::UNIX_EPOCH.elapsed().map_err(|e| e.to_string())?.as_secs();
    let folder = app.path().download_dir().map_err(|e| e.to_string())?;
    let file = folder.join(format!("STELLA {} {stamp}.md", safe.trim()));
    std::fs::write(&file, text).map_err(|e| e.to_string())?;
    Ok(file.display().to_string())
}

#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> tauri::Result<bool> {
    let full = !window.is_fullscreen()?;
    window.set_fullscreen(full)?;
    Ok(full)
}

// Runs the same cleanup as closing the window
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let running = TcpStream::connect("127.0.0.1:11434").is_ok();
    let child = if running { None } else { ollama(&["serve"]).spawn().ok() };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![weights::layer_weights, metrics::metrics, export_chat, toggle_fullscreen, quit])
        .manage(metrics::Monitor::new())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                window.maximize()?;
            }
            Ok(())
        })
        .manage(Server(Mutex::new(child)))
        .build(tauri::generate_context!())
        .expect("error while building STELLA")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                let _ = ollama(&["stop", MODEL]).status(); // free the memory
                if let Some(mut child) = app.state::<Server>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}
