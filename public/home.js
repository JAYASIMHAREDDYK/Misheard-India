import { startRecording, wav, loadClip } from "./audio.js";

const $ = selector => document.querySelector(selector);
const cards = await fetch("/scenes/cards.json").then(r=>r.json()).catch(()=>[]);
const deck = await fetch("/rounds/deck.json").then(r=>r.json()).catch(()=>[]);
if (!cards.length || !deck.length) {
  $("#error").textContent = "Couldn’t load the challenge deck. Please reload.";
  throw Error("Deck unavailable");
}
const names = Object.fromEntries(deck.map(d=>[d.code,d.name]));
const models = ["Sarvam 105B","Gemma 4"];
const clipUrl = item => "/scenes/"+item.id+".wav";
const title = item => item.title+" · "+names[item.code];
const label = (item,index) => item.options[index] ?? "Unsure";
const stopAudio = dialog => dialog.querySelectorAll("audio").forEach(a=>a.pause());
const stats = {};
function restore() {
  try { Object.assign(stats,JSON.parse(sessionStorage.getItem("mi:session") || "{}")) } catch {}
}
function save() {
  try { sessionStorage.setItem("mi:session",JSON.stringify(stats)) } catch {}
}
restore();
stats.picks ??= {};
stats.votes ??= {};
stats.drift ??= {};
stats.feedback ??= {};
const chosen = () => cards.filter(c=>c.id in stats.picks);
function node(tag,text,cls) {
  const el=document.createElement(tag);
  if (cls) el.className=cls;
  if (text!==undefined) el.textContent=text;
  return el;
}
function panel(parent,name,value,lang) {
  const section=node("div",undefined,"panel");
  const p=node("p",value);
  if (lang) p.lang=lang;
  section.append(node("b",name),p);
  parent.append(section);
}
function entry(parent,name,value) {
  const row=node("div",undefined,"entry");
  row.append(node("span",name),node("strong",value));
  parent.append(row);
}
function buttons(parent,values,select) {
  parent.replaceChildren();
  values.forEach((value,i)=>{
    const b=node("button",value);
    b.setAttribute("aria-pressed","false");
    b.onclick=()=>{
      for (const child of parent.children) child.setAttribute("aria-pressed",String(child===b));
      select(i);
    };
    parent.append(b);
  });
}
function show(id) {
  const dialog=$(id);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}
document.querySelectorAll("dialog").forEach(d=>{
  d.querySelector(".close").onclick=()=>d.close();
  d.addEventListener("close",()=>stopAudio(d));
  d.addEventListener("play",e=>{
    for (const a of d.querySelectorAll("audio")) if (a!==e.target) a.pause();
  },true);
});

function drawGrid() {
  $("#grid").replaceChildren();
  [...cards,{id:"pickup",title:"Auto pickup"}].forEach((c,i)=>{
    const pickup=c.id==="pickup";
    const tile=node(pickup?"a":"button",undefined,"tile");
    if (pickup) tile.href="/pickup/";
    else tile.onclick=()=>round(c);
    const art=node("span",undefined,"art"+(pickup?" auto":""));
    art.style.setProperty("--x",i%3*50+"%");
    art.style.setProperty("--y",Math.floor(i/3)*50+"%");
    const info=node("span",undefined,"tileInfo");
    const badge=node("i",c.id in stats.picks?"✓":"↗");
    badge.setAttribute("aria-hidden","true");
    info.append(node("b",c.title),node("small",pickup?"10 languages":names[c.code]),badge);
    tile.append(art,info);
    $("#grid").append(tile);
  });
  $("#progress").textContent=chosen().length ? "My results · "+chosen().length+" played ↗" : "My results ↗";
}
drawGrid();
const resume=()=>round(cards.find(c=>!(c.id in stats.picks)) || cards[0]);
$("#start").onclick=resume;
$("#resume").onclick=()=>{$("#insights").close();resume()};
function round(item) {
  const audio=$("#clip");
  audio.src=clipUrl(item);
  $("#sceneName").textContent=title(item);
  $("#question").textContent=item.question;
  $("#result").hidden=true;
  const reveal=$("#reveal");
  reveal.hidden=false;
  reveal.disabled=true;
  const options=$("#options");
  options.hidden=false;
  let pick;
  buttons(options,[...item.options,"Unsure"],i=>{pick=i;reveal.disabled=false});
  show("#round");
  reveal.onclick=()=>{
    stats.picks[item.id]=pick;
    save();
    drawGrid();
    reveal.hidden=options.hidden=true;
    $("#result").hidden=false;
    $("#outcome").textContent=(pick===item.answer?"You got it. ":"The answer is ")+label(item,item.answer)+".";
    const scores=$("#scores");
    scores.replaceChildren();
    [pick,...item.picks].forEach((v,i)=>entry(scores,["You",...models][i],label(item,v)));
    $("#impact").textContent=item.meaning+" "+item.impact;
    $("#round details").open=false;
    $("#words").replaceChildren();
    panel($("#words"),"Original script",item.script,item.code);
    panel($("#words"),"Saaras transcript",item.transcript,item.code);
    $("#retry").onclick=()=>round(item);
    const next=cards.slice(cards.indexOf(item)+1).concat(cards).find(c=>!(c.id in stats.picks));
    $("#next").textContent=next?"Next challenge →":"See results →";
    $("#next").onclick=()=>{ if (next) round(next); else {$("#round").close();insights()} };
    $("#next").focus({preventScroll:true});
    $("#round").scrollTop=0;
  };
}

function insights() {
  const host=$("#insightBody");
  host.replaceChildren();
  const cases=chosen();
  if (cases.length) {
    host.append(node("p","Correct answers on your latest attempt for each everyday clip."));
    ["You",...models].forEach((name,i)=>{
      const correct=cases.filter(c=>(i===0?stats.picks[c.id]:c.picks[i-1])===c.answer);
      entry(host,name,correct.length+" / "+cases.length);
    });
    for (const c of cases) {
      const b=node("button",c.title+" · "+(c.answer===stats.picks[c.id]?"Correct":"Review")+" ↗","choice");
      b.onclick=()=>{$("#insights").close();round(c)};
      host.append(b);
    }
  } else host.append(node("p","Play an everyday challenge to compare your answers with 105B and Gemma 4."));
  const count=(data,v)=>Object.values(data).filter(n=>n===v).length;
  const votes=Object.keys(stats.votes).length;
  if (votes) entry(host,"Arena votes",`105B ${count(stats.votes,0)} · Gemma ${count(stats.votes,1)} · Ties ${count(stats.votes,2)}`);
  const rated=Object.keys(stats.drift).length;
  if (rated) entry(host,"Translations you flagged",count(stats.drift,1)+" / "+rated);
  if (stats.feedback.total) entry(host,"Voice tests you marked accurate",(stats.feedback[0]||0)+" / "+stats.feedback.total);
  host.append(node("small","Auto pickup has its own recap. Results describe these clips only. No microphone audio or transcripts are saved here."));
  show("#insights");
}

const example=$("#example");
cards.forEach(c=>example.add(new Option(title(c),c.id)));
function experiment(kind) {
  $("#toolTitle").textContent=kind==="arena"?"Model Arena":"Translation Drift";
  example.value=kind==="arena"?"phone":"rail";
  function display() {
    const item=cards.find(c=>c.id===example.value);
    $("#original").src=clipUrl(item);
    const body=$("#experimentBody");
    body.replaceChildren();
    const next=node("button","Next example →","btn fill");
    next.onclick=()=>{example.selectedIndex=(example.selectedIndex+1)%cards.length;display()};
    if (kind==="arena") {
      body.append(node("p","Which reading best preserves what you heard? Names appear after you vote."));
      const first=Math.random()<0.5?0:1;
      const readers=[first,1-first];
      function vote(index) {
        stats.votes[item.id]=index;
        save();
        body.replaceChildren(node("h3",index===2?"You called a tie":"You preferred "+models[index]));
        readers.forEach(i=>panel(body,models[i],item.readings[i]));
        panel(body,"Meaning of the original script",item.meaning);
        body.append(next);
      }
      readers.forEach(i=>{
        const btn=node("button",item.readings[i],"choice");
        btn.onclick=()=>vote(i);
        body.append(btn);
      });
      const tie=node("button","Both equally close","link");
      tie.onclick=()=>vote(2);
      body.append(tie);
    } else {
      body.append(node("p","Sarvam Translate took the Saaras transcript through English and back. Did any detail change?"));
      panel(body,"Original transcript · "+names[item.code],item.transcript,item.code);
      panel(body,"English translation",item.drift.english);
      panel(body,"Back to "+names[item.code],item.drift.back,item.code);
      const controls=node("div",undefined,"options"), feedback=node("div");
      buttons(controls,["Meaning kept","Meaning changed"],i=>{
        stats.drift[item.id]=i;
        save();
        feedback.replaceChildren();
        panel(feedback,"Original meaning for comparison",item.meaning);
        feedback.append(next);
        next.scrollIntoView({block:"nearest"});
      });
      body.append(controls,feedback);
    }
    $("#experiment").scrollTop=0;
  }
  example.onchange=display;
  display();
  show("#experiment");
}

const studio=$("#studio"), language=$("#language"), record=$("#record"), sample=$("#sample"), send=$("#send");
const status=$("#status");
deck.forEach(d=>language.add(new Option(d.name,d.code)));
let finish, timer, input, url, request, generation=0;
let live=false;
function clearInput() {
  if(url) URL.revokeObjectURL(url);
  url=null;
  input=null;
  for (const a of studio.querySelectorAll("audio")) {a.pause();a.removeAttribute("src");a.load()}
  $("#preview").hidden=$("#response").hidden=true;
  $("#analysis").replaceChildren();
  $("#advice").textContent=status.textContent="";
}
function controls(locked) {
  language.disabled=sample.disabled=send.disabled=locked;
  record.disabled=locked;
}
function cancel() {
  generation++;
  clearInterval(timer);
  if (finish) finish().catch(()=>{});
  finish=null;
  request?.abort();
  request=null;
  clearInput();
  controls(false);
  record.textContent="● Record up to 12s";
}
studio.addEventListener("close",cancel);
language.onchange=clearInput;
function preview(clip,message) {
  input=clip;
  url=URL.createObjectURL(wav(clip));
  $("#source").src=url;
  $("#preview").hidden=false;
  status.textContent=message;
  send.disabled=!live;
}
sample.onclick=async()=>{
  const nonce=++generation;
  clearInput();
  controls(true);
  try {
    const item=cards.find(c=>c.code===language.value);
    const clip=await loadClip(item?clipUrl(item):"/rounds/od-IN.wav");
    if(nonce===generation) preview(clip,live?"Synthetic sample loaded. Review it before sending.":"Live analysis needs server access.");
  } catch {if (nonce===generation) status.textContent="Couldn’t load the sample. Please retry."}
  finally {if(nonce===generation){controls(false);send.disabled=!live}}
};
record.onclick=async()=>{
  const nonce=++generation;
  controls(true);
  try {
    if (!finish) {
      clearInput();
      status.textContent="Waiting for microphone access…";
      const stop=await startRecording();
      if(nonce!==generation){stop().catch(()=>{});return}
      finish=stop;
      let remaining=12;
      record.disabled=false;
      record.textContent="■ Stop · 12s";
      status.textContent="Listening on this device…";
      timer=setInterval(()=>{
        record.textContent="■ Stop · "+(--remaining)+"s";
        if(!remaining) record.click();
      },1000);
    } else {
      clearInterval(timer);
      const stop=finish;
      finish=null;
      const clip=await stop();
      if(nonce===generation) preview(clip,live?"Ready for review.":"Live analysis needs server access.");
    }
  } catch(error) {
    if(nonce===generation) status.textContent="Recording unavailable. Check microphone permissions or use a sample.";
  } finally {
    if(nonce===generation&&!finish){
      controls(false);send.disabled=!live;
      record.textContent="● Record up to 12s";
    }
  }
};
function report(data) {
  const host=$("#analysis");
  host.replaceChildren();
  const {transcript,primary,second,decision,playback}=data;
  if(!transcript){status.textContent="No speech detected. Try a louder recording.";return}
  status.textContent=decision?.topic||"Your result";
  panel(host,"Saaras heard",transcript,language.value);
  panel(host,models[0],primary?.meaning||"Reading unavailable");
  panel(host,models[1],second?.meaning||"Reading unavailable");
  if (Number.isFinite(decision?.match)) {
    const percent=(100*decision.match).toFixed(1);
    panel(host,"Prism · "+percent+"% agreement",decision.match<0.8
      ?"The readings may differ. Check numbers, names, dates and words like “don’t” before acting."
      :"The readings are similar. Both rely on the same transcript, so check for missed words.");
  }
  $("#readback").hidden=!playback;
  if(playback){
    panel(host,"105B in "+names[language.value],primary.spoken,language.value);
    $("#spoken").src="data:audio/wav;base64,"+playback;
  } else host.append(node("small","Spoken playback unavailable for this reading."));
  $("#response").hidden=false;
  $("#advice").textContent="";
  $("#feedback").hidden=!primary;
  $("#response h3").hidden=!primary;
  buttons($("#feedback"),["Yes","Partly","No"],i=>{
    stats.feedback.total=(stats.feedback.total||0)+1;
    stats.feedback[i]=(stats.feedback[i]||0)+1;
    save();
    for (const b of $("#feedback").children) b.disabled=true;
    $("#advice").textContent=i===0?"Marked accurate in this tab.":"Marked for this session. Replay your audio and compare the transcript with the interpretations.";
  });
  status.scrollIntoView({block:"start"});
}
send.onclick=async()=>{
  if(!input||!live||send.disabled) return;
  const nonce=++generation;
  controls(true);
  stopAudio(studio);
  $("#response").hidden=true;
  status.textContent="Transcribing, comparing two readings and preparing playback…";
  request=new AbortController();
  try {
    const res=await fetch("/api/voice",{method:"POST",headers:{"X-Clip-Language":language.value},body:wav(input),signal:request.signal});
    const result=await res.json();
    if(nonce!==generation) return;
    if(!res.ok) throw Error(result.error);
    report(result);
  } catch(e) {
    if(nonce===generation) status.textContent=e instanceof SyntaxError?"Analysis unavailable. Try again later.":e.message;
  } finally {
    if(nonce===generation){request=null;controls(false)}
  }
};
for (const button of document.querySelectorAll("[data-open]")) {
  button.onclick=()=>{
    const kind=button.dataset.open;
    if(kind==="insights") insights();
    else if(kind==="studio") show("#studio");
    else experiment(kind);
  };
}
fetch("/api/status").then(r=>r.json()).then(info=>{
  $("#lab").hidden=!info.lab;
  live=info.live;
  if(input&&!request) send.disabled=!live;
}).catch(()=>{status.textContent="Live service unavailable."});
