// Login gate (E13): asks the API whether login is on and who is signed in. E20: while login is on and nobody is, the
// dashboard sends the visitor to /login?next=<here> (so state polling starts only after sign-in). A 401 later does too.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ApiMessage, AuthMe } from "@contract";
import { get, onUnauthorized, post } from "../api/client.ts";
import { loginFor } from "../lib/paths.ts";
import { navigate } from "./router.ts";

interface AuthView {
  me: AuthMe;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthView>({ me: { enabled: false }, logout: async () => {} });
/** Who is signed in (email) when login is on, and Log out. */
export const useAuth = () => useContext(AuthContext);

export function AuthGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AuthMe | null>(null);
  const signedOut = !!me && me.enabled && !me.email;
  useEffect(() => {
    onUnauthorized(() => setMe({ enabled: true }));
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
  return <AuthContext.Provider value={{ me, logout }}>{children}</AuthContext.Provider>;
}
