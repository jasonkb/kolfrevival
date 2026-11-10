// Compare the JS port's ball trajectories against the original Kolf physics.
//
//   node tests/oracle-compare.mjs [count] [seed]
//
// Generates random shots on holes without bumpers/black holes (those use
// randomness / real-time timers), runs them through tools/oracle (original
// C++ in Docker) and through the JS engine with the identical deterministic
// stepping, and reports where trajectories diverge.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { KolfGame, Player } from '../src/kolf/game.js';
import { KConfig } from '../src/engine/kconfig.js';
import { parseColor } from '../src/engine/qcolor.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const COURSES = ['Easy.kolf', 'Medium.kolf', 'Hard.kolf', 'Classic.kolf', 'ReallyEasy', 'Practice', 'Impossible', 'USApro', 'tutorial.kolf'];
const count = Number(process.argv[2] || 40);
let seed = Number(process.argv[3] || 1);
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

function holesOf(text) {
	const cfg = new KConfig(text);
	const holes = new Map();
	for (const g of cfg.groupList()) {
		const m = /^(\d+)-([a-z]+)@/.exec(g);
		if (!m) continue;
		const h = Number(m[1]);
		if (!h) continue;
		if (!holes.has(h)) holes.set(h, new Set());
		holes.get(h).add(m[2]);
	}
	return holes;
}

const cases = [];
for (const c of COURSES) {
	const text = fs.readFileSync(path.join(root, 'assets/courses', c), 'utf8');
	for (const [h, kinds] of holesOf(text)) {
		if (kinds.has('bumper') || kinds.has('blackhole')) continue;
		cases.push({ course: c, hole: h, kinds: [...kinds] });
	}
}
const picked = [];
for (let i = 0; i < count; i++) {
	const base = cases[Math.floor(rnd() * cases.length)];
	const shots = [];
	const n = 1 + Math.floor(rnd() * 2);
	for (let s = 0; s < n; s++) shots.push({ pre: Math.floor(rnd() * 60), angle: rnd() * Math.PI * 2, strength: 4 + rnd() * 90, ticks: 1500 });
	picked.push({ ...base, players: 1 + Math.floor(rnd() * 2), shots });
}

if (process.env.CASE) {
	const only = picked[Number(process.env.CASE)];
	picked.length = 0;
	picked.push(only);
	console.log(JSON.stringify(only));
}
if (process.env.ONLYJS) {
	globalThis.__onlyJS = true;
}
// ---- run the oracle (one process, many cases) ----
const input = picked.map((p) => `/courses/${p.course} ${p.hole} ${p.players} ${p.shots.map((s) => `${s.pre}:${s.angle}:${s.strength}:${s.ticks}`).join(' ')}`).join('\n') + '\n';
const out = globalThis.__onlyJS ? '' : execFileSync('docker', ['run', '--rm', '-i', '-v', `${root}/assets/courses:/courses:ro`, 'kolf-oracle',
	'bash', '-c', 'export HOME=/tmp; timeout 900 xvfb-run -a oracle 2>/dev/null'], { input, maxBuffer: 1 << 28 }).toString();
const oracle = [];
let cur = null;
for (const line of out.split('\n')) {
	if (line.startsWith('#case')) { cur = []; oracle.push(cur); continue; }
	if (cur && line.startsWith('t ')) cur.push(line.split(' ').slice(1).map(Number));
}

// ---- run JS ----
async function runJS(p) {
	const text = fs.readFileSync(path.join(root, 'assets/courses', p.course), 'utf8');
	const players = [];
	for (let i = 1; i <= p.players; i++) {
		const pl = new Player();
		pl.ball().setColor(parseColor('yellow'));
		pl.setName('P' + i);
		pl.setId(i);
		pl.setScores(Array(p.hole - 1).fill(0));
		players.push(pl);
	}
	const g = new KolfGame(players, text, { filename: p.course, host: {} });
	g.setSound(false);
	g.setUseMouse(false);
	const stop = () => { g.timer.stop(); g.fastTimer.stop(); g.putterTimer.stop(); g.autoSaveTimer.stop(); };
	const flush = async () => { for (let k = 0; k < 4; k++) { g.clock.advanceTo(g.clock.now); await Promise.resolve(); } };
	await g.startFirstHole(p.hole);
	stop(); await flush(); stop();
	const rows = [];
	let tick = 0;
	for (const s of p.shots) {
		for (let i = 0; i < s.pre; i++) { g.fastTimeout(); tick++; }
		g.putter.setAngleRad(s.angle);
		g.strength = s.strength;
		g.shotStart();
		for (let i = 0; i < s.ticks; i++) {
			g.fastTimeout();
			tick++;
			if (tick % 27 === 0) g.timeout();
			stop(); await flush(); stop();
			const row = [tick];
			for (const pl of players) { const b = pl.ball(); row.push(b.x(), b.y(), b.curState(), b.isVisible() ? 1 : 0); }
			rows.push(row);
			if (!g.inPlay && i > 2) break;
		}
	}
	g.destroy();
	return rows;
}

let exact = 0, close = 0, diverged = 0;
const report = [];
for (let i = 0; i < picked.length; i++) {
	const p = picked[i];
	const js = await runJS(p);
	const or = oracle[i] || [];
	let firstDiff = -1, maxErr = 0;
	const n = Math.max(js.length, or.length);
	for (let k = 0; k < n; k++) {
		const a = js[k], b = or[k];
		if (!a || !b) { if (firstDiff < 0) firstDiff = k; break; }
		let err = 0;
		for (let c = 1; c < a.length; c++) {
			const d = Math.abs(a[c] - b[c]);
			if ((c - 1) % 4 < 2) err = Math.max(err, d);
			else if (d) err = Math.max(err, 1000);
		}
		if (err > 1e-6 && firstDiff < 0) firstDiff = k;
		maxErr = Math.max(maxErr, err);
	}
	const endA = js[js.length - 1], endB = or[or.length - 1];
	const endErr = endA && endB ? Math.hypot(endA[1] - endB[1], endA[2] - endB[2]) : Infinity;
	if (firstDiff < 0) exact++;
	else if (endErr < 2) close++;
	else diverged++;
	report.push(`${firstDiff < 0 ? 'EXACT ' : endErr < 2 ? 'close ' : 'DIFF  '} ${p.course} #${p.hole} pl${p.players} [${p.kinds.join(',')}] ticks js=${js.length} or=${or.length} firstDiff@${firstDiff} end ${endA ? endA.slice(1, 3).map((v) => v.toFixed(2)) : '-'} vs ${endB ? endB.slice(1, 3).map((v) => v.toFixed(2)) : '-'}`);
	if (firstDiff >= 0 && process.env.VERBOSE) {
		for (let k = Math.max(0, firstDiff - 2); k < Math.min(n, firstDiff + 3); k++) report.push(`   js ${js[k] ? js[k].slice(0, 5).join(' ') : '-'}\n   or ${or[k] ? or[k].slice(0, 5).join(' ') : '-'}`);
	}
}
console.log(report.join('\n'));
console.log(`\n${exact} exact, ${close} close (end < 2px), ${diverged} diverged, of ${picked.length}`);
