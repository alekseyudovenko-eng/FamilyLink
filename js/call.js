// Видеозвонок и демонстрация экрана.
import { $, toast } from './util.js';

export function createCall(net, { showVideo, getName }) {
  let state = 'idle'; // idle | calling | ringing | connecting | active
  let local = null, camera = null, share = null, screenIn = null, facing = 'user', ringTimer;
  const canShare = !!navigator.mediaDevices?.getDisplayMedia;
  // Некоторые браузеры (особенно Safari на iPhone) не разрешают включить звук автоматически,
  // если звонок начался не прямо в этот же клик. Тогда звук откладывается до ответного нажатия.
  const muffled = new Set();

  function update() {
    const inCall = state !== 'idle';
    for (const id of ['micBtn', 'camBtn', 'flipBtn']) $(id).hidden = !local;
    $('hangupBtn').hidden = !inCall;
    $('callBtn').disabled = !net.ready || inCall;
    $('shareBtn').disabled = !net.ready;
    $('shareBtn').classList.toggle('off', !!share);
    $('unmuteBtn').hidden = muffled.size === 0;
    const sharing = !$('screenVideo').hidden;
    $('stage').classList.toggle('sharing', sharing);
    $('stageHint').textContent =
      state === 'calling' ? 'Звоним…' : state === 'connecting' ? 'Соединяем…'
      : share ? 'Твой экран сейчас виден собеседнику'
      : state === 'idle' && !sharing ? 'Нажми 📞, чтобы позвонить' : '';
    document.body.classList.toggle('in-call', state === 'active' || sharing);
    document.dispatchEvent(new Event('callchange'));
  }

  function setState(next) {
    state = next;
    clearTimeout(ringTimer);
    if (next === 'calling' || next === 'ringing' || next === 'connecting')
      ringTimer = setTimeout(() => { toast('Не получилось дозвониться'); hangup(); }, 45000);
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
    call.on('stream', (stream) => {
      if (camera !== call) return;
      $('remoteVideo').muted = false;
      setVideo($('remoteVideo'), stream);
      setState('active');
    });
    call.on('close', () => camera === call && reset());
  }

  function reset() {
    stop(local);
    local = null;
    const c = camera;
    camera = null;
    c?.close();
    setVideo($('localVideo'), null);
    setVideo($('remoteVideo'), null);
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

  async function flip() {
    const old = local?.getVideoTracks()[0];
    if (!old) return;
    facing = facing === 'user' ? 'environment' : 'user';
    const enabled = old.enabled;
    old.stop(); // многие телефоны не открывают вторую камеру, пока занята первая
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      const track = stream.getVideoTracks()[0];
      if (!local) return track.stop();
      track.enabled = enabled;
      local.removeTrack(old);
      local.addTrack(track);
      const sender = camera?.peerConnection?.getSenders().find((s) => s.track?.kind === 'video' || s.track === old);
      await sender?.replaceTrack(track);
      setVideo($('localVideo'), local);
    } catch { toast('Не получилось переключить камеру'); }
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
    message(msg) {
      if (msg.t === 'call-invite') {
        if (state === 'calling') { // позвонили друг другу одновременно: отвечает роль, получившая приглашение первой
          if (net.role === 'b') { setState('connecting'); net.send({ t: 'call-accept' }); }
        } else if (state === 'idle') {
          setState('ringing');
          $('incomingText').textContent = `${getName()} звонит! 📞`;
          $('incoming').showModal();
          navigator.vibrate?.([300, 200, 300]);
        }
      } else if (msg.t === 'call-accept' && (state === 'calling' || (state === 'connecting' && !camera)) && local) {
        setState('connecting');
        attach(net.call(local, 'camera'));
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
      } else if (state === 'connecting' && local) {
        call.answer(local);
        attach(call);
      } else call.close(); // без согласия камеру не включаем
    },
    connected: update,
    disconnected() {
      if (share) { stop(share.stream); share.call.close(); share = null; }
      endScreenIn();
      reset();
    },
  };
}
