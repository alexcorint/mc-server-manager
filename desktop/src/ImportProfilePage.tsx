import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, FolderOpen, RefreshCw } from "lucide-react";
import type {
  LocalProfileInfo,
  ProfileComparison,
  ProfileImportResult,
  ServerState,
} from "./types";

type DiffFilter = "all" | "new" | "update" | "same" | "server-only";

interface ImportProfilePageProps {
  serverState: ServerState;
  onImported: (result: ProfileImportResult) => void;
  onRestartServer: () => Promise<void>;
  onNotify: (msg: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBack?: () => void;
  compact?: boolean;
}

const MODRINTH_SVG = (
  <svg
    className="import-launcher-logo is-modrinth"
    viewBox="0 0 24 24"
    width="13"
    height="13"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M12.252.004a11.78 11.768 0 0 0-8.92 3.73 11 10.999 0 0 0-2.17 3.11 11.37 11.359 0 0 0-1.16 5.169c0 1.42.17 2.5.6 3.77.24.759.77 1.899 1.17 2.529a12.3 12.298 0 0 0 8.85 5.639c.44.05 2.54.07 2.76.02.2-.04.22.1-.26-1.7l-.36-1.37-1.01-.06a8.5 8.489 0 0 1-5.18-1.8 5.34 5.34 0 0 1-1.3-1.26c0-.05.34-.28.74-.5a37.572 37.545 0 0 1 2.88-1.629c.03 0 .5.45 1.06.98l1 .97 2.07-.43 2.06-.43 1.47-1.47c.8-.8 1.48-1.5 1.48-1.52 0-.09-.42-1.63-.46-1.7-.04-.06-.2-.03-1.02.18-.53.13-1.2.3-1.45.4l-.48.15-.53.53-.53.53-.93.1-.93.07-.52-.5a2.7 2.7 0 0 1-.96-1.7l-.13-.6.43-.57c.68-.9.68-.9 1.46-1.1.4-.1.65-.2.83-.33.13-.099.65-.579 1.14-1.069l.9-.9-.7-.7-.7-.7-1.95.54c-1.07.3-1.96.53-1.97.53-.03 0-2.23 2.48-2.63 2.97l-.29.35.28 1.03c.16.56.3 1.16.31 1.34l.03.3-.34.23c-.37.23-2.22 1.3-2.84 1.63-.36.2-.37.2-.44.1-.08-.1-.23-.6-.32-1.03-.18-.86-.17-2.75.02-3.73a8.84 8.839 0 0 1 7.9-6.93c.43-.03.77-.08.78-.1.06-.17.5-2.999.47-3.039-.01-.02-.1-.02-.2-.03Zm3.68.67c-.2 0-.3.1-.37.38-.06.23-.46 2.42-.46 2.52 0 .04.1.11.22.16a8.51 8.499 0 0 1 2.99 2 8.38 8.379 0 0 1 2.16 3.449 6.9 6.9 0 0 1 .4 2.8c0 1.07 0 1.27-.1 1.73a9.37 9.369 0 0 1-1.76 3.769c-.32.4-.98 1.06-1.37 1.38-.38.32-1.54 1.1-1.7 1.14-.1.03-.1.06-.07.26.03.18.64 2.56.7 2.78l.06.06a12.07 12.058 0 0 0 7.27-9.4c.13-.77.13-2.58 0-3.4a11.96 11.948 0 0 0-5.73-8.578c-.7-.42-2.05-1.06-2.25-1.06Z" />
  </svg>
);

const CURSEFORGE_SVG = (
  <svg
    className="import-launcher-logo is-curseforge"
    viewBox="0 0 24 24"
    width="13"
    height="13"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M18.326 9.2145S23.2261 8.4418 24 6.1882h-7.5066V4.4H0l2.0318 2.3576V9.173s5.1267-.2665 7.1098 1.2372c2.7146 2.516-3.053 5.917-3.053 5.917L5.0995 19.6c1.5465-1.4726 4.494-3.3775 9.8983-3.2857-2.0565.65-4.1245 1.6651-5.7344 3.2857h10.9248l-1.0288-3.2726s-7.918-4.6688-.8336-7.1127z" />
  </svg>
);

export default function ImportProfilePage({
  serverState,
  onImported,
  onRestartServer,
  onNotify,
  onDirtyChange,
  onBack,
  compact = false,
}: ImportProfilePageProps) {
  const [discovering, setDiscovering] = useState(true);
  const [profiles, setProfiles] = useState<LocalProfileInfo[]>([]);
  const [selectedModsDir, setSelectedModsDir] = useState<string>("");
  const [customPath, setCustomPath] = useState<string>("");

  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<ProfileComparison | null>(null);
  const [importing, setImporting] = useState(false);

  const [selectedCopy, setSelectedCopy] = useState<Set<string>>(() => new Set());
  const [selectedDisable, setSelectedDisable] = useState<Set<string>>(
    () => new Set()
  );
  const [filter, setFilter] = useState<DiffFilter>("all");
  const [search, setSearch] = useState("");

  const onNotifyRef = useRef(onNotify);
  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const loadProfiles = useCallback(async () => {
    setDiscovering(true);
    try {
      const list = await invoke<LocalProfileInfo[]>("discover_local_profiles");
      setProfiles(list);
      if (list.length > 0 && !selectedModsDir) {
        setSelectedModsDir(list[0].mods_dir);
      }
    } catch (err) {
      onNotifyRef.current(`Error buscando perfiles: ${String(err)}`);
    } finally {
      setDiscovering(false);
    }
  }, [selectedModsDir]);

  useEffect(() => {
    void loadProfiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runCompare = useCallback(async (modsDir: string) => {
    if (!modsDir.trim()) return;
    setComparing(true);
    setComparison(null);
    setSelectedCopy(new Set());
    setSelectedDisable(new Set());
    setFilter("all");
    try {
      const res = await invoke<ProfileComparison>("compare_profile", {
        modsDir: modsDir.trim(),
      });
      setComparison(res);
      setCustomPath(res.mods_dir);

      const defaultCopy = new Set<string>();
      for (const item of res.items) {
        if (
          (item.status === "new" || item.status === "update") &&
          !item.client_only
        ) {
          defaultCopy.add(item.file_name);
        }
      }
      setSelectedCopy(defaultCopy);
    } catch (err) {
      onNotifyRef.current(`Error comparando perfil: ${String(err)}`);
    } finally {
      setComparing(false);
    }
  }, []);

  useEffect(() => {
    if (selectedModsDir) {
      void runCompare(selectedModsDir);
    }
  }, [selectedModsDir, runCompare]);

  const counts = useMemo(() => {
    const items = comparison?.items ?? [];
    const serverOnly = comparison?.server_only ?? [];
    return {
      total: items.length,
      newCount: items.filter((i) => i.status === "new").length,
      updateCount: items.filter((i) => i.status === "update").length,
      sameCount: items.filter((i) => i.status === "same").length,
      serverOnlyCount: serverOnly.length,
    };
  }, [comparison]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (comparison?.items ?? []).filter((item) => {
      if (filter === "new" && item.status !== "new") return false;
      if (filter === "update" && item.status !== "update") return false;
      if (filter === "same" && item.status !== "same") return false;
      if (filter === "server-only") return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.file_name.toLowerCase().includes(q) ||
        item.version.toLowerCase().includes(q)
      );
    });
  }, [comparison, filter, search]);

  const filteredServerOnly = useMemo(() => {
    if (filter !== "all" && filter !== "server-only") return [];
    const q = search.trim().toLowerCase();
    return (comparison?.server_only ?? []).filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.file_name.toLowerCase().includes(q)
      );
    });
  }, [comparison, filter, search]);

  const supersededDisableFiles = useMemo(() => {
    const list: string[] = [];
    for (const item of comparison?.items ?? []) {
      if (
        item.status === "update" &&
        selectedCopy.has(item.file_name) &&
        item.server_file_name &&
        item.server_file_name.toLowerCase().endsWith(".jar") &&
        item.server_file_name !== item.file_name
      ) {
        list.push(item.server_file_name);
      }
    }
    return list;
  }, [comparison, selectedCopy]);

  const totalDisableCount = useMemo(() => {
    const all = new Set([...selectedDisable, ...supersededDisableFiles]);
    return all.size;
  }, [selectedDisable, supersededDisableFiles]);

  const isDirty = selectedCopy.size > 0 || selectedDisable.size > 0;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const toggleCopy = (fileName: string) => {
    setSelectedCopy((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const toggleDisable = (fileName: string) => {
    setSelectedDisable((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const handleImport = async (restartAfter: boolean) => {
    if (!comparison || !isDirty || importing) return;
    setImporting(true);
    try {
      const disableFiles = Array.from(
        new Set([...selectedDisable, ...supersededDisableFiles])
      );
      const res = await invoke<ProfileImportResult>("import_profile_mods", {
        modsDir: comparison.mods_dir,
        copyFiles: Array.from(selectedCopy),
        disableServerFiles: disableFiles,
      });
      onImported(res);
      if (restartAfter) {
        onNotify(
          `Importados ${res.copied} mods (${res.disabled} desactivados). Reiniciando...`
        );
        await onRestartServer();
      } else {
        onNotify(
          `Importados ${res.copied} mods · ${res.disabled} desactivados`
        );
      }
      void runCompare(comparison.mods_dir);
    } catch (err) {
      onNotify(`Error al importar: ${String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  const isOnline = serverState === "online";
  const canImport = Boolean(comparison) && isDirty && !importing;

  if (compact) {
    return (
      <div className="import-compact-shell">
        <div className="import-compact-controls">
          <div className="import-compact-profiles" aria-label="Perfiles locales">
            {discovering ? (
              <span className="import-empty-pill">Buscando perfiles...</span>
            ) : profiles.length === 0 ? (
              <span className="import-empty-pill">Sin perfiles locales</span>
            ) : (
              profiles.map((p) => {
                const isActive = p.mods_dir === selectedModsDir;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`props-cat-btn import-compact-tab ${isActive ? "active" : ""}`}
                    onClick={() => setSelectedModsDir(p.mods_dir)}
                    title={p.mods_dir}
                  >
                    <span
                      className="import-launcher-badge"
                      title={
                        p.launcher === "modrinth"
                          ? "Modrinth App"
                          : "CurseForge App"
                      }
                    >
                      {p.launcher === "modrinth" ? MODRINTH_SVG : CURSEFORGE_SVG}
                    </span>
                    <span className="props-cat-label">{p.name}</span>
                    <span className="import-count-tag">{p.mod_count}</span>
                  </button>
                );
              })
            )}
            <button
              type="button"
              className="props-cat-btn import-compact-tab"
              title="Refrescar perfiles detectados"
              onClick={() => void loadProfiles()}
            >
              <RefreshCw size={11} className={discovering ? "is-spinning" : undefined} />
            </button>
          </div>

          <div className="import-path-row">
            <input
              className="mods-search import-path-input"
              type="text"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder="Ruta de instancia o mods/..."
              title={customPath}
            />
            <button
              type="button"
              className="btn btn-neutral btn-sm"
              title="Analizar carpeta"
              disabled={!customPath.trim() || comparing}
              onClick={() => {
                setSelectedModsDir(customPath.trim());
                void runCompare(customPath.trim());
              }}
            >
              <FolderOpen size={12} />
            </button>
          </div>

          {comparison && (
            <>
              <input
                className="mods-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar diff..."
              />
              <div className="import-compact-filters poly-filters-in">
                <button
                  type="button"
                  className={`filter-btn ${filter === "all" ? "active" : ""}`}
                  onClick={() => setFilter("all")}
                >
                  Todos ({counts.total})
                </button>
                <button
                  type="button"
                  className={`filter-btn ${filter === "new" ? "active" : ""}`}
                  onClick={() => setFilter("new")}
                >
                  +{counts.newCount}
                </button>
                <button
                  type="button"
                  className={`filter-btn ${filter === "update" ? "active" : ""}`}
                  onClick={() => setFilter("update")}
                >
                  ~{counts.updateCount}
                </button>
                <button
                  type="button"
                  className={`filter-btn ${filter === "server-only" ? "active" : ""}`}
                  onClick={() => setFilter("server-only")}
                >
                  Srv ({counts.serverOnlyCount})
                </button>
                <button
                  type="button"
                  className={`filter-btn ${filter === "same" ? "active" : ""}`}
                  onClick={() => setFilter("same")}
                >
                  ={counts.sameCount}
                </button>
              </div>
            </>
          )}
        </div>

        <ul
          key={`${comparison?.mods_dir ?? "none"}-${filter}`}
          className="scroll-list mods-list-in"
        >
          {comparing ? (
            <li className="list-empty">Comparando por SHA-1...</li>
          ) : !comparison ? (
            <li className="list-empty">
              Elige un perfil o pega una ruta <code>mods/</code>.
            </li>
          ) : filteredItems.length === 0 && filteredServerOnly.length === 0 ? (
            <li className="list-empty">Sin resultados</li>
          ) : (
            <>
              {filteredItems.map((item) => {
                const checked = selectedCopy.has(item.file_name);
                const statusShort =
                  item.status === "new"
                    ? "Nuevo"
                    : item.status === "update"
                      ? `v${item.server_version ?? "?"}→`
                      : "Igual";
                return (
                  <li
                    key={item.file_name}
                    className={`list-row mod-row import-compact-row ${checked ? "is-checked" : ""}`}
                    title={[
                      item.file_name,
                      item.client_only ? "Solo cliente (server_side: unsupported)" : null,
                      item.status === "update"
                        ? `Reemplaza ${item.server_file_name ?? ""}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join("\n")}
                  >
                    <label className="import-compact-label">
                      <input
                        type="checkbox"
                        className="import-checkbox"
                        checked={checked}
                        disabled={item.status === "same"}
                        onChange={() => toggleCopy(item.file_name)}
                      />
                      {item.icon_url ? (
                        <img src={item.icon_url} alt="" className="mod-icon" />
                      ) : (
                        <span className="mod-icon-fallback">
                          {item.name.charAt(0).toUpperCase() || "?"}
                        </span>
                      )}
                      <div className="mod-meta">
                        <span className="mod-name">{item.name}</span>
                        <span className="mod-sub">
                          {item.version && (
                            <span className="mod-ver">v{item.version}</span>
                          )}
                          <span
                            className={`mod-source ${
                              item.client_only
                                ? "is-disabled"
                                : item.status === "new"
                                  ? "is-modrinth"
                                  : ""
                            }`}
                          >
                            {item.client_only ? "Cliente" : statusShort}
                          </span>
                        </span>
                      </div>
                    </label>
                  </li>
                );
              })}

              {filteredServerOnly.length > 0 && (
                <>
                  <li className="import-compact-divider">
                    <span className="label-xs">Solo en servidor</span>
                  </li>
                  {filteredServerOnly.map((item) => {
                    const isDisabledFile = !item.enabled;
                    const checked = selectedDisable.has(item.file_name);
                    return (
                      <li
                        key={item.file_name}
                        className={`list-row mod-row import-compact-row ${checked ? "is-checked" : ""} ${isDisabledFile ? "mod-row-disabled" : ""}`}
                        title={`${item.file_name}\nMarcar para desactivar como .jar.disabled`}
                      >
                        <label className="import-compact-label">
                          <input
                            type="checkbox"
                            className="import-checkbox"
                            checked={checked}
                            disabled={isDisabledFile}
                            onChange={() => toggleDisable(item.file_name)}
                          />
                          {item.icon_url ? (
                            <img src={item.icon_url} alt="" className="mod-icon" />
                          ) : (
                            <span className="mod-icon-fallback">
                              {item.name.charAt(0).toUpperCase() || "?"}
                            </span>
                          )}
                          <div className="mod-meta">
                            <span className="mod-name">{item.name}</span>
                            <span className="mod-sub">
                              {item.version && (
                                <span className="mod-ver">v{item.version}</span>
                              )}
                              <span
                                className={`mod-source ${isDisabledFile ? "is-disabled" : ""}`}
                              >
                                {isDisabledFile ? "OFF" : "Mantener"}
                              </span>
                            </span>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </>
              )}
            </>
          )}
        </ul>

        <div className="mods-footer">
          <div
            key={isDirty ? "dirty" : "clean"}
            className="import-compact-summary mods-pop-in"
          >
            <span
              className={`status-dot ${isDirty ? "pulse" : ""}`}
              style={{
                backgroundColor: isDirty
                  ? "var(--accent-primary)"
                  : "var(--text-secondary)",
              }}
            />
            <span>
              {!isDirty
                ? "Sin cambios marcados"
                : `${selectedCopy.size} copiar · ${totalDisableCount} desact.`}
            </span>
          </div>
          <div className="import-compact-actions">
            {onBack && (
              <button
                type="button"
                className="btn btn-neutral btn-sm"
                title="Volver a la lista de mods"
                aria-label="Volver a la lista de mods"
                onClick={onBack}
              >
                <ArrowLeft size={12} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-neutral btn-sm"
              disabled={!isDirty || importing}
              onClick={() => {
                setSelectedCopy(new Set());
                setSelectedDisable(new Set());
              }}
            >
              Limpiar
            </button>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              style={{ flex: 1 }}
              disabled={!canImport}
              onClick={() => void handleImport(false)}
            >
              {importing ? "Importando..." : "Importar"}
            </button>
            {isOnline && (
              <button
                type="button"
                className="btn btn-sm props-btn-amber"
                title="Importar y reiniciar servidor"
                disabled={!canImport}
                onClick={() => void handleImport(true)}
              >
                ↻
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="props-page">
      <nav className="card props-categories modcfg-filetabs" aria-label="Perfiles locales">
        {discovering ? (
          <span className="import-empty-pill">Buscando perfiles locales...</span>
        ) : profiles.length === 0 ? (
          <span className="import-empty-pill">
            No se detectaron perfiles automáticos de Modrinth o CurseForge
          </span>
        ) : (
          profiles.map((p) => {
            const isActive = p.mods_dir === selectedModsDir;
            return (
              <button
                key={p.id}
                type="button"
                className={`props-cat-btn ${isActive ? "active" : ""}`}
                onClick={() => setSelectedModsDir(p.mods_dir)}
                title={p.mods_dir}
              >
                <span
                  className="import-launcher-badge"
                  title={p.launcher === "modrinth" ? "Modrinth App" : "CurseForge App"}
                >
                  {p.launcher === "modrinth" ? MODRINTH_SVG : CURSEFORGE_SVG}
                </span>
                <span className="props-cat-label">{p.name}</span>
                <span className="import-count-tag">{p.mod_count}</span>
              </button>
            );
          })
        )}
        <button
          type="button"
          className="props-cat-btn"
          title="Refrescar perfiles detectados"
          onClick={() => void loadProfiles()}
        >
          <RefreshCw size={12} />
        </button>
      </nav>
    </div>
  );
}
