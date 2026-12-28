import { $, el, uid, toast } from './util.js';
import * as buddy from './buddy.js';
import * as store from './store.js';

const EMOJIS = ['❤️', '😘', '🤗', '😂', '🥰', '👍', '🎉', '🌙', '☀️', '🐱', '🐶', '🦄', '🍪', '🧁'];

export function createChat(net, files, notify) {
  const messages = new Map(); // id -> { record, node }
  let thinking = false;

  function render(record, fileView) {
    const node = el('li', { className: record.bot ? 'bot' : record.mine ? 'mine' : '' });
    if (record.bot) node.append(el('b', { textContent: buddy.NAME }), el('br'));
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

  const transmit = (r) => net.send({ t: 'chat', id: r.id, text: r.text, at: r.at, ask: r.ask, bot: r.bot });

  function post(text, flags) {
    const record = { id: uid(), text: text.trim(), at: Date.now(), mine: true, delivered: false, ...flags };
    if (!record.text) return;
    store.put('messages', record);
    render(record);
    transmit(record);
    return record;
  }

  const forBuddy = (text) => buddy.enabled() && /^\s*крошк[ау](?![а-яё])/i.test(text);

  // Ответ Крошки запрашивает то устройство, откуда спросили, и показывает обоим
  async function sendText(text) {
    if (!forBuddy(text)) return post(text);
    if (thinking) return; // пока Крошка думает, второй вопрос не отправляем
    const question = post(text, { ask: true });
    if (!question) return;
    thinking = true;
    $('buddyBtn').disabled = true;
    const wait = el('li', { className: 'bot', textContent: 'Крошка придумывает…' });
    $('messages').append(wait);
    wait.scrollIntoView({ block: 'end' });
    const history = [...messages.values()].map((m) => m.record).filter((r) => r.ask || r.bot)
      .slice(-8).map((r) => ({ role: r.bot ? 'assistant' : 'user', content: r.text }));
    try { post(await buddy.ask(history), { bot: true }); }
    catch (e) { toast(e.message.startsWith('Крошка') ? e.message : 'Крошка не отвечает. Проверь интернет'); }
    wait.remove();
    thinking = false;
    $('buddyBtn').disabled = false;
  }

  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('chatInput').value;
    if (forBuddy(text) && thinking) return toast('Крошка ещё думает над прошлым вопросом'); // текст остаётся в поле
    sendText(text);
    $('chatInput').value = '';
  });
  $('buddyBtn').hidden = !buddy.enabled();
  $('buddyBtn').onclick = () => {
    if (thinking) return;
    const text = $('chatInput').value.trim() || 'расскажи что-нибудь смешное';
    sendText(forBuddy(text) ? text : `Крошка, ${text}`);
    $('chatInput').value = '';
  };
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
        const record = { id: String(msg.id), text: String(msg.text).slice(0, 4000), at: Number(msg.at) || Date.now(), mine: false,
          ask: !!msg.ask, bot: !!msg.bot };
        store.put('messages', record);
        render(record);
        notify('chat', record.bot ? `${buddy.NAME}: ${record.text}` : record.text);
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
