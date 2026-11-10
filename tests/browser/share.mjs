import { launch } from './launch.mjs';
const S = process.argv[2];
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
const logs = [];
const watch = (p, tag) => {
	p.on('pageerror', (e) => logs.push(`[${tag} pageerror] ${e.message}\n${e.stack}`));
	p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) logs.push(`[${tag}] ${m.text()}`); });
};
const A = await ctx.newPage(); watch(A, 'A');
await A.goto('http://localhost:8642/?mockdb&uid=u_alice');
await A.waitForTimeout(600);
// new course
await A.click('text=New Game...');
await A.click('.treelist .nav .li:nth-child(2)');
await A.click('.klist .li:has-text("Create New")');
await A.click('.kdialog button.default');
await A.waitForTimeout(400);
await A.click('.editor .klist .li:has-text("Slope")');
await A.keyboard.press('Control+s');
await A.waitForTimeout(300);
await A.fill('.kdialog input.kedit', "Alice's Loop");
await A.click('.kdialog button.default');
await A.waitForTimeout(400);
console.log('A after save', await A.evaluate(() => ({ title: document.title, ref: window.kolf.courseRef, holes: window.kolf.game.highestHole, items: window.kolf.game.items.map((i) => i.typeName()) })));
// share
await A.evaluate(() => window.kolf.shareAction.trigger());
await A.waitForTimeout(600);
await A.screenshot({ path: S + '/sh1.png' });
await A.click('.kdialog button.default');
await A.waitForTimeout(500);
await A.screenshot({ path: S + '/sh2.png' });
await A.click('.kdialog button.default');
console.log('mockdb keys', await A.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('kolf.mockdb')))));

// Bob
const B = await ctx.newPage(); watch(B, 'B');
await B.goto('http://localhost:8642/?mockdb&uid=u_bob');
await B.waitForTimeout(600);
await B.click('text=New Game...');
await B.click('.treelist .nav .li:nth-child(2)');
await B.waitForTimeout(500);
await B.click('.klist .li:has-text("Alice") >> nth=1');
await B.waitForTimeout(600);
await B.screenshot({ path: S + '/sh3.png' });
await B.click('.treelist .nav .li:has-text("Options")');
await B.check('.treelist input[type=checkbox]');
await B.click('.kdialog button.default');
await B.waitForTimeout(800);
console.log('B game', await B.evaluate(() => ({ title: document.title, ref: window.kolf.courseRef, strict: window.kolf.competition, players: window.kolf.players.map((p) => p.name()) })));
// sink both players' balls by placing them next to the cup and tapping
for (let k = 0; k < 2; k++) {
	await B.evaluate(() => {
		const g = window.kolf.game; const cup = g.items.find((i) => i.typeName() === 'cup');
		const b = g.curBall(); b.move(cup.x() - 12, cup.y()); g.putter.setOrigin(b.x(), b.y());
		g.putter.setAngleRad(Math.PI); g.strength = 12; g.shotStart();
	});
	await B.waitForTimeout(2500);
	// dismiss any info dialogs
	while (await B.locator('.kdialog button.default').count()) {
		await B.screenshot({ path: S + `/sh4_${k}.png` });
		const t = await B.locator('.kdialog >> nth=-1').innerText();
		console.log('dialog:', t.replace(/\s+/g, ' ').slice(0, 160));
		await B.click('.kdialog >> nth=-1 >> button.default');
		await B.waitForTimeout(400);
	}
}
await B.waitForTimeout(1500);
console.log('scores in db', await B.evaluate(() => JSON.parse(localStorage.getItem('kolf.mockdb'))['scores/u_bob']));
console.log(logs.join('\n') || 'no errors');
await b.close();
