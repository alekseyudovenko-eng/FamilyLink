// Игры. Каждый ход отправляет всё состояние игры целиком, поэтому экраны не расходятся.
import { $, el } from './util.js';

const PICTURES = ['🐱', '🐶', '🦊', '🐼', '🦄', '🐙', '🍓', '🧁'];
const COLORS = ['#43301f', '#d9534f', '#f6b755', '#2e8b45', '#3b7dd8', '#a259c4', '#ffffff']; // последний — ластик
const TITLES = { ttt: '❌ Крестики-нолики', four: '🔴 Четыре в ряд', memory: '🧠 Найди пару', draw: '🎨 Рисуем вместе' };

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Ищет ряд из len одинаковых фишек на поле w×h
function findLine(cells, w, h, len) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const line = [];
        for (let k = 0; k < len; k++) {
          const cx = x + dx * k, cy = y + dy * k;
          if (cx < 0 || cx >= w || cy < 0 || cy >= h) break;
          line.push(cy * w + cx);
        }
        if (line.length === len && cells[line[0]] && line.every((i) => cells[i] === cells[line[0]])) return line;
      }
  return null;
}

export function createGames(net, notify) {
  const games = {}; // key -> { id, n, turn, ... }
  let current = 'ttt';
  let color = 0, strokes = [], canvas = null, memoryTimer;

  const fresh = (key) => {
    const base = { id: Date.now(), n: 0, turn: net.role };
    if (key === 'ttt') return { ...base, cells: Array(9).fill('') };
    if (key === 'four') return { ...base, cells: Array(42).fill('') };
    return { ...base, cards: shuffled([...PICTURES, ...PICTURES]), found: Array(16).fill(''), open: [] };
  };

  function commit(key) {
    games[key].n++;
    net.send({ t: 'game', key, state: games[key] });
    render();
  }

  function restart(key) {
    if (!net.ready) return;
    games[key] = fresh(key);
    commit(key);
  }

  function status(game, winner) {
    if (!net.ready) return 'Ждём, пока вы оба будете в сети…';
    if (winner === 'draw') return 'Ничья! 🤝';
    if (winner) return winner === net.role ? 'Ты побеждаешь! 🎉' : 'В этот раз победа у соперника 👏';
    return game.turn === net.role ? 'Твой ход' : 'Ход соперника…';
  }

  const other = (r) => (r === 'a' ? 'b' : 'a');

  function lineGame(key, game) {
    const [w, h, len] = key === 'ttt' ? [3, 3, 3] : [7, 6, 4];
    const line = findLine(game.cells, w, h, len);
    const winner = line ? game.cells[line[0]] : game.cells.every(Boolean) ? 'draw' : '';
    const marks = key === 'ttt' ? { a: '❌', b: '⭕' } : { a: '🔴', b: '🟡' };
    const board = el('div', { className: `board ${key}` });
    game.cells.forEach((cell, i) => {
      board.append(el('button', {
        textContent: marks[cell] ?? '',
        ariaLabel: `Клетка ${i + 1}`,
        className: line?.includes(i) ? 'win' : '',
        onclick() {
          if (winner || game.turn !== net.role || !net.ready) return;
          let at = i;
          if (key === 'four') { // фишка падает вниз по столбцу
            for (at = 35 + (i % 7); at >= 0 && game.cells[at]; at -= 7);
          }
          if (at < 0 || game.cells[at]) return;
          game.cells[at] = net.role;
          game.turn = other(net.role);
          commit(key);
        },
      }));
    });
    return [el('p', { className: 'turn', textContent: `${status(game, winner)}  (ты: ${marks[net.role]})` }), board];
  }

  function memoryGame(game) {
    const mine = game.found.filter((f) => f === net.role).length / 2;
    const theirs = game.found.filter((f) => f && f !== net.role).length / 2;
    const done = game.found.every(Boolean);
    const winner = done ? (mine === theirs ? 'draw' : mine > theirs ? net.role : other(net.role)) : '';
    const board = el('div', { className: 'board memory' });
    game.cards.forEach((card, i) => {
      const visible = game.found[i] || game.open.includes(i);
      board.append(el('button', {
        textContent: visible ? card : '❔',
        ariaLabel: `Карта ${i + 1}`,
        className: game.found[i] ? 'win' : '',
        onclick() {
          if (visible || game.turn !== net.role || game.open.length > 1 || !net.ready) return;
          game.open.push(i);
          const [x, y] = game.open;
          if (game.open.length === 2 && game.cards[x] === game.cards[y]) {
            game.found[x] = game.found[y] = net.role;
            game.open = [];
          }
          commit('memory');
        },
      }));
    });
    // Несовпавшую пару показываем чуть-чуть и передаём ход
    clearTimeout(memoryTimer);
    if (game.open.length === 2 && game.turn === net.role && net.ready) {
      memoryTimer = setTimeout(() => {
        game.open = [];
        game.turn = other(net.role);
        commit('memory');
      }, 1500);
    }
    return [el('p', { className: 'turn', textContent: `${status(game, winner)}  Пары: ты ${mine}, соперник ${theirs}` }), board];
  }

  function line({ x1, y1, x2, y2, c }) {
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = COLORS[c];
    ctx.lineWidth = c === 6 ? 36 : 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1 * canvas.width, y1 * canvas.height);
    ctx.lineTo(x2 * canvas.width, y2 * canvas.height);
    ctx.stroke();
  }

  function drawing() {
    canvas = el('canvas', { width: 800, height: 600 });
    let last = null;
    const point = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); last = point(e); move(e); };
    canvas.onpointerup = canvas.onpointercancel = () => (last = null);
    const move = (e) => {
      if (!last) return;
      const [x2, y2] = point(e);
      const s = { x1: last[0], y1: last[1], x2, y2, c: color };
      last = [x2, y2];
      strokes.push(s);
      line(s);
      net.send({ t: 'stroke', s });
    };
    canvas.onpointermove = move;
    const palette = el('div', { className: 'row palette' });
    for (let i = 0; i < COLORS.length; i++) {
      palette.append(el('button', {
        className: `c${i}${i === color ? ' active' : ''}`,
        ariaLabel: i === 6 ? 'Ластик' : `Цвет ${i + 1}`,
        textContent: i === 6 ? '🧽' : '',
        onclick() { color = i; palette.querySelector('.active')?.classList.remove('active'); this.classList.add('active'); },
      }));
    }
    const wipe = el('button', { textContent: 'Очистить лист', onclick() { strokes = []; net.send({ t: 'wipe' }); render(); } });
    return [palette, el('p', {}, canvas), wipe];
  }

  function render() {
    for (const b of $('gameMenu').children) b.classList.toggle('active', b.dataset.game === current);
    if (current === 'draw') {
      const parts = drawing();
      $('gameArea').replaceChildren(...parts);
      strokes.forEach(line);
      return;
    }
    canvas = null;
    const game = games[current];
    const parts = game ? (current === 'memory' ? memoryGame(game) : lineGame(current, game))
      : [el('p', { className: 'turn', textContent: net.ready ? 'Начнём?' : 'Ждём, пока вы оба будете в сети…' })];
    $('gameArea').replaceChildren(...parts, el('button', {
      className: 'primary', textContent: game ? 'Новая игра' : 'Играть', disabled: !net.ready, onclick: () => restart(current),
    }));
  }

  for (const [key, title] of Object.entries(TITLES)) {
    const b = el('button', { textContent: title, onclick: () => { current = key; render(); } });
    b.dataset.game = key;
    $('gameMenu').append(b);
  }

  const newer = (a, b) => !b || a.id > b.id || (a.id === b.id && a.n > b.n);
  const validStroke = (s) => s && [s.x1, s.y1, s.x2, s.y2].every(Number.isFinite) && Number.isInteger(s.c) && s.c >= 0 && s.c < COLORS.length;

  return {
    render,
    message(msg) {
      if (msg.t === 'game' && msg.key !== 'draw' && Object.hasOwn(TITLES, msg.key)) {
        if (!newer(msg.state, games[msg.key])) return;
        const isNewGame = games[msg.key]?.id !== msg.state.id;
        games[msg.key] = msg.state;
        if (isNewGame) current = msg.key;
        render();
        notify('games', isNewGame ? `Приглашение в игру: ${TITLES[msg.key]}` : '');
      } else if (msg.t === 'stroke' && validStroke(msg.s)) {
        strokes.push(msg.s);
        line(msg.s);
        notify('games', '');
      } else if (msg.t === 'wipe') {
        strokes = [];
        render();
      }
    },
    connected() {
      for (const [key, state] of Object.entries(games)) net.send({ t: 'game', key, state });
      render();
    },
    disconnected: render,
  };
}
