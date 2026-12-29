use crate::info::parse_properties;
use crate::{
    BannedPlayerEntry, KnownPlayerEntry, OpEntry, PlayerManagementData, WhitelistEntry,
};
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::fs;
use std::path::Path;

fn read_json_vec<T: DeserializeOwned>(path: &Path) -> Vec<T> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn write_json_vec<T: Serialize>(path: &Path, items: &[T]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(items)
        .map_err(|e| format!("Error serializando {}: {e}", path.display()))?;
    crate::fs_utils::atomic_write(path, format!("{json}\n").as_bytes())?;
    Ok(())
}

pub fn validate_player_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.len() > 32 {
        return Err("Nombre de jugador no válido.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("El nombre solo puede contener letras, números y guion bajo.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn sanitize_single_line(text: &str) -> String {
    text.replace(['\r', '\n'], " ").trim().to_string()
}

pub fn read_players_data(server_dir: &Path, mut online: Vec<String>) -> PlayerManagementData {
    online.sort_by_key(|a| a.to_lowercase());

    let mut ops: Vec<OpEntry> = read_json_vec(&server_dir.join("ops.json"));
    ops.sort_by_key(|a| a.name.to_lowercase());

    let mut whitelist: Vec<WhitelistEntry> = read_json_vec(&server_dir.join("whitelist.json"));
    whitelist.sort_by_key(|a| a.name.to_lowercase());

    let mut banned: Vec<BannedPlayerEntry> =
        read_json_vec(&server_dir.join("banned-players.json"));
    banned.sort_by_key(|a| a.name.to_lowercase());

    let mut known: Vec<KnownPlayerEntry> = read_json_vec(&server_dir.join("usercache.json"));
    known.sort_by_key(|a| a.name.to_lowercase());

    let props = parse_properties(&server_dir.join("server.properties"));
    let whitelist_enabled = props
        .get("white-list")
        .map(|v| v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    PlayerManagementData {
        online,
        ops,
        whitelist,
        banned,
        known,
        whitelist_enabled,
    }
}

fn find_known_uuid(server_dir: &Path, name: &str) -> Option<(String, String)> {
    let known: Vec<KnownPlayerEntry> = read_json_vec(&server_dir.join("usercache.json"));
    known
        .into_iter()
        .find(|k| k.name.eq_ignore_ascii_case(name))
        .map(|k| (k.uuid, k.name))
}

pub fn add_op_offline(server_dir: &Path, name: &str, level: u32) -> Result<(), String> {
    let path = server_dir.join("ops.json");
    let mut ops: Vec<OpEntry> = read_json_vec(&path);
    if ops.iter().any(|e| e.name.eq_ignore_ascii_case(name)) {
        return Ok(());
    }
    let Some((uuid, canonical_name)) = find_known_uuid(server_dir, name) else {
        return Err(
            "Para añadir OP con el servidor apagado, el jugador debe estar en usercache.json."
                .to_string(),
        );
    };
    ops.push(OpEntry {
        uuid,
        name: canonical_name,
        level,
        bypasses_player_limit: false,
    });
    write_json_vec(&path, &ops)
}

pub fn remove_op_offline(server_dir: &Path, name: &str) -> Result<(), String> {
    let path = server_dir.join("ops.json");
    let mut ops: Vec<OpEntry> = read_json_vec(&path);
    ops.retain(|e| !e.name.eq_ignore_ascii_case(name));
    write_json_vec(&path, &ops)
}

pub fn add_whitelist_offline(server_dir: &Path, name: &str) -> Result<(), String> {
    let path = server_dir.join("whitelist.json");
    let mut wl: Vec<WhitelistEntry> = read_json_vec(&path);
    if wl.iter().any(|e| e.name.eq_ignore_ascii_case(name)) {
        return Ok(());
    }
    let Some((uuid, canonical_name)) = find_known_uuid(server_dir, name) else {
        return Err(
            "Para añadir a la whitelist con el servidor apagado, el jugador debe estar en usercache.json."
                .to_string(),
        );
    };
    wl.push(WhitelistEntry {
        uuid,
        name: canonical_name,
    });
    write_json_vec(&path, &wl)
}

pub fn remove_whitelist_offline(server_dir: &Path, name: &str) -> Result<(), String> {
    let path = server_dir.join("whitelist.json");
    let mut wl: Vec<WhitelistEntry> = read_json_vec(&path);
    wl.retain(|e| !e.name.eq_ignore_ascii_case(name));
    write_json_vec(&path, &wl)
}

pub fn unban_offline(server_dir: &Path, name: &str) -> Result<(), String> {
    let path = server_dir.join("banned-players.json");
    let mut banned: Vec<BannedPlayerEntry> = read_json_vec(&path);
    banned.retain(|e| !e.name.eq_ignore_ascii_case(name));
    write_json_vec(&path, &banned)
}
