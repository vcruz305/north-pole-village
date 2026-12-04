// Minimal Chrome DevTools Protocol driver for headless Chrome (software GL).
// The browser_exec harness has a 5 s Runtime.evaluate timeout, which a TSL scene under SwiftShader blows through.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

export async function launch({ width = 1280, height = 720, port = 9333 + Math.floor(Math.random() * 500), args = [], attach = false } = {}) {
  // attach: connect to a Chrome that is already running (e.g. on another host through an SSH tunnel); nothing is spawned or killed
  const proc = attach ? null : spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--remote-allow-origins=*', `--window-size=${width},${height}`, `--remote-debugging-port=${port}`, ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore'] });
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((t) => t.type === 'page');
    } catch { /* not up yet */ }
    if (!target) await sleep(200);
  }
  if (!target) { if (proc) proc.kill(); throw new Error('chrome did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });
  let id = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (p) m.error ? p.rej(new Error(`${p.method}: ${m.error.message}`)) : p.res(m.result);
    } else for (const fn of listeners) fn(m);
  };
  const send = (method, params = {}, timeout = 900000) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej, method });
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error(`timeout: ${method}`)); } }, timeout);
  });
  const evaluate = async (expression, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const events = [];
  listeners.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') events.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) events.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') events.push('LOG ' + m.params.entry.text.slice(0, 300));
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  const activate = async () => {
    await send('Page.bringToFront');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.setWebLifecycleState', { state: 'active' });
  };
  const goto = async (url) => { await send('Page.navigate', { url }); await activate(); };
  const waitFor = async (expr, { timeout = 300000, every = 500 } = {}) => {
    const t0 = Date.now();
    for (;;) {
      try { if (await evaluate(expr)) return true; } catch { /* page busy */ }
      if (Date.now() - t0 > timeout) throw new Error('waitFor timeout: ' + expr);
      await sleep(every);
    }
  };
  const screenshot = async (format = 'png', quality) => {
    const r = await send('Page.captureScreenshot', { format, ...(quality ? { quality } : {}), captureBeyondViewport: false });
    return Buffer.from(r.data, 'base64');
  };
  const close = async () => {
    if (attach) { try { ws.close(); } catch { /* already closed */ } return; }
    try { await send('Browser.close', {}, 5000); } catch { /* gone */ }
    proc.kill();
  };
  return { proc, send, evaluate, on: (fn) => listeners.push(fn), events, goto, activate, waitFor, screenshot, close, sleep };
}
