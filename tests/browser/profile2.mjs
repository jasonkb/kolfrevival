import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto('http://localhost:8642/');
await p.waitForTimeout(2000);
const s = await p.context().newCDPSession(p);
await s.send('Profiler.enable');
await s.send('Profiler.setSamplingInterval', { interval: 100 });
await s.send('Profiler.start');
await p.evaluate(() => { const g = window.kolf.spacer; const t = performance.now(); for (let i = 0; i < 20; i++) g.clock.advanceTo(g.clock.now + 100); window.__t = performance.now() - t; });
const { profile } = await s.send('Profiler.stop');
console.log('sim 2s virtual took', await p.evaluate(() => window.__t));
const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
const dt = profile.timeDeltas; let total = 0;
for (let i = 0; i < profile.samples.length; i++) {
	const n = byId.get(profile.samples[i]); const d = dt[i] || 0; total += d;
	const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`;
	self.set(k, (self.get(k) || 0) + d);
}
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log((v / 1000).toFixed(1).padStart(7), k);
await b.close();
