/* Tablero y piezas en 3D (Three.js). */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BOARDS = {
  wood: { name: 'Madera', l: '#e8c891', d: '#8f5a2c', frame: '#4a2a12', tex: 'grain' },
  marble: { name: 'Mármol', l: '#eceee9', d: '#5f7f70', frame: '#cfd5cd', tex: 'vein' },
  stone: { name: 'Piedra', l: '#d9dce2', d: '#7d8594', frame: '#4c525f', tex: 'speck' },
  ocean: { name: 'Océano', l: '#bfe6f5', d: '#2e7ea8', frame: '#14486b', tex: 'vein' },
  galaxy: { name: 'Galaxia', l: '#48558f', d: '#1a1f45', frame: '#0b0d22', tex: 'stars' },
  volcano: { name: 'Volcán', l: '#6a564b', d: '#2b201c', frame: '#130d0b', tex: 'speck' }
};
export const FINISHES = {
  gloss: { name: 'Clásico', opts: { roughness: .32, metalness: .05, clearcoat: .6, clearcoatRoughness: .25 } },
  metal: { name: 'Metal', opts: { roughness: .26, metalness: .9 } },
  glass: { name: 'Cristal', opts: { roughness: .06, metalness: .05, transparent: true, opacity: .74, clearcoat: 1 } }
};

/* ---------- texturas generadas ---------- */
function seeded(n) { let x = n * 9301 + 49297; return () => (x = (x * 9301 + 49297) % 233280) / 233280; }
function squareTexture(color, kind, seed) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), rnd = seeded(seed);
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  if (kind === 'grain') {
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = 'rgba(' + (rnd() < .5 ? '60,30,8' : '255,225,180') + ',' + (.06 + rnd() * .14) + ')'; g.lineWidth = .6 + rnd() * 2.4;
      const y = rnd() * 128; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(40, y + rnd() * 10 - 5, 90, y + rnd() * 10 - 5, 128, y + rnd() * 8 - 4); g.stroke();
    }
  } else if (kind === 'vein') {
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = 'rgba(255,255,255,' + (.08 + rnd() * .2) + ')'; g.lineWidth = .4 + rnd() * 1.8;
      g.beginPath(); let x = rnd() * 128, y = 0; g.moveTo(x, y); while (y < 128) { x += rnd() * 30 - 15; y += 8 + rnd() * 16; g.lineTo(x, y); } g.stroke();
    }
  } else {
    const stars = kind === 'stars';
    for (let i = 0; i < (stars ? 22 : 500); i++) {
      g.fillStyle = 'rgba(' + (stars || rnd() < .5 ? '255,255,255' : '0,0,0') + ',' + (stars ? .25 + rnd() * .6 : .05 + rnd() * .12) + ')';
      const r = stars ? rnd() * 1.3 : rnd() * 1.8; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, r, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ---------- geometria de piezas (altura en unidades de casilla) ---------- */
const lathe = pts => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 40);
const at = (geo, x, y, z) => geo.translate(x, y, z);
const BASE = [[0, 0], [.36, 0], [.38, .03], [.37, .08], [.31, .11], [.30, .15], [.25, .18]];
function merge(list) {
  const flat = list.map(g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; });
  return mergeGeometries(flat);
}
function knight() {
  const sh = new THREE.Shape();
  /* silueta de cabeza de caballo (mira a -x), en coordenadas 0..100 con y hacia abajo */
  const P = (x, y) => [(x - 50) / 100, (80 - y) / 100];
  sh.moveTo(...P(30, 80)); sh.bezierCurveTo(...P(29, 68), ...P(33, 60), ...P(42, 52));
  sh.bezierCurveTo(...P(36, 51), ...P(29, 54), ...P(22, 49)); sh.quadraticCurveTo(...P(17, 43), ...P(23, 37));
  sh.lineTo(...P(36, 24)); sh.lineTo(...P(38, 9)); sh.lineTo(...P(48, 19));
  sh.bezierCurveTo(...P(66, 19), ...P(77, 36), ...P(75, 56)); sh.bezierCurveTo(...P(75, 66), ...P(72, 73), ...P(72, 80));
  sh.closePath();
  const head = new THREE.ExtrudeGeometry(sh, { depth: .15, bevelEnabled: true, bevelThickness: .055, bevelSize: .03, bevelSegments: 4, curveSegments: 16 });
  head.translate(0, 0, -.075); head.scale(1.08, 1.08, 1.08); head.translate(0, .17, 0);
  const eyes = [-1, 1].map(s => at(new THREE.SphereGeometry(.032, 10, 8), -.13, .63, s * .128));
  return merge([lathe(BASE.concat([[.27, .2], [0, .2]])), head, ...eyes]);
}
function buildGeometries() {
  const g = {};
  g.P = merge([lathe(BASE.concat([[.17, .24], [.11, .42], [.10, .50], [.19, .53], [.19, .56], [.09, .58], [0, .58]])),
    at(new THREE.SphereGeometry(.16, 28, 20), 0, .70, 0)]);
  const rook = [lathe(BASE.concat([[.21, .24], [.18, .55], [.19, .62], [.27, .65], [.27, .78], [.17, .78], [.17, .72], [0, .72]]))];
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.CylinderGeometry(.27, .27, .11, 6, 1, true, i * Math.PI / 3, Math.PI / 5);
    const inner = new THREE.CylinderGeometry(.17, .17, .11, 6, 1, true, i * Math.PI / 3, Math.PI / 5);
    inner.scale(-1, 1, 1); inner.rotateY(2 * (i * Math.PI / 3) + Math.PI / 5);
    const top = new THREE.RingGeometry(.17, .27, 6, 1, i * Math.PI / 3 - Math.PI / 2, Math.PI / 5); top.rotateX(-Math.PI / 2);
    rook.push(at(seg, 0, .835, 0), at(inner, 0, .835, 0), at(top, 0, .89, 0));
  }
  g.R = merge(rook);
  g.B = merge([lathe(BASE.concat([[.17, .25], [.10, .52], [.20, .57], [.20, .60], [.10, .63], [.15, .72], [.165, .80], [.13, .89], [.07, .96], [0, .99]])),
    at(new THREE.SphereGeometry(.055, 16, 12), 0, 1.02, 0)]);
  const queen = [lathe(BASE.concat([[.19, .26], [.11, .66], [.22, .72], [.22, .75], [.13, .78], [.17, .88], [.24, 1.04], [.17, 1.02], [.10, 1.08], [0, 1.10]])),
    at(new THREE.SphereGeometry(.065, 16, 12), 0, 1.15, 0)];
  for (let i = 0; i < 8; i++) queen.push(at(new THREE.SphereGeometry(.042, 12, 10), Math.cos(i * Math.PI / 4) * .23, 1.07, Math.sin(i * Math.PI / 4) * .23));
  g.Q = merge(queen);
  g.K = merge([lathe(BASE.concat([[.20, .26], [.12, .70], [.23, .76], [.23, .79], [.14, .82], [.19, .92], [.22, 1.06], [.12, 1.10], [.08, 1.14], [0, 1.14]])),
    at(new THREE.BoxGeometry(.07, .25, .07), 0, 1.25, 0), at(new THREE.BoxGeometry(.19, .07, .07), 0, 1.28, 0)]);
  g.N = knight();
  return g;
}

export function createScene(host, onSquare) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .55;
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 200);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(6, 16, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 45 }); sun.shadow.bias = -.0005;
  scene.add(sun, new THREE.HemisphereLight(0xdfe8ff, 0x3a2f28, .45));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false; controls.enableDamping = true; controls.minPolarAngle = .02; controls.maxPolarAngle = 1.38;

  const geos = buildGeometries(), mats = {};
  const boardGroup = new THREE.Group(), pieceGroup = new THREE.Group(), markGroup = new THREE.Group();
  scene.add(boardGroup, pieceGroup, markGroup);
  let mode = null, theme = 'wood', finish = 'gloss', squares = [], sig = '';
  const pieces = new Map();   // indice -> Group
  const anims = [];
  const dying = [];
  let checkMarks = [], lastState = null, lastOpts = null;

  const pos = i => new THREE.Vector3((i % 14) - 6.5, 0, ((i / 14) | 0) - 6.5);
  const inBoard = (r, c) => mode === 'duel' ? r >= 3 && r <= 10 && c >= 3 && c <= 10
    : r >= 0 && r < 14 && c >= 0 && c < 14 && !((r < 3 || r > 10) && (c < 3 || c > 10));
  let colors = ['#c93a34', '#2d6fd6', '#eaae00', '#2f9e57'];

  function material(o, dead) {
    const key = finish + colors[o] + (dead ? 'd' : '');
    if (!mats[key]) mats[key] = new THREE.MeshPhysicalMaterial(Object.assign({ color: dead ? '#777d89' : colors[o] },
      FINISHES[finish].opts, dead ? { transparent: true, opacity: .6, metalness: 0, roughness: .8 } : {}));
    return mats[key];
  }

  function label(text, x, z) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'); g.font = '700 38px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = theme === 'marble' ? '#2c332e' : '#f3ead9'; g.fillText(text, 32, 34);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.42, .42), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .012, z); return m;
  }

  function buildBoard() {
    boardGroup.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    boardGroup.clear(); squares = [];
    const th = BOARDS[theme];
    const tex = [0, 1, 2, 3].map(k => squareTexture(k < 2 ? th.l : th.d, th.tex, k + 3));
    const sqMats = tex.map(map => new THREE.MeshStandardMaterial({ map, roughness: .45, metalness: .05 }));
    const sqGeo = new THREE.BoxGeometry(1, .2, 1);
    for (let i = 0; i < 196; i++) {
      const r = (i / 14) | 0, c = i % 14;
      if (!inBoard(r, c)) continue;
      const m = new THREE.Mesh(sqGeo, sqMats[((r + c) % 2) * 2 + ((r * 3 + c) % 2)].clone());
      m.position.copy(pos(i)); m.position.y = -.1; m.receiveShadow = true; m.userData.sq = i;
      boardGroup.add(m); squares.push(m);
    }
    const frameMat = new THREE.MeshStandardMaterial({ color: th.frame, roughness: .5, metalness: .15 });
    const slabs = mode === 'duel' ? [[8.9, 8.9]] : [[8.7, 14.7], [14.7, 8.7]];
    slabs.forEach(([w, d], k) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, .5, d, 3, .12), frameMat.clone());
      m.position.y = -.37 - k * .002; m.receiveShadow = true; m.castShadow = true; boardGroup.add(m);
    });
    if (mode === 'duel') {
      /* coordenadas en el marco */
      for (let k = 0; k < 8; k++) {
        const v = k - 3.5;
        for (const [t, x, z] of [['abcdefgh'[k], v, 4.22], ['abcdefgh'[k], v, -4.22], [String(8 - k), -4.22, v], [String(8 - k), 4.22, v]]) {
          const l = label(t, x, z); l.position.y = -.11; boardGroup.add(l);
        }
      }
    } else {
      /* franja de color de cada ejercito */
      [[0, 7.2, 8, .14], [-7.2, 0, .14, 8], [0, -7.2, 8, .14], [7.2, 0, .14, 8]].forEach(([x, z, w, d], p) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, .06, d), new THREE.MeshStandardMaterial({ color: colors[p], emissive: colors[p], emissiveIntensity: .25 }));
        m.position.set(x, -.11, z); boardGroup.add(m);
      });
    }
  }

  /* ---------- camara ---------- */
  let azim = 0, polar = .72, tween = null;
  const radius = () => mode === 'duel' ? 9.6 : 15.2;
  function dist() {
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    return radius() * .62 / Math.tan(half) / Math.min(1, camera.aspect * .95);
  }
  function place(a, p, d) {
    camera.position.set(Math.sin(p) * Math.sin(a) * d, Math.cos(p) * d, Math.sin(p) * Math.cos(a) * d);
    controls.target.set(0, 0, 0); camera.lookAt(0, 0, 0);
  }
  function setView(a, p, instant) {
    azim = a; polar = p;
    const cur = new THREE.Spherical().setFromVector3(camera.position);
    let da = a - cur.theta; da = Math.atan2(Math.sin(da), Math.cos(da));
    if (instant) { tween = null; place(a, p, dist()); return; }
    tween = { t0: performance.now(), a: cur.theta, da, p: cur.phi, dp: p - cur.phi, r: cur.radius, dr: dist() - cur.radius };
  }
  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    controls.minDistance = dist() * .45; controls.maxDistance = dist() * 1.6;
    if (mode) place(azim, polar, dist());
  }
  new ResizeObserver(resize).observe(host);

  /* ---------- piezas ---------- */
  function makePiece(pc, i) {
    const m = new THREE.Mesh(geos[pc.t], material(pc.o, pc.dead));
    m.castShadow = !pc.dead; m.receiveShadow = true;
    const g = new THREE.Group(); g.add(m);
    if (pc.t === 'N') m.rotation.y = [-Math.PI / 2, Math.PI, Math.PI / 2, 0][pc.o] + .7; // mira al frente, algo girado para que se vea el perfil
    const s = mode === 'duel' ? .98 : .92; g.scale.setScalar(s);
    g.position.copy(pos(i)); g.userData = { sq: i, key: keyOf(pc) };
    pieceGroup.add(g); return g;
  }
  const keyOf = pc => pc.t + pc.o + (pc.dead ? 'd' : '') + finish + colors[pc.o];

  function animate(obj, from, to, height, ms) {
    obj.position.copy(from);
    anims.push({ obj, from, to, height, ms, t0: performance.now() });
  }

  function syncPieces(state, move) {
    anims.length = 0;
    for (const d of dying) pieceGroup.remove(d.obj);
    dying.length = 0;
    const moved = new Map();   // destino -> origen
    if (move) {
      moved.set(move.t, move.f);
      if (move.rook) moved.set(move.rook[1], move.rook[0]);
    }
    const old = new Map(pieces); pieces.clear();
    for (const [dst, src] of moved) {
      const g = old.get(src); if (!g) continue;
      old.delete(src);
      const victim = old.get(dst) || (move.ep !== undefined && dst === move.t ? old.get(move.ep) : null);
      if (victim) { old.delete(victim.userData.sq); dying.push({ obj: victim, t0: performance.now() }); }
      const pc = state.board[dst];
      let obj = g;
      if (!pc || keyOf(pc) !== g.userData.key) { pieceGroup.remove(g); if (!pc) continue; obj = makePiece(pc, src); }
      obj.userData.sq = dst; pieces.set(dst, obj);
      animate(obj, pos(src), pos(dst), pc.t === 'N' ? 1.5 : .45, 420);
    }
    for (let i = 0; i < 196; i++) {
      const pc = state.board[i];
      if (!pc || pieces.has(i)) continue;
      const g = old.get(i);
      if (g && g.userData.key === keyOf(pc)) { old.delete(i); g.position.copy(pos(i)); pieces.set(i, g); }
      else pieces.set(i, makePiece(pc, i));
    }
    for (const g of old.values()) pieceGroup.remove(g);
  }

  /* ---------- marcas ---------- */
  function mark(geo, color, opacity, i, y) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(pos(i)); m.position.y = y; markGroup.add(m); return m;
  }
  const gPlane = new THREE.PlaneGeometry(.96, .96), gDot = new THREE.CircleGeometry(.17, 28),
    gRing = new THREE.RingGeometry(.39, .49, 40), gSel = new THREE.RingGeometry(.40, .48, 40);

  function update(state, opts) {
    lastState = state; lastOpts = opts;
    colors = opts.colors;
    const ns = state.mode + theme;
    if (ns !== sig) {
      const changed = state.mode !== mode;
      mode = state.mode; sig = ns; buildBoard();
      pieceGroup.clear(); pieces.clear();
      if (changed) resize();
    }
    syncPieces(state, opts.move);
    markGroup.traverse(o => { if (o.isMesh) o.material.dispose(); }); markGroup.clear(); checkMarks = [];
    if (state.last) for (const i of [state.last.f, state.last.t]) mark(gPlane, colors[state.last.p], .42, i, .004);
    for (const i of opts.checks) checkMarks.push(mark(gPlane, '#ff1f78', .75, i, .008));
    if (opts.sel >= 0) mark(gSel, '#ffffff', 1, opts.sel, .016);
    for (const [i, m] of opts.targets) {
      if (m.cap) mark(gRing, '#ff3b30', .95, i, .018);
      else { mark(gDot, '#10141c', .6, i, .02); mark(new THREE.RingGeometry(.17, .22, 28), '#ffffff', .85, i, .022); }
    }
    for (const [i, g] of pieces) g.position.y = i === opts.sel ? .18 : (anims.some(a => a.obj === g) ? g.position.y : 0);
  }

  /* ---------- entrada ---------- */
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  let down = null;
  function pick(e) {
    const b = renderer.domElement.getBoundingClientRect();
    v2.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    ray.setFromCamera(v2, camera);
    const hit = ray.intersectObjects([...pieceGroup.children, ...squares], true)[0];
    if (!hit) return -1;
    let o = hit.object; while (o && o.userData.sq === undefined) o = o.parent;
    return o ? o.userData.sq : -1;
  }
  renderer.domElement.addEventListener('pointerdown', e => { down = e.isPrimary ? [e.clientX, e.clientY] : null; tween = null; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (down && e.isPrimary && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) { const i = pick(e); if (i >= 0) onSquare(i); }
    down = null;
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || down) return;
    renderer.domElement.style.cursor = pick(e) >= 0 ? 'pointer' : 'grab';
  });

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (tween) {
      let k = still ? 1 : Math.min(1, (now - tween.t0) / 700); const e = 1 - Math.pow(1 - k, 3);
      place(tween.a + tween.da * e, tween.p + tween.dp * e, tween.r + tween.dr * e);
      if (k === 1) tween = null;
    }
    controls.update();
    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i], k = still ? 1 : Math.min(1, (now - a.t0) / a.ms), e = k * k * (3 - 2 * k);
      a.obj.position.lerpVectors(a.from, a.to, e); a.obj.position.y = Math.sin(Math.PI * k) * a.height;
      if (k === 1) anims.splice(i, 1);
    }
    for (let i = dying.length - 1; i >= 0; i--) {
      const d = dying[i], k = still ? 1 : Math.max(0, Math.min(1, (now - d.t0 - 260) / 320));
      d.obj.scale.setScalar(.95 * (1 - k)); d.obj.position.y = k * 1.2; d.obj.rotation.z = k * 1.4;
      if (k === 1) { pieceGroup.remove(d.obj); dying.splice(i, 1); }
    }
    if (!still) for (const m of checkMarks) m.material.opacity = .5 + .35 * Math.sin(now / 180);
    renderer.render(scene, camera);
  });

  return {
    update,
    setView,
    home: instant => setView(azim, .72, instant),
    top: () => setView(azim, .02),
    look(t, f) {
      theme = BOARDS[t] ? t : 'wood'; finish = FINISHES[f] ? f : 'gloss';
      if (lastState) update(lastState, Object.assign({}, lastOpts, { move: null }));
    },
    /* posicion en pantalla de una casilla (pruebas) */
    screenOf(i) {
      const b = renderer.domElement.getBoundingClientRect(), p = pos(i); p.y = .03; p.project(camera);
      return [b.left + (p.x + 1) / 2 * b.width, b.top + (1 - p.y) / 2 * b.height];
    }
  };
}
