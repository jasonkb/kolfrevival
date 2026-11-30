// katz-brown.com: the water drops your ball out for you; the status bar offers a
// rehit, or a drop again now.
//   npx wrangler dev --var PERSONAL_PREVIEW:1     then   node tests/browser/splash.mjs [shotsdir]
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const b = await launch();
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errs = [];
const p = await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://127.0.0.1:8787/?personal');
await p.waitForFunction(() => window.kolf && window.kolf.game && !window.kolf.game.inPlay, null, { timeout: 20000 });

const shoot = (deg, strength) => p.evaluate(([deg, strength]) => new Promise((res) => {
	const g = window.kolf.game;
	g.putter.setAngleRad(deg * Math.PI / 180);
	g.strength = strength * 8;
	g.shotStart();
	const t = setInterval(() => { if (!g.inPlay && !g.hazardDialogOpen) { clearInterval(t); setTimeout(res, 100); } }, 50);
}), [deg, strength]);

await shoot(140, 6);
// a hole with a pond out in the open (the tutorial's 10th, played on katz-brown.com)
await p.evaluate(async () => { await window.kolf.closeGame(); await window.kolf.tutorial(); });
await p.waitForFunction(() => window.kolf.game && window.kolf.game.currentHole() === 1, null, { timeout: 10000 });
await p.evaluate(async () => { for (const d of document.querySelectorAll('.kdialog')) d._finish && d._finish(undefined); await window.kolf.game.switchHole(10); });
await p.waitForFunction(() => window.kolf.game && window.kolf.game.currentHole() === 10 && !window.kolf.game.inPlay, null, { timeout: 10000 });
const coast = await p.evaluate(() => { const g = window.kolf.game, b = g.curBall(); b.move(185, 137); b.setVisible(true); g.ballMoved(); return [185, 137]; });
await p.evaluate(() => window.kolf.game.curBall().setBeginningOfHole(false));
let splashed = null;
for (const deg of [0]) {
	const before = await p.evaluate(() => { const b = window.kolf.game.curBall(); return [b.x(), b.y()]; });
	await shoot(deg, 3);
	const st = await p.evaluate(() => {
		const g = window.kolf.game, sp = g.splashed(), el = document.querySelector('.statusbar .splash');
		return { sp: sp && { x: sp.x, y: sp.y, rehit: sp.rehit }, shown: el && !el.hidden, text: el && el.textContent, ball: [g.curBall().x(), g.curBall().y()], dialog: !!document.querySelector('.kdialog') };
	});
	if (st.sp) { splashed = { ...st, before, deg }; break; }
}
ok(splashed, `a putt from ${coast} into the pond: ` + JSON.stringify(splashed));
if (splashed) {
	ok(!splashed.dialog && splashed.shown, 'no dialog; the status bar says so and offers the rest: ' + splashed.text);
	await p.screenshot({ path: S + '/splash.png' });
	const score0 = await p.evaluate(() => window.kolf.game.curPlayer().score(10));
	await p.click('.statusbar .splash button:has-text("Rehit")');
	const r = await p.evaluate(() => { const g = window.kolf.game; return { ball: [g.curBall().x(), g.curBall().y()], score: g.curPlayer().score(10), text: document.querySelector('.statusbar .splash').textContent }; });
	ok(Math.hypot(r.ball[0] - splashed.before[0], r.ball[1] - splashed.before[1]) < 1 && r.score === score0, 'Rehit puts it back where it was putted from, no extra stroke: ' + JSON.stringify(r));
	await p.click('.statusbar .splash button:has-text("Drop")');
	const d = await p.evaluate(() => { const g = window.kolf.game; return { ball: [g.curBall().x(), g.curBall().y()], score: g.curPlayer().score(10), wet: g.inHazard(g.curBall()) }; });
	ok(!d.wet && d.score === score0, 'and Drop puts it out of the water again: ' + JSON.stringify(d));
	await shoot(270, 1);
	ok(await p.evaluate(() => document.querySelector('.statusbar .splash').hidden), 'the next shot puts the choice away');
}
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close();
