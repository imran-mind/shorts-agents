// Issue #(profile accordion): a reusable collapsible section. Sections start closed (unless a deep link opens one),
// several can be open at once, and collapsing keeps what was typed (the content stays mounted once first opened).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface Accordion {
  isOpen(id: string): boolean;
  toggle(id: string): void;
  open(id: string): void;
  expandAll(): void;
  collapseAll(): void;
  register(id: string): void;
  unregister(id: string): void;
  setDirty(id: string, dirty: boolean): void;
  dirty: Record<string, boolean>;
}

const Ctx = createContext<Accordion | null>(null);

export function AccordionProvider({ initialOpen = null, children }: { initialOpen?: string | null; children: ReactNode }) {
  const [open, setOpenList] = useState<string[]>(() => (initialOpen ? [initialOpen] : []));
  // Sections register while rendering (a ref, so Expand all works as soon as the buttons show).
  const ids = useRef(new Set<string>());
  const [dirty, setDirtyMap] = useState<Record<string, boolean>>({});

  const register = useCallback((id: string) => void ids.current.add(id), []);
  const unregister = useCallback((id: string) => void ids.current.delete(id), []);
  const open1 = useCallback((id: string) => setOpenList((l) => (l.includes(id) ? l : [...l, id])), []);
  const toggle = useCallback((id: string) => setOpenList((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])), []);
  const expandAll = useCallback(() => setOpenList((l) => [...new Set([...l, ...ids.current])]), []);
  const collapseAll = useCallback(() => setOpenList([]), []);
  const setDirty = useCallback((id: string, d: boolean) => setDirtyMap((m) => (!!m[id] === d ? m : { ...m, [id]: d })), []);

  const anyDirty = Object.values(dirty).some(Boolean);
  // Leaving the page (reload, closing the tab) with unsaved edits asks first.
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  const value = useMemo<Accordion>(
    () => ({
      isOpen: (id) => open.includes(id),
      toggle,
      open: open1,
      expandAll,
      collapseAll,
      register,
      unregister,
      setDirty,
      dirty,
    }),
    [open, toggle, open1, expandAll, collapseAll, register, unregister, setDirty, dirty],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccordion(): Accordion {
  const a = useContext(Ctx);
  if (!a) throw new Error("useAccordion: needs an AccordionProvider");
  return a;
}

/** Expand all / Collapse all, for the top of the page. */
export function AccordionTools() {
  const a = useAccordion();
  return (
    <div className="acc-tools">
      <button type="button" id="acc-expand" onClick={a.expandAll}>Expand all</button>
      <button type="button" id="acc-collapse" onClick={a.collapseAll}>Collapse all</button>
    </div>
  );
}

/**
 * One collapsible section. `id` is its DOM id (prefix `acc-` so it never clashes with the section's own id inside).
 * The header is a button with aria-expanded and aria-controls; the body is a labelled region that is hidden (and
 * so not focusable or read) while closed. The body animates its height (~200 ms, none with reduced motion).
 */
export function CollapsibleSection({ id, title, summary, icon, status, children }: {
  id: string;
  title: string;
  summary?: ReactNode;
  icon?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  const a = useAccordion();
  const { register, unregister } = a;
  const isOpen = a.isOpen(id);
  register(id); // before the buttons can be clicked; unregistered on unmount below
  // Content mounts on first open only (lazy), then stays mounted so edits survive collapsing.
  const [wasOpen, setWasOpen] = useState(isOpen);
  useEffect(() => {
    if (isOpen) setWasOpen(true);
  }, [isOpen]);
  useEffect(() => {
    register(id);
    return () => unregister(id);
  }, [id, register, unregister]);

  const headId = `${id}-head`;
  const bodyId = `${id}-body`;
  return (
    <section className={`acc${isOpen ? " open" : ""}`} id={id} data-acc={id}>
      <h2 className="acc-h">
        <button type="button" id={headId} className="acc-btn" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => a.toggle(id)}>
          {icon && <span className="acc-ico" aria-hidden="true">{icon}</span>}
          <span className="acc-txt">
            <span className="acc-title">{title}</span>
            {summary && <span className="acc-sum">{summary}</span>}
          </span>
          {status}
          {a.dirty[id] && <span className="acc-badge">Unsaved</span>}
          <span className="acc-chev" aria-hidden="true" />
        </button>
      </h2>
      <div id={bodyId} role="region" aria-labelledby={headId} className="acc-body">
        <div className="acc-inner">{(isOpen || wasOpen) && children}</div>
      </div>
    </section>
  );
}
