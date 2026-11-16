// Online play must never stall with nobody able to shoot. Two Kolfs (the ?mockdb
// stand-in) start a game, then we force the two stalls the watchdog mends:
// the turn left on a ball that's out of the hole, and the game clock stopped on
// the Kolf whose turn it is. Also: reaching the stroke limit is announced once.
import { launch } from './launch.mjs';
const BASE = 'http://localhost:8642/?mockdb&';
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
await ctx.addInitScript(() => { if (location.search.includes('fresh')) { localStorage.removeItem('kolf.mockdb'); localStorage.removeItem('kolf.netmatch'); } });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errs = [];
const open = async (q) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE + q); await p.waitForTimeout(600); return p; };
const alice = await open('uid=u_alice&fresh');
const bob = await open('uid=u_bob');
await alice.click('text=Play Online...');
await alice.fill('.rows.me input.kedit', 'Alice');
await alice.click('.kdialog button:has-text("Host Game")');
await alice.waitForSelector('.netwaitdlg');
await bob.click('text=Play Online...');
await bob.waitForSelector('.netrow:has-text("Alice") button:has-text("Join")');
await bob.fill('.rows.me input.kedit', 'Bob');
await bob.click('.netrow:has-text("Alice") >> nth=0 >> button:has-text("Join")');
await alice.waitForFunction(() => document.querySelectorAll('.netplayers .li').length === 2);
await alice.click('.netwaitdlg button:has-text("Start Game")');
await alice.waitForFunction(() => window.kolf.net && window.kolf.net.isActing, null, { timeout: 10000 });
await bob.waitForFunction(() => window.kolf.net && window.kolf.game && window.kolf.net.appliedSeq >= 0);

// 1. the turn stranded on Alice's ball, out of the hole, with Bob still to play
await alice.evaluate(() => { const g = window.kolf.game, n = window.kolf.net; g.curBall().setState(2); g.curBall().setVisible(false); n.lastShooterIsMe = true; n.schedulePublish(); });
await bob.waitForFunction(() => window.kolf.game.curPlayerIdx === 0 && window.kolf.game.players[0].ball().curState() === 2, null, { timeout: 8000 });
const t0 = Date.now();
await bob.waitForFunction(() => window.kolf.net.isActing, null, { timeout: 10000 }).catch(() => {});
const both = await Promise.all([alice, bob].map((p) => p.evaluate(() => ({ cur: window.kolf.game.curPlayerIdx, acting: window.kolf.net.isActing }))));
ok(both[1].acting && !both[0].acting, `a turn stuck on a finished ball passes to Bob (${Date.now() - t0} ms) ${JSON.stringify(both)}`);
await alice.waitForFunction(() => window.kolf.game.curPlayerIdx === 1, null, { timeout: 8000 }).catch(() => {});
ok(await alice.evaluate(() => window.kolf.game.curPlayerIdx === 1), 'Alice’s Kolf agrees it’s Bob’s turn');

// 2. Bob's game clock stopped on his turn
await bob.evaluate(() => window.kolf.game.pause());
await bob.waitForFunction(() => !window.kolf.game.isPaused(), null, { timeout: 8000 }).catch(() => {});
ok(await bob.evaluate(() => !window.kolf.game.isPaused()), 'a stopped clock on your turn starts again');

// 3. Bob shoots and keeps going; reaching the maximum is announced once, as a toast, on both
await bob.evaluate(() => {
	window.maxes = 0;
	window.kolf.game.on('maxStrokesHit', () => window.maxes++);
	const g = window.kolf.game; g.holeInfo.setMaxStrokes(1); g.holeInfo.hasMaxStrokes = () => true;
	g.putter.setAngleRad(Math.PI / 2); g.strength = 3; g.shotStart();
});
await alice.waitForFunction(() => document.body.textContent.includes('reached the maximum'), null, { timeout: 15000 }).catch(() => {});
ok(await alice.evaluate(() => document.body.textContent.includes('Bob\'s score has reached the maximum')), 'Alice hears that Bob reached the maximum');
ok(await bob.evaluate(() => !document.querySelector('.kdialog')), 'no box to close on Bob’s Kolf');
const bm = await bob.evaluate(() => window.maxes);
ok(bm === 1, `announced once (${bm})`);
// Hole 2: Bob reaches the limit on his first shot; then Alice's shot must not
// announce Bob again (Kolf used to, after every shot)
const shoot = (p, limit) => p.evaluate(async (limit) => {
	const out = [];
	const g = window.kolf.game;
	g.on('maxStrokesHit', (n) => out.push(n));
	g.on('maxStrokesReached', (n) => out.push('delayed:' + n));
	g.holeInfo.setMaxStrokes(limit); g.holeInfo.hasMaxStrokes = () => true;
	g.putter.setAngleRad(Math.PI / 2); g.strength = 3; g.shotStart();
	for (let i = 0; i < 30 || g.inPlay; i++) await new Promise((r) => setTimeout(r, 100));
	return out;
}, limit);
await bob.waitForFunction(() => window.kolf.net.isActing && window.kolf.game.currentHole() === 2, null, { timeout: 15000 });
const bobNames = await shoot(bob, 1);
ok(JSON.stringify(bobNames) === '["Bob","delayed:Bob"]', 'Bob reaches the limit on hole 2 ' + JSON.stringify(bobNames));
await alice.waitForFunction(() => window.kolf.net.isActing, null, { timeout: 15000 });
const aliceNames = await shoot(alice, 5);
ok(JSON.stringify(aliceNames) === '[]', 'Alice’s next shot doesn’t announce Bob again ' + JSON.stringify(aliceNames));
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
