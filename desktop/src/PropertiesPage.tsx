import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ToggleSwitch from "./ToggleSwitch";
import SlidingTabs from "./SlidingTabs";
import JvmArgsPanel, { type JvmArgsDraft } from "./JvmArgsPanel";
import { t } from "./i18n";
import {
  PROPERTY_CATEGORIES,
  getPropertyMeta,
  getPropertyValidationError,
  type PropertyCategoryId,
} from "./propertiesMeta";
import { getGameRuleLabel, isValidGameRuleInt } from "./gamerulesMeta";
import type {
  GameRuleEntry,
  JvmArgsData,
  PropertyEntry,
  SaveGameRulesResponse,
  SaveJvmArgsResponse,
  SavePropertiesResponse,
  ServerInfo,
  ServerPropertiesData,
  ServerState,
} from "./types";

interface PropertiesPageProps {
  serverState: ServerState;
  onInfoUpdated: (info: ServerInfo) => void;
  onRestartServer: () => Promise<void>;
  onNotify: (msg: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function entriesToMap(entries: PropertyEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) {
    out[e.key] = e.value;
  }
  return out;
}

function mapToEntries(map: Record<string, string>): PropertyEntry[] {
  return Object.keys(map)
    .sort((a, b) => a.localeCompare(b))
    .map((key) => ({ key, value: map[key] }));
}

export default function PropertiesPage({
  serverState,
  onInfoUpdated,
  onRestartServer,
  onNotify,
  onDirtyChange,
}: PropertiesPageProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMap, setSavedMap] = useState<Record<string, string>>({});
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});

  const [jvmLoading, setJvmLoading] = useState(true);
  const [jvmSaved, setJvmSaved] = useState<JvmArgsDraft>({
    xms_mb: 4096,
    xmx_mb: 4096,
    extra_args: [],
  });
  const [jvmDraft, setJvmDraft] = useState<JvmArgsDraft>({
    xms_mb: 4096,
    xmx_mb: 4096,
    extra_args: [],
  });
  const [sysRamTotalMb, setSysRamTotalMb] = useState(0);

  const [gameRulesLoading, setGameRulesLoading] = useState(true);
  const [gameRulesSaved, setGameRulesSaved] = useState<GameRuleEntry[]>([]);
  const [gameRulesDraft, setGameRulesDraft] = useState<GameRuleEntry[]>([]);
  const [gameRulesError, setGameRulesError] = useState<string | null>(null);

  const [activeCategory, setActiveCategory] =
    useState<PropertyCategoryId>("general");
  const [search, setSearch] = useState("");
  const [revealedSecrets, setRevealedSecrets] = useState<Set<string>>(
    () => new Set()
  );

  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const loadProperties = useCallback(async () => {
    setLoading(true);
    setJvmLoading(true);
    setGameRulesLoading(true);
    try {
      const [data, jvm] = await Promise.all([
        invoke<ServerPropertiesData>("get_server_properties"),
        invoke<JvmArgsData>("get_jvm_args"),
      ]);
      const map = entriesToMap(data.entries);
      setSavedMap(map);
      setDraftMap(map);

      const jvmInitial: JvmArgsDraft = {
        xms_mb: jvm.xms_mb,
        xmx_mb: jvm.xmx_mb,
        extra_args: jvm.extra_args,
      };
      setJvmSaved(jvmInitial);
      setJvmDraft(jvmInitial);
      setSysRamTotalMb(jvm.sys_ram_total_mb);

      try {
        const rules = await invoke<GameRuleEntry[]>("get_game_rules");
        setGameRulesSaved(rules);
        setGameRulesDraft(rules);
        setGameRulesError(null);
      } catch (err) {
        setGameRulesSaved([]);
        setGameRulesDraft([]);
        setGameRulesError(String(err));
      }
    } catch (err) {
      onNotifyRef.current(t.propsLoadError(String(err)));
    } finally {
      setLoading(false);
      setJvmLoading(false);
      setGameRulesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProperties();
  }, [loadProperties]);

  const modifiedKeys = useMemo(() => {
    const allKeys = new Set([
      ...Object.keys(savedMap),
      ...Object.keys(draftMap),
    ]);
    return Array.from(allKeys).filter((k) => savedMap[k] !== draftMap[k]);
  }, [savedMap, draftMap]);

  const jvmRamModified =
    jvmDraft.xms_mb !== jvmSaved.xms_mb || jvmDraft.xmx_mb !== jvmSaved.xmx_mb;
  const jvmArgsModified =
    jvmDraft.extra_args.join("\n") !== jvmSaved.extra_args.join("\n");
  const jvmModifiedCount =
    (jvmRamModified ? 1 : 0) + (jvmArgsModified ? 1 : 0);
  const jvmInvalid = jvmDraft.xms_mb < 512 || jvmDraft.xms_mb > jvmDraft.xmx_mb;

  const modifiedGameRules = useMemo(() => {
    const savedByKey = new Map(gameRulesSaved.map((r) => [r.key, r.value]));
    return gameRulesDraft.filter((r) => savedByKey.get(r.key) !== r.value);
  }, [gameRulesSaved, gameRulesDraft]);

  const gameRulesInvalid = useMemo(
    () =>
      modifiedGameRules.some(
        (r) => r.rule_type === "int" && !isValidGameRuleInt(r.value)
      ),
    [modifiedGameRules]
  );

  const totalModifiedCount =
    modifiedKeys.length + jvmModifiedCount + modifiedGameRules.length;

  const hasInvalid = useMemo(
    () =>
      jvmInvalid ||
      gameRulesInvalid ||
      modifiedKeys.some(
        (k) => getPropertyValidationError(k, draftMap[k] ?? "") !== null
      ),
    [jvmInvalid, gameRulesInvalid, modifiedKeys, draftMap]
  );

  useEffect(() => {
    onDirtyChange?.(totalModifiedCount > 0);
    return () => {
      onDirtyChange?.(false);
    };
  }, [totalModifiedCount, onDirtyChange]);

  const visibleCategories = useMemo(() => {
    const keys = Object.keys(draftMap);
    return PROPERTY_CATEGORIES.filter(
      (cat) =>
        cat.id !== "other" ||
        keys.some((k) => getPropertyMeta(k).cat === "other")
    );
  }, [draftMap]);

  const visibleKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.keys(draftMap)
      .filter((k) => {
        const meta = getPropertyMeta(k);
        if (!q && meta.cat !== activeCategory) {
          return false;
        }
        if (q) {
          return (
            k.toLowerCase().includes(q) ||
            meta.label.toLowerCase().includes(q) ||
            meta.desc.toLowerCase().includes(q) ||
            (draftMap[k] ?? "").toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.localeCompare(b));
  }, [draftMap, search, activeCategory]);

  const visibleHasModified = useMemo(
    () => visibleKeys.some((k) => draftMap[k] !== savedMap[k]),
    [visibleKeys, draftMap, savedMap]
  );

  const updateValue = (key: string, value: string) => {
    setDraftMap((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSecret = (key: string) => {
    setRevealedSecrets((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleRevertVisible = () => {
    setDraftMap((prev) => {
      const next = { ...prev };
      for (const k of visibleKeys) {
        if (Object.prototype.hasOwnProperty.call(savedMap, k)) {
          next[k] = savedMap[k];
        } else {
          delete next[k];
        }
      }
      return next;
    });
    onNotify(t.propsVisibleReverted);
  };

  const visibleGameRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return gameRulesDraft;
    return gameRulesDraft.filter(
      (r) =>
        r.key.toLowerCase().includes(q) ||
        getGameRuleLabel(r.key).toLowerCase().includes(q) ||
        r.value.toLowerCase().includes(q)
    );
  }, [gameRulesDraft, search]);

  const gameRulesSavedMap = useMemo(
    () => new Map(gameRulesSaved.map((r) => [r.key, r.value])),
    [gameRulesSaved]
  );

  const updateGameRule = (key: string, value: string) => {
    setGameRulesDraft((prev) =>
      prev.map((r) => (r.key === key ? { ...r, value } : r))
    );
  };

  const handleRevertVisibleGameRules = () => {
    const visibleSet = new Set(visibleGameRules.map((r) => r.key));
    setGameRulesDraft((prev) =>
      prev.map((r) => {
        if (!visibleSet.has(r.key)) return r;
        const orig = gameRulesSavedMap.get(r.key);
        return orig !== undefined ? { ...r, value: orig } : r;
      })
    );
    onNotify(t.propsVisibleReverted);
  };

  const handleDiscard = () => {
    setDraftMap({ ...savedMap });
    setJvmDraft({ ...jvmSaved, extra_args: [...jvmSaved.extra_args] });
    setGameRulesDraft(gameRulesSaved.map((r) => ({ ...r })));
    onNotify(t.toastChangesDiscarded);
  };

  const handleSave = async (restartAfter: boolean) => {
    if (totalModifiedCount === 0 || hasInvalid || saving) return;
    setSaving(true);
    try {
      let latestInfo: ServerInfo | null = null;
      const savedProps = modifiedKeys.length > 0;
      const savedJvm = jvmModifiedCount > 0;
      const savedRules = modifiedGameRules.length > 0;
      let rulesAppliedLive = false;

      if (savedProps) {
        const res = await invoke<SavePropertiesResponse>(
          "save_server_properties",
          {
            entries: mapToEntries(draftMap),
          }
        );
        const nextMap = entriesToMap(res.properties.entries);
        setSavedMap(nextMap);
        setDraftMap(nextMap);
        latestInfo = res.info;
      }

      if (savedJvm) {
        const res = await invoke<SaveJvmArgsResponse>("save_jvm_args", {
          xmsMb: jvmDraft.xms_mb,
          xmxMb: jvmDraft.xmx_mb,
          extraArgs: jvmDraft.extra_args,
        });
        const nextJvm: JvmArgsDraft = {
          xms_mb: res.jvm.xms_mb,
          xmx_mb: res.jvm.xmx_mb,
          extra_args: res.jvm.extra_args,
        };
        setJvmSaved(nextJvm);
        setJvmDraft(nextJvm);
        setSysRamTotalMb(res.jvm.sys_ram_total_mb);
        latestInfo = res.info;
      }

      if (savedRules) {
        const res = await invoke<SaveGameRulesResponse>("save_game_rules", {
          entries: modifiedGameRules,
        });
        rulesAppliedLive = res.applied_live;
        if (res.applied_live) {
          const updatedMap = new Map(res.rules.map((r) => [r.key, r.value]));
          const nextSaved = gameRulesSaved.map((r) => {
            const v = updatedMap.get(r.key);
            return v !== undefined ? { ...r, value: v } : r;
          });
          setGameRulesSaved(nextSaved);
          setGameRulesDraft(nextSaved.map((r) => ({ ...r })));
        } else {
          setGameRulesSaved(res.rules);
          setGameRulesDraft(res.rules.map((r) => ({ ...r })));
        }
      }

      if (latestInfo) {
        onInfoUpdated(latestInfo);
      }

      if (restartAfter) {
        onNotify(
          savedJvm && !savedProps && !savedRules
            ? t.jvmSavedRestarting
            : t.propsSavedRestarting
        );
        await onRestartServer();
      } else if (savedRules && !savedProps && !savedJvm) {
        onNotify(rulesAppliedLive ? t.gameRulesAppliedLive : t.gameRulesSaved);
      } else {
        onNotify(savedJvm && !savedProps ? t.jvmSaved : t.propsSaved);
      }
    } catch (err) {
      onNotify(t.propsSaveError(String(err)));
    } finally {
      setSaving(false);
    }
  };

  const isGameRulesTab = activeCategory === "gamerules";
  const isJvmTab = activeCategory === "jvm" && !search.trim();
  const activeCategoryLabel =
    PROPERTY_CATEGORIES.find((c) => c.id === activeCategory)?.label ??
    t.propsOtherCategory;
  const headerTitle = isGameRulesTab
    ? search.trim()
      ? t.propsSearchTitle(search.trim())
      : t.gameRulesSectionTitle
    : isJvmTab
      ? t.jvmSectionTitle
      : search.trim()
        ? t.propsSearchTitle(search.trim())
        : activeCategoryLabel;

  const isOnline = serverState === "online";
  const requiresRestart = modifiedKeys.length > 0 || jvmModifiedCount > 0;
  const canSave = totalModifiedCount > 0 && !hasInvalid && !saving;

  const visibleRulesHaveModified = useMemo(
    () =>
      visibleGameRules.some((r) => gameRulesSavedMap.get(r.key) !== r.value),
    [visibleGameRules, gameRulesSavedMap]
  );

  return (
    <div className="poly-view">
      {/* Compact category strip */}
      <nav className="poly-subbar props-categories" aria-label="Categorías">
        <SlidingTabs
          activeKey={isGameRulesTab || !search.trim() ? activeCategory : null}
          className="seg-track-inline"
        >
          {visibleCategories.map((cat) => {
            const hasMod =
              cat.id === "jvm"
                ? jvmModifiedCount > 0
                : cat.id === "gamerules"
                  ? modifiedGameRules.length > 0
                  : Object.keys(draftMap).some(
                      (k) =>
                        getPropertyMeta(k).cat === cat.id &&
                        draftMap[k] !== savedMap[k]
                    );
            const isActive =
              activeCategory === cat.id && (isGameRulesTab || !search.trim());
            return (
              <button
                key={cat.id}
                type="button"
                data-tab-key={cat.id}
                className={`seg-btn props-cat-btn ${isActive ? "active" : ""}`}
                onClick={() => {
                  setActiveCategory(cat.id);
                  setSearch("");
                }}
              >
                {hasMod && (
                  <span
                    className="status-dot"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  />
                )}
                <span className="props-cat-label">{cat.label}</span>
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
          placeholder={t.propsFilterPlaceholder}
        />
      </div>

      {/* Main editor surface */}
      <div className="props-panel">
          <div className="poly-section-bar">
            <span className="label-xs">{headerTitle}</span>
            {!isJvmTab &&
              (isGameRulesTab ? visibleRulesHaveModified : visibleHasModified) && (
                <button
                  type="button"
                  className="filter-btn"
                  style={{ color: "var(--text-amber)" }}
                  onClick={
                    isGameRulesTab
                      ? handleRevertVisibleGameRules
                      : handleRevertVisible
                  }
                >
                  {t.revertVisible}
                </button>
              )}
          </div>

          <div className="props-list">
            {isGameRulesTab ? (
              gameRulesLoading ? (
                <div className="list-empty">{t.propsLoading}</div>
              ) : gameRulesError ? (
                <div className="list-empty">
                  {t.gameRulesLoadError(gameRulesError)}
                </div>
              ) : visibleGameRules.length === 0 ? (
                <div className="list-empty">{t.gameRulesEmpty}</div>
              ) : (
                visibleGameRules.map((rule) => {
                  const orig = gameRulesSavedMap.get(rule.key) ?? rule.value;
                  const isMod = rule.value !== orig;
                  const invalidInt =
                    rule.rule_type === "int" && !isValidGameRuleInt(rule.value);
                  return (
                    <div
                      key={rule.key}
                      className={`prop-row ${isMod ? "is-modified" : ""}`}
                    >
                      <div className="prop-info">
                        <div className="prop-title-line">
                          <span className="prop-label">
                            {getGameRuleLabel(rule.key)}
                          </span>
                          <span className="prop-key">{rule.key}</span>
                        </div>
                        {invalidInt && (
                          <div className="prop-err">{t.modCfgInvalidNumber}</div>
                        )}
                      </div>

                      <div className="prop-control">
                        {rule.rule_type === "bool" ? (
                          <>
                            <span
                              className="prop-bool-label"
                              style={{
                                color:
                                  rule.value === "true"
                                    ? "var(--text-accent)"
                                    : "var(--text-secondary)",
                              }}
                            >
                              {rule.value === "true" ? t.boolYes : t.boolNo}
                            </span>
                            <ToggleSwitch
                              checked={rule.value === "true"}
                              onToggle={() =>
                                updateGameRule(
                                  rule.key,
                                  rule.value === "true" ? "false" : "true"
                                )
                              }
                            />
                          </>
                        ) : (
                          <input
                            type="text"
                            inputMode="numeric"
                            className={`prop-input prop-input-num ${invalidInt ? "invalid" : ""}`}
                            value={rule.value}
                            onChange={(e) =>
                              updateGameRule(rule.key, e.target.value)
                            }
                          />
                        )}

                        <button
                          type="button"
                          className="btn btn-neutral btn-sm prop-reset-btn"
                          title={t.revertTo(orig)}
                          style={{ visibility: isMod ? "visible" : "hidden" }}
                          onClick={() => updateGameRule(rule.key, orig)}
                        >
                          ↺
                        </button>
                      </div>
                    </div>
                  );
                })
              )
            ) : isJvmTab ? (
              <JvmArgsPanel
                loading={jvmLoading}
                saved={jvmSaved}
                draft={jvmDraft}
                sysRamTotalMb={sysRamTotalMb}
                onChange={setJvmDraft}
              />
            ) : loading ? (
              <div className="list-empty">{t.propsLoading}</div>
            ) : visibleKeys.length === 0 ? (
              <div className="list-empty">{t.noMatchingKeys}</div>
            ) : (
              visibleKeys.map((key) => {
                const meta = getPropertyMeta(key);
                const val = draftMap[key] ?? "";
                const orig = savedMap[key] ?? "";
                const isMod = val !== orig;
                const showWarn =
                  meta.warnWhen !== undefined && val === meta.warnWhen;
                const validationErr = getPropertyValidationError(key, val);

                return (
                  <div
                    key={key}
                    className={`prop-row ${isMod ? "is-modified" : ""}`}
                  >
                    <div className="prop-info">
                      <div className="prop-title-line">
                        <span className="prop-label">{meta.label}</span>
                        <span className="prop-key">{key}</span>
                      </div>
                      <p className="prop-desc">{meta.desc}</p>
                      {showWarn && meta.warnText && (
                        <div className="prop-warn">⚠ {meta.warnText}</div>
                      )}
                      {validationErr && (
                        <div className="prop-err">{validationErr}</div>
                      )}
                    </div>

                    <div className="prop-control">
                      {meta.type === "bool" && (
                        <>
                          <span
                            className="prop-bool-label"
                            style={{
                              color:
                                val === "true"
                                  ? "var(--text-accent)"
                                  : "var(--text-secondary)",
                            }}
                          >
                            {val === "true" ? t.boolYes : t.boolNo}
                          </span>
                          <ToggleSwitch
                            checked={val === "true"}
                            onToggle={() =>
                              updateValue(
                                key,
                                val === "true" ? "false" : "true"
                              )
                            }
                          />
                        </>
                      )}

                      {meta.type === "select" && (
                        <select
                          className="prop-select"
                          value={val}
                          onChange={(e) => updateValue(key, e.target.value)}
                        >
                          {(meta.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt.replace(/\\:/g, ":")}
                            </option>
                          ))}
                          {!(meta.options ?? []).includes(val) && (
                            <option value={val}>{val}</option>
                          )}
                        </select>
                      )}

                      {meta.type === "range" && (
                        <>
                          <input
                            type="range"
                            className="prop-range"
                            min={meta.min ?? 0}
                            max={meta.max ?? 100}
                            value={
                              Number.isFinite(Number(val))
                                ? Math.min(
                                    Math.max(Number(val), meta.min ?? 0),
                                    meta.max ?? 100
                                  )
                                : (meta.min ?? 0)
                            }
                            onChange={(e) => updateValue(key, e.target.value)}
                          />
                          <input
                            type="number"
                            className="prop-input prop-input-num-sm"
                            min={meta.min}
                            max={meta.max}
                            value={val}
                            onChange={(e) => updateValue(key, e.target.value)}
                          />
                        </>
                      )}

                      {(meta.type === "number" || meta.type === "port") && (
                        <input
                          type="text"
                          inputMode="numeric"
                          className={`prop-input prop-input-num ${validationErr ? "invalid" : ""}`}
                          value={val}
                          onChange={(e) => updateValue(key, e.target.value)}
                        />
                      )}

                      {meta.type === "secret" && (
                        <>
                          <input
                            type={revealedSecrets.has(key) ? "text" : "password"}
                            className="prop-input prop-input-secret"
                            placeholder="(vacío)"
                            value={val}
                            onChange={(e) => updateValue(key, e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-neutral btn-sm"
                            onClick={() => toggleSecret(key)}
                          >
                            {revealedSecrets.has(key) ? "Ocultar" : "Ver"}
                          </button>
                        </>
                      )}

                      {meta.type === "text" && (
                        <input
                          type="text"
                          className="prop-input prop-input-text"
                          placeholder="(vacío)"
                          value={val}
                          onChange={(e) => updateValue(key, e.target.value)}
                        />
                      )}

                      <button
                        type="button"
                        className="btn btn-neutral btn-sm prop-reset-btn"
                        title={t.revertTo(orig)}
                        style={{ visibility: isMod ? "visible" : "hidden" }}
                        onClick={() => updateValue(key, orig)}
                      >
                        ↺
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
      </div>

      {/* Save bar */}
      <footer className="poly-savebar props-savebar">
        <div className="props-savebar-status">
          <span
            className={`status-dot ${totalModifiedCount > 0 || hasInvalid ? "pulse" : ""}`}
            style={{
              backgroundColor: hasInvalid
                ? "var(--text-red)"
                : totalModifiedCount > 0
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
            }}
          />
          <span
            className="props-savebar-text"
            style={{
              color: hasInvalid
                ? "var(--text-red)"
                : totalModifiedCount > 0
                  ? "var(--text-accent)"
                  : "var(--text-secondary)",
            }}
          >
            {hasInvalid
              ? jvmInvalid
                ? t.jvmInvalidError
                : gameRulesInvalid
                  ? t.gameRulesInvalidError
                  : t.propsInvalidError
              : totalModifiedCount === 0
                ? t.noPendingChanges
                : t.pendingChanges(totalModifiedCount)}
          </span>
          {isOnline && requiresRestart && (
            <span className="pill props-pill-amber">{t.restartRequired}</span>
          )}
        </div>

        <div className="props-savebar-actions">
          <button
            type="button"
            className="btn btn-neutral btn-sm"
            disabled={totalModifiedCount === 0 || saving}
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
          {isOnline && requiresRestart && (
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
    </div>
  );
}
