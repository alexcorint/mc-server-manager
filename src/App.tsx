import {
  FormEvent,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  BadgeCheck,
  Copy,
  Download,
  ExternalLink,
  Minus,
  Moon,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  Settings,
  Square,
  Sun,
  X,
} from "lucide-react";
import PlayersSidebarCard from "./PlayersSidebarCard";
import PropertiesPage from "./PropertiesPage";
import ModConfigPage from "./ModConfigPage";
import BackupsPage from "./BackupsPage";
import ImportProfilePage from "./ImportProfilePage";
import CreateServerWizard from "./CreateServerWizard";
import SlidingTabs from "./SlidingTabs";
import { SYSTEM_LOCALE, t } from "./i18n";
import SplashScreen from "./SplashScreen";
import logoInlineDark from "./assets/logo-inline-dark.svg";
import logoInlineLight from "./assets/logo-inline-light.svg";
import type {
  LogEntry,
  LogLevel,
  MetricsSnapshot,
  ModInfo,
  ModSyncSummary,
  ServerInfo,
  ServerSetupStatus,
  ServerSnapshot,
  ServerState,
} from "./types";

type LogFilter = "ALL" | "WARN" | "CHAT" | "ERROR";
type Theme = "dark" | "light";
type PanelMode = "logs" | "properties" | "backups" | "mod-config";

interface ToastState {
  id: number;
  message: string;
  x?: number;
  y?: number;
  leaving: boolean;
}

function loadCommandHistory(): string[] {
  try {
    const raw = localStorage.getItem("mcserver-cmd-history");
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(-100);
  } catch {
    return [];
  }
}

function saveCommandHistory(history: string[]): void {
  try {
    localStorage.setItem("mcserver-cmd-history", JSON.stringify(history.slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatUptime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

function levelColor(level: LogLevel): string {
  switch (level) {
    case "WARN":
      return "var(--text-amber)";
    case "ERROR":
      return "var(--text-red)";
    case "CHAT":
      return "var(--text-blue)";
    case "CMD":
      return "var(--text-accent)";
    default:
      return "var(--text-secondary)";
  }
}

function stateMeta(state: ServerState): {
  label: string;
  color: string;
  pulse: boolean;
} {
  switch (state) {
    case "online":
      return { label: t.stateOnline, color: "var(--text-accent)", pulse: true };
    case "starting":
      return { label: t.stateStarting, color: "var(--text-amber)", pulse: true };
    case "stopping":
      return { label: t.stateStopping, color: "var(--text-amber)", pulse: true };
    case "restarting":
      return {
        label: t.stateRestarting,
        color: "var(--text-amber)",
        pulse: true,
      };
    default:
      return { label: t.stateOffline, color: "var(--text-red)", pulse: false };
  }
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("mcserver-theme");
    return saved === "light" ? "light" : "dark";
  });
  const [panelMode, setPanelMode] = useState<PanelMode>("logs");
  const [selectedModFile, setSelectedModFile] = useState<string | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [state, setState] = useState<ServerState>("offline");
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [players, setPlayers] = useState<string[]>([]);
  const [gamemodes, setGamemodes] = useState<Record<string, string>>({});
  const [metrics, setMetrics] = useState<MetricsSnapshot>({
    ram_used_gb: 0,
    ram_total_gb: 4,
    ram_percent: 0,
    sys_ram_used_gb: 0,
    sys_ram_total_gb: 16,
    uptime_secs: 0,
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logFilter, setLogFilter] = useState<LogFilter>("ALL");
  const [command, setCommand] = useState("");
  const [modSearch, setModSearch] = useState("");
  const [modsTab, setModsTab] = useState<"list" | "import">("list");
  const [modsSyncing, setModsSyncing] = useState(false);
  const [publicIpFailed, setPublicIpFailed] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [setupStatus, setSetupStatus] = useState<ServerSetupStatus | null>(null);

  const dismissSplash = useCallback(() => setShowSplash(false), []);

  const appWindow = useMemo(() => getCurrentWindow(), []);

  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const logsBodyRef = useRef<HTMLDivElement | null>(null);
  const consoleInputRef = useRef<HTMLInputElement | null>(null);
  const commandHistoryRef = useRef<string[]>(loadCommandHistory());
  const historyIndexRef = useRef<number>(-1);
  const historyDraftRef = useRef<string>("");
  const stickToBottomRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);
  const toastRemoveTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  const switchPanel = useCallback(
    (nextMode: PanelMode, nextModFile?: string | null) => {
      const targetModFile =
        nextMode === "mod-config"
          ? (nextModFile !== undefined ? nextModFile : selectedModFile)
          : selectedModFile;
      if (
        nextMode === panelMode &&
        (nextMode !== "mod-config" || targetModFile === selectedModFile)
      ) {
        return;
      }
      if (
        editorDirty &&
        !window.confirm(t.confirmDiscardView)
      ) {
        return;
      }
      setEditorDirty(false);
      if (nextMode === "mod-config" && nextModFile !== undefined) {
        setSelectedModFile(nextModFile);
      }
      setPanelMode(nextMode);
    },
    [panelMode, selectedModFile, editorDirty]
  );

  const closeModConfigTab = useCallback(() => {
    if (
      panelMode === "mod-config" &&
      editorDirty &&
      !window.confirm(t.confirmCloseModTab)
    ) {
      return;
    }
    if (panelMode === "mod-config") {
      setEditorDirty(false);
      setPanelMode("logs");
    }
    setSelectedModFile(null);
  }, [panelMode, editorDirty]);

  const showToast = useCallback(
    (msg: string, pos?: { x: number; y: number }) => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToast({
        id,
        message: msg,
        x: pos?.x,
        y: pos?.y,
        leaving: false,
      });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (toastRemoveTimerRef.current) {
        window.clearTimeout(toastRemoveTimerRef.current);
      }
      const visibleMs = pos ? 900 : 1400;
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? { ...prev, leaving: true } : prev));
        toastRemoveTimerRef.current = window.setTimeout(() => {
          setToast((prev) => (prev && prev.id === id ? null : prev));
        }, 220);
      }, visibleMs);
    },
    []
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("mcserver-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = SYSTEM_LOCALE;
  }, []);

  useEffect(() => {
    let unlistenResize: (() => void) | undefined;
    appWindow
      .isMaximized()
      .then(setIsMaximized)
      .catch(() => {});
    appWindow
      .onResized(() => {
        appWindow
          .isMaximized()
          .then(setIsMaximized)
          .catch(() => {});
      })
      .then((fn) => {
        unlistenResize = fn;
      })
      .catch(() => {});
    return () => {
      unlistenResize?.();
    };
  }, [appWindow]);

  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    (async () => {
      try {
        const status = await invoke<ServerSetupStatus>("get_setup_status");
        if (cancelled) return;
        setSetupStatus(status);
      } catch {
        // Fallback to normal snapshot loading if setup check fails
      }

      try {
        const snap = await invoke<ServerSnapshot>("get_snapshot");
        if (cancelled) return;
        setState(snap.state);
        setInfo(snap.info);
        setPlayers(snap.players);
        setGamemodes(snap.gamemodes ?? {});
        setMetrics(snap.metrics);
        setLogs(snap.logs);
      } catch (err) {
        showToast(t.toastLoadStateError(String(err)));
      }

      const listeners = await Promise.all([
        listen<ServerState>("server:state", (e) => setState(e.payload)),
        listen<LogEntry>("server:log", (e) =>
          setLogs((prev) => {
            const next = [...prev, e.payload];
            return next.length > 600 ? next.slice(next.length - 600) : next;
          })
        ),
        listen<string[]>("server:players", (e) => setPlayers(e.payload)),
        listen<Record<string, string>>("server:gamemodes", (e) =>
          setGamemodes(e.payload)
        ),
        listen<MetricsSnapshot>("server:metrics", (e) => setMetrics(e.payload)),
        listen<string | null>("server:public-ip", (e) => {
          setPublicIpFailed(e.payload === null);
          setInfo((prev) => (prev ? { ...prev, public_ip: e.payload } : prev));
        }),
        listen<ModInfo[]>("server:mods", (e) =>
          setInfo((prev) => (prev ? { ...prev, mods: e.payload } : prev))
        ),
        listen<{ state: ServerState; backup_busy: boolean }>(
          "app:close-requested",
          (e) => {
            const { state: s, backup_busy } = e.payload;
            const msg =
              s !== "offline" && backup_busy
                ? t.confirmCloseRunningAndBackup
                : backup_busy
                  ? t.confirmCloseBackupBusy
                  : t.confirmCloseRunning;
            const toastMsg =
              s !== "offline"
                ? t.toastStoppingBeforeExit
                : t.toastWaitingBackupBeforeExit;
            if (window.confirm(msg)) {
              showToast(toastMsg);
              void invoke("stop_and_exit");
            }
          }
        ),
      ]);

      if (cancelled) {
        listeners.forEach((u) => u());
      } else {
        unlisteners.push(...listeners);
      }
    })();

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  const handleLogsScroll = () => {
    const el = logsBodyRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 64;
  };

  useEffect(() => {
    if (panelMode === "logs" && stickToBottomRef.current) {
      logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs.length, logFilter]);

  useEffect(() => {
    if (panelMode === "logs" && stickToBottomRef.current) {
      const el = logsBodyRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [panelMode]);

  const filteredLogs = useMemo(() => {
    if (logFilter === "ALL") return logs;
    return logs.filter((l) => l.level === logFilter);
  }, [logs, logFilter]);

  const modrinthMatched = useMemo(
    () => (info?.mods ?? []).filter((m) => m.source === "modrinth").length,
    [info?.mods]
  );

  const filteredMods = useMemo(() => {
    const all = info?.mods ?? [];
    const q = modSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.file_name.toLowerCase().includes(q) ||
        (m.description ?? "").toLowerCase().includes(q)
    );
  }, [info?.mods, modSearch]);

  const copyValue = async (
    value: string,
    e?: ReactMouseEvent<HTMLElement>
  ) => {
    const pos = e
      ? {
          x: Math.min(Math.max(e.clientX, 88), window.innerWidth - 88),
          y: Math.max(e.clientY - 34, 16),
        }
      : undefined;
    try {
      await navigator.clipboard.writeText(value);
      showToast(t.toastCopied(value), pos);
    } catch {
      showToast(t.toastCopyFailed, pos);
    }
  };

  const handleStart = async () => {
    try {
      await invoke("start_server");
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleStop = async () => {
    try {
      await invoke("stop_server");
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleRestart = useCallback(async () => {
    try {
      await invoke("restart_server");
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleForceKill = useCallback(async () => {
    if (!window.confirm(t.confirmForceKill)) {
      return;
    }
    try {
      await invoke("force_kill_server");
      showToast(t.toastForceKilled);
    } catch (err) {
      showToast(String(err));
    }
  }, [showToast]);

  const handleSendCommand = async (e: FormEvent) => {
    e.preventDefault();
    const raw = command.trim();
    if (!raw) return;
    const history = commandHistoryRef.current;
    if (history[history.length - 1] !== raw) {
      history.push(raw);
      if (history.length > 100) {
        history.shift();
      }
      saveCommandHistory(history);
    }
    historyIndexRef.current = -1;
    historyDraftRef.current = "";
    setCommand("");
    try {
      await invoke("send_command", { command: raw });
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleConsoleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const history = commandHistoryRef.current;
    if (e.key === "ArrowUp") {
      if (history.length === 0) return;
      e.preventDefault();
      if (historyIndexRef.current === -1) {
        historyDraftRef.current = command;
        historyIndexRef.current = history.length - 1;
      } else if (historyIndexRef.current > 0) {
        historyIndexRef.current -= 1;
      }
      const next = history[historyIndexRef.current];
      setCommand(next);
      requestAnimationFrame(() => {
        consoleInputRef.current?.setSelectionRange(next.length, next.length);
      });
    } else if (e.key === "ArrowDown") {
      if (historyIndexRef.current === -1) return;
      e.preventDefault();
      if (historyIndexRef.current >= history.length - 1) {
        historyIndexRef.current = -1;
        const draft = historyDraftRef.current;
        setCommand(draft);
        requestAnimationFrame(() => {
          consoleInputRef.current?.setSelectionRange(draft.length, draft.length);
        });
      } else {
        historyIndexRef.current += 1;
        const next = history[historyIndexRef.current];
        setCommand(next);
        requestAnimationFrame(() => {
          consoleInputRef.current?.setSelectionRange(next.length, next.length);
        });
      }
    }
  };

  const handleClearLogs = async () => {
    setLogs([]);
    await invoke("clear_logs").catch(() => {});
  };

  const handleSyncModrinth = useCallback(
    async (forceRefresh: boolean) => {
      setModsSyncing(true);
      try {
        const res = await invoke<ModSyncSummary>("sync_mods_modrinth", {
          forceRefresh,
        });
        setInfo((prev) => (prev ? { ...prev, mods: res.mods } : prev));
        showToast(t.toastModrinthSynced(res.matched, res.total));
      } catch (err) {
        showToast(`Modrinth: ${String(err)}`);
      } finally {
        setModsSyncing(false);
      }
    },
    [showToast]
  );

  const selectedMod = useMemo(
    () => info?.mods.find((m) => m.file_name === selectedModFile) ?? null,
    [info?.mods, selectedModFile]
  );

  const handleToggleMod = useCallback(
    async (mod: ModInfo) => {
      try {
        const updated = await invoke<ModInfo>("toggle_mod", {
          fileName: mod.file_name,
        });
        setInfo((prev) =>
          prev
            ? {
                ...prev,
                mods: prev.mods.map((m) =>
                  m.file_name === mod.file_name ? updated : m
                ),
              }
            : prev
        );
        showToast(
          t.toastModToggled(updated.name, updated.enabled, state === "online")
        );
      } catch (err) {
        showToast(t.toastErrorPrefix(String(err)));
      }
    },
    [showToast, state]
  );

  const handleRefreshInfo = async () => {
    try {
      setPublicIpFailed(false);
      const updated = await invoke<ServerInfo>("refresh_info");
      setInfo(updated);
      showToast(t.toastRefreshed(updated.mods.length));
      void handleSyncModrinth(false);
    } catch (err) {
      showToast(String(err));
    }
  };

  const sMeta = stateMeta(state);
  const ramColor =
    metrics.ram_percent >= 90
      ? "var(--text-red)"
      : metrics.ram_percent >= 75
        ? "var(--text-amber)"
        : "var(--text-accent)";
  const ramHint =
    state === "offline"
      ? t.ramStopped
      : metrics.ram_percent >= 90
        ? t.ramCritical
        : metrics.ram_percent >= 75
          ? t.ramHigh
          : t.ramStable;

  const isTransitioning =
    state === "starting" || state === "stopping" || state === "restarting";
  const maxPlayers = info?.max_players ?? 4;

  return (
    <div className="app-shell">
      {showSplash && <SplashScreen onDone={dismissSplash} />}
      {/* Top bar / Custom window titlebar */}
      <header className="topbar" data-tauri-drag-region>
        <div className="topbar-brand" data-tauri-drag-region>
          <img
            className="brand-logo"
            src={theme === "dark" ? logoInlineDark : logoInlineLight}
            alt="Minecraft Server Manager"
            draggable={false}
          />
          <span
            className="topbar-badge"
            data-tauri-drag-region
            title={
              setupStatus?.needs_setup
                ? setupStatus.server_dir
                : info?.motd || info?.loader || undefined
            }
          >
            {setupStatus?.needs_setup
              ? SYSTEM_LOCALE === "es"
                ? "Configuración inicial"
                : "Initial setup"
              : info?.motd || info?.loader || t.loading}
          </span>
        </div>

        <div className="topbar-actions">
          {!setupStatus?.needs_setup && (
            <button
              className="btn btn-neutral btn-sm topbar-icon-btn"
              onClick={handleRefreshInfo}
              title={t.syncTitle}
              aria-label={t.syncTitle}
            >
              <RefreshCw size={13} />
            </button>
          )}
          <button
            className="btn btn-neutral btn-sm topbar-icon-btn"
            onClick={() => setTheme((tMode) => (tMode === "dark" ? "light" : "dark"))}
            title={t.themeToggleTitle}
            aria-label={t.themeToggleTitle}
          >
            {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
          </button>

          <div className="window-controls">
            <button
              type="button"
              className="win-btn"
              onClick={() => void appWindow.minimize()}
              title={t.minimize}
              aria-label={t.minimize}
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="win-btn"
              onClick={() => void appWindow.toggleMaximize()}
              title={isMaximized ? t.restore : t.maximize}
              aria-label={isMaximized ? t.restore : t.maximize}
            >
              {isMaximized ? <Copy size={11} /> : <Square size={11} />}
            </button>
            <button
              type="button"
              className="win-btn win-btn-close"
              onClick={() => void appWindow.close()}
              title={t.close}
              aria-label={t.close}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      {setupStatus?.needs_setup ? (
        <CreateServerWizard
          setupStatus={setupStatus}
          onNotify={(msg) => showToast(msg)}
          onComplete={async () => {
            const [nextStatus, nextSnap] = await Promise.all([
              invoke<ServerSetupStatus>("get_setup_status"),
              invoke<ServerSnapshot>("get_snapshot"),
            ]);
            setSetupStatus(nextStatus);
            setState(nextSnap.state);
            setInfo(nextSnap.info);
            setPlayers(nextSnap.players);
            setGamemodes(nextSnap.gamemodes ?? {});
            setMetrics(nextSnap.metrics);
            setLogs(nextSnap.logs);
          }}
        />
      ) : (
      <div className="dashboard-grid">
        {/* LEFT COLUMN */}
        <aside className="col-left">
          {/* RAM / USAGE */}
          <section className="card ram-card">
            <div className="ram-grid">
              <div className="ram-cell ram-cell-left">
                <span className="label-xs">RAM</span>
                <div className="ram-fraction">
                  <span className="ram-used">
                    {metrics.ram_used_gb.toFixed(1)} GB
                  </span>
                  <div className="ram-divider" />
                  <span className="ram-total">
                    {metrics.ram_total_gb.toFixed(1)} GB
                  </span>
                </div>
              </div>
              <div className="ram-cell">
                <span className="label-xs">{t.usage}</span>
                <div>
                  <div
                    className="ram-pct"
                    style={{
                      color:
                        state === "offline"
                          ? "var(--text-secondary)"
                          : ramColor,
                    }}
                  >
                    {metrics.ram_percent}%
                  </div>
                  <div className="ram-hint">{ramHint}</div>
                </div>
              </div>
            </div>
            <div className="ram-bar-track">
              <div
                className="ram-bar-fill"
                style={{
                  width: `${metrics.ram_percent}%`,
                  backgroundColor:
                    state === "offline" ? "var(--text-secondary)" : ramColor,
                }}
              />
            </div>
          </section>

          {/* PLAYERS */}
          <PlayersSidebarCard
            serverState={state}
            onlinePlayers={players}
            gamemodes={gamemodes}
            maxPlayers={maxPlayers}
            onNotify={showToast}
          />

          {/* CONTROLS: STOP | RESTART <-> START */}
          <section className="card controls-card">
            {isTransitioning ? (
              <div className="controls-split">
                <div className="controls-transition" style={{ flex: 1 }}>
                  <span
                    className="status-dot pulse"
                    style={{ backgroundColor: "var(--text-amber)" }}
                  />
                  <span>{sMeta.label}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={handleForceKill}
                  title={t.forceKillTitle}
                >
                  {t.forceKill}
                </button>
              </div>
            ) : state === "online" ? (
              <div className="controls-split">
                <button className="btn btn-danger" onClick={handleStop}>
                  <Square size={12} fill="currentColor" />
                  <span>{t.stop}</span>
                </button>
                <button className="btn btn-neutral" onClick={handleRestart}>
                  <RotateCw size={12} />
                  <span>{t.restart}</span>
                </button>
              </div>
            ) : (
              <button
                className="btn btn-accent btn-start"
                onClick={handleStart}
              >
                <Play size={14} fill="currentColor" />
                <span>{t.start}</span>
              </button>
            )}

            <div className="controls-meta">
              <span>{t.uptime}</span>
              <span>{formatUptime(metrics.uptime_secs)}</span>
            </div>
          </section>
        </aside>

        {/* CENTER COLUMN */}
        <main className="col-center">
          {/* Network & Status Header */}
          <section className="card net-card">
            <div className="net-info">
              <div className="net-item">
                <span className="label-xs">{t.local}</span>
                <button
                  className="copy-trigger"
                  onClick={(e) =>
                    info && void copyValue(`${info.local_ip}:${info.port}`, e)
                  }
                  title={t.copyLocalTitle}
                >
                  {info?.local_ip ?? "—"}
                </button>
              </div>
              <div className="net-item">
                <span className="label-xs">{t.net}</span>
                <button
                  className="copy-trigger"
                  onClick={(e) => {
                    if (info?.public_ip) {
                      void copyValue(`${info.public_ip}:${info.port}`, e);
                    } else if (publicIpFailed) {
                      void handleRefreshInfo();
                    }
                  }}
                  title={
                    info?.public_ip
                      ? t.copyPublicTitle
                      : publicIpFailed
                        ? t.publicIpFailedTitle
                        : t.publicIpLoadingTitle
                  }
                  style={
                    !info?.public_ip && publicIpFailed
                      ? { color: "var(--text-amber)" }
                      : undefined
                  }
                >
                  {info?.public_ip ??
                    (publicIpFailed ? t.publicIpUnavailable : t.publicIpLoading)}
                </button>
              </div>
              <div className="net-item">
                <span className="label-xs">{t.status}</span>
                <div
                  style={{ display: "flex", alignItems: "center", gap: "7px" }}
                >
                  <span
                    className={`status-dot ${sMeta.pulse ? "pulse" : ""}`}
                    style={{ backgroundColor: sMeta.color }}
                  />
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "13.5px",
                      fontWeight: 600,
                      color: sMeta.color,
                    }}
                  >
                    {sMeta.label}
                  </span>
                </div>
              </div>
            </div>

            <div className="port-block">
              <span className="label-xs">{t.port}</span>
              <button
                className="copy-trigger port-value"
                onClick={(e) => info && void copyValue(String(info.port), e)}
                title={t.copyPortTitle}
              >
                {info?.port ?? 25565}
              </button>
            </div>
          </section>

          {/* Polymorphic Center Panel: Logs / Properties / Mod Config */}
          <section className="card logs-card">
            <div className="card-header poly-header">
              <SlidingTabs
                activeKey={panelMode}
                className="poly-tabs"
                role="tablist"
                aria-label={t.panelAria}
              >
                <button
                  type="button"
                  role="tab"
                  data-tab-key="logs"
                  aria-selected={panelMode === "logs"}
                  className={`seg-btn poly-tab-btn ${panelMode === "logs" ? "active" : ""}`}
                  onClick={() => switchPanel("logs")}
                >
                  <span>{t.tabConsole}</span>
                  <span className="poly-tab-count">{filteredLogs.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  data-tab-key="properties"
                  aria-selected={panelMode === "properties"}
                  className={`seg-btn poly-tab-btn ${panelMode === "properties" ? "active" : ""}`}
                  onClick={() => switchPanel("properties")}
                >
                  {panelMode === "properties" && editorDirty && (
                    <span
                      className="status-dot"
                      style={{ backgroundColor: "var(--accent-primary)" }}
                    />
                  )}
                  <span>{t.tabProperties}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  data-tab-key="backups"
                  aria-selected={panelMode === "backups"}
                  className={`seg-btn poly-tab-btn ${panelMode === "backups" ? "active" : ""}`}
                  onClick={() => switchPanel("backups")}
                >
                  {panelMode === "backups" && editorDirty && (
                    <span
                      className="status-dot"
                      style={{ backgroundColor: "var(--accent-primary)" }}
                    />
                  )}
                  <span>{t.tabBackups}</span>
                </button>
                {selectedMod && (
                  <div
                    data-tab-key="mod-config"
                    className={`seg-btn poly-mod-tab ${panelMode === "mod-config" ? "active" : ""}`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={panelMode === "mod-config"}
                      className="poly-mod-tab-trigger"
                      title={t.modConfigTitle(selectedMod.name)}
                      onClick={() => switchPanel("mod-config")}
                    >
                      {panelMode === "mod-config" && editorDirty && (
                        <span
                          className="status-dot"
                          style={{ backgroundColor: "var(--accent-primary)" }}
                        />
                      )}
                      <Settings size={11} />
                      <span className="poly-mod-tab-label">
                        {selectedMod.name}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="poly-mod-tab-close"
                      title={t.closeModConfig}
                      aria-label={t.closeModConfig}
                      onClick={closeModConfigTab}
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
              </SlidingTabs>

              {panelMode === "logs" && (
                <div className="filter-group poly-filters-in">
                  <SlidingTabs activeKey={logFilter} aria-label={t.logFilterAria}>
                    {(["ALL", "WARN", "ERROR", "CHAT"] as LogFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        data-tab-key={f}
                        className={`seg-btn ${logFilter === f ? "active" : ""}`}
                        onClick={() => setLogFilter(f)}
                      >
                        {f === "ALL"
                          ? t.filterAll
                          : f === "WARN"
                            ? t.filterWarn
                            : f === "ERROR"
                              ? t.filterError
                              : t.filterChat}
                      </button>
                    ))}
                  </SlidingTabs>
                  <button className="filter-btn" onClick={handleClearLogs}>
                    {t.clearLogs}
                  </button>
                </div>
              )}
            </div>

            <div
              key={
                panelMode === "mod-config" && selectedMod
                  ? `mod-config:${selectedMod.file_name}`
                  : panelMode
              }
              className="poly-stage"
            >
            {panelMode === "properties" ? (
              <PropertiesPage
                serverState={state}
                onInfoUpdated={setInfo}
                onRestartServer={handleRestart}
                onNotify={showToast}
                onDirtyChange={setEditorDirty}
              />
            ) : panelMode === "backups" ? (
              <BackupsPage
                serverState={state}
                onNotify={showToast}
                onDirtyChange={setEditorDirty}
              />
            ) : panelMode === "mod-config" && selectedMod ? (
              <ModConfigPage
                mod={selectedMod}
                serverState={state}
                onRestartServer={handleRestart}
                onNotify={showToast}
                onDirtyChange={setEditorDirty}
              />
            ) : (
              <>
                <div
                  className="logs-body"
                  ref={logsBodyRef}
                  onScroll={handleLogsScroll}
                >
                  {filteredLogs.length === 0 ? (
                    <div className="list-empty" style={{ margin: "auto 0" }}>
                      {state === "offline"
                        ? t.logsEmptyOffline
                        : t.logsEmptyFiltered}
                    </div>
                  ) : (
                    filteredLogs.map((entry) => (
                      <div key={entry.id} className="log-line">
                        <span className="log-time">[{entry.time}]</span>
                        <span
                          className="log-level"
                          style={{ color: levelColor(entry.level) }}
                        >
                          {entry.level}
                        </span>
                        <span
                          className="log-msg"
                          style={{
                            color:
                              entry.level === "WARN" || entry.level === "ERROR"
                                ? levelColor(entry.level)
                                : "var(--text-primary)",
                          }}
                        >
                          {entry.message}
                        </span>
                      </div>
                    ))
                  )}
                  <div ref={logsEndRef} />
                </div>

                <form className="console-form" onSubmit={handleSendCommand}>
                  <span className="console-prompt">&gt;</span>
                  <input
                    ref={consoleInputRef}
                    className="console-input"
                    type="text"
                    value={command}
                    onChange={(e) => {
                      historyIndexRef.current = -1;
                      historyDraftRef.current = e.target.value;
                      setCommand(e.target.value);
                    }}
                    onKeyDown={handleConsoleKeyDown}
                    placeholder={t.consolePlaceholder}
                    autoComplete="off"
                  />
                  <button
                    type="submit"
                    className="btn btn-accent btn-sm"
                    disabled={state === "offline"}
                  >
                    {t.send}
                  </button>
                </form>
              </>
            )}
            </div>
          </section>
        </main>

        {/* RIGHT COLUMN: MODS */}
        <aside className="card mods-card">
          <div className="mods-header">
            <div className="mods-header-top">
              <div>
                <div className="label-xs">{t.modsAvailable}</div>
                <div className="mods-count">{info?.mods.length ?? 0}</div>
              </div>
              <span
                className={`pill ${modrinthMatched > 0 ? "pill-accent" : ""}`}
                title={t.modrinthTooltip}
              >
                {modrinthMatched > 0
                  ? `Modrinth ${modrinthMatched}/${info?.mods.length ?? 0}`
                  : "Local"}
              </span>
            </div>
            <input
              key="mods-search-input"
              className="mods-search poly-filters-in"
              type="text"
              value={modSearch}
              onChange={(e) => setModSearch(e.target.value)}
              placeholder={t.modsFilterPlaceholder}
              style={{ display: modsTab === "list" ? undefined : "none" }}
            />
          </div>

          <div key={modsTab} className="mods-stage">
          {modsTab === "import" ? (
            <ImportProfilePage
              compact
              serverState={state}
              onBack={() => setModsTab("list")}
              onImported={(res) => {
                setInfo((prev) => (prev ? { ...prev, mods: res.mods } : prev));
                void handleSyncModrinth(false);
              }}
              onRestartServer={handleRestart}
              onNotify={showToast}
            />
          ) : (
            <>
              <ul className="scroll-list">
            {filteredMods.length === 0 ? (
              <li className="list-empty">{t.noResults}</li>
            ) : (
              filteredMods.map((mod) => {
                const isModrinth = mod.source === "modrinth";
                const tooltipLines = [
                  mod.file_name,
                  mod.description,
                  mod.client_side || mod.server_side
                    ? t.modSidesTooltip(
                        mod.client_side ?? "?",
                        mod.server_side ?? "?"
                      )
                    : null,
                ].filter(Boolean);
                return (
                  <li
                    key={mod.file_name}
                    className={`list-row mod-row ${!mod.enabled ? "mod-row-disabled" : ""} ${panelMode === "mod-config" && selectedModFile === mod.file_name ? "mod-row-active" : ""}`}
                    title={[
                      ...tooltipLines,
                      mod.enabled ? null : t.modDisabledTooltip,
                    ]
                      .filter(Boolean)
                      .join("\n")}
                  >
                    {mod.icon_url ? (
                      <img
                        src={mod.icon_url}
                        alt=""
                        className="mod-icon"
                        loading="lazy"
                      />
                    ) : (
                      <span className="mod-icon-fallback">
                        {mod.name.charAt(0).toUpperCase() || "?"}
                      </span>
                    )}
                    <div className="mod-meta">
                      <span className="mod-name">{mod.name}</span>
                      <span className="mod-sub">
                        {mod.version && (
                          <span className="mod-ver">v{mod.version}</span>
                        )}
                        {!mod.enabled ? (
                          <span className="mod-source is-disabled">
                            {t.modInactive}
                          </span>
                        ) : isModrinth ? (
                          <span
                            className="mod-source is-modrinth mod-verified"
                            title={t.modrinthTooltip}
                            aria-label="Modrinth"
                          >
                            <BadgeCheck size={12} />
                          </span>
                        ) : (
                          <span className="mod-source">Local</span>
                        )}
                      </span>
                    </div>
                    <div className="mod-actions">
                      <button
                        type="button"
                        className={`mod-action-btn ${mod.enabled ? "is-enabled" : "is-disabled"}`}
                        title={
                          mod.enabled
                            ? t.modDisable(mod.name)
                            : t.modEnable(mod.name)
                        }
                        aria-label={
                          mod.enabled
                            ? t.modDisable(mod.name)
                            : t.modEnable(mod.name)
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleMod(mod);
                        }}
                      >
                        <Power size={13} />
                      </button>
                      {mod.has_config && (
                        <button
                          type="button"
                          className="mod-action-btn"
                          title={t.modConfigTitle(mod.name)}
                          aria-label={t.modConfigTitle(mod.name)}
                          onClick={(e) => {
                            e.stopPropagation();
                            switchPanel("mod-config", mod.file_name);
                          }}
                        >
                          <Settings size={13} />
                        </button>
                      )}
                      {mod.project_url && (
                        <button
                          type="button"
                          className="mod-action-btn"
                          title={t.modOpenModrinth(mod.name)}
                          aria-label={t.modOpenModrinth(mod.name)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void invoke("open_external_url", {
                              url: mod.project_url,
                            }).catch((err) => showToast(t.toastErrorPrefix(String(err))));
                          }}
                        >
                          <ExternalLink size={13} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="mods-footer">
            <div className="mods-footer-row">
              <button
                className={`btn ${modrinthMatched > 0 ? "btn-accent" : "btn-neutral"}`}
                style={{ flex: 1, minWidth: 0 }}
                disabled={modsSyncing}
                onClick={() => void handleSyncModrinth(true)}
                title={t.modrinthTooltip}
              >
                <svg
                  className={`mods-footer-mr-logo ${modsSyncing ? "is-spinning" : ""}`}
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M12.252.004a11.78 11.768 0 0 0-8.92 3.73 11 10.999 0 0 0-2.17 3.11 11.37 11.359 0 0 0-1.16 5.169c0 1.42.17 2.5.6 3.77.24.759.77 1.899 1.17 2.529a12.3 12.298 0 0 0 8.85 5.639c.44.05 2.54.07 2.76.02.2-.04.22.1-.26-1.7l-.36-1.37-1.01-.06a8.5 8.489 0 0 1-5.18-1.8 5.34 5.34 0 0 1-1.3-1.26c0-.05.34-.28.74-.5a37.572 37.545 0 0 1 2.88-1.629c.03 0 .5.45 1.06.98l1 .97 2.07-.43 2.06-.43 1.47-1.47c.8-.8 1.48-1.5 1.48-1.52 0-.09-.42-1.63-.46-1.7-.04-.06-.2-.03-1.02.18-.53.13-1.2.3-1.45.4l-.48.15-.53.53-.53.53-.93.1-.93.07-.52-.5a2.7 2.7 0 0 1-.96-1.7l-.13-.6.43-.57c.68-.9.68-.9 1.46-1.1.4-.1.65-.2.83-.33.13-.099.65-.579 1.14-1.069l.9-.9-.7-.7-.7-.7-1.95.54c-1.07.3-1.96.53-1.97.53-.03 0-2.23 2.48-2.63 2.97l-.29.35.28 1.03c.16.56.3 1.16.31 1.34l.03.3-.34.23c-.37.23-2.22 1.3-2.84 1.63-.36.2-.37.2-.44.1-.08-.1-.23-.6-.32-1.03-.18-.86-.17-2.75.02-3.73a8.84 8.839 0 0 1 7.9-6.93c.43-.03.77-.08.78-.1.06-.17.5-2.999.47-3.039-.01-.02-.1-.02-.2-.03Zm3.68.67c-.2 0-.3.1-.37.38-.06.23-.46 2.42-.46 2.52 0 .04.1.11.22.16a8.51 8.499 0 0 1 2.99 2 8.38 8.379 0 0 1 2.16 3.449 6.9 6.9 0 0 1 .4 2.8c0 1.07 0 1.27-.1 1.73a9.37 9.369 0 0 1-1.76 3.769c-.32.4-.98 1.06-1.37 1.38-.38.32-1.54 1.1-1.7 1.14-.1.03-.1.06-.07.26.03.18.64 2.56.7 2.78l.06.06a12.07 12.058 0 0 0 7.27-9.4c.13-.77.13-2.58 0-3.4a11.96 11.948 0 0 0-5.73-8.578c-.7-.42-2.05-1.06-2.25-1.06Z" />
                </svg>
                <span>
                  {modsSyncing ? t.modrinthSyncing : "RESINCRONIZAR"}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-neutral mods-import-icon-btn"
                title="Importar perfil de Modrinth o CurseForge"
                aria-label="Importar perfil de Modrinth o CurseForge"
                onClick={() => setModsTab("import")}
              >
                <Download size={14} />
              </button>
            </div>
          </div>
            </>
          )}
          </div>
        </aside>
      </div>
      )}

      {toast &&
        (toast.x !== undefined && toast.y !== undefined ? (
          <div
            key={toast.id}
            className={`toast toast-cursor ${toast.leaving ? "is-leaving" : ""}`}
            style={{ left: `${toast.x}px`, top: `${toast.y}px` }}
          >
            {toast.message}
          </div>
        ) : (
          <div
            key={toast.id}
            className={`toast toast-bottom ${toast.leaving ? "is-leaving" : ""}`}
          >
            {toast.message}
          </div>
        ))}
    </div>
  );
}
