// Turn order: everyone tees off first, then farthest from the hole goes next.
import { newGame, runShot, shoot } from './sim.mjs';
import { centerIn } from '../src/kolf/items.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const g = await newGame('Easy.kolf', 3, 1, {});
g.golfRules = true;
g.setSound(false);
const cup = g.items.find((i) => i.typeName() === 'cup');
const d = (i) => Math.hypot(cup.x() - g.players[i].ball().x(), cup.y() - g.players[i].ball().y());
const order = [];
for (let s = 0; s < 9 && !g.allPlayersDone(); s++) {
	const before = g.curPlayerIdx;
	const teed = g.players.map((p) => !p.ball().beginningOfHole());
	order.push(before + 1);
	shoot(g, (s * 47 % 360) * Math.PI / 180, 10 + (s * 13) % 30);
	await runShot(g, 30000);
	if (g.allPlayersDone() || g.currentHole() !== 1) break;
	const cur = g.curPlayerIdx;
	const live = g.players.map((p, i) => i).filter((i) => g.players[i].ball().curState() !== 2);
	const waiting = live.filter((i) => g.players[i].ball().beginningOfHole());
	if (waiting.length) ok(waiting.includes(cur), `shot ${s + 1}: someone still to tee off goes next (player ${cur + 1})`);
	else ok(live.every((i) => d(i) <= d(cur) + 1e-9), `shot ${s + 1}: farthest goes next (player ${cur + 1}, ${d(cur).toFixed(1)} px; others ${live.filter((i) => i !== cur).map((i) => d(i).toFixed(1)).join(', ')})`);
}
console.log('turn order:', order.join(' '));
const g2 = await newGame('Easy.kolf', 2, 1, {});
shoot(g2, 1, 20); await runShot(g2, 30000);
shoot(g2, 1, 20); await runShot(g2, 30000);
ok(g2.curPlayerIdx === 0, 'without golfRules the engine is still round robin, as in Kolf');

// A ball knocked into a hazard by someone else's shot goes back, no penalty;
// only the shooter is asked about their own ball.
for (const rules of [true, false]) {
	const asked = [];
	const host = { comboBoxDialog: async (text, caption, items, def) => { asked.push(caption); return def; } };
	const g3 = await newGame('Easy.kolf', 2, 1, host);
	g3.golfRules = rules;
	g3.setSound(false);
	const pud = g3.items.find((i) => i.typeName() === 'puddle');
	const [p1, p2] = g3.players;
	// Bob's ball rests just right of the puddle; Alice's sits behind it and hits it left
	// find the puddle's right edge along its middle, and rest Bob's ball just outside it
	const by = pud.y() + pud.height() / 2;
	let bx = pud.x() + pud.width() / 2;
	const probe = p2.ball();
	probe.setVisible(true); probe.setDoDetect(false);
	const puddles = g3.items.filter((i) => i.typeName() === 'puddle');
	do { bx += 1; probe.move(bx, by); } while (puddles.some((q) => centerIn(probe, q)) && bx < 400);
	bx += 6;
	// (Kolf's ball-ball test needs the balls to differ in both x and y)
	for (const [p, x, y] of [[p2, bx, by], [p1, bx + 30, by + 0.5]]) {
		const b = p.ball();
		b.setBeginningOfHole(false);
		b.setVisible(true);
		b.setDoDetect(false); b.move(x, y); b.setDoDetect(true);
		p.setScoreForHole(1, 1);
	}
	g3.curPlayerIdx = 0;
	let replaced = 0;
	g3.on('ballReplaced', () => replaced++);
	shoot(g3, 0, 55);
	await runShot(g3, 30000);
	if (rules) {
		ok(replaced === 1 && p2.ball().x() === bx && p2.ball().y() === by && p2.ball().isVisible(), `golf rules: Bob's ball is put back where it was (${p2.ball().x().toFixed(1)}, ${p2.ball().y().toFixed(1)})`);
		ok(p2.score(1) === 1, `golf rules: no penalty for Bob (score ${p2.score(1)})`);
		ok(asked.every((c) => c.startsWith(p1.name())), 'golf rules: only the shooter is asked about a hazard ' + JSON.stringify(asked));
	} else {
		ok(asked.some((c) => c.startsWith(p2.name())), 'original rules: Kolf asks about Bob’s ball too, as it always did ' + JSON.stringify(asked));
	}
}
// The last ball into the cup lies on top, whatever the scores (Kolf stacked by score).
{
	const g4 = await newGame('Easy.kolf', 3, 1, {});
	g4.golfRules = true;
	g4.setSound(false);
	const cup4 = g4.items.find((i) => i.typeName() === 'cup');
	const sinkIt = async (idx, strokes) => {
		const p = g4.players[idx], b = p.ball();
		b.setBeginningOfHole(false); b.setVisible(true);
		b.setDoDetect(false); b.move(cup4.x() + 0.4, cup4.y() + 16); b.setDoDetect(true);
		p.setScoreForHole(strokes, 1);
		g4.curPlayerIdx = idx;
		shoot(g4, Math.atan2(cup4.y() - b.y(), -(cup4.x() - b.x())), 6);
		await runShot(g4, 30000);
		return b.curState() === 2;
	};
	const [a4, b4] = g4.players.map((p) => p.ball());
	const in1 = await sinkIt(0, 3); // Alice takes 4 in all
	const in2 = await sinkIt(1, 1); // Bob takes 2, and drops in second
	const order = g4.drawList().filter((i) => i === a4 || i === b4);
	ok(in1 && in2 && b4.z() > a4.z() && order[order.length - 1] === b4, `second ball into the cup is on top (in: ${in1}, ${in2}; z ${a4.z().toFixed(3)} then ${b4.z().toFixed(3)})`);
}
process.exit(fails ? 1 : 0);
