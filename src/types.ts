export type ServerState =
  | "offline"
  | "starting"
  | "online"
  | "stopping"
  | "restarting";

export type LogLevel = "INFO" | "WARN" | "ERROR" | "CHAT" | "CMD";

export interface LogEntry {
  id: number;
  time: string;
  level: LogLevel;
  message: string;
}

export interface ModInfo {
  file_name: string;
  name: string;
  version: string;
  sha1: string | null;
  source: "modrinth" | "local" | string;
  project_id: string | null;
  slug: string | null;
  project_url: string | null;
  icon_url: string | null;
  description: string | null;
  client_side: string | null;
  server_side: string | null;
  has_config: boolean;
  enabled: boolean;
}

export interface ModSyncSummary {
  mods: ModInfo[];
  matched: number;
  total: number;
}

export interface ModConfigFileInfo {
  rel_path: string;
  file_name: string;
  format: "toml" | "json" | "jsonc" | "properties" | "text" | string;
  scope: "config" | "serverconfig" | "defaultconfigs" | string;
  size: number;
}

export interface ModConfigDiscovery {
  mod_id: string | null;
  files: ModConfigFileInfo[];
}

export interface ModConfigFileContent {
  rel_path: string;
  file_name: string;
  format: string;
  raw: string;
}

export interface ServerInfo {
  server_dir: string;
  local_ip: string;
  public_ip: string | null;
  port: number;
  max_players: number;
  motd: string;
  loader: string;
  ram_allocated_gb: number;
  mods: ModInfo[];
  launch_args_file: string | null;
}

export interface MetricsSnapshot {
  ram_used_gb: number;
  ram_total_gb: number;
  ram_percent: number;
  sys_ram_used_gb: number;
  sys_ram_total_gb: number;
  uptime_secs: number;
}

export interface ServerSnapshot {
  state: ServerState;
  info: ServerInfo;
  players: string[];
  gamemodes: Record<string, string>;
  metrics: MetricsSnapshot;
  logs: LogEntry[];
}

export interface PropertyEntry {
  key: string;
  value: string;
}

export interface ServerPropertiesData {
  entries: PropertyEntry[];
  raw: string;
}

export interface SavePropertiesResponse {
  properties: ServerPropertiesData;
  info: ServerInfo;
}

export interface JvmArgsData {
  xms_mb: number;
  xmx_mb: number;
  extra_args: string[];
  raw: string;
  sys_ram_total_mb: number;
}

export interface SaveJvmArgsResponse {
  jvm: JvmArgsData;
  info: ServerInfo;
}

export interface GameRuleEntry {
  key: string;
  rule_type: "bool" | "int" | string;
  value: string;
}

export interface SaveGameRulesResponse {
  rules: GameRuleEntry[];
  applied_live: boolean;
}

export interface OpEntry {
  uuid: string;
  name: string;
  level: number;
  bypassesPlayerLimit: boolean;
}

export interface WhitelistEntry {
  uuid: string;
  name: string;
}

export interface BannedPlayerEntry {
  uuid: string;
  name: string;
  created: string;
  source: string;
  expires: string;
  reason: string;
}

export interface KnownPlayerEntry {
  uuid: string;
  name: string;
  expiresOn: string | null;
}

export interface PlayerManagementData {
  online: string[];
  ops: OpEntry[];
  whitelist: WhitelistEntry[];
  banned: BannedPlayerEntry[];
  known: KnownPlayerEntry[];
  whitelist_enabled: boolean;
}

export type BackupKind =
  | "manual"
  | "auto"
  | "on_stop"
  | "pre_restart"
  | "pre_restore";

export interface BackupSettings {
  auto_enabled: boolean;
  interval_minutes: number;
  only_when_active: boolean;
  backup_on_stop: boolean;
  backup_on_restart: boolean;
  max_backups: number | null;
  max_total_gb: number | null;
  include_configs: boolean;
  custom_dir: string | null;
}

export interface BackupEntry {
  id: string;
  file_name: string;
  label: string | null;
  kind: BackupKind;
  created_at: number;
  size_bytes: number;
  world_name: string;
  includes_configs: boolean;
  pinned: boolean;
}

export interface BackupProgress {
  busy: boolean;
  phase: string;
  message: string | null;
  last_backup_at: number | null;
  last_error: string | null;
}

export interface BackupOverview {
  settings: BackupSettings;
  backup_dir: string;
  world_name: string;
  backups: BackupEntry[];
  total_size_bytes: number;
  status: BackupProgress;
}
