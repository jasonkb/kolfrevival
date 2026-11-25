// katz-brown.com's course: Jason Katz-Brown's life, one hole per theme.
//   node personal/course.mjs      writes personal/katz-brown.kolf
//
// A Kolf course file is written out here from plain JavaScript so the layout
// can use a little geometry (the skating oval, rows of Scrabble tiles).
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

// ---------------------------------------------------------------- 1 Welcome
// Three lanes, back and forth, past a stop for each theme in the order the
// holes take them: Alaska, skating, righteous fights, engineering, Scrabble.
hole(4);
sign(18, 14, 364, 62, '<h3>Hi! I’m Jason Katz-Brown.</h3>Welcome to my minigolf course. Each hole is a part of my life, most recent first. This one passes them all.');
// lanes: bottom (going right), middle (going left), top (going right)
wall(10, 300, 300, 300);
wall(92, 190, 390, 190);
ball(36, 350);
// Alaska: a lake, and a mountain to roll around
sign(44, 302, 64, 20, '<center>Alaska</center>');
puddle(150, 360, 64, 34);
slope(206, 316, 64, 64, 'Elliptic', 3, true);
// skating: a skater gliding back and forth across the lane
sign(314, 192, 70, 20, '<center>Skating</center>');
floater(300, 226, 300, 262, 26, 14, 2);
// righteous fights: pushback
sign(138, 278, 130, 20, '<center>Righteous fights</center>');
bumper(180, 230);
bumper(220, 248);
bumper(140, 248);
// engineering and analytics: the machine you go up through
windmill(10, 170, 82, 40, 4, { t: false, b: false, l: false, r: true });
sign(96, 192, 178, 20, '<center>Engineering &amp; analytics</center>');
// Scrabble: tiles in the way
sign(184, 156, 76, 20, '<center>Scrabble</center>');
word(150, 106, 'JASON');
cup(360, 132);

// ---------------------------------------------------------------- 2 Alaska
// Anchorage across the water. You start aboard the Alaska Railroad: it carries
// you over, and you putt off at the far shore. (Or skate around: a narrow
// strip of land runs up the right side.)
hole(3);
sign(16, 14, 368, 76, '<h3>2 · Alaska</h3>Anchorage has been home since 2022. You’re aboard the Alaska Railroad: ride it across the water, then putt into town.');
// the water, and the train across it (it starts at the south end, with you on board)
puddle(176, 208, 380, 92);
floater(40, 104, 40, 262, 60, 30, 2, { t: false, b: false });
sign(106, 268, 120, 20, '<center>Alaska Railroad</center>', { t: false, b: false, l: false, r: false });
ball(70, 277);
// the north shore: Anchorage, under the Chugach
sign(196, 136, 84, 20, '<center>Anchorage</center>', { t: false, b: false, l: false, r: false });
cup(176, 118);
slope(286, 94, 70, 62, 'Elliptic', 4, true);
// the south shore: school
sign(16, 300, 230, 84, 'Since 2023 I’ve also been a substitute teacher in the Anchorage School District: computer science, Life Skills, and Japanese immersion.');
sign(270, 262, 104, 20, '<center>Skate around</center>', { t: false, b: false, l: false, r: false });

// ---------------------------------------------------------------- 3 Skating
// Half a lap of a speed skating oval.
hole(3);
sign(14, 12, 372, 112, '<h3>3 · Skating</h3>I rollerblade long distances: from Anchorage to Haines, 750 miles (2023); to Seward; up the Dalton Highway to Prudhoe Bay; and to Homer (2025). I’ve also skated across Japan, California, Montana, Wyoming, and western China.');
{
	const cy = 258, x0 = 136, x1 = 264, R = 118, r = 66, N = 14;
	const arc = (cx, rad, from, to) => Array.from({ length: N + 1 }, (_, i) => { const a = from + (to - from) * i / N; return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; });
	// outer: top straight, right bend, bottom straight, left bend
	path([[x0, cy - R], [x1, cy - R], ...arc(x1, R, -Math.PI / 2, Math.PI / 2).slice(1), [x0, cy + R], ...arc(x0, R, Math.PI / 2, 1.5 * Math.PI).slice(1)]);
	path([[x0, cy - r], [x1, cy - r], ...arc(x1, r, -Math.PI / 2, Math.PI / 2).slice(1), [x0, cy + r], ...arc(x0, r, Math.PI / 2, 1.5 * Math.PI).slice(1)]);
	sign(x0 - 40, cy - r + 8, x1 - x0 + 80, 2 * r - 16, '<center><b>On the ice</b></center>Coach of Team Alaska’s speed skaters at the 2026 Arctic Winter Games (assistant coach in 2024). Board member, Alaska Speed Skating Club.', { t: false, b: false, l: false, r: false });
	ball(x0 + 6, cy + (R + r) / 2);
	cup(x0 + 6, cy - (R + r) / 2);
	// the start line
	sign(x0 - 14, cy + r + 2, 4, R - r - 4, '', { t: false, b: false, l: false, r: false });
}

// ---------------------------------------------------------------- 4 Righteous fights
// Uphill, from 2018 at the bottom to the Alaska Legislature at the top.
hole(4);
sign(14, 14, 372, 50, '<h3>4 · Righteous fights</h3>Campaigns, data, and now the Legislature.');
wall(150, 68, 150, 390);
wall(250, 68, 250, 390);
sign(256, 72, 130, 98, '<b>2026</b> Sydney Scout won North Anchorage’s seat on the Assembly. I managed her campaign.');
sign(14, 72, 130, 48, '<b>Now</b> I work in the Alaska Legislature.');
sign(14, 140, 130, 70, '<b>2024</b> Harris for President: analytics engineering.');
sign(256, 182, 130, 116, '<b>2020–</b> CTO of Data for Progress: built its polling. My polls of Alaska are cited by Alaska Public Media.');
sign(14, 222, 130, 70, '<b>2019–20</b> Warren for President: led Organizing Technology.');
sign(256, 310, 130, 74, '<b>2018</b> Data for the Iowa Democrats’ campaign.');
ball(200, 370);
slope(152, 292, 96, 44, 'Vertical', 3, true);
slope(152, 166, 96, 54, 'Vertical', 4, true);
bumper(176, 250);
bumper(224, 250);
bumper(200, 128);
cup(200, 90);

// ---------------------------------------------------------------- 5 Engineering & analytics
// Up through the machines: MIT and Google at the bottom, Airbnb at the top.
hole(4);
sign(14, 12, 372, 46, '<h3>5 · Engineering &amp; analytics</h3>From machine translation to a fast-growing startup.');
wall(10, 284, 306, 284);
wall(94, 172, 390, 172);
windmill(306, 264, 84, 40, 5, { t: false, b: false, l: true, r: false });
windmill(10, 152, 84, 40, 5, { t: false, b: false, l: false, r: true });
ball(30, 344);
sign(56, 286, 246, 64, '<b>MIT</b>, B.S. and M.S. in computer science (2004–08). Google internships: its first Japanese translation system.');
sign(96, 174, 290, 64, '<b>Google Japan</b>, Tokyo (2008–11): founding member of the translation quality team; Google’s first Thai translation.');
sign(14, 62, 290, 64, '<b>Airbnb</b>, San Francisco (2011–18): the 16th engineer. Led internationalization (airbnb.jp in a week) and engagement email.');
cup(354, 140);

// ---------------------------------------------------------------- 6 Scrabble
// A crossword in the way.
hole(3);
sign(14, 12, 214, 112, '<h3>6 · Scrabble</h3>In 2006 I was the world’s #1-ranked Scrabble player. I played for the USA at the World Championships in 2005, 2007 and 2009.');
sign(236, 12, 150, 112, 'With John O’Laughlin I wrote <b>Quackle</b>, the open-source Scrabble AI; in 2006 it beat a former world champion.');
// WAYBILLS across, QUACKLE down through its A
word(57, 206, 'WAYBILLS');
word(90, 140, 'QUACKLE', true, 2);
sign(228, 300, 158, 66, '<b>WAYBILLS</b>: 107 points at the 2005 Nationals, where I came 6th.');
ball(40, 362);
cup(196, 172);

// ---------------------------------------------------------------- 7 Badminton
// A badminton court: through the net (a windmill) into the far court.
hole(3);
sign(14, 12, 372, 62, '<h3>7 · Badminton</h3>My newest obsession: these days, I mostly play badminton.');
{
	const L = 120, R = 280, top = 82, base = 378, net = 228;
	// the sidelines and the far baseline are walls; the near baseline is the border
	wall(L, top, L, 390);
	wall(R, top, R, 390);
	wall(L, top, R, top);
	// the court's white lines (signs with no walls: the ball rolls over them)
	const line = (x, y, w, h) => sign(x, y, w, h, '', { t: false, b: false, l: false, r: false });
	line(L + 12, top, 2, base - top);                 // singles sidelines
	line(R - 14, top, 2, base - top);
	line(L, top + 14, R - L, 2);                      // doubles long service lines
	line(L, base - 14, R - L, 2);
	line(L, base, R - L, 2);                          // near baseline
	line(L, net - 46, R - L, 2);                      // short service lines
	line(L, net + 44, R - L, 2);
	line(199, top, 2, net - 46 - top);                // centre lines
	line(199, net + 44, 2, base - net - 44);
	// the net: go through when the shuttle's not in the way
	windmill(L, net - 15, R - L, 30, 5, { t: false, b: false, l: true, r: true });
	ball(166, 352);
	cup(232, 130);
}
sign(14, 86, 100, 172, 'I also wrote <b>Kolf</b>, the game you’re playing, for KDE in 2002. Play the original courses at kolf.golf.');
sign(286, 86, 100, 112, '<center><b>Thanks for playing!</b></center>My résumé is linked in the toolbar.');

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
console.log(`personal/katz-brown.kolf: ${holes.length} holes, par ${holes.reduce((s, h) => s + h.par, 0)}`);
