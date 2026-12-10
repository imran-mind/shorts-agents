// E22: choosing a video layout. `cards`: Video settings (a phone or monitor frame, name, size, where it fits);
// `toggle`: the compact 9:16 / 16:9 switch on Create. Both are a radiogroup of real radio buttons with arrow keys.
import type { KeyboardEvent } from "react";
import type { VideoLayoutId, VideoLayoutOption } from "@contract";
import { sizeOf } from "../lib/layout.ts";

type Props = {
  id: string;
  label: string;
  options: readonly VideoLayoutOption[];
  value: VideoLayoutId;
  onPick(id: VideoLayoutId): void;
  disabled?: boolean;
};

/** Arrow keys move the choice, as in a native radio group. */
function keys(options: readonly VideoLayoutOption[], value: VideoLayoutId, onPick: (id: VideoLayoutId) => void) {
  return (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || !options.length) return;
    e.preventDefault();
    const i = Math.max(0, options.findIndex((o) => o.id === value));
    const next = options[(i + step + options.length) % options.length]!;
    onPick(next.id);
    (e.currentTarget.querySelector(`[data-layout="${next.id}"]`) as HTMLElement | null)?.focus();
  };
}

export function LayoutCards({ id, label, options, value, onPick, disabled }: Props) {
  return (
    <div className="lcards" role="radiogroup" aria-label={label} id={id} onKeyDown={keys(options, value, onPick)}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-layout={o.id}
            className={`lcard${on ? " on" : ""}`}
            disabled={disabled}
            onClick={() => onPick(o.id)}
          >
            <span className={`lframe ${o.frame}`} aria-hidden="true">
              <span className="lscreen" style={{ aspectRatio: `${o.width} / ${o.height}` }}>
                {o.ratio}
              </span>
            </span>
            <span className="lname">
              {o.label} {o.ratio}
            </span>
            <span className="small">{sizeOf(o)}</span>
            <span className="pills lplat">
              {o.platforms.map((p) => (
                <span key={p} className="pill">{p}</span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function LayoutToggle({ id, label, options, value, onPick, disabled }: Props) {
  return (
    <div className="seg ltoggle" role="radiogroup" aria-label={label} id={id} onKeyDown={keys(options, value, onPick)}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-layout={o.id}
            disabled={disabled}
            title={`${o.label}: ${sizeOf(o)}, for ${o.platforms.join(", ")}`}
            onClick={() => onPick(o.id)}
          >
            <span className={`lmini ${o.frame}`} aria-hidden="true" />
            {o.label} {o.ratio}
          </button>
        );
      })}
    </div>
  );
}
