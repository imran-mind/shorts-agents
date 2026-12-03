"""Kokoro voice with word timings for one episode.

Usage: python tts/voice.py <eNN> [--voice af_heart] [--gap 0.25] [--speed 1.15]

Reads the lines of <eNN> from src/scripts.json, speaks the left side of [spoken|SHOWN] markup,
and writes public/voice/<eNN>.wav plus src/timing/<eNN>.json:
  { words: [{ text, shown, start, end, line }], lines: [{ s, e }], duration }   (seconds)
Captions show `shown`. If Kokoro's timestamps are missing or don't line up for a line, that line
falls back to timing proportional to word length, and the fallback is reported.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SAMPLE_RATE = 24000
HEAD_PAD = 0.06  # seconds kept before the first word of a line
TAIL_PAD = 0.12  # seconds kept after the last sound of a line
VIDEO = Path(__file__).resolve().parent.parent
MARKUP = re.compile(r"\[([^\]|]*)\|([^\]]*)\]")


def norm(text: str) -> str:
    """Letters and digits only, lower case: what we compare when aligning words."""
    return "".join(ch for ch in text.lower() if ch.isalnum())


def spoken(line: str) -> str:
    return MARKUP.sub(lambda m: m.group(1), line)


def caption_words(line: str) -> list[dict]:
    """The line as words: `text` is what the voice says, `shown` what the captions show.

    "Your [A P I|API] call." -> Your/Your, A/API, P/"", I/"", call./call.
    Tokens with no letters or digits (a dash, an ellipsis) join the shown text of the word before.
    """
    units: list[dict] = []
    pos = 0
    pieces: list[tuple[str, str | None]] = []  # (spoken text, shown text or None for plain)
    for m in MARKUP.finditer(line):
        pieces.append((line[pos : m.start()], None))
        pieces.append((m.group(1), m.group(2)))
        pos = m.end()
    pieces.append((line[pos:], None))

    glue = False  # the previous piece ended without a space, so the next plain token sticks to it
    for text, shown in pieces:
        if shown is None:
            for i, tok in enumerate(re.split(r"(\s+)", text)):
                if not tok:
                    continue
                if tok.isspace():
                    glue = False
                    continue
                if (glue and units) or (not norm(tok) and units):
                    # Punctuation or a suffix stuck to the word before: it shows with that word.
                    holder = next(u for u in reversed(units) if u["shown"]) if any(u["shown"] for u in units) else units[-1]
                    holder["shown"] += tok
                    if norm(tok):
                        units[-1]["text"] += tok
                else:
                    units.append({"text": tok, "shown": tok})
                glue = True
        else:
            words = text.split()
            for j, w in enumerate(words):
                units.append({"text": w, "shown": shown if j == 0 else ""})
            glue = True
    return [u for u in units if norm(u["text"])] or units


def align(words: list[dict], tokens: list[tuple[str, float | None, float | None]]) -> list[tuple[float, float]] | None:
    """Start/end per word from Kokoro tokens (text, start, end), or None if they don't line up."""
    toks = [(norm(t), s, e) for t, s, e in tokens if norm(t)]
    out: list[tuple[float, float]] = []
    k = 0
    for w in words:
        target = norm(w["text"])
        got = ""
        start = end = None
        while k < len(toks) and len(got) < len(target):
            t, s, e = toks[k]
            if start is None:
                start = s
            got += t
            end = e
            k += 1
        if got != target or start is None or end is None:
            return None
        out.append((float(start), float(end)))
    return out


def proportional(words: list[dict], start: float, end: float) -> list[tuple[float, float]]:
    """Timing spread over [start, end] by word length: the fallback when alignment fails."""
    weights = [max(1, len(norm(w["text"]))) + 1 for w in words]
    total = sum(weights)
    out, t = [], start
    for wt in weights:
        d = (end - start) * wt / total
        out.append((t, t + d * 0.92))
        t += d
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("episode")
    ap.add_argument("--voice", default="af_heart")
    ap.add_argument("--gap", type=float, default=0.25, help="seconds of silence between lines")
    ap.add_argument("--speed", type=float, default=1.15, help="Kokoro speaking speed (1 = normal)")
    args = ap.parse_args()

    scripts = json.loads((VIDEO / "src" / "scripts.json").read_text(encoding="utf-8"))
    entry = scripts.get(args.episode)
    if not entry:
        print(f"{args.episode} is not in src/scripts.json", file=sys.stderr)
        return 1

    import warnings

    warnings.filterwarnings("ignore")
    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline

    pipeline = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
    gap = np.zeros(int(args.gap * SAMPLE_RATE), dtype=np.float32)
    audio: list[np.ndarray] = []
    offset = 0.0
    out_words: list[dict] = []
    spans: list[dict] = []
    fallbacks: list[int] = []

    for i, line in enumerate(entry["lines"]):
        words = caption_words(line)
        tokens: list[tuple[str, float | None, float | None]] = []
        line_audio: list[np.ndarray] = []
        chunk_offset = 0.0
        for result in pipeline(spoken(line), voice=args.voice, speed=args.speed):
            a = result.audio.numpy() if hasattr(result.audio, "numpy") else np.asarray(result.audio)
            for t in result.tokens or []:
                s = None if t.start_ts is None else t.start_ts + chunk_offset
                e = None if t.end_ts is None else t.end_ts + chunk_offset
                tokens.append((t.text, s, e))
            line_audio.append(a.astype(np.float32))
            chunk_offset += len(a) / SAMPLE_RATE
        clip = np.concatenate(line_audio) if line_audio else np.zeros(1, dtype=np.float32)
        length = len(clip) / SAMPLE_RATE

        times = align(words, tokens)
        if times is None:
            fallbacks.append(i)
            times = proportional(words, min(0.2, length), max(0.3, length - 0.15))
        else:
            # Trim Kokoro's silence before the first word and after the last sound of the line.
            last_sound = max((e for _, _, e in tokens if e is not None), default=times[-1][1])
            head = max(0.0, times[0][0] - HEAD_PAD)
            tail = min(length, max(last_sound, times[-1][1]) + TAIL_PAD)
            clip = clip[int(head * SAMPLE_RATE) : int(tail * SAMPLE_RATE)]
            times = [(s - head, e - head) for s, e in times]
            length = len(clip) / SAMPLE_RATE
        for w, (s, e) in zip(words, times):
            out_words.append({"text": w["text"], "shown": w["shown"], "start": round(offset + s, 3), "end": round(offset + e, 3), "line": i})
        spans.append({"s": round(offset + times[0][0], 3), "e": round(offset + times[-1][1], 3)})

        audio.append(clip)
        offset += length
        if i < len(entry["lines"]) - 1:
            audio.append(gap)
            offset += args.gap

    wav = VIDEO / "public" / "voice" / f"{args.episode}.wav"
    wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(wav, np.concatenate(audio), SAMPLE_RATE)
    timing = {"words": out_words, "lines": spans, "duration": round(offset, 3)}
    out = VIDEO / "src" / "timing" / f"{args.episode}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(timing, indent=1), encoding="utf-8")

    summary = {"episode": args.episode, "duration": timing["duration"], "words": len(out_words), "lines": len(spans), "fallbackLines": fallbacks}
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
