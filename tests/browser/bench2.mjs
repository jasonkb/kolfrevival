import { launch } from './launch.mjs';
for (const headless of [true]) {
	const b = await launch();
	const p = await b.newPage();
	await p.goto('about:blank');
	console.log(headless, await p.evaluate(() => {
		class V { constructor(m, d) { this.m = m; this.d = d; } clone() { return new V(this.m, this.d); } }
		const v = new V(1, 2);
		let t = performance.now(); let s = 0; for (let i = 0; i < 1e7; i++) s += i % 7; const loop = performance.now() - t;
		t = performance.now(); for (let i = 0; i < 1e5; i++) v.clone(); const cl = performance.now() - t;
		return { loop, clone1e5: cl };
	}));
	await b.close();
}
