// Solid walls and round balls (game.newPhysics) against Kolf's original physics.
//
//   node tests/physics.mjs [shotsPerHole]
//
// 1. Random shots on every hole of every built-in course. After every frame,
//    every rolling ball is checked against every visible wall: it must not be
//    inside it (closer than its radius plus the wall's half-thickness, less a
//    pixel of slack), and its path that frame must not cross it (moving walls:
//    see "squeezed" below). Kolf's
//    physics breaks both, mostly in corners and windmills; the new physics
//    should break neither.
// 2. Balls hitting balls: head-on, a cut, and a glancing hit, checked against
//    what billiard-ball physics says (direction along the line of centres,
//    near-right-angle split, momentum conserved).
import { newGame, runShot, shoot, BallState } from './sim.mjs';
import { KolfGame, Player } from '../src/kolf/game.js';
import { Rtti } from '../src/kolf/canvasitem.js';
import { BALL_R } from '../src/kolf/ball.js';
import { parseColor } from '../src/engine/qcolor.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const PER_HOLE = Number(process.argv[2] || 6);
const COURSES = ['Easy.kolf', 'Medium.kolf', 'Hard.kolf', 'Classic.kolf', 'ReallyEasy', 'Practice', 'Impossible', 'USApro'];

function segDist(px, py, ax, ay, bx, by) {
	const lx = bx - ax, ly = by - ay, l2 = lx * lx + ly * ly;
	let k = l2 ? ((px - ax) * lx + (py - ay) * ly) / l2 : 0;
	k = Math.max(0, Math.min(1, k));
	return Math.hypot(px - ax - lx * k, py - ay - ly * k);
}
function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
	const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
	return o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0;
}
const wallR = (w) => Math.max(1, (w.pen ? w.pen().width : 3) / 2 - 0.5);

// a small deterministic random
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

async function wallRun(newPhysics) {
	seed = 12345;
	const stats = { shots: 0, inside: 0, crossed: 0, squeezed: 0, worst: [], holes: 0 };
	for (const course of COURSES) {
		for (let hole = 1; hole <= 18; hole++) {
			let g;
			try { g = await newGame(course, 1, hole, {}); } catch { break; }
			if (g.currentHole() !== hole || g.roundOver) { g.destroy?.(); break; }
			stats.holes++;
			g.newPhysics = newPhysics;
			g.setSound(false);
			const ball = g.players[0].ball();
			let prev = null;
			let badThisShot = false;
			const lastSeen = new Map();
			let frame = 0, squeezedAt = -99;
			g.onTick = () => {
				frame++;
				if (!ball.isVisible() || ball.curState() === BallState.Holed) { prev = null; return; }
				const x = ball.x(), y = ball.y();
				// riding a floater's deck, the ball goes over the walls below it
				const deckAt = (px, py) => g.canvas().allItems().find((d) => d.isDeck && d.isVisible() && px >= d.x() && px <= d.x() + d.width() && py >= d.y() && py <= d.y() + d.height());
				const decks = [deckAt(x, y), prev && deckAt(prev[0], prev[1])].filter(Boolean);
				for (const w of g.canvas().allItems()) {
					if (w.rtti !== Rtti.Wall || !w.isVisible()) continue;
					if (decks.length && !decks.includes(w.carrier)) continue;
					const sp = w.startPoint(), ep = w.endPoint();
					const ax = sp.x + w.x(), ay = sp.y + w.y(), bx = ep.x + w.x(), by = ep.y + w.y();
					const d = segDist(x, y, ax, ay, bx, by);
					const moving = !!(w.xVelocity() || w.yVelocity() || (w.carrier && w.carrier.xVelocity && (w.carrier.xVelocity() || w.carrier.yVelocity())));
					if (d < BALL_R + wallR(w) - 1 && moving) {
						// a floater can pin a ball against a fixed wall in a gap narrower
						// than the ball: there's no right answer, and the fixed wall wins
						stats.squeezed++;
						squeezedAt = frame;
					} else if (d < BALL_R + wallR(w) - 1) {
						stats.inside++;
						badThisShot = true;
						if (stats.worst.length < 6) stats.worst.push(`${course} #${hole}: inside a ${moving ? 'moving ' : ''}${w.constructor.name}${w.carrier ? ' of a ' + w.carrier.constructor.name : ''} by ${(BALL_R + wallR(w) - d).toFixed(1)} px at (${x.toFixed(1)}, ${y.toFixed(1)}) from (${prev ? prev.map((v) => v.toFixed(1)).join(', ') : '-'}), state ${ball.curState()}, wall (${ax},${ay})-(${bx},${by})`);
					}
					// a moving wall (a windmill's guard, a floater's side): through it if the
					// path crosses both where it was last frame and where it is now
					const was = lastSeen.get(w);
					lastSeen.set(w, [ax, ay, bx, by]);
					const through = moving ? !!(was && crosses(...was, prev?.[0], prev?.[1], x, y) && crosses(ax, ay, bx, by, prev?.[0], prev?.[1], x, y)) : crosses(ax, ay, bx, by, prev?.[0], prev?.[1], x, y);
					// (once a floater has passed over a ball it pinned, the ball is on its far side)
					if (prev && Math.hypot(x - prev[0], y - prev[1]) < 25 && through && !(moving && frame - squeezedAt <= 3)) {
						stats.crossed++;
						badThisShot = true;
						if (stats.worst.length < 6) stats.worst.push(`${course} #${hole}: went through a ${w.constructor.name}${w.carrier ? ' of a ' + w.carrier.constructor.name : ''} from (${prev.map((v) => v.toFixed(1)).join(', ')}) to (${x.toFixed(1)}, ${y.toFixed(1)}), state ${ball.curState()}, wall (${ax},${ay})-(${bx},${by})`);
					}
				}
				prev = [x, y];
			};
			for (let s = 0; s < PER_HOLE && !g.roundOver && g.currentHole() === hole; s++) {
				prev = null;
				badThisShot = false;
				if (ball.curState() === BallState.Holed) break;
				shoot(g, rnd() * Math.PI * 2, 20 + rnd() * 60);
				await runShot(g, 40000);
				stats.shots++;
			}
			g.onTick = null;
			g.destroy?.();
		}
	}
	return stats;
}

const classic = await wallRun(false);
const solid = await wallRun(true);
console.log(`Kolf's physics:  ${classic.shots} shots on ${classic.holes} holes, ${classic.inside} frames inside a wall, ${classic.crossed} crossings (and ${classic.squeezed} frames under a moving wall)`);
for (const w of classic.worst) console.log('   ', w);
console.log(`solid walls:     ${solid.shots} shots on ${solid.holes} holes, ${solid.inside} frames inside a wall, ${solid.crossed} crossings (and ${solid.squeezed} frames squeezed under a moving wall)`);
for (const w of solid.worst) console.log('   ', w);
ok(solid.crossed === 0, 'with solid walls, no ball ever goes through a wall');
ok(solid.inside === 0, 'with solid walls, no ball ever ends a frame inside a wall');
ok(classic.crossed + classic.inside > 0, 'Kolf’s physics does let balls into and through walls (what we fixed)');

// ---- a box: shots into its corners
{
	const box = `[0-course@-50,-50]
author=Test
name=Box

[1-ball@200,200]
dummykey=true

[1-cup@380,380|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=false
hasFinalLoad=false
maxstrokes=0
par=3

[1-wall@-50,-50|2]
startPoint=120,120
endPoint=280,120

[1-wall@-50,-50|3]
startPoint=280,120
endPoint=280,280

[1-wall@-50,-50|4]
startPoint=280,280
endPoint=120,280

[1-wall@-50,-50|5]
startPoint=120,280
endPoint=120,120
`;
	for (const np of [false, true]) {
		let escaped = 0, n = 0, insideFrames = 0;
		for (let k = 0; k < 4 * 41; k++) {
			const p = new Player(); p.setName('A'); p.setId(1); p.ball().setColor(parseColor('yellow'));
			const g = new KolfGame([p], box, { filename: 'box', host: {} });
			await g.startFirstHole(1);
			g.newPhysics = np;
			g.setSound(false);
			const b = p.ball();
			// aim at a corner, give or take a few degrees, hard
			const corner = [[120, 120], [280, 120], [280, 280], [120, 280]][k % 4];
			const ang = Math.atan2(-(corner[1] - 200), corner[0] - 200) + ((k >> 2) - 20) * 0.5 * Math.PI / 180;
			const box4 = [[120, 120, 280, 120], [280, 120, 280, 280], [280, 280, 120, 280], [120, 280, 120, 120]];
			g.onTick = () => {
				if (!b.isVisible()) return;
				if (box4.some(([ax, ay, bx, by]) => segDist(b.x(), b.y(), ax, ay, bx, by) < BALL_R + 1 - 1)) insideFrames++;
			};
			shoot(g, ang + Math.PI, 40 + ((k * 37) % 60));
			await runShot(g, 60000);
			n++;
			if (b.x() < 120 || b.x() > 280 || b.y() < 120 || b.y() > 280) escaped++;
			g.destroy?.();
		}
		console.log(`box corners, ${np ? 'solid walls' : 'Kolf’s physics'}: ${escaped} of ${n} hard shots into the corners escaped the box; ${insideFrames} frames inside its walls`);
		if (np) ok(escaped === 0 && insideFrames === 0, 'no ball gets into or out through a box’s corners');
	}
}

// ---- ball on ball
async function collide(np, { offset, speed = 4 }) {
	const course = `[0-course@-50,-50]
author=Test
name=Open

[1-ball@100,200]
dummykey=true

[1-cup@380,380|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=false
hasFinalLoad=false
maxstrokes=0
par=3
`;
	const ps = [1, 2].map((i) => { const p = new Player(); p.setName('P' + i); p.setId(i); p.ball().setColor(parseColor(i === 1 ? 'yellow' : 'blue')); return p; });
	const g = new KolfGame(ps, course, { filename: 'open', host: {} });
	await g.startFirstHole(1);
	g.newPhysics = np;
	g.setSound(false);
	const [a, b] = ps.map((p) => p.ball());
	b.setBeginningOfHole(false); b.setVisible(true);
	b.setDoDetect(false); b.move(200, 200 + offset); b.setDoDetect(true);
	b.setState(BallState.Stopped);
	a.setDoDetect(false); a.move(100, 200); a.setDoDetect(true);
	a.setVisible(true);
	// roll A along +x at `speed` px per frame, no friction (to read the pure collision)
	g.inPlay = true;
	a.setState(BallState.Rolling);
	a.setVelocity(speed, 0);
	const fr = a.friction; a.friction = () => {}; b.friction = () => {};
	let hitAt = null;
	for (let i = 0; i < 400 && !hitAt; i++) {
		g.clock.advanceTo(g.clock.now + 11);
		if (b.xVelocity() || b.yVelocity()) hitAt = i;
	}
	const va = [a.xVelocity(), a.yVelocity()], vb = [b.xVelocity(), b.yVelocity()];
	a.friction = fr;
	g.destroy?.();
	return { va, vb, hit: hitAt !== null };
}
const deg = (v) => Math.atan2(v[1], v[0]) * 180 / Math.PI;
const mag = (v) => Math.hypot(v[0], v[1]);
for (const np of [false, true]) {
	const label = np ? 'round balls' : 'Kolf’s physics';
	const head = await collide(np, { offset: 0.001 });
	const cut = await collide(np, { offset: 3.5 }); // half a ball: a 30° cut
	const thin = await collide(np, { offset: 6 });
	const show = (r) => r.hit ? `A ${mag(r.va).toFixed(2)} @ ${deg(r.va).toFixed(0)}°, B ${mag(r.vb).toFixed(2)} @ ${deg(r.vb).toFixed(0)}°` : 'no contact';
	console.log(`${label}: head-on ${show(head)} | half-ball ${show(cut)} | thin ${show(thin)}`);
	if (!np) continue;
	ok(head.hit && mag(head.vb) > 3.6 && mag(head.va) < 0.4 && Math.abs(deg(head.vb)) < 2, 'head-on: the struck ball takes nearly all the speed, straight on');
	// the struck ball leaves along the line of centres: for an offset o, at asin(o / 7) below the line
	const want = (o) => Math.asin(o / (2 * BALL_R)) * 180 / Math.PI; // (canvas y points down)
	ok(cut.hit && Math.abs(deg(cut.vb) - want(3.5)) < 3, `half-ball hit: the struck ball leaves along the line of centres (${deg(cut.vb).toFixed(1)}°, expected ${want(3.5).toFixed(1)}°)`);
	ok(thin.hit && Math.abs(deg(thin.vb) - want(6)) < 3, `thin hit: likewise (${deg(thin.vb).toFixed(1)}°, expected ${want(6).toFixed(1)}°)`);
	const split = Math.abs(deg(cut.va) - deg(cut.vb));
	ok(split > 80 && split < 100, `the two balls part at nearly a right angle, as billiard balls do (${split.toFixed(0)}°)`);
	const px = cut.va[0] + cut.vb[0], py = cut.va[1] + cut.vb[1];
	ok(Math.abs(px - 4) < 0.05 && Math.abs(py) < 0.05, `momentum is conserved (${px.toFixed(3)}, ${py.toFixed(3)})`);
}
// ---- a box's bottom corners: Kolf drew the bottom wall a pixel up from where the
// side walls end, leaving two stubs below a bridge or floater. A ball rolling
// just clear of the bottom edge should go straight by, not clip a stub.
async function skim(np, y) {
	const course = `[0-course@-50,-50]
author=Test
name=Skim

[1-ball@300,${y}]
dummykey=true

[1-bridge@150,150|1]
botWallVisible=true
height=40
leftWallVisible=true
rightWallVisible=true
topWallVisible=true
width=100

[1-cup@380,380|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=false
hasFinalLoad=false
maxstrokes=0
par=3
`;
	const p = new Player(); p.setName('A'); p.setId(1); p.ball().setColor(parseColor('yellow'));
	const g = new KolfGame([p], course, { filename: 'skim', host: {} });
	g.newPhysics = np;
	await g.startFirstHole(1);
	g.setSound(false);
	const b = p.ball();
	b.setDoDetect(false); b.move(300, y); b.setDoDetect(true);
	g.inPlay = true;
	b.setState(BallState.Rolling);
	b.setVelocity(-4, 0);
	b.friction = () => {};
	for (let i = 0; i < 60; i++) g.clock.advanceTo(g.clock.now + 11);
	const r = { x: b.x(), y: b.y(), vx: b.xVelocity(), vy: b.yVelocity() };
	g.destroy?.();
	return r;
}
{
	// the bottom wall's centre line is at 189 (150 + 40 - 1), 1 px thick each side; a ball at
	// y = 194 clears it by half a pixel, but met the old stubs (ends at 190) 0.5 px deep
	const r = await skim(true, 194);
	const old = await skim(false, 194);
	console.log(`skimming a box's bottom edge: Kolf’s physics ends at (${old.x.toFixed(1)}, ${old.y.toFixed(1)}) v (${old.vx.toFixed(2)}, ${old.vy.toFixed(2)}); solid walls (${r.x.toFixed(1)}, ${r.y.toFixed(1)}) v (${r.vx.toFixed(2)}, ${r.vy.toFixed(2)})`);
	ok(r.vx === -4 && r.vy === 0 && r.y === 194 && r.x < 100, 'a ball skimming past a box’s bottom corners goes straight by (the corners are flush)');
}
// ---- riding a floater (Medium, hole 8): its deck slides over a wall, and a ball
// on it goes over the wall too. A ball on the deck bounces off the floater's own
// walls as off any wall; one on the ground gets the floater's motion in the bounce.
{
	const g = await newGame('Medium.kolf', 1, 8, {});
	g.newPhysics = true;
	g.setSound(false);
	const b = g.players[0].ball();
	const fl = g.items.find((i) => i.isDeck);
	const wallX = 193;
	// wait for the floater to head left, sitting right of the wall
	let guard = 0;
	while (!(fl.xVelocity() < 0 && fl.x() > wallX + 30) && guard++ < 5000) g.clock.advanceTo(g.clock.now + 11);
	// set the ball down on the deck, right of the wall (which the deck will carry it across)
	b.setDoDetect(false); b.move(fl.x() + 40, fl.y() + fl.height() / 2); b.setDoDetect(true);
	b.setVisible(true); b.setState(BallState.Stopped); b.setVelocity(0, 0);
	const offset = [b.x() - fl.x(), b.y() - fl.y()];
	let minX = b.x();
	for (let i = 0; i < 400; i++) { g.clock.advanceTo(g.clock.now + 11); minX = Math.min(minX, b.x()); if (fl.xVelocity() > 0) break; }
	const drift = Math.hypot(b.x() - fl.x() - offset[0], b.y() - fl.y() - offset[1]);
	ok(minX < wallX - 60 && drift < 0.5, `a ball resting on Medium #8's floater rides it over the wall below (to x ${minX.toFixed(1)}, ${drift.toFixed(2)} px off its spot on the deck)`);

	// rolling across the deck into its right side: an ordinary bounce
	while (!(fl.x() > wallX - 60 && fl.x() < wallX - 20)) g.clock.advanceTo(g.clock.now + 11);
	b.setDoDetect(false); b.move(fl.x() + fl.width() - 40, fl.y() + fl.height() / 2); b.setDoDetect(true);
	g.inPlay = true;
	b.setState(BallState.Rolling);
	b.setVelocity(3, 0);
	const fr = b.friction; b.friction = () => {};
	let after = null;
	for (let i = 0; i < 60 && !after; i++) { g.clock.advanceTo(g.clock.now + 11); if (b.xVelocity() < 0) after = [b.xVelocity(), b.yVelocity()]; }
	ok(after && Math.abs(after[0] + 3 / 1.2) < 0.02 && Math.abs(after[1]) < 0.02, `a ball rolling on the deck bounces off the floater's own wall like any wall (v ${after && after.map((v) => v.toFixed(3)).join(', ')}, expected ${(-3 / 1.2).toFixed(3)}, 0)`);
	// rolling on the ground into the floater's right side, from outside: the wall's motion counts
	while (!(fl.xVelocity() < 0 && fl.x() > wallX - 40 && fl.x() < wallX)) g.clock.advanceTo(g.clock.now + 11);
	const wv = [fl.xVelocity() / 2, fl.yVelocity() / 2]; // (it moves every other tick; the ball, every tick)
	b.setDoDetect(false); b.move(fl.x() + fl.width() + 25, fl.y() + fl.height() / 2); b.setDoDetect(true);
	b.setState(BallState.Rolling);
	b.setVelocity(-3, 0);
	after = null;
	for (let i = 0; i < 60 && !after; i++) { g.clock.advanceTo(g.clock.now + 11); if (b.xVelocity() > 0) after = [b.xVelocity(), b.yVelocity()]; }
	const e = 1 / 1.2, want = -e * (-3 - wv[0]) + wv[0];
	ok(after && Math.abs(after[0] - want) < 0.02 && Math.abs(after[1]) < 0.02 && Math.abs(want - 3 * e) > 0.3, `a ball on the ground bouncing off the floater's moving wall takes on its motion (vx ${after && after[0].toFixed(3)}, expected ${want.toFixed(3)}; off a still wall it'd be ${(3 * e).toFixed(3)})`);
	b.friction = fr;
	g.destroy?.();
}
// ---- struck by a windmill's guard: a resting ball leaves at (1 + e) times the
// guard's speed, as off anything much heavier than it (e = 1/1.2, Kolf's walls)
{
	const course = `[0-course@-50,-50]
author=Test
name=Mill

[1-ball@60,300]
dummykey=true

[1-cup@380,380|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=false
hasFinalLoad=false
maxstrokes=0
par=3

[1-windmill@100,100|2]
botWallVisible=false
bottom=true
height=100
leftWallVisible=true
rightWallVisible=true
speed=5
topWallVisible=true
width=120
`;
	const p = new Player(); p.setName('A'); p.setId(1); p.ball().setColor(parseColor('yellow'));
	const g = new KolfGame([p], course, { filename: 'mill', host: {} });
	g.newPhysics = true;
	await g.startFirstHole(1);
	g.setSound(false);
	const guard = g.canvas().allItems().find((i) => i.constructor.name === 'WindmillGuard');
	const b = p.ball();
	// wait for it to head right, from the left end; time it over a few ticks
	// (its real speed per physics tick); then set a ball down in its way
	let n = 0;
	while (!(guard.xVelocity() > 0 && guard.x() + guard.startPoint().x < 106) && n++ < 5000) g.clock.advanceTo(g.clock.now + 11);
	const x0 = guard.x();
	for (let i = 0; i < 6; i++) g.clock.advanceTo(g.clock.now + 11);
	const per = (guard.x() - x0) / 6;
	const gy = guard.y() + guard.startPoint().y;
	b.setDoDetect(false); b.move(guard.x() + guard.endPoint().x + 8, gy); b.setDoDetect(true);
	b.setVisible(true); b.setVelocity(1, 0); b.setVelocity(0, 0); b.setState(BallState.Stopped); // (a ball that has been putted before)
	b.friction = () => {};
	g.inPlay = true;
	let v = null;
	for (let i = 0; i < 40 && !v; i++) { g.clock.advanceTo(g.clock.now + 11); if (b.xVelocity()) v = [b.xVelocity(), b.yVelocity()]; }
	const want = (1 + 1 / 1.2) * per;
	ok(v && Math.abs(v[0] - want) < 0.05 && Math.abs(v[1]) < 0.05, `a windmill's guard knocks a resting ball off at (1 + 1/1.2) × its own speed (${v && v[0].toFixed(3)} px/tick, guard ${per.toFixed(3)} px/tick (nominal ${guard.xVelocity().toFixed(3)} per advance), expected ${want.toFixed(3)})`);
	g.destroy?.();
}
// ---- wedged (Hard, hole 14): the floater slides right until its side meets the
// border wall, so a ball in between gets caught. The floater can't pass through
// it, so it turns back, as at the end of its track; the ball stays put.
{
	const g = await newGame('Hard.kolf', 1, 14, {});
	g.newPhysics = true;
	g.setSound(false);
	const b = g.players[0].ball();
	const fl = g.items.find((i) => i.isDeck);
	let n = 0;
	while (!(fl.xVelocity() > 0 && fl.x() < 255) && n++ < 20000) g.clock.advanceTo(g.clock.now + 11);
	b.setDoDetect(false); b.move(372, 150); b.setDoDetect(true);
	b.setVisible(true); g.inPlay = true; b.setState(BallState.Rolling); b.setVelocity(0, -1.2);
	let onDeck = 0, turns = 0, lastVx = fl.xVelocity(), minGap = 99;
	for (let i = 0; i < 1500; i++) {
		g.clock.advanceTo(g.clock.now + 11);
		if (b.x() > fl.x() && b.x() < fl.x() + fl.width() && b.y() > fl.y() && b.y() < fl.y() + fl.height()) onDeck++;
		if (Math.sign(fl.xVelocity()) !== Math.sign(lastVx)) turns++;
		lastVx = fl.xVelocity();
		if (b.y() > fl.y() && b.y() < fl.y() + fl.height()) minGap = Math.min(minGap, b.x() - (fl.x() + fl.width()));
	}
	// (it moves in steps of 2/3.5 px, so it may touch the ball by up to one step as it turns)
	ok(!onDeck && turns >= 4 && minGap > 4.5 - 2 / 3.5 && b.x() <= 384.6, `Hard #14: a ball wedged between the floater and the wall stays put, and the floater turns back (${turns} turns, closest ${minGap.toFixed(2)} px, ${onDeck} ticks on the deck)`);
	g.destroy?.();
}
// ---- but a floater that passes over a wall (Easy, hole 12) doesn't turn back
// for a ball resting against it: the deck slides under the ball, as in Kolf
{
	const turnsIn = async (ball) => {
		const g = await newGame('Easy.kolf', 1, 12, {});
		g.newPhysics = true;
		g.setSound(false);
		const fl = g.items.find((i) => i.isDeck);
		const b = g.players[0].ball();
		if (ball) { b.setDoDetect(false); b.move(274, 218); b.setDoDetect(true); b.setVisible(true); b.setVelocity(1, 0); b.setVelocity(0, 0); b.setState(BallState.Stopped); g.inPlay = true; }
		let turns = 0, lv = fl.yVelocity(), onDeck = 0;
		for (let i = 0; i < 2500; i++) {
			g.clock.advanceTo(g.clock.now + 11);
			if (Math.sign(fl.yVelocity()) !== Math.sign(lv)) turns++;
			lv = fl.yVelocity();
			if (b.x() > fl.x() && b.x() < fl.x() + fl.width() && b.y() > fl.y() && b.y() < fl.y() + fl.height()) onDeck++;
		}
		g.destroy?.();
		return { turns, onDeck };
	};
	const free = await turnsIn(false), pinned = await turnsIn(true);
	ok(pinned.turns === free.turns && pinned.onDeck > 0, `Easy #12: a ball resting against a wall the floater passes over doesn't stop it (${pinned.turns} turns, ${free.turns} with no ball), it gets carried (${pinned.onDeck} ticks on the deck)`);
}
// ---- Medium #7: a bar slides down to 1 px off the bottom wall. A ball rolling
// along the wall under it gets pinned and stops dead; it must count as stopped,
// or the shot never ends (it stayed Rolling at speed 0)
{
	const g = await newGame('Medium.kolf', 1, 7, {});
	g.newPhysics = true;
	g.setSound(false);
	const b = g.players[0].ball();
	const fl = g.items.find((i) => i.isDeck);
	let n = 0;
	// (with the bar on its way down from the top, a ball putted along the wall from x 100
	// gets there just as the bar does; a handful of timings, like the ones that stuck)
	let stuck = 0, tries = 0;
	for (const [wait, sp] of [[0, 1.5], [0, 2], [4, 2.5], [8, 3], [12, 3], [44, 1.5], [52, 1.5]]) {
		while (!(fl.yVelocity() > 0 && fl.y() < 316) && n++ < 50000) g.clock.advanceTo(g.clock.now + 11);
		for (let i = 0; i < wait; i++) g.clock.advanceTo(g.clock.now + 11);
		b.setDoDetect(false); b.move(100, 384.4); b.setDoDetect(true);
		b.setVisible(true); g.inPlay = true; b.setState(BallState.Rolling); b.setVelocity(sp, 0);
		let t = 0;
		for (; t < 800 && b.curState() === BallState.Rolling; t++) g.clock.advanceTo(g.clock.now + 11);
		tries++;
		if (b.curState() === BallState.Rolling) stuck++;
	}
	ok(!stuck, `Medium #7: a ball pinned under the bar counts as stopped (${stuck} of ${tries} stayed Rolling forever)`);
	g.destroy?.();
}
// ---- water that runs off the course: a ball nudged into it from the very edge
// gets one penalty, not one after another up to the hole's maximum (it was dropped
// back out the way it came, which was through the border wall, then pushed back in)
{
	const course = `[0-course@-50,-50]
author=Test
name=Edge

[1-ball@60,352]
dummykey=true

[1-cup@176,118|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=true
hasFinalLoad=false
maxstrokes=10
par=3

[1-puddle@200,214|2]
changeEnabled=false
changeEvery=50
height=96
width=440
`;
	const p = new Player(); p.setName('A'); p.setId(1); p.ball().setColor(parseColor('yellow'));
	const g = new KolfGame([p], course, { filename: 'edge', host: {} });
	g.on('maxStrokesReached', () => {});
	g.newPhysics = true; g.golfRules = true;
	await g.startFirstHole(1);
	g.setSound(false);
	const b = p.ball();
	// into the water's edge by the border (one penalty), then nudged in again from there
	shoot(g, 295 * Math.PI / 180, 20);
	await runShot(g, 20000);
	const first = p.scores()[0];
	shoot(g, 305 * Math.PI / 180, 6);
	await runShot(g, 20000);
	const sc = p.scores()[0];
	ok(g.currentHole() === 1 && first === 2 && sc === 4 && b.curState() === BallState.Stopped, `a ball nudged into water that runs past the border takes one penalty each time (${first} after the first shot, ${sc} after the second; at (${b.x().toFixed(1)}, ${b.y().toFixed(1)}))`);
	g.destroy?.();
}
// Water goes by the ball's centre: putts rolled straight at a puddle's painted edge
//    (x = 220) stay dry until the centre crosses it, and then go in
{
	const course = `[0-course@-50,-50]
author=Test
name=Edge

[1-ball@100,200]
dummykey=true

[1-cup@380,380|1]
dummykey=true

[1-hole@-50,-50|0]
borderWalls=true
maxstrokes=10
par=3

[1-puddle@250,200|2]
changeEnabled=false
changeEvery=50
height=60
width=60
`;
	let dryMax = -Infinity, wetMin = Infinity;
	for (let s = 13.6; s <= 15; s += 0.1) {
		const p = new Player(); p.setName('A'); p.setId(1); p.ball().setColor(parseColor('yellow'));
		const g = new KolfGame([p], course, { filename: 'edge', host: {} });
		g.on('maxStrokesReached', () => {});
		g.newPhysics = true;
		await g.startFirstHole(1);
		g.setSound(false);
		const b = p.ball();
		let wetAt = null;
		g.onTick = () => { if (wetAt === null && !b.isVisible()) wetAt = b.x(); };
		shoot(g, Math.PI, s);
		await runShot(g, 20000);
		if (wetAt === null) dryMax = Math.max(dryMax, b.x());
		else wetMin = Math.min(wetMin, wetAt);
		g.destroy?.();
	}
	ok(dryMax > 218 && dryMax <= 220 && wetMin >= 220, `a ball goes into water only once its centre is over it (dry up to x = ${dryMax.toFixed(1)}, in from x = ${wetMin.toFixed(1)}; the edge is at 220)`);
}
process.exit(fails ? 1 : 0);
