import { start } from './audio.js?v=31a4aee';
const root = document.documentElement;
const canvas = document.getElementById('lelelilo');
const PREFIX = 'lelelilo-apex:';
let game = null, turned = false, box = null;
const still = new URLSearchParams(location.search).has('capture');
function lay() {
  const w = innerWidth, h = innerHeight;
  turned = !still && h > w;
  root.classList.toggle('turned', turned);
  const [cw, ch] = turned ? [h, w] : [w, h];
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  canvas.style.transform = turned ? `translateX(${w}px) rotate(90deg)` : '';
  box = { w: cw, h: ch };
  tellSafe();
}
function tellSafe() {
  if (!game) return;
  const s = getComputedStyle(document.getElementById('safe'));
  const [t, r, b, l] = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map(k => parseFloat(s[k]) || 0);
  if (turned) game.safe(t, r, b, l, box.w); else game.safe(l, t, r, b, box.w);
}
addEventListener('resize', lay);
addEventListener('orientationchange', () => setTimeout(lay, 120));
lay();
const place = e => (turned ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY]);
const fingers = new Map();
let next = 1;
function finger(e, phase) {
  if (!game) return;
  if (phase === 0) fingers.set(e.pointerId, next++ % 1000 + 1);
  const id = fingers.get(e.pointerId);
  if (id === undefined) return;
  const [x, y] = place(e);
  game.touch(id, phase, x, y);
  if (phase === 2) fingers.delete(e.pointerId);
}
canvas.addEventListener('pointerdown', e => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch {  } finger(e, 0); });
canvas.addEventListener('pointermove', e => finger(e, 1));
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => finger(e, 2));
for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(type, start, { once: true, passive: true });
const sound = () => window.__apex_audio;
const away = () => {
  sound()?.suspend();
  game?.hidden();
  for (const id of fingers.values()) game?.touch(id, 2, 0, 0);
  fingers.clear();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) away(); else sound()?.resume(); });
addEventListener('pagehide', away);
addEventListener('blur', () => { if (document.hidden) away(); });
const ahead = new Map();
const device = window.GPUDevice?.prototype;
const make = device?.createRenderPipeline;
if (device?.createRenderPipelineAsync) {
  device.createRenderPipeline = function (d) {
    const name = d.label || '';
    if (name.startsWith('ahead/')) {
      const own = name.slice(6);
      ahead.set(own, null);
      d.label = own;
      this.createRenderPipelineAsync(d).then(p => ahead.set(own, p), () => ahead.set(own, undefined));
      return {};
    }
    const there = ahead.get(name);
    ahead.delete(name);
    return there || make.call(this, d);
  };
}
window.__apex_shell = {
  made: name => ahead.get(name) !== null,
  frame: f => sound()?.frame(f.slice()),
  event: (id, a, b) => sound()?.event(id, a, b),
  say: line => sound()?.say(line),
  buzz: ms => { try { navigator.vibrate?.(ms); } catch {  } },
  keep: (name, text) => { try { localStorage.setItem(PREFIX + name, text); } catch {  } },
  kept: name => { try { return localStorage.getItem(PREFIX + name) ?? undefined; } catch { return undefined; } },
};
export function join(module) {
  game = module;
  window.__apex_state = () => { try { return JSON.parse(module.state()); } catch { return null; } };
  tellSafe();
  if (window.__apex_tapped) module.tapped();
  else document.getElementById('loading').addEventListener('pointerdown', e => { if (!e.target.closest('a')) module.tapped(); }, { once: true });
}
