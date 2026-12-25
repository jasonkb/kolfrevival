// A round makes the high score lists if nobody did what strict mode doesn't allow,
// strict or not; and nobody goes on the global one as "Guest" or "Player 1".
//   npx wrangler dev --var PERSONAL_PREVIEW:1 --persist-to $(mktemp -d)     then   node tests/browser/highscores.mjs [shotsdir]
// (a fresh store each time: the lists only keep the 20 best)
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:8787/';
const b = await launch();
const errs = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const run = Date.now().toString(36);

const visit = async (who, query = 'personal&') => {
	const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(`[${who}] ${e.message}`));
	await p.goto(`${BASE}?${query}as=${who}-${run}`);
	await p.waitForFunction(() => document.querySelector('.statusbar .online')?.textContent.includes('Online'), null, { timeout: 15000 });
	return p;
};
const playing = (p) => p.waitForFunction(() => window.kolf.game && window.kolf.game.items.some((i) => i.typeName() === 'cup') && !window.kolf.game.inPlay, null, { timeout: 20000 });
// play the round out, every ball holed with a tap-in, up to its end or some dialog
const finish = async (p, untilHole = 99) => {
	for (let k = 0; k < 400; k++) {
		const s = await p.evaluate((untilHole) => {
			const g = window.kolf.game;
			if (!g || window.kolf.gameOverShown || g.currentHole() >= untilHole) return 'done';
			if (g.inPlay || g.allPlayersDone()) return 'wait';
			const cup = g.items.find((i) => i.typeName() === 'cup');
			if (!cup) return 'wait';
			const bl = g.curBall();
			bl.move(cup.x() - 12, cup.y()); g.putter.setOrigin(bl.x(), bl.y());
			g.putter.setAngleRad(Math.PI); g.strength = 12; g.shotStart();
			return 'shot';
		}, untilHole);
		if (s === 'done') return;
		await p.waitForTimeout(s === 'shot' ? 200 : 100);
	}
	throw new Error('the round never ended: ' + await p.evaluate(() => JSON.stringify([window.kolf.game?.currentHole(), window.kolf.game?.players.map((x) => x.scores())])));
};
const state = (p) => p.evaluate(() => ({
	local: Object.values(JSON.parse(localStorage.getItem('kolf.highscores') || '{}')).flat().map((e) => `${e.name}:${e.score}`),
	players: (JSON.parse(localStorage.getItem('kolf.settings') || '{}').players || []).map((x) => x.name),
}));
const asks = (p, sel = '.kdialog.scorenames') => p.waitForSelector(sel, { timeout: 8000 }).then(() => true, () => false);
const tab = async (p, name) => {
	if (name) await p.click(`.kdialog .tab:has-text("${name}")`);
	await p.waitForFunction(() => document.querySelector('.tab.on') && document.querySelector('.kdialog .hiscores, .kdialog .tabs + div') && !/Loading/.test(document.querySelector('.kdialog').innerText));
	return p.locator('.kdialog .tab.on').innerText();
};
const board = async (p) => {
	await tab(p, 'Everyone Online');
	return (await p.locator('.kdialog >> nth=-1').innerText()).replace(/\s+/g, ' ');
};

// the ranks of the rows picked out as new
const news = (p) => p.evaluate(() => [...document.querySelectorAll('.hiscores tr.now')].map((r) => r.cells[0].textContent).join(' '));

await Promise.all([
	(async () => {
		// a tie goes below the scores it ties, and is still the one picked out; one that
		// doesn't make a list is said not to (these rounds only have their scores filled in)
		const p = await visit('ties');
		await p.evaluate(() => localStorage.setItem('kolf.settings', JSON.stringify({ players: [{ name: 'Tess', color: '#ff1493' }] })));
		await p.reload();
		const round = async (each, look) => {
			await playing(p);
			await p.waitForFunction(() => document.querySelector('.statusbar .online').textContent.includes('Online'));
			await p.evaluate((each) => { const k = window.kolf; for (let i = 1; i <= 7; i++) k.scoreboard.setScore(1, i, each); k.gameOver(); }, each);
			await p.waitForSelector('.kdialog:has-text("Everyone Online")');
			await tab(p, 'This Computer');
			const r = look ? await look() : null;
			await p.keyboard.press('Escape');
			await p.waitForFunction(() => !window.kolf.game);
			await p.evaluate(() => window.kolf.startPersonal());
			return r;
		};
		await round(1);
		await round(3);
		ok(await round(1, () => news(p)) === '#2', 'a tie for first is new at #2, and only it');
		const shot = await round(1, async () => { await p.screenshot({ path: S + '/score-new.png' }); return news(p); });
		ok(shot === '#3', 'a third tie at #3: ' + shot);
		await round(1); await round(1);
		const [there, last, online] = await round(2, async () => {
			const there = await news(p);
			await p.click('.kdialog .tab:has-text("Everyone Online")'); // at once, while the score is still on its way
			await p.waitForSelector('.kdialog .missed');
			await p.screenshot({ path: S + '/score-missed.png' });
			return [there, await p.locator('.kdialog .missed').innerText(), await news(p)];
		});
		ok(there === '#6' && !online && /^This round’s 14 isn’t listed.*It’s #6 on This Computer\.$/.test(last), `6th here, but past this player’s five best online: ${last}`);
	})(),
	(async () => {
		const p = await visit('clean');
		await playing(p);
		ok(await p.evaluate(() => !window.kolf.competition && window.kolf.countsForHighScores()), 'a visitor’s first round isn’t strict, and counts');
		await finish(p);
		ok(await asks(p), 'at its end, Guest is asked for a name');
		await p.screenshot({ path: S + '/score-name.png' });
		await p.click('.scorenames button.default');
		ok(await p.locator('.scorenames .warn').innerText() === 'Type a name first.', 'no posting without one');
		const name = 'Ada ' + run;
		await p.fill('.scorenames input', name);
		await p.keyboard.press('Enter');
		await p.waitForSelector('.kdialog:has-text("Everyone Online")');
		await p.waitForTimeout(800);
		ok(await tab(p) === 'Everyone Online', 'the lists open on everyone’s, the score being on it');
		await tab(p, 'This Computer');
		ok(await news(p) === '#1', 'the round just played is picked out on this computer’s list');
		const list = await board(p);
		await p.screenshot({ path: S + '/score-board.png' });
		ok((await news(p)).split(' ').length === 1, 'and on the global one: ' + await news(p));
		ok(list.includes(name), 'the score is on the global list under it: ' + list.slice(0, 120));
		const st = await state(p);
		const total = await p.evaluate(() => window.kolf.scoreboard.total(1).total);
		ok(total >= 7 && list.includes(`${name}New 21 ${total}`), `its total is every hole’s strokes: ${total}`);
		ok(st.local.length === 1 && st.local[0] === `${name}:${total}` && st.players[0] === name, 'and on this computer’s, and remembered ' + JSON.stringify(st));
		await p.reload();
		await playing(p);
		ok(await p.evaluate(() => window.kolf.players[0].name()) === name, 'the next visit plays under that name');
		await finish(p);
		await p.waitForSelector('.kdialog:has-text("Everyone Online")', { timeout: 8000 });
		ok(!(await p.locator('.scorenames').count()), 'and isn’t asked again');
	})(),
	(async () => {
		const p = await visit('undo');
		await playing(p);
		await p.evaluate(() => window.kolf.undoShotAction.trigger());
		ok(await p.evaluate(() => window.kolf.countsForHighScores()), 'Undo with nothing to undo breaks nothing');
		await p.evaluate(() => { const g = window.kolf.game; g.strength = 8; g.shotStart(); });
		await p.waitForFunction(() => !window.kolf.game.inPlay && window.kolf.game.players[0].score(1) > 0, null, { timeout: 30000 });
		ok(await p.evaluate(() => window.kolf.countsForHighScores()), 'a putt breaks nothing');
		await p.evaluate(() => window.kolf.undoShotAction.trigger());
		ok(await p.evaluate(() => !window.kolf.countsForHighScores()), 'an undo does');
		await finish(p);
		await p.waitForFunction(() => !window.kolf.game, null, { timeout: 10000 });
		ok(!(await p.locator('.kdialog').count()) && !(await state(p)).local.length, 'that round ends with no name asked and no score kept');
	})(),
	(async () => {
		const p = await visit('decline');
		await playing(p);
		await finish(p);
		await asks(p);
		await p.keyboard.press('Escape');
		await p.waitForSelector('.kdialog:has-text("Everyone Online")');
		const st = await state(p);
		ok(await tab(p) === 'This Computer', 'with nobody from here on everyone’s list, the lists open on this computer’s');
		const list = await board(p);
		ok(st.local[0]?.startsWith('Guest:') && !st.players.length && !/Guest/.test(list), 'Don’t Post keeps it on this computer only ' + JSON.stringify(st));
	})(),
	(async () => {
		// the other things strict mode doesn't allow, and saved games
		const p = await visit('others');
		const fresh = async () => { await p.evaluate(async () => { if (window.kolf.game) await window.kolf.closeGame(); }); await p.evaluate(() => window.kolf.startPersonal()); await playing(p); };
		for (const [what, act] of [['Next Hole', 'nextAction'], ['Reset', 'resetHoleAction'], ['Edit', 'editingAction']]) {
			await fresh();
			const before = await p.evaluate(() => window.kolf.countsForHighScores());
			await p.evaluate((a) => window.kolf[a].trigger(), act);
			await p.waitForTimeout(300);
			ok(before && await p.evaluate(() => !window.kolf.countsForHighScores()), what + ' breaks it, and a new round starts afresh');
		}
		await fresh();
		await p.evaluate(() => window.kolf.prevAction.trigger());
		ok(await p.evaluate(() => window.kolf.countsForHighScores()), 'Previous Hole on the first hole, which does nothing, breaks nothing');
		const saveLoad = (breakIt, old) => p.evaluate(async ([breakIt, old]) => {
			const k = window.kolf;
			if (breakIt) await k.game.switchHole(2);
			k.loadedGameName = 'hs'; await k.saveGame();
			if (old) { const o = JSON.parse(localStorage.getItem('kolf.savedgames')); o.hs.text = o.hs.text.replace(/Strict So Far=.*\n/, ''); localStorage.setItem('kolf.savedgames', JSON.stringify(o)); }
			await k.closeGame();
			setTimeout(() => document.querySelector('.kdialog button.default').click(), 300);
			await k.loadGame();
			return k.countsForHighScores();
		}, [breakIt, old]);
		ok(await saveLoad(false, false) === true, 'a clean round, saved and loaded, still counts');
		ok(await saveLoad(false, true) === false, 'one saved before Kolf kept track doesn’t');
		await fresh();
		ok(await saveLoad(true, false) === false, 'a broken round, saved and loaded, still doesn’t');
		await p.evaluate(async () => { await window.kolf.closeGame(); await window.kolf.tutorial(); });
		ok(await p.evaluate(() => !window.kolf.countsForHighScores()), 'the tutorial never counts');
	})(),
	(async () => {
		// two players on one computer, on one of Kolf's courses, one naming themselves
		const p = await visit('two', '');
		await p.click('text=New Game...');
		await p.click('.klist .li:has-text("Easy Course")');
		await p.click('.kdialog button.default');
		await playing(p);
		await finish(p);
		await p.waitForSelector('.kdialog:has-text("tied"), .kdialog:has-text("won!")', { timeout: 8000 });
		await p.click('.kdialog button.default');
		ok(await asks(p) && await p.locator('.scorenames input').count() === 2, 'Player 1 and Player 2 are asked together');
		await p.screenshot({ path: S + '/score-names.png' });
		await p.locator('.scorenames input').nth(1).fill('Grace ' + run);
		await p.click('.scorenames button.default');
		await p.waitForSelector('.kdialog:has-text("Everyone Online")');
		await p.waitForTimeout(800);
		const list = await board(p);
		ok(list.includes('Grace ' + run) && !/Player 1 /.test(list), 'only the one who gave a name is on the global list: ' + list.slice(0, 120));
		const st = await state(p);
		ok(st.players.join() === 'Player 1,Grace ' + run && st.local.length === 2, 'names remembered for New Game ' + JSON.stringify(st));
	})(),
]);
for (const e of errs) console.log(e);
ok(!errs.length, 'no page errors');
await b.close();
