// E25 S25.4: a notice on any screen of the new app when a video is ready or has stopped.
import { useEffect, useState } from "react";
import type { VideoNotice } from "@contract";
import { get } from "../api/client.ts";
import { Button } from "../ui/Button.tsx";
import { dashboardPath } from "../lib/paths.ts";
import { keptSeen, noticeKey } from "../lib/notices.ts";

const SEEN = "video-notices-seen";
const EVERY = 15_000;

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function VideoNotices() {
  const [items, setItems] = useState<VideoNotice[]>([]);
  const [seen, setSeen] = useState(readSeen);
  const keep = (next: string[]) => {
    localStorage.setItem(SEEN, JSON.stringify(next));
    setSeen(next);
  };
  useEffect(() => {
    let off = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = () =>
      get<{ items: VideoNotice[] }>("/api/app/notices")
        .then(
          (r) => {
            if (off) return;
            setItems(r.items);
            keep(keptSeen(readSeen(), r.items));
          },
          () => undefined,
        )
        .finally(() => {
          if (!off) timer = setTimeout(ask, EVERY);
        });
    void ask();
    return () => {
      off = true;
      clearTimeout(timer);
    };
  }, []);
  // The video's own screen already shows it.
  const open = new URLSearchParams(location.search).get("set");
  return (
    <div id="unotices" role="status">
      {items
        .filter((n) => n.setId !== open && !seen.includes(noticeKey(n)))
        .map((n) => (
          <p className={n.ready ? "band" : "band err"} key={n.id}>
            {n.ready ? "Your video is ready" : "Your video stopped"}: {n.title}{" "}
            <a href={`${dashboardPath("create")}?set=${encodeURIComponent(n.setId)}&step=check`} onClick={() => keep([...seen, noticeKey(n)])}>
              {n.ready ? "See it" : "See what to do"}
            </a>{" "}
            <Button onClick={() => keep([...seen, noticeKey(n)])}>Close</Button>
          </p>
        ))}
    </div>
  );
}
