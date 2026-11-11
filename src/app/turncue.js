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
import { cssFont, font } from '../kolf/fonts.js';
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
		const c = player.ball().color();
		this.anim = { t0: performance.now(), idx, ball, css: colorCss(c), rgb: [c.r, c.g, c.b], text, dim, yours };
		if (this.onCue) this.onCue({ text, dim, idx });
	}

	// one canvas pixel per course pixel, stretched like the course itself
	// (image-rendering: pixelated), so the cue is as chunky as the game
	fit() {
		const w = this.course.width, h = this.course.height;
		if (this.canvas.width !== w || this.canvas.height !== h) {
			this.canvas.width = w; this.canvas.height = h;
			this.img = null;
		}
		if (!this.img) this.img = this.ctx.createImageData(w, h);
		return { w, h };
	}

	paint() {
		const a = this.anim;
		if (!a) { if (this.drawn) this.clear(); return; }
		const now = performance.now();
		const t = now - a.t0;
		const gone = a.cancelAt ? clamp01((now - a.cancelAt) / FADE_MS) : 0;
		if (t > DONE_MS || gone >= 1) { this.anim = null; this.clear(); return; }
		const { w, h } = this.fit();
		const ctx = this.ctx;
		this.drawn = true;
		const keep = 1 - gone;
		const bx = Math.round(a.ball.x() + MARGIN), by = Math.round(a.ball.y() + MARGIN);
		const opening = clamp01((t - HOLD_MS) / OPEN_MS);
		const img = this.img, px = new Uint32Array(img.data.buffer);
		px.fill(0);
		const LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
		const pack = (r, g, b, al) => LE ? ((al << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | al) >>> 0;

		// the spotlight: a hard-edged iris with a dithered fringe, dimming in steps
		if (a.dim && !this.reduced) {
			const far = Math.hypot(Math.max(bx, w - bx), Math.max(by, h - by)) + 40;
			const near = 46; // clear of the putter and the start of its aim line
			const r = t < CLOSE_MS ? far + (near - far) * easeOut(t / CLOSE_MS) : near + (far - near) * easeIn(opening);
			const level = a.dim * keep * (t < CLOSE_MS ? easeOut(t / CLOSE_MS) : 1 - opening);
			const al = Math.round(Math.round(level * 8) / 8 * 255); // eight shades, like a palette fade
			if (al > 0) {
				const dark = pack(0, 0, 0, al);
				const band = 10;
				const r0 = r, r1 = r + band, r02 = r0 * r0, r12 = r1 * r1;
				for (let y = 0; y < h; y++) {
					const dy = y - by, dy2 = dy * dy, row = y * w, brow = (y & 3) << 2;
					for (let x = 0; x < w; x++) {
						const dx = x - bx, d2 = dx * dx + dy2;
						if (d2 <= r02) continue;
						if (d2 >= r12) { px[row + x] = dark; continue; }
						const f = (Math.sqrt(d2) - r0) / band; // 0 at the edge, 1 outside
						if (f * 16 > BAYER[brow + (x & 3)]) px[row + x] = dark;
					}
				}
			}
		}

		// two ripples in the ball's color, dissolving as they spread
		if (!this.reduced) {
			const c = a.rgb;
			const ring = pack(c[0], c[1], c[2], 255), white = pack(255, 255, 255, 255);
			for (const at of [100, 380]) {
				const k = (t - at) / 560;
				if (k <= 0 || k >= 1) continue;
				const rr = Math.round(5 + 24 * easeOut(k));
				const show = (1 - k) * keep * 16;
				circle(rr + 1, (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h && BAYER[((y & 3) << 2) + (x & 3)] < show) px[y * w + x] = white; }, bx, by);
				circle(rr, (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h && BAYER[((y & 3) << 2) + (x & 3)] < show) px[y * w + x] = ring; }, bx, by);
			}
		}
		ctx.putImageData(img, 0, 0);

		// the name tag, pointing at the ball: square pixels, the game's own font
		const appear = clamp01((t - 60) / 180);
		const tagAlpha = keep * appear * (1 - clamp01((t - HOLD_MS) / (OPEN_MS * 0.8)));
		if (tagAlpha > 0) {
			ctx.font = cssFont(font(12, true));
			const tw = Math.ceil(ctx.measureText(a.text).width);
			const dot = 7, pad = 6, gap = 5;
			const pw = pad + dot + gap + tw + pad, ph = 18;
			const below = a.ball.y() < 56;
			const lift = Math.round((1 - easeOut(appear)) * 4) * (below ? -1 : 1);
			let x0 = bx - (pw >> 1);
			x0 = Math.max(MARGIN + 2, Math.min(w - MARGIN - 2 - pw, x0));
			const y0 = (below ? by + 14 : by - 14 - ph) + lift;
			ctx.globalAlpha = Math.round(tagAlpha * 4) / 4; // fades in a few steps
			// the box, its corners notched off pixel by pixel, a 1 px rim in the ball's color
			const box = (x, y, bw, bh, color) => {
				ctx.fillStyle = color;
				ctx.fillRect(x + 2, y, bw - 4, bh);
				ctx.fillRect(x, y + 2, bw, bh - 4);
				ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
			};
			box(x0 - 1, y0 - 1, pw + 2, ph + 2, a.css);
			box(x0, y0, pw, ph, '#1c2027');
			// the pointer, a staircase down (or up) to the ball
			const cx = Math.max(x0 + 6, Math.min(x0 + pw - 6, bx));
			for (let k = 0; k < 5; k++) {
				const half = 4 - k, yy = below ? y0 - 1 - k : y0 + ph + k;
				ctx.fillStyle = a.css;
				ctx.fillRect(cx - half - 1, yy, half * 2 + 3, 1);
				ctx.fillStyle = '#1c2027';
				if (half > 0) ctx.fillRect(cx - half, yy, half * 2 + 1, 1);
			}
			// the player's ball, then the words
			const dx0 = x0 + pad, dy0 = y0 + ((ph - dot) >> 1);
			ctx.fillStyle = '#fff';
			ctx.fillRect(dx0 + 1, dy0, dot - 2, dot); ctx.fillRect(dx0, dy0 + 1, dot, dot - 2);
			ctx.fillStyle = a.css;
			ctx.fillRect(dx0 + 2, dy0 + 1, dot - 4, dot - 2); ctx.fillRect(dx0 + 1, dy0 + 2, dot - 2, dot - 4);
			ctx.fillStyle = '#fff';
			ctx.textBaseline = 'middle';
			ctx.fillText(a.text, dx0 + dot + gap, y0 + (ph >> 1) + 1);
			ctx.globalAlpha = 1;
		}
	}
}

// 4x4 ordered dither (Bayer), thresholds 0..15
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// a 1 px circle outline, midpoint style
function circle(r, plot, cx, cy) {
	let x = r, y = 0, err = 1 - r;
	while (x >= y) {
		plot(cx + x, cy + y); plot(cx + y, cy + x); plot(cx - y, cy + x); plot(cx - x, cy + y);
		plot(cx - x, cy - y); plot(cx - y, cy - x); plot(cx + y, cy - x); plot(cx + x, cy - y);
		y++;
		if (err < 0) err += 2 * y + 1;
		else { x--; err += 2 * (y - x) + 1; }
	}
}

function strokesSoFar(g) {
	let n = 0;
	for (const p of g.players) for (const x of p.scores()) n += x;
	return n;
}
