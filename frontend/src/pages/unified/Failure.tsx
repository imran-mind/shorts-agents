// E54 S54.6 (#222): why a post did not go out, and the one thing to do about it.
import { useState } from "react";
import type { AppPost } from "@contract";
import { post as send } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";

const PLATFORMS = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;

export function Failure({ post, onChange }: { post: AppPost; onChange(next: AppPost): void }) {
  const [error, setError] = useState("");
  const retry = async () => {
    setError("");
    try {
      onChange(await send<AppPost>("/api/app/posts/retry", { id: post.id, version: post.version }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      {post.deliveries
        .filter((d) => d.state === "failed")
        .map((d) => (
          <span className="small" key={d.platform}>
            {PLATFORMS[d.platform]}: {d.reason ?? "It did not go out"}{" "}
            {d.action === "connect" ? (
              <a href={dashboardPath("accounts", { from: `${location.pathname}${location.search}` })}>Connect {PLATFORMS[d.platform]} again</a>
            ) : d.action === "edit" ? (
              <a href={dashboardPath("posts", { post: post.id })}>Change the post</a>
            ) : null}
          </span>
        ))}
      <button type="button" className="ulink" onClick={() => void retry()}>
        {post.deliveries.some((d) => d.action === "check") ? "I checked, post it" : "Try again"}
      </button>
      {error && <span className="err">{error}</span>}
    </>
  );
}
