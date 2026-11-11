import { launch } from './launch.mjs';
const S = process.argv[2];
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
const logs = [];
p.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await p.goto('http://localhost:8642/');
await p.waitForTimeout(700);
await p.screenshot({ path: S + '/m1.png' });
await p.tap('text=New Game...');
await p.waitForTimeout(300);
await p.screenshot({ path: S + '/m2.png' });
await p.tap('.kdialog button.default');
await p.waitForTimeout(600);
const box = await p.locator('canvas.kolf').boundingBox();
const info = await p.evaluate(() => { const g = window.kolf.game; const b = g.curBall(); return { bx: b.x(), by: b.y(), zoom: window.kolf.view.zoom }; });
console.log(box, info);
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
ok(await p.evaluate(() => !document.querySelector('.puttbar').hidden), 'a touch screen gets the Putt button');
const cdp = await ctx.newCDPSession(p);
const touchAt = async (x, y, ms = 120) => {
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
	await p.waitForTimeout(ms);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const state = () => p.evaluate(() => { const g = window.kolf.game; return { angle: g.putter.curAngle(), inPlay: g.inPlay, putting: g.putting, stroking: g.stroking, strokes: g.players.map((pl) => pl.score(g.currentHole())), cur: g.curPlayerIdx }; });
// 1. a long touch on the course only aims: no putt
const s0 = await state();
let x = box.x + (info.bx + 10 - 40) * info.zoom, y = box.y + (info.by + 10 - 20) * info.zoom;
await touchAt(x, y, 900);
await p.waitForTimeout(400);
const s1 = await state();
ok(!s1.putting && !s1.inPlay && JSON.stringify(s1.strokes) === JSON.stringify(s0.strokes) && Math.abs(s1.angle - s0.angle) > 0.01, `touching the course only aims (angle ${s0.angle.toFixed(2)} → ${s1.angle.toFixed(2)})`);
await p.screenshot({ path: S + '/m3.png' });
// 2. the nudge buttons turn the putter a little
await p.tap('.puttbar .nudge >> nth=0');
const s2 = await state();
const d = Math.abs(s2.angle - s1.angle);
ok(d > 0.005 && d < 0.02, `a tap on a nudge button turns the aim half a degree (${(d * 180 / Math.PI).toFixed(2)}°)`);
// 3. hold Putt, let go: a putt
const pb = await p.locator('.puttbar .puttbtn').boundingBox();
const px = pb.x + pb.width / 2, py = pb.y + pb.height / 2;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
await p.waitForTimeout(500);
const held = await state();
const label = await p.evaluate(() => document.querySelector('.puttbtn').textContent);
await p.screenshot({ path: S + '/m4.png' });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
ok(held.putting && /Let go/.test(label), `holding Putt pulls the putter back (“${label}”)`);
await p.waitForFunction(() => window.kolf.game.inPlay, null, { timeout: 3000 }).catch(() => {});
await p.waitForFunction(() => !window.kolf.game.inPlay, null, { timeout: 20000 });
const s3 = await state();
ok(s3.strokes[0] === s0.strokes[0] + 1, `letting go putts (strokes ${JSON.stringify(s0.strokes)} → ${JSON.stringify(s3.strokes)})`);
// 4. advanced putting: tap to start, tap for strength, tap for accuracy
await p.evaluate(() => { const a = window.kolf.useAdvancedPuttingAction; if (!a.checked) a.trigger ? a.trigger() : a.setChecked(true); });
await p.waitForTimeout(300);
const adv = await p.evaluate(() => window.kolf.game.m_useAdvancedPutting);
const before = (await state()).strokes;
const who = (await state()).cur;
const labels = [];
for (const wait of [450, 60, 10]) {
	await p.tap('.puttbar .puttbtn');
	await p.waitForTimeout(wait);
	labels.push(await p.evaluate(() => document.querySelector('.puttbtn .putt-label').textContent));
}
await p.waitForFunction(() => !window.kolf.game.inPlay && !window.kolf.game.putting && !window.kolf.game.stroking, null, { timeout: 20000 }).catch(async (e) => {
	console.log('labels', labels, JSON.stringify(await state()), await p.evaluate(() => JSON.stringify({ dis: document.querySelector('.puttbtn').disabled, ign: window.kolf.game.m_ignoreEvents, adv: window.kolf.game.m_useAdvancedPutting, fin: window.kolf.game.finishStroking, paused: window.kolf.game.isPaused(), dlg: !!document.querySelector('.kdialog') })));
	throw e;
});
const s4 = await state();
ok(adv && s4.strokes[who] === before[who] + 1, `advanced putting by three taps (${labels.join(' → ')}; strokes ${JSON.stringify(before)} → ${JSON.stringify(s4.strokes)})`);
await p.screenshot({ path: S + '/m5.png' });
console.log(logs.join('\n') || 'no errors');
await b.close();
