// S45.2 (#156): the short message with Undo and Close. It lives in the shell, so it stays when the page changes;
// Undo restores the thing and goes back to the screen the user was on when it happened.
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { navigate } from "../app/router.ts";
import { Button } from "./Button.tsx";

export interface Undoable {
  text: string;
  undo: () => unknown;
}

const UndoContext = createContext<(u: Undoable) => void>(() => {});
export const useUndo = () => useContext(UndoContext);

export function UndoProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<(Undoable & { from: string; n: number }) | null>(null);
  const show = useCallback((u: Undoable) => setMsg((m) => ({ ...u, from: location.pathname + location.search, n: (m?.n ?? 0) + 1 })), []);
  return (
    <UndoContext.Provider value={show}>
      {children}
      {msg && (
        <div className="uundo" id="undo" role="status" key={msg.n}>
          <span>{msg.text}</span>
          <Button
            id="undo-btn"
            action={async () => {
              await msg.undo();
              navigate(msg.from);
              setMsg(null);
            }}
          >
            Undo
          </Button>
          <button type="button" id="undo-close" onClick={() => setMsg(null)}>
            Close
          </button>
        </div>
      )}
    </UndoContext.Provider>
  );
}
