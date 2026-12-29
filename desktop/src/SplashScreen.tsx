import { useEffect, useLayoutEffect, useRef } from "react";

interface SplashScreenProps {
  onDone: () => void;
}

const SPLASH_TOTAL_MS = 3800;

export default function SplashScreen({ onDone }: SplashScreenProps) {
  const lockupRef = useRef<HTMLDivElement | null>(null);
  const maskRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const lockup = lockupRef.current;
    const mask = maskRef.current;
    if (!lockup || !mask) return;
    const gap = parseFloat(getComputedStyle(lockup).gap) || 24;
    const shift = (mask.getBoundingClientRect().width + gap) / 2;
    lockup.style.setProperty("--cube-shift", `${shift.toFixed(1)}px`);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(onDone, SPLASH_TOTAL_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <div
      className="splash-overlay"
      data-tauri-drag-region
      onClick={onDone}
      role="presentation"
    >
      <div ref={lockupRef} className="splash-lockup">
        <svg
          viewBox="36 26 128 148"
          className="splash-cube"
          aria-label="Minecraft Server Manager"
        >
          <g fill="var(--text-primary)">
            <path d="M 39.5 67.09 L 65.5 52.08 L 65.5 60.16 L 46.5 71.13 L 46.5 128.87 L 65.5 139.84 L 65.5 147.92 L 39.5 132.91 Z" />
            <path d="M 39.5 67.09 L 65.5 82.1 L 65.5 90.19 L 39.5 75.17 Z" />
            <path d="M 58.5 100 L 65.5 104.04 L 65.5 147.92 L 58.5 143.88 Z" />
          </g>
          <g fill="var(--text-primary)" transform="translate(200,0) scale(-1,1)">
            <path d="M 39.5 67.09 L 65.5 52.08 L 65.5 60.16 L 46.5 71.13 L 46.5 128.87 L 65.5 139.84 L 65.5 147.92 L 39.5 132.91 Z" />
            <path d="M 39.5 67.09 L 65.5 82.1 L 65.5 90.19 L 39.5 75.17 Z" />
            <path d="M 58.5 100 L 65.5 104.04 L 65.5 147.92 L 58.5 143.88 Z" />
          </g>
          <g fill="var(--accent-primary)">
            <path d="M 77.5 43.13 L 100 30.14 L 122.5 43.13 L 122.5 51.21 L 100 38.22 L 77.5 51.21 Z" />
            <path d="M 77.5 148.79 L 100 161.78 L 122.5 148.79 L 122.5 156.87 L 100 169.86 L 77.5 156.87 Z" />
            <path d="M 77.5 88.99 L 100 101.98 L 122.5 88.99 L 122.5 97.07 L 103.5 108.04 L 103.5 125.07 L 100 127.09 L 96.5 125.07 L 96.5 108.04 L 77.5 97.07 Z" />
            <path d="M 77.5 110.93 L 84.5 114.97 L 84.5 130.89 L 100 139.84 L 115.5 130.89 L 115.5 114.97 L 122.5 110.93 L 122.5 134.93 L 100 147.92 L 77.5 134.93 Z" />
          </g>
        </svg>

        <div ref={maskRef} className="splash-wordmark-mask">
          <div className="splash-wordmark">
            <div className="splash-title-wrap">
              <span className="splash-title">MINECRAFT</span>
              <div className="splash-divider" />
            </div>
            <span className="splash-subtitle">Server Manager</span>
          </div>
        </div>
      </div>
    </div>
  );
}
