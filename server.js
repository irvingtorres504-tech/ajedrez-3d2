'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const C = require('./engine.js');

const PORT = process.env.PORT || 3000;
const BOT_MS = 900;
const MAX_ROOMS = 200;
const IDLE_MS = 2 * 60 * 60 * 1000;
// sirve public/index.html; si el repositorio tiene los archivos sueltos, ./index.html
const INDEX = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(f => fs.existsSync(f));

/* ---------- salas ---------- */
const rooms = new Map();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (let n = 0; n < 50; n++) {
    let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 16) || 'Jugador';
const cleanTok = s => (typeof s === 'string' && /^[a-z0-9]{8,64}$/.test(s)) ? s : null;

const cleanMode = m => C.RULES[m] ? m : 'ffa';
function makeRoom(code, hostTok, mode, minutes) {
  return { code, hostTok, mode, minutes, turnStart: 0, seats: [0, 1, 2, 3].map(() => ({ k: 'open', name: '', tok: '' })), started: false, state: null,
    clients: new Set(), timer: null, deadline: 0, chat: [], touched: Date.now() };
}
const seatOf = (room, tok) => room.seats.findIndex(s => s.k === 'human' && s.tok === tok);
const isOn = (room, tok) => { for (const c of room.clients) if (c.tok === tok) return true; return false; };

function snapshot(room, client) {
  return JSON.stringify({
    t: 'room', code: room.code, mode: room.mode, seat: seatOf(room, client.tok), host: client.tok === room.hostTok,
    seats: room.seats.map(s => ({ k: s.k, name: s.name, on: s.k === 'human' ? isOn(room, s.tok) : true })),
    minutes: room.minutes, left: timeLeft(room),
    started: room.started, s: room.state ? C.serialize(room.state) : null
  });
}
function broadcast(room) {
  room.touched = Date.now();
  for (const c of room.clients) if (c.ws.readyState === 1) c.ws.send(snapshot(room, c));
}
const fail = (ws, text, fatal) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'err', text, fatal: !!fatal })); };

/* ---------- chat: un mensaje privado solo lo reciben quien lo manda y su destinatario ---------- */
const canRead = (l, tok) => l.to === -1 || l.fromTok === tok || l.toTok === tok;
const chatMsg = (lines, tok, reset) => JSON.stringify({ t: 'chat', reset: !!reset,
  lines: lines.map(l => ({ from: l.from, fromName: l.fromName, to: l.to, toName: l.toName, text: l.text, mine: l.fromTok === tok })) });

/* ---------- juego ---------- */
function advance(room, res) {
  room.state = res.state;
  scheduleTurn(room); broadcast(room);
}
const applyMove = (room, m) => { charge(room); advance(room, C.play(room.state, m)); };
/* reloj total: descuenta al jugador en turno el tiempo transcurrido */
function charge(room) {
  const s = room.state;
  if (s && s.clock && room.turnStart) s.clock[s.turn] = Math.max(0, s.clock[s.turn] - (Date.now() - room.turnStart));
  room.turnStart = 0;
}
function timeLeft(room) {
  const s = room.state;
  if (s && s.clock) return Math.max(0, s.clock[s.turn] - (room.turnStart ? Date.now() - room.turnStart : 0));
  return room.deadline ? Math.max(0, room.deadline - Date.now()) : null;
}
/* programa al bot, o el limite de tiempo de una persona en todos contra todos */
function scheduleTurn(room) {
  clearTimeout(room.timer); room.timer = null; room.deadline = 0;
  if (!room.started || !room.state || room.state.over) return;
  const clock = room.state.clock, bot = room.seats[room.state.turn].k === 'bot';
  if (clock) {
    charge(room); room.turnStart = Date.now();
    const left = clock[room.state.turn];
    if (!bot || left <= BOT_MS) {
      room.timer = setTimeout(() => { room.turnStart = 0; advance(room, C.flag(room.state)); }, left);
      return;
    }
  }
  if (!bot) {
    room.deadline = Date.now() + C.TURN_MS;
    room.timer = setTimeout(() => {
      // sala vacia: el reloj se detiene hasta que alguien vuelva
      if (!room.clients.size) { room.timer = null; room.deadline = 0; return; }
      advance(room, C.pass(room.state));
    }, C.TURN_MS);
    return;
  }
  room.timer = setTimeout(() => {
    if (!room.started || !room.state || room.state.over || room.seats[room.state.turn].k !== 'bot') return;
    const legal = C.legalMoves(room.state);
    const m = C.chooseBotMove(room.state, legal);
    if (m) applyMove(room, m);
  }, BOT_MS);
}

function handle(client, msg) {
  const { ws } = client;
  if (msg.t === 'ping') return;
  if (msg.t === 'create' || msg.t === 'join') {
    const tok = cleanTok(msg.tok); if (!tok) return fail(ws, 'Identificador inválido.', true);
    leave(client);
    let room;
    if (msg.t === 'create') {
      if (rooms.size >= MAX_ROOMS) return fail(ws, 'El servidor está lleno, intenta en un rato.', true);
      const code = newCode(); if (!code) return fail(ws, 'No se pudo crear la sala.', true);
      room = makeRoom(code, tok, cleanMode(msg.mode), C.cleanMinutes(msg.minutes)); rooms.set(code, room);
    } else {
      room = rooms.get(String(msg.room || '').toUpperCase());
      if (!room) return fail(ws, 'Esa sala no existe o ya se cerró.', true);
    }
    client.tok = tok; client.name = cleanName(msg.name); client.room = room; room.clients.add(client);
    const i = seatOf(room, tok); if (i >= 0) room.seats[i].name = client.name;
    if (msg.t === 'create') { room.seats[0] = { k: 'human', name: client.name, tok }; }
    if (!room.timer) scheduleTurn(room);
    broadcast(room);
    return ws.send(chatMsg(room.chat.filter(l => canRead(l, tok)), tok, true));
  }
  const room = client.room; if (!room) return;
  const me = seatOf(room, client.tok), host = client.tok === room.hostTok;
  switch (msg.t) {
    case 'sit': {
      const p = msg.seat | 0; if (room.started || !C.RULES[room.mode].players.includes(p) || room.seats[p].k === 'human') return;
      if (me >= 0) room.seats[me] = { k: 'open', name: '', tok: '' };
      room.seats[p] = { k: 'human', name: client.name, tok: client.tok }; break;
    }
    case 'mode': {
      if (!host || room.started) return; room.mode = cleanMode(msg.mode);
      const players = C.RULES[room.mode].players;
      room.seats.forEach((x, i) => { if (!players.includes(i)) room.seats[i] = { k: 'open', name: '', tok: '' }; }); break;
    }
    case 'time': if (!host || room.started) return; room.minutes = C.cleanMinutes(msg.minutes); break;
    case 'stand': if (room.started || me < 0) return; room.seats[me] = { k: 'open', name: '', tok: '' }; break;
    case 'kind': {
      if (!host) return; const p = msg.seat | 0; if (p < 0 || p > 3) return;
      const cur = room.seats[p], kind = msg.kind === 'open' ? 'open' : 'bot';
      if (kind === 'open' && (room.started || cur.k === 'human')) return;
      if (cur.k === 'human' && kind === 'open') return;
      room.seats[p] = { k: kind, name: '', tok: '' };
      // solo se reprograma si cambio el jugador en turno (no reinicia el reloj de otro)
      if (room.started && room.state && room.state.turn === p) scheduleTurn(room); break;
    }
    case 'start': {
      if (!host || room.started) return;
      room.seats.forEach((s, i) => { if (s.k === 'open' && C.RULES[room.mode].players.includes(i)) room.seats[i] = { k: 'bot', name: '', tok: '' }; });
      room.state = C.initState(room.mode, room.minutes); room.turnStart = 0; room.started = true; scheduleTurn(room); return broadcast(room);
    }
    case 'move': {
      if (!room.started || !room.state || room.state.over || me < 0 || room.state.turn !== me) return;
      const m = C.legalMoves(room.state).find(x => x.f === (msg.f | 0) && x.t === (msg.to | 0));
      if (m) { if (m.promo && ['Q', 'R', 'B', 'N'].includes(msg.pr) && room.mode === 'duel') m.pr = msg.pr; applyMove(room, m); } return;
    }
    case 'end': if (!host || !room.started || room.state.over) return; clearTimeout(room.timer); charge(room); room.deadline = 0; room.state = Object.assign({}, room.state, { over: true }); break;
    case 'lobby': if (!host || !room.started) return; clearTimeout(room.timer); room.deadline = 0; room.turnStart = 0; room.started = false; room.state = null; break;
    case 'chat': {
      if (me < 0) return;
      const text = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
      const to = Number.isInteger(msg.to) ? msg.to : null;
      if (!text || to === null) return;
      let toTok = '', toName = '';
      if (to !== -1) {
        const q = room.seats[to];
        if (!q || q.k !== 'human' || to === me) return fail(ws, 'Ese jugador ya no está; el mensaje no se envió.');
        toTok = q.tok; toName = q.name;
      }
      const line = { from: me, fromName: client.name, to, toName, fromTok: client.tok, toTok, text };
      room.chat.push(line); if (room.chat.length > 100) room.chat.shift();
      for (const c of room.clients) if (c.ws.readyState === 1 && canRead(line, c.tok)) c.ws.send(chatMsg([line], c.tok));
      return;
    }
    default: return;
  }
  broadcast(room);
}

function leave(client) {
  const room = client.room; if (!room) return;
  room.clients.delete(client); client.room = null;
  if (room.clients.size === 0) { /* se limpia por inactividad para permitir reconexión */ }
  else broadcast(room);
}

/* ---------- servidor HTTP + WebSocket ---------- */
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url === '/' || url === '/index.html') {
    fs.readFile(INDEX || '', (err, data) => {
      if (err) { res.writeHead(500); return res.end('Falta public/index.html'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('No encontrado');
});
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });
wss.on('connection', ws => {
  const client = { ws, tok: '', name: '', room: null, alive: true, hits: 0, t0: Date.now() };
  ws.on('pong', () => { ws._dead = false; });
  ws.on('message', data => {
    const now = Date.now(); if (now - client.t0 > 5000) { client.t0 = now; client.hits = 0; }
    if (++client.hits > 60) return;
    let msg; try { msg = JSON.parse(data.toString()); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { handle(client, msg); } catch (e) { console.error(e); }
  });
  ws.on('close', () => leave(client));
  ws.on('error', () => {});
});
setInterval(() => {
  for (const ws of wss.clients) { const c = ws; if (c._dead) { c.terminate(); continue; } c._dead = true; c.ping(); }
  const now = Date.now();
  for (const [code, room] of rooms) if (room.clients.size === 0 && now - room.touched > IDLE_MS) { clearTimeout(room.timer); rooms.delete(code); }
}, 30000);

server.listen(PORT, () => console.log('Ajedrez 3D en el puerto ' + PORT));
