import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Archive,
  FolderOpen,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import SlidingTabs from "./SlidingTabs";
import ToggleSwitch from "./ToggleSwitch";
import { SYSTEM_LOCALE, t } from "./i18n";
import type {
  BackupEntry,
  BackupKind,
  BackupOverview,
  BackupProgress,
  BackupSettings,
  ServerState,
} from "./types";

type BackupSubTab = "list" | "auto";

interface BackupsPageProps {
  serverState: ServerState;
  onNotify: (msg: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatDate(unixSecs: number): string {
  if (!unixSecs) return "—";
  const d = new Date(unixSecs * 1000);
  return d.toLocaleString(SYSTEM_LOCALE === "es" ? "es-ES" : "en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function kindLabel(kind: BackupKind): string {
  switch (kind) {
    case "manual":
      return t.backupsKindManual;
    case "auto":
      return t.backupsKindAuto;
    case "on_stop":
      return t.backupsKindOnStop;
    case "pre_restart":
      return t.backupsKindPreRestart;
    case "pre_restore":
      return t.backupsKindPreRestore;
    default:
      return kind;
  }
}

function settingsEqual(a: BackupSettings, b: BackupSettings): boolean {
  return (
    a.auto_enabled === b.auto_enabled &&
    a.interval_minutes === b.interval_minutes &&
    a.only_when_active === b.only_when_active &&
    a.backup_on_stop === b.backup_on_stop &&
    a.backup_on_restart === b.backup_on_restart &&
    a.max_backups === b.max_backups &&
    a.max_total_gb === b.max_total_gb &&
    a.include_configs === b.include_configs &&
    (a.custom_dir ?? "") === (b.custom_dir ?? "")
  );
}

const DEFAULT_SETTINGS: BackupSettings = {
  auto_enabled: false,
  interval_minutes: 60,
  only_when_active: true,
  backup_on_stop: false,
  backup_on_restart: false,
  max_backups: 10,
  max_total_gb: null,
  include_configs: false,
  custom_dir: null,
};

export default function BackupsPage({
  serverState,
  onNotify,
  onDirtyChange,
}: BackupsPageProps) {
  const [subTab, setSubTab] = useState<BackupSubTab>("list");
  const [loading, setLoading] = useState(true);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [worldName, setWorldName] = useState("world");
  const [backupDir, setBackupDir] = useState("");
  const [totalBytes, setTotalBytes] = useState(0);
  const [status, setStatus] = useState<BackupProgress>({
    busy: false,
    phase: "idle",
    message: null,
    last_backup_at: null,
    last_error: null,
  });

  const [savedSettings, setSavedSettings] =
    useState<BackupSettings>(DEFAULT_SETTINGS);
  const [draftSettings, setDraftSettings] =
    useState<BackupSettings>(DEFAULT_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  const [lastMaxBackups, setLastMaxBackups] = useState(10);
  const [lastMaxTotalGb, setLastMaxTotalGb] = useState(5);

  const [label, setLabel] = useState("");
  const [includeConfigs, setIncludeConfigs] = useState(false);
  const configsInitRef = useRef(false);

  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await invoke<BackupOverview>("get_backup_overview");
      setBackups(ov.backups);
      setWorldName(ov.world_name);
      setBackupDir(ov.backup_dir);
      setTotalBytes(ov.total_size_bytes);
      setStatus(ov.status);
      setSavedSettings(ov.settings);
      setDraftSettings(ov.settings);
      if (ov.settings.max_backups !== null) {
        setLastMaxBackups(ov.settings.max_backups);
      }
      if (ov.settings.max_total_gb !== null) {
        setLastMaxTotalGb(ov.settings.max_total_gb);
      }
      if (!configsInitRef.current) {
        setIncludeConfigs(ov.settings.include_configs);
        configsInitRef.current = true;
      }
    } catch (err) {
      onNotifyRef.current(t.backupsLoadError(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen<BackupProgress>("server:backup", (e) => {
      if (cancelled) return;
      setStatus(e.payload);
      if (!e.payload.busy && (e.payload.phase === "done" || e.payload.phase === "error")) {
        void invoke<BackupOverview>("get_backup_overview")
          .then((ov) => {
            if (cancelled) return;
            setBackups(ov.backups);
            setWorldName(ov.world_name);
            setBackupDir(ov.backup_dir);
            setTotalBytes(ov.total_size_bytes);
          })
          .catch(() => {});
      }
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const isDirty = useMemo(
    () => !settingsEqual(savedSettings, draftSettings),
    [savedSettings, draftSettings]
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  const handleCreateBackup = async (e: FormEvent) => {
    e.preventDefault();
    if (status.busy) return;
    try {
      const created = await invoke<BackupEntry>("create_backup", {
        label: label.trim() || null,
        includeConfigs,
      });
      setLabel("");
      onNotify(t.backupsCreatedToast(created.label || created.file_name));
      await loadOverview();
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    }
  };

  const handleDelete = async (entry: BackupEntry) => {
    if (status.busy) return;
    if (!window.confirm(t.backupsConfirmDelete(entry.label || entry.file_name))) {
      return;
    }
    try {
      await invoke("delete_backup", { id: entry.id });
      onNotify(t.backupsDeletedToast);
      await loadOverview();
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    }
  };

  const handleTogglePin = async (entry: BackupEntry) => {
    try {
      const updated = await invoke<BackupEntry>("toggle_backup_pin", {
        id: entry.id,
      });
      setBackups((prev) =>
        prev.map((b) => (b.id === updated.id ? updated : b))
      );
      onNotify(updated.pinned ? t.backupsPinnedToast : t.backupsUnpinnedToast);
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    }
  };

  const handleRestore = async (entry: BackupEntry) => {
    if (status.busy || serverState !== "offline") return;
    if (
      !window.confirm(t.backupsConfirmRestore(entry.label || entry.file_name))
    ) {
      return;
    }
    try {
      const restored = await invoke<BackupEntry>("restore_backup", {
        id: entry.id,
        createSafetyBackup: true,
      });
      onNotify(t.backupsRestoredToast(restored.label || restored.file_name));
      await loadOverview();
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    }
  };

  const handleOpenFolder = async () => {
    try {
      await invoke("open_backups_folder");
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const payload: BackupSettings = {
        ...draftSettings,
        interval_minutes: Math.max(
          5,
          Math.min(1440, Math.round(Number(draftSettings.interval_minutes) || 60))
        ),
        max_backups:
          draftSettings.max_backups === null
            ? null
            : Math.max(0, Math.round(Number(draftSettings.max_backups) || 0)),
        max_total_gb:
          draftSettings.max_total_gb === null
            ? null
            : Math.max(0, Number(draftSettings.max_total_gb) || 0),
        custom_dir: draftSettings.custom_dir?.trim() || null,
      };
      const saved = await invoke<BackupSettings>("save_backup_settings", {
        settings: payload,
      });
      setSavedSettings(saved);
      setDraftSettings(saved);
      setIncludeConfigs(saved.include_configs);
      onNotify(t.backupsSettingsSaved);
      await loadOverview();
    } catch (err) {
      onNotify(t.toastErrorPrefix(String(err)));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDiscardSettings = () => {
    setDraftSettings(savedSettings);
    onNotify(t.toastChangesDiscarded);
  };

  const canRestore = serverState === "offline" && !status.busy;

  return (
    <div className="bk-root">
      <div className="bk-toolbar">
        <SlidingTabs activeKey={subTab} className="bk-subtabs">
          <button
            type="button"
            data-tab-key="list"
            className={`seg-btn poly-tab-btn ${subTab === "list" ? "active" : ""}`}
            onClick={() => setSubTab("list")}
          >
            <span>{t.backupsSubList}</span>
            <span className="poly-tab-count">{backups.length}</span>
          </button>
          <button
            type="button"
            data-tab-key="auto"
            className={`seg-btn poly-tab-btn ${subTab === "auto" ? "active" : ""}`}
            onClick={() => setSubTab("auto")}
          >
            {isDirty && (
              <span
                className="status-dot"
                style={{ backgroundColor: "var(--accent-primary)" }}
              />
            )}
            <span>{t.backupsSubAuto}</span>
          </button>
        </SlidingTabs>

        <div className="bk-toolbar-right">
          <span className="bk-summary" title={backupDir}>
            {t.backupsWorldLabel(worldName)} ·{" "}
            {t.backupsTotalLabel(backups.length, formatBytes(totalBytes))}
          </span>
          <button
            type="button"
            className="btn btn-neutral btn-sm bk-icon-btn"
            title={t.backupsRefresh}
            aria-label={t.backupsRefresh}
            onClick={() => void loadOverview()}
            disabled={loading}
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            className="btn btn-neutral btn-sm bk-icon-btn"
            title={t.backupsOpenFolder}
            aria-label={t.backupsOpenFolder}
            onClick={() => void handleOpenFolder()}
          >
            <FolderOpen size={12} />
          </button>
        </div>
      </div>

      {status.busy && (
        <div className="bk-banner bk-banner-busy">
          <span
            className="status-dot pulse"
            style={{ backgroundColor: "var(--text-amber)" }}
          />
          <span>{status.message ?? t.backupsCreating}</span>
        </div>
      )}

      {!status.busy && status.last_error && (
        <div className="bk-banner bk-banner-error">
          <span>{status.last_error}</span>
        </div>
      )}

      {subTab === "list" ? (
        <>
          <form className="bk-create-bar" onSubmit={(e) => void handleCreateBackup(e)}>
            <input
              type="text"
              className="bk-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t.backupsCreateLabelPlaceholder}
              disabled={status.busy}
            />
            <div className="bk-check">
              <span>{t.backupsIncludeConfigs}</span>
              <ToggleSwitch
                checked={includeConfigs}
                ariaLabel={t.backupsIncludeConfigs}
                disabled={status.busy}
                onToggle={() => setIncludeConfigs((v) => !v)}
              />
            </div>
            <button
              type="submit"
              className="btn btn-accent btn-sm"
              disabled={status.busy}
            >
              <Archive size={12} />
              <span>{status.busy ? t.backupsCreating : t.backupsCreateNow}</span>
            </button>
          </form>

          {serverState !== "offline" && (
            <div className="bk-hint-line">{t.backupsRestoreOfflineHint}</div>
          )}

          <div className="bk-list">
            {loading && backups.length === 0 ? (
              <div className="list-empty" style={{ margin: "auto 0" }}>
                {t.loading}
              </div>
            ) : backups.length === 0 ? (
              <div className="list-empty" style={{ margin: "auto 0" }}>
                {t.backupsEmpty}
              </div>
            ) : (
              backups.map((entry) => (
                <div
                  key={entry.id}
                  className={`bk-row ${entry.pinned ? "is-pinned" : ""}`}
                >
                  <div className="bk-row-main">
                    <div className="bk-row-title">
                      <span className="bk-name" title={entry.file_name}>
                        {entry.label || entry.file_name}
                      </span>
                      <span className={`bk-badge bk-kind-${entry.kind}`}>
                        {kindLabel(entry.kind)}
                      </span>
                      {entry.includes_configs && (
                        <span className="bk-badge">{t.backupsBadgeConfigs}</span>
                      )}
                      {entry.pinned && (
                        <span className="bk-badge bk-badge-pinned">
                          <Pin size={10} />
                        </span>
                      )}
                    </div>
                    <div className="bk-row-meta">
                      <span>{formatDate(entry.created_at)}</span>
                      <span>·</span>
                      <span>{formatBytes(entry.size_bytes)}</span>
                      {entry.label && (
                        <>
                          <span>·</span>
                          <span className="bk-filename">{entry.file_name}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="bk-row-actions">
                    <button
                      type="button"
                      className={`bk-act-btn ${entry.pinned ? "is-active" : ""}`}
                      title={entry.pinned ? t.backupsUnpin : t.backupsPin}
                      aria-label={entry.pinned ? t.backupsUnpin : t.backupsPin}
                      onClick={() => void handleTogglePin(entry)}
                    >
                      {entry.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                    </button>
                    <button
                      type="button"
                      className="bk-act-btn"
                      title={
                        canRestore
                          ? t.backupsRestore
                          : t.backupsRestoreOfflineHint
                      }
                      aria-label={t.backupsRestore}
                      disabled={!canRestore}
                      onClick={() => void handleRestore(entry)}
                    >
                      <RotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      className="bk-act-btn is-danger"
                      title={t.backupsDelete}
                      aria-label={t.backupsDelete}
                      disabled={status.busy}
                      onClick={() => void handleDelete(entry)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="bk-settings-wrap">
          <div className="bk-settings-list">
            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsAutoEnabled}</div>
              </div>
              <ToggleSwitch
                checked={draftSettings.auto_enabled}
                ariaLabel={t.backupsAutoEnabled}
                onToggle={() =>
                  setDraftSettings((s) => ({
                    ...s,
                    auto_enabled: !s.auto_enabled,
                  }))
                }
              />
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsIntervalLabel}</div>
              </div>
              <input
                type="number"
                className="bk-input bk-num"
                min={5}
                max={1440}
                value={draftSettings.interval_minutes}
                onChange={(e) =>
                  setDraftSettings((s) => ({
                    ...s,
                    interval_minutes: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsOnlyActive}</div>
              </div>
              <ToggleSwitch
                checked={draftSettings.only_when_active}
                ariaLabel={t.backupsOnlyActive}
                onToggle={() =>
                  setDraftSettings((s) => ({
                    ...s,
                    only_when_active: !s.only_when_active,
                  }))
                }
              />
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsOnStop}</div>
              </div>
              <ToggleSwitch
                checked={draftSettings.backup_on_stop}
                ariaLabel={t.backupsOnStop}
                onToggle={() =>
                  setDraftSettings((s) => ({
                    ...s,
                    backup_on_stop: !s.backup_on_stop,
                  }))
                }
              />
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsOnRestart}</div>
              </div>
              <ToggleSwitch
                checked={draftSettings.backup_on_restart}
                ariaLabel={t.backupsOnRestart}
                onToggle={() =>
                  setDraftSettings((s) => ({
                    ...s,
                    backup_on_restart: !s.backup_on_restart,
                  }))
                }
              />
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsMaxCountLabel}</div>
              </div>
              <div className="bk-limit-ctrl">
                <input
                  type="number"
                  className="bk-input bk-num"
                  min={0}
                  disabled={draftSettings.max_backups === null}
                  value={draftSettings.max_backups ?? lastMaxBackups}
                  onChange={(e) => {
                    const next = Math.max(0, Math.round(Number(e.target.value) || 0));
                    setLastMaxBackups(next);
                    setDraftSettings((s) => ({ ...s, max_backups: next }));
                  }}
                />
                <div className="bk-check">
                  <span>{t.backupsUnlimited}</span>
                  <ToggleSwitch
                    checked={draftSettings.max_backups === null}
                    ariaLabel={`${t.backupsMaxCountLabel}: ${t.backupsUnlimited}`}
                    onToggle={() =>
                      setDraftSettings((s) => {
                        if (s.max_backups === null) {
                          return { ...s, max_backups: lastMaxBackups };
                        }
                        setLastMaxBackups(s.max_backups);
                        return { ...s, max_backups: null };
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsMaxSizeLabel}</div>
              </div>
              <div className="bk-limit-ctrl">
                <input
                  type="number"
                  className="bk-input bk-num"
                  min={0}
                  step={0.5}
                  disabled={draftSettings.max_total_gb === null}
                  value={draftSettings.max_total_gb ?? lastMaxTotalGb}
                  onChange={(e) => {
                    const next = Math.max(0, Number(e.target.value) || 0);
                    setLastMaxTotalGb(next);
                    setDraftSettings((s) => ({ ...s, max_total_gb: next }));
                  }}
                />
                <div className="bk-check">
                  <span>{t.backupsUnlimited}</span>
                  <ToggleSwitch
                    checked={draftSettings.max_total_gb === null}
                    ariaLabel={`${t.backupsMaxSizeLabel}: ${t.backupsUnlimited}`}
                    onToggle={() =>
                      setDraftSettings((s) => {
                        if (s.max_total_gb === null) {
                          return { ...s, max_total_gb: lastMaxTotalGb };
                        }
                        setLastMaxTotalGb(s.max_total_gb);
                        return { ...s, max_total_gb: null };
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="bk-setting-row">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsDefaultConfigs}</div>
              </div>
              <ToggleSwitch
                checked={draftSettings.include_configs}
                ariaLabel={t.backupsDefaultConfigs}
                onToggle={() =>
                  setDraftSettings((s) => ({
                    ...s,
                    include_configs: !s.include_configs,
                  }))
                }
              />
            </div>

            <div className="bk-setting-row bk-setting-col">
              <div className="bk-setting-info">
                <div className="bk-setting-label">{t.backupsCustomDirLabel}</div>
              </div>
              <input
                type="text"
                className="bk-input"
                value={draftSettings.custom_dir ?? ""}
                placeholder={t.backupsCustomDirPlaceholder}
                onChange={(e) =>
                  setDraftSettings((s) => ({
                    ...s,
                    custom_dir: e.target.value || null,
                  }))
                }
              />
            </div>
          </div>

          <div className="bk-settings-footer">
            <button
              type="button"
              className="btn btn-neutral btn-sm"
              onClick={handleDiscardSettings}
              disabled={!isDirty || savingSettings}
            >
              {t.discard}
            </button>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => void handleSaveSettings()}
              disabled={!isDirty || savingSettings}
            >
              <Save size={12} />
              <span>{t.backupsSaveSettings}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
