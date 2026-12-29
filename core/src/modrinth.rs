use crate::{ModInfo, ModSyncSummary};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const USER_AGENT: &str = "mcserver-manager/0.1.0 (local-desktop-app)";
const CACHE_FILE_NAME: &str = "modrinth_mods.json";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct ModrinthCache {
    /// Map of jar `file_name` -> file metadata + sha1 hash to avoid re-hashing unchanged jars.
    #[serde(default)]
    files: HashMap<String, CachedFileHash>,
    /// Map of lowercase sha1 hash -> resolved Modrinth metadata (or `None` if checked and not found).
    #[serde(default)]
    projects: HashMap<String, Option<CachedModMeta>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedFileHash {
    size: u64,
    modified_secs: u64,
    sha1: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedModMeta {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    version_number: String,
    icon_url: Option<String>,
    client_side: Option<String>,
    server_side: Option<String>,
}

#[derive(Debug, Serialize)]
struct VersionFilesRequest<'a> {
    hashes: &'a [String],
    algorithm: &'static str,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersionFile {
    project_id: String,
    version_number: String,
}

#[derive(Debug, Deserialize)]
struct ModrinthProject {
    id: String,
    slug: String,
    title: String,
    description: String,
    icon_url: Option<String>,
    client_side: Option<String>,
    server_side: Option<String>,
}

fn cache_path(server_dir: &Path) -> PathBuf {
    server_dir.join(".cache").join(CACHE_FILE_NAME)
}

fn load_cache(server_dir: &Path) -> ModrinthCache {
    let path = cache_path(server_dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return ModrinthCache::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_cache(server_dir: &Path, cache: &ModrinthCache) {
    let path = cache_path(server_dir);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cache) {
        let _ = fs::write(path, json);
    }
}

pub fn compute_file_sha1(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("No se pudo abrir {:?}: {e}", path))?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Error leyendo {:?}: {e}", path))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(to_hex_lower(&hasher.finalize()))
}

fn to_hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn apply_cached_meta(mut mod_info: ModInfo, sha1: String, meta: Option<&CachedModMeta>) -> ModInfo {
    mod_info.sha1 = Some(sha1);
    if let Some(m) = meta {
        mod_info.source = "modrinth".to_string();
        mod_info.name = m.title.clone();
        mod_info.version = m.version_number.clone();
        mod_info.project_id = Some(m.project_id.clone());
        mod_info.slug = Some(m.slug.clone());
        mod_info.project_url = Some(format!("https://modrinth.com/mod/{}", m.slug));
        mod_info.icon_url = m.icon_url.clone();
        mod_info.description = Some(m.description.clone());
        mod_info.client_side = m.client_side.clone();
        mod_info.server_side = m.server_side.clone();
    } else {
        mod_info.source = "local".to_string();
    }
    mod_info
}

fn file_stamp(path: &Path) -> Option<(u64, u64)> {
    let meta = fs::metadata(path).ok()?;
    let size = meta.len();
    let modified_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Some((size, modified_secs))
}

fn base_jar_name(file_name: &str) -> &str {
    file_name.strip_suffix(".disabled").unwrap_or(file_name)
}

/// Applies locally cached Modrinth metadata without making any network requests.
pub fn apply_cached_modrinth_metadata(server_dir: &Path, mods: Vec<ModInfo>) -> Vec<ModInfo> {
    let cache = load_cache(server_dir);
    let mut out: Vec<ModInfo> = mods
        .into_iter()
        .map(|m| {
            let cache_key = base_jar_name(&m.file_name);
            let Some(file_entry) = cache.files.get(cache_key) else {
                return m;
            };
            let jar_path = server_dir.join("mods").join(&m.file_name);
            let Some((size, modified_secs)) = file_stamp(&jar_path) else {
                return m;
            };
            if file_entry.size != size || file_entry.modified_secs != modified_secs {
                return m;
            }
            let cached_meta = cache.projects.get(&file_entry.sha1).and_then(|v| v.as_ref());
            let mut enriched = apply_cached_meta(m, file_entry.sha1.clone(), cached_meta);
            if !enriched.has_config && enriched.slug.is_some() {
                enriched.has_config = !crate::mod_config::discover_mod_configs(
                    server_dir,
                    &enriched.file_name,
                    enriched.slug.as_deref(),
                )
                .files
                .is_empty();
            }
            enriched
        })
        .collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

/// Computes SHA-1 hashes for local mod jars, queries Modrinth v2 in batch for missing hashes,
/// persists the cache in `<server_dir>/.cache/modrinth_mods.json`, and returns enriched mods.
pub async fn sync_mods_with_modrinth(
    server_dir: &Path,
    mods: Vec<ModInfo>,
    force_refresh: bool,
) -> Result<ModSyncSummary, String> {
    let mut cache = load_cache(server_dir);
    let mods_dir = server_dir.join("mods");

    // 1. Compute SHA-1 for every jar (reusing file hash cache when size + mtime match).
    let mut hash_by_file: HashMap<String, String> = HashMap::with_capacity(mods.len());
    let mut cache_dirty = false;

    for m in &mods {
        let path = mods_dir.join(&m.file_name);
        let Some((size, modified_secs)) = file_stamp(&path) else {
            continue;
        };

        let cache_key = base_jar_name(&m.file_name);
        if let Some(cached) = cache.files.get(cache_key) {
            if cached.size == size && cached.modified_secs == modified_secs {
                hash_by_file.insert(m.file_name.clone(), cached.sha1.clone());
                continue;
            }
        }

        match compute_file_sha1(&path) {
            Ok(sha1) => {
                cache.files.insert(
                    cache_key.to_string(),
                    CachedFileHash {
                        size,
                        modified_secs,
                        sha1: sha1.clone(),
                    },
                );
                hash_by_file.insert(m.file_name.clone(), sha1);
                cache_dirty = true;
            }
            Err(_) => continue,
        }
    }

    // 2. Find which hashes still need a Modrinth lookup.
    let missing_hashes: Vec<String> = hash_by_file
        .values()
        .collect::<HashSet<_>>()
        .into_iter()
        .filter(|h| force_refresh || !cache.projects.contains_key(*h))
        .cloned()
        .collect();

    if !missing_hashes.is_empty() {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| format!("Error creando cliente HTTP: {e}"))?;

        // Batch request 1: resolve SHA-1 hashes -> version files (contains project_id & version_number).
        let version_resp = client
            .post(format!("{MODRINTH_API_BASE}/version_files"))
            .json(&VersionFilesRequest {
                hashes: &missing_hashes,
                algorithm: "sha1",
            })
            .send()
            .await
            .map_err(|e| format!("No se pudo conectar con Modrinth: {e}"))?;

        if !version_resp.status().is_success() {
            return Err(format!(
                "Modrinth respondió con HTTP {}",
                version_resp.status()
            ));
        }

        let version_map: HashMap<String, ModrinthVersionFile> = version_resp
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida de Modrinth (version_files): {e}"))?;

        // Batch request 2: resolve unique project_ids -> project metadata (title, slug, icon, description, sides).
        let project_ids: Vec<String> = version_map
            .values()
            .map(|v| v.project_id.clone())
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();

        let mut projects_by_id: HashMap<String, ModrinthProject> = HashMap::new();
        if !project_ids.is_empty() {
            let ids_json = serde_json::to_string(&project_ids)
                .map_err(|e| format!("Error serializando project_ids: {e}"))?;
            let proj_resp = client
                .get(format!("{MODRINTH_API_BASE}/projects"))
                .query(&[("ids", ids_json)])
                .send()
                .await
                .map_err(|e| format!("No se pudo obtener proyectos de Modrinth: {e}"))?;

            if proj_resp.status().is_success() {
                let list: Vec<ModrinthProject> = proj_resp
                    .json()
                    .await
                    .map_err(|e| format!("Respuesta inválida de Modrinth (projects): {e}"))?;
                for p in list {
                    projects_by_id.insert(p.id.clone(), p);
                }
            }
        }

        for hash in &missing_hashes {
            if let Some(vf) = version_map.get(hash) {
                if let Some(proj) = projects_by_id.get(&vf.project_id) {
                    cache.projects.insert(
                        hash.clone(),
                        Some(CachedModMeta {
                            project_id: proj.id.clone(),
                            slug: proj.slug.clone(),
                            title: proj.title.clone(),
                            description: proj.description.clone(),
                            version_number: vf.version_number.clone(),
                            icon_url: proj.icon_url.clone(),
                            client_side: proj.client_side.clone(),
                            server_side: proj.server_side.clone(),
                        }),
                    );
                } else {
                    cache.projects.insert(hash.clone(), None);
                }
            } else {
                cache.projects.insert(hash.clone(), None);
            }
        }
        cache_dirty = true;
    }

    if cache_dirty {
        save_cache(server_dir, &cache);
    }

    // 3. Build enriched list.
    let mut enriched: Vec<ModInfo> = mods
        .into_iter()
        .map(|m| {
            if let Some(sha1) = hash_by_file.get(&m.file_name).cloned() {
                let meta = cache.projects.get(&sha1).and_then(|v| v.as_ref());
                let mut enriched = apply_cached_meta(m, sha1, meta);
                if !enriched.has_config && enriched.slug.is_some() {
                    enriched.has_config = !crate::mod_config::discover_mod_configs(
                        server_dir,
                        &enriched.file_name,
                        enriched.slug.as_deref(),
                    )
                    .files
                    .is_empty();
                }
                enriched
            } else {
                m
            }
        })
        .collect();

    enriched.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    let matched = enriched.iter().filter(|m| m.source == "modrinth").count();
    let total = enriched.len();

    Ok(ModSyncSummary {
        mods: enriched,
        matched,
        total,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_formatting_is_lowercase() {
        assert_eq!(to_hex_lower(&[0x00, 0xab, 0xcd, 0xef]), "00abcdef");
    }

    #[test]
    fn computes_sha1_for_existing_temp_file() {
        let dir = std::env::temp_dir().join("mcserver_modrinth_test_sha1");
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("sample.jar");
        fs::write(&file, b"hello").unwrap();
        let hash = compute_file_sha1(&file).unwrap();
        assert_eq!(hash, "aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d");
        let _ = fs::remove_dir_all(&dir);
    }
}
