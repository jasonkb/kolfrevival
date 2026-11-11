// Plays the original Kolf .wav files with WebAudio.
//
// Kolf 1.1 on aRts played every sound at full volume. The game did compute a
// wall-bounce volume (ball speed / 10) from 2002 on, but the KVolumeControl
// call that would have applied it was commented out, so it was ignored except
// that near-silent sounds (vol <= .01) were skipped. This finishes that idea:
//   - impacts are as loud as the ball is fast (sound pressure ∝ impact speed),
//     and softer impacts are duller (less high-frequency energy);
//   - each sound is panned to where it happens on the course;
//   - three impacts Kolf left silent get sounds made from the original
//     samples: balls clicking together, bumpers kicking, a too-fast ball
//     rattling over the cup's rim;
//   - repeated wall bounces vary a few percent in pitch, as real ones do.

import assets from './assets.gen.js';

let ctx = null;
let master = null;
const buffers = new Map();
let loading = null;

function dataUrlToArrayBuffer(url) {
	const b64 = url.slice(url.indexOf(',') + 1);
	const bin = atob(b64);
	const buf = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
	return buf.buffer;
}

export function unlockAudio() {
	try {
		if (!ctx) {
			const AC = window.AudioContext || window.webkitAudioContext;
			if (!AC) return;
			ctx = new AC();
			master = ctx.createGain();
			master.connect(ctx.destination);
		}
		if (ctx.state === 'suspended') ctx.resume();
		if (!loading) {
			loading = Promise.all(Object.entries(assets.sounds).map(async ([name, url]) => {
				try {
					const buf = await ctx.decodeAudioData(dataUrlToArrayBuffer(url));
					buffers.set(name, buf);
				} catch { /* ignore broken sound */ }
			}));
		}
	} catch { /* no audio */ }
}

// How each sound responds to speed (px per 11 ms tick; a full-power putt
// leaves the putter at about 6.9, 8.1 with advanced putting).
//   full:  impact speed that plays at full volume
//   floor: volume of the gentlest impact (a putt tap is never silent)
//   file/rate/gain: the sample a new sound is made from
const DYNAMICS = {
	hit: { full: 7, floor: 0.12 },
	wall: { full: 6, floor: 0, vary: true },
	puddle: { full: 5, floor: 0.35 },
	blackholeeject: { full: 5, floor: 0.5 },
	clack: { file: 'hit', rate: 1.45, full: 5, floor: 0.04, vary: true },
	bumper: { file: 'wall', rate: 0.62, full: 8, floor: 0.45, vary: true },
	lip: { file: 'wall', rate: 1.9, gain: 0.45, full: 6, floor: 0.3 },
};

let lastPlay = new Map();

export function playSound(name, vol = 1, opts = {}) {
	if (!ctx) return;
	const d = DYNAMICS[name];
	const buf = buffers.get((d && d.file) || name);
	if (!buf) return;
	// aRts would happily mix many; cap identical sounds a little for sanity
	const now = ctx.currentTime;
	const last = lastPlay.get(name) || 0;
	if (now - last < 0.012) return;
	lastPlay.set(name, now);
	try {
		const src = ctx.createBufferSource();
		src.buffer = buf;
		let node = src;
		let gain = d && d.gain ? d.gain : 1;
		let rate = d && d.rate ? d.rate : 1;
		if (d && typeof opts.speed === 'number' && isFinite(opts.speed)) {
			const k = Math.max(0, Math.min(1, opts.speed / d.full));
			gain *= d.floor + (1 - d.floor) * k;
			// soft knocks are dull, hard ones bright: 700 Hz up to past hearing
			const lp = ctx.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = Math.min(20000, 700 * Math.pow(2, 5 * k));
			lp.Q.value = 0; // dB: no resonant peak
			node.connect(lp);
			node = lp;
		}
		if (d && d.vary) rate *= 1 + (Math.random() - 0.5) * 0.06;
		src.playbackRate.value = rate;
		if (gain < 0.999) {
			const g = ctx.createGain();
			g.gain.value = gain;
			node.connect(g);
			node = g;
		}
		if (typeof opts.x === 'number' && isFinite(opts.x) && ctx.createStereoPanner) {
			const p = ctx.createStereoPanner();
			p.pan.value = Math.max(-1, Math.min(1, (opts.x - 200) / 200)) * 0.6;
			node.connect(p);
			node = p;
		}
		node.connect(master);
		src.start();
	} catch { /* ignore */ }
}

// Online, when it becomes your turn: two soft notes, like a little bell.
export function playTurnChime() {
	if (!ctx) return;
	try {
		const t = ctx.currentTime + 0.01;
		for (const [f, at] of [[659.25, 0], [987.77, 0.11]]) {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = 'sine';
			o.frequency.value = f;
			g.gain.setValueAtTime(0.0001, t + at);
			g.gain.exponentialRampToValueAtTime(0.16, t + at + 0.012);
			g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.55);
			o.connect(g);
			g.connect(master);
			o.start(t + at);
			o.stop(t + at + 0.6);
		}
	} catch { /* ignore */ }
}
