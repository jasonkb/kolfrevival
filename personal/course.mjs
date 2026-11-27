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
const arc = (cx, cy, rx, ry, from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });

// Words spelled in dots (bumpers, sand, water) on a 3 x 5 grid per letter
const DOTS = {
	J: ['111', '001', '001', '101', '111'], K: ['101', '110', '100', '110', '101'],
	O: ['111', '101', '101', '101', '111'], T: ['111', '010', '010', '010', '010'],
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
// a Scrabble tile: a square of walls with its letter drawn inside
function tile(cx, cy, size, ch) {
	const h = size / 2;
	path([[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h], [cx - h, cy - h]]);
	const k = size / 9.5, ox = cx - 2 * k, oy = cy - 3 * k;
	for (const stroke of STROKES[ch]) path(stroke.map(([x, y]) => [ox + x * k, oy + y * k]));
}

// ---------------------------------------------------------------- 1 JKB
// (a ball putted back through the gap is lost down the funnel: a short hole, then)
// You tee off at the top of a steep chute. Your ball shoots through a gap in
// the wall into a rack of pool balls; they cascade down through a shuttlecock
// to a funnel, and stack up in a narrow channel: the stem of the B in J K B.
// Your ball stays on its own side, under the Alaska flag's stars (bumpers),
// and you putt to the cup between the J and the K.
hole(3);
{
	const gapY = 34, sep = 182;
	// the chute, and the wall with a gap in it
	slope(12, 16, 150, 36, 'Horizontal', 8, true);
	ball(26, gapY);
	wall(sep, 10, sep, gapY - 8);
	wall(sep, gapY + 8, sep, 236);
	// the rack, its first ball in the gap itself (so your ball stops short of it,
	// on your side; the break sends the rest down the far side)
	let n = 1;
	for (let c = 0; c < 5; c++) for (let k = 0; k <= c; k++) poolball(sep + c * 6.5, gapY + (k - c / 2) * 7.4, n++);
	// the cascade: downhill all the way to the bottom
	// (flat just where the rack sits, so it waits to be hit; everywhere else steep
	// enough, grade 5, that no ball can come to rest on the way down)
	const rackR = sep + 44;
	slope(sep + 2, 58, 388 - sep - 2, 196, 'Vertical', 5, true);
	// (the funnel's neck and the stem are gentler: balls still slide down and stack,
	// but once they come to rest, they lie still)
	slope(sep + 2, 254, 388 - sep - 2, 134, 'Vertical', 4, true);
	slope(rackR, 12, 388 - rackR, 46, 'Vertical', 5, true);
	// (where the rack sits it tilts gently away from the gap: too gently to start a
	// resting ball, but anything the break sets moving keeps going)
	slope(sep + 2, 12, rackR - sep - 2, 46, 'Horizontal', 4, true);
	// a shuttlecock: the feathers a V of walls, the cork a bumper
	const sx = 290;
	path([[sx - 52, 96], [sx - 12, 170]]);
	path([[sx + 52, 96], [sx + 12, 170]]);
	path([[sx - 30, 96], [sx - 6, 150]]);
	path([[sx + 30, 96], [sx + 6, 150]]);
	bumper(sx, 186);
	// the funnel into the stem of the B
	const stemL = 214, stemR = 225, top = 276, bot = 386;
	wall(sep, 236, stemL, top);
	wall(388, 126, stemR, top);
	wall(stemL, top, stemL, bot);
	wall(stemR, top, stemR, bot);
	wall(stemL, bot, stemR, bot);
	// the B's bowls (under the funnel, out of reach)
	path([[stemR, top + 2], ...arc(stemR + 6, top + 27, 26, 25, -Math.PI / 2, Math.PI / 2).slice(0), [stemR, top + 52]]);
	path([[stemR, top + 52], ...arc(stemR + 8, top + 80, 30, 28, -Math.PI / 2, Math.PI / 2).slice(0), [stemR, bot - 2]]);
	// J and K in bumpers
	spell('J', 30, 300, 17, bumper);
	spell('K', 112, 300, 17, bumper);
	// the Alaska flag: the Big Dipper, and the North Star
	const star = (u, v) => bumper(26 + u * 108, 58 + v * 108);
	[[0.02, 0.74], [0.16, 0.6], [0.31, 0.56], [0.46, 0.58], [0.5, 0.82], [0.72, 0.84], [0.74, 0.56]].forEach(([u, v]) => star(u, v));
	star(0.9, 0.06);
	cup(88, 334);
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
// Half a lap of a speed skating oval, with a roller skate in the infield.
hole(3);
{
	const cy = 214, x0 = 142, x1 = 258, R = 124, r = 70, N = 16, sq = 1.25;
	const ring = (rad) => [[x0, cy - rad], [x1, cy - rad], ...arc(x1, cy, rad, rad, -Math.PI / 2, Math.PI / 2, N).slice(1), [x0, cy + rad], ...arc(x0, cy, rad, rad, Math.PI / 2, 1.5 * Math.PI, N).slice(1)];
	const squash = (pts) => pts.map(([x, y]) => [x, cy + (y - cy) * sq]);
	path(squash(ring(R)));
	path(squash(ring(r)));
	ball(x0 + 8, cy + (R + r) / 2 * sq);
	cup(x0 + 8, cy - (R + r) / 2 * sq);
	paint(x0 - 12, cy + r * sq + 3, 4, (R - r) * sq - 6);   // the start line
	// a quad roller skate, side on, toe to the right
	const sk = [[150, 160], [150, 230], [254, 230], [262, 222], [258, 210], [234, 204], [214, 196], [204, 172], [204, 160], [150, 160]];
	path(sk);
	path([[150, 238], [258, 238]]);                         // the plate
	for (const [lx, ly] of [[200, 172], [206, 184], [212, 194]]) path([[lx - 10, ly], [lx + 2, ly]]);  // laces
	for (const wx of [166, 192, 218, 244]) bumper(wx, 252);  // the wheels
	sand(266, 244, 10, 12);                                  // the toe stop
}

// ---------------------------------------------------------------- 4 Righteous fights
// Uphill against the slopes, between the O and the T of VOTE (bumpers), and
// in through the slot of a ballot box, where the cup is.
hole(3);
slope(12, 290, 376, 60, 'Vertical', 2, true);
slope(12, 112, 376, 34, 'Vertical', 3, true);
spell('VOTE', 200 - spellWidth('VOTE', 20, 34) / 2, 156, 20, bumper, 34);
{
	// the box, against the top wall; its slot opens toward you, with lips to guide the ball in
	const x0 = 140, x1 = 260, y1 = 100, s0 = 182, s1 = 218;
	path([[x0, 10], [x0, y1], [s0, y1]]);
	path([[s1, y1], [x1, y1], [x1, 10]]);
	wall(s0 - 24, y1 + 20, s0, y1);
	wall(s1 + 24, y1 + 20, s1, y1);
	// a check mark on the ballot
	path([[218, 50], [230, 66], [250, 30]]);
	cup(200, 48);
}
ball(200, 370);

// ---------------------------------------------------------------- 5 Engineering & analytics
// A bar chart in walls, going up and to the right, with data points (pool balls)
// scattered along the trend, and the cup on top.
hole(3);
{
	const base = 372, bars = [[70, 70], [140, 124], [210, 178], [280, 232]];
	path([[40, 30], [40, base], [388, base]]);
	path([[34, 40], [40, 30], [46, 40]]);                  // arrowheads on the axes
	path([[378, base - 6], [388, base], [378, base + 6]]);
	for (const [x, h] of bars) path([[x, base], [x, base - h], [x + 44, base - h], [x + 44, base]]);
	// the data: noisy, but trending up
	[[60, 270], [104, 250], [128, 214], [176, 196], [196, 160], [244, 150], [262, 112], [318, 96], [338, 64]].forEach(([x, y], i) => poolball(x, y, i + 1));
	ball(58, 356);
	cup(354, 112);
}

// ---------------------------------------------------------------- 6 Scrabble
// A Scrabble board, its premium squares where they really are: water for the
// letter premiums (big for triple), sand for the word premiums (big for
// triple), a bumper for the star; QUACKLE and WAYBILLS crossing in tiles.
hole(3);
{
	const cell = 380 / 15, X = (c) => 10 + (c + 0.5) * cell, Y = (r) => 10 + (r + 0.5) * cell;
	const sym = (list) => { const s = new Set(); for (const [r, c] of list) for (const [a, b] of [[r, c], [c, r], [14 - r, c], [r, 14 - c], [14 - r, 14 - c], [c, 14 - r], [14 - c, r], [14 - c, 14 - r]]) s.add(a + ',' + b); return [...s].map((p) => p.split(',').map(Number)); };
	const TW = sym([[0, 0], [0, 7]]);
	const DW = sym([[1, 1], [2, 2], [3, 3], [4, 4]]);
	const TL = sym([[1, 5], [5, 5]]);
	const DL = sym([[0, 3], [2, 6], [3, 7], [6, 6]]);
	// the tiles: QUACKLE across the middle row, WAYBILLS down through its A
	const tiles = new Map();
	[...'QUACKLE'].forEach((ch, i) => tiles.set(`7,${4 + i}`, ch));
	[...'WAYBILLS'].forEach((ch, i) => tiles.set(`${6 + i},6`, ch));
	const free = ([r, c]) => !tiles.has(`${r},${c}`);
	for (const [r, c] of TW.filter(free)) sand(X(c), Y(r), 22, 22);
	for (const [r, c] of DW.filter(free)) sand(X(c), Y(r), 14, 14);
	for (const [r, c] of TL.filter(free)) puddle(X(c), Y(r), 20, 20);
	for (const [r, c] of DL.filter(free)) puddle(X(c), Y(r), 12, 12);
	if (free([7, 7])) bumper(X(7), Y(7));
	for (const [rc, ch] of tiles) { const [r, c] = rc.split(',').map(Number); tile(X(c), Y(r), cell - 3, ch); }
	ball(X(3), Y(13));
	cup(X(9), Y(2));
}

// ---------------------------------------------------------------- 7 Badminton
// A badminton court: through the net (a windmill) into the far court, where
// a shuttlecock lies. A racket waits on each side of the net.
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
	// a shuttlecock in the far court: a cork, and its feathers
	poolball(160, 96);
	path([[156, 92], [140, 74]]); path([[160, 91], [152, 70]]); path([[164, 92], [166, 70]]); path([[140, 74], [166, 70]]);
	ball(166, 352);
	cup(232, 100);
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
