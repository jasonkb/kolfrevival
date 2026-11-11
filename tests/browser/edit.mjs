import { launch } from './launch.mjs';
const S = process.argv[2];
const b = await launch();
const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
const logs = [];
p.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) logs.push(m.text()); });
await p.goto('http://localhost:8642/');
await p.waitForTimeout(500);
await p.click('text=New Game...');
await p.waitForTimeout(300);
await p.click('.treelist .nav .li:nth-child(2)');
await p.click('.klist .li:has-text("Create New")');
await p.click('.kdialog button.default');
await p.waitForTimeout(600);
// Create New starts ready to edit (since 1b2f916)
if (!(await p.evaluate(() => window.kolf.game.isEditing()))) await p.keyboard.press('Control+e');
await p.waitForTimeout(300);
await p.screenshot({ path: S + '/e1.png' });
for (const name of ['Slope', 'Puddle', 'Wall', 'Windmill', 'Sign', 'Bumper']) {
	await p.click(`.editor .klist .li:has-text("${name}")`);
	await p.waitForTimeout(100);
}
const box = await p.locator('canvas.kolf').boundingBox();
const z = await p.evaluate(() => window.kolf.view.zoom);
const at = (x, y) => [box.x + (x + 10) * z, box.y + (y + 10) * z];
// drag the sign (topmost at center) to the top-left
let [x, y] = at(200, 195);
await p.mouse.move(x, y); await p.mouse.down();
[x, y] = at(80, 60);
await p.mouse.move(x, y, { steps: 8 }); await p.mouse.up();
await p.waitForTimeout(200);
await p.screenshot({ path: S + '/e2.png' });
// select windmill config
[x, y] = at(200, 195);
await p.mouse.click(x, y);
await p.waitForTimeout(200);
await p.screenshot({ path: S + '/e3.png' });
const st = await p.evaluate(() => ({ items: window.kolf.game.items.map((i) => i.typeName()), modified: window.kolf.game.modified, title: document.title }));
console.log(st);
// save course
await p.keyboard.press('Control+s');
await p.waitForTimeout(300);
await p.screenshot({ path: S + '/e4.png' });
await p.fill('.kdialog input.kedit', 'Test Course');
await p.click('.kdialog button.default');
await p.waitForTimeout(500);
console.log(await p.evaluate(() => ({ title: document.title, ref: window.kolf.courseRef, lib: JSON.parse(localStorage.getItem('kolf.courses') || '{}') })).then((r) => ({ ...r, lib: Object.values(r.lib).map((c) => [c.name, c.text.length]) })));
console.log(logs.join('\n') || 'no errors');
await b.close();
