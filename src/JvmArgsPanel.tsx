import { useMemo, useState } from "react";
import ToggleSwitch from "./ToggleSwitch";
import { t } from "./i18n";

export interface JvmArgsDraft {
  xms_mb: number;
  xmx_mb: number;
  extra_args: string[];
}

export interface JvmPreset {
  id: "aikar" | "zgc" | "minimal";
  label: string;
  desc: string;
  args: string[];
}

export interface OptionalJvmFlag {
  flag: string;
  label: string;
  desc: string;
}

export const AIKAR_G1GC_ARGS: string[] = [
  "-XX:+UseG1GC",
  "-XX:+ParallelRefProcEnabled",
  "-XX:MaxGCPauseMillis=200",
  "-XX:+UnlockExperimentalVMOptions",
  "-XX:+DisableExplicitGC",
  "-XX:+AlwaysPreTouch",
  "-XX:G1NewSizePercent=30",
  "-XX:G1MaxNewSizePercent=40",
  "-XX:G1HeapRegionSize=8M",
  "-XX:G1ReservePercent=20",
  "-XX:G1HeapWastePercent=5",
  "-XX:G1MixedGCCountTarget=4",
  "-XX:InitiatingHeapOccupancyPercent=15",
  "-XX:G1MixedGCLiveThresholdPercent=90",
  "-XX:G1RSetUpdatingPauseTimePercent=5",
  "-XX:SurvivorRatio=32",
  "-XX:+PerfDisableSharedMem",
  "-XX:MaxTenuringThreshold=1",
];

export const JVM_PRESETS: JvmPreset[] = [
  {
    id: "aikar",
    label: t.jvmPresets.aikar.label,
    desc: t.jvmPresets.aikar.desc,
    args: AIKAR_G1GC_ARGS,
  },
  {
    id: "zgc",
    label: t.jvmPresets.zgc.label,
    desc: t.jvmPresets.zgc.desc,
    args: [
      "-XX:+UseZGC",
      "-XX:+ZGenerational",
      "-XX:+AlwaysPreTouch",
      "-XX:+DisableExplicitGC",
    ],
  },
  {
    id: "minimal",
    label: t.jvmPresets.minimal.label,
    desc: t.jvmPresets.minimal.desc,
    args: [],
  },
];

const OPTIONAL_JVM_FLAG_LIST = [
  "-XX:+AlwaysPreTouch",
  "-XX:+DisableExplicitGC",
  "-XX:+PerfDisableSharedMem",
  "-XX:+UseStringDeduplication",
  "-Dfile.encoding=UTF-8",
  "-Dlog4j2.formatMsgNoLookups=true",
] as const;

export const OPTIONAL_JVM_FLAGS: OptionalJvmFlag[] = OPTIONAL_JVM_FLAG_LIST.map(
  (flag) => ({
    flag,
    label: t.jvmFlags[flag].label,
    desc: t.jvmFlags[flag].desc,
  })
);

export function formatRamGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
}

export function formatJvmArgsRaw(draft: JvmArgsDraft): string {
  const fmt = (prefix: string, mb: number) =>
    mb >= 1024 && mb % 1024 === 0 ? `${prefix}${mb / 1024}G` : `${prefix}${mb}M`;
  const lines = [
    "# Memoria asignada al servidor",
    fmt("-Xms", draft.xms_mb),
    fmt("-Xmx", draft.xmx_mb),
  ];
  const cleaned = draft.extra_args
    .flatMap((s) => s.split(/\s+/))
    .filter((tok) => tok && !tok.startsWith("#"))
    .filter((tok) => !tok.startsWith("-Xms") && !tok.startsWith("-Xmx"));
  if (cleaned.length > 0) {
    lines.push("", "# Argumentos JVM", ...cleaned);
  }
  return lines.join("\n") + "\n";
}

function sameArgSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

function detectPreset(args: string[]): JvmPreset["id"] | "custom" {
  // Match ignoring optional non-GC flags so toggling UTF-8/Log4j doesn't break preset clarity?
  // Exact match is clearest for the user so they immediately see when they customized a preset.
  for (const preset of JVM_PRESETS) {
    if (sameArgSet(args, preset.args)) {
      return preset.id;
    }
  }
  return "custom";
}

interface JvmArgsPanelProps {
  loading: boolean;
  saved: JvmArgsDraft;
  draft: JvmArgsDraft;
  sysRamTotalMb: number;
  onChange: (next: JvmArgsDraft) => void;
}

const SLIDER_MIN_MB = 1024; // 1 GB
const SLIDER_STEP_MB = 512; // 0.5 GB

export default function JvmArgsPanel({
  loading,
  saved,
  draft,
  sysRamTotalMb,
  onChange,
}: JvmArgsPanelProps) {
  const [activeThumb, setActiveThumb] = useState<"min" | "max">("max");

  const sliderMaxMb = useMemo(() => {
    const sysGbFloor = Math.floor(sysRamTotalMb / 1024) * 1024;
    const base = sysGbFloor >= 4096 ? sysGbFloor : 16384;
    return Math.max(base, draft.xmx_mb, saved.xmx_mb, 4096);
  }, [sysRamTotalMb, draft.xmx_mb, saved.xmx_mb]);

  const clampedXms = Math.min(Math.max(draft.xms_mb, SLIDER_MIN_MB), sliderMaxMb);
  const clampedXmx = Math.min(Math.max(draft.xmx_mb, SLIDER_MIN_MB), sliderMaxMb);

  const rangeSpan = Math.max(sliderMaxMb - SLIDER_MIN_MB, SLIDER_STEP_MB);
  const minPct = ((clampedXms - SLIDER_MIN_MB) / rangeSpan) * 100;
  const maxPct = ((clampedXmx - SLIDER_MIN_MB) / rangeSpan) * 100;

  const isRamModified =
    draft.xms_mb !== saved.xms_mb || draft.xmx_mb !== saved.xmx_mb;
  const isArgsModified =
    draft.extra_args.join("\n") !== saved.extra_args.join("\n");

  const sysGb = sysRamTotalMb > 0 ? sysRamTotalMb / 1024 : 0;
  const xmxGb = draft.xmx_mb / 1024;
  const freeGb = sysGb > 0 ? Math.max(sysGb - xmxGb, 0) : 0;
  const showHighRamWarn = sysGb > 0 && sysGb - xmxGb < 4;
  const showLowRamWarn = draft.xmx_mb < 2048;

  const activePreset = detectPreset(draft.extra_args);
  const argSet = useMemo(() => new Set(draft.extra_args), [draft.extra_args]);
  const manualText = draft.extra_args.join("\n");

  const handleMinChange = (valueMb: number) => {
    setActiveThumb("min");
    const clamped = Math.min(valueMb, draft.xmx_mb);
    onChange({ ...draft, xms_mb: clamped });
  };

  const handleMaxChange = (valueMb: number) => {
    setActiveThumb("max");
    const clamped = Math.max(valueMb, draft.xms_mb);
    onChange({ ...draft, xmx_mb: clamped });
  };

  const handlePresetClick = (preset: JvmPreset) => {
    onChange({ ...draft, extra_args: [...preset.args] });
  };

  const handleToggleFlag = (flag: string) => {
    const next = argSet.has(flag)
      ? draft.extra_args.filter((a) => a !== flag)
      : [...draft.extra_args, flag];
    onChange({ ...draft, extra_args: next });
  };

  const handleManualChange = (raw: string) => {
    const nextArgs = raw
      .split(/\r?\n/)
      .flatMap((line) => line.trim().split(/\s+/))
      .filter((tok) => tok.length > 0 && !tok.startsWith("#"))
      .filter((tok) => !tok.startsWith("-Xms") && !tok.startsWith("-Xmx"));
    onChange({ ...draft, extra_args: nextArgs });
  };

  const handleResetRam = () => {
    onChange({ ...draft, xms_mb: saved.xms_mb, xmx_mb: saved.xmx_mb });
  };

  const handleResetArgs = () => {
    onChange({ ...draft, extra_args: [...saved.extra_args] });
  };

  if (loading) {
    return <div className="list-empty">{t.propsLoading}</div>;
  }

  return (
    <div className="jvm-panel-body">
      {/* Dual-thumb RAM slider */}
      <div className={`prop-row jvm-block ${isRamModified ? "is-modified" : ""}`}>
        <div className="jvm-block-header">
          <div className="prop-info">
            <div className="prop-title-line">
              <span className="prop-label">{t.jvmRamLabel}</span>
              <span className="prop-key">-Xms / -Xmx</span>
              {sysGb > 0 && (
                <span className="prop-key">{sysGb.toFixed(0)} GB</span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-neutral btn-sm prop-reset-btn"
            title={t.revertTo(
              `${formatRamGb(saved.xms_mb)} / ${formatRamGb(saved.xmx_mb)}`
            )}
            style={{ visibility: isRamModified ? "visible" : "hidden" }}
            onClick={handleResetRam}
          >
            ↺
          </button>
        </div>

        <div className="jvm-ram-readout">
          <div className="jvm-ram-stat">
            <span className="label-xs">{t.jvmMinLabel}</span>
            <span className="jvm-ram-value">{formatRamGb(draft.xms_mb)}</span>
          </div>
          <div className="jvm-ram-stat jvm-ram-stat-right">
            <span className="label-xs">{t.jvmMaxLabel}</span>
            <span className="jvm-ram-value">{formatRamGb(draft.xmx_mb)}</span>
          </div>
        </div>

        <div className="jvm-dual-slider">
          <div className="jvm-dual-track" />
          <div
            className="jvm-dual-fill"
            style={{
              left: `${minPct}%`,
              width: `${Math.max(maxPct - minPct, 0)}%`,
            }}
          />
          <input
            type="range"
            aria-label={t.jvmMinLabel}
            className="jvm-dual-input"
            style={{
              zIndex:
                activeThumb === "min" || clampedXms === sliderMaxMb ? 4 : 3,
            }}
            min={SLIDER_MIN_MB}
            max={sliderMaxMb}
            step={SLIDER_STEP_MB}
            value={clampedXms}
            onPointerDown={() => setActiveThumb("min")}
            onChange={(e) => handleMinChange(Number(e.target.value))}
          />
          <input
            type="range"
            aria-label={t.jvmMaxLabel}
            className="jvm-dual-input"
            style={{
              zIndex:
                activeThumb === "max" && clampedXms !== sliderMaxMb ? 4 : 3,
            }}
            min={SLIDER_MIN_MB}
            max={sliderMaxMb}
            step={SLIDER_STEP_MB}
            value={clampedXmx}
            onPointerDown={() => setActiveThumb("max")}
            onChange={(e) => handleMaxChange(Number(e.target.value))}
          />
        </div>

        <div className="jvm-slider-scale">
          <span>{formatRamGb(SLIDER_MIN_MB)}</span>
          <span>{formatRamGb(Math.round(sliderMaxMb / 2 / 512) * 512)}</span>
          <span>{formatRamGb(sliderMaxMb)}</span>
        </div>

        {showLowRamWarn && <div className="prop-warn">⚠ {t.jvmLowRamWarn}</div>}
        {showHighRamWarn && (
          <div className="prop-warn">⚠ {t.jvmHighRamWarn(freeGb.toFixed(1))}</div>
        )}
      </div>

      {/* Presets */}
      <div className={`prop-row jvm-block ${isArgsModified ? "is-modified" : ""}`}>
        <div className="jvm-block-header">
          <div className="prop-info">
            <div className="prop-title-line">
              <span className="prop-label">{t.jvmPresetsLabel}</span>
              <span className="prop-key">
                {activePreset === "custom"
                  ? t.jvmPresetCustom
                  : JVM_PRESETS.find((p) => p.id === activePreset)?.label}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-neutral btn-sm prop-reset-btn"
            title={t.revertTo(`${saved.extra_args.length} flags`)}
            style={{ visibility: isArgsModified ? "visible" : "hidden" }}
            onClick={handleResetArgs}
          >
            ↺
          </button>
        </div>

        <div className="jvm-presets-grid">
          {JVM_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`jvm-preset-card ${activePreset === preset.id ? "active" : ""}`}
              onClick={() => handlePresetClick(preset)}
            >
              <span className="jvm-preset-title">{preset.label}</span>
              <span className="jvm-preset-desc">{preset.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Optional predefined flags */}
      <div className="prop-row jvm-block">
        <div className="prop-info">
          <div className="prop-title-line">
            <span className="prop-label">{t.jvmOptionalFlagsLabel}</span>
          </div>
        </div>

        <div className="jvm-flags-grid">
          {OPTIONAL_JVM_FLAGS.map((opt) => {
            const enabled = argSet.has(opt.flag);
            return (
              <div
                key={opt.flag}
                className={`jvm-flag-item ${enabled ? "is-enabled" : ""}`}
                onClick={() => handleToggleFlag(opt.flag)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleToggleFlag(opt.flag);
                  }
                }}
              >
                <div className="jvm-flag-info">
                  <span className="jvm-flag-label">{opt.label}</span>
                  <span className="jvm-flag-code">{opt.flag}</span>
                  <span className="jvm-flag-desc">{opt.desc}</span>
                </div>
                <ToggleSwitch
                  checked={enabled}
                  onToggle={(e) => {
                    e.stopPropagation();
                    handleToggleFlag(opt.flag);
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Manual arguments textarea */}
      <div className="prop-row jvm-block">
        <div className="prop-info">
          <div className="prop-title-line">
            <span className="prop-label">{t.jvmManualArgsLabel}</span>
            <span className="prop-key">{draft.extra_args.length} flags</span>
          </div>
        </div>

        <textarea
          className="jvm-args-textarea"
          spellCheck={false}
          placeholder={t.jvmManualArgsPlaceholder}
          value={manualText}
          onChange={(e) => handleManualChange(e.target.value)}
        />
      </div>
    </div>
  );
}
