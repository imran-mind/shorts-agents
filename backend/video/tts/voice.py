"""Voice (Kokoro, or Google Text-to-Speech) with word timings for one episode.

Usage: python tts/voice.py <eNN> [--engine kokoro|google] [--voice af_heart] [--gap 0.25] [--speed 1.15] [--rate 1.0]

Reads the lines of <eNN> from src/scripts/<eNN>.json, speaks the left side of [spoken|SHOWN] markup,
and writes public/voice/<eNN>.wav plus src/timing/<eNN>.json:
  { words: [{ text, shown, start, end, line }], lines: [{ s, e }], duration }   (seconds)
Captions show `shown`. If Kokoro's timestamps are missing or don't line up for a line, that line
falls back to timing proportional to word length, and the fallback is reported.
Google (needs GOOGLE_TTS_API_KEY) gives no word timestamps for Chirp voices: each line's pauses are
matched to its punctuation and words are spread by length between them (see pause_timing).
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


BREAK = re.compile(r"[,.;:?!—–-]$")


def breaks_after(words: list[dict]) -> list[int]:
    """Indices of words followed by punctuation (where the voice may pause); never the last word.

    A [spoken|SHOWN] group breaks after its last spoken word, since its punctuation sits on the shown text.
    """
    out = []
    for i in range(len(words) - 1):
        nxt = words[i + 1]
        if not nxt["shown"]:
            continue  # the group carries on
        j = i
        while j > 0 and not words[j]["shown"]:
            j -= 1
        if BREAK.search(words[j]["shown"]) or BREAK.search(words[i]["text"]):
            out.append(i)
    return out


def voiced_spans(clip, rate: int = SAMPLE_RATE, frame: float = 0.01, min_pause: float = 0.12) -> list[tuple[float, float]]:
    """Stretches of speech (seconds), split at silences of at least `min_pause`. Empty if all silent."""
    import numpy as np

    n = max(1, int(frame * rate))
    frames = len(clip) // n
    if frames == 0:
        return []
    rms = np.sqrt(np.mean(np.square(clip[: frames * n].reshape(frames, n).astype(np.float64)), axis=1))
    loud = rms > max(rms.max() * 0.06, 1e-4)
    spans: list[list[int]] = []
    for f, on in enumerate(loud):
        if not on:
            continue
        if spans and (f - spans[-1][1]) * frame < min_pause:
            spans[-1][1] = f + 1
        else:
            spans.append([f, f + 1])
    return [(s * frame, e * frame) for s, e in spans]


def pause_timing(words: list[dict], spans: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Word times for audio without timestamps (Google Chirp): pauses in the audio are matched to
    punctuation in the line (by how far into the line each falls), then words are spread by length
    inside each stretch of speech between matched pauses."""
    if not spans:
        return proportional(words, 0.0, 0.3)
    weights = [max(1, len(norm(w["text"]))) + 1 for w in words]
    total = sum(weights)
    frac, acc = [], 0
    for wt in weights:
        acc += wt
        frac.append(acc / total)
    talk = sum(e - s for s, e in spans)
    cuts: list[tuple[int, int]] = []  # (break word index, span index after the pause)
    brks = breaks_after(words)
    said, last = 0.0, -1
    for k in range(len(spans) - 1):
        said += spans[k][1] - spans[k][0]
        p = said / talk
        options = [b for b in brks if b > last and abs(frac[b] - p) < 0.12]
        if options:
            b = min(options, key=lambda b: abs(frac[b] - p))
            cuts.append((b, k + 1))
            last = b
    out: list[tuple[float, float]] = []
    first_word, first_span = 0, 0
    for b, span_after in [*cuts, (len(words) - 1, len(spans))]:
        start, end = spans[first_span][0], spans[span_after - 1][1]
        out += proportional(words[first_word : b + 1], start, end)
        first_word, first_span = b + 1, span_after
    return out


def google_line(text: str, voice: str, key: str, rate: float):
    """One line from Google Text-to-Speech as float32 samples at SAMPLE_RATE. Retries busy/5xx answers."""
    import base64
    import io
    import time
    import urllib.error
    import urllib.request

    import numpy as np
    import soundfile as sf

    body = {
        "input": {"text": text},
        "voice": {"languageCode": "-".join(voice.split("-")[:2]), "name": voice},
        "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": SAMPLE_RATE, "speakingRate": rate},
    }
    req = urllib.request.Request(
        "https://texttospeech.googleapis.com/v1/text:synthesize",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-Goog-Api-Key": key},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                wav = base64.b64decode(json.loads(r.read())["audioContent"])
            data, sr = sf.read(io.BytesIO(wav), dtype="float32")
            if sr != SAMPLE_RATE:
                raise RuntimeError(f"Google sent {sr} Hz audio, expected {SAMPLE_RATE}")
            return data if data.ndim == 1 else data.mean(axis=1).astype(np.float32)
        except urllib.error.HTTPError as e:
            msg = json.loads(e.read() or b"{}").get("error", {}).get("message", "")[:300]
            if e.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise SystemExit(f"Google Text-to-Speech said HTTP {e.code}: {msg}")
        except urllib.error.URLError as e:
            if attempt == 3:
                raise SystemExit(f"Google Text-to-Speech unreachable: {e.reason}")
        time.sleep(2 ** attempt)
    raise SystemExit("Google Text-to-Speech failed")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("episode")
    ap.add_argument("--engine", choices=["kokoro", "google"], default="kokoro")
    ap.add_argument("--voice", default="af_heart", help="Kokoro voice, or a Google voice name like en-IN-Chirp3-HD-Fenrir")
    ap.add_argument("--gap", type=float, default=0.25, help="seconds of silence between lines")
    ap.add_argument("--speed", type=float, default=1.15, help="Kokoro speaking speed (1 = normal)")
    ap.add_argument("--rate", type=float, default=1.0, help="Google speaking rate (1 = normal)")
    args = ap.parse_args()

    script_file = VIDEO / "src" / "scripts" / f"{args.episode}.json"
    if not re.fullmatch(r"e\d{2,}", args.episode) or not script_file.exists():
        print(f"{args.episode} has no script: src/scripts/{args.episode}.json is missing", file=sys.stderr)
        return 1
    entry = json.loads(script_file.read_text(encoding="utf-8"))

    import warnings

    warnings.filterwarnings("ignore")
    import numpy as np
    import soundfile as sf
    google_key = ""
    if args.engine == "google":
        import os

        google_key = os.environ.get("GOOGLE_TTS_API_KEY", "")
        if not google_key:
            print("GOOGLE_TTS_API_KEY is not set: add it to .env, or use --engine kokoro", file=sys.stderr)
            return 1
        pipeline = None
    else:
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
        if pipeline is None:
            clip = google_line(spoken(line), args.voice, google_key, args.rate)
            voiced = voiced_spans(clip)
            if voiced:
                head = max(0.0, voiced[0][0] - HEAD_PAD)
                tail = min(len(clip) / SAMPLE_RATE, voiced[-1][1] + TAIL_PAD)
                clip = clip[int(head * SAMPLE_RATE) : int(tail * SAMPLE_RATE)]
                voiced = [(s - head, e - head) for s, e in voiced]
            times = pause_timing(words, voiced)
            for w, (s, e) in zip(words, times):
                out_words.append({"text": w["text"], "shown": w["shown"], "start": round(offset + s, 3), "end": round(offset + e, 3), "line": i})
            spans.append({"s": round(offset + times[0][0], 3), "e": round(offset + times[-1][1], 3)})
            audio.append(clip.astype(np.float32))
            offset += len(clip) / SAMPLE_RATE
            if i < len(entry["lines"]) - 1:
                audio.append(gap)
                offset += args.gap
            continue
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

    summary = {"episode": args.episode, "duration": timing["duration"], "words": len(out_words), "lines": len(spans), "fallbackLines": fallbacks, "engine": args.engine, "voice": args.voice}
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
