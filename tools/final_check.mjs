// Final smoke test of the shipped file: default flags, real render, console + page errors, one screenshot.
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';
const OUT = '/root/work/northpole/build/verify'; mkdirSync(OUT, { recursive: true });
const b = await launch({ width: 960, height: 540 });
const res = {};
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];addEventListener('error',e=>__errs.push(e.message+' @'+e.lineno));addEventListener('unhandledrejection',e=>__errs.push('rej:'+(e.reason&&e.reason.message||e.reason)));" });
  await b.goto('file:///root/work/northpole/index.html?v=final');
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.waitFor('__NP.state.frames >= 6', { timeout: 240000 });
  res.state = JSON.parse(await b.evaluate('JSON.stringify({ backend: __NP.renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2", mode: __NP.state.mode, frames: __NP.state.frames, veil: document.getElementById("veil").className, pr: +__NP.renderer.getPixelRatio().toFixed(2), lowPower: __NP.state.lowPower, title: document.title })'));
  writeFileSync(`${OUT}/final_default.png`, await b.screenshot('png'));
  // interaction while rendering is stubbed: snow cycle, walk toggle, lamp
  res.logic = JSON.parse(await b.evaluate(`(() => { const N = __NP; N.composer.render = () => {}; const a = document.getElementById('btnSnow').click(), l1 = document.getElementById('snowLabel').textContent;
    document.getElementById('btnWalk').click(); const m = N.state.mode; document.getElementById('btnTour').click();
    delete N.composer.render; return JSON.stringify({ snowLabelAfterClick: l1, modeAfterWalk: m, modeAfterTour: N.state.mode, interactables: N.interactables.length }); })()`));
  res.errs = await b.evaluate('JSON.stringify(window.__errs||[])');
  res.events = b.events;
} catch (e) { res.fatal = e.message; res.events = b.events; } finally { await b.close(); }
console.log(JSON.stringify(res, null, 1));
