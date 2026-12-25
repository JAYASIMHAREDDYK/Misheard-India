import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  EXPECTED_GATE,
  MIX_FORMULA,
  MIX_FORMULA_VERSION,
  PEAK_CEILING,
  REJECTED_GATE,
  SAMPLE_RATE,
  SOURCES,
  TRAFFIC_OFFSET_SAMPLES,
  buildExportPayload,
  buildVariants,
  classifyRow,
  createInitialRow,
  exportFilename,
  isAbortError,
  markRowReplayed,
  mixAtSnr,
  normalizeApiResult,
  peakAbs,
  rms,
  summarizeExperiment,
  toggleRowReviewed,
} from "../../public/lab/mix.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../../public");

function readPcm16Wav(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 0, 4), "RIFF");
  assert.equal(buf.toString("ascii", 8, 12), "WAVE");
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  assert.equal(channels, 1);
  assert.equal(sampleRate, SAMPLE_RATE);
  assert.equal(bitsPerSample, 16);

  // Locate data chunk safely
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "data") {
      const start = offset + 8;
      const sampleCount = size / 2;
      const samples = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        samples[i] = buf.readInt16LE(start + i * 2) / 32768;
      }
      return samples;
    }
    offset += 8 + size;
  }
  throw new Error(`No data chunk found in ${filePath}`);
}

function makeSine(length, freq, amplitude) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE);
  }
  return out;
}

test("deterministic mixing matches SNR targets within 0.1 dB without mutating inputs", () => {
  const voice = makeSine(1600, 440, 0.3);
  const traffic = makeSine(2400, 110, 0.5);
  const voiceCopy = Float32Array.from(voice);
  const trafficCopy = Float32Array.from(traffic);

  const variants = buildVariants(voice, traffic);
  assert.equal(variants.length, 3);

  // Clean is untouched copy
  assert.equal(variants[0].mix.sampleCount, voice.length);
  assert.equal(variants[0].mix.snrTargetDb, null);
  assert.equal(variants[0].mix.snrMeasuredDb, null);
  assert.deepEqual(variants[0].mix.samples, voiceCopy);
  assert.notEqual(variants[0].mix.samples, voice);

  // +10 dB and 0 dB match within 0.1 dB and stay within ceiling
  for (const [idx, expectedSnr] of [[1, 10], [2, 0]]) {
    const m = variants[idx].mix;
    assert.equal(m.sampleCount, voice.length);
    assert.equal(m.offset, TRAFFIC_OFFSET_SAMPLES);
    assert.equal(m.snrTargetDb, expectedSnr);
    assert.ok(Math.abs(m.snrMeasuredDb - expectedSnr) < 0.001, `Expected ~${expectedSnr} dB, got ${m.snrMeasuredDb}`);
    assert.ok(peakAbs(m.samples) <= PEAK_CEILING + 1e-6);
    for (let i = 0; i < m.samples.length; i++) {
      assert.ok(Number.isFinite(m.samples[i]));
    }
  }

  // Inputs were never mutated
  assert.deepEqual(voice, voiceCopy);
  assert.deepEqual(traffic, trafficCopy);
});

test("peak limiter prevents clipping when voice + traffic exceeds 0.98", () => {
  const voice = makeSine(800, 300, 0.85);
  const traffic = makeSine(800, 300, 0.85);
  const m = mixAtSnr(voice, traffic, 0);
  assert.ok(m.peakBeforeLimit > PEAK_CEILING);
  assert.ok(m.scaleFactor > 1);
  assert.ok(m.peakAfterLimit <= PEAK_CEILING + 1e-6);
  assert.ok(Math.abs(m.snrMeasuredDb - 0) < 0.001);
});

test("mixing rejects silent, empty, short, and non-finite inputs", () => {
  const valid = makeSine(400, 440, 0.2);
  const silence = new Float32Array(400);
  const short = makeSine(200, 120, 0.2);
  const nanAudio = makeSine(400, 440, 0.2);
  nanAudio[10] = Number.NaN;

  assert.throws(() => mixAtSnr(silence, valid, 10), /silent/i);
  assert.throws(() => mixAtSnr(valid, silence, 10), /silent/i);
  assert.throws(() => mixAtSnr(new Float32Array(0), valid, 10), /empty/i);
  assert.throws(() => mixAtSnr(valid, short, 10), /too short/i);
  assert.throws(() => mixAtSnr(nanAudio, valid, 10), /non-finite/i);
});

test("real /pickup.wav and /traffic.wav satisfy full contract", () => {
  const voice = readPcm16Wav(path.join(PUBLIC_DIR, "pickup.wav"));
  const traffic = readPcm16Wav(path.join(PUBLIC_DIR, "traffic.wav"));
  assert.equal(voice.length, 96000);
  assert.ok(traffic.length >= voice.length);

  const variants = buildVariants(voice, traffic);
  const clean = variants[0].mix;
  const light = variants[1].mix;
  const heavy = variants[2].mix;

  assert.equal(clean.sampleCount, 96000);
  assert.equal(light.sampleCount, 96000);
  assert.equal(heavy.sampleCount, 96000);

  // Independently verify SNR from actual array subtraction before quantization
  const voiceRms = rms(voice);
  for (const [m, target] of [[light, 10], [heavy, 0]]) {
    const recoveredNoise = new Float32Array(m.sampleCount);
    for (let i = 0; i < m.sampleCount; i++) {
      recoveredNoise[i] = m.samples[i] * m.scaleFactor - voice[i];
    }
    const measured = 20 * Math.log10(voiceRms / rms(recoveredNoise));
    assert.ok(Math.abs(measured - target) < 0.01, `Measured ${measured} dB vs target ${target} dB`);
    assert.ok(peakAbs(m.samples) <= PEAK_CEILING + 1e-6);
    assert.ok(m.samples.every((v) => Number.isFinite(v)));
  }
});

test("outcome classification and summaries separate correct, wrong, unclear, error, and cancelled", () => {
  const voice = makeSine(800, 440, 0.2);
  const traffic = makeSine(800, 120, 0.2);
  const baseRows = () => buildVariants(voice, traffic).map(createInitialRow);

  // 1. Holds up in noise
  const allCorrect = baseRows();
  for (const r of allCorrect) {
    r.status = "done";
    r.result = normalizeApiResult({ transcript: "Gate 4 pe hoon", gate: 4, stt: "saaras:v4", llm: "sarvam-105b-conversations", language: "hi-IN", mode: "codemix" });
  }
  const s1 = summarizeExperiment(allCorrect);
  assert.equal(s1.evaluatedCount, 3);
  assert.equal(s1.correctCount, 3);
  assert.equal(s1.holdsUpInNoise, true);
  assert.match(s1.headline, /holds up even in noise/i);

  // 2. Wrong gate (flipped to rejected Gate 2 in heavy traffic)
  const flipped = baseRows();
  flipped[0].status = "done";
  flipped[0].result = normalizeApiResult({ transcript: "Gate 2 pe mat aana, gate 4 pe hoon", gate: 4 });
  flipped[1].status = "done";
  flipped[1].result = normalizeApiResult({ transcript: "Gate 2 pe mat aana, gate 4 pe hoon", gate: 4 });
  flipped[2].status = "done";
  flipped[2].result = normalizeApiResult({ transcript: "Gate 2 pe aana", gate: 2 });
  assert.equal(classifyRow(flipped[2]).code, "wrong");
  assert.match(classifyRow(flipped[2]).plainText, /rejected/i);
  const s2 = summarizeExperiment(flipped);
  assert.equal(s2.evaluatedCount, 3);
  assert.equal(s2.wrongCount, 1);
  assert.equal(s2.holdsUpInNoise, false);
  assert.match(s2.headline, /rejected Gate 2/i);

  // 3. Unclear gate + server error + cancelled (failures excluded from evaluated count)
  const mixed = baseRows();
  mixed[0].status = "done";
  mixed[0].result = normalizeApiResult({ transcript: "Gate 4", gate: 4 });
  mixed[1].status = "done";
  mixed[1].result = normalizeApiResult({ transcript: "garbled", gate: null });
  mixed[2].status = "error";
  mixed[2].error = "HTTP 502";
  assert.equal(classifyRow(mixed[1]).code, "unclear");
  assert.equal(classifyRow(mixed[2]).code, "error");
  assert.equal(classifyRow(mixed[2]).evaluated, false);
  const s3 = summarizeExperiment(mixed);
  assert.equal(s3.evaluatedCount, 2);
  assert.equal(s3.errorCount, 1);
  assert.equal(s3.unclearCount, 1);
  assert.match(s3.headline, /unclear/i);

  // 4. Cancellation excluded from evaluated count
  const cancelled = baseRows();
  cancelled[0].status = "done";
  cancelled[0].result = normalizeApiResult({ transcript: "Gate 4", gate: 4 });
  cancelled[1].status = "cancelled";
  assert.equal(classifyRow(cancelled[1]).code, "cancelled");
  assert.equal(classifyRow(cancelled[1]).evaluated, false);
  const s4 = summarizeExperiment(cancelled);
  assert.equal(s4.evaluatedCount, 1);
  assert.equal(s4.cancelledCount, 1);
  assert.equal(s4.pendingCount, 1);

  // 5. All failed -> 0 evaluated
  const allErr = baseRows();
  allErr[0].status = "error";
  allErr[0].error = "Offline";
  const s5 = summarizeExperiment(allErr);
  assert.equal(s5.evaluatedCount, 0);
  assert.equal(s5.errorCount, 1);
  assert.match(s5.headline, /no conditions could be evaluated/i);

  // 6. Malformed gates normalized to null
  assert.equal(normalizeApiResult({ gate: 0 }).gate, null);
  assert.equal(normalizeApiResult({ gate: 100 }).gate, null);
  assert.equal(normalizeApiResult({ gate: 4.5 }).gate, null);
  assert.equal(normalizeApiResult({ gate: "4" }).gate, null);
  assert.equal(isAbortError({ name: "AbortError" }), true);
  assert.equal(isAbortError(new Error("boom")), false);
});

test("manual review requires replay after result and export matches contract with no raw audio or keys", () => {
  const voice = makeSine(800, 440, 0.25);
  const traffic = makeSine(800, 140, 0.25);
  const rows = buildVariants(voice, traffic).map(createInitialRow);

  rows[0].status = "done";
  rows[0].result = normalizeApiResult({
    transcript: "भैया, gate 2 पे मत आना, मैं gate 4 पे हूँ।",
    gate: 4,
    stt: "saaras:v4",
    llm: "sarvam-105b-conversations",
    language: "hi-IN",
    mode: "codemix",
  });
  rows[1].status = "error";
  rows[1].error = "Sarvam could not process this clip.";

  // Blocked before replay
  assert.equal(toggleRowReviewed(rows[0], true, "2026-12-25T16:00:00.000Z"), false);
  assert.equal(rows[0].review.reviewed, false);

  // Allowed after replay
  markRowReplayed(rows[0], "2026-12-25T16:01:00.000Z");
  assert.equal(toggleRowReviewed(rows[0], true, "2026-12-25T16:01:05.000Z"), true);
  assert.equal(rows[0].review.reviewed, true);

  const payload = buildExportPayload({
    rows,
    voiceLengthSamples: voice.length,
    trafficLengthSamples: traffic.length,
    liveConfigured: true,
    exportedAt: "2026-12-25T16:02:00.000Z",
  });

  assert.equal(payload.exportedAt, "2026-12-25T16:02:00.000Z");
  assert.equal(payload.sources.voice, SOURCES.voice);
  assert.equal(payload.sources.traffic, SOURCES.traffic);
  assert.equal(payload.sources.trafficSimulated, true);
  assert.equal(payload.groundTruth.expectedGate, EXPECTED_GATE);
  assert.equal(payload.groundTruth.rejectedGate, REJECTED_GATE);
  assert.equal(payload.audio.sampleRate, SAMPLE_RATE);
  assert.equal(payload.audio.trafficOffsetSamples, TRAFFIC_OFFSET_SAMPLES);
  assert.equal(payload.mix.version, MIX_FORMULA_VERSION);
  assert.equal(payload.mix.formula, MIX_FORMULA);
  assert.equal(payload.summary.evaluatedCount, 1);
  assert.equal(payload.summary.errorCount, 1);
  assert.equal(payload.conditions[0].review.reviewed, true);
  assert.equal(payload.conditions[1].evaluated, false);
  assert.equal(payload.conditions[1].apiResult, null);
  assert.equal(payload.conditions[1].error, "Sarvam could not process this clip.");

  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(serialized, /SARVAM_API_KEY|api_key|apiKey|"samples":|Float32/i);
  assert.equal(Array.isArray(payload.conditions[0].samples), false);
  assert.equal(exportFilename("2026-12-25T16:02:00.000Z"), "misheard-india-noise-lab-20261225T160200Z.json");
});
