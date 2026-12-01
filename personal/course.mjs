// katz-brown.com's course: Jason Katz-Brown's life, one hole per theme, in
// pictures only: no sign says a word. Everything is drawn with Kolf's own
// pieces: walls, sand, water, bumpers, slopes, pool balls.
//   node personal/course.mjs      writes personal/katz-brown.kolf
//
// A Kolf course file is written out here from plain JavaScript so the layout
// can use real geometry: Alaska's coast and every island from the Census
// Bureau's map (personal/alaska.json, made by personal/make-alaska.mjs), the
// skating oval, a Scrabble board's premium squares. Coordinates are Kolf's: the course is 400 x 400 inside a border at
// 10..390; balls, cups, puddles, sand, bumpers and pool balls are placed by
// their centre; signs, slopes, bridges, windmills and floaters by their top left.
import fs from 'node:fs';
import { CONTACT } from './contact.mjs';

const holes = [];
let cur = null;
function hole(par, maxstrokes = 10, { border = true } = {}) {
	cur = { par, maxstrokes, border, items: [], id: 1 };
	holes.push(cur);
	return cur;
}
function add(type, x, y, props = {}, withId = true) {
	cur.items.push({ type, x: Math.round(x), y: Math.round(y), id: withId ? cur.id++ : null, props });
}
const ball = (x, y) => add('ball', x, y, { dummykey: 'true' }, false);
const cup = (x, y) => add('cup', x, y, { dummykey: 'true' });
const wall = (x1, y1, x2, y2) => cur.items.push({ type: 'wall', x: 0, y: 0, id: cur.id++, props: { startPoint: `${Math.round(x1)},${Math.round(y1)}`, endPoint: `${Math.round(x2)},${Math.round(y2)}` } });
const path = (pts) => { for (let i = 1; i < pts.length; i++) wall(...pts[i - 1], ...pts[i]); };
const walls = (o = {}) => ({ topWallVisible: o.t ?? true, botWallVisible: o.b ?? true, leftWallVisible: o.l ?? true, rightWallVisible: o.r ?? true });
// a plain white shape (a sign with nothing written on it, and no walls: the ball rolls over it)
const paint = (x, y, w, h) => add('sign', x, y, { Comment: '', width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)), ...walls({ t: false, b: false, l: false, r: false }) });
// a sign with words on it (no walls either)
const sign = (x, y, w, h, html) => add('sign', x, y, { Comment: html, width: Math.round(w), height: Math.round(h), ...walls({ t: false, b: false, l: false, r: false }) });
const puddle = (cx, cy, w, h) => add('puddle', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: Math.max(2, Math.round(w)), height: Math.max(2, Math.round(h)) });
const sand = (cx, cy, w, h) => add('sand', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: Math.max(2, Math.round(w)), height: Math.max(2, Math.round(h)) });
const slope = (x, y, w, h, gradient, grade, reversed = false) => add('slope', x, y, { grade, gradient, width: w, height: h, reversed: String(reversed), stuckOnGround: 'false' });
const bumper = (cx, cy) => add('bumper', cx, cy, { dummykey: 'true' });
// (bottom: its arm sweeps 4 px below its bottom edge; or, facing up, 4 px above its top edge)
const windmill = (x, y, w, h, speed, o, bottom = true) => add('windmill', x, y, { width: w, height: h, speed, bottom: String(bottom), ...walls(o) });
// a bridge (by its top left), standing still: a ball on it is over water but dry
const bridge = (x, y, w, h, o = { t: false, b: false, l: false, r: false }) => add('bridge', x, y, { width: Math.round(w), height: Math.round(h), ...walls(o) });
const poolball = (cx, cy, n = 1) => add('poolball', cx, cy, { number: n });
// a black hole (by its centre): a ball that drops in comes out at the exit, heading exitDeg (Kolf's angles: counter-clockwise, 0 = right, 90 = up, 270 = down)
const blackhole = (cx, cy, ex, ey, exitDeg, minspeed, maxspeed) => add('blackhole', cx, cy, { exit: `${Math.round(ex)},${Math.round(ey)}`, exitDeg, minspeed, maxspeed });
// a floater (by its top left), sliding back and forth between two top-left points; with no walls it's a raft
const floater = (x0, y0, x1, y1, w, h, speed, o = { t: false, b: false, l: false, r: false }) => add('floater', x1, y1, { ...walls(o), startPoint: `${Math.round(x0)},${Math.round(y0)}`, endPoint: `${Math.round(x1)},${Math.round(y1)}`, width: w, height: h, speed });
const arc = (cx, cy, rx, ry, from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });

// Words spelled in dots (bumpers, sand, water) on a 3 x 5 grid per letter
const DOTS = {
	J: ['111', '001', '001', '101', '111'], K: ['101', '110', '100', '110', '101'],
	O: ['111', '101', '101', '101', '111'], B: ['110', '101', '110', '101', '110'], T: ['111', '010', '010', '010', '010'],
	V: ['101', '101', '101', '101', '010'], E: ['111', '100', '110', '100', '111'],
};
function spell(text, x, y, pitch, dot, gap = pitch) {
	for (const ch of text) {
		const g = DOTS[ch];
		g.forEach((row, j) => [...row].forEach((on, i) => { if (on === '1') dot(x + i * pitch, y + j * pitch); }));
		x += g[0].length * pitch + gap;
	}
}
const spellWidth = (text, pitch, gap = pitch) => [...text].reduce((w, ch) => w + DOTS[ch][0].length * pitch + gap, -gap) - pitch;

// Letters drawn in walls, on a 4 x 6 grid (for Scrabble tiles)
const STROKES = {
	Q: [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]], [[2.6, 4.4], [4.4, 6.4]]],
	U: [[[0, 0], [0, 6], [4, 6], [4, 0]]],
	A: [[[0, 6], [0, 1.5], [2, 0], [4, 1.5], [4, 6]], [[0, 3.6], [4, 3.6]]],
	C: [[[4, 0], [0, 0], [0, 6], [4, 6]]],
	K: [[[0, 0], [0, 6]], [[4, 0], [0, 3.2], [4, 6]]],
	L: [[[0, 0], [0, 6], [4, 6]]],
	E: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]],
	W: [[[0, 0], [1, 6], [2, 2.6], [3, 6], [4, 0]]],
	Y: [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]],
	B: [[[0, 3], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3]]],
	I: [[[2, 0], [2, 6]], [[0.8, 0], [3.2, 0]], [[0.8, 6], [3.2, 6]]],
	S: [[[4, 0], [0, 0], [0, 3], [4, 3], [4, 6], [0, 6]]],
};
// a Scrabble tile: a square of walls with its letter drawn inside, set down a
// little askew by deg degrees (turned about its centre)
function tile(cx, cy, size, ch, deg = 0) {
	const a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
	const turn = ([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
	const h = size / 2;
	path([[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h], [cx - h, cy - h]].map(turn));
	const k = size / 9.5, ox = cx - 2 * k, oy = cy - 3 * k;
	for (const stroke of STROKES[ch]) path(stroke.map(([x, y]) => turn([ox + x * k, oy + y * k])));
}

// ---------------------------------------------------------------- 1 JKB
// You tee off at the top of a steep chute. Your ball shoots left through a gap
// in the wall into a rack of pool balls; they cascade down through a
// shuttlecock to a funnel, and on into a channel shaped like a J: down its
// stem, along its foot, up into its hook, where they stack up until the J is
// all pool balls; but at the tip of the J is a black hole, which sends a ball
// that reaches it back up to the top of the cascade, round and round, until one
// stops just short of it. Your ball stays on its own side, under the Alaska
// flag's Big Dipper and North Star, where it comes to rest as the third star of
// the handle. Below are a K and a B of water, with a raft sailing back and forth
// along the bank shot off the right wall; the cup is in the lower left, through
// the tunnel under the J, below "Persist!" in Elizabeth Warren's hand. (a ball
// putted back through the gap is lost down the funnel)
hole(3);
{
	const gapY = 34, sep = 217;
	// the chute, and the wall with a gap in it
	// (every slope here runs right up to the walls around it)
	slope(237, 10, 390 - 237, 46, 'Horizontal', 8, false);
	// (where your ball stops after the break, steeply downhill, so it rolls out of
	// line with the gap: a pool ball bouncing back can't knock it onto the chute,
	// which would send it back through the gap after them. It rolls on down, past
	// the end of the Big Dipper's handle, off a little cushion and right, to rest
	// on the Dipper as the third star of its handle: see the flag, below)
	slope(sep, 10, 237 - sep, 46, 'Vertical', 5, true);
	wall(222, 126, 236, 138);
	ball(373, gapY);
	wall(sep, 10, sep, gapY - 6);
	wall(sep, gapY + 6, sep, 210);
	// the rack (21 balls, just enough for the J), its first ball in the gap itself (so your ball stops short of it,
	// on your side; the break sends the rest down the far side)
	let n = 1;
	const rack = [];
	for (let c = 0; c < 6; c++) for (let k = 0; k <= c; k++) rack.push([sep - 1 - c * 6.5, gapY + (k - c / 2) * 7.4]);
	for (const [x, y] of rack) poolball(x, y, n++);
	// the cascade: downhill all the way to the bottom
	// (flat just where the rack sits, so it waits to be hit; everywhere else steep
	// enough, grade 5, that no ball can come to rest on the way down)
	// (the cascade in strips, each from the top wall down to the funnel's walls, and on down
	// through the funnel's neck to the J)
	const funnel = (x) => x <= 169 ? 120 + (x - 11) * 112 / 158 : x <= 174 ? 232 + (x - 169) * 18 / 5 : x <= 185 ? 250 : 210 + (sep - x) * 22 / 32;
	// (in steps 8 wide, each running down past the funnel's wall, under it)
	for (let x = 10; x < sep; x += 8) {
		const w = Math.min(8, sep - x);
		const bot = Math.ceil(Math.max(...Array.from({ length: 2 * w + 1 }, (_, i) => funnel(Math.min(x + i / 2, sep)))));
		slope(x, 10, w, bot - 10, 'Vertical', 5, true);
	}
	// (where the rack sits it tilts gently away from the gap: too gently to start a
	// resting ball, but anything the break sets moving keeps going. A slope that
	// gentle would also hold a ball the break barely nudged, so around the rack,
	// right up to the balls, strips of the steep slope are laid over it, all of
	// them smaller than the cascade's strips: a ball feels the smallest slope under it)
	for (let x = sep - 44; x < sep; x += 4) {
		const w = Math.min(4, sep - x);
		const over = rack.filter(([cx]) => cx - 3.5 < x + w && cx + 3.5 > x);
		const top = over.length ? Math.floor(Math.min(...over.map(([, cy]) => cy - 3.5)) - 0.5) : 62;
		const bot = over.length ? Math.ceil(Math.max(...over.map(([, cy]) => cy + 3.5)) + 0.5) : 62;
		if (top > 10) slope(x, 10, w, top - 10, 'Vertical', 5, true);
		// (the gentle slope, under the steep strips: each piece of it a little bigger
		// than any of them, so they win, and smaller than the cascade's strips)
		slope(x, 10, x + w + 1 <= sep ? w + 1 : w, 48, 'Horizontal', 4, false);
		if (bot < 62) slope(x, bot, w, 62 - bot, 'Vertical', 5, true);
	}
	// a shuttlecock: the feathers a V of walls, the cork a bumper
	const sx = 109;
	path([[sx - 52, 70], [sx - 12, 144]]);
	path([[sx + 52, 70], [sx + 12, 144]]);
	path([[sx - 30, 70], [sx - 6, 124]]);
	path([[sx + 30, 70], [sx + 6, 124]]);
	bumper(sx, 160);
	// the funnel, into the J; under the J, a tunnel from your side to the cup
	const sL = 174, sR = 185, top = 250;           // the stem
	const fy0 = 349, fy1 = 360;                    // the foot
	const tL = 139, tR = 150, tTop = 300, tMid = 330; // the hook (above tMid, its tip: uphill to the black hole)
	// (its last stretch nearly vertical on the left and straight down on the right,
	// so two balls can't wedge across its mouth)
	path([[sep, 210], [sR, top - 18], [sR, top]]);
	path([[11, 120], [sL - 5, top - 18], [sL, top]]);
	path([[sR, top], [sR, fy1], [tL, fy1], [tL, tTop], [tR, tTop], [tR, fy0], [sL, fy0], [sL, top]]);
	// (the funnel's neck steep, so nothing rests against its walls; then gentle
	// slopes, grade 2, along the J toward its hook: balls slide down the stem, left
	// along the foot, up into the hook, and stack. Any steeper and a full J keeps
	// jostling: at grade 2 it comes to rest)
	slope(sL - 1, top, sR - sL + 2, fy0 - top, 'Vertical', 2, true);
	slope(tR, fy0, sR + 1 - tR, fy1 - fy0, 'Horizontal', 2, false);
	slope(tL - 1, tMid, tR - tL + 2, fy1 - tMid, 'Vertical', 2, false);
	slope(tL - 1, tTop, tR - tL + 2, tMid - tTop, 'Vertical', 3, true);
	// the black hole at the tip of the J: it shoots the ball from low on the left
	// of the cascade, up over the shuttlecock's feathers and down into it
	blackhole((tL + tR) / 2, tTop + 8, 24, 118, 67, 4.5, 4.5);
	// K and B in water, and a raft gliding across them
	// the bank shot: from your ball's star, off the right wall and back down to the
	// left, through the K and the B, to the tunnel (where the ball leaves the wall,
	// and the way it comes back, slowed across by the bounce)
	const bank = { x: 384, y: 216 };
	const ux = -0.692, uy = 0.722;
	const along = (t) => [bank.x + ux * t, bank.y + uy * t];
	// the K in strokes of water, the B in dabs (each a little different, as if
	// dabbed on by hand), the K up and to the left of the B, by the funnel's neck:
	// the bank shot misses the K and crosses one dab of the B, and nothing else
	// (any other dab of the B near the line is moved off it)
	const KX = 222, KY = 224, BX = 290, BY = 278, P = 17;
	const stroke = (x0, y0, x1, y1) => {
		const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 5));
		for (let k = 0; k <= n; k++) puddle(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, 13, 13);
	};
	stroke(KX, KY, KX, KY + 4 * P);
	stroke(KX + 2 * P, KY, KX, KY + 2 * P);
	stroke(KX, KY + 2 * P, KX + 2 * P, KY + 4 * P);
	let seed = 7;
	const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
	const dab = (x, y) => {
		x += (rnd() - 0.5) * 5; y += (rnd() - 0.5) * 5;
		const w = 12 + rnd() * 7, h = 12 + rnd() * 7, r = Math.max(w, h) / 2;
		const d = (x - bank.x) * uy - (y - bank.y) * ux; // across the line
		const t = (x - bank.x) * ux + (y - bank.y) * uy; // along it
		if (!(Math.abs(d) < r && t > 118 && t < 162) && Math.abs(d) < r + 6) {
			const k = (r + 6 - Math.abs(d)) * Math.sign(d);
			x += uy * k; y -= ux * k;
		}
		puddle(x, y, w, h);
	};
	spell('B', BX, BY, P, dab);
	// the raft sails back and forth along the bank shot, over the B's dab
	const RAFT = 52, [r0x, r0y] = along(100), [r1x, r1y] = along(160);
	floater(r0x - RAFT / 2, r0y - RAFT / 2, r1x - RAFT / 2, r1y - RAFT / 2, RAFT, RAFT, 2);
	// the Alaska flag: the Big Dipper and the North Star, gold (in sand), where
	// they are on the flag (its 1416 x 1000 field, in Wikimedia's drawing)
	const at = ([fx, fy]) => [247 + (fx - 229) * 0.14, 80 + (fy - 187) * 0.14];
	const flag = (p, d) => sand(...at(p), d, d);
	// (the handle's third star, at 479, 550, is your ball, where it comes to rest
	// after the break)
	[[229, 399], [396, 461], [563, 643], [552, 774], [740, 836], [813, 732]].forEach((p) => flag(p, 11));
	flag([1158, 187], 18);
	// a kicker at the foot of your side, where the bank shot comes down: it turns
	// the ball dead level into the tunnel and along it to the cup, the hole in one
	wall(225, 376, 261, 358);
	// and under the J, from the kicker to the J's far side, a gentle slope down to
	// the left, toward the cup: a bank shot a little short still rolls on through
	// (no steeper: a firm putt, the ace, would come out of the tunnel too fast to drop)
	slope(139, 361, 225 - 139, 389 - 361, 'Horizontal', 1, false);
	cup(58, 363);
	// "Persist!", in Elizabeth Warren's hand, as it is on my wrist: each stroke of
	// the tattoo traced from a photo of it (in the photo's pixels), in walls, in
	// the empty corner under the funnel, rising 14 degrees to the right, as it
	// does across my wrist
	{
		const th = 14 * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
		const T = ([x, y]) => {
			const u = 480 + (x - 480) * c + (y - 250) * sn, v = 250 - (x - 480) * sn + (y - 250) * c;
			return [16 + (u - 43) * 0.145, 220 + (v + 69) * 0.145];
		};
		const strokes = [
			// the P: from the end of its tail, across the stem, up it and round the bowl,
			// back to the stem; and the stem, on down
			'17,301 53,289 86,290 96,282 116,211 118,185 131,148 158,104 187,87 210,83 236,91 281,130 292,156 294,188 284,230 262,263 223,276 141,283 99,280',
			'85,292 83,317 66,385 59,450',
			// (the e, below, double-thick), the r with its two little humps, the s, i, s,
			// joined up
			'258,418 289,418 310,392 318,364 326,380 335,366 342,384 344,399 362,422 383,424 412,394 433,390 446,399 447,431',
			'447,431 459,436 489,438 534,417',
			'548,391 535,414 548,428 578,426 600,406 626,394 639,397 647,405 648,423 638,426',
			'638,426 664,434 686,432 703,421 735,388',
			// the t, from above its bar down, its foot, and its bar
			'761,256 746,299 731,333 737,352 739,386',
			'739,386 762,413 779,417',
			'638,299 649,304 786,299',
			// the !
			'943,37 911,179 876,281 864,353',
		];
		for (const st of strokes) path(st.split(' ').map((q) => T(q.split(',').map(Number))));
		// the e, double-thick, as it is in the tattoo: a stroke two walls wide
		const e = '176,395 189,415 209,423 237,422 249,412 269,361 251,399 250,411 258,418'.split(' ').map((q) => T(q.split(',').map(Number)));
		for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) path(e.map(([x, y]) => [x + dx, y + dy]));
		// the dots, of the i and the !
		for (const d of [[556, 168], [845, 464]]) { const [x, y] = T(d); path([[x - 1, y - 1], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x - 1, y - 1]]); }
	}
	// and in the corner over the cascade, how to get in touch (on top of the rest,
	// last, so it changes nothing about how the break goes)
	sign(13, 11, 152, 58, CONTACT);
}

// ---------------------------------------------------------------- 2 Skating
// A 400 m speed skating oval, to scale (the ISU's standard track: curves with
// an inner radius of 26 m, straights of 110.43 m, two lanes of 4 m, and a 4 m
// warm-up lane inside them), laid corner to corner across the field, as big as
// it fits. Walls at the warm-up lane's inner edge and the outer lane's outer
// edge. Round the curves, the inner edge and the line between the lanes are
// marked as on a real oval, by rows of little blocks (sand), close together;
// along the straights the lane lines are painted. Skate it counterclockwise, as
// skaters do: tee off on the home straight, across the finish line and round the
// far curve, banking off its outer edge, then up the back straight to the cup. In the corners, the two kinds of skate: an inline
// speed skate on three big wheels, and a long-track clap skate, its blade hinged
// at the toe and the heel lifted off it. (No border walls: the oval is the hole.)
hole(3, 10, { border: false });
{
	const L = 110.43, k = 2.5, C = 199.5, r2 = Math.SQRT1_2;
	// (s, d) in metres: s along the oval (towards the bottom right), d out from
	// its middle (+ towards the top right, - towards the bottom left)
	const P = (s, d) => [C + k * r2 * (s + d), C + k * r2 * (s - d)];
	const u = [r2, r2], n = [r2, -r2];
	const ring = (m, steps = 24) => {
		const pts = [P(-L / 2, m), P(L / 2, m)];
		for (let i = 1; i <= steps; i++) { const t = Math.PI * i / steps; pts.push(P(L / 2 + m * Math.sin(t), m * Math.cos(t))); }
		pts.push(P(-L / 2, -m));
		for (let i = 1; i <= steps; i++) { const t = Math.PI * i / steps; pts.push(P(-L / 2 - m * Math.sin(t), -m * Math.cos(t))); }
		return pts;
	};
	path(ring(34));
	path(ring(22));
	const cupS = -24, cupD = 28;
	const [cupX, cupY] = P(cupS, cupD);
	// the lane lines along the straights, painted in fine dots (none near the cup:
	// a ball touching a sign is never checked against a cup under it)
	for (const d of [-30, -26, 26, 30]) {
		const len = L * k, nd = Math.round(len / 4.5);
		for (let i = 0; i <= nd; i++) {
			const [x, y] = P(-L / 2 + L * i / nd, d);
			if (Math.hypot(x - cupX, y - cupY) < 13) continue;
			paint(x - 0.75, y - 0.75, 1.5, 1.5);
		}
	}
	// round the curves, the inner edge (26 m) and the line between the lanes
	// (30 m) marked with blocks, as on a real oval: every 2 m on the inner edge,
	// every 4 m on the line between the lanes (each a small dab of sand: a ball
	// whose centre crosses one loses a little speed)
	for (const [m, every, off] of [[26, 2, 0], [30, 4, 0.5]]) {
		const nb = Math.round(Math.PI * m / every);
		for (let i = 0; i <= nb; i++) {
			const t = Math.PI * (i + off) / nb;
			if (t > Math.PI) continue;
			sand(...P(L / 2 + m * Math.sin(t), m * Math.cos(t)), 2, 2);
			sand(...P(-L / 2 - m * Math.sin(t), -m * Math.cos(t)), 2, 2);
		}
	}
	// the finish line, across the track near the end of the home straight
	for (let d = -34; d <= -22.01; d += 0.65) paint(...P(44, d).map((v) => v - 1), 2, 2);
	// and behind the tee, across the start of the home straight, a wall: skaters
	// only go one way round (and the cup is nearer the wrong way)
	wall(...P(-L / 2, -22), ...P(-L / 2, -34));
	ball(...P(-44, -28));
	cup(cupX, cupY);

	// ---- the skates, side on, upright in the two empty corners
	// (local coordinates: x along the boot, heel 0 to toe 100; y up from the sole)
	const at = (ox, oy, sc) => ([x, y]) => [ox + sc * x, oy - sc * y];
	// an inline speed skate, three 125 mm wheels on a long frame (top right), as
	// Rollerblade's Endurance Pro: the boot cut high, above the ankle, a buckle
	// across the cuff and a strap over the instep; the frame a beam through the
	// wheels' axles, the wheels either side of it, rising to the boot at the
	// heel and the ball of the foot
	{
		const sc = 0.62, T = at(276, 76, sc);
		path([[2, 0], [96, 0], [101, 3], [103, 9], [100, 15], [92, 19], [80, 24], [71, 31], [65, 40], [62, 52], [62, 66], [64, 80],
			[52, 83], [30, 84], [9, 82], [8, 70], [6, 56], [3, 42], [-1, 26], [-2, 12], [0, 4], [2, 0]].map(T));
		path([[8, 68], [62, 70]].map(T));                                  // the buckle, round the cuff
		path([[22, 42], [66, 38]].map(T));                                 // the strap, over the instep
		// the wheels (a frame 3 x 125 mm is longer than the boot: the wheels
		// stand out past the heel and the toe), each on an axle through the frame
		const ax = [2, 49, 96], ay = -31, wr = 23;
		for (const wx of ax) sand(...T([wx, ay]), 2 * wr * sc, 2 * wr * sc);
		path([[-6, ay], [-3, ay - 5], [101, ay - 5], [104, ay], [101, ay + 5], [92, ay + 5], [86, 0], [66, 0], [60, ay + 5],
			[28, ay + 5], [22, 0], [6, 0], [0, ay + 5], [-3, ay + 5], [-6, ay]].map(T));   // the frame, and its two mounts
		for (const wx of ax) { const [x, y] = T([wx, ay]); paint(x - 1.5, y - 1.5, 3, 3); }   // the axles
	}
	// a clap skate (bottom left), the boot as the long-track boots are made,
	// low, under the ankle, and long and sleek to the toe; the
	// blade long past the toe and the heel, in a tube; the boot hinged to it under
	// the ball of the foot, its heel lifted clear
	{
		const sc = 0.95, T = at(54, 359, sc);
		const h = [86, -8], a = -8 * Math.PI / 180;
		const R = ([x, y]) => [h[0] + (x - h[0]) * Math.cos(a) - (y - h[1]) * Math.sin(a), h[1] + (x - h[0]) * Math.sin(a) + (y - h[1]) * Math.cos(a)];
		path([[12, 0], [66, 0], [95, 3], [100, 8], [99, 11], [91, 14], [76, 21], [59, 31], [46, 39], [42, 42], [32, 43],
			[15, 42], [5, 37], [1, 26], [0, 16], [2, 4], [12, 0]].map(R).map(T));
		path([[0, 0], [0, -4], [100, -4], [100, 0]].map(R).map(T));   // the sole plate
		path([[2, -4], [6, -9], [20, -9], [24, -4]].map(R).map(T));   // the heel cup, up off the blade
		path([[-38, -26], [136, -26], [143, -23], [141, -20], [134, -22], [-38, -22], [-38, -26]].map(T));  // the blade
		path([[-30, -22], [-28, -16], [128, -16], [134, -22]].map(T));   // the tube
		path([[8, -16], [10, -11], [24, -11], [26, -16]].map(T));      // the rear mount, nothing on it
		path([[74, -16], [80, -8], [92, -8], [98, -16]].map(T));       // the front mount, up to the hinge
		sand(...T(h), 5, 5);                                           // the hinge
		path([[64, -16], [68, -13], [62, -10], [68, -7], [64, -4]].map(T));  // the spring
	}
}

// ---------------------------------------------------------------- 3 Righteous fights
// Election Day, as a pinball table. The ballot box hangs under the orbit lane
// across the top, its slot in the lane's floor and the cup inside; the lane
// tilts down toward its floor, and arches carry it round both top corners,
// up the plunger lane on the right and down a return lane on the left.
// - The skill shot: putt right along the bottom, round the corner, up the
//   plunger lane and round the arch. How fast you come round decides where you
//   drop onto the floor: just right, into the slot, and it's a hole in one. Too
//   hard and you sail past it, round the far arch, down the return lane and
//   into the voting booth; too soft and you drop short, maybe through a gap
//   into VOTE.
// - The voting booth, bottom left, its door in its roof, a windmill's arm
//   sweeping across inside it. Drop in and your ballot (a black hole) goes round
//   the orbit by itself, to the lane's floor by the slot (or, now and then, in;
//   or past it, back down the return lane and into the booth again).
// - Or up the middle into VOTE, in bumpers: chaos, but a lucky bounce up
//   through a gap in the lane's floor can still find its way to the slot.
// (No border walls: the table's own sides, with the arches and the curved
// corner for its corners, and nothing outside them.)
hole(3, 10, { border: false });
{
	const L = 352;                          // the plunger lane's inside wall
	const fy = 58;                          // the orbit lane's floor
	const R = 46;                           // the arches' radius
	// the table's sides, between its curved corners (the booth's corner square)
	path([[11 + R, 11], [389 - R, 11]]);
	path([[389, fy], [389, 340]]);
	path([[340, 389], [11, 389], [11, fy]]);
	// the ballot box, under the lane, its slot in the lane's floor
	const b0 = 52, b1 = 150, by = 146, s0 = 82, s1 = 112;
	path([[s0, fy], [b0, fy], [b0, by], [b1, by], [b1, fy], [s1, fy]]);
	// a check mark on the ballot
	path([[60, 116], [68, 126], [82, 108]]);
	const cx = (b0 + b1) / 2, cy = (fy + by) / 2;
	cup(cx, cy);
	// (a dip in the box's floor: an Elliptic slope is a circle, and reversed
	// it's a dip, not a mound)
	slope(cx - 44, cy - 44, 88, 88, 'Elliptic', 3, true);
	// the lane's floor, on to the right, with two gaps down into VOTE
	// (out toward the arch, past where a ballot from the booth lands)
	path([[b1, fy], [292, fy]]);
	path([[306, fy], [322, fy]]);
	path([[336, fy], [L, fy]]);
	// the lane tilts toward its floor
	slope(b0 - 4, 12, L - b0 + 4, fy - 13, 'Vertical', 3, true);
	// the arches, top right and top left
	path(arc(389 - R, fy, R, fy - 11, 0, -Math.PI / 2, 10));
	path(arc(11 + R, fy, R, fy - 11, -Math.PI / 2, -Math.PI, 10));
	// the plunger lane up the right; the return lane down the left
	path([[L, fy], [L, 318]]);
	path([[b0, by], [b0, 200]]);
	// (the return lane, and the corner above it, steeply downhill, so a ball
	// that sails past the slot comes back down into play)
	// (in strips, each from the arch down: none outside the table's corner)
	for (let x = 12; x < b0 - 1; x += 2) {
		const yAt = (u) => fy - (fy - 11) * Math.sqrt(Math.max(0, 1 - ((11 + R - u) / R) ** 2));
		const y0 = Math.floor(Math.min(yAt(x), yAt(x + 2)));
		slope(x, y0, 2, 200 - y0, 'Vertical', 5, true);
	}
	// the corner at the bottom right, curving a ball rolling right along the
	// bottom up into the plunger lane
	path(arc(389 - 49, 340, 49, 49, Math.PI / 2, 0, 10));
	// VOTE, in bumpers
	const w = spellWidth('VOTE', 16, 20);
	spell('VOTE', (L + b0) / 2 - w / 2 + 6, 172, 16, bumper, 20);
	// the voting booth, in the corner under the return lane, its door in its roof:
	// a windmill, its arm sweeping across inside the door (a ball that comes round
	// the orbit, past the slot and down the return lane drops in)
	const k0 = 10, k1 = 82, t0 = 268, t1 = 336, nh = 8;
	path([[k0, t1], [k1, t1], [k1, t0]]);
	windmill(k0, t0 - nh, k1 - k0, nh, 3, { t: false, b: false, l: false, r: true });
	// (its floor a hollow round the ballot, so a ball that drops in rolls to it)
	slope((k0 + k1) / 2 - 30, (t0 + t1) / 2 - 30, 60, 60, 'Elliptic', 3, true);
	// the ballot: out at the foot of the plunger lane, heading up it
	blackhole((k0 + k1) / 2, (t0 + t1) / 2, 370, 300, 90, 3.5, 3.95);
}
ball(200, 370);

// ---------------------------------------------------------------- 4 Engineering & analytics
// The Data for Progress mark: four bars side by side, as in its logo (each 45
// wide, standing 96, 139, 125 and 175 tall, measured from the logo, a line between each two), in walls,
// with DFP beneath, and the cup above the tallest, on a crown: a gentle mound that
// takes touch to stop a ball on. Between you and it: MIT's logo (its seven
// bars, from MIT's own drawing; the i's gray bar painted, with its walls up), Airbnb's Bélo in walls (traced from its drawing), and Google's G in its four colours
// (red bumpers, yellow sand, green mounds, blue water). Bank a putt off the left
// wall through the one gap in the G's red, into the black hole at its centre,
// and you're feeling lucky: it drops you out of the top wall onto the cup.
hole(3);
{
	const rect = (x0, y0, x1, y1) => path([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
	// Data for Progress, standing on its name, up against the course's right side
	const w = 45, base = 352, right = 389;
	const tops = [96, 139, 125, 175].map((h) => base - h);
	const xs = [0, 1, 2, 3, 4].map((i) => right - (4 - i) * w);
	// (each bar its own box, a line between each two, as in the logo)
	for (let i = 0; i < 4; i++) wall(xs[i], base, xs[i], Math.min(tops[i - 1] ?? base, tops[i]));
	tops.forEach((t, i) => wall(xs[i], t, xs[i + 1], t));
	wall(xs[0], base, xs[4], base);
	// and its name beneath, in walls
	{
		const G = {
			D: [[[0, 0], [2.6, 0], [4, 1.4], [4, 4.6], [2.6, 6], [0, 6], [0, 0]]],
			F: [[[4, 0], [0, 0], [0, 6]], [[0, 2.8], [3, 2.8]]],
			P: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]],
		};
		const k = 4, y0 = 360, x0 = (xs[0] + xs[4]) / 2 - (3 * 4 * k + 2 * 2.5 * k) / 2;
		[...'DFP'].forEach((ch, n) => { for (const st of G[ch]) path(st.map(([u, v]) => [x0 + n * 6.5 * k + u * k, y0 + v * k])); });
	}
	// the cup sits on a crown: a gentle mound, so it takes touch to stop a ball on it
	slope(xs[3] + w / 2 - 26, tops[3] - 20 - 26, 52, 52, 'Elliptic', 3, true);
	// (from beside MIT, over the Bélo to the cup's side, a gentle slope down to the
	// right: a putt round the Bélo carries on toward the cup)
	slope(150, 100, 190, 113, 'Horizontal', 2, true);
	// MIT (the 2003 logo: 321 x 166, bars 35 wide)
	{
		const m = 0.5, X = (u) => 150 + u * m, Y = (v) => 16 + v * m;
		const bar = (u0, v0, u1, v1) => rect(X(u0), Y(v0), X(u1), Y(v1));
		bar(0, 0, 35, 166); bar(57, 0, 92, 113); bar(114, 0, 149, 166); // M
		bar(171, 0, 206, 33); // the i's dot
		// (its body gray, as in the logo: painted, with its walls up, like the other bars)
		add('sign', X(171), Y(53), { Comment: '', width: Math.round(35 * m), height: Math.round(113 * m), ...walls() });
		bar(229, 53, 264, 166); bar(229, 0, 321, 33); // T
	}
	// Google's G
	{
		const BUMPERS = [52, 76, 100, 140];
		const EXIT = { x: xs[3] + w / 2, y: 12, min: 2, max: 6 };
		const cx = 95, cy = 270, R = 50, P = (deg) => [cx + R * Math.cos(deg * Math.PI / 180), cy - R * Math.sin(deg * Math.PI / 180)];
		// red: close enough together that there's no way in from the tee, but for
		// a gap lined up with a bank off the left wall
		for (const d of BUMPERS) bumper(...P(d));
		for (const d of [160, 177, 194]) sand(...P(d), 15, 15); // yellow
		for (const d of [214, 232, 250, 268, 286, 304]) { const [x, y] = P(d); slope(x - 8, y - 8, 16, 16, 'Elliptic', 6, false); } // green
		for (const d of [322, 340, 358]) puddle(...P(d), 15, 15); // blue
		puddle(cx + R / 2 + 4, cy, R - 6, 13); // its bar
		// I'm Feeling Lucky: a black hole at its centre, and its exit in the top wall,
		// straight above the cup on its crown
		blackhole(cx, cy, EXIT.x, EXIT.y, 270, EXIT.min, EXIT.max);
	}
	// Airbnb's Bélo, exactly: the outline of its shape in Airbnb's logo (Wikimedia
	// Commons, Airbnb_Logo_Bélo.svg: a 93 x 100 drawing), its curves flattened to
	// within 0.7 of a unit: the outside, the loop's hole, and the hole inside the band
	{
		const k = 0.85, ox = 166, oy = 110;
		const BELO = [[[91.5,71],[90,67.4],[87.7,62.3],[65.5,17],[62.8,11.7],[59.2,6.2],[53.5,1.6],[46.5,0],[39.5,1.6],[33.7,6],[30.1,11.5],[27.7,16.2],[5.3,62],[2.9,67.3],[1.4,70.9],[0.1,76.3],[0.2,81.7],[1.7,87.1],[4.5,91.8],[8.4,95.6],[13.2,98.3],[21.3,99.9],[23.9,99.7],[28.9,98.6],[33.9,96.3],[40,92],[46.3,85.9],[52.7,92],[58.7,96.3],[63.7,98.6],[68.7,99.7],[71.3,99.9],[79.4,98.3],[84.2,95.6],[88.1,91.7],[90.9,87],[92.4,81.7],[92.7,76.4],[91.5,71],[91.5,71]],[[46.4,76.2],[39.8,66.4],[36.3,57.6],[36,51.5],[37.6,47.3],[41.3,44.1],[46.4,42.9],[51.5,44.1],[55.2,47.3],[56.8,51.5],[56.5,57.6],[53,66.3],[46.4,76.2],[46.4,76.2]],[[86.3,80.9],[83.3,88],[77.2,92.6],[69.6,93.6],[62,91],[56.5,87.1],[50.6,81.3],[58.6,69.7],[62.7,59.2],[63.2,50.7],[60.5,43.9],[54.5,38.7],[46.4,36.8],[38.3,38.7],[32.3,43.9],[29.6,50.7],[30.1,59.2],[34.3,69.7],[42.2,81.4],[36.3,87.2],[30.8,91.1],[23.2,93.7],[15.6,92.7],[9.5,88.1],[6.5,81],[7.4,73.2],[8.7,70],[11,65],[33.1,19.9],[35.8,14.7],[38.6,10.3],[42.2,7.5],[46.6,6.6],[51,7.5],[54.6,10.3],[57.4,14.7],[59.8,19.3],[82,64.9],[84.3,70],[85.6,73.2],[86.3,80.9],[86.3,80.9]]];
		for (const sub of BELO) path(sub.map(([u, v]) => [ox + u * k, oy + v * k]));
	}
	ball(46, 62);
	cup(xs[3] + w / 2, tops[3] - 20);
}

// ---------------------------------------------------------------- 5 Scrabble
// A Scrabble board, its premium squares where they really are: water for the
// letter premiums (big for triple), sand for the word premiums (big for
// triple), a bumper for the star; QUACKLE and WAYBILLS crossing in tiles, a
// few of them set down a little askew. The cup is on the top's triple word score.
hole(3);
{
	const cell = 380 / 15, X = (c) => 10 + (c + 0.5) * cell, Y = (r) => 10 + (r + 0.5) * cell;
	const sym = (list) => { const s = new Set(); for (const [r, c] of list) for (const [a, b] of [[r, c], [c, r], [14 - r, c], [r, 14 - c], [14 - r, 14 - c], [c, 14 - r], [14 - c, r], [14 - c, 14 - r]]) s.add(a + ',' + b); return [...s].map((p) => p.split(',').map(Number)); };
	const TW = sym([[0, 0], [0, 7]]);
	const DW = sym([[1, 1], [2, 2], [3, 3], [4, 4]]);
	const TL = sym([[1, 5], [5, 5]]);
	const DL = sym([[0, 3], [2, 6], [3, 7], [6, 6]]);
	// the tiles: QUACKLE as the opening play, through the centre star with its Q
	// on the double letter square (8D: D8 to J8), and WAYBILLS down through its A
	const tiles = new Map();
	[...'QUACKLE'].forEach((ch, i) => tiles.set(`7,${3 + i}`, ch));
	[...'WAYBILLS'].forEach((ch, i) => tiles.set(`${6 + i},5`, ch));
	// (some tiles askew, by a few degrees: up to 8 for a tile at the end of a word,
	// with one neighbour, else up to 4, so no two tiles, 3 px apart, can touch, and
	// the gaps between them stay far too narrow for a ball)
	const askew = new Map([['7,3', -6], ['7,6', 3], ['7,9', 8], ['7,5', -2], ['6,5', 6], ['8,5', -3], ['10,5', 4], ['13,5', -8]]);
	const cupAt = [0, 7];
	const free = ([r, c]) => !tiles.has(`${r},${c}`) && !(r === cupAt[0] && c === cupAt[1]);
	for (const [r, c] of TW.filter(free)) sand(X(c), Y(r), 22, 22);
	for (const [r, c] of DW.filter(free)) sand(X(c), Y(r), 14, 14);
	for (const [r, c] of TL.filter(free)) puddle(X(c), Y(r), 20, 20);
	for (const [r, c] of DL.filter(free)) puddle(X(c), Y(r), 12, 12);
	if (free([7, 7])) bumper(X(7), Y(7));
	for (const [rc, ch] of tiles) { const [r, c] = rc.split(',').map(Number); tile(X(c), Y(r), cell - 3, ch, askew.get(rc) || 0); }
	ball(X(1), Y(8));
	cup(X(cupAt[1]), Y(cupAt[0]));
}

// ---------------------------------------------------------------- 6 Badminton
// A badminton court, walled in (no border walls: the court is the hole). The
// net is two windmills, one each side of it, facing each other: both arms sweep
// the net line, at different speeds, and the gap in the net is the middle half. The cup is in the far court, with a shuttlecock lying in the
// way. A racket lies, at a jaunty angle, each side.
hole(3, 10, { border: false });
{
	const L = 120, R = 280, top = 40, base = 378, net = 210, bottom = 389;
	path([[L, bottom], [L, top], [R, top], [R, bottom], [L, bottom]]);
	// the lines: doubles and singles sidelines, back lines, short and long service lines, centre lines
	paint(L + 12, top, 2, base - top);
	paint(R - 14, top, 2, base - top);
	paint(L, top + 14, R - L, 2);
	paint(L, base - 14, R - L, 2);
	paint(L, base, R - L, 2);
	paint(L, net - 46, R - L, 2);
	paint(L, net + 44, R - L, 2);
	paint(199, top, 2, net - 46 - top);
	paint(199, net + 44, 2, base - net - 44);
	// the net: a windmill whose arm sweeps right along the net line (its arm runs
	// 4 px below the windmill's bottom edge), and its mirror image on the near
	// side, facing up, its arm 4 px above its top edge: on the net line too, a
	// little slower, so the two arms drift in and out of step
	const nh = 12;
	windmill(L, net - 4 - nh, R - L, nh, 5, { t: false, b: false, l: true, r: true });
	windmill(L, net + 4, R - L, nh, 4, { t: false, b: false, l: true, r: true }, false);
	ball(166, 352);
	const cupX = 232, cupY = 100;
	cup(cupX, cupY);
	// a shuttlecock right in the way, past the net: its cork toward the tee (a
	// ring of walls, filled with sand for the cork's colour), its feathers flaring
	// toward the cup; go round it, or off a wall
	{
		const tx = 166, ty = 352, cx = cupX, cy = cupY;
		const len = Math.hypot(cx - tx, cy - ty), ux = (cx - tx) / len, uy = (cy - ty) / len; // along the line
		const at = (along, across) => [tx + ux * along - uy * across, ty + uy * along + ux * across];
		const k = len - 56; // the cork, 56 px short of the cup
		const [kx, ky] = at(k, 0);
		sand(kx, ky, 15, 15);
		path(arc(kx, ky, 8, 8, 0, 2 * Math.PI, 10));
		const base = k + 7, tip = k + 42;
		path([at(base, -6), at(tip, -17)]);
		path([at(base, 6), at(tip, 17)]);
		path([at(base, -2), at(tip - 2, -6)]);
		path([at(base, 2), at(tip - 2, 6)]);
		path([at(tip, -17), at(tip - 2, -6), at(tip - 2, 6), at(tip, 17)]);
	}
	// two rackets, tilted: a frame of walls, strings in paint. A real one (a Yonex
	// Astrox, say) is 675 mm long: an egg of a head, 250 x 190 mm, round at the
	// top, widest halfway down, and closing in to a point at the throat, where a
	// little T-joint inside closes off the strings; 200 mm of bare shaft; a cone
	// where the shaft goes into the handle; and a 180 mm grip, a cap at its butt.
	// Here at about 0.23 px per mm. Tilted by atan(1/2), so each string is a
	// staircase of short straight runs: 1 px over for every 2 down along the
	// racket, 2 over for every 1 across it
	function racket(hx, hy, flip) {
		const s = flip ? -1 : 1;
		const c = 2 / Math.sqrt(5), sn = s / Math.sqrt(5); // cos and sin of the tilt
		// local (u across, v along the racket, handle toward +v) to the course
		const P = (u, v) => [hx + u * c - v * sn, hy + u * sn + v * c];
		const top = -34, len = 58, a = 22, m = len / 2, joint = top + len, neck = 1; // the head
		const shaft = joint + 45, cone = 9, end = shaft + 51, g = 3; // the shaft, and the handle (3 px either side)
		// the head's half width, from its top down to the throat: half an ellipse
		// (a touch square) above its widest, and a touch pointed below
		const half = (v) => {
			const d = v - top;
			if (d <= 0 || d > len) return 0;
			const p = d < m ? 2.2 : 1.8;
			return Math.max(neck, a * (1 - Math.abs((d - m) / m) ** p) ** (1 / p));
		};
		const vs = [];
		for (let i = 0; i <= 10; i++) vs.push(top + m * (1 - Math.cos(i * Math.PI / 20))); // finer toward the top
		for (let i = 1; i <= 10; i++) vs.push(top + m + m * Math.sin(i * Math.PI / 20)); // and toward the throat
		const side = vs.map((v) => [half(v), v]);
		// the frame, round from the throat and back
		path([...side.slice().reverse().map(([u, v]) => P(-u, v)), ...side.slice(1).map(([u, v]) => P(u, v)), P(-neck, joint)]);
		wall(...P(0, joint), ...P(0, shaft));
		// the handle: a cone from the shaft, the grip, and a cap at the butt
		path([P(-1, shaft), P(-g, shaft + cone), P(-g, end - 2), P(-g - 1, end - 1), P(-g - 1, end), P(g + 1, end), P(g + 1, end - 1), P(g, end - 2), P(g, shaft + cone), P(1, shaft), P(-1, shaft)]);
		const inside = (x, y) => { const dx = x - hx, dy = y - hy; const u = dx * c + dy * sn, v = -dx * sn + dy * c; return v > top + 3 && v < joint - 2 && Math.abs(u) < half(v) - 3; };
		const rx = 50, ry = 50; // (the span the strings are drawn over)
		// mains (along the racket): per 2 px down, 1 px over (sideways sign s)
		for (let u = -18; u <= 18; u += 6) {
			const [x0, y0] = P(u, 0);
			for (let y = Math.floor(hy - ry - 10); y < hy + ry + 10; y += 2) {
				const x = x0 - s * (y - y0) / 2;
				if (inside(x, y) && inside(x, y + 2)) paint(Math.round(x), y, 1, 2);
			}
		}
		// crosses: per 2 px across, 1 px up or down
		for (let v = top + 6; v < joint - 2; v += 6) {
			const [x0, y0] = P(0, v);
			for (let x = Math.floor(hx - rx - 10); x < hx + rx + 10; x += 2) {
				const y = y0 + s * (x - x0) / 2;
				if (inside(x, y) && inside(x + 2, y)) paint(x, Math.round(y), 2, 1);
			}
		}
	}
	racket(62, 250, false);
	racket(338, 150, true);
}

// ---------------------------------------------------------------- 7 Alaska
// Alaska from Attu to the Canadian border, from the Census Bureau's map
// (personal/alaska.json): the coast and all 81 islands in walls, every one of
// the Aleutians among them, with the Brooks Range and the Alaska Range (Denali
// the highest) raised inland, and Canada beyond the border, to the Arctic
// coast. Tee off at Dutch Harbor. All round is the sea, right out past the edges
// (no border walls): from the tee a boardwalk runs down to the ferry terminal,
// where a hollow holds your ball till the ferry comes in under it. Ride the
// ferry across the Gulf, and putt off it, up the long boardwalk to the State
// Capitol, its top right corner on Juneau, and in through its front door, to the
// cup inside.
hole(3, 10, { border: false });
{
	const { polygons } = JSON.parse(fs.readFileSync(new URL('./alaska.json', import.meta.url), 'utf8'));
	const raw = (lon, lat) => [lon * Math.cos(58 * Math.PI / 180), -lat];
	const all = polygons.flat().map(([lon, lat]) => raw(lon, lat));
	const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
	const y0 = Math.min(...all.map((p) => p[1]));
	const k = 372 / (x1 - x0);
	const P = (lon, lat) => { const [x, y] = raw(lon, lat); return [14 + (x - x0) * k, 16 + (y - y0) * k]; };
	// the Alaska State Capitol, its top right corner on Juneau, built out over the
	// water and the islands south-west of it: the building, the front wall either
	// side of the door, the portico (its floor and four marble columns) and the
	// front steps, widening down to the boardwalk; under its floor, no coast
	const [jx, jy] = P(-134.42, 58.30);
	const bw = 64, bh = 34, door = 20;
	const CAP = { x: Math.round(jx) - bw, y: Math.round(jy) };
	const steps = [0, 1, 2].map((i) => ({ x: bw / 2 - 12 - 6 * i, y: bh + 14 + 3 * i, w: 24 + 12 * i, h: 3 }));
	const under = ([x, y]) => (x > CAP.x && x < CAP.x + bw && y > CAP.y && y < CAP.y + bh + 14) || steps.some((q) => x > CAP.x + q.x && x < CAP.x + q.x + q.w && y > CAP.y + q.y && y < CAP.y + q.y + q.h);
	const coast = (pts) => { for (let i = 1; i < pts.length; i++) if (!under([(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2])) wall(...pts[i - 1], ...pts[i]); };
	// Haida Gwaii, Canada's islands off the Panhandle's foot
	const HAIDA = [[-133.07, 54.17], [-132.6, 54.1], [-132.15, 54.05], [-131.67, 54.2], [-131.75, 53.95], [-131.9, 53.7], [-131.85, 53.3], [-131.6, 53.0], [-131.4, 52.75], [-131.2, 52.4], [-131.0, 52.1], [-131.02, 51.93], [-131.25, 52.05], [-131.6, 52.35], [-132.0, 52.7], [-132.4, 53.0], [-132.6, 53.25], [-132.8, 53.55], [-133.0, 53.85], [-133.15, 54.05]];
	for (const poly of [...polygons, HAIDA]) {
		const pts = poly.map(([lon, lat]) => P(lon, lat));
		// (an islet smaller than a pixel or two: a short stroke, which draws as a dot)
		const w = Math.max(...pts.map((q) => q[0])) - Math.min(...pts.map((q) => q[0]));
		const h = Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1]));
		if (w < 1.5 && h < 1.5) { const [cx, cy] = pts[0]; if (!under([cx, cy])) wall(cx, cy, cx + 1, cy); continue; }
		const ring = [...pts, pts[0]].filter((q, i, arr) => i === 0 || Math.round(q[0]) !== Math.round(arr[i - 1][0]) || Math.round(q[1]) !== Math.round(arr[i - 1][1]));
		coast(ring);
	}
	// the ferry terminal, a patch of dry land
	const TERM = { x0: 150, y0: 312, x1: 200, y1: 358 };
	// Canada's Arctic coast, from the border east past the Mackenzie's mouth to
	// Cape Bathurst (from a little inside Alaska, and on past the edge, so that it
	// closes Canada off from the sea); and British Columbia's coast, from inside
	// Alaska at the Panhandle's foot down past the edge
	const ARCTIC = [[-141.3, 69.45], [-141.003, 69.646], [-140.2, 69.6], [-139.5, 69.52], [-138.6, 69.3], [-137.6, 69.05], [-136.9, 68.92], [-136.3, 68.9], [-135.8, 69.1], [-135.2, 69.33], [-134.5, 69.45], [-133.9, 69.38], [-133.4, 69.4], [-132.9, 69.5], [-132.2, 69.65], [-131.4, 69.92], [-130.6, 69.8], [-130.0, 69.72], [-129.6, 70.0], [-129.6, 70.2], [-128.9, 70.2], [-128.1, 70.5], [-127.4, 70.55], [-124, 70.3]].map(([lon, lat]) => P(lon, lat));
	const BC = [[-130.62, 54.9], [-130.686, 54.717], [-130.45, 54.35], [-130.3, 54.15], [-130.2, 53.95], [-129.95, 53.65], [-129.6, 53.35], [-129.2, 53.05], [-128.8, 52.75], [-128.3, 52.4], [-127.9, 52.15], [-127.2, 51.7], [-125, 50.6]].map(([lon, lat]) => P(lon, lat));
	// (its coasts in walls, like Alaska's, as far as the edge)
	{
		const upTo = (pts, X) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; if (bx <= X) { out.push(pts[i]); continue; } out.push([X, ay + (by - ay) * (X - ax) / (bx - ax)]); break; } return out; };
		path(upTo(ARCTIC.slice(1), 400));
		path(upTo(BC.slice(1), 400));
	}
	// the mountains, as mounds along their ridgelines (lon, lat, size)
	const mound = ([lon, lat, w, h]) => { const [x, y] = P(lon, lat); slope(x - w / 2, y - h / 2, w, h, 'Elliptic', 4, false); };
	// the Brooks Range, across the north from the De Longs to the border
	for (let lon = -162; lon <= -142; lon += 1.6) mound([lon, 68.0 + Math.max(0, (lon + 150) / 10) * 0.9 + (lon < -158 ? 0.2 : 0), 15, 11]);
	// the Alaska Range, its arc from Lake Clark round past Denali to the border
	[[-153.8, 61.0], [-153.2, 61.6], [-152.5, 62.2], [-151.8, 62.7], [-149.9, 63.25], [-148.6, 63.4], [-147.3, 63.45], [-146.0, 63.3], [-144.7, 63.0], [-143.4, 62.7], [-142.2, 62.4]].forEach(([lon, lat]) => mound([lon, lat, 14, 10]));
	mound([-151.0, 63.07, 24, 18]); // Denali
	// Dutch Harbor, on Unalaska: tee off just south of it, on the Pacific side,
	// at the head of the boardwalk
	const [dhx, dhy] = P(-166.55, 53.15);
	ball(dhx + 9, dhy);
	// (the Capitol: the building, walls on three sides, the front open; the front
	// wall, and the doorway; the portico's floor, railed at its sides, and its
	// columns; the steps, railed at their sides and along every edge that drops to
	// the water; the cup inside)
	{
		const piece = (dx, dy, w, h, o) => bridge(CAP.x + dx, CAP.y + dy, w, h, o);
		const none = { t: false, b: false, l: false, r: false }, all = { t: true, b: true, l: true, r: true };
		piece(0, 0, bw, bh, { t: true, b: false, l: true, r: true });
		piece(0, bh, (bw - door) / 2, 5, { t: false, b: true, l: true, r: true });
		piece((bw + door) / 2, bh, (bw - door) / 2, 5, { t: false, b: true, l: true, r: true });
		piece((bw - door) / 2, bh, door, 5, none);
		piece(0, bh + 5, bw, 9, { t: false, b: false, l: true, r: true });
		for (const cx of [9, 19, bw - 19, bw - 9]) piece(cx - 1, bh + 5, 3, 9, { t: false, b: true, l: true, r: true });
		let above = { x: 0, w: bw };
		for (const q of steps) {
			piece(q.x, q.y, q.w, q.h, { t: false, b: false, l: true, r: true });
			const y = q.y - (q.w < above.w ? 1 : 0), l0 = Math.min(q.x, above.x), l1 = Math.max(q.x, above.x);
			piece(l0, y, l1 - l0, 1, all);
			piece(bw - l1, y, l1 - l0, 1, all);
			above = q;
		}
		cup(CAP.x + bw / 2, CAP.y + 13);
	}
	// the boardwalk from Dutch Harbor down to the ferry terminal, railed round its
	// sides; the terminal walled round but for the boardwalk's end (a ball riding
	// the ferry goes through the walls: on a ferry, only its own walls count). And
	// from where the ferry comes in, a long boardwalk up to the Capitol's steps,
	// railed both sides. (Before the ferry: of things at the same height, the one
	// made later is drawn over the others)
	bridge(TERM.x0, 234, 18, TERM.y0 - 234, { t: true, b: false, l: true, r: true });
	path([[TERM.x0 + 18, TERM.y0], [TERM.x1, TERM.y0], [TERM.x1, TERM.y1], [TERM.x0, TERM.y1], [TERM.x0, TERM.y0]]);
	const walkY = CAP.y + steps[2].y + steps[2].h;
	bridge(CAP.x + steps[2].x, walkY, steps[2].w, 324 + 6 - walkY, { t: false, b: false, l: true, r: true });
	// the Alaska Marine Highway: a ferry across the Gulf, from the terminal to
	// the foot of the Capitol's boardwalk (it picks up a ball waiting at the
	// terminal, which rides at its back edge, and at the far end of its run that
	// is just short of straight below the door), with a wall along its stern (none
	// at its bow: you putt off it that way, up the boardwalk)
	floater(145, 324, CAP.x + bw / 2 + 6, 324, 26, 18, 2, { t: false, b: true, l: false, r: false });
	// (a round hollow in the terminal, to settle a ball where the ferry boards it;
	// stuck to the ground, so the ferry doesn't sail off with it)
	add('slope', 151, 317, { grade: 5, gradient: 'Elliptic', width: 32, height: 32, reversed: 'true', stuckOnGround: 'true' });
	// the sea: everywhere that isn't Alaska, Canada or the terminal, in round pools of water as
	// big as fit, each reaching to within a pixel or two of the shore (the last of
	// it under the coastline's walls)
	{
		const O = 16, N = 400 + 2 * O, land = new Uint8Array(N * N);
		for (const poly of [...polygons, HAIDA]) {
			const pts = poly.map(([lon, lat]) => P(lon, lat).map((v) => v + O));
			for (let y = 0; y < N; y++) {
				const yc = y + 0.5, xs = [];
				for (let i = 0; i < pts.length; i++) {
					const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
					if ((ay <= yc) !== (by <= yc)) xs.push(ax + (yc - ay) * (bx - ax) / (by - ay));
				}
				xs.sort((a, b) => a - b);
				for (let j = 0; j + 1 < xs.length; j += 2) for (let x = Math.max(0, Math.ceil(xs[j] - 0.5)); x < Math.min(N, xs[j + 1] - 0.5); x++) land[y * N + x] ^= 1;
			}
		}
		// (the terminal out to a little past its walls, so the water ends under them,
		// and under the end of the boardwalk, so no water shows between them)
		for (let y = TERM.y0 - 6; y < TERM.y1 + 2; y++) for (let x = TERM.x0 - 2; x < (y >= TERM.y0 - 2 ? TERM.x1 : TERM.x0 + 18) + 2; x++) land[(y + O) * N + x + O] = 1;
		// Canada: filled out from the Yukon as far as the lines of the coasts, and
		// of every one of Alaska's
		{
			const bar = new Uint8Array(N * N);
			const line = (pts) => { for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) * 4) + 1; for (let k = 0; k <= n; k++) { const x = Math.floor(ax + (bx - ax) * k / n + O), y = Math.floor(ay + (by - ay) * k / n + O); if (x >= 0 && y >= 0 && x < N && y < N) bar[y * N + x] = 1; } } };
			for (const poly of polygons) { const pts = poly.map(([lon, lat]) => P(lon, lat)); line([...pts, pts[0]]); }
			line(ARCTIC); line(BC);
			const [sx0, sy0] = P(-135, 64).map((v) => Math.floor(v + O)), can = new Uint8Array(N * N), st = [sy0 * N + sx0];
			can[st[0]] = 1;
			while (st.length) {
				const i = st.pop(), x = i % N, y = (i / N) | 0;
				for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) if (j >= 0 && !can[j] && !land[j] && !bar[j]) { can[j] = 1; st.push(j); }
			}
			for (let i = 0; i < N * N; i++) if (can[i]) { if (i % N - O < 290) throw new Error('Canada leaked into the sea'); land[i] = 1; }
		}
		// how far each pixel is from land (the nearest land pixel, found in two passes)
		const sx = new Int32Array(N * N).fill(-1e5), sy = new Int32Array(N * N).fill(-1e5);
		for (let i = 0; i < N * N; i++) if (land[i]) { sx[i] = i % N; sy[i] = (i / N) | 0; }
		const d2 = (i, x, y) => (sx[i] - x) ** 2 + (sy[i] - y) ** 2;
		const relax = (x, y, nx, ny) => {
			if (nx < 0 || ny < 0 || nx >= N || ny >= N) return;
			const i = y * N + x, j = ny * N + nx;
			if (sx[j] > -1e4 && d2(j, x, y) < d2(i, x, y)) { sx[i] = sx[j]; sy[i] = sy[j]; }
		};
		for (let y = 0; y < N; y++) {
			for (let x = 0; x < N; x++) { relax(x, y, x - 1, y); relax(x, y, x, y - 1); relax(x, y, x - 1, y - 1); relax(x, y, x + 1, y - 1); }
			for (let x = N - 1; x >= 0; x--) relax(x, y, x + 1, y);
		}
		for (let y = N - 1; y >= 0; y--) {
			for (let x = N - 1; x >= 0; x--) { relax(x, y, x + 1, y); relax(x, y, x, y + 1); relax(x, y, x + 1, y + 1); relax(x, y, x - 1, y + 1); }
			for (let x = 0; x < N; x++) relax(x, y, x - 1, y);
		}
		const dist = (i) => Math.sqrt(d2(i, i % N, (i / N) | 0));
		// the biggest pool first, then the biggest that fits where there's no water yet
		const order = [];
		for (let i = 0; i < N * N; i++) if (!land[i] && dist(i) >= 2) order.push(i);
		order.sort((a, b) => dist(b) - dist(a) || a - b);
		const wet = new Uint8Array(N * N);
		for (const i of order) {
			if (wet[i]) continue;
			const x = i % N, y = (i / N) | 0, r = dist(i) + 0.5;
			puddle(x + 0.5 - O, y + 0.5 - O, 2 * r, 2 * r);
			for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(N - 1, y + r); yy++) for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(N - 1, x + r); xx++) if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) wet[yy * N + xx] = 1;
		}
	}
}

// ---------------------------------------------------------------- not a word on any sign
// (but how to get in touch)
holes.forEach((h, i) => {
	for (const it of h.items) if (it.type === 'sign' && it.props.Comment && it.props.Comment !== CONTACT) throw new Error(`hole ${i + 1} has sign text: ${it.props.Comment}`);
});

// ---------------------------------------------------------------- write it out
const out = ['[0-course@-50,-50]', 'author=Jason Katz-Brown', 'name=Jason Katz-Brown', ''];
holes.forEach((h, i) => {
	const n = i + 1;
	out.push(`[${n}-hole@-50,-50|0]`, `borderWalls=${h.border}`, 'hasFinalLoad=true', `maxstrokes=${h.maxstrokes}`, `par=${h.par}`, '');
	for (const it of h.items) {
		out.push(`[${n}-${it.type}@${it.x},${it.y}${it.id == null ? '' : '|' + it.id}]`);
		for (const k of Object.keys(it.props).sort()) out.push(`${k}=${it.props[k]}`);
		out.push('');
	}
});
fs.writeFileSync(new URL('./katz-brown.kolf', import.meta.url), out.join('\n'));
console.log(`personal/katz-brown.kolf: ${holes.length} holes, par ${holes.reduce((s, h) => s + h.par, 0)}; ${holes.map((h) => h.items.length).join(' ')} items`);
