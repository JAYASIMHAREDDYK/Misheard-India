# Misheard India

[Play the live challenge on Vercel](https://misheard-india.vercel.app)

Can you hear the difference between ₹15,000 and ₹50,000? What happens when a platform changes halfway through an announcement? Compare what you hear with two AI models, or record your own message.

## Try the demo

- **Everyday challenges.** Nine short scenarios cover payments, rail travel, food orders, appointments, deliveries, phone digits, shopping, school and work. Each has one language and a verified answer key. The separate [auto pickup game](https://misheard-india.vercel.app/pickup/) offers ten more clips in ten languages.
- **Test your voice.** Choose a language and speak about any topic for up to 12 seconds, or preview a sample. After you choose Test with Sarvam, Saaras transcribes the recording. 105B and Gemma 4 independently paraphrase it. Prism classifies the topic and estimates whether the interpretations agree. Bulbul reads back 105B’s interpretation in the selected language. Compare against your intent and mark it accurate, partly right or wrong.
- **Model Arena.** Listen, vote on the two anonymous readings or choose a tie, then reveal their names. Their order is randomized.
- **Translation Drift.** Compare the transcript, Sarvam Translate's English translation and the translation back. In the Telugu rail example, check whether the train has arrived yet.
- **Insights.** The current browser tab remembers the latest answer and vote per scenario and counts voice ratings. Audio and transcripts never enter session storage. Pickup scores stay separate.

The scripted challenges and experiments replay synthetic audio and saved model responses. Each is an individual example, not a benchmark. Both readers can agree on a bad transcript. The app never carries out spoken requests.

## Run locally

Use Python 3.11 or newer. From the project root on Linux or macOS run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

On Windows use `.venv\Scripts\python.exe` for both Python commands after creating the environment. Open [the local app](http://127.0.0.1:8079). Set the PORT environment variable to change the port.

No key is needed for playback. For live runs, set `SARVAM_API_KEY` in your shell or a local `.env` file before starting the server. Never commit credentials. Each live pickup challenge uses one Saaras v4 codemix request. A nonempty transcript also uses one 105B Conversations request, one Gemma 4 request and one Prism request. These calls use your credits.

The free speech endpoint `POST /api/voice` accepts the same mono 16 kHz WAV format and language header as the pickup API. It uses the four services above plus a Bulbul request for spoken playback. If a reader, Prism or playback fails, available results remain visible. Use only your own speech, avoid personal information, and keep the 12-second limit in mind. Preview stays local. The server processes recordings in memory and passes data to Sarvam for inference.

The new examples live in [scenarios.py](scenarios.py). Run `.venv/bin/python build_scenarios.py` to prepare missing or changed cases with paid API calls. The script saves each WAV and its two picks, blind readings and round-trip translations in `public/scenes/`. Review any changes before committing.

## Auto pickup results

The driver must distinguish the rejected gate from the requested pickup. The readers receive the transcript without your pick, the answer key or each other’s predictions. The browser compares the inferred gate against the answer key after the model responds. A missing or unparseable model choice is shown as unsure. Each result describes a single scripted clip. The examples cannot establish accuracy across accents, languages or cities.

Try your voice lets you record and preview up to 12 seconds in your selected language. Only Send to Sarvam or a live rerun uploads that audio. The local app processes clips in memory. Do not send personal details. Sound generated the Hindi clip and traffic sample. Bulbul generated the other nine voices. The illustration was created with imagegen.

## When should the driver ask again?

[Gemma 4 on Token Factory](https://docs.sarvam.ai/api/token-factory/models/gemma-4-31b) independently extracts a gate from the same transcript as 105B. [Sarvam Prism](https://docs.sarvam.ai/api/token-factory/models/sarvam-prism) estimates whether the text identifies a single current pickup gate. The UI suggests asking again when a reader abstains, the gates disagree, Prism's clarity estimate falls below 80%, or a review service fails. The 80% threshold is a demo choice. All three models can share a transcription error.

Reveal a result and select **Hear how both readers missed a “don’t”**. This saved experiment cuts the original Hindi message at 3.7 seconds. The speaker rejects Gate 2 before naming the pickup. Both readers chose the rejected gate on the original transcript. Change only “मटाना” to “मत आना” and both abstain. Compare the two Prism estimates in the [saved result](public/cutoff.json). The control edits text by hand and does not retranscribe the audio. This unscored example shows why agreement alone cannot verify speech.

The challenge opts into this review with `X-Pickup-Review: 1`. Requests without it, including the Noise Lab, retain their original response and cost. If an optional service fails, the 105B result stays visible. Replaying the saved sessions uses no credits. Running `.venv/bin/python build_reviews.py` regenerates the transcript checks for all ten clips plus the cutoff experiment using paid calls. Review changes to the saved outputs before publishing.

## Play and verify

Choose a clip in Hindi, Telugu, Tamil, Marathi, Bengali, Gujarati, Kannada, Malayalam, Punjabi or Odia. Pick a gate or Unsure, then reveal the AI decision. Expand the transcript to compare it with the script and English meaning. Open Recap for the latest picks in this session. Replaying replaces the previous pick for that language. Personal recordings never enter the score.

Run `.venv/bin/python -m unittest discover -s tests` for offline tests. To create a new version of a Bulbul case, edit its script in [the deck](public/rounds/deck.json) and run `.venv/bin/python build_rounds.py te-IN` for Telugu or substitute another listed code. The builder skips matching samples, otherwise it uses Bulbul plus the four challenge calls. Review the resulting audio and script before publishing. The server accepts a language via the optional `X-Clip-Language` header on `POST /api/listen`. Omitting it keeps the original Hindi behavior for the Noise Lab.

[Checkpoint 1 answers and sketch](checkpoints/misheard-india-01.md)

## Team

- Jay works on `main` for the challenge, shared browser audio and backend.
- Lahari works on `lahari/noise-lab` for controlled noise experiments and JSON evidence export. See [the assignment and prompt](LAHARI.md).

## Deployment

The production app serves `public/` and runs `api/status.py`, `api/voice.py` and `api/listen.py` as Python functions on Vercel. Keep the local development server on loopback. Store `SARVAM_API_KEY` only in the Vercel production environment as a sensitive secret. Local credentials and private source recordings are excluded via `.vercelignore`.

Run `vercel deploy --prod` from the linked checkout to publish updates. Smoke-test a saved clip and a live rerun without signing in. The server limits analysis to 12 clips per minute per warm instance. This is not an account-wide spending cap. Public live requests consume the configured Sarvam credits.
