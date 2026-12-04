// Smoke-test a hosted copy of the page: boot, no page errors, no console errors, one screenshot.
// usage: node tools/smoke_live.mjs [url]
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';
const url = process.argv[2] || 'https://vcruz305.github.io/north-pole-village/';
const minFrames = +(process.argv[3] || 14);
const OUT = '/root/work/northpole/build/verify'; mkdirSync(OUT, { recursive: true });
const b = await launch({ width: 960, height: 540 });
const res = { url };
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];addEventListener('error',e=>__errs.push(e.message));addEventListener('unhandledrejection',e=>__errs.push('rej:'+(e.reason&&e.reason.message||e.reason)));" });
  await b.goto(url);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.waitFor(`__NP.state.frames >= ${minFrames}`, { timeout: 400000 });
  res.state = JSON.parse(await b.evaluate('JSON.stringify({ href: location.href, backend: __NP.renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2", mode: __NP.state.mode, frames: __NP.state.frames, veil: document.getElementById("veil").className, title: document.title, interactables: __NP.interactables.length })'));
  writeFileSync(`${OUT}/live.png`, await b.screenshot('png'));
  res.errs = await b.evaluate('JSON.stringify(window.__errs||[])');
  res.events = b.events;
} catch (e) { res.fatal = e.message; res.events = b.events; } finally { await b.close(); }
console.log(JSON.stringify(res, null, 1));
