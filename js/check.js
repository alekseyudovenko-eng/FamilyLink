// Проверка связи: показывает, на каком шаге обрывается соединение.
// В отчёт не попадают ни адреса устройств, ни код комнаты.
import { $, el, uid, toast } from './util.js';

const TIMEOUT = 8000;

// Пробует получить от сервера адрес нужного типа: srflx (ответил STUN) или relay (работает TURN)
function probe(server, type) {
  return new Promise((resolve) => {
    let pc, timer;
    const started = Date.now();
    const done = (ok) => {
      clearTimeout(timer);
      pc?.close();
      resolve(ok ? Date.now() - started : null);
    };
    try {
      pc = new RTCPeerConnection({ iceServers: [server], iceTransportPolicy: type === 'relay' ? 'relay' : 'all' });
      timer = setTimeout(() => done(false), TIMEOUT);
      pc.onicecandidate = (e) => {
        if (!e.candidate) done(false);
        else if (e.candidate.candidate.includes(` typ ${type}`)) done(true);
      };
      pc.createDataChannel('probe');
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => done(false));
    } catch { done(false); }
  });
}

function signaling() {
  return new Promise((resolve) => {
    const peer = new Peer(`krumpet-check-${uid()}`, window.KRUMPET_CONFIG.peer);
    const done = (ok) => { clearTimeout(timer); peer.destroy(); resolve(ok); };
    const timer = setTimeout(() => done(false), TIMEOUT);
    peer.on('open', () => done(true));
    peer.on('error', () => done(false));
  });
}

async function site() {
  try { return (await fetch(`manifest.webmanifest?check=${Date.now()}`, { cache: 'no-store' })).ok; }
  catch { return false; }
}

// Как сейчас соединены два устройства: напрямую или через посредника
async function route(connection) {
  const stats = await connection.peerConnection.getStats();
  let pair;
  for (const s of stats.values()) if (s.type === 'transport') pair = stats.get(s.selectedCandidatePairId);
  pair ??= [...stats.values()].find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
  if (!pair) return '';
  const relay = [pair.localCandidateId, pair.remoteCandidateId].some((id) => stats.get(id)?.candidateType === 'relay');
  const ping = pair.currentRoundTripTime;
  return (relay ? 'через сервер-посредник' : 'напрямую') + (ping ? `, задержка ${Math.round(ping * 1000)} мс` : '');
}

export function createCheck(net) {
  let running = false;

  async function run() {
    if (running) return;
    running = true;
    $('runCheckBtn').disabled = $('copyCheckBtn').disabled = true;
    $('checkResult').replaceChildren();
    $('checkVerdict').textContent = 'Проверяем, это займёт до 20 секунд…';

    const line = (title) => {
      const node = el('li', { textContent: `⏳ ${title}` });
      $('checkResult').append(node);
      return (ok, note = '') => (node.textContent = `${ok ? '✅' : '❌'} ${title}${note && ` — ${note}`}`);
    };
    const check = async (title, promise, notes) => {
      const set = line(title);
      const value = await promise;
      const ok = value !== null && value !== false;
      set(ok, notes[ok ? 0 : 1] ?? '');
      return ok;
    };

    try {
      const servers = window.KRUMPET_CONFIG.peer.config?.iceServers ?? [];
      const list = (kind) => servers.flatMap((s) => [s.urls].flat().filter((u) => u.startsWith(kind)).map((urls) => ({ ...s, urls })));
      const host = (s) => s.urls.split(':')[1];
      const [siteOk, serverOk, stun, turn] = await Promise.all([
        check('Сайт приложения', site(), ['открывается', 'не открывается']),
        check('Сервер поиска собеседника', signaling(), ['отвечает', 'не отвечает']),
        Promise.all(list('stun:').map((s) => check(`STUN ${host(s)}`, probe(s, 'srflx'), ['отвечает', 'не отвечает']))),
        Promise.all(list('turn').map((s) => check(`TURN ${host(s)}`, probe(s, 'relay'), ['работает', 'не работает']))),
      ]);
      const setPartner = line('Связь с собеседником');
      setPartner(net.ready, net.ready ? await route(net.connection).catch(() => '') : 'сейчас не в сети');

      $('checkVerdict').textContent =
        !siteOk ? 'Сайт недоступен: проверьте интернет. Возможно, эта сеть его не пропускает.'
        : !serverOk ? 'Не отвечает сервер поиска, поэтому устройства не найдут друг друга. Попробуйте другую сеть (Wi-Fi или мобильную).'
        : net.ready ? 'Всё в порядке, вы на связи.'
        : !stun.some(Boolean) && !turn.some(Boolean) ? 'Эта сеть не пропускает видеосвязь. Попробуйте другую сеть.'
        : !turn.some(Boolean) ? 'Сервер-посредник недоступен: в некоторых сетях соединения не будет. Если собеседник открыл приложение, а связи нет, попробуйте другую сеть.'
        : 'С этой стороны всё готово. Пусть собеседник откроет приложение и тоже проверит связь.';
    } catch (e) {
      console.error(e);
      $('checkVerdict').textContent = 'Проверка не удалась. Обновите страницу и попробуйте ещё раз.';
    }
    running = false;
    $('runCheckBtn').disabled = $('copyCheckBtn').disabled = false;
  }

  function open() {
    $('menu').close();
    $('check').showModal();
    run();
  }

  $('checkBtn').onclick = open;
  $('status').onclick = open;
  $('runCheckBtn').onclick = run;
  $('closeCheckBtn').onclick = () => $('check').close();
  $('copyCheckBtn').onclick = async () => {
    const report = [`Крумпет, проверка связи ${new Date().toLocaleString('ru')}`,
      ...Array.from($('checkResult').children, (li) => li.textContent), $('checkVerdict').textContent].join('\n');
    try { await navigator.clipboard.writeText(report); toast('Отчёт скопирован'); }
    catch { toast('Не получилось скопировать, сделайте снимок экрана'); }
  };
}
