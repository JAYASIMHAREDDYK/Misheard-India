"""Offline policy and integration tests, including saved upstream errors in meaning."""
import json
import unittest
from unittest.mock import Mock, patch

import engine
from review import GEMMA, PRISM, assess, review


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.chat = self.client.chat.completions_v2
        self.chat.return_value.choices = [Mock()]
        self.chat.return_value.choices[0].message.content = '{"gate":4}'
        self.decide = self.client.decisions.create
        self.decide.return_value.answers = {"clear_pickup": Mock(noul=0.9)}

    def test_rule_requires_two_identical_gates_and_clear_text(self):
        self.assertEqual(assess(4, 4, 0.80)["action"], "proceed")
        for a, b, score, reason in [
            (4, 4, 0.79, "ambiguous"), (2, 4, 1, "disagreement"),
            (None, 4, 1, "missing"), (None, None, 1, "missing"),
            (4, None, 1, "missing"), (4, 4, None, "ambiguous"),
        ]:
            result = assess(a, b, score)
            self.assertEqual(result["action"], "confirm")
            self.assertEqual(result["reason"], reason)

    def test_second_reader_does_not_see_primary_gate(self):
        text = "Meet at the fourth gate."
        result = review(self.client, text, 93)
        self.assertEqual(result["reason"], "disagreement")
        self.assertEqual(self.chat.call_args.kwargs["model"], "gemma4")
        self.assertEqual(self.chat.call_args.kwargs["messages"][1]["content"], text)
        self.assertNotIn("93", str(self.chat.call_args))
        self.assertEqual(self.decide.call_args.kwargs["model"], "sarvam-prism")
        self.assertEqual(self.decide.call_args.kwargs["state"], {"passenger_transcript": text})

    def test_empty_transcript_skips_both_calls(self):
        self.assertEqual(review(self.client, " ", None)["action"], "confirm")
        self.chat.assert_not_called()
        self.decide.assert_not_called()

    def test_failures_are_isolated(self):
        self.chat.side_effect = TimeoutError("internal error")
        result = review(self.client, "gate four", 4)
        self.assertEqual(result["unavailable"], [GEMMA])
        self.assertEqual(result["clarity"], 0.9)
        self.assertNotIn("internal error", str(result))
        self.chat.side_effect = None
        self.decide.return_value.answers["clear_pickup"].noul = float("nan")
        result = review(self.client, "gate four", 4)
        self.assertEqual(result["unavailable"], [PRISM])
        self.assertEqual(result["gate"], 4)
        self.assertEqual(result["action"], "confirm")

    def test_bad_model_output_is_distinct_from_abstention(self):
        for reply, missing in [('{"gate":null}', []), ('{"gate":false}', [GEMMA]),
                               ('{"gate":102}', [GEMMA]), ('unstructured', [GEMMA])]:
            self.chat.return_value.choices[0].message.content = reply
            result = review(self.client, "gate four", 4)
            self.assertEqual(result["unavailable"], missing)
            self.assertEqual(result["action"], "confirm")

    @patch("engine.api_key")
    @patch("engine.SarvamAI")
    def test_challenge_opts_in_lab_stays_unchanged(self, sdk, key):
        sdk.return_value = self.client
        data = (engine.ROOT / "public/pickup.wav").read_bytes()
        self.client.speech_to_text.transcribe.return_value.transcript = "Gate 4"
        self.client.chat.completions.return_value.choices = self.chat.return_value.choices
        self.assertNotIn("review", engine.listen(data))
        self.chat.assert_not_called()
        self.decide.assert_not_called()
        result = engine.listen(data, with_review=True)
        self.assertEqual(result["review"]["action"], "proceed")
        self.assertEqual(result["gate"], 4)

    def test_saved_reviews_match_policy(self):
        public = engine.ROOT / "public"
        cases = [public / "pickup.json", public / "cutoff.json"]
        cases.extend((public / "rounds").glob("*-IN.json"))
        self.assertEqual(len(cases), 11)
        for path in cases:
            saved = json.loads(path.read_text(encoding="utf-8"))
            for result in [saved, saved.get("control")] if path.stem == "cutoff" else [saved]:
                check = result["review"]
                self.assertEqual(check["unavailable"], [])
                self.assertEqual(check, assess(result["gate"], check["gate"], check["clarity"]))
        engine.validate((public / "cutoff.wav").read_bytes())
