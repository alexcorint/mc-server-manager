import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ToggleSwitch from "./ToggleSwitch";
import { ExternalLink } from "lucide-react";
import SlidingTabs from "./SlidingTabs";
import { t } from "./i18n";
import {
  applyConfigEntries,
  canUseFormMode,
  isInvalidNumberValue,
  parseConfigEntries,
  validateConfigEntries,
  type ConfigEntry,
} from "./modConfigParser";
import type {
  ModConfigDiscovery,
  ModConfigFileContent,
  ModConfigFileInfo,
  ModInfo,
  ServerState,
} from "./types";

type ModConfigFilter = "all" | "modified";
type ViewMode = "form" | "raw";

interface ModConfigPageProps {
  mod: ModInfo;
  serverState: ServerState;
  onRestartServer: () => Promise<void>;
  onNotify: (msg: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export default function ModConfigPage({
  mod,
  serverState,
  onRestartServer,
  onNotify,
  onDirtyChange,
}: ModConfigPageProps) {
  const [discovering, setDiscovering] = useState(true);
  const [modId, setModId] = useState<string | null>(null);
  const [files, setFiles] = useState<ModConfigFileInfo[]>([]);
  const [activeRelPath, setActiveRelPath] = useState<string | null>(null);

  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [baseRaw, setBaseRaw] = useState("");
  const [rawText, setRawText] = useState("");
  const [savedEntries, setSavedEntries] = useState<ConfigEntry[]>([]);
  const [draftEntries, setDraftEntries] = useState<ConfigEntry[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("form");
  const [filter, setFilter] = useState<ModConfigFilter>("all");
  const [search, setSearch] = useState("");

  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  // 1. Discover config files for the selected mod
  useEffect(() => {
    let cancelled = false;
    setDiscovering(true);
    setFiles([]);
    setActiveRelPath(null);
    setBaseRaw("");
    setRawText("");
    setSavedEntries([]);
    setDraftEntries([]);
    setParseError(null);
    setSearch("");
    setFilter("all");

    (async () => {
      try {
        const res = await invoke<ModConfigDiscovery>("discover_mod_configs", {
          jarFileName: mod.file_name,
          slug: mod.slug,
        });
        if (cancelled) return;
        setModId(res.mod_id);
        setFiles(res.files);
        if (res.files.length > 0) {
          setActiveRelPath(res.files[0].rel_path);
        }
      } catch (err) {
        if (!cancelled) {
          onNotifyRef.current(t.modCfgDiscoverError(String(err)));
        }
      } finally {
        if (!cancelled) setDiscovering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mod.file_name, mod.slug]);

  const activeFile = useMemo(
    () => files.find((f) => f.rel_path === activeRelPath) ?? null,
    [files, activeRelPath]
  );

  // 2. Load active file content
  const loadFile = useCallback(async (relPath: string) => {
    setLoadingFile(true);
    setParseError(null);
    setSearch("");
    setFilter("all");
    try {
      const content = await invoke<ModConfigFileContent>(
        "read_mod_config_file",
        { relPath }
      );
      setBaseRaw(content.raw);
      setRawText(content.raw);
      if (canUseFormMode(content.format)) {
        const parsed = parseConfigEntries(content.format, content.raw);
        setSavedEntries(parsed.entries);
        setDraftEntries(parsed.entries);
        setParseError(parsed.error);
        setViewMode(parsed.error || parsed.entries.length === 0 ? "raw" : "form");
      } else {
        setSavedEntries([]);
        setDraftEntries([]);
        setViewMode("raw");
      }
    } catch (err) {
      onNotifyRef.current(t.modCfgReadError(String(err)));
    } finally {
      setLoadingFile(false);
    }
  }, []);

  useEffect(() => {
    if (activeRelPath) {
      void loadFile(activeRelPath);
    }
  }, [activeRelPath, loadFile]);

  const formSupported = activeFile ? canUseFormMode(activeFile.format) : false;

  const modifiedIds = useMemo(() => {
    const savedById = new Map(savedEntries.map((e) => [e.id, e.value]));
    return new Set(
      draftEntries
        .filter((e) => savedById.get(e.id) !== e.value)
        .map((e) => e.id)
    );
  }, [savedEntries, draftEntries]);

  const isDirty = useMemo(() => {
    if (viewMode === "raw") {
      return rawText !== baseRaw;
    }
    return modifiedIds.size > 0;
  }, [viewMode, rawText, baseRaw, modifiedIds]);

  const modifiedCount = useMemo(() => {
    if (viewMode === "raw") {
      return rawText !== baseRaw ? 1 : 0;
    }
    return modifiedIds.size;
  }, [viewMode, rawText, baseRaw, modifiedIds]);

  const formValidationError = useMemo(() => {
    if (viewMode !== "form") return null;
    const modifiedEntries = draftEntries.filter((e) => modifiedIds.has(e.id));
    return validateConfigEntries(modifiedEntries);
  }, [viewMode, draftEntries, modifiedIds]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return draftEntries.filter((e) => {
      if (filter === "modified" && !modifiedIds.has(e.id)) return false;
      if (!q) return true;
      return (
        e.key.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q) ||
        e.value.toLowerCase().includes(q) ||
        e.comment.toLowerCase().includes(q)
      );
    });
  }, [draftEntries, search, filter, modifiedIds]);

  const groupedSections = useMemo(() => {
    const map = new Map<string, ConfigEntry[]>();
    for (const e of visibleEntries) {
      const list = map.get(e.section) ?? [];
      list.push(e);
      map.set(e.section, list);
    }
    return Array.from(map.entries());
  }, [visibleEntries]);

  const updateEntry = (id: string, value: string) => {
    setDraftEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, value } : e))
    );
  };

  const handleSwitchMode = (mode: ViewMode) => {
    if (!activeFile) return;
    if (mode === "raw" && viewMode === "form") {
      if (formSupported && modifiedIds.size > 0) {
        const applied = applyConfigEntries(
          activeFile.format,
          baseRaw,
          draftEntries
        );
        if (applied.error) {
          onNotify(applied.error);
          return;
        }
        setRawText(applied.raw);
      }
      setViewMode("raw");
    } else if (mode === "form" && viewMode === "raw" && formSupported) {
      const parsed = parseConfigEntries(activeFile.format, rawText);
      if (parsed.error) {
        setParseError(parsed.error);
        onNotify(t.modCfgSyntaxError(parsed.error));
        return;
      }
      setParseError(null);
      setDraftEntries(parsed.entries);
      setViewMode("form");
    }
  };

  const handleApplyRaw = () => {
    if (!activeFile || !formSupported) return;
    const parsed = parseConfigEntries(activeFile.format, rawText);
    if (parsed.error) {
      setParseError(parsed.error);
      onNotify(t.modCfgSyntaxError(parsed.error));
      return;
    }
    setParseError(null);
    setDraftEntries(parsed.entries);
    onNotify(t.propsRawApplied);
  };

  const handleDiscard = () => {
    setDraftEntries(savedEntries);
    setRawText(baseRaw);
    setParseError(null);
    onNotify(t.toastChangesDiscarded);
  };

  const handleSave = async (restartAfter: boolean) => {
    if (!activeFile || !isDirty || saving) return;

    let nextRaw = rawText;
    if (viewMode === "form") {
      if (formValidationError) {
        onNotify(formValidationError);
        return;
      }
      const applied = applyConfigEntries(
        activeFile.format,
        baseRaw,
        draftEntries
      );
      if (applied.error) {
        setParseError(applied.error);
        onNotify(applied.error);
        return;
      }
      nextRaw = applied.raw;
    }

    setSaving(true);
    try {
      const saved = await invoke<ModConfigFileContent>(
        "write_mod_config_file",
        {
          relPath: activeFile.rel_path,
          raw: nextRaw,
        }
      );
      setBaseRaw(saved.raw);
      setRawText(saved.raw);
      if (canUseFormMode(saved.format)) {
        const parsed = parseConfigEntries(saved.format, saved.raw);
        setSavedEntries(parsed.entries);
        setDraftEntries(parsed.entries);
        setParseError(parsed.error);
      }
      if (restartAfter) {
        onNotify(t.modCfgSavedRestarting(activeFile.file_name));
        await onRestartServer();
      } else {
        onNotify(t.modCfgSaved(activeFile.file_name));
      }
    } catch (err) {
      onNotify(t.propsSaveError(String(err)));
    } finally {
      setSaving(false);
    }
  };

  const savedById = useMemo(
    () => new Map(savedEntries.map((e) => [e.id, e.value])),
    [savedEntries]
  );

  const isOnline = serverState === "online";
  const canSave =
    Boolean(activeFile) && isDirty && !formValidationError && !saving;

  const handleSelectFile = (nextRelPath: string) => {
    if (nextRelPath === activeRelPath) return;
    if (
      isDirty &&
      !window.confirm(t.modCfgDiscardConfirm)
    ) {
      return;
    }
    setActiveRelPath(nextRelPath);
  };

  return (
    <div className="poly-view">
      {/* Mod header sub-bar */}
      <div className="poly-subbar modcfg-header">
        <div className="modcfg-header-left">
          {mod.icon_url ? (
            <img src={mod.icon_url} alt="" className="modcfg-icon" />
          ) : (
            <span className="modcfg-icon modcfg-icon-fallback">
              {mod.name.charAt(0).toUpperCase() || "?"}
            </span>
          )}

          <div className="modcfg-title-block">
            <div className="prop-title-line">
              <span className="modcfg-title">{mod.name}</span>
              {mod.version && <span className="pill">v{mod.version}</span>}
              {modId && <span className="pill">{modId}</span>}
              <span
                className={`pill ${mod.source === "modrinth" ? "pill-accent" : ""}`}
              >
                {mod.source === "modrinth" ? "Modrinth" : "Local"}
              </span>
            </div>
            <p className="prop-desc modcfg-desc">
              {mod.description ?? mod.file_name}
            </p>
          </div>
        </div>

        <div className="modcfg-header-actions">
          {mod.project_url && (
            <button
              type="button"
              className="btn btn-neutral btn-sm modcfg-ext-link"
              onClick={() => {
                void invoke("open_external_url", {
                  url: mod.project_url,
                }).catch((err) => onNotify(t.toastErrorPrefix(String(err))));
              }}
            >
              <span>Modrinth</span>
              <ExternalLink size={12} />
            </button>
          )}
        </div>
      </div>

      {discovering ? (
        <div className="props-panel">
          <div className="list-empty" style={{ margin: "auto 0" }}>
            {t.modCfgDiscovering(mod.name)}
          </div>
        </div>
      ) : files.length === 0 ? (
        <div className="props-panel">
          <div className="list-empty" style={{ margin: "auto 0" }}>
            <div>
              {t.modCfgNoneFound(modId ?? mod.name)}{" "}
              <code>config/</code>, <code>defaultconfigs/</code>,{" "}
              <code>world/serverconfig/</code>.
            </div>
            <div style={{ marginTop: "8px", opacity: 0.75 }}>
              {t.modCfgFileLabel(mod.file_name)}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* File tabs */}
          <nav className="poly-subbar props-categories modcfg-filetabs" aria-label={t.modCfgFilesAria}>
            <SlidingTabs activeKey={activeRelPath} className="seg-track-inline">
              {files.map((f) => {
                const isActive = f.rel_path === activeRelPath;
                return (
                  <button
                    key={f.rel_path}
                    type="button"
                    data-tab-key={f.rel_path}
                    className={`seg-btn props-cat-btn ${isActive ? "active" : ""}`}
                    onClick={() => handleSelectFile(f.rel_path)}
                    title={f.rel_path}
                  >
                    {isActive && isDirty && (
                      <span
                        className="status-dot"
                        style={{ backgroundColor: "var(--accent-primary)" }}
                      />
                    )}
                    <span className="props-cat-label">{f.file_name}</span>
                  </button>
                );
              })}
            </SlidingTabs>
          </nav>

          {/* Toolbar */}
          <div className="poly-subbar props-toolbar">
            <input
              className="mods-search props-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.modCfgFilterPlaceholder}
              disabled={viewMode === "raw"}
            />
            <div className="props-toolbar-actions">
              {viewMode === "form" && (
                <SlidingTabs activeKey={filter} aria-label={t.modCfgFilterAria}>
                  <button
                    type="button"
                    data-tab-key="all"
                    className={`seg-btn ${filter === "all" ? "active" : ""}`}
                    onClick={() => setFilter("all")}
                  >
                    {t.modCfgAllWithCount(draftEntries.length)}
                  </button>
                  <button
                    type="button"
                    data-tab-key="modified"
                    className={`seg-btn ${filter === "modified" ? "active" : ""}`}
                    onClick={() => setFilter("modified")}
                  >
                    {t.filterOptionsModified(modifiedIds.size)}
                  </button>
                </SlidingTabs>
              )}

              <SlidingTabs activeKey={viewMode} aria-label={t.viewModeAria}>
                <button
                  type="button"
                  data-tab-key="form"
                  className={`seg-btn ${viewMode === "form" ? "active" : ""}`}
                  disabled={!formSupported}
                  title={formSupported ? t.modCfgFormTitle : t.modCfgRawOnlyTitle}
                  onClick={() => handleSwitchMode("form")}
                >
                  {t.viewForm}
                </button>
                <button
                  type="button"
                  data-tab-key="raw"
                  className={`seg-btn ${viewMode === "raw" ? "active" : ""}`}
                  onClick={() => handleSwitchMode("raw")}
                >
                  {t.viewRaw}
                </button>
              </SlidingTabs>
            </div>
          </div>

          {/* Editor panel */}
          {viewMode === "form" ? (
            <div className="props-panel">
              <div className="poly-section-bar">
                <span className="label-xs">{activeFile?.rel_path}</span>
                <span className="pill">
                  {activeFile?.format.toUpperCase()}
                </span>
              </div>

              <div className="props-list">
                {loadingFile ? (
                  <div className="list-empty">{t.modCfgLoadingFile}</div>
                ) : parseError ? (
                  <div className="list-empty" style={{ color: "var(--text-red)" }}>
                    {t.modCfgParseError(parseError)}
                  </div>
                ) : groupedSections.length === 0 ? (
                  <div className="list-empty">{t.noMatchingOptions}</div>
                ) : (
                  groupedSections.map(([section, entries]) => (
                    <div key={section}>
                      <div className="modcfg-section-header">
                        <span className="label-xs">{section}</span>
                      </div>
                      {entries.map((entry) => {
                        const orig = savedById.get(entry.id) ?? entry.value;
                        const isMod = orig !== entry.value;
                        return (
                          <div
                            key={entry.id}
                            className={`prop-row ${isMod ? "is-modified" : ""}`}
                          >
                            <div className="prop-info">
                              <div className="prop-title-line">
                                <span className="prop-label">{entry.key}</span>
                              </div>
                              {entry.comment && (
                                <p className="prop-desc">{entry.comment}</p>
                              )}
                            </div>

                            <div className="prop-control">
                              {entry.type === "bool" && (
                                <>
                                  <span
                                    className="prop-bool-label"
                                    style={{
                                      color:
                                        entry.value === "true"
                                          ? "var(--text-accent)"
                                          : "var(--text-secondary)",
                                    }}
                                  >
                                    {entry.value === "true" ? t.boolYes : t.boolNo}
                                  </span>
                                  <ToggleSwitch
                                    checked={entry.value === "true"}
                                    onToggle={() =>
                                      updateEntry(
                                        entry.id,
                                        entry.value === "true"
                                          ? "false"
                                          : "true"
                                      )
                                    }
                                  />
                                </>
                              )}

                              {entry.type === "number" && (
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className={`prop-input prop-input-num ${
                                    isInvalidNumberValue(entry.value)
                                      ? "invalid"
                                      : ""
                                  }`}
                                  title={
                                    isInvalidNumberValue(entry.value)
                                      ? t.modCfgInvalidNumber
                                      : undefined
                                  }
                                  value={entry.value}
                                  onChange={(e) =>
                                    updateEntry(entry.id, e.target.value)
                                  }
                                />
                              )}

                              {(entry.type === "string" ||
                                entry.type === "raw") && (
                                <input
                                  type="text"
                                  className="prop-input prop-input-text"
                                  value={entry.value}
                                  onChange={(e) =>
                                    updateEntry(entry.id, e.target.value)
                                  }
                                />
                              )}

                              <button
                                type="button"
                                className="btn btn-neutral btn-sm prop-reset-btn"
                                title={t.revertTo(orig)}
                                style={{
                                  visibility: isMod ? "visible" : "hidden",
                                }}
                                onClick={() => updateEntry(entry.id, orig)}
                              >
                                ↺
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="props-panel">
              <div className="poly-section-bar">
                <span className="label-xs">{activeFile?.rel_path}</span>
                {formSupported && (
                  <button
                    type="button"
                    className="btn btn-neutral btn-sm"
                    onClick={handleApplyRaw}
                  >
                    {t.applyToForm}
                  </button>
                )}
              </div>
              <textarea
                className="props-raw-textarea"
                spellCheck={false}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
            </div>
          )}

          {/* Save bar */}
          <footer className="poly-savebar props-savebar">
            <div className="props-savebar-status">
              <span
                className={`status-dot ${isDirty || formValidationError ? "pulse" : ""}`}
                style={{
                  backgroundColor: formValidationError
                    ? "var(--text-red)"
                    : isDirty
                      ? "var(--accent-primary)"
                      : "var(--text-secondary)",
                }}
              />
              <span
                className="props-savebar-text"
                style={{
                  color: formValidationError
                    ? "var(--text-red)"
                    : isDirty
                      ? "var(--text-accent)"
                      : "var(--text-secondary)",
                }}
              >
                {formValidationError
                  ? formValidationError
                  : !isDirty
                    ? t.noPendingChanges
                    : viewMode === "raw"
                      ? t.pendingRawChanges
                      : t.pendingChanges(modifiedCount)}
              </span>
              {isOnline && (
                <span className="pill props-pill-amber">{t.restartRequired}</span>
              )}
            </div>

            <div className="props-savebar-actions">
              <button
                type="button"
                className="btn btn-neutral btn-sm"
                disabled={!isDirty || saving}
                onClick={handleDiscard}
              >
                {t.discard}
              </button>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                disabled={!canSave}
                onClick={() => void handleSave(false)}
              >
                {t.save}
              </button>
              {isOnline && (
                <button
                  type="button"
                  className="btn btn-sm props-btn-amber"
                  disabled={!canSave}
                  onClick={() => void handleSave(true)}
                >
                  {t.saveAndRestart}
                </button>
              )}
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
