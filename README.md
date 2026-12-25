# Misheard India

Could a transcription error send your auto to the wrong gate? Listen to a Hinglish voice message, pick a gate and compare your decision with Sarvam’s. Inspect the transcript to see whether a wording change affected the pickup.

## Run locally

Use Python 3.11 or newer. From the project root on Linux or macOS run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

On Windows use `.venv\Scripts\python.exe` for both Python commands after creating the environment. Open [the local app](http://127.0.0.1:8079). Set the PORT environment variable to change the port.

The first round uses synthetic audio and a saved response from an actual Sarvam run. No key is needed for playback. For live runs, set `SARVAM_API_KEY` in your shell or a local `.env` file before starting the server. Never commit credentials. Each live analysis uses one Saaras v4 codemix request and, for nonempty transcripts, one Sarvam 105B Conversations request. These calls use your credits.

## What the result means

The driver must distinguish the rejected gate from the requested pickup. Only the transcript goes to the language model. The reference gate stays in the browser. A missing or unparseable model choice is shown as unsure. The result describes a single clip, not the accuracy of a language, city or accent.

Try your voice lets you record and preview up to 12 seconds of Hindi or Hinglish. Only Send to Sarvam or a live rerun uploads that audio. The local app processes clips in memory. Do not send personal details. The synthetic voice and traffic samples were created with Sound, and the illustration with imagegen.

## Team

- Jay works on `main` for the challenge, shared browser audio and backend.
- Lahari works on `lahari/noise-lab` for controlled noise experiments and JSON evidence export. See [the assignment and prompt](LAHARI.md).

This is a local development server. Keep it on loopback. A public deployment needs a production server and API usage controls.
