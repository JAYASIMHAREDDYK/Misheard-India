// Only model outputs enter this view. Scoring against the answer key stays separate.
const $ = selector => document.querySelector(selector);
const percent = n => Number.isFinite(n) ? (100 * n).toFixed(1) + "%" : "Unavailable";
const gate = n => n == null ? "Unsure" : "Gate " + n;

export function displayReview(result) {
  const r = result.review;
  const ready = r?.action === "proceed";
  const gemma = r?.unavailable.includes(r.reader) ? "Unavailable" : gate(r?.gate);
  const reason = {
    disagreement: "The readers picked different gates.",
    missing: "At least one reader couldn’t identify a pickup gate.",
    ambiguous: "Prism scored the directions below the clarity threshold.",
    unavailable: "A model check was unavailable. Try a live rerun."
  };
  $("#verdict").dataset.status = ready ? "proceed" : "confirm";
  $("#action").textContent = ready ? "Picks agree · Gate " + result.gate : "Ask the passenger again";
  $("#clarity").textContent = "Prism clarity · " + percent(r?.clarity);
  $("#reason").textContent = !r ? "No second opinion was saved." :
    !result.transcript ? "No speech detected. Please record again." :
    ready ? "Gemma 4 on Token Factory agrees with 105B. Prism checks whether the transcript gives a clear pickup." :
    "Gemma 4 · " + gemma + ". " + reason[r.reason];
  if (r?.unavailable.includes(r.reader)) {
    $("#reason").textContent = "Gemma 4 on Token Factory was unavailable. Try a live rerun.";
  }
  $("#explanation").textContent = r ?
    "We require two matching picks and at least " + Math.round(r.threshold*100) +
    "% clarity from Sarvam Prism. The score estimates whether this transcript gives one clear destination. It cannot verify the words against the audio." : "";
}

function comparisonRow(label, result) {
  const section = document.createElement("section");
  const title = document.createElement("strong");
  title.textContent = label;
  const words = document.createElement("p");
  words.lang = result.language;
  words.textContent = result.transcript;
  const scores = document.createElement("small");
  const r = result.review;
  scores.textContent = "105B · " + gate(result.gate) + "     Gemma 4 · " + gate(r.gate) +
    "     Prism · " + percent(r.clarity);
  const message = document.createElement("div");
  message.textContent = r.action === "confirm"
    ? "Ask again. The passenger hasn’t given a pickup gate."
    : `Wrong turn. The app would send the auto to Gate ${result.gate}.`;
  section.dataset.status = r.action === "confirm" ? "proceed" : "confirm";
  section.append(title, words, scores, message);
  return section;
}

export function setupExample(player) {
  const dialog = $("#case");
  const audio = $("#shortClip");
  const comparison = $("#comparison");
  $("#example").onclick = async () => {
    player.pause();
    dialog.showModal();
    comparison.textContent = "Loading the saved comparison…";
    try {
      const response = await fetch("/cutoff.json");
      if (!response.ok) throw Error();
      const sample = await response.json();
      comparison.replaceChildren(
        comparisonRow("Saaras transcript",sample),
        comparisonRow("Same phrase, corrected by hand",sample.control)
      );
    } catch {
      comparison.textContent = "Couldn’t load the comparison. Close and reopen to retry.";
    }
  };
  dialog.onclose = () => {audio.pause();audio.currentTime = 0};
  $("#caseDone").onclick = () => dialog.close();
}
