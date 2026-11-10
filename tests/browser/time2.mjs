import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto('http://localhost:8642/?noloop');
await p.waitForTimeout(1500);
console.log(await p.evaluate(async () => {
	const g = window.kolf.spacer;
	const c = g.clock;
	const stats = new Map();
	const origAdv = c.advanceTo.bind(c);
	let fired = 0;
	for (const t of c.timers) { const f = t.fn; t.fn = () => { const s = performance.now(); f(); const k = f.toString().slice(0, 40); const e = stats.get(k) || [0, 0]; e[0]++; e[1] += performance.now() - s; stats.set(k, e); }; }
	const t0 = performance.now();
	c.advanceTo(c.now + 1000);
	const el = performance.now() - t0;
	return { el, now: c.now, stats: [...stats].map(([k, [n, t]]) => `${n}x ${t.toFixed(1)}ms ${k}`) };
}));
await b.close();
