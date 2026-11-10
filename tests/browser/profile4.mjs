import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto('http://localhost:8642/');
await p.waitForTimeout(1500);
const s = await p.context().newCDPSession(p);
await s.send('Profiler.enable');
await s.send('Profiler.setSamplingInterval', { interval: 50 });
await s.send('Profiler.start');
await p.evaluate(() => { const g = window.kolf.spacer; for (let i = 0; i < 91; i++) g.fastTimeout(); });
const { profile } = await s.send('Profiler.stop');
const byId = new Map(profile.nodes.map((n) => [n.id, { ...n, self: 0 }]));
const dt = profile.timeDeltas;
for (let i = 0; i < profile.samples.length; i++) byId.get(profile.samples[i]).self += dt[i] || 0;
const parent = new Map();
for (const n of byId.values()) for (const c of n.children || []) parent.set(c, n.id);
const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`;
const paths = new Map();
for (const n of byId.values()) {
	if (!n.self) continue;
	let id = n.id; const chain = [];
	while (id !== undefined) { chain.push(name(byId.get(id))); id = parent.get(id); }
	const k = chain.slice(0, 6).join(' < ');
	paths.set(k, (paths.get(k) || 0) + n.self);
}
for (const [k, v] of [...paths].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log((v / 1000).toFixed(1).padStart(8), k);
await b.close();
