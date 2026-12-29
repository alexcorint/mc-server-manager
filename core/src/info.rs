use crate::{JvmArgsData, ModInfo, PropertyEntry, ServerInfo, ServerPropertiesData};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::net::UdpSocket;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

type HasConfigCacheKey = (PathBuf, String);
type HasConfigCacheEntry = (u64, u64, bool);

fn has_config_cache() -> &'static Mutex<HashMap<HasConfigCacheKey, HasConfigCacheEntry>> {
    static CACHE: OnceLock<Mutex<HashMap<HasConfigCacheKey, HasConfigCacheEntry>>> =
        OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cached_has_config(server_dir: &Path, jar_path: &Path, file_name: &str) -> bool {
    let meta = fs::metadata(jar_path).ok();
    let stamp = meta.map(|m| {
        let size = m.len();
        let mtime = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        (size, mtime)
    });

    let key = (server_dir.to_path_buf(), file_name.to_string());
    if let Some((size, mtime)) = stamp {
        if let Ok(guard) = has_config_cache().lock() {
            if let Some(&(cs, cm, val)) = guard.get(&key) {
                if cs == size && cm == mtime {
                    return val;
                }
            }
        }
    }

    let val = !crate::mod_config::discover_mod_configs(server_dir, file_name, None)
        .files
        .is_empty();

    if let Some((size, mtime)) = stamp {
        if let Ok(mut guard) = has_config_cache().lock() {
            guard.insert(key, (size, mtime, val));
        }
    }
    val
}

pub fn parse_properties(path: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(content) = fs::read_to_string(path) else {
        return map;
    };
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            map.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    map
}

pub fn read_server_properties(path: &Path) -> Result<ServerPropertiesData, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("No se pudo leer server.properties: {e}"))?;
    let mut entries = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            entries.push(PropertyEntry {
                key: k.trim().to_string(),
                value: v.to_string(),
            });
        }
    }
    Ok(ServerPropertiesData { entries, raw })
}

pub fn write_server_properties(
    path: &Path,
    entries: &[PropertyEntry],
) -> Result<ServerPropertiesData, String> {
    let existing_raw = fs::read_to_string(path).unwrap_or_default();
    let line_ending = if existing_raw.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    let updates: HashMap<&str, &str> = entries
        .iter()
        .map(|e| (e.key.trim(), e.value.as_str()))
        .filter(|(k, _)| !k.is_empty())
        .collect();

    let mut written_keys: HashSet<String> = HashSet::new();
    let mut out_lines: Vec<String> = Vec::new();

    for line in existing_raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            out_lines.push(line.to_string());
            continue;
        }
        if let Some((k, _)) = trimmed.split_once('=') {
            let key = k.trim();
            if let Some(new_val) = updates.get(key) {
                if written_keys.insert(key.to_string()) {
                    out_lines.push(format!("{key}={new_val}"));
                }
            } else {
                // Keep untouched keys not present in the submitted list
                out_lines.push(line.to_string());
            }
        } else {
            out_lines.push(line.to_string());
        }
    }

    let mut new_keys: Vec<(&str, &str)> = updates
        .into_iter()
        .filter(|(k, _)| !written_keys.contains(*k))
        .collect();
    new_keys.sort_by(|a, b| a.0.cmp(b.0));
    for (k, v) in new_keys {
        out_lines.push(format!("{k}={v}"));
    }

    let mut next_raw = out_lines.join(line_ending);
    if !next_raw.is_empty() {
        next_raw.push_str(line_ending);
    }

    crate::fs_utils::atomic_write(path, next_raw.as_bytes())?;

    read_server_properties(path)
}

fn parse_jvm_mem_mb(value: &str) -> Option<u32> {
    let lower = value.trim().to_ascii_lowercase();
    if let Some(num) = lower.strip_suffix('g') {
        num.parse::<f64>()
            .ok()
            .filter(|v| *v > 0.0)
            .map(|v| (v * 1024.0).round() as u32)
    } else if let Some(num) = lower.strip_suffix('m') {
        num.parse::<f64>()
            .ok()
            .filter(|v| *v > 0.0)
            .map(|v| v.round() as u32)
    } else if let Some(num) = lower.strip_suffix('k') {
        num.parse::<f64>()
            .ok()
            .filter(|v| *v > 0.0)
            .map(|v| (v / 1024.0).round().max(1.0) as u32)
    } else {
        None
    }
}

fn format_jvm_mem_flag(prefix: &str, mb: u32) -> String {
    if mb >= 1024 && mb % 1024 == 0 {
        format!("{prefix}{}G", mb / 1024)
    } else {
        format!("{prefix}{mb}M")
    }
}

pub fn parse_jvm_max_ram_gb(path: &Path) -> f64 {
    let Ok(content) = fs::read_to_string(path) else {
        return 4.0;
    };
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        for token in trimmed.split_whitespace() {
            if let Some(rest) = token.strip_prefix("-Xmx") {
                if let Some(mb) = parse_jvm_mem_mb(rest) {
                    return (mb as f64 / 1024.0 * 10.0).round() / 10.0;
                }
            }
        }
    }
    4.0
}

pub fn read_jvm_args(path: &Path, sys_ram_total_mb: u32) -> Result<JvmArgsData, String> {
    if !path.is_file() {
        return Ok(JvmArgsData {
            xms_mb: 2048,
            xmx_mb: 4096,
            extra_args: Vec::new(),
            raw: String::new(),
            sys_ram_total_mb,
        });
    }

    let raw = fs::read_to_string(path)
        .map_err(|e| format!("No se pudo leer user_jvm_args.txt: {e}"))?;

    let mut xms_mb: Option<u32> = None;
    let mut xmx_mb: Option<u32> = None;
    let mut extra_args: Vec<String> = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        for token in trimmed.split_whitespace() {
            if let Some(rest) = token.strip_prefix("-Xms") {
                if let Some(mb) = parse_jvm_mem_mb(rest) {
                    xms_mb = Some(mb);
                }
            } else if let Some(rest) = token.strip_prefix("-Xmx") {
                if let Some(mb) = parse_jvm_mem_mb(rest) {
                    xmx_mb = Some(mb);
                }
            } else {
                extra_args.push(token.to_string());
            }
        }
    }

    let resolved_xmx = xmx_mb.unwrap_or(4096).max(512);
    let resolved_xms = xms_mb.unwrap_or(resolved_xmx).max(512).min(resolved_xmx);

    Ok(JvmArgsData {
        xms_mb: resolved_xms,
        xmx_mb: resolved_xmx,
        extra_args,
        raw,
        sys_ram_total_mb,
    })
}

pub fn write_jvm_args(
    path: &Path,
    xms_mb: u32,
    xmx_mb: u32,
    extra_args: &[String],
    sys_ram_total_mb: u32,
) -> Result<JvmArgsData, String> {
    if xms_mb < 512 || xmx_mb < 512 {
        return Err("La RAM mínima y máxima deben ser al menos 512 MB.".to_string());
    }
    if xms_mb > xmx_mb {
        return Err("La RAM mínima (-Xms) no puede superar la máxima (-Xmx).".to_string());
    }

    let existing_raw = fs::read_to_string(path).unwrap_or_default();
    let line_ending = if existing_raw.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    let mut lines: Vec<String> = Vec::new();
    lines.push("# Memoria asignada al servidor".to_string());
    lines.push(format_jvm_mem_flag("-Xms", xms_mb));
    lines.push(format_jvm_mem_flag("-Xmx", xmx_mb));

    let cleaned_args: Vec<String> = extra_args
        .iter()
        .flat_map(|s| s.split_whitespace())
        .filter(|tok| !tok.is_empty() && !tok.starts_with('#'))
        .filter(|tok| !tok.starts_with("-Xms") && !tok.starts_with("-Xmx"))
        .map(|tok| tok.to_string())
        .collect();

    if !cleaned_args.is_empty() {
        lines.push(String::new());
        lines.push("# Argumentos JVM".to_string());
        for arg in &cleaned_args {
            lines.push(arg.clone());
        }
    }

    let next_raw = lines.join(line_ending) + line_ending;
    crate::fs_utils::atomic_write(path, next_raw.as_bytes())?;

    read_jvm_args(path, sys_ram_total_mb)
}

pub fn detect_launch_args_file(server_dir: &Path) -> (Option<String>, String) {
    let args_name = if cfg!(windows) {
        "win_args.txt"
    } else {
        "unix_args.txt"
    };
    let script_name = if cfg!(windows) { "run.bat" } else { "run.sh" };

    // Check platform launch script first for an explicit @libraries/.../{win,unix}_args.txt reference
    let script_path = server_dir.join(script_name);
    if let Ok(content) = fs::read_to_string(&script_path) {
        for token in content.split_whitespace() {
            if let Some(stripped) = token.strip_prefix('@') {
                let clean = stripped.trim_matches('"').trim_matches('\'');
                if clean.ends_with("win_args.txt") || clean.ends_with("unix_args.txt") {
                    let loader = if clean.to_lowercase().contains("neoforge") {
                        let ver = clean
                            .split('/')
                            .nth_back(1)
                            .unwrap_or("")
                            .to_string();
                        if ver.is_empty() {
                            "NeoForge".to_string()
                        } else {
                            format!("NeoForge {ver}")
                        }
                    } else if clean.to_lowercase().contains("forge") {
                        "Forge".to_string()
                    } else {
                        "Modded".to_string()
                    };
                    return (Some(clean.to_string()), loader);
                }
            }
        }
    }

    // Fallback: search libraries/net/neoforged/neoforge/*/{win,unix}_args.txt
    let nf_dir = server_dir.join("libraries").join("net").join("neoforged").join("neoforge");
    if let Ok(entries) = fs::read_dir(&nf_dir) {
        for entry in entries.flatten() {
            let candidate = entry.path().join(args_name);
            let fallback = if cfg!(windows) {
                entry.path().join("unix_args.txt")
            } else {
                entry.path().join("win_args.txt")
            };
            let chosen = if candidate.is_file() {
                Some(candidate)
            } else if fallback.is_file() {
                Some(fallback)
            } else {
                None
            };
            if let Some(found) = chosen {
                if let Ok(rel) = found.strip_prefix(server_dir) {
                    let rel_str = rel.to_string_lossy().replace('\\', "/");
                    let ver = entry.file_name().to_string_lossy().to_string();
                    return (Some(rel_str), format!("NeoForge {ver}"));
                }
            }
        }
    }

    (None, "Vanilla".to_string())
}

pub fn scan_mods(server_dir: &Path) -> Vec<ModInfo> {
    let mods_dir = server_dir.join("mods");
    let Ok(entries) = fs::read_dir(&mods_dir) else {
        return Vec::new();
    };

    let mut mods: Vec<ModInfo> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return None;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            let lower = file_name.to_lowercase();
            let enabled = if lower.ends_with(".jar") {
                true
            } else if lower.ends_with(".jar.disabled") {
                false
            } else {
                return None;
            };
            let (name, version) = parse_mod_filename(&file_name);
            let has_config = cached_has_config(server_dir, &path, &file_name);
            Some(ModInfo {
                file_name,
                name,
                version,
                sha1: None,
                source: "local".to_string(),
                project_id: None,
                slug: None,
                project_url: None,
                icon_url: None,
                description: None,
                client_side: None,
                server_side: None,
                has_config,
                enabled,
            })
        })
        .collect();

    mods.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    mods
}

fn parse_mod_filename(file_name: &str) -> (String, String) {
    let without_disabled = file_name.strip_suffix(".disabled").unwrap_or(file_name);
    let stem = without_disabled.strip_suffix(".jar").unwrap_or(without_disabled);
    let parts: Vec<&str> = stem.split('-').collect();

    // Find the first segment that looks like a version (starts with a digit or 'v' + digit)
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
                    let l = s.to_lowercase();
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

pub fn get_local_ip() -> String {
    let socket = match UdpSocket::bind("0.0.0.0:0") {
        Ok(s) => s,
        Err(_) => return "127.0.0.1".to_string(),
    };
    if socket.connect("8.8.8.8:80").is_err() {
        return "127.0.0.1".to_string();
    }
    socket
        .local_addr()
        .map(|addr| addr.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

pub async fn fetch_public_ip() -> Option<String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .ok()?;

    const PROVIDERS: &[&str] = &[
        "https://api.ipify.org",
        "https://icanhazip.com",
        "https://ifconfig.me/ip",
    ];

    for url in PROVIDERS {
        let Ok(resp) = client.get(*url).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(text) = resp.text().await else {
            continue;
        };
        let ip = text.trim();
        if ip.parse::<std::net::IpAddr>().is_ok() {
            return Some(ip.to_string());
        }
    }

    None
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaunchTarget {
    ArgsFile(String),
    Jar(String),
}

pub fn detect_launch_target(server_dir: &Path) -> (Option<LaunchTarget>, String) {
    let (args_file, loader) = detect_launch_args_file(server_dir);
    if let Some(rel) = args_file {
        return (Some(LaunchTarget::ArgsFile(rel)), loader);
    }

    // Check Fabric launcher jar
    for name in ["fabric-server-launch.jar", "fabric-server-launcher.jar"] {
        if server_dir.join(name).is_file() {
            return (Some(LaunchTarget::Jar(name.to_string())), "Fabric".to_string());
        }
    }

    // Check Paper jar (paper-*.jar)
    if let Ok(entries) = fs::read_dir(server_dir) {
        let mut paper_jars: Vec<String> = entries
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                if !p.is_file() {
                    return None;
                }
                let name = e.file_name().to_string_lossy().to_string();
                let lower = name.to_ascii_lowercase();
                if lower.starts_with("paper") && lower.ends_with(".jar") {
                    Some(name)
                } else {
                    None
                }
            })
            .collect();
        paper_jars.sort();
        if let Some(jar) = paper_jars.pop() {
            return (Some(LaunchTarget::Jar(jar)), "Paper".to_string());
        }
    }

    // Generic server.jar (Vanilla, Fabric bundled launcher, or renamed Paper jar)
    if server_dir.join("server.jar").is_file() {
        let detected_loader = if server_dir.join(".fabric").is_dir()
            || server_dir.join("fabric-server-launcher.properties").is_file()
        {
            "Fabric"
        } else if server_dir.join("config").join("paper-global.yml").is_file()
            || server_dir.join("paper.yml").is_file()
        {
            "Paper"
        } else {
            "Vanilla"
        };
        return (
            Some(LaunchTarget::Jar("server.jar".to_string())),
            detected_loader.to_string(),
        );
    }

    (None, "Vanilla".to_string())
}

pub fn is_server_dir_needs_setup(server_dir: &Path) -> (bool, bool, bool) {
    let exists = server_dir.exists();
    if !exists {
        return (false, true, true);
    }
    let is_empty = match fs::read_dir(server_dir) {
        Ok(mut entries) => entries.next().is_none(),
        Err(_) => false,
    };
    (exists, is_empty, is_empty)
}

pub fn resolve_default_server_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("MCSERVER_DIR") {
        let p = PathBuf::from(env_dir);
        if p.is_dir() {
            return p;
        }
    }

    // Walk up from current executable or cwd looking for a sibling/child `server` folder with server.properties
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        for ancestor in cwd.ancestors().take(5) {
            candidates.push(ancestor.join("server"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(7) {
            candidates.push(ancestor.join("server"));
        }
    }

    for candidate in &candidates {
        if candidate.join("server.properties").is_file() {
            return candidate.clone();
        }
    }

    // If no initialized server exists yet, anchor `server/` as a sibling of `client/`
    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(6) {
            if ancestor
                .file_name()
                .map(|n| n.eq_ignore_ascii_case("client"))
                .unwrap_or(false)
            {
                if let Some(root) = ancestor.parent() {
                    return root.join("server");
                }
            }
            if ancestor.join("client").is_dir() {
                return ancestor.join("server");
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(8) {
            if ancestor
                .file_name()
                .map(|n| n.eq_ignore_ascii_case("client"))
                .unwrap_or(false)
            {
                if let Some(root) = ancestor.parent() {
                    return root.join("server");
                }
            }
            if ancestor.join("client").is_dir() {
                return ancestor.join("server");
            }
        }
    }

    PathBuf::from("server")
}

pub fn load_server_info(server_dir: &Path, public_ip: Option<String>) -> ServerInfo {
    let props = parse_properties(&server_dir.join("server.properties"));
    let port = props
        .get("server-port")
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(25565);
    let max_players = props
        .get("max-players")
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(20);
    let motd = props
        .get("motd")
        .cloned()
        .unwrap_or_else(|| "Minecraft Server".to_string());

    let ram_allocated_gb = parse_jvm_max_ram_gb(&server_dir.join("user_jvm_args.txt"));
    let (launch_target, loader) = detect_launch_target(server_dir);
    let (launch_args_file, launch_jar) = match launch_target {
        Some(LaunchTarget::ArgsFile(p)) => (Some(p), None),
        Some(LaunchTarget::Jar(p)) => (None, Some(p)),
        None => (None, None),
    };
    let mods = crate::modrinth::apply_cached_modrinth_metadata(server_dir, scan_mods(server_dir));

    ServerInfo {
        server_dir: server_dir.to_string_lossy().to_string(),
        local_ip: get_local_ip(),
        public_ip,
        port,
        max_players,
        motd,
        loader,
        ram_allocated_gb,
        mods,
        launch_args_file,
        launch_jar,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_real_server_parsing() {
        let dir = resolve_default_server_dir();
        let info = load_server_info(&dir, None);

        println!("server_dir       = {}", info.server_dir);
        println!("local_ip         = {}", info.local_ip);
        println!("port             = {}", info.port);
        println!("max_players      = {}", info.max_players);
        println!("motd             = {}", info.motd);
        println!("loader           = {}", info.loader);
        println!("ram_allocated_gb = {}", info.ram_allocated_gb);
        println!("launch_args_file = {:?}", info.launch_args_file);
        println!("mods_count       = {}", info.mods.len());
        for m in info.mods.iter().take(5) {
            println!("  mod: {} | v{} ({})", m.name, m.version, m.file_name);
        }

        assert!(Path::new(&info.server_dir).join("server.properties").is_file());
        assert_eq!(info.port, 25565);
        assert_eq!(info.max_players, 4);
        assert_eq!(info.motd, "Servidor NeoForge 26.3");
        assert_eq!(info.ram_allocated_gb, 4.0);
        assert_eq!(
            info.launch_args_file.as_deref(),
            Some("libraries/net/neoforged/neoforge/26.3.0.119/win_args.txt")
        );
        assert_eq!(info.loader, "NeoForge 26.3.0.119");
        assert_eq!(info.mods.len(), 52);
    }
}
