// Scene statistics of the shipped build (render info after a few real frames).
import { launch } from './cdp.mjs';
const b = await launch({ width: 960, height: 540 });
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await b.goto('file:///root/work/northpole/index.html?v=stats#noadapt');
  await b.waitFor('!!window.__NP_BOOTED', { timeout: 240000 });
  await b.waitFor('__NP.state.frames >= 4', { timeout: 240000 });
  console.log(await b.evaluate(`(() => { const N = __NP, i = N.renderer.info; let sprites = 0, meshes = 0, inst = 0, lights = 0;
    N.scene.traverse((o) => { if (o.isSprite) sprites += o.count || 1; else if (o.isInstancedMesh) inst++; else if (o.isMesh) meshes++; if (o.isLight) lights++; });
    return JSON.stringify({ backend: N.renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2', render: { calls: i.render.calls, triangles: i.render.triangles }, memory: i.memory, programs: i.programs ? i.programs.length : null,
      sprites, instancedMeshes: inst, meshes, lights, interactables: N.interactables.length, lamps: N.lamps.length, deer: N.creatures.deer.length, elves: N.creatures.elves.length }); })()`));
  console.log('events', JSON.stringify(b.events));
} catch (e) { console.log('FATAL', e.message); } finally { await b.close(); }
