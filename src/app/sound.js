// Plays the original Kolf .wav files with WebAudio.
// Like Kolf 1.1 on aRts, volume is ignored (KVolumeControl was commented out)
// but very quiet sounds (vol <= .01) are skipped by the game itself.

import assets from './assets.gen.js';

let ctx = null;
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

let lastPlay = new Map();

export function playSound(name) {
	if (!ctx) return;
	const buf = buffers.get(name);
	if (!buf) return;
	// aRts would happily mix many; cap identical sounds a little for sanity
	const now = ctx.currentTime;
	const last = lastPlay.get(name) || 0;
	if (now - last < 0.012) return;
	lastPlay.set(name, now);
	try {
		const src = ctx.createBufferSource();
		src.buffer = buf;
		src.connect(ctx.destination);
		src.start();
	} catch { /* ignore */ }
}
