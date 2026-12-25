import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from engine import LANGUAGES, validate
from scenarios import SCENARIOS
import speech

ROOT = Path(__file__).resolve().parents[1] / "public/scenes"


class SpeechTests(TestCase):
    def test_all_scenarios_match_replays(self):
        cards = json.loads((ROOT / "cards.json").read_text(encoding="utf-8"))
        self.assertEqual(len(cards), 9)
        for card, case in zip(cards, SCENARIOS):
            with self.subTest(scene=card["id"]):
                self.assertEqual([card[k] for k in ("id","title","code","question","options",
                                                   "answer","script","meaning","impact")], list(case))
                self.assertIn(card["code"], LANGUAGES)
                validate((ROOT / (card["id"] + ".wav")).read_bytes())
                self.assertTrue(card["transcript"])
                self.assertEqual(len(card["picks"]), 2)
                self.assertTrue(all(p in (0, 1, None) for p in card["picks"]))
                self.assertEqual(len(card["readings"]), 2)
                self.assertTrue(card["drift"]["english"] and card["drift"]["back"])

    @patch("speech.api_key")
    @patch("speech.SarvamAI")
    def test_silence_skips_every_downstream_call(self, sdk, key):
        client = sdk.return_value
        client.speech_to_text.transcribe.return_value.transcript = " "
        output = speech.analyze_voice((ROOT/"rail.wav").read_bytes(),"te-IN")
        self.assertEqual(output, {"transcript":""})
        client.chat.completions.assert_not_called()
        client.decisions.create.assert_not_called()
        client.text_to_speech.convert.assert_not_called()

    @patch("speech.api_key")
    @patch("speech.SarvamAI")
    @patch("speech.paraphrase")
    def test_voice_accepts_topics_beyond_pickups(self, paraphrase, sdk, key):
        client = sdk.return_value
        client.speech_to_text.transcribe.return_value.transcript = "मुझे नीला रंग पसंद है।"
        paraphrase.return_value = {"meaning":"I like blue.", "spoken":"मुझे नीला रंग पसंद है।"}
        client.decisions.create.return_value.answers.__getitem__.return_value.choice = "Other"
        client.text_to_speech.convert.side_effect = TimeoutError()
        result = speech.analyze_voice((ROOT/"payments.wav").read_bytes(),"hi-IN")
        self.assertEqual(result["primary"]["meaning"],"I like blue.")
        self.assertEqual(result["decision"]["topic"],"Other")
        self.assertIsNone(result["playback"])
        self.assertEqual({call.args[1] for call in paraphrase.call_args_list},{speech.LLM, speech.GEMMA})

    @patch("speech.api_key")
    @patch("speech.SarvamAI")
    @patch("speech.paraphrase")
    def test_reader_failure_keeps_other_output(self, paraphrase, sdk, key):
        def answer(client, model, text, code):
            if model == speech.LLM:
                raise TimeoutError()
            return {"meaning":"Pick up a parcel."}
        paraphrase.side_effect = answer
        client = sdk.return_value
        client.speech_to_text.transcribe.return_value.transcript = "Parcel"
        client.decisions.create.side_effect = TimeoutError()
        result = speech.analyze_voice((ROOT/"delivery.wav").read_bytes(),"bn-IN")
        self.assertIsNone(result["primary"])
        self.assertIsNone(result["decision"])
        self.assertIsNone(result["playback"])
        self.assertEqual(result["second"]["meaning"],"Pick up a parcel.")
        self.assertNotIn("match",client.decisions.create.call_args.kwargs["questions"])
