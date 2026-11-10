import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto('http://localhost:8642/?noloop');
await p.waitForTimeout(3000);
const r = await p.evaluate(() => {
	const k = window.kolf; const v = k.view; const g = k.spacer;
	let t = performance.now(); for (let i = 0; i < 5; i++) v.render(); const render = (performance.now() - t) / 5;
	t = performance.now(); g.clock.advanceTo(g.clock.now + 100); const sim = performance.now() - t;
	return { render, sim, items: g.course.items.size };
});
console.log(r);
await b.close();
