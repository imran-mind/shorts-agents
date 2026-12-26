// E47 S47.6 (#172): "Reading your idea". The lines show the real job's steps.
import { useEffect, useState } from "react";
import type { IdeaSet } from "@contract";
import { get, post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";

const WORK = {
  plan: { field: "job", heading: "Reading your idea", lines: ["Finding sources", "Picking the main points", "Planning your posts"] },
  story: { field: "storyJob", heading: "Writing your story", lines: ["Writing 12 scenes", "Checking the facts", "Planning the pictures"] },
  drafts: { field: "draftsJob", heading: "Writing your drafts", lines: ["Writing your drafts", "Preparing each platform", "Saving them"] },
} as const;
const EVERY = 800;

/** Starts the set's job (once), follows it, and hands the finished set back. */
export function Working({ set, kind, onSet }: { set: IdeaSet; kind: keyof typeof WORK; onSet: (s: IdeaSet) => void }) {
  const { field, heading, lines } = WORK[kind];
  const [job, setJob] = useState<IdeaSet["job"]>();
  const [failed, setFailed] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const follow = (s: IdeaSet) => {
      if (!live) return;
      setJob(s[field]);
      onSet(s); // every answer, so a later edit carries the current version
      if (s[field]?.status === "working") timer = setTimeout(() => get<IdeaSet>(`/api/app/sets/one?id=${encodeURIComponent(s.id)}`).then(follow, stop), EVERY);
    };
    const stop = (e: unknown) => live && setFailed(e instanceof Error ? e.message : String(e));
    setFailed("");
    post<IdeaSet>("/api/app/sets/job", { id: set.id, job: kind, retry: round > 0 }).then(follow, stop);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [set.id, kind, round]);
  const error = failed || (job?.status === "failed" ? job.error : "");
  return (
    <div id="c-working">
      <h2>{heading}</h2>
      <ul className="ulines" role="status">
        {lines.map((line, i) => (
          <li key={line}>
            <span>{line}</span>
            <b>{error ? "Stopped" : !job || i + 1 > job.step ? "Next" : i + 1 < job.step || job.status === "done" ? "Done" : "Working"}</b>
          </li>
        ))}
      </ul>
      {error ? (
        <>
          <p className="small err" role="alert">
            {error}
          </p>
          <Button main onClick={() => setRound(round + 1)}>
            Try again
          </Button>
        </>
      ) : (
        <p className="small">About a minute. You can leave now. We save it in Drafts and tell you when it is ready.</p>
      )}
    </div>
  );
}
