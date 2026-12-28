import { $, toast } from './util.js';
import * as store from './store.js';
import { createNet } from './net.js';
import { createChat } from './chat.js';
import { createFiles } from './files.js';
import { createCall } from './call.js';
import { createGames } from './games.js';
import { createCheck } from './check.js';
import { initInstall } from './install.js';
import { PHONE } from './icons.js';

const KEY = 'krumpet';
// Два устройства, два фиксированных имени — никаких форм, кодов и ссылок при обычном открытии.
// Секрет приходит ровно один раз, в личной ссылке на установку, и остаётся только в этом устройстве.
const IDENTITIES = {
  dad: { me: 'Папа', partner: 'Катя', call: 'Вызов Кате' },
  daughter: { me: 'Катя', partner: 'Папа', call: 'Позвонить папе' },
};
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

function claimFromLink() {
  const q = new URLSearchParams(location.search);
  const who = q.get('me');
  const secret = location.hash.match(/#s=([^&]+)/)?.[1];
  if (!who || !IDENTITIES[who] || !secret) return null;
  return { who, secret: decodeURIComponent(secret) };
}

function notConfigured() {
  $('setup').hidden = false;
  initInstall();
}

async function main(me) {
  const id = IDENTITIES[me.who];
  $('app').hidden = false;
  $('partnerName').textContent = id.partner;
  $('callBtn').innerHTML = `${PHONE}<span>${id.call}</span>`;

  let tab = 'chat';
  const inCall = () => document.body.classList.contains('in-call');
  function layout() {
    $('tab-video').classList.toggle('mini', tab !== 'video' && inCall());
  }
  function showTab(name) {
    tab = name;
    for (const s of document.querySelectorAll('.tab')) s.classList.toggle('active', s.id === `tab-${name}`);
    for (const b of $('tabs').children) {
      b.classList.toggle('active', b.dataset.tab === name);
      if (b.dataset.tab === name) b.classList.remove('badge');
    }
    layout();
    if (name === 'chat') $('messages').lastElementChild?.scrollIntoView({ block: 'end' });
  }
  for (const b of $('tabs').children) b.onclick = () => showTab(b.dataset.tab);
  $('tab-video').addEventListener('click', () => tab !== 'video' && showTab('video'));
  document.addEventListener('callchange', layout);

  function notify(where, text) {
    if (tab !== where) $('tabs').querySelector(`[data-tab="${where}"]`).classList.add('badge');
    if (text && tab !== where) toast(`${id.partner}: ${text.slice(0, 80)}`);
    if (document.hidden) document.title = '🔔 Крумпет';
  }
  document.addEventListener('visibilitychange', () => !document.hidden && (document.title = 'Крумпет'));

  let chat, files, call, games;
  const statusText = {
    online: 'в сети', waiting: 'ждём собеседника…', offline: 'нет связи, пробуем снова…',
    busy: 'Крумпет открыт в другом окне. Закрой лишнее.',
  };
  const net = await createNet({
    secret: me.secret,
    name: id.me,
    on: {
      status(s) {
        $('status').textContent = statusText[s];
        $('status').className = s;
      },
      connect() { for (const part of [chat, files, call, games]) part.connected(); },
      disconnect() { for (const part of [files, call, games]) part.disconnected(); },
      message(msg) { for (const part of [chat, files, call, games]) part.message(msg); },
      binary: (buf) => files.binary(buf),
      media: (c) => call.media(c),
    },
  });

  files = createFiles(net, (file, view) => chat.file(file, view));
  chat = createChat(net, files, notify);
  call = createCall(net, { showVideo: () => showTab('video'), getName: () => id.partner });
  games = createGames(net, notify);
  games.render();
  createCheck(net, call);
  initInstall();
  await chat.load();
  for (const f of (await store.all('files')).sort((a, b) => a.at - b.at)) files.show(f);
  net.start(); // соединяемся, когда история уже на экране

  for (const fid of ['fileInput', 'chatFile']) {
    $(fid).onchange = (e) => { files.add(e.target.files); e.target.value = ''; };
  }
  const zone = $('dropZone');
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('over'); files.add(e.dataTransfer.files); };

  $('menuBtn').onclick = () => $('menu').showModal();
  $('closeMenuBtn').onclick = () => $('menu').close();
  $('resetBtn').onclick = async () => {
    if (!confirm('Стереть переписку и файлы на этом устройстве? Чтобы снова всё заработало, понадобится новая личная ссылка.')) return;
    await Promise.all([store.clear('messages'), store.clear('files')]);
    localStorage.removeItem(KEY);
    location.reload();
  };
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const me = read();
const fromLink = claimFromLink();
if (fromLink) {
  localStorage.setItem(KEY, JSON.stringify(fromLink));
  history.replaceState(null, '', location.pathname);
  location.reload();
} else if (!me || !IDENTITIES[me.who]) {
  notConfigured();
} else {
  main(me);
}
