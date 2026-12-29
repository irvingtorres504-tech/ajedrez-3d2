import C from '../engine.js';
import { createScene, BOARDS, FINISHES } from './scene.js';

const $ = id => document.getElementById(id);
const PIECE = { P: 'Peón', N: 'Caballo', B: 'Alfil', R: 'Torre', Q: 'Reina', K: 'Rey' };
const AZIM = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
const DELAY = { slow: 1400, normal: 700, fast: 120 };
const MODES = {
  duel: { name: '1 contra 1', desc: 'Tablero clásico de 8×8' },
  teams: { name: '2 contra 2', desc: 'En equipos, tablero en cruz' },
  ffa: { name: 'Todos contra todos', desc: '4 jugadores, por puntos' }
};
const NAMES4 = ['Rojo', 'Azul', 'Amarillo', 'Verde'], COLORS4 = ['#c93a34', '#2d6fd6', '#eaae00', '#2f9e57'];
const NAMES2 = ['Blancas', '', 'Negras', ''], COLORS2 = ['#eee6d3', '#2d6fd6', '#2b2a30', '#2f9e57'];
const names = m => m === 'duel' ? NAMES2 : NAMES4;
const colors = m => m === 'duel' ? COLORS2 : COLORS4;
const players = m => C.RULES[m].players;
const teamName = p => p % 2 ? 'Azul y Verde' : 'Rojo y Amarillo';

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const net = { on: false, ws: null, code: '', seat: -1, host: false, seats: [], started: false, mode: 'duel' };
const defaults = mode => mode === 'duel' ? ['human', 'bot', 'bot', 'bot'] : ['human', 'bot', mode === 'teams' ? 'human' : 'bot', 'bot'];
let cfg = { mode: 'duel', types: defaults('duel'), rotate: false };
let speed = 'normal';
let look = store.get('c3d-look', { bd: 'wood', set: 'gloss' });
let G = null, draft = null, view = null, camKey = '';
let is2DMode = false;

try { view = createScene($('view'), onSquare); }
catch (e) { $('view').textContent = 'Este navegador no pudo iniciar los gráficos 3D (WebGL). Prueba con Chrome, Edge, Firefox o Safari actualizados.'; throw e; }
view.look(look.bd, look.set);

const sq = i => G.state.mode === 'duel' ? 'abcdefgh'[(i % 14) - 3] + (11 - ((i / 14) | 0)) : 'abcdefghijklmn'[i % 14] + (14 - ((i / 14) | 0));
const newGame = state => ({ state, history: [], log: [], paused: false, sel: -1, legal: [], token: 0 });
const computeLegal = () => { G.legal = G.state.over ? [] : C.legalMoves(G.state); };

function start(newCfg) {
  if (newCfg) cfg = newCfg;
  if (G) G.token = -1;
  G = newGame(C.initState(cfg.mode));
  G.log.push({ p: -1, ev: true, text: 'Empieza la partida. Mueven ' + (cfg.mode === 'duel' ? 'las blancas.' : 'los rojos.') });
  camKey = ''; computeLegal(); render(); maybeBot();
}

function evText(e, m) {
  const N = names(G.state.mode), duel = G.state.mode === 'duel';
  switch (e.type) {
    case 'capture': return N[e.p] + (duel ? ' capturan ' : ' captura ') + PIECE[e.piece].toLowerCase() + ' de ' + N[e.victim] + (G.state.mode === 'ffa' && e.pts ? ' (+' + e.pts + ')' : '');
    case 'castle': return 'Enroque de ' + N[e.p];
    case 'promo': return 'Peón de ' + N[e.p] + ' coronado: ' + PIECE[e.piece].toLowerCase();
    case 'check': return 'Jaque a ' + N[e.target];
    case 'fork': return N[e.p] + ' da jaque a ' + e.n + ' reyes (+' + e.pts + ')';
    case 'mate': return 'Jaque mate a ' + N[e.victim] + (G.state.mode === 'ffa' ? ': +20 para ' + N[e.by] : '');
    case 'stalemate': return G.state.mode === 'ffa' ? N[e.victim] + ' queda ahogado: +20 y sale' : 'Rey ahogado: tablas';
    case 'over': return 'Fin de la partida';
  }
  return '';
}
function logMove(p, m, res) {
  G.log.push({ p, text: PIECE[m.pc.t] + ' ' + sq(m.f) + ' → ' + sq(m.t) });
  for (const e of res.events) G.log.push({ p: e.type === 'mate' || e.type === 'stalemate' ? e.victim : (e.p === undefined ? -1 : e.p), ev: true, text: evText(e, m) });
  if (G.log.length > 300) G.log = G.log.slice(-200);
}

function doMove(m) {
  if (net.on) { netSend({ t: 'move', f: m.f, to: m.t, pr: m.pr }); G.sel = -1; render(); return; }
  G.token++;
  G.history.push({ state: G.state, log: G.log.slice() });
  const p = G.state.turn, res = C.play(G.state, m);
  logMove(p, m, res);
  G.state = res.state; G.sel = -1;
  computeLegal(); render(m);
  if (G.state.over) showOver(); else maybeBot();
}

function maybeBot() {
  if (!G || net.on || G.state.over || G.paused || cfg.types[G.state.turn] !== 'bot') return;
  const tok = ++G.token, game = G;
  setTimeout(() => {
    if (G !== game || G.token !== tok || G.paused || G.state.over) return;
    const m = C.chooseBotMove(G.state, G.legal);
    if (m) doMove(m);
  }, DELAY[speed]);
}

function onSquare(i) {
  if (!G || G.state.over || (net.on && !net.started) || cfg.types[G.state.turn] !== 'human') return;
  const pc = G.state.board[i];
  if (G.sel >= 0) {
    const m = G.legal.find(x => x.f === G.sel && x.t === i);
    if (m) { if (m.promo && G.state.mode === 'duel') askPromo(m); else doMove(m); return; }
  }
  G.sel = pc && pc.o === G.state.turn && !pc.dead && G.legal.some(x => x.f === i) && G.sel !== i ? i : -1;
  render();
}
function askPromo(m) {
  const box = $('promoBody'); box.textContent = '';
  const game = G, ply = G.state.ply;
  for (const t of ['Q', 'R', 'B', 'N']) button(box, PIECE[t], () => { closeAll(); if (G === game && G.state.ply === ply) doMove(Object.assign({}, m, { pr: t })); });
  $('ovPromo').classList.add('open');
}

function undo() {
  if (!G || !G.history.length || net.on) return;
  G.token++;
  const human = cfg.types.some((t, i) => t === 'human' && players(cfg.mode).includes(i));
  let snap = null;
  if (!human) snap = G.history.pop();
  else while (G.history.length) { snap = G.history.pop(); if (cfg.types[snap.state.turn] === 'human') break; }
  if (!snap) return;
  G.state = snap.state; G.log = snap.log; G.sel = -1;
  closeAll(); computeLegal(); render(); maybeBot();
}
function endNow() {
  if (!G || G.state.over) return;
  if (net.on) { netSend({ t: 'end' }); return; }
  G.token++;
  G.state = Object.assign({}, G.state, { over: true, result: null });
  G.log.push({ p: -1, ev: true, text: 'Partida terminada por los jugadores' });
  G.sel = -1; computeLegal(); render(); showOver();
}

/* ---------- dibujo ---------- */
const checksOf = s => players(s.mode).filter(p => s.alive[p] && C.inCheck(s, p));
function render(move) {
  const s = G.state, chk = checksOf(s);
  const targets = new Map();
  for (const m of G.legal) if (m.f === G.sel) targets.set(m.t, m);
  
  // Modo 2D: actualizar tablero HTML, modo 3D: usar Three.js
  if (is2DMode) {
    update2DBoard(s, chk, move);
    viewUpdate2D(s, chk);
  } else {
    view.update(s, { colors: colors(s.mode), sel: G.sel, targets, move: move || null, checks: chk.map(p => C.findKing(s.board, p)) });
  }
  
  /* camara: online, desde tu color; local, sigue el turno si se pidio */
  let side = net.on ? Math.max(net.seat, 0) : 0;
  const humans = players(s.mode).filter(p => cfg.types[p] === 'human');
  if (!net.on && humans.length) side = humans[0];
  if (!net.on && cfg.rotate && !s.over && cfg.types[s.turn] === 'human') side = s.turn;
  const key = s.mode + side + (net.on ? net.code : '');
  if (key !== camKey) { 
    if (!is2DMode) { view.setView(AZIM[side], .72, !camKey || camKey[0] !== key[0]); } 
    camKey = key; 
  }

  $('modeName').textContent = MODES[s.mode].name;
  renderCards(chk); renderLog(); renderStatus(chk);
  $('bUndo').disabled = net.on || !G.history.length;
  $('bPause').textContent = G.paused ? 'Continuar' : 'Pausar';
  $('bPause').disabled = net.on || s.over || !players(s.mode).some(p => cfg.types[p] === 'bot');
  $('bEnd').disabled = s.over || (net.on && (!net.host || !net.started));
  $('bNew').disabled = net.on;
}
const who = p => {
  if (!net.on) return cfg.types[p] === 'human' ? 'Persona' : 'Bot';
  const q = net.seats[p];
  return !q || q.k === 'open' ? 'Libre' : q.k === 'bot' ? 'Bot' : q.name + (p === net.seat ? ' (tú)' : '') + (q.on ? '' : ' · sin conexión');
};
function renderCards(chk) {
  const s = G.state, box = $('cards'); box.textContent = '';
  for (const p of players(s.mode)) {
    const out = !s.alive[p], inChk = chk.includes(p);
    const d = document.createElement('div');
    d.className = 'card' + (!s.over && !out && s.turn === p ? ' on' : '') + (out ? ' out' : '');
    d.style.setProperty('--c', colors(s.mode)[p]);
    const line = (cls, text) => { const e = document.createElement('div'); e.className = cls; e.textContent = text; d.appendChild(e); return e; };
    line('nm', names(s.mode)[p]);
    line('role', who(p) + (s.mode === 'teams' ? ' · equipo ' + (p % 2 ? 'B' : 'A') : ''));
    const pts = line('pts', String(s.score[p]));
    const sm = document.createElement('small'); sm.textContent = s.mode === 'ffa' ? 'puntos' : 'capturado'; pts.appendChild(sm);
    line('st' + (inChk ? ' warn' : ''), out ? 'Eliminado' : inChk ? 'En jaque' : (!s.over && s.turn === p ? 'Le toca' : ''));
    box.appendChild(d);
  }
}
function renderLog() {
  const ul = $('log'); ul.textContent = '';
  for (const it of G.log.slice(-60).reverse()) {
    const li = document.createElement('li'); if (it.ev) li.className = 'ev';
    const d = document.createElement('span'); d.className = 'd'; d.style.background = it.p >= 0 ? colors(G.state.mode)[it.p] : '#8c929e';
    const t = document.createElement('span'); t.textContent = it.text;
    li.append(d, t); ul.appendChild(li);
  }
}
function renderStatus(chk) {
  const s = G.state, N = names(s.mode), dot = $('sdot'), tx = $('stext');
  dot.style.background = s.over ? '#8c929e' : colors(s.mode)[s.turn];
  if (s.over) { tx.textContent = 'Partida terminada'; return; }
  if (net.on && !net.started) { tx.textContent = 'Esperando en la sala ' + net.code; return; }
  const human = cfg.types[s.turn] === 'human';
  let t = 'Turno de ' + N[s.turn];
  if (net.on) t = human ? 'Tu turno (' + N[s.turn] + ')' : 'Turno de ' + N[s.turn] + ' (' + who(s.turn) + ')';
  else if (!human) t += G.paused ? ' · en pausa' : ' · el bot piensa';
  if (chk.includes(s.turn)) t += ' · ¡jaque!';
  tx.textContent = t;
}
function update2DBoard(s, chk, move) {
  const boardEl = $('view');
  const mode = s.mode;
  const N = names(mode);
  const C = colors(mode);
  
  boardEl.innerHTML = '';
  
  const size = mode === 'duel' ? 8 : 14;
  const squareSize = Math.min(boardEl.clientWidth / size, boardEl.clientHeight / size) * 0.9;
  
  const board = document.createElement('div');
  board.className = 'chess-board-2d';
  board.style.width = `${size * squareSize}px`;
  board.style.height = `${size * squareSize}px`;
  
  for (let i = 0; i < 196; i++) {
    const r = (i / 14) | 0, c = i % 14;
    if (mode !== 'duel' && !inCross(r, c)) continue;
    if (mode === 'duel' && !(r >= 3 && r <= 10 && c >= 3 && c <= 10)) continue;
    
    const sq = document.createElement('div');
    sq.className = 'square';
    sq.style.width = `${squareSize}px`;
    sq.style.height = `${squareSize}px`;
    sq.style.left = `${(c % 8) * squareSize}px`;
    sq.style.top = `${(Math.floor(c / 8) + Math.floor(r / 8)) * squareSize}px`;
    
    const isDark = ((r + c) % 2 === 1);
    sq.style.backgroundColor = isDark ? '#c84632' : '#f0d9b5';
    
    const pc = s.board[i];
    if (pc) {
      const piece = document.createElement('div');
      piece.className = 'piece';
      piece.style.width = `${squareSize * 0.8}px`;
      piece.style.height = `${squareSize * 0.8}px`;
      piece.style.backgroundImage = `url('data:image/svg+xml;charset=UTF-8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text y="30" x="20" font-size="30" fill="%c">%s</text></svg>'.replace('%c', pc.o === 0 || pc.o === 2 ? '#fff' : '#000').replace('%s', pc.t)`);
      piece.title = `${N[pc.o]} ${PIECE[pc.t]}`;
      sq.appendChild(piece);
    }
    
    if (chk.includes(i)) {
      const mark = document.createElement('div');
      mark.className = 'check-mark';
      mark.style.width = `${squareSize * 0.3}px`;
      mark.style.height = `${squareSize * 0.3}px`;
      mark.style.left = `50%`;
      mark.style.top = `50%`;
      mark.style.transform = 'translate(-50%, -50%)';
      mark.style.border = '3px solid #ff1f78';
      mark.style.borderRadius = '50%';
      sq.appendChild(mark);
    }
    
    if (G.sel === i) {
      const sel = document.createElement('div');
      sel.className = 'selection';
      sel.style.width = `${squareSize * 1.2}px`;
      sel.style.height = `${squareSize * 1.2}px`;
      sel.style.left = `-${squareSize * 0.1}px`;
      sel.style.top = `-${squareSize * 0.1}px`;
      sel.style.boxShadow = '0 0 0 3px #3a7dff';
      sq.appendChild(sel);
    }
    
    board.appendChild(sq);
  }
  
  boardEl.appendChild(board);
}

function viewUpdate2D(s, chk) {
  $('view').style.width = '100%';
  $('view').style.height = 'calc(100vh - 200px)';
  $('view').style.background = '#f0d9b5';
}

/* ---------- ventanas ---------- */
const closeAll = () => document.querySelectorAll('.ov').forEach(o => o.classList.remove('open'));
function button(parent, text, fn, cls) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (cls ? ' ' + cls : ''); b.textContent = text;
  b.addEventListener('click', fn); parent.appendChild(b); return b;
}
function modeCards(box, current, fn) {
  box.textContent = '';
  for (const id in MODES) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mode'; b.id = 'mode-' + id;
    b.setAttribute('aria-pressed', String(id === current));
    const t = document.createElement('b'); t.textContent = MODES[id].name;
    const d = document.createElement('span'); d.textContent = MODES[id].desc;
    b.append(t, d); b.addEventListener('click', () => fn(id)); box.appendChild(b);
  }
}
function openSetup() {
  closeAll();
  draft = { mode: cfg.mode, types: cfg.types.slice() };
  $('optRot').checked = cfg.rotate;
  drawSetup(); $('ovSetup').classList.add('open');
}
function drawSetup() {
  const m = draft.mode;
  modeCards($('modes'), m, id => { if (id !== draft.mode) { draft.mode = id; draft.types = defaults(id); drawSetup(); } });
  const pre = $('presets'); pre.textContent = '';
  const set = types => () => { draft.types = types; drawSetup(); };
  const all = v => [v, v, v, v];
  if (m === 'duel') { button(pre, '2 personas', set(all('human'))); button(pre, 'Contra la máquina', set(defaults(m))); }
  if (m === 'teams') { button(pre, '4 personas', set(all('human'))); button(pre, '2 personas vs 2 bots', set(defaults(m))); button(pre, 'Yo y un bot vs 2 bots', set(['human', 'bot', 'bot', 'bot'])); }
  if (m === 'ffa') { button(pre, '4 personas', set(all('human'))); button(pre, '1 contra 3 bots', set(['human', 'bot', 'bot', 'bot'])); }
  button(pre, 'Solo bots', set(all('bot')));
  const box = $('setupRows'); box.textContent = '';
  for (const p of players(m)) {
    const row = document.createElement('div'); row.className = 'row';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = colors(m)[p];
    const rn = document.createElement('span'); rn.className = 'rn'; rn.textContent = names(m)[p] + (m === 'teams' ? ' · equipo ' + (p % 2 ? 'B' : 'A') : '');
    const seg = document.createElement('div'); seg.className = 'seg';
    for (const [v, lab] of [['human', 'Persona'], ['bot', 'Bot']]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = lab; b.setAttribute('aria-pressed', String(draft.types[p] === v));
      b.addEventListener('click', () => { draft.types[p] = v; drawSetup(); }); seg.appendChild(b);
    }
    row.append(dot, rn, seg); box.appendChild(row);
  }
}
function openRules() {
  const m = G.state.mode;
  $('rulesTitle').textContent = 'Reglas: ' + MODES[m].name;
  const items = {
    duel: ['Reglas normales de ajedrez, con enroque, captura al paso y coronación a la pieza que elijas.', 'Para enrocar, toca el rey y luego la casilla dos lugares hacia la torre.', 'Tablas por ahogado, triple repetición, 50 jugadas sin capturas ni peones, o material insuficiente.'],
    teams: ['Rojo y Amarillo (frente a frente) juegan contra Azul y Verde. Se turnan en el sentido del reloj.', 'No puedes capturar ni dar jaque a tu compañero.', 'El primer jaque mate a cualquier jugador gana la partida para el equipo contrario. Si alguien queda ahogado, son tablas.', 'Sin enroque ni captura al paso. Los peones se coronan reina en la fila 11.'],
    ffa: ['Cada color juega por su cuenta; gana quien tenga más puntos.', 'Capturas: peón 1, caballo 3, alfil 5, torre 5, reina 9 (una reina coronada vale 1).', 'Jaque a dos reyes a la vez: 1 punto; a tres: 5. Jaque mate: 20. Quedar ahogado: 20 para quien queda ahogado.', 'Quien recibe mate sale; sus piezas quedan grises e inertes.', 'Sin enroque ni captura al paso. Los peones se coronan reina en la fila 11.']
  }[m];
  const ul = document.createElement('ul');
  for (const t of items) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
  $('rulesBody').replaceChildren(ul); $('ovRules').classList.add('open');
}
function drawLook() {
  const fill = (id, list, key, paint) => {
    const box = $(id); box.textContent = '';
    for (const k in list) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sw-b'; b.setAttribute('aria-pressed', String(look[key] === k));
      const i = document.createElement('i'); i.style.background = paint(list[k], k);
      const t = document.createElement('span'); t.textContent = list[k].name; b.append(i, t);
      b.addEventListener('click', () => { look[key] = k; store.set('c3d-look', look); view.look(look.bd, look.set); drawLook(); });
      box.appendChild(b);
    }
  };
  fill('boardOpts', BOARDS, 'bd', t => 'repeating-linear-gradient(90deg,' + t.l + ' 0 25%,' + t.d + ' 25% 50%)');
  fill('pieceOpts', FINISHES, 'set', (t, k) => ({ gloss: 'linear-gradient(160deg,#e66,#a22)', metal: 'linear-gradient(120deg,#666,#eee,#777,#ccc)', glass: 'linear-gradient(160deg,rgba(200,230,255,.8),rgba(80,140,200,.25))' })[k]);
}
function showOver() {
  const s = G.state, N = names(s.mode), body = $('overBody'); body.textContent = '';
  const p = text => { const e = document.createElement('p'); e.textContent = text; body.appendChild(e); };
  if (s.mode === 'ffa') {
    const order = players(s.mode).slice().sort((a, b) => s.score[b] - s.score[a]);
    const top = order.filter(q => s.score[q] === s.score[order[0]]);
    p(top.length === 1 ? 'Gana ' + N[top[0]] + ' con ' + s.score[top[0]] + ' puntos.' : 'Empate entre ' + top.map(q => N[q]).join(' y ') + '.');
    order.forEach((q, i) => p((i + 1) + '. ' + N[q] + ' (' + who(q) + '): ' + s.score[q] + ' puntos'));
  } else if (!s.result) p('Partida terminada sin ganador.');
  else if (s.result.winners.length) {
    p(s.mode === 'duel' ? 'Jaque mate. Ganan las ' + N[s.result.winners[0]].toLowerCase() + '.' : 'Jaque mate. Gana el equipo ' + teamName(s.result.winners[0]) + '.');
  } else p('Tablas por ' + { stalemate: 'rey ahogado', material: 'material insuficiente', repetition: 'triple repetición', still: 'falta de avance' }[s.result.why] + '.');
  $('ovOver').classList.add('open');
}

/* ---------- eventos ---------- */
$('bNew').addEventListener('click', openSetup);
$('oNew').addEventListener('click', () => { closeAll(); if (net.on) openNet(); else openSetup(); });
$('bUndo').addEventListener('click', undo);
$('bEnd').addEventListener('click', endNow);
$('bRules').addEventListener('click', openRules);
$('bLook').addEventListener('click', () => { drawLook(); $('ovLook').classList.add('open'); });
$('bPause').addEventListener('click', () => { if (!G || G.state.over) return; G.paused = !G.paused; G.token++; render(); if (!G.paused) maybeBot(); });
$('cTop').addEventListener('click', () => view.top());
$('cHome').addEventListener('click', () => { camKey = ''; render(); view.home(); });
$('sCancel').addEventListener('click', closeAll);
$('sGo').addEventListener('click', () => { closeAll(); start({ mode: draft.mode, types: draft.types.slice(), rotate: $('optRot').checked }); });
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeAll));
document.querySelectorAll('.ov').forEach(o => o.addEventListener('click', e => { if (e.target === o) closeAll(); }));
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('.ov.open')) closeAll(); else if (G && G.sel >= 0) { G.sel = -1; render(); }
});
const drawSpeed = () => { for (const k in DELAY) $('spd-' + k).setAttribute('aria-pressed', String(speed === k)); };
for (const k in DELAY) $('spd-' + k).addEventListener('click', () => { speed = k; drawSpeed(); });
// Botón alternar modo 2D/3D
const toggle2DBtn = document.createElement('button');
toggle2DBtn.id = 'toggle2D';
toggle2DBtn.className = 'btn';
toggle2DBtn.textContent = 'Modo 2D';
toggle2DBtn.addEventListener('click', () => {
  is2DMode = !is2DMode;
  toggle2DBtn.textContent = is2DMode ? 'Modo 3D' : 'Modo 2D';
  render();
});
// Agregar al contenedor de botones superior, por ejemplo después de $('bNew')
const newBtn = $('bNew');
if (newBtn.parentNode) {
  const statusBar = document.querySelector('.status-bar') || newBtn.parentNode;
  statusBar.insertBefore(toggle2DBtn, newBtn);
}

/* ---------- modo online ---------- */
let tok = store.get('c4-tok', '');
if (!tok) { tok = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); store.set('c4-tok', tok); }
let myName = store.get('c3d-name', ''), netMode = 'duel';
let netMsg = '', pingT = 0, retryT = 0, leaving = false;
const netSend = o => { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(o)); };
function netConnect(first) {
  leaving = false; clearTimeout(retryT);
  if (net.ws) { try { net.ws.onclose = null; net.ws.close(); } catch (e) {} }
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws');
  net.ws = ws;
  ws.onopen = () => { netMsg = ''; ws.send(JSON.stringify(first)); clearInterval(pingT); pingT = setInterval(() => netSend({ t: 'ping' }), 25000); };
  ws.onmessage = e => { try { onNet(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    clearInterval(pingT);
    if (leaving) return;
    if (net.code) { netMsg = 'Conexión perdida. Reconectando…'; drawNet(); retryT = setTimeout(() => netConnect({ t: 'join', room: net.code, tok, name: myName }), 1500); }
    else { netMsg = 'No se pudo conectar con el servidor.'; drawNet(); }
  };
}
function netLeave() {
  leaving = true; clearTimeout(retryT); clearInterval(pingT);
  if (net.ws) { try { net.ws.close(); } catch (e) {} }
  Object.assign(net, { ws: null, on: false, code: '', seat: -1, host: false, seats: [], started: false });
  try { sessionStorage.removeItem('c3d-room'); } catch (e) {}
  history.replaceState(null, '', location.pathname);
  $('bNet').textContent = 'Jugar online';
  closeAll(); start({ mode: net.mode, types: defaults(net.mode), rotate: false });
}
function onNet(m) {
  if (m.t === 'err') { netMsg = m.text; if (m.fatal) { net.code = ''; try { sessionStorage.removeItem('c3d-room'); } catch (e) {} } openNet(); return; }
  if (m.t !== 'room') return;
  Object.assign(net, { on: true, code: m.code, seat: m.seat, host: m.host, seats: m.seats, started: m.started, mode: m.mode });
  netMsg = '';
  try { sessionStorage.setItem('c3d-room', m.code); } catch (e) {}
  history.replaceState(null, '', '?sala=' + m.code);
  cfg = { mode: m.mode, types: m.seats.map((x, i) => i === m.seat ? 'human' : x.k === 'bot' ? 'bot' : 'remote'), rotate: false };
  $('bNet').textContent = 'Sala ' + m.code;
  if (!m.started) {
    G = newGame(C.initState(m.mode)); G.live = false;
    G.log.push({ p: -1, ev: true, text: 'Sala ' + m.code + ': esperando a que empiece la partida.' });
    render(); openNet(); return;
  }
  const s = C.deserialize(m.s);
  let move = null;
  if (G && G.live && G.state.mode === s.mode && G.state.ply + 1 === s.ply && s.last) {
    const lm = C.legalMoves(G.state).find(x => x.f === s.last.f && x.t === s.last.t);
    if (lm) {
      if (lm.promo && s.board[lm.t]) lm.pr = s.board[lm.t].t;
      const p = G.state.turn; logMove(p, lm, C.play(G.state, lm)); move = lm;
    }
  }
  const wasOver = G && G.live && G.state.over;
  /* una actualizacion de la sala sin jugada nueva no debe borrar la seleccion */
  const same = G && G.live && G.state.mode === s.mode && G.state.ply === s.ply;
  if (!move && !same) { G = newGame(s); G.log = [{ p: -1, ev: true, text: s.ply ? 'Te uniste a una partida en curso.' : 'Empieza la partida.' }]; }
  G.live = true; G.state = s; if (!same) G.sel = -1;
  if ($('ovNet').classList.contains('open') && !s.over) closeAll();
  computeLegal(); render(move);
  if (s.over && !wasOver) showOver();
}
function openNet() { drawNet(); $('ovNet').classList.add('open'); }
function drawNet() {
  const box = $('netBody'); box.textContent = '';
  const add = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; box.appendChild(e); return e; };
  if (netMsg) add('p', 'netmsg', netMsg);
  if (!net.code) {
    const mc = add('div', 'modes');
    modeCards(mc, netMode, id => { netMode = id; const v = $('netName').value; drawNet(); $('netName').value = v; });
    const lab = add('label', 'check', 'Tu nombre ');
    const inp = document.createElement('input'); inp.type = 'text'; inp.id = 'netName'; inp.maxLength = 16; inp.value = myName; lab.appendChild(inp);
    const nm = () => { myName = inp.value.trim().replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 16) || 'Jugador'; store.set('c3d-name', myName); return myName; };
    button(add('div', 'presets'), 'Crear una sala', () => netConnect({ t: 'create', tok, name: nm(), mode: netMode }), 'primary').id = 'netCreate';
    const r = add('div', 'row');
    const ci = document.createElement('input'); ci.type = 'text'; ci.id = 'netCode'; ci.maxLength = 4; ci.placeholder = 'Código'; ci.style.width = '100px'; ci.style.textTransform = 'uppercase';
    ci.value = (new URLSearchParams(location.search).get('sala') || '').toUpperCase(); r.appendChild(ci);
    button(r, 'Unirme', () => { const c = ci.value.trim().toUpperCase(); if (c.length === 4) netConnect({ t: 'join', room: c, tok, name: nm() }); }).id = 'netJoin';
    button(add('div', 'foot'), 'Cerrar', closeAll);
    return;
  }
  const link = location.origin + location.pathname + '?sala=' + net.code;
  const hd = add('div', 'row'); const cd = document.createElement('span'); cd.className = 'rn'; cd.textContent = 'Sala ' + net.code + ' · ' + MODES[net.mode].name; hd.appendChild(cd);
  button(hd, 'Copiar link', () => { try { navigator.clipboard.writeText(link).catch(() => {}); } catch (e) {} netMsg = 'Link: ' + link; drawNet(); });
  if (net.host && !net.started) modeCards(add('div', 'modes'), net.mode, id => netSend({ t: 'mode', mode: id }));
  for (const p of players(net.mode)) {
    const q = net.seats[p], row = add('div', 'row');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = colors(net.mode)[p];
    const rn = document.createElement('span'); rn.className = 'rn'; rn.textContent = names(net.mode)[p] + (net.mode === 'teams' ? ' (equipo ' + (p % 2 ? 'B' : 'A') + ')' : '') + ' · ' + who(p);
    row.append(dot, rn);
    if (!net.started) {
      if (p === net.seat) button(row, 'Levantarme', () => netSend({ t: 'stand' }));
      else if (q.k !== 'human') button(row, 'Sentarme', () => netSend({ t: 'sit', seat: p })).id = 'sit' + p;
    }
    if (net.host && p !== net.seat) {
      if (q.k === 'open') button(row, 'Poner bot', () => netSend({ t: 'kind', seat: p, kind: 'bot' }));
      else if (q.k === 'bot' && !net.started) button(row, 'Dejar libre', () => netSend({ t: 'kind', seat: p, kind: 'open' }));
      else if (q.k === 'human') button(row, 'Cambiar por bot', () => netSend({ t: 'kind', seat: p, kind: 'bot' }));
    }
  }
  if (net.seat < 0) add('p', 'netmsg', 'Estás de espectador. Siéntate en un color libre para jugar.');
  const ft = add('div', 'foot');
  button(ft, 'Salir de la sala', netLeave);
  if (net.host && !net.started) button(ft, 'Empezar', () => netSend({ t: 'start' }), 'primary').id = 'netStart';
  else if (net.host && G && G.state.over) button(ft, 'Nueva partida', () => netSend({ t: 'lobby' }), 'primary');
  else if (!net.started) { const sp = document.createElement('span'); sp.className = 'netmsg'; sp.textContent = 'Espera a que el anfitrión empiece.'; ft.appendChild(sp); }
  button(ft, 'Cerrar', closeAll);
}

/* ---------- inicio ---------- */
drawSpeed();
start();
const served = window.C3D_ONLINE && location.protocol.startsWith('http');
if (served) { $('bNet').hidden = false; $('bNet').addEventListener('click', openNet); }
let saved = ''; try { saved = sessionStorage.getItem('c3d-room') || ''; } catch (e) {}
if (served && saved && myName) netConnect({ t: 'join', room: saved, tok, name: myName });
else if (served && new URLSearchParams(location.search).get('sala')) openNet();
else openSetup();
window.__chess = { get G() { return G; }, get cfg() { return cfg; }, onSquare, screenOf: i => view.screenOf(i) };
