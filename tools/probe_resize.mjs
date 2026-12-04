// Does a viewport change reach the canvas? (resize event vs applySize)
import { launch } from './cdp.mjs';
const b = await launch({ width: 1280, height: 720 });
const sizes = `JSON.stringify({ w: innerWidth, h: innerHeight, rc: window.__rc, canvas: document.getElementById('c').width + 'x' + document.getElementById('c').height, pr: +__NP.renderer.getPixelRatio().toFixed(2), aspect: +__NP.camera.aspect.toFixed(3) })`;
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.goto('file:///root/work/northpole/index.html?v=53#noadapt');
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.evaluate("window.__rc = 0; addEventListener('resize', () => { window.__rc++; }); 1");
  console.log('before  ', await b.evaluate(sizes));
  await b.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await b.sleep(3000);
  console.log('rotated ', await b.evaluate(sizes));
  await b.evaluate("window.dispatchEvent(new Event('resize')); 1");
  await b.sleep(3000);
  console.log('synthetic', await b.evaluate(sizes));
  console.log('events', JSON.stringify(b.events));
} catch (e) { console.log('FATAL', e.message); } finally { await b.close(); }
