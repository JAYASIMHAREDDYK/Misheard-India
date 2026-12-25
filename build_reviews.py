"""Refresh saved reviews without regenerating voices. Explicit runs use Sarvam credits."""
import json
import wave

from sarvamai import SarvamAI

from engine import DECK, ROOT, api_key, interpret, listen
from review import review

PUBLIC = ROOT / "public"


def save(path, result):
    check = result["review"]
    if check["unavailable"]:
        raise SystemExit(f"{path.stem} unavailable: {check['unavailable']}")
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(path.stem, result["gate"], check["gate"], check["clarity"], check["action"], flush=True)


def add_control(client, result):
    # Written reference for the first phrase. No destination is supplied.
    control = interpret(client, "भया, gate number 2 पे मत आना।", "hi-IN", with_review=True)
    if control["review"]["unavailable"]:
        raise SystemExit("Control analysis unavailable")
    result["control"] = control
    return result


def cutoff(client):
    # The Hindi speaker pauses here, before saying where to come.
    with wave.open(str(PUBLIC / "pickup.wav")) as src:
        path = PUBLIC / "cutoff.wav"
        with wave.open(str(path), "wb") as dst:
            dst.setparams(src.getparams())
            dst.writeframes(src.readframes(59200))
    result = listen(path.read_bytes(), with_review=True)
    save(path.with_suffix(".json"), add_control(client, result))


if __name__ == "__main__":
    if not api_key():
        raise SystemExit("Set SARVAM_API_KEY before building reviews.")
    client = SarvamAI(api_subscription_key=api_key())
    for item in DECK:
        name = item["code"]
        path = PUBLIC / ("pickup.json" if name == "hi-IN" else f"rounds/{name}.json")
        result = json.loads(path.read_text(encoding="utf-8"))
        result["review"] = review(client, result["transcript"], result["gate"])
        save(path, result)
    cutoff(client)
