// Deterministic 1080p capture of the page: the page clock is faked, so every frame is rendered exactly once at
// 1/30 s of game time and screenshotted. Slow under software GL, but frame-exact (no dropped frames, no tearing).
//   node tools/record.mjs <startFrame> <endFrame>      frames are written to build/frames/f_00000.png
// Resumable: frames that already exist are skipped, gaps are fast-forwarded without rendering.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { launch } from './cdp.mjs';

const W = 1920, H = 1080, FPS = 30, DT = 1000 / FPS;
const DIR = '/root/work/northpole/build/frames';
const WARM = 3;                       // rendered but discarded: lets the loading veil finish fading
const TOUR_FRAMES = 44 * FPS;         // the guided tour is 44 s
const CLOSE_FRAMES = 5 * FPS;         // closing shot: turn to the Great Tree while the blizzard rolls in
const TOTAL = TOUR_FRAMES + CLOSE_FRAMES;
const start = +(process.argv[2] ?? 0), end = Math.min(+(process.argv[3] ?? TOTAL), TOTAL);
mkdirSync(DIR, { recursive: true });

// CDP_PORT=<port> attaches to a Chrome that is already running (e.g. on the Spark through an SSH tunnel) instead of
// spawning a software-GL Chrome here; PAGE_URL then points at the copy of the page on that host.
const ATTACH = !!process.env.CDP_PORT;
const PAGE = process.env.PAGE_URL || 'file:///root/work/northpole/index.html?v=rec#noadapt';
const b = await launch({ width: W, height: H, port: +(process.env.CDP_PORT || 0), attach: ATTACH });
if (ATTACH) console.log('attached to', (await b.send('Browser.getVersion')).product);
const t0 = Date.now();
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  // fake clock + rAF queue + seeded Math.random: identical game state on every run and for every frame range
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    let now = 0, s = 20261225; const q = [];
    performance.now = () => now;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.cancelAnimationFrame = () => {};
    Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    window.__tick = (dt) => { now += dt; for (const cb of q.splice(0)) cb(now); return now; };
    // per-frame direction for the closing shot (game frame g); the guided tour needs none
    window.__pre = (g) => {
      const close = g - ${WARM} - ${TOUR_FRAMES}; if (close <= 0 || !window.__NP) return;
      const N = window.__NP, p = Math.min(close / (3.6 * ${FPS}), 1), e = p * p * (3 - 2 * p);
      if (!window.__closing) { window.__closing = 1; window.__y0 = N.player.yaw; N.setSnow(2); document.getElementById('prompt').style.display = 'none'; }
      N.player.yaw = window.__y0 + e * (Math.PI - window.__y0); N.player.pitch = 0.02 + 0.16 * e;
    };
  })();` });
  await b.goto(PAGE);
  // rAF is faked, so the page only advances when we tick it: wait for init, tick the first frame, then the boot flag.
  await b.waitFor('!!window.__NP', { timeout: 600000 });
  console.log('init in', ((Date.now() - t0) / 1000).toFixed(1), 's; frames', start, '..', end);
  await b.evaluate('__NP.setBudget(1920 * 1080); 1');      // native 1080p buffer: the screenshot is 1:1 with the render
  await b.evaluate(`__tick(${DT})`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 900000 });
  console.log('first frame in', ((Date.now() - t0) / 1000).toFixed(1), 's; backend', await b.evaluate('__NP.renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2"'));
  for (let i = 1; i < WARM; i++) await b.evaluate(`__tick(${DT})`);
  await b.sleep(2500);

  let g = WARM, done = 0;
  for (let f = start; f < end; f++) {
    const target = f + WARM, path = `${DIR}/f_${String(f).padStart(5, '0')}.png`;
    if (g < target) {                                       // catch up without rendering
      await b.evaluate(`(() => { __NP.composer.render = () => {}; for (let i = ${g}; i < ${target}; i++) { __pre(i); __tick(${DT}); } delete __NP.composer.render; return 1; })()`);
      g = target;
      await b.sleep(1200);
    }
    if (existsSync(path)) continue;
    await b.evaluate(`__pre(${g}); 1`);
    await b.evaluate(`__tick(${DT})`);
    g++;
    writeFileSync(path, await b.screenshot('png'));
    done++;
    if (done % 10 === 1 || f === end - 1) {
      const el = (Date.now() - t0) / 1000;
      console.log(`frame ${f} (+${done}) ${(el / done).toFixed(2)} s/frame, eta ${(((end - f - 1) * el) / done / 60).toFixed(1)} min`);
    }
  }
  console.log('events:', JSON.stringify(b.events));
} catch (e) {
  console.log('FATAL', String(e && e.message || e), JSON.stringify(b.events));
} finally {
  await b.close();
}
