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
// MAX=2: every hole's stroke limit, so players keep hitting it
const COURSE_TEXT = process.env.MAX ? NET_TEST.replace(/maxstrokes=\d+/g, 'maxstrokes=' + process.env.MAX) : NET_TEST;
await ctx.addInitScript((text) => {
	if (location.search.includes('fresh')) {
		localStorage.removeItem('kolf.mockdb');
		localStorage.removeItem('kolf.netmatch');
		localStorage.setItem('kolf.courses', JSON.stringify({ 'local:nettest': { id: 'local:nettest', text, name: 'Net Test', author: 'Test', holes: 3, par: 8, updated: Date.now() } }));
	}
}, COURSE_TEXT);
const errs = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(uid, extra = '') {
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(`[${uid}] ${e.message}\n${e.stack}`));
	p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(`[${uid}] ${m.text()}`); });
	await p.goto(`${BASE}${uid}${extra}`);
	await p.waitForTimeout(600);
	await p.evaluate(() => { window.cues = []; window.kolf.turnCue.onCue = (c) => window.cues.push(c.text + (c.dim ? ' [dim]' : '')); });
	return p;
}
const alice = await open(A_URL, '&fresh');
const bob = await open(B_URL);

// Alice opens Play Online: nobody is hosting, so the New Game dialog's online
// side is ready to host
await alice.click('text=Play Online...');
await alice.waitForFunction(() => { const l = document.querySelector('.ng-open .netlist'); return l && !/Looking for games/.test(l.textContent); });
ok(await alice.evaluate(() => { const d = document.querySelector('.kdialog button.default'); return d && /Host Game/.test(d.textContent) && document.querySelector('.seg.on')?.dataset.mode === 'online'; }), 'Play Online opens New Game on its online side, ready to host');
await alice.fill('.rows.me input.kedit', 'Alice');
await alice.click(`.courselist .li:has-text("${COURSE === 'Practice' ? 'Slope Practice' : COURSE}")`);
await alice.click('.kdialog button:has-text("Host Game")');
await alice.waitForSelector('.netwaitdlg');
const code = await alice.evaluate(() => document.querySelector('.invite-code').textContent);
ok(/^[A-Z]{5}$/.test(code), 'the waiting room shows the game’s invite code ' + code);

// Bob opens New Game, switches to Online: Alice's game is listed, but he types her code
await bob.click('text=New Game...');
await bob.click('.seg[data-mode=online]');
await bob.waitForSelector('.netrow:has-text("Alice") button:has-text("Join")');
ok(await bob.evaluate(() => /1 open/.test(document.querySelector('.segbar').textContent)), 'the Online choice says a game is open');
await bob.fill('.codeinput', 'QQQQQ');
await bob.press('.codeinput', 'Enter');
await bob.waitForSelector('.codemsg.warn:has-text("no game")');
ok(true, 'a wrong code says there’s no such game');
await bob.fill('.rows.me input.kedit', 'Bob');
await bob.fill('.codeinput', code.toLowerCase().split('').join(' '));
await bob.press('.codeinput', 'Enter');
await bob.waitForSelector('.netwaitdlg');
await alice.waitForFunction(() => document.querySelectorAll('.netplayers .li').length === 2, null, { timeout: 8000 });
await alice.screenshot({ path: S + '/waiting.png' });
{
	// both pages share one browser, so Bob's Kolf remembered Alice's pink: he must get another color
	const cols = await alice.evaluate(() => [...document.querySelectorAll('.netplayers .ballswatch')].map((e) => getComputedStyle(e).backgroundColor));
	const { colorDistance } = await import('../../src/app/colors.js');
	const hexOf = (rgb) => '#' + rgb.match(/\d+/g).slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('');
	const d = colorDistance(hexOf(cols[0]), hexOf(cols[1]));
	ok(d >= 20, `Bob’s ball doesn’t look like Alice’s (${cols.join(' vs ')}, ΔE ${d.toFixed(1)})`);
}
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

let hazards = 0, staleBoxes = 0;
const bobCues = [];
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
// ...see-through, in Bob's ball colour, so it never looks like Alice's own to play
const tint = await alice.evaluate(() => { const pt = window.kolf.game.putter; return { pen: pt.pen(), mine: window.kolf.game.curBall().color() }; });
const bobsOwn = await bob.evaluate(() => window.kolf.game.putter.pen());
ok(tint.pen.alpha < 255 && JSON.stringify(tint.pen.color) === JSON.stringify(tint.mine) && !bobsOwn.alpha && bobsOwn.color.r === 0 && bobsOwn.color.g === 0 && bobsOwn.color.b === 0,
	`Bob’s putter is see-through in his colour on Alice’s screen, solid black on his own (${JSON.stringify(tint.pen.color)} α${tint.pen.alpha}; ${JSON.stringify(bobsOwn.color)})`);
if (process.env.SHOTS) for (const [p, n] of [[alice, 'alice'], [bob, 'bob']]) {
	const b = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(), bl = window.kolf.game.curBall(); return { x: r.x + bl.x() - 40, y: r.y + bl.y() - 40 }; });
	await p.screenshot({ path: `${process.env.SHOTS}/putter-${n}.png`, clip: { x: b.x, y: b.y, width: 80, height: 80 } });
}
await bob.evaluate(() => window.kolf.replayAction.enabled).then((y) => ok(y, 'Bob can replay Alice’s shot'));
// Bob pulls his putter back (holding space): Alice watches the backswing grow as it happens
{
	await dismissAll(bob);
	await bob.evaluate(() => { window.kolf.game.putter.setAngleRad(Math.PI / 2); });
	await bob.waitForTimeout(200);
	await bob.keyboard.down(' ');
	const lens = [], own = [];
	for (let i = 0; i < 12; i++) {
		await alice.waitForTimeout(60);
		lens.push(await alice.evaluate(() => window.kolf.game.putter.curLen()));
		own.push(await bob.evaluate(() => window.kolf.game.putter.curLen()));
	}
	await bob.keyboard.up(' ');
	const grew = new Set(lens).size;
	ok(Math.max(...lens) > 12 && grew >= 5, `Alice watches Bob’s backswing as he pulls back (her putter: ${lens.join(' ')}; his: ${own.join(' ')})`);
	for (let i = 0; i < 150; i++) {
		const st = await bob.evaluate(() => ({ done: !window.kolf.game.inPlay && !window.kolf.net.publishing && !window.kolf.net.unpublished && !window.kolf.game.hazardDialogOpen, hazard: !!window.kolf.game.hazardDialogOpen }));
		if (st.done) break;
		if (st.hazard) await clickTop(bob);
		await bob.waitForTimeout(200);
	}
	const want = await bob.evaluate(() => window.kolf.net.appliedSeq);
	await alice.waitForFunction((seq) => window.kolf.net.appliedSeq >= seq && !window.kolf.net.player, want, { timeout: 15000 });
}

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
	if (await pages[0].evaluate(() => [...document.querySelectorAll('.kdialog')].some((k) => /will start off/.test(k.textContent)))) staleBoxes++;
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
	if (process.env.VERBOSE) console.log('shot', shots, 'by', actor === alice ? 'A' : 'B', 'hole', s1.hole, 'cur', s1.cur, 'scores', JSON.stringify(s1.scores), 'states', JSON.stringify(s1.balls.map((x) => x[3] + (x[2] ? 'v' : 'h'))), s1.status, '|', s2.status, JSON.stringify(s2.balls.map((x) => x[3] + (x[2] ? 'v' : 'h'))));
	if (s1.hole !== s2.hole || JSON.stringify(s1.balls) !== JSON.stringify(s2.balls) || JSON.stringify(s1.scores) !== JSON.stringify(s2.scores)) {
		ok(false, `diverged after shot ${shots}: ${JSON.stringify(s1)} vs ${JSON.stringify(s2)}`);
		break;
	}
	// Midway: Bob closes his tab; Alice should putt for him after 10 s, then Bob rejoins.
	if (!leftOnce && s1.hole === 2 && s1.cur === 1) {
		leftOnce = true;
		bobCues.push(...await bob2.evaluate(() => window.cues));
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
ok(!staleBoxes, `no “will start off” box to close: the turn cue on the course says it (${staleBoxes})`);
const aliceCues = await alice.evaluate(() => window.cues);
bobCues.push(...await bob2.evaluate(() => window.cues));
if (process.env.VERBOSE) console.log('cues', JSON.stringify(aliceCues), JSON.stringify(bobCues));
ok(aliceCues.some((t) => /^(Your turn!|You tee off!) \[dim\]$/.test(t)) && aliceCues.some((t) => /^Bob(’s turn| tees off)/.test(t)), `Alice’s Kolf shows whose turn it is (${aliceCues.slice(0, 4).join(' / ')}…)`);
ok(bobCues.some((t) => /^(Your turn!|You tee off!) \[dim\]$/.test(t)) && bobCues.some((t) => /^Alice(’s turn| tees off)/.test(t)), `Bob’s Kolf shows whose turn it is (${bobCues.slice(0, 4).join(' / ')}…)`);
const all = [...aliceCues, ...bobCues];
ok(all.every((t) => /^(You|Putt for)/.test(t) === / \[dim\]$/.test(t)), 'the course dims only for your own turns, every time; never for someone else’s');
ok(fa.over && fb.over, `game over on both after ${shots} shots (${hazards} hazard choices)`);
ok(JSON.stringify(fa.scores) === JSON.stringify(fb.scores), 'final scores agree ' + JSON.stringify(fa.scores));
await alice.screenshot({ path: S + '/over-alice.png' });
await bob2.screenshot({ path: S + '/over-bob.png' });
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
