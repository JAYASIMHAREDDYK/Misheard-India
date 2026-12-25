// Shared with the Noise Lab. All samples are mono Float32 at 16 kHz.
export const RATE = 16000;

export async function loadClip(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error("Could not load the audio.");
  const bytes = await response.arrayBuffer();
  const context = new OfflineAudioContext(1, 1, RATE);
  return (await context.decodeAudioData(bytes)).getChannelData(0);
}

export function wav(samples) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2));
  function tag(offset, name) {
    [...name].forEach((char, i) => data.setUint8(offset+i, char.charCodeAt(0)));
  }
  tag(0, "RIFF"); tag(8, "WAVE"); tag(12, "fmt "); tag(36, "data");
  for (const [i, v] of [[4, data.byteLength-8],[16,16],[24,RATE],[28,RATE*2],[40,samples.length*2]]) data.setUint32(i,v,true);
  for (const [i, v] of [[20,1],[22,1],[32,2],[34,16]]) data.setUint16(i,v,true);
  samples.forEach((v, i) => data.setInt16(44+i*2, Math.max(-32768,Math.min(32767,Math.round(v*32768))),true));
  return new Blob([data], {type:"audio/wav"});
}

export async function listen(samples, signal, language="hi-IN", {review=false}={}) {
  const headers = {"X-Clip-Language":language};
  if (review) headers["X-Pickup-Review"] = "1";
  const res = await fetch("/api/listen", {method:"POST",headers,body:wav(samples),signal});
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Check the server connection.");
  return result;
}

export async function startRecording() {
  if (!navigator.mediaDevices || !window.MediaRecorder) throw Error("Use HTTPS or localhost in a browser with microphone support.");
  const stream = await navigator.mediaDevices.getUserMedia({audio:true});
  try {
    const recorder = new MediaRecorder(stream);
    const parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    const done = new Promise((resolve,reject) => {
      recorder.onerror = () => reject(Error("Recording failed."));
      recorder.onstop = () => resolve(new Blob(parts,{type:recorder.mimeType}));
    });
    recorder.start();
    return async function stop() {
      try {
        if (recorder.state !== "inactive") recorder.stop();
        const clip = await done;
        const context = new OfflineAudioContext(1, 1, RATE);
        const samples = (await context.decodeAudioData(await clip.arrayBuffer())).getChannelData(0).slice(0,12*RATE);
        if (samples.length < RATE/2 || !samples.some(v => Math.abs(v)>0.005)) throw Error("Try a longer or louder recording.");
        return samples;
      } finally {stream.getTracks().forEach(t => t.stop())}
    };
  } catch (error) {stream.getTracks().forEach(t => t.stop()); throw error}
}
