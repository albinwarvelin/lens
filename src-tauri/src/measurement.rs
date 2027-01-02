//! Disposable synthetic benchmark snapshots. Not a project persistence API.
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

const MAX_BYTES: usize = 8 * 1024 * 1024;
static NEXT_FILE: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
pub struct Store(Arc<Mutex<Option<PathBuf>>>);

fn save_snapshot(last: &Mutex<Option<PathBuf>>, document: &str) -> Result<(), String> {
    if document.len() > MAX_BYTES {
        return Err("Synthetic snapshot exceeds the benchmark limit".into());
    }
    let mut last = last.lock().map_err(|_| "Snapshot lock failed")?;
    let path = std::env::temp_dir().join(format!(
        "lens-synthetic-{}-{}.json",
        std::process::id(),
        NEXT_FILE.fetch_add(1, Ordering::Relaxed)
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(document.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    *last = Some(path);
    Ok(())
}

#[tauri::command]
pub async fn save(store: tauri::State<'_, Store>, document: String) -> Result<(), String> {
    let last = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || save_snapshot(&last, &document))
        .await
        .map_err(|e| e.to_string())?
}

fn reopen_snapshot(last: &Mutex<Option<PathBuf>>) -> Result<String, String> {
    let last = last.lock().map_err(|_| "Snapshot lock failed")?;
    let path = last
        .as_ref()
        .ok_or("No benchmark snapshot has been saved")?;
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    if metadata.len() > MAX_BYTES as u64 {
        return Err("Snapshot exceeds the benchmark limit".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reopen(store: tauri::State<'_, Store>) -> Result<String, String> {
    let last = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || reopen_snapshot(&last))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_preserves_bytes_and_rejects_oversize_without_losing_previous_save() {
        let last = Mutex::new(None);
        assert!(reopen_snapshot(&last).is_err());
        let source = r#"{"text":"å ∑ \\frac{a}{b}"}"#;
        save_snapshot(&last, source).unwrap();
        let path = last.lock().unwrap().clone().unwrap();
        assert_eq!(reopen_snapshot(&last).unwrap(), source);
        assert!(save_snapshot(&last, &"x".repeat(MAX_BYTES + 1)).is_err());
        assert_eq!(reopen_snapshot(&last).unwrap(), source);
        fs::remove_file(path).unwrap();
    }
}
