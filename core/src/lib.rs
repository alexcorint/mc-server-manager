pub mod backups;
pub mod creator;
pub mod fs_utils;
pub mod gamerules;
pub mod info;
pub mod manager;
pub mod mod_config;
pub mod modrinth;
pub mod profiles;
pub mod players;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertyEntry {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerPropertiesData {
    pub entries: Vec<PropertyEntry>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JvmArgsData {
    pub xms_mb: u32,
    pub xmx_mb: u32,
    pub extra_args: Vec<String>,
    pub raw: String,
    pub sys_ram_total_mb: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameRuleEntry {
    pub key: String,
    pub rule_type: String,
    pub value: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerState {
    Offline,
    Starting,
    Online,
    Stopping,
    Restarting,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum LogLevel {
    Info,
    Warn,
    Error,
    Chat,
    Cmd,
}

#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    pub id: u64,
    pub time: String,
    pub level: LogLevel,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModInfo {
    pub file_name: String,
    pub name: String,
    pub version: String,
    pub sha1: Option<String>,
    pub source: String,
    pub project_id: Option<String>,
    pub slug: Option<String>,
    pub project_url: Option<String>,
    pub icon_url: Option<String>,
    pub description: Option<String>,
    pub client_side: Option<String>,
    pub server_side: Option<String>,
    #[serde(default)]
    pub has_config: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
pub struct ModSyncSummary {
    pub mods: Vec<ModInfo>,
    pub matched: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModConfigFileInfo {
    pub rel_path: String,
    pub file_name: String,
    pub format: String,
    pub scope: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModConfigDiscovery {
    pub mod_id: Option<String>,
    pub files: Vec<ModConfigFileInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModConfigFileContent {
    pub rel_path: String,
    pub file_name: String,
    pub format: String,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalProfileInfo {
    pub id: String,
    pub name: String,
    pub launcher: String, // "modrinth" | "curseforge" | "custom"
    pub profile_dir: String,
    pub mods_dir: String,
    pub loader: Option<String>,
    pub mc_version: Option<String>,
    pub mod_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileModCompareItem {
    pub file_name: String,
    pub name: String,
    pub version: String,
    pub status: String, // "new" | "update" | "same"
    pub client_only: bool,
    pub server_side: Option<String>,
    pub icon_url: Option<String>,
    pub server_file_name: Option<String>,
    pub server_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileServerOnlyItem {
    pub file_name: String,
    pub name: String,
    pub version: String,
    pub enabled: bool,
    pub icon_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileComparison {
    pub mods_dir: String,
    pub items: Vec<ProfileModCompareItem>,
    pub server_only: Vec<ProfileServerOnlyItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileImportResult {
    pub copied: usize,
    pub disabled: usize,
    pub mods: Vec<ModInfo>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerLoaderKind {
    Vanilla,
    NeoForge,
    Fabric,
    Paper,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaInfo {
    pub available: bool,
    pub version: Option<String>,
    pub major: Option<u32>,
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerSetupStatus {
    pub server_dir: String,
    pub exists: bool,
    pub is_empty: bool,
    pub needs_setup: bool,
    pub java: JavaInfo,
    pub sys_ram_total_mb: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateServerRequest {
    pub loader: ServerLoaderKind,
    pub mc_version: String,
    pub loader_version: Option<String>,
    pub motd: String,
    pub port: u16,
    pub max_players: u32,
    pub gamemode: String,
    pub difficulty: String,
    pub online_mode: bool,
    pub xms_mb: u32,
    pub xmx_mb: u32,
    pub accept_eula: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreateServerProgress {
    pub busy: bool,
    pub phase: String,
    pub percent: u8,
    pub message: String,
    pub done: bool,
    pub error: Option<String>,
    pub loader: Option<ServerLoaderKind>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerInfo {
    pub server_dir: String,
    pub local_ip: String,
    pub public_ip: Option<String>,
    pub port: u16,
    pub max_players: u32,
    pub motd: String,
    pub loader: String,
    pub ram_allocated_gb: f64,
    pub mods: Vec<ModInfo>,
    pub launch_args_file: Option<String>,
    pub launch_jar: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MetricsSnapshot {
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub ram_percent: u32,
    pub sys_ram_used_gb: f64,
    pub sys_ram_total_gb: f64,
    pub uptime_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpEntry {
    pub uuid: String,
    pub name: String,
    pub level: u32,
    #[serde(default, rename = "bypassesPlayerLimit")]
    pub bypasses_player_limit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhitelistEntry {
    pub uuid: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BannedPlayerEntry {
    pub uuid: String,
    pub name: String,
    pub created: String,
    pub source: String,
    pub expires: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnownPlayerEntry {
    pub uuid: String,
    pub name: String,
    #[serde(default, rename = "expiresOn")]
    pub expires_on: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlayerManagementData {
    pub online: Vec<String>,
    pub ops: Vec<OpEntry>,
    pub whitelist: Vec<WhitelistEntry>,
    pub banned: Vec<BannedPlayerEntry>,
    pub known: Vec<KnownPlayerEntry>,
    pub whitelist_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerSnapshot {
    pub state: ServerState,
    pub info: ServerInfo,
    pub players: Vec<String>,
    pub gamemodes: HashMap<String, String>,
    pub metrics: MetricsSnapshot,
    pub logs: Vec<LogEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackupKind {
    Manual,
    Auto,
    OnStop,
    PreRestart,
    PreRestore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BackupSettings {
    pub auto_enabled: bool,
    pub interval_minutes: u32,
    pub only_when_active: bool,
    pub backup_on_stop: bool,
    pub backup_on_restart: bool,
    pub max_backups: Option<u32>,
    pub max_total_gb: Option<f64>,
    pub include_configs: bool,
    pub custom_dir: Option<String>,
}

impl Default for BackupSettings {
    fn default() -> Self {
        Self {
            auto_enabled: false,
            interval_minutes: 60,
            only_when_active: true,
            backup_on_stop: false,
            backup_on_restart: false,
            max_backups: Some(10),
            max_total_gb: None,
            include_configs: false,
            custom_dir: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEntry {
    pub id: String,
    pub file_name: String,
    pub label: Option<String>,
    pub kind: BackupKind,
    pub created_at: u64,
    pub size_bytes: u64,
    pub world_name: String,
    #[serde(default)]
    pub includes_configs: bool,
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupProgress {
    pub busy: bool,
    pub phase: String,
    pub message: Option<String>,
    pub last_backup_at: Option<u64>,
    pub last_error: Option<String>,
}

impl Default for BackupProgress {
    fn default() -> Self {
        Self {
            busy: false,
            phase: "idle".to_string(),
            message: None,
            last_backup_at: None,
            last_error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupOverview {
    pub settings: BackupSettings,
    pub backup_dir: String,
    pub world_name: String,
    pub backups: Vec<BackupEntry>,
    pub total_size_bytes: u64,
    pub status: BackupProgress,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "payload", rename_all = "snake_case")]
pub enum ServerEvent {
    State(ServerState),
    Log(LogEntry),
    Players(Vec<String>),
    Gamemodes(HashMap<String, String>),
    Metrics(MetricsSnapshot),
    PublicIp(Option<String>),
    Mods(Vec<ModInfo>),
    Backup(BackupProgress),
    CreateProgress(CreateServerProgress),
    SetupLog(LogEntry),
}

pub use manager::ServerManager;
