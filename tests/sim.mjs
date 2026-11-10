// Headless simulation helpers
import fs from 'node:fs';
import { KolfGame, Player } from '../src/kolf/game.js';
import { parseColor } from '../src/engine/qcolor.js';
import { BallState } from '../src/kolf/ball.js';

export function loadCourse(name) {
	return fs.readFileSync(new URL('../assets/courses/' + name, import.meta.url), 'utf8');
}

export function makePlayers(n = 1) {
	const ps = [];
	const colors = ['yellow', 'blue', 'red', 'lightGray'];
	for (let i = 0; i < n; i++) {
		const p = new Player();
		p.ball().setColor(parseColor(colors[i]));
		p.setName('Player ' + (i + 1));
		p.setId(i + 1);
		ps.push(p);
	}
	return ps;
}

export async function newGame(course, n = 1, hole = 1, host = {}) {
	const g = new KolfGame(makePlayers(n), loadCourse(course), { filename: course, host });
	g.on('maxStrokesReached', () => {});
	await g.startFirstHole(hole);
	return g;
}

// run until the current shot is resolved (or maxMs passes)
export async function runShot(g, maxMs = 60000) {
	const start = g.clock.now;
	let wasInPlay = false;
	while (g.clock.now - start < maxMs) {
		g.clock.advanceTo(g.clock.now + 11);
		await Promise.resolve();
		if (g.inPlay) wasInPlay = true;
		if (wasInPlay && !g.inPlay && !g.putting && !g.stroking) {
			// let pending singleShots fire
			g.clock.advanceTo(g.clock.now + 700);
			for (let i = 0; i < 5; i++) await Promise.resolve();
			return true;
		}
	}
	return false;
}

export function shoot(g, angleRad, strength) {
	// replicate KolfGame::shotStart with a given putter angle/strength (strength pre-/8 scale like the game)
	g.putter.setAngleRad(angleRad);
	g.strength = strength;
	g.shotStart();
}

export { BallState };
