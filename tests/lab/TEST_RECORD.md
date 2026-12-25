# Noise Lab Test Record (`lahari/noise-lab`)

Date: 2026-12-25  
Branch: `lahari/noise-lab` (fast-forwarded onto `origin/main` commit `c205676` before edits)  
Owned paths: `public/lab/`, `tests/lab/` (no shared files modified)

## Commands run

1. **Deterministic unit tests (pure mixing, SNR, outcome classification, review gating, JSON export)**
   ```sh
   node --test tests/lab/mix.test.mjs
   ```
   Result: **6 / 6 passed** (`203.98 ms`).
   - Deterministic sine-wave mixing matches `+10 dB` and `0 dB` SNR targets within `0.001 dB` without mutating input arrays.
   - Peak limiter prevents clipping when mixed peaks exceed `0.98` while preserving SNR ratio before quantization.
   - Rejects silent voice, silent traffic, empty inputs, short traffic, and non-finite (`NaN`) samples.
   - Real repository clips (`/pickup.wav`, `/traffic.wav`) produce exact `96,000`-sample variants with measured pre-quantization SNR matching targets within `0.01 dB`, zero NaNs, and peak ≤ `0.98`.
   - Outcome classification and summary messages cleanly separate `correct`, `wrong` (including rejected Gate 2), `unclear`, `error`, and `cancelled`; failures and cancellations are excluded from `evaluatedCount`.
   - Manual review is blocked until replay after a result returns, and JSON export matches the `LAHARI.md` contract with zero API keys, raw audio arrays, or PII.

2. **JavaScript syntax checks**
   ```sh
   node --check public/lab/lab.js
   node --check public/lab/mix.js
   ```
   Result: **Exit code 0** (no syntax errors).

3. **Real WAV mixing metrics (`/pickup.wav` + `/traffic.wav`, offset `0`, 16 kHz mono)**
   - `/pickup.wav`: `96,000` samples (`6.0 s`), RMS `0.117894`, peak `0.839233`.
   - `/traffic.wav` (first `96,000` samples): RMS `0.164653`.
   - **Clean audio**: `96,000` samples, untouched copy, scale `1.000000`, peak `0.839233`.
   - **Light traffic (`+10 dB` SNR, simulated)**: measured `10.000000 dB` pre-quantization, gain `0.226424`, scale `1.000000`, peak `0.885652`.
   - **Heavy traffic (`0 dB` SNR, simulated)**: measured `0.000000 dB` pre-quantization, gain `0.716015`, scale `1.127520`, peak before limiter `1.104969`, peak after limiter `0.980000`.

4. **Local HTTP route check (mock `/api/status` returning `{"live": false, "lab": true}`)**
   - `200 text/html` — `/lab/` (`5023` bytes)
   - `200 text/css` — `/lab/lab.css` (`12804` bytes)
   - `200 text/javascript` — `/lab/lab.js` (`24617` bytes)
   - `200 text/javascript` — `/lab/mix.js` (`20267` bytes)
   - `200 text/javascript` — `/audio.js` (`2749` bytes)
   - `200 audio/wav` — `/pickup.wav` (`192044` bytes)
   - `200 audio/wav` — `/traffic.wav` (`288044` bytes)
   - `200 application/json` — `/pickup.json` (`468` bytes)
   - `200 application/json` — `/api/status` (`{"live": false, "lab": true}`)

5. **Static contract audit**
   - **14 / 14 passed**: shared `../audio.js` import (`RATE`, `loadClip`, `listen`, `wav`), zero `innerHTML`, zero API key literals, `URL.revokeObjectURL` cleanup, `AbortController` cancellation, zero `/api/*` calls inside `init()`, link back to `/`, `:focus-visible` outline, mobile media query (`max-width: 600px`), `aria-live` regions, explicit simulated-traffic labeling, saved reference labeled as a past run, and no-city/accent-inference disclaimer.

## Known limitations / checks pending in a live environment

- **No `SARVAM_API_KEY` or `sarvamai` package installed in this environment**: live `POST /api/listen` inference could not be executed, so no live gate flip / hold-up result was recorded or fabricated. The saved clean reference in `/pickup.json` is shown separately as a past run only.
- **Automated Chrome browser session unavailable**: Chrome remote debugging (`DevToolsActivePort`) was not enabled on this machine, so interactive browser playback, visual screenshot capture, tab-focus inspection, and measured `375 px` `scrollWidth` check should be run before merging the PR.
- **Simulated traffic only**: `/traffic.wav` is synthetic audio mixed at offset `0`; do not infer anything about real street acoustics, any city, or any accent from this single clip.
