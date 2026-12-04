// Where does a 1080p frame's time go under software GL? (tick + screenshot wall time per variant)
import { launch } from './cdp.mjs';
const W = 1920, H = 1080, DT = 1000 / 30;
const b = await launch({ width: W, height: H });
const time = async (label, setup = '1') => {
  await b.evaluate(setup);
  const t = Date.now();
  await b.evaluate(`__tick(${DT})`);
  await b.screenshot('png');
  const ms = Date.now() - t;
  await b.evaluate(`__tick(${DT})`);
  const t2 = Date.now();
  await b.screenshot('png');
  console.log(label.padEnd(26), ms, 'ms,', Date.now() - t2, 'ms');
};
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { let now = 0; const q = []; performance.now = () => now; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; window.__tick = (dt) => { now += dt; for (const cb of q.splice(0)) cb(now); }; })();` });
  await b.goto('file:///root/work/northpole/index.html?v=prof#noadapt');
  await b.waitFor('!!window.__NP', { timeout: 600000 });
  await b.evaluate('__NP.setBudget(1920 * 1080); 1');
  await b.evaluate(`__tick(${DT})`);
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 900000 });
  for (let i = 0; i < 6; i++) await b.evaluate(`__tick(${DT})`);     // warm pipelines, settle the tour a little
  await b.sleep(2500);
  await time('baseline');
  await time('shadows frozen', '(() => { const r = __NP.renderer; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; return 1; })()');
  await time('+ bloom off', '(() => { const N = __NP, c = N.composer; window.__out = c.outputNode; c.outputNode = c.__scenePass || (c.__scenePass = null); return 1; })()');
  await time('shadows back on', '(() => { __NP.renderer.shadowMap.autoUpdate = true; return 1; })()');
  await time('sprites hidden', '(() => { __NP.scene.traverse((o) => { if (o.isSprite) { o.userData._v = o.visible; o.visible = false; } }); return 1; })()');
  await time('sprites back', '(() => { __NP.scene.traverse((o) => { if (o.isSprite) o.visible = true; }); return 1; })()');
  await time('mist hidden', '(() => { const m = __NP.scene.children.find((o) => o.isInstancedMesh && o.renderOrder === 1); if (m) { window.__mist = m; m.visible = false; } return 1; })()');
  await time('mist back', '(() => { if (window.__mist) window.__mist.visible = true; return 1; })()');
  await time('sky hidden', '(() => { const s = __NP.scene.children.find((o) => o.renderOrder === -1000); if (s) { window.__sky = s; s.visible = false; } return 1; })()');
  await time('sky back', '(() => { if (window.__sky) window.__sky.visible = true; return 1; })()');
  console.log('events', JSON.stringify(b.events));
} catch (e) { console.log('FATAL', e.message); } finally { await b.close(); }
