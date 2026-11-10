import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage();
await p.goto('http://localhost:8642/?noloop');
await p.waitForTimeout(1500);
console.log(await p.evaluate(async () => {
	let t = performance.now(); let s = 0; for (let i = 0; i < 1e7; i++) s += i % 7; const loop = performance.now() - t;
	const g = window.kolf.spacer;
	t = performance.now(); for (let i = 0; i < 1000; i++) g.timeout(); const to = performance.now() - t;
	t = performance.now(); for (let i = 0; i < 1000; i++) g.curBall().curVector(); const cv = performance.now() - t;
	t = performance.now(); for (let i = 0; i < 1000; i++) g.course.rectContains(1, 2); const rc = performance.now() - t;
	return { loop, timeout1000: to, curVector1000: cv, rect1000: rc };
}));
await b.close();
