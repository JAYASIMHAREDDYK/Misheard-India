# Misheard India

Could a transcription error send your auto to the wrong gate? Listen to a pickup message in one of ten Indian languages, pick a gate and compare your decision with Sarvam’s. Inspect the transcript to see whether a wording change affected the pickup.

## Run locally

Use Python 3.11 or newer. From the project root on Linux or macOS run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

On Windows use `.venv\Scripts\python.exe` for both Python commands after creating the environment. Open [the local app](http://127.0.0.1:8079). Set the PORT environment variable to change the port.

All ten rounds use synthetic audio and saved responses from actual Sarvam runs. No key is needed for playback. For live runs, set `SARVAM_API_KEY` in your shell or a local `.env` file before starting the server. Never commit credentials. Each live analysis uses one Saaras v4 codemix request and, for nonempty transcripts, one Sarvam 105B Conversations request. These calls use your credits.

## What the result means

The driver must distinguish the rejected gate from the requested pickup. Only the transcript goes to the language model. The browser compares the inferred gate against the answer key after the model responds. A missing or unparseable model choice is shown as unsure. Each result describes a single scripted clip. The examples cannot establish accuracy across accents, languages or cities.

Try your voice lets you record and preview up to 12 seconds in your selected language. Only Send to Sarvam or a live rerun uploads that audio. The local app processes clips in memory. Do not send personal details. Sound generated the Hindi clip and traffic sample. Bulbul generated the other nine voices. The illustration was created with imagegen.

## Play and verify

Choose a clip in Hindi, Telugu, Tamil, Marathi, Bengali, Gujarati, Kannada, Malayalam, Punjabi or Odia. Pick a gate or Unsure, then reveal the AI decision. Expand the transcript to compare it with the script and English meaning. Open Recap for the latest picks in this session. Replaying replaces the previous pick for that language. Personal recordings never enter the score.

Run `.venv/bin/python -m unittest discover -s tests` for offline tests. To create a new version of a Bulbul case, edit its script in [the deck](public/rounds/deck.json) and run `.venv/bin/python build_rounds.py te-IN` for Telugu or substitute another listed code. The builder skips matching samples, otherwise it uses Bulbul, Saaras and 105B credits. Review the resulting audio and script before publishing. The server accepts a language via the optional `X-Clip-Language` header on `POST /api/listen`. Omitting it keeps the original Hindi behavior for the Noise Lab.

[Checkpoint 1 answers and sketch](checkpoints/misheard-india-01.md)

## Team

- Jay works on `main` for the challenge, shared browser audio and backend.
- Lahari works on `lahari/noise-lab` for controlled noise experiments and JSON evidence export. See [the assignment and prompt](LAHARI.md).

This is a local development server. Keep it on loopback. A public deployment needs a production server and API usage controls.
