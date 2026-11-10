// Deterministic emulation of QTimer on a virtual clock.
// Real time (requestAnimationFrame) feeds the clock; timers fire in due-time
// order exactly as Qt would schedule them on an idle machine.

export class VirtualClock {
	constructor() {
		this.now = 0;
		this.timers = [];
		this.seq = 0;
		this.firing = false;
	}

	_insert(t) {
		this.timers.push(t);
	}

	// Run everything due up to `target` virtual ms.
	advanceTo(target) {
		let guard = 0;
		while (guard++ < 200000) {
			let best = null;
			for (const t of this.timers) {
				if (!t.active) continue;
				if (t.due > target) continue;
				if (!best || t.due < best.due || (t.due === best.due && t.order < best.order)) best = t;
			}
			if (!best) break;
			this.now = Math.max(this.now, best.due);
			if (best.single) {
				best.active = false;
				this.timers.splice(this.timers.indexOf(best), 1);
			} else {
				best.due = this.now + Math.max(best.interval, 1);
				best.order = ++this.seq;
			}
			best.fn();
		}
		this.now = Math.max(this.now, target);
		// drop dead timers
		if (this.timers.length > 64) this.timers = this.timers.filter((t) => t.active || !t.single);
	}

	singleShot(msec, fn) {
		const t = { active: true, single: true, due: this.now + Math.max(0, msec), interval: msec, fn, order: ++this.seq };
		this._insert(t);
		return t;
	}

	timer(fn) {
		return new QTimer(this, fn);
	}
}

export class QTimer {
	constructor(clock, fn) {
		this.clock = clock;
		this.fn = fn;
		this.t = null;
		this.interval = 0;
	}
	start(msec) {
		this.stop();
		this.interval = msec;
		this.t = { active: true, single: false, due: this.clock.now + Math.max(msec, 1), interval: msec, fn: this.fn, order: ++this.clock.seq };
		this.clock._insert(this.t);
	}
	changeInterval(msec) {
		this.start(msec);
	}
	stop() {
		if (this.t) {
			this.t.active = false;
			const i = this.clock.timers.indexOf(this.t);
			if (i >= 0) this.clock.timers.splice(i, 1);
			this.t = null;
		}
	}
	isActive() { return !!(this.t && this.t.active); }
}
