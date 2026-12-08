// Sound events carry the impact speed and position (for sound.js to shape).
// Random shots on every bundled course; checks each kind of impact turns up
// with sensible speeds.
import { newGame, runShot, shoot } from './sim.mjs';
import fs from 'node:fs';

const seen = {};
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const courses = fs.readdirSync(new URL('../assets/courses/', import.meta.url)).filter((f) => f !== 'intro' && f !== 'tutorial.kolf');
for (const course of courses) {
	const g0 = await newGame(course, 2, 1, {});
	const holes = g0.highestHole;
	g0.destroy();
	for (let hole = 1; hole <= holes; hole++) {
		const host = { playSound: (f, vol, opts) => (seen[f] ||= []).push({ vol, ...opts, course, hole }) };
		const g = await newGame(course, 2, hole, host);
		g.setSound(true);
		for (let s = 0; s < 4; s++) {
			const strength = 8 + rand() * 47;
			shoot(g, rand() * 2 * Math.PI, strength);
			const hit = seen.hit[seen.hit.length - 1];
			if (Math.abs(hit.speed - strength / 8) > 1e-9) ok(false, `hit speed ${hit.speed} vs ${strength / 8}`);
			if (!(await runShot(g, 30000))) break;
			if (g.roundOver) break;
		}
		g.destroy();
	}
}
const summary = Object.fromEntries(Object.entries(seen).map(([k, v]) => {
	const sp = v.map((e) => e.speed).filter((x) => typeof x === 'number');
	return [k, { n: v.length, speed: sp.length ? [Math.min(...sp).toFixed(2), Math.max(...sp).toFixed(2)] : null }];
}));
console.log(JSON.stringify(summary, null, 1));
for (const k of ['hit', 'wall', 'puddle', 'holed', 'clack', 'bumper', 'lip'])
	ok(seen[k] && seen[k].length > 0, `${k} heard (${seen[k] ? seen[k].length : 0})`);
for (const [k, v] of Object.entries(seen))
	ok(v.every((e) => typeof e.x === 'number' && isFinite(e.x)), `${k} always has a position`);
for (const k of ['hit', 'wall', 'puddle', 'clack', 'bumper', 'lip'])
	ok(seen[k].every((e) => typeof e.speed === 'number' && e.speed >= 0 && e.speed < 20), `${k} always has a sane speed`);
// katz-brown.com's first hole: balls still in its black holes when it ends (its
// cascade) make no sound on the second hole (Kolf's timers for them used to go off there)
{
	const { KolfGame } = await import('../src/kolf/game.js');
	const { makePlayers } = await import('./sim.mjs');
	const text = fs.readFileSync(new URL('../personal/katz-brown.kolf', import.meta.url), 'utf8');
	const heard = [];
	const g = new KolfGame(makePlayers(1), text, { filename: 'kb', host: { playSound: (f) => heard.push({ f, hole: g.currentHole() }) } });
	g.on('maxStrokesReached', () => {});
	await g.startFirstHole(1);
	g.newPhysics = true;
	g.setSound(true);
	// (the ball rolls down to the Dipper's third star; then a hole in one, under the J)
	for (let t = 0; t < 3000; t += 11) g.clock.advanceTo(g.clock.now + 11);
	shoot(g, 140 * Math.PI / 180, 32);
	let changed = null;
	for (let t = 0; t < 20000 && (changed === null || g.clock.now - changed < 3000); t += 11) {
		g.clock.advanceTo(g.clock.now + 11);
		if (t % 110 < 11) for (let i = 0; i < 3; i++) await Promise.resolve();
		if (changed === null && g.currentHole() === 2) changed = g.clock.now;
	}
	const later = heard.filter((e) => e.hole === 2).map((e) => e.f);
	ok(changed !== null && later.length === 0, `the first hole's black holes are quiet on the second (${changed === null ? 'never got there' : later.length ? later.join(', ') : 'nothing heard'})`);
	g.destroy?.();
}
process.exit(fails ? 1 : 0);
