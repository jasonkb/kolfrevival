import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto('http://localhost:8642/');
await p.waitForTimeout(1500);
console.log(await p.evaluate(async () => {
	const g = window.kolf.spacer;
	const out = [];
	g.clock.advanceTo(g.clock.now + 1500);
	for (let i = 0; i < 15; i++) {
		const b = g.curBall();
		const t0 = performance.now(); g.fastTimeout(); const t1 = performance.now();
		const t2 = performance.now(); b.collisions(true); const t3 = performance.now();
		out.push(`${(t1 - t0).toFixed(2)} coll:${(t3 - t2).toFixed(2)} vis:${b.isVisible()} pos:${b.x().toFixed(0)},${b.y().toFixed(0)}`);
	}
	return out.join('\n');
}));
await b.close();
