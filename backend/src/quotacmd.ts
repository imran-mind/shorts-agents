// E24 (issue #25): `quota …`, the owner's backup to Admin → Users (MongoDB with users). Every change is audited, as
// in the dashboard: the owner's settings keep who changed what, the old and new value, and when.
import type { Users } from "./lib/users.ts";
import type { Store } from "./lib/store.ts";
import { audited, limitFor, usageOf, validTimezone } from "./lib/quota.ts";

export const QUOTA_USAGE = `Usage:
  quota list                                   every user's videos today and limit
  quota set --email <email> --limit <n|default|unlimited>
  quota reset --email <email>                  today's videos stop counting
  quota default <n|none>                       the limit for everyone without their own`;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function audit(owner: Store, user: string, field: string, from: unknown, to: unknown, now: Date): Promise<void> {
  await owner.updateConfig((raw) => {
    const q = (raw.quota ??= {}) as { audit?: Parameters<typeof audited>[0] };
    q.audit = audited(q.audit ?? [], { at: now.toISOString(), by: "cli", user, field, from: String(from), to: String(to) });
  });
}

const setQuota = (store: Store, key: string, value: unknown) => store.updateConfig((raw) => void (((raw.quota ??= {}) as Record<string, unknown>)[key] = value));

/** Runs one `quota` command and returns what to print. */
export async function quotaCommand(args: string[], users: Users | null, owner: Store, env: NodeJS.ProcessEnv, now = new Date()): Promise<string> {
  if (!users) throw new Error("The daily quota is for several users: it needs MongoDB and login (MONGODB_URI, SMTP_*) in backend/.env");
  const [sub, ...rest] = args;
  const global = owner.cfg().quota;
  const byEmail = async (email: string | undefined) => {
    if (!email) throw new Error(QUOTA_USAGE);
    const a = (await users.accounts()).find((x) => x.email?.toLowerCase() === email.toLowerCase());
    if (!a) throw new Error(`No user with the email ${email}`);
    return { ...a, u: await users.forId(a.userId) };
  };
  switch (sub) {
    case "list": {
      const lines = [`Default: ${global.defaultDaily ?? "USER_DAILY_VIDEOS or 1"} a day · day ends at midnight ${validTimezone(global.timezone)}`];
      for (const a of await users.accounts()) {
        const u = await users.forId(a.userId);
        const q = usageOf(u.store, limitFor(u.owner, u.store.cfg().quota, global, env), { tz: validTimezone(global.timezone), now, refundFailed: global.refundFailed });
        lines.push(`${a.email ?? a.userId}${u.owner ? " (owner)" : ""}: ${q.used} today · ${q.limit === null ? "unlimited" : `limit ${q.limit}`}${u.store.cfg().quota.daily !== null ? " (own)" : ""}`);
      }
      return lines.join("\n");
    }
    case "set": {
      const t = await byEmail(flag(rest, "--email"));
      const v = flag(rest, "--limit") ?? "";
      const before = t.u.store.cfg().quota;
      if (v === "unlimited") {
        await setQuota(t.u.store, "unlimited", true);
        await audit(owner, t.email ?? t.userId, "unlimited", before.unlimited, true, now);
        return `${t.email}: unlimited`;
      }
      const daily = v === "default" ? null : /^\d+$/.test(v) && Number(v) <= 1000 ? Number(v) : undefined;
      if (daily === undefined) throw new Error(QUOTA_USAGE);
      await setQuota(t.u.store, "daily", daily);
      await audit(owner, t.email ?? t.userId, "daily", before.daily ?? "default", daily ?? "default", now);
      if (before.unlimited) {
        await setQuota(t.u.store, "unlimited", false);
        await audit(owner, t.email ?? t.userId, "unlimited", true, false, now);
      }
      return `${t.email}: ${daily === null ? "uses the default" : `${daily} a day`}`;
    }
    case "reset": {
      const t = await byEmail(flag(rest, "--email"));
      const at = now.toISOString();
      await audit(owner, t.email ?? t.userId, "reset", t.u.store.cfg().quota.resetAt ?? "never", at, now);
      await setQuota(t.u.store, "resetAt", at);
      return `${t.email}: today's usage reset`;
    }
    case "default": {
      const v = rest[0] ?? "";
      const n = v === "none" ? null : /^\d+$/.test(v) && Number(v) <= 1000 ? Number(v) : undefined;
      if (n === undefined) throw new Error(QUOTA_USAGE);
      await audit(owner, "everyone", "defaultDaily", global.defaultDaily ?? "default", n ?? "none", now);
      await setQuota(owner, "defaultDaily", n);
      return n === null ? "No daily limit by default" : `${n} video${n === 1 ? "" : "s"} a day by default`;
    }
    default:
      throw new Error(QUOTA_USAGE);
  }
}
