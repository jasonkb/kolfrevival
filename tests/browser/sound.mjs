// Inspect the WebAudio graph built for each sound: gain, filter, pan follow the impact.
import { launch } from './launch.mjs';
const b = await launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
await p.addInitScript(() => {
	window.__played = [];
	const edges = new Map();
	const oc = AudioNode.prototype.connect;
	AudioNode.prototype.connect = function (dst, ...r) { edges.set(this, dst); return oc.call(this, dst, ...r); };
	const os = AudioBufferSourceNode.prototype.start;
	AudioBufferSourceNode.prototype.start = function (...a) {
		const e = { dur: this.buffer.duration, rate: this.playbackRate.value, gain: 1, lp: null, pan: 0 };
		let n = edges.get(this);
		while (n && !(n instanceof AudioDestinationNode)) {
			if (n instanceof GainNode) e.gain *= n.gain.value;
			if (n instanceof BiquadFilterNode) e.lp = n.frequency.value;
			if (n instanceof StereoPannerNode) e.pan = n.pan.value;
			n = edges.get(n);
		}
		e.reached = n instanceof AudioDestinationNode;
		window.__played.push(e);
		return os.apply(this, a);
	};
});
await p.goto('http://localhost:8642/');
await p.waitForTimeout(500);
await p.click('text=New Game...');
await p.click('.kdialog button.default');
await p.waitForTimeout(1500);
const r = await p.evaluate(async () => {
	const g = window.kolf.game;
	const out = {};
	const shot = async (strength, deg) => {
		window.__played.length = 0;
		g.putter.setAngleRad(deg * Math.PI / 180);
		g.strength = strength;
		g.shotStart();
		await new Promise((res) => setTimeout(res, 2500));
		return window.__played.slice();
	};
	out.soft = await shot(10, 0);
	g.undoShot();
	out.hard = await shot(55, 0);
	return out;
});
const fmt = (l) => l.map((e) => `${e.dur.toFixed(3)}s g=${e.gain.toFixed(2)} lp=${e.lp ? Math.round(e.lp) : '-'} pan=${e.pan.toFixed(2)} r=${e.rate.toFixed(2)}`).join('\n   ');
console.log('soft:\n   ' + fmt(r.soft));
console.log('hard:\n   ' + fmt(r.hard));
ok(r.soft.length && r.hard.length, 'sounds played');
ok(r.soft.concat(r.hard).every((e) => e.reached), 'every sound reaches the speakers');
ok(r.soft[0].gain < r.hard[0].gain && r.soft[0].lp < r.hard[0].lp, `harder putt is louder and brighter (${r.soft[0].gain.toFixed(2)} → ${r.hard[0].gain.toFixed(2)})`);
ok(r.hard[0].pan > 0, 'Easy hole 1 tee is right of centre, putt pans right');
ok(!errs.length, 'no page errors ' + errs.join('; '));
await b.close();
