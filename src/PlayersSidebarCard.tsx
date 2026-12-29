import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Ban,
  Check,
  ChevronDown,
  Compass,
  Eye,
  Heart,
  ListChecks,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  UserX,
  X,
} from "lucide-react";
import { t } from "./i18n";
import type { PlayerManagementData, ServerState } from "./types";

type SidebarTab = "online" | "banned";

interface KickFlowState {
  player: string;
  step: "reason" | "ask-ban";
  reason: string;
}

interface PinnedEntry {
  tab: SidebarTab;
  name: string;
  sub?: string;
  isBannedEntry?: boolean;
  index: number;
}

interface PlayersSidebarCardProps {
  serverState: ServerState;
  onlinePlayers: string[];
  gamemodes: Record<string, string>;
  maxPlayers: number;
  onNotify: (msg: string) => void;
}

export default function PlayersSidebarCard({
  serverState,
  onlinePlayers,
  gamemodes,
  maxPlayers,
  onNotify,
}: PlayersSidebarCardProps) {
  const [data, setData] = useState<PlayerManagementData>({
    online: onlinePlayers,
    ops: [],
    whitelist: [],
    banned: [],
    known: [],
    whitelist_enabled: false,
  });
  const [tab, setTab] = useState<SidebarTab>("online");
  const [expandedPlayer, setExpandedPlayer] = useState<string | null>(null);
  const [pinnedEntry, setPinnedEntry] = useState<PinnedEntry | null>(null);
  const [kickFlow, setKickFlow] = useState<KickFlowState | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const isOnline = serverState === "online";

  const loadData = useCallback(async () => {
    try {
      const res = await invoke<PlayerManagementData>("get_players_data");
      setData(res);
    } catch (err) {
      onNotify(t.playersToastLoadError(String(err)));
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData, serverState, onlinePlayers.length]);

  const opSet = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of data.ops) map.set(o.name.toLowerCase(), o.level);
    return map;
  }, [data.ops]);

  const wlSet = useMemo(
    () => new Set(data.whitelist.map((w) => w.name.toLowerCase())),
    [data.whitelist]
  );

  const bannedSet = useMemo(
    () => new Set(data.banned.map((b) => b.name.toLowerCase())),
    [data.banned]
  );

  const onlineSet = useMemo(
    () => new Set(onlinePlayers.map((p) => p.toLowerCase())),
    [onlinePlayers]
  );

  const runAction = useCallback(
    async (
      action: string,
      player: string,
      label: string,
      extra?: {
        reason?: string;
        gamemode?: string;
        message?: string;
        target?: string;
      }
    ) => {
      setBusy(true);
      try {
        const updated = await invoke<PlayerManagementData>("player_action", {
          action,
          player,
          reason: extra?.reason,
          gamemode: extra?.gamemode,
          message: extra?.message,
          target: extra?.target,
        });
        setData(updated);
        onNotify(player ? t.playersToastDone(label, player) : label);
        setKickFlow(null);
      } catch (err) {
        onNotify(t.toastErrorPrefix(String(err)));
      } finally {
        setBusy(false);
      }
    },
    [onNotify]
  );

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (tab === "banned") {
      void runAction("ban", name, t.playersActionBan).then(() => setNewName(""));
    }
  };

  const handleKickReasonSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!kickFlow) return;
    setKickFlow({ ...kickFlow, step: "ask-ban" });
  };

  const toggleExpand = (
    item: { name: string; sub?: string; isBannedEntry?: boolean },
    index: number
  ) => {
    if (expandedPlayer === item.name) {
      setExpandedPlayer(null);
      setPinnedEntry(null);
      setKickFlow(null);
    } else {
      setExpandedPlayer(item.name);
      setPinnedEntry({
        tab,
        name: item.name,
        sub: item.sub,
        isBannedEntry: item.isBannedEntry,
        index,
      });
      setKickFlow(null);
    }
  };

  const listItems: Array<{ name: string; sub?: string; isBannedEntry?: boolean }> =
    useMemo(() => {
      let items: Array<{ name: string; sub?: string; isBannedEntry?: boolean }>;
      if (tab === "online") {
        items = onlinePlayers.map((name) => ({ name }));
      } else {
        items = data.banned.map((b) => ({
          name: b.name,
          sub: b.reason || b.source || undefined,
          isBannedEntry: true,
        }));
      }

      if (
        pinnedEntry &&
        pinnedEntry.tab === tab &&
        expandedPlayer === pinnedEntry.name &&
        !items.some(
          (i) => i.name.toLowerCase() === pinnedEntry.name.toLowerCase()
        )
      ) {
        const next = [...items];
        const insertAt = Math.min(Math.max(pinnedEntry.index, 0), next.length);
        next.splice(insertAt, 0, {
          name: pinnedEntry.name,
          sub: pinnedEntry.sub,
          isBannedEntry: pinnedEntry.isBannedEntry,
        });
        return next;
      }

      return items;
    }, [
      tab,
      onlinePlayers,
      data.banned,
      pinnedEntry,
      expandedPlayer,
    ]);

  const renderKickFlow = (name: string) => {
    if (!kickFlow || kickFlow.player !== name) return null;

    if (kickFlow.step === "reason") {
      return (
        <form className="pl-inline-form" onSubmit={handleKickReasonSubmit}>
          <input
            type="text"
            className="pl-input"
            value={kickFlow.reason}
            onChange={(e) =>
              setKickFlow({ ...kickFlow, reason: e.target.value })
            }
            placeholder={t.playersReasonPlaceholder}
            autoFocus
          />
          <div className="pl-inline-btns">
            <button
              type="submit"
              className="btn btn-danger btn-sm"
              disabled={busy}
            >
              <Check size={11} />
            </button>
            <button
              type="button"
              className="btn btn-neutral btn-sm"
              onClick={() => setKickFlow(null)}
            >
              <X size={11} />
            </button>
          </div>
        </form>
      );
    }

    return (
      <div className="pl-ban-confirm">
        <span className="pl-ban-confirm-text">{t.playersKickAskBan}</span>
        <div className="pl-inline-btns">
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busy}
            onClick={() =>
              void runAction("ban", name, t.playersActionBan, {
                reason: kickFlow.reason,
              })
            }
          >
            {t.playersKickConfirmBan}
          </button>
          <button
            type="button"
            className="btn btn-neutral btn-sm"
            disabled={busy}
            onClick={() =>
              void runAction("kick", name, t.playersActionKick, {
                reason: kickFlow.reason,
              })
            }
          >
            {t.playersKickOnly}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section className="card players-card">
      <div className="card-header">
        <span className="label-xs">{t.players}</span>
        <div className="pl-header-right">
          <span className={`pill ${onlinePlayers.length > 0 ? "pill-accent" : ""}`}>
            {onlinePlayers.length} / {maxPlayers}
          </span>
        </div>
      </div>

      {/* Compact icon sub-tabs inside the players card */}
      <div className="pl-tabs" role="tablist" aria-label={t.players}>
        <button
          type="button"
          className={`pl-tab ${tab === "online" ? "active" : ""}`}
          title={t.playersSubTabOnline}
          aria-label={t.playersSubTabOnline}
          onClick={() => {
            setTab("online");
            setExpandedPlayer(null);
            setPinnedEntry(null);
            setKickFlow(null);
          }}
        >
          <Users size={13} />
          {onlinePlayers.length > 0 && (
            <span className="pl-tab-count">{onlinePlayers.length}</span>
          )}
        </button>
        <button
          type="button"
          className={`pl-tab ${tab === "banned" ? "active" : ""}`}
          title={t.playersSubTabBanned}
          aria-label={t.playersSubTabBanned}
          onClick={() => {
            setTab("banned");
            setExpandedPlayer(null);
            setPinnedEntry(null);
            setKickFlow(null);
          }}
        >
          <Ban size={13} />
          {data.banned.length > 0 && (
            <span className="pl-tab-count">{data.banned.length}</span>
          )}
        </button>
      </div>

      {/* Quick ban bar on BAN tab when online */}
      {tab === "banned" && isOnline && (
        <form className="pl-add-bar" onSubmit={handleQuickAdd}>
          <input
            type="text"
            className="pl-input"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t.playersAddPlaceholder}
          />
          <button
            type="submit"
            className="btn btn-sm btn-danger"
            disabled={!newName.trim() || busy}
            title={t.playersBanButton}
          >
            +
          </button>
        </form>
      )}

      {/* Player rows */}
      <ul key={tab} className="scroll-list pl-list pl-list-enter">
        {tab === "online" && !isOnline ? (
          <li className="list-empty">{t.playersOffline}</li>
        ) : listItems.length === 0 ? (
          <li className="list-empty">
            {tab === "online" ? t.playersEmpty : t.playersEmptySection}
          </li>
        ) : (
          listItems.map((item, idx) => {
            const { name, sub, isBannedEntry } = item;
            const lower = name.toLowerCase();
            const isOp = opSet.has(lower);
            const isWl = wlSet.has(lower);
            const isBan = bannedSet.has(lower);
            const isHere = onlineSet.has(lower);
            const isExpanded = expandedPlayer === name;

            return (
              <li
                key={`${tab}:${name}`}
                className={`pl-item ${isExpanded ? "is-expanded" : ""}`}
              >
                <button
                  type="button"
                  className="pl-row-btn"
                  onClick={() => toggleExpand(item, idx)}
                >
                  <span className="pl-row-left">
                    <span
                      className="status-dot"
                      style={{
                        backgroundColor: isBannedEntry
                          ? "var(--text-red)"
                          : isHere
                            ? "var(--text-accent)"
                            : "var(--text-secondary)",
                      }}
                    />
                    <span className="pl-row-name">{name}</span>
                  </span>
                  <span className="pl-row-right">
                    {isOp && <span className="pl-mini-tag is-op">OP</span>}
                    {isWl && <span className="pl-mini-tag is-wl">WL</span>}
                    <ChevronDown
                      size={12}
                      className={`pl-chevron ${isExpanded ? "is-open" : ""}`}
                    />
                  </span>
                </button>

                <div
                  className={`pl-menu-collapse ${isExpanded ? "is-open" : ""}`}
                  aria-hidden={!isExpanded}
                >
                  <div className="pl-menu-collapse-inner">
                  <div className="pl-menu">
                    {sub && isBannedEntry && (
                      <div className="pl-ban-reason">{sub}</div>
                    )}

                    <div className="pl-menu-stack">
                      <button
                        type="button"
                        className={`pl-switch-row ${isOp ? "is-amber" : ""}`}
                        role="switch"
                        aria-checked={isOp}
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            isOp ? "deop" : "op",
                            name,
                            isOp ? t.playersActionDeop : t.playersActionOp
                          )
                        }
                      >
                        <span className="pl-switch-label">
                          <Shield size={12} />
                          <span>OP</span>
                        </span>
                        <span className={`pl-switch-track ${isOp ? "is-on is-amber" : ""}`}>
                          <span className="pl-switch-thumb" />
                        </span>
                      </button>

                      <button
                        type="button"
                        className={`pl-switch-row ${isWl ? "is-accent" : ""}`}
                        role="switch"
                        aria-checked={isWl}
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            isWl ? "whitelist_remove" : "whitelist_add",
                            name,
                            isWl ? t.playersActionWlRemove : t.playersActionWlAdd
                          )
                        }
                      >
                        <span className="pl-switch-label">
                          <ListChecks size={12} />
                          <span>Whitelist</span>
                        </span>
                        <span className={`pl-switch-track ${isWl ? "is-on is-accent" : ""}`}>
                          <span className="pl-switch-thumb" />
                        </span>
                      </button>

                      {isBan ? (
                        <button
                          type="button"
                          className="pl-act-btn pl-act-full is-accent"
                          title={t.playersActionUnban}
                          disabled={busy}
                          onClick={() =>
                            void runAction("unban", name, t.playersActionUnban)
                          }
                        >
                          <UserCheck size={12} />
                          <span>{t.playersActionUnban}</span>
                        </button>
                      ) : (
                        isOnline &&
                        isHere && (
                          <button
                            type="button"
                            className="pl-act-btn pl-act-full is-danger"
                            title={t.playersActionKick}
                            disabled={busy}
                            onClick={() =>
                              setKickFlow({
                                player: name,
                                step: "reason",
                                reason: "",
                              })
                            }
                          >
                            <UserX size={12} />
                            <span>{t.playersActionKick}</span>
                          </button>
                        )
                      )}
                    </div>

                    {isOnline && isHere && (
                      <div className="pl-gm-section">
                        <span className="pl-gm-label">{t.playersActionGamemode}</span>
                        <div className="pl-gm-row" role="group" aria-label={t.playersActionGamemode}>
                          {(
                            [
                              { id: "survival", label: t.playersGmSurvival, Icon: Heart },
                              { id: "creative", label: t.playersGmCreative, Icon: Sparkles },
                              { id: "adventure", label: t.playersGmAdventure, Icon: Compass },
                              { id: "spectator", label: t.playersGmSpectator, Icon: Eye },
                            ] as const
                          ).map(({ id, label, Icon }) => {
                            const isCurrentMode = gamemodes[lower] === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                className={`pl-act-btn pl-gm-btn ${isCurrentMode ? "is-accent" : ""}`}
                                title={label}
                                aria-label={label}
                                aria-pressed={isCurrentMode}
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    "gamemode",
                                    name,
                                    `${t.playersActionGamemode}: ${label}`,
                                    { gamemode: id }
                                  )
                                }
                              >
                                <Icon size={12} />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {renderKickFlow(name)}
                  </div>
                  </div>
                </div>
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
}
