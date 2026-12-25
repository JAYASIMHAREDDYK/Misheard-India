import { displayReview, setupExample } from "./review.js";
import { RATE, loadClip, listen, wav, startRecording } from "./audio.js";

const $ = selector => document.querySelector(selector);
const choices = [...document.querySelectorAll("[data-gate]")];
async function json(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}
const {live,lab} = await json("/api/status").catch(() => ({live:false,lab:false}));
const deck = await json("/rounds/deck.json").catch(() => {
  $("#error").textContent = "Couldn’t load the language list. Reload this page.";
  return [];
});
if (!deck.length) throw Error("No language clips available");
$("#lab").hidden = !lab;

const player = new Audio();
setupExample(player);
let samples, expected, choice, frame, busy = false;
const wave = $("#wave");
function draw() {
  const width = wave.width = Math.max(1,wave.clientWidth * 2);
  const height = wave.height = 100;
  const ctx = wave.getContext("2d");
  const count = Math.ceil(width/10);
  const progress = player.currentTime * RATE / samples.length;
  for (let i=0; i<count; i++) {
    let peak = 0;
    for (let j=Math.floor(i*samples.length/count); j<(i+1)*samples.length/count; j++)
      peak = Math.max(peak, Math.abs(samples[j]));
    const bar = Math.min(98, 8+108*Math.sqrt(peak));
    ctx.fillStyle = i/count < progress ? "#e84618" : "#283748";
    ctx.beginPath();
    ctx.roundRect(i*10,(height-bar)/2,6,bar,3);
    ctx.fill();
  }
  const seconds = Math.ceil(samples.length/RATE - player.currentTime);
  $("time").textContent = "0:" + String(Math.max(0, seconds)).padStart(2,"0");
}

function animate() {
  draw();
  if (!player.paused) frame = requestAnimationFrame(animate);
}
function syncPlay() {
  cancelAnimationFrame(frame);
  $("#play").setAttribute("aria-label",player.paused ? "Play passenger audio" : "Pause");
  $("#shape").setAttribute("d",player.paused ? "M6 3L21 12L6 21Z" : "M5 3H10V21H5ZM14 3H19V21H14Z");
  animate();
}
player.onplay = player.onpause = syncPlay;
player.onended = () => {player.currentTime = 0; draw()};
$("#play").onclick = () => {
  if (player.paused) player.play().catch(()=>$("#error").textContent="Audio unavailable. Please reload.");
  else player.pause();
};
function setClip(clip) {
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  samples = clip;
  player.src = URL.createObjectURL(wav(samples));
  $("#play").disabled = false;
  draw();
}

const picks = new Map();
const language = $("#language");
let current, sample, saved, ownClip = false;

function lockRound(active) {
  busy = active;
  for (const el of document.querySelectorAll("#language,#track button,#recordOpen,#next,#run,#reset,#score,#send,#restart"))
    el.disabled = active;
  $("#score").disabled = active || !picks.size;
}

function updateProgress() {
  for (const button of $("#track").children) {
    button.setAttribute("aria-current",String(button.value === current.code));
    button.dataset.played = picks.has(button.value);
  }
  $("#score").textContent = picks.size ? `Recap · ${picks.size}/${deck.length}` : `0 / ${deck.length} played`;
  $("#score").disabled = busy || !picks.size;
  $("#next").textContent = ownClip ? "Back to game" : picks.size === deck.length ? "See recap →" : "Next clip →";
}

function reset() {
  ownClip = false;
  setClip(sample);
  expected = current.gate;
  language.value = current.code;
  choice = null;
  choices.forEach((button, i) => {
    button.setAttribute("aria-pressed","false");
    if (i < 2) {
      button.dataset.gate = current.choices[i];
      button.textContent = "Gate " + current.choices[i];
    }
  });
  $("#compare").disabled = true;
  $("#outcome").hidden = true;
  $("#challenge").hidden = false;
  $("#question").textContent = "Which gate would you go to?";
  $("#source").textContent = "Auto pickup";
  $("#caption").textContent = (current.speaker ? "Bulbul voice" : "Synthetic voice") + " · Saved Sarvam result";
  $("#error").textContent = "";
  updateProgress();
}

async function selectRound(item) {
  if (busy) return;
  lockRound(true);
  player.pause();
  $("#play").disabled = $("#compare").disabled = true;
  $("#error").textContent = "";
  try {
    const path = item.speaker ? "/rounds/" + item.code : "/pickup";
    const [clip, result] = await Promise.all([loadClip(path+".wav"), json(path+".json")]);
    sample = clip;
    saved = result;
    current = item;
    reset();
  } catch {
    $("#error").textContent = "Couldn’t load this clip. Pick another language or retry.";
    if (current) {
      language.value = ownClip ? savedRecordingLanguage : current.code;
      $("#play").disabled = false;
      $("#compare").disabled = !choice;
    }
  } finally {
    lockRound(false);
  }
}

for (const item of deck) {
  for (const menu of [language,$("#spoken")]) menu.add(new Option(item.name,item.code));
  const button = document.createElement("button");
  button.value = item.code;
  button.title = item.name;
  button.setAttribute("aria-label",item.name);
  button.textContent = item.code.slice(0,2).toUpperCase();
  button.onclick = () => selectRound(item);
  $("#track").append(button);
}
let savedRecordingLanguage;
language.onchange = () => selectRound(deck.find(item => item.code === language.value));
await selectRound(deck[0]);
new ResizeObserver(() => {if(samples) draw()}).observe(wave);
$("#reset").onclick = reset;
choices.forEach(button => button.onclick = () => {
  if (busy || !current) return;
  choice = button.dataset.gate;
  choices.forEach(b => b.setAttribute("aria-pressed",String(b === button)));
  $("#compare").disabled = false;
});
$("#compare").onclick = () => showResult(saved, false);

function recap() {
  let human = 0, ai = 0, second = 0, checked = 0, ask = 0;
  const body = $("#report tbody");
  body.replaceChildren();
  for (const item of deck) {
    if (!picks.has(item.code)) continue;
    const result = picks.get(item.code);
    human += Number(result.human === item.gate);
    ai += Number(result.ai === item.gate);
    const r = result.review;
    const available = r && !r.unavailable.includes(r.reader);
    if (available) {
      checked++;
      second += Number(r.gate === item.gate);
    }
    if (r?.action === "confirm") ask++;
    const row = body.insertRow();
    row.insertCell().textContent = item.name;
    for (const gate of [result.human,result.ai,available ? r.gate : "—"]) {
      const cell = row.insertCell();
      cell.dataset.correct = gate === item.gate;
      cell.textContent = gate == null ? "Unsure" : String(gate);
    }
    row.insertCell().textContent = item.gate;
  }
  $("#totals").textContent = `Correct gates out of ${picks.size} · You ${human} · 105B ${ai}`;
  const score = checked ? `Gemma 4 got ${second} of ${checked} clips right.` : "Gemma 4 was unavailable.";
  $("#reviewStats").textContent = `${score} The app suggested asking again on ${ask} of ${picks.size} clips.`;
  player.pause();
  $("#report").showModal();
}
$("#restart").onclick = () => {
  $("#report").close();
  picks.clear();
  updateProgress();
  selectRound(deck[0]);
};
$("#score").onclick = recap;
$("#next").onclick = () => {
  if (ownClip) return reset();
  if (picks.size === deck.length) return recap();
  const i = deck.indexOf(current);
  selectRound([...deck.slice(i+1),...deck.slice(0,i)].find(item => !picks.has(item.code)));
};

function showResult(result, fresh) {
  if (!ownClip) {
    picks.set(current.code, { human:choice === "?" ? null : Number(choice), ai:result.gate, review:result.review });
  }
  updateProgress();
  $("#challenge").hidden = true;
  $("#outcome").hidden = false;
  $("#source").textContent = ownClip ? "Your recording" : "Auto pickup";
  const source = ownClip ? "Your voice" : current.speaker ? "Bulbul voice" : "Synthetic voice";
  $("#caption").textContent = source + (fresh ? " · Live Sarvam result" : " · Saved Sarvam result");
  const correct = result.gate === expected;
  const unclear = result.gate == null;
  $("#question").textContent = unclear ? "105B couldn’t pick a gate" :
    correct ? "105B found the right gate" : "105B picked the wrong gate";
  const scores = $(".scores");
  scores.replaceChildren();
  const labels = ownClip ? [["Your target",expected],["105B",result.gate]] :
    [["Your pick",choice],["105B",result.gate],["Pickup",expected]];
  scores.style.gridTemplateColumns = `repeat(${labels.length},1fr)`;
  for (const [label,gate] of labels) {
    const cell = document.createElement("div");
    const title = document.createElement("small");
    title.textContent = label;
    cell.append(title,gate && gate !== "?" ? "Gate "+gate : "Unsure");
    scores.append(cell);
  }
  $("#impact").textContent = unclear ? "Ask the passenger to confirm before sending the auto." :
    !correct ? `105B chose Gate ${result.gate}. The passenger is at Gate ${expected}.` :
    !fresh && current.code === "hi-IN" ? "Saaras wrote “मटाना” for “मत आना” (don’t come). The auto still gets to Gate 4." :
    ownClip ? `The driver and passenger would meet at Gate ${expected}.` : current.meaning;
  displayReview(result);
  $("#details").open = false;
  $("#reference").hidden = ownClip;
  $("#script").textContent = current.script;
  $("#script").lang = current.code;
  $("#meaning").textContent = current.meaning;
  $("#meaning").hidden = $("#impact").textContent === current.meaning;
  $("#transcript").textContent = result.transcript || "(No words detected)";
  $("#transcript").lang = result.language;
  $("#credit").textContent = [result.stt, result.mode, result.llm].join(" · ");
  $("#run").hidden = !live;
  $("#run").textContent = fresh ? "Run again ↗" : "Run live ↗";
  $("#reset").hidden = ownClip;
  $("#question").scrollIntoView({block:"nearest"});
}

$("#help").onclick = () => $("#guide").showModal();
document.querySelectorAll(".close").forEach(b => b.onclick = () => b.closest("dialog").close());

const studio = $("#studio"), preview = $("#preview"), record = $("#record");
let stopMic, timer, pending;
function clearPreview() {
  pending = null;
  preview.pause();
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.removeAttribute("src");
  preview.hidden = $("#send").hidden = true;
}
function micLock(lock) {
  record.disabled = $("#spoken").disabled = $("#target").disabled = $("#studio .close").disabled = lock;
}
studio.oncancel = event => { if (busy) event.preventDefault() };
studio.onclose = () => {
  clearInterval(timer);
  if (stopMic) stopMic().catch(()=>{});
  stopMic = null;
  clearPreview();
};
$("#recordOpen").onclick = () => {
  player.pause();
  $("#msg").textContent = live ? "" : "Set SARVAM_API_KEY on the server to enable live analysis.";
  micLock(false);
  record.disabled = !live;
  record.textContent = "Start recording";
  $("#spoken").value = language.value;
  studio.showModal();
};
record.onclick = async () => {
  if (busy) return;
  busy = true;
  micLock(true);
  try {
    if (!stopMic) {
      clearPreview();
      $("#msg").textContent = "Waiting for microphone access…";
      stopMic = await startRecording();
      $("#msg").textContent = "";
      let seconds = 12;
      record.textContent = "Stop recording · 12s";
      timer = setInterval(() => {
        seconds--;
        record.textContent = "Stop recording · "+seconds+"s";
        if (!seconds) record.click();
      },1000);
    } else {
      clearInterval(timer);
      const finish = stopMic;
      stopMic = null;
      pending = await finish();
      preview.src = URL.createObjectURL(wav(pending));
      preview.hidden = $("#send").hidden = false;
    }
  } catch(error) {
    $("#msg").textContent = error.message;
  } finally {
    busy = false;
    micLock(false);
    $("#spoken").disabled = $("#target").disabled = !!stopMic || !!pending;
    if (!stopMic) record.textContent = pending ? "Record again" : "Start recording";
  }
};

async function analyze(own) {
  if (busy) return;
  lockRound(true);
  player.pause();
  preview.pause();
  const clip = own ? pending : samples;
  const status = $(own ? "#msg" : "#error");
  status.textContent = "Transcribing and checking the pickup with 105B, Gemma and Prism…";
  micLock(true);
  try {
    const code = own ? $("#spoken").value : language.value;
    const result = await listen(clip, undefined, code, {review:true});
    if (own) {
      expected = +$("#target").value;
      ownClip = true;
      language.value = savedRecordingLanguage = code;
      setClip(clip);
      studio.close();
    }
    status.textContent = $("#error").textContent = "";
    showResult(result,true);
  } catch(error) {
    status.textContent = error.message;
  } finally {
    micLock(false);
    if (own && pending) $("#spoken").disabled = $("#target").disabled = true;
    lockRound(false);
  }
}
$("#run").onclick = () => analyze(false);
$("#send").onclick = () => analyze(true);
