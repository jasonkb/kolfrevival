import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
p.on('console', (m) => console.log('[console]', m.text()));
await p.goto('http://localhost:8642/');
await p.waitForTimeout(1000);
const t0 = Date.now();
console.log('eval1', await p.evaluate(() => 1 + 1), Date.now() - t0);
const r = await Promise.race([
	p.evaluate(async () => {
		const m = await import('/src/app/dialogs.js');
		const t = performance.now();
		const { builtinEntries, localEntries } = await import('/src/app/catalog.js');
		builtinEntries(); const a = performance.now() - t;
		return 'catalog ' + a;
	}),
	new Promise((r) => setTimeout(() => r('timeout'), 8000)),
]);
console.log(r);
const r2 = await Promise.race([
	p.evaluate(async () => {
		const { renderThumbnail } = await import('/src/app/view.js');
		const { KolfGame, Player } = await import('/src/kolf/game.js');
		const assets = (await import('/src/app/assets.gen.js')).default;
		const t = performance.now();
		await renderThumbnail(KolfGame, Player, assets.courses['Easy.kolf'], 1, 200);
		return 'thumb ' + (performance.now() - t);
	}),
	new Promise((r) => setTimeout(() => r('timeout thumb'), 8000)),
]);
console.log(r2);
await b.close();
