use std::fs;
use std::path::Path;

/// Writes `bytes` to `path` via a sibling temporary file followed by rename
/// (with copy+remove fallback for filesystems/platforms where rename fails across locks).
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear el directorio {}: {e}", parent.display()))?;
    }

    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let tmp_path = path.with_file_name(format!(".{file_name}.tmp"));

    fs::write(&tmp_path, bytes)
        .map_err(|e| format!("No se pudo escribir archivo temporal: {e}"))?;

    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        fs::copy(&tmp_path, path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!(
                "No se pudo guardar {}: {rename_err} / {e}",
                path.display()
            )
        })?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(())
}
