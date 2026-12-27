// E52 (#203): after a sign-in elsewhere, back to the screen the user came from. Kept in a short-lived cookie; only a
// path of this dashboard is ever followed.
const NAME = "sg_back";

export const safeBack = (v: string | null | undefined): string | null => (v && v.length <= 300 && /^\/dashboard\/[A-Za-z0-9_\-/?=&.%]*$/.test(v) && !v.includes("//") ? v : null);

export const backCookie = (path: string | null, secure: boolean) => `${NAME}=${path ? encodeURIComponent(path) : ""}; Path=/api; Max-Age=${path ? 600 : 0}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;

export function readBack(cookies: string | undefined): string | null {
  const v = new RegExp(`(?:^|; )${NAME}=([^;]*)`).exec(cookies ?? "")?.[1];
  try {
    return safeBack(v ? decodeURIComponent(v) : null);
  } catch {
    return null;
  }
}

/** The saved screen with what happened added to its address. */
export const backWith = (path: string, key: "connected" | "notconnected", platform: string) => `${path}${path.includes("?") ? "&" : "?"}${key}=${platform}`;
