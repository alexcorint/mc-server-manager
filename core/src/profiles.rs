use crate::info::scan_mods;
use crate::modrinth::{apply_cached_modrinth_metadata, compute_file_sha1};
use crate::{
    LocalProfileInfo, ProfileComparison, ProfileImportResult, ProfileModCompareItem,
    ProfileServerOnlyItem,
};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
struct CurseForgeInstance {
    name: Option<String>,
    #[serde(rename = "gameVersion")]
    game_version: Option<String>,
    #[serde(rename = "baseModLoader")]
    base_mod_loader: Option<CurseForgeLoader>,
}

#[derive(Debug, Deserialize)]
struct CurseForgeLoader {
    name: Option<String>,
}

fn modrinth_profiles_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if cfg!(windows) {
        if let Ok(appdata) = std::env::var("APPDATA") {
            roots.push(PathBuf::from(appdata).join("ModrinthApp").join("profiles"));
        }
    } else if cfg!(target_os = "macos") {
        if let Ok(home) = std::env::var("HOME") {
            roots.push(
                PathBuf::from(home)
                    .join("Library")
                    .join("Application Support")
                    .join("ModrinthApp")
                    .join("profiles"),
            );
        }
    } else if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        roots.push(h.join(".local/share/ModrinthApp/profiles"));
        roots.push(h.join(".var/app/com.modrinth.ModrinthApp/data/ModrinthApp/profiles"));
    }
    roots
}

fn curseforge_instances_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if cfg!(windows) {
        if let Ok(profile) = std::env::var("USERPROFILE") {
            roots.push(
                PathBuf::from(profile)
                    .join("curseforge")
                    .join("minecraft")
                    .join("Instances"),
            );
        }
    } else if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        roots.push(h.join("curseforge/minecraft/Instances"));
        roots.push(h.join("Documents/curseforge/minecraft/Instances"));
    }
    roots
}

fn count_active_jars(mods_dir: &Path) -> usize {
    let Ok(entries) = fs::read_dir(mods_dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|e| {
            let p = e.path();
            p.is_file()
                && e.file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with(".jar")
        })
        .count()
}

fn read_curseforge_meta(profile_dir: &Path) -> (Option<String>, Option<String>, Option<String>) {
    let path = profile_dir.join("minecraftinstance.json");
    let Ok(raw) = fs::read_to_string(path) else {
        return (None, None, None);
    };
    let Ok(inst) = serde_json::from_str::<CurseForgeInstance>(&raw) else {
        return (None, None, None);
    };
    let loader = inst.base_mod_loader.and_then(|l| l.name);
    (inst.name, inst.game_version, loader)
}

/// Discovers local Modrinth App and CurseForge App instances on this machine.
pub fn discover_local_profiles() -> Vec<LocalProfileInfo> {
    let mut out = Vec::new();
    let mut seen_mods_dirs: HashSet<String> = HashSet::new();

    for root in modrinth_profiles_roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let profile_dir = entry.path();
            let mods_dir = profile_dir.join("mods");
            if !profile_dir.is_dir() || !mods_dir.is_dir() {
                continue;
            }
            let mods_str = mods_dir.to_string_lossy().to_string();
            if !seen_mods_dirs.insert(mods_str.clone()) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let mod_count = count_active_jars(&mods_dir);
            out.push(LocalProfileInfo {
                id: format!("modrinth:{mods_str}"),
                name,
                launcher: "modrinth".to_string(),
                profile_dir: profile_dir.to_string_lossy().to_string(),
                mods_dir: mods_str,
                loader: None,
                mc_version: None,
                mod_count,
            });
        }
    }

    for root in curseforge_instances_roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let profile_dir = entry.path();
            let mods_dir = profile_dir.join("mods");
            if !profile_dir.is_dir() || !mods_dir.is_dir() {
                continue;
            }
            let mods_str = mods_dir.to_string_lossy().to_string();
            if !seen_mods_dirs.insert(mods_str.clone()) {
                continue;
            }
            let fallback_name = entry.file_name().to_string_lossy().to_string();
            let (cf_name, mc_version, loader) = read_curseforge_meta(&profile_dir);
            let mod_count = count_active_jars(&mods_dir);
            out.push(LocalProfileInfo {
                id: format!("curseforge:{mods_str}"),
                name: cf_name.unwrap_or(fallback_name),
                launcher: "curseforge".to_string(),
                profile_dir: profile_dir.to_string_lossy().to_string(),
                mods_dir: mods_str,
                loader,
                mc_version,
                mod_count,
            });
        }
    }

    out.sort_by(|a, b| {
        a.launcher
            .cmp(&b.launcher)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

fn parse_simple_jar_name(file_name: &str) -> (String, String) {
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
    match split_idx {
        Some(idx) if idx > 0 => {
            let raw_name = parts[..idx]
                .iter()
                .filter(|s| {
                    let l = s.to_ascii_lowercase();
                    l != "neoforge" && l != "forge" && l != "fabric" && l != "mc"
                })
                .copied()
                .collect::<Vec<_>>()
                .join(" ");
            let name = if raw_name.is_empty() {
                parts[..idx].join(" ")
            } else {
                raw_name.replace('_', " ")
            };
            let version = parts[idx..].join("-");
            (name, version)
        }
        _ => (stem.replace('_', " "), String::new()),
    }
}

fn normalized_key(name: &str) -> String {
    name.to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

/// Compares a source profile's `mods` folder against `server/mods`.
pub fn compare_profile_with_server(
    server_dir: &Path,
    mods_dir_raw: &str,
) -> Result<ProfileComparison, String> {
    let mods_dir = PathBuf::from(mods_dir_raw.trim());
    // Allow either the instance root (auto-append /mods) or the mods folder itself.
    let resolved_mods_dir = if mods_dir.join("mods").is_dir() && !mods_dir.ends_with("mods") {
        mods_dir.join("mods")
    } else {
        mods_dir
    };

    if !resolved_mods_dir.is_dir() {
        return Err(format!(
            "No se encontró la carpeta de mods: {}",
            resolved_mods_dir.display()
        ));
    }

    let server_mods = apply_cached_modrinth_metadata(server_dir, scan_mods(server_dir));
    let mut server_by_sha1: HashMap<String, usize> = HashMap::new();
    let mut server_by_key: HashMap<String, usize> = HashMap::new();

    for (idx, sm) in server_mods.iter().enumerate() {
        if let Some(sha1) = &sm.sha1 {
            server_by_sha1.insert(sha1.clone(), idx);
        } else if let Ok(sha1) = compute_file_sha1(&server_dir.join("mods").join(&sm.file_name)) {
            server_by_sha1.insert(sha1, idx);
        }
        let (parsed_name, _) = parse_simple_jar_name(&sm.file_name);
        server_by_key.insert(normalized_key(&parsed_name), idx);
        server_by_key.insert(normalized_key(&sm.name), idx);
    }

    let mut matched_server_indices: HashSet<usize> = HashSet::new();
    let mut items: Vec<ProfileModCompareItem> = Vec::new();

    let entries = fs::read_dir(&resolved_mods_dir)
        .map_err(|e| format!("No se pudo leer la carpeta de mods: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        if !file_name.to_ascii_lowercase().ends_with(".jar") {
            continue;
        }

        let (parsed_name, parsed_ver) = parse_simple_jar_name(&file_name);
        let sha1 = compute_file_sha1(&path).ok();

        let matched_idx = sha1
            .as_ref()
            .and_then(|h| server_by_sha1.get(h).copied())
            .or_else(|| server_by_key.get(&normalized_key(&parsed_name)).copied());

        if let Some(idx) = matched_idx {
            matched_server_indices.insert(idx);
            let sm = &server_mods[idx];
            let is_exact = sha1.is_some() && sha1.as_deref() == sm.sha1.as_deref();
            let client_only = sm.server_side.as_deref() == Some("unsupported");
            items.push(ProfileModCompareItem {
                file_name,
                name: sm.name.clone(),
                version: parsed_ver,
                status: if is_exact {
                    "same".to_string()
                } else {
                    "update".to_string()
                },
                client_only,
                server_side: sm.server_side.clone(),
                icon_url: sm.icon_url.clone(),
                server_file_name: Some(sm.file_name.clone()),
                server_version: Some(sm.version.clone()),
            });
        } else {
            items.push(ProfileModCompareItem {
                file_name,
                name: parsed_name,
                version: parsed_ver,
                status: "new".to_string(),
                client_only: false,
                server_side: None,
                icon_url: None,
                server_file_name: None,
                server_version: None,
            });
        }
    }

    items.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "new" => 0,
            "update" => 1,
            _ => 2,
        };
        rank(&a.status)
            .cmp(&rank(&b.status))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let mut server_only: Vec<ProfileServerOnlyItem> = server_mods
        .into_iter()
        .enumerate()
        .filter(|(idx, _)| !matched_server_indices.contains(idx))
        .map(|(_, sm)| ProfileServerOnlyItem {
            file_name: sm.file_name,
            name: sm.name,
            version: sm.version,
            enabled: sm.enabled,
            icon_url: sm.icon_url,
        })
        .collect();

    server_only.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Ok(ProfileComparison {
        mods_dir: resolved_mods_dir.to_string_lossy().to_string(),
        items,
        server_only,
    })
}

fn is_safe_jar_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name.to_ascii_lowercase().ends_with(".jar")
}

/// Copies selected `.jar` files from a local profile into `server/mods`, and optionally
/// disables selected server-only / superseded `.jar` files as `.jar.disabled`.
pub fn import_profile_mods(
    server_dir: &Path,
    mods_dir_raw: &str,
    copy_files: &[String],
    disable_server_files: &[String],
) -> Result<ProfileImportResult, String> {
    let src_dir = PathBuf::from(mods_dir_raw.trim());
    if !src_dir.is_dir() {
        return Err("La carpeta de origen no existe.".to_string());
    }

    let dst_dir = server_dir.join("mods");
    fs::create_dir_all(&dst_dir)
        .map_err(|e| format!("No se pudo preparar server/mods: {e}"))?;

    // First disable superseded or selected server-only jars safely (.jar -> .jar.disabled)
    let mut disabled = 0usize;
    for name in disable_server_files {
        if !is_safe_jar_name(name) {
            continue;
        }
        let from = dst_dir.join(name);
        let to = dst_dir.join(format!("{name}.disabled"));
        if from.is_file() && !to.exists() {
            fs::rename(&from, &to)
                .map_err(|e| format!("No se pudo desactivar {name}: {e}"))?;
            disabled += 1;
        }
    }

    // Then copy selected jars from the profile into server/mods
    let mut copied = 0usize;
    for name in copy_files {
        if !is_safe_jar_name(name) {
            continue;
        }
        let from = src_dir.join(name);
        let to = dst_dir.join(name);
        if !from.is_file() {
            continue;
        }
        fs::copy(&from, &to).map_err(|e| format!("No se pudo copiar {name}: {e}"))?;
        copied += 1;
    }

    let mods = apply_cached_modrinth_metadata(server_dir, scan_mods(server_dir));
    Ok(ProfileImportResult {
        copied,
        disabled,
        mods,
    })
}
