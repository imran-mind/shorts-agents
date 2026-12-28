// E58 S58.4 (#244): what every new video follows. The template is saved at once, the rest with Save.
import { useState } from "react";
import type { ApiMessage, AppSettings, PostPlatform, SettingsBody } from "@contract";
import { post } from "../../../api/client.ts";
import { PLATFORMS } from "../../../lib/status.ts";
import { templateName } from "../../../lib/templates.ts";
import { LoadError, Loading } from "../../../ui/states.tsx";
import { TemplateGallery } from "../../../ui/TemplateGallery.tsx";
import { useTemplates } from "../../profile/VideoTemplates.tsx";
import { CAPTIONS, THEMES } from "../Story.tsx";
import { SaveBar } from "./SaveBar.tsx";
import { useSettings } from "./useSettings.ts";

const LENGTHS = [[30, "30 seconds"], [45, "45 seconds"], [60, "60 seconds"], [90, "90 seconds"], [120, "2 minutes"]] as const;
const STYLES = [["clean", "Clean", "Clean, calm and clear"], ["energetic", "Energetic", "Energetic, fast cuts"], ["cinematic", "Cinematic", "Cinematic, slow and smooth"], ["storytelling", "Storytelling", "Storytelling, follows your voice"]] as const;

export function Video() {
  const f = useSettings<AppSettings["video"]>("video", (s) => s.video);
  if (f.failed) return <LoadError onRetry={f.load} />;
  if (!f.view || !f.value) return <Loading />;
  const v = f.value;
  const cards = (name: "theme" | "captions", legend: string, all: readonly (readonly [string, string, string])[]) => (
    <fieldset>
      <legend>{legend}</legend>
      <div className="uexamples">
        {all.map(([id, label, what]) => (
          <label key={id}>
            <span className={`uexample ${name}-${id}`} aria-hidden="true">
              Aa
            </span>
            <span>
              <input type="radio" name={name} checked={v[name] === id} onChange={() => f.edit({ [name]: id })} /> <b>{label}</b>
            </span>
            <span className="small">{what}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="ustack">
      <form
        id="u-video"
        className="ustack"
        onSubmit={(e) => {
          e.preventDefault();
          void f.save({ video: v });
        }}
      >
        <p>Every new video uses these. Videos you already made stay the same.</p>
        <label>
          <span>Length</span>
          <select value={v.seconds} onChange={(e) => f.edit({ seconds: Number(e.target.value) })}>
            {!LENGTHS.some(([n]) => n === v.seconds) && <option value={v.seconds}>{v.seconds} seconds</option>}
            {LENGTHS.map(([n, label]) => (
              <option key={n} value={n}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Aspect ratio</span>
          <select value={v.aspect} onChange={(e) => f.edit({ aspect: e.target.value as AppSettings["video"]["aspect"] })}>
            <option value="9:16">9:16 tall, Shorts and Reels</option>
            <option value="16:9">16:9 wide, YouTube and LinkedIn</option>
          </select>
        </label>
        <label>
          <span>Editing style</span>
          <select value={v.editStyle} onChange={(e) => f.edit({ editStyle: e.target.value })}>
            {STYLES.map(([id, , what]) => (
              <option key={id} value={id}>
                {what}
              </option>
            ))}
          </select>
        </label>
        {cards("theme", "Theme", THEMES)}
        {cards("captions", "Captions", CAPTIONS)}
        <fieldset>
          <legend>Post my videos to</legend>
          {(Object.keys(PLATFORMS) as PostPlatform[]).map((k) => (
            <label className="uline" key={k}>
              <input type="checkbox" checked={v.platforms.includes(k)} onChange={(e) => f.edit({ platforms: e.target.checked ? [...v.platforms, k] : v.platforms.filter((x) => x !== k) })} /> {PLATFORMS[k]}
            </label>
          ))}
          <p className="small">{v.platforms.length ? "Ticked for every new video. You can change it when you check a video." : "None ticked. You will pick each time you check a video."}</p>
        </fieldset>
        <SaveBar changed={f.changed} said={f.said} onUndo={f.undo} />
      </form>
      <Template />
    </div>
  );
}

function Template() {
  const list = useTemplates();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null | undefined>(undefined);
  const id = picked ?? list?.selected.template ?? null;
  return (
    <section id="u-template" className="ustack">
      <p>
        <b>Template:</b> {list ? templateName(list, id) : "…"}{" "}
        <button type="button" className="ulink" aria-expanded={open} onClick={() => setOpen(!open)}>
          Change
        </button>
        <br />
        <span className="small">Sets the story style, scenes and music</span>
      </p>
      {open && (
        <TemplateGallery
          list={list}
          id="utpl"
          category={category === undefined ? (list?.selected.category ?? null) : category}
          onCategory={setCategory}
          selected={id ?? list?.defaultTemplate ?? null}
          onUse={async (template) => {
            await post<ApiMessage>("/api/settings", { template } satisfies SettingsBody);
            setPicked(template);
            setOpen(false);
          }}
          layout="reel"
          language="english"
        />
      )}
    </section>
  );
}
