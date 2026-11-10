import { newGame } from './sim.mjs';
const g = await newGame('intro', 1); g.hidePutter(); g.ignoreEvents(true);
const c = g.clock; const stats = new Map();
for (const t of c.timers) { const f = t.fn; t.fn = () => { const s = performance.now(); f(); const k = f.toString().slice(0, 40); const e = stats.get(k) || [0, 0]; e[0]++; e[1] += performance.now() - s; stats.set(k, e); }; }
const t0 = performance.now(); c.advanceTo(c.now + 1000);
console.log(performance.now() - t0, [...stats].map(([k, [n, t]]) => `${n}x ${t.toFixed(1)}ms ${k}`));
