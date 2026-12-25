// Kolf's window keeps its size while you play: nothing it says, and no hole added to
// the scoreboard, makes it (or the course) bigger, smaller or somewhere else.
//   npx wrangler dev --var PERSONAL_PREVIEW:1     then   node tests/browser/steady.mjs
import { launch } from './launch.mjs';
const BASE = process.env.BASE || 'http://127.0.0.1:8787/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
// (with real scrollbars, which take up room, as with a mouse on a Mac)
const b = await launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
const errs = [];
const one = async (w, h, personal) => {
	const at = `${personal ? 'katz-brown.com' : 'kolf.golf'} ${w}x${h}`;
	const p = await (await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })).newPage();
	p.on('pageerror', (e) => errs.push(e.message));
	const size = async (wait = 250) => { await p.waitForTimeout(wait); return p.evaluate(() => [window.kolf.kwin, window.kolf.view.canvas].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join(' '); }).join(' | ')); };
	const ev = (f, a) => p.evaluate(f, a);
	await p.goto(`${BASE}?${personal ? 'personal&' : ''}as=steady`);
	await p.waitForFunction(() => window.kolf && (window.kolf.game || window.kolf.spacer));
	let was = await size(personal ? 0 : 500);
	const course = (s) => s.split(' | ')[1].split(' ')[2];
	const moved = [];
	let scrolls = 0;
	const same = async (what, wait) => { const s = await size(wait); if (s !== was) moved.push(`${what}: ${was} → ${s}`); was = s; };
	if (!personal) {
		const intro = course(was);
		await p.click('text=New Game...'); await p.click('.klist .li:has-text("Easy Course")');
		await p.click('.kdialog .xbtn'); await p.click('.kdialog button.default'); // one player
		await p.waitForFunction(() => window.kolf.game && window.kolf.game.items.length);
		was = await size(600);
		// (but for the room a scrollbar takes, if the scoreboard needs one: that's there from the start)
		scrolls = await ev(() => { const el = window.kolf.scoreboard.wrap; return el.classList.contains('scrolls') ? el.offsetHeight - el.clientHeight - 2 : 0; });
		ok(Math.abs(Number(intro) - Number(course(was)) - scrolls) < 1, `${at}: the course is as big in a round as on the intro (${intro}, ${course(was)})`);
	} else await same('just after opening', 900);
	await ev(() => window.kolf.newStatusText('A Rather Long Name’s turn — farthest from the hole')); await same('a long status');
	await ev(() => { const k = window.kolf; k.splashText.textContent = 'Into the water: a stroke, and dropped out of it.'; k.splashDrop.textContent = 'Drop again now'; k.splashEl.hidden = false; }); await same('in the water');
	await ev(() => { window.kolf.splashEl.hidden = true; window.kolf.newStatusText(''); }); await same('out of the water');
	await ev(() => window.kolf.titleChanged('A course whose title goes on and on for longer than the window it is in could ever be wide, more or less')); await same('a long title');
	await ev(() => { const k = window.kolf; for (let i = k.scoreboard.cols.length; i < k.game.highestHole; i++) k.scoreboard.newHole(3); }); await same('every hole on the scoreboard');
	await ev(() => { const s = window.kolf.scoreboard; for (let i = 1; i <= s.cols.length; i++) s.setScore(1, i, 10); }); await same('two-digit scores');
	await ev(() => window.kolf.updateHoleMenu(0)); await same('no holes in the menu');
	ok(!moved.length, `${at}: nothing moves the window (${was})${moved.map((m) => '\n     ' + m).join('')}`);
	const fits = await ev(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth);
	ok(fits, `${at}: and it fits the browser’s`);
	const c = course(was);
	await ev(() => window.kolf.closeGame());
	ok(Math.abs(Number(course(await size(700))) - Number(c) - scrolls) < 1, `${at}: the course is as big back on the intro`);
	await p.close();
};
await Promise.all([one(1010, 967, true), one(1400, 620, true), one(700, 700, true), one(1010, 967, false), one(1440, 790, false), one(700, 800, false), one(375, 667, true)]);
ok(!errs.length, 'no page errors ' + errs.join('; '));
await b.close();
