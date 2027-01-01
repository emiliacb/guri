/** What comes from the microphone, in pieces of a tenth of a second at the 16 kHz that the recognizer wants, and whether there is sound in each one. */
const PIECE = 1_600;

class Microphone extends AudioWorkletProcessor {
  step = sampleRate / 16_000;
  at = 0; // where the next sample is, in what just came: a negative one is between the last and the first
  last = 0; // of what came before, as it was, and softened
  old = 0;
  out = [];
  floor = 0; // how loud it is when nobody speaks: it goes down at once, and up slowly

  /** Without what is too high for 16 kHz, or it would come back as noise. */
  soften = (heard) => this.step < 2 ? heard : heard.map((one, i) => ((i ? heard[i - 1] : this.last) + one + (heard[i + 1] ?? one)) / 3);

  process([[heard]]) {
    if (!heard) return true;
    const soft = this.soften(heard);
    const end = heard.length - 1;
    for (; this.at < end; this.at += this.step) {
      const before = Math.floor(this.at);
      const from = before < 0 ? this.old : soft[before];
      this.out.push(from + (soft[before + 1] - from) * (this.at - before));
    }
    this.at -= heard.length;
    [this.last, this.old] = [heard[end], soft[end]];
    while (this.out.length >= PIECE) this.send(Float32Array.from(this.out.splice(0, PIECE)));
    return true;
  }

  send(sound) {
    const loud = Math.sqrt(sound.reduce((sum, one) => sum + one * one, 0) / PIECE);
    this.floor = Math.min(Math.max(this.floor, 0.002) * 1.003, loud);
    this.port.postMessage({ sound, loud, is: loud >= 3 * this.floor + 0.002 });
  }
}
registerProcessor("microphone", Microphone);
