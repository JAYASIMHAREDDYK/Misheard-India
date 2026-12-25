import { RATE, loadClip, listen, wav, startRecording } from "./audio.js";

const $ = selector => document.querySelector(selector);
const choices = [...document.querySelectorAll("[data-gate]")];
const sample = await loadClip("/pickup.wav");
const saved = await (await fetch("/pickup.json")).json();
const {live,lab} = await (await fetch("/api/status")).json();
$("#lab").hidden = !lab;

const player = new Audio();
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

function reset() {
  setClip(sample);
  expected = 4;
  choice = null;
  choices.forEach(b => b.setAttribute("aria-pressed","false"));
  $("#compare").disabled = true;
  $("#outcome").hidden = true;
  $("#challenge").hidden = false;
  $("#question").textContent = "Which gate would you go to?";
  $("#source").textContent = "Auto pickup";
  $("#caption").textContent = "Synthetic voice · Saved Sarvam result";
  $("#error").textContent = "";
}
reset();
new ResizeObserver(draw).observe(wave);
$("#reset").onclick = reset;
choices.forEach(button => button.onclick = () => {
  choice = button.dataset.gate;
  choices.forEach(b => b.setAttribute("aria-pressed",String(b === button)));
  $("#compare").disabled = false;
});
$("#compare").onclick = () => showResult(saved, false);

function showResult(result, fresh) {
  const own = samples !== sample;
  $("#challenge").hidden = true;
  $("#outcome").hidden = false;
  $("#source").textContent = own ? "Your recording" : "Auto pickup";
  $("#caption").textContent = (own ? "Your voice" : "Synthetic voice") + (fresh ? " · Live Sarvam result" : " · Saved Sarvam result");
  const correct = result.gate === expected;
  const unclear = result.gate == null;
  $("#question").textContent = unclear ? "AI couldn’t pick a gate" :
    correct ? "AI found the right gate" : "AI picked the wrong gate";
  const scores = $(".scores");
  scores.replaceChildren();
  for (const [label, gate] of [[own?"You said":"Your pick",choice],["AI pick",result.gate],["Pickup",expected]]) {
    const cell = document.createElement("div");
    const title = document.createElement("small");
    title.textContent = label;
    cell.append(title,gate && gate !== "?" ? "Gate "+gate : "Unsure");
    scores.append(cell);
  }
  $("#impact").textContent = unclear ? "Ask the passenger to confirm before sending the auto." :
    !correct ? `The auto would go to Gate ${result.gate}. The passenger is at Gate ${expected}.` :
    !fresh ? "Saaras wrote “मटाना” for “मत आना” (don’t come). The auto still gets to Gate 4." :
    `The driver and passenger would meet at Gate ${expected}.`;
  $("#details").open = false;
  $("#transcript").textContent = result.transcript || "(No words detected)";
  $("#credit").textContent = [result.stt, result.mode, result.llm].join(" · ");
  $("#run").hidden = !live;
  $("#run").textContent = fresh ? "Run again ↗" : "Run live ↗";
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
  record.disabled = $("#target").disabled = $("#studio .close").disabled = lock;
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
    $("#target").disabled = !!stopMic;
    if (!stopMic) record.textContent = pending ? "Record again" : "Start recording";
  }
};

async function analyze(own) {
  if (busy) return;
  busy = true;
  player.pause();
  preview.pause();
  const clip = own ? pending : samples;
  const status = $(own ? "#msg" : "#error");
  status.textContent = "Listening with Saaras and Sarvam 105B…";
  micLock(true);
  for (const id of ["#run","#send","#reset","#recordOpen"]) $(id).disabled = true;
  try {
    const result = await listen(clip);
    if (own) {
      expected = +$("#target").value;
      choice = expected;
      setClip(clip);
      studio.close();
    }
    status.textContent = $("#error").textContent = "";
    showResult(result,true);
  } catch(error) {
    status.textContent = error.message;
  } finally {
    micLock(false);
    for (const id of ["#run","#send","#reset","#recordOpen"]) $(id).disabled = false;
    busy = false;
  }
}
$("#run").onclick = () => analyze(false);
$("#send").onclick = () => analyze(true);
