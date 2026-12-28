// Видеозвонок и демонстрация экрана.
import { $, toast } from './util.js';
import { startRing, stopRing } from './sound.js';
import { keepAwake } from './wake.js';

export function createCall(net, { showVideo, getName }) {
  // restoring — разговор шёл, связь оборвалась, ждём, чтобы соединиться заново
  let state = 'idle'; // idle | calling | ringing | connecting | active | restoring
  let restoreUntil, restoreRetry;
  let local = null, camera = null, share = null, screenIn = null, facing = 'user', flipping = false, ringTimer;
  const canShare = !!navigator.mediaDevices?.getDisplayMedia;
  // Некоторые браузеры (особенно Safari на iPhone) не разрешают включить звук автоматически,
  // если звонок начался не прямо в этот же клик. Тогда звук откладывается до ответного нажатия.
  const muffled = new Set();

  function update() {
    const inCall = state !== 'idle';
    $('micBtn').hidden = !local;
    for (const id of ['camBtn', 'flipBtn']) $(id).hidden = !local?.getVideoTracks().length && !flipping;
    $('localVideo').classList.toggle('back', facing === 'environment'); // заднюю камеру не отзеркаливаем
    $('hangupBtn').hidden = !inCall;
    $('callBtn').disabled = !net.ready || inCall;
    $('shareBtn').disabled = !net.ready;
    $('shareBtn').classList.toggle('off', !!share);
    $('unmuteBtn').hidden = muffled.size === 0;
    const sharing = !$('screenVideo').hidden;
    $('stage').classList.toggle('sharing', sharing);
    $('stageHint').textContent =
      state === 'calling' ? 'Звоним…' : state === 'connecting' ? 'Соединяем…'
      : state === 'restoring' ? 'Связь прервалась, восстанавливаем…'
      : share ? 'Твой экран сейчас виден собеседнику'
      : state === 'idle' && !sharing ? 'Нажми 📞, чтобы позвонить' : '';
    document.body.classList.toggle('in-call', state === 'active' || state === 'restoring' || sharing);
    keepAwake(inCall || sharing || !!share);
    document.dispatchEvent(new Event('callchange'));
  }

  function setState(next) {
    state = next;
    clearTimeout(ringTimer);
    if (next === 'calling' || next === 'ringing' || next === 'connecting')
      ringTimer = setTimeout(() => { toast('Не получилось дозвониться'); hangup(); }, 45000);
    if (next !== 'restoring') { clearTimeout(restoreUntil); clearInterval(restoreRetry); }
    if (next === 'ringing') startRing('in');
    else if (next === 'calling') startRing('out');
    else stopRing();
    if (next !== 'ringing' && $('incoming').open) $('incoming').close();
    update();
  }

  async function getMedia() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: facing } });
    } catch (e) {
      try {
        const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
        toast('Камера недоступна, звоним только с голосом');
        return audio;
      } catch {
        toast('Разреши доступ к камере и микрофону в настройках браузера');
        return null;
      }
    }
  }

  const stop = (stream) => stream?.getTracks().forEach((t) => t.stop());

  function setVideo(video, stream) {
    video.srcObject = stream;
    video.classList.toggle('on', !!stream);
    muffled.delete(video);
    if (!stream) return update();
    video.play().catch(() => {
      // Браузер не дал включить звук сам — покажем кнопку, нажатие на неё само по себе разрешит звук.
      video.muted = true;
      video.play().catch(() => {});
      muffled.add(video);
      update();
    });
  }

  function unmute() {
    for (const video of muffled) video.muted = false;
    muffled.clear();
    update();
  }

  async function startLocal(expected) {
    const stream = await getMedia();
    if (!stream) return false;
    if (state !== expected) { stop(stream); return false; } // пока спрашивали доступ, звонок отменили
    local = stream;
    setVideo($('localVideo'), stream);
    return true;
  }

  function attach(call) {
    camera = call;
    if (!call) return; // нет связи с сервером поиска: при восстановлении попробуем ещё раз
    call.on('stream', (stream) => {
      if (camera !== call) return;
      $('remoteVideo').muted = false;
      setVideo($('remoteVideo'), stream);
      setState('active');
    });
    // Мы сами сначала забываем звонок, а потом закрываем его. Значит, здесь он оборвался без нас.
    call.on('close', () => {
      if (camera !== call) return;
      if (state === 'active') restore();
      else if (state !== 'restoring') reset();
    });
  }

  // Убирает только соединение с собеседником, своя камера остаётся включённой
  function dropRemote() {
    const c = camera;
    camera = null;
    c?.close();
    setVideo($('remoteVideo'), null);
  }

  // "a" перезванивает, когда "b" сообщает, что снова на связи. Если обрыв заметил только "a",
  // он говорит об этом "b". Повторяем, пока не получится или не выйдет время.
  function askToRestore() {
    if (state === 'restoring') net.send({ t: net.role === 'b' ? 'call-resume' : 'call-lost' });
  }

  function scheduleRetry() {
    clearInterval(restoreRetry);
    restoreRetry = setInterval(askToRestore, 8000);
  }

  function restore() {
    if (state === 'restoring') return;
    setState('restoring');
    dropRemote();
    restoreUntil = setTimeout(() => { toast('Не получилось восстановить звонок'); hangup(); }, 60000);
    scheduleRetry();
    askToRestore(); // если связи сейчас нет, сообщение уйдёт после подключения
  }

  function redial() {
    dropRemote();
    attach(net.call(local, 'camera'));
    update();
  }

  function reset() {
    stop(local);
    local = null;
    facing = 'user'; // каждый звонок начинается с передней камеры
    dropRemote();
    setVideo($('localVideo'), null);
    $('micBtn').classList.remove('off');
    $('camBtn').classList.remove('off');
    setState('idle');
  }

  function hangup() {
    if (state !== 'idle') net.send({ t: 'call-end' });
    reset();
  }

  async function invite() {
    if (state !== 'idle' || !net.ready) return;
    setState('calling');
    showVideo();
    if (!(await startLocal('calling'))) return state === 'calling' && reset();
    update();
    net.send({ t: 'call-invite' });
  }

  async function accept() {
    if (state !== 'ringing') return;
    setState('connecting');
    showVideo();
    if (!(await startLocal('connecting'))) return state === 'connecting' && hangup();
    update();
    net.send({ t: 'call-accept' });
  }

  function endShare() {
    if (!share) return;
    stop(share.stream);
    share.call.close();
    share = null;
    net.send({ t: 'share-end' });
    update();
  }

  function endScreenIn() {
    screenIn?.close();
    screenIn = null;
    setVideo($('screenVideo'), null);
    $('screenVideo').hidden = true;
    update();
  }

  async function toggleShare() {
    if (share) return endShare();
    if (!canShare) return toast('На этом устройстве браузер не умеет показывать экран. Попроси показать с компьютера.');
    let stream;
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); }
    catch { return; }
    if (!net.ready || share) return stop(stream);
    share = { stream, call: net.call(stream, 'screen') };
    stream.getVideoTracks()[0].onended = endShare;
    update();
  }

  function toggle(kind, button) {
    const track = local?.getTracks().find((t) => t.kind === kind);
    if (!track) return;
    track.enabled = !track.enabled;
    $(button).classList.toggle('off', !track.enabled);
  }

  async function openCamera(facingMode) {
    try { return (await navigator.mediaDevices.getUserMedia({ video: { facingMode } })).getVideoTracks()[0]; }
    catch { return null; }
  }

  async function flip() {
    const stream = local;
    const old = stream?.getVideoTracks()[0];
    if (!old || flipping) return;
    flipping = true;
    const enabled = old.enabled;
    const want = facing === 'user' ? 'environment' : 'user';
    old.stop(); // многие телефоны не открывают вторую камеру, пока занята первая
    let track = await openCamera({ exact: want });
    const switched = !!track;
    track ??= await openCamera(facing); // нужной камеры нет: возвращаем прежнюю, чтобы видео не пропало
    flipping = false;
    if (local !== stream) return track?.stop(); // пока открывали, звонок закончился
    if (!track) return toast('Не получилось переключить камеру');
    if (switched) facing = want;
    toast(!switched ? 'Другой камеры не нашлось' : want === 'user' ? 'Передняя камера' : 'Задняя камера');
    track.enabled = enabled;
    stream.removeTrack(old);
    stream.addTrack(track);
    const sender = camera?.peerConnection?.getSenders().find((s) => s.track?.kind === 'video' || s.track === old);
    await sender?.replaceTrack(track).catch(() => {});
    setVideo($('localVideo'), stream);
    update();
  }

  $('callBtn').onclick = invite;
  $('acceptBtn').onclick = accept;
  $('declineBtn').onclick = hangup;
  $('incoming').addEventListener('cancel', hangup);
  $('hangupBtn').onclick = hangup;
  $('micBtn').onclick = () => toggle('audio', 'micBtn');
  $('camBtn').onclick = () => toggle('video', 'camBtn');
  $('flipBtn').onclick = flip;
  $('shareBtn').onclick = toggleShare;
  $('unmuteBtn').onclick = unmute;
  $('fullBtn').onclick = () => {
    const video = $('screenVideo').hidden ? $('remoteVideo') : $('screenVideo');
    if ($('stage').requestFullscreen) $('stage').requestFullscreen().catch(() => {});
    else video.webkitEnterFullscreen?.(); // iPhone
  };

  return {
    // Для диагностики: RTCPeerConnection активного звонка, чтобы посмотреть, реально ли идут пакеты
    activePC: () => (state === 'active' ? camera?.peerConnection ?? null : null),
    message(msg) {
      if (msg.t === 'call-invite') {
        if (state === 'restoring') reset(); // собеседник начал звонить заново
        if (state === 'calling') { // позвонили друг другу одновременно: отвечает роль, получившая приглашение первой
          if (net.role === 'b') { setState('connecting'); net.send({ t: 'call-accept' }); }
        } else if (state === 'idle') {
          setState('ringing');
          $('incomingText').textContent = `${getName()} звонит! 📞`;
          $('incoming').showModal();
        }
      } else if (msg.t === 'call-accept' && (state === 'calling' || (state === 'connecting' && !camera)) && local) {
        setState('connecting');
        attach(net.call(local, 'camera'));
      } else if (msg.t === 'call-resume' || msg.t === 'call-lost') {
        // Включённую камеру не поднимаем: из «не в звонке» отвечаем, что звонок окончен
        if (state === 'idle') net.send({ t: 'call-end' });
        else if (msg.t === 'call-resume' && net.role === 'a' && local && ['active', 'connecting', 'restoring'].includes(state)) {
          restore();
          redial();
          scheduleRetry();
        } else if (msg.t === 'call-lost' && net.role === 'b' && (state === 'active' || state === 'connecting')) restore();
      } else if (msg.t === 'call-end' && state !== 'idle') {
        toast('Звонок завершён');
        reset();
      } else if (msg.t === 'share-end') endScreenIn();
    },
    media(call) {
      if (call.metadata?.kind === 'screen') {
        screenIn?.close();
        screenIn = call;
        call.answer();
        call.on('stream', (stream) => {
          if (screenIn !== call) return;
          $('screenVideo').hidden = false;
          setVideo($('screenVideo'), stream);
          showVideo();
          update();
        });
      } else if ((state === 'connecting' || state === 'restoring') && local) {
        dropRemote();
        call.answer(local);
        attach(call);
      } else call.close(); // без согласия камеру не включаем
    },
    connected() {
      askToRestore();
      update();
    },
    disconnected() {
      if (share) { stop(share.stream); share.call.close(); share = null; }
      endScreenIn();
      // Идущий разговор восстанавливаем, незавершённый дозвон отменяем
      if (state === 'active' || state === 'restoring') restore();
      else reset();
    },
  };
}
