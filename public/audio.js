// Automatic volume would even out the very thing stress is heard by.
const MIC = { audio: { channelCount: 1, autoGainControl: false } };

// Reports 0..1 every frame, until the function it returns is called.
function meter(analyser, onLevel) {
  const samples = new Float32Array(analyser.fftSize);
  let frame = requestAnimationFrame(function tick() {
    analyser.getFloatTimeDomainData(samples);
    onLevel(Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) * 3));
    frame = requestAnimationFrame(tick);
  });
  return () => cancelAnimationFrame(frame);
}

function toWav(parts, rate) {
  const samples = parts.reduce((sum, part) => sum + part.length, 0);
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (at, word) => [...word].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples * 2, true);
  let at = 44;
  for (const part of parts) for (const value of part) { view.setInt16(at, Math.max(-1, Math.min(1, value)) * 32767, true); at += 2; }
  return new Blob([view], { type: "audio/wav" });
}

// Rewind: opens the microphone and remembers the last 30 seconds in this tab. take()
// closes it and resolves with them; stop() closes it and forgets them.
export async function remember(onLevel) {
  const stream = await navigator.mediaDevices.getUserMedia(MIC);
  const context = new AudioContext({ sinkId: { type: "none" } });
  const analyser = context.createAnalyser();
  let stopMeter = () => {};
  const stop = () => {
    stopMeter();
    stream.getTracks().forEach((track) => track.stop());
    if (context.state !== "closed") context.close();
  };
  try {
    await context.audioWorklet.addModule("/memory.js");
    await context.resume();
    const memory = new AudioWorkletNode(context, "memory", { numberOfOutputs: 0 });
    const source = context.createMediaStreamSource(stream);
    source.connect(memory);
    source.connect(analyser);
    stopMeter = meter(analyser, onLevel);
    return {
      sampleRate: stream.getAudioTracks()[0].getSettings().sampleRate ?? context.sampleRate,
      stop,
      take: () => new Promise((resolve) => {
        memory.port.onmessage = ({ data }) => { stop(); resolve(toWav(data, context.sampleRate)); };
        memory.port.postMessage("take");
      }),
    };
  } catch (error) {
    stop();
    throw error;
  }
}

// Opens the microphone and records until stop(). onLevel gets 0..1 every frame.
export async function record(onLevel) {
  const stream = await navigator.mediaDevices.getUserMedia(MIC);
  // Record before anything else: setting up the meter takes long enough to lose
  // the first word.
  const chunks = [];
  const recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
  recorder.start();

  // No output device: otherwise the meter freezes whenever the speakers are asleep.
  const context = new AudioContext({ sinkId: { type: "none" } });
  await context.resume();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);

  const stopMeter = meter(analyser, onLevel);

  return {
    sampleRate: context.sampleRate,
    // Resolves with the recording as the browser encoded it. The server converts it.
    async stop() {
      stopMeter();
      recorder.stop();
      await stopped;
      stream.getTracks().forEach((track) => track.stop());
      context.close();
      return new Blob(chunks, { type: recorder.mimeType.split(";")[0] });
    },
  };
}

// Last resort, when neither Whisper nor Gemma can transcribe. Call when the button
// goes down; stop() resolves with the text. Chrome can do this on the device if its
// language pack is installed. Otherwise the browser sends the audio to its maker.
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canRecognize = Boolean(Recognition);

export async function recognize() {
  const recognition = new Recognition();
  recognition.lang = "en-US";
  recognition.continuous = true;
  const local = await Recognition.available?.({ langs: ["en-US"], processLocally: true }).catch(() => null);
  if (local === "available") recognition.processLocally = true;
  let text = "";
  let problem = null;
  recognition.onresult = (event) => {
    text = [...event.results].map((result) => result[0].transcript.trim()).join(" ");
  };
  recognition.onerror = (event) => { problem = event.error; };
  const ended = new Promise((resolve) => { recognition.onend = resolve; });
  recognition.start();
  return {
    async stop() {
      recognition.stop();
      await ended;
      if (!text && problem && problem !== "no-speech") throw new Error("This browser could not transcribe that. Use Type.");
      return text;
    },
  };
}
