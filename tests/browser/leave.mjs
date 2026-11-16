// The last person to leave an online game ends it for good.
//   node tests/browser/leave.mjs            the ?mockdb stand-in: Leave pressed by the last one there
//   SITE=1 node tests/browser/leave.mjs     the Worker (npm run site:dev, EMPTY_GRACE_MS short):
//                                           everyone just closes Kolf, and the server ends it
import { launch } from './launch.mjs';
const SITE = !!process.env.SITE;
const BASE = SITE ? 'http://127.0.0.1:8787/?' : 'http://localhost:8642/?mockdb&';
const who = (n) => (SITE ? `as=leave${n}` : `uid=u_${n}`);
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
await ctx.addInitScript(() => { if (location.search.includes('fresh')) { localStorage.removeItem('kolf.mockdb'); localStorage.removeItem('kolf.netmatch'); } });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errs = [];
const open = async (q, at = '') => {
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(e.message));
	// (at: an invite, '/CODE' on the Worker, '#CODE' on the stand-in)
	await p.goto(at.startsWith('/') ? BASE.replace('/?', at + '?') + q : BASE + q + at);
	if (SITE) await p.waitForFunction(() => document.querySelector('.statusbar .online')?.textContent.includes('Online'), null, { timeout: 20000 });
	else await p.waitForTimeout(600);
	return p;
};
const alice = await open(who('alice') + '&fresh');
let bob = await open(who('bob'));
await alice.click('text=Play Online...');
await alice.fill('.rows.me input.kedit', 'Alice');
await alice.click('.kdialog button:has-text("Host Game")');
await alice.waitForSelector('.netwaitdlg');
const mid = await alice.evaluate(() => window.kolf.lobbyNet.mid);
// Bob opens Alice's invite link (kolf.golf/CODE; #CODE on the stand-in): Kolf opens
// on her game, waiting for him to say who he is
const code = await alice.evaluate(() => document.querySelector('.invite-code').textContent);
ok(/^[A-Z]{5}$/.test(code) && code.toLowerCase() === mid, `the game's invite code is ${code}`);
const link = await alice.evaluate(() => document.querySelector('.invite-link')?.value || '');
ok(SITE ? link.endsWith('/' + code) : link.endsWith('#' + code), 'its invite link ' + link);
await bob.close();
bob = await open(who('bob'), SITE ? `/${code}` : `#${code}`);
await bob.waitForSelector('.codemsg.found', { timeout: 15000 });
ok(await bob.evaluate((c) => document.querySelector('.codeinput').value === c && /Alice/.test(document.querySelector('.codemsg').textContent), code), 'the invite link opens New Game on Alice’s game: ' + await bob.evaluate(() => document.querySelector('.codemsg').textContent));
await bob.fill('.rows.me input.kedit', 'Bob');
await bob.press('.rows.me input.kedit', 'Enter');
await alice.waitForFunction(() => document.querySelectorAll('.netplayers .li').length === 2, null, { timeout: 15000 });
await alice.click('.netwaitdlg button:has-text("Start Game")');
await bob.waitForFunction(() => window.kolf.game && window.kolf.net, null, { timeout: 15000 });

if (!SITE) {
	// Bob closes his tab (that's not leaving for good: he could come back)...
	await bob.close();
	await alice.waitForFunction(() => !window.kolf.net.othersPlaying(), null, { timeout: 15000 });
	// ...then Alice leaves on purpose, and nobody else is there
	await alice.evaluate(() => { window.kolf.closeGame(); });
	await alice.waitForSelector('.kdialog:has-text("ends the game for good")');
	ok(true, 'leaving last warns that it ends the game');
	await alice.click('.kdialog button:has-text("End Game")');
	await alice.waitForFunction(() => !window.kolf.game);
} else {
	// everyone simply closes Kolf
	await bob.close();
	await alice.close();
	await new Promise((r) => setTimeout(r, 9000)); // EMPTY_GRACE_MS plus the room's alarm
}
// Bob comes back: no offer to rejoin, and the game isn't listed
bob = await open(who('bob'));
await bob.waitForTimeout(2500);
ok(!(await bob.evaluate(() => [...document.querySelectorAll('.kdialog')].some((d) => /Rejoin/.test(d.textContent)))), 'nobody is offered to rejoin an ended game');
await bob.click('text=Play Online...');
await bob.waitForFunction(() => !/Looking for games/.test(document.querySelector('.ng-open .netlist').textContent));
await bob.waitForTimeout(500);
const listed = await bob.evaluate((mid) => [...document.querySelectorAll('.netrow')].filter((r) => r.dataset.id === mid).map((r) => r.textContent), mid);
ok(!listed.length, 'the ended game isn’t listed ' + JSON.stringify(listed));
// and the match document says so
await bob.click('.kdialog button:has-text("Cancel")');
bob.evaluate((mid) => window.kolf.enterMatch(mid, 'watch'), mid).catch(() => {});
await bob.waitForSelector('.kdialog:has-text("has ended")', { timeout: 10000 }).catch(() => {});
ok(await bob.evaluate(() => [...document.querySelectorAll('.kdialog')].some((d) => /has ended/.test(d.textContent))), 'the game itself has ended (opening it says so)');
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
