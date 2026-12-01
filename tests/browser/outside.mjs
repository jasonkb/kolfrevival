// The mouse aims and putts from the desktop round Kolf's window, too.
//   npm run dev     then   node tests/browser/outside.mjs
import { launch } from './launch.mjs';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto('http://localhost:8642/');
await p.waitForTimeout(800);
await p.click('text=New Game...');
await p.waitForTimeout(300);
await p.click('.kdialog button.default');
await p.waitForTimeout(800);
const kwin = await p.locator('.kwin').boundingBox();
const state = () => p.evaluate(() => { const g = window.kolf.game; return { angle: g.putter.angle, strokes: g.players[0].scores(), inPlay: g.inPlay }; });
const ok = (cond, msg, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg, extra === undefined ? '' : JSON.stringify(extra)); if (!cond) process.exitCode = 1; };

// left of the window, then right of it: the putter turns to follow
await p.mouse.move(kwin.x / 2, kwin.y + kwin.height / 2);
await p.waitForTimeout(100);
const a = await state();
await p.mouse.move(kwin.x + kwin.width + (1400 - kwin.x - kwin.width) / 2, kwin.y + kwin.height / 2);
await p.waitForTimeout(100);
const c = await state();
ok(JSON.stringify(a.angle) !== JSON.stringify(c.angle), 'moving the mouse outside the window aims the putter', [a.angle, c.angle]);

// press and hold there, let go: a putt
await p.mouse.down();
await p.waitForTimeout(500);
await p.mouse.up();
await p.waitForTimeout(200);
const d = await state();
ok(d.strokes[0] === 1 || d.inPlay, 'pressing and letting go outside the window putts', d);
// a press on the desktop with a menu open only closes the menu
await p.waitForFunction(() => !window.kolf.game.inPlay, null, { timeout: 30000 });
const before = (await state()).strokes;
await p.click('.menubar >> text=Game');
await p.waitForTimeout(150);
await p.mouse.click(kwin.x / 2, kwin.y + kwin.height / 2);
await p.waitForTimeout(300);
const e = await state();
const menuOpen = await p.evaluate(() => !!document.querySelector('.popup'));
ok(!menuOpen && JSON.stringify(e.strokes) === JSON.stringify(before) && !e.inPlay, 'a press outside with a menu open only closes the menu', { menuOpen, ...e });
ok(!errors.length, 'no page errors', errors);
await b.close();
