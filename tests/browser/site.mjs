// Against the real Worker (npm run site:dev): share a course, play it from
// another player's Kolf in strict mode, and see the score on the global board.
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:8787/';
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
const errs = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const open = async (who) => {
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(`[${who}] ${e.message}`));
	await p.goto(`${BASE}?as=${who}`);
	await p.waitForFunction(() => document.querySelector('.statusbar .online')?.textContent.includes('Online'), null, { timeout: 15000 });
	return p;
};
const dismiss = async (p) => { for (let i = 0; i < 6 && await p.locator('.kdialog').count(); i++) { await p.click('.kdialog >> nth=-1 >> button.default'); await p.waitForTimeout(300); } };
const courseName = `Alice's Loop ${Date.now().toString(36)}`;

const A = await open('alice');
ok(true, 'Kolf connects to its server (“Online”)');
await A.click('text=New Game...');
await A.click('.klist .li:has-text("Create New")');
await A.click('.kdialog button.default');
await A.waitForTimeout(400);
await A.click('.editor .klist .li:has-text("Slope")');
await A.keyboard.press('Control+s');
await A.waitForSelector('.kdialog input.kedit');
await A.fill('.kdialog input.kedit', courseName);
await A.click('.kdialog button.default');
await A.waitForTimeout(400);
await A.evaluate(() => window.kolf.shareAction.trigger());
await A.waitForSelector('.kdialog .sharebox');
await A.click('.kdialog button.default');
await A.waitForSelector('.kdialog:has-text("is shared")', { timeout: 10000 });
ok(true, 'Alice shares her course');
await dismiss(A);

const B = await open('bob');
await B.click('text=New Game...');
const li = B.locator(`.klist .li:has(.sub):has-text("${courseName}")`);
await li.waitFor({ timeout: 10000 });
ok(true, 'Bob sees it under Shared Online');
await li.click();
await B.check('.ng-strict input[type=checkbox]');
await B.click('.kdialog button.default');
await B.waitForFunction(() => window.kolf.game && window.kolf.game.items.some((i) => i.typeName() === 'cup'), null, { timeout: 10000 });
ok(await B.evaluate(() => window.kolf.competition && window.kolf.courseRef.startsWith('shared:')), 'Bob plays it, in strict mode');
// sink every player's ball
for (let k = 0; k < 8 && !(await B.evaluate(() => window.kolf.gameOverShown)); k++) {
	await B.evaluate(() => {
		const g = window.kolf.game; const cup = g.items.find((i) => i.typeName() === 'cup');
		const bl = g.curBall(); bl.move(cup.x() - 12, cup.y()); g.putter.setOrigin(bl.x(), bl.y());
		g.putter.setAngleRad(Math.PI); g.strength = 12; g.shotStart();
	});
	await B.waitForTimeout(2500);
	// close message boxes, but leave the high-score window
	for (let i = 0; i < 6; i++) {
		const top = B.locator('.kdialog >> nth=-1');
		if (!(await B.locator('.kdialog').count()) || /Everyone Online/.test(await top.innerText())) break;
		// Player 1 and Player 2 are asked for names before their scores are posted
		if (await B.locator('.scorenames').count()) await B.fill('.scorenames input >> nth=0', 'Bob');
		await B.click('.kdialog >> nth=-1 >> button.default');
		await B.waitForTimeout(400);
	}
	if (await B.locator('.kdialog:has-text("Everyone Online")').count()) break;
}
try { await B.waitForSelector('.kdialog:has-text("Everyone Online")', { timeout: 15000 }); } catch (e) {
	await B.screenshot({ path: S + '/site-fail.png' });
	console.log(await B.evaluate(() => JSON.stringify({ over: window.kolf.gameOverShown, game: !!window.kolf.game, scores: window.kolf.game && window.kolf.game.players.map((p) => p.scores()), dialogs: [...document.querySelectorAll('.kdialog')].map((d) => d.innerText.slice(0, 80)) })));
	throw e;
}
await B.click('.kdialog >> text=Everyone Online');
await B.waitForTimeout(2500);
const board = await B.locator('.kdialog >> nth=-1').innerText();
await B.screenshot({ path: S + '/site-scores.png' });
ok(/Bob/.test(board) && !/Player \d/.test(board) && !/can’t be reached|No scores/.test(board), 'Bob’s score is on the global board: ' + board.replace(/\s+/g, ' ').slice(0, 160));
ok(!errs.length, 'no page errors ' + errs.join('; '));
await b.close();
