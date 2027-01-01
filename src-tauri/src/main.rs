#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[derive(serde::Serialize)]
struct Reply {
    message: String,
}

#[tauri::command]
fn greet(name: String) -> Result<Reply, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a name to check the connection.".into());
    }
    if name.chars().count() > 80 {
        return Err("Use a name of at most 80 characters.".into());
    }
    Ok(Reply {
        message: format!("Hello, {name}! The native connection is working."),
    })
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("Failed to run Lens");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greet_returns_trimmed_name() {
        assert_eq!(
            greet("  Lens  ".into()).unwrap().message,
            "Hello, Lens! The native connection is working."
        );
    }

    #[test]
    fn greet_rejects_empty_and_overlong_names() {
        assert!(greet("  ".into()).is_err());
        assert!(greet("?".repeat(81)).is_err());
        assert!(greet("?".repeat(80)).is_ok());
    }
}
