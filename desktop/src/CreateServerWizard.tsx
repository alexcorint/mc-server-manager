import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Folder,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import ImportProfilePage from "./ImportProfilePage";
import ToggleSwitch from "./ToggleSwitch";
import { SYSTEM_LOCALE } from "./i18n";
import type {
  CreateServerProgress,
  CreateServerRequest,
  LogEntry,
  ServerLoaderKind,
  ServerSetupStatus,
} from "./types";

interface CreateServerWizardProps {
  setupStatus: ServerSetupStatus;
  onComplete: () => Promise<void>;
  onNotify: (msg: string) => void;
}

interface LoaderOption {
  id: ServerLoaderKind;
  name: string;
  badgeEs: string;
  badgeEn: string;
  descEs: string;
  descEn: string;
  supportsMods: boolean;
  icon: typeof Box;
}

const LOADER_OPTIONS: LoaderOption[] = [
  {
    id: "neoforge",
    name: "NeoForge",
    badgeEs: "Mods",
    badgeEn: "Mods",
    descEs: "Descarga el instalador oficial y lo ejecuta automáticamente.",
    descEn: "Downloads and runs the official NeoForge installer.",
    supportsMods: true,
    icon: Layers,
  },
  {
    id: "fabric",
    name: "Fabric",
    badgeEs: "Ligero",
    badgeEn: "Lightweight",
    descEs: "Descarga el lanzador oficial listo para mods de Fabric.",
    descEn: "Downloads the official Fabric server launcher jar.",
    supportsMods: true,
    icon: Sparkles,
  },
  {
    id: "paper",
    name: "Paper",
    badgeEs: "Plugins",
    badgeEn: "Plugins",
    descEs: "Alto rendimiento y compatibilidad con plugins Bukkit/Spigot.",
    descEn: "High performance with Bukkit/Spigot plugin support.",
    supportsMods: true,
    icon: Zap,
  },
  {
    id: "vanilla",
    name: "Vanilla",
    badgeEs: "Oficial",
    badgeEn: "Official",
    descEs: "El server.jar oficial de Mojang sin modificaciones.",
    descEn: "Official unmodified Mojang server.jar.",
    supportsMods: false,
    icon: Box,
  },
];

export default function CreateServerWizard({
  setupStatus,
  onComplete,
  onNotify,
}: CreateServerWizardProps) {
  const isEs = SYSTEM_LOCALE === "es";

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [loader, setLoader] = useState<ServerLoaderKind>("neoforge");
  const [mcVersions, setMcVersions] = useState<string[]>([]);
  const [mcVersion, setMcVersion] = useState<string>("");
  const [loadingMc, setLoadingMc] = useState<boolean>(false);
  const [mcError, setMcError] = useState<string | null>(null);

  const [loaderVersions, setLoaderVersions] = useState<string[]>([]);
  const [loaderVersion, setLoaderVersion] = useState<string>("");
  const [loadingLoader, setLoadingLoader] = useState<boolean>(false);
  const [loaderError, setLoaderError] = useState<string | null>(null);

  // Basic config
  const [motd, setMotd] = useState<string>(
    isEs ? "Mi servidor de Minecraft" : "My Minecraft Server"
  );
  const [port, setPort] = useState<number>(25565);
  const [maxPlayers, setMaxPlayers] = useState<number>(10);
  const [gamemode, setGamemode] = useState<string>("survival");
  const [difficulty, setDifficulty] = useState<string>("normal");
  const [onlineMode, setOnlineMode] = useState<boolean>(true);

  const sysRamGb = Math.max(2, Math.floor((setupStatus.sys_ram_total_mb || 8192) / 1024));
  const defaultXmxGb = Math.min(Math.max(2, Math.floor(sysRamGb / 2)), 8);
  const [xmsGb, setXmsGb] = useState<number>(Math.min(2, defaultXmxGb));
  const [xmxGb, setXmxGb] = useState<number>(defaultXmxGb);

  // EULA
  const [acceptEula, setAcceptEula] = useState<boolean>(false);

  // Progress & logs
  const [progress, setProgress] = useState<CreateServerProgress>({
    busy: false,
    phase: "idle",
    percent: 0,
    message: "",
    done: false,
    error: null,
    loader: null,
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logsEndRef = useRef<HTMLDivElement | null>(null);

  // Post-create mod import toggle
  const [importAfterCreate, setImportAfterCreate] = useState<boolean>(false);
  const [showModImport, setShowModImport] = useState<boolean>(false);
  const [localProfilesCount, setLocalProfilesCount] = useState<number | null>(null);

  const selectedLoaderMeta = useMemo(
    () => LOADER_OPTIONS.find((o) => o.id === loader) ?? LOADER_OPTIONS[0],
    [loader]
  );

  // Discover local Modrinth/CurseForge profiles count for non-Vanilla loaders
  useEffect(() => {
    if (loader === "vanilla") {
      setImportAfterCreate(false);
      return;
    }
    let cancelled = false;
    invoke<unknown[]>("discover_local_profiles")
      .then((list) => {
        if (!cancelled) {
          setLocalProfilesCount(Array.isArray(list) ? list.length : 0);
        }
      })
      .catch(() => {
        if (!cancelled) setLocalProfilesCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [loader]);

  // Fetch MC versions when loader changes
  useEffect(() => {
    let cancelled = false;
    setLoadingMc(true);
    setMcError(null);
    setMcVersions([]);
    setMcVersion("");
    setLoaderVersions([]);
    setLoaderVersion("");

    invoke<string[]>("fetch_mc_versions", { loader })
      .then((list) => {
        if (cancelled) return;
        setMcVersions(list);
        if (list.length > 0) {
          setMcVersion(list[0]);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setMcError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingMc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loader]);

  // Fetch loader versions when MC version changes
  useEffect(() => {
    if (loader === "vanilla" || !mcVersion) {
      setLoaderVersions([]);
      setLoaderVersion("");
      setLoaderError(null);
      return;
    }

    let cancelled = false;
    setLoadingLoader(true);
    setLoaderError(null);
    setLoaderVersions([]);
    setLoaderVersion("");

    invoke<string[]>("fetch_loader_versions", { loader, mcVersion })
      .then((list) => {
        if (cancelled) return;
        setLoaderVersions(list);
        if (list.length > 0) {
          setLoaderVersion(list[0]);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoaderError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingLoader(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loader, mcVersion]);

  // Listen to backend creation events
  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    Promise.all([
      listen<CreateServerProgress>("server:create-progress", (e) => {
        if (cancelled) return;
        setProgress(e.payload);
        if (e.payload.done) {
          setStep(5);
        }
      }),
      listen<LogEntry>("server:setup-log", (e) => {
        if (cancelled) return;
        setLogs((prev) => {
          const next = [...prev, e.payload];
          return next.length > 500 ? next.slice(next.length - 500) : next;
        });
      }),
    ])
      .then((list) => {
        if (cancelled) {
          list.forEach((fn) => fn());
        } else {
          unlisteners.push(...list);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (step === 5 && importAfterCreate && loader !== "vanilla") {
      setShowModImport(true);
    }
  }, [step, importAfterCreate, loader]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs.length]);

  const canProceedStep1 =
    setupStatus.java.available &&
    !loadingMc &&
    mcVersion.length > 0 &&
    (loader === "vanilla" || (!loadingLoader && loaderVersion.length > 0));

  const canProceedStep2 =
    port >= 1 &&
    port <= 65535 &&
    maxPlayers >= 1 &&
    maxPlayers <= 500 &&
    xmsGb >= 1 &&
    xmxGb >= xmsGb;

  const handleCreate = async () => {
    if (!acceptEula) return;
    setLogs([]);
    setProgress({
      busy: true,
      phase: "starting",
      percent: 2,
      message: isEs ? "Iniciando creación del servidor..." : "Starting server setup...",
      done: false,
      error: null,
      loader,
    });
    setStep(4);

    const request: CreateServerRequest = {
      loader,
      mc_version: mcVersion,
      loader_version: loader === "vanilla" ? null : loaderVersion,
      motd: motd.trim() || "Minecraft Server",
      port,
      max_players: maxPlayers,
      gamemode,
      difficulty,
      online_mode: onlineMode,
      xms_mb: xmsGb * 1024,
      xmx_mb: xmxGb * 1024,
      accept_eula: acceptEula,
    };

    try {
      await invoke("create_server", { request });
    } catch (err) {
      const msg = String(err);
      setProgress((prev) => ({
        ...prev,
        busy: false,
        phase: "error",
        message: msg,
        error: msg,
        done: false,
      }));
      onNotify(msg);
    }
  };

  const stepLabels = isEs
    ? ["Loader", "Ajustes", "EULA", "Instalar", "Listo"]
    : ["Loader", "Settings", "EULA", "Install", "Done"];

  return (
    <div className="wizard-shell">
      <div className="wizard-container">
        <div className="wizard-header">
          <div className="wizard-header-copy">
            <h1>{isEs ? "Crear servidor" : "Create Server"}</h1>
          </div>
          <div className="wizard-dir-chip" title={setupStatus.server_dir}>
            <Folder size={13} />
            <span className="mono">{setupStatus.server_dir}</span>
          </div>
        </div>

        {/* Stepper */}
        <ol className="wizard-stepper" aria-label={isEs ? "Pasos de creación" : "Setup steps"}>
          {stepLabels.map((label, idx) => {
            const num = (idx + 1) as 1 | 2 | 3 | 4 | 5;
            const isActive = step === num;
            const isDone = step > num;
            return (
              <li
                key={label}
                className={`wizard-step ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`}
              >
                <span className="wizard-step-dot">
                  {isDone ? <Check size={12} /> : num}
                </span>
                <span className="wizard-step-label">{label}</span>
              </li>
            );
          })}
        </ol>

        {/* Java status banner */}
        {!setupStatus.java.available && (
          <div className="wizard-alert wizard-alert-error">
            <AlertTriangle size={15} />
            <span>
              {isEs
                ? "No se detectó Java en el PATH del sistema. Instala Java antes de continuar."
                : "Java was not found on your system PATH. Install Java before continuing."}
            </span>
          </div>
        )}

        {/* Step content */}
        <div className="wizard-card">
          {step === 1 && (
            <div className="wizard-body">
              <div className="wizard-section-head">
                <h2>{isEs ? "Selecciona el tipo y la versión" : "Select type and version"}</h2>
                {setupStatus.java.available && setupStatus.java.version && (
                  <span className="wizard-java-badge">
                    <CheckCircle2 size={12} />
                    Java {setupStatus.java.version}
                  </span>
                )}
              </div>

              <div className="wizard-loader-grid">
                {LOADER_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = loader === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`wizard-loader-card ${active ? "is-selected" : ""}`}
                      onClick={() => setLoader(opt.id)}
                    >
                      <div className="wizard-loader-top">
                        <span className="wizard-loader-icon">
                          <Icon size={16} />
                        </span>
                        <span className="wizard-loader-badge">
                          {isEs ? opt.badgeEs : opt.badgeEn}
                        </span>
                      </div>
                      <div className="wizard-loader-name">{opt.name}</div>
                      <div className="wizard-loader-desc">
                        {isEs ? opt.descEs : opt.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="wizard-form-grid">
                <label className="wizard-field">
                  <span className="wizard-label">
                    {isEs ? "Versión de Minecraft" : "Minecraft version"}
                  </span>
                  <div className="wizard-select-wrap">
                    <select
                      className="wizard-input"
                      value={mcVersion}
                      onChange={(e) => setMcVersion(e.target.value)}
                      disabled={loadingMc || mcVersions.length === 0}
                    >
                      {loadingMc && (
                        <option value="">
                          {isEs ? "Cargando versiones..." : "Loading versions..."}
                        </option>
                      )}
                      {!loadingMc && mcVersions.length === 0 && (
                        <option value="">
                          {isEs ? "Sin versiones disponibles" : "No versions available"}
                        </option>
                      )}
                      {mcVersions.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  {mcError && <span className="wizard-field-error">{mcError}</span>}
                </label>

                {loader !== "vanilla" && (
                  <label className="wizard-field">
                    <span className="wizard-label">
                      {loader === "paper"
                        ? isEs
                          ? "Build de Paper"
                          : "Paper build"
                        : loader === "fabric"
                          ? isEs
                            ? "Versión de Fabric Loader"
                            : "Fabric Loader version"
                          : isEs
                            ? "Versión de NeoForge"
                            : "NeoForge version"}
                    </span>
                    <div className="wizard-select-wrap">
                      <select
                        className="wizard-input"
                        value={loaderVersion}
                        onChange={(e) => setLoaderVersion(e.target.value)}
                        disabled={loadingLoader || loaderVersions.length === 0}
                      >
                        {loadingLoader && (
                          <option value="">
                            {isEs ? "Cargando..." : "Loading..."}
                          </option>
                        )}
                        {!loadingLoader && loaderVersions.length === 0 && (
                          <option value="">
                            {isEs ? "Sin builds para esta versión" : "No builds for this version"}
                          </option>
                        )}
                        {loaderVersions.map((v) => (
                          <option key={v} value={v}>
                            {loader === "paper" ? `#${v}` : v}
                          </option>
                        ))}
                      </select>
                    </div>
                    {loaderError && <span className="wizard-field-error">{loaderError}</span>}
                  </label>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="wizard-body">
              <div className="wizard-section-head">
                <h2>
                  {isEs ? "2. Ajustes básicos y memoria RAM" : "2. Basic settings & RAM"}
                </h2>
                <span className="wizard-hint">
                  {isEs
                    ? `RAM del sistema: ${sysRamGb} GB`
                    : `System RAM: ${sysRamGb} GB`}
                </span>
              </div>

              <div className="wizard-form-grid">
                <label className="wizard-field wizard-field-wide">
                  <span className="wizard-label">MOTD</span>
                  <input
                    className="wizard-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={motd}
                    onChange={(e) => setMotd(e.target.value)}
                    maxLength={120}
                    placeholder="Mi servidor de Minecraft"
                  />
                </label>

                <label className="wizard-field">
                  <span className="wizard-label">{isEs ? "Puerto" : "Port"}</span>
                  <input
                    className="wizard-input wizard-number-input mono"
                    type="number"
                    autoComplete="off"
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value) || 25565)}
                  />
                </label>

                <label className="wizard-field">
                  <span className="wizard-label">
                    {isEs ? "Máx. jugadores" : "Max players"}
                  </span>
                  <input
                    className="wizard-input wizard-number-input mono"
                    type="number"
                    autoComplete="off"
                    min={1}
                    max={500}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value) || 10)}
                  />
                </label>

                <label className="wizard-field">
                  <span className="wizard-label">{isEs ? "Modo de juego" : "Gamemode"}</span>
                  <select
                    className="wizard-input"
                    value={gamemode}
                    onChange={(e) => setGamemode(e.target.value)}
                  >
                    <option value="survival">Survival</option>
                    <option value="creative">Creative</option>
                    <option value="adventure">Adventure</option>
                    <option value="spectator">Spectator</option>
                  </select>
                </label>

                <label className="wizard-field">
                  <span className="wizard-label">{isEs ? "Dificultad" : "Difficulty"}</span>
                  <select
                    className="wizard-input"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                  >
                    <option value="peaceful">{isEs ? "Pacífico" : "Peaceful"}</option>
                    <option value="easy">{isEs ? "Fácil" : "Easy"}</option>
                    <option value="normal">Normal</option>
                    <option value="hard">{isEs ? "Difícil" : "Hard"}</option>
                  </select>
                </label>
              </div>

              <div className="wizard-ram-box">
                <div className="wizard-ram-row">
                  <label className="wizard-field">
                    <span className="wizard-label">
                      {isEs ? "RAM inicial (-Xms)" : "Initial RAM (-Xms)"}: <strong>{xmsGb} GB</strong>
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(2, xmxGb)}
                      step={1}
                      value={xmsGb}
                      onChange={(e) => setXmsGb(Number(e.target.value))}
                    />
                  </label>
                  <label className="wizard-field">
                    <span className="wizard-label">
                      {isEs ? "RAM máxima (-Xmx)" : "Max RAM (-Xmx)"}: <strong>{xmxGb} GB</strong>
                    </span>
                    <input
                      type="range"
                      min={2}
                      max={Math.max(4, Math.min(sysRamGb, 32))}
                      step={1}
                      value={xmxGb}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setXmxGb(next);
                        if (xmsGb > next) setXmsGb(next);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="wizard-toggle-row">
                <div>
                  <div className="wizard-toggle-title">
                    {isEs ? "Modo online (autenticación Mojang)" : "Online mode (Mojang auth)"}
                  </div>
                  <div className="wizard-toggle-desc">
                    {isEs
                      ? "Recomendado. Solo permite jugadores con cuenta oficial de Minecraft."
                      : "Recommended. Only allows authenticated Minecraft accounts."}
                  </div>
                </div>
                <ToggleSwitch
                  checked={onlineMode}
                  onToggle={() => setOnlineMode((prev) => !prev)}
                  ariaLabel="Online mode"
                />
              </div>

              {loader !== "vanilla" && (
                <div className="wizard-toggle-row">
                  <div>
                    <div className="wizard-toggle-title">
                      {isEs
                        ? "Importar carpeta de mods al finalizar"
                        : "Import mods folder when finished"}
                    </div>
                    <div className="wizard-toggle-desc">
                      {isEs
                        ? `Abre el importador de perfiles de Modrinth o CurseForge al terminar${
                            localProfilesCount !== null
                              ? ` (${localProfilesCount} detectados).`
                              : "."
                          }`
                        : `Opens the Modrinth / CurseForge profile importer once setup finishes${
                            localProfilesCount !== null
                              ? ` (${localProfilesCount} found).`
                              : "."
                          }`}
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={importAfterCreate}
                    onToggle={() => setImportAfterCreate((prev) => !prev)}
                    ariaLabel={
                      isEs
                        ? "Importar carpeta de mods al finalizar"
                        : "Import mods folder when finished"
                    }
                  />
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="wizard-body">
              <div className="wizard-section-head">
                <h2>{isEs ? "3. Revisa y acepta el EULA" : "3. Review and accept EULA"}</h2>
              </div>

              <div className="wizard-summary-grid">
                <div className="wizard-summary-item">
                  <span>Loader</span>
                  <strong>{selectedLoaderMeta.name}</strong>
                </div>
                <div className="wizard-summary-item">
                  <span>Minecraft</span>
                  <strong className="mono">{mcVersion}</strong>
                </div>
                {loader !== "vanilla" && (
                  <div className="wizard-summary-item">
                    <span>{loader === "paper" ? "Build" : isEs ? "Versión loader" : "Loader version"}</span>
                    <strong className="mono">{loader === "paper" ? `#${loaderVersion}` : loaderVersion}</strong>
                  </div>
                )}
                <div className="wizard-summary-item">
                  <span>{isEs ? "Puerto" : "Port"}</span>
                  <strong className="mono">{port}</strong>
                </div>
                <div className="wizard-summary-item">
                  <span>{isEs ? "Jugadores" : "Players"}</span>
                  <strong className="mono">{maxPlayers}</strong>
                </div>
                <div className="wizard-summary-item">
                  <span>RAM</span>
                  <strong className="mono">
                    {xmsGb}G / {xmxGb}G
                  </strong>
                </div>
              </div>

              <div className="wizard-eula-box">
                <ShieldCheck size={20} className="wizard-eula-icon" />
                <div className="wizard-eula-copy">
                  <div className="wizard-eula-title">
                    {isEs ? "Acuerdo de licencia de usuario final (EULA)" : "Minecraft End User License Agreement (EULA)"}
                  </div>
                  <p>
                    {isEs
                      ? "Para ejecutar un servidor de Minecraft debes aceptar el EULA oficial de Mojang."
                      : "To run a Minecraft server you must accept the official Mojang EULA."}
                  </p>
                  <button
                    type="button"
                    className="wizard-link-btn"
                    onClick={() =>
                      void invoke("open_external_url", {
                        url: "https://aka.ms/MinecraftEULA",
                      })
                    }
                  >
                    https://aka.ms/MinecraftEULA
                    <ExternalLink size={12} />
                  </button>
                </div>
              </div>

              <label className="wizard-eula-check">
                <input
                  type="checkbox"
                  checked={acceptEula}
                  onChange={(e) => setAcceptEula(e.target.checked)}
                />
                <span>
                  {isEs
                    ? "He leído y acepto el EULA de Minecraft (eula=true)."
                    : "I have read and accept the Minecraft EULA (eula=true)."}
                </span>
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="wizard-body">
              <div className="wizard-section-head">
                <h2>
                  {progress.error
                    ? isEs
                      ? "Error durante la instalación"
                      : "Installation failed"
                    : isEs
                      ? "Instalando servidor..."
                      : "Installing server..."}
                </h2>
                <span className="mono wizard-percent">{progress.percent}%</span>
              </div>

              <div className="wizard-progress-track">
                <div
                  className={`wizard-progress-fill ${progress.error ? "is-error" : ""}`}
                  style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
                />
              </div>

              <div className="wizard-progress-msg">
                {progress.busy && <Loader2 size={14} className="spin" />}
                {progress.error && <AlertTriangle size={14} className="wizard-err-icon" />}
                <span>{progress.message}</span>
              </div>

              <div className="wizard-console">
                <div className="wizard-console-head">
                  <Terminal size={12} />
                  <span>{isEs ? "Registro de instalación" : "Install log"}</span>
                </div>
                <div className="wizard-console-body">
                  {logs.length === 0 ? (
                    <div className="wizard-console-empty">
                      {isEs ? "Esperando salida..." : "Waiting for output..."}
                    </div>
                  ) : (
                    logs.map((line) => (
                      <div
                        key={line.id}
                        className={`wizard-log-line level-${line.level.toLowerCase()}`}
                      >
                        <span className="wizard-log-time">{line.time}</span>
                        <span className="wizard-log-msg">{line.message}</span>
                      </div>
                    ))
                  )}
                  <div ref={logsEndRef} />
                </div>
              </div>
            </div>
          )}

          {step === 5 && !showModImport && (
            <div className="wizard-body wizard-done-body">
              <div className="wizard-done-icon">
                <CheckCircle2 size={36} />
              </div>
              <h2>{isEs ? "¡Servidor creado correctamente!" : "Server created successfully!"}</h2>
              <p className="wizard-done-desc">
                {isEs
                  ? `${selectedLoaderMeta.name} (${mcVersion}${loader !== "vanilla" ? ` / ${loaderVersion}` : ""}) está listo en server/.`
                  : `${selectedLoaderMeta.name} (${mcVersion}${loader !== "vanilla" ? ` / ${loaderVersion}` : ""}) is ready in server/.`}
              </p>

              <div className="wizard-done-actions">
                {loader !== "vanilla" && (
                  <button
                    type="button"
                    className="btn btn-neutral"
                    onClick={() => setShowModImport(true)}
                  >
                    <Package size={15} />
                    {isEs ? "Importar mods de un perfil" : "Import mods from profile"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => void onComplete()}
                >
                  {isEs ? "Ir al panel del servidor" : "Open server manager"}
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {step === 5 && showModImport && (
            <div className="wizard-body wizard-import-body">
              <ImportProfilePage
                serverState="offline"
                onImported={(res) => {
                  onNotify(
                    isEs
                      ? `${res.copied} mods importados.`
                      : `${res.copied} mods imported.`
                  );
                }}
                onRestartServer={async () => {}}
                onNotify={onNotify}
                onBack={() => setShowModImport(false)}
              />
              <div className="wizard-import-footer">
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => void onComplete()}
                >
                  {isEs ? "Finalizar y abrir panel" : "Finish and open manager"}
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer navigation */}
        {step <= 3 && (
          <div className="wizard-footer">
            <button
              type="button"
              className="btn btn-neutral"
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1))}
              disabled={step === 1}
            >
              <ArrowLeft size={14} />
              {isEs ? "Atrás" : "Back"}
            </button>

            {step === 1 && (
              <button
                type="button"
                className="btn btn-accent"
                disabled={!canProceedStep1}
                onClick={() => setStep(2)}
              >
                {isEs ? "Siguiente" : "Next"}
                <ArrowRight size={14} />
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                className="btn btn-accent"
                disabled={!canProceedStep2}
                onClick={() => setStep(3)}
              >
                {isEs ? "Siguiente" : "Next"}
                <ArrowRight size={14} />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                className="btn btn-accent"
                disabled={!acceptEula || !setupStatus.java.available}
                onClick={() => void handleCreate()}
              >
                <Download size={14} />
                {isEs ? "Crear servidor" : "Create server"}
              </button>
            )}
          </div>
        )}

        {step === 4 && progress.error && (
          <div className="wizard-footer">
            <button
              type="button"
              className="btn btn-neutral"
              onClick={() => setStep(3)}
            >
              <ArrowLeft size={14} />
              {isEs ? "Volver atrás" : "Go back"}
            </button>
            <button
              type="button"
              className="btn btn-accent"
              onClick={() => void handleCreate()}
            >
              <RefreshCw size={14} />
              {isEs ? "Reintentar" : "Retry"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
