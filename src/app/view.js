// QCanvasView equivalent: draws a KolfGame's canvas into an HTML canvas and
// feeds mouse/touch/keyboard events back, in canvas coordinates.

import { Raster } from '../engine/raster.js';
import { getPixmap } from '../kolf/pixmaps.js';

const MARGIN = 10;
const SIZE = 400 + MARGIN * 2;
const BG = { r: 0xef, g: 0xef, b: 0xef };

export function renderGameTo(raster, game) {
	const bg = game.course.backgroundPixmap || getPixmap('grass');
	raster.tileBackground(bg);
	for (const item of game.drawList()) {
		try { item.draw(raster); } catch (e) { if (!renderGameTo.warned) { console.error(e); renderGameTo.warned = true; } }
	}
}

export class GameView {
	constructor() {
		// the course is drawn a pixel per pixel into `src`, then blown up a whole
		// number of times into the canvas on screen; when the zoom isn't a whole
		// number of screen pixels the browser shrinks that smoothly to fit, so every
		// course pixel stays the same size instead of some a screen pixel wider
		this.src = document.createElement('canvas');
		this.src.width = SIZE;
		this.src.height = SIZE;
		this.ctx = this.src.getContext('2d', { alpha: false });
		this.canvas = document.createElement('canvas');
		this.canvas.className = 'kolf';
		this.canvas.tabIndex = 0;
		this.canvas.width = SIZE;
		this.canvas.height = SIZE;
		this.canvas.setAttribute('aria-label', 'Kolf course');
		this.out = this.canvas.getContext('2d', { alpha: false });
		this.raster = new Raster(400, 400);
		this.game = null;
		this.zoom = 1;
		this.pointerDown = false;
		this.lastFrame = 0;
		this._paintMargins();

		const c = this.canvas;
		c.addEventListener('contextmenu', (e) => e.preventDefault());
		c.addEventListener('pointerdown', (e) => this._onDown(e));
		c.addEventListener('pointermove', (e) => this._onMove(e));
		c.addEventListener('pointerup', (e) => this._onUp(e));
		c.addEventListener('pointercancel', (e) => this._onUp(e));
		c.addEventListener('dblclick', (e) => {
			if (!this.game) return;
			const p = this._pos(e);
			this.game.mouseDoubleClick({ ...p, button: e.button });
		});
		c.addEventListener('focus', () => { if (this.game) this.game.focused = true; });
		c.addEventListener('blur', () => { if (this.game) this.game.focused = false; });
	}

	setGame(g) {
		this.game = g;
		if (g) g.focused = document.activeElement === this.canvas;
	}

	setZoom(z) {
		this.zoom = z;
		const dpr = window.devicePixelRatio || 1;
		const k = Math.max(1, Math.ceil(z * dpr - 1e-6));
		const whole = Math.abs(z * dpr - Math.round(z * dpr)) < 1e-6;
		if (this.canvas.width !== SIZE * k) {
			this.canvas.width = this.canvas.height = SIZE * k;
		}
		this.canvas.classList.toggle('smooth', !whole);
		const w = SIZE * z;
		this.canvas.style.width = w + 'px';
		this.canvas.style.height = w + 'px';
		this._show();
	}

	_show() {
		this.out.imageSmoothingEnabled = false;
		this.out.drawImage(this.src, 0, 0, this.canvas.width, this.canvas.height);
	}

	_paintMargins() {
		this.ctx.fillStyle = `rgb(${BG.r},${BG.g},${BG.b})`;
		this.ctx.fillRect(0, 0, SIZE, SIZE);
	}

	_pos(e) {
		const r = this.canvas.getBoundingClientRect();
		const sx = SIZE / r.width, sy = SIZE / r.height;
		return {
			x: Math.floor((e.clientX - r.left) * sx) - MARGIN,
			y: Math.floor((e.clientY - r.top) * sy) - MARGIN,
		};
	}

	// (browser) the mouse aims and putts from anywhere on the page outside Kolf's
	// window too, not only over the course
	pointerMoveFrom(e) { this._onMove(e); }
	pointerDownFrom(e) { this._onDown(e); }

	_onDown(e) {
		if (!this.game) return;
		if (this.onUserGesture) this.onUserGesture();
		this.canvas.focus({ preventScroll: true });
		const p = this._pos(e);
		const button = e.pointerType === 'touch' || e.pointerType === 'pen' ? 0 : e.button;
		this.pointerDown = true;
		try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
		if (e.pointerType === 'touch' && this.onTouch) this.onTouch();
		// touch screens: a finger on the course aims; the Putt button putts
		this.aimingOnly = e.pointerType !== 'mouse' && !!(this.aimOnly && this.aimOnly());
		if (this.aimingOnly) {
			this.game.mouseMove({ ...p, buttons: 0 });
			e.preventDefault();
			return;
		}
		// touch has no hover: aim first, then press
		if (e.pointerType !== 'mouse') this.game.mouseMove({ ...p, buttons: 0 });
		this.game.mousePress({ ...p, button, shiftKey: e.shiftKey });
		e.preventDefault();
	}
	_onMove(e) {
		if (!this.game) return;
		const p = this._pos(e);
		this.game.mouseMove({ ...p, buttons: this.aimingOnly ? 0 : e.buttons });
	}
	_onUp(e) {
		if (!this.game || !this.pointerDown) return;
		this.pointerDown = false;
		if (this.aimingOnly) { this.aimingOnly = false; return; }
		const p = this._pos(e);
		const button = e.pointerType === 'touch' || e.pointerType === 'pen' ? 0 : e.button;
		this.game.mouseRelease({ ...p, button });
	}

	render() {
		const g = this.game;
		if (!g) return;
		renderGameTo(this.raster, g);
		this.ctx.putImageData(this.raster.toImageData(), MARGIN, MARGIN);
		this._show();
	}
}

// Render a hole of a course to a small PNG data URL (for previews/sharing).
export async function renderThumbnail(KolfGame, Player, courseText, hole = 1, size = 200) {
	const p = new Player();
	p.setName('preview');
	p.setId(1);
	const g = new KolfGame([p], courseText, { filename: 'preview', host: {} });
	g.setSound(false);
	try {
		await g.startFirstHole(hole);
		g.pause();
		g.hidePutter();
		p.ball().setVisible(false);
		g.whiteBall.setVisible(true);
		const r = new Raster(400, 400);
		renderGameTo(r, g);
		const c = document.createElement('canvas');
		c.width = 400; c.height = 400;
		c.getContext('2d').putImageData(r.toImageData(), 0, 0);
		const t = document.createElement('canvas');
		t.width = size; t.height = size;
		const tc = t.getContext('2d');
		tc.imageSmoothingEnabled = true;
		tc.imageSmoothingQuality = 'high';
		tc.drawImage(c, 0, 0, size, size);
		return t.toDataURL('image/png');
	} finally {
		g.destroy();
	}
}
