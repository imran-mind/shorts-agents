"""Unit tests for voice.py's text logic (no Kokoro needed). Run: python -m unittest tts/test_voice.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from voice import align, caption_words, proportional, spoken  # noqa: E402


class CaptionWords(unittest.TestCase):
    def test_markup_speaks_left_and_shows_right(self):
        line = "Your [A P I|API]. call hit [nineteen eighty one|1981]!"
        self.assertEqual(spoken(line), "Your A P I. call hit nineteen eighty one!")
        words = caption_words(line)
        self.assertEqual([w["text"] for w in words], ["Your", "A", "P", "I", "call", "hit", "nineteen", "eighty", "one"])
        self.assertEqual([w["shown"] for w in words], ["Your", "API.", "", "", "call", "hit", "1981!", "", ""])

    def test_dashes_join_the_word_before(self):
        words = caption_words("Clunk — the door opens...")
        self.assertEqual([w["shown"] for w in words], ["Clunk—", "the", "door", "opens..."])


class Align(unittest.TestCase):
    def test_tokens_line_up_with_words(self):
        words = caption_words("You tap [A P I|API], don't you?")
        tokens = [("You", 0.2, 0.3), ("tap", 0.3, 0.5), ("A", 0.5, 0.6), ("P", 0.6, 0.7), ("I", 0.7, 0.8),
                  (",", 0.8, 0.85), ("don't", 0.85, 1.0), ("you", 1.0, 1.2), ("?", 1.2, 1.3)]
        self.assertEqual(align(words, tokens), [(0.2, 0.3), (0.3, 0.5), (0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.85, 1.0), (1.0, 1.2)])

    def test_split_tokens_join(self):
        self.assertEqual(align(caption_words("copy-paste"), [("copy", 0, 1), ("-", 1, 1), ("paste", 1, 2)]), [(0, 2)])

    def test_mismatch_or_missing_times_returns_none(self):
        self.assertIsNone(align(caption_words("one two"), [("one", 0, 1), ("three", 1, 2)]))
        self.assertIsNone(align(caption_words("one"), [("one", None, None)]))

    def test_proportional_fallback_covers_the_span_in_order(self):
        times = proportional(caption_words("a longer word"), 1.0, 2.0)
        self.assertEqual(len(times), 3)
        self.assertAlmostEqual(times[0][0], 1.0)
        self.assertTrue(all(a[0] < b[0] for a, b in zip(times, times[1:])))
        self.assertLessEqual(times[-1][1], 2.0)


if __name__ == "__main__":
    unittest.main()


class PauseTiming(unittest.TestCase):
    def test_breaks_follow_punctuation_and_groups(self):
        from voice import breaks_after
        words = caption_words("Your [A P I|API], then the docs. Why?")
        # After "I" (the API group ends with a comma) and after "docs."; never after the last word.
        self.assertEqual([words[i]["text"] for i in breaks_after(words)], ["I", "docs."])

    def test_voiced_spans_split_at_silence(self):
        import numpy as np
        from voice import SAMPLE_RATE, voiced_spans
        tone = lambda s: (0.3 * np.sin(np.arange(int(s * SAMPLE_RATE)) / 5)).astype(np.float32)
        quiet = lambda s: np.zeros(int(s * SAMPLE_RATE), dtype=np.float32)
        clip = np.concatenate([quiet(0.2), tone(0.5), quiet(0.05), tone(0.3), quiet(0.3), tone(0.4), quiet(0.1)])
        got = voiced_spans(clip)
        # A 50 ms dip is not a pause; 300 ms is.
        self.assertEqual(len(got), 2)
        self.assertAlmostEqual(got[0][0], 0.2, delta=0.02)
        self.assertAlmostEqual(got[0][1], 1.05, delta=0.02)
        self.assertAlmostEqual(got[1][0], 1.35, delta=0.02)

    def test_words_after_a_pause_start_after_it(self):
        from voice import pause_timing
        words = caption_words("You paste the code, and it runs fine")
        times = pause_timing(words, [(0.1, 1.0), (1.4, 2.4)])
        self.assertEqual(len(times), len(words))
        self.assertLessEqual(times[3][1], 1.0)  # "code," ends before the pause
        self.assertAlmostEqual(times[4][0], 1.4)  # "and" starts after it
        self.assertTrue(all(a[0] < a[1] <= b[0] for a, b in zip(times, times[1:])))

    def test_unmatched_pause_keeps_order_and_span(self):
        from voice import pause_timing
        words = caption_words("no punctuation here at all")
        times = pause_timing(words, [(0.0, 0.5), (0.9, 1.6)])
        self.assertAlmostEqual(times[0][0], 0.0)
        self.assertLessEqual(times[-1][1], 1.6)
        self.assertTrue(all(a[0] < b[0] for a, b in zip(times, times[1:])))


class ParallelAndCache(unittest.TestCase):
    """S41.4: cloud lines fetched at once give exactly the one-by-one timing; a line said before comes from the cache."""

    def setUp(self):
        import json
        import os
        import tempfile

        import voice

        self.voice = voice
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "src" / "scripts").mkdir(parents=True)
        lines = ["Your [A P I|API] leaks. Why?", "It only reads, then it writes.", "So check it twice."]
        (root / "src" / "scripts" / "e01.json").write_text(json.dumps({"lines": lines}), encoding="utf-8")
        self.saved = (voice.VIDEO, voice.CACHE, voice.google_line)
        voice.VIDEO, voice.CACHE = root, root / "tts" / ".cache"
        self.calls = []

        def fake_line(text, _voice, _key, _rate):
            import time

            import numpy as np

            self.calls.append(text)
            time.sleep(0.15)
            t = np.arange(int(0.08 * len(text) * voice.SAMPLE_RATE)) / voice.SAMPLE_RATE
            tone = (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
            pad = np.zeros(int(0.1 * voice.SAMPLE_RATE), dtype=np.float32)
            return np.concatenate([pad, tone, pad])

        voice.google_line = fake_line
        os.environ["GOOGLE_TTS_API_KEY"] = "test"
        self.root = root

    def tearDown(self):
        self.voice.VIDEO, self.voice.CACHE, self.voice.google_line = self.saved
        self.tmp.cleanup()

    def speak(self, *extra):
        import io
        import json
        from contextlib import redirect_stdout

        sys.argv = ["voice.py", "e01", "--engine", "google", "--voice", "en-IN-Chirp3-HD-Fenrir", *extra]
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(self.voice.main(), 0)
        timing = json.loads((self.root / "src" / "timing" / "e01.json").read_text(encoding="utf-8"))
        return json.loads(out.getvalue().strip().splitlines()[-1]), timing

    def test_parallel_timing_matches_one_by_one_and_is_faster(self):
        import time

        t0 = time.time()
        one, timing_one = self.speak("--parallel", "1", "--no-cache")
        serial = time.time() - t0
        t0 = time.time()
        many, timing_many = self.speak("--parallel", "4", "--no-cache")
        parallel = time.time() - t0
        self.assertEqual(timing_one, timing_many)
        self.assertEqual((one["parallel"], many["parallel"]), (1, 4))
        self.assertLess(parallel, serial)

    def test_cache_reuses_lines_and_only_new_words_are_made(self):
        import json

        first, timing = self.speak()
        self.assertEqual(first["cachedLines"], 0)
        self.assertEqual(len(self.calls), 3)
        again, timing_again = self.speak()
        self.assertEqual((again["cachedLines"], len(self.calls)), (3, 3))  # nothing made again
        self.assertEqual(timing, timing_again)
        script = self.root / "src" / "scripts" / "e01.json"
        script.write_text(json.dumps({"lines": ["Your [A P I|API] leaks. Why?", "It only reads.", "So check it twice."]}), encoding="utf-8")
        changed, _ = self.speak()
        self.assertEqual((changed["cachedLines"], self.calls[-1]), (2, "It only reads."))  # only the rewritten line
        # Another voice is another sound: nothing reused.
        other, _ = self.speak("--rate", "1.1")
        self.assertEqual(other["cachedLines"], 0)

    def test_warm_fills_the_cache_and_writes_no_episode(self):
        import json

        lines = self.root / "lines.json"
        lines.write_text((self.root / "src" / "scripts" / "e01.json").read_text(encoding="utf-8"), encoding="utf-8")
        sys.argv = ["voice.py", "warm", "--engine", "google", "--voice", "en-IN-Chirp3-HD-Fenrir", "--warm", str(lines)]
        self.assertEqual(self.voice.main(), 0)
        self.assertFalse((self.root / "src" / "timing" / "warm.json").exists())
        made, _ = self.speak()
        self.assertEqual((made["cachedLines"], len(self.calls)), (3, 3))

    def test_cache_names_hold_no_words_and_change_with_every_setting(self):
        k = self.voice.cache_key("google", {"voice": "v", "rate": 1.0}, "secret words")
        self.assertRegex(k, r"^[0-9a-f]{40}$")
        self.assertNotEqual(k, self.voice.cache_key("google", {"voice": "v", "rate": 1.1}, "secret words"))
        self.assertNotEqual(k, self.voice.cache_key("fish", {"voice": "v", "rate": 1.0}, "secret words"))

    def test_prune_keeps_the_most_recent(self):
        import os

        import numpy as np

        for n in range(5):
            self.voice.cache_put(f"k{n}", np.zeros(10, dtype=np.float32))
            os.utime(self.voice.CACHE / f"k{n}.wav", (n, n))
        self.assertEqual(self.voice.cache_prune(2), 3)
        self.assertEqual(sorted(f.name for f in self.voice.CACHE.glob("*.wav")), ["k3.wav", "k4.wav"])
