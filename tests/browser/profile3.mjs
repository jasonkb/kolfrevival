import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto('http://localhost:8642/');
await p.waitForTimeout(1500);
const s = await p.context().newCDPSession(p);
await s.send('Profiler.enable');
await s.send('Profiler.setSamplingInterval', { interval: 200 });
await s.send('Profiler.start');
await p.evaluate(() => { const g = window.kolf.spacer; g.clock.advanceTo(g.clock.now + 1000); });
const { profile } = await s.send('Profiler.stop');
const byId = new Map(profile.nodes.map((n) => [n.id, { ...n, self: 0 }]));
const dt = profile.timeDeltas;
for (let i = 0; i < profile.samples.length; i++) byId.get(profile.samples[i]).self += dt[i] || 0;
const parent = new Map();
for (const n of byId.values()) for (const c of n.children || []) parent.set(c, n.id);
const incl = new Map();
for (const n of byId.values()) {
	const seen = new Set();
	let id = n.id;
	while (id !== undefined) {
		const m = byId.get(id); const f = m.callFrame;
		const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`;
		if (!seen.has(k)) { incl.set(k, (incl.get(k) || 0) + n.self); seen.add(k); }
		id = parent.get(id);
	}
}
for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log((v / 1000).toFixed(1).padStart(8), k);
await b.close();
