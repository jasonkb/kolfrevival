// katz-brown.com's course: Jason Katz-Brown's life, one hole per theme.
//   node personal/course.mjs      writes personal/katz-brown.kolf
//
// A Kolf course file is written out here from plain JavaScript so the layout
// can use a little geometry (Alaska's coast, the skating oval, words spelled in
// bumpers and sand). Signs say little: at most ten words a hole.
// Coordinates are Kolf's: the course is 400 x 400 inside a border at 10..390;
// balls, cups, puddles, sand, bumpers and black holes are placed by their
// centre; signs, slopes, bridges, windmills and floaters by their top left.
import fs from 'node:fs';

const holes = [];
let cur = null;
function hole(par, maxstrokes = 10) {
	cur = { par, maxstrokes, items: [], id: 1 };
	holes.push(cur);
	return cur;
}
const r1 = (v) => Math.round(v * 10) / 10;
function add(type, x, y, props = {}, withId = true) {
	cur.items.push({ type, x: Math.round(x), y: Math.round(y), id: withId ? cur.id++ : null, props });
}
const ball = (x, y) => add('ball', x, y, { dummykey: 'true' }, false);
const cup = (x, y) => add('cup', x, y, { dummykey: 'true' });
const wall = (x1, y1, x2, y2) => cur.items.push({ type: 'wall', x: 0, y: 0, id: cur.id++, props: { startPoint: `${Math.round(x1)},${Math.round(y1)}`, endPoint: `${Math.round(x2)},${Math.round(y2)}` } });
const path = (pts) => { for (let i = 1; i < pts.length; i++) wall(...pts[i - 1], ...pts[i]); };
const walls = (o = {}) => ({ topWallVisible: o.t ?? true, botWallVisible: o.b ?? true, leftWallVisible: o.l ?? true, rightWallVisible: o.r ?? true });
const sign = (x, y, w, h, html, o) => add('sign', x, y, { Comment: html, width: w, height: h, ...walls(o) });
const puddle = (cx, cy, w, h) => add('puddle', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: w, height: h });
const sand = (cx, cy, w, h) => add('sand', cx, cy, { changeEnabled: 'false', changeEvery: 50, width: w, height: h });
const slope = (x, y, w, h, gradient, grade, reversed = false) => add('slope', x, y, { grade, gradient, width: w, height: h, reversed: String(reversed), stuckOnGround: 'false' });
const bumper = (cx, cy) => add('bumper', cx, cy, { dummykey: 'true' });
const windmill = (x, y, w, h, speed, o) => add('windmill', x, y, { width: w, height: h, speed, bottom: 'true', ...walls(o) });
// a floater: its deck's top left travels between (sx, sy) and (ex, ey)
const floater = (sx, sy, ex, ey, w, h, speed, o) => add('floater', ex, ey, { startPoint: `${sx},${sy}`, endPoint: `${ex},${ey}`, width: w, height: h, speed, ...walls(o) });
// a Scrabble tile: the letter, its value in the corner
const VALUES = { A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10 };
const TILE = 32, STEP = 33;
const tile = (x, y, ch) => sign(x, y, TILE, TILE, `<b>${ch}</b><small><small>${VALUES[ch]}</small></small>`);
const word = (x, y, text, down = false, skip = -1) => [...text].forEach((ch, i) => { if (i !== skip) tile(x + (down ? 0 : i * STEP), y + (down ? i * STEP : 0), ch); });

const poolball = (cx, cy, n) => add('poolball', cx, cy, { number: n });
// a rack of pool balls, pointing up at (cx, top)
const rack = (cx, top, rows = 5) => { let n = 1; for (let r = 0; r < rows; r++) for (let k = 0; k <= r; k++) poolball(cx + (k - r / 2) * 7.4, top + r * 6.5, n++); };

// Words spelled in dots: bumpers, sand or water, on a 3 x 5 grid per letter.
const FONT = {
	A: ['010', '101', '111', '101', '101'], E: ['111', '100', '110', '100', '111'], H: ['101', '101', '111', '101', '101'],
	I: ['111', '010', '010', '010', '111'], K: ['101', '110', '100', '110', '101'], O: ['111', '101', '101', '101', '111'],
	T: ['111', '010', '010', '010', '010'], V: ['101', '101', '101', '101', '010'], '!': ['1', '1', '1', '0', '1'],
	0: ['111', '101', '101', '101', '111'], 5: ['111', '100', '111', '001', '111'], 7: ['111', '001', '010', '010', '010'],
};
// dot(x, y) puts one dot centred at (x, y); pitch is the distance between dots
function spell(text, x, y, pitch, dot, gap = pitch) {
	for (const ch of text) {
		const g = FONT[ch];
		g.forEach((row, j) => [...row].forEach((on, i) => { if (on === '1') dot(x + i * pitch, y + j * pitch); }));
		x += g[0].length * pitch + gap;
	}
}
const spellWidth = (text, pitch, gap = pitch) => [...text].reduce((w, ch) => w + FONT[ch][0].length * pitch + gap, -gap) - pitch;

// ---------------------------------------------------------------- 1 Welcome
// You tee off on a steep slope: the ball runs down by itself into a rack of
// pool balls, and everything cascades down through HI! in bumpers, which
// flash as they're hit, to the bottom, where the cup is.
hole(3);
sign(14, 14, 150, 64, '<b>Jason Katz-Brown</b>: Alaska, skating, code, politics, Scrabble, badminton.');
slope(170, 12, 60, 168, 'Vertical', 8, true);
ball(200, 24);
rack(200, 186);
// the cascade: downhill all the way through the letters
slope(12, 12, 376, 330, 'Vertical', 3, true);
spell('HI!', 200 - spellWidth('HI!', 22, 18) / 2, 232, 22, bumper, 18);
cup(340, 366);

// ---------------------------------------------------------------- 2 Alaska
// The walls are Alaska's coast. Tee off on the North Slope; the cup is
// Anchorage; Denali is in the way; the Aleutians trail off as bumpers.
hole(3);
{
	const coast = [
		[-156.8, 71.3], [-152.5, 70.9], [-148.5, 70.4], [-144.5, 70.1], [-141.0, 69.7],
		[-141.0, 60.3], [-137.6, 59.0], [-135.4, 59.6], [-133.6, 58.0], [-131.6, 56.6], [-130.0, 55.9], [-130.8, 54.7],
		[-133.4, 55.6], [-135.2, 57.2], [-136.6, 58.2], [-139.8, 59.6], [-143.5, 60.0], [-146.6, 60.9],
		[-148.5, 60.0], [-150.0, 59.3], [-151.8, 59.2], [-151.4, 60.4], [-150.0, 61.1], [-151.9, 61.4],
		[-153.6, 59.6], [-156.0, 57.8], [-159.0, 56.0], [-162.5, 54.9], [-160.0, 56.6], [-157.6, 58.6],
		[-161.8, 58.7], [-164.7, 60.4], [-165.4, 62.2], [-164.5, 63.1], [-161.2, 64.4], [-165.0, 64.5],
		[-168.0, 65.6], [-164.4, 66.5], [-161.9, 66.6], [-163.8, 67.6], [-166.5, 68.3], [-163.0, 69.6], [-159.8, 70.8],
	];
	// longitude/latitude -> the course: Alaska (and two of the Aleutians) fitted into 18..382
	const aleutians = [[-164.6, 54.5], [-166.7, 53.9]];
	const raw = (lon, lat) => [lon * Math.cos(63 * Math.PI / 180), -lat];
	const all = [...coast, ...aleutians].map(([lon, lat]) => raw(lon, lat));
	const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
	const y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
	const k = 364 / Math.max(x1 - x0, y1 - y0), ox = 18 + (364 - (x1 - x0) * k) / 2, oy = 18 + (364 - (y1 - y0) * k) / 2;
	const P = (lon, lat) => { const [x, y] = raw(lon, lat); return [ox + (x - x0) * k, oy + (y - y0) * k]; };
	const pts = coast.map(([lon, lat]) => P(lon, lat));
	path([...pts, pts[0]]);
	// the Aleutians
	for (const [lon, lat] of aleutians) bumper(...P(lon, lat));
	// Denali, and the Yukon and Kuskokwim country
	slope(...P(-152.4, 64.2), 46, 46, 'Elliptic', 6, true);
	sand(...P(-158.5, 62.3), 44, 26);
	// Anchorage, at the head of Cook Inlet
	cup(...P(-149.75, 61.35));
	ball(...P(-148.6, 69.9));
	sign(...P(-139.8, 70.9), 104, 40, '<b>Alaska</b>: home since 2022.');
}

// ---------------------------------------------------------------- 3 Skating
// Half a lap of a speed skating oval, with 750 (miles to Haines) in the infield.
hole(3);
sign(14, 12, 372, 40, 'Skated 750 miles to Haines; Arctic Winter Games coach.');
{
	const cy = 228, x0 = 142, x1 = 258, R = 124, r = 64, N = 16;
	const arc = (cx, rad, from, to) => Array.from({ length: N + 1 }, (_, i) => { const a = from + (to - from) * i / N; return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; });
	const oval = (rad) => [[x0, cy - rad], [x1, cy - rad], ...arc(x1, rad, -Math.PI / 2, Math.PI / 2).slice(1), [x0, cy + rad], ...arc(x0, rad, Math.PI / 2, 1.5 * Math.PI).slice(1)];
	const squash = (pts) => pts.map(([x, y]) => [x, cy + (y - cy) * 1.2]);
	path(squash(oval(R)));
	path(squash(oval(r)));
	spell('750', 200 - spellWidth('750', 10, 10) / 2, cy - 20, 10, (x, y) => sand(x, y, 11, 11), 10);
	ball(x0 + 8, cy + (R + r) / 2 * 1.2);
	cup(x0 + 8, cy - (R + r) / 2 * 1.2);
	// the start line
	sign(x0 - 12, cy + r * 1.2 + 3, 4, (R - r) * 1.2 - 6, '', { t: false, b: false, l: false, r: false });
}

// ---------------------------------------------------------------- 4 Righteous fights
// Uphill against the slopes, through VOTE in bumpers.
hole(3);
sign(14, 12, 372, 40, 'Righteous fights: campaigns, polls; now aide to Senator Bryce Edgmon.');
slope(12, 290, 376, 60, 'Vertical', 3, true);
slope(12, 60, 376, 70, 'Vertical', 3, true);
spell('VOTE', 200 - spellWidth('VOTE', 20, 22) / 2, 156, 20, bumper, 22);
ball(96, 370);
cup(306, 84);

// ---------------------------------------------------------------- 5 Engineering & analytics
// A bar chart in walls, going up and to the right, with the cup on top.
hole(3);
sign(14, 12, 372, 40, 'Engineering: Google Translate, Airbnb, Data for Progress polls.');
{
	const base = 372, bars = [[70, 70], [140, 124], [210, 178], [280, 232]];
	path([[40, 62], [40, base], [388, base]]);          // the axes
	for (const [x, h] of bars) path([[x, base], [x, base - h], [x + 44, base - h], [x + 44, base]]);
	// the trend: a floater sliding up and to the right
	floater(70, 280, 250, 110, 26, 14, 2);
	ball(58, 356);
	cup(350, 112);
}

// ---------------------------------------------------------------- 6 Scrabble
// A crossword in the way, on a board with water for premium squares.
hole(3);
sign(14, 12, 372, 40, 'Scrabble: world #1 in 2006. I co-wrote Quackle.');
word(57, 206, 'WAYBILLS');
word(90, 140, 'QUACKLE', true, 2);
for (const [x, y] of [[180, 160], [300, 160], [250, 300], [330, 330], [60, 110]]) puddle(x, y, 16, 16);
ball(40, 362);
cup(196, 172);

// ---------------------------------------------------------------- 7 Badminton
// A badminton court: through the net (a windmill) into the far court.
hole(3);
sign(14, 12, 372, 30, 'Badminton: my new obsession.');
{
	const L = 120, R = 280, top = 62, base = 378, net = 220;
	wall(L, top, L, 390);
	wall(R, top, R, 390);
	wall(L, top, R, top);
	const line = (x, y, w, h) => sign(x, y, w, h, '', { t: false, b: false, l: false, r: false });
	line(L + 12, top, 2, base - top);
	line(R - 14, top, 2, base - top);
	line(L, top + 14, R - L, 2);
	line(L, base - 14, R - L, 2);
	line(L, base, R - L, 2);
	line(L, net - 46, R - L, 2);
	line(L, net + 44, R - L, 2);
	line(199, top, 2, net - 46 - top);
	line(199, net + 44, 2, base - net - 44);
	windmill(L, net - 15, R - L, 30, 5, { t: false, b: false, l: true, r: true });
	// a shuttlecock, resting in the far court
	poolball(160, 110, 1);
	ball(166, 352);
	cup(232, 112);
}
// KOLF in walls, small, by the court
{
	const kx = 296, ky = 296, w = 14, hh = 32, g = 8;
	path([[kx, ky], [kx, ky + hh]]); path([[kx + w, ky], [kx + 1, ky + hh / 2], [kx + w, ky + hh]]);
	const o = kx + w + g; path([[o, ky], [o + w, ky], [o + w, ky + hh], [o, ky + hh], [o, ky]]);
	const l = o + w + g; path([[l, ky], [l, ky + hh], [l + w, ky + hh]]);
	const f = l + w + g; path([[f, ky], [f, ky + hh]]); path([[f, ky], [f + w, ky]]); path([[f, ky + hh / 2], [f + w - 3, ky + hh / 2]]);
}
sign(290, 342, 96, 42, 'I wrote Kolf in 2002.');

// ---------------------------------------------------------------- at most ten words a hole
holes.forEach((h, i) => {
	const signs = h.items.filter((it) => it.type === 'sign');
	const tiles = signs.filter((it) => /^<b>[A-Z]<\/b><small>/.test(it.props.Comment));
	const text = signs.filter((it) => !tiles.includes(it)).map((it) => it.props.Comment.replace(/<[^>]+>/g, ' ')).join(' ');
	const words = text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length + (tiles.length ? (i === 5 ? 2 : 1) : 0);
	if (words > 10) throw new Error(`hole ${i + 1} has ${words} words of sign text (at most 10): ${text}`);
	h.words = words;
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
console.log(`personal/katz-brown.kolf: ${holes.length} holes, par ${holes.reduce((s, h) => s + h.par, 0)}; words a hole: ${holes.map((h) => h.words).join(' ')}`);
