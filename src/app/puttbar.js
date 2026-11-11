// Putting on a touch screen. A finger on the course only aims (tap, or drag
// and the putter follows), so the finger never has to stay on the ball. The
// putt itself is a button under the course that works like Kolf's space bar:
// hold it to pull the putter back and let go to putt, or in advanced putting,
// tap once to start, again to set the strength, and again for the accuracy.
// Two small buttons nudge the aim a hair at a time; hold to keep turning.

import { h } from './ui.js';
import { unlockAudio } from './sound.js';

export class PuttBar {
	constructor(app) {
		this.app = app;
		this.touch = typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches));
		this.putt = h('button', { class: 'kbtn puttbtn', type: 'button' });
		this.puttLabel = h('span', { class: 'putt-label' });
		this.puttHint = h('span', { class: 'putt-hint' });
		this.putt.append(this.puttLabel, this.puttHint);
		this.left = h('button', { class: 'kbtn nudge', type: 'button', 'aria-label': 'Aim a little to the left', text: '↺' });
		this.right = h('button', { class: 'kbtn nudge', type: 'button', 'aria-label': 'Aim a little to the right', text: '↻' });
		this.el = h('div', { class: 'puttbar', hidden: true }, this.left, this.putt, this.right);
		this.held = false;

		const game = () => this.app.game;
		const noMenu = (b) => b.addEventListener('contextmenu', (e) => e.preventDefault());
		[this.putt, this.left, this.right].forEach(noMenu);

		this.putt.addEventListener('pointerdown', (e) => {
			e.preventDefault();
			const g = game();
			if (!g || this.putt.disabled) return;
			unlockAudio();
			if (this.app.turnCue) this.app.turnCue.dismiss();
			try { this.putt.setPointerCapture(e.pointerId); } catch { /* ignore */ }
			this.held = true;
			g.keyPress({ key: ' ', repeat: false });
		});
		const release = () => {
			if (!this.held) return;
			this.held = false;
			const g = game();
			if (g) g.keyRelease({ key: ' ', repeat: false });
		};
		this.putt.addEventListener('pointerup', release);
		this.putt.addEventListener('pointercancel', release);
		// a keyboard or screen-reader "click" (no pointer): one press and release
		this.putt.addEventListener('click', (e) => {
			if (e.detail !== 0) return;
			const g = game();
			if (!g) return;
			g.keyPress({ key: ' ', repeat: false });
			g.keyRelease({ key: ' ', repeat: false });
		});

		for (const [btn, key] of [[this.left, 'ArrowLeft'], [this.right, 'ArrowRight']]) {
			let timer = null, t0 = 0;
			const step = () => {
				const g = game();
				if (!g) return;
				// half a degree at a time, then faster the longer you hold
				g.keyPress({ key, ctrlKey: performance.now() - t0 < 700, repeat: false });
			};
			const stop = () => { clearTimeout(timer); clearInterval(timer); timer = null; };
			btn.addEventListener('pointerdown', (e) => {
				e.preventDefault();
				if (btn.disabled) return;
				try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
				t0 = performance.now();
				step();
				stop();
				timer = setTimeout(() => { timer = setInterval(step, 60); }, 350);
			});
			btn.addEventListener('pointerup', stop);
			btn.addEventListener('pointercancel', stop);
			btn.addEventListener('click', (e) => { if (e.detail === 0) { t0 = performance.now(); step(); } });
		}
	}

	// a touch on the course: from now on, show the bar
	noticeTouch() {
		if (!this.touch) { this.touch = true; this.update(); }
	}

	// on a touch screen, outside the editor, a finger on the course only aims
	get aimOnly() {
		const g = this.app.game;
		return this.touch && !!g && !g.isEditing();
	}

	// every frame
	update() {
		const g = this.app.game;
		const show = this.touch && !!g && !g.isEditing() && !g.roundOver && g.m_useMouse !== undefined;
		if (this.el.hidden === show) this.el.hidden = !show;
		if (!show) return;
		const can = !g.m_ignoreEvents && !g.inPlay && !this.app.replayer;
		const adv = g.m_useAdvancedPutting;
		let label, hint;
		if (!can && !(this.held && g.inPlay)) { label = 'Putt'; hint = ''; }
		else if (!adv) { label = g.putting ? 'Let go to putt' : 'Putt'; hint = g.putting ? '' : 'hold, then let go'; }
		else if (g.putting) { label = 'Strength'; hint = 'tap to set it'; }
		else if (g.stroking) { label = 'Accuracy'; hint = 'tap to set it'; }
		else { label = 'Putt'; hint = 'tap to start'; }
		if (this.puttLabel.textContent !== label) this.puttLabel.textContent = label;
		if (this.puttHint.textContent !== hint) this.puttHint.textContent = hint;
		const busy = !can && !this.held;
		if (this.putt.disabled !== busy) this.putt.disabled = busy;
		// aim stays put during an advanced putt (as with the arrow keys)
		const noAim = !can || (adv && (g.putting || g.stroking));
		if (this.left.disabled !== noAim) { this.left.disabled = noAim; this.right.disabled = noAim; }
		this.putt.classList.toggle('pulling', !!(g.putting || g.stroking));
	}
}
