import { $, el, uid } from './util.js';
import * as store from './store.js';

const EMOJIS = ['❤️', '😘', '🤗', '😂', '🥰', '👍', '🎉', '🌙', '☀️', '🐱', '🐶', '🦄', '🍪', '🧁'];

export function createChat(net, files, notify) {
  const messages = new Map(); // id -> { record, node }

  function render(record, fileView) {
    const node = el('li', { className: record.mine ? 'mine' : '' });
    if (record.fileId) {
      const body = el('div', { textContent: '📎 Файл' });
      node.append(body);
      const fill = ({ link, preview }) => body.replaceChildren(...(preview ? [preview] : []), link);
      if (fileView) fill(fileView);
      else store.get('files', record.fileId).then((f) => f && fill(files.view(f)));
    } else node.append(record.text);
    const time = el('time');
    node.append(time);
    $('messages').append(node);
    messages.set(record.id, { record, node });
    mark(record.id);
    node.scrollIntoView({ block: 'end' });
    node.querySelector('img')?.addEventListener('load', () => node.scrollIntoView({ block: 'end' }));
  }

  function mark(id) {
    const { record, node } = messages.get(id);
    const time = new Date(record.at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
    node.querySelector('time').textContent = record.mine ? `${time} ${record.delivered ? '✓✓' : '🕓'}` : time;
  }

  const transmit = (r) => net.send({ t: 'chat', id: r.id, text: r.text, at: r.at });

  function sendText(text) {
    const record = { id: uid(), text: text.trim(), at: Date.now(), mine: true, delivered: false };
    if (!record.text) return;
    store.put('messages', record);
    render(record);
    transmit(record);
  }

  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    sendText($('chatInput').value);
    $('chatInput').value = '';
  });
  for (const e of EMOJIS) $('emojis').append(el('button', { type: 'button', textContent: e, onclick: () => sendText(e) }));

  return {
    async load() {
      const saved = (await store.all('messages')).sort((a, b) => a.at - b.at);
      for (const r of saved) render(r);
    },
    file(file, fileView) {
      const record = { id: 'f' + file.id, fileId: file.id, at: file.at, mine: file.mine, delivered: true };
      store.put('messages', record);
      render(record, fileView);
      if (!file.mine) notify('chat', 'Новый файл');
    },
    message(msg) {
      if (msg.t === 'chat') {
        net.send({ t: 'ack', id: msg.id });
        if (messages.has(msg.id)) return;
        const record = { id: String(msg.id), text: String(msg.text).slice(0, 4000), at: Number(msg.at) || Date.now(), mine: false };
        store.put('messages', record);
        render(record);
        notify('chat', record.text);
      } else if (msg.t === 'ack') {
        const item = messages.get(msg.id);
        if (!item || item.record.delivered) return;
        item.record.delivered = true;
        store.put('messages', item.record);
        mark(msg.id);
      }
    },
    connected() {
      for (const { record } of messages.values()) if (record.mine && !record.delivered) transmit(record);
    },
  };
}
