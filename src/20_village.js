
/* ═══════════════════════════ layout ═══════════════════════════ */
const LAYOUT = {
  tree: { x: 0, z: -6, h: 14.5 },
  pond: { x: -24, z: 6 },
  lamps: [[-4, 30, false], [4, 30, true], [-4, 12, true], [4, 12, false], [-11, -1, true], [11, -1, true], [-6, -19, true], [6, -19, false]],
  cottages: [[-28, -16, Math.PI / 2], [27, -4, -Math.PI / 2], [24, 22, -Math.PI / 2]],
  stable: { x: 22, z: -27.5 },
  paddock: { x0: 13, x1: 31, z0: -25, z1: -13.5 },
  sleigh: { x: -14, z: -20, rot: 0.55 },
  arch: { x: 0, z: 40 },
  snowman: { x: 5.2, z: 21.5 },
  pines: [[-13, 25, 4.2], [14, 27, 4.8], [19, 9, 3.8], [12.5, -8, 4.4], [-20, -6.5, 4.6], [31, 10, 4.0], [-37, 15, 4.4], [-22, 28, 4.0], [33.5, -7, 4.2], [-9, 36, 3.4], [9.5, 37, 3.8]],
};
const WS = { cx: 0, cz: -31, W: 16, D: 10, H: 4.4, zf: -26, zb: -36, doorHalf: 1.7, doorH: 3.4, roofH: 4.2 };
/** Building footprints (x, z, halfX, halfZ, roofY): falling snow, ground mist and scattered mounds stay out of interiors. */
const ROOFS = [
  [WS.cx, WS.cz, WS.W / 2, WS.D / 2, 7.6],
  ...LAYOUT.cottages.map(([x, z]) => [x, z, 3.0, 3.5, 5.0]),
  [LAYOUT.stable.x, LAYOUT.stable.z, 5.5, 2.5, 3.6],
];
const inBuilding = (x, z, m = 0) => ROOFS.some((r) => Math.abs(x - r[0]) < r[2] + m && Math.abs(z - r[1]) < r[3] + m);
/* TSL twin of inBuilding(): 1.0 where a point is inside a footprint and below its roof. Snow and sparkles share it. */
const uRoofBox = uniformArray(ROOFS.map((r) => new THREE.Vector4(r[0], r[1], r[2], r[3])));
const uRoofTop = uniformArray(ROOFS.map((r) => r[4]));
const roofInside = Fn(([wp]) => {
  const inside = float(0.0).toVar();
  Loop(5, ({ i }) => {
    const q = uRoofBox.element(i);
    const hit = abs(wp.x.sub(q.x)).lessThan(q.z).and(abs(wp.z.sub(q.y)).lessThan(q.w)).and(wp.y.lessThan(uRoofTop.element(i)));
    inside.assign(max(inside, select(hit, float(1.0), float(0.0))));
  });
  return inside;
});

/* ═══════════════════════════ colliders ═══════════════════════════ */
const colliders = [];           // {t:0,x,z,r} circle | {t:1,x,z,hw,hd,c,s} oriented box
function addCircle(x, z, r, ref = null, h = 5) { const c = { t: 0, x, z, r, ref, h }; colliders.push(c); return c; }
function addBox(x, z, hw, hd, rot = 0, h = 5) { const c = { t: 1, x, z, hw, hd, c: Math.cos(rot), s: Math.sin(rot), h }; colliders.push(c); return c; }
/** Push a circle of radius `rad` at p out of every collider. */
function resolve(p, rad) {
  for (let it = 0; it < 3; it++) {
    for (const c of colliders) {
      if (c.door && doors.k > 0.55) continue;
      if (c.ref) { c.x = c.ref.x; c.z = c.ref.z; }
      const dx = p.x - c.x, dz = p.z - c.z;
      if (c.t === 0) {
        const rr = c.r + rad, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-9) { const d = Math.sqrt(d2); p.x = c.x + (dx / d) * rr; p.z = c.z + (dz / d) * rr; }
      } else {
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        const qx = clamp(lx, -c.hw, c.hw), qz = clamp(lz, -c.hd, c.hd);
        const ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
        if (d2 >= rad * rad) continue;
        let nx, nz, push;
        if (d2 > 1e-9) { const d = Math.sqrt(d2); nx = ex / d; nz = ez / d; push = rad - d; }
        else {
          const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
          if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; push = px + rad; } else { nx = 0; nz = Math.sign(lz) || 1; push = pz + rad; }
        }
        const lx2 = lx + nx * push, lz2 = lz + nz * push;
        p.x = c.x + lx2 * c.c + lz2 * c.s; p.z = c.z - lx2 * c.s + lz2 * c.c;
      }
    }
  }
}

/* ═══════════════════════════ shared registries ═══════════════════════════ */
const interactables = [];
const addInteract = (it) => { interactables.push(it); return it; };
const lamps = [];
const smokeEmitters = [];
const bulbPos = [], bulbCol = [], bulbPh = [], bulbGrp = [], wirePts = [];
const BULB_COLORS = [[1.0, 0.16, 0.12], [1.0, 0.72, 0.2], [0.2, 1.0, 0.35], [0.25, 0.5, 1.0], [1.0, 0.86, 0.6]];
function addBulb(x, y, z, color, phase, group = 0) {
  bulbPos.push(x, y, z); bulbCol.push(color[0], color[1], color[2]); bulbPh.push(phase); bulbGrp.push(group);
}
let bulbCount = 0;
function stringLights(ax, ay, az, bx, by, bz, sag = 0.6, spacing = 0.5) {
  const len = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(2, Math.round(len / spacing));
  let px = ax, py = ay, pz = az;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = lerp(ax, bx, t), y = lerp(ay, by, t) - sag * 4 * t * (1 - t), z = lerp(az, bz, t);
    wirePts.push(px, py, pz, x, y, z); px = x; py = y; pz = z;
    if (i < n) addBulb(x, y - 0.07, z, BULB_COLORS[bulbCount++ % 5], rnd(), 0);
  }
}

/* ═══════════════════════════ small builders ═══════════════════════════ */
function icicle(x, y, z) {
  const len = R(0.25, 0.85), r = R(0.035, 0.06);
  put(MAT.icicle, cone(r, len, 5), M4(x, y - len / 2, z, Math.PI, 0, 0), true);
}
function gableRoof(cx, cz, W, D, H, roofH, over, overZ, hexRoof, snowT = 0.4) {
  const pa = Math.atan2(roofH, W / 2), run = W / 2 + over, slope = run / Math.cos(pa), len = D + overZ * 2;
  for (const s of [-1, 1]) {
    const mx = cx + (s * run) / 2, my = H + roofH - (run / 2) * Math.tan(pa), rz = -s * pa;
    putC(hexRoof, box(slope, 0.2, len), M4(mx, my, cz, 0, 0, rz));
    const nx = s * Math.sin(pa), ny = Math.cos(pa), off = 0.1 + snowT / 2;
    put(MAT.snow, box(slope + 0.3, snowT, len + 0.3), M4(mx + nx * off, my + ny * off, cz, 0, 0, rz));
  }
  put(MAT.snow, cap(0.36, len + 0.1, 5, 10), M4(cx, H + roofH + 0.3, cz, Math.PI / 2, 0, 0));
  return { pa, run, eaveY: H + roofH - run * Math.tan(pa) };
}
/** Framed, glowing window with shutters, a snowy sill, a halo and a pool of light on the snow. */
function win(x, y, z, rotY, w, h, decal = true) {
  withTransform(M4(x, y, z, 0, rotY, 0), () => {
    putC(0x3a2414, box(w + 0.26, h + 0.26, 0.2));
    put(MAT.glass, plane(w, h), M4(0, 0, 0.105));
    putC(0x3a2414, box(0.07, h, 0.05), M4(0, 0, 0.125));
    putC(0x3a2414, box(w, 0.07, 0.05), M4(0, 0, 0.125));
    put(MAT.snow, box(w + 0.5, 0.14, 0.34), M4(0, -h / 2 - 0.1, 0.1));
    for (const s of [-1, 1]) putC(0x7a1f1f, box(0.32, h + 0.12, 0.06), M4(s * (w / 2 + 0.3), 0, 0.06));
  });
  const nx = Math.sin(rotY), nz = Math.cos(rotY);
  halo(x + nx * 0.35, y, z + nz * 0.35, Math.max(w, h) * 2.4, 0xff9a45, 0.4);
  if (decal) {
    const g = plane(w + 2.4, 4.4); g.rotateX(-Math.PI / 2); g.translate(0, 0.035, 2.3);
    put(MAT.decal, g, M4(x, 0, z, 0, rotY, 0), true);
  }
}
function wallLantern(x, y, z, rotY) {
  withTransform(M4(x, y, z, 0, rotY, 0), () => {
    putC(0x1b1e26, box(0.05, 0.05, 0.3), M4(0, 0.24, -0.12));
    putC(0x1b1e26, cyl(0.13, 0.1, 0.06, 6), M4(0, 0.16, 0));
    put(MAT.glass, cyl(0.1, 0.085, 0.26, 6), M4(0, 0, 0));
    putC(0x1b1e26, cone(0.15, 0.12, 6), M4(0, 0.22, 0));
  });
  const nx = Math.sin(rotY), nz = Math.cos(rotY);
  return halo(x + nx * 0.12, y, z + nz * 0.12, 1.9, 0xffa550, 0.75);
}
const GIFT_HEX = [0xc62828, 0x1e7a3a, 0x1f5fbf, 0xe0a21a, 0x7b3fb5, 0xf2f2f2, 0xd94f8a, 0x0f8a8a];
const RIB_HEX = [0xffd24a, 0xffffff, 0xc62828, 0x1e7a3a];
function giftLocal(w, h, d, wi, ri) {
  const rw = Math.min(w, d) * 0.17;
  putC(GIFT_HEX[wi], box(w, h, d), M4(0, h / 2, 0));
  putC(RIB_HEX[ri], box(rw, h + 0.014, d + 0.014), M4(0, h / 2, 0));
  putC(RIB_HEX[ri], box(w + 0.014, h + 0.014, rw), M4(0, h / 2, 0));
  putC(RIB_HEX[ri], sph(rw * 0.55, 8, 6), M4(-rw * 0.5, h + rw * 0.3, 0, 0, 0, 0.5, 1.1, 0.55, 0.75));
  putC(RIB_HEX[ri], sph(rw * 0.55, 8, 6), M4(rw * 0.5, h + rw * 0.3, 0, 0, 0, -0.5, 1.1, 0.55, 0.75));
  putC(RIB_HEX[ri], sph(rw * 0.3, 6, 5), M4(0, h + rw * 0.25, 0));
}
function gift(x, y, z, w, h, d, rotY, tilt = 0) {
  const wi = Math.floor(rnd() * GIFT_HEX.length), ri = Math.floor(rnd() * RIB_HEX.length);
  withTransform(M4(x, y, z, tilt ? R(-tilt, tilt) : 0, rotY, tilt ? R(-tilt, tilt) : 0), () => giftLocal(w, h, d, wi, ri));
}
function giftPile(cx, cz, n, rad, collide = true, y = 0) {
  let count = n, r = rad, layerY = y;
  while (count > 0) {
    const inLayer = Math.min(count, Math.max(1, Math.round(rad * 3.2)));
    for (let i = 0; i < inLayer; i++) {
      const a = (i / inLayer) * TAU + R(0, 0.8), rr = inLayer === 1 ? 0 : r * Math.sqrt(R(0.05, 1)) * 0.85;
      gift(cx + Math.cos(a) * rr, layerY, cz + Math.sin(a) * rr, R(0.45, 0.95), R(0.35, 0.8), R(0.45, 0.95), R(0, TAU), layerY > y ? 0.12 : 0);
    }
    layerY += 0.62; count -= inLayer; r *= 0.62;
  }
  if (collide) addCircle(cx, cz, rad + 0.25, null, 1.8);
}
function sack(x, y, z, r) {
  putC(0x7b4a2b, sph(r, 14, 10), M4(x, y + r * 0.82, z, 0, 0, 0, 1, 0.86, 1));
  putC(0x5a3419, tor(r * 0.34, r * 0.07, 6, 14), M4(x, y + r * 1.6, z, Math.PI / 2, 0, 0));
  putC(0x7b4a2b, cyl(r * 0.2, r * 0.36, r * 0.3, 10), M4(x, y + r * 1.72, z));
}
function toyBlocks(x, y, z) {
  const cols = [0xd32f2f, 0x1976d2, 0xfbc02d, 0x388e3c, 0x8e24aa];
  for (let i = 0; i < 6; i++) putC(pick(cols), box(0.2, 0.2, 0.2), M4(x + R(-0.6, 0.6), y + 0.1 + (i > 3 ? 0.2 : 0), z + R(-0.25, 0.25), 0, R(0, 1.5), 0));
}
function teddy(x, y, z) {
  const c = 0xb07a45;
  putC(c, sph(0.2, 10, 8), M4(x, y + 0.2, z)); putC(c, sph(0.15, 10, 8), M4(x, y + 0.5, z));
  for (const s of [-1, 1]) {
    putC(c, sph(0.06, 6, 5), M4(x + s * 0.11, y + 0.63, z)); putC(c, sph(0.075, 6, 5), M4(x + s * 0.2, y + 0.3, z + 0.05));
    putC(c, sph(0.085, 6, 5), M4(x + s * 0.13, y + 0.08, z + 0.14));
  }
  putC(0x2a1a10, sph(0.035, 6, 5), M4(x, y + 0.48, z + 0.14));
}
function toyTrain(x, y, z) {
  putC(0xc62828, box(0.5, 0.2, 0.24), M4(x, y + 0.2, z)); putC(0x1565c0, box(0.22, 0.22, 0.26), M4(x - 0.14, y + 0.4, z));
  putC(0x212121, cyl(0.05, 0.05, 0.16, 8), M4(x + 0.14, y + 0.38, z)); putC(0xfbc02d, cone(0.07, 0.1, 8), M4(x + 0.28, y + 0.2, z, 0, 0, -Math.PI / 2));
  for (const s of [-1, 1]) for (const wx of [-0.15, 0.15]) putC(0x212121, cyl(0.08, 0.08, 0.04, 10), M4(x + wx, y + 0.08, z + s * 0.13, Math.PI / 2, 0, 0));
  const wc = [0x2e7d32, 0xf9a825];
  for (let i = 0; i < 2; i++) {
    const wx = x - 0.55 - i * 0.42;
    putC(wc[i], box(0.34, 0.16, 0.24), M4(wx, y + 0.19, z));
    for (const s of [-1, 1]) putC(0x212121, cyl(0.07, 0.07, 0.04, 10), M4(wx, y + 0.07, z + s * 0.13, Math.PI / 2, 0, 0));
  }
}
function rocket(x, y, z) {
  putC(0xf4f6fb, cyl(0.1, 0.1, 0.45, 10), M4(x, y + 0.3, z)); putC(0xd32f2f, cone(0.1, 0.24, 10), M4(x, y + 0.645, z));
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; putC(0xd32f2f, box(0.03, 0.2, 0.14), M4(x + Math.cos(a) * 0.12, y + 0.13, z + Math.sin(a) * 0.12, 0, -a, 0)); }
}
function nutcracker(x, y, z, s = 1) {
  putC(0xc62828, cyl(0.09 * s, 0.1 * s, 0.34 * s, 8), M4(x, y + 0.17 * s, z)); putC(0x212121, cyl(0.05 * s, 0.05 * s, 0.16 * s, 8), M4(x, y + 0.08 * s, z));
  putC(0xe8b990, sph(0.085 * s, 8, 6), M4(x, y + 0.42 * s, z)); putC(0x212121, cyl(0.09 * s, 0.09 * s, 0.12 * s, 8), M4(x, y + 0.55 * s, z));
  putC(0xfbc02d, sph(0.03 * s, 6, 5), M4(x, y + 0.63 * s, z));
}
function drum(x, y, z) {
  putC(0xc62828, cyl(0.16, 0.16, 0.2, 12), M4(x, y + 0.1, z)); putC(0xf4f6fb, cyl(0.165, 0.165, 0.02, 12), M4(x, y + 0.21, z));
  putC(0xfbc02d, tor(0.16, 0.012, 6, 14), M4(x, y + 0.1, z, Math.PI / 2, 0, 0));
}
function barrel(x, z) {
  putC(0x6a4628, cyl(0.33, 0.29, 0.85, 14), M4(x, 0.425, z));
  for (const y of [0.2, 0.65]) putC(0x1b1e26, tor(0.335, 0.022, 6, 16), M4(x, y, z, Math.PI / 2, 0, 0));
  put(MAT.snow, cyl(0.3, 0.33, 0.08, 14), M4(x, 0.89, z));
  addCircle(x, z, 0.42, null, 1.0);
}
function crate(x, z, s = 0.7, rot = 0) {
  putC(0x7a5632, box(s, s, s), M4(x, s / 2, z, 0, rot, 0));
  for (const f of [0.2, 0.8]) putC(0x5a3d20, box(s + 0.03, 0.08, s + 0.03), M4(x, s * f, z, 0, rot, 0));
  put(MAT.snow, box(s * 0.95, 0.07, s * 0.95), M4(x, s + 0.03, z, 0, rot, 0));
  addCircle(x, z, s * 0.6, null, s + 0.2);
}
function woodpile(x, z, rot) {
  withTransform(M4(x, 0, z, 0, rot, 0), () => {
    const r = 0.09, len = 0.7;
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
      const lx = (i - (3 - row) / 2) * r * 2.05, ly = r + row * r * 1.78;
      putC(row % 2 ? 0x7a5632 : 0x6a4628, cyl(r, r, len, 7), M4(lx, ly, 0, Math.PI / 2, 0, 0));
      putC(0xc9a36b, cyl(r * 0.8, r * 0.8, 0.012, 7), M4(lx, ly, len / 2 + 0.004, Math.PI / 2, 0, 0));
    }
    put(MAT.snow, box(0.72, 0.08, len * 0.9), M4(0, r * 2 + 2 * r * 1.78 + 0.03, 0));
  });
  addCircle(x, z, 0.55, null, 0.7);
}
function bench(x, z, rot) {
  withTransform(M4(x, 0, z, 0, rot, 0), () => {
    putC(0x8a6038, box(1.7, 0.08, 0.45), M4(0, 0.5, 0));
    putC(0x8a6038, box(1.7, 0.4, 0.07), M4(0, 0.85, -0.22, -0.15, 0, 0));
    for (const s of [-1, 1]) { putC(0x5a3b22, box(0.08, 0.5, 0.42), M4(s * 0.72, 0.25, 0)); putC(0x5a3b22, box(0.08, 0.55, 0.07), M4(s * 0.72, 0.72, -0.22)); }
    put(MAT.snow, box(1.6, 0.09, 0.4), M4(0, 0.58, 0));
  });
  addBox(x, z, 0.9, 0.35, rot, 1.1);
}
function mailbox(x, z, rot) {
  withTransform(M4(x, 0, z, 0, rot, 0), () => {
    putC(0x4c2f1b, box(0.12, 1.15, 0.12), M4(0, 0.575, 0));
    putC(0xc81e2b, box(0.46, 0.34, 0.66), M4(0, 1.3, 0));
    putC(0xc81e2b, cyl(0.23, 0.23, 0.66, 12), M4(0, 1.47, 0, Math.PI / 2, 0, 0));
    putC(0xffc247, box(0.3, 0.04, 0.02), M4(0, 1.33, 0.335));
    putC(0xffc247, box(0.03, 0.22, 0.05), M4(0.26, 1.42, 0.1));
    put(MAT.snow, box(0.44, 0.07, 0.62), M4(0, 1.71, 0));
  });
  addCircle(x, z, 0.35, null, 1.8);
}
function mound(x, z, s = 1) {
  put(MAT.snow, sph(R(0.6, 1.4) * s, 18, 10), M4(x, 0, z, 0, R(0, TAU), 0, 1, R(0.22, 0.36), R(0.7, 1.3)));
}

/* ═══════════════════════════ candy-cane lamp posts ═══════════════════════════ */
const coneGeo = new THREE.ConeGeometry(2.1, 3.5, 24, 1, true);
function makeConeMat() {
  const uOpacity = uniform(0);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  m.colorNode = (() => {
    const rim = abs(dot(normalize(normalView), normalize(positionView.negate())));
    return vec3(1.0, 0.6, 0.28).mul(pow(uv().y, 1.7)).mul(rim).mul(rim).mul(uOpacity);
  })();
  m.userData.uOpacity = uOpacity;
  return m;
}
function lampPost(x, z, lit) {
  put(MAT.snow, sph(0.42, 12, 8), M4(x, 0, z, 0, 0, 0, 1, 0.32, 1));
  putC(0xe9ecf2, cyl(0.2, 0.25, 0.26, 14), M4(x, 0.13, z));
  put(MAT.stripe, scaleV(cyl(0.085, 0.085, 3.0, 12, true), 5), M4(x, 1.76, z));
  for (const y of [0.5, 2.95]) putC(0xd3192b, tor(0.1, 0.035, 8, 16), M4(x, y, z, Math.PI / 2, 0, 0));
  putC(0x1b1e26, cyl(0.06, 0.17, 0.14, 6), M4(x, 3.33, z));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; putC(0x1b1e26, box(0.022, 0.4, 0.022), M4(x + Math.cos(a) * 0.165, 3.6, z + Math.sin(a) * 0.165)); }
  putC(0x1b1e26, cyl(0.19, 0.19, 0.03, 6), M4(x, 3.82, z));
  putC(0x8c1c22, cone(0.29, 0.24, 6), M4(x, 3.95, z));
  put(MAT.snow, cone(0.24, 0.2, 6), M4(x, 4.0, z));
  put(MAT.gold, sph(0.045, 8, 6), M4(x, 4.1, z));

  const glassMat = new THREE.MeshBasicNodeMaterial({ color: 0x241c14, fog: false });
  const glass = new THREE.Mesh(cyl(0.165, 0.135, 0.4, 6), glassMat);
  glass.position.set(x, 3.6, z); scene.add(glass);
  const light = new THREE.PointLight(0xffb469, 0, 17, 2);
  light.position.set(x, 3.5, z); scene.add(light);
  const haloS = halo(x, 3.6, z, 2.9, 0xffa550, 0.85);
  const coneMat = makeConeMat();
  const coneM = new THREE.Mesh(coneGeo, coneMat);
  coneM.position.set(x, 1.75, z); coneM.renderOrder = 2; scene.add(coneM);

  const L = { x, z, lit: false, k: 0, light, glassMat, halo: haloS, coneMat, base: 34, seed: rnd() * 10 };
  lamps.push(L);
  addCircle(x, z, 0.3, null, 4.2);
  addInteract({
    kind: 'lamp', lamp: L, pos: new THREE.Vector3(x, 1.5, z), seg: { x, z, y0: 0.2, y1: 3.9, r: 0.45 }, range: 9, near: 2.7,
    prompt: () => (L.lit ? 'Click / E — snuff the lamp' : 'Click / E — light the lamp'),
    act: () => toggleLamp(L, true),
  });
  if (lit) toggleLamp(L, false);
  return L;
}

/* ═══════════════════════════ Santa's workshop ═══════════════════════════ */
const doors = { L: new THREE.Group(), R: new THREE.Group(), k: 0, target: 0, manual: false };
const WS_LIGHTS = {};
const interiorElfPath = [[-4, -33.2], [3.5, -32.5], [2.5, -28.4], [-3, -28.8]];

function buildDoorLeaf(side) {
  const w = WS.doorHalf - 0.02, h = WS.doorH - 0.06, n = 5, pw = w / n, parts = [];
  for (let i = 0; i < n; i++) parts.push(P(box(pw - 0.02, h, 0.11), i % 2 ? 0x6d4526 : 0x7a5230, M4(-side * pw * (i + 0.5), h / 2 + 0.03, 0)));
  for (const by of [0.45, h - 0.45]) parts.push(P(box(w - 0.12, 0.2, 0.06), 0x40260f, M4((-side * w) / 2, by, 0.08)));
  parts.push(P(box(Math.hypot(w - 0.3, h - 1.2), 0.16, 0.05), 0x40260f, M4((-side * w) / 2, h / 2, 0.075, 0, 0, side * Math.atan2(h - 1.2, w - 0.3))));
  for (const hy of [0.5, h - 0.5]) parts.push(P(box(0.34, 0.1, 0.03), 0x15171c, M4(-side * 0.2, hy, 0.1)));
  parts.push(P(tor(0.12, 0.028, 8, 16), 0xffc247, M4(-side * (w - 0.3), h * 0.47, 0.12)));
  parts.push(P(sph(0.05, 8, 6), 0xffc247, M4(-side * (w - 0.3), h * 0.47 + 0.12, 0.1)));
  if (side < 0) {
    parts.push(P(tor(0.3, 0.09, 8, 18), 0x1d6b3a, M4(w / 2, h * 0.74, 0.12)));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; parts.push(P(sph(0.045, 6, 5), 0xd3192b, M4(w / 2 + Math.cos(a) * 0.3, h * 0.74 + Math.sin(a) * 0.3, 0.2))); }
    parts.push(P(sph(0.07, 6, 5), 0xd3192b, M4(w / 2, h * 0.74 - 0.3, 0.2)));
  }
  const g = new THREE.Group();
  g.add(vcMesh(parts));
  g.position.set(WS.cx + side * WS.doorHalf, 0, WS.zf);
  scene.add(g);
  return g;
}

function buildWorkshop() {
  const { cx, cz, W, D, H, zf, zb, doorHalf, doorH, roofH } = WS;
  const lr = 0.24, pitch = 0.48, rows = 9, e = 0.32, x0 = cx - W / 2, x1 = cx + W / 2;
  const log = (len, x, y, z, alongX, c) => putC(c, cyl(lr, lr, len, 10), M4(x, y, z, alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0));
  const endCap = (x, y, z, alongX) => putC(0xa07a4c, cyl(lr * 0.86, lr * 0.86, 0.03, 10), M4(x, y, z, alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0));

  /* log walls */
  for (let k = 0; k < rows; k++) {
    const y = lr + k * pitch, c = k % 2 ? 0x5c3b22 : 0x4c2f1b;
    if (y - lr < doorH - 0.05) {
      const a0 = x0 - e, a1 = cx - doorHalf - 0.24, b0 = cx + doorHalf + 0.24, b1 = x1 + e;
      log(a1 - a0, (a0 + a1) / 2, y, zf, true, c); log(b1 - b0, (b0 + b1) / 2, y, zf, true, c);
    } else log(W + 2 * e, cx, y, zf, true, c);
    log(W + 2 * e, cx, y, zb, true, c);
    log(D + 2 * e, x0, y, cz, false, c); log(D + 2 * e, x1, y, cz, false, c);
    for (const ex of [x0 - e, x1 + e]) { endCap(ex, y, zf, true); endCap(ex, y, zb, true); }
    for (const ex of [x0, x1]) { endCap(ex, y, zf + e, false); endCap(ex, y, zb - e, false); }
  }
  /* gables */
  for (let k = 0; k < 12; k++) {
    const y = H + lr * 0.55 + k * pitch, half = (W / 2) * (1 - (y - H) / roofH) - 0.12;
    if (half < 0.45) break;
    log(half * 2, cx, y, zf, true, k % 2 ? 0x5c3b22 : 0x4c2f1b); log(half * 2, cx, y, zb, true, k % 2 ? 0x5c3b22 : 0x4c2f1b);
  }
  /* roof + snow + icicles */
  const rf = gableRoof(cx, cz, W, D, H, roofH, 1.0, 0.9, 0x3a2a26, 0.46);
  for (const s of [-1, 1]) {
    for (let z = zb - 0.8; z < zf + 0.8; z += R(0.22, 0.5)) icicle(cx + s * (rf.run - 0.05), rf.eaveY - 0.02, z);
    for (let t = 0.06; t < 1; t += R(0.03, 0.07)) icicle(cx + s * rf.run * t, H + roofH - rf.run * t * Math.tan(rf.pa) - 0.02, zf + 0.93);
  }
  /* chimney + stove pipe */
  putC(0x6d7480, box(1.3, 4.9, 1.3), M4(cx + 4.6, 7.45, cz - 2.2));
  for (let i = 0; i < 6; i++) putC(0x565c68, box(1.36, 0.08, 1.36), M4(cx + 4.6, 5.6 + i * 0.75, cz - 2.2));
  putC(0x4a505c, box(1.62, 0.28, 1.62), M4(cx + 4.6, 10.0, cz - 2.2));
  put(MAT.snow, box(1.72, 0.24, 1.72), M4(cx + 4.6, 10.24, cz - 2.2));
  putC(0x0a0a0c, box(0.72, 0.26, 0.72), M4(cx + 4.6, 10.25, cz - 2.2));
  smokeEmitters.push([cx + 4.6, 10.5, cz - 2.2, 1.0]);
  putC(0x1b1e26, cyl(0.17, 0.17, 2.0, 10), M4(cx - 5.0, 7.3, cz + 1.6));
  putC(0x1b1e26, cone(0.3, 0.22, 10), M4(cx - 5.0, 8.42, cz + 1.6));
  smokeEmitters.push([cx - 5.0, 8.5, cz + 1.6, 0.55]);

  /* door frame, leaves, deck */
  for (const s of [-1, 1]) putC(0x3d2716, box(0.26, doorH + 0.1, 0.6), M4(cx + s * (doorHalf + 0.13), (doorH + 0.1) / 2, zf));
  putC(0x3d2716, box(2 * doorHalf + 0.8, 0.32, 0.6), M4(cx, doorH + 0.16, zf));
  doors.L = buildDoorLeaf(-1); doors.R = buildDoorLeaf(1);
  putC(0x6b4a2c, box(5.4, 0.14, 1.9), M4(cx, 0.07, zf + 1.0));
  for (const s of [-1, 1]) put(MAT.snow, box(0.7, 0.12, 1.7), M4(cx + s * 2.45, 0.17, zf + 1.0));

  /* windows */
  win(cx - 5.1, 2.35, zf + 0.2, 0, 1.6, 1.5); win(cx + 5.1, 2.35, zf + 0.2, 0, 1.6, 1.5);
  win(x1 + 0.2, 2.35, cz, Math.PI / 2, 1.6, 1.5, false); win(x0 - 0.2, 2.35, cz, -Math.PI / 2, 1.6, 1.5, false);

  /* sign, wreath, lanterns, eave lights */
  putC(0x3a2414, box(5.1, 1.05, 0.12), M4(cx, 4.05, zf + 0.36));
  { const m = signMesh(textTex('SANTA’S WORKSHOP', { w: 1024, h: 200, font: 'bold 86px Georgia, "Times New Roman", serif', sub: 'North Pole  ·  Est. 1823', subFont: '30px Georgia, "Times New Roman", serif' }), 4.9, 0.9, 0.34);
    m.position.set(cx, 4.05, zf + 0.43); scene.add(m); }
  putC(0x1d6b3a, tor(0.62, 0.17, 8, 22), M4(cx, 6.2, zf + 0.34));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; putC(0xd3192b, sph(0.06, 6, 5), M4(cx + Math.cos(a) * 0.62, 6.2 + Math.sin(a) * 0.62, zf + 0.5)); }
  putC(0xd3192b, sph(0.15, 8, 6), M4(cx, 5.58, zf + 0.52, 0, 0, 0, 1.5, 0.8, 0.7));
  wallLantern(cx - 2.8, 2.75, zf + 0.5, 0); wallLantern(cx + 2.8, 2.75, zf + 0.5, 0);
  stringLights(cx - 8.9, rf.eaveY - 0.1, zf + 0.95, cx + 8.9, rf.eaveY - 0.1, zf + 0.95, 0.55, 0.42);

  /* interior */
  putC(0x5a3b22, box(W - 0.5, 0.08, D - 0.5), M4(cx, 0.04, cz));
  putC(0x4a2f1b, box(W, 0.14, D), M4(cx, H + 0.05, cz));
  for (const z of [-34.6, -32.6, -30.6, -28.6, -27.0]) putC(0x3d2716, box(W - 0.6, 0.28, 0.3), M4(cx, H - 0.16, z));
  /* workbench + toys */
  const bz = zb + 1.15;
  putC(0x8a5f36, box(8.6, 0.14, 1.5), M4(cx - 1, 1.0, bz));
  putC(0x6b4a2c, box(8.2, 0.08, 1.2), M4(cx - 1, 0.4, bz));
  for (const lx of [-5.1, -1, 3.1]) for (const lz of [-0.6, 0.6]) putC(0x5a3b22, box(0.14, 0.95, 0.14), M4(cx + lx, 0.475, bz + lz));
  toyBlocks(cx - 3.6, 1.07, bz); teddy(cx - 2.2, 1.07, bz); toyTrain(cx - 0.4, 1.07, bz); rocket(cx + 1.3, 1.07, bz); nutcracker(cx + 2.2, 1.07, bz, 1.2); drum(cx + 2.9, 1.07, bz);
  /* shelves */
  for (const sy of [2.2, 3.0]) {
    putC(0x6b4a2c, box(7.2, 0.08, 0.42), M4(cx - 1, sy, zb + 0.45));
    for (let i = 0; i < 7; i++) {
      const sx = cx - 4.2 + i * 1.05, k = Math.floor(rnd() * 4);
      if (k === 0) gift(sx, sy + 0.04, zb + 0.47, 0.42, 0.34, 0.34, R(-0.3, 0.3));
      else if (k === 1) nutcracker(sx, sy + 0.04, zb + 0.47, 0.9);
      else if (k === 2) drum(sx, sy + 0.04, zb + 0.47);
      else putC(pick([0xd32f2f, 0x1976d2, 0xfbc02d, 0x388e3c]), sph(0.16, 10, 8), M4(sx, sy + 0.2, zb + 0.47));
    }
  }
  /* sack, gifts, rug, hearth */
  sack(cx - 5.6, 0.08, cz + 0.8, 1.15);
  gift(cx - 5.6, 1.9, cz + 0.8, 0.6, 0.5, 0.6, 0.4); gift(cx - 4.6, 0.08, cz + 1.9, 0.7, 0.55, 0.7, 1.0); gift(cx - 6.5, 0.08, cz + 2.0, 0.6, 0.45, 0.6, 0.2);
  giftPile(cx + 5.4, cz - 0.4, 9, 1.45, true, 0.08);
  {
    const n = 10, pw = (W - 0.3) / n, tones = [0x3d2a1a, 0x35241a, 0x44301f, 0x3a2818];
    for (let i = 0; i < n; i++) putC(tones[i % 4], box(pw - 0.02, 0.05, D - 0.3), M4(cx - (W - 0.3) / 2 + pw * (i + 0.5), 0.035, cz));
  }
  putC(0x8c1c22, cyl(2.6, 2.6, 0.03, 36), M4(cx, 0.1, cz + 1.0));
  putC(0xd9a520, tor(2.2, 0.06, 6, 40), M4(cx, 0.105, cz + 1.0, Math.PI / 2, 0, 0));
  putC(0x6d7480, box(2.3, 2.0, 1.0), M4(cx + 5.6, 1.0, zb + 0.6));
  putC(0x4a505c, box(2.6, 0.2, 1.2), M4(cx + 5.6, 2.1, zb + 0.6));
  putC(0x0c0c0e, box(1.5, 1.05, 0.1), M4(cx + 5.6, 0.62, zb + 1.09));
  put(MAT.fire, box(1.2, 0.55, 0.08), M4(cx + 5.6, 0.45, zb + 1.13));
  putC(0x3d2716, cyl(0.09, 0.09, 1.2, 8), M4(cx + 5.6, 0.28, zb + 1.2, 0, 0, Math.PI / 2));
  WS_LIGHTS.fireHalo = halo(cx + 5.6, 0.6, zb + 1.5, 2.2, 0xff7a2a, 0.36);

  /* exterior clutter */
  barrel(cx - 7.2, zf + 1.0); barrel(cx - 6.5, zf + 1.5); crate(cx + 7.0, zf + 1.1, 0.8, 0.3); crate(cx + 7.1, zf + 1.9, 0.55, 0.8);
  for (const [mx, mz] of [[x0 - 1.2, zf + 1.4], [x1 + 1.6, zf + 0.8], [x0 - 1.0, zb - 1.0], [x1 + 1.4, zb - 0.6], [x0 + 3, zf + 2.2], [x1 - 2.5, zf + 2.4]]) mound(mx, mz);

  /* lights */
  const ceil = new THREE.PointLight(0xffc98a, 130, 10.5, 2); ceil.position.set(cx, 3.5, cz - 1.4); scene.add(ceil);
  const fire = new THREE.PointLight(0xff7a2e, 22, 7.5, 2); fire.position.set(cx + 5.6, 1.6, zb + 2.4); scene.add(fire);
  const spot = new THREE.SpotLight(0xffc27a, 150, 30, 0.7, 0.55, 2);
  spot.position.set(cx, 3.95, cz + 1.2); spot.target.position.set(cx, 0, zf + 7.5);
  spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.4; spot.shadow.camera.far = 30; spot.shadow.bias = -0.0015; spot.shadow.normalBias = 0.03;
  scene.add(spot, spot.target);
  WS_LIGHTS.ceil = ceil; WS_LIGHTS.fire = fire; WS_LIGHTS.spot = spot;
  optionalLights.push(ceil, fire);

  /* colliders */
  addBox(cx - 4.85, zf, 3.15, 0.35); addBox(cx + 4.85, zf, 3.15, 0.35);
  addBox(x0, cz, 0.35, D / 2); addBox(x1, cz, 0.35, D / 2); addBox(cx, zb, W / 2, 0.35);
  addBox(cx, zf, doorHalf, 0.3).door = true;
  addBox(cx - 1, bz, 4.4, 0.85); addCircle(cx - 5.6, cz + 0.8, 1.25); addBox(cx + 5.6, zb + 0.6, 1.25, 0.6);

  addInteract({
    kind: 'door', pos: new THREE.Vector3(cx, 1.8, zf), r: 2.1, range: 14, near: 5.5,
    prompt: () => (doors.target > 0.5 ? 'Click / E — close the workshop doors' : 'Click / E — open the workshop doors'),
    act: () => toggleDoor(),
  });
}

/* ═══════════════════════════ cottages ═══════════════════════════ */
function cottage(x, z, rot) {
  const W = 7, D = 6, lr = 0.21, pitch = 0.42, rows = 7, H = rows * pitch, roofH = 2.5, over = 0.75, overZ = 0.7;
  const zf = D / 2, zb = -D / 2, dx0 = -2.2, dx1 = -1.0, dH = 2.1, e = 0.25;
  const T = M4(x, 0, z, 0, rot, 0);
  let gp;
  withTransform(T, () => {
    const logX = (xa, xb, y, zz, c) => putC(c, cyl(lr, lr, xb - xa, 10), M4((xa + xb) / 2, y, zz, 0, 0, Math.PI / 2));
    for (let k = 0; k < rows; k++) {
      const y = lr + k * pitch, c = k % 2 ? 0x5c3b22 : 0x4f321d;
      if (y - lr < dH - 0.05) { logX(-W / 2 - e, dx0 - 0.2, y, zf, c); logX(dx1 + 0.2, W / 2 + e, y, zf, c); }
      else logX(-W / 2 - e, W / 2 + e, y, zf, c);
      logX(-W / 2 - e, W / 2 + e, y, zb, c);
      for (const s of [-1, 1]) putC(c, cyl(lr, lr, D + 2 * e, 10), M4((s * W) / 2, y, 0, Math.PI / 2, 0, 0));
    }
    for (let k = 0; k < 8; k++) {
      const y = H + lr * 0.5 + k * pitch, half = (W / 2) * (1 - (y - H) / roofH) - 0.08;
      if (half < 0.35) break;
      logX(-half, half, y, zf, k % 2 ? 0x5c3b22 : 0x4f321d); logX(-half, half, y, zb, k % 2 ? 0x5c3b22 : 0x4f321d);
    }
    const rf = gableRoof(0, 0, W, D, H, roofH, over, overZ, 0x4a2a22, 0.4);
    for (const s of [-1, 1]) {
      for (let zz = zb - 0.6; zz < zf + 0.6; zz += R(0.25, 0.6)) icicle(s * (rf.run - 0.05), rf.eaveY - 0.02, zz);
      for (let t = 0.08; t < 1; t += R(0.05, 0.1)) icicle(s * rf.run * t, H + roofH - rf.run * t * Math.tan(rf.pa) - 0.02, zf + overZ + 0.03);
    }
    /* door */
    const dcx = (dx0 + dx1) / 2;
    putC(0x6d4526, box(1.2, dH, 0.1), M4(dcx, dH / 2, zf + 0.02));
    for (const s of [-1, 1]) putC(0x3d2716, box(0.16, dH + 0.1, 0.34), M4(dcx + s * 0.68, (dH + 0.1) / 2, zf));
    putC(0x3d2716, box(1.7, 0.2, 0.34), M4(dcx, dH + 0.14, zf));
    putC(0xffc247, sph(0.05, 8, 6), M4(dcx + 0.4, 1.0, zf + 0.1));
    putC(0x1d6b3a, tor(0.24, 0.07, 8, 16), M4(dcx, 1.5, zf + 0.1));
    putC(0xd3192b, sph(0.06, 6, 5), M4(dcx, 1.27, zf + 0.17));
    putC(0x6b4a2c, box(1.7, 0.14, 0.8), M4(dcx, 0.07, zf + 0.55));
    put(MAT.snow, box(0.5, 0.1, 0.7), M4(dcx - 0.6, 0.16, zf + 0.55));
    /* windows */
    win(1.6, 1.75, zf + 0.17, 0, 1.4, 1.2);
    win(W / 2 + 0.17, 1.75, -0.4, Math.PI / 2, 1.2, 1.1);
    win(-W / 2 - 0.17, 1.75, 0.4, -Math.PI / 2, 1.2, 1.1, false);
    wallLantern(dx1 + 0.55, 2.0, zf + 0.3, 0);
    /* chimney */
    putC(0x6d7480, box(0.85, 2.7, 0.85), M4(-1.7, 4.85, -1.0));
    putC(0x4a505c, box(1.05, 0.18, 1.05), M4(-1.7, 6.2, -1.0));
    put(MAT.snow, box(1.12, 0.17, 1.12), M4(-1.7, 6.35, -1.0));
    putC(0x0a0a0c, box(0.46, 0.19, 0.46), M4(-1.7, 6.36, -1.0));
    smokeEmitters.push([...toWorld(-1.7, 6.6, -1.0).toArray(), 0.7]);
    /* clutter */
    barrel(W / 2 - 0.7, zf + 0.85);
    woodpile(W / 2 + 0.75, 0.6, Math.PI / 2);
    for (const [mx, mz] of [[-W / 2 - 0.9, zf + 0.9], [W / 2 + 1.2, zf + 1.6], [-W / 2 - 1.1, zb - 0.6], [0.5, zb - 1.0]]) mound(mx, mz, 0.8);
    gp = toWorld(dx0 - 1.5, 0, zf + 1.5);
  });
  giftPile(gp.x, gp.z, 3, 0.7);
  addBox(x, z, W / 2 + 0.3, D / 2 + 0.3, rot);
}

/* ═══════════════════════════ trees ═══════════════════════════ */
function pine(x, z, h, tiers = 5) {
  const trunkH = h * 0.13;
  putC(0x4a2e18, cyl(h * 0.035, h * 0.05, trunkH + 0.3, 8), M4(x, trunkH / 2, z));
  const step = (h - trunkH) / tiers, r0 = h * 0.3;
  for (let i = 0; i < tiers; i++) {
    const yb = trunkH + i * step, r = r0 * (1 - (i / tiers) * 0.82), hh = i === tiers - 1 ? step * 1.3 : step * 1.8;
    putC(i % 2 ? 0x0f3d2a : 0x134a32, cone(r, hh, 14), M4(x, yb + hh / 2, z, 0, i * 0.7, 0));
    put(MAT.snow, cyl(r * 0.1, r * 0.6, hh * 0.5, 14), M4(x, yb + hh * 0.73 + 0.03, z, 0, i * 0.7, 0));
    const nb = Math.max(5, Math.round(r * 7));
    for (let j = 0; j < nb; j++) {
      const a = (j / nb) * TAU + i * 0.9, f = 0.1 + 0.1 * ((j * 7) % 3) * 0.5, br = r * (1 - f) * 0.99;
      addBulb(x + Math.cos(a) * br, yb + hh * f, z + Math.sin(a) * br, BULB_COLORS[bulbCount++ % 5], rnd(), 0);
    }
  }
  addCircle(x, z, 0.45, null, h);
}
function starShape(ro, ri, n = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * TAU + Math.PI / 2, r = i % 2 ? ri : ro;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}
const treeState = { mode: 0, star: null, starMat: null, light: null, names: ['Twinkle', 'Chase', 'Steady', 'Off'] };
function bigTree(x, z, h) {
  const tiers = 7, trunkH = 1.6, r0 = 4.7, step = (h - trunkH) / tiers;
  put(MAT.snow, sph(1.6, 14, 8), M4(x, 0, z, 0, 0, 0, 1, 0.22, 1));
  putC(0x4a2e18, cyl(0.42, 0.62, trunkH + 0.4, 10), M4(x, trunkH / 2, z));
  for (let i = 0; i < tiers; i++) {
    const yb = trunkH + i * step, r = r0 * (1 - (i / tiers) * 0.86), hh = i === tiers - 1 ? step * 1.25 : step * 1.9;
    putC(i % 2 ? 0x0f3d2a : 0x134a32, cone(r, hh, 20), M4(x, yb + hh / 2, z, 0, i * 0.7, 0));
    put(MAT.snow, cyl(r * 0.1, r * 0.6, hh * 0.5, 20), M4(x, yb + hh * 0.73 + 0.04, z, 0, i * 0.7, 0));
    for (let ring = 0; ring < 2; ring++) {
      const f = ring === 0 ? 0.08 : 0.42, nb = Math.max(6, Math.round(r * (ring === 0 ? 8 : 6)));
      for (let j = 0; j < nb; j++) {
        const a = (j / nb) * TAU + i * 0.9 + ring * 0.4, br = r * (1 - f) * 0.99;
        addBulb(x + Math.cos(a) * br, yb + hh * f, z + Math.sin(a) * br, BULB_COLORS[bulbCount++ % 5], rnd(), 1);
      }
    }
  }
  /* golden garland */
  const pts = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120, y = trunkH + 0.5 + t * (h - trunkH - 1.4), r = r0 * (1 - 0.86 * ((y - trunkH) / (h - trunkH))) * 1.03 + 0.05, a = t * TAU * 5.5;
    pts.push(new THREE.Vector3(x + Math.cos(a) * r, y, z + Math.sin(a) * r));
  }
  putC(0xd9a520, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 0.07, 5), null);
  /* star */
  const sg = new THREE.ExtrudeGeometry(starShape(0.8, 0.36), { depth: 0.16, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
  sg.translate(0, 0, -0.08);
  treeState.starMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color().setRGB(3.0, 2.1, 0.8), fog: false });
  treeState.star = new THREE.Mesh(sg, treeState.starMat);
  treeState.star.position.set(x, h + 0.75, z); scene.add(treeState.star);
  treeState.starHalo = halo(x, h + 0.75, z, 6.5, 0xffc860, 0.85);
  treeState.light = new THREE.PointLight(0xffc37a, 80, 24, 2);
  treeState.light.position.set(x, 6.5, z); scene.add(treeState.light);
  optionalLights.push(treeState.light);
  addCircle(x, z, 3.6, null, h);
  giftPile(x + 2.3, z + 2.3, 6, 1.0, false); giftPile(x - 2.4, z + 2.2, 5, 0.95, false); giftPile(x + 0.1, z + 2.9, 4, 0.8, false);
  addInteract({
    kind: 'tree', pos: new THREE.Vector3(x, 4.5, z), r: 4.5, range: 20, near: 0,
    prompt: () => `Click / E — tree lights: ${treeState.names[(treeState.mode + 1) % 4]}`,
    act: () => { treeState.mode = (treeState.mode + 1) % 4; burst(new THREE.Vector3(x, h + 0.75, z), 26, { spark: true, speed: 3.2, life: 1.6, size: 0.34, up: 1.5 }); },
  });
}

/* ═══════════════════════════ frozen pond ═══════════════════════════ */
const POND = LAYOUT.pond;
function pondR(a) { return 9 + 1.1 * Math.sin(2 * a + 0.6) + 0.7 * Math.sin(3 * a + 2.0) + 0.3 * Math.sin(5 * a); }
function inPond(x, z) { const dx = x - POND.x, dz = z - POND.z; return Math.hypot(dx, dz) < pondR(Math.atan2(dz, dx)) - 0.2; }
function buildPond() {
  const N = 80, pos = [0, 0, 0], uv = [0, 0], rad = [0], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU, r = pondR(a), px = Math.cos(a) * r, pz = Math.sin(a) * r;
    pos.push(px, 0, pz); uv.push(px / 10, pz / 10); rad.push(1);
    if (i > 0) idx.push(0, i, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aRad', new THREE.Float32BufferAttribute(rad, 1));
  g.setIndex(idx); g.computeVertexNormals();
  const ice = new THREE.Mesh(g, MAT.ice);
  ice.position.set(POND.x, 0.045, POND.z); ice.receiveShadow = true; scene.add(ice);
  /* snow bank */
  const offs = [-0.2, 0.5, 1.35, 2.7], hs = [0.03, 0.38, 0.28, 0.0], M = offs.length, bp = [], bi = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU, r0 = pondR(a), wob = 0.8 + 0.5 * hash2(i % N, 7);
    for (let j = 0; j < M; j++) { const r = r0 + offs[j]; bp.push(Math.cos(a) * r, hs[j] * (j === 0 || j === M - 1 ? 1 : wob), Math.sin(a) * r); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) {
    const a = i * M + j, b = (i + 1) * M + j, c = i * M + j + 1, d = (i + 1) * M + j + 1;
    bi.push(a, b, c, b, d, c);
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  bg.setIndex(bi); bg.computeVertexNormals();
  const bank = new THREE.Mesh(bg, MAT.snow);
  bank.position.set(POND.x, 0, POND.z); bank.receiveShadow = true; scene.add(bank);
  /* rocks with snow caps */
  for (let i = 0; i < 6; i++) {
    const a = R(0, TAU), r = pondR(a) + R(1.6, 2.6), rx = POND.x + Math.cos(a) * r, rz = POND.z + Math.sin(a) * r, s = R(0.35, 0.75);
    putC(0x7a8294, new THREE.DodecahedronGeometry(s, 0), M4(rx, s * 0.45, rz, R(0, 1), R(0, 3), 0));
    put(MAT.snow, sph(s * 0.8, 8, 6), M4(rx, s * 0.85, rz, 0, 0, 0, 1, 0.4, 1));
    addCircle(rx, rz, s * 0.9);
  }
  bench(POND.x + 11.4, POND.z + 4.2, -Math.PI / 2 - 0.35);
  giftPile(POND.x + 9.4, POND.z + 7.6, 4, 0.9);
}

/* ═══════════════════════════ stable, paddock, sleigh ═══════════════════════════ */
function fence(x0, z0, x1, z1, gate = false) {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.3)), ang = Math.atan2(x1 - x0, z1 - z0);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = lerp(x0, x1, t), z = lerp(z0, z1, t);
    putC(0x5c3b22, box(0.17, 1.3, 0.17), M4(x, 0.65, z, 0, ang, 0));
    put(MAT.snow, box(0.23, 0.09, 0.23), M4(x, 1.33, z, 0, ang, 0));
  }
  for (const y of [0.5, 0.98]) putC(gate ? 0x7a5230 : 0x6d4a2b, box(0.09, 0.13, len), M4((x0 + x1) / 2, y, (z0 + z1) / 2, 0, ang, 0));
  if (gate) putC(0x4c2f1b, box(0.08, 0.12, Math.hypot(len, 0.8)), M4((x0 + x1) / 2, 0.74, (z0 + z1) / 2, Math.atan2(0.8, len), ang, 0));
  addBox((x0 + x1) / 2, (z0 + z1) / 2, 0.16, len / 2 + 0.1, ang, 1.4);
}
function buildStable() {
  const { x, z } = LAYOUT.stable, W = 11, D = 5, zf = D / 2, zb = -D / 2;
  let lp;
  withTransform(M4(x, 0, z), () => {
    putC(0x5a3a22, box(W, 2.7, 0.16), M4(0, 1.35, zb));
    for (let i = 0; i <= 10; i++) putC(0x4c2f1b, box(0.14, 2.7, 0.06), M4(-W / 2 + i * (W / 10), 1.35, zb + 0.1));
    for (const s of [-1, 1]) {
      putC(0x5a3a22, box(0.16, 2.6, D), M4((s * W) / 2, 1.3, 0));
      for (let i = 0; i <= 4; i++) putC(0x4c2f1b, box(0.06, 2.6, 0.14), M4(s * (W / 2 + 0.09), 1.3, -D / 2 + i * (D / 4)));
    }
    for (let i = 0; i < 4; i++) {
      const px = -W / 2 + i * (W / 3);
      putC(0x4c2f1b, box(0.26, 3.4, 0.26), M4(px, 1.7, zf));
    }
    putC(0x4c2f1b, box(W + 0.5, 0.28, 0.28), M4(0, 3.3, zf));
    const rise = 0.75, run = D + 1.3, ang = Math.atan2(rise, run), len = Math.hypot(rise, run);
    putC(0x3a2a26, box(W + 1.2, 0.18, len), M4(0, 3.15, 0.15, -ang, 0, 0));
    put(MAT.snow, box(W + 1.5, 0.38, len + 0.3), M4(0, 3.15 + 0.28 * Math.cos(ang), 0.15 + 0.28 * Math.sin(ang), -ang, 0, 0));
    for (let xx = -W / 2 - 0.5; xx < W / 2 + 0.5; xx += R(0.25, 0.55)) icicle(xx, 3.5, 0.15 + run / 2 + 0.05);
    for (const sx of [-W / 6, W / 6]) putC(0x6d4a2b, box(0.12, 1.35, 3.4), M4(sx, 0.675, -0.7));
    for (const [hx, hy, hz, r] of [[-4.3, 0.3, -1.6, 0.2], [-4.3, 0.85, -1.7, -0.1], [-3.1, 0.3, -1.7, 0.5], [4.2, 0.3, -1.6, 0.1], [4.1, 0.85, -1.6, -0.2]]) putC(0xcfa64a, box(1.15, 0.55, 0.65), M4(hx, hy, hz, 0, r, 0));
    putC(0xc9a044, sph(0.9, 10, 6), M4(0, 0.1, -1.7, 0, 0, 0, 1.6, 0.45, 1));
    putC(0x6d4a2b, box(2.2, 0.4, 0.6), M4(0, 0.55, -1.9));
    for (const s of [-1, 1]) putC(0x4c2f1b, box(0.1, 0.55, 0.5), M4(s * 0.95, 0.275, -1.9));
    putC(0xcfa64a, box(2.0, 0.1, 0.45), M4(0, 0.77, -1.9));
    /* hanging lantern */
    putC(0x1b1e26, box(0.03, 0.42, 0.03), M4(0, 3.02, zf + 0.05));
    putC(0x1b1e26, cyl(0.14, 0.1, 0.06, 6), M4(0, 2.82, zf + 0.05));
    put(MAT.glass, cyl(0.11, 0.09, 0.28, 6), M4(0, 2.66, zf + 0.05));
    putC(0x1b1e26, cone(0.16, 0.12, 6), M4(0, 2.86, zf + 0.05));
    /* sign */
    putC(0x3a2414, box(4.7, 0.74, 0.1), M4(0, 3.98, zf + 0.02));
    const m = signMesh(textTex('REINDEER STABLES', { w: 1024, h: 160, font: 'bold 78px Georgia, "Times New Roman", serif' }), 4.5, 0.6, 0.32);
    m.position.copy(toWorld(0, 3.98, zf + 0.08)); scene.add(m);
    for (const [mx, mz] of [[-W / 2 - 1.0, zf + 1.0], [W / 2 + 1.0, zb - 0.5], [W / 2 + 1.2, zf + 0.6]]) mound(mx, mz);
    lp = toWorld(0, 2.66, zf + 0.05);
  });
  halo(lp.x, lp.y, lp.z, 2.6, 0xffa550, 0.85);
  const light = new THREE.PointLight(0xffb469, 42, 15, 2);
  light.position.set(lp.x, lp.y - 0.15, lp.z + 0.3); scene.add(light);
  optionalLights.push(light);
  addBox(x, z, W / 2 + 0.2, D / 2 + 0.2, 0);

  const pd = LAYOUT.paddock;
  fence(pd.x0, pd.z0, pd.x0, -18.5); fence(pd.x0, -18.5, pd.x0, -16.5, true); fence(pd.x0, -16.5, pd.x0, pd.z1);
  fence(pd.x0, pd.z1, pd.x1, pd.z1); fence(pd.x1, pd.z1, pd.x1, pd.z0);
  fence(pd.x0, pd.z0, x - W / 2, pd.z0); fence(x + W / 2, pd.z0, pd.x1, pd.z0);
  giftPile(pd.x0 - 1.6, -21.2, 5, 1.0);
}

function sleighShape() {
  const s = new THREE.Shape();
  s.moveTo(-1.9, 2.05);
  s.quadraticCurveTo(-2.12, 0.95, -1.5, 0.62);
  s.lineTo(1.1, 0.62);
  s.quadraticCurveTo(2.0, 0.7, 2.15, 1.55);
  s.lineTo(1.85, 1.66);
  s.quadraticCurveTo(1.7, 1.02, 1.0, 0.95);
  s.lineTo(-0.6, 0.95);
  s.quadraticCurveTo(-1.35, 1.0, -1.45, 2.05);
  s.closePath();
  return s;
}
function buildSleigh() {
  const { x, z, rot } = LAYOUT.sleigh;
  const V = (a, b, c) => new THREE.Vector3(a, b, c);
  withTransform(M4(x, 0, z, 0, rot, 0), () => {
    const body = new THREE.ExtrudeGeometry(sleighShape(), { depth: 1.3, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 10 });
    body.translate(0, 0, -0.65);
    put(MAT.sleighRed, body);
    for (const sz of [-0.69, 0.69]) {
      put(MAT.gold, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-1.92, 2.08, sz), V(-1.62, 1.3, sz), V(-1.2, 1.0, sz), V(0, 0.97, sz), V(1.1, 0.97, sz), V(1.8, 1.2, sz), V(2.16, 1.6, sz)]), 40, 0.045, 6), null);
      const rz = sz * 0.82;
      put(MAT.gold, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-2.35, 0.14, rz), V(-1.6, 0.06, rz), V(1.4, 0.06, rz), V(2.1, 0.26, rz), V(2.45, 0.78, rz), V(2.26, 1.08, rz), V(1.98, 0.92, rz)]), 50, 0.06, 6), null);
      for (const sx of [-1.2, 0.0, 1.2]) put(MAT.gold, box(0.07, 0.56, 0.07), M4(sx, 0.34, rz));
    }
    putC(0x2f5d3a, box(0.7, 0.16, 1.2), M4(-0.85, 1.08, 0));
    putC(0x2f5d3a, box(0.14, 0.7, 1.2), M4(-1.2, 1.45, 0, 0, 0, -0.15));
    sack(0.55, 0.95, 0, 0.62);
    gift(0.1, 0.95, 0.35, 0.5, 0.4, 0.5, 0.3); gift(0.95, 1.45, -0.15, 0.42, 0.36, 0.42, 1.0, 0.1); gift(-0.15, 0.95, -0.35, 0.46, 0.5, 0.46, 0.8);
  });
  addCircle(x, z, 2.25, null, 2.3);
  addInteract({
    kind: 'sleigh', pos: new THREE.Vector3(x, 1.2, z), r: 1.9, range: 9, near: 3.4,
    prompt: () => 'Click / E — jingle the sleigh bells',
    act: () => { burst(new THREE.Vector3(x, 2.2, z), 34, { spark: true, speed: 2.6, life: 1.8, size: 0.26, up: 2.2 }); reindeerCheer(); },
  });
}

/* ═══════════════════════════ props ═══════════════════════════ */
function buildSnowman() {
  const { x, z } = LAYOUT.snowman, S = 0xf4f8ff, parts = [];
  parts.push(P(sph(0.55, 14, 10), S, M4(0, 0.5, 0)), P(sph(0.4, 14, 10), S, M4(0, 1.25, 0)), P(sph(0.28, 12, 9), S, M4(0, 1.83, 0)));
  parts.push(P(cone(0.045, 0.28, 8), 0xf07a1a, M4(0, 1.84, 0.38, Math.PI / 2, 0, 0)));
  for (const s of [-1, 1]) {
    parts.push(P(sph(0.035, 6, 5), 0x101010, M4(s * 0.1, 1.92, 0.245)));
    parts.push(P(cyl(0.015, 0.02, 0.75, 5), 0x4a2e18, M4(s * 0.62, 1.42, 0, 0, 0, s * -1.05)));
  }
  for (const by of [1.15, 1.3, 1.45]) parts.push(P(sph(0.035, 6, 5), 0x101010, M4(0, by, 0.39 - Math.abs(by - 1.3) * 0.2)));
  parts.push(P(cyl(0.3, 0.3, 0.03, 16), 0x15171c, M4(0, 2.08, 0)), P(cyl(0.2, 0.2, 0.32, 16), 0x15171c, M4(0, 2.25, 0)), P(cyl(0.205, 0.205, 0.07, 16), 0xc81e2b, M4(0, 2.14, 0)));
  parts.push(P(tor(0.3, 0.075, 8, 18), 0xc81e2b, M4(0, 1.58, 0, Math.PI / 2, 0, 0)), P(box(0.13, 0.42, 0.05), 0xc81e2b, M4(0.16, 1.38, 0.32, 0.1, 0, -0.15)));
  const g = new THREE.Group();
  g.add(vcMesh(parts));
  g.position.set(x, 0, z); g.rotation.y = 0.3; scene.add(g);
  g.userData.hop = 0;
  addCircle(x, z, 0.7, null, 2.3);
  addInteract({
    kind: 'snowman', pos: new THREE.Vector3(x, 1.1, z), r: 1.0, range: 8, near: 2.6,
    prompt: () => 'Click / E — say hello to the snowman',
    act: () => { g.userData.hop = 1; burst(new THREE.Vector3(x, 1.6, z), 16, { speed: 1.8, life: 0.9, size: 0.4, up: 1.2 }); },
  });
  return g;
}
function buildArch() {
  const { x, z } = LAYOUT.arch;
  const H = 7.5;                                   // tall enough that the hanging sign stays above the opening view
  for (const s of [-1, 1]) {
    putC(0x5c3b22, cyl(0.22, 0.3, H, 10), M4(x + s * 3.6, H / 2, z));
    put(MAT.snow, sph(0.36, 10, 8), M4(x + s * 3.6, H + 0.02, z, 0, 0, 0, 1, 0.5, 1));
    put(MAT.snow, sph(0.6, 18, 10), M4(x + s * 3.6, 0, z, 0, 0, 0, 1, 0.3, 1));
    addCircle(x + s * 3.6, z, 0.36);
    putC(0x1b1e26, box(0.035, 0.46, 0.035), M4(x + s * 2.0, 6.86, z));           // sign chains
    putC(0x4c2f1b, box(0.16, 0.16, 1.5), M4(x + s * 3.0, 6.82, z, 0, 0, s * 0.72)); // knee braces
    wallLantern(x + s * 3.05, 6.3, z + 0.3, 0);
  }
  putC(0x4c2f1b, box(8.5, 0.34, 0.34), M4(x, 7.18, z));
  put(MAT.snow, box(8.7, 0.2, 0.5), M4(x, 7.42, z));
  putC(0x3a2414, box(5.3, 1.1, 0.12), M4(x, 6.1, z));
  const tex = textTex('NORTH POLE', { w: 1024, h: 208, font: 'bold 104px Georgia, "Times New Roman", serif', sub: 'Welcome to Santa’s Village', subFont: '32px Georgia, "Times New Roman", serif' });
  for (const s of [1, -1]) { const m = signMesh(tex, 5.1, 0.95, 0.4); m.position.set(x, 6.1, z + s * 0.07); if (s < 0) m.rotation.y = Math.PI; scene.add(m); }
  stringLights(x - 3.6, 6.95, z + 0.2, x + 3.6, 6.95, z + 0.2, 0.3, 0.4);
  giftPile(x - 2.9, z - 2.4, 5, 1.0); giftPile(x + 3.0, z - 3.4, 4, 0.9);
}
function buildSignpost(x, z) {
  putC(0x4c2f1b, box(0.14, 2.6, 0.14), M4(x, 1.3, z));
  put(MAT.snow, box(0.2, 0.08, 0.2), M4(x, 2.64, z));
  const boards = [['Santa’s Workshop', 2.15, 0], ['Reindeer Stables', 1.75, -0.32], ['Frozen Pond', 1.35, 0.32]];
  boards.forEach(([txt, y, rot], i) => {
    const b = new THREE.Group();
    b.position.set(x, y, z); b.rotation.y = rot;
    b.add(vcMesh([P(box(1.55, 0.32, 0.05), 0x6d4a2b, M4(0.15, 0, 0.09))]));
    const m = signMesh(textTex(txt, { w: 512, h: 96, font: 'bold 40px Georgia, "Times New Roman", serif', borderW: 5 }), 1.45, 0.27, 0.34);
    m.position.set(0.15, 0, 0.121); b.add(m);
    scene.add(b);
  });
  addCircle(x, z, 0.25, null, 2.7);
}

/* ═══════════════════════════ backdrop ═══════════════════════════ */
function buildTerrain() {
  const g = new THREE.PlaneGeometry(640, 640, 160, 160);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainH(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, MAT.ground);
  ground.receiveShadow = true;
  scene.add(ground);
}
function buildForest() {
  const parts = [];
  parts.push(P(cyl(0.16, 0.22, 1.6, 6), 0x3d2817, M4(0, 0.8, 0)));
  for (let i = 0; i < 4; i++) {
    const yb = 1.0 + i * 1.7, r = 2.3 * (1 - (i / 4) * 0.8), hh = 2.9 * (1 - (i / 4) * 0.2);
    parts.push(P(cone(r, hh, 9), i % 2 ? 0x0d3324 : 0x103c2a, M4(0, yb + hh / 2, 0, 0, i, 0)));
    parts.push(P(cyl(r * 0.1, r * 0.62, hh * 0.5, 9), 0xe6eefc, M4(0, yb + hh * 0.74, 0, 0, i, 0)));
  }
  const geo = mergeGeometries(parts);
  const N = 470, im = new THREE.InstancedMesh(geo, MAT.vc, N), d = new THREE.Object3D();
  let n = 0;
  for (let tries = 0; tries < 6000 && n < N; tries++) {
    const a = R(0, TAU), rr = 63 + Math.pow(rnd(), 1.6) * 190, x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (Math.abs(x) < 5.5 && z > 30) continue;
    const s = R(0.9, 2.0) * (rr > 120 ? 1.25 : 1);
    d.position.set(x, terrainH(x, z) - 0.15, z);
    d.rotation.set(R(-0.05, 0.05), R(0, TAU), R(-0.05, 0.05));
    d.scale.set(s * R(0.85, 1.15), s, s * R(0.85, 1.15));
    d.updateMatrix(); im.setMatrixAt(n++, d.matrix);
  }
  im.count = n; im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
  scene.add(im);
}
function buildMountains() {
  const parts = [], N = 44, fogC = new THREE.Color(CFG.fog), rock = new THREE.Color().setRGB(0.016, 0.024, 0.045), snowC = new THREE.Color().setRGB(0.2, 0.28, 0.46);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + R(-0.05, 0.05), dist = R(430, 560), h = R(70, 150) * (0.75 + 0.5 * Math.abs(Math.sin(a * 2.5 + 1))), r = R(60, 110);
    const g = new THREE.ConeGeometry(r, h, 7, 4).toNonIndexed(), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k), f = (y + h / 2) / h;
      if (f < 0.98) {
        const hh = hash2(Math.round(x * 7), Math.round(y * 7) + Math.round(z * 7) * 131);
        p.setXYZ(k, x * (1 + (hh - 0.5) * 0.36), y + (hh - 0.5) * 0.08 * h, z * (1 + (hash2(Math.round(z * 7), Math.round(x * 7) + 17) - 0.5) * 0.36));
      }
    }
    g.computeVertexNormals();
    g.rotateY(R(0, TAU)); g.translate(Math.cos(a) * dist, h / 2 - 8, Math.sin(a) * dist);
    const n = p.count, col = new Float32Array(n * 3), c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const f = (p.getY(k) + 8) / h, s = smoothstep(0.3, 0.55, f + (hash2(k, i) - 0.5) * 0.16);
      c.copy(rock).lerp(snowC, s).lerp(fogC, 1 - smoothstep(0.0, 0.24, f));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(clean(g));
  }
  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = (() => {
    const c = attribute('color', 'vec3').mul(float(0.55).add(float(1.5).mul(max(dot(normalize(normalWorld), U.uMoonDir), 0.0))));
    const fk = U.uFogK.mul(length(positionView));
    return mix(c, U.uFogColor, float(1.0).sub(exp(fk.mul(fk).negate())));
  })();
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.frustumCulled = false; scene.add(mesh);
}
const mist = { mesh: null, items: [], dummy: new THREE.Object3D() };
function buildMist() {
  const N = 34, g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
  const uRoof = uniformArray(ROOFS.map((r) => new THREE.Vector4(r[0], r[1], r[2] + 0.5, r[3] + 0.5)));
  const uRoofY = uniformArray(ROOFS.map((r) => r[4]));
  const vTint = varying(mix(float(0.7), float(1.15), hash(float(instanceIndex))));
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.colorNode = Fn(() => {                                   // drifting mist must not appear inside buildings
    const wp = positionWorld, inside = float(0.0).toVar();
    Loop(5, ({ i }) => {
      const r = uRoof.element(i);
      const hit = abs(wp.x.sub(r.x)).lessThan(r.z).and(abs(wp.z.sub(r.y)).lessThan(r.w)).and(wp.y.lessThan(uRoofY.element(i)));
      inside.assign(max(inside, select(hit, float(1.0), float(0.0))));
    });
    If(inside.greaterThan(0.5), () => { Discard(); });
    return vec3(0.34, 0.46, 0.74).mul(vTint);
  })();
  mat.opacityNode = texture(TEX.mist, uv()).a.mul(0.32).mul(vTint);
  const im = new THREE.InstancedMesh(g, mat, N);
  im.frustumCulled = false; im.renderOrder = 1;
  for (let i = 0; i < N; i++) {
    const it = { x: R(-72, 72), z: R(-72, 72), y: R(0.3, 1.25), s: R(26, 46), r: R(0, TAU), v: R(0.25, 0.6) };
    mist.items.push(it);
  }
  mist.mesh = im; scene.add(im);
  updateMist(0);
}
function updateMist(dt) {
  const wx = U.uWind.value.x * 0.4 * dt, wz = U.uWind.value.y * 0.4 * dt, d = mist.dummy;
  for (let i = 0; i < mist.items.length; i++) {
    const it = mist.items[i];
    it.x += wx * it.v; it.z += wz * it.v;
    if (it.x > 76) it.x -= 152; else if (it.x < -76) it.x += 152;
    if (it.z > 76) it.z -= 152; else if (it.z < -76) it.z += 152;
    d.position.set(it.x, it.y, it.z); d.rotation.y = it.r; d.scale.set(it.s, 1, it.s); d.updateMatrix();
    mist.mesh.setMatrixAt(i, d.matrix);
  }
  mist.mesh.instanceMatrix.needsUpdate = true;
}

/* ═══════════════════════════ assemble the village ═══════════════════════════ */
function buildVillage() {
  buildWorkshop();
  for (const [x, z, rot] of LAYOUT.cottages) cottage(x, z, rot);
  LAYOUT.lamps.forEach(([x, z, lit]) => lampPost(x, z, lit));

  const top = (i) => [LAYOUT.lamps[i][0], 3.3, LAYOUT.lamps[i][1]];
  for (const [a, b] of [[0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7], [6, 7], [2, 3]]) {
    const A = top(a), B = top(b);
    stringLights(A[0], A[1], A[2], B[0], B[1], B[2], 0.55, 0.5);
  }
  for (const i of [2, 3, 4, 5]) {
    const A = top(i), dx = A[0] - LAYOUT.tree.x, dz = A[2] - LAYOUT.tree.z, l = Math.hypot(dx, dz);
    stringLights(A[0], A[1], A[2], LAYOUT.tree.x + (dx / l) * 3.0, 6.2, LAYOUT.tree.z + (dz / l) * 3.0, 0.9, 0.55);
  }

  bigTree(LAYOUT.tree.x, LAYOUT.tree.z, LAYOUT.tree.h);
  for (const [x, z, h] of LAYOUT.pines) pine(x, z, h);
  buildPond();
  buildStable();
  buildSleigh();
  buildArch();
  creatures.snowman = buildSnowman();
  buildSignpost(3.4, 27);
  mailbox(3.3, -24.2, 0);
  bench(-7.6, 26, Math.PI / 2);
  giftPile(-5.2, -23.6, 7, 1.3); giftPile(5.2, -23.6, 6, 1.2);
  giftPile(6.2, 27, 5, 1.0); giftPile(-5.2, 33.5, 5, 1.0);
  for (let placed = 0, guard = 0; placed < 26 && guard < 300; guard++) {
    const a = R(0, TAU), r = R(14, 50), mx = Math.cos(a) * r, mz = Math.sin(a) * r;
    if (inBuilding(mx, mz, 1.8) || inPond(mx, mz)) continue;            // keep interiors and the ice clear
    mound(mx, mz, R(0.7, 1.5));
    placed++;
  }
  buildTerrain();
  buildForest();
  buildMountains();
  buildMist();
  flushBatches();
}
