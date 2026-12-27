import { $, toast } from './util.js';
import * as store from './store.js';
import { createNet } from './net.js';
import { createChat } from './chat.js';
import { createFiles } from './files.js';
import { createCall } from './call.js';
import { createGames } from './games.js';
import { createCheck } from './check.js';
import { initInstall } from './install.js';

const KEY = 'krumpet';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
// Приглашение лежит после # в ссылке, эта часть не уходит на сервер
const inviteFrom = (text) => text.match(/#invite=([A-Za-z0-9_-]{22,64})/)?.[1];
const roleFrom = (text) => (text.includes('&role=a') ? 'a' : 'b');

function newSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

function setup(existing) {
  const invite = inviteFrom(location.hash);
  $('setup').hidden = false;
  $('nameInput').value = existing?.name ?? '';
  if (invite) {
    $('setupBtn').textContent = 'Войти в комнату';
    $('joinBox').hidden = true;
  }
  const save = async (secret, role) => {
    const name = $('nameInput').value.trim();
    if (!name) return $('nameInput').reportValidity();
    if (existing && existing.secret !== secret) await Promise.all([store.clear('messages'), store.clear('files')]);
    localStorage.setItem(KEY, JSON.stringify({ name, secret, role }));
    history.replaceState(null, '', location.pathname);
    location.reload();
  };
  $('setupForm').onsubmit = (e) => {
    e.preventDefault();
    if (invite) save(invite, roleFrom(location.hash));
    else save(newSecret(), 'a');
  };
  $('joinBtn').onclick = () => {
    const secret = inviteFrom($('linkInput').value);
    if (secret) save(secret, roleFrom($('linkInput').value));
    else toast('Это не похоже на приглашение');
  };
}

async function main(me) {
  $('app').hidden = false;
  let partner = localStorage.getItem(KEY + '-partner') || 'Крумпет';
  $('partnerName').textContent = partner;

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
    if (text && tab !== where) toast(`${partner}: ${text.slice(0, 80)}`);
    if (document.hidden) document.title = '🔔 Крумпет';
  }
  document.addEventListener('visibilitychange', () => !document.hidden && (document.title = 'Крумпет'));

  let chat, files, call, games;
  const statusText = {
    online: 'в сети', waiting: 'ждём собеседника…', offline: 'нет связи, пробуем снова…',
    busy: 'Крумпет открыт в другом окне. Закрой лишнее.',
  };
  const net = await createNet({
    ...me,
    on: {
      status(s) {
        $('status').textContent = statusText[s];
        $('status').className = s;
      },
      connect(name) {
        partner = name || partner;
        localStorage.setItem(KEY + '-partner', partner);
        $('partnerName').textContent = partner;
        for (const part of [chat, files, call, games]) part.connected();
      },
      disconnect() { for (const part of [files, call, games]) part.disconnected(); },
      message(msg) { for (const part of [chat, files, call, games]) part.message(msg); },
      binary: (buf) => files.binary(buf),
      media: (c) => call.media(c),
    },
  });

  files = createFiles(net, (file, view) => chat.file(file, view));
  chat = createChat(net, files, notify);
  call = createCall(net, { showVideo: () => showTab('video'), getName: () => partner });
  games = createGames(net, notify);
  games.render();
  createCheck(net);
  initInstall(`${location.origin}${location.pathname}#invite=${me.secret}&role=${me.role}`);
  await chat.load();
  for (const f of (await store.all('files')).sort((a, b) => a.at - b.at)) files.show(f);
  net.start(); // соединяемся, когда история уже на экране

  for (const id of ['fileInput', 'chatFile']) {
    $(id).onchange = (e) => { files.add(e.target.files); e.target.value = ''; };
  }
  const zone = $('dropZone');
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('over'); files.add(e.dataTransfer.files); };

  const link = `${location.origin}${location.pathname}#invite=${me.secret}`;
  $('inviteLink').value = link;
  $('inviteBox').hidden = me.role !== 'a';
  $('menuBtn').onclick = () => $('menu').showModal();
  $('closeMenuBtn').onclick = () => $('menu').close();
  $('shareInviteBtn').onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Крумпет', text: 'Приходи в наш Крумпет!', url: link });
      else { await navigator.clipboard.writeText(link); toast('Ссылка скопирована'); }
    } catch { $('inviteLink').select(); }
  };
  $('resetBtn').onclick = async () => {
    if (!confirm('Стереть комнату, переписку и файлы на этом устройстве?')) return;
    await Promise.all([store.clear('messages'), store.clear('files')]);
    localStorage.removeItem(KEY);
    localStorage.removeItem(KEY + '-partner');
    location.reload();
  };
  if (me.role === 'a' && !localStorage.getItem(KEY + '-partner')) $('menu').showModal();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const me = read();
const invite = inviteFrom(location.hash);
// Открыли новое приглашение поверх старой комнаты — спросим имя заново
if (!me || (invite && invite !== me.secret)) { setup(me); initInstall(); }
else main(me);
addEventListener('hashchange', () => location.reload());
