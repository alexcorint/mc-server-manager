use crate::backups::{
    apply_rotation, build_overview, create_backup_archive, delete_backup as remove_backup_file,
    load_settings as load_backup_settings, resolve_backup_dir, resolve_world_name,
    restore_backup_archive, save_settings as save_backup_settings_file,
    toggle_pin as toggle_backup_pin_file, unix_now_secs,
};
use crate::creator::{
    create_server as run_create_server, detect_java, fetch_loader_versions, fetch_mc_versions,
};
use crate::gamerules::{read_game_rules, write_game_rules};
use crate::info::{
    detect_launch_target, fetch_public_ip, is_server_dir_needs_setup, load_server_info,
    read_jvm_args, read_server_properties, resolve_default_server_dir, scan_mods, write_jvm_args,
    write_server_properties, LaunchTarget,
};
use crate::mod_config::{discover_mod_configs, read_mod_config_file, write_mod_config_file};
use crate::modrinth::{apply_cached_modrinth_metadata, sync_mods_with_modrinth};
use crate::profiles::{
    compare_profile_with_server, discover_local_profiles, import_profile_mods,
};
use crate::players::{
    add_op_offline, add_whitelist_offline, read_players_data, remove_op_offline,
    remove_whitelist_offline, sanitize_single_line, unban_offline, validate_player_name,
};
use crate::{
    BackupEntry, BackupKind, BackupOverview, BackupProgress, BackupSettings,
    CreateServerProgress, CreateServerRequest, GameRuleEntry, JvmArgsData, LocalProfileInfo,
    LogEntry, LogLevel, MetricsSnapshot, ModConfigDiscovery, ModConfigFileContent, ModInfo,
    ModSyncSummary, PlayerManagementData, ProfileComparison, ProfileImportResult, PropertyEntry,
    ServerEvent, ServerInfo, ServerLoaderKind, ServerPropertiesData, ServerSetupStatus,
    ServerSnapshot, ServerState,
};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Instant;
#[cfg(not(windows))]
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{broadcast, Mutex, Notify};

const MAX_LOG_LINES: usize = 600;

struct InnerState {
    server_dir: PathBuf,
    state: ServerState,
    public_ip: Option<String>,
    logs: VecDeque<LogEntry>,
    next_log_id: u64,
    players: HashSet<String>,
    player_gamemodes: HashMap<String, String>,
    pending_gamemode_queries: HashSet<String>,
    child: Option<Child>,
    child_stdin: Option<ChildStdin>,
    child_pid: Option<u32>,
    started_at: Option<Instant>,
    ram_allocated_gb: f64,
    pending_restart: bool,
    graceful_stop_requested: bool,
    metrics: MetricsSnapshot,
    backup_status: BackupProgress,
    last_auto_backup_at: Option<Instant>,
    activity_since_backup: bool,
    save_notify: Arc<Notify>,
    exit_notify: Arc<Notify>,
    exit_watcher_active: bool,
}

#[derive(Clone)]
pub struct ServerManager {
    inner: Arc<Mutex<InnerState>>,
    tx: broadcast::Sender<ServerEvent>,
}

impl Default for ServerManager {
    fn default() -> Self {
        Self::new(resolve_default_server_dir())
    }
}

impl ServerManager {
    pub fn new(server_dir: PathBuf) -> Self {
        let info = load_server_info(&server_dir, None);
        let (tx, _) = broadcast::channel(512);

        let mut sys = System::new();
        sys.refresh_memory();
        let sys_total_gb = bytes_to_gb(sys.total_memory());
        let sys_used_gb = bytes_to_gb(sys.used_memory());

        let inner = Arc::new(Mutex::new(InnerState {
            server_dir,
            state: ServerState::Offline,
            public_ip: None,
            logs: VecDeque::with_capacity(MAX_LOG_LINES),
            next_log_id: 1,
            players: HashSet::new(),
            player_gamemodes: HashMap::new(),
            pending_gamemode_queries: HashSet::new(),
            child: None,
            child_stdin: None,
            child_pid: None,
            started_at: None,
            ram_allocated_gb: info.ram_allocated_gb,
            pending_restart: false,
            graceful_stop_requested: false,
            metrics: MetricsSnapshot {
                ram_used_gb: 0.0,
                ram_total_gb: info.ram_allocated_gb,
                ram_percent: 0,
                sys_ram_used_gb: sys_used_gb,
                sys_ram_total_gb: sys_total_gb,
                uptime_secs: 0,
            },
            backup_status: BackupProgress::default(),
            last_auto_backup_at: None,
            activity_since_backup: false,
            save_notify: Arc::new(Notify::new()),
            exit_notify: Arc::new(Notify::new()),
            exit_watcher_active: false,
        }));

        Self { inner, tx }
    }

    pub fn start_background_tasks(&self) {
        self.spawn_metrics_loop();
        self.spawn_public_ip_lookup();
        self.spawn_modrinth_sync();
        self.spawn_backup_loop();
    }

    pub fn subscribe(&self) -> broadcast::Receiver<ServerEvent> {
        self.tx.subscribe()
    }

    pub async fn get_setup_status(&self) -> ServerSetupStatus {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let (exists, is_empty, needs_setup) = is_server_dir_needs_setup(&server_dir);
        let java = tokio::task::spawn_blocking(detect_java)
            .await
            .unwrap_or(crate::JavaInfo {
                available: false,
                version: None,
                major: None,
                raw: None,
            });
        let mut sys = System::new();
        sys.refresh_memory();
        let sys_ram_total_mb = (sys.total_memory() / (1024 * 1024)) as u32;
        ServerSetupStatus {
            server_dir: server_dir.to_string_lossy().to_string(),
            exists,
            is_empty,
            needs_setup,
            java,
            sys_ram_total_mb,
        }
    }

    pub async fn fetch_mc_versions(&self, loader: ServerLoaderKind) -> Result<Vec<String>, String> {
        fetch_mc_versions(loader).await
    }

    pub async fn fetch_loader_versions(
        &self,
        loader: ServerLoaderKind,
        mc_version: String,
    ) -> Result<Vec<String>, String> {
        fetch_loader_versions(loader, &mc_version).await
    }

    pub async fn create_server(&self, req: CreateServerRequest) -> Result<(), String> {
        let (server_dir, sys_ram_total_mb) = {
            let guard = self.inner.lock().await;
            if guard.state != ServerState::Offline {
                return Err("El servidor está en ejecución.".to_string());
            }
            let (_, _, needs_setup) = is_server_dir_needs_setup(&guard.server_dir);
            if !needs_setup {
                return Err(
                    "La carpeta server/ ya contiene archivos. Solo se puede inicializar si no existe o está vacía."
                        .to_string(),
                );
            }
            let total_mb = (guard.metrics.sys_ram_total_gb * 1024.0).round() as u32;
            (guard.server_dir.clone(), total_mb)
        };

        let tx = self.tx.clone();
        let mut next_log_id = 1u64;
        let res = run_create_server(
            &server_dir,
            &req,
            sys_ram_total_mb,
            |progress| {
                let _ = tx.send(ServerEvent::CreateProgress(progress));
            },
            |line| {
                let entry = LogEntry {
                    id: next_log_id,
                    time: local_hhmmss(),
                    level: if line.to_ascii_lowercase().contains("error")
                        || line.to_ascii_lowercase().contains("exception")
                    {
                        LogLevel::Error
                    } else if line.to_ascii_lowercase().contains("warn") {
                        LogLevel::Warn
                    } else {
                        LogLevel::Info
                    },
                    message: line,
                };
                next_log_id += 1;
                let _ = tx.send(ServerEvent::SetupLog(entry));
            },
        )
        .await;

        match res {
            Ok(()) => {
                let _ = self.refresh_info().await;
                Ok(())
            }
            Err(err) => {
                let _ = self.tx.send(ServerEvent::CreateProgress(CreateServerProgress {
                    busy: false,
                    phase: "error".to_string(),
                    percent: 0,
                    message: err.clone(),
                    done: false,
                    error: Some(err.clone()),
                    loader: Some(req.loader),
                }));
                Err(err)
            }
        }
    }

    fn spawn_public_ip_lookup(&self) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let ip = fetch_public_ip().await;
            let mut guard = mgr.inner.lock().await;
            guard.public_ip = ip.clone();
            let _ = mgr.tx.send(ServerEvent::PublicIp(ip));
        });
    }

    fn spawn_modrinth_sync(&self) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let _ = mgr.sync_mods_modrinth(false).await;
        });
    }

    pub async fn sync_mods_modrinth(
        &self,
        force_refresh: bool,
    ) -> Result<ModSyncSummary, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let local_mods = scan_mods(&server_dir);
        let summary = sync_mods_with_modrinth(&server_dir, local_mods, force_refresh).await?;
        let _ = self.tx.send(ServerEvent::Mods(summary.mods.clone()));
        Ok(summary)
    }

    pub async fn discover_mod_configs(
        &self,
        jar_file_name: String,
        slug: Option<String>,
    ) -> ModConfigDiscovery {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        discover_mod_configs(&server_dir, &jar_file_name, slug.as_deref())
    }

    pub async fn read_mod_config_file(
        &self,
        rel_path: String,
    ) -> Result<ModConfigFileContent, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        read_mod_config_file(&server_dir, &rel_path)
    }

    pub async fn write_mod_config_file(
        &self,
        rel_path: String,
        raw: String,
    ) -> Result<ModConfigFileContent, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        write_mod_config_file(&server_dir, &rel_path, &raw)
    }

    pub async fn toggle_mod(&self, file_name: String) -> Result<ModInfo, String> {
        if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
            return Err("Nombre de mod no válido.".to_string());
        }

        let lower = file_name.to_ascii_lowercase();
        let next_name = if lower.ends_with(".jar") {
            format!("{file_name}.disabled")
        } else if lower.ends_with(".jar.disabled") {
            file_name[..file_name.len() - ".disabled".len()].to_string()
        } else {
            return Err("El archivo debe ser .jar o .jar.disabled.".to_string());
        };

        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let mods_dir = server_dir.join("mods");
        let src = mods_dir.join(&file_name);
        let dst = mods_dir.join(&next_name);

        if !src.is_file() {
            return Err(format!("No se encontró el archivo {file_name}."));
        }
        if dst.exists() {
            return Err(format!("Ya existe un archivo llamado {next_name}."));
        }

        std::fs::rename(&src, &dst)
            .map_err(|e| format!("No se pudo renombrar {file_name}: {e}"))?;

        let mods = apply_cached_modrinth_metadata(&server_dir, scan_mods(&server_dir));
        let updated = mods
            .iter()
            .find(|m| m.file_name == next_name)
            .cloned()
            .ok_or_else(|| "No se pudo leer el estado actualizado del mod.".to_string())?;
        let _ = self.tx.send(ServerEvent::Mods(mods));
        Ok(updated)
    }

    pub fn discover_local_profiles(&self) -> Vec<LocalProfileInfo> {
        discover_local_profiles()
    }

    pub async fn compare_profile(&self, mods_dir: String) -> Result<ProfileComparison, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        compare_profile_with_server(&server_dir, &mods_dir)
    }

    pub async fn import_profile_mods(
        &self,
        mods_dir: String,
        copy_files: Vec<String>,
        disable_server_files: Vec<String>,
    ) -> Result<ProfileImportResult, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let result =
            import_profile_mods(&server_dir, &mods_dir, &copy_files, &disable_server_files)?;
        let _ = self.tx.send(ServerEvent::Mods(result.mods.clone()));
        Ok(result)
    }

    pub async fn get_backup_overview(&self) -> BackupOverview {
        let (server_dir, status) = {
            let guard = self.inner.lock().await;
            (guard.server_dir.clone(), guard.backup_status.clone())
        };
        tokio::task::spawn_blocking(move || build_overview(&server_dir, status))
            .await
            .unwrap_or_else(|_| BackupOverview {
                settings: BackupSettings::default(),
                backup_dir: String::new(),
                world_name: "world".to_string(),
                backups: Vec::new(),
                total_size_bytes: 0,
                status: BackupProgress::default(),
            })
    }

    pub async fn get_backups_dir(&self) -> PathBuf {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let settings = load_backup_settings(&server_dir);
        resolve_backup_dir(&server_dir, &settings)
    }

    pub async fn save_backup_settings(
        &self,
        settings: BackupSettings,
    ) -> Result<BackupSettings, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let saved = save_backup_settings_file(&server_dir, settings)?;
        let mut guard = self.inner.lock().await;
        if saved.auto_enabled && guard.last_auto_backup_at.is_none() {
            guard.last_auto_backup_at = Some(Instant::now());
        }
        Ok(saved)
    }

    async fn emit_backup_status(
        &self,
        busy: bool,
        phase: &str,
        message: Option<String>,
        last_backup_at: Option<u64>,
        last_error: Option<String>,
    ) {
        let mut guard = self.inner.lock().await;
        guard.backup_status.busy = busy;
        guard.backup_status.phase = phase.to_string();
        guard.backup_status.message = message;
        if let Some(ts) = last_backup_at {
            guard.backup_status.last_backup_at = Some(ts);
        }
        guard.backup_status.last_error = last_error;
        let _ = self.tx.send(ServerEvent::Backup(guard.backup_status.clone()));
    }

    async fn send_silent_command(&self, cmd: &str) -> Result<(), String> {
        let mut guard = self.inner.lock().await;
        let stdin = guard
            .child_stdin
            .as_mut()
            .ok_or_else(|| "El servidor no está activo.".to_string())?;
        let line = format!("{cmd}\n");
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("Error enviando '{cmd}': {e}"))?;
        stdin
            .flush()
            .await
            .map_err(|e| format!("Error enviando '{cmd}': {e}"))?;
        Ok(())
    }

    pub async fn create_backup(
        &self,
        kind: BackupKind,
        label: Option<String>,
        include_configs_override: Option<bool>,
    ) -> Result<BackupEntry, String> {
        self.create_backup_with_protected(kind, label, include_configs_override, None)
            .await
    }

    async fn create_backup_with_protected(
        &self,
        kind: BackupKind,
        label: Option<String>,
        include_configs_override: Option<bool>,
        extra_protect_id: Option<&str>,
    ) -> Result<BackupEntry, String> {
        let (server_dir, is_online, save_notify) = {
            let mut guard = self.inner.lock().await;
            if guard.backup_status.busy {
                return Err("Ya hay una operación de backup en curso.".to_string());
            }
            guard.backup_status.busy = true;
            guard.backup_status.phase = "saving".to_string();
            guard.backup_status.message = Some("Preparando copia de seguridad...".to_string());
            guard.backup_status.last_error = None;
            let _ = self.tx.send(ServerEvent::Backup(guard.backup_status.clone()));
            (
                guard.server_dir.clone(),
                guard.state == ServerState::Online,
                guard.save_notify.clone(),
            )
        };

        let settings = load_backup_settings(&server_dir);
        let world_name = resolve_world_name(&server_dir);
        let backup_dir = resolve_backup_dir(&server_dir, &settings);
        let include_configs = include_configs_override.unwrap_or(settings.include_configs);

        let mut save_disabled = false;
        if is_online {
            let _ = self.send_silent_command("save-off").await;
            save_disabled = true;
            let notified = save_notify.notified();
            if self.send_silent_command("save-all flush").await.is_ok() {
                let _ = tokio::time::timeout(std::time::Duration::from_secs(15), notified).await;
            }
        }

        self.emit_backup_status(
            true,
            "archiving",
            Some(format!("Comprimiendo '{world_name}'...")),
            None,
            None,
        )
        .await;

        let s_dir = server_dir.clone();
        let b_dir = backup_dir.clone();
        let w_name = world_name.clone();
        let lbl = label.clone();

        let archive_res = tokio::task::spawn_blocking(move || {
            create_backup_archive(&s_dir, &b_dir, &w_name, kind, lbl.as_deref(), include_configs)
        })
        .await
        .map_err(|e| format!("Error interno creando backup: {e}"))
        .and_then(|r| r);

        if save_disabled {
            let _ = self.send_silent_command("save-on").await;
        }

        let entry = match archive_res {
            Ok(e) => e,
            Err(err) => {
                self.emit_backup_status(false, "error", Some(err.clone()), None, Some(err.clone()))
                    .await;
                self.push_log(LogLevel::Error, format!("Backup fallido: {err}"))
                    .await;
                return Err(err);
            }
        };

        // Rotation after archive succeeds
        let rot_b_dir = backup_dir.clone();
        let rot_w_name = world_name.clone();
        let rot_settings = settings.clone();
        let mut protect_ids = vec![entry.id.clone()];
        if let Some(extra) = extra_protect_id {
            if !extra.is_empty() && extra != entry.id {
                protect_ids.push(extra.to_string());
            }
        }
        let deleted = tokio::task::spawn_blocking(move || {
            apply_rotation(&rot_b_dir, &rot_w_name, &rot_settings, &protect_ids)
        })
        .await
        .unwrap_or(0);

        {
            let mut guard = self.inner.lock().await;
            guard.last_auto_backup_at = Some(Instant::now());
            guard.activity_since_backup = !guard.players.is_empty();
        }

        let now = unix_now_secs();
        let msg = if deleted > 0 {
            format!(
                "Copia creada ({}). Se rotaron {deleted} copia(s) antigua(s).",
                entry.file_name
            )
        } else {
            format!("Copia creada ({}).", entry.file_name)
        };
        self.emit_backup_status(false, "done", Some(msg.clone()), Some(now), None)
            .await;
        self.push_log(LogLevel::Info, msg).await;

        Ok(entry)
    }

    pub async fn delete_backup(&self, id: String) -> Result<(), String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            if guard.backup_status.busy {
                return Err("Hay una operación de backup en curso.".to_string());
            }
            guard.server_dir.clone()
        };
        let settings = load_backup_settings(&server_dir);
        let backup_dir = resolve_backup_dir(&server_dir, &settings);
        tokio::task::spawn_blocking(move || remove_backup_file(&backup_dir, &id))
            .await
            .map_err(|e| format!("Error interno eliminando backup: {e}"))?
    }

    pub async fn toggle_backup_pin(&self, id: String) -> Result<BackupEntry, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        let settings = load_backup_settings(&server_dir);
        let backup_dir = resolve_backup_dir(&server_dir, &settings);
        let world_name = resolve_world_name(&server_dir);
        tokio::task::spawn_blocking(move || toggle_backup_pin_file(&backup_dir, &id, &world_name))
            .await
            .map_err(|e| format!("Error interno actualizando backup: {e}"))?
    }

    pub async fn restore_backup(
        &self,
        id: String,
        create_safety_backup: bool,
    ) -> Result<BackupEntry, String> {
        {
            let guard = self.inner.lock().await;
            if guard.state != ServerState::Offline {
                return Err(
                    "Detén el servidor antes de restaurar una copia de seguridad.".to_string(),
                );
            }
            if guard.backup_status.busy {
                return Err("Ya hay una operación de backup en curso.".to_string());
            }
        }

        if create_safety_backup {
            let _ = self
                .create_backup_with_protected(
                    BackupKind::PreRestore,
                    Some("pre-restauracion".to_string()),
                    None,
                    Some(&id),
                )
                .await?;
        }

        let server_dir = {
            let mut guard = self.inner.lock().await;
            guard.backup_status.busy = true;
            guard.backup_status.phase = "restoring".to_string();
            guard.backup_status.message = Some("Restaurando copia de seguridad...".to_string());
            guard.backup_status.last_error = None;
            let _ = self.tx.send(ServerEvent::Backup(guard.backup_status.clone()));
            guard.server_dir.clone()
        };

        let settings = load_backup_settings(&server_dir);
        let backup_dir = resolve_backup_dir(&server_dir, &settings);
        let world_name = resolve_world_name(&server_dir);

        let restore_res = tokio::task::spawn_blocking(move || {
            restore_backup_archive(&server_dir, &backup_dir, &id, &world_name)
        })
        .await
        .map_err(|e| format!("Error interno restaurando backup: {e}"))
        .and_then(|r| r);

        match restore_res {
            Ok(entry) => {
                let msg = format!("Mundo restaurado desde '{}'.", entry.file_name);
                self.emit_backup_status(false, "done", Some(msg.clone()), None, None)
                    .await;
                self.push_log(LogLevel::Info, msg).await;
                Ok(entry)
            }
            Err(err) => {
                self.emit_backup_status(false, "error", Some(err.clone()), None, Some(err.clone()))
                    .await;
                self.push_log(LogLevel::Error, format!("Restauración fallida: {err}"))
                    .await;
                Err(err)
            }
        }
    }

    fn spawn_backup_loop(&self) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30));
            loop {
                ticker.tick().await;
                let (server_dir, is_online, is_busy, last_backup, has_activity) = {
                    let guard = mgr.inner.lock().await;
                    (
                        guard.server_dir.clone(),
                        guard.state == ServerState::Online,
                        guard.backup_status.busy,
                        guard.last_auto_backup_at,
                        !guard.players.is_empty() || guard.activity_since_backup,
                    )
                };

                if !is_online || is_busy {
                    continue;
                }

                let settings = load_backup_settings(&server_dir);
                if !settings.auto_enabled {
                    continue;
                }
                if settings.max_backups == Some(0)
                    || settings.max_total_gb.map(|gb| gb <= 0.0).unwrap_or(false)
                {
                    continue;
                }

                let interval =
                    std::time::Duration::from_secs(u64::from(settings.interval_minutes) * 60);
                let elapsed_ok = match last_backup {
                    Some(t) => t.elapsed() >= interval,
                    None => false,
                };
                if !elapsed_ok {
                    continue;
                }
                if settings.only_when_active && !has_activity {
                    continue;
                }

                let _ = mgr.create_backup(BackupKind::Auto, None, None).await;
            }
        });
    }

    fn spawn_metrics_loop(&self) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let mut sys = System::new();
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(2));
            loop {
                ticker.tick().await;
                sys.refresh_memory();

                let mut guard = mgr.inner.lock().await;
                let sys_total_gb = bytes_to_gb(sys.total_memory());
                let sys_used_gb = bytes_to_gb(sys.used_memory());

                let (ram_used_gb, ram_percent, uptime_secs) = if let Some(pid_u32) = guard.child_pid {
                    let pid = Pid::from_u32(pid_u32);
                    sys.refresh_processes_specifics(
                        ProcessesToUpdate::Some(&[pid]),
                        true,
                        ProcessRefreshKind::nothing().with_memory(),
                    );
                    let used = sys
                        .process(pid)
                        .map(|p| bytes_to_gb(p.memory()))
                        .unwrap_or(0.0);
                    let total = guard.ram_allocated_gb.max(0.1);
                    let pct = ((used / total) * 100.0).round().clamp(0.0, 100.0) as u32;
                    let up = guard.started_at.map(|s| s.elapsed().as_secs()).unwrap_or(0);
                    (used, pct, up)
                } else {
                    (0.0, 0, 0)
                };

                let snap = MetricsSnapshot {
                    ram_used_gb,
                    ram_total_gb: guard.ram_allocated_gb,
                    ram_percent,
                    sys_ram_used_gb: sys_used_gb,
                    sys_ram_total_gb: sys_total_gb,
                    uptime_secs,
                };
                guard.metrics = snap.clone();
                let _ = mgr.tx.send(ServerEvent::Metrics(snap));
            }
        });
    }

    pub async fn snapshot(&self) -> ServerSnapshot {
        let guard = self.inner.lock().await;
        let info = load_server_info(&guard.server_dir, guard.public_ip.clone());
        let mut players: Vec<String> = guard.players.iter().cloned().collect();
        players.sort_by_key(|a| a.to_lowercase());
        ServerSnapshot {
            state: guard.state,
            info,
            players,
            gamemodes: guard.player_gamemodes.clone(),
            metrics: guard.metrics.clone(),
            logs: guard.logs.iter().cloned().collect(),
        }
    }

    pub async fn refresh_info(&self) -> ServerInfo {
        let (info, should_retry_ip) = {
            let guard = self.inner.lock().await;
            let info = load_server_info(&guard.server_dir, guard.public_ip.clone());
            (info, guard.public_ip.is_none())
        };
        if should_retry_ip {
            self.spawn_public_ip_lookup();
        }
        info
    }

    pub async fn get_server_properties(&self) -> Result<ServerPropertiesData, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        read_server_properties(&server_dir.join("server.properties"))
    }

    pub async fn save_server_properties(
        &self,
        entries: Vec<PropertyEntry>,
    ) -> Result<(ServerPropertiesData, ServerInfo), String> {
        let (server_dir, public_ip) = {
            let guard = self.inner.lock().await;
            (guard.server_dir.clone(), guard.public_ip.clone())
        };
        let props = write_server_properties(&server_dir.join("server.properties"), &entries)?;
        let info = load_server_info(&server_dir, public_ip);
        Ok((props, info))
    }

    pub async fn get_jvm_args(&self) -> Result<JvmArgsData, String> {
        let mut sys = System::new();
        sys.refresh_memory();
        let sys_ram_total_mb = (sys.total_memory() / (1024 * 1024)) as u32;
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        read_jvm_args(&server_dir.join("user_jvm_args.txt"), sys_ram_total_mb)
    }

    pub async fn save_jvm_args(
        &self,
        xms_mb: u32,
        xmx_mb: u32,
        extra_args: Vec<String>,
    ) -> Result<(JvmArgsData, ServerInfo), String> {
        let mut sys = System::new();
        sys.refresh_memory();
        let sys_ram_total_mb = (sys.total_memory() / (1024 * 1024)) as u32;
        let (server_dir, public_ip) = {
            let guard = self.inner.lock().await;
            (guard.server_dir.clone(), guard.public_ip.clone())
        };
        let jvm = write_jvm_args(
            &server_dir.join("user_jvm_args.txt"),
            xms_mb,
            xmx_mb,
            &extra_args,
            sys_ram_total_mb,
        )?;
        let info = load_server_info(&server_dir, public_ip);
        {
            let mut guard = self.inner.lock().await;
            guard.ram_allocated_gb = info.ram_allocated_gb;
            guard.metrics.ram_total_gb = info.ram_allocated_gb;
        }
        Ok((jvm, info))
    }

    pub async fn get_game_rules(&self) -> Result<Vec<GameRuleEntry>, String> {
        let server_dir = {
            let guard = self.inner.lock().await;
            guard.server_dir.clone()
        };
        read_game_rules(&server_dir)
    }

    pub async fn save_game_rules(
        &self,
        entries: Vec<GameRuleEntry>,
    ) -> Result<(Vec<GameRuleEntry>, bool), String> {
        let (server_dir, state) = {
            let guard = self.inner.lock().await;
            (guard.server_dir.clone(), guard.state)
        };

        match state {
            ServerState::Offline => {
                let updated = write_game_rules(&server_dir, &entries)?;
                Ok((updated, false))
            }
            ServerState::Online => {
                for entry in &entries {
                    let key = entry.key.trim();
                    if key.is_empty()
                        || !key
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ':' | '.' | '-'))
                    {
                        return Err(format!("Clave de gamerule no válida: {}", entry.key));
                    }
                    let val = match entry.rule_type.as_str() {
                        "bool" => match entry.value.trim().to_ascii_lowercase().as_str() {
                            "true" | "1" => "true".to_string(),
                            "false" | "0" => "false".to_string(),
                            other => {
                                return Err(format!(
                                    "Valor booleano inválido para {}: {other}",
                                    entry.key
                                ))
                            }
                        },
                        "int" => {
                            let n = entry.value.trim().parse::<i32>().map_err(|_| {
                                format!("Entero inválido para {}: {}", entry.key, entry.value)
                            })?;
                            n.to_string()
                        }
                        other => {
                            return Err(format!(
                                "Tipo de gamerule no soportado ({other}) para {}",
                                entry.key
                            ))
                        }
                    };
                    let cmd = format!("/gamerule {key} {val}");
                    self.send_command(&cmd).await?;
                }
                Ok((entries, true))
            }
            _ => Err(
                "Espera a que el servidor termine de iniciar o detenerse para guardar gamerules."
                    .to_string(),
            ),
        }
    }

    pub async fn clear_logs(&self) {
        let mut guard = self.inner.lock().await;
        guard.logs.clear();
    }

    pub async fn get_players_data(&self) -> PlayerManagementData {
        let (server_dir, online) = {
            let guard = self.inner.lock().await;
            (
                guard.server_dir.clone(),
                guard.players.iter().cloned().collect::<Vec<_>>(),
            )
        };
        read_players_data(&server_dir, online)
    }

    pub async fn player_action(
        &self,
        action: &str,
        player: &str,
        reason: Option<&str>,
        gamemode: Option<&str>,
        message: Option<&str>,
        target: Option<&str>,
    ) -> Result<PlayerManagementData, String> {
        let clean_player = if matches!(action, "whitelist_on" | "whitelist_off") {
            String::new()
        } else {
            validate_player_name(player)?
        };

        let (server_dir, is_online) = {
            let guard = self.inner.lock().await;
            (guard.server_dir.clone(), guard.state == ServerState::Online)
        };

        let clean_reason = reason.map(sanitize_single_line).filter(|s| !s.is_empty());

        match action {
            "kick" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para expulsar jugadores.".to_string());
                }
                let cmd = match clean_reason {
                    Some(r) => format!("/kick {clean_player} {r}"),
                    None => format!("/kick {clean_player}"),
                };
                self.send_command(&cmd).await?;
            }
            "ban" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para banear jugadores.".to_string());
                }
                let cmd = match clean_reason {
                    Some(r) => format!("/ban {clean_player} {r}"),
                    None => format!("/ban {clean_player}"),
                };
                self.send_command(&cmd).await?;
            }
            "unban" => {
                if is_online {
                    self.send_command(&format!("/pardon {clean_player}")).await?;
                } else {
                    unban_offline(&server_dir, &clean_player)?;
                }
            }
            "op" => {
                if is_online {
                    self.send_command(&format!("/op {clean_player}")).await?;
                } else {
                    add_op_offline(&server_dir, &clean_player, 4)?;
                }
            }
            "deop" => {
                if is_online {
                    self.send_command(&format!("/deop {clean_player}")).await?;
                } else {
                    remove_op_offline(&server_dir, &clean_player)?;
                }
            }
            "whitelist_add" => {
                if is_online {
                    self.send_command(&format!("/whitelist add {clean_player}"))
                        .await?;
                } else {
                    add_whitelist_offline(&server_dir, &clean_player)?;
                }
            }
            "whitelist_remove" => {
                if is_online {
                    self.send_command(&format!("/whitelist remove {clean_player}"))
                        .await?;
                } else {
                    remove_whitelist_offline(&server_dir, &clean_player)?;
                }
            }
            "whitelist_on" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para usar /whitelist on. Puedes cambiar white-list en Propiedades.".to_string());
                }
                self.send_command("/whitelist on").await?;
            }
            "whitelist_off" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para usar /whitelist off. Puedes cambiar white-list en Propiedades.".to_string());
                }
                self.send_command("/whitelist off").await?;
            }
            "gamemode" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para cambiar el modo de juego.".to_string());
                }
                let mode = gamemode
                    .map(|m| m.trim().to_ascii_lowercase())
                    .unwrap_or_default();
                if !matches!(
                    mode.as_str(),
                    "survival" | "creative" | "adventure" | "spectator"
                ) {
                    return Err("Modo de juego no válido.".to_string());
                }
                self.send_command(&format!("/gamemode {mode} {clean_player}"))
                    .await?;
                let mut guard = self.inner.lock().await;
                guard
                    .player_gamemodes
                    .insert(clean_player.to_lowercase(), mode);
                let _ = self
                    .tx
                    .send(ServerEvent::Gamemodes(guard.player_gamemodes.clone()));
            }
            "tell" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para enviar mensajes privados.".to_string());
                }
                let msg = message
                    .map(sanitize_single_line)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "El mensaje no puede estar vacío.".to_string())?;
                self.send_command(&format!("/tell {clean_player} {msg}"))
                    .await?;
            }
            "tp" => {
                if !is_online {
                    return Err("El servidor debe estar en línea para teletransportar jugadores.".to_string());
                }
                let dest = validate_player_name(target.unwrap_or_default())?;
                self.send_command(&format!("/tp {clean_player} {dest}"))
                    .await?;
            }
            _ => return Err(format!("Acción desconocida: {action}")),
        }

        if is_online {
            // Give Minecraft a brief moment to flush ops.json / whitelist.json / banned-players.json
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        }

        Ok(self.get_players_data().await)
    }

    pub fn current_state_try(&self) -> Option<ServerState> {
        self.inner.try_lock().ok().map(|g| g.state)
    }

    pub fn is_backup_busy_try(&self) -> bool {
        self.inner
            .try_lock()
            .ok()
            .map(|g| g.backup_status.busy)
            .unwrap_or(false)
    }

    /// Gracefully stops the server (if running), prevents any pending restart,
    /// and waits for both the server process and any active/on-stop backup to finish.
    pub async fn graceful_shutdown(&self) {
        let should_send_stop = {
            let mut guard = self.inner.lock().await;
            guard.pending_restart = false;
            match guard.state {
                ServerState::Offline => false,
                ServerState::Stopping | ServerState::Restarting => {
                    guard.state = ServerState::Stopping;
                    guard.graceful_stop_requested = true;
                    let _ = self.tx.send(ServerEvent::State(ServerState::Stopping));
                    false
                }
                ServerState::Starting | ServerState::Online => true,
            }
        };

        if should_send_stop {
            let _ = self.stop().await;
        }

        // Wait up to 60s for the Minecraft server to save and exit cleanly,
        // and up to 120s for any active or on-stop backup to complete.
        // We wait on `exit_watcher_active` so `backup_on_stop` cannot race past us.
        let exit_deadline = Instant::now() + std::time::Duration::from_secs(60);
        loop {
            let (offline, watcher_active, notify) = {
                let guard = self.inner.lock().await;
                (
                    guard.state == ServerState::Offline,
                    guard.exit_watcher_active,
                    guard.exit_notify.clone(),
                )
            };
            if offline && !watcher_active {
                break;
            }
            let remaining = exit_deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            let _ = tokio::time::timeout(
                remaining.min(std::time::Duration::from_millis(250)),
                notify.notified(),
            )
            .await;
        }

        // Wait up to 120s for any running backup archive to complete safely.
        for _ in 0..480 {
            let busy = {
                let guard = self.inner.lock().await;
                guard.backup_status.busy
            };
            if !busy {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }
    }

    pub async fn start(&self) -> Result<(), String> {
        let (server_dir, launch_target) = {
            let guard = self.inner.lock().await;
            if guard.state != ServerState::Offline {
                return Err("El servidor ya está iniciado o en transición.".to_string());
            }
            if guard.backup_status.busy {
                return Err(
                    "Hay una operación de backup o restauración en curso. Espera a que termine antes de iniciar."
                        .to_string(),
                );
            }
            let (target, _) = detect_launch_target(&guard.server_dir);
            (guard.server_dir.clone(), target)
        };

        let mut cmd = Command::new("java");
        cmd.current_dir(&server_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if server_dir.join("user_jvm_args.txt").is_file() {
            cmd.arg("@user_jvm_args.txt");
        }
        match launch_target {
            Some(LaunchTarget::ArgsFile(args_file)) => {
                cmd.arg(format!("@{args_file}"));
            }
            Some(LaunchTarget::Jar(jar_file)) => {
                cmd.arg("-jar").arg(jar_file);
            }
            None => {
                return Err(
                    "No se encontró un archivo de arranque (win_args.txt, unix_args.txt o server.jar) para iniciar el servidor."
                        .to_string(),
                );
            }
        }
        cmd.arg("nogui");

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("No se pudo ejecutar java: {e}"))?;

        let pid = child.id();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let stdin = child.stdin.take();

        {
            let mut guard = self.inner.lock().await;
            guard.child = Some(child);
            guard.child_stdin = stdin;
            guard.child_pid = pid;
            guard.started_at = Some(Instant::now());
            guard.players.clear();
            guard.player_gamemodes.clear();
            guard.pending_gamemode_queries.clear();
            guard.state = ServerState::Starting;
            guard.exit_watcher_active = true;
            let _ = self.tx.send(ServerEvent::State(ServerState::Starting));
            let _ = self.tx.send(ServerEvent::Players(Vec::new()));
            let _ = self.tx.send(ServerEvent::Gamemodes(HashMap::new()));
        }

        self.push_log(LogLevel::Info, "Launching JVM server process...".to_string())
            .await;

        if let Some(out) = stdout {
            self.spawn_stream_reader(out, false);
        }
        if let Some(err) = stderr {
            self.spawn_stream_reader(err, true);
        }

        self.spawn_exit_watcher();
        Ok(())
    }

    pub async fn stop(&self) -> Result<(), String> {
        {
            let mut guard = self.inner.lock().await;
            if guard.state == ServerState::Offline {
                return Ok(());
            }
            guard.state = ServerState::Stopping;
            guard.pending_restart = false;
            guard.graceful_stop_requested = true;
            let _ = self.tx.send(ServerEvent::State(ServerState::Stopping));
        }

        self.send_command("stop").await
    }

    pub async fn restart(&self) -> Result<(), String> {
        {
            let mut guard = self.inner.lock().await;
            if guard.state == ServerState::Offline {
                drop(guard);
                return self.start().await;
            }
            guard.state = ServerState::Restarting;
            guard.pending_restart = true;
            guard.graceful_stop_requested = true;
            let _ = self.tx.send(ServerEvent::State(ServerState::Restarting));
        }

        self.send_command("stop").await
    }

    pub async fn force_kill(&self) -> Result<(), String> {
        let mut child_opt = {
            let mut guard = self.inner.lock().await;
            guard.pending_restart = false;
            guard.graceful_stop_requested = false;
            guard.child_stdin = None;
            guard.child.take()
        };

        if let Some(child) = child_opt.as_mut() {
            child
                .kill()
                .await
                .map_err(|e| format!("No se pudo forzar el cierre del proceso: {e}"))?;
        }

        {
            let mut guard = self.inner.lock().await;
            guard.child_pid = None;
            guard.started_at = None;
            guard.players.clear();
            guard.player_gamemodes.clear();
            guard.pending_gamemode_queries.clear();
            guard.state = ServerState::Offline;
            let _ = self.tx.send(ServerEvent::Players(Vec::new()));
            let _ = self.tx.send(ServerEvent::Gamemodes(HashMap::new()));
            let _ = self.tx.send(ServerEvent::State(ServerState::Offline));
        }

        self.push_log(
            LogLevel::Warn,
            "Proceso del servidor terminado forzosamente (Force Kill).".to_string(),
        )
        .await;

        Ok(())
    }

    pub async fn send_command(&self, raw: &str) -> Result<(), String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        if trimmed.contains('\r') || trimmed.contains('\n') {
            return Err("El comando no puede contener saltos de línea.".to_string());
        }

        let cmd = trimmed.strip_prefix('/').unwrap_or(trimmed);
        let is_chat = !trimmed.starts_with('/') && cmd != "stop";

        let to_send = if is_chat {
            format!("say {cmd}\n")
        } else {
            format!("{cmd}\n")
        };

        {
            let mut guard = self.inner.lock().await;
            let stdin = guard
                .child_stdin
                .as_mut()
                .ok_or_else(|| "El servidor no está activo.".to_string())?;
            stdin
                .write_all(to_send.as_bytes())
                .await
                .map_err(|e| format!("Error enviando comando: {e}"))?;
            stdin
                .flush()
                .await
                .map_err(|e| format!("Error enviando comando: {e}"))?;
        }

        if is_chat {
            self.push_log(LogLevel::Chat, format!("[Server] {cmd}"))
                .await;
        } else {
            self.push_log(LogLevel::Cmd, format!("/{cmd}")).await;
        }

        Ok(())
    }

    async fn push_log(&self, level: LogLevel, message: String) {
        let mut guard = self.inner.lock().await;
        let entry = LogEntry {
            id: guard.next_log_id,
            time: local_hhmmss(),
            level,
            message,
        };
        guard.next_log_id += 1;
        if guard.logs.len() >= MAX_LOG_LINES {
            guard.logs.pop_front();
        }
        guard.logs.push_back(entry.clone());
        let _ = self.tx.send(ServerEvent::Log(entry));
    }

    fn spawn_stream_reader<R>(&self, reader: R, is_stderr: bool)
    where
        R: tokio::io::AsyncRead + Unpin + Send + 'static,
    {
        let mgr = self.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(reader).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if line.trim().is_empty() {
                    continue;
                }
                mgr.process_log_line(&line, is_stderr).await;
            }
        });
    }

    async fn query_player_gamemode_silent(&self, player: String) {
        let key = player.to_lowercase();
        let cmd = format!("data get entity {player} playerGameType\n");
        let mut guard = self.inner.lock().await;
        if guard.state != ServerState::Online || !guard.players.contains(&player) {
            return;
        }
        if guard.child_stdin.is_none() {
            return;
        }
        guard.pending_gamemode_queries.insert(key);
        if let Some(stdin) = guard.child_stdin.as_mut() {
            let _ = stdin.write_all(cmd.as_bytes()).await;
            let _ = stdin.flush().await;
        }
    }

    async fn process_log_line(&self, line: &str, is_stderr: bool) {
        let (level, clean_msg) = parse_log_line(line, is_stderr);

        // Detect response to `/data get entity <player> playerGameType`
        if let Some((player, mode)) = extract_data_gamemode(&clean_msg) {
            let key = player.to_lowercase();
            let was_pending = {
                let mut guard = self.inner.lock().await;
                guard.player_gamemodes.insert(key.clone(), mode.to_string());
                let _ = self
                    .tx
                    .send(ServerEvent::Gamemodes(guard.player_gamemodes.clone()));
                guard.pending_gamemode_queries.remove(&key)
            };
            if was_pending {
                return;
            }
        }

        // Detect in-game / console gamemode change messages
        if let Some((player, mode)) = extract_gamemode_change(&clean_msg) {
            let mut guard = self.inner.lock().await;
            guard
                .player_gamemodes
                .insert(player.to_lowercase(), mode.to_string());
            let _ = self
                .tx
                .send(ServerEvent::Gamemodes(guard.player_gamemodes.clone()));
        }

        // Detect response to `/save-all flush`
        if clean_msg.contains("Saved the game") || clean_msg.contains("Saved the world") {
            let notify = {
                let guard = self.inner.lock().await;
                guard.save_notify.clone()
            };
            notify.notify_waiters();
        }

        // Detect state transition: Starting -> Online
        if clean_msg.contains("Done (") && clean_msg.contains("For help, type") {
            let mut guard = self.inner.lock().await;
            if guard.state == ServerState::Starting {
                guard.state = ServerState::Online;
                guard.last_auto_backup_at = Some(Instant::now());
                let _ = self.tx.send(ServerEvent::State(ServerState::Online));
            }
        }

        // Detect player join / leave
        if let Some(player) = extract_joined_player(&clean_msg) {
            let inserted = {
                let mut guard = self.inner.lock().await;
                let ins = guard.players.insert(player.clone());
                if ins {
                    guard.activity_since_backup = true;
                    let mut list: Vec<String> = guard.players.iter().cloned().collect();
                    list.sort_by_key(|a| a.to_lowercase());
                    let _ = self.tx.send(ServerEvent::Players(list));
                }
                ins
            };
            if inserted {
                let mgr = self.clone();
                let target = player.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(700)).await;
                    mgr.query_player_gamemode_silent(target).await;
                });
            }
        } else if let Some(player) = extract_left_player(&clean_msg) {
            let mut guard = self.inner.lock().await;
            let key = player.to_lowercase();
            guard.pending_gamemode_queries.remove(&key);
            if guard.player_gamemodes.remove(&key).is_some() {
                let _ = self
                    .tx
                    .send(ServerEvent::Gamemodes(guard.player_gamemodes.clone()));
            }
            if guard.players.remove(&player) {
                let mut list: Vec<String> = guard.players.iter().cloned().collect();
                list.sort_by_key(|a| a.to_lowercase());
                let _ = self.tx.send(ServerEvent::Players(list));
            }
        }

        self.push_log(level, clean_msg).await;
    }

    fn spawn_exit_watcher(&self) {
        let mgr = self.clone();
        tokio::spawn(async move {
            let status = loop {
                let mut guard = mgr.inner.lock().await;
                let Some(child) = guard.child.as_mut() else {
                    break None;
                };
                match child.try_wait() {
                    Ok(Some(st)) => break Some(st),
                    Ok(None) => {
                        drop(guard);
                        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
                    }
                    Err(_) => break None,
                }
            };

            let (should_restart, was_graceful, server_dir) = {
                let mut guard = mgr.inner.lock().await;
                guard.child = None;
                guard.child_stdin = None;
                guard.child_pid = None;
                guard.started_at = None;
                guard.players.clear();
                guard.player_gamemodes.clear();
                guard.pending_gamemode_queries.clear();
                let r = guard.pending_restart;
                let g = guard.graceful_stop_requested;
                guard.pending_restart = false;
                guard.graceful_stop_requested = false;
                guard.state = ServerState::Offline;
                let _ = mgr.tx.send(ServerEvent::Players(Vec::new()));
                let _ = mgr.tx.send(ServerEvent::Gamemodes(HashMap::new()));
                let _ = mgr.tx.send(ServerEvent::State(ServerState::Offline));
                (r, g, guard.server_dir.clone())
            };

            if let Some(st) = status {
                mgr.push_log(LogLevel::Info, format!("Server process exited ({st})."))
                    .await;
            }

            if was_graceful {
                let settings = load_backup_settings(&server_dir);
                if should_restart && settings.backup_on_restart {
                    let _ = mgr.create_backup(BackupKind::PreRestart, None, None).await;
                } else if !should_restart && settings.backup_on_stop {
                    let _ = mgr.create_backup(BackupKind::OnStop, None, None).await;
                }
            }

            {
                let mut guard = mgr.inner.lock().await;
                guard.exit_watcher_active = false;
                guard.exit_notify.notify_waiters();
            }

            if should_restart {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                if let Err(e) = mgr.start().await {
                    mgr.push_log(LogLevel::Error, format!("Restart failed: {e}"))
                        .await;
                }
            }
        });
    }
}

fn bytes_to_gb(bytes: u64) -> f64 {
    let gb = bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    (gb * 10.0).round() / 10.0
}

#[cfg(windows)]
fn local_hhmmss() -> String {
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
    format!("{:02}:{:02}:{:02}", st.hour, st.minute, st.second)
}

#[cfg(not(windows))]
fn local_hhmmss() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let day_secs = secs % 86400;
    let h = day_secs / 3600;
    let m = (day_secs % 3600) / 60;
    let s = day_secs % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

fn parse_log_line(raw: &str, is_stderr: bool) -> (LogLevel, String) {
    // Strip leading Minecraft timestamp bracket like [00:41:08] [Server thread/INFO] ...: msg
    let mut level = if is_stderr {
        LogLevel::Error
    } else {
        LogLevel::Info
    };

    if raw.contains("/WARN]") || raw.contains("WARN]") {
        level = LogLevel::Warn;
    } else if raw.contains("/ERROR]") || raw.contains("ERROR]") || raw.contains("/FATAL]") {
        level = LogLevel::Error;
    }

    let message = if let Some((_, after)) = raw.split_once("]: ") {
        after.to_string()
    } else {
        raw.to_string()
    };

    if matches!(level, LogLevel::Info) && message.starts_with('<') && message.contains("> ") {
        level = LogLevel::Chat;
    } else if matches!(level, LogLevel::Info) && message.starts_with("[Server] ") {
        level = LogLevel::Chat;
    }

    (level, message)
}

fn extract_joined_player(msg: &str) -> Option<String> {
    if let Some(name) = msg.strip_suffix(" joined the game") {
        let trimmed = name.trim();
        if !trimmed.is_empty() && !trimmed.contains(' ') {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn extract_left_player(msg: &str) -> Option<String> {
    if let Some(name) = msg.strip_suffix(" left the game") {
        let trimmed = name.trim();
        if !trimmed.is_empty() && !trimmed.contains(' ') {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn extract_data_gamemode(msg: &str) -> Option<(String, &'static str)> {
    // Example: "alexcori has the following entity data: 1"
    let (name, value) = msg.split_once(" has the following entity data: ")?;
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() || trimmed_name.contains(' ') {
        return None;
    }
    let mode = match value.trim() {
        "0" => "survival",
        "1" => "creative",
        "2" => "adventure",
        "3" => "spectator",
        _ => return None,
    };
    Some((trimmed_name.to_string(), mode))
}

fn extract_gamemode_change(msg: &str) -> Option<(String, &'static str)> {
    // Examples:
    // "Set alexcori's game mode to Creative Mode"
    // "[Server: Set alexcori's game mode to Survival Mode]"
    // "[alexcori: Set own game mode to Spectator Mode]"
    let clean = msg.trim().trim_start_matches('[').trim_end_matches(']');
    let (left, right) = clean.split_once(" game mode to ")?;
    let mode = if right.starts_with("Survival") {
        "survival"
    } else if right.starts_with("Creative") {
        "creative"
    } else if right.starts_with("Adventure") {
        "adventure"
    } else if right.starts_with("Spectator") {
        "spectator"
    } else {
        return None;
    };

    if let Some(pos) = left.find("Set ") {
        let after_set = &left[pos + 4..];
        if after_set.starts_with("own") {
            let sender = left[..pos].trim().trim_end_matches(':').trim();
            if !sender.is_empty() && !sender.contains(' ') {
                return Some((sender.to_string(), mode));
            }
        } else if let Some(target) = after_set.strip_suffix("'s") {
            let name = target.trim();
            if !name.is_empty() && !name.contains(' ') {
                return Some((name.to_string(), mode));
            }
        }
    }
    None
}
