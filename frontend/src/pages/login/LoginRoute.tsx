// E20: /login and /signup. The form shows at once; someone already signed in, or a dashboard with login off, is then
// sent on to the dashboard. After sign-in the visitor lands on ?next= (a dashboard path only) or /dashboard.
import { useEffect, useState, type ReactNode } from "react";
import type { AuthMe } from "@contract";
import { get } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { safeNext } from "../../lib/paths.ts";
import { LoginPage } from "./LoginPage.tsx";
import { NewSignIn } from "./NewSignIn.tsx";

const next = () => safeNext(new URLSearchParams(location.search).get("next"));

export default function LoginRoute({ mode }: { mode: "login" | "signup" }): ReactNode {
  const [newApp, setNewApp] = useState<AuthMe["newApp"]>();
  useEffect(() => {
    let live = true;
    get<AuthMe>("/api/auth/me").then(
      (me) => {
        if (!live) return;
        setNewApp(me.newApp);
        if (!me.enabled || me.email) navigate(next(), true);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const signedIn = () => navigate(next(), true);
  return newApp ? <NewSignIn price={newApp.price} google={newApp.google} mode={mode} onSignedIn={signedIn} /> : <LoginPage mode={mode} onSignedIn={signedIn} />;
}
