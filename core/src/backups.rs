use crate::info::parse_properties;
use crate::{BackupEntry, BackupKind, BackupOverview, BackupProgress, BackupSettings};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const SETTINGS_FILE_NAME: &str = "backups_settings.json";
const INDEX_FILE_NAME: &str = ".backups_index.json";
const DEFAULT_BACKUP_DIR_NAME: &str = "backups";
const CONFIG_FILES: &[&str] = &[
    "server.properties",
    "ops.json",
    "whitelist.json",
    "banned-players.json",
    "banned-ips.json",
];

fn settings_path(server_dir: &Path) -> PathBuf {
    server_dir.join(".cache").join(SETTINGS_FILE_NAME)
}

pub fn load_settings(server_dir: &Path) -> BackupSettings {
    let path = settings_path(server_dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return BackupSettings::default();
    };
    let mut settings: BackupSettings = serde_json::from_str(&raw).unwrap_or_default();
    normalize_settings(&mut settings);
    settings
}

pub fn save_settings(
    server_dir: &Path,
    mut settings: BackupSettings,
) -> Result<BackupSettings, String> {
    normalize_settings(&mut settings);
    let path = settings_path(server_dir);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear el directorio de caché: {e}"))?;
    }
    let json = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("Error serializando configuración de backups: {e}"))?;
    crate::fs_utils::atomic_write(&path, json.as_bytes())?;
    Ok(settings)
}

fn normalize_settings(settings: &mut BackupSettings) {
    settings.interval_minutes = settings.interval_minutes.clamp(5, 1440);
    if let Some(gb) = settings.max_total_gb {
        if gb.is_nan() || gb < 0.0 {
            settings.max_total_gb = Some(0.0);
        }
    }
    if let Some(dir) = settings.custom_dir.take() {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            settings.custom_dir = Some(trimmed.to_string());
        }
    }
}

pub fn resolve_world_name(server_dir: &Path) -> String {
    let props = parse_properties(&server_dir.join("server.properties"));
    let raw = props
        .get("level-name")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("world");
    if raw.contains("..") || raw.contains('/') || raw.contains('\\') {
        "world".to_string()
    } else {
        raw.to_string()
    }
}

pub fn resolve_backup_dir(server_dir: &Path, settings: &BackupSettings) -> PathBuf {
    if let Some(custom) = &settings.custom_dir {
        let path = PathBuf::from(custom);
        if path.is_absolute() {
            return path;
        }
        return server_dir.join(path);
    }
    server_dir.join(DEFAULT_BACKUP_DIR_NAME)
}

fn index_path(backup_dir: &Path) -> PathBuf {
    backup_dir.join(INDEX_FILE_NAME)
}

fn load_index(backup_dir: &Path) -> HashMap<String, BackupEntry> {
    let path = index_path(backup_dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return HashMap::new();
    };
    let entries: Vec<BackupEntry> = serde_json::from_str(&raw).unwrap_or_default();
    entries.into_iter().map(|e| (e.file_name.clone(), e)).collect()
}

fn save_index(backup_dir: &Path, index: &HashMap<String, BackupEntry>) {
    if fs::create_dir_all(backup_dir).is_err() {
        return;
    }
    let mut entries: Vec<&BackupEntry> = index.values().collect();
    entries.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.id.cmp(&a.id)));
    if let Ok(json) = serde_json::to_string_pretty(&entries) {
        let path = index_path(backup_dir);
        let _ = crate::fs_utils::atomic_write(&path, json.as_bytes());
    }
}

fn validate_backup_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed.to_ascii_lowercase().ends_with(".zip")
    {
        return Err("Identificador de backup no válido.".to_string());
    }
    Ok(trimmed.to_string())
}

fn sanitize_label_for_filename(label: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in label.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch == ' ') && !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 32 {
            break;
        }
    }
    out.trim_matches('-').to_string()
}

fn kind_slug(kind: BackupKind) -> &'static str {
    match kind {
        BackupKind::Manual => "manual",
        BackupKind::Auto => "auto",
        BackupKind::OnStop => "onstop",
        BackupKind::PreRestart => "prerestart",
        BackupKind::PreRestore => "prerestore",
    }
}

pub fn list_backups(backup_dir: &Path, fallback_world_name: &str) -> Vec<BackupEntry> {
    let mut index = load_index(backup_dir);
    let mut seen = HashSet::new();
    let mut entries = Vec::new();

    if let Ok(read_dir) = fs::read_dir(backup_dir) {
        for item in read_dir.flatten() {
            let path = item.path();
            if !path.is_file() {
                continue;
            }
            let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !file_name.to_ascii_lowercase().ends_with(".zip") {
                continue;
            }
            let meta = match fs::metadata(&path) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let size_bytes = meta.len();
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);

            seen.insert(file_name.to_string());
            let mut entry = index.remove(file_name).unwrap_or_else(|| BackupEntry {
                id: file_name.to_string(),
                file_name: file_name.to_string(),
                label: None,
                kind: BackupKind::Manual,
                created_at: mtime,
                size_bytes,
                world_name: fallback_world_name.to_string(),
                includes_configs: false,
                pinned: false,
            });
            entry.size_bytes = size_bytes;
            if entry.created_at == 0 {
                entry.created_at = mtime;
            }
            entries.push(entry);
        }
    }

    entries.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.id.cmp(&a.id)));

    let updated_index: HashMap<String, BackupEntry> = entries
        .iter()
        .filter(|e| seen.contains(&e.file_name))
        .map(|e| (e.file_name.clone(), e.clone()))
        .collect();
    if !updated_index.is_empty() || index_path(backup_dir).is_file() {
        save_index(backup_dir, &updated_index);
    }

    entries
}

pub fn build_overview(server_dir: &Path, status: BackupProgress) -> BackupOverview {
    let settings = load_settings(server_dir);
    let world_name = resolve_world_name(server_dir);
    let backup_dir = resolve_backup_dir(server_dir, &settings);
    let backups = list_backups(&backup_dir, &world_name);
    let total_size_bytes = backups.iter().map(|b| b.size_bytes).sum();
    BackupOverview {
        settings,
        backup_dir: backup_dir.to_string_lossy().to_string(),
        world_name,
        backups,
        total_size_bytes,
        status,
    }
}

pub fn create_backup_archive(
    server_dir: &Path,
    backup_dir: &Path,
    world_name: &str,
    kind: BackupKind,
    label: Option<&str>,
    include_configs: bool,
) -> Result<BackupEntry, String> {
    let world_dir = server_dir.join(world_name);
    if !world_dir.is_dir() {
        return Err(format!(
            "No se encontró la carpeta del mundo '{world_name}'."
        ));
    }

    fs::create_dir_all(backup_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de backups: {e}"))?;

    let stamp = local_timestamp_slug();
    let clean_label = label
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let label_slug = clean_label
        .as_deref()
        .map(sanitize_label_for_filename)
        .filter(|s| !s.is_empty());

    let file_name = match &label_slug {
        Some(slug) => format!("{world_name}_{stamp}_{}_{slug}.zip", kind_slug(kind)),
        None => format!("{world_name}_{stamp}_{}.zip", kind_slug(kind)),
    };

    let final_path = backup_dir.join(&file_name);
    let tmp_path = backup_dir.join(format!("{file_name}.tmp"));

    let backup_dir_canon = fs::canonicalize(backup_dir).ok();

    let result = (|| -> Result<u64, String> {
        let file = File::create(&tmp_path)
            .map_err(|e| format!("No se pudo crear el archivo temporal de backup: {e}"))?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        add_directory_recursive(
            &mut zip,
            &world_dir,
            server_dir,
            backup_dir_canon.as_deref(),
            options,
            true,
        )?;

        if include_configs {
            for cfg_file in CONFIG_FILES {
                let p = server_dir.join(cfg_file);
                if p.is_file() {
                    add_file_to_zip(&mut zip, &p, cfg_file, options)?;
                }
            }
            let config_dir = server_dir.join("config");
            if config_dir.is_dir() {
                add_directory_recursive(
                    &mut zip,
                    &config_dir,
                    server_dir,
                    backup_dir_canon.as_deref(),
                    options,
                    false,
                )?;
            }
        }

        let mut finished = zip
            .finish()
            .map_err(|e| format!("Error finalizando archivo ZIP: {e}"))?;
        finished
            .flush()
            .map_err(|e| format!("Error volcando archivo ZIP a disco: {e}"))?;
        drop(finished);

        fs::rename(&tmp_path, &final_path)
            .map_err(|e| format!("No se pudo guardar el backup final: {e}"))?;

        let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        Ok(size)
    })();

    let size_bytes = match result {
        Ok(size) => size,
        Err(err) => {
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }
    };

    let entry = BackupEntry {
        id: file_name.clone(),
        file_name: file_name.clone(),
        label: clean_label,
        kind,
        created_at: unix_now_secs(),
        size_bytes,
        world_name: world_name.to_string(),
        includes_configs: include_configs,
        // Manual backups are pinned by default so automatic rotation never deletes them unexpectedly.
        pinned: kind == BackupKind::Manual,
    };

    let mut index = load_index(backup_dir);
    index.insert(file_name, entry.clone());
    save_index(backup_dir, &index);

    Ok(entry)
}

fn add_directory_recursive(
    zip: &mut ZipWriter<File>,
    dir: &Path,
    base_dir: &Path,
    skip_canon_dir: Option<&Path>,
    options: SimpleFileOptions,
    skip_session_lock: bool,
) -> Result<(), String> {
    if let Some(skip) = skip_canon_dir {
        if let Ok(canon) = fs::canonicalize(dir) {
            if canon == skip || canon.starts_with(skip) {
                return Ok(());
            }
        }
    }

    let read_dir = fs::read_dir(dir)
        .map_err(|e| format!("No se pudo leer el directorio {:?}: {e}", dir))?;

    for item in read_dir {
        let item = match item {
            Ok(i) => i,
            Err(_) => continue,
        };
        let path = item.path();
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();

        if skip_session_lock && file_name.eq_ignore_ascii_case("session.lock") {
            continue;
        }

        if path.is_dir() {
            add_directory_recursive(zip, &path, base_dir, skip_canon_dir, options, skip_session_lock)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(base_dir)
                .map_err(|e| format!("Error calculando ruta relativa de {:?}: {e}", path))?;
            let zip_path = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            add_file_to_zip(zip, &path, &zip_path, options)?;
        }
    }

    Ok(())
}

fn add_file_to_zip(
    zip: &mut ZipWriter<File>,
    path: &Path,
    zip_path: &str,
    options: SimpleFileOptions,
) -> Result<(), String> {
    zip.start_file(zip_path, options)
        .map_err(|e| format!("Error añadiendo '{zip_path}' al ZIP: {e}"))?;
    let mut f = File::open(path).map_err(|e| format!("No se pudo abrir {:?}: {e}", path))?;
    io::copy(&mut f, zip).map_err(|e| format!("Error comprimiendo '{zip_path}': {e}"))?;
    Ok(())
}

pub fn apply_rotation(
    backup_dir: &Path,
    world_name: &str,
    settings: &BackupSettings,
    protect_ids: &[String],
) -> usize {
    if settings.max_backups.is_none() && settings.max_total_gb.is_none() {
        return 0;
    }

    let mut backups = list_backups(backup_dir, world_name);
    // Oldest first for pruning
    backups.sort_by(|a, b| a.created_at.cmp(&b.created_at).then_with(|| a.id.cmp(&b.id)));

    let max_bytes = settings
        .max_total_gb
        .map(|gb| (gb.max(0.0) * 1024.0 * 1024.0 * 1024.0) as u64);

    let mut total_count = backups.len();
    let mut total_bytes: u64 = backups.iter().map(|b| b.size_bytes).sum();
    let mut deleted = 0usize;
    let mut index = load_index(backup_dir);

    for entry in backups {
        let over_count = settings
            .max_backups
            .map(|max| total_count > max as usize)
            .unwrap_or(false);
        let over_size = max_bytes.map(|max| total_bytes > max).unwrap_or(false);
        if !over_count && !over_size {
            break;
        }
        if entry.pinned {
            continue;
        }
        // Only protect the newly created archive (and any explicitly protected target, e.g. restore source)
        // when the limit allows at least one backup.
        let zero_limit = settings.max_backups == Some(0) || max_bytes == Some(0);
        if !zero_limit && protect_ids.iter().any(|p| p == &entry.id) {
            continue;
        }

        let path = backup_dir.join(&entry.file_name);
        if fs::remove_file(&path).is_ok() {
            index.remove(&entry.file_name);
            total_count = total_count.saturating_sub(1);
            total_bytes = total_bytes.saturating_sub(entry.size_bytes);
            deleted += 1;
        }
    }

    if deleted > 0 {
        save_index(backup_dir, &index);
    }

    deleted
}

pub fn delete_backup(backup_dir: &Path, id: &str) -> Result<(), String> {
    let valid_id = validate_backup_id(id)?;
    let path = backup_dir.join(&valid_id);
    if !path.is_file() {
        return Err(format!("No se encontró el backup '{valid_id}'."));
    }
    fs::remove_file(&path).map_err(|e| format!("No se pudo eliminar el backup: {e}"))?;
    let mut index = load_index(backup_dir);
    index.remove(&valid_id);
    save_index(backup_dir, &index);
    Ok(())
}

pub fn toggle_pin(backup_dir: &Path, id: &str, fallback_world_name: &str) -> Result<BackupEntry, String> {
    let valid_id = validate_backup_id(id)?;
    let entries = list_backups(backup_dir, fallback_world_name);
    let mut target = entries
        .into_iter()
        .find(|e| e.id == valid_id)
        .ok_or_else(|| format!("No se encontró el backup '{valid_id}'."))?;
    target.pinned = !target.pinned;

    let mut index = load_index(backup_dir);
    index.insert(valid_id, target.clone());
    save_index(backup_dir, &index);
    Ok(target)
}

pub fn restore_backup_archive(
    server_dir: &Path,
    backup_dir: &Path,
    id: &str,
    default_world_name: &str,
) -> Result<BackupEntry, String> {
    let valid_id = validate_backup_id(id)?;
    let zip_path = backup_dir.join(&valid_id);
    if !zip_path.is_file() {
        return Err(format!("No se encontró el backup '{valid_id}'."));
    }

    let entries = list_backups(backup_dir, default_world_name);
    let entry = entries
        .into_iter()
        .find(|e| e.id == valid_id)
        .ok_or_else(|| format!("No se encontró el backup '{valid_id}'."))?;

    let target_world_name = if entry.world_name.trim().is_empty()
        || entry.world_name.contains('/')
        || entry.world_name.contains('\\')
        || entry.world_name.contains("..")
    {
        default_world_name.to_string()
    } else {
        entry.world_name.clone()
    };

    let file = File::open(&zip_path)
        .map_err(|e| format!("No se pudo abrir el archivo de backup: {e}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("El archivo de backup está dañado o no es un ZIP válido: {e}"))?;

    // Validate zip contains safe paths and at least one file.
    if archive.is_empty() {
        return Err("El archivo de backup está vacío.".to_string());
    }

    let staging_dir = server_dir.join(".cache").join(format!("restore_staging_{}", unix_now_secs()));
    let _ = fs::remove_dir_all(&staging_dir);
    fs::create_dir_all(&staging_dir)
        .map_err(|e| format!("No se pudo crear carpeta temporal de restauración: {e}"))?;

    let extract_res = (|| -> Result<(), String> {
        for i in 0..archive.len() {
            let mut zfile = archive
                .by_index(i)
                .map_err(|e| format!("Error leyendo entrada del ZIP: {e}"))?;
            let Some(enclosed) = zfile.enclosed_name() else {
                return Err("El archivo de backup contiene una ruta insegura.".to_string());
            };
            let out_path = staging_dir.join(enclosed);
            if zfile.is_dir() {
                fs::create_dir_all(&out_path)
                    .map_err(|e| format!("No se pudo crear directorio {:?}: {e}", out_path))?;
            } else {
                if let Some(parent) = out_path.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("No se pudo crear directorio {:?}: {e}", parent))?;
                }
                let mut out_file = File::create(&out_path)
                    .map_err(|e| format!("No se pudo crear archivo {:?}: {e}", out_path))?;
                io::copy(&mut zfile, &mut out_file)
                    .map_err(|e| format!("Error extrayendo {:?}: {e}", out_path))?;
            }
        }
        Ok(())
    })();

    if let Err(err) = extract_res {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(err);
    }

    let staged_world = staging_dir.join(&target_world_name);
    if !staged_world.is_dir() {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "El backup no contiene la carpeta del mundo '{target_world_name}'."
        ));
    }

    let dest_world = server_dir.join(&target_world_name);
    let old_world_tmp = server_dir.join(format!("{target_world_name}.restore_old"));
    let _ = fs::remove_dir_all(&old_world_tmp);

    if dest_world.exists() {
        fs::rename(&dest_world, &old_world_tmp)
            .map_err(|e| {
                let _ = fs::remove_dir_all(&staging_dir);
                format!("No se pudo apartar el mundo actual (¿está abierto o bloqueado?): {e}")
            })?;
    }

    if let Err(e) = fs::rename(&staged_world, &dest_world) {
        // Attempt rollback
        if old_world_tmp.exists() {
            let _ = fs::rename(&old_world_tmp, &dest_world);
        }
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!("No se pudo restaurar la carpeta del mundo: {e}"));
    }

    // Restore optional config files if present in staging
    for cfg_file in CONFIG_FILES {
        let staged_cfg = staging_dir.join(cfg_file);
        if staged_cfg.is_file() {
            let _ = fs::copy(&staged_cfg, server_dir.join(cfg_file));
        }
    }
    let staged_config_dir = staging_dir.join("config");
    if staged_config_dir.is_dir() {
        let _ = copy_dir_recursive(&staged_config_dir, &server_dir.join("config"));
    }

    let _ = fs::remove_dir_all(&old_world_tmp);
    let _ = fs::remove_dir_all(&staging_dir);

    Ok(entry)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dst_path = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dst_path)?;
        } else {
            fs::copy(entry.path(), dst_path)?;
        }
    }
    Ok(())
}

pub fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(windows)]
fn local_timestamp_slug() -> String {
    #[repr(C)]
    struct SystemTimeWin {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        milliseconds: u16,
    }
    extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
    }
    let mut st = SystemTimeWin {
        year: 0,
        month: 0,
        day_of_week: 0,
        day: 0,
        hour: 0,
        minute: 0,
        second: 0,
        milliseconds: 0,
    };
    unsafe {
        GetLocalTime(&mut st);
    }
    format!(
        "{:04}-{:02}-{:02}_{:02}-{:02}-{:02}",
        st.year, st.month, st.day, st.hour, st.minute, st.second
    )
}

#[cfg(not(windows))]
fn local_timestamp_slug() -> String {
    format!("{}", unix_now_secs())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_label_strips_symbols() {
        assert_eq!(sanitize_label_for_filename("Antes de Boss!!"), "antes-de-boss");
        assert_eq!(sanitize_label_for_filename("  ___  "), "");
        assert_eq!(sanitize_label_for_filename("pre_update 1.21"), "pre-update-1-21");
    }

    #[test]
    fn validate_backup_id_rejects_traversal() {
        assert!(validate_backup_id("../evil.zip").is_err());
        assert!(validate_backup_id("a/b.zip").is_err());
        assert!(validate_backup_id("not-a-zip.tar").is_err());
        assert!(validate_backup_id("world_2026-12-29_22-00-00_manual.zip").is_ok());
    }
}
