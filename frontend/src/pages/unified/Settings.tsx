// E58 S58.1 (#241): settings, one tab per address. Phone: a list of them, and All settings to go back.
import type { FC } from "react";
import { useAuth } from "../../app/Auth.tsx";
import { dashboardPath } from "../../lib/paths.ts";
import { Brand } from "./settings/Brand.tsx";
import { Video } from "./settings/Video.tsx";
import { Audio } from "./settings/Audio.tsx";
import { Models } from "./settings/Models.tsx";
import { Profile } from "./settings/Profile.tsx";
import { Notifications } from "./settings/Notifications.tsx";
import { Billing } from "./settings/Billing.tsx";
import { dropDrafts } from "./settings/useSettings.ts";
import { Button } from "../../ui/Button.tsx";

export const TABS: { id: string; label: string; note: string }[] = [
  { id: "brand", label: "My brand", note: "Language, topics, how it sounds" },
  { id: "video", label: "Video", note: "Length, theme, captions, platforms" },
  { id: "audio", label: "Audio", note: "Your voice" },
  { id: "models", label: "Models", note: "Video, audio, posts, images" },
  { id: "profile", label: "Profile", note: "Name, app language, time zone" },
  { id: "notifications", label: "Notifications", note: "What we tell you about" },
  { id: "billing", label: "Billing", note: "Plan, usage, invoices" },
];

/** Each tab's screen; the ones without one yet are built by the next stories (Billing by E59). */
const PANELS: Partial<Record<string, FC>> = { brand: Brand, video: Video, audio: Audio, models: Models, profile: Profile, notifications: Notifications, billing: Billing };

export function Settings({ params }: { params: URLSearchParams }) {
  const { me, logout } = useAuth();
  const picked = TABS.find((t) => t.id === params.get("tab"));
  const tab = picked ?? TABS[0]!;
  const Panel = PANELS[tab.id];
  const at = (id: string) => dashboardPath("settings", { tab: id });
  return (
    <section className="page band uset" data-page="settings" data-picked={picked ? "yes" : "no"} id="u-settings">
      <h1>Settings</h1>
      <ul className="uset-list">
        {[...TABS, { id: "accounts", label: "Accounts", note: "YouTube, Instagram, LinkedIn, X" }].map((t) => (
          <li key={t.id}>
            <a className="urow" id={`u-row-${t.id}`} href={t.id === "accounts" ? dashboardPath("accounts") : at(t.id)}>
              <span>
                <b>{t.label}</b>
                <span className="small">{t.note}</span>
              </span>
              <span aria-hidden="true">›</span>
            </a>
          </li>
        ))}
        {me.email && (
          <li>
            <Button id="u-logout" action={() => (dropDrafts(), logout())}>
              Log out
            </Button>
          </li>
        )}
      </ul>
      <div className="uset-body">
        <a className="uset-back" href={dashboardPath("settings")}>
          ‹ All settings
        </a>
        <nav aria-label="Settings" className="utabs uset-tabs">
          {TABS.map((t) => (
            <a key={t.id} href={at(t.id)} aria-current={t.id === tab.id ? "page" : undefined}>
              {t.label}
            </a>
          ))}
        </nav>
        <h2>{tab.label}</h2>
        {Panel ? <Panel /> : <p>Coming soon.</p>}
      </div>
    </section>
  );
}
