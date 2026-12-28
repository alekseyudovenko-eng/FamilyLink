// Не даём экрану гаснуть во время звонка. Браузер сам снимает запрет, когда приложение
// сворачивают, поэтому при возвращении просим снова.
let wanted = false, lock = null, asking = false;

async function sync() {
  if (!wanted) {
    lock?.release().catch(() => {});
    lock = null;
    return;
  }
  if (asking || (lock && !lock.released) || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  asking = true;
  try { lock = await navigator.wakeLock.request('screen'); }
  catch { lock = null; } // например, включён режим энергосбережения
  asking = false;
  if (!wanted) sync(); // пока ждали ответа, звонок закончился
}

export function keepAwake(on) {
  wanted = on;
  sync();
}

document.addEventListener('visibilitychange', sync);
