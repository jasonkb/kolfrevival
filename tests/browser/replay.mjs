// Replay Shot: plays back the last shot, then puts everything back exactly.
import { launch } from './launch.mjs';
const S = process.argv[2] || '.';
const b = await launch();
const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
await p.goto('http://localhost:8642/');
await p.waitForTimeout(500);
await p.click('text=New Game...');
await p.click('.kdialog button.default');
await p.waitForTimeout(800);
ok(await p.evaluate(() => !window.kolf.replayAction.enabled), 'Replay disabled before any shot');
// hard bank shot on Easy hole 1
await p.evaluate(() => { const g = window.kolf.game; g.putter.setAngleRad(200 * Math.PI / 180); g.strength = 50; g.shotStart(); });
await p.waitForFunction(() => !window.kolf.game.inPlay && window.kolf.replayAction.enabled, null, { timeout: 20000 });
const after = await p.evaluate(() => window.kolf.game.players.map((x) => [x.ball().x(), x.ball().y(), x.ball().isVisible()]));
const rec = await p.evaluate(() => ({ n: window.kolf.lastRec.rec.frames.length, sounds: window.kolf.lastRec.rec.frames.reduce((s, f) => s + (f.s ? f.s.length : 0), 0) }));
ok(rec.n > 20 && rec.sounds >= 1, `recorded ${rec.n} frames, ${rec.sounds} sounds`);
await p.evaluate(() => window.kolf.replayAction.trigger());
await p.waitForTimeout(300);
const mid = await p.evaluate(() => ({ x: window.kolf.game.players[0].ball().x(), y: window.kolf.game.players[0].ball().y(), paused: window.kolf.game.isPaused(), status: document.querySelector('.statusbar .msg').textContent }));
await p.screenshot({ path: S + '/replay-mid.png' });
ok(mid.paused && (mid.x !== after[0][0] || mid.y !== after[0][1]), 'during replay the ball is back on its path ' + JSON.stringify(mid));
ok(/Replaying/.test(mid.status), 'status says replaying');
await p.waitForFunction(() => !window.kolf.replayer, null, { timeout: 30000 });
const restored = await p.evaluate(() => ({ b: window.kolf.game.players.map((x) => [x.ball().x(), x.ball().y(), x.ball().isVisible()]), paused: window.kolf.game.isPaused(), putter: window.kolf.game.putter.isVisible() }));
ok(JSON.stringify(restored.b) === JSON.stringify(after) && !restored.paused && restored.putter, 'after replay everything is exactly as before ' + JSON.stringify(restored));
// replay can be interrupted with Esc
await p.evaluate(() => window.kolf.replayAction.trigger());
await p.waitForTimeout(200);
await p.keyboard.press('Escape');
await p.waitForTimeout(100);
const stopped = await p.evaluate(() => ({ r: !!window.kolf.replayer, b: window.kolf.game.players.map((x) => [x.ball().x(), x.ball().y(), x.ball().isVisible()]) }));
ok(!stopped.r && JSON.stringify(stopped.b) === JSON.stringify(after), 'Esc stops the replay and restores');
// next player can still putt normally
await p.evaluate(() => { const g = window.kolf.game; g.putter.setAngleRad(0); g.strength = 20; g.shotStart(); });
await p.waitForFunction(() => !window.kolf.game.inPlay, null, { timeout: 20000 });
const sc = await p.evaluate(() => window.kolf.game.players.map((x) => x.scores()));
ok(sc[0][0] === 1 && sc[1][0] === 1, 'play continues normally ' + JSON.stringify(sc));
ok(!errs.length, 'no page errors\n' + errs.join('\n'));
await b.close();
