// Phone-portrait layout, live resize, and adaptive-quality checks (fresh loads, unique query per load).
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const OUT = '/root/work/northpole/build/verify';
mkdirSync(OUT, { recursive: true });
const URL = 'file:///root/work/northpole/index.html';
const res = {};
const b = await launch({ width: 1280, height: 720 });
const sizes = `(() => { const c = document.getElementById('c'); return JSON.stringify({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, canvas: c.width + 'x' + c.height, pr: +__NP.renderer.getPixelRatio().toFixed(2), lowPower: __NP.state.lowPower, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, frames: __NP.state.frames }); })()`;
const boxes = `(() => {
  const ids = ['brand', 'btnTour', 'btnWalk', 'btnSnow', 'caption', 'hint', 'prompt'];
  const r = {}; for (const id of ids) { const e = document.getElementById(id), q = e.getBoundingClientRect(); r[id] = { l: Math.round(q.left), t: Math.round(q.top), r: Math.round(q.right), b: Math.round(q.bottom), op: +getComputedStyle(e).opacity }; }
  const hit = (a, c) => !(a.r <= c.l || c.r <= a.l || a.b <= c.t || c.b <= a.t), ov = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const A = r[ids[i]], B = r[ids[j]]; if (A.op > 0.05 && B.op > 0.05 && hit(A, B)) ov.push(ids[i] + ' x ' + ids[j]); }
  const off = ids.filter((id) => r[id].op > 0.05 && (r[id].l < 0 || r[id].t < 0 || r[id].r > innerWidth || r[id].b > innerHeight));
  return JSON.stringify({ boxes: r, overlaps: ov, offscreen: off });
})()`;
try {
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];addEventListener('error',e=>__errs.push(e.message+' @'+e.lineno));addEventListener('unhandledrejection',e=>__errs.push('rej:'+(e.reason&&e.reason.message||e.reason)));" });
  // 1) phone portrait, fresh load
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await b.goto(`${URL}?v=51#noadapt`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.waitFor('__NP.state.frames >= 3');
  res.portrait = { sizes: JSON.parse(await b.evaluate(sizes)), layout: JSON.parse(await b.evaluate(boxes)) };
  writeFileSync(`${OUT}/mobile.png`, await b.screenshot());
  console.log('[stage] portrait');
  // 2) live rotation to landscape and back
  await b.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await b.sleep(2500);
  res.landscape = JSON.parse(await b.evaluate(sizes));
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.sleep(2500);
  res.portraitAgain = JSON.parse(await b.evaluate(sizes));
  console.log('[stage] rotation');
  // 3) adaptive quality on a desktop-sized dpr-1 viewport
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await b.goto(`${URL}?v=52`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  const t0 = Date.now(); let a = {};
  while (Date.now() - t0 < 75000) {
    a = JSON.parse(await b.evaluate(sizes));
    if (a.lowPower && a.pr <= 0.8) break;
    await b.sleep(3000);
  }
  res.adaptive = a;
  res.errs = await b.evaluate('JSON.stringify(window.__errs||[])');
  res.events = b.events;
} catch (e) {
  res.fatal = String(e && e.message || e); res.events = b.events;
} finally {
  await b.close();
}
console.log(JSON.stringify(res, null, 1));
