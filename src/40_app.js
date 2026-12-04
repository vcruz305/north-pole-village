
/* ═══════════════════════════ app: tour, controls, interactions, loop ═══════════════════════════ */
const $ = (id) => document.getElementById(id);
const state = { mode: 'tour', snowLevel: 0, lampsLit: 0, snowball: false, packing: false, packT: 0, thrown: 0, lowPower: false, frames: 0 };
const player = { x: 0, z: 46, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0, bobAmt: 0 };
const keys = Object.create(null);
const mouse = { x: 0, y: 0, seen: false, down: false, drag: 0 };
const touch = { mx: 0, my: 0, last: 0 };
const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches;
const locked = () => document.pointerLockElement === canvas;

/* ───────── guided tour ───────── */
const TOUR_PTS = [[0, 46], [0, 30], [-8, 17], [-11.5, 5], [-8, -9], [-2, -16.5], [0, -19.5]];
const TOUR_LOOK = [[0, 10, -6], [0, 7.5, -6], [-23, 0.4, 6], [-3, 6, -7.5], [9, 2.6, -23], [0, 3.4, -27], [0, 2.7, -27]];
const TOUR_CAPS = [
  ['Welcome to the North Pole', 'Follow the lanterns through the snow'],
  ['The Great Tree', 'Its lights are twinkling just for you'],
  ['The Frozen Pond', 'Where the elves come to skate'],
  ['Candy-cane Lamps', 'Light the dark ones as you wander'],
  ['The Reindeer Paddock', 'The team is resting before the long flight'],
  ['Santa’s Workshop', 'The doors are opening…'],
];
const tourPos = new THREE.CatmullRomCurve3(TOUR_PTS.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal');
const tourLook = new THREE.CatmullRomCurve3(TOUR_LOOK.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
const tour = { t: 0, dur: 44, u: 0, cap: -1, keys: [] };
{
  const n = TOUR_PTS.length, N = 400;
  for (let i = 0; i < n; i++) {
    let best = 0, bd = 1e9;
    for (let k = 0; k <= N; k++) {
      const u = k / N, p = tourPos.getPointAt(u), d = (p.x - TOUR_PTS[i][0]) ** 2 + (p.z - TOUR_PTS[i][1]) ** 2;
      if (d < bd) { bd = d; best = u; }
    }
    tour.keys.push(best);
  }
  tour.keys[0] = 0; tour.keys[n - 1] = 1;
}
let capTimer = 0;
function showCaption(title, sub, hold = 0) {
  $('capTitle').textContent = title; $('capSub').textContent = sub;
  $('caption').classList.add('show'); capTimer = hold;
}
function hideCaption() { $('caption').classList.remove('show'); }

function updateTour(dt) {
  tour.t += dt;
  const x = clamp(tour.t / tour.dur, 0, 1), u = lerp(x, x * x * (3 - 2 * x), 0.55), n = TOUR_PTS.length;
  tour.u = u;
  const p = tourPos.getPointAt(u);
  let i = 0;
  while (i < n - 2 && u > tour.keys[i + 1]) i++;
  const s = clamp((u - tour.keys[i]) / Math.max(tour.keys[i + 1] - tour.keys[i], 1e-5), 0, 1);
  const l = tourLook.getPoint((i + s) / (n - 1));
  const bob = Math.sin(tour.t * 5.2) * 0.028 * (1 - smoothstep(0.9, 1, x));
  camera.position.set(p.x, terrainH(p.x, p.z) + CFG.eye + bob, p.z);
  camera.lookAt(l);
  const ci = Math.min(TOUR_CAPS.length - 1, i + (s > 0.35 ? 1 : 0));
  if (ci !== tour.cap) { tour.cap = ci; showCaption(TOUR_CAPS[ci][0], TOUR_CAPS[ci][1]); }
  $('bar').style.width = (x * 100).toFixed(1) + '%';
  if (x >= 1) {
    setMode('walk');
    if (isTouch) showCaption('Your turn', 'Left thumb to walk · right thumb to look · tap things to interact', 6);
    else showCaption('Your turn', 'WASD to walk · mouse to look · click things to interact', 6);
  }
}

function setMode(mode) {
  if (mode === 'tour') {
    tour.t = 0; tour.cap = -1;
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (state.mode === 'tour') {
    camera.rotation.order = 'YXZ';
    player.x = camera.position.x; player.z = camera.position.z;
    player.yaw = camera.rotation.y; player.pitch = clamp(camera.rotation.x, -1.45, 1.45);
    player.vx = player.vz = 0;
    hideCaption();
  }
  state.mode = mode;
  $('btnTour').classList.toggle('on', mode === 'tour'); $('btnWalk').classList.toggle('on', mode === 'walk');
  $('btnTour').setAttribute('aria-pressed', String(mode === 'tour')); $('btnWalk').setAttribute('aria-pressed', String(mode === 'walk'));
  $('bar').style.opacity = mode === 'tour' ? 1 : 0;
  $('hint').style.opacity = mode === 'tour' ? 0 : 0.88;
  $('crosshair').classList.toggle('show', mode === 'walk' && locked());
}

/* ───────── free walk ───────── */
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
function updateWalk(dt) {
  const f = clamp((keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + touch.my, -1, 1);
  const s = clamp((keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + touch.mx, -1, 1);
  const sp = keys.ShiftLeft || keys.ShiftRight ? CFG.run : CFG.walk;
  let dx = -Math.sin(player.yaw) * f + Math.cos(player.yaw) * s, dz = -Math.cos(player.yaw) * f - Math.sin(player.yaw) * s;
  const l = Math.hypot(dx, dz);
  if (l > 1) { dx /= l; dz /= l; }
  const acc = inPond(player.x, player.z) ? 1.3 : 10;          // you slide on the ice
  player.vx = damp(player.vx, dx * sp, acc, dt); player.vz = damp(player.vz, dz * sp, acc, dt);
  player.x += player.vx * dt; player.z += player.vz * dt;
  resolve(player, 0.4);
  const r = Math.hypot(player.x, player.z);
  if (r > CFG.radius) { player.x *= CFG.radius / r; player.z *= CFG.radius / r; }
  const speed = Math.hypot(player.vx, player.vz);
  player.bobAmt = damp(player.bobAmt, clamp(speed / CFG.walk, 0, 1), 8, dt);
  player.bob += dt * speed * 1.75;
  camera.position.set(player.x, terrainH(player.x, player.z) + CFG.eye + Math.sin(player.bob * 2) * 0.04 * player.bobAmt, player.z);
  camera.rotation.set(player.pitch, player.yaw, Math.sin(player.bob) * 0.006 * player.bobAmt);
}

/* ───────── aiming + interaction ───────── */
const _aim = new THREE.Vector3();
function aimDir() {
  if (locked() || !mouse.seen) return camera.getWorldDirection(_aim);
  return _aim.set(mouse.x, mouse.y, 0.5).unproject(camera).sub(camera.position).normalize();
}
function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - cc;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : (cc < 0 ? 0 : -1);
}
const _sp = { x: 0, y: 0, z: 0 };
function pickInteract(o, d) {
  let best = null, bt = 1e9;
  for (const it of interactables) {
    let t = -1;
    if (it.seg) {
      for (let k = 0; k < 4 && t < 0; k++) { _sp.x = it.seg.x; _sp.z = it.seg.z; _sp.y = lerp(it.seg.y0, it.seg.y1, k / 3); t = raySphere(o, d, _sp, it.seg.r); }
    } else t = raySphere(o, d, it.pos, it.r);
    if (t >= 0 && t < it.range && t < bt) { best = it; bt = t; }
  }
  return best;
}
function nearInteract() {
  let best = null, bd = 1e9;
  for (const it of interactables) {
    if (!it.near || !it.pos) continue;
    const d = Math.hypot(camera.position.x - it.pos.x, camera.position.z - it.pos.z);
    if (d < it.near && d < bd) { bd = d; best = it; }
  }
  return best;
}
let hover = null;
function interact() { if (state.mode !== 'walk') return; const it = hover || nearInteract(); if (it) it.act(); }
function updatePrompt() {
  const el = $('prompt');
  let txt = '', near = false;
  if (hover) txt = hover.prompt();
  else {
    const n = nearInteract();
    if (n) { txt = n.prompt(); near = true; }
    else if (state.snowball) txt = 'Click / F — throw the snowball';
    else if (state.packing) txt = 'Packing a snowball…';
    else if (!locked() && !isTouch) { txt = 'Click to capture the mouse'; near = true; }
  }
  if (isTouch) txt = txt.replace('Click / E', 'Tap').replace('Click / F', 'Tap');
  if (txt) { if (el.textContent !== txt) el.textContent = txt; el.classList.add('show'); el.classList.toggle('near', near); }
  else el.classList.remove('show');
  $('crosshair').classList.toggle('hot', !!hover);
}

function toggleLamp(L, fx) {
  L.lit = !L.lit;
  if (fx) {
    if (L.lit) burst(new THREE.Vector3(L.x, 3.6, L.z), 22, { spark: true, speed: 2.4, life: 1.2, size: 0.28, up: 1.0 });
    else burst(new THREE.Vector3(L.x, 3.6, L.z), 8, { speed: 1.2, life: 0.8, size: 0.3, up: 0.2 });
    updateQuest();
  }
}
function updateLamps(dt, t) {
  for (const L of lamps) {
    L.k = damp(L.k, L.lit ? 1 : 0, 5, dt);
    const fl = 1 + 0.035 * Math.sin(t * 9 + L.seed) + 0.025 * Math.sin(t * 23 + L.seed * 2);
    L.light.intensity = L.base * L.k * fl;
    L.glassMat.color.setRGB(lerp(0.03, 2.6, L.k), lerp(0.025, 1.7, L.k), lerp(0.02, 0.75, L.k));
    L.halo.material.opacity = L.halo.userData.base * L.k * fl;
    L.coneMat.userData.uOpacity.value = 0.34 * L.k;
  }
}
function updateQuest() {
  const lit = lamps.filter((l) => l.lit).length, pips = $('pips').children;
  $('questText').textContent = `Lamps lit ${lit} / ${lamps.length}`;
  lamps.forEach((l, i) => { if (pips[i]) pips[i].classList.toggle('on', l.lit); });
  if (lit === lamps.length && state.lampsLit < lamps.length && state.lampsLit > 0) {
    showCaption('Every lamp is aglow', 'The village is ready for Christmas Eve', 5);
    burst(new THREE.Vector3(LAYOUT.tree.x, LAYOUT.tree.h + 0.75, LAYOUT.tree.z), 60, { spark: true, speed: 5, life: 2.2, size: 0.4, up: 2 });
  }
  state.lampsLit = lit;
}

function toggleDoor() { doors.target = doors.target > 0.5 ? 0 : 1; doors.manual = true; }
function updateDoors(dt) {
  const d = Math.hypot(camera.position.x - WS.cx, camera.position.z - WS.zf);
  if (!doors.manual) doors.target = d < 9.5 ? 1 : 0;
  if (d > 12.5) doors.manual = false;
  const prev = doors.k;
  doors.k = damp(doors.k, doors.target, 2.4, dt);
  if (Math.abs(doors.k - doors.target) < 0.002) doors.k = doors.target;
  if (doors.k !== prev) { const a = doors.k * 1.72; doors.L.rotation.y = a; doors.R.rotation.y = -a; }
}

/* ───────── snowballs ───────── */
const ballGeo = sph(0.11, 12, 9);
const handBall = new THREE.Mesh(ballGeo, new THREE.MeshLambertNodeMaterial({ color: 0xffffff, emissive: 0x55688f }));
handBall.visible = false; camera.add(handBall);
const flying = [], ballPool = [];
function packSnowball() {
  if (state.snowball || state.packing) return;
  state.packing = true; state.packT = 0;
  handBall.visible = true; handBall.scale.setScalar(0.01);
  camera.updateMatrixWorld();
  burst(camera.localToWorld(new THREE.Vector3(0.34, -0.3, -0.6)), 6, { speed: 0.6, life: 0.5, size: 0.2, up: 0.3 });
}
function throwSnowball() {
  if (!state.snowball) return;
  state.snowball = false; handBall.visible = false;
  const m = ballPool.pop() || new THREE.Mesh(ballGeo, MAT.snow);
  m.castShadow = true;
  const dir = camera.getWorldDirection(new THREE.Vector3());
  m.position.copy(camera.position).addScaledVector(dir, 0.6);
  m.position.y -= 0.15;
  scene.add(m);
  flying.push({ m, v: new THREE.Vector3(dir.x * 15, dir.y * 15 + 3.2, dir.z * 15), life: 6 });
  state.thrown++;
}
function updateSnowballs(dt) {
  if (state.packing) {
    state.packT += dt;
    const k = clamp(state.packT / 0.45, 0, 1);
    handBall.scale.setScalar(Math.max(0.01, k * k * (3 - 2 * k)));
    handBall.position.set(0.38, -0.34 + Math.sin(state.packT * 20) * 0.012 * (1 - k), -0.74);
    if (k >= 1) { state.packing = false; state.snowball = true; }
  } else if (state.snowball) {
    handBall.position.set(0.38, -0.34 + Math.sin(U.uTime.value * 2.2) * 0.01 - Math.abs(Math.sin(player.bob)) * 0.02 * player.bobAmt, -0.74);
  }
  for (let i = flying.length - 1; i >= 0; i--) {
    const b = flying[i], p = b.m.position;
    b.v.y -= 9.8 * dt; p.addScaledVector(b.v, dt); b.life -= dt;
    let hit = b.life <= 0 || p.y < terrainH(p.x, p.z) + 0.1;
    if (!hit) for (const L of lamps) {
      const dx = p.x - L.x, dz = p.z - L.z;
      if (dx * dx + dz * dz < 0.3 && p.y < 4.2) { toggleLamp(L, true); hit = true; break; }
    }
    const sm = creatures.snowman;
    if (!hit && sm && Math.hypot(p.x - sm.position.x, p.z - sm.position.z) < 0.75 && p.y < 2.3) { sm.userData.hop = 1; hit = true; }
    if (!hit) for (const c of colliders) {
      if (p.y > c.h || (c.door && doors.k > 0.55)) continue;
      if (c.ref) { c.x = c.ref.x; c.z = c.ref.z; }
      const dx = p.x - c.x, dz = p.z - c.z;
      if (c.t === 0 ? dx * dx + dz * dz < c.r * c.r : Math.abs(dx * c.c - dz * c.s) < c.hw && Math.abs(dx * c.s + dz * c.c) < c.hd) { hit = true; break; }
    }
    if (hit) {
      burst(p, 14, { speed: 1.8, life: 0.7, size: 0.34, up: 1.4 });
      scene.remove(b.m); ballPool.push(b.m); flying.splice(i, 1);
    }
  }
}

/* ───────── snow intensity ───────── */
const SNOW_LEVELS = [
  { name: 'Steady', density: 0.65, fall: 1.9, wx: 0.7, wz: 0.35, fog: 0.0105, size: 0.1 },
  { name: 'Heavy', density: 0.85, fall: 2.8, wx: 1.9, wz: 0.9, fog: 0.014, size: 0.115 },
  { name: 'Blizzard', density: 1.0, fall: 3.9, wx: 4.6, wz: 2.2, fog: 0.02, size: 0.13 },
];
const snowCur = { ...SNOW_LEVELS[0] };
function setSnow(level) {
  state.snowLevel = level;
  $('snowPill').textContent = SNOW_LEVELS[level].name;
  $('snowLabel').textContent = level === 2 ? 'Calm the Storm' : 'Make it Snow Harder';
}
const _fw = new THREE.Vector3();
function updateSnow(dt, t) {
  const T = SNOW_LEVELS[state.snowLevel], a = 1 - Math.exp(-1.5 * dt);
  for (const k of ['density', 'fall', 'wx', 'wz', 'fog', 'size']) snowCur[k] += (T[k] - snowCur[k]) * a;
  const gust = 1 + 0.45 * Math.sin(t * 0.7) + 0.3 * Math.sin(t * 1.9 + 1.3);
  const o = snowU.uOffset.value;
  o.x += snowCur.wx * gust * dt; o.z += snowCur.wz * gust * dt; o.y -= snowCur.fall * dt;
  if (o.y < -1e5) o.y += 1e5;
  if (o.x > 1e5) o.x -= 1e5;
  if (o.z > 1e5) o.z -= 1e5;
  snowU.uDensity.value = snowCur.density; snowU.uSize.value = snowCur.size;
  scene.fog.density = snowCur.fog; U.uFogD.value = snowCur.fog; U.uFogK.value = snowCur.fog * 0.2;
  U.uWind.value.set(snowCur.wx * gust, snowCur.wz * gust);
  camera.getWorldDirection(_fw);
  const fl = Math.hypot(_fw.x, _fw.z) || 1;
  snowU.uCenter.value.set(camera.position.x + (_fw.x / fl) * 26, camera.position.y + 12, camera.position.z + (_fw.z / fl) * 26);
}

/* ───────── input ───────── */
function lockPointer() {
  if (isTouch) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not available */ }
}
document.addEventListener('pointerlockchange', () => {
  $('crosshair').classList.toggle('show', locked() && state.mode === 'walk');
});
document.addEventListener('mousemove', (e) => {
  if (locked()) {
    player.yaw -= e.movementX * 0.0022;
    player.pitch = clamp(player.pitch - e.movementY * 0.0022, -1.45, 1.45);
  } else {
    mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; mouse.seen = true;
    if (mouse.down && state.mode === 'walk') {
      player.yaw -= e.movementX * 0.004;
      player.pitch = clamp(player.pitch - e.movementY * 0.004, -1.45, 1.45);
      mouse.drag += Math.abs(e.movementX) + Math.abs(e.movementY);
    }
  }
});
canvas.addEventListener('mousedown', () => { mouse.down = true; mouse.drag = 0; });
addEventListener('mouseup', () => { mouse.down = false; });
canvas.addEventListener('click', (e) => {
  if (performance.now() - touch.last < 600) return;
  if (state.mode === 'tour') { setMode('walk'); lockPointer(); return; }
  if (!locked()) {
    if (mouse.drag > 8) return;
    mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; mouse.seen = true;
    const it = pickInteract(camera.position, aimDir());
    if (it) { it.act(); return; }
    lockPointer();
    return;
  }
  if (state.snowball) { throwSnowball(); return; }
  const it = pickInteract(camera.position, aimDir());
  if (it) it.act(); else packSnowball();
});
addEventListener('keydown', (e) => {
  if (MOVE_KEYS.has(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (state.mode === 'tour' && (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' || e.code === 'Enter')) { setMode('walk'); return; }
  if (e.code === 'KeyE') interact();
  else if (e.code === 'KeyF') { if (state.snowball) throwSnowball(); else packSnowball(); }
  else if (e.code === 'KeyT') setMode(state.mode === 'tour' ? 'walk' : 'tour');
  else if (e.code === 'KeyN') setSnow((state.snowLevel + 1) % 3);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; });

const touches = { move: null, look: null };
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  touch.last = performance.now();
  if (state.mode === 'tour') setMode('walk');
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth * 0.42 && !touches.move) touches.move = { id: t.identifier, x0: t.clientX, y0: t.clientY };
    else if (!touches.look) touches.look = { id: t.identifier, x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, t0: performance.now(), moved: 0 };
  }
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  touch.last = performance.now();
  for (const t of e.changedTouches) {
    if (touches.move && t.identifier === touches.move.id) {
      touch.mx = clamp((t.clientX - touches.move.x0) / 60, -1, 1); touch.my = clamp(-(t.clientY - touches.move.y0) / 60, -1, 1);
    } else if (touches.look && t.identifier === touches.look.id) {
      const dx = t.clientX - touches.look.x, dy = t.clientY - touches.look.y;
      player.yaw -= dx * 0.005; player.pitch = clamp(player.pitch - dy * 0.005, -1.45, 1.45);
      touches.look.x = t.clientX; touches.look.y = t.clientY; touches.look.moved += Math.abs(dx) + Math.abs(dy);
    }
  }
}, { passive: false });
const touchEnd = (e) => {
  touch.last = performance.now();
  for (const t of e.changedTouches) {
    if (touches.move && t.identifier === touches.move.id) { touches.move = null; touch.mx = touch.my = 0; }
    else if (touches.look && t.identifier === touches.look.id) {
      const L = touches.look; touches.look = null;
      if (L.moved < 12 && performance.now() - L.t0 < 350) {
        mouse.x = (L.sx / innerWidth) * 2 - 1; mouse.y = -(L.sy / innerHeight) * 2 + 1; mouse.seen = true;
        const it = pickInteract(camera.position, aimDir());
        if (it) it.act(); else if (state.snowball) throwSnowball(); else packSnowball();
      }
    }
  }
};
canvas.addEventListener('touchend', touchEnd);
canvas.addEventListener('touchcancel', touchEnd);

$('btnTour').addEventListener('click', () => setMode('tour'));
$('btnWalk').addEventListener('click', () => setMode('walk'));
$('btnSnow').addEventListener('click', () => setSnow((state.snowLevel + 1) % 3));

/* ───────── resolution + adaptive quality ───────── */
const Q = { budget: 3.0e6, min: 0.5e6, max: 4.2e6, ema: 16.7, target: 16.7, last: 0, ceiling: 4.2e6, t0: 0, pr: 1 };
const NO_ADAPT = /[#&?]noadapt/.test(location.href);
function applySize() {
  const w = Math.max(innerWidth, 1), h = Math.max(innerHeight, 1);
  const pr = clamp(Math.sqrt(Q.budget / (w * h)), 0.5, Math.min(devicePixelRatio || 1, 2));
  Q.pr = pr;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false);   // the post-processing pass follows the renderer size
  camera.aspect = w / h; camera.updateProjectionMatrix();
  U.uScale.value = (h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = performance.now(); });
function perf(dtMs, now) {
  if (NO_ADAPT || now - Q.t0 < 2500) return;
  if (hiddenAt && now - hiddenAt < 1500) return;                       // just came back from a hidden tab
  Q.ema += (Math.min(dtMs, 400) - Q.ema) * (dtMs > 100 ? 0.2 : 0.06); // slow devices react quickly
  if (Q.ema < Q.target * 0.85) Q.target = Math.max(6.0, Q.ema);       // faster displays: lower the bar
  const slow = Q.ema > Q.target * 1.25 + 1.0;
  if (slow && now - Q.last > 1500) {
    if (Q.budget > Q.min) {
      Q.budget = Math.max(Q.min, Q.budget * (Q.ema > Q.target * 1.6 ? 0.7 : 0.85));
      Q.ceiling = Q.budget * 1.06; Q.last = now; applySize();
    } else if (!state.lowPower && now - Q.last > 4000) {
      state.lowPower = true; Q.last = now;
      for (const l of optionalLights) l.visible = false;
    }
  } else if (!slow && now - Q.last > 7000 && Q.budget * 1.12 < Math.min(Q.max, Q.ceiling)) {
    Q.budget *= 1.12; Q.last = now; applySize();
  }
  Q.ceiling += (Q.max - Q.ceiling) * 0.002 * (dtMs / 1000);
}

/* ───────── main loop ───────── */
let lastT = performance.now(), time = 0, failed = false;
function frame(now) {
  if (failed) return;
  requestAnimationFrame(frame);
  try { frameStep(now); } catch (err) {
    failed = true;                                   // never leave the loading veil up over a dead scene
    window.__npFail('Something went wrong while running the village: ' + (err && err.message ? err.message : err));
    throw err;
  }
}
function frameStep(now) {
  const dtMs = now - lastT; lastT = now;
  const dt = Math.min(dtMs / 1000, 0.1);
  time += dt; U.uTime.value = time;

  if (state.mode === 'tour') updateTour(dt); else updateWalk(dt);
  updateDoors(dt); updateLamps(dt, time); updateSnowballs(dt); updateSnow(dt, time);
  updateCreatures(dt, time); updateBursts(dt); updateMist(dt);

  const fl = 0.82 + 0.16 * Math.sin(time * 11) * Math.sin(time * 7.3) + 0.07 * Math.sin(time * 31);
  WS_LIGHTS.fire.intensity = 9 * fl;
  MAT.fire.color.setRGB(2.3 * fl, 0.8 * fl, 0.18 * fl);
  WS_LIGHTS.fireHalo.material.opacity = 0.36 * fl;
  treeState.star.scale.setScalar(1 + 0.08 * Math.sin(time * 2.1));
  treeState.star.rotation.y = Math.sin(time * 0.6) * 0.25;
  bulbMat.userData.uMode.value = treeState.mode;

  if (state.mode === 'walk') { hover = pickInteract(camera.position, aimDir()); updatePrompt(); }
  else { hover = null; $('prompt').classList.remove('show'); }
  if (capTimer > 0) { capTimer -= dt; if (capTimer <= 0) hideCaption(); }

  composer.render();
  perf(dtMs, now);
  state.frames++;
  if (state.frames === 1) { window.__NP_BOOTED = true; $('veil').classList.add('gone'); }
}

function init() {
  buildVillage();
  buildLife();
  buildFlyer();
  captureEnvironment();                 // bake the aurora sky into the reflection / ambient probe
  for (let i = 0; i < lamps.length; i++) $('pips').appendChild(document.createElement('i'));
  updateQuest();
  setSnow(0);
  applySize();
  addEventListener('resize', applySize);
  if (window.ResizeObserver) new ResizeObserver(applySize).observe(document.documentElement);   // also catches viewport changes that skip 'resize'
  Q.t0 = performance.now();
  setMode('tour');
  requestAnimationFrame(frame);
  window.__NP = {
    state, player, tour, doors, lamps, Q, scene, camera, renderer, composer, interactables, treeState, creatures, THREE,
    setMode, setSnow, toggleLamp, toggleDoor, packSnowball, throwSnowball,
    setBudget(v) { Q.budget = v; applySize(); },
    tp(x, z, yaw = 0, pitch = 0) { setMode('walk'); player.x = x; player.z = z; player.yaw = yaw; player.pitch = pitch; player.vx = player.vz = 0; },
  };
}
try { init(); } catch (err) { window.__npFail('Something went wrong while building the village: ' + (err && err.message ? err.message : err)); throw err; }
