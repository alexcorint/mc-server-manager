use crate::{ModConfigDiscovery, ModConfigFileContent, ModConfigFileInfo};
use flate2::read::DeflateDecoder;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const ALLOWED_EXTENSIONS: &[&str] = &["toml", "json", "jsonc", "properties", "cfg", "yml", "yaml"];

/// Discovers configuration files matching a mod jar inside `config/`, `defaultconfigs/`,
/// and `world/serverconfig/`.
pub fn discover_mod_configs(
    server_dir: &Path,
    jar_file_name: &str,
    slug: Option<&str>,
) -> ModConfigDiscovery {
    let jar_path = server_dir.join("mods").join(jar_file_name);
    let mod_id = extract_mod_id_from_jar(&jar_path);

    let mut prefixes: Vec<String> = Vec::new();
    let mut seen_prefix: HashSet<String> = HashSet::new();
    let mut push_prefix = |raw: &str| {
        let p = raw.trim().to_ascii_lowercase();
        if p.len() >= 2 && seen_prefix.insert(p.clone()) {
            prefixes.push(p);
        }
    };

    if let Some(id) = mod_id.as_deref() {
        push_prefix(id);
    }
    if let Some(s) = slug {
        push_prefix(s);
        if s.contains('-') {
            push_prefix(&s.replace('-', "_"));
        }
    }
    if let Some(stem) = derive_jar_prefix(jar_file_name) {
        push_prefix(&stem);
    }

    let mut files: Vec<ModConfigFileInfo> = Vec::new();
    let mut seen_rel: HashSet<String> = HashSet::new();

    let scopes = [
        ("config", server_dir.join("config")),
        ("serverconfig", server_dir.join("world").join("serverconfig")),
        ("defaultconfigs", server_dir.join("defaultconfigs")),
    ];

    for (scope, dir) in scopes {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let entry_name = entry.file_name().to_string_lossy().to_string();
            let entry_lower = entry_name.to_ascii_lowercase();

            if path.is_file() {
                if !is_allowed_config_file(&path) {
                    continue;
                }
                if name_matches_any_prefix(&entry_lower, &prefixes) {
                    push_file_info(server_dir, &path, scope, None, &mut seen_rel, &mut files);
                }
            } else if path.is_dir() && dir_matches_any_prefix(&entry_lower, &prefixes) {
                collect_dir_config_files(
                    server_dir,
                    &path,
                    scope,
                    &entry_name,
                    0,
                    &mut seen_rel,
                    &mut files,
                );
            }
        }
    }

    files.sort_by(|a, b| {
        a.scope
            .cmp(&b.scope)
            .then_with(|| a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()))
    });

    ModConfigDiscovery { mod_id, files }
}

fn collect_dir_config_files(
    server_dir: &Path,
    dir: &Path,
    scope: &str,
    rel_prefix: &str,
    depth: usize,
    seen_rel: &mut HashSet<String>,
    out: &mut Vec<ModConfigFileInfo>,
) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let display = format!("{rel_prefix}/{name}");
        if path.is_file() && is_allowed_config_file(&path) {
            push_file_info(server_dir, &path, scope, Some(display), seen_rel, out);
        } else if path.is_dir() {
            collect_dir_config_files(server_dir, &path, scope, &display, depth + 1, seen_rel, out);
        }
    }
}

fn push_file_info(
    server_dir: &Path,
    path: &Path,
    scope: &str,
    display_name: Option<String>,
    seen_rel: &mut HashSet<String>,
    out: &mut Vec<ModConfigFileInfo>,
) {
    let Ok(rel) = path.strip_prefix(server_dir) else {
        return;
    };
    let rel_path = rel.to_string_lossy().replace('\\', "/");
    if !seen_rel.insert(rel_path.clone()) {
        return;
    }
    let file_name = display_name
        .unwrap_or_else(|| path.file_name().unwrap_or_default().to_string_lossy().to_string());
    let format = detect_format(path);
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    out.push(ModConfigFileInfo {
        rel_path,
        file_name,
        format,
        scope: scope.to_string(),
        size,
    });
}

fn detect_format(path: &Path) -> String {
    match path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .as_deref()
    {
        Some("toml") => "toml".to_string(),
        Some("json") => "json".to_string(),
        Some("jsonc") => "jsonc".to_string(),
        Some("properties") | Some("cfg") => "properties".to_string(),
        _ => "text".to_string(),
    }
}

fn is_allowed_config_file(path: &Path) -> bool {
    let Some(ext) = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()) else {
        return false;
    };
    ALLOWED_EXTENSIONS.contains(&ext.as_str())
}

fn dir_matches_any_prefix(dir_lower: &str, prefixes: &[String]) -> bool {
    let dir_compact = dir_lower.replace(['-', '_'], "");
    prefixes.iter().any(|p| {
        if dir_lower == p {
            return true;
        }
        let p_compact = p.replace(['-', '_'], "");
        p_compact.len() >= 4 && dir_compact == p_compact
    })
}

fn name_matches_any_prefix(file_lower: &str, prefixes: &[String]) -> bool {
    let stem = file_lower
        .rsplit_once('.')
        .map(|(s, _)| s)
        .unwrap_or(file_lower);

    for p in prefixes {
        if stem == p {
            return true;
        }
        if let Some(rest) = stem.strip_prefix(p.as_str()) {
            if rest.starts_with('-') || rest.starts_with('_') || rest.starts_with('.') {
                // Avoid matching e.g. `jei` to `jei_structures-local.toml` only when `rest` is a clear suffix?
                // Actually keep known config suffixes high-priority and allow exact prefix matches like `ae2-common`.
                let after_sep = &rest[1..];
                if after_sep.starts_with("common")
                    || after_sep.starts_with("server")
                    || after_sep.starts_with("client")
                    || after_sep.starts_with("local")
                    || after_sep.starts_with("synced")
                    || after_sep.starts_with("mixin")
                    || after_sep.starts_with("startup")
                    || after_sep.starts_with("config")
                    || after_sep.starts_with("general")
                {
                    return true;
                }
            }
        }
    }
    false
}

fn derive_jar_prefix(file_name: &str) -> Option<String> {
    let without_disabled = file_name.strip_suffix(".disabled").unwrap_or(file_name);
    let stem = without_disabled.strip_suffix(".jar").unwrap_or(without_disabled);
    let parts: Vec<&str> = stem.split('-').collect();
    let split_idx = parts.iter().position(|seg| {
        let mut chars = seg.chars();
        match chars.next() {
            Some(c) if c.is_ascii_digit() => true,
            Some('v') | Some('V') => chars.next().is_some_and(|n| n.is_ascii_digit()),
            _ => false,
        }
    });
    let raw = match split_idx {
        Some(idx) if idx > 0 => parts[..idx]
            .iter()
            .filter(|s| {
                let l = s.to_ascii_lowercase();
                l != "neoforge" && l != "forge" && l != "fabric" && l != "mc"
            })
            .copied()
            .collect::<Vec<_>>()
            .join("_"),
        _ => return None,
    };
    if raw.is_empty() {
        None
    } else {
        Some(raw.to_ascii_lowercase())
    }
}

/// Resolves a relative config path safely inside allowed config directories.
fn resolve_safe_config_path(server_dir: &Path, rel_path: &str) -> Result<PathBuf, String> {
    if rel_path.contains("..") || Path::new(rel_path).is_absolute() {
        return Err("Ruta de configuración no válida.".to_string());
    }
    let normalized = rel_path.replace('\\', "/");
    let candidate = server_dir.join(normalized);
    let canon_target = fs::canonicalize(&candidate)
        .map_err(|e| format!("No se encontró el archivo de configuración: {e}"))?;

    let allowed_roots = [
        server_dir.join("config"),
        server_dir.join("world").join("serverconfig"),
        server_dir.join("defaultconfigs"),
    ];

    let inside_allowed = allowed_roots.iter().any(|root| {
        fs::canonicalize(root)
            .map(|r| canon_target.starts_with(&r))
            .unwrap_or(false)
    });

    if !inside_allowed {
        return Err("Acceso denegado fuera de los directorios de configuración.".to_string());
    }
    if !canon_target.is_file() {
        return Err("La ruta indicada no es un archivo.".to_string());
    }

    Ok(canon_target)
}

pub fn read_mod_config_file(
    server_dir: &Path,
    rel_path: &str,
) -> Result<ModConfigFileContent, String> {
    let target = resolve_safe_config_path(server_dir, rel_path)?;
    let raw = fs::read_to_string(&target)
        .map_err(|e| format!("No se pudo leer {rel_path}: {e}"))?;
    let file_name = target
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let format = detect_format(&target);
    Ok(ModConfigFileContent {
        rel_path: rel_path.replace('\\', "/"),
        file_name,
        format,
        raw,
    })
}

pub fn write_mod_config_file(
    server_dir: &Path,
    rel_path: &str,
    raw: &str,
) -> Result<ModConfigFileContent, String> {
    let target = resolve_safe_config_path(server_dir, rel_path)?;
    let format = detect_format(&target);

    // Basic validation for strict JSON before writing
    if format == "json" {
        serde_json::from_str::<serde_json::Value>(raw)
            .map_err(|e| format!("JSON inválido: {e}"))?;
    }

    crate::fs_utils::atomic_write(&target, raw.as_bytes())?;

    read_mod_config_file(server_dir, rel_path)
}

/// Extracts `modId` from `META-INF/neoforge.mods.toml` or `META-INF/mods.toml` inside a jar file.
fn extract_mod_id_from_jar(jar_path: &Path) -> Option<String> {
    let content = read_zip_text_entry(jar_path, "META-INF/neoforge.mods.toml")
        .or_else(|| read_zip_text_entry(jar_path, "META-INF/mods.toml"))?;
    parse_mod_id_from_mods_toml(&content)
}

fn parse_mod_id_from_mods_toml(toml_text: &str) -> Option<String> {
    let mut in_mods_block = false;
    for line in toml_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if trimmed == "[[mods]]" {
            in_mods_block = true;
            continue;
        }
        if trimmed.starts_with('[') && in_mods_block {
            break;
        }
        if in_mods_block {
            if let Some((k, v)) = trimmed.split_once('=') {
                if k.trim() == "modId" {
                    let val = v.split('#').next().unwrap_or("").trim();
                    let unquoted = val.trim_matches('"').trim_matches('\'');
                    if !unquoted.is_empty() {
                        return Some(unquoted.to_string());
                    }
                }
            }
        }
    }
    None
}

/// Minimal read-only ZIP entry reader supporting Stored (0) and Deflate (8) methods.
fn read_zip_text_entry(zip_path: &Path, target_name: &str) -> Option<String> {
    let mut file = File::open(zip_path).ok()?;
    let file_len = file.metadata().ok()?.len();

    // Locate End of Central Directory (EOCD) signature within the last 64KB + 22 bytes.
    let search_size = file_len.min(65557);
    file.seek(SeekFrom::Start(file_len - search_size)).ok()?;
    let mut tail = vec![0u8; search_size as usize];
    file.read_exact(&mut tail).ok()?;

    let eocd_pos = tail
        .windows(4)
        .rposition(|w| w == [0x50, 0x4b, 0x05, 0x06])?;
    if eocd_pos + 22 > tail.len() {
        return None;
    }

    let cd_size = read_u32_le(&tail, eocd_pos + 12)? as u64;
    let cd_offset = read_u32_le(&tail, eocd_pos + 16)? as u64;

    if cd_offset + cd_size > file_len {
        return None;
    }

    file.seek(SeekFrom::Start(cd_offset)).ok()?;
    let mut cd = vec![0u8; cd_size as usize];
    file.read_exact(&mut cd).ok()?;

    let mut pos = 0usize;
    while pos + 46 <= cd.len() {
        if &cd[pos..pos + 4] != [0x50, 0x4b, 0x01, 0x02] {
            break;
        }
        let method = read_u16_le(&cd, pos + 10)?;
        let comp_size = read_u32_le(&cd, pos + 20)? as u64;
        let name_len = read_u16_le(&cd, pos + 28)? as usize;
        let extra_len = read_u16_le(&cd, pos + 30)? as usize;
        let comment_len = read_u16_le(&cd, pos + 32)? as usize;
        let local_offset = read_u32_le(&cd, pos + 42)? as u64;

        let name_end = pos + 46 + name_len;
        if name_end > cd.len() {
            break;
        }
        let entry_name = std::str::from_utf8(&cd[pos + 46..name_end]).ok()?;
        if entry_name == target_name {
            return read_local_zip_entry(&mut file, local_offset, method, comp_size);
        }
        pos = name_end + extra_len + comment_len;
    }

    None
}

fn read_local_zip_entry(
    file: &mut File,
    local_offset: u64,
    method: u16,
    comp_size: u64,
) -> Option<String> {
    file.seek(SeekFrom::Start(local_offset)).ok()?;
    let mut hdr = [0u8; 30];
    file.read_exact(&mut hdr).ok()?;
    if &hdr[0..4] != [0x50, 0x4b, 0x03, 0x04] {
        return None;
    }
    let name_len = read_u16_le(&hdr, 26)? as u64;
    let extra_len = read_u16_le(&hdr, 28)? as u64;
    file.seek(SeekFrom::Start(local_offset + 30 + name_len + extra_len))
        .ok()?;

    let mut comp_buf = vec![0u8; comp_size as usize];
    file.read_exact(&mut comp_buf).ok()?;

    match method {
        0 => String::from_utf8(comp_buf).ok(),
        8 => {
            let mut decoder = DeflateDecoder::new(&comp_buf[..]);
            let mut out = String::new();
            decoder.read_to_string(&mut out).ok()?;
            Some(out)
        }
        _ => None,
    }
}

fn read_u16_le(buf: &[u8], offset: usize) -> Option<u16> {
    let bytes: [u8; 2] = buf.get(offset..offset + 2)?.try_into().ok()?;
    Some(u16::from_le_bytes(bytes))
}

fn read_u32_le(buf: &[u8], offset: usize) -> Option<u32> {
    let bytes: [u8; 4] = buf.get(offset..offset + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::info::resolve_default_server_dir;

    #[test]
    fn parses_mod_id_from_mods_toml() {
        let sample = r#"
modLoader="javafml"
[[mods]]
modId="sophisticatedbackpacks"
version="3.20.0"
displayName="Sophisticated Backpacks"
"#;
        assert_eq!(
            parse_mod_id_from_mods_toml(sample).as_deref(),
            Some("sophisticatedbackpacks")
        );
    }

    #[test]
    fn discovers_real_configs_on_server() {
        let dir = resolve_default_server_dir();
        let mods = crate::info::scan_mods(&dir);
        let mut matched = 0usize;
        for m in &mods {
            let disc = discover_mod_configs(&dir, &m.file_name, None);
            if !disc.files.is_empty() {
                matched += 1;
            }
        }
        println!("Mods with detected configs: {matched}/{}", mods.len());
        assert!(matched > 0, "Expected at least one mod to have config files");
    }
}
