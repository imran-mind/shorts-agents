// S45.2 (#156): the states every screen needs and the design doesn't draw.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AuthMe } from "@contract";
import { get } from "../api/client.ts";
import { Button } from "./Button.tsx";

export const Loading = () => (
  <p className="ustate" id="state-loading" role="status">
    <span className="spin" aria-hidden="true" /> Loading…
  </p>
);

export const LoadError = ({ onRetry }: { onRetry: () => unknown }) => (
  <div className="ustate" id="state-error" role="alert">
    <p>We could not load this.</p>
    <Button id="state-retry" action={onRetry}>Try again</Button>
  </div>
);

/** Loading, then the data, or "We could not load this" with Try again. */
export function Load<T>({ path, children }: { path: string; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<{ data: T } | "error" | null>(null);
  const load = useCallback(async () => {
    setResult(null);
    try {
      setResult({ data: await get<T>(path) });
    } catch {
      setResult("error");
    }
  }, [path]);
  useEffect(() => void load(), [load]);
  if (!result) return <Loading />;
  return result === "error" ? <LoadError onRetry={load} /> : <>{children(result.data)}</>;
}

const subscribe = (f: () => void) => {
  addEventListener("online", f);
  addEventListener("offline", f);
  return () => {
    removeEventListener("online", f);
    removeEventListener("offline", f);
  };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

export const NoInternet = () => (
  <p className="band err" id="state-offline" role="alert">No internet. Check your connection; what you typed stays here.</p>
);

export const NotFound = () => (
  <section className="page band" data-page="not-found" id="state-notfound">
    <h1>Not found</h1>
    <p>
      This page does not exist. <a href="/dashboard/create">Go to Create</a>
    </p>
  </section>
);

/**
 * The session ended while working: the page stays as it is underneath. Sign-in opens in a new tab; when this tab sees
 * the same user again it closes. Another user reloads, so nothing of the first one stays on screen.
 */
export function SignedOut({ email, onBack }: { email: string | undefined; onBack: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const t = setInterval(() => {
      get<AuthMe>("/api/auth/me").then(
        (me) => me.email && (me.email === email ? onBack() : location.reload()),
        () => undefined,
      );
    }, 1500);
    return () => clearInterval(t);
  }, [email, onBack]);
  return (
    <dialog className="udialog" id="state-signedout" ref={ref} aria-labelledby="signedout-title" onCancel={(e) => e.preventDefault()}>
      <h2 id="signedout-title">You are signed out</h2>
      <p>Sign in again. This screen stays as you left it.</p>
      <div className="uacts">
        <a className="ubtn" id="signin-again" href="/login" target="_blank" rel="noopener">
          Sign in again
        </a>
      </div>
    </dialog>
  );
}
