// Two Kolfs play an online game through the local stand-in (?mockdb):
// lobby, waiting room, streamed shots, authoritative state, hole changes,
// a player leaving (the other putts for them), rejoining, and game over.
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const COURSE = process.env.COURSE || 'Net Test';
// SAME=1: one person on two devices (same account, different seats), like a phone and a laptop
const SAME = !!process.env.SAME;
// SITE=1: against the real Worker (npm run site:dev) instead of the ?mockdb stand-in
const SITE = !!process.env.SITE;
const BASE = SITE ? 'http://127.0.0.1:8787/?' : 'http://localhost:8642/?mockdb&';
const who = (name, seat) => (SITE ? `as=${name}` : `uid=u_${name}`) + (seat ? `&seat=${seat}` : '');
const A_URL = SAME ? who('jason', 'phone') : who('alice');
const B_URL = SAME ? who('jason', 'laptop') : who('bob');
const B_REJOIN = SAME ? who('jason', 'tablet') : who('bob');
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
// a short course with stroke limits, a windmill and a puddle
const NET_TEST = `[0-course@-50,-50]
author=Test
name=Net Test

[1-ball@200,340]
dummykey=true

[1-cup@200,80|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=true
hasFinalLoad=false
maxstrokes=5
par=2

[2-ball@200,350]
dummykey=true

[2-cup@200,60|1]
dummykey=true

[2-hole@-50,-50|0]
borderWalls=true
hasFinalLoad=false
maxstrokes=5
par=3

[2-windmill@110,150|2]
botWallVisible=false
bottom=true
height=60
leftWallVisible=true
rightWallVisible=true
speed=5
topWallVisible=false
width=180

[3-ball@200,340]
dummykey=true

[3-cup@200,70|1]
dummykey=true

[3-hole@-50,-50|0]
borderWalls=true
hasFinalLoad=false
maxstrokes=6
par=3

[3-puddle@175,190|2]
changeEnabled=false
changeEvery=50
height=40
width=50
`;
await ctx.addInitScript((text) => {
	if (location.search.includes('fresh')) {
		localStorage.removeItem('kolf.mockdb');
		localStorage.removeItem('kolf.netmatch');
		localStorage.setItem('kolf.courses', JSON.stringify({ 'local:nettest': { id: 'local:nettest', text, name: 'Net Test', author: 'Test', holes: 3, par: 8, updated: Date.now() } }));
	}
}, NET_TEST);
const errs = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(uid, extra = '') {
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(`[${uid}] ${e.message}\n${e.stack}`));
	p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(`[${uid}] ${m.text()}`); });
	await p.goto(`${BASE}${uid}${extra}`);
	await p.waitForTimeout(600);
	return p;
}
const alice = await open(A_URL, '&fresh');
const bob = await open(B_URL);

// Alice hosts
await alice.click('text=Play Online...');
await alice.waitForSelector('.netlobby');
await alice.click('.kdialog button:has-text("Host New Game")');
await alice.waitForSelector('.kdialog .treelist');
await alice.fill('.player-editor input.kedit', 'Alice');
await alice.click('.treelist .nav .li:has-text("Course")');
await alice.click(`.course-page .li:has-text("${COURSE === 'Practice' ? 'Slope Practice' : COURSE}")`);
await alice.click('.kdialog button.default');
await alice.waitForSelector('.netwaitdlg');

// Bob finds it and joins
await bob.click('text=Play Online...');
await bob.waitForSelector('.netrow:has-text("Waiting for players")');
await bob.click('.netrow:has-text("Waiting for players") >> nth=0');
await bob.click('.kdialog button:has-text("Join")');
await bob.waitForSelector('.player-editor input.kedit');
await bob.fill('.player-editor input.kedit', 'Bob');
await bob.click('.kdialog button.default');
await bob.waitForSelector('.netwaitdlg');
await alice.waitForFunction(() => document.querySelectorAll('.netplayers .li').length === 2, null, { timeout: 8000 });
await alice.screenshot({ path: S + '/waiting.png' });
ok(true, 'Bob appears in Alice’s waiting room');
const hosts = await Promise.all([alice, bob].map((p) => p.evaluate(() => window.kolf.lobbyNet.isHost())));
ok(hosts[0] && !hosts[1], 'only Alice’s Kolf is the host ' + JSON.stringify(hosts));
await alice.click('.netwaitdlg button:has-text("Start Game")');
try { await alice.waitForFunction(() => window.kolf.game && window.kolf.net, null, { timeout: 8000 }); } catch (e) {
	await alice.screenshot({ path: S + '/fail-alice.png' }); await bob.screenshot({ path: S + '/fail-bob.png' });
	console.log(errs.join('\n'));
	console.log(await alice.evaluate(() => JSON.stringify({ data: window.kolf.net && window.kolf.net.data && window.kolf.net.data.status, html: document.querySelector('.kdialog') && document.querySelector('.kdialog').innerText })));
	throw e;
}
await bob.waitForFunction(() => window.kolf.game && window.kolf.net, null, { timeout: 8000 });
const names = await Promise.all([alice, bob].map((p) => p.evaluate(() => window.kolf.game.players.map((x) => x.name()))));
ok(names.every((n) => JSON.stringify(n) === '["Alice","Bob"]'), 'both Kolfs start the same game ' + JSON.stringify(names));

let hazards = 0, staleBoxes = 0, expectAuto = 0, closedEarlier = 0;
// press the default button of the topmost dialog, like a person would
const clickTop = (p) => p.evaluate(() => { const o = [...document.querySelectorAll('.overlay')].pop(); const b = o && o.querySelector('button.default'); if (b) b.click(); return !!b; });
const dismissAll = async (p) => { for (let i = 0; i < 5 && await p.evaluate(() => !!document.querySelector('.overlay')); i++) await clickTop(p); };
const info = (p) => p.evaluate(() => {
	const g = window.kolf.game, n = window.kolf.net;
	return { hole: g.currentHole(), cur: g.curPlayerIdx, acting: n.isActing, seq: n.appliedSeq, status: document.querySelector('.statusbar .msg').textContent,
		balls: g.players.map((x) => [x.ball().x(), x.ball().y(), x.ball().isVisible(), x.ball().curState()]), scores: g.players.map((x) => x.scores()), over: !!g.roundOver };
});
let a = await info(alice), bo = await info(bob);
ok(a.acting && !bo.acting, `Alice putts first; Bob waits (“${bo.status}”)`);

// Shoot from whichever Kolf is acting; Bob's watcher must see the ball move during the shot.
async function shootFrom(p, other, deg, strength, watchMove = false) {
	await p.evaluate(([deg, strength]) => { const g = window.kolf.game; g.putter.setAngleRad(deg * Math.PI / 180); g.strength = strength; g.shotStart(); }, [deg, strength]);
	let sawMove = false;
	if (watchMove) {
		const before = await other.evaluate(() => window.kolf.game.players.map((x) => [x.ball().x(), x.ball().y()]));
		for (let i = 0; i < 30 && !sawMove; i++) {
			await other.waitForTimeout(100);
			const now = await other.evaluate(() => ({ b: window.kolf.game.players.map((x) => [x.ball().x(), x.ball().y()]), playing: !!window.kolf.net.player }));
			if (now.playing && JSON.stringify(now.b) !== JSON.stringify(before)) sawMove = true;
		}
	}
	// answer the hazard question (puddle) like a player would
	for (let i = 0; i < 150; i++) {
		const st = await p.evaluate(() => ({ done: !window.kolf.game.inPlay && !window.kolf.net.publishing && !window.kolf.net.unpublished && !window.kolf.game.hazardDialogOpen, hazard: !!window.kolf.game.hazardDialogOpen }));
		if (st.done) break;
		if (st.hazard) { hazards++; await clickTop(p); }
		await p.waitForTimeout(200);
	}
	const want = await p.evaluate(() => window.kolf.net.appliedSeq);
	try {
		await other.waitForFunction((seq) => window.kolf.net.appliedSeq >= seq && !window.kolf.net.player, want, { timeout: 15000 });
	} catch (e) {
		const dbg = (q) => q.evaluate(() => { const n = window.kolf.net, g = window.kolf.game; return { seq: n.appliedSeq, latest: n.latestSeq, player: !!n.player, pl: n.player && { applied: n.player.applied, last: n.player.lastIndex, ended: n.player.ended, started: n.player.started, t: n.player.t }, pending: !!n.pendingState, pendingHole: n.pendingState && n.pendingState.hole, hole: g.currentHole(), rebuilding: n.rebuilding, queued: n.queuedShotMsgs.length, valid: n.data && n.data.state && n.validState(n.data.state), st: n.data && n.data.state && JSON.stringify(n.data.state).slice(0, 300), roster: n.data && n.data.roster && n.data.roster.length, rec: window.kolf.recorder.active, paused: g.isPaused(), inPlay: g.inPlay }; });
		console.log('want', want, 'shooter', JSON.stringify(await dbg(p)), 'other', JSON.stringify(await dbg(other)));
		console.log(errs.join('\n'));
		throw e;
	}
	return sawMove;
}
const moved = await shootFrom(alice, bob, 30, 25, true);
ok(moved, 'Bob watches Alice’s ball roll while it rolls');
a = await info(alice); bo = await info(bob);
ok(JSON.stringify(a.balls) === JSON.stringify(bo.balls) && JSON.stringify(a.scores) === JSON.stringify(bo.scores), 'after the shot both Kolfs agree exactly ' + JSON.stringify(bo.balls[0]));
ok(bo.acting && !a.acting, 'now it’s Bob’s turn on Bob’s Kolf');
// Bob's aim shows on Alice's screen
await bob.evaluate(() => { const g = window.kolf.game; g.putter.setAngleRad(1.234); });
await alice.waitForTimeout(400);
const aimSeen = await alice.evaluate(() => window.kolf.game.putter.curAngle());
ok(Math.abs(aimSeen - 1.234) < 1e-3, 'Alice sees Bob’s putter aim live ' + aimSeen);
await bob.evaluate(() => window.kolf.replayAction.enabled).then((y) => ok(y, 'Bob can replay Alice’s shot'));

// Play out the course: whoever is acting shoots toward the cup (with some randomness)
let shots = 0, guard = 0;
let leftOnce = false, bob2 = bob;
while (guard++ < 400) {
	const pages = [alice, bob2];
	const states = await Promise.all(pages.map(info));
	if (states.every((s) => s.over)) break;
	const actor = pages.find((_, i) => states[i].acting);
	if (!actor) { await alice.waitForTimeout(150); continue; }
	const other = actor === alice ? bob2 : alice;
	const stale = await actor.evaluate(() => {
		const d = [...document.querySelectorAll('.kdialog')].find((k) => /will start off/.test(k.textContent));
		if (!d) return null;
		const cur = window.kolf.game.curPlayer();
		return cur.ball().beginningOfHole() && d.textContent.includes(cur.name() + ' will start off') ? null : d.textContent;
	});
	if (stale) staleBoxes++;
	// a "will start off" box still open on the waiting Kolf should close itself when this shot starts
	if (await other.evaluate(() => [...document.querySelectorAll('.kdialog')].some((k) => /will start off/.test(k.textContent)))) expectAuto++;
	await dismissAll(actor);
	// aim at the cup
	const aimDeg = await actor.evaluate(() => {
		const g = window.kolf.game, b = g.curBall();
		const cup = g.items.find((i) => i.typeName && i.typeName() === 'cup');
		const dx = (cup ? cup.x() : 200) - b.x(), dy = (cup ? cup.y() : 200) - b.y();
		return Math.atan2(dy, -dx) * 180 / Math.PI + (Math.random() - 0.5) * 20;
	});
	const dist = await actor.evaluate(() => { const g = window.kolf.game, b = g.curBall(); const cup = g.items.find((i) => i.typeName && i.typeName() === 'cup'); return cup ? Math.hypot(cup.x() - b.x(), cup.y() - b.y()) : 100; });
	await shootFrom(actor, other, aimDeg, Math.min(55, 8 + dist / 5), false);
	shots++;
	const s1 = await info(alice), s2 = await info(bob2);
	if (process.env.VERBOSE) console.log('shot', shots, 'hole', s1.hole, 'cur', s1.cur, 'scores', JSON.stringify(s1.scores), s1.status, '|', s2.status);
	if (s1.hole !== s2.hole || JSON.stringify(s1.balls) !== JSON.stringify(s2.balls) || JSON.stringify(s1.scores) !== JSON.stringify(s2.scores)) {
		ok(false, `diverged after shot ${shots}: ${JSON.stringify(s1)} vs ${JSON.stringify(s2)}`);
		break;
	}
	// Midway: Bob closes his tab; Alice should putt for him after 10 s, then Bob rejoins.
	if (!leftOnce && s1.hole === 2 && s1.cur === 1) {
		leftOnce = true;
		closedEarlier += await bob2.evaluate(() => window.kolf.startOffClosed || 0);
		await bob2.close();
		const t0 = Date.now();
		await alice.waitForFunction(() => window.kolf.net.isActing, null, { timeout: 20000 });
		const st = await info(alice);
		ok(Date.now() - t0 > 8000 && /putting for Bob/.test(st.status), `Alice putts for Bob after he leaves (“${st.status}”, ${Date.now() - t0} ms)`);
		await shootFrom(alice, alice, 90, 10, false);
		bob2 = await open(B_REJOIN);
		await bob2.waitForSelector('.kdialog:has-text("Rejoin")', { timeout: 8000 });
		await bob2.click('.kdialog button:has-text("Rejoin")');
		await bob2.waitForFunction(() => window.kolf.game && window.kolf.net && window.kolf.net.appliedSeq > 0 && window.kolf.net.mySeat() === 1, null, { timeout: 15000 });
		const r1 = await info(alice), r2 = await info(bob2);
		ok(r1.hole === r2.hole && JSON.stringify(r1.balls) === JSON.stringify(r2.balls) && JSON.stringify(r1.scores) === JSON.stringify(r2.scores), 'Bob rejoins exactly where the game is');
	}
}
const fa = await info(alice), fb = await info(bob2);
const autoClosed = closedEarlier + (await alice.evaluate(() => window.kolf.startOffClosed || 0)) + (await bob2.evaluate(() => window.kolf.startOffClosed || 0));
if (expectAuto) ok(autoClosed >= expectAuto, `“will start off” closed itself when play moved on (${autoClosed} of ${expectAuto})`);
else console.log('SKIP “will start off” auto-close: this game never left one open on the waiting Kolf');
ok(!staleBoxes, `no stale “will start off” box left in front of the player whose turn it is (${staleBoxes})`);
ok(fa.over && fb.over, `game over on both after ${shots} shots (${hazards} hazard choices)`);
ok(JSON.stringify(fa.scores) === JSON.stringify(fb.scores), 'final scores agree ' + JSON.stringify(fa.scores));
await alice.screenshot({ path: S + '/over-alice.png' });
await bob2.screenshot({ path: S + '/over-bob.png' });
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
