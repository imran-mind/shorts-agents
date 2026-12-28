// S46.5 (#268): is the new app on? The public pages then show their new text. undefined = still asking;
// null = off (or the API didn't answer in time): the site as it was.
import { useEffect, useState } from "react";
import type { AuthMe } from "@contract";
import { get } from "../../api/client.ts";

export type NewSite = NonNullable<AuthMe["newApp"]>;

export function useNewSite(): NewSite | null | undefined {
  const [site, setSite] = useState<NewSite | null>();
  useEffect(() => {
    let alive = true;
    const done = (s: NewSite | null) => alive && setSite((was) => (was === undefined ? s : was));
    const late = setTimeout(() => done(null), 2000);
    get<AuthMe>("/api/auth/me").then((me) => done(me.newApp ?? null), () => done(null));
    return () => {
      alive = false;
      clearTimeout(late);
    };
  }, []);
  return site;
}
