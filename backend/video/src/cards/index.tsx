// E49 S49.3 (#183): one picture for a post: the words on a card (or on the user's photo). Its own entry, apart from the
// video episodes. Chrome shapes every script and lays Arabic right to left (dir="auto").
import { useEffect, useRef, useState } from "react";
import { continueRender, delayRender, registerRoot, Still, useVideoConfig } from "remotion";

export type CardProps = {
  title: string;
  body?: string;
  name?: string;
  /** "2 / 5" on a page of a set. */
  page?: string;
  variant?: number;
  /** The user's own photo, as a data: URL. */
  photo?: string;
  tall?: boolean;
  /** The user's logo, as a data: URL. */
  logo?: string;
};

export const CARD = { width: 1080, height: 1350 };
const LOOKS = [
  { back: "#b8f5d0", ink: "#0b0b0b" },
  { back: "#0b0b0b", ink: "#ffffff" },
  { back: "#fff6d6", ink: "#1a1a1a" },
];
const FONTS = "'Noto Sans', 'Noto Sans Arabic', 'Noto Sans Devanagari', 'Noto Sans Bengali', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Thai', 'Noto Sans CJK SC', 'DejaVu Sans', sans-serif";
/** E61: Japanese and Korean have their own letter shapes: their CJK font comes first. */
const fontsFor = (text: string) => (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? `'Noto Sans', 'Noto Sans CJK JP', ${FONTS}` : /\p{Script=Hangul}/u.test(text) ? `'Noto Sans', 'Noto Sans CJK KR', ${FONTS}` : FONTS);

function Card({ title, body, name, page, variant = 0, photo, logo }: CardProps) {
  const look = photo ? { back: "#000000", ink: "#ffffff" } : LOOKS[variant % LOOKS.length]!;
  const { height } = useVideoConfig();
  const box = useRef<HTMLDivElement>(null);
  // Shrink the words until they fit, whatever the language (once the box has its size and the fonts are in).
  const [handle] = useState(() => delayRender("fit"));
  useEffect(() => {
    const fit = () => {
      const el = box.current!;
      if (!el.clientHeight) return void setTimeout(fit, 20);
      let size = 96;
      el.style.fontSize = `${size}px`;
      el.style.overflowWrap = "normal"; // a long word shrinks the text instead of being cut in two
      while (size > 28 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) el.style.fontSize = `${(size -= 4)}px`;
      if (el.scrollWidth > el.clientWidth + 1) el.style.overflowWrap = "anywhere"; // still too long at the smallest size
      continueRender(handle);
    };
    void document.fonts.ready.then(fit);
  }, [title, body, handle]);
  return (
    <div style={{ width: CARD.width, height, background: look.back, color: look.ink, fontFamily: fontsFor(`${title} ${body ?? ""}`), position: "relative" }}>
      {photo && <img src={photo} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover" }} />}
      {photo && title && <div style={{ position: "absolute", inset: 0, background: "linear-gradient(transparent 30%, rgba(0,0,0,0.75))" }} />}
      {logo && <img src={logo} style={{ position: "absolute", top: 36, right: 40, maxWidth: 160, maxHeight: 90, objectFit: "contain" }} />}
      <div ref={box} style={{ position: "absolute", left: 90, right: 90, top: 100, bottom: 170, display: "flex", flexDirection: "column", justifyContent: photo ? "flex-end" : "center", overflow: "hidden", wordBreak: /\p{Script=Hangul}/u.test(`${title} ${body ?? ""}`) ? "keep-all" : "normal" }}>
        <div dir="auto" style={{ fontWeight: 800, lineHeight: 1.2 }}>
          {title}
        </div>
        {body && (
          <div dir="auto" style={{ fontSize: "0.6em", lineHeight: 1.45, marginTop: "0.8em", whiteSpace: "pre-wrap" }}>
            {body}
          </div>
        )}
      </div>
      <div style={{ position: "absolute", left: 90, right: 90, bottom: 70, display: "flex", justifyContent: "space-between", fontSize: 34, fontWeight: 600 }}>
        <span dir="auto">{name}</span>
        <span>{page}</span>
      </div>
    </div>
  );
}

registerRoot(() => <Still id="Card" component={Card} width={CARD.width} height={CARD.height} defaultProps={{ title: "Title" } as CardProps} calculateMetadata={({ props }) => ({ height: props.tall ? 1920 : CARD.height })} />);
