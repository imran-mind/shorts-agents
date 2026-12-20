// E23 (issue #23): Video settings → Video templates: the channel category and the template every new video follows.
// Saved at once (POST /api/settings { category } / { template }); a video already started keeps the one it has.
import { useEffect, useState } from "react";
import type { ApiMessage, Profile, SettingsBody, TemplatesList } from "@contract";
import { get, post } from "../../api/client.ts";
import { templateName } from "../../lib/templates.ts";
import { TemplateGallery } from "../../ui/TemplateGallery.tsx";

/** The templates list, loaded once (it changes only with a deploy). */
export function useTemplates(): TemplatesList | null {
  const [list, setList] = useState<TemplatesList | null>(null);
  useEffect(() => {
    let live = true;
    get<TemplatesList>("/api/templates").then((l) => live && setList(l), () => {});
    return () => void (live = false);
  }, []);
  return list;
}

export function VideoTemplates({ p }: { p: Profile }) {
  const list = useTemplates();
  const [choice, setChoice] = useState<{ category: string | null; template: string | null } | null>(null);
  const [msg, setMsg] = useState<{ text: string; cls: string } | null>(null);
  const [look, setLook] = useState(p.visualStyle);
  const now = choice ?? list?.selected ?? { category: null, template: null };
  const save = async (change: SettingsBody, next: typeof now) => {
    try {
      await post<ApiMessage>("/api/settings", change satisfies SettingsBody);
      setChoice(next);
      setMsg({ text: change.template ? `Saved: ${templateName(list!, change.template)} applies to new videos.` : "Saved.", cls: "ok" });
      return true;
    } catch (x) {
      setMsg({ text: `Not saved: ${(x as Error).message}`, cls: "bad" });
      return false;
    }
  };
  return (
    <section className="panel" id="vtpl" aria-labelledby="vtpl-h">
      <h3 id="vtpl-h">Video templates</h3>
      <p className="small">
        Pick your channel's category, then the style every new video follows: script tone, scenes and music.{" "}
        <b id="tpl-current">{list ? `In use: ${templateName(list, now.template)}${now.template ? "" : " (the default)"}` : ""}</b>
      </p>
      <p className="small warn" id="tpl-note">Applies to new videos. Existing videos won't change.</p>
      <TemplateGallery
        list={list}
        id="tpl"
        category={now.category}
        onCategory={(c) => void save({ category: c }, { ...now, category: c })}
        selected={now.template ?? list?.defaultTemplate ?? null}
        onUse={async (t) => void (await save({ template: t, ...(now.category ? { category: now.category } : {}) }, { ...now, template: t }))}
        layout={p.layout}
        language={p.language}
      />
      {list?.templates.find((t) => t.id === now.template)?.style === "ai_faceless_story" && (
        <div id="tpl-looks">
          <p className="small" id="tpl-looks-h">The look of the AI pictures</p>
          <div className="pills" role="group" aria-labelledby="tpl-looks-h">
            {p.visualStyles.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`pill${look === s.id ? " on" : ""}`}
                aria-pressed={look === s.id}
                onClick={async () => {
                  const before = look;
                  setLook(s.id); // shown at once; put back if the save fails
                  if (!(await save({ visualStyle: s.id }, now))) setLook(before);
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className={`small${msg ? ` ${msg.cls}` : ""}`} id="tpl-msg" role="status">{msg?.text ?? ""}</p>
    </section>
  );
}
