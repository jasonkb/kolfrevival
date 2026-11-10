// A phone that slept leaves a dead connection ("ghost") of its seat in the room.
// It must never make the phone think its seat is being played elsewhere, and the
// server must forget it. Run against the Worker: npm run site:dev.
import { launch } from './launch.mjs';
const BASE = process.env.BASE || 'http://127.0.0.1:8787/';
const b = await launch();
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errs = [];
const ctxA = await b.newContext({ viewport: { width: 1000, height: 1000 } });
const ctxB = await b.newContext({ viewport: { width: 1000, height: 1000 } });
const open = async (ctx, who) => {
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errs.push(`[${who}] ${e.message}`));
	await p.goto(`${BASE}?as=${who}`);
	await p.waitForFunction(() => document.querySelector('.statusbar .online')?.textContent.includes('Online'), null, { timeout: 20000 });
	return p;
};
const phone = await open(ctxA, 'ghosttest');
await phone.click('text=Play Online...');
await phone.click('.kdialog button:has-text("Host New Game")');
await phone.fill('.player-editor input.kedit', 'Phone');
await phone.click('.kdialog button.default');
await phone.waitForSelector('.netwaitdlg');
const laptop = await open(ctxB, 'ghosttest2');
await laptop.click('text=Play Online...');
await laptop.waitForSelector('.netrow:has-text("Phone")');
await laptop.click('.netrow:has-text("Phone") >> nth=0');
await laptop.click('.kdialog button:has-text("Join")');
await laptop.fill('.player-editor input.kedit', 'Laptop');
await laptop.click('.kdialog button.default');
await phone.waitForFunction(() => document.querySelectorAll('.netplayers .li').length === 2, null, { timeout: 15000 });
await phone.click('.netwaitdlg button:has-text("Start Game")');
await phone.waitForFunction(() => window.kolf.net && window.kolf.net.isActing, null, { timeout: 15000 });
ok(true, 'the phone’s turn, and the phone is acting');

// Ghosts of the phone's seat: a dead connection from this same page (same tab id),
// and one from before a reload (another tab id, joined earlier). Each is a real
// socket with the phone's token that then goes silent.
const mk = (tabSame) => phone.evaluate(async (tabSame) => {
	const n = window.kolf.net;
	const me = n.room.peers().find((p) => p.sameTab).presence;
	const ws = new WebSocket(`ws://${location.host}/api/room/kolf-${n.mid}?t=dev-player-token-ghosttest`);
	await new Promise((r) => { ws.onopen = r; });
	ws.send(JSON.stringify({ t: 'presence', patch: { ...me, aim: null, tab: tabSame ? me.tab : 'tOLDPAGE', j: me.j - (tabSame ? 0 : 60000) } }));
	(window.__ghosts ||= []).push(ws);
	await new Promise((r) => setTimeout(r, 1500));
	// play dead: no more messages, no close
	ws.onmessage = null;
	return true;
}, tabSame);
await mk(false);
await phone.waitForTimeout(1500);
let st = await phone.evaluate(() => ({ acting: window.kolf.net.isActing, primary: window.kolf.net.isPrimaryTab(), status: document.querySelector('.statusbar .msg').textContent, peers: window.kolf.net.presentPeers().length }));
ok(st.primary && st.acting && !/another|newer tab/.test(st.status), `a ghost from before a reload doesn’t take the phone’s turn (“${st.status}”, ${st.peers} peers)`);
await mk(true);
await phone.waitForTimeout(2500);
st = await phone.evaluate(() => ({ acting: window.kolf.net.isActing, primary: window.kolf.net.isPrimaryTab(), status: document.querySelector('.statusbar .msg').textContent }));
ok(st.primary && st.acting, `a ghost of this very page doesn’t either (“${st.status}”)`);
// the server forgets silent connections (sweep every 20 s, 45 s of silence)
const t0 = Date.now();
await laptop.waitForFunction(() => window.kolf.net.presentPeers().filter((p) => p.presence.tab === 'tOLDPAGE').length === 0, null, { timeout: 90000, polling: 1000 }).then(
	() => ok(true, `the server drops the silent ghost (${Math.round((Date.now() - t0) / 1000)} s)`),
	() => ok(false, 'ghost still listed after 90 s'));
// and the phone can still putt
await phone.evaluate(() => { const g = window.kolf.game; g.putter.setAngleRad(1); g.strength = 20; g.shotStart(); });
await laptop.waitForFunction(() => window.kolf.net.appliedSeq >= 1, null, { timeout: 30000 }).then(() => ok(true, 'the phone’s shot reaches the laptop'), () => ok(false, 'shot never arrived'));
ok(!errs.length, 'no page errors ' + errs.join('; '));
await b.close();
