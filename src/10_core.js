import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

window.__NP_MODULE_STARTED = true;   // imports resolved; from here on, slowness is the device, not the CDN

const {
  Fn, uniform, uniformArray, attribute, varying, instancedBufferAttribute,
  float, int, vec2, vec3, vec4, sin, cos, atan, atan2, pow, exp, abs, floor, fract, mod, min, max, clamp: cclamp, mix, step, smoothstep: sstep,
  length, dot, cross, normalize, reflect, select, hash, texture, uv, positionLocal, positionGeometry, positionWorld, positionView,
  normalView, normalWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, instanceIndex, Loop, If, Discard, dFdx, dFdy,
  pass, mx_noise_float, bumpMap, output, materialColor, luminance,
} = TSL;

/* ═══════════════════════════ utilities ═══════════════════════════ */
const TAU = Math.PI * 2;
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstepN = (a, b, x) => { const t = clampN((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
// `clamp` / `smoothstep` are TSL shader functions here; keep the JS helpers under their own names.
const clamp = clampN, smoothstep = smoothstepN;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(1225);
const R = (a = 1, b) => (b === undefined ? rnd() * a : a + rnd() * (b - a));
const pick = (arr) => arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];

function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoiseN(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * ux * uz + (a - b - c + d) * ux * uz;
}
function fbm2(x, z) {
  let s = 0, a = 0.5;
  for (let i = 0; i < 4; i++) { s += a * vnoiseN(x, z); x = x * 2.03 + 11.7; z = z * 2.03 + 5.3; a *= 0.5; }
  return s;
}
/** Ground height: flat inside the village (r < 54), rolling hills beyond. */
function terrainH(x, z) {
  const r = Math.hypot(x, z);
  if (r < 54) return 0;
  const t = smoothstepN(54, 170, r);
  const hills = 4 + 16 * fbm2(x * 0.0105 + 3.1, z * 0.0105 - 1.7);
  const bump = (vnoiseN(x * 0.085, z * 0.085) - 0.5) * 1.6 * smoothstepN(54, 80, r);
  return t * hills + bump;
}

/* ═══════════════════════════ config ═══════════════════════════ */
const CFG = {
  fog: 0x1b2a47,
  fogDensity: 0.0105,
  eye: 1.68,
  walk: 4.6,
  run: 7.8,
  radius: 68,
  fov: 62,
};
const MOON_DIR = new THREE.Vector3(-0.44, 0.47, -0.765).normalize();

/* ═══════════════════════════ renderer / scene ═══════════════════════════ */
const canvas = document.getElementById('c');
// TSL node materials run on either backend. WebGL2 is the default because it is the path that could be verified on real
// hardware end to end; add ?webgpu to the URL to run the same shaders on WebGPU where the browser offers it.
const USE_WEBGPU = /[?&]webgpu\b/.test(location.href);
let renderer;
try {
  renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: !USE_WEBGPU });
  await renderer.init();
} catch (err) {
  window.__npFail('This browser could not start WebGPU or WebGL2, so the village cannot be drawn.');
  throw err;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(CFG.fog, CFG.fogDensity);
const camera = new THREE.PerspectiveCamera(CFG.fov, innerWidth / innerHeight, 0.15, 1600);
camera.rotation.order = 'YXZ';
scene.add(camera);

/* Post-processing: HDR scene pass (4× MSAA) + bloom, tone-mapped at the output. */
const composer = new THREE.PostProcessing(renderer);
const scenePass = pass(scene, camera, { samples: 4 });
const bloomPass = bloom(scenePass, 0.52, 0.8, 0.92);
composer.outputNode = scenePass.add(bloomPass);

/* ═══════════════════════════ shared uniforms (TSL nodes) ═══════════════════════════ */
const U = {
  uTime: uniform(0),
  uMoonDir: uniform(MOON_DIR),
  uFogColor: uniform(new THREE.Color(CFG.fog)),
  uMist: uniform(new THREE.Color(CFG.fog).multiplyScalar(1.8)),
  uAurora: uniform(1.0),
  uScale: uniform(600),           // pixels per world unit at distance 1 (for sprites)
  uFogD: uniform(CFG.fogDensity),
  uFogK: uniform(CFG.fogDensity * 0.2),
  uWind: uniform(new THREE.Vector2(0.7, 0.35)),
};

/* ───────── TSL noise ───────── */
const hash21 = Fn(([p]) => {
  const q = fract(p.mul(vec2(234.34, 435.345))).toVar();
  q.addAssign(dot(q, q.add(34.23)));
  return fract(q.x.mul(q.y));
});
const hash31 = Fn(([p]) => {
  const q = fract(p.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
});
const vnoise = Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = hash21(i), b = hash21(i.add(vec2(1.0, 0.0))), c = hash21(i.add(vec2(0.0, 1.0))), d = hash21(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});
const fbm = Fn(([p]) => {
  const s = float(0.0).toVar(), a = float(0.5).toVar(), q = vec2(p).toVar();
  Loop(4, () => { s.addAssign(a.mul(vnoise(q))); q.assign(q.mul(2.03).add(vec2(17.1, 9.2))); a.mulAssign(0.5); });
  return s;
});
const sdSeg = Fn(([p, a, b]) => {
  const pa = p.sub(a), ba = b.sub(a);
  const h = cclamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0);
  return length(pa.sub(ba.mul(h)));
});

/* ═══════════════════════════ sky ═══════════════════════════ */
const auroraFn = Fn(([dir, t]) => {
  const col = vec3(0.0).toVar();
  const uvA = dir.xz.div(dir.y.add(0.2));
  const elev = sstep(0.03, 0.22, dir.y).mul(float(1.0).sub(sstep(0.66, 0.99, dir.y)));
  Loop(3, ({ i }) => {
    const fi = float(i);
    const p = uvA.mul(float(0.5).add(fi.mul(0.16))).add(vec2(fi.mul(3.7).add(t.mul(0.01)), fi.mul(1.9)));
    const curve = fbm(vec2(p.x.mul(0.42).add(t.mul(0.018)).add(fi.mul(5.0)), fi.mul(9.1).add(t.mul(0.006)))).sub(0.5).mul(2.6).add(fi.sub(1.0));
    const d = p.y.sub(curve);
    const sheet = sstep(-0.09, 0.03, d).mul(exp(max(d, 0.0).negate().mul(float(2.4).add(fi.mul(0.9)))));
    const rays = float(0.28).add(float(0.72).mul(pow(vnoise(vec2(p.x.mul(12.0).add(t.mul(0.2)), fi.mul(4.0).add(d.mul(0.5)))), 1.3)));
    const fold = float(0.5).add(float(0.5).mul(vnoise(vec2(p.x.mul(2.1).sub(t.mul(0.04)), d.mul(2.5).add(fi.mul(2.0))))));
    const tint = mix(vec3(0.06, 1.0, 0.42), vec3(0.5, 0.2, 1.0), sstep(0.05, 0.8, d)).toVar();
    tint.assign(mix(tint, vec3(0.08, 0.7, 1.0), fi.mul(0.2)));
    col.addAssign(tint.mul(sheet).mul(rays).mul(fold));
  });
  return col.mul(elev).mul(1.05).mul(step(0.015, dir.y));
});
const skyBase = Fn(([dir]) => {
  const h = cclamp(dir.y, 0.0, 1.0);
  return mix(U.uFogColor, vec3(0.0035, 0.008, 0.026), pow(sstep(0.0, 0.55, h), 0.7));
});
const starsFn = Fn(([dir, t]) => {
  const d = dir.mul(170.0), c = floor(d), f = fract(d).sub(0.5);
  const h = hash31(c);
  const off = vec3(hash31(c.add(1.7)), hash31(c.add(5.3)), hash31(c.add(9.1))).sub(0.5).mul(0.5);
  const r = length(f.sub(off));
  const b = h.sub(0.972).div(0.028);
  const tw = float(0.72).add(float(0.28).mul(sin(t.mul(float(1.2).add(b.mul(3.5))).add(h.mul(500.0)))));
  const s = float(1.0).sub(sstep(0.0, 0.2, r)).mul(float(0.2).add(float(1.9).mul(b).mul(b))).mul(tw);
  const tint = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.88, 0.72), hash31(c.add(3.3)));
  return tint.mul(s).mul(step(0.972, h));
});
const vSkyDir = varying(positionLocal);
const skyColor = Fn(() => {
  const dir = normalize(vSkyDir);
  const col = skyBase(dir).toVar();
  col.addAssign(starsFn(dir, U.uTime).mul(sstep(0.0, 0.2, dir.y)));
  col.addAssign(auroraFn(dir, U.uTime).mul(U.uAurora));
  const m = dot(dir, U.uMoonDir);
  const disc = sstep(0.99915, 0.99945, m);
  const mx = normalize(cross(U.uMoonDir, vec3(0.0, 1.0, 0.0)));
  const my = cross(mx, U.uMoonDir);
  const mp = vec2(dot(dir, mx), dot(dir, my)).div(0.036);
  const cr = fbm(mp.mul(2.6).add(4.0));
  const limb = float(1.0).sub(float(0.3).mul(sstep(0.55, 1.0, length(mp))));
  col.assign(mix(col, vec3(0.93, 0.96, 1.0).mul(float(0.72).add(float(0.4).mul(cr))).mul(limb).mul(1.7), disc));
  const mc = max(m, 0.0);
  const halo = pow(mc, 1400.0).mul(0.55).add(pow(mc, 90.0).mul(0.16)).add(pow(mc, 12.0).mul(0.05));
  col.addAssign(vec3(0.55, 0.7, 1.0).mul(halo).mul(float(1.0).sub(disc)));
  return mix(U.uFogColor, col, sstep(-0.03, 0.04, dir.y));
});
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
skyMat.colorNode = skyColor();
{ // rotation-only view so the sky stays infinitely far away; z = w pins it to the far plane
  const vd = cameraViewMatrix.mul(vec4(positionLocal, 0.0));
  const clip = cameraProjectionMatrix.mul(vec4(vd.xyz, 1.0));
  skyMat.vertexNode = vec4(clip.x, clip.y, clip.w, clip.w);
}
const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), skyMat);
sky.frustumCulled = false; sky.renderOrder = -1000;
scene.add(sky);

/** Image-based lighting: bake the procedural sky (aurora, moon, horizon glow) into a cube map. */
function captureEnvironment() {
  const rt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(1, 500, rt);
  const s = new THREE.Scene();
  const dome = new THREE.Mesh(sky.geometry, skyMat);
  dome.frustumCulled = false;
  s.add(dome);
  cam.update(renderer, s);
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.55;
}

/* ═══════════════════════════ lights ═══════════════════════════ */
const hemi = new THREE.HemisphereLight(0x4a6fb5, 0x4a5d8c, 0.75);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa9c8ff, 1.3);
const fill = new THREE.DirectionalLight(0x8fa6d8, 0.42);          // snow-bounce fill, no shadows
fill.position.set(0.5, 0.45, 0.75).multiplyScalar(120);
scene.add(fill);
moon.position.copy(MOON_DIR).multiplyScalar(150);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
{ const c = moon.shadow.camera; c.left = -80; c.right = 80; c.top = 80; c.bottom = -80; c.near = 20; c.far = 330; }
moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.06;
scene.add(moon, moon.target);
const optionalLights = [];   // switched off only if the device cannot keep up

/* ═══════════════════════════ canvas textures ═══════════════════════════ */
function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const TEX = {};
TEX.dot = canvasTex(128, 128, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  r.addColorStop(0.55, 'rgba(255,255,255,0.13)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
TEX.window = canvasTex(64, 64, (g, w, h) => {
  const lg = g.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, '#ff9336'); lg.addColorStop(0.55, '#ffd27a'); lg.addColorStop(1, '#fff1c4');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  const rg = g.createLinearGradient(0, 0, w, 0);
  rg.addColorStop(0, 'rgba(110,36,0,0.6)'); rg.addColorStop(0.24, 'rgba(110,36,0,0)');
  rg.addColorStop(0.76, 'rgba(110,36,0,0)'); rg.addColorStop(1, 'rgba(110,36,0,0.6)');
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
});
TEX.stripe = canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#f6f7fb'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d3192b';
  for (let k = -2; k <= 2; k++) {
    g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64 + 30, 0); g.lineTo(k * 64 + 94, 64); g.lineTo(k * 64 + 64, 64); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(255,120,140,0.55)';
  for (let k = -2; k <= 2; k++) {
    g.beginPath(); g.moveTo(k * 64 + 30, 0); g.lineTo(k * 64 + 34, 0); g.lineTo(k * 64 + 98, 64); g.lineTo(k * 64 + 94, 64); g.closePath(); g.fill();
  }
}, true);
TEX.decal = canvasTex(128, 128, (g, w, h) => {
  const lg = g.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.1, 'rgba(255,255,255,0.95)');
  lg.addColorStop(0.5, 'rgba(255,255,255,0.42)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  const hg = g.createLinearGradient(0, 0, w, 0);
  hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(0.3, 'rgba(0,0,0,1)');
  hg.addColorStop(0.7, 'rgba(0,0,0,1)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = hg; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
});
TEX.mist = canvasTex(256, 256, (g, w, h) => {
  for (let i = 0; i < 28; i++) {
    const x = w / 2 + (rnd() - 0.5) * w * 0.55, y = h / 2 + (rnd() - 0.5) * h * 0.55, r = w * (0.12 + rnd() * 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.17)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }
  g.globalCompositeOperation = 'destination-in';
  const eg = g.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, w * 0.5);
  eg.addColorStop(0, 'rgba(0,0,0,1)'); eg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = eg; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
});
function textTex(text, o = {}) {
  const w = o.w || 512, h = o.h || 128;
  return canvasTex(w, h, (g) => {
    g.fillStyle = o.bg || '#3a2413'; g.fillRect(0, 0, w, h);
    g.strokeStyle = o.border || '#ffd98a'; g.lineWidth = o.borderW || 7; g.strokeRect(7, 7, w - 14, h - 14);
    g.fillStyle = o.fg || '#ffd98a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = o.font || 'bold 58px Georgia, "Times New Roman", serif';
    g.fillText(text, w / 2, h / 2 + (o.sub ? -12 : 3));
    if (o.sub) { g.font = o.subFont || '26px Georgia, "Times New Roman", serif'; g.fillText(o.sub, w / 2, h - 30); }
  });
}

/* ═══════════════════════════ materials ═══════════════════════════ */
/** Additive materials must fade to black in fog, not to the fog colour. */
const addFade = exp(U.uFogD.mul(positionView.z.negate()).mul(0.9).pow(2).negate());
function addFogFade(mat) {
  mat.outputNode = vec4(output.rgb.mul(addFade), output.a);
  return mat;
}

/** Trodden-snow paths across the village (x0, z0, x1, z1). */
const PATHS = [
  [0, 52, 0, 24], [0, 24, 0, 10],
  [0, 10, -7, 3], [-7, 3, -7, -10], [-7, -10, 0, -16.5], [0, -16.5, 0, -25.2],
  [0, 10, 7, 3], [7, 3, 7, -10], [7, -10, 0, -16.5],
  [0, 10, -9, 7], [-9, 7, -14.5, 6],
  [7, -10, 11.5, -16.5], [11.5, -16.5, 12.6, -17.5],
  [7, 3, 16, -1], [16, -1, 22.5, -3.5],
  [-7, -10, -17, -13.5], [-17, -13.5, -23.8, -16],
  [0, 24, 10, 23.5], [10, 23.5, 19.8, 22],
];
const uPath = uniformArray(PATHS.map((p) => new THREE.Vector4(p[0], p[1], p[2], p[3])));
const pathDist = Fn(() => {
  const pd = float(1000.0).toVar();
  Loop(PATHS.length, ({ i }) => { const s = uPath.element(i); pd.assign(min(pd, sdSeg(positionWorld.xz, s.xy, s.zw))); });
  return pd;
});

/* moonlit snow glints: tiny faceted sparkles that twinkle as the view changes */
const snowSparkle = Fn(() => {
  const wp = positionWorld, toCam = cameraPosition.sub(wp), camD = length(toCam), vdir = toCam.div(max(camD, 1e-4));
  const spk = float(0.0).toVar();
  Loop(2, ({ i }) => {
    const o = int(i);
    const sc = select(o.equal(int(0)), float(46.0), float(15.0));
    const q = wp.xz.mul(sc).add(float(o).mul(31.7));
    const cell = floor(q);
    const h1 = hash21(cell), h2 = hash21(cell.add(17.3)), h3 = hash21(cell.add(41.9));
    const f = fract(q).sub(0.5).sub(vec2(h2, h3).sub(0.5).mul(0.55));
    const dotm = float(1.0).sub(sstep(0.0, 0.17, length(f)));
    const fn = normalize(vec3(h1.sub(0.5).mul(1.6), 0.4, h2.sub(0.5).mul(1.6)));
    const gl = pow(max(dot(reflect(vdir.negate(), fn), U.uMoonDir), 0.0), 220.0);
    const tw = step(0.45, h3).mul(float(0.5).add(float(0.5).mul(sin(U.uTime.mul(float(1.5).add(h1.mul(4.0))).add(h2.mul(40.0))))));
    const far = select(o.equal(int(0)), float(1.0).sub(sstep(3.0, 26.0, camD)), float(1.0).sub(sstep(12.0, 70.0, camD)).mul(0.8));
    spk.addAssign(gl.mul(dotm).mul(tw).mul(far));
  });
  return vec3(0.8, 0.9, 1.0).mul(spk).mul(3.2);
})();
/* soft drifts: a little relief so moonlight rakes across the snow */
const driftHeight = mx_noise_float(positionWorld.mul(0.33), 0.5, 0.5).mul(0.6).add(mx_noise_float(positionWorld.mul(1.7), 0.5, 0.5).mul(0.4));
const bumpFrom = (h, k) => normalize(normalView.sub(vec3(dFdx(h), dFdy(h), 0.0).mul(k)));

/** Snow: moonlit sparkle + (on the ground) path tint, drift relief and low-lying mist. */
function makeSnow(isGround) {
  const m = new THREE.MeshStandardNodeMaterial({ color: 0xe2ecff, roughness: 0.94, metalness: 0.0 });
  m.emissiveNode = snowSparkle;
  if (isGround) {
    const wp = positionWorld;
    const pd = pathDist();
    const pn = vnoise(wp.xz.mul(1.6)).mul(0.55).add(vnoise(wp.xz.mul(5.0)).mul(0.25));
    const pm = float(1.0).sub(sstep(0.6, 1.9, pd.add(pn.mul(0.8)).sub(0.3)));
    m.colorNode = vec3(0.76, 0.84, 1.0).mul(mix(vec3(1.0), vec3(0.5, 0.56, 0.72), pm.mul(0.85)));
    m.normalNode = bumpFrom(driftHeight, 1.1);
    const camD = length(cameraPosition.sub(wp));
    const mist = sstep(16.0, 80.0, camD).mul(0.5).mul(exp(max(wp.y, 0.0).negate().mul(0.1)));
    m.outputNode = vec4(mix(output.rgb, U.uMist, mist), output.a);
  }
  return m;
}

/* painted surfaces: fine grain + relief so wood, stone and cloth do not look like plastic */
const grainHeight = mx_noise_float(vec3(positionWorld.x.mul(0.7), positionWorld.y.mul(9.0), positionWorld.z.mul(0.7)), 0.5, 0.5)
  .mul(0.62).add(mx_noise_float(positionWorld.mul(7.0), 0.5, 0.5).mul(0.38));
const grainAmt = float(1.0).sub(sstep(5.0, 34.0, length(cameraPosition.sub(positionWorld))));

const MAT = {};
MAT.ground = makeSnow(true);
MAT.snow = makeSnow(false);
MAT.vc = new THREE.MeshStandardNodeMaterial({ roughness: 0.84, metalness: 0.0 });
MAT.vc.colorNode = attribute('color', 'vec3').mul(mix(float(1.0), float(0.8).add(grainHeight.mul(0.4)), grainAmt));
MAT.vc.normalNode = bumpFrom(grainHeight, 1.5);
MAT.sil = new THREE.MeshBasicNodeMaterial({ fog: false });
MAT.sil.colorNode = attribute('color', 'vec3');
MAT.stripe = new THREE.MeshStandardNodeMaterial({ map: TEX.stripe, roughness: 0.34, metalness: 0.0 });
MAT.glass = new THREE.MeshBasicNodeMaterial({ map: TEX.window, color: new THREE.Color().setRGB(2.3, 1.55, 0.72), fog: false });
MAT.fire = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color().setRGB(3.0, 1.05, 0.25), fog: false });
MAT.gold = new THREE.MeshStandardNodeMaterial({ color: 0xffc247, metalness: 1.0, roughness: 0.26, emissive: 0x4a3000 });
MAT.sleighRed = new THREE.MeshStandardNodeMaterial({ color: 0xb3151f, metalness: 0.25, roughness: 0.3, emissive: 0x1a0203 });
MAT.icicle = new THREE.MeshStandardNodeMaterial({ color: 0xd6ecff, metalness: 0.0, roughness: 0.06, transparent: true, opacity: 0.84, emissive: 0x0b1a33 });
MAT.decal = addFogFade(new THREE.MeshBasicNodeMaterial({
  map: TEX.decal, color: new THREE.Color().setRGB(1.0, 0.58, 0.24), transparent: true, blending: THREE.AdditiveBlending, fog: false,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
}));
/* pond ice: dark water under a glossy sheet, cracks, frost toward the bank; reflects the baked sky */
const iceFrost = (() => {
  const vL = positionGeometry.xz;
  return cclamp(sstep(0.5, 0.85, fbm(vL.mul(0.21).add(11.0))).mul(0.45).add(sstep(0.72, 1.0, attribute('aRad', 'float')).mul(0.85)), 0.0, 1.0);
})();
MAT.ice = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.08, metalness: 0.0 });
MAT.ice.colorNode = (() => {
  const vL = positionGeometry.xz;
  const n1 = fbm(vL.mul(0.3)), n2 = fbm(vL.mul(1.4).add(3.1));
  const body = mix(vec3(0.012, 0.04, 0.07), vec3(0.05, 0.13, 0.19), n1);
  const crack = float(1.0).sub(sstep(0.0, 0.03, abs(vnoise(vL.mul(0.5).add(7.0)).sub(0.5)))).mul(0.55)
    .add(float(1.0).sub(sstep(0.0, 0.018, abs(vnoise(vL.mul(1.25).add(2.0)).sub(0.5)))).mul(0.3));
  const c = body.add(vec3(0.3, 0.45, 0.55).mul(crack).mul(float(0.35).add(float(0.65).mul(n2))));
  return mix(c, vec3(0.42, 0.52, 0.72), iceFrost.mul(0.75));
})();
MAT.ice.roughnessNode = mix(float(0.07), float(0.82), iceFrost);

/* ═══════════════════════════ geometry + batching helpers ═══════════════════════════ */
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const cone = (r, h, seg = 12) => new THREE.ConeGeometry(r, h, seg);
const sph = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const tor = (r, t, rs = 8, ts = 16) => new THREE.TorusGeometry(r, t, rs, ts);
const cap = (r, len, cs = 6, rs = 12) => new THREE.CapsuleGeometry(r, len, cs, rs);
const plane = (w, h) => new THREE.PlaneGeometry(w, h);

function M4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz));
}
function scaleV(g, s) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * s); return g; }

/** Keep only the attributes every batch geometry shares (position, normal, uv, color). */
function clean(g) {
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.clearGroups();
  return g;
}
function paint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
/** A painted part: geometry + colour + local matrix. */
function P(g, hex, m) { const gg = paint(g, hex); if (m) gg.applyMatrix4(m); return clean(gg); }
function vcMesh(parts, shadow = true, mat = MAT.vc) {
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  return mesh;
}

const batches = new Map();       // static geometry, merged per material (casts + receives shadows)
const softBatches = new Map();   // static geometry that should not cast shadows (decals, icicles…)
const IDENT = new THREE.Matrix4();
let XF = IDENT;                  // current build transform
const _xfStack = [];
function withTransform(m, fn) { _xfStack.push(XF); XF = XF.clone().multiply(m); fn(); XF = _xfStack.pop(); }
const toWorld = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyMatrix4(XF);

function _put(map, mat, geo, m) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (m) g.applyMatrix4(m);
  if (XF !== IDENT) g.applyMatrix4(XF);
  clean(g);
  let a = map.get(mat); if (!a) map.set(mat, (a = []));
  a.push(g);
}
const put = (mat, geo, m, soft = false) => _put(soft ? softBatches : batches, mat, geo, m);
const putC = (hex, geo, m, soft = false) => { const g = geo.index ? geo.toNonIndexed() : geo; if (m) g.applyMatrix4(m); if (XF !== IDENT) g.applyMatrix4(XF); clean(g); paint(g, hex); const map = soft ? softBatches : batches; let a = map.get(MAT.vc); if (!a) map.set(MAT.vc, (a = [])); a.push(g); };

function flushBatches() {
  for (const [map, cast] of [[batches, true], [softBatches, false]]) {
    for (const [mat, geos] of map) {
      const merged = mergeGeometries(geos, false);
      if (!merged) { console.error('batch merge failed for material', mat.name || mat.type); continue; }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast && !mat.transparent; mesh.receiveShadow = true;
      scene.add(mesh);
      for (const g of geos) g.dispose();
    }
    map.clear();
  }
}

/** Soft additive glow sprite (lamps, windows, lanterns). */
function halo(x, y, z, scale, color, opacity, parent = scene) {
  const m = addFogFade(new THREE.SpriteNodeMaterial({
    map: TEX.dot, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  const s = new THREE.Sprite(m);
  s.position.set(x, y, z); s.scale.setScalar(scale); s.renderOrder = 3; s.userData.base = opacity;
  parent.add(s);
  return s;
}
/** Painted wooden sign: the lettering is raised and gilded, the board is rough-sawn. */
function signMesh(tex, w, h, glow = 0.3) {
  const m = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.7, metalness: 0.0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow });
  const t = texture(tex, uv());
  const ink = luminance(t.rgb);
  m.normalNode = bumpMap(t, 1.6);
  m.roughnessNode = mix(float(0.82), float(0.3), ink);
  m.metalnessNode = ink.mul(0.6);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}
