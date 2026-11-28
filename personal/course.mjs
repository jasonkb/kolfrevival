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

const holes = [];
let cur = null;
function hole(par, maxstrokes = 10) {
	cur = { par, maxstrokes, items: [], id: 1 };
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
const puddle = (cx, cy, w, h) => add('puddle', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: Math.max(2, Math.round(w)), height: Math.max(2, Math.round(h)) });
const sand = (cx, cy, w, h) => add('sand', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: Math.max(2, Math.round(w)), height: Math.max(2, Math.round(h)) });
const slope = (x, y, w, h, gradient, grade, reversed = false) => add('slope', x, y, { grade, gradient, width: w, height: h, reversed: String(reversed), stuckOnGround: 'false' });
const bumper = (cx, cy) => add('bumper', cx, cy, { dummykey: 'true' });
const windmill = (x, y, w, h, speed, o) => add('windmill', x, y, { width: w, height: h, speed, bottom: 'true', ...walls(o) });
const poolball = (cx, cy, n = 1) => add('poolball', cx, cy, { number: n });
// a black hole (by its centre): a ball that drops in comes out at the exit, heading exitDeg (0 = right, 90 = down)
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
// flag's Big Dipper and North Star, past a K and a B of water with a raft
// gliding across them along the bank shot off the right wall; the cup is in the lower left, through the tunnel under
// the J. (a ball putted back through the gap is lost down the funnel)
hole(3);
{
	const gapY = 34, sep = 217;
	// the chute, and the wall with a gap in it
	slope(237, 16, 150, 36, 'Horizontal', 8, false);
	// (where your ball comes to rest after the break, steeply downhill, so it rolls
	// out of line with the gap: a pool ball bouncing back can't knock it onto the
	// chute, which would send it back through the gap after them)
	slope(221, 12, 16, 50, 'Vertical', 5, true);
	ball(373, gapY);
	wall(sep, 10, sep, gapY - 8);
	wall(sep, gapY + 8, sep, 210);
	// the rack (21 balls, just enough for the J), its first ball in the gap itself (so your ball stops short of it,
	// on your side; the break sends the rest down the far side)
	let n = 1;
	const rack = [];
	for (let c = 0; c < 6; c++) for (let k = 0; k <= c; k++) rack.push([sep - c * 6.5, gapY + (k - c / 2) * 7.4]);
	for (const [x, y] of rack) poolball(x, y, n++);
	// the cascade: downhill all the way to the bottom
	// (flat just where the rack sits, so it waits to be hit; everywhere else steep
	// enough, grade 5, that no ball can come to rest on the way down)
	slope(11, 58, sep - 13, 250 - 22 - 58, 'Vertical', 5, true);
	slope(11, 12, sep - 44 - 11, 46, 'Vertical', 5, true);
	// (where the rack sits it tilts gently away from the gap: too gently to start a
	// resting ball, but anything the break sets moving keeps going. A slope that
	// gentle would also hold a ball the break barely nudged, so around the rack,
	// right up to the balls, strips of the steep slope are laid over it: a ball
	// feels the smallest slope under it)
	slope(sep - 44, 12, 42, 46, 'Horizontal', 4, false);
	for (let x = sep - 44; x < sep - 2; x += 2) {
		const over = rack.filter(([cx]) => cx - 3.5 < x + 2 && cx + 3.5 > x);
		const top = over.length ? Math.floor(Math.min(...over.map(([, cy]) => cy - 3.5)) - 0.5) : 62;
		const bot = over.length ? Math.ceil(Math.max(...over.map(([, cy]) => cy + 3.5)) + 0.5) : 62;
		if (top > 12) slope(x, 12, 2, top - 12, 'Vertical', 5, true);
		if (bot < 62) slope(x, bot, 2, 62 - bot, 'Vertical', 5, true);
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
	slope(140, top - 22, sep - 2 - 140, 22, 'Vertical', 5, true);
	slope(sL - 1, top, sR - sL + 2, fy0 - top, 'Vertical', 2, true);
	slope(tR, fy0, sR + 1 - tR, fy1 - fy0, 'Horizontal', 2, false);
	slope(tL - 1, tMid, tR - tL + 2, fy1 - tMid, 'Vertical', 2, false);
	slope(tL - 1, tTop, tR - tL + 2, tMid - tTop, 'Vertical', 3, true);
	// the black hole at the tip of the J, out at the top left of the cascade
	blackhole((tL + tR) / 2, tTop + 8, 30, 22, 90, 1, 2);
	// K and B in water, and a raft gliding across them
	// (each dot a little different, as if dabbed on by hand)
	let seed = 7;
	const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
	const dab = (x, y) => puddle(x + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 5, 12 + rnd() * 7, 12 + rnd() * 7);
	spell('K', 252, 272, 17, dab);
	spell('B', 320, 272, 17, dab);
	// (the raft runs along the bank shot off the right wall, over the K, to the tunnel)
	floater(362, 190, 194, 352, 22, 18, 1);
	// the Alaska flag: the Big Dipper and the North Star, gold (in sand), where
	// they are on the flag (its 1416 x 1000 field, in Wikimedia's drawing)
	const flag = ([fx, fy], d) => sand(244 + (fx - 229) * 0.14, 70 + (fy - 187) * 0.14, d, d);
	[[229, 399], [396, 461], [479, 550], [563, 643], [552, 774], [740, 836], [813, 732]].forEach((p) => flag(p, 11));
	flag([1158, 187], 18);
	cup(56, 374);
}

// ---------------------------------------------------------------- 2 Alaska
// Alaska from Attu to the Canadian border, from the Census Bureau's map
// (personal/alaska.json): the coast and all 81 islands in walls, every one of
// the Aleutians among them. Tee off by Dutch Harbor, and sail to the State
// Capitol in Juneau, drawn below the panhandle: the cup is through its front door.
hole(3);
{
	const { polygons } = JSON.parse(fs.readFileSync(new URL('./alaska.json', import.meta.url), 'utf8'));
	const raw = (lon, lat) => [lon * Math.cos(58 * Math.PI / 180), -lat];
	const all = polygons.flat().map(([lon, lat]) => raw(lon, lat));
	const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
	const y0 = Math.min(...all.map((p) => p[1]));
	const k = 372 / (x1 - x0);
	const P = (lon, lat) => { const [x, y] = raw(lon, lat); return [14 + (x - x0) * k, 16 + (y - y0) * k]; };
	for (const poly of polygons) {
		const pts = poly.map(([lon, lat]) => P(lon, lat));
		// (an islet smaller than a pixel or two: a short stroke, which draws as a dot)
		const w = Math.max(...pts.map((q) => q[0])) - Math.min(...pts.map((q) => q[0]));
		const h = Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1]));
		if (w < 1.5 && h < 1.5) { const [cx, cy] = pts[0]; wall(cx, cy, cx + 1, cy); continue; }
		const ring = [...pts, pts[0]].filter((q, i, arr) => i === 0 || Math.round(q[0]) !== Math.round(arr[i - 1][0]) || Math.round(q[1]) !== Math.round(arr[i - 1][1]));
		path(ring);
	}
	// Dutch Harbor, on Unalaska: tee off just south of it, on the Pacific side
	ball(...P(-166.55, 53.15));
	// the Alaska State Capitol, Juneau: a brick block of six floors, four marble
	// columns holding up the portico, and the front door between the middle two
	const bx = 268, by = 300, bw = 108, bh = 64, door = 14;
	const cxm = bx + bw / 2;
	path([[cxm - door / 2, by + bh], [bx, by + bh], [bx, by], [bx + bw, by], [bx + bw, by + bh], [cxm + door / 2, by + bh]]);
	for (let f = 0; f < 5; f++) for (let w = 0; w < 9; w++) if (!(f >= 2 && w >= 3 && w <= 5)) sand(bx + 8 + w * 11.5, by + 8 + f * 11, 4, 5);
	wall(cxm - 30, by + 26, cxm + 30, by + 26);                       // the portico's balcony
	for (const c of [-24, -door / 2 - 1, door / 2 + 1, 24]) wall(cxm + c, by + 28, cxm + c, by + bh + 8);
	wall(cxm - 30, by + bh + 8, cxm - door / 2 - 4, by + bh + 8);      // the front steps
	wall(cxm + door / 2 + 4, by + bh + 8, cxm + 30, by + bh + 8);
	cup(cxm, by + bh - 12);
	// a dotted line from Juneau down to the model
	const [jx, jy] = P(-134.42, 58.3);
	for (let t = 0.12; t < 0.95; t += 0.11) paint(jx + (cxm - jx) * t - 1, jy + (by - 4 - jy) * t - 1, 2, 2);
}

// ---------------------------------------------------------------- 3 Skating
// A 400 m speed skating oval, to scale (the ISU's standard track: curves with
// an inner radius of 26 m, straights of 110.43 m, two lanes of 4 m, and a 4 m
// warm-up lane inside them). Walls at the warm-up lane's inner edge and the
// outer lane's outer edge; the lane lines painted, and on each straight a
// stretch of the line between the lanes slides back and forth (a floater with
// walls round it). Round the curves, the inner edge is marked as on a real
// oval, by a row of little blocks (sand). Skate it counterclockwise, as skaters
// do: down the home straight, through the far curve, to the cup on the back
// straight. Below the oval, a quad roller skate.
hole(3);
{
	const k = 2.05, cx = 200, cy = 132, half = 110.43 / 2 * k;  // px per metre
	const x0 = cx - half, x1 = cx + half;                        // the curves' centres
	const ring = (m) => { const r = m * k; return [[x0, cy - r], [x1, cy - r], ...arc(x1, cy, r, r, -Math.PI / 2, Math.PI / 2, 24).slice(1), [x0, cy + r], ...arc(x0, cy, r, r, Math.PI / 2, 1.5 * Math.PI, 24).slice(1)]; };
	path(ring(34));
	path(ring(22));
	const cupX = x1 - 40, cupY = cy - 28 * k;
	// the lane lines, at 26 m (the inner lane's inner edge) and 30 m (between the
	// lanes), painted along the straights, with a gap where they would cross the
	// cup (a ball touching a sign can't drop into a cup under it)
	const line = (xa, xb, y) => {
		if (Math.abs(y - cupY) < 12) {
			paint(xa, y - 0.5, cupX - 11 - xa, 1);
			paint(cupX + 11, y - 0.5, xb - cupX - 11, 1);
		} else paint(xa, y - 0.5, xb - xa, 1);
	};
	for (const m of [26, 30]) {
		line(x0, x1, cy - m * k);
		line(x0, x1, cy + m * k);
	}
	// round the curves: the line between the lanes painted, and the inner edge
	// marked with blocks, about every 8 m (any closer, and a ball running round the
	// inside of the curve rides along them, in sand all the way)
	{
		const r = 30 * k, n = Math.round(Math.PI * r / 2.5);
		for (let i = 1; i < n; i++) {
			const t = -Math.PI / 2 + Math.PI * i / n;
			paint(x1 + r * Math.cos(t) - 0.5, cy + r * Math.sin(t) - 0.5, 1.5, 1.5);
			paint(x0 - r * Math.cos(t) - 0.5, cy - r * Math.sin(t) - 0.5, 1.5, 1.5);
		}
		const rb = 26 * k, nb = Math.round(Math.PI * 26 / 8);
		for (let i = 0; i <= nb; i++) {
			const t = -Math.PI / 2 + Math.PI * i / nb;
			sand(x1 + rb * Math.cos(t), cy + rb * Math.sin(t), 3, 3);
			sand(x0 - rb * Math.cos(t), cy - rb * Math.sin(t), 3, 3);
		}
	}
	// on each straight, a stretch of the line between the lanes slides back and
	// forth (clear of the tee and the cup)
	const slider = (y, xa, xb) => floater(xa, y - 2, xb, y - 2, 30, 4, 2, { t: true, b: true, l: true, r: true });
	slider(cy + 30 * k, x0 + 4, x1 - 120);
	slider(cy - 30 * k, x0 + 4, cupX - 60);
	// the finish line, across both lanes at the end of the home straight
	paint(x1 - 20, cy + 26 * k, 2, 8 * k);
	ball(x1 - 70, cy + 28 * k);
	cup(cupX, cupY);
	// a quad roller skate, side on, toe to the right
	const sc = 1.15, S = ([x, y]) => [200 + (x - 206) * sc, 300 + (y - 211) * sc];
	path([[150, 160], [150, 230], [254, 230], [262, 222], [258, 210], [234, 204], [214, 196], [204, 172], [204, 160], [150, 160]].map(S));
	path([[150, 238], [258, 238]].map(S));                  // the plate
	for (const [lx, ly] of [[200, 172], [206, 184], [212, 194]]) path([[lx - 10, ly], [lx + 2, ly]].map(S));  // laces
	for (const wx of [172, 238]) bumper(...S([wx, 254]));    // the wheels, front and back
	sand(...S([266, 244]), 12, 14);                            // the toe stop
}

// ---------------------------------------------------------------- 4 Righteous fights
// Uphill against the slopes, through VOTE (bumpers), to a ballot box in the top
// left corner: in through the slot in its floor, and the cup is in its far
// corner. Straight through the letters is chaos; an alley up the left edge
// lines you up with the slot, and two rafts rescue a ball the letters throw
// off: a lift up the narrow alley on the right, and a ferry along under the
// box, from the right side over to the slot.
hole(3);
// (the slopes stop short of both alleys, and below the ferry's lane: a ball
// riding a raft still feels a slope, and would slide off)
slope(60, 290, 312, 60, 'Vertical', 2, true);
slope(60, 128, 312, 22, 'Vertical', 3, true);
// (the letters leave an alley up the left edge, for the lift, and a narrow one
// up the right edge, to where the ferry sets out)
spell('VOTE', 82, 156, 18, bumper, 28);
{
	// the box, in the corner; its slot opens downward
	const x1 = 128, y1 = 100, s0 = 28, s1 = 58;
	path([[11, y1], [s0, y1]]);
	path([[s1, y1], [x1, y1], [x1, 10]]);
	// a check mark on the ballot (off the line from the slot to the cup)
	path([[86, 76], [96, 88], [116, 60]]);
	cup(108, 28);
	// the ferry, and a lift up the narrow alley on the right, to the ferry's lane
	floater(360, y1 + 4, s1 + 6, y1 + 4, 28, 22, 1);
	floater(374, 352, 374, y1 + 28, 14, 20, 1);
}
ball(200, 370);

// ---------------------------------------------------------------- 5 Engineering & analytics
// The Data for Progress mark: four bars side by side, as in its logo (each 45
// wide, standing 96, 139, 125 and 175 tall, measured from the logo), in walls,
// with the cup on top of the tallest. Between you and it: MIT's logo (its seven
// bars, from MIT's own drawing; the i's gray bar is painted on, so the ball can
// roll through it), Airbnb's Bélo in walls, and Google's G in its four colours
// (red bumpers, yellow sand, green mounds, blue water).
hole(3);
{
	const rect = (x0, y0, x1, y1) => path([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
	// Data for Progress, standing on the bottom of the course, up against its right side
	const w = 45, base = 389, right = 389;
	const tops = [96, 139, 125, 175].map((h) => base - h);
	const xs = [0, 1, 2, 3, 4].map((i) => right - (4 - i) * w);
	for (let i = 0; i < 4; i++) wall(xs[i], Math.min(tops[i - 1] ?? base, tops[i]), xs[i], i ? Math.max(tops[i - 1], tops[i]) : base);
	tops.forEach((t, i) => wall(xs[i], t, xs[i + 1], t));
	// MIT (the 2003 logo: 321 x 166, bars 35 wide)
	{
		const m = 0.5, X = (u) => 150 + u * m, Y = (v) => 16 + v * m;
		const bar = (u0, v0, u1, v1) => rect(X(u0), Y(v0), X(u1), Y(v1));
		bar(0, 0, 35, 166); bar(57, 0, 92, 113); bar(114, 0, 149, 166); // M
		bar(171, 0, 206, 33); paint(X(171), Y(53), 35 * m, 113 * m); // i (its body gray: painted)
		bar(229, 53, 264, 166); bar(229, 0, 321, 33); // T
	}
	// Google's G
	{
		const cx = 95, cy = 270, R = 50, P = (deg) => [cx + R * Math.cos(deg * Math.PI / 180), cy - R * Math.sin(deg * Math.PI / 180)];
		for (const d of [52, 92, 132]) bumper(...P(d)); // red
		for (const d of [160, 177, 194]) sand(...P(d), 15, 15); // yellow
		for (const d of [214, 232, 250, 268, 286, 304]) { const [x, y] = P(d); slope(x - 8, y - 8, 16, 16, 'Elliptic', 6, false); } // green
		for (const d of [322, 340, 358]) puddle(...P(d), 15, 15); // blue
		puddle(cx + R / 2 + 4, cy, R - 6, 13); // its bar
	}
	// Airbnb's Bélo: a heart upside down (its top rounded), with a loop where its two lobes meet
	{
		const bx = 205, by = 160, s = 2.4;
		const pts = [];
		for (let i = 0; i <= 40; i++) {
			const t = -Math.PI + (2 * Math.PI * i) / 40;
			const x = 0.85 * 16 * Math.sin(t) ** 3 + 9 * Math.sin(t) * Math.sin(t / 2) ** 2, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
			pts.push([bx + x * s, by + y * s * 1.25]);
		}
		path(pts);
		path(arc(bx, by - 0.3 * s, 5 * s, 6.6 * s, Math.PI / 2, Math.PI / 2 + 2 * Math.PI, 16));
	}
	ball(28, 28);
	cup(xs[3] + w / 2, tops[3] - 20);
}

// ---------------------------------------------------------------- 6 Scrabble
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
	ball(X(3), Y(13));
	cup(X(cupAt[1]), Y(cupAt[0]));
}

// ---------------------------------------------------------------- 7 Badminton
// A badminton court: through the net (a windmill) into the far court, where
// a shuttlecock lies between you and the cup. A racket waits on each side of the net.
hole(3);
{
	const L = 120, R = 280, top = 40, base = 378, net = 210;
	wall(L, top, L, 390);
	wall(R, top, R, 390);
	wall(L, top, R, top);
	paint(L + 12, top, 2, base - top);
	paint(R - 14, top, 2, base - top);
	paint(L, top + 14, R - L, 2);
	paint(L, base - 14, R - L, 2);
	paint(L, base, R - L, 2);
	paint(L, net - 46, R - L, 2);
	paint(L, net + 44, R - L, 2);
	paint(199, top, 2, net - 46 - top);
	paint(199, net + 44, 2, base - net - 44);
	windmill(L, net - 15, R - L, 30, 5, { t: false, b: false, l: true, r: true });
	ball(166, 352);
	cup(232, 100);
	// a shuttlecock right in the way, past the net: its cork toward the tee (a
	// ring of walls, filled with sand for the cork's colour), its feathers flaring
	// toward the cup; go round it, or off a wall
	{
		const tx = 166, ty = 352, cx = 232, cy = 100;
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
}
// two rackets, one each side of the net: a frame of walls, strings in paint
function racket(cx, cy, up) {
	const rx = 28, ry = 38, d = up ? -1 : 1; // d: which way the handle points
	path(arc(cx, cy, rx, ry, 0, 2 * Math.PI, 28));
	const neck = cy + d * ry, shaft = neck + d * 22, end = shaft + d * 52;
	path([[cx - 12, neck - d * 4], [cx, shaft], [cx + 12, neck - d * 4]]);
	wall(cx, shaft, cx, shaft + d * 14);
	path([[cx - 4, shaft + d * 14], [cx - 4, end], [cx + 4, end], [cx + 4, shaft + d * 14], [cx - 4, shaft + d * 14]]);
	for (let x = cx - rx + 7; x < cx + rx - 4; x += 7) { const h = ry * Math.sqrt(1 - ((x - cx) / rx) ** 2) - 3; paint(x, cy - h, 1, 2 * h); }
	for (let y = cy - ry + 7; y < cy + ry - 4; y += 7) { const w = rx * Math.sqrt(1 - ((y - cy) / ry) ** 2) - 3; paint(cx - w, y, 2 * w, 1); }
}
racket(62, 262, false);
racket(338, 150, true);

// ---------------------------------------------------------------- not a word on any sign
holes.forEach((h, i) => {
	for (const it of h.items) if (it.type === 'sign' && it.props.Comment) throw new Error(`hole ${i + 1} has sign text: ${it.props.Comment}`);
});

// ---------------------------------------------------------------- write it out
const out = ['[0-course@-50,-50]', 'author=Jason Katz-Brown', 'name=Jason Katz-Brown', ''];
holes.forEach((h, i) => {
	const n = i + 1;
	out.push(`[${n}-hole@-50,-50|0]`, 'borderWalls=true', 'hasFinalLoad=true', `maxstrokes=${h.maxstrokes}`, `par=${h.par}`, '');
	for (const it of h.items) {
		out.push(`[${n}-${it.type}@${it.x},${it.y}${it.id == null ? '' : '|' + it.id}]`);
		for (const k of Object.keys(it.props).sort()) out.push(`${k}=${it.props[k]}`);
		out.push('');
	}
});
fs.writeFileSync(new URL('./katz-brown.kolf', import.meta.url), out.join('\n'));
console.log(`personal/katz-brown.kolf: ${holes.length} holes, par ${holes.reduce((s, h) => s + h.par, 0)}; ${holes.map((h) => h.items.length).join(' ')} items`);
