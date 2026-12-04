// A button that shows a spinner and a working label ("Saving…") while its action runs.
// Pass `action` (returns a promise) for buttons that do work, or `busy` to control it from a form.
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { workLabel } from "../lib/format.ts";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  /** Runs on click; the button is busy until it settles. */
  action?: () => unknown;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  /** Busy from outside (a form's submit button). */
  busy?: boolean;
  /** Label while busy; default from the button's text (Save → Saving…). */
  busyLabel?: string;
  main?: boolean;
  children: ReactNode;
};

export function Button({ action, onClick, busy, busyLabel, main, className, disabled, children, type = "button", ...rest }: Props) {
  const [running, setRunning] = useState(false);
  const isBusy = !!busy || running;
  const text = typeof children === "string" ? children : "";
  const label = busyLabel ?? workLabel(text);
  return (
    <button
      {...rest}
      type={type}
      className={[main ? "main" : "", className ?? ""].filter(Boolean).join(" ") || undefined}
      disabled={disabled || isBusy}
      aria-busy={isBusy || undefined}
      onClick={async (e) => {
        onClick?.(e);
        if (!action || e.defaultPrevented) return;
        setRunning(true);
        try {
          await action();
        } finally {
          setRunning(false);
        }
      }}
    >
      {isBusy ? (
        <>
          <span className="spin" aria-hidden="true" />
          {label && <span>{label}</span>}
        </>
      ) : (
        children
      )}
    </button>
  );
}
