// Probe an already-running Chrome on a debugging port: node tools/probe.mjs <port> [expr]
const port = process.argv[2], expr = process.argv[3] || 'JSON.stringify({booted:!!window.__NP_BOOTED, started:!!window.__NP_MODULE_STARTED, veil:document.getElementById("veilMsg")&&document.getElementById("veilMsg").textContent, errs:window.__errs||null, frames:window.__NP&&window.__NP.state.frames, href:location.href, vis:document.visibilityState})';
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const t = list.find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pend.has(i)) { pend.delete(i); res({ error: { message: 'timeout' } }); } }, 20000); });
console.log('target:', t.url.slice(0, 120), '|', t.title);
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails ?? r.error));
ws.close();
