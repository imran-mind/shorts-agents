// Login gate (E13): asks the API whether login is on and who is signed in. E20: while login is on and nobody is, the
// dashboard sends the visitor to /login?next=<here> (so state polling starts only after sign-in). A 401 later does too.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ApiMessage, AuthMe } from "@contract";
import { get, onUnauthorized, post } from "../api/client.ts";
import { loginFor } from "../lib/paths.ts";
import { navigate } from "./router.ts";

interface AuthView {
  me: AuthMe;
  logout: () => Promise<void>;
  /** E45 S45.2: the session ended but the page is kept (only after keepOnExpiry). */
  expired: boolean;
  /** Keep the page when the session ends, instead of going to /login; returns the undo. */
  keepOnExpiry: () => () => void;
  signedBackIn: () => void;
}
const AuthContext = createContext<AuthView>({ me: { enabled: false }, logout: async () => {}, expired: false, keepOnExpiry: () => () => {}, signedBackIn: () => {} });
/** Who is signed in (email) when login is on, and Log out. */
export const useAuth = () => useContext(AuthContext);

export function AuthGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AuthMe | null>(null);
  const [expired, setExpired] = useState(false);
  const keep = useRef(false);
  const keepOnExpiry = useCallback(() => {
    keep.current = true;
    return () => void (keep.current = false);
  }, []);
  const signedBackIn = useCallback(() => setExpired(false), []);
  const signedOut = !!me && me.enabled && !me.email;
  useEffect(() => {
    onUnauthorized(() => (keep.current ? setExpired(true) : setMe({ enabled: true })));
    // An API that doesn't answer: show the app, whose offline note says so; a later 401 goes to sign-in.
    get<AuthMe>("/api/auth/me").then(setMe, () => setMe({ enabled: false }));
  }, []);
  useEffect(() => {
    if (signedOut) navigate(loginFor(location.pathname, location.search), true);
  }, [signedOut]);
  if (!me || signedOut) return null;
  const logout = async () => {
    await post<ApiMessage>("/api/auth/logout").catch(() => undefined);
    navigate("/login", true);
  };
  return <AuthContext.Provider value={{ me, logout, expired, keepOnExpiry, signedBackIn }}>{children}</AuthContext.Provider>;
}
