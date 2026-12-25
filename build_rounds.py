"""Prepare replayable synthetic cases. Only run explicitly, as this uses API credits."""
import argparse
from base64 import b64decode
import hashlib
import json

from sarvamai import SarvamAI

from engine import DECK, ROOT, OPTIONS, api_key, listen, validate

FOLDER = ROOT / "public/rounds"


def build(item, client):
    code = item["code"]
    model = item.get("model", "bulbul:v4-flash")
    source = {k: item[k] for k in ("script", "code", "speaker")}
    source["model"] = model
    path = FOLDER / f"{code}.wav"
    metadata = path.with_suffix(".json")
    if metadata.exists():
        saved = json.loads(metadata.read_text(encoding="utf-8"))
        if saved["source"] == source and path.exists() and saved["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest():
            print(code, "already prepared")
            return
    response = client.text_to_speech.convert(
        text=item["script"], language_code=code, speaker=item["speaker"],
        model=model, output_audio_codec="wav", speech_sample_rate=16000,
        request_options=OPTIONS,
    )
    clip = b64decode(response.audios[0])
    validate(clip)
    result = listen(clip, code, with_review=True)
    result.update(source=source, sha256=hashlib.sha256(clip).hexdigest())
    path.write_bytes(clip)
    metadata.write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(code, result["transcript"], "=>", result["gate"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("code", choices=["all"] + [entry["code"] for entry in DECK if "speaker" in entry])
    args = parser.parse_args()
    if not api_key():
        raise SystemExit("Set SARVAM_API_KEY before building samples.")
    client = SarvamAI(api_subscription_key=api_key())
    for item in DECK:
        if "speaker" in item and args.code in ("all", item["code"]):
            try:
                build(item, client)
            except Exception as exc:
                print(item["code"], type(exc).__name__, getattr(exc, "status_code", ""), flush=True)
                raise SystemExit(1)
