// S19.11 Delete Profile: the last thing on Profile. A user deletes their own account and everything kept for it,
// without asking us. The owner's account (the site itself) can't be deleted, so they don't see it.
import { useState } from "react";
import type { AccountDeleteBody, ApiMessage } from "@contract";
import { post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";

export function DeleteProfile() {
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const ready = typed.trim() === "DELETE";
  return (
    <section className="panel danger-zone" id="delete-profile" aria-labelledby="delete-h">
      <h2 id="delete-h">Delete profile</h2>
      <p className="warn-text">
        <b>Warning: this can't be undone.</b> Your account and everything kept for it are deleted from our database now: your profile and settings, your
        videos and their records, your keys, your YouTube connection (we also remove our access at Google), your cloned voices (deleted at the provider) and
        your LinkedIn posts. Videos already on your YouTube channel stay there.
      </p>
      <label htmlFor="delete-confirm">Type DELETE to confirm</label>
      <input id="delete-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" />
      <Button
        id="b-delete-profile"
        className="btn-danger"
        disabled={!ready}
        busyLabel="Deleting…"
        onClick={(e) => !confirm("Delete your profile and everything kept for it? This can't be undone.") && e.preventDefault()}
        action={async () => {
          try {
            await post<ApiMessage>("/api/account/delete", { confirm: "DELETE" } satisfies AccountDeleteBody);
            location.replace("/?deleted=1");
          } catch (x) {
            setMsg((x as Error).message);
          }
        }}
      >
        Delete my profile
      </Button>
      {msg && <p className="small err" id="delete-msg" role="status">{msg}</p>}
    </section>
  );
}
