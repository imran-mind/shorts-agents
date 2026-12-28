// E58 S58.9 (#249): a copy of your posts, and delete your account (asks again first).
import { useState } from "react";
import type { AccountDeleteBody, ApiMessage } from "@contract";
import { post } from "../../../api/client.ts";
import { useAuth } from "../../../app/Auth.tsx";
import { ConfirmDialog } from "../../../ui/parts.tsx";

export function YourData() {
  const { me } = useAuth();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  return (
    <section id="u-data" className="ustack">
      <h3>Your data</h3>
      <p>
        <a className="ulinkbtn" href="/api/app/export" download>
          Download
        </a>
        <br />
        <span className="small">Get a copy of your videos and posts</span>
      </p>
      {me.email && (
        <p>
          <button type="button" className="danger" onClick={() => setAsking(true)}>
            Delete my account
          </button>
          <br />
          <span className="small">Removes your posts and connected accounts for good. Posts already on the platforms stay there.</span>
        </p>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        title="Delete your account?"
        text="Your posts, settings, voice and connected accounts are deleted for good. Posts already on the platforms stay there."
        action="Delete my account"
        danger
        onClose={() => setAsking(false)}
        onConfirm={() =>
          void post<ApiMessage>("/api/account/delete", { confirm: "DELETE" } satisfies AccountDeleteBody).then(
            () => location.replace("/?deleted=1"),
            (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
          )
        }
      />
    </section>
  );
}
