// Login gate (E13): asks the API whether login is on and who is signed in. While login is on and nobody is, the
// login page shows instead of the app (so state polling starts only after sign-in). A 401 later returns here.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ApiMessage, AuthMe } from "@contract";
import { get, onUnauthorized, post } from "../api/client.ts";
import { LoginPage } from "../pages/login/LoginPage.tsx";

interface AuthView {
  me: AuthMe;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthView>({ me: { enabled: false }, logout: async () => {} });
/** Who is signed in (email) when login is on, and Log out. */
export const useAuth = () => useContext(AuthContext);

export function AuthGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AuthMe | null>(null);
  useEffect(() => {
    onUnauthorized(() => setMe((m) => (m && !m.email && m.enabled ? m : { enabled: true })));
    // An API that doesn't answer: show the app, whose offline note says so; a later 401 brings the login page.
    get<AuthMe>("/api/auth/me").then(setMe, () => setMe({ enabled: false }));
  }, []);
  if (!me) return null;
  // Signed in: ask again, for the user id and whether this user owns the dashboard (E14).
  if (me.enabled && !me.email) return <LoginPage onSignedIn={(email) => void get<AuthMe>("/api/auth/me").then(setMe, () => setMe({ enabled: true, email }))} />;
  const logout = async () => {
    await post<ApiMessage>("/api/auth/logout").catch(() => undefined);
    setMe({ enabled: true });
  };
  return <AuthContext.Provider value={{ me, logout }}>{children}</AuthContext.Provider>;
}
