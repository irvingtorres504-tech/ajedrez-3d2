/* Motor de ajedrez. Todos los modos usan una rejilla de 14x14 (indices 0..195).
   'duel'  1 contra 1, tablero clasico 8x8 (filas/columnas 3..10). Juegan 0 (Blancas) y 2 (Negras).
   'teams' 2 contra 2 en la cruz: 0 y 2 contra 1 y 3.
   'ffa'   todos contra todos en la cruz, por puntos.
   Turnos en sentido de las manecillas del reloj. */
const FWD = [[-1, 0], [0, 1], [1, 0], [0, -1]];
const VAL = { P: 1, N: 3, B: 5, R: 5, Q: 9, K: 0 };
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALLD = ORTH.concat(DIAG);
const NO_PROGRESS_LIMIT = 240;
const TURN_MS = 10000;   // tiempo por turno de una persona

const inCross = (r, c) => r >= 0 && r < 14 && c >= 0 && c < 14 && !((r < 3 || r > 10) && (c < 3 || c > 10));
const inDuel = (r, c) => r >= 3 && r <= 10 && c >= 3 && c <= 10;
const RULES = {
  duel: { inb: inDuel, players: [0, 2], promoAt: 6, prog: (o, r) => o === 0 ? 9 - r : r - 4, enemy: (a, b) => a !== b },
  teams: { inb: inCross, players: [0, 1, 2, 3], promoAt: 9, prog: progCross, enemy: (a, b) => (a & 1) !== (b & 1) },
  ffa: { inb: inCross, players: [0, 1, 2, 3], promoAt: 9, prog: progCross, enemy: (a, b) => a !== b }
};
function progCross(o, r, c) {
  switch (o) { case 0: return 12 - r; case 1: return c - 1; case 2: return r - 1; default: return 12 - c; }
}
const rules = s => RULES[s.mode];

const piece = (t, o, extra) => Object.assign({ t, o, dead: false, q: false }, extra);
function newBoard(mode) {
  const b = new Array(196).fill(null);
  const BACK_A = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'], BACK_B = ['R', 'N', 'B', 'K', 'Q', 'B', 'N', 'R'];
  for (let i = 0; i < 8; i++) {
    const k = 3 + i;
    if (mode === 'duel') {
      b[10 * 14 + k] = piece(BACK_A[i], 0); b[9 * 14 + k] = piece('P', 0);
      b[3 * 14 + k] = piece(BACK_A[i], 2); b[4 * 14 + k] = piece('P', 2);
    } else {
      b[13 * 14 + k] = piece(BACK_A[i], 0); b[12 * 14 + k] = piece('P', 0);
      b[0 * 14 + k] = piece(BACK_B[i], 2); b[1 * 14 + k] = piece('P', 2);
      b[k * 14 + 0] = piece(BACK_A[i], 1); b[k * 14 + 1] = piece('P', 1);
      b[k * 14 + 13] = piece(BACK_B[i], 3); b[k * 14 + 12] = piece('P', 3);
    }
  }
  return b;
}
/* minutes: 0 = 10 s por turno; 1..20 = reloj total por jugador */
const cleanMinutes = m => Number.isInteger(m) && m >= 1 && m <= 20 ? m : 0;
function initState(mode, minutes) {
  if (!RULES[mode]) mode = 'ffa';
  minutes = cleanMinutes(minutes);
  const alive = [0, 1, 2, 3].map(p => RULES[mode].players.includes(p));
  const s = { mode, board: newBoard(mode), turn: 0, alive, score: [0, 0, 0, 0], ply: 0, still: 0,
    over: false, last: null, result: null, castle: '', ep: -1, seen: [], minutes,
    clock: minutes ? [0, 1, 2, 3].map(() => minutes * 60000) : null };
  if (mode === 'duel') { s.castle = 'KQkq'; s.seen = [posKey(s)]; }
  return s;
}

function capturable(R, board, p, i) {
  const pc = board[i];
  if (!pc) return false;
  if (pc.dead) return pc.o !== p;
  return R.enemy(p, pc.o) && pc.t !== 'K';
}

/* Movimientos pseudo-legales (sin enroque). */
function pseudo(s, p) {
  const R = rules(s), board = s.board, out = [];
  for (let i = 0; i < 196; i++) {
    const pc = board[i];
    if (!pc || pc.o !== p || pc.dead) continue;
    const r = (i / 14) | 0, c = i % 14;
    const add = (t, promo, extra) => {
      const m = { f: i, t, pc, cap: board[t], promo: !!promo };
      if (extra) Object.assign(m, extra);
      out.push(m);
    };
    const step = (dr, dc) => {
      const nr = r + dr, nc = c + dc;
      if (!R.inb(nr, nc)) return;
      const t = nr * 14 + nc;
      if (!board[t] || capturable(R, board, p, t)) add(t);
    };
    if (pc.t === 'P') {
      const f = FWD[p], pp = [Math.abs(f[1]), Math.abs(f[0])];
      const r1 = r + f[0], c1 = c + f[1];
      if (R.inb(r1, c1) && !board[r1 * 14 + c1]) {
        add(r1 * 14 + c1, R.prog(p, r1, c1) >= R.promoAt);
        const r2 = r1 + f[0], c2 = c1 + f[1];
        if (R.prog(p, r, c) === 0 && R.inb(r2, c2) && !board[r2 * 14 + c2]) add(r2 * 14 + c2, false, { dbl: true });
      }
      for (const sd of [1, -1]) {
        const tr = r + f[0] + sd * pp[0], tc = c + f[1] + sd * pp[1];
        if (!R.inb(tr, tc)) continue;
        const t = tr * 14 + tc;
        if (capturable(R, board, p, t)) add(t, R.prog(p, tr, tc) >= R.promoAt);
        else if (s.mode === 'duel' && t === s.ep && !board[t]) {
          const x = t - f[0] * 14, victim = board[x];
          if (victim && victim.t === 'P' && R.enemy(p, victim.o)) add(t, false, { ep: x, cap: victim });
        }
      }
    } else if (pc.t === 'N') { for (const [dr, dc] of KN) step(dr, dc); }
    else if (pc.t === 'K') { for (const [dr, dc] of ALLD) step(dr, dc); }
    else {
      for (const [dr, dc] of (pc.t === 'R' ? ORTH : pc.t === 'B' ? DIAG : ALLD)) {
        let nr = r + dr, nc = c + dc;
        while (R.inb(nr, nc)) {
          const t = nr * 14 + nc;
          if (!board[t]) add(t);
          else { if (capturable(R, board, p, t)) add(t); break; }
          nr += dr; nc += dc;
        }
      }
    }
  }
  return out;
}

/* ¿Casilla i atacada por alguna pieza viva cuyo dueño cumple pred? */
function attacked(s, board, i, pred) {
  const inb = rules(s).inb, tr = (i / 14) | 0, tc = i % 14;
  const is = (r, c, t) => { const pc = board[r * 14 + c]; return !!pc && !pc.dead && pc.t === t && pred(pc.o); };
  for (const [dr, dc] of KN) if (inb(tr + dr, tc + dc) && is(tr + dr, tc + dc, 'N')) return true;
  for (const [dr, dc] of ALLD) if (inb(tr + dr, tc + dc) && is(tr + dr, tc + dc, 'K')) return true;
  for (const [dirs, type] of [[ORTH, 'R'], [DIAG, 'B']]) {
    for (const [dr, dc] of dirs) {
      let r = tr + dr, c = tc + dc;
      while (inb(r, c)) {
        const pc = board[r * 14 + c];
        if (pc) { if (!pc.dead && (pc.t === type || pc.t === 'Q') && pred(pc.o)) return true; break; }
        r += dr; c += dc;
      }
    }
  }
  for (let o = 0; o < 4; o++) {
    if (!pred(o)) continue;
    const f = FWD[o], pp = [Math.abs(f[1]), Math.abs(f[0])];
    for (const sd of [1, -1]) {
      const r = tr - f[0] - sd * pp[0], c = tc - f[1] - sd * pp[1];
      if (inb(r, c) && is(r, c, 'P') && board[r * 14 + c].o === o) return true;
    }
  }
  return false;
}
function findKing(board, p) {
  for (let i = 0; i < 196; i++) { const pc = board[i]; if (pc && pc.t === 'K' && pc.o === p && !pc.dead) return i; }
  return -1;
}
function inCheck(s, p, board) {
  board = board || s.board;
  const k = findKing(board, p), R = rules(s);
  return k >= 0 && attacked(s, board, k, o => R.enemy(p, o));
}
function applyBoard(board, m) {
  const nb = board.slice();
  nb[m.t] = m.promo ? piece(m.pr || 'Q', m.pc.o, { q: true }) : m.pc;
  nb[m.f] = null;
  if (m.ep !== undefined) nb[m.ep] = null;
  if (m.rook) { nb[m.rook[1]] = nb[m.rook[0]]; nb[m.rook[0]] = null; }
  return nb;
}
function castleMoves(s, p) {
  const out = [];
  if (s.mode !== 'duel') return out;
  const row = p === 0 ? 10 : 3, k = row * 14 + 7, king = s.board[k];
  if (!king || king.t !== 'K' || king.o !== p) return out;
  const foe = o => o !== p;
  if (attacked(s, s.board, k, foe)) return out;
  const sides = [[p === 0 ? 'K' : 'k', 1, 10, [8, 9]], [p === 0 ? 'Q' : 'q', -1, 3, [6, 5, 4]]];
  for (const [flag, dir, rc, empty] of sides) {
    if (!s.castle.includes(flag)) continue;
    const rook = s.board[row * 14 + rc];
    if (!rook || rook.t !== 'R' || rook.o !== p) continue;
    if (empty.some(c => s.board[row * 14 + c])) continue;
    if (attacked(s, s.board, k + dir, foe) || attacked(s, s.board, k + 2 * dir, foe)) continue;
    out.push({ f: k, t: k + 2 * dir, pc: king, cap: null, promo: false, rook: [row * 14 + rc, k + dir] });
  }
  return out;
}
function legalMoves(s, p) {
  if (p === undefined) p = s.turn;
  return pseudo(s, p).filter(m => !inCheck(s, p, applyBoard(s.board, m))).concat(castleMoves(s, p));
}
function nextAlive(alive, from) {
  for (let i = 1; i <= 4; i++) { const o = (from + i) % 4; if (alive[o]) return o; }
  return from;
}
function kingsAttackedBy(s, board, a, alive) {
  const res = [], R = rules(s);
  for (let o = 0; o < 4; o++) {
    if (!alive[o] || !R.enemy(a, o)) continue;
    const k = findKing(board, o);
    if (k >= 0 && attacked(s, board, k, x => x === a)) res.push(o);
  }
  return res;
}
function pieceValue(pc, mode) {
  if (!pc || pc.dead) return 0;
  if (mode === 'ffa' && pc.t === 'Q' && pc.q) return 1;
  return VAL[pc.t];
}
function posKey(s) {
  let k = '';
  for (let r = 3; r <= 10; r++) for (let c = 3; c <= 10; c++) { const pc = s.board[r * 14 + c]; k += pc ? pc.t + pc.o : '.'; }
  return k + s.turn + s.castle + s.ep;
}

/* Juega un movimiento legal. Devuelve {state, events}. */
function play(s, m) {
  const p = s.turn, ev = [], mode = s.mode;
  const board = applyBoard(s.board, m);
  const score = s.score.slice(), alive = s.alive.slice();
  const still = (m.cap || m.pc.t === 'P') ? 0 : s.still + 1;
  const ns = { mode, board, turn: p, alive, score, ply: s.ply + 1, still, over: false, last: { f: m.f, t: m.t, p },
    result: null, passed: null, flagged: false, minutes: s.minutes, clock: s.clock && s.clock.slice(), castle: s.castle, ep: m.dbl ? (m.f + m.t) / 2 : -1, seen: s.seen };
  if (mode === 'duel') {
    const lost = { 143: 'Q', 150: 'K', 147: 'KQ', 45: 'q', 52: 'k', 49: 'kq' };
    for (const i of [m.f, m.t]) for (const ch of lost[i] || '') ns.castle = ns.castle.replace(ch, '');
  }
  if (m.cap) {
    const v = pieceValue(m.cap, mode);
    score[p] += v; ev.push({ type: 'capture', p, victim: m.cap.o, piece: m.cap.t, pts: v });
  }
  if (m.rook) ev.push({ type: 'castle', p });
  if (m.promo) ev.push({ type: 'promo', p, piece: m.pr || 'Q' });
  const ks = kingsAttackedBy(ns, board, p, alive);
  if (mode === 'ffa' && ks.length === 2) { score[p] += 1; ev.push({ type: 'fork', p, n: 2, pts: 1 }); }
  else if (mode === 'ffa' && ks.length >= 3) { score[p] += 5; ev.push({ type: 'fork', p, n: 3, pts: 5 }); }
  else for (const o of ks) ev.push({ type: 'check', p, target: o });
  if (mode === 'ffa') advanceFfa(ns, p, ev); else advanceTeam(ns, p, ev);
  return { state: ns, events: ev };
}

/* 1v1 y 2v2: el primer mate termina la partida; el ahogado son tablas. */
function advanceTeam(ns, mover, ev) {
  const next = nextAlive(ns.alive, mover);
  ns.turn = next;
  const end = (winners, why) => { ns.over = true; ns.result = { winners, why }; ev.push({ type: 'over', why, winners }); };
  if (ns.mode === 'duel' && ns.passed === null) ns.seen = (ns.still === 0 ? [] : ns.seen).concat(posKey(ns));
  if (!legalMoves(ns, next).length) {
    if (inCheck(ns, next)) {
      const R = rules(ns);
      ev.push({ type: 'mate', victim: next, by: mover, pts: 0 });
      ns.alive = ns.alive.map((a, o) => a && o !== next);
      ns.board = ns.board.map(pc => pc && pc.o === next ? null : pc);   // sus piezas desaparecen
      return end(R.players.filter(o => R.enemy(o, next)), 'mate');
    }
    ev.push({ type: 'stalemate', victim: next, pts: 0 });
    return end([], 'stalemate');
  }
  if (ns.mode === 'duel') {
    const rest = ns.board.filter(pc => pc && pc.t !== 'K');
    if (!rest.length || (rest.length === 1 && 'NB'.includes(rest[0].t))) return end([], 'material');
    const key = ns.seen[ns.seen.length - 1];
    if (ns.seen.filter(k => k === key).length >= 3) return end([], 'repetition');
    if (ns.still >= 100) return end([], 'still');
  } else if (ns.still >= NO_PROGRESS_LIMIT) return end([], 'still');
}

function advanceFfa(ns, mover, ev) {
  const count = () => ns.alive.filter(Boolean).length;
  for (let guard = 0; guard < 8; guard++) {
    if (count() <= 1) { ns.over = true; ev.push({ type: 'over', why: 'last' }); return; }
    if (ns.still >= NO_PROGRESS_LIMIT) { ns.over = true; ev.push({ type: 'over', why: 'still' }); return; }
    const next = nextAlive(ns.alive, ns.turn);
    ns.turn = next;
    if (legalMoves(ns, next).length) return;
    if (inCheck(ns, next)) {
      const atk = [];
      for (let i = 1; i <= 3; i++) {
        const o = (next - i + 4) % 4;
        if (ns.alive[o] && kingsAttackedBy(ns, ns.board, o, ns.alive).includes(next)) atk.push(o);
      }
      const by = atk.includes(mover) ? mover : (atk[0] !== undefined ? atk[0] : mover);
      ns.score[by] += 20; ev.push({ type: 'mate', victim: next, by, pts: 20 });
    } else { ns.score[next] += 20; ev.push({ type: 'stalemate', victim: next, pts: 20 }); }
    ns.alive[next] = false;
    ns.board = ns.board.map(pc => pc && pc.o === next ? null : pc);   // sus piezas desaparecen
  }
  ns.over = true;
}

/* Se acabo el tiempo: no se mueve nada y pasa el turno. */
function pass(s) {
  const p = s.turn, ev = [{ type: 'timeout', p }];
  const ns = Object.assign({}, s, { score: s.score.slice(), alive: s.alive.slice(), ply: s.ply + 1,
    still: s.mode === 'ffa' ? s.still + 1 : s.still, last: null, ep: -1, passed: p, clock: s.clock && s.clock.slice() });
  if (s.mode === 'ffa') advanceFfa(ns, p, ev); else advanceTeam(ns, p, ev);
  return { state: ns, events: ev };
}

/* Se agoto el reloj total del jugador en turno: queda fuera. */
function flag(s) {
  const p = s.turn, R = rules(s), ev = [{ type: 'flag', p }];
  const ns = Object.assign({}, s, { score: s.score.slice(), alive: s.alive.map((a, o) => a && o !== p),
    board: s.board.map(pc => pc && pc.o === p ? null : pc), clock: s.clock.slice(),
    ply: s.ply + 1, last: null, ep: -1, passed: p, flagged: true });
  ns.clock[p] = 0;
  if (s.mode === 'ffa') advanceFfa(ns, p, ev);
  else {
    const winners = R.players.filter(o => R.enemy(o, p));
    ns.over = true; ns.result = { winners, why: 'time' }; ev.push({ type: 'over', why: 'time', winners });
  }
  return { state: ns, events: ev };
}

/* ---------- Bots ---------- */
function centrality(i) {
  const r = (i / 14) | 0, c = i % 14;
  return 6.5 - Math.max(Math.abs(r - 6.5), Math.abs(c - 6.5));
}
/* 1v1: busqueda alfa-beta corta. */
const DV = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
function evalDuel(s, p) {
  let v = 0;
  for (let i = 0; i < 196; i++) {
    const pc = s.board[i]; if (!pc) continue;
    let x = DV[pc.t];
    if (pc.t === 'P') x += 6 * RULES.duel.prog(pc.o, (i / 14) | 0) + 5 * centrality(i);
    else if (pc.t === 'N' || pc.t === 'B') x += 9 * centrality(i);
    v += pc.o === p ? x : -x;
  }
  return v;
}
function child(s, m) {
  return { mode: s.mode, board: applyBoard(s.board, m), turn: s.turn === 0 ? 2 : 0, castle: s.castle, ep: m.dbl ? (m.f + m.t) / 2 : -1 };
}
const order = m => (m.cap ? 10 * DV[m.cap.t] - DV[m.pc.t] + 1000 : 0) + (m.promo ? 900 : 0);
function search(s, depth, a, b) {
  const p = s.turn;
  if (depth <= 0) {
    const stand = evalDuel(s, p);
    if (stand >= b || depth < -3) return stand;
    a = Math.max(a, stand);
    for (const m of pseudo(s, p).filter(x => x.cap).sort((x, y) => order(y) - order(x))) {
      const c = child(s, m);
      if (inCheck(c, p)) continue;
      const v = -search(c, depth - 1, -b, -a);
      if (v >= b) return v;
      a = Math.max(a, v);
    }
    return a;
  }
  const moves = legalMoves(s, p);
  if (!moves.length) return inCheck(s, p) ? -100000 - depth : 0;
  for (const m of moves.sort((x, y) => order(y) - order(x))) {
    const v = -search(child(s, m), depth - 1, -b, -a);
    if (v >= b) return v;
    a = Math.max(a, v);
  }
  return a;
}
function chooseBotMove(s, legal) {
  const p = s.turn, R = rules(s);
  const moves = legal || legalMoves(s, p);
  if (!moves.length) return null;
  let best = null, bestScore = -Infinity;
  const early = s.ply < 24;
  if (s.mode === 'duel') {
    for (const m of moves) {
      const c = child(s, m);
      let v = -search(c, 1, -Infinity, Infinity) + Math.random() * 12;
      if (m.rook) v += 45;
      if (early && (m.pc.t === 'K' && !m.rook || m.pc.t === 'Q')) v -= 30;
      if (s.seen.includes(posKey(c))) v -= 40;
      if (v > bestScore) { bestScore = v; best = m; }
    }
    return best;
  }
  const foe = o => R.enemy(p, o), friend = o => !R.enemy(p, o);
  for (const m of moves) {
    const nb = applyBoard(s.board, m);
    let sc = 0;
    if (m.cap) sc += m.cap.dead ? -0.1 : pieceValue(m.cap, s.mode);
    if (m.promo) sc += 7;
    if (m.pc.t !== 'K') {
      const val = VAL[m.pc.t];
      if (attacked(s, nb, m.t, foe)) sc -= (m.promo ? 1 : val) * (attacked(s, nb, m.t, friend) ? 0.3 : 0.95);
      if (attacked(s, s.board, m.f, foe)) sc += val * (attacked(s, s.board, m.f, friend) ? 0.15 : 0.7);
    } else if (early) sc -= 0.4;
    const ks = kingsAttackedBy(s, nb, p, s.alive);
    if (ks.length === 1) sc += 0.35; else if (ks.length === 2) sc += 1.8; else if (ks.length >= 3) sc += 6;
    if (ks.length) {
      const nx = nextAlive(s.alive, p);
      if (ks.includes(nx) && !legalMoves(Object.assign({}, s, { board: nb }), nx).length) sc += 20;
    }
    if (m.pc.t === 'N' || m.pc.t === 'B') sc += 0.12 * (centrality(m.t) - centrality(m.f));
    if (m.pc.t === 'P') sc += 0.06 * (centrality(m.t) - centrality(m.f)) + 0.04;
    if (m.pc.t === 'Q' && early && !m.cap) sc -= 0.35;
    sc += Math.random() * 0.3;
    if (sc > bestScore) { bestScore = sc; best = m; }
  }
  return best;
}

/* ---------- serializacion (red) ---------- */
const serialize = s => Object.assign({}, s, { board: s.board.map(pc => pc ? [pc.t, pc.o, pc.dead ? 1 : 0, pc.q ? 1 : 0] : 0) });
const deserialize = d => Object.assign({}, d, { board: d.board.map(x => x ? { t: x[0], o: x[1], dead: !!x[2], q: !!x[3] } : null) });

const Chess4 = { RULES, TURN_MS, pass, flag, cleanMinutes, initState, legalMoves, play, chooseBotMove, inCheck, findKing, serialize, deserialize };
if (typeof module !== 'undefined') module.exports = Chess4;
