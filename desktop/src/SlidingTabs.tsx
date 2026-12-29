import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

interface SlidingTabsProps {
  activeKey: string | null;
  className?: string;
  role?: string;
  "aria-label"?: string;
  children: ReactNode;
}

interface ThumbRect {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export default function SlidingTabs({
  activeKey,
  className = "",
  role,
  "aria-label": ariaLabel,
  children,
}: SlidingTabsProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const hasAnimatedRef = useRef(false);
  const [animate, setAnimate] = useState(false);
  const [thumb, setThumb] = useState<ThumbRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    visible: false,
  });

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track || activeKey === null) {
      setThumb((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const escaped =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(activeKey)
        : activeKey.replace(/"/g, '\\"');
    const activeEl = track.querySelector<HTMLElement>(
      `[data-tab-key="${escaped}"]`
    );

    if (!activeEl) {
      setThumb((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const next: ThumbRect = {
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      visible: activeEl.offsetWidth > 0 && activeEl.offsetHeight > 0,
    };

    setThumb((prev) => {
      if (
        prev.x === next.x &&
        prev.y === next.y &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.visible === next.visible
      ) {
        return prev;
      }
      return next;
    });

    if (next.visible && !hasAnimatedRef.current) {
      hasAnimatedRef.current = true;
      requestAnimationFrame(() => setAnimate(true));
    }
  }, [activeKey]);

  useLayoutEffect(() => {
    measure();

    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;

    const ro = new ResizeObserver(() => measure());
    ro.observe(track);
    for (const child of Array.from(track.children)) {
      if (child instanceof HTMLElement && !child.classList.contains("seg-thumb")) {
        ro.observe(child);
      }
    }
    return () => ro.disconnect();
  }, [measure, children]);

  return (
    <div
      ref={trackRef}
      className={`seg-track ${className}`.trim()}
      role={role}
      aria-label={ariaLabel}
    >
      <span
        aria-hidden="true"
        className={`seg-thumb ${animate ? "is-animated" : ""}`}
        style={{
          width: `${thumb.width}px`,
          height: `${thumb.height}px`,
          transform: `translate3d(${thumb.x}px, ${thumb.y}px, 0)`,
          opacity: thumb.visible ? 1 : 0,
        }}
      />
      {children}
    </div>
  );
}
