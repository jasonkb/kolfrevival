// Plays recorded shot frames onto a live game: Replay Shot, and watching
// another player's shot in an online game (frames arrive while it plays).
//
// The game is paused while frames play, so nothing on the canvas moves except
// what the recording says; positions are set directly, never through physics.

import { FRAME_MS, applyChanges, applyAll, captureAll } from '../kolf/netstate.js';

export class FramePlayer {
	// opts: { key (full keyframe) | start ({c, v} changes), restore (put the canvas
	//         back as it was afterwards), delay (ms of frames to buffer before playing),
	//         onDone(player) }
	constructor(game, opts = {}) {
		this.game = game;
		this.opts = opts;
		this.frames = [];   // sparse: frames[i] applies at (i + 1) * FRAME_MS
		this.ended = false;
		this.lastIndex = -1;
		this.applied = -1;
		this.t = 0;
		this.started = false;
		this.done = false;
		this.waited = 0;
		this.delay = opts.delay || 0;

		this.wasPaused = game.isPaused();
		if (!this.wasPaused) game.pause();
		this.saved = opts.restore ? captureAll(game) : null;
		this.putterVisible = game.putter.isVisible();
		this.circleVisible = game.strokeCircle.isVisible();
		game.hidePutter();
		game.strokeCircle.setVisible(false);
		if (opts.key) applyAll(game, opts.key);
		if (opts.start) applyChanges(game, opts.start.c, opts.start.v);
	}

	add(index, frame) {
		if (this.done || index < 0 || index > 100000) return;
		if (this.frames[index] === undefined) this.frames[index] = frame;
		if (index > this.lastIndex) this.lastIndex = index;
	}
	addAll(frames) { frames.forEach((f, i) => this.add(i, f)); }
	end(lastIndex) {
		this.ended = true;
		if (typeof lastIndex === 'number' && lastIndex > this.lastIndex) this.lastIndex = lastIndex;
	}

	tick(dt) {
		if (this.done) return;
		if (!this.started) {
			this.waited += dt;
			if (!this.ended && this.waited < this.delay && (this.lastIndex + 1) * FRAME_MS < this.delay) return;
			this.started = true;
			dt = 0;
		}
		this.t += dt;
		// never run ahead of what has arrived; if we fall far behind, catch up
		const have = (this.lastIndex + 1) * FRAME_MS;
		if (this.t > have) this.t = have;
		if (have - this.t > 1500) this.t = have - 600;
		const target = Math.floor(this.t / FRAME_MS) - 1;
		while (this.applied < target) {
			this.applied++;
			const f = this.frames[this.applied];
			if (!f) continue; // lost on the way; positions are absolute, so the next one catches up
			applyChanges(this.game, f.c, f.v);
			if (f.s && !this.opts.mute) for (const [file, vol, o] of f.s) this.game.playSound(file, vol, { ...o });
		}
		if (this.ended && this.applied >= this.lastIndex) this.finish();
	}

	finish() {
		if (this.done) return;
		this.done = true;
		const g = this.game;
		if (this.saved) {
			applyAll(g, this.saved);
			if (this.putterVisible) g.putter.setVisible(true);
			g.strokeCircle.setVisible(this.circleVisible);
		}
		if (!this.wasPaused && g.isPaused() && !this.opts.keepPaused) g.unPause();
		if (this.opts.onDone) this.opts.onDone(this);
	}

	// stop now; a replay puts everything back
	stop() { this.finish(); }
}
