// E24 (issue #25): the daily video quota's words on the dashboard, in English and Hindi. Pure.
import type { DailyQuota } from "@contract";

const en = (n: number) => `${n} video${n === 1 ? "" : "s"}`;

/** The quota is used up (never for an unlimited user). */
export const quotaFull = (q: DailyQuota): boolean => q.limit !== null && q.used >= q.limit;

/** The banner, in English and Hindi. */
export function quotaBanner(limit: number): { en: string; hi: string } {
  return {
    en: `Your daily video quota is used up. You can create ${en(limit)} per day. Your quota resets at 12:00 AM IST. Need more? Contact the admin.`,
    hi: `आपका आज का वीडियो कोटा पूरा हो गया है। आप हर दिन ${limit} वीडियो बना सकते हैं। आपका कोटा रात 12:00 बजे (IST) फिर से शुरू होगा। और चाहिए? एडमिन से संपर्क करें।`,
  };
}

/** Next to Create: "1 of 1 videos left today"; "Unlimited" for the owner. */
export function quotaLine(q: DailyQuota): string {
  if (q.limit === null) return "Unlimited videos today";
  return `${q.remaining ?? 0} of ${q.limit} videos left today`; // as the issue words it: "1 of 1 videos left today"
}

/** Admin → Users: a limit as text ("Unlimited", "3 a day"). */
export const limitText = (limit: number | null): string => (limit === null ? "Unlimited" : `${limit} a day`);

/** The admin's limit field: "" = the default, "3" → 3; anything else is null (invalid). */
export function parseLimit(v: string): number | "default" | null {
  const t = v.trim();
  if (t === "") return "default";
  return /^\d+$/.test(t) && Number(t) <= 1000 ? Number(t) : null;
}
