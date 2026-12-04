// Verification pass for the TSL/WebGPU build, driven over CDP with long timeouts.
// Checks: boot + errors, interior render, phone-portrait HUD layout, adaptive quality, CDN mirror path.
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const OUT = '/root/work/northpole/build/verify';
mkdirSync(OUT, { recursive: true });
const URL = 'file:///root/work/northpole/index.html';
const res = {};
const shot = (b, name) => writeFileSync(`${OUT}/${name}.png`, b);

const b = await launch({ width: 1280, height: 720 });
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];addEventListener('error',e=>__errs.push(e.message+' @'+e.lineno));addEventListener('unhandledrejection',e=>__errs.push('rej:'+(e.reason&&e.reason.message||e.reason)));" });
  await b.goto(`${URL}?v=50#noadapt`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  console.log('[stage] booted');
  res.boot = JSON.parse(await b.evaluate('JSON.stringify({mode:__NP.state.mode,backend:__NP.renderer.backend.isWebGPUBackend?"webgpu":"webgl2",veil:document.getElementById("veil").className,interactables:__NP.interactables.length})'));
  await b.waitFor('__NP.state.frames >= 4');

  // workshop interior: fast-forward with rendering stubbed, then 3 real frames
  await b.evaluate(`(() => { const N = __NP; N.composer.render = () => {}; N.tp(2.0, -30.0, -1.2, -0.12); return 1; })()`);
  await b.sleep(900);
  await b.evaluate('delete __NP.composer.render; 1');
  await b.evaluate('window.__f0 = __NP.state.frames; 1');
  await b.waitFor('__NP.state.frames >= window.__f0 + 3');
  shot(await b.screenshot(), 'interior');
  console.log('[stage] interior');
  res.interior = 'saved';

  // phone portrait
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await b.goto(`${URL}?v=50#noadapt`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.waitFor('__NP.state.frames >= 3');
  res.mobile = JSON.parse(await b.evaluate(`(() => {
    const r = (id) => { const e = document.getElementById(id); const q = e.getBoundingClientRect(); return { l: Math.round(q.left), t: Math.round(q.top), r: Math.round(q.right), b: Math.round(q.bottom), op: getComputedStyle(e).opacity }; };
    const boxes = { brand: r('brand'), controls: r('controls'), snow: r('btnSnow'), caption: r('caption'), hint: r('hint') };
    const hit = (a, c) => !(a.r <= c.l || c.r <= a.l || a.b <= c.t || c.b <= a.t);
    const keys = Object.keys(boxes), overlaps = [];
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const A = boxes[keys[i]], B = boxes[keys[j]];
      if (A.op > 0.05 && B.op > 0.05 && hit(A, B)) overlaps.push(keys[i] + ' x ' + keys[j]);
    }
    const c = document.getElementById('c');
    return JSON.stringify({ boxes, overlaps, canvas: c.width + 'x' + c.height, pr: __NP.renderer.getPixelRatio(), scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth });
  })()`));
  shot(await b.screenshot(), 'mobile');
  console.log('[stage] mobile');

  // adaptive quality (default path, no #noadapt)
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await b.goto(`${URL}?v=50`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  const t0 = Date.now(); let a = {};
  while (Date.now() - t0 < 60000) {
    a = JSON.parse(await b.evaluate('JSON.stringify({t:Math.round(performance.now()/1000),frames:__NP.state.frames,pr:+__NP.renderer.getPixelRatio().toFixed(2),lowPower:__NP.state.lowPower,canvas:document.getElementById("c").width+"x"+document.getElementById("c").height})'));
    if (a.lowPower && a.pr <= 0.51) break;
    await b.sleep(4000);
  }
  res.adaptive = a;
  console.log('[stage] adaptive', JSON.stringify(a));

  // CDN mirror path
  console.log('[stage] mirror');
  await b.goto(`${URL}?v=50&cdn=unpkg#noadapt`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  res.mirror = JSON.parse(await b.evaluate('JSON.stringify({booted:!!window.__NP_BOOTED,href:location.search,errs:window.__errs})'));
  res.events = b.events;
} catch (e) {
  res.fatal = String(e && e.message || e);
  try { res.veil = await b.evaluate('document.getElementById("veilMsg").textContent'); res.errs = await b.evaluate('JSON.stringify(window.__errs||[])'); } catch {}
  res.events = b.events;
} finally {
  await b.close();
}
console.log(JSON.stringify(res, null, 1));
