// Rewind's memory: a loop that holds the last 30 seconds of sound and overwrites the
// rest. It lives in this tab, and is only read when you ask for it.
const SECONDS = 30;

registerProcessor("memory", class extends AudioWorkletProcessor {
  loop = new Float32Array(SECONDS * sampleRate);
  at = 0;
  full = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      const sound = this.full ? [this.loop.subarray(this.at), this.loop.subarray(0, this.at)] : [this.loop.subarray(0, this.at)];
      this.port.postMessage(sound.map((part) => part.slice()));
      this.loop.fill(0);
      this.at = 0;
      this.full = false;
    };
  }

  process([[sound]]) {
    for (const value of sound ?? []) {
      this.loop[this.at++] = value;
      if (this.at === this.loop.length) { this.at = 0; this.full = true; }
    }
    return true;
  }
});
