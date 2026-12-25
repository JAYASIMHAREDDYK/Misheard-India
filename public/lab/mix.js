// Pure audio mixing, outcome classification, and evidence export helpers for the Noise Lab.
// Zero DOM dependencies so browser UI and Node tests share the exact same contract.

export const SAMPLE_RATE = 16000;
export const EXPECTED_GATE = 4;
export const REJECTED_GATE = 2;
export const PEAK_CEILING = 0.98;
export const TRAFFIC_OFFSET_SAMPLES = 0;
export const MIX_FORMULA_VERSION = "1";
export const MIX_FORMULA =
  "clean: copy(voice); noisy: sum = voice + traffic[offset:offset+N] * (rms(voice) / (rms(trafficSlice) * 10^(snrDb/20))); out = sum / max(1, max(|sum|) / 0.98)";

export const SOURCES = Object.freeze({
  voice: "/pickup.wav",
  traffic: "/traffic.wav",
  reference: "/pickup.json",
  trafficSimulated: true,
});

export const CONDITIONS = Object.freeze([
  Object.freeze({
    id: "clean",
    label: "Clean audio",
    shortLabel: "Clean",
    snrDb: null,
    simulatedTraffic: false,
    description: "Original synthetic Hinglish pickup clip, untouched.",
  }),
  Object.freeze({
    id: "light",
    label: "Light traffic",
    shortLabel: "+10 dB SNR",
    snrDb: 10,
    simulatedTraffic: true,
    description: "Simulated street traffic mixed locally at +10 dB SNR.",
  }),
  Object.freeze({
    id: "heavy",
    label: "Heavy traffic",
    shortLabel: "0 dB SNR",
    snrDb: 0,
    simulatedTraffic: true,
    description: "Simulated street traffic mixed locally at 0 dB SNR.",
  }),
]);

export const SCOPE_NOTE =
  "Single synthetic Hinglish auto pickup clip with simulated traffic. Do not infer anything about a city, accent, or real-world street acoustics from this sample.";

function assertFiniteSamples(samples, name) {
  if (!samples || typeof samples.length !== "number" || samples.length === 0) {
    throw new Error(`${name} audio is empty.`);
  }
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i])) {
      throw new Error(`${name} audio contains an invalid non-finite sample at index ${i}.`);
    }
  }
}

export function rms(samples) {
  assertFiniteSamples(samples, "Input");
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

export function peakAbs(samples) {
  assertFiniteSamples(samples, "Input");
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

export function measureSnrDb(voiceRms, noiseRms) {
  if (!Number.isFinite(voiceRms) || voiceRms <= 0) {
    throw new Error("Voice signal must be non-silent to measure SNR.");
  }
  if (!Number.isFinite(noiseRms) || noiseRms <= 0) {
    throw new Error("Noise signal must be non-silent to measure SNR.");
  }
  return 20 * Math.log10(voiceRms / noiseRms);
}

/**
 * Mix voice and simulated traffic at a target SNR using the shared Noise Lab contract.
 * Never mutates either input array. Rejects silent, empty, short, or non-finite inputs.
 */
export function mixAtSnr(
  voice,
  traffic,
  snrDb,
  { offset = TRAFFIC_OFFSET_SAMPLES, ceiling = PEAK_CEILING } = {}
) {
  assertFiniteSamples(voice, "Voice");
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error("Traffic offset must be a non-negative integer.");
  }
  if (!Number.isFinite(ceiling) || ceiling <= 0 || ceiling > 1) {
    throw new Error("Peak ceiling must be between 0 and 1.");
  }

  const n = voice.length;
  const voiceRms = rms(voice);
  if (voiceRms === 0) {
    throw new Error("Voice source is silent and cannot be mixed.");
  }

  if (snrDb === null || snrDb === undefined) {
    const clean = new Float32Array(n);
    for (let i = 0; i < n; i++) clean[i] = voice[i];
    const peak = peakAbs(clean);
    return {
      samples: clean,
      sampleCount: n,
      offset,
      snrTargetDb: null,
      snrMeasuredDb: null,
      voiceRms,
      trafficRms: 0,
      trafficGain: 0,
      scaleFactor: 1,
      peakBeforeLimit: peak,
      peakAfterLimit: peak,
    };
  }

  if (!Number.isFinite(snrDb)) {
    throw new Error("Target SNR must be a finite number or null.");
  }
  assertFiniteSamples(traffic, "Traffic");
  if (traffic.length < offset + n) {
    throw new Error(
      `Traffic audio is too short (${traffic.length} samples) for offset ${offset} and voice length ${n}.`
    );
  }

  const trafficSlice = new Float32Array(n);
  for (let i = 0; i < n; i++) trafficSlice[i] = traffic[offset + i];
  const trafficRms = rms(trafficSlice);
  if (trafficRms === 0) {
    throw new Error("Traffic source is silent and cannot be mixed.");
  }

  const trafficGain = voiceRms / (trafficRms * 10 ** (snrDb / 20));
  const out = new Float32Array(n);
  let peakBeforeLimit = 0;

  for (let i = 0; i < n; i++) {
    const mixed = voice[i] + trafficSlice[i] * trafficGain;
    out[i] = mixed;
    const abs = Math.abs(mixed);
    if (abs > peakBeforeLimit) peakBeforeLimit = abs;
  }

  const scaleFactor = Math.max(1, peakBeforeLimit / ceiling);
  let peakAfterLimit = 0;
  if (scaleFactor > 1) {
    for (let i = 0; i < n; i++) {
      out[i] /= scaleFactor;
      const abs = Math.abs(out[i]);
      if (abs > peakAfterLimit) peakAfterLimit = abs;
    }
  } else {
    peakAfterLimit = peakBeforeLimit;
  }

  // Uniform scaling preserves the voice-to-noise power ratio exactly before quantization.
  const snrMeasuredDb = measureSnrDb(voiceRms / scaleFactor, (trafficRms * trafficGain) / scaleFactor);

  return {
    samples: out,
    sampleCount: n,
    offset,
    snrTargetDb: snrDb,
    snrMeasuredDb,
    voiceRms,
    trafficRms,
    trafficGain,
    scaleFactor,
    peakBeforeLimit,
    peakAfterLimit,
  };
}

export function buildVariants(voice, traffic, options = {}) {
  return CONDITIONS.map((condition) => ({
    condition,
    mix: mixAtSnr(voice, traffic, condition.snrDb, options),
  }));
}

export function normalizeGate(value) {
  return Number.isInteger(value) && value >= 1 && value <= 99 ? value : null;
}

export function normalizeApiResult(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Unexpected response from analysis server.");
  }
  return {
    transcript: typeof raw.transcript === "string" ? raw.transcript : "",
    gate: normalizeGate(raw.gate),
    stt: typeof raw.stt === "string" ? raw.stt : null,
    llm: typeof raw.llm === "string" ? raw.llm : null,
    language: typeof raw.language === "string" ? raw.language : null,
    mode: typeof raw.mode === "string" ? raw.mode : null,
  };
}

export function isAbortError(error) {
  return Boolean(error && (error.name === "AbortError" || error.code === "ABORT_ERR"));
}

export function createInitialRow(variant) {
  return {
    id: variant.condition.id,
    label: variant.condition.label,
    shortLabel: variant.condition.shortLabel,
    description: variant.condition.description,
    simulatedTraffic: variant.condition.simulatedTraffic,
    mix: variant.mix,
    status: "pending", // pending | running | done | error | cancelled
    result: null,
    error: null,
    attemptedAt: null,
    completedAt: null,
    review: {
      replayedAfterResult: false,
      replayCountAfterResult: 0,
      replayedAt: null,
      reviewed: false,
      reviewedAt: null,
    },
  };
}

export function classifyRow(row, expectedGate = EXPECTED_GATE, rejectedGate = REJECTED_GATE) {
  if (!row || row.status === "pending") {
    return {
      code: "pending",
      label: "Not run",
      evaluated: false,
      plainText: "Ready to test. Play the clip to preview the exact audio that will be sent.",
    };
  }
  if (row.status === "running") {
    return {
      code: "running",
      label: "Analyzing…",
      evaluated: false,
      plainText: "Sending this exact audio clip for transcription and gate inference…",
    };
  }
  if (row.status === "cancelled") {
    return {
      code: "cancelled",
      label: "Cancelled",
      evaluated: false,
      plainText: "Cancelled before a result returned. Not counted in evaluated results.",
    };
  }
  if (row.status === "error") {
    return {
      code: "error",
      label: "Network failure",
      evaluated: false,
      plainText: row.error
        ? `Analysis failed: ${row.error} Not counted in evaluated results.`
        : "Analysis failed before a result returned. Not counted in evaluated results.",
    };
  }

  const gate = row.result ? normalizeGate(row.result.gate) : null;
  if (gate === null) {
    return {
      code: "unclear",
      label: "Unclear gate",
      evaluated: true,
      plainText: "AI could not determine a clear pickup gate from this clip.",
    };
  }
  if (gate === expectedGate) {
    return {
      code: "correct",
      label: "Correct gate",
      evaluated: true,
      plainText: `AI sent the auto to Gate ${gate}, matching the requested pickup.`,
    };
  }
  if (gate === rejectedGate) {
    return {
      code: "wrong",
      label: "Wrong gate",
      evaluated: true,
      plainText: `AI sent the auto to Gate ${gate} — the gate the speaker explicitly rejected.`,
    };
  }
  return {
    code: "wrong",
    label: "Wrong gate",
    evaluated: true,
    plainText: `AI sent the auto to Gate ${gate} instead of Gate ${expectedGate}.`,
  };
}

export function summarizeExperiment(rows, expectedGate = EXPECTED_GATE, rejectedGate = REJECTED_GATE) {
  const counts = {
    totalConditions: rows.length,
    evaluatedCount: 0,
    correctCount: 0,
    wrongCount: 0,
    unclearCount: 0,
    errorCount: 0,
    cancelledCount: 0,
    pendingCount: 0,
    runningCount: 0,
  };

  const byId = {};
  for (const row of rows) {
    const cls = classifyRow(row, expectedGate, rejectedGate);
    byId[row.id] = { row, cls };
    if (cls.evaluated) counts.evaluatedCount += 1;
    if (cls.code === "correct") counts.correctCount += 1;
    if (cls.code === "wrong") counts.wrongCount += 1;
    if (cls.code === "unclear") counts.unclearCount += 1;
    if (cls.code === "error") counts.errorCount += 1;
    if (cls.code === "cancelled") counts.cancelledCount += 1;
    if (cls.code === "pending") counts.pendingCount += 1;
    if (cls.code === "running") counts.runningCount += 1;
  }

  const excludedNote =
    counts.errorCount || counts.cancelledCount
      ? ` ${counts.errorCount + counts.cancelledCount} failed or cancelled ${
          counts.errorCount + counts.cancelledCount === 1 ? "run is" : "runs are"
        } excluded from the evaluated count.`
      : "";

  const noisyRows = rows.filter((r) => r.simulatedTraffic);
  const noisyEvaluated = noisyRows.filter((r) => classifyRow(r, expectedGate, rejectedGate).evaluated);
  const noisyWrong = noisyEvaluated.filter((r) => classifyRow(r, expectedGate, rejectedGate).code === "wrong");
  const noisyUnclear = noisyEvaluated.filter((r) => classifyRow(r, expectedGate, rejectedGate).code === "unclear");
  const noisyCorrect = noisyEvaluated.filter((r) => classifyRow(r, expectedGate, rejectedGate).code === "correct");
  const cleanEntry = byId.clean;

  if (counts.runningCount > 0) {
    return {
      ...counts,
      tone: "running",
      holdsUpInNoise: null,
      headline: "Running controlled traffic test…",
      detail: `${counts.evaluatedCount} of ${counts.totalConditions} conditions evaluated so far.${excludedNote}`,
    };
  }

  if (counts.evaluatedCount === 0) {
    if (counts.errorCount > 0) {
      return {
        ...counts,
        tone: "error",
        holdsUpInNoise: null,
        headline: "No conditions could be evaluated.",
        detail: `All attempted requests failed (${counts.errorCount}). Retry a failed row once the server is available.${excludedNote}`,
      };
    }
    if (counts.cancelledCount > 0) {
      return {
        ...counts,
        tone: "cancelled",
        holdsUpInNoise: null,
        headline: "Run cancelled before any result returned.",
        detail: "No conditions were evaluated. Retry a cancelled row or run the test again when ready.",
      };
    }
    return {
      ...counts,
      tone: "idle",
      holdsUpInNoise: null,
      headline: "Ready to test whether traffic noise changes the gate.",
      detail:
        "Preview the clean, light traffic (+10 dB), and heavy traffic (0 dB) clips locally. Click Run to send each clip once, sequentially.",
    };
  }

  if (counts.evaluatedCount === counts.totalConditions && counts.correctCount === counts.totalConditions) {
    return {
      ...counts,
      tone: "correct",
      holdsUpInNoise: true,
      headline: "The result holds up even in noise.",
      detail: `All ${counts.totalConditions} conditions returned Gate ${expectedGate}, including simulated light (+10 dB) and heavy (0 dB) traffic.`,
    };
  }

  if (cleanEntry && cleanEntry.cls.code === "correct" && noisyWrong.length > 0) {
    const names = noisyWrong.map((r) => `${r.shortLabel} (Gate ${r.result.gate})`).join(" and ");
    const hitRejected = noisyWrong.some((r) => r.result.gate === rejectedGate);
    return {
      ...counts,
      tone: "wrong",
      holdsUpInNoise: false,
      headline: hitRejected
        ? "Simulated traffic sent the auto to rejected Gate 2."
        : "Simulated traffic sent the auto to the wrong gate.",
      detail: `Clean audio returned Gate ${expectedGate}, while ${names} changed the destination.${excludedNote}`,
    };
  }

  if (cleanEntry && cleanEntry.cls.code === "correct" && noisyUnclear.length > 0) {
    const names = noisyUnclear.map((r) => r.shortLabel).join(" and ");
    return {
      ...counts,
      tone: "unclear",
      holdsUpInNoise: false,
      headline: "Simulated traffic made the pickup gate unclear.",
      detail: `Clean audio returned Gate ${expectedGate}, while ${names} did not yield a clear gate.${excludedNote}`,
    };
  }

  if (cleanEntry && cleanEntry.cls.code === "correct" && noisyCorrect.length > 0 && counts.evaluatedCount < counts.totalConditions) {
    return {
      ...counts,
      tone: "correct",
      holdsUpInNoise: null,
      headline: "Holds up in the evaluated noise condition so far.",
      detail: `${counts.correctCount} of ${counts.evaluatedCount} evaluated conditions returned Gate ${expectedGate} (${counts.totalConditions - counts.evaluatedCount} not evaluated).${excludedNote}`,
    };
  }

  if (cleanEntry && cleanEntry.cls.code === "wrong") {
    return {
      ...counts,
      tone: "wrong",
      holdsUpInNoise: false,
      headline: `Clean audio itself returned the wrong gate (Gate ${cleanEntry.row.result.gate}).`,
      detail: `${counts.correctCount} of ${counts.evaluatedCount} evaluated conditions returned Gate ${expectedGate}.${excludedNote}`,
    };
  }

  if (cleanEntry && cleanEntry.cls.code === "unclear") {
    return {
      ...counts,
      tone: "unclear",
      holdsUpInNoise: false,
      headline: "Clean audio itself returned an unclear gate.",
      detail: `${counts.correctCount} of ${counts.evaluatedCount} evaluated conditions returned Gate ${expectedGate}.${excludedNote}`,
    };
  }

  if (noisyWrong.length > 0) {
    const names = noisyWrong.map((r) => `${r.shortLabel} (Gate ${r.result.gate})`).join(" and ");
    return {
      ...counts,
      tone: "wrong",
      holdsUpInNoise: false,
      headline: "A noisy condition returned the wrong gate.",
      detail: `${names} did not match Gate ${expectedGate}. ${counts.evaluatedCount} of ${counts.totalConditions} conditions evaluated.${excludedNote}`,
    };
  }

  if (noisyUnclear.length > 0) {
    return {
      ...counts,
      tone: "unclear",
      holdsUpInNoise: false,
      headline: "A noisy condition returned an unclear gate.",
      detail: `${counts.correctCount} of ${counts.evaluatedCount} evaluated conditions returned Gate ${expectedGate}.${excludedNote}`,
    };
  }

  return {
    ...counts,
    tone: "correct",
    holdsUpInNoise: null,
    headline: `${counts.correctCount} of ${counts.evaluatedCount} evaluated conditions returned Gate ${expectedGate}.`,
    detail: `Run the remaining conditions to compare clean audio against both noise levels.${excludedNote}`,
  };
}

export function markRowReplayed(row, timestamp = new Date().toISOString()) {
  if (row.status !== "done") return row;
  row.review.replayedAfterResult = true;
  row.review.replayCountAfterResult += 1;
  row.review.replayedAt = timestamp;
  return row;
}

export function toggleRowReviewed(row, reviewed, timestamp = new Date().toISOString()) {
  if (row.status !== "done") return false;
  if (reviewed && !row.review.replayedAfterResult) return false;
  row.review.reviewed = Boolean(reviewed);
  row.review.reviewedAt = row.review.reviewed ? timestamp : null;
  return true;
}

export function buildExportPayload({
  rows,
  voiceLengthSamples,
  trafficLengthSamples,
  liveConfigured,
  exportedAt = new Date().toISOString(),
  expectedGate = EXPECTED_GATE,
  rejectedGate = REJECTED_GATE,
  sampleRate = SAMPLE_RATE,
  offset = TRAFFIC_OFFSET_SAMPLES,
  peakCeiling = PEAK_CEILING,
}) {
  const summary = summarizeExperiment(rows, expectedGate, rejectedGate);
  return {
    schemaVersion: "1.0.0",
    experiment: "misheard-india-noise-lab",
    exportedAt,
    sources: {
      voice: SOURCES.voice,
      traffic: SOURCES.traffic,
      trafficSimulated: SOURCES.trafficSimulated,
      reference: SOURCES.reference,
    },
    groundTruth: {
      expectedGate,
      rejectedGate,
      note: "Evaluated in the browser only; never supplied to the model.",
    },
    audio: {
      sampleRate,
      channels: 1,
      voiceLengthSamples,
      trafficLengthSamples,
      trafficOffsetSamples: offset,
      peakCeiling,
    },
    mix: {
      version: MIX_FORMULA_VERSION,
      formula: MIX_FORMULA,
    },
    liveConfigured: liveConfigured === null ? null : Boolean(liveConfigured),
    scopeNote: SCOPE_NOTE,
    summary: {
      headline: summary.headline,
      detail: summary.detail,
      holdsUpInNoise: summary.holdsUpInNoise,
      evaluatedCount: summary.evaluatedCount,
      totalConditions: summary.totalConditions,
      correctCount: summary.correctCount,
      wrongCount: summary.wrongCount,
      unclearCount: summary.unclearCount,
      errorCount: summary.errorCount,
      cancelledCount: summary.cancelledCount,
      pendingCount: summary.pendingCount,
    },
    conditions: rows.map((row) => {
      const cls = classifyRow(row, expectedGate, rejectedGate);
      return {
        id: row.id,
        label: row.label,
        simulatedTraffic: row.simulatedTraffic,
        snrTargetDb: row.mix.snrTargetDb,
        snrMeasuredDbBeforeQuantization:
          row.mix.snrMeasuredDb === null ? null : Number(row.mix.snrMeasuredDb.toFixed(6)),
        sampleCount: row.mix.sampleCount,
        trafficOffsetSamples: row.mix.offset,
        trafficGain: Number(row.mix.trafficGain.toFixed(8)),
        scaleFactor: Number(row.mix.scaleFactor.toFixed(8)),
        peakBeforeLimit: Number(row.mix.peakBeforeLimit.toFixed(6)),
        peakAfterLimit: Number(row.mix.peakAfterLimit.toFixed(6)),
        status: row.status,
        outcome: cls.code,
        outcomeLabel: cls.label,
        evaluated: cls.evaluated,
        apiResult: row.result
          ? {
              transcript: row.result.transcript,
              gate: row.result.gate,
              stt: row.result.stt,
              llm: row.result.llm,
              language: row.result.language,
              mode: row.result.mode,
            }
          : null,
        error: row.error || null,
        attemptedAt: row.attemptedAt,
        completedAt: row.completedAt,
        review: {
          reviewed: row.review.reviewed,
          reviewedAt: row.review.reviewedAt,
          replayedAfterResult: row.review.replayedAfterResult,
          replayCountAfterResult: row.review.replayCountAfterResult,
          replayedAt: row.review.replayedAt,
        },
      };
    }),
  };
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = String(whole % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function exportFilename(isoTimestamp = new Date().toISOString()) {
  const stamp = isoTimestamp.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return `misheard-india-noise-lab-${stamp}.json`;
}
