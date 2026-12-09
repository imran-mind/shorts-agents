// E20: /login and /signup. The form shows at once; someone already signed in, or a dashboard with login off, is then
// sent on to the dashboard. After sign-in the visitor lands on ?next= (a dashboard path only) or /dashboard.
import { useEffect, type ReactNode } from "react";
import type { AuthMe } from "@contract";
import { get } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { safeNext } from "../../lib/paths.ts";
import { LoginPage } from "./LoginPage.tsx";

const next = () => safeNext(new URLSearchParams(location.search).get("next"));

export default function LoginRoute({ mode }: { mode: "login" | "signup" }): ReactNode {
  useEffect(() => {
    let live = true;
    get<AuthMe>("/api/auth/me").then(
      (me) => live && (!me.enabled || me.email) && navigate(next(), true),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return <LoginPage mode={mode} onSignedIn={() => navigate(next(), true)} />;
}
