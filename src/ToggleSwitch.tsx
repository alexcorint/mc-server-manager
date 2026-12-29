import type { MouseEvent } from "react";

interface ToggleSwitchProps {
  checked: boolean;
  onToggle: (e: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export default function ToggleSwitch({
  checked,
  onToggle,
  disabled = false,
  ariaLabel,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      className="prop-toggle"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="prop-toggle-thumb" />
    </button>
  );
}
