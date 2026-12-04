
/* ═══════════════════════════ bulbs: tree lights + string lights ═══════════════════════════ */
let bulbMat = null;
function buildBulbs() {
  /* Instanced sprites rather than GL points: WebGPU only draws 1-pixel points. */
  const iPos = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(bulbPos), 3));
  const iCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(bulbCol), 3));
  const iPh = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(bulbPh), 1));
  const iGrp = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(bulbGrp), 1));
  const uMode = uniform(0), uTree = uniform(new THREE.Vector2(LAYOUT.tree.x, LAYOUT.tree.z));
  const dist = max(cameraViewMatrix.mul(vec4(iPos, 1.0)).z.negate(), 0.01);
  const size = float(0.2).mul(U.uScale).div(dist);
  const px = cclamp(size, 2.0, 72.0);
  const twinkle = float(0.72).add(float(0.28).mul(sin(U.uTime.mul(float(1.2).add(iPh.mul(2.6))).add(iPh.mul(50.0)))));
  const ang = atan(iPos.z.sub(uTree.y), iPos.x.sub(uTree.x));
  const chase = float(0.16).add(float(0.84).mul(sstep(0.45, 1.0, sin(U.uTime.mul(2.0).sub(ang.mul(2.0)).sub(iPos.y.mul(0.9))).mul(0.5).add(0.5))));
  const treeTw = select(uMode.lessThan(0.5), twinkle, select(uMode.lessThan(1.5), chase, select(uMode.lessThan(2.5), float(0.92), float(0.0))));
  const tw = select(iGrp.greaterThan(0.5), treeTw, twinkle);
  const fd = U.uFogD.mul(dist).mul(0.7);
  const fade = min(float(1.0), size.div(2.0)).mul(exp(fd.mul(fd).negate()));
  const vCol = varying(iCol.mul(tw).mul(fade).mul(1.7));
  bulbMat = new THREE.SpriteNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  bulbMat.positionNode = iPos;
  bulbMat.scaleNode = vec2(px.mul(dist).div(U.uScale));
  bulbMat.colorNode = (() => {
    const d = length(uv().sub(0.5));
    const core = float(1.0).sub(sstep(0.03, 0.2, d)), hl = float(1.0).sub(sstep(0.0, 0.5, d));
    return vCol.mul(core.mul(1.5).add(hl.mul(hl).mul(0.55)));
  })();
  bulbMat.userData.uMode = uMode;
  const pts = new THREE.Sprite(bulbMat);
  pts.count = bulbPos.length / 3; pts.frustumCulled = false; pts.renderOrder = 4; scene.add(pts);

  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  const wires = new THREE.LineSegments(wg, new THREE.LineBasicNodeMaterial({ color: 0x0a0e16 }));
  wires.frustumCulled = false; scene.add(wires);
}

/* ═══════════════════════════ falling snow ═══════════════════════════ */
const SNOW_N = 24000;
const snowU = {
  uOffset: uniform(new THREE.Vector3()), uCenter: uniform(new THREE.Vector3()),
  uBox: uniform(new THREE.Vector3(90, 46, 90)), uDensity: uniform(0.65), uSize: uniform(0.1),
};
function buildSnow() {
  const p = new Float32Array(SNOW_N * 3), r = new Float32Array(SNOW_N * 3);
  for (let i = 0; i < SNOW_N * 3; i++) { p[i] = rnd(); r[i] = rnd(); }
  const iBase = instancedBufferAttribute(new THREE.InstancedBufferAttribute(p, 3));
  const iRand = instancedBufferAttribute(new THREE.InstancedBufferAttribute(r, 3));
  /* a box of flakes that wraps around the camera: cheap, endless snowfall */
  const wp = Fn(() => {                                        // every assign/Loop needs an Fn() stack
    const pos = iBase.mul(snowU.uBox).toVar();
    pos.addAssign(snowU.uOffset.mul(float(0.65).add(float(0.7).mul(iRand.x))));
    pos.x.addAssign(sin(U.uTime.mul(float(0.6).add(iRand.y)).add(iRand.z.mul(6.2831))).mul(0.35));
    pos.z.addAssign(cos(U.uTime.mul(float(0.5).add(iRand.z)).add(iRand.x.mul(6.2831))).mul(0.35));
    return mod(pos.sub(snowU.uCenter).add(snowU.uBox.mul(0.5)), snowU.uBox).sub(snowU.uBox.mul(0.5)).add(snowU.uCenter);
  })();
  const dist = max(cameraViewMatrix.mul(vec4(wp, 1.0)).z.negate(), 0.001);
  const size = snowU.uSize.mul(float(0.55).add(float(0.9).mul(iRand.y))).mul(U.uScale).div(dist);
  const px = cclamp(size, 2.6, 16.0);
  const fadeNear = sstep(0.25, 1.6, dist).mul(float(1.0).sub(roofInside(wp)));   // no snow inside buildings
  const fadeFar = float(1.0).sub(sstep(snowU.uBox.x.mul(0.36), snowU.uBox.x.mul(0.5), length(wp.sub(snowU.uCenter))));
  const vAlpha = varying(step(iRand.z, snowU.uDensity).mul(fadeNear).mul(fadeFar).mul(min(float(1.0), size.div(1.8))).mul(mix(float(0.65), float(1.0), iRand.x)));
  const uOpacity = uniform(0.95);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  mat.positionNode = wp;
  mat.scaleNode = vec2(px.mul(dist).div(U.uScale));
  mat.colorNode = vec3(0.82, 0.89, 1.0);
  mat.opacityNode = float(1.0).sub(sstep(0.3, 0.5, length(uv().sub(0.5)))).mul(vAlpha).mul(uOpacity);
  const pts = new THREE.Sprite(mat);
  pts.count = SNOW_N; pts.frustumCulled = false; pts.renderOrder = 8; scene.add(pts);
}

/* ═══════════════════════════ drifting light particles ═══════════════════════════ */
function buildSparkles() {
  const N = 560, org = new Float32Array(N * 4), tint = new Float32Array(N * 3);
  const spots = [[LAYOUT.tree.x, 2, LAYOUT.tree.z, 7], [0, 1.5, -23, 2.6], [POND.x, 1, POND.z, 8], [0, 1.5, 6, 12], [LAYOUT.stable.x, 1.5, -22, 6]];
  for (const L of lamps) if (L.lit) spots.push([L.x, 2.6, L.z, 2.3]);
  for (let i = 0; i < N; i++) {
    const s = i < N * 0.4 ? spots[0] : pick(spots), a = R(0, TAU), r = Math.sqrt(rnd()) * s[3];
    org.set([s[0] + Math.cos(a) * r, s[1] + R(0, 2.2), s[2] + Math.sin(a) * r, rnd()], i * 4);
    const b = R(0.7, 1.3);
    if (rnd() < 0.78) tint.set([1.0 * b, 0.76 * b, 0.36 * b], i * 3); else tint.set([0.7 * b, 0.88 * b, 1.0 * b], i * 3);
  }
  const iSeed = instancedBufferAttribute(new THREE.InstancedBufferAttribute(org, 4));
  const iTint = instancedBufferAttribute(new THREE.InstancedBufferAttribute(tint, 3));
  const life = float(7.0).add(iSeed.w.mul(6.0));
  const t = fract(U.uTime.div(life).add(iSeed.w.mul(7.31))), tt = t.mul(life);
  const pos = Fn(() => {
    const p = vec3(iSeed.xyz).toVar();
    p.y.addAssign(tt.mul(float(0.3).add(iSeed.w.mul(0.4))));
    p.x.addAssign(sin(tt.mul(0.7).add(iSeed.w.mul(40.0))).mul(0.8).add(t.mul(t).mul(U.uWind.x).mul(1.4)));
    p.z.addAssign(cos(tt.mul(0.6).add(iSeed.w.mul(23.0))).mul(0.8).add(t.mul(t).mul(U.uWind.y).mul(1.4)));
    return p;
  })();
  const dist = max(cameraViewMatrix.mul(vec4(pos, 1.0)).z.negate(), 0.01);
  const size = float(0.05).add(float(0.07).mul(fract(iSeed.w.mul(13.7)))).mul(U.uScale).div(dist);
  const px = max(size, 1.5);
  const fade = sstep(0.0, 0.15, t).mul(float(1.0).sub(sstep(0.6, 1.0, t)));
  const tw = float(0.55).add(float(0.45).mul(sin(U.uTime.mul(float(2.0).add(iSeed.w.mul(4.0))).add(iSeed.w.mul(90.0)))));
  const fd = U.uFogD.mul(dist).mul(0.6);
  const vA = varying(fade.mul(tw).mul(min(float(1.0), size.div(1.5))).mul(exp(fd.mul(fd).negate())).mul(float(1.0).sub(roofInside(pos))));
  const vCol = varying(iTint);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  mat.positionNode = pos;
  mat.scaleNode = vec2(px.mul(dist).div(U.uScale));
  mat.colorNode = (() => { const a = float(1.0).sub(sstep(0.0, 0.5, length(uv().sub(0.5)))); return vCol.mul(a).mul(a).mul(vA).mul(1.7); })();
  const pts = new THREE.Sprite(mat);
  pts.count = N; pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
}

/* ═══════════════════════════ chimney smoke ═══════════════════════════ */
function buildSmoke() {
  const per = 34, N = smokeEmitters.length * per, org = new Float32Array(N * 3), seed = new Float32Array(N * 4), sc = new Float32Array(N);
  smokeEmitters.forEach((e, k) => {
    for (let i = 0; i < per; i++) {
      const n = k * per + i;
      org.set([e[0] + R(-0.12, 0.12), e[1], e[2] + R(-0.12, 0.12)], n * 3);
      seed.set([rnd(), rnd(), rnd(), rnd()], n * 4); sc[n] = e[3];
    }
  });
  const iOrg = instancedBufferAttribute(new THREE.InstancedBufferAttribute(org, 3));
  const iSeed = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 4));
  const iSc = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sc, 1));
  const life = float(6.0).add(iSeed.x.mul(4.0));
  const t = fract(U.uTime.div(life).add(iSeed.y)), tt = t.mul(life);
  const pos = Fn(() => {
    const p = vec3(iOrg).toVar();
    p.y.addAssign(tt.mul(float(1.0).add(iSeed.z.mul(0.5))));
    p.x.addAssign(tt.mul(tt).mul(0.09).mul(U.uWind.x).add(sin(tt.mul(0.8).add(iSeed.w.mul(30.0))).mul(0.3).mul(t)));
    p.z.addAssign(tt.mul(tt).mul(0.09).mul(U.uWind.y).add(cos(tt.mul(0.7).add(iSeed.w.mul(17.0))).mul(0.3).mul(t)));
    return p;
  })();
  const dist = max(cameraViewMatrix.mul(vec4(pos, 1.0)).z.negate(), 0.01);
  const ws = mix(float(0.5), float(3.4), t).mul(float(0.8).add(float(0.4).mul(iSeed.z))).mul(iSc);
  const px = min(ws.mul(U.uScale).div(dist), 300.0);
  const vA = varying(sstep(0.0, 0.08, t).mul(float(1.0).sub(sstep(0.3, 1.0, t))).mul(0.32));
  const vWarm = varying(float(1.0).sub(sstep(0.0, 0.22, t)));
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  mat.positionNode = pos;
  mat.scaleNode = vec2(px.mul(dist).div(U.uScale));
  mat.colorNode = mix(vec3(0.4, 0.46, 0.58), vec3(1.0, 0.6, 0.28), vWarm.mul(0.7));
  mat.opacityNode = (() => { const a = float(1.0).sub(sstep(0.05, 0.5, length(uv().sub(0.5)))); return a.mul(a).mul(vA); })();
  const pts = new THREE.Sprite(mat);
  pts.count = N; pts.frustumCulled = false; pts.renderOrder = 6; scene.add(pts);
}

/* ═══════════════════════════ burst particles (snow puffs + sparkles) ═══════════════════════════ */
const BURST_N = 520;
const BX = {
  pos: new Float32Array(BURST_N * 3), vel: new Float32Array(BURST_N * 3), col: new Float32Array(BURST_N * 3),
  life: new Float32Array(BURST_N), max: new Float32Array(BURST_N), size: new Float32Array(BURST_N),
  add: new Float32Array(BURST_N), grav: new Float32Array(BURST_N),
  aSize: new Float32Array(BURST_N), aAlpha: new Float32Array(BURST_N), next: 0, alive: 0, geo: null,
};
function burst(p, n, o = {}) {
  const speed = o.speed ?? 2, life = o.life ?? 1, size = o.size ?? 0.3, up = o.up ?? 1.5, spark = !!o.spark;
  for (let i = 0; i < n; i++) {
    const k = BX.next; BX.next = (BX.next + 1) % BURST_N;
    const a = R(0, TAU), el = R(-0.4, 1), s = speed * R(0.35, 1), b = R(0.75, 1.25);
    BX.pos[k * 3] = p.x + R(-0.1, 0.1); BX.pos[k * 3 + 1] = p.y + R(-0.05, 0.1); BX.pos[k * 3 + 2] = p.z + R(-0.1, 0.1);
    BX.vel[k * 3] = Math.cos(a) * s * Math.cos(el); BX.vel[k * 3 + 1] = Math.sin(el) * s + up; BX.vel[k * 3 + 2] = Math.sin(a) * s * Math.cos(el);
    if (spark) { BX.col[k * 3] = 1.0 * b; BX.col[k * 3 + 1] = 0.78 * b; BX.col[k * 3 + 2] = 0.36 * b; }
    else { BX.col[k * 3] = 0.86 * b; BX.col[k * 3 + 1] = 0.91 * b; BX.col[k * 3 + 2] = 1.0 * b; }
    BX.life[k] = BX.max[k] = life * R(0.6, 1.2);
    BX.size[k] = size * R(0.6, 1.3); BX.add[k] = spark ? 1 : 0; BX.grav[k] = spark ? 0.22 : 0.9;
  }
}
function buildBursts() {
  /* one instanced sprite pool for both kinds of burst: snow puffs (alpha) and sparks (additive) */
  const iPos = instancedBufferAttribute(new THREE.InstancedBufferAttribute(BX.pos, 3).setUsage(THREE.DynamicDrawUsage));
  const iCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(BX.col, 3).setUsage(THREE.DynamicDrawUsage));
  const iSize = instancedBufferAttribute(new THREE.InstancedBufferAttribute(BX.aSize, 1).setUsage(THREE.DynamicDrawUsage));
  const iAlpha = instancedBufferAttribute(new THREE.InstancedBufferAttribute(BX.aAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const iAdd = instancedBufferAttribute(new THREE.InstancedBufferAttribute(BX.add, 1).setUsage(THREE.DynamicDrawUsage));
  BX.geo = { attributes: { position: iPos.value, aColor: iCol.value, aSize: iSize.value, aAlpha: iAlpha.value, aAdd: iAdd.value } };
  const dist = max(cameraViewMatrix.mul(vec4(iPos, 1.0)).z.negate(), 0.01);
  const size = iSize.mul(U.uScale).div(dist);
  const px = cclamp(size, 0.0, 220.0);
  const vCol = varying(iCol), vAdd = varying(iAdd);
  const vA = varying(iAlpha.mul(min(float(1.0), size.div(1.5))));
  const discA = float(1.0).sub(sstep(0.08, 0.5, length(uv().sub(0.5)))).mul(vA);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, fog: false });
  mat.positionNode = iPos;
  mat.scaleNode = vec2(px.mul(dist).div(U.uScale));
  mat.colorNode = Fn(() => { Discard(discA.lessThan(0.004)); return vCol.mul(discA); })();
  mat.opacityNode = discA.mul(float(1.0).sub(vAdd));
  const pts = new THREE.Sprite(mat);
  pts.count = BURST_N; pts.frustumCulled = false; pts.renderOrder = 7; scene.add(pts);
}
function updateBursts(dt) {
  let alive = 0;
  for (let k = 0; k < BURST_N; k++) {
    if (BX.life[k] <= 0) { BX.aSize[k] = 0; continue; }
    alive++;
    BX.life[k] -= dt;
    const f = Math.max(BX.life[k], 0) / BX.max[k], drag = Math.exp(-(BX.add[k] ? 1.6 : 2.4) * dt);
    BX.vel[k * 3] *= drag; BX.vel[k * 3 + 2] *= drag;
    BX.vel[k * 3 + 1] = BX.vel[k * 3 + 1] * drag - 9.8 * BX.grav[k] * dt;
    BX.pos[k * 3] += BX.vel[k * 3] * dt; BX.pos[k * 3 + 1] += BX.vel[k * 3 + 1] * dt; BX.pos[k * 3 + 2] += BX.vel[k * 3 + 2] * dt;
    if (BX.pos[k * 3 + 1] < 0.03) { BX.pos[k * 3 + 1] = 0.03; BX.vel[k * 3 + 1] = 0; }
    BX.aSize[k] = BX.life[k] <= 0 ? 0 : BX.size[k] * (BX.add[k] ? 0.4 + 0.6 * f : 1.5 - 0.5 * f);
    BX.aAlpha[k] = BX.add[k] ? f * f : Math.min(1, f * 2.2) * 0.75;
  }
  if (alive || BX.alive) {
    const a = BX.geo.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true; a.aAlpha.needsUpdate = true; a.aAdd.needsUpdate = true;
  }
  BX.alive = alive;
}

/* ═══════════════════════════ reindeer, elves, sleigh in the sky ═══════════════════════════ */
const creatures = { deer: [], elves: [], walkers: [], skater: null, snowman: null, flyer: null };

function makeReindeer(o = {}) {
  const C = (hex) => (o.mono !== undefined ? o.mono : hex), mat = o.mat || MAT.vc, sh = o.shadow !== false;
  const fur = C(0x6a4a33), dark = C(0x35241a), belly = C(0xb9a184), ant = C(0xcdb98f);
  const g = new THREE.Group();
  const body = vcMesh([
    P(cap(0.36, 0.95, 6, 12), fur, M4(0, 1.2, 0, 0, 0, Math.PI / 2)),
    P(sph(0.3, 10, 8), belly, M4(0.02, 1.03, 0, 0, 0, 0, 1.5, 0.6, 0.85)),
    P(sph(0.38, 10, 8), fur, M4(0.5, 1.27, 0)),
    P(sph(0.35, 10, 8), fur, M4(-0.52, 1.24, 0)),
    P(sph(0.1, 8, 6), C(0xf4f4f4), M4(-0.9, 1.36, 0)),
  ], sh, mat);
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0.62, 1.42, 0);
  const hp = [
    P(cyl(0.12, 0.2, 0.78, 8), fur, M4(0.17, 0.34, 0, 0, 0, -0.48)),
    P(cap(0.12, 0.3, 5, 10), fur, M4(0.5, 0.7, 0, 0, 0, -(Math.PI / 2 + 0.3))),
    P(sph(0.085, 8, 6), dark, M4(0.7, 0.62, 0)),
    P(sph(0.045, 8, 6), o.rudolph ? 0xff2a1a : 0x1a1210, M4(0.775, 0.625, 0)),
    P(sph(0.03, 6, 5), 0x0a0806, M4(0.55, 0.78, 0.1)), P(sph(0.03, 6, 5), 0x0a0806, M4(0.55, 0.78, -0.1)),
  ];
  for (const s of [-1, 1]) {
    hp.push(P(cone(0.05, 0.16, 6), fur, M4(0.33, 0.86, s * 0.15, s * 0.9, 0, 0.2)));
    hp.push(P(cyl(0.02, 0.036, 0.78, 6), ant, M4(0.2, 1.18, s * 0.22, s * 0.4, 0, 0.35)));
    hp.push(P(cyl(0.012, 0.022, 0.32, 5), ant, M4(0.34, 1.28, s * 0.3, s * 0.5, 0, -0.9)));
    hp.push(P(cyl(0.012, 0.022, 0.3, 5), ant, M4(0.2, 1.42, s * 0.34, s * 0.4, 0, -0.6)));
    hp.push(P(cyl(0.012, 0.02, 0.26, 5), ant, M4(0.02, 1.5, s * 0.38, s * 0.3, 0, 0.3)));
  }
  head.add(vcMesh(hp, sh, mat));
  g.add(head);
  const legs = [];
  for (const [lx, lz] of [[0.45, 0.17], [0.45, -0.17], [-0.45, 0.17], [-0.45, -0.17]]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.98, lz);
    leg.add(vcMesh([P(cyl(0.06, 0.04, 0.9, 6), dark, M4(0, -0.45, 0)), P(cyl(0.05, 0.058, 0.09, 6), 0x120d0a, M4(0, -0.93, 0))], sh, mat));
    g.add(leg); legs.push(leg);
  }
  if (o.rudolph) halo(0.8, 0.63, 0, 0.6, 0xff2a14, 0.95, head);
  g.scale.setScalar(o.scale || 1);
  g.userData = { body, head, legs, phase: R(0, 6), rate: R(5.5, 7), walk: R(0, 6), moving: false, graze: 0, cheer: 0 };
  return g;
}
function animDeer(d, dt, t) {
  const u = d.userData, L = u.legs;
  u.walk += dt * (u.moving ? u.rate : 0);
  const sw = u.moving ? Math.sin(u.walk) * 0.5 : 0;
  L[0].rotation.z = sw; L[3].rotation.z = sw; L[1].rotation.z = -sw; L[2].rotation.z = -sw;
  u.graze = damp(u.graze, u.moving ? 0 : (Math.sin(t * 0.35 + u.phase) > 0.15 ? 1 : 0), 2, dt);
  u.cheer = Math.max(0, u.cheer - dt * 0.6);
  u.head.rotation.z = -u.graze + u.cheer * 0.45 + Math.sin(t * 0.9 + u.phase) * 0.04;
  u.body.position.y = (u.moving ? Math.abs(Math.sin(u.walk)) * 0.025 : 0) + Math.sin(u.cheer * Math.PI) * 0.35;
}
function reindeerCheer() { for (const d of creatures.deer) d.userData.cheer = 1; }

function makeElf(o = {}) {
  const green = o.coat || 0x1d6b3a, red = 0xc81e2b, skin = 0xe8b990, gold = 0xffd24a, g = new THREE.Group();
  const bp = [
    P(cyl(0.13, 0.25, 0.5, 10), green, M4(0, 0.67, 0)),
    P(cyl(0.215, 0.225, 0.06, 10), 0x151515, M4(0, 0.53, 0)),
    P(box(0.08, 0.07, 0.03), gold, M4(0, 0.53, 0.215)),
    P(sph(0.17, 12, 9), skin, M4(0, 1.04, 0)),
    P(sph(0.032, 6, 5), 0xd98a6a, M4(0, 1.03, 0.165)),
    P(cone(0.16, 0.52, 10), green, M4(0, 1.4, -0.05, -0.28, 0, 0)),
    P(cyl(0.165, 0.17, 0.075, 10), red, M4(0, 1.185, 0, -0.1, 0, 0)),
    P(sph(0.05, 8, 6), gold, M4(0, 1.64, -0.125)),
  ];
  for (const s of [-1, 1]) bp.push(P(cone(0.035, 0.15, 6), skin, M4(s * 0.2, 1.05, 0, 0, 0, s * -1.15)));
  if (o.carry) {
    bp.push(P(box(0.32, 0.26, 0.28), o.carry, M4(0, 0.74, 0.33)));
    bp.push(P(box(0.07, 0.27, 0.29), 0xffd24a, M4(0, 0.74, 0.33)), P(box(0.33, 0.27, 0.07), 0xffd24a, M4(0, 0.74, 0.33)));
  }
  const body = vcMesh(bp); g.add(body);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.085, 0.44, 0);
    leg.add(vcMesh([P(cyl(0.05, 0.045, 0.4, 6), 0x174f2b, M4(0, -0.2, 0)), P(sph(0.07, 8, 6), 0x2a1a10, M4(0, -0.4, 0.04, 0, 0, 0, 1, 0.6, 1.6))]));
    g.add(leg); legs.push(leg);
    const arm = new THREE.Group();
    arm.position.set(s * 0.19, 0.86, 0);
    arm.add(vcMesh([P(cyl(0.04, 0.035, 0.34, 6), green, M4(0, -0.17, 0)), P(sph(0.05, 6, 5), red, M4(0, -0.36, 0))]));
    if (o.carry) arm.rotation.x = -1.15;
    g.add(arm); arms.push(arm);
  }
  if (o.lantern) {
    const l = new THREE.Mesh(sph(0.07, 8, 6), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color().setRGB(2.6, 1.7, 0.75), fog: false }));
    l.position.set(0, -0.44, 0.02); arms[1].add(l);
    halo(0, -0.44, 0.02, 1.6, 0xffb060, 0.8, arms[1]);
  }
  g.scale.setScalar(o.scale || 1);
  g.userData = { body, legs, arms, phase: R(0, 6), walk: R(0, 6), moving: false, carry: !!o.carry, skate: false };
  return g;
}
function animElf(e, dt) {
  const u = e.userData;
  u.walk += dt * (u.moving ? 9 : 0);
  if (u.skate) return;
  const sw = u.moving ? Math.sin(u.walk) * 0.65 : 0;
  u.legs[0].rotation.x = sw; u.legs[1].rotation.x = -sw;
  if (!u.carry) { u.arms[0].rotation.x = -sw * 0.8; u.arms[1].rotation.x = sw * 0.8; }
  u.body.position.y = u.moving ? Math.abs(Math.sin(u.walk)) * 0.03 : 0;
}
/** Closed-loop path follower (also works with two points: back and forth). */
function addWalker(obj, pts, speed, kind) {
  const w = { obj, pts: pts.map((p) => new THREE.Vector3(p[0], 0, p[1])), speed, seg: 0, t: 0, kind, yaw: obj.rotation.y };
  obj.userData.moving = true;
  creatures.walkers.push(w);
  return w;
}
function updateWalkers(dt) {
  for (const w of creatures.walkers) {
    const n = w.pts.length, a = w.pts[w.seg], b = w.pts[(w.seg + 1) % n];
    w.t += (w.speed * dt) / Math.max(a.distanceTo(b), 0.01);
    if (w.t >= 1) { w.t -= 1; w.seg = (w.seg + 1) % n; }
    w.obj.position.x = lerp(a.x, b.x, w.t); w.obj.position.z = lerp(a.z, b.z, w.t);
    const target = w.kind === 'deer' ? Math.atan2(-(b.z - a.z), b.x - a.x) : Math.atan2(b.x - a.x, b.z - a.z);
    let d = target - w.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    w.yaw += d * (1 - Math.exp(-5 * dt));
    w.obj.rotation.y = w.yaw;
  }
}
function updateSkater(t) {
  const s = creatures.skater, a = t * 0.55, u = s.userData;
  s.position.set(POND.x + Math.cos(a) * 5.6, 0.045, POND.z + Math.sin(a) * 3.6);
  s.rotation.y = Math.atan2(-Math.sin(a) * 5.6, Math.cos(a) * 3.6);
  s.rotation.z = Math.sin(t * 1.3) * 0.12;
  u.legs[0].rotation.x = -0.5; u.legs[1].rotation.x = 0.7 + Math.sin(t * 2.2) * 0.15;
  u.arms[0].rotation.z = -1.1 + Math.sin(t * 1.7) * 0.2; u.arms[1].rotation.z = 1.1 - Math.sin(t * 1.7) * 0.2;
  u.body.position.y = 0;
}

function buildFlyer() {
  const g = new THREE.Group(), black = 0x05070d;
  const body = new THREE.ExtrudeGeometry(sleighShape(), { depth: 1.3, bevelEnabled: false, curveSegments: 6 });
  body.translate(0, 0, -0.65);
  const m = new THREE.MeshBasicNodeMaterial({ color: black, fog: false });
  g.add(new THREE.Mesh(body, m));
  const deer = [];
  for (let i = 0; i < 4; i++) {
    const d = makeReindeer({ mono: black, mat: MAT.sil, shadow: false, scale: 1 });
    d.position.set(4.4 + i * 2.7, -1.15, 0);
    d.userData.head.rotation.z = 0.22;
    g.add(d); deer.push(d);
  }
  const lp = [];
  for (let i = 0; i < 4; i++) lp.push(2.0 + i * 2.7, 1.15, 0, 4.7 + i * 2.7, 1.15, 0);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicNodeMaterial({ color: black, fog: false })));
  const blink = halo(-2.1, 1.9, 0, 2.2, 0xff2a1a, 0.9, g);
  g.scale.setScalar(4.2);
  scene.add(g);
  creatures.flyer = { g, deer, blink, trail: 0 };
}
function updateFlyer(dt, t) {
  const f = creatures.flyer, a = t * (TAU / 85) + 0.6, R0 = 185;
  f.g.position.set(Math.cos(a) * R0, 92 + Math.sin(a * 2) * 8, Math.sin(a) * R0);
  f.g.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a));
  f.g.rotation.z = Math.sin(t * 0.8) * 0.05;
  f.deer.forEach((d, i) => {
    const L = d.userData.legs, s = Math.sin(t * 7 + i * 1.3) * 0.6;
    L[0].rotation.z = s; L[3].rotation.z = s; L[1].rotation.z = -s; L[2].rotation.z = -s;
  });
  f.blink.material.opacity = Math.sin(t * 5) > 0.6 ? 0.95 : 0.12;
  f.trail -= dt;
  if (f.trail <= 0) {
    f.trail = 0.05;
    f.g.updateMatrixWorld();
    burst(f.g.localToWorld(new THREE.Vector3(-2.2, 1.3, 0)), 1, { spark: true, speed: 0.9, life: 3.4, size: 2.0, up: 0.1 });
  }
}

function buildLife() {
  buildBulbs(); buildSnow(); buildSparkles(); buildSmoke(); buildBursts();

  /* reindeer */
  const d1 = makeReindeer({ rudolph: true });
  scene.add(d1); creatures.deer.push(d1);
  addWalker(d1, [[15.5, -16], [28.5, -16], [28.5, -22.5], [15.5, -22.5]], 1.15, 'deer');
  addCircle(0, 0, 0.85, d1.position, 2.2);
  const idle = [[20.5, -19, -2.36], [26, -22.8, -Math.PI / 2], [-11.4, -22.6, -2.36]];
  for (const [x, z, yaw] of idle) {
    const d = makeReindeer();
    d.position.set(x, 0, z); d.rotation.y = yaw; scene.add(d); creatures.deer.push(d);
    addCircle(x, z, 0.85, null, 2.2);
  }

  /* elves */
  const addElf = (o, pts, speed) => { const e = makeElf(o); scene.add(e); creatures.elves.push(e); if (pts) addWalker(e, pts, speed, 'elf'); return e; };
  const ring = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; ring.push([LAYOUT.tree.x + Math.cos(a) * 5.7, LAYOUT.tree.z + Math.sin(a) * 5.7]); }
  addElf({ lantern: true }, ring, 1.25);
  const inside = addElf({ carry: 0xd32f2f }, interiorElfPath, 1.1);
  inside.position.y = 0.08;
  addElf({ carry: 0x1f5fbf }, [[-1.5, -22.6], [-8.5, -21.4], [-12.2, -21.6], [-8.5, -19.9], [-1.5, -20.8]], 1.35);
  addElf({ carry: 0xcfa64a }, [[15, -14.6], [29.5, -14.6]], 1.0);
  for (const off of [0, Math.PI]) {
    const far = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU + off; far.push([Math.cos(a) * 41, Math.sin(a) * 41]); }
    addElf({ lantern: true, coat: off ? 0xb3202a : 0x1d6b3a }, far, 1.45);
  }
  const sk = addElf({ coat: 0xb3202a }, null, 0);
  sk.userData.skate = true; creatures.skater = sk;
}
function updateCreatures(dt, t) {
  updateWalkers(dt);
  for (const d of creatures.deer) animDeer(d, dt, t);
  for (const e of creatures.elves) animElf(e, dt);
  if (creatures.skater) updateSkater(t);
  const sm = creatures.snowman;
  if (sm && sm.userData.hop > 0) {
    sm.userData.hop = Math.max(0, sm.userData.hop - dt * 1.1);
    const h = sm.userData.hop;
    sm.position.y = Math.abs(Math.sin(h * Math.PI * 3)) * 0.45 * h;
    sm.rotation.y = 0.3 + (1 - h) * TAU;
  }
  if (creatures.flyer) updateFlyer(dt, t);
}
