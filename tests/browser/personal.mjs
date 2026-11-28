// katz-brown.com: Kolf opening on Jason Katz-Brown's course, with a Résumé link.
// Needs the Worker with the preview switch on:
//   npx wrangler dev --var PERSONAL_PREVIEW:1     then   node tests/browser/personal.mjs [shotsdir]
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const b = await launch();
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errs = [];
const page = async (url, opts = {}) => {
	const p = await (await b.newContext({ viewport: { width: 1100, height: 900 }, ...opts })).newPage();
	p.on('pageerror', (e) => errs.push(e.message));
	await p.goto(url);
	return p;
};

const p = await page('http://127.0.0.1:8787/?personal');
await p.waitForFunction(() => window.kolf && window.kolf.game, null, { timeout: 20000 });
const st = await p.evaluate(() => {
	const g = window.kolf.game;
	return { title: document.title, players: g.players.map((x) => x.name()), hole: g.currentHole(), holes: g.highestHole, ref: window.kolf.courseRef,
		link: (() => { const a = document.querySelector('.toolbar a.tb-text'); return a && { text: a.textContent, href: a.href, target: a.target }; })() };
});
ok(st.title === 'Jason Katz-Brown - Kolf', 'the window is titled with the course: ' + st.title);
ok(JSON.stringify(st.players) === '["Guest"]' && st.hole === 1 && st.holes === 7 && st.ref === 'builtin:katz-brown.kolf', 'a one-player game is already going, on hole 1 of 7: ' + JSON.stringify(st));
ok(st.link && st.link.text === 'Jason’s résumé' && st.link.href === 'https://people.csail.mit.edu/jasonkb/' && st.link.target === '_blank', 'the toolbar links to the résumé ' + JSON.stringify(st.link));
await p.waitForTimeout(1200);
await p.screenshot({ path: S + '/personal.png' });

// it's otherwise Kolf: the course is first in New Game (after ending this game)
await p.evaluate(() => window.kolf.closeGame());
await p.waitForFunction(() => !window.kolf.game);
await p.click('text=New Game...');
await p.waitForSelector('.courselist .li');
const first = await p.evaluate(() => document.querySelector('.courselist .li .cname').textContent);
ok(first === 'Jason Katz-Brown', 'New Game lists the course first: ' + first);

// and kolf.golf is untouched
const k = await page('http://127.0.0.1:8787/');
await k.waitForFunction(() => window.kolf && window.kolf.spacer, null, { timeout: 20000 });
ok(await k.evaluate(() => !window.kolf.game && !document.querySelector('.toolbar a.tb-text') && document.title === 'Kolf'), 'kolf.golf still opens on the intro, with no Résumé link');

for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
