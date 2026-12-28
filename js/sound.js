// Звуки звонка. Делаются прямо в браузере (Web Audio), отдельные файлы не нужны.
let ctx = null, ringing = null;

function context() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!ctx && AudioContext) ctx = new AudioContext();
  return ctx;
}

// Браузер разрешает звук только после касания или нажатия на странице,
// поэтому готовим его заранее, при любом действии пользователя.
function unlock() {
  const c = context();
  if (c && c.state !== 'running') c.resume().catch(() => {});
}
for (const type of ['click', 'touchend', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

// ноты: [частота в герцах, начало в секундах, длительность]
const RINGS = {
  in: { every: 2000, volume: 0.35, vibrate: [300, 200, 300], notes: [[784, 0, 0.18], [988, 0.2, 0.18], [1175, 0.4, 0.35], [784, 0.9, 0.18], [1175, 1.1, 0.4]] },
  out: { every: 4000, volume: 0.12, notes: [[425, 0, 1]] },
};

function tick(r) {
  if (ringing !== r) return;
  if (r.ring.vibrate) navigator.vibrate?.(r.ring.vibrate);
  if (ctx?.state !== 'running') return; // ещё не было касания: молчим, а не копим звуки
  const from = ctx.currentTime + 0.05;
  for (const [freq, start, length] of r.ring.notes) {
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = freq;
    gain.gain.setValueAtTime(0, from + start);
    gain.gain.linearRampToValueAtTime(r.ring.volume, from + start + 0.02);
    gain.gain.setValueAtTime(r.ring.volume, from + start + length - 0.05);
    gain.gain.linearRampToValueAtTime(0, from + start + length);
    tone.connect(gain).connect(r.out);
    tone.start(from + start);
    tone.stop(from + start + length);
  }
}

export function stopRing() {
  if (!ringing) return;
  clearInterval(ringing.timer);
  ringing.out?.disconnect();
  if (ringing.ring.vibrate) navigator.vibrate?.(0);
  ringing = null;
}

// kind: 'in' — нам звонят, 'out' — гудки, пока ждём ответа
export function startRing(kind) {
  if (ringing?.kind === kind) return;
  stopRing();
  const c = context();
  const r = (ringing = { kind, ring: RINGS[kind], out: c?.createGain() });
  r.out?.connect(c.destination);
  r.timer = setInterval(() => tick(r), r.ring.every);
  if (c && c.state !== 'running') {
    tick(r); // вибрация не ждёт звука
    c.resume().then(() => tick(r)).catch(() => {});
  } else tick(r);
}
