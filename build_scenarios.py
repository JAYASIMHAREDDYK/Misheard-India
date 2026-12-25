"""Build the synthetic listening deck once using Sarvam credits. Existing rounds are reused."""
import json
from pathlib import Path
from scenarios import SCENARIOS
from speech import GEMMA, LLM, VOICES, paraphrase, solve, synthesize
from engine import api_key, validate
from sarvamai import SarvamAI

FOLDER = Path(__file__).resolve().parent / "public" / "scenes"


def build(client):
    FOLDER.mkdir(exist_ok=True)
    cards = []
    for slug, title, code, question, options, answer, script, meaning, impact in SCENARIOS:
        source = dict(id=slug, title=title, code=code, question=question, options=options,
                      answer=answer, script=script, meaning=meaning, impact=impact,
                      voice=list(VOICES[code]))
        path = FOLDER / (slug + ".wav")
        cache = FOLDER / "cards.json"
        prior = json.loads(cache.read_text(encoding="utf-8")) if cache.exists() else []
        saved = next((r for r in prior if all(r.get(k)==v for k,v in source.items())), None)
        if saved and path.exists() and "readings" in saved:
            cards.append(saved)
            continue
        print("Building", slug, flush=True)
        if saved and path.exists():
            result = saved
        else:
            clip = synthesize(client, script, code)
            validate(clip)
            result = solve(client, clip, code, question, options)
            path.write_bytes(clip)
        result["readings"] = [paraphrase(client, model, result["transcript"], code)["meaning"]
                              for model in (LLM, GEMMA)]
        print(result["readings"], flush=True)
        cards.append({**source, **result})
        cache.write_text(json.dumps(cards+[r for r in prior if r["id"] not in {c["id"] for c in cards}],
                                    ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    if not api_key():
        raise SystemExit("Missing SARVAM_API_KEY")
    try:
        build(SarvamAI(api_subscription_key=api_key()))
    except Exception as e:
        print(type(e).__name__, getattr(e,"status_code",None))
        raise SystemExit(1)
