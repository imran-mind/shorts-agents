// S45.2 (#156): every shared part on one page, for the tests and a walk through by keyboard. Not in the menu.
import { useState } from "react";
import type { PublicFeatures } from "@contract";
import { PLATFORMS, POST_TYPES, STATUSES, type PlatformId, type PostTypeId, type StatusId } from "../../lib/status.ts";
import { PostTypeIcon } from "../../ui/icons.tsx";
import { ChoiceCard, ChoicePill, ConfirmDialog, Dropdown, PlatformTick, StatusBadge, Toggle } from "../../ui/parts.tsx";
import { Load } from "../../ui/states.tsx";
import { useUndo } from "../../ui/undo.tsx";

export function PartsPage() {
  const [choice, setChoice] = useState("one");
  const [ticked, setTicked] = useState<Partial<Record<PlatformId, boolean>>>({});
  const [length, setLength] = useState("short");
  const [captions, setCaptions] = useState(true);
  const [asking, setAsking] = useState(false);
  const [items, setItems] = useState(["First idea"]);
  const [loads, setLoads] = useState(0);
  const [typed, setTyped] = useState("");
  const undo = useUndo();
  const remove = () => {
    const before = items;
    setItems([]);
    undo({ text: "Idea deleted", undo: () => setItems(before) });
  };
  return (
    <section className="page band" data-page="parts" id="u-parts">
      <h1>Shared parts</h1>
      <div className="urowset">
        {["one", "two"].map((v) => (
          <ChoiceCard key={v} value={v} label={`Card ${v}`} selected={choice === v} onSelect={setChoice}>
            One sentence about it.
          </ChoiceCard>
        ))}
      </div>
      <div className="urowset">
        {["three", "four"].map((v) => (
          <ChoicePill key={v} value={v} label={`Pill ${v}`} selected={choice === v} onSelect={setChoice} />
        ))}
      </div>
      <div className="urowset">
        {(Object.keys(PLATFORMS) as PlatformId[]).map((p) => (
          <PlatformTick key={p} platform={p} connected={p !== "x"} checked={!!ticked[p]} onChange={(on) => setTicked({ ...ticked, [p]: on })} />
        ))}
      </div>
      <div className="urowset">
        {(Object.keys(POST_TYPES) as PostTypeId[]).map((t) => (
          <span key={t} className="upill">
            <PostTypeIcon type={t} /> {POST_TYPES[t]}
          </span>
        ))}
      </div>
      <div className="urowset">
        {(Object.keys(STATUSES) as StatusId[]).map((s) => (
          <StatusBadge key={s} status={s} />
        ))}
      </div>
      <div className="urowset">
        <Dropdown name="length" label="Length" value={length} options={[{ value: "short", label: "Short" }, { value: "long", label: "Long" }]} onChange={setLength} />
        <Toggle name="captions" label="Captions" checked={captions} onChange={setCaptions} />
      </div>
      <ul id="p-items">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      <div className="urowset">
        <button type="button" id="p-delete" disabled={!items.length} onClick={() => setAsking(true)}>
          Delete
        </button>
        <button type="button" id="p-load" onClick={() => setLoads(loads + 1)}>
          Load data
        </button>
      </div>
      <ConfirmDialog open={asking} title="Delete this idea?" text="You can undo it right after." action="Delete" danger onConfirm={remove} onClose={() => setAsking(false)} />
      <label className="udd">
        <span>Your words</span>
        <input id="p-typed" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </label>
      {loads > 0 && (
        <Load<PublicFeatures> key={loads} path="/api/config/public">
          {() => <p id="p-loaded">Loaded</p>}
        </Load>
      )}
    </section>
  );
}
