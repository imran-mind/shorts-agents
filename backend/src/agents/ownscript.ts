// E42 (issue #112): the first step of a video made from the creator's own script. No AI writes the script: the
// creator's words are it. This step cleans the text, checks it fits a 120-second Short, pins the language and
// splits it into the script's lines. The fact check (report only), safety, style and the video step follow.
import { cleanScriptText, checkOwnScript, detectLanguage, lengthProblem, ownScriptInputSchema, scriptFromText } from "../lib/ownscript.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";

export interface OwnScriptDeps {
  store: Pick<Store, "cfg">;
}

export async function run(state: Run, deps: OwnScriptDeps = { store: defaultStore }): Promise<void> {
  const parsed = ownScriptInputSchema.safeParse(state.ownScript);
  if (!parsed.success) throw new Error("This run has no script of its own: paste one on Create → Use my own script");
  const text = cleanScriptText(parsed.data.text);
  const language = parsed.data.language ?? detectLanguage(text);
  const check = checkOwnScript(text, deps.store.cfg().script.wordsPerSecond[language]);
  const problem = lengthProblem(check);
  if (problem) throw new Error(problem);

  const { slug, title, lines } = scriptFromText(text, parsed.data.title);
  // The creator's words are never changed here. The settings are pinned so later steps read the same language.
  state.ownScript = { text, title: parsed.data.title, language, seconds: check.seconds, words: check.words, pauseForReview: parsed.data.pauseForReview ?? true };
  state.settings = { language, targetSeconds: Math.min(170, Math.max(10, Math.round(check.seconds))) };
  state.script = { slug, title, lines, words: check.words };
  state.note(`own script: "${title}", ${lines.length} lines, ${check.words} words, about ${check.seconds} s (${language})`);
}
