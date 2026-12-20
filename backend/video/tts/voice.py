"""Voice (Kokoro, or Google Text-to-Speech) with word timings for one episode.

Usage: python tts/voice.py <eNN> [--engine kokoro|google|fish|sarvam] [--voice af_heart] [--model s3-pro-free] [--lang en-IN]
       [--gap 0.25] [--speed 1.15] [--rate 1.0] [--parallel 4] [--no-cache]
       python tts/voice.py warm --warm <file> [the same voice options]   (speaks lines into the cache only)

Reads the lines of <eNN> from src/scripts/<eNN>.json, speaks the left side of [spoken|SHOWN] markup,
and writes public/voice/<eNN>.wav plus src/timing/<eNN>.json:
  { words: [{ text, shown, start, end, line }], lines: [{ s, e }], duration }   (seconds)
Captions show `shown`. If Kokoro's timestamps are missing or don't line up for a line, that line
falls back to timing proportional to word length, and the fallback is reported.
Google (needs GOOGLE_TTS_API_KEY) gives no word timestamps for Chirp voices: each line's pauses are
matched to its punctuation and words are spread by length between them (see pause_timing).
Fish Audio and Sarvam (E18) speak with the user's cloned voice (`--voice` is the provider's voice id; keys
FISH_AUDIO_API_KEY / SARVAM_API_KEY) and are timed the same way as Google.
S41.4: the cloud voices fetch up to --parallel lines at once (each line is timed on its own, then placed after the
ones before it, so the timestamps are exactly what one-by-one gives), and every engine keeps each line's raw audio
in tts/.cache (keyed by the engine, its settings and the spoken words), so a line said before with the same voice
(an edit, a retry, a fact-check rewrite of other lines) is not made or paid for again. --no-cache turns it off.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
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


CLOUD_KEYS = {"google": "GOOGLE_TTS_API_KEY", "fish": "FISH_AUDIO_API_KEY", "sarvam": "SARVAM_API_KEY"}
CLOUD_NAMES = {"google": "Google Text-to-Speech", "fish": "Fish Audio", "sarvam": "Sarvam"}


def to_mono_24k(data, sr: int):
    """Float32 mono samples at SAMPLE_RATE, from any decoded audio (linear resampling is fine for speech)."""
    import numpy as np

    data = data if data.ndim == 1 else data.mean(axis=1)
    data = data.astype(np.float32)
    if sr == SAMPLE_RATE or len(data) == 0:
        return data
    n = int(round(len(data) * SAMPLE_RATE / sr))
    return np.interp(np.linspace(0, len(data) - 1, n), np.arange(len(data)), data).astype(np.float32)


def api_error(body: bytes) -> str:
    """The readable part of an API's error body (Google, Fish and Sarvam each nest it differently)."""
    try:
        j = json.loads(body)
    except ValueError:
        return body.decode("utf-8", "replace")
    if not isinstance(j, dict):
        return str(j)
    err = j.get("error")
    if isinstance(err, dict):
        return str(err.get("message") or err)
    return str(j.get("message") or j.get("detail") or err or j)


def http_audio(engine: str, make_request, read_audio):
    """Calls a voice API with retries on busy/5xx answers; read_audio turns the response body into audio bytes."""
    import time
    import urllib.error
    import urllib.request

    name = CLOUD_NAMES[engine]
    for attempt in range(4):
        try:
            with urllib.request.urlopen(make_request(), timeout=90) as r:
                return read_audio(r.read(), r.headers.get("Content-Type", ""))
        except urllib.error.HTTPError as e:
            body = e.read() or b""
            msg = api_error(body)
            if e.code not in (429, 500, 502, 503, 504) or attempt == 3:
                hint = " (check the key in Profile → Audio settings)" if e.code in (401, 403) else " (no credit left on that account)" if e.code == 402 else ""
                raise SystemExit(f"{name} said HTTP {e.code}{hint}: {msg[:300]}")
        except urllib.error.URLError as e:
            if attempt == 3:
                raise SystemExit(f"{name} unreachable: {e.reason}")
        time.sleep(2 ** attempt)
    raise SystemExit(f"{name} failed")


def fish_line(text: str, voice: str, key: str, model: str, rate: float):
    """One line in the user's cloned voice from Fish Audio (POST /v1/tts, reference_id = the clone), as 24 kHz mono."""
    import io
    import urllib.request

    import soundfile as sf

    body = {"text": text, "reference_id": voice, "format": "wav", "sample_rate": SAMPLE_RATE, "latency": "normal", "prosody": {"speed": rate}}

    def request():
        return urllib.request.Request(
            "https://api.fish.audio/v1/tts",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}", "model": model},
        )

    wav = http_audio("fish", request, lambda b, _t: b)
    data, sr = sf.read(io.BytesIO(wav), dtype="float32")
    return to_mono_24k(data, sr)


SARVAM_MODEL = "bulbul:v4-flash"  # its built-in voices only work on this model (lib/voices.ts SARVAM_MODEL)


def sarvam_line(text: str, voice: str, key: str, lang: str, clone: bool, rate: float):
    """One line from Sarvam as 24 kHz mono: the user's cloned voice (POST /voices/clone with the voice id), or one of its
    built-in voices (POST /text-to-speech, bulbul:v4-flash). Both take JSON and answer with base64 audio."""
    import base64
    import io
    import urllib.request

    import soundfile as sf

    if clone:
        url, body = "https://api.sarvam.ai/voices/clone", {"voice_id": voice, "text": text[:1000], "language_code": lang}
    else:
        url = "https://api.sarvam.ai/text-to-speech"
        body = {
            "text": text[:2500], "language_code": lang, "model": SARVAM_MODEL, "speaker": voice, "pace": rate,
            "speech_sample_rate": SAMPLE_RATE, "output_audio_codec": "wav",
        }

    def request():
        return urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "api-subscription-key": key})

    def read(b: bytes, t: str) -> bytes:
        if "json" not in t:
            return b
        j = json.loads(b)
        audio = j.get("audio_b64") or j.get("audio") or (j.get("audios") or [None])[0]
        if not audio:
            raise SystemExit(f"Sarvam sent no audio: {str(j)[:200]}")
        return base64.b64decode(audio)

    wav = http_audio("sarvam", request, read)
    data, sr = sf.read(io.BytesIO(wav), dtype="float32")
    return to_mono_24k(data, sr)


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


CACHE = VIDEO / "tts" / ".cache"
CACHE_MAX_FILES = 4000  # about 2 GB of 10 s lines at most; the oldest go first
CACHE_VERSION = 1  # bump when the raw audio a line gives changes (a new model, new trimming before the cache)


def cache_key(engine: str, settings: dict, text: str) -> str:
    """The cache name of one line's raw audio: the engine, every setting that changes the sound, and the words."""
    blob = json.dumps({"v": CACHE_VERSION, "engine": engine, "settings": settings, "text": text}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:40]


def cache_get(key: str):
    """(samples, tokens or None) for a cached line, or None. Kokoro's word tokens are kept beside its audio."""
    wav = CACHE / f"{key}.wav"
    if not wav.exists():
        return None
    import soundfile as sf

    try:
        data, sr = sf.read(wav, dtype="float32")
    except Exception:
        return None
    if sr != SAMPLE_RATE:
        return None
    meta = CACHE / f"{key}.json"
    tokens = None
    if meta.exists():
        tokens = [tuple(t) for t in json.loads(meta.read_text(encoding="utf-8"))]
    os.utime(wav)  # recently used: kept longest
    return data, tokens


def cache_put(key: str, clip, tokens=None) -> None:
    """Saves one line's raw audio (and Kokoro's tokens), written to a temp name first so a reader never sees half."""
    import soundfile as sf

    CACHE.mkdir(parents=True, exist_ok=True)
    tmp = CACHE / f"{key}.{os.getpid()}.tmp.wav"
    sf.write(tmp, clip, SAMPLE_RATE, format="WAV")
    if tokens is not None:
        (CACHE / f"{key}.json").write_text(json.dumps(tokens), encoding="utf-8")
    os.replace(tmp, CACHE / f"{key}.wav")


def cache_prune(max_files: int = CACHE_MAX_FILES) -> int:
    """Removes the least recently used lines beyond max_files; returns how many went."""
    if not CACHE.exists():
        return 0
    wavs = sorted(CACHE.glob("*.wav"), key=lambda f: f.stat().st_mtime, reverse=True)
    gone = 0
    for f in wavs[max_files:]:
        for x in (f, f.with_suffix(".json")):
            try:
                x.unlink()
            except FileNotFoundError:
                pass
        gone += 1
    return gone


def in_order(items: list, work, parallel: int) -> list:
    """work(i, item) for every item, up to `parallel` at once, results in the items' order (the first error stops it)."""
    if parallel <= 1 or len(items) <= 1:
        return [work(i, x) for i, x in enumerate(items)]
    with ThreadPoolExecutor(max_workers=parallel) as pool:
        return list(pool.map(lambda ix: work(*ix), enumerate(items)))


class Kokoro:
    """Kokoro, loaded only when a line must be spoken (S42.5): with every line in the cache nothing is loaded."""

    def __init__(self):
        self.pipeline = None

    def __call__(self, text: str, **how):
        if self.pipeline is None:
            from kokoro import KPipeline

            self.pipeline = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
        return self.pipeline(text, **how)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("episode")
    ap.add_argument("--engine", choices=["kokoro", "google", "fish", "sarvam"], default="kokoro")
    ap.add_argument("--voice", default="af_heart", help="Kokoro voice, a Google voice name like en-IN-Chirp3-HD-Fenrir, or a cloned voice's id (fish, sarvam)")
    ap.add_argument("--model", default="s3-pro-free", help="Fish Audio model")
    ap.add_argument("--lang", default="en-IN", help="language code for Sarvam (en-IN, hi-IN)")
    ap.add_argument("--clone", action="store_true", help="Sarvam: --voice is the user's cloned voice id, not a built-in voice")
    ap.add_argument("--gap", type=float, default=0.25, help="seconds of silence between lines")
    ap.add_argument("--speed", type=float, default=1.15, help="Kokoro speaking speed (1 = normal)")
    ap.add_argument("--rate", type=float, default=1.0, help="Google speaking rate (1 = normal)")
    ap.add_argument("--parallel", type=int, default=4, help="cloud voices: lines fetched at once (S41.4)")
    ap.add_argument("--warm", default="", metavar="FILE", help="only speak the lines of this JSON file ({\"lines\": [...]}) into the cache; no episode file is written (S42.5)")
    ap.add_argument("--no-cache", action="store_true", help="make every line again (S41.4: lines are cached in tts/.cache)")
    args = ap.parse_args()

    script_file = VIDEO / "src" / "scripts" / f"{args.episode}.json"
    if args.warm:
        script_file = Path(args.warm)
    elif not re.fullmatch(r"e\d{2,}", args.episode) or not script_file.exists():
        print(f"{args.episode} has no script: src/scripts/{args.episode}.json is missing", file=sys.stderr)
        return 1
    entry = json.loads(script_file.read_text(encoding="utf-8"))

    import warnings

    warnings.filterwarnings("ignore")
    import numpy as np
    import soundfile as sf
    cloud_key = ""
    if args.engine in CLOUD_KEYS:
        cloud_key = os.environ.get(CLOUD_KEYS[args.engine], "")
        if not cloud_key:
            print(f"{CLOUD_KEYS[args.engine]} is not set: add it in Profile → Audio settings, or use --engine kokoro", file=sys.stderr)
            return 1
        pipeline = None
    else:
        pipeline = Kokoro()
    gap = np.zeros(int(args.gap * SAMPLE_RATE), dtype=np.float32)
    audio: list[np.ndarray] = []
    offset = 0.0
    out_words: list[dict] = []
    spans: list[dict] = []
    fallbacks: list[int] = []

    # S41.4: what changes a line's sound (never the key itself), for the cache name.
    settings = {"voice": args.voice, "rate": args.rate}
    if args.engine == "fish":
        settings["model"] = args.model
    elif args.engine == "sarvam":
        settings.update(lang=args.lang, clone=args.clone)
    elif args.engine == "kokoro":
        settings = {"voice": args.voice, "speed": args.speed}
    use_cache = not args.no_cache
    hits: list[int] = []  # lines taken from the cache (list.append is safe across the fetch threads)

    def cloud_clip(_i: int, line: str):
        """One line's raw audio from the cloud voice, or from the cache."""
        text = spoken(line)
        key = cache_key(args.engine, settings, text)
        hit = cache_get(key) if use_cache else None
        if hit is not None:
            hits.append(_i)
            return hit[0]
        if args.engine == "fish":
            clip = fish_line(text, args.voice, cloud_key, args.model, args.rate)
        elif args.engine == "sarvam":
            clip = sarvam_line(text, args.voice, cloud_key, args.lang, args.clone, args.rate)
        else:
            clip = google_line(text, args.voice, cloud_key, args.rate)
        if use_cache:
            cache_put(key, clip)
        return clip

    lines = entry["lines"]
    clips = in_order(lines, cloud_clip, max(1, args.parallel)) if pipeline is None else []

    for i, line in enumerate(lines):
        words = caption_words(line)
        if pipeline is None:
            clip = clips[i]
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
        key = cache_key(args.engine, settings, spoken(line))
        hit = cache_get(key) if use_cache else None
        if hit is not None and hit[1] is not None:
            hits.append(i)
            clip, tokens = hit[0], list(hit[1])
        else:
            tokens = []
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
            if use_cache:
                cache_put(key, clip, tokens)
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

    if args.warm:
        print(json.dumps({"warmed": len(spans), "cachedLines": len(hits)}))
        return 0

    wav = VIDEO / "public" / "voice" / f"{args.episode}.wav"
    wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(wav, np.concatenate(audio), SAMPLE_RATE)
    timing = {"words": out_words, "lines": spans, "duration": round(offset, 3)}
    out = VIDEO / "src" / "timing" / f"{args.episode}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(timing, indent=1), encoding="utf-8")

    if use_cache:
        cache_prune()
    summary = {
        "episode": args.episode, "duration": timing["duration"], "words": len(out_words), "lines": len(spans), "fallbackLines": fallbacks,
        "engine": args.engine, "voice": args.voice, "cachedLines": len(hits), "parallel": 1 if pipeline is not None else max(1, args.parallel),
    }
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
