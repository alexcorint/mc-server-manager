use crate::fs_utils::atomic_write;
use crate::info::{is_server_dir_needs_setup, write_jvm_args};
use crate::{CreateServerProgress, CreateServerRequest, JavaInfo, ServerLoaderKind};
use serde::Deserialize;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

const USER_AGENT: &str = "mcserver-manager/0.1.0 (https://github.com/mcserver-manager)";

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("No se pudo inicializar cliente HTTP: {e}"))
}

pub fn detect_java() -> JavaInfo {
    let mut cmd = std::process::Command::new("java");
    cmd.arg("-version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let Ok(output) = cmd.output() else {
        return JavaInfo {
            available: false,
            version: None,
            major: None,
            raw: None,
        };
    };

    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let combined = if !stderr.trim().is_empty() {
        stderr.trim().to_string()
    } else {
        stdout.trim().to_string()
    };

    if !output.status.success() && combined.is_empty() {
        return JavaInfo {
            available: false,
            version: None,
            major: None,
            raw: None,
        };
    }

    let first_line = combined.lines().next().map(|s| s.trim().to_string());
    let version = first_line.as_deref().and_then(|line| {
        let start = line.find('"')? + 1;
        let rest = &line[start..];
        let end = rest.find('"')?;
        Some(rest[..end].to_string())
    });

    let major = version.as_deref().and_then(|v| {
        let mut parts = v.split('.');
        let first = parts.next()?.parse::<u32>().ok()?;
        if first == 1 {
            parts.next()?.parse::<u32>().ok()
        } else {
            Some(first)
        }
    });

    JavaInfo {
        available: true,
        version,
        major,
        raw: first_line,
    }
}

// ---------------------------------------------------------------------------
// Version discovery
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct MojangManifest {
    versions: Vec<MojangVersionRef>,
}

#[derive(Debug, Deserialize)]
struct MojangVersionRef {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct MojangVersionDetail {
    downloads: MojangDownloads,
}

#[derive(Debug, Deserialize)]
struct MojangDownloads {
    server: Option<MojangDownloadEntry>,
}

#[derive(Debug, Deserialize)]
struct MojangDownloadEntry {
    url: String,
}

#[derive(Debug, Deserialize)]
struct FabricGameVersion {
    version: String,
    stable: bool,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderEntry {
    loader: FabricLoaderMeta,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderMeta {
    version: String,
    stable: bool,
}

#[derive(Debug, Deserialize)]
struct FabricInstallerEntry {
    version: String,
    stable: bool,
}

#[derive(Debug, Deserialize)]
struct PaperProjectV3 {
    versions: std::collections::HashMap<String, Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct PaperBuildV3 {
    id: u64,
    #[serde(default)]
    downloads: std::collections::HashMap<String, PaperDownloadV3>,
}

#[derive(Debug, Deserialize)]
struct PaperDownloadV3 {
    name: String,
    url: String,
}

fn neoforge_mc_version_prefix(mc_version: &str) -> Option<String> {
    let parts: Vec<&str> = mc_version.trim().split('.').collect();
    if parts.len() >= 2 && parts[0] == "1" {
        let minor = parts[1];
        let patch = parts.get(2).copied().unwrap_or("0");
        return Some(format!("{minor}.{patch}."));
    }
    if parts.len() >= 2 {
        return Some(format!("{}.{}.", parts[0], parts[1]));
    }
    None
}

fn derive_mc_from_neoforge(nf_version: &str) -> Option<String> {
    let parts: Vec<&str> = nf_version.trim().split('.').collect();
    if parts.len() < 3 {
        return None;
    }
    let a = parts[0].parse::<u32>().ok()?;
    let b = parts[1].parse::<u32>().ok()?;
    if a >= 25 {
        Some(format!("{a}.{b}"))
    } else if b == 0 {
        Some(format!("1.{a}"))
    } else {
        Some(format!("1.{a}.{b}"))
    }
}

async fn fetch_neoforge_all_versions(client: &reqwest::Client) -> Result<Vec<String>, String> {
    let url = "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml";
    let xml = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar NeoForge Maven: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Respuesta inválida de NeoForge Maven: {e}"))?
        .text()
        .await
        .map_err(|e| format!("No se pudo leer metadatos de NeoForge: {e}"))?;

    let mut versions = Vec::new();
    for line in xml.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("<version>") {
            if let Some(ver) = rest.strip_suffix("</version>") {
                let ver = ver.trim();
                if !ver.is_empty() && !ver.contains("alpha") && !ver.contains("snapshot") {
                    versions.push(ver.to_string());
                }
            }
        }
    }
    versions.reverse();
    Ok(versions)
}

fn compare_mc_versions_desc(a: &str, b: &str) -> std::cmp::Ordering {
    let parse_nums = |s: &str| -> Vec<u32> {
        s.split(['.', '-', '_'])
            .filter_map(|p| p.parse::<u32>().ok())
            .collect()
    };
    let va = parse_nums(a);
    let vb = parse_nums(b);
    for (x, y) in va.iter().zip(vb.iter()) {
        match y.cmp(x) {
            std::cmp::Ordering::Equal => continue,
            ord => return ord,
        }
    }
    vb.len().cmp(&va.len()).then_with(|| b.cmp(a))
}

pub async fn fetch_mc_versions(loader: ServerLoaderKind) -> Result<Vec<String>, String> {
    let client = http_client()?;
    match loader {
        ServerLoaderKind::Vanilla => {
            let manifest: MojangManifest = client
                .get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar versiones de Mojang: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Mojang: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Mojang: {e}"))?;
            Ok(manifest
                .versions
                .into_iter()
                .filter(|v| v.kind == "release")
                .map(|v| v.id)
                .take(40)
                .collect())
        }
        ServerLoaderKind::Fabric => {
            let versions: Vec<FabricGameVersion> = client
                .get("https://meta.fabricmc.net/v2/versions/game")
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar versiones de Fabric: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Fabric: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Fabric: {e}"))?;
            Ok(versions
                .into_iter()
                .filter(|v| v.stable)
                .map(|v| v.version)
                .take(40)
                .collect())
        }
        ServerLoaderKind::Paper => {
            let project: PaperProjectV3 = client
                .get("https://fill.papermc.io/v3/projects/paper")
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar versiones de Paper: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Paper: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Paper: {e}"))?;
            let mut versions: Vec<String> = project
                .versions
                .into_values()
                .flatten()
                .collect();
            versions.sort_by(|a, b| compare_mc_versions_desc(a, b));
            versions.dedup();
            Ok(versions.into_iter().take(40).collect())
        }
        ServerLoaderKind::NeoForge => {
            let all = fetch_neoforge_all_versions(&client).await?;
            let mut seen = HashSet::new();
            let mut mc_versions = Vec::new();
            for ver in all {
                if let Some(mc) = derive_mc_from_neoforge(&ver) {
                    if seen.insert(mc.clone()) {
                        mc_versions.push(mc);
                    }
                }
            }
            Ok(mc_versions.into_iter().take(30).collect())
        }
    }
}

pub async fn fetch_loader_versions(
    loader: ServerLoaderKind,
    mc_version: &str,
) -> Result<Vec<String>, String> {
    let mc = mc_version.trim();
    if mc.is_empty() {
        return Ok(Vec::new());
    }
    let client = http_client()?;
    match loader {
        ServerLoaderKind::Vanilla => Ok(Vec::new()),
        ServerLoaderKind::NeoForge => {
            let all = fetch_neoforge_all_versions(&client).await?;
            let prefix = neoforge_mc_version_prefix(mc)
                .ok_or_else(|| format!("Versión de Minecraft no válida: {mc}"))?;
            let filtered: Vec<String> = all
                .into_iter()
                .filter(|v| v.starts_with(&prefix))
                .take(40)
                .collect();
            Ok(filtered)
        }
        ServerLoaderKind::Fabric => {
            let url = format!("https://meta.fabricmc.net/v2/versions/loader/{mc}");
            let entries: Vec<FabricLoaderEntry> = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar loaders de Fabric: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Fabric: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Fabric: {e}"))?;
            let mut stable: Vec<String> = Vec::new();
            let mut other: Vec<String> = Vec::new();
            for entry in entries {
                if entry.loader.stable {
                    stable.push(entry.loader.version);
                } else {
                    other.push(entry.loader.version);
                }
            }
            stable.extend(other);
            Ok(stable.into_iter().take(30).collect())
        }
        ServerLoaderKind::Paper => {
            let url = format!("https://fill.papermc.io/v3/projects/paper/versions/{mc}/builds");
            let mut builds: Vec<PaperBuildV3> = client
                .get(&url)
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar builds de Paper: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Paper: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Paper: {e}"))?;
            builds.sort_by(|a, b| b.id.cmp(&a.id));
            Ok(builds.into_iter().take(30).map(|b| b.id.to_string()).collect())
        }
    }
}

// ---------------------------------------------------------------------------
// Download helper
// ---------------------------------------------------------------------------

async fn download_to_file<F>(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    mut on_progress: F,
) -> Result<u64, String>
where
    F: FnMut(u64, Option<u64>),
{
    let mut resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Error descargando archivo: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Error HTTP descargando archivo: {e}"))?;

    let total = resp.content_length();
    let mut file = fs::File::create(dest)
        .map_err(|e| format!("No se pudo crear {}: {e}", dest.display()))?;
    let mut downloaded = 0u64;
    let mut last_report = 0u64;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error leyendo descarga: {e}"))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("Error escribiendo {}: {e}", dest.display()))?;
        downloaded += chunk.len() as u64;
        if downloaded - last_report >= 256 * 1024 || total == Some(downloaded) {
            last_report = downloaded;
            on_progress(downloaded, total);
        }
    }

    file.flush()
        .map_err(|e| format!("Error finalizando {}: {e}", dest.display()))?;
    Ok(downloaded)
}

fn write_launch_scripts(server_dir: &Path, jar_name: &str) -> Result<(), String> {
    let bat = format!(
        "@echo off\r\ncd /d \"%~dp0\"\r\njava @user_jvm_args.txt -jar {jar_name} nogui %*\r\npause\r\n"
    );
    let sh = format!(
        "#!/usr/bin/env sh\nexec java @user_jvm_args.txt -jar {jar_name} nogui \"$@\"\n"
    );
    atomic_write(&server_dir.join("run.bat"), bat.as_bytes())?;
    atomic_write(&server_dir.join("run.sh"), sh.as_bytes())?;
    Ok(())
}

fn write_base_server_properties(server_dir: &Path, req: &CreateServerRequest) -> Result<(), String> {
    let motd = req.motd.replace('\r', "").replace('\n', " ").trim().to_string();
    let motd_val = if motd.is_empty() {
        "Minecraft Server".to_string()
    } else {
        motd
    };
    let gamemode = match req.gamemode.trim().to_ascii_lowercase().as_str() {
        "creative" | "adventure" | "spectator" => req.gamemode.trim().to_ascii_lowercase(),
        _ => "survival".to_string(),
    };
    let difficulty = match req.difficulty.trim().to_ascii_lowercase().as_str() {
        "peaceful" | "normal" | "hard" => req.difficulty.trim().to_ascii_lowercase(),
        _ => "easy".to_string(),
    };
    let max_players = req.max_players.clamp(1, 500);
    let port = if req.port == 0 { 25565 } else { req.port };
    let online_mode = if req.online_mode { "true" } else { "false" };

    let content = [
        "#Minecraft server properties",
        "#Generated by mcserver manager",
        &format!("difficulty={difficulty}"),
        "enable-command-block=true",
        "enable-rcon=false",
        &format!("gamemode={gamemode}"),
        "level-name=world",
        "level-type=minecraft\\:normal",
        &format!("max-players={max_players}"),
        &format!("motd={motd_val}"),
        &format!("online-mode={online_mode}"),
        "pvp=true",
        &format!("server-port={port}"),
        "simulation-distance=10",
        "spawn-protection=16",
        "view-distance=10",
        "white-list=false",
        "",
    ]
    .join("\n");

    atomic_write(&server_dir.join("server.properties"), content.as_bytes())
}

// ---------------------------------------------------------------------------
// Main creation pipeline
// ---------------------------------------------------------------------------

pub async fn create_server<FProgress, FLog>(
    server_dir: &Path,
    req: &CreateServerRequest,
    sys_ram_total_mb: u32,
    mut emit_progress: FProgress,
    mut emit_log: FLog,
) -> Result<(), String>
where
    FProgress: FnMut(CreateServerProgress),
    FLog: FnMut(String),
{
    let (_, _, needs_setup) = is_server_dir_needs_setup(server_dir);
    if !needs_setup {
        return Err(
            "La carpeta server/ ya contiene archivos. Solo se puede crear en una carpeta inexistente o vacía."
                .to_string(),
        );
    }
    if !req.accept_eula {
        return Err("Debes aceptar el EULA de Minecraft para crear el servidor.".to_string());
    }
    let mc_version = req.mc_version.trim();
    if mc_version.is_empty() {
        return Err("Selecciona una versión de Minecraft.".to_string());
    }

    let java = detect_java();
    if !java.available {
        return Err(
            "No se encontró Java en el PATH del sistema. Instala Java antes de crear el servidor."
                .to_string(),
        );
    }

    let make_progress = |phase: &str, percent: u8, message: &str| CreateServerProgress {
        busy: true,
        phase: phase.to_string(),
        percent,
        message: message.to_string(),
        done: false,
        error: None,
        loader: Some(req.loader),
    };

    emit_progress(make_progress("preparing", 5, "Preparando carpeta del servidor..."));
    fs::create_dir_all(server_dir)
        .map_err(|e| format!("No se pudo crear {}: {e}", server_dir.display()))?;
    emit_log(format!("Carpeta destino: {}", server_dir.display()));
    if let Some(ref v) = java.raw {
        emit_log(format!("Java detectado: {v}"));
    }

    let client = http_client()?;

    match req.loader {
        ServerLoaderKind::Vanilla => {
            emit_progress(make_progress("resolving", 15, "Consultando manifiesto oficial de Mojang..."));
            let manifest: MojangManifest = client
                .get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")
                .send()
                .await
                .map_err(|e| format!("Error consultando Mojang: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Mojang: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Mojang: {e}"))?;

            let vref = manifest
                .versions
                .into_iter()
                .find(|v| v.id == mc_version)
                .ok_or_else(|| format!("No se encontró la versión Vanilla {mc_version}."))?;

            let detail: MojangVersionDetail = client
                .get(&vref.url)
                .send()
                .await
                .map_err(|e| format!("Error leyendo detalles de {mc_version}: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP leyendo {mc_version}: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de {mc_version}: {e}"))?;

            let dl = detail
                .downloads
                .server
                .ok_or_else(|| format!("La versión {mc_version} no tiene descarga de servidor."))?;

            let dest = server_dir.join("server.jar");
            emit_log(format!("Descargando Vanilla {mc_version} desde {}", dl.url));
            download_to_file(&client, &dl.url, &dest, |got, total| {
                let pct = total
                    .map(|t| 20 + ((got as f64 / t.max(1) as f64) * 60.0) as u8)
                    .unwrap_or(45);
                emit_progress(make_progress(
                    "downloading",
                    pct,
                    &format!("Descargando server.jar ({:.1} MB)...", got as f64 / 1_048_576.0),
                ));
            })
            .await?;

            write_launch_scripts(server_dir, "server.jar")?;
        }
        ServerLoaderKind::Fabric => {
            let loader_ver = req
                .loader_version
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Selecciona una versión de Fabric Loader.".to_string())?;

            emit_progress(make_progress("resolving", 15, "Consultando instalador de Fabric..."));
            let installers: Vec<FabricInstallerEntry> = client
                .get("https://meta.fabricmc.net/v2/versions/installer")
                .send()
                .await
                .map_err(|e| format!("Error consultando instaladores de Fabric: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Fabric: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Fabric: {e}"))?;

            let installer_ver = installers
                .iter()
                .find(|i| i.stable)
                .or_else(|| installers.first())
                .map(|i| i.version.clone())
                .ok_or_else(|| "No hay versiones de instalador de Fabric disponibles.".to_string())?;

            let url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_ver}/{installer_ver}/server/jar"
            );
            let dest = server_dir.join("fabric-server-launch.jar");
            emit_log(format!(
                "Descargando Fabric {loader_ver} para MC {mc_version} (installer {installer_ver})"
            ));
            download_to_file(&client, &url, &dest, |got, total| {
                let pct = total
                    .map(|t| 20 + ((got as f64 / t.max(1) as f64) * 60.0) as u8)
                    .unwrap_or(50);
                emit_progress(make_progress(
                    "downloading",
                    pct,
                    &format!(
                        "Descargando fabric-server-launch.jar ({:.1} MB)...",
                        got as f64 / 1_048_576.0
                    ),
                ));
            })
            .await?;

            let _ = fs::create_dir_all(server_dir.join("mods"));
            write_launch_scripts(server_dir, "fabric-server-launch.jar")?;
        }
        ServerLoaderKind::Paper => {
            let build_str = req
                .loader_version
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Selecciona un build de Paper.".to_string())?;
            let build_id: u64 = build_str
                .parse()
                .map_err(|_| format!("Build de Paper no válido: {build_str}"))?;

            emit_progress(make_progress("resolving", 15, "Consultando build oficial de Paper..."));
            let info_url = format!(
                "https://fill.papermc.io/v3/projects/paper/versions/{mc_version}/builds"
            );
            let builds: Vec<PaperBuildV3> = client
                .get(&info_url)
                .send()
                .await
                .map_err(|e| format!("Error consultando builds de Paper: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Error HTTP de Paper: {e}"))?
                .json()
                .await
                .map_err(|e| format!("JSON inválido de Paper: {e}"))?;

            let build = builds
                .into_iter()
                .find(|b| b.id == build_id)
                .ok_or_else(|| format!("No se encontró el build #{build_id} para Paper {mc_version}."))?;

            let dl = build
                .downloads
                .get("server:default")
                .or_else(|| build.downloads.values().next())
                .ok_or_else(|| format!("El build #{build_id} de Paper no tiene descarga disponible."))?;

            let jar_name = dl.name.clone();
            let url = dl.url.clone();
            let dest = server_dir.join(&jar_name);
            emit_log(format!("Descargando Paper {mc_version} #{build_id}: {jar_name}"));
            download_to_file(&client, &url, &dest, |got, total| {
                let pct = total
                    .map(|t| 20 + ((got as f64 / t.max(1) as f64) * 60.0) as u8)
                    .unwrap_or(50);
                emit_progress(make_progress(
                    "downloading",
                    pct,
                    &format!("Descargando {jar_name} ({:.1} MB)...", got as f64 / 1_048_576.0),
                ));
            })
            .await?;

            let _ = fs::create_dir_all(server_dir.join("plugins"));
            write_launch_scripts(server_dir, &jar_name)?;
        }
        ServerLoaderKind::NeoForge => {
            let nf_ver = req
                .loader_version
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Selecciona una versión de NeoForge.".to_string())?;

            let installer_name = format!("neoforge-{nf_ver}-installer.jar");
            let url = format!(
                "https://maven.neoforged.net/releases/net/neoforged/neoforge/{nf_ver}/{installer_name}"
            );
            let installer_path = server_dir.join(&installer_name);
            emit_log(format!("Descargando instalador oficial: {installer_name}"));
            emit_progress(make_progress("downloading", 15, "Descargando instalador de NeoForge..."));

            download_to_file(&client, &url, &installer_path, |got, total| {
                let pct = total
                    .map(|t| 15 + ((got as f64 / t.max(1) as f64) * 25.0) as u8)
                    .unwrap_or(30);
                emit_progress(make_progress(
                    "downloading",
                    pct,
                    &format!(
                        "Descargando {installer_name} ({:.1} MB)...",
                        got as f64 / 1_048_576.0
                    ),
                ));
            })
            .await?;

            emit_progress(make_progress(
                "installing",
                45,
                "Ejecutando instalador de NeoForge (esto puede tardar unos minutos)...",
            ));
            emit_log(format!("Ejecutando: java -jar {installer_name} --installServer"));

            let mut cmd = Command::new("java");
            cmd.current_dir(server_dir)
                .args(["-jar", &installer_name, "--installServer"])
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            #[cfg(windows)]
            {
                const CREATE_NO_WINDOW: u32 = 0x08000000;
                cmd.creation_flags(CREATE_NO_WINDOW);
            }

            let mut child = cmd
                .spawn()
                .map_err(|e| format!("No se pudo ejecutar el instalador de NeoForge: {e}"))?;

            let stdout = child.stdout.take();
            let stderr = child.stderr.take();

            let mut out_lines = stdout.map(|s| BufReader::new(s).lines());
            let mut err_lines = stderr.map(|s| BufReader::new(s).lines());

            loop {
                tokio::select! {
                    res = async {
                        out_lines.as_mut().unwrap().next_line().await
                    }, if out_lines.is_some() => {
                        match res {
                            Ok(Some(line)) => {
                                if !line.trim().is_empty() {
                                    emit_log(line);
                                }
                            }
                            _ => out_lines = None,
                        }
                    }
                    res = async {
                        err_lines.as_mut().unwrap().next_line().await
                    }, if err_lines.is_some() => {
                        match res {
                            Ok(Some(line)) => {
                                if !line.trim().is_empty() {
                                    emit_log(line);
                                }
                            }
                            _ => err_lines = None,
                        }
                    }
                    else => break,
                }
            }

            let status = child
                .wait()
                .await
                .map_err(|e| format!("Error esperando al instalador de NeoForge: {e}"))?;
            if !status.success() {
                return Err(format!(
                    "El instalador de NeoForge terminó con error (código {}). Revisa la consola.",
                    status.code().unwrap_or(-1)
                ));
            }

            // Clean up installer jar after successful install
            let _ = fs::remove_file(&installer_path);
            let _ = fs::create_dir_all(server_dir.join("mods"));
        }
    }

    emit_progress(make_progress("configuring", 88, "Escribiendo archivos de configuración..."));
    emit_log("Escribiendo eula.txt, server.properties y user_jvm_args.txt...".to_string());

    atomic_write(&server_dir.join("eula.txt"), b"eula=true\n")?;
    write_base_server_properties(server_dir, req)?;
    write_jvm_args(
        &server_dir.join("user_jvm_args.txt"),
        req.xms_mb,
        req.xmx_mb,
        &[],
        sys_ram_total_mb,
    )?;

    emit_log("Servidor creado correctamente.".to_string());
    emit_progress(CreateServerProgress {
        busy: false,
        phase: "done".to_string(),
        percent: 100,
        message: "Servidor listo.".to_string(),
        done: true,
        error: None,
        loader: Some(req.loader),
    });

    Ok(())
}
