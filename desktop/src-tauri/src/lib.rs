use mcserver_core::{
    BackupEntry, BackupKind, BackupOverview, BackupSettings, CreateServerRequest, GameRuleEntry,
    JvmArgsData, LocalProfileInfo, ModConfigDiscovery, ModConfigFileContent, ModInfo,
    ModSyncSummary, PlayerManagementData, ProfileComparison, ProfileImportResult, PropertyEntry,
    ServerEvent, ServerInfo, ServerLoaderKind, ServerManager, ServerPropertiesData,
    ServerSetupStatus, ServerSnapshot, ServerState,
};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, RunEvent, State, WindowEvent};

#[derive(Serialize, Clone)]
struct CloseRequestedPayload {
    state: ServerState,
    backup_busy: bool,
}

#[derive(Serialize)]
struct SaveGameRulesResponse {
    rules: Vec<GameRuleEntry>,
    applied_live: bool,
}

#[derive(Serialize)]
struct SavePropertiesResponse {
    properties: ServerPropertiesData,
    info: ServerInfo,
}

#[derive(Serialize)]
struct SaveJvmArgsResponse {
    jvm: JvmArgsData,
    info: ServerInfo,
}

#[tauri::command]
async fn get_setup_status(manager: State<'_, ServerManager>) -> Result<ServerSetupStatus, String> {
    Ok(manager.get_setup_status().await)
}

#[tauri::command]
async fn fetch_mc_versions(
    manager: State<'_, ServerManager>,
    loader: ServerLoaderKind,
) -> Result<Vec<String>, String> {
    manager.fetch_mc_versions(loader).await
}

#[tauri::command]
async fn fetch_loader_versions(
    manager: State<'_, ServerManager>,
    loader: ServerLoaderKind,
    mc_version: String,
) -> Result<Vec<String>, String> {
    manager.fetch_loader_versions(loader, mc_version).await
}

#[tauri::command]
async fn create_server(
    manager: State<'_, ServerManager>,
    request: CreateServerRequest,
) -> Result<(), String> {
    manager.create_server(request).await
}

#[tauri::command]
async fn get_snapshot(manager: State<'_, ServerManager>) -> Result<ServerSnapshot, String> {
    Ok(manager.snapshot().await)
}

#[tauri::command]
async fn refresh_info(manager: State<'_, ServerManager>) -> Result<ServerInfo, String> {
    Ok(manager.refresh_info().await)
}

#[tauri::command]
async fn start_server(manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.start().await
}

#[tauri::command]
async fn stop_server(manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.stop().await
}

#[tauri::command]
async fn restart_server(manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.restart().await
}

#[tauri::command]
async fn force_kill_server(manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.force_kill().await
}

#[tauri::command]
async fn stop_and_exit(app: AppHandle, manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.graceful_shutdown().await;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn exit_app(app: AppHandle, manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.graceful_shutdown().await;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn send_command(manager: State<'_, ServerManager>, command: String) -> Result<(), String> {
    manager.send_command(&command).await
}

#[tauri::command]
async fn clear_logs(manager: State<'_, ServerManager>) -> Result<(), String> {
    manager.clear_logs().await;
    Ok(())
}

#[tauri::command]
async fn get_players_data(
    manager: State<'_, ServerManager>,
) -> Result<PlayerManagementData, String> {
    Ok(manager.get_players_data().await)
}

#[tauri::command]
async fn player_action(
    manager: State<'_, ServerManager>,
    action: String,
    player: String,
    reason: Option<String>,
    gamemode: Option<String>,
    message: Option<String>,
    target: Option<String>,
) -> Result<PlayerManagementData, String> {
    manager
        .player_action(
            &action,
            &player,
            reason.as_deref(),
            gamemode.as_deref(),
            message.as_deref(),
            target.as_deref(),
        )
        .await
}

#[tauri::command]
async fn get_server_properties(
    manager: State<'_, ServerManager>,
) -> Result<ServerPropertiesData, String> {
    manager.get_server_properties().await
}

#[tauri::command]
async fn save_server_properties(
    manager: State<'_, ServerManager>,
    entries: Vec<PropertyEntry>,
) -> Result<SavePropertiesResponse, String> {
    let (properties, info) = manager.save_server_properties(entries).await?;
    Ok(SavePropertiesResponse { properties, info })
}

#[tauri::command]
async fn get_jvm_args(manager: State<'_, ServerManager>) -> Result<JvmArgsData, String> {
    manager.get_jvm_args().await
}

#[tauri::command]
async fn save_jvm_args(
    manager: State<'_, ServerManager>,
    xms_mb: u32,
    xmx_mb: u32,
    extra_args: Vec<String>,
) -> Result<SaveJvmArgsResponse, String> {
    let (jvm, info) = manager.save_jvm_args(xms_mb, xmx_mb, extra_args).await?;
    Ok(SaveJvmArgsResponse { jvm, info })
}

#[tauri::command]
async fn get_game_rules(manager: State<'_, ServerManager>) -> Result<Vec<GameRuleEntry>, String> {
    manager.get_game_rules().await
}

#[tauri::command]
async fn save_game_rules(
    manager: State<'_, ServerManager>,
    entries: Vec<GameRuleEntry>,
) -> Result<SaveGameRulesResponse, String> {
    let (rules, applied_live) = manager.save_game_rules(entries).await?;
    Ok(SaveGameRulesResponse {
        rules,
        applied_live,
    })
}

#[tauri::command]
async fn sync_mods_modrinth(
    manager: State<'_, ServerManager>,
    force_refresh: bool,
) -> Result<ModSyncSummary, String> {
    manager.sync_mods_modrinth(force_refresh).await
}

#[tauri::command]
async fn discover_mod_configs(
    manager: State<'_, ServerManager>,
    jar_file_name: String,
    slug: Option<String>,
) -> Result<ModConfigDiscovery, String> {
    Ok(manager.discover_mod_configs(jar_file_name, slug).await)
}

#[tauri::command]
async fn read_mod_config_file(
    manager: State<'_, ServerManager>,
    rel_path: String,
) -> Result<ModConfigFileContent, String> {
    manager.read_mod_config_file(rel_path).await
}

#[tauri::command]
async fn write_mod_config_file(
    manager: State<'_, ServerManager>,
    rel_path: String,
    raw: String,
) -> Result<ModConfigFileContent, String> {
    manager.write_mod_config_file(rel_path, raw).await
}

#[tauri::command]
async fn toggle_mod(
    manager: State<'_, ServerManager>,
    file_name: String,
) -> Result<ModInfo, String> {
    manager.toggle_mod(file_name).await
}

#[tauri::command]
async fn discover_local_profiles(
    manager: State<'_, ServerManager>,
) -> Result<Vec<LocalProfileInfo>, String> {
    Ok(manager.discover_local_profiles())
}

#[tauri::command]
async fn compare_profile(
    manager: State<'_, ServerManager>,
    mods_dir: String,
) -> Result<ProfileComparison, String> {
    manager.compare_profile(mods_dir).await
}

#[tauri::command]
async fn import_profile_mods(
    manager: State<'_, ServerManager>,
    mods_dir: String,
    copy_files: Vec<String>,
    disable_server_files: Vec<String>,
) -> Result<ProfileImportResult, String> {
    manager
        .import_profile_mods(mods_dir, copy_files, disable_server_files)
        .await
}

#[tauri::command]
async fn get_backup_overview(
    manager: State<'_, ServerManager>,
) -> Result<BackupOverview, String> {
    Ok(manager.get_backup_overview().await)
}

#[tauri::command]
async fn save_backup_settings(
    manager: State<'_, ServerManager>,
    settings: BackupSettings,
) -> Result<BackupSettings, String> {
    manager.save_backup_settings(settings).await
}

#[tauri::command]
async fn create_backup(
    manager: State<'_, ServerManager>,
    label: Option<String>,
    include_configs: Option<bool>,
) -> Result<BackupEntry, String> {
    manager
        .create_backup(BackupKind::Manual, label, include_configs)
        .await
}

#[tauri::command]
async fn delete_backup(manager: State<'_, ServerManager>, id: String) -> Result<(), String> {
    manager.delete_backup(id).await
}

#[tauri::command]
async fn toggle_backup_pin(
    manager: State<'_, ServerManager>,
    id: String,
) -> Result<BackupEntry, String> {
    manager.toggle_backup_pin(id).await
}

#[tauri::command]
async fn restore_backup(
    manager: State<'_, ServerManager>,
    id: String,
    create_safety_backup: Option<bool>,
) -> Result<BackupEntry, String> {
    manager
        .restore_backup(id, create_safety_backup.unwrap_or(true))
        .await
}

#[tauri::command]
async fn open_backups_folder(manager: State<'_, ServerManager>) -> Result<(), String> {
    let dir = manager.get_backups_dir().await;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de backups: {e}"))?;

    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("explorer").arg(&dir).spawn();

    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(&dir).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(&dir).spawn();

    status
        .map(|_| ())
        .map_err(|e| format!("No se pudo abrir la carpeta de backups: {e}"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Solo se permiten enlaces http/https".to_string());
    }

    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", trimmed])
        .spawn();

    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(trimmed).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(trimmed).spawn();

    status
        .map(|_| ())
        .map_err(|e| format!("No se pudo abrir el enlace: {e}"))
}

fn forward_events(app: AppHandle, manager: ServerManager) {
    let mut rx = manager.subscribe();
    tauri::async_runtime::spawn(async move {
        while let Ok(event) = rx.recv().await {
            match event {
                ServerEvent::State(s) => {
                    let _ = app.emit("server:state", s);
                }
                ServerEvent::Log(l) => {
                    let _ = app.emit("server:log", l);
                }
                ServerEvent::Players(p) => {
                    let _ = app.emit("server:players", p);
                }
                ServerEvent::Gamemodes(g) => {
                    let _ = app.emit("server:gamemodes", g);
                }
                ServerEvent::Metrics(m) => {
                    let _ = app.emit("server:metrics", m);
                }
                ServerEvent::PublicIp(ip) => {
                    let _ = app.emit("server:public-ip", ip);
                }
                ServerEvent::Mods(mods) => {
                    let _ = app.emit("server:mods", mods);
                }
                ServerEvent::Backup(status) => {
                    let _ = app.emit("server:backup", status);
                }
                ServerEvent::CreateProgress(progress) => {
                    let _ = app.emit("server:create-progress", progress);
                }
                ServerEvent::SetupLog(log) => {
                    let _ = app.emit("server:setup-log", log);
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let manager = ServerManager::default();
    let mgr_for_bg = manager.clone();
    let mgr_for_events = manager.clone();
    let mgr_for_close = manager.clone();
    let mgr_for_exit = manager.clone();
    let mgr_for_ctrlc = manager.clone();
    let allow_exit = Arc::new(AtomicBool::new(false));
    let shutdown_started = Arc::new(AtomicBool::new(false));
    let allow_exit_run = allow_exit.clone();
    let shutdown_started_run = shutdown_started.clone();

    let app = tauri::Builder::default()
        .manage(manager)
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = mgr_for_close
                    .current_state_try()
                    .unwrap_or(ServerState::Offline);
                let backup_busy = mgr_for_close.is_backup_busy_try();
                if state != ServerState::Offline || backup_busy {
                    api.prevent_close();
                    let _ = window.emit(
                        "app:close-requested",
                        CloseRequestedPayload { state, backup_busy },
                    );
                }
            }
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let allow_exit_ctrlc = allow_exit.clone();
            let shutdown_started_ctrlc = shutdown_started.clone();
            tauri::async_runtime::spawn(async move {
                mgr_for_bg.start_background_tasks();
            });
            tauri::async_runtime::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    if !shutdown_started_ctrlc.swap(true, Ordering::SeqCst) {
                        mgr_for_ctrlc.graceful_shutdown().await;
                        allow_exit_ctrlc.store(true, Ordering::SeqCst);
                        app_handle.exit(0);
                    }
                }
            });
            forward_events(app.handle().clone(), mgr_for_events);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_setup_status,
            fetch_mc_versions,
            fetch_loader_versions,
            create_server,
            get_snapshot,
            refresh_info,
            start_server,
            stop_server,
            restart_server,
            force_kill_server,
            stop_and_exit,
            exit_app,
            send_command,
            clear_logs,
            get_players_data,
            player_action,
            get_server_properties,
            save_server_properties,
            get_jvm_args,
            save_jvm_args,
            get_game_rules,
            save_game_rules,
            sync_mods_modrinth,
            discover_mod_configs,
            read_mod_config_file,
            write_mod_config_file,
            toggle_mod,
            get_backup_overview,
            save_backup_settings,
            create_backup,
            delete_backup,
            toggle_backup_pin,
            restore_backup,
            open_backups_folder,
            open_external_url,
            discover_local_profiles,
            compare_profile,
            import_profile_mods,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(move |app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            if allow_exit_run.load(Ordering::SeqCst) {
                return;
            }
            let state = mgr_for_exit
                .current_state_try()
                .unwrap_or(ServerState::Offline);
            let backup_busy = mgr_for_exit.is_backup_busy_try();
            if state != ServerState::Offline || backup_busy {
                api.prevent_exit();
                if !shutdown_started_run.swap(true, Ordering::SeqCst) {
                    let mgr = mgr_for_exit.clone();
                    let handle = app_handle.clone();
                    let allow = allow_exit_run.clone();
                    tauri::async_runtime::spawn(async move {
                        mgr.graceful_shutdown().await;
                        allow.store(true, Ordering::SeqCst);
                        handle.exit(0);
                    });
                }
            }
        }
    });
}
