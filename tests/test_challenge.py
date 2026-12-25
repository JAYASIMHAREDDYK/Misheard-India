"""Offline checks. No Sarvam credentials or outbound requests required."""
import hashlib
import json
import unittest
from unittest.mock import patch

import engine


class ChallengeTests(unittest.TestCase):
    def test_all_rounds_are_playable(self):
        self.assertEqual(len(engine.DECK), 10)
        self.assertEqual(len(engine.LANGUAGES), 10)
        for item in engine.DECK:
            with self.subTest(code=item["code"]):
                self.assertEqual(len(set(item["choices"])), 2)
                self.assertIn(item["gate"], item["choices"])
                stem = "rounds/" + item["code"] if "speaker" in item else "pickup"
                path = engine.ROOT / "public" / stem
                audio = path.with_suffix(".wav").read_bytes()
                engine.validate(audio)
                saved = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
                self.assertEqual(saved["language"], item["code"])
                self.assertTrue(saved["transcript"].strip())
                if "speaker" in item:
                    self.assertEqual(saved["source"]["script"], item["script"])
                    self.assertEqual(saved["source"]["speaker"], item["speaker"])
                    self.assertEqual(saved["sha256"], hashlib.sha256(audio).hexdigest())

    @patch("engine.api_key")
    @patch("engine.SarvamAI")
    def test_language_routing_and_blind_gate_inference(self, sdk, _key):
        data = (engine.ROOT / "public/pickup.wav").read_bytes()
        client = sdk.return_value
        stt = client.speech_to_text.transcribe
        chat = client.chat.completions
        stt.return_value.transcript = "నేను రెండో గేటు దగ్గర ఉన్నాను."
        chat.return_value.choices[0].message.content = '{"gate":2}'
        result = engine.listen(data, "te-IN")
        self.assertEqual(stt.call_args.kwargs["language_code"], "te-IN")
        self.assertEqual(result["gate"], 2)
        system, user = chat.call_args.kwargs["messages"]
        self.assertIn("Telugu", system["content"])
        self.assertEqual(user["content"], stt.return_value.transcript)
        self.assertNotIn("2", system["content"])

    @patch("engine.api_key")
    @patch("engine.SarvamAI")
    def test_default_hindi_for_lab_and_empty_audio_result(self, sdk, _key):
        data = (engine.ROOT / "public/pickup.wav").read_bytes()
        client = sdk.return_value
        client.speech_to_text.transcribe.return_value.transcript = "  "
        result = engine.listen(data)
        self.assertIsNone(result["gate"])
        self.assertEqual(result["language"], "hi-IN")
        client.chat.completions.assert_not_called()

    def test_no_guess_on_invalid_reply(self):
        for text in ['{"gate":true}', '{"gate":100}', '{"gate":null}', '[]', None, "gate 9"]:
            self.assertIsNone(engine.gate_from_reply(text))
        self.assertEqual(engine.gate_from_reply('```json\n{"gate":8}\n```'), 8)

    def test_invalid_recording(self):
        with self.assertRaises(ValueError):
            engine.validate(b"not audio")
        with self.assertRaises(ValueError):
            engine.validate((engine.ROOT / "public/pickup.wav").read_bytes()[:100])
