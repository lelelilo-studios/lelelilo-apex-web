class ApexAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wasm = null;
    this.early = [];
    this.port.onmessage = ({ data }) => {
      try {
        if (data.module) this.open(data.module);
        else if (this.wasm) this.take(data);
        else if (!data.event && data.say === undefined) this.early.push(data);
      } catch (e) {
        this.fail(e);
      }
    };
  }
  async open(bytes) {
    try {
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const w = instance.exports;
      w.make(sampleRate);
      this.wasm = w;
      this.view();
      for (const m of this.early.splice(0)) this.take(m);
      this.port.postMessage({ ready: true });
    } catch (e) {
      this.fail(e);
    }
  }
  view() {
    const w = this.wasm, b = w.memory.buffer;
    this.buffer = b;
    this.numbers = new Float32Array(b, w.frame_at(), w.frame_len());
    this.sides = [0, 1].map(c => new Float32Array(b, w.out_at(c), 1024));
  }
  put(pcm) {
    const at = this.wasm.tray(pcm.length);
    new Float32Array(this.wasm.memory.buffer, at, pcm.length).set(pcm);
  }
  take(m) {
    const w = this.wasm;
    if (m.frame) {
      if (this.buffer !== w.memory.buffer) this.view();
      this.numbers.set(m.frame.subarray(0, this.numbers.length));
      w.frame();
    } else if (m.event) {
      w.event(m.event[0], m.event[1] || 0, m.event[2] || 0);
    } else if (m.say !== undefined) {
      w.say(m.say);
    } else if (m.voice !== undefined) {
      this.put(m.pcm);
      w.take_voice(m.voice);
    } else if (m.sound !== undefined) {
      this.put(m.pcm);
      w.take_sound(m.sound);
    }
  }
  fail(e) {
    this.wasm = null;
    this.dead = true;
    this.port.postMessage({ failed: String(e) });
  }
  process(_, [out]) {
    if (this.dead) return false;
    const w = this.wasm;
    if (!w || !out.length) return true;
    try {
      const n = out[0].length;
      for (let i = 0; i < n; i += 1024) {
        const k = Math.min(1024, n - i);
        w.render(k);
        if (this.buffer !== w.memory.buffer) this.view();
        out.forEach((side, c) => side.set(this.sides[c & 1].subarray(0, k), i));
      }
    } catch (e) {
      this.fail(e);
      return false;
    }
    return true;
  }
}
registerProcessor('apex-audio', ApexAudio);
