// Соединение двух устройств напрямую (WebRTC через PeerJS).
// Роль "a"/"b" больше не выбирается по ссылке — оба устройства пробуют занять место "a",
// кто успел первым, тот его и получает, второй автоматически становится "b" и набирает его.
// Это просто способ разрешить, кто кого слушает; для самого приложения оба устройства равны.
import { uid } from './util.js';

const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

export async function createNet({ secret, name, on }) {
  const room = hex(await crypto.subtle.digest('SHA-256', enc.encode('krumpet-room:' + secret))).slice(0, 32);
  const idOf = (r) => `krumpet-${room}-${r}`;

  let peer, conn = null, ready = false, lastSeen = 0, retryTimer, dialing = null;
  let role = null, otherRole = null, otherId = null; // известны только после того, как своё место занято

  function start(wanted = 'a') {
    peer = new Peer(idOf(wanted), window.KRUMPET_CONFIG.peer);
    peer.on('open', () => {
      role = wanted;
      otherRole = role === 'a' ? 'b' : 'a';
      otherId = idOf(otherRole);
      if (!ready) on.status('waiting');
      dial();
    });
    peer.on('connection', (c) => (role === 'a' && c.peer === otherId ? setup(c) : c.close()));
    peer.on('call', (call) => {
      // Принимаем видео только от проверенного собеседника
      if (ready && call.peer === otherId) on.media(call);
      else call.close();
    });
    peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 2000));
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && !role) {
        // Место "a" уже занято вторым устройством — становимся "b"; если занято и оно, третьего места нет
        peer.destroy();
        if (wanted === 'a') return start('b');
        on.status('busy');
        retryTimer = setTimeout(() => start('a'), 8000);
        return;
      }
      if (err.type === 'peer-unavailable') { dialing = null; return retry(); }
      if (!ready) on.status('offline'); // прямая связь может работать и без сервера поиска
      if (peer.destroyed) { clearTimeout(retryTimer); retryTimer = setTimeout(() => start(role || wanted), 4000); }
      else retry();
    });
  }

  function retry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(dial, 3000);
  }

  function dial() {
    if (role !== 'b' || ready || !peer.open) return;
    // Незавершённую попытку даём довести до конца, но не вечно
    if (dialing && Date.now() - dialing.at < 12000) return retry();
    dialing?.c.close();
    const c = peer.connect(otherId, { reliable: true, serialization: 'raw' });
    dialing = { c, at: Date.now() };
    setup(c);
    retry();
  }

  function drop(c) {
    if (c !== conn) return;
    conn = null;
    const was = ready;
    ready = false;
    c.close();
    if (was) on.disconnect();
    on.status('waiting');
    retry();
  }

  function setup(c) {
    const nonce = uid();
    let partnerName = '';
    let trusted = false;
    let queue = Promise.resolve();

    c.on('open', () => c.send(JSON.stringify({ t: 'hello', nonce, name })));
    c.on('close', () => drop(c));
    c.on('error', () => drop(c));

    // Обрабатываем строго по очереди, чтобы проверка подписи не меняла порядок сообщений
    c.on('data', (data) => (queue = queue.then(() => handle(data)).catch(console.error)));

    async function handle(data) {
      if (c === conn) lastSeen = Date.now();
      if (typeof data !== 'string') {
        if (trusted && c === conn) on.binary(data);
        return;
      }
      const msg = JSON.parse(data);
      if (msg.t === 'hello') {
        partnerName = String(msg.name).slice(0, 30);
        c.send(JSON.stringify({ t: 'auth', mac: await hmac(secret, `${role}:${msg.nonce}`) }));
      } else if (msg.t === 'auth') {
        if (msg.mac !== (await hmac(secret, `${otherRole}:${nonce}`))) return c.close();
        if (conn && conn !== c) { const old = conn; drop(old); }
        trusted = true;
        conn = c;
        ready = true;
        dialing = null;
        lastSeen = Date.now();
        on.status('online', partnerName);
        on.connect(partnerName);
      } else if (trusted && c === conn && msg.t !== 'ping') {
        on.message(msg);
      }
    }
  }

  // Сменилась сеть (например, Wi-Fi на мобильную): старое соединение с сервером поиска может
  // молча умереть, поэтому открываем его заново
  addEventListener('online', () => {
    if (peer && !peer.destroyed && !peer.disconnected) peer.disconnect();
  });

  setInterval(() => {
    if (!ready) return;
    if (Date.now() - lastSeen > 20000) return drop(conn);
    send({ t: 'ping' });
  }, 4000);

  function send(msg) {
    if (!ready || !conn.open) return false;
    conn.send(JSON.stringify(msg));
    return true;
  }

  return {
    get role() { return role; },
    start,
    send,
    sendBinary(buf) {
      if (!ready || !conn.open) return false;
      conn.send(buf);
      return true;
    },
    get buffered() { return conn?.dataChannel?.bufferedAmount ?? 0; },
    get connection() { return conn; },
    get ready() { return ready; },
    call: (stream, kind) => peer.call(otherId, stream, { metadata: { kind } }),
  };
}
