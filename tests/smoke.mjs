import { newGame, runShot, shoot, loadCourse } from './sim.mjs';
import { KolfGame } from '../src/kolf/game.js';
const courses = ['tutorial.kolf', 'Easy.kolf', 'Medium.kolf', 'Hard.kolf', 'Classic.kolf', 'ReallyEasy', 'Practice', 'Impossible', 'USApro', 'intro', 'pool.kolf'];
for (const c of courses) {
	const info = KolfGame.courseInfo(loadCourse(c));
	const t0 = Date.now();
	const g = await newGame(c, 2);
	let holes = 0;
	for (let h = 1; h <= info.holes; h++) {
		await g.switchHole(h);
		holes++;
		const b = g.curBall();
		const n = g.items.length;
		shoot(g, Math.random() * Math.PI * 2, 20 + Math.random() * 40);
		const ok = await runShot(g, 30000);
		if (!ok) console.log(`  ${c} hole ${h}: shot did not finish; ball at ${b.x().toFixed(1)},${b.y().toFixed(1)} state ${b.curState()} inPlay ${g.inPlay}`);
	}
	console.log(`${c}: "${info.name}" by ${info.author}, ${info.holes} holes, par ${info.par} — ${holes} holes simulated in ${Date.now() - t0}ms`);
}
