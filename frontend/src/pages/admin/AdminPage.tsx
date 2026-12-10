// E24 (issue #25): Admin → Users, the owner's page: every user's videos today, their limit (the default or their own),
// unlimited, "Reset today's usage", the global default and the latest changes. The server checks the role (403).
import { useState } from "react";
import type { AdminDefaultBody, AdminQuotaBody, AdminUser, AdminUsers, ApiMessage } from "@contract";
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
  const send = async (path: string, body: AdminQuotaBody | AdminDefaultBody) => {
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
                  <tr><th>User</th><th>Today</th><th>Limit</th><th>Own limit</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {a.data.users.map((u) => (
                    <UserRow key={`${u.userId}:${u.daily}:${u.unlimited}`} u={u} send={send} />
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

function UserRow({ u, send }: { u: AdminUser; send: (path: string, body: AdminQuotaBody) => Promise<void> }) {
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
    </tr>
  );
}
