// Передача файлов частями по тому же прямому каналу.
import { $, el, uid, toast, sizeText } from './util.js';
import * as store from './store.js';

const CHUNK = 32 * 1024;
const MAX = 200 * 1024 * 1024;
const SAFE_PREVIEW = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|webm|ogg|wav))$/;

export function createFiles(net, onFile) {
  const outgoing = [];
  let sending = false;
  let incoming = null;
  const rows = new Map();

  function row(id, name) {
    let r = rows.get(id);
    if (!r) {
      const bar = el('progress', { max: 1, value: 0 });
      const info = el('small');
      const node = el('li', {}, el('div', { textContent: name }), info, bar);
      $('fileList').prepend(node);
      r = { node, bar, info };
      rows.set(id, r);
    }
    return r;
  }

  // Ссылка на файл. Всё, кроме картинок/видео/звука, только скачивается, не открывается.
  function view(file) {
    const safe = SAFE_PREVIEW.test(file.type);
    const blob = safe ? file.blob : new Blob([file.blob], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { className: 'file', href: url, download: file.name, textContent: `⬇️ ${file.name}` });
    let preview = null;
    if (safe) {
      const tag = file.type.startsWith('image/') ? 'img' : file.type.split('/')[0];
      preview = el(tag, { src: url });
      if (tag === 'img') preview.alt = file.name;
      else { preview.controls = true; preview.playsInline = true; }
    }
    return { link, preview };
  }

  function show(file) {
    rows.get(file.id)?.node.remove();
    rows.delete(file.id);
    const { link } = view(file);
    const who = file.mine ? 'Отправлено' : 'Получено';
    $('fileList').prepend(el('li', {}, link, el('br'),
      el('small', { textContent: `${who} · ${sizeText(file.blob.size)} · ${new Date(file.at).toLocaleString('ru')}` })));
  }

  async function finish(file) {
    try { await store.put('files', file); }
    catch { toast('Не хватило места, чтобы сохранить файл. Скачай его сейчас.'); }
    show(file);
    onFile(file, view(file));
  }

  async function pump() {
    if (sending) return;
    sending = true;
    while (outgoing.length && net.ready) {
      const { id, file } = outgoing[0];
      const r = row(id, file.name);
      const channel = net.connection;
      const alive = () => net.ready && net.connection === channel;
      net.send({ t: 'file-start', id, name: file.name, size: file.size, type: file.type });
      let offset = 0;
      while (offset < file.size && alive()) {
        while (alive() && net.buffered > 1024 * 1024) await new Promise((res) => setTimeout(res, 30));
        const buf = await file.slice(offset, offset + CHUNK).arrayBuffer();
        if (!alive() || !net.sendBinary(buf)) break;
        offset += buf.byteLength;
        r.bar.value = offset / file.size;
        r.info.textContent = `Отправляется… ${sizeText(offset)} из ${sizeText(file.size)}`;
      }
      if (offset < file.size || !alive()) { r.info.textContent = 'Ждём связи, отправим заново'; break; }
      net.send({ t: 'file-end', id });
      outgoing.shift();
      await finish({ id, name: file.name, type: file.type, blob: file, mine: true, at: Date.now() });
    }
    sending = false;
    if (outgoing.length && net.ready) pump();
  }

  return {
    add(list) {
      for (const file of list) {
        if (file.size > MAX) { toast(`«${file.name}» больше 200 МБ`); continue; }
        const id = uid();
        outgoing.push({ id, file });
        row(id, file.name).info.textContent = 'В очереди';
      }
      if (!net.ready) toast('Отправим, когда вы оба будете в сети (не закрывай приложение)');
      pump();
    },
    message(msg) {
      if (msg.t === 'file-start') {
        if (!Number.isInteger(msg.size) || msg.size < 0 || msg.size > MAX) return;
        incoming = { id: String(msg.id), name: String(msg.name).slice(0, 200), type: String(msg.type), size: msg.size, parts: [], got: 0 };
        row(incoming.id, incoming.name);
      } else if (msg.t === 'file-end' && incoming?.id === msg.id) {
        const { id, name, type, size, parts, got } = incoming;
        incoming = null;
        if (got !== size) return toast(`Файл «${name}» дошёл не полностью`);
        finish({ id, name, type, blob: new Blob(parts, { type }), mine: false, at: Date.now() });
      }
    },
    binary(buf) {
      if (!incoming || incoming.got + buf.byteLength > incoming.size) return;
      incoming.parts.push(buf);
      incoming.got += buf.byteLength;
      const r = row(incoming.id, incoming.name);
      r.bar.value = incoming.got / incoming.size;
      r.info.textContent = `Получаем… ${sizeText(incoming.got)} из ${sizeText(incoming.size)}`;
    },
    connected: pump,
    disconnected() {
      if (incoming) rows.get(incoming.id)?.node.remove(), rows.delete(incoming.id);
      incoming = null;
    },
    view,
    show,
  };
}
