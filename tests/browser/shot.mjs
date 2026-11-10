// Usage: node tests/browser/shot.mjs <url> <out.png> [script.js steps...]
import { launch } from './launch.mjs';
const [url, out, ...steps] = process.argv.slice(2);
const b = await launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
const logs = [];
p.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
p.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await p.goto(url);
await p.waitForTimeout(1500);
for (const s of steps) {
	const fn = new Function('p', `return (async () => { ${s} })()`);
	await fn(p);
}
await p.screenshot({ path: out });
console.log(logs.join('\n') || '(no console output)');
await b.close();
