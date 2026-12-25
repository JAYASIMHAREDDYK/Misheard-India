import { RATE, loadClip, listen, wav } from "../audio.js";
import {
  EXPECTED_GATE,
  MIX_FORMULA_VERSION,
  PEAK_CEILING,
  REJECTED_GATE,
  SOURCES,
  TRAFFIC_OFFSET_SAMPLES,
  buildExportPayload,
  buildVariants,
  classifyRow,
  createInitialRow,
  exportFilename,
  formatTime,
  isAbortError,
  markRowReplayed,
  normalizeApiResult,
  summarizeExperiment,
  toggleRowReviewed,
} from "./mix.js";

const $ = (selector) => document.querySelector(selector);

const PLAY_ICON = "M6 3L21 12L6 21Z";
const PAUSE_ICON = "M6 4h4v16H6zM14 4h4v16h-4z";

const state = {
  ready: false,
  voice: null,
  traffic: null,
  variants: [],
  rows: [],
  blobUrls: new Map(), // id -> objectURL
  audios: new Map(), // id -> HTMLAudioElement
  canvases: new Map(), // id -> HTMLCanvasElement
  rowEls: new Map(), // id -> DOM refs
  liveConfigured: null, // null | boolean
  liveCheckFailed: false,
  running: false,
  controller: null,
  activeRowId: null,
  progressText: "",
  errorText: "",
};

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeSvgIcon(pathD) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return { svg, path };
}

function revokeAllBlobUrls() {
  for (const audio of state.audios.values()) {
    audio.pause();
    audio.src = "";
  }
  for (const url of state.blobUrls.values()) {
    URL.revokeObjectURL(url);
  }
  state.blobUrls.clear();
  state.audios.clear();
}

function stopOtherAudios(exceptId) {
  for (const [id, audio] of state.audios.entries()) {
    if (id !== exceptId && !audio.paused) {
      audio.pause();
    }
  }
}

function drawWaveform(canvas, samples, progress = 0) {
  if (!canvas || !samples) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(120, Math.floor(canvas.clientWidth || 300));
  const height = Math.max(32, Math.floor(canvas.clientHeight || 40));
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const barStep = 4;
  const barWidth = 2;
  const count = Math.max(1, Math.floor(width / barStep));
  const chunk = Math.max(1, Math.floor(samples.length / count));
  const mid = height / 2;

  for (let i = 0; i < count; i++) {
    const start = i * chunk;
    const end = Math.min(samples.length, start + chunk);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > peak) peak = a;
    }
    const barH = Math.max(3, Math.round(peak * (height - 6)));
    const ratio = i / count;
    ctx.fillStyle = ratio <= progress && progress > 0 ? "#df441b" : "#b9b4a7";
    ctx.fillRect(i * barStep, mid - barH / 2, barWidth, barH);
  }

  ctx.restore();
}

function redrawAllWaveforms() {
  for (const row of state.rows) {
    const audio = state.audios.get(row.id);
    const canvas = state.canvases.get(row.id);
    const progress = audio && audio.duration ? audio.currentTime / audio.duration : 0;
    drawWaveform(canvas, row.mix.samples, progress);
  }
}

function setBannerError(message = "") {
  state.errorText = message;
  const el = $("#errorBanner");
  el.textContent = message;
  el.hidden = !message;
}

function renderStatusStrip() {
  const strip = $("#statusStrip");
  const liveLabel = $("#liveLabel");
  const statusText = $("#statusText");
  const progressBar = $("#progressBar");
  const progressFill = $("#progressFill");

  if (state.liveConfigured === false) {
    strip.dataset.state = "unavailable";
    liveLabel.textContent = "Live analysis unavailable";
    statusText.textContent = state.liveCheckFailed
      ? " · Could not reach /api/status. Audio previews remain playable locally."
      : " · No server API key configured. Audio previews remain playable locally.";
  } else if (state.liveConfigured === true) {
    strip.dataset.state = "live";
    liveLabel.textContent = "Live server configured";
    statusText.textContent = state.progressText
      ? ` · ${state.progressText}`
      : " · Configured does not guarantee availability. Up to 3 clips per full run (12/min limit).";
  } else {
    strip.dataset.state = "unchecked";
    liveLabel.textContent = "Live status not checked yet";
    statusText.textContent = state.progressText
      ? ` · ${state.progressText}`
      : " · Audio previews stay local until you click Run.";
  }

  if (state.running) {
    const settled = state.rows.filter((r) => r.status === "done" || r.status === "error" || r.status === "cancelled").length;
    const pct = state.rows.length ? Math.round((settled / state.rows.length) * 100) : 0;
    progressBar.hidden = false;
    progressFill.style.width = `${pct}%`;
  } else {
    progressBar.hidden = true;
    progressFill.style.width = "0%";
  }
}

function renderSummary() {
  const summary = summarizeExperiment(state.rows, EXPECTED_GATE, REJECTED_GATE);
  const banner = $("#summaryBanner");
  const kicker = $("#summaryKicker");
  const headline = $("#summaryHeadline");
  const detail = $("#summaryDetail");
  const badge = $("#evaluatedBadge");

  banner.dataset.tone = summary.tone;
  if (summary.holdsUpInNoise === true) {
    kicker.textContent = "Holds up in noise";
  } else if (summary.holdsUpInNoise === false) {
    kicker.textContent = "Outcome changed";
  } else if (summary.tone === "running") {
    kicker.textContent = "In progress";
  } else if (summary.tone === "error") {
    kicker.textContent = "Network failure";
  } else if (summary.tone === "cancelled") {
    kicker.textContent = "Cancelled";
  } else {
    kicker.textContent = "Controlled experiment";
  }

  headline.textContent = state.ready ? summary.headline : "Loading local audio previews…";
  detail.textContent = state.ready
    ? summary.detail
    : "Mixing happens locally in your browser. No API calls are made on page load.";
  badge.textContent = `${summary.evaluatedCount} / ${summary.totalConditions} evaluated`;

  $("#runBtn").disabled = !state.ready || state.running;
  $("#cancelBtn").hidden = !state.running;
  $("#cancelBtn").disabled = !state.running;
  $("#checkBtn").disabled = !state.ready || state.running;
  $("#exportBtn").disabled = !state.ready;
  $("#resetBtn").disabled = !state.ready || state.running;
}

function appendMetaItem(dl, term, value) {
  const wrap = makeEl("div");
  wrap.append(makeEl("dt", "", term));
  wrap.append(makeEl("dd", "", value));
  dl.append(wrap);
}

function renderRow(row) {
  const refs = state.rowEls.get(row.id);
  if (!refs) return;

  const cls = classifyRow(row, EXPECTED_GATE, REJECTED_GATE);

  refs.badge.dataset.outcome = cls.code;
  refs.badge.textContent = cls.label;

  refs.outcome.dataset.outcome = cls.code;
  refs.outcome.textContent = cls.plainText;

  // Retry only for failed or cancelled rows, and never while a run is active.
  const canRetry = (row.status === "error" || row.status === "cancelled") && !state.running;
  refs.retryBtn.hidden = !(row.status === "error" || row.status === "cancelled");
  refs.retryBtn.disabled = !canRetry;

  // Review controls unlocked only after replaying the clip post-result.
  const hasResult = row.status === "done";
  refs.reviewBtn.hidden = !hasResult;
  if (hasResult) {
    const canMark = row.review.reviewed || row.review.replayedAfterResult;
    refs.reviewBtn.disabled = !canMark;
    refs.reviewBtn.setAttribute("aria-pressed", String(row.review.reviewed));
    if (row.review.reviewed) {
      refs.reviewBtn.className = "btn btn-sm btn-reviewed";
      refs.reviewBtn.textContent = "Reviewed ✓";
      refs.reviewHint.textContent = row.review.reviewedAt
        ? `Marked reviewed (${new Date(row.review.reviewedAt).toLocaleTimeString()}). Click to undo.`
        : "Marked reviewed. Click to undo.";
    } else if (row.review.replayedAfterResult) {
      refs.reviewBtn.className = "btn btn-sm btn-outline";
      refs.reviewBtn.textContent = "Mark reviewed";
      refs.reviewHint.textContent = `Replayed ${row.review.replayCountAfterResult}× after result.`;
    } else {
      refs.reviewBtn.className = "btn btn-sm btn-outline";
      refs.reviewBtn.textContent = "Mark reviewed";
      refs.reviewHint.textContent = "Replay this clip to enable review.";
    }
  } else {
    refs.reviewHint.textContent = "";
  }

  // Transcript & technical details inspector (always via textContent).
  refs.details.hidden = false;
  refs.transcript.textContent = "";
  refs.meta.textContent = "";

  if (row.status === "done" && row.result) {
    refs.transcriptWrap.hidden = false;
    refs.transcript.textContent = row.result.transcript || "(Empty transcript returned)";
    appendMetaItem(refs.meta, "Returned gate", row.result.gate === null ? "null (unclear)" : String(row.result.gate));
    appendMetaItem(refs.meta, "Expected gate", `${EXPECTED_GATE} (browser only)`);
    appendMetaItem(refs.meta, "STT model", row.result.stt || "—");
    appendMetaItem(refs.meta, "LLM model", row.result.llm || "—");
    appendMetaItem(refs.meta, "Language / Mode", `${row.result.language || "—"} / ${row.result.mode || "—"}`);
  } else if (row.status === "error") {
    refs.transcriptWrap.hidden = true;
    appendMetaItem(refs.meta, "Status", "Network / server failure (excluded from count)");
    appendMetaItem(refs.meta, "Error", row.error || "Unknown error");
  } else if (row.status === "cancelled") {
    refs.transcriptWrap.hidden = true;
    appendMetaItem(refs.meta, "Status", "Cancelled before completion (excluded from count)");
  } else {
    refs.transcriptWrap.hidden = true;
    appendMetaItem(refs.meta, "Status", row.status === "running" ? "Analyzing…" : "Not run yet");
  }

  appendMetaItem(refs.meta, "Target SNR", row.mix.snrTargetDb === null ? "Clean (original)" : `${row.mix.snrTargetDb} dB`);
  appendMetaItem(
    refs.meta,
    "Measured SNR (pre-quant)",
    row.mix.snrMeasuredDb === null ? "—" : `${row.mix.snrMeasuredDb.toFixed(3)} dB`
  );
  appendMetaItem(refs.meta, "Samples / Rate", `${row.mix.sampleCount} @ ${RATE} Hz`);
  appendMetaItem(refs.meta, "Traffic offset", `${row.mix.offset} samples`);
  appendMetaItem(refs.meta, "Peak before / after", `${row.mix.peakBeforeLimit.toFixed(3)} / ${row.mix.peakAfterLimit.toFixed(3)}`);
  appendMetaItem(refs.meta, "Mix formula version", `v${MIX_FORMULA_VERSION} (ceiling ${PEAK_CEILING})`);
}

function renderAll() {
  renderSummary();
  renderStatusStrip();
  for (const row of state.rows) {
    renderRow(row);
  }
}

function buildRowDom(row) {
  const article = makeEl("article", "condition-row");
  article.dataset.rowId = row.id;

  const head = makeEl("div", "row-head");
  const titleGroup = makeEl("div", "row-title-group");
  const titleRow = makeEl("div", "row-title");
  titleRow.append(makeEl("h2", "", row.label));
  const snrText = row.mix.snrTargetDb === null
    ? "Original clean"
    : `${row.mix.snrTargetDb > 0 ? "+" : ""}${row.mix.snrTargetDb} dB SNR · Simulated`;
  titleRow.append(makeEl("span", `snr-tag${row.simulatedTraffic ? " simulated" : ""}`, snrText));
  titleGroup.append(titleRow);
  const subText = row.mix.snrMeasuredDb === null
    ? `${row.description} Exact ${row.mix.sampleCount.toLocaleString()} samples (${(row.mix.sampleCount / RATE).toFixed(1)} s).`
    : `${row.description} Measured SNR: ${row.mix.snrMeasuredDb.toFixed(2)} dB before WAV quantization.`;
  titleGroup.append(makeEl("p", "row-sub", subText));

  const badge = makeEl("span", "badge", "Not run");
  badge.dataset.outcome = "pending";
  head.append(titleGroup, badge);

  // Audio player backed by exact wav(row.mix.samples) Blob URL
  const player = makeEl("div", "player");
  const playBtn = makeEl("button", "play-btn");
  playBtn.type = "button";
  playBtn.setAttribute("aria-label", `Play ${row.label} clip`);
  const { svg, path } = makeSvgIcon(PLAY_ICON);
  playBtn.append(svg);

  const waveWrap = makeEl("div", "wave-wrap");
  const canvas = makeEl("canvas", "wave-canvas");
  canvas.setAttribute("aria-hidden", "true");
  const seek = makeEl("input", "seek");
  seek.type = "range";
  seek.min = "0";
  seek.max = "100";
  seek.value = "0";
  seek.step = "0.1";
  seek.setAttribute("aria-label", `Seek ${row.label} clip`);
  waveWrap.append(canvas, seek);

  const timeEl = makeEl("time", "", formatTime(row.mix.sampleCount / RATE));
  player.append(playBtn, waveWrap, timeEl);

  const blob = wav(row.mix.samples);
  const url = URL.createObjectURL(blob);
  state.blobUrls.set(row.id, url);

  const audio = new Audio(url);
  audio.preload = "metadata";
  state.audios.set(row.id, audio);
  state.canvases.set(row.id, canvas);

  const updatePlayVisual = () => {
    const playing = !audio.paused && !audio.ended;
    path.setAttribute("d", playing ? PAUSE_ICON : PLAY_ICON);
    playBtn.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${row.label} clip`);
  };

  playBtn.addEventListener("click", async () => {
    if (audio.paused) {
      stopOtherAudios(row.id);
      if (audio.ended) audio.currentTime = 0;
      try {
        await audio.play();
      } catch {
        setBannerError(`Could not play audio for ${row.label}.`);
      }
    } else {
      audio.pause();
    }
  });

  audio.addEventListener("play", () => {
    updatePlayVisual();
    if (row.status === "done") {
      markRowReplayed(row);
      renderRow(row);
    }
  });

  audio.addEventListener("pause", updatePlayVisual);
  audio.addEventListener("ended", () => {
    updatePlayVisual();
    seek.value = "0";
    timeEl.textContent = formatTime(audio.duration || row.mix.sampleCount / RATE);
    drawWaveform(canvas, row.mix.samples, 0);
  });

  audio.addEventListener("timeupdate", () => {
    const dur = audio.duration || row.mix.sampleCount / RATE;
    const pct = dur > 0 ? Math.min(100, (audio.currentTime / dur) * 100) : 0;
    seek.value = String(pct);
    timeEl.textContent = formatTime(audio.currentTime);
    drawWaveform(canvas, row.mix.samples, dur > 0 ? audio.currentTime / dur : 0);
  });

  seek.addEventListener("input", () => {
    const dur = audio.duration || row.mix.sampleCount / RATE;
    const ratio = Number(seek.value) / 100;
    audio.currentTime = ratio * dur;
    drawWaveform(canvas, row.mix.samples, ratio);
  });

  // Plain-language outcome FIRST
  const outcome = makeEl("p", "row-outcome");
  outcome.setAttribute("aria-live", "polite");

  // Actions: retry (failed/cancelled only) + mark reviewed (after replay)
  const actions = makeEl("div", "row-actions");
  const retryBtn = makeEl("button", "btn btn-outline btn-sm", "Retry this clip");
  retryBtn.type = "button";
  retryBtn.hidden = true;
  retryBtn.addEventListener("click", () => retrySingleRow(row.id));

  const reviewBtn = makeEl("button", "btn btn-outline btn-sm", "Mark reviewed");
  reviewBtn.type = "button";
  reviewBtn.hidden = true;
  reviewBtn.setAttribute("aria-pressed", "false");
  reviewBtn.addEventListener("click", () => {
    toggleRowReviewed(row, !row.review.reviewed);
    renderRow(row);
  });

  const reviewHint = makeEl("span", "review-hint");
  actions.append(retryBtn, reviewBtn, reviewHint);

  // Transcript & technical details inspector
  const details = makeEl("details", "inspector");
  details.append(makeEl("summary", "", "Inspect transcript & mix details"));
  const inspectorBody = makeEl("div", "inspector-body");
  const transcriptWrap = makeEl("div");
  transcriptWrap.hidden = true;
  transcriptWrap.append(makeEl("div", "outcome-kicker", "Returned transcript (rendered as plain text)"));
  const transcript = makeEl("p", "transcript-text");
  transcript.setAttribute("lang", "hi");
  transcriptWrap.append(transcript);

  const meta = makeEl("dl", "meta-grid");
  inspectorBody.append(transcriptWrap, meta);
  details.append(inspectorBody);

  article.append(head, player, outcome, actions, details);

  state.rowEls.set(row.id, {
    article,
    badge,
    outcome,
    retryBtn,
    reviewBtn,
    reviewHint,
    details,
    transcriptWrap,
    transcript,
    meta,
  });

  return article;
}

function mountRows() {
  revokeAllBlobUrls();
  state.rowEls.clear();
  state.canvases.clear();
  const container = $("#rows");
  container.textContent = "";

  state.rows = state.variants.map((variant) => createInitialRow(variant));
  for (const row of state.rows) {
    container.append(buildRowDom(row));
  }
  renderAll();
  requestAnimationFrame(redrawAllWaveforms);
}

async function checkLiveStatus() {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.liveConfigured = Boolean(data && data.live);
    state.liveCheckFailed = false;
  } catch {
    state.liveConfigured = false;
    state.liveCheckFailed = true;
  }
  renderStatusStrip();
  return state.liveConfigured;
}

function resetRowReview(row) {
  row.review.replayedAfterResult = false;
  row.review.replayCountAfterResult = 0;
  row.review.replayedAt = null;
  row.review.reviewed = false;
  row.review.reviewedAt = null;
}

async function analyzeRow(row, signal) {
  row.status = "running";
  row.error = null;
  row.result = null;
  row.attemptedAt = new Date().toISOString();
  row.completedAt = null;
  resetRowReview(row);
  state.activeRowId = row.id;
  renderAll();

  try {
    // Pass the exact Float32Array samples played by this row's audio preview.
    const raw = await listen(row.mix.samples, signal);
    const normalized = normalizeApiResult(raw);
    row.status = "done";
    row.result = normalized;
    row.completedAt = new Date().toISOString();
  } catch (error) {
    row.completedAt = new Date().toISOString();
    if (isAbortError(error) || signal.aborted) {
      row.status = "cancelled";
      row.error = null;
    } else {
      row.status = "error";
      row.error = error instanceof Error && error.message ? error.message : "Request failed.";
    }
  } finally {
    state.activeRowId = null;
  }
}

async function runExperiment() {
  if (!state.ready || state.running) return;
  setBannerError("");

  const queue = state.rows.filter((row) => row.status !== "done");
  if (queue.length === 0) {
    state.progressText = "All 3 conditions already completed. Reset to run a fresh test.";
    renderStatusStrip();
    return;
  }

  state.running = true;
  state.progressText = "Checking live server availability…";
  renderAll();

  const isLive = await checkLiveStatus();
  if (!isLive) {
    state.running = false;
    state.progressText = "";
    renderAll();
    return;
  }

  const controller = new AbortController();
  state.controller = controller;

  try {
    for (let i = 0; i < queue.length; i++) {
      if (controller.signal.aborted) break;
      const row = queue[i];
      const position = state.rows.indexOf(row) + 1;
      state.progressText = `Analyzing ${position} of ${state.rows.length}: ${row.label} (${row.shortLabel})…`;
      await analyzeRow(row, controller.signal);
      renderAll();
      if (controller.signal.aborted) break;
    }

    if (controller.signal.aborted) {
      state.progressText = "Run cancelled. Stopped scheduling remaining clips; an already sent request may still use credits.";
    } else {
      const done = state.rows.filter((r) => r.status === "done").length;
      const failed = state.rows.filter((r) => r.status === "error").length;
      state.progressText = failed
        ? `Finished with ${done} evaluated and ${failed} failed. Use Retry on any failed clip.`
        : `Completed: ${done} of ${state.rows.length} conditions evaluated.`;
    }
  } finally {
    state.running = false;
    state.controller = null;
    state.activeRowId = null;
    renderAll();
  }
}

async function retrySingleRow(rowId) {
  if (!state.ready || state.running) return;
  const row = state.rows.find((r) => r.id === rowId);
  if (!row || (row.status !== "error" && row.status !== "cancelled")) return;

  setBannerError("");
  state.running = true;
  state.progressText = "Checking live server availability…";
  renderAll();

  const isLive = await checkLiveStatus();
  if (!isLive) {
    state.running = false;
    state.progressText = "";
    renderAll();
    return;
  }

  const controller = new AbortController();
  state.controller = controller;
  state.progressText = `Retrying ${row.label} (${row.shortLabel})…`;

  try {
    await analyzeRow(row, controller.signal);
    if (controller.signal.aborted) {
      state.progressText = "Retry cancelled. An already sent request may still use credits.";
    } else if (row.status === "done") {
      state.progressText = `Retry succeeded for ${row.label}.`;
    } else {
      state.progressText = `Retry failed for ${row.label}.`;
    }
  } finally {
    state.running = false;
    state.controller = null;
    state.activeRowId = null;
    renderAll();
  }
}

function cancelRun() {
  if (state.controller && !state.controller.signal.aborted) {
    state.progressText = "Cancelling… already sent requests may still use credits.";
    state.controller.abort();
    renderStatusStrip();
  }
}

function resetExperiment() {
  if (state.running || !state.ready) return;
  setBannerError("");
  state.progressText = "";
  mountRows();
}

function exportJson() {
  if (!state.ready) return;
  const exportedAt = new Date().toISOString();
  const payload = buildExportPayload({
    rows: state.rows,
    voiceLengthSamples: state.voice.length,
    trafficLengthSamples: state.traffic.length,
    liveConfigured: state.liveConfigured,
    exportedAt,
    expectedGate: EXPECTED_GATE,
    rejectedGate: REJECTED_GATE,
    sampleRate: RATE,
    offset: TRAFFIC_OFFSET_SAMPLES,
    peakCeiling: PEAK_CEILING,
  });

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportFilename(exportedAt);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadSavedReference() {
  try {
    const res = await fetch(SOURCES.reference);
    if (!res.ok) return;
    const ref = await res.json();
    if (!ref || typeof ref !== "object") return;
    $("#refTranscript").textContent = typeof ref.transcript === "string" ? ref.transcript : "";
    const meta = $("#refMeta");
    meta.textContent = "";
    appendMetaItem(meta, "Saved gate", ref.gate === null || ref.gate === undefined ? "null" : String(ref.gate));
    appendMetaItem(meta, "STT model", ref.stt || "—");
    appendMetaItem(meta, "LLM model", ref.llm || "—");
    appendMetaItem(meta, "Language / Mode", `${ref.language || "—"} / ${ref.mode || "—"}`);
    $("#referenceBox").hidden = false;
  } catch {
    // Saved reference is optional context; leave hidden if unavailable.
  }
}

async function init() {
  $("#runBtn").addEventListener("click", runExperiment);
  $("#cancelBtn").addEventListener("click", cancelRun);
  $("#checkBtn").addEventListener("click", async () => {
    if (state.running) return;
    state.progressText = "Checking live server availability…";
    renderStatusStrip();
    await checkLiveStatus();
    state.progressText = "";
    renderStatusStrip();
  });
  $("#exportBtn").addEventListener("click", exportJson);
  $("#resetBtn").addEventListener("click", resetExperiment);
  window.addEventListener("resize", redrawAllWaveforms);
  window.addEventListener("pagehide", revokeAllBlobUrls);

  try {
    const [voice, traffic] = await Promise.all([
      loadClip(SOURCES.voice),
      loadClip(SOURCES.traffic),
    ]);
    state.voice = voice;
    state.traffic = traffic;
    state.variants = buildVariants(voice, traffic, {
      offset: TRAFFIC_OFFSET_SAMPLES,
      ceiling: PEAK_CEILING,
    });
    state.ready = true;
    mountRows();
    loadSavedReference();
  } catch (error) {
    state.ready = false;
    $("#summaryHeadline").textContent = "Could not load local audio clips.";
    $("#summaryDetail").textContent = "Verify /pickup.wav and /traffic.wav are served from the local server and reload.";
    setBannerError(error instanceof Error && error.message ? error.message : "Audio loading failed.");
  }
}

init();
