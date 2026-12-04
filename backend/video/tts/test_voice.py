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
