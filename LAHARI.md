# Lahari · Noise Lab and evidence export

**Branch** `lahari/noise-lab` → pull request to `main`
**Repo** [JAYASIMHAREDDYK/misheard-india](https://github.com/JAYASIMHAREDDYK/misheard-india)

Jay owns the listening challenge, shared audio helpers, server, Sarvam calls and integration on `main`. Lahari owns the experiment at `/lab/`. The question for the lab is simple. **Does street noise send the auto to the wrong gate?**

## Start here

Use your own GitHub account and an authorized development key. Ask Jay for repository access if needed. In a fresh checkout on Linux or macOS, run

```sh
git clone https://github.com/JAYASIMHAREDDYK/misheard-india.git
cd misheard-india
git switch --track origin/lahari/noise-lab
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

For an existing checkout with a local branch, run `git fetch origin`, `git switch lahari/noise-lab`, then `git merge origin/main` from a clean working tree. On Windows use `.venv\Scripts\python.exe` in place of `.venv/bin/python`.

Create a local `.env` containing `SARVAM_API_KEY=` and enter your own key after the equals sign. Keep it out of Git, chat, screenshots and browser code. Run `.venv/bin/python server.py`. Open http://127.0.0.1:8079/lab/ after creating the page. The server will detect `public/lab/index.html` and the main page will show your link on refresh.

## Paste this prompt into your coding assistant

```text
I am Lahari, building the Noise Lab for Misheard India. Read LAHARI.md and public/audio.js. Verify I am on lahari/noise-lab before editing. Implement the lab now, exclusively inside public/lab/ and tests/lab/. Jay owns the shared code. Use plain HTML, CSS and ES modules, no new dependencies. Build a mobile-friendly page at /lab/ linked back to /. Match the main page typography, cream paper, dark ink, orange controls and audio motif. Focus on a single experiment, not an analytics dashboard.

Use the shared synthetic Hinglish auto pickup clip. The speaker rejects Gate 2 and requests Gate 4. Let me listen, then run a controlled test on the same recording with clean audio, light traffic (+10 dB SNR) and heavy traffic (0 dB SNR). Mix locally using the contract below. Every row must play the exact input it tests. Send each condition once, sequentially, via the shared listen() helper when I click Run. Show progress, cancel, retry just a failed row, and avoid duplicate requests. Don't call APIs on page load. If the key is missing allow audio previews and label live analysis unavailable. Never fabricate scores.

Show a plain-language outcome first, then allow transcript inspection. Separate a wrong gate, an unclear gate, a correct gate and a network failure. Say when the result holds up even in noise. Let me mark a result reviewed after replay. Export the evidence as JSON on demand. Include the complete inputs, SNR settings, model identifiers, returned values and human review states described in LAHARI.md. Keep audio local except for the explicit analysis requests. Do not infer anything about a city or accent from this sample.

Test with deterministic inputs and browser checks. Write a brief test record under tests/lab/. Commit only your owned paths and push to lahari/noise-lab. Never push to main or force push. Provide a PR summary with the result, checks and known limitations.
```

## Shared contract

From `public/lab/lab.js` use the existing functions directly

```js
import { RATE, loadClip, listen, wav } from "../audio.js";
const voice = await loadClip("/pickup.wav");
const traffic = await loadClip("/traffic.wav");
// On explicit Run, for each input Float32Array
const result = await listen(voice, controller.signal);
```

- `RATE` is 16000. Both files are single-channel synthetic audio. `wav(samples)` returns a WAV Blob for playback. Revoke old object URLs on reset.
- Take the first N traffic samples for N voice samples. Compute RMS over those full equal-length arrays including silence. Scale traffic by `rms(voice) / (rms(traffic) * 10 ** (snrDb / 20))`. Add to voice, then divide the sum by `max(1, peakAbsoluteValue / 0.98)`. Reject silent sources. Keep the clean samples untouched. Use the same traffic offset throughout.
- `GET /api/status` returns `{live,lab}`. Live means configured, not guaranteed availability. `listen` sends raw WAV to `POST /api/listen`. Each run uses up to three transcription calls and three chat calls. Server limit is 12 clips per minute. A failed request throws an Error. For cancellation pass an AbortController signal and stop scheduling. Already sent requests may still cost credits.
- Success returns `{transcript, gate, stt, llm, language, mode}`. Gate is an integer from 1 to 99 or null. Compare with 4 in the browser only. Render transcripts as text. Never supply the answer to the model. The clean reference in `/pickup.json` is a past run, not a live result.
- Export UTC timestamp, source filenames, expected gate, rejected gate, sample rate, mix formula/version, offset, SNR, per-row API results or errors, outcome and manual review status. Reference the two repository WAVs by path. No keys, raw recordings or personal information in reports.

## Acceptance checks

1. The three variants are playable without a key. Their lengths match. Measured SNR is within 0.1 dB of the targets before quantization. No clipping, NaNs or mutations.
2. Test correct, wrong, unclear, cancellation and server error. Keep failures out of the evaluated count. Show real outputs only in the UI.
3. Keyboard controls, visible focus, no horizontal scrolling at 375 px. Exported results match the screen.
4. In your PR include the commands you ran and a screenshot, plus one example of whether traffic changed the inferred gate. Label simulated traffic clearly.

## Publish from your checkout

```sh
git status --short --branch
git add -- public/lab tests/lab
git diff --cached --stat
git commit -m "Compare pickup outcomes under controlled traffic noise"
git push -u origin lahari/noise-lab
```

[Open the PR against main](https://github.com/JAYASIMHAREDDYK/misheard-india/compare/main...lahari/noise-lab?expand=1) when there are changes. Jay reviews and merges. If the API contract needs to change, agree on it before editing shared files.
