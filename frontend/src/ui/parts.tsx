// S45.2 (#156): the new app's shared parts: choices, tick, dropdown, toggle, status badge, confirm dialog.
// Styled in unified.css (under .uapp).
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { PLATFORMS, STATUSES, type PlatformId, type StatusId } from "../lib/status.ts";
import { PlatformIcon } from "./icons.tsx";

interface Choice {
  value: string;
  label: string;
  selected: boolean;
  onSelect: (value: string) => void;
}

export const ChoiceCard = ({ value, label, selected, onSelect, disabled, children }: Choice & { disabled?: boolean; children?: ReactNode }) => (
  <button type="button" className="ucard" id={`choice-${value}`} aria-pressed={selected} disabled={disabled} onClick={() => onSelect(value)}>
    <b>{label}</b>
    {children && <span>{children}</span>}
  </button>
);

export const ChoicePill = ({ value, label, selected, onSelect }: Choice) => (
  <button type="button" className="upill" id={`choice-${value}`} aria-pressed={selected} onClick={() => onSelect(value)}>
    {label}
  </button>
);

/** A platform to tick. One that isn't connected is grey and says so. */
export function PlatformTick({ platform, checked, connected, onChange }: { platform: PlatformId; checked: boolean; connected: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={`utick${connected ? "" : " off"}`}>
      <input type="checkbox" id={`tick-${platform}`} checked={checked} disabled={!connected} onChange={(e) => onChange(e.target.checked)} />
      <PlatformIcon platform={platform} />
      <span>{PLATFORMS[platform]}</span>
      {!connected && <small>Not connected</small>}
    </label>
  );
}

export function Dropdown({ name, label, value, options, onChange }: { name: string; label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <label className="udd">
      <span>{label}</span>
      <select id={`dd-${name}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export const Toggle = ({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <label className="utoggle">
    <span>{label}</span>
    <input type="checkbox" role="switch" id={`tg-${name}`} checked={checked} onChange={(e) => onChange(e.target.checked)} />
  </label>
);

export function StatusBadge({ status }: { status: StatusId }) {
  const s = STATUSES[status];
  return (
    <span className={`ustatus ${s.tone}`} id={`badge-${status}`}>
      <span aria-hidden="true">{s.sign}</span> {s.label}
    </span>
  );
}

/** A title, one sentence, a main button and a quiet one. Focus stays inside; Escape closes; focus goes back. */
export function ConfirmDialog({ open, title, text, action, quiet = "Cancel", danger, onConfirm, onClose }: { open: boolean; title: string; text: string; action: string; quiet?: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>("#confirm-cancel")?.focus(); // the safe button first
    return () => {
      ref.current?.close();
      before?.focus();
    };
  }, [open]);
  const trap = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const all = [...ref.current!.querySelectorAll<HTMLElement>("button")];
    const next = all[(all.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length];
    e.preventDefault();
    next?.focus();
  };
  if (!open) return null;
  return (
    <dialog className="udialog" id="confirm" ref={ref} aria-labelledby={titleId} aria-describedby={textId} onKeyDown={trap} onCancel={(e) => (e.preventDefault(), onClose())}>
      <h2 id={titleId}>{title}</h2>
      <p id={textId}>{text}</p>
      <div className="uacts">
        <button type="button" id="confirm-cancel" onClick={onClose}>
          {quiet}
        </button>
        <button type="button" id="confirm-ok" className={danger ? "danger" : "main"} onClick={() => (onConfirm(), onClose())}>
          {action}
        </button>
      </div>
    </dialog>
  );
}
