// A tiny software rasterizer that reproduces the look of Qt 3 painting on
// X11: no anti-aliasing for shapes, X11 polygon fill rules, flat-capped wide
// lines, tiled pixmap brushes. Text is anti-aliased (KDE 3.5 used Xft).

import { polygonRegionFloat as polygonRegion, linePolygon, bresenham, ti } from './geometry.js';
import { cssFont } from '../kolf/fonts.js';

let textCanvas = null;
function getTextCtx() {
	if (!textCanvas) {
		if (typeof OffscreenCanvas !== 'undefined') textCanvas = new OffscreenCanvas(256, 64);
		else if (typeof document !== 'undefined') textCanvas = document.createElement('canvas');
		else return null;
	}
	return textCanvas.getContext('2d', { willReadFrequently: true });
}

const measureCache = new Map();
export function measureTextPx(text, font) {
	const key = cssFont(font) + '\u0000' + text;
	let m = measureCache.get(key);
	if (m) return m;
	const ctx = getTextCtx();
	if (!ctx) {
		m = { w: Math.ceil(text.length * font.px * 0.6), h: Math.ceil(font.px * 1.2), ascent: Math.ceil(font.px * 0.95) };
	} else {
		ctx.font = cssFont(font);
		const tm = ctx.measureText(text);
		const ascent = Math.ceil(tm.fontBoundingBoxAscent ?? font.px * 0.95);
		const descent = Math.ceil(tm.fontBoundingBoxDescent ?? font.px * 0.25);
		m = { w: Math.ceil(tm.width), h: ascent + descent, ascent };
	}
	if (measureCache.size > 2000) measureCache.clear();
	measureCache.set(key, m);
	return m;
}

const glyphCache = new Map();
// Returns { w, h, alpha: Uint8Array } for a text string.
export function textBitmap(text, font) {
	const key = cssFont(font) + '\u0000' + text;
	let g = glyphCache.get(key);
	if (g) return g;
	const m = measureTextPx(text, font);
	const w = Math.max(1, m.w + 2), h = Math.max(1, m.h);
	const ctx = getTextCtx();
	const alpha = new Uint8Array(w * h);
	if (ctx) {
		if (ctx.canvas.width < w || ctx.canvas.height < h) {
			ctx.canvas.width = Math.max(ctx.canvas.width, w);
			ctx.canvas.height = Math.max(ctx.canvas.height, h);
		}
		ctx.clearRect(0, 0, w, h);
		ctx.font = cssFont(font);
		ctx.textBaseline = 'alphabetic';
		ctx.fillStyle = '#fff';
		ctx.fillText(text, 0, m.ascent);
		const d = ctx.getImageData(0, 0, w, h).data;
		for (let i = 0; i < w * h; i++) alpha[i] = d[i * 4 + 3];
	}
	g = { w, h, alpha };
	if (glyphCache.size > 500) glyphCache.clear();
	glyphCache.set(key, g);
	return g;
}

export class Raster {
	constructor(w, h) {
		this.w = w;
		this.h = h;
		this.data = new Uint8ClampedArray(w * h * 4);
		this.u32 = new Uint32Array(this.data.buffer);
		this.clip = null; // {x0,y0,x1,y1} exclusive end
	}

	pack(c, a = 255) {
		return ((a << 24) | (c.b << 16) | (c.g << 8) | c.r) >>> 0;
	}

	setClip(x, y, w, h) {
		this.clip = { x0: Math.max(0, x), y0: Math.max(0, y), x1: Math.min(this.w, x + w), y1: Math.min(this.h, y + h) };
	}
	clearClip() { this.clip = null; }
	_cx0() { return this.clip ? this.clip.x0 : 0; }
	_cy0() { return this.clip ? this.clip.y0 : 0; }
	_cx1() { return this.clip ? this.clip.x1 : this.w; }
	_cy1() { return this.clip ? this.clip.y1 : this.h; }

	fillAll(c) { this.u32.fill(this.pack(c)); }

	// A copy of `tex` tiled over the whole buffer, origin (ox, oy). Cached.
	_tiled(tex, ox = 0, oy = 0) {
		const key = ox + ',' + oy + ',' + this.w + 'x' + this.h;
		if (!tex._tiledCache) tex._tiledCache = new Map();
		let t = tex._tiledCache.get(key);
		if (t) return t;
		const { w, h } = this;
		t = new Uint32Array(w * h);
		const s = tex.u32 || (tex.u32 = new Uint32Array(tex.data.buffer, tex.data.byteOffset, tex.w * tex.h));
		for (let y = 0; y < h; y++) {
			const ty = (((y - oy) % tex.h) + tex.h) % tex.h;
			const row = y * w;
			for (let x = 0; x < w; x++) t[row + x] = s[ty * tex.w + ((((x - ox) % tex.w) + tex.w) % tex.w)] | 0xff000000;
		}
		tex._tiledCache.set(key, t);
		return t;
	}

	// tile an image over the whole buffer (QCanvas background pixmap)
	tileBackground(img) {
		this.u32.set(this._tiled(img));
	}

	_span(y, xa, xb, brush) {
		if (y < this._cy0() || y >= this._cy1()) return;
		xa = Math.max(xa, this._cx0());
		xb = Math.min(xb, this._cx1());
		if (xb <= xa) return;
		const row = y * this.w;
		if (brush.tex) {
			const t = this._tiled(brush.tex, brush.ox || 0, brush.oy || 0);
			this.u32.set(t.subarray(row + xa, row + xb), row + xa);
		} else {
			const p = brush.packed ?? this.pack(brush);
			this.u32.fill(p, row + xa, row + xb);
		}
	}

	fillRegion(region, brush) {
		if (!brush) return;
		for (let i = 0; i < region.rows.length; i++) {
			const row = region.rows[i];
			for (let k = 0; k < row.length; k += 2) this._span(region.y0 + i, row[k], row[k + 1], brush);
		}
	}

	fillPolygon(pts, brush, winding = false) {
		this.fillRegion(polygonRegion(pts, winding), brush);
	}

	fillRect(x, y, w, h, brush) {
		if (!brush) return;
		x = ti(x); y = ti(y);
		for (let yy = y; yy < y + h; yy++) this._span(yy, x, x + w, brush);
	}

	// QPainter::drawEllipse(x, y, w, h) with NoPen
	fillEllipse(rect, brush) {
		if (!brush) return;
		const { x, y, w, h } = rect;
		if (w <= 0 || h <= 0) return;
		const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
		for (let yy = y; yy < y + h; yy++) {
			const dy = (yy + 0.5 - cy) / ry;
			const t = 1 - dy * dy;
			if (t < 0) continue;
			const dx = rx * Math.sqrt(t);
			const xa = Math.ceil(cx - dx - 0.5);
			const xb = Math.floor(cx + dx - 0.5) + 1;
			if (xb > xa) this._span(yy, xa, xb, brush);
		}
	}

	plot(x, y, c, a = 255) {
		if (x < this._cx0() || y < this._cy0() || x >= this._cx1() || y >= this._cy1()) return;
		const i = y * this.w + x;
		if (a >= 255) { this.u32[i] = c.packed ?? this.pack(c); return; }
		if (a <= 0) return;
		const d = this.data, o = i * 4;
		d[o] = d[o] + ((c.r - d[o]) * a) / 255;
		d[o + 1] = d[o + 1] + ((c.g - d[o + 1]) * a) / 255;
		d[o + 2] = d[o + 2] + ((c.b - d[o + 2]) * a) / 255;
	}

	// QPainter::drawLine with a QPen
	line(x1, y1, x2, y2, pen) {
		if (!pen) return;
		x1 = ti(x1); y1 = ti(y1); x2 = ti(x2); y2 = ti(y2);
		const w = pen.width || 0;
		const a = pen.alpha ?? 255; // (browser) a see-through pen: someone else's putter
		if (w <= 1) {
			const dotted = pen.style === 'dot';
			bresenham(x1, y1, x2, y2, (x, y, i) => {
				if (dotted && (i % 3) !== 0) return;
				this.plot(x, y, pen.color, a);
			});
			return;
		}
		const poly = linePolygon(x1, y1, x2, y2, w);
		if (!poly) return;
		if (a >= 255) return this.fillPolygon(poly, pen.color);
		const region = polygonRegion(poly);
		for (let i = 0; i < region.rows.length; i++) {
			const row = region.rows[i];
			for (let k = 0; k < row.length; k += 2) for (let x = row[k]; x < row[k + 1]; x++) this.plot(x, region.y0 + i, pen.color, a);
		}
	}

	// outline of a rectangle (QPainter::drawRect with a pen and NoBrush)
	strokeRect(x, y, w, h, pen) {
		if (!pen || w <= 0 || h <= 0) return;
		const c = pen.color;
		const lw = Math.max(1, pen.width || 1);
		for (let k = 0; k < lw; k++) {
			for (let xx = x; xx < x + w; xx++) { this.plot(xx, y + k, c); this.plot(xx, y + h - 1 - k, c); }
			for (let yy = y; yy < y + h; yy++) { this.plot(x + k, yy, c); this.plot(x + w - 1 - k, yy, c); }
		}
	}

	// per-row runs of fully opaque pixels, cached on the image
	_opaqueRuns(img) {
		if (img._runs && img._runsFor === img.data) return img._runs;
		const runs = new Array(img.h);
		let anyTranslucent = false;
		const s = img.data;
		for (let y = 0; y < img.h; y++) {
			const r = [];
			let start = -1;
			for (let x = 0; x <= img.w; x++) {
				const a = x < img.w ? s[(y * img.w + x) * 4 + 3] : 0;
				if (a === 255) { if (start < 0) start = x; }
				else {
					if (start >= 0) { r.push(start, x); start = -1; }
					if (x < img.w && a > 0) anyTranslucent = true;
				}
			}
			runs[y] = r;
		}
		img._runs = runs;
		img._runsFor = img.data;
		img._translucent = anyTranslucent;
		img.u32 = new Uint32Array(img.data.buffer, img.data.byteOffset, img.w * img.h);
		return runs;
	}

	// alpha-blended image draw; img = {w,h,data RGBA}
	drawImage(img, x, y, alphaMul = 1) {
		x = ti(x); y = ti(y);
		if (alphaMul === 1) {
			const runs = this._opaqueRuns(img);
			if (!img._translucent) {
				const cx0 = this._cx0(), cx1 = this._cx1(), cy0 = this._cy0(), cy1 = this._cy1();
				const y0 = Math.max(y, cy0), y1 = Math.min(y + img.h, cy1);
				for (let yy = y0; yy < y1; yy++) {
					const r = runs[yy - y];
					const srow = (yy - y) * img.w, drow = yy * this.w;
					for (let k = 0; k < r.length; k += 2) {
						const xa = Math.max(x + r[k], cx0), xb = Math.min(x + r[k + 1], cx1);
						if (xb > xa) this.u32.set(img.u32.subarray(srow + xa - x, srow + xb - x), drow + xa);
					}
				}
				return;
			}
		}
		const d = this.data, s = img.data;
		const x0 = Math.max(x, this._cx0()), y0 = Math.max(y, this._cy0());
		const x1 = Math.min(x + img.w, this._cx1()), y1 = Math.min(y + img.h, this._cy1());
		for (let yy = y0; yy < y1; yy++) {
			for (let xx = x0; xx < x1; xx++) {
				const si = ((yy - y) * img.w + (xx - x)) * 4;
				const a = s[si + 3] * alphaMul;
				if (a <= 0) continue;
				const o = (yy * this.w + xx) * 4;
				if (a >= 255) {
					d[o] = s[si]; d[o + 1] = s[si + 1]; d[o + 2] = s[si + 2];
				} else {
					d[o] = d[o] + ((s[si] - d[o]) * a) / 255;
					d[o + 1] = d[o + 1] + ((s[si + 1] - d[o + 1]) * a) / 255;
					d[o + 2] = d[o + 2] + ((s[si + 2] - d[o + 2]) * a) / 255;
				}
			}
		}
	}

	// draw an alpha mask in a solid color
	drawMask(mask, x, y, color) {
		x = ti(x); y = ti(y);
		const d = this.data;
		const x0 = Math.max(x, this._cx0()), y0 = Math.max(y, this._cy0());
		const x1 = Math.min(x + mask.w, this._cx1()), y1 = Math.min(y + mask.h, this._cy1());
		for (let yy = y0; yy < y1; yy++) {
			for (let xx = x0; xx < x1; xx++) {
				const a = mask.alpha[(yy - y) * mask.w + (xx - x)];
				if (!a) continue;
				const o = (yy * this.w + xx) * 4;
				d[o] = d[o] + ((color.r - d[o]) * a) / 255;
				d[o + 1] = d[o + 1] + ((color.g - d[o + 1]) * a) / 255;
				d[o + 2] = d[o + 2] + ((color.b - d[o + 2]) * a) / 255;
			}
		}
	}

	drawText(text, font, x, y, color) {
		if (!text) return;
		const lines = String(text).split('\n');
		let yy = ti(y);
		for (const line of lines) {
			const g = textBitmap(line, font);
			this.drawMask(g, x, yy, color);
			yy += g.h;
		}
	}

	// arc stroke (for the advanced putting StrokeCircle) — angles in 1/16 deg,
	// Qt convention: 0 = 3 o'clock, positive = counter-clockwise.
	arc(x, y, w, h, a16, alen16, pen) {
		if (!pen) return;
		const lw = Math.max(1, pen.width || 1);
		const cx = x + w / 2, cy = y + h / 2;
		const rxo = w / 2 + lw / 2, ryo = h / 2 + lw / 2;
		const rxi = Math.max(0, w / 2 - lw / 2), ryi = Math.max(0, h / 2 - lw / 2);
		const start = (a16 / 16) * Math.PI / 180;
		const len = (alen16 / 16) * Math.PI / 180;
		const full = Math.abs(len) >= Math.PI * 2 - 1e-9;
		const y0 = Math.floor(cy - ryo), y1 = Math.ceil(cy + ryo);
		const x0 = Math.floor(cx - rxo), x1 = Math.ceil(cx + rxo);
		const c = pen.color;
		for (let yy = y0; yy <= y1; yy++) {
			for (let xx = x0; xx <= x1; xx++) {
				const px = xx + 0.5 - cx, py = yy + 0.5 - cy;
				const o = (px * px) / (rxo * rxo) + (py * py) / (ryo * ryo);
				if (o > 1) continue;
				if (rxi > 0 && ryi > 0) {
					const i = (px * px) / (rxi * rxi) + (py * py) / (ryi * ryi);
					if (i < 1) continue;
				}
				if (!full) {
					let ang = Math.atan2(-py, px);
					let rel;
					if (len >= 0) {
						rel = ang - start;
						rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
						if (rel > len) continue;
					} else {
						rel = start - ang;
						rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
						if (rel > -len) continue;
					}
				}
				this.plot(xx, yy, c);
			}
		}
	}

	toImageData() {
		return new ImageData(this.data, this.w, this.h);
	}
}
