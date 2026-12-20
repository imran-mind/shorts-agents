// E24 (issue #25): Admin → Users, the owner's page: every user's videos today, their limit (the default or their own),
// unlimited, "Reset today's usage", the global default and the latest changes. The server checks the role (403).
import { useState } from "react";
import type { AdminDefaultBody, AdminEffectiveModel, AdminModelOption, AdminOverrideBody, AdminQuotaBody, AdminUser, AdminUsers, ApiMessage } from "@contract";
import { usePolled } from "../../api/AppState.tsx";
import { post } from "../../api/client.ts";
import { useAuth } from "../../app/Auth.tsx";
import { limitText, parseLimit } from "../../lib/quota.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

type Note = { text: string; cls: "ok" | "err" } | null;

export function AdminPage(_: PageProps) {
  const { me } = useAuth();
  const a = usePolled<AdminUsers>(me.owner ? "/api/admin/users" : null, 10_000);
  const [note, setNote] = useState<Note>(null);
  if (!me.owner)
    return (
      <section className="page band" data-page="admin">
        <p className="small" id="admin-denied">Only the owner of this site can see this page.</p>
      </section>
    );
  const send = async (path: string, body: AdminQuotaBody | AdminDefaultBody | AdminOverrideBody) => {
    try {
      setNote({ text: (await post<ApiMessage>(path, body)).message, cls: "ok" });
      await a.reload();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <section className="page band" data-page="admin">
      <div className="phead">
        <div>
          <h1>Users</h1>
          <p>Who made how many videos today, and how many they may make a day. The day resets at midnight {a.data ? `(${a.data.timezone})` : ""}. Changes apply from their next video.</p>
        </div>
      </div>
      <p className={`small ${note?.cls ?? ""}`} id="admin-msg" role="status">{note?.text ?? ""}</p>
      {a.data && (
        <>
          <DefaultForm key={String(a.data.defaultDaily)} value={a.data.defaultDaily} onSave={(v) => send("/api/admin/quota/default", { defaultDaily: v })} />
          <section className="panel">
            <h2>Videos per user</h2>
            <div className="admin-wrap">
              <table className="adminq" id="admin-users">
                <thead>
                  <tr><th>User</th><th>Today</th><th>Limit</th><th>Own limit</th><th>Actions</th><th>Audio model</th><th>LLM model</th><th>Video model</th></tr>
                </thead>
                <tbody>
                  {a.data.users.map((u) => (
                    <UserRow key={`${u.userId}:${u.daily}:${u.unlimited}:${u.audio.provider}:${u.audio.model}:${u.llm.provider}:${u.llm.model}:${u.video.provider}:${u.video.model}`} u={u} options={a.data!.options} send={send} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <h2>Changes</h2>
            {a.data.audit.length ? (
              <ul className="small" id="admin-audit">
                {a.data.audit.map((c, i) => (
                  <li key={i}>{new Date(c.at).toLocaleString()} · {c.by} · {c.user} · {c.field}: {c.from} → {c.to}</li>
                ))}
              </ul>
            ) : (
              <p className="small">No changes yet.</p>
            )}
          </section>
        </>
      )}
    </section>
  );
}

function DefaultForm({ value, onSave }: { value: number | null; onSave: (v: number | null) => Promise<void> }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const parsed = parseLimit(text);
  return (
    <section className="panel" aria-labelledby="admin-default-h">
      <h2 id="admin-default-h">Default for everyone</h2>
      <div className="bar">
        <label className="small" htmlFor="admin-default">Videos a day (empty: USER_DAILY_VIDEOS or 1)</label>
        <input id="admin-default" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
        <Button main id="admin-default-save" disabled={parsed === null} action={() => onSave(parsed === "default" || parsed === null ? null : parsed)}>Save default</Button>
      </div>
    </section>
  );
}

function UserRow({ u, options, send }: { u: AdminUser; options: AdminUsers["options"]; send: (path: string, body: AdminQuotaBody | AdminOverrideBody) => Promise<void> }) {
  const [text, setText] = useState(u.daily === null ? "" : String(u.daily));
  const parsed = parseLimit(text);
  const name = u.email ?? u.userId;
  return (
    <tr data-user={u.email ?? u.userId}>
      <td>{name}{u.owner ? " (owner)" : ""}</td>
      <td className="used">{u.used}</td>
      <td className="limit">{limitText(u.limit)}</td>
      <td>
        {u.owner ? (
          <span className="small">never limited</span>
        ) : (
          <input aria-label={`Own limit for ${name} (empty: the default)`} inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
        )}
      </td>
      <td>
        {!u.owner && (
          <div className="acts">
            <Button disabled={parsed === null} action={() => send("/api/admin/quota", { userId: u.userId, daily: parsed === "default" || parsed === null ? null : parsed })}>Save</Button>
            <Button action={() => send("/api/admin/quota", { userId: u.userId, unlimited: !u.unlimited })}>{u.unlimited ? "Limit" : "Make unlimited"}</Button>
            <Button action={() => send("/api/admin/quota", { userId: u.userId, reset: true })}>Reset today's usage</Button>
          </div>
        )}
      </td>
      <td><ModelPick field="audio" u={u} now={u.audio} options={options.audio} send={send} /></td>
      <td><ModelPick field="llm" u={u} now={u.llm} options={options.llm} send={send} /></td>
      <td><ModelPick field="video" u={u} now={u.video} options={options.video} send={send} /></td>
    </tr>
  );
}

const SOURCE = { admin: "🔒 Admin override", user: "User's choice", default: "Platform default" } as const;
const optId = (o: { provider: string; model: string }) => `${o.provider}:${o.model}`;

/**
 * E37 (issue #84): one user's audio, LLM or video model. The picker starts on what their new videos use now; models turned off
 * for everyone show "(disabled globally)" and can still be assigned to this user. "Clear override" brings back their own.
 */
function ModelPick({ field, u, now, options, send }: { field: "audio" | "llm" | "video"; u: AdminUser; now: AdminEffectiveModel; options: AdminModelOption[]; send: (path: string, body: AdminOverrideBody) => Promise<void> }) {
  const [want, setWant] = useState(optId(now));
  const name = u.email ?? u.userId;
  const providers = [...new Set(options.map((o) => o.provider))];
  const chosen = options.find((o) => optId(o) === want);
  return (
    <div className="modelpick" data-field={field}>
      <select aria-label={`${field === "audio" ? "Audio" : field === "llm" ? "LLM" : "Video"} model for ${name}`} value={want} onChange={(e) => setWant(e.target.value)}>
        {providers.map((p) => (
          <optgroup key={p} label={options.find((o) => o.provider === p)!.providerLabel}>
            {options.filter((o) => o.provider === p).map((o) => (
              <option key={optId(o)} value={optId(o)}>
                {o.label}{o.tag ? ` · ${o.tag}` : ""}{o.enabled ? "" : " (disabled globally)"}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {chosen?.price && <span className="small muted">{chosen.price}</span>}
      <span className="small source" data-source={now.source}>{SOURCE[now.source]}{now.invalid ? " · Override no longer valid" : ""}</span>
      <div className="acts">
        <Button disabled={!chosen || (now.source === "admin" && want === optId(now))} action={() => send("/api/admin/overrides", { userId: u.userId, [field]: { provider: chosen!.provider, model: chosen!.model } })}>Set override</Button>
        {(now.source === "admin" || now.invalid) && <Button action={() => send("/api/admin/overrides", { userId: u.userId, [field]: null })}>Clear override</Button>}
      </div>
    </div>
  );
}
