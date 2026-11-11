// The course editor: wall ends snap onto other wall ends, a corner where walls
// meet drags as one (Shift pulls one end away), and every editing step can be
// undone and redone (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y, the editor's buttons).
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
await p.goto('http://localhost:8642/');
await p.waitForTimeout(500);
await p.click('text=New Game...');
await p.click('.treelist .nav .li:has-text("Course")');
await p.click('.klist .li:has-text("Create New")');
await p.click('.kdialog button.default');
await p.waitForFunction(() => window.kolf.game && window.kolf.game.isEditing());
ok(await p.evaluate(() => document.querySelector('.editor .undoredo button').disabled), 'nothing to undo yet');

// three walls: A (100,100)-(200,100) and B (200,100)-(200,200) meet at a corner; C is apart
await p.evaluate(() => {
	const g = window.kolf.game;
	const wallObj = (window.kolf.OBJECTS || []).find?.((o) => o._name === 'wall');
	window.walls = [];
	for (const [x1, y1, x2, y2] of [[100, 100, 200, 100], [200, 100, 200, 200], [300, 300, 340, 300]]) {
		const before = g.items.length;
		document.querySelectorAll('.editor .addlist .li').forEach((li) => { if (li.textContent === 'Wall') li.click(); });
		const w = g.items[before];
		w.startItem.move(x1, y1);
		w.endItem.move(x2, y2);
		window.walls.push(w);
	}
	g.commitEdit();
});
// (undo reloads the hole, so look the walls up afresh each time)
const ends = () => p.evaluate(() => window.kolf.game.items.filter((i) => i.typeName() === 'wall').sort((a, b) => a.curId() - b.curId()).slice(0, 3).map((w) => [w.startItem.x(), w.startItem.y(), w.endItem.x(), w.endItem.y()].map((v) => Math.round(v * 10) / 10)));
const box = await p.locator('canvas.kolf').boundingBox();
const z = await p.evaluate(() => window.kolf.view.zoom);
const at = (x, y) => [box.x + (x + 10.5) * z, box.y + (y + 10.5) * z];
const drag = async (from, to, shift = false) => {
	if (shift) await p.keyboard.down('Shift');
	await p.mouse.move(...at(...from)); await p.mouse.down();
	await p.mouse.move(...at(...to), { steps: 10 }); await p.mouse.up();
	if (shift) await p.keyboard.up('Shift');
	await p.waitForTimeout(50);
};
const e0 = await ends();

// 1. drag the corner: both walls follow
await drag([200, 100], [230, 130]);
const e1 = await ends();
ok(e1[0][2] === 230 && e1[0][3] === 130 && e1[1][0] === 230 && e1[1][1] === 130, 'dragging a corner moves both walls’ ends ' + JSON.stringify(e1.slice(0, 2)));

// 2. drag A's free end near C's start: it snaps exactly onto it
await drag([100, 100], [304, 303]);
const e2 = await ends();
ok(e2[0][0] === 300 && e2[0][1] === 300, `a wall end dropped near another snaps onto it (${e2[0][0]}, ${e2[0][1]})`);
await p.screenshot({ path: S + '/editor-snap.png' });

// 3. Shift-drag the corner: only one end moves
await drag([230, 130], [250, 160], true);
const e3 = await ends();
const moved = [e3[0][2] === 250 && e3[0][3] === 160, e3[1][0] === 250 && e3[1][1] === 160];
ok(moved.filter(Boolean).length === 1, 'Shift-drag pulls one end away from the corner ' + JSON.stringify(e3.slice(0, 2)));

// 4. undo, undo, undo with Ctrl+Z; redo with the editor's button and Ctrl+Y
await p.locator('canvas.kolf').focus();
await p.keyboard.press('Control+z');
ok(JSON.stringify(await ends()) === JSON.stringify(e2), 'Ctrl+Z undoes the Shift-drag');
await p.keyboard.press('Control+z');
ok(JSON.stringify(await ends()) === JSON.stringify(e1), 'and the snap');
await p.click('.editor .undoredo button >> nth=0');
ok(JSON.stringify(await ends()) === JSON.stringify(e0), 'the Undo button undoes the corner drag');
await p.click('.editor .undoredo button >> nth=1');
ok(JSON.stringify(await ends()) === JSON.stringify(e1), 'the Redo button redoes it');
await p.locator('canvas.kolf').focus();
await p.keyboard.press('Control+y');
ok(JSON.stringify(await ends()) === JSON.stringify(e2), 'Ctrl+Y redoes the snap');
// the corner still drags as one after an undo reloaded the hole
await p.evaluate(() => { const g = window.kolf.game; window.walls = g.items.filter((i) => i.typeName() === 'wall').sort((a, b) => a.curId() - b.curId()); });

// 5. a settings change (par) is a step too
await p.click('.editor .addlist .li:has-text("Wall")'); // something new, so redo history is dropped
await p.evaluate(() => window.kolf.game.emit('newSelectedItem', window.kolf.game.holeInfo));
const parInput = p.locator('.editor .cfg input[type=number]').first();
await parInput.fill('5');
await parInput.dispatchEvent('change');
await p.waitForTimeout(700);
await p.locator('canvas.kolf').focus();
await p.keyboard.press('Control+z');
ok(await p.evaluate(() => window.kolf.game.holeInfo.par()) === 3, 'undo puts par back');
await p.keyboard.press('Control+Shift+z');
ok(await p.evaluate(() => window.kolf.game.holeInfo.par()) === 5, 'Ctrl+Shift+Z redoes par');
// 6. undo all the way back: not modified, and nothing more to undo
for (let i = 0; i < 20; i++) await p.evaluate(() => window.kolf.game.undoEdit());
ok(await p.evaluate(() => window.kolf.game.items.filter((i) => i.typeName() === 'wall').length) === 0, 'undo all the way removes the added walls');
ok(await p.evaluate(() => document.querySelector('.editor .undoredo button').disabled && !window.kolf.undoEditAction.enabled), 'Undo is disabled at the start');
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
