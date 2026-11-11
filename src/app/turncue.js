// Whose turn is it? When the turn passes, the ball that's up sends out two
// ripples in its own color and a name tag points at it: "Alice's turn", "Bob
// tees off", online "Your turn!". When the turn is yours to play (every turn
// on a shared computer; online, yours), the course also dims briefly as a
// spotlight closes in on your ball (like an old cartoon's iris), then opens
// back up. Watching someone else online, nothing dims. It all takes about a
// second, is drawn over the course, never blocks a click, and a click, a key,
// moving the mouse to aim, or a shot sweeps it away at once.
//
// It replaces the old "X will start off." box, which you had to close.

import { colorCss } from '../engine/qcolor.js';
import { isDialogOpen } from './ui.js';
import { BallState } from '../kolf/ball.js';

const MARGIN = 10; // the course view's border, in course pixels
const CLOSE_MS = 240, HOLD_MS = 760, OPEN_MS = 300, FADE_MS = 140;
const DONE_MS = HOLD_MS + OPEN_MS;

const easeOut = (x) => 1 - (1 - x) ** 3;
const easeIn = (x) => x ** 3;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class TurnCue {
	constructor(courseCanvas) {
		this.course = courseCanvas;
		this.canvas = document.createElement('canvas');
		this.canvas.className = 'turncue';
		this.canvas.setAttribute('aria-hidden', 'true');
		this.ctx = this.canvas.getContext('2d');
		this.anim = null;
		this.shownKey = null;
		this.prev = null; // { load, idx } of the last turn
		this.game = null;
		this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.onCue = null; // test hook
	}

	reset(game) {
		this.game = game;
		this.anim = null;
		this.shownKey = null;
		this.prev = null;
		this.clear();
	}

	// moving the mouse over the course on your own turn: you're aiming, so out of the way
	// (a real move of a few pixels, not a twitch)
	aiming(px) {
		const a = this.anim;
		if (!a || !a.yours) return;
		a.moved = (a.moved || 0) + px;
		if (a.moved > 8) this.dismiss();
	}

	// sweep it away (a shot, an aim, a click)
	dismiss() {
		if (this.anim && !this.anim.cancelAt) this.anim.cancelAt = performance.now();
	}

	clear() {
		if (this.canvas.width) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
		this.drawn = false;
	}

	// every animation frame; `app` gives the game and online match
	update(app) {
		const g = app.game;
		if (g !== this.game) this.reset(g);
		if (!g) return;
		const net = app.net && app.net.game === g ? app.net : null;
		if (g.isEditing() || g.roundOver || !g.players.length) { this.dismiss(); this.paint(); return; }
		if (g.inPlay || app.replayer) this.dismiss();
		const ball = g.curBall();
		const busy = g.inPlay || app.replayer || isDialogOpen() || !ball || !ball.isVisible() || (net && net.busy());
		const key = `${g.holeLoadCount}:${g.curPlayerIdx}:${strokesSoFar(g)}`;
		if (!busy && key !== this.shownKey) {
			this.shownKey = key;
			this.start(g, net);
		}
		this.paint();
	}

	start(g, net) {
		const idx = g.curPlayerIdx;
		const player = g.curPlayer();
		const prev = this.prev;
		this.prev = { load: g.holeLoadCount, idx };
		if (g.players.length < 2) return; // playing alone: it's always your turn
		const ball = player.ball();
		const same = prev && prev.load === g.holeLoadCount && prev.idx === idx;
		const tee = ball.beginningOfHole();
		const left = g.players.filter((p) => p.ball().curState() !== BallState.Holed).length;
		if (same && left < 2) return; // only one still putting: nothing to announce
		const roster = net ? net.roster() : null;
		const mine = net ? roster[idx]?.seat === net.seat : true;
		const forOther = net && !mine && net.isActing; // putting for someone who's away
		const name = player.name();
		let text;
		if (net && mine) text = tee ? 'You tee off!' : same ? 'You again — still farthest' : 'Your turn!';
		else if (forOther) text = `Putt for ${name}, who’s away`;
		else text = tee ? `${name} tees off` : same ? `${name} again — still farthest` : `${name}’s turn`;
		// the spotlight is for whoever plays this shot on this screen, every time;
		// someone else's turn online just gets the ripples and the tag
		const yours = !net || mine || forOther;
		const dim = yours ? 0.38 : 0;
		this.anim = { t0: performance.now(), idx, ball, color: colorCss(player.ball().color()), text, dim, yours };
		if (this.onCue) this.onCue({ text, dim, idx });
	}

	fit() {
		const r = this.course.getBoundingClientRect();
		const dpr = window.devicePixelRatio || 1;
		const w = Math.max(1, Math.round(r.width * dpr)), hgt = Math.max(1, Math.round(r.height * dpr));
		if (this.canvas.width !== w || this.canvas.height !== hgt) { this.canvas.width = w; this.canvas.height = hgt; }
		return { w, h: hgt, s: w / this.course.width };
	}

	paint() {
		const a = this.anim;
		if (!a) { if (this.drawn) this.clear(); return; }
		const now = performance.now();
		const t = now - a.t0;
		const gone = a.cancelAt ? clamp01((now - a.cancelAt) / FADE_MS) : 0;
		if (t > DONE_MS || gone >= 1) { this.anim = null; this.clear(); return; }
		const { w, h, s } = this.fit();
		const ctx = this.ctx;
		ctx.clearRect(0, 0, w, h);
		this.drawn = true;
		const keep = 1 - gone;
		const bx = (a.ball.x() + MARGIN) * s, by = (a.ball.y() + MARGIN) * s;
		const opening = clamp01((t - HOLD_MS) / OPEN_MS);

		// the spotlight
		if (a.dim && !this.reduced) {
			const far = Math.hypot(Math.max(bx, w - bx), Math.max(by, h - by)) + 40 * s;
			const near = 46 * s; // clear of the putter and the start of its aim line
			const r = t < CLOSE_MS ? far + (near - far) * easeOut(t / CLOSE_MS) : near + (far - near) * easeIn(opening);
			const alpha = a.dim * keep * (t < CLOSE_MS ? easeOut(t / CLOSE_MS) : 1 - opening);
			const grad = ctx.createRadialGradient(bx, by, r * 0.72, bx, by, r);
			grad.addColorStop(0, 'rgba(0,0,0,0)');
			grad.addColorStop(1, `rgba(0,0,0,${alpha})`);
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, w, h);
		}

		// two ripples in the ball's color
		if (!this.reduced) {
			for (const at of [100, 380]) {
				const k = (t - at) / 560;
				if (k <= 0 || k >= 1) continue;
				const rr = (5 + 24 * easeOut(k)) * s;
				ctx.globalAlpha = (1 - k) * keep;
				ctx.lineWidth = 3 * s;
				ctx.strokeStyle = 'rgba(255,255,255,0.75)';
				ctx.beginPath(); ctx.arc(bx, by, rr + 1.2 * s, 0, Math.PI * 2); ctx.stroke();
				ctx.lineWidth = 2 * s;
				ctx.strokeStyle = a.color;
				ctx.beginPath(); ctx.arc(bx, by, rr, 0, Math.PI * 2); ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}

		// the name tag, pointing at the ball
		const appear = clamp01((t - 60) / 180);
		const tagAlpha = keep * appear * (1 - clamp01((t - HOLD_MS) / (OPEN_MS * 0.8)));
		if (tagAlpha > 0) {
			const fs = 12 * s;
			ctx.font = `bold ${fs}px "DejaVu Sans", Verdana, system-ui, sans-serif`;
			const tw = ctx.measureText(a.text).width;
			const dot = 8 * s, pad = 7 * s, gap = 5 * s;
			const pw = pad + dot + gap + tw + pad, ph = fs + 10 * s;
			const below = a.ball.y() < 56;
			const lift = (1 - easeOut(appear)) * 6 * s * (below ? -1 : 1);
			let px = bx - pw / 2;
			px = Math.max(MARGIN * s + 2 * s, Math.min(w - MARGIN * s - 2 * s - pw, px));
			const py = (below ? by + 20 * s : by - 20 * s - ph) + lift;
			ctx.globalAlpha = tagAlpha;
			ctx.fillStyle = 'rgba(24,28,34,0.86)';
			roundRect(ctx, px, py, pw, ph, ph / 2);
			ctx.fill();
			// pointer
			const tipY = below ? by + 9 * s : by - 9 * s;
			const baseY = below ? py : py + ph;
			const cx = Math.max(px + ph / 2, Math.min(px + pw - ph / 2, bx));
			ctx.beginPath();
			ctx.moveTo(cx - 5 * s, baseY); ctx.lineTo(cx + 5 * s, baseY); ctx.lineTo(bx + (cx - bx) * 0.4, tipY); ctx.closePath();
			ctx.fill();
			// the player's ball color, then the words
			ctx.fillStyle = a.color;
			ctx.beginPath(); ctx.arc(px + pad + dot / 2, py + ph / 2, dot / 2, 0, Math.PI * 2); ctx.fill();
			ctx.lineWidth = 1 * s; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.stroke();
			ctx.fillStyle = '#fff';
			ctx.textBaseline = 'middle';
			ctx.fillText(a.text, px + pad + dot + gap, py + ph / 2 + 0.5 * s);
			ctx.globalAlpha = 1;
		}
	}
}

function strokesSoFar(g) {
	let n = 0;
	for (const p of g.players) for (const x of p.scores()) n += x;
	return n;
}

function roundRect(ctx, x, y, w, h, r) {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
}
