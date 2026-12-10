// E23 (issue #23): the Video templates gallery: a searchable channel-category picker, the category's templates as
// cards (an animated style preview, name, description, tags, 9:16/16:9 badges, languages, Popular/New, warnings),
// and a detail view with what the template controls and "Use this template". Used by Video settings (the default)
// and Create (one video). The previews are drawn in CSS from the template's scene style: no video files to load.
import { SENSITIVE_TIP, isSensitiveCategory } from "../lib/safety.ts";
import { useState } from "react";
import type { TemplatesList, VideoTemplate } from "@contract";
import { categoryText, countLine, fitWarnings, galleryOf, ratios, searchCategories } from "../lib/templates.ts";
import { Button } from "./Button.tsx";

export interface GalleryProps {
  /** null while loading: skeleton cards. */
  list: TemplatesList | null;
  /** Prefix of every id in it ("tpl" in Video settings, "gen-tpl" on Create). */
  id: string;
  category: string | null;
  onCategory(id: string | null): void;
  /** The template in use (checkmark). */
  selected: string | null;
  onUse(id: string): void | Promise<void>;
  /** The user's own settings, for the warnings. */
  layout: string;
  language: string;
}

export function TemplateGallery({ list, id, category, onCategory, selected, onUse, layout, language }: GalleryProps) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  if (!list)
    return (
      <div className="tgrid" id={`${id}-grid`} aria-busy="true">
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="tcard skel" aria-hidden="true" />)}
      </div>
    );
  const cats = searchCategories(list.categories, search, category);
  const cat = list.categories.find((c) => c.id === category);
  const shown = galleryOf(list, category);
  const detail = shown.find((t) => t.id === open);
  return (
    <div className="tgallery">
      <div className="tcat">
        <label htmlFor={`${id}-cat`}>Channel category</label>
        <input id={`${id}-cat-search`} type="search" placeholder="Search categories (English or हिंदी)" aria-label="Search categories" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select id={`${id}-cat`} value={category ?? ""} onChange={(e) => (setOpen(null), onCategory(e.target.value || null))}>
          <option value="">{cats.length ? "Choose your channel category…" : "No category matches"}</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>{categoryText(c)}</option>
          ))}
        </select>
        {cat && <p className="small" id={`${id}-cat-about`}>{cat.description}{cat.own === 0 ? " Styles made for it are coming; the ones for every channel work now." : ""}</p>}
      </div>
      {isSensitiveCategory(category) && <p className="note warn" id={`${id}-care`}>{SENSITIVE_TIP}</p>}
      <p className="small" id={`${id}-count`}>{countLine(shown.length, cat)}</p>
      {detail && <Detail t={detail} id={id} selected={selected === detail.id} warnings={fitWarnings(detail, layout, language)} onUse={onUse} onClose={() => setOpen(null)} />}
      <ul className="tgrid" id={`${id}-grid`}>
        {shown.map((t) => (
          <Card key={t.id} t={t} selected={selected === t.id} warnings={fitWarnings(t, layout, language)} onOpen={() => setOpen(t.id)} />
        ))}
      </ul>
    </div>
  );
}

const Preview = ({ t, big = false }: { t: VideoTemplate; big?: boolean }) => (
  <div className={`tprev st-${t.style}${big ? " big" : ""}`} aria-hidden="true">
    <i className="a" />
    <i className="b" />
    <i className="c" />
    <span>{t.name}</span>
  </div>
);

function Card({ t, selected, warnings, onOpen }: { t: VideoTemplate; selected: boolean; warnings: string[]; onOpen(): void }) {
  return (
    <li className={`tcard${selected ? " on" : ""}${t.renders ? "" : " soon"}`} data-template={t.id}>
      <button type="button" className="topen" onClick={onOpen} aria-label={`${t.name}${selected ? " (selected)" : ""}: details`}>
        <Preview t={t} />
        {selected && <b className="tcheck" aria-hidden="true">✓</b>}
        <span className="tbadges">
          {!t.renders && <i className="tag soon">Coming soon</i>}
          {t.badges.map((b) => <i key={b} className={`tag ${b}`}>{b === "popular" ? "Popular" : "New"}</i>)}
          {t.universal && <i className="tag">Any channel</i>}
        </span>
        <span className="tname">{t.name}</span>
        <span className="small tdesc">{t.description}</span>
        <span className="ttags">
          {ratios(t).map((r) => <i key={r} className="tag lbadge">{r}</i>)}
          {t.tags.slice(0, 3).map((g) => <i key={g} className="tag">{g}</i>)}
        </span>
        <span className="small tlangs">{t.languages.map((l) => (l === "hinglish" ? "Hinglish" : "English")).join(" · ")}</span>
        {warnings.map((w) => <span key={w} className="small warn twarn">⚠ {w}</span>)}
      </button>
    </li>
  );
}

function Detail({ t, id, selected, warnings, onUse, onClose }: { t: VideoTemplate; id: string; selected: boolean; warnings: string[]; onUse(id: string): void | Promise<void>; onClose(): void }) {
  return (
    <section className="tdetail" id={`${id}-detail`} aria-label={`${t.name} details`}>
      <Preview t={t} big />
      <div>
        <h4>{t.name}{selected && <span className="ok"> ✓ In use</span>}</h4>
        <p>{t.description}</p>
        <p className="small">Layouts: {ratios(t).join(", ")} · Languages: {t.languages.map((l) => (l === "hinglish" ? "Hinglish" : "English")).join(", ")}</p>
        <h5>What it controls</h5>
        <ul className="small tcontrols">
          {t.controls.map((c) => <li key={c}>{c}</li>)}
        </ul>
        {warnings.map((w) => <p key={w} className="small warn">⚠ {w}: the video still renders in your layout and language.</p>)}
        <div className="bar">
          <Button main id={`${id}-use`} disabled={selected || !t.renders} title={t.renders ? undefined : "This style is coming soon"} action={async () => { await onUse(t.id); onClose(); }}>
            {t.renders ? (selected ? "In use" : "Use this template") : "Coming soon"}
          </Button>
          <button type="button" id={`${id}-close`} onClick={onClose}>Close</button>
        </div>
      </div>
    </section>
  );
}
