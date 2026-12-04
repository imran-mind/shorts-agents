// Telegram Bot API over fetch: notify, send the video with buttons, read updates (offset persisted).
// Only updates from TELEGRAM_CHAT_ID are accepted. The token never appears in errors or logs.
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { store as defaultStore, type Store } from "./store.ts";
import { retrying } from "./retry.ts";

export const MAX_VIDEO_BYTES = 49 * 1024 * 1024; // the Bot API's upload limit is 50 MB
export const MAX_CAPTION = 1024;

export type TgEvent =
  | { kind: "button"; data: string; callbackId: string; messageId?: number; chatId: string }
  | { kind: "text"; text: string; messageId: number; chatId: string };

export type Button = { text: string; data: string };

type Update = {
  update_id: number;
  message?: { message_id: number; chat: { id: number; first_name?: string; username?: string; title?: string }; text?: string };
  callback_query?: { id: string; data?: string; message?: { message_id: number; chat: { id: number } }; from?: { id: number } };
};

/**
 * Turns raw updates into events from my chat only. Button taps must come from my chat (the message's chat
 * and the user who tapped). `nextOffset` confirms every update seen, foreign ones included.
 */
export function parseUpdates(updates: Update[], chatId: string): { events: TgEvent[]; nextOffset: number | null; ignored: number } {
  const events: TgEvent[] = [];
  let ignored = 0;
  let last: number | null = null;
  for (const u of updates) {
    last = Math.max(last ?? 0, u.update_id);
    const m = u.message;
    const cb = u.callback_query;
    if (m && String(m.chat.id) === chatId && typeof m.text === "string") {
      events.push({ kind: "text", text: m.text, messageId: m.message_id, chatId });
    } else if (cb && cb.message && String(cb.message.chat.id) === chatId && (!cb.from || String(cb.from.id) === chatId) && cb.data) {
      events.push({ kind: "button", data: cb.data, callbackId: cb.id, messageId: cb.message.message_id, chatId });
    } else {
      ignored++;
    }
  }
  return { events, nextOffset: last === null ? null : last + 1, ignored };
}

/** Caption cut to Telegram's limit. */
export const fitCaption = (text: string) => (text.length <= MAX_CAPTION ? text : `${text.slice(0, MAX_CAPTION - 1)}…`);

export const keyboard = (rows: Button[][]) => JSON.stringify({ inline_keyboard: rows.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) });

export class TelegramMissing extends Error {
  constructor() {
    super("Telegram isn't set up: add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to .env (run `telegram-id` to find the chat ID)");
  }
}

export interface TelegramOptions {
  token?: string;
  chatId?: string;
  offset: Pick<Store["telegramOffset"], "get" | "set">;
  fetch?: typeof fetch;
}

export function createTelegram(opts: TelegramOptions) {
  const doFetch = opts.fetch ?? retrying(fetch, { retryWrites: true }); // a repeated message is harmless
  const configured = () => Boolean(opts.token && opts.chatId);

  async function call<T>(method: string, body: Record<string, unknown> | FormData): Promise<T> {
    if (!opts.token) throw new TelegramMissing();
    const init: RequestInit =
      body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    let res: Response;
    try {
      res = await doFetch(`https://api.telegram.org/bot${opts.token}/${method}`, init);
    } catch (e) {
      throw new Error(`Telegram ${method}: network error (${e instanceof Error ? e.message.replaceAll(opts.token, "***") : "unknown"})`);
    }
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    if (!json.ok) {
      const why = json.description ?? String(res.status);
      if (/can't send messages to the bot|chat not found/i.test(why))
        throw new Error(
          `Telegram ${method} failed: ${why}. TELEGRAM_CHAT_ID must be YOUR chat with the bot (not the bot's own ID): ` +
            "send the bot a message, run `npx tsx src/cli.ts telegram-id`, and put that ID in .env",
        );
      throw new Error(`Telegram ${method} failed: ${why}`);
    }
    return json.result as T;
  }

  const requireChat = () => {
    if (!configured()) throw new TelegramMissing();
    return opts.chatId as string;
  };

  return {
    configured,

    /** A plain message to my chat. Returns its message ID. */
    async notify(text: string): Promise<number> {
      const msg = await call<{ message_id: number }>("sendMessage", { chat_id: requireChat(), text: text.slice(0, 4000) });
      return msg.message_id;
    },

    /**
     * The video with a caption and buttons. Over 49 MB, the cover image goes instead (with a note), since the
     * Bot API can't upload larger files.
     */
    async sendVideo(file: string, caption: string, buttons: Button[][], cover?: string): Promise<{ messageId: number; asPhoto: boolean }> {
      const chat = requireChat();
      const tooBig = statSync(file).size > MAX_VIDEO_BYTES;
      if (tooBig && !cover) throw new Error(`${basename(file)} is over 49 MB and there's no cover image to send instead`);
      const form = new FormData();
      form.set("chat_id", chat);
      form.set("reply_markup", keyboard(buttons));
      if (tooBig) {
        form.set("caption", fitCaption(`${caption}\n\n(The video is over 49 MB; it's on the computer: ${file})`));
        form.set("photo", new Blob([readFileSync(cover as string)]), basename(cover as string));
        const msg = await call<{ message_id: number }>("sendPhoto", form);
        return { messageId: msg.message_id, asPhoto: true };
      }
      form.set("caption", fitCaption(caption));
      form.set("supports_streaming", "true");
      form.set("video", new Blob([readFileSync(file)], { type: "video/mp4" }), basename(file));
      const msg = await call<{ message_id: number }>("sendVideo", form);
      return { messageId: msg.message_id, asPhoto: false };
    },

    /** New events from my chat since the saved offset; the offset is saved so nothing is read twice. */
    async getUpdates(): Promise<{ events: TgEvent[]; ignored: number }> {
      const chat = requireChat();
      const updates = await call<Update[]>("getUpdates", { offset: opts.offset.get().offset, timeout: 0, allowed_updates: ["message", "callback_query"] });
      const { events, nextOffset, ignored } = parseUpdates(updates, chat);
      if (nextOffset !== null) opts.offset.set({ offset: nextOffset });
      return { events, ignored };
    },

    /** Stops the button's loading spinner, optionally with a short toast. */
    async answerCallback(callbackId: string, text?: string): Promise<void> {
      await call("answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) });
    },

    /** Chats that have messaged the bot (for `telegram-id`). Doesn't move the saved offset. */
    async chats(): Promise<{ id: string; name: string }[]> {
      const updates = await call<Update[]>("getUpdates", { timeout: 0, allowed_updates: ["message"] });
      const seen = new Map<string, string>();
      for (const u of updates) {
        const c = u.message?.chat;
        if (c) seen.set(String(c.id), c.title ?? c.first_name ?? c.username ?? "?");
      }
      return [...seen].map(([id, name]) => ({ id, name }));
    },
  };
}

export type Telegram = ReturnType<typeof createTelegram>;

/** The app's Telegram client from .env (read when called, after the CLI loads .env). */
export const telegramFromEnv = (store: Pick<Store, "telegramOffset"> = defaultStore) =>
  createTelegram({ token: process.env.TELEGRAM_BOT_TOKEN, chatId: process.env.TELEGRAM_CHAT_ID, offset: store.telegramOffset });
