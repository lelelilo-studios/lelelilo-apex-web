const here = name => {
  const url = new URL(name, import.meta.url);
  url.search = new URL(import.meta.url).search;
  return url;
};
let begun = null;
export function start() {
  begun ??= open().catch(e => {
    console.warn('no sound:', e && e.message ? e.message : e);
    return false;
  });
  return begun;
}
async function open() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context || !window.AudioWorkletNode) throw new Error('this browser has no audio worklet');
  const context = new Context({ latencyHint: 'interactive' });
  const awake = context.resume();
  const door = context.createGain();
  door.connect(context.destination);
  let node = null, wanted = true, ready = false, sleeping = 0;
  const post = (m, moved) => { if (node) node.port.postMessage(m, moved || []); };
  const wake = () => {
    clearTimeout(sleeping);
    if (context.state !== 'running') context.resume().catch(() => {});
    door.gain.cancelScheduledValues(context.currentTime);
    door.gain.setTargetAtTime(1, context.currentTime, 0.02);
  };
  window.__apex_audio = {
    frame: f => post({ frame: f }),
    event: (id, a, b) => { if (ready) post({ event: [id, a, b] }); },
    say: i => { if (ready) post({ say: i }); },
    suspend: () => {
      wanted = false;
      door.gain.setTargetAtTime(0, context.currentTime, 0.012);
      clearTimeout(sleeping);
      sleeping = setTimeout(() => context.suspend().catch(() => {}), 70);
    },
    resume: () => { wanted = true; wake(); },
  };
  for (const what of ['pointerup', 'touchend', 'keydown']) {
    window.addEventListener(what, () => { if (wanted && context.state !== 'running') wake(); }, { passive: true });
  }
  const [bytes] = await Promise.all([
    fetch(here('audio.wasm')).then(r => { if (!r.ok) throw new Error(`audio.wasm: ${r.status}`); return r.arrayBuffer(); }),
    context.audioWorklet.addModule(here('audio-worklet.js')),
  ]);
  node = new AudioWorkletNode(context, 'apex-audio', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  const opened = new Promise((yes, no) => {
    node.port.onmessage = ({ data }) => {
      if (data.ready) { ready = true; yes(); }
      if (data.failed) { ready = false; no(new Error(data.failed)); }
    };
    node.onprocessorerror = () => no(new Error('the audio thread stopped'));
  });
  node.connect(door);
  post({ module: bytes });
  await opened;
  await awake.catch(() => {});
  recordings(bytes, context, post).catch(() => {});
  return true;
}
async function recordings(bytes, context, post) {
  const listed = folder => fetch(here(`${folder}/index.json`)).then(r => (r.ok ? r.json() : [])).catch(() => []);
  const [spoken, heard] = await Promise.all([listed('voice'), listed('sfx')]);
  if (!spoken.length && !heard.length) return;
  const w = (await WebAssembly.instantiate(bytes, {})).instance.exports;
  const text = new TextDecoder();
  const names = [];
  for (let i = 0; w.name_len(i); i++) names.push(text.decode(new Uint8Array(w.memory.buffer, w.name_at(i), w.name_len(i))));
  const lines = w.voices();
  const has = new Set([...spoken.map(id => `voice/${id}`), ...heard.map(id => `sfx/${id}`)]);
  const all = names.map((id, i) => ({ i, file: `${i < lines ? 'voice' : 'sfx'}/${id}` })).filter(r => has.has(r.file));
  const soon = r => (r.i < lines ? 1 : r.i < lines + w.urgent() ? 0 : 2);
  const left = all.sort((a, b) => soon(a) - soon(b) || a.i - b.i);
  const one = async ({ i, file }) => {
    const got = await fetch(here(`${file}.ogg`));
    if (!got.ok) return;
    const sound = await context.decodeAudioData(await got.arrayBuffer());
    const raw = sound.getChannelData(0);
    await new Promise(go => setTimeout(go, 0));
    const at = w.tray(raw.length);
    new Float32Array(w.memory.buffer, at, raw.length).set(raw);
    const n = i < lines ? w.prepare(i, sound.sampleRate) : w.prepare_noise(i - lines, sound.sampleRate);
    const pcm = new Float32Array(w.memory.buffer, w.tray_at(), n).slice();
    post(i < lines ? { voice: i, pcm } : { sound: i - lines, pcm }, [pcm.buffer]);
  };
  await Promise.all([0, 1, 2].map(async () => {
    while (left.length) await one(left.shift()).catch(() => {});
  }));
}
