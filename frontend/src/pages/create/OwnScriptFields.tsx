// E42 (issue #112): "Use my own script" on Create: the creator's own words are the video's script. A live length
// estimate keeps it within a 120-second Short; the draft is kept in this browser until the video is made.
import { useEffect, useState } from "react";
import { cleanText, detectLanguage, estimateLine, estimateSeconds, lengthStatus, OWN_MAX_CHARS, problemOf, wordCount, type OwnLanguage } from "../../lib/ownScript.ts";

export type OwnLang = "auto" | OwnLanguage;
export interface OwnScriptDraft {
  text: string;
  title: string;
  language: OwnLang;
  /** E42 Phase 2 (S42.3): the video waits for your decision on each flagged claim (default on). */
  pauseForReview: boolean;
}

export const OWN_DRAFT_KEY = "shorts-agent.own-script.v1";
export const emptyOwnScript = (): OwnScriptDraft => ({ text: "", title: "", language: "auto", pauseForReview: true });

/** The draft saved in this browser (a refresh keeps it), or an empty one. */
export function loadOwnScript(): OwnScriptDraft {
  try {
    const v = JSON.parse(localStorage.getItem(OWN_DRAFT_KEY) ?? "null") as Partial<OwnScriptDraft> | null;
    if (v && typeof v.text === "string") return { text: v.text.slice(0, OWN_MAX_CHARS), title: String(v.title ?? "").slice(0, 120), language: v.language === "english" || v.language === "hinglish" ? v.language : "auto", pauseForReview: v.pauseForReview !== false };
  } catch {
    /* no storage or a broken value: start empty */
  }
  return emptyOwnScript();
}

/** What the server gets: cleaned text, the title (if any) and the language (auto = detected). */
export function ownScriptBody(d: OwnScriptDraft) {
  const text = cleanText(d.text);
  const language = d.language === "auto" ? detectLanguage(text) : d.language;
  const title = d.title.trim();
  return { text, language, pauseForReview: d.pauseForReview, ...(title ? { title } : {}) };
}

export function OwnScriptFields({ value, onChange }: { value: OwnScriptDraft; onChange(next: OwnScriptDraft): void }) {
  const [saved, setSaved] = useState(false);
  // Autosave: a pasted script is never lost on refresh.
  useEffect(() => {
    try {
      localStorage.setItem(OWN_DRAFT_KEY, JSON.stringify(value));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [value]);

  const text = cleanText(value.text);
  const language = value.language === "auto" ? detectLanguage(text) : value.language;
  const words = wordCount(text);
  const seconds = estimateSeconds(text, language);
  const status = lengthStatus(seconds, words);
  const problem = problemOf(status, seconds);
  const cls = status === "fits" ? "ok" : status === "tight" ? "warn" : status === "long" || status === "short" ? "err" : "small";

  return (
    <div id="own-fields" style={{ marginTop: 10 }}>
      <label htmlFor="own-title" className="small" style={{ display: "block" }}>Title (optional: made from the script if empty)</label>
      <input id="own-title" type="text" maxLength={120} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
      <label htmlFor="own-script" className="small" style={{ display: "block", marginTop: 10 }}>Your script</label>
      <textarea
        id="own-script"
        rows={10}
        maxLength={OWN_MAX_CHARS}
        placeholder={"Paste your script here. Example:\nDid you know your phone listens less than you think? Here is what the research says. Three checks take two minutes."}
        value={value.text}
        onChange={(e) => onChange({ ...value, text: e.target.value })}
        style={{ width: "100%", minHeight: 180 }}
      />
      <div className="bar" style={{ marginTop: 6, flexWrap: "wrap", gap: 8 }}>
        <label htmlFor="own-lang" className="small">Language</label>
        <select id="own-lang" value={value.language} onChange={(e) => onChange({ ...value, language: e.target.value as OwnLang })}>
          <option value="auto">Auto-detect ({language === "hinglish" ? "Hinglish" : "English"})</option>
          <option value="english">English</option>
          <option value="hinglish">Hinglish (हिन्दी)</option>
        </select>
      </div>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8 }}>
        <input id="own-pause" type="checkbox" checked={value.pauseForReview} onChange={(e) => onChange({ ...value, pauseForReview: e.target.checked })} />
        <span>Pause for review if issues are found: you decide on each flagged claim before the video goes on. Off: the video goes on and the fact-check report is on the draft.</span>
      </label>
      <p className={cls} id="own-estimate" role="status" style={{ marginTop: 6 }}>
        {estimateLine(seconds, words)}
      </p>
      {problem && (
        <p className="err small" id="own-problem">
          {problem}
        </p>
      )}
      <p className="small" id="own-saved">{saved && value.text ? "Draft saved in this browser." : ""}</p>
    </div>
  );
}
