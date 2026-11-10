// A faithful-enough emulation of Qt 3's QCanvas, the 2D scene graph Kolf was
// built on. What matters for gameplay feel is reproduced exactly:
//  - items are invisible until shown; only visible items collide
//  - collisions are tested where an item WILL be after its next velocity
//    step (areaPointsAdvanced), using region (pixel) intersection
//  - two full circles collide by centre distance <= (w1+w2)/2 (integer div)
//  - QCanvasItemList::sort() orders by z descending, ties by "pointer"
//    (we use creation order as a stand-in for heap addresses)
//  - collision candidates are limited to items sharing a 16px chunk inside
//    the canvas bounds
//  - QCanvas::advance() calls advance(0) then advance(1) on animated items

import {
	makeEllipse, translatePoints, boundingRectOf, polygonRegion, rectRegion,
	regionsIntersect, rectsIntersect, ti, EMPTY_REGION,
} from './geometry.js';
import { Qt } from './qcolor.js';

let SEQ = 0;
// creation counter; items made later have a larger seq
export function lastSeq() { return SEQ; }

export const NoPen = null;

export function pen(color, width = 0, style = 'solid') {
	return { color, width, style };
}

export class QCanvas {
	constructor(width, height) {
		this.w = width;
		this.h = height;
		this.chunkSize = 16;
		this.items = new Set();
		this.anim = new Set();
		this.backgroundPixmap = null;
		this.backgroundColor = Qt.white;
		this.dirty = true;
	}
	width() { return this.w; }
	height() { return this.h; }
	rect() { return { x: 0, y: 0, w: this.w, h: this.h }; }
	rectContains(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
	addItem(i) { this.items.add(i); }
	removeItem(i) { this.items.delete(i); this.anim.delete(i); }
	addAnimation(i) { this.anim.add(i); }
	removeAnimation(i) { this.anim.delete(i); }
	allItems() { return [...this.items]; }
	update() { this.dirty = true; }

	advance() {
		const list = [...this.anim];
		for (const i of list) if (this.anim.has(i)) i.advance(0);
		for (const i of list) if (this.anim.has(i)) i.advance(1);
		this.dirty = true;
	}

	// Chunk rectangle of an item (clipped to canvas), or null.
	// QCanvasItem::chunks() is empty for invisible items, but
	// QCanvasPolygonalItem::chunks() (non-rectangles) ignores visibility, so an
	// invisible ball still sees what it overlaps when it asks.
	chunkRect(item, asking = false) {
		if (!item.isVisible() && !(asking && item.isPolygonal && !item.isRect)) return null;
		const br = item.boundingRect();
		let x0 = Math.max(br.x, 0), y0 = Math.max(br.y, 0);
		let x1 = Math.min(br.x + br.w - 1, this.w - 1), y1 = Math.min(br.y + br.h - 1, this.h - 1);
		if (x1 < x0 || y1 < y0) return null;
		const cs = this.chunkSize;
		return { cx0: Math.floor(x0 / cs), cy0: Math.floor(y0 / cs), cx1: Math.floor(x1 / cs), cy1: Math.floor(y1 / cs) };
	}

	collisionsOf(item, exact) {
		const mine = this.chunkRect(item, true);
		const result = [];
		if (!mine) return result;
		for (const g of this.items) {
			if (g === item || !g._vis) continue;
			const c = g._chunkRect();
			if (!c) continue;
			if (c.cx1 < mine.cx0 || mine.cx1 < c.cx0 || c.cy1 < mine.cy0 || mine.cy1 < c.cy0) continue;
			if (!exact || collidesWith(item, g)) result.push(g);
		}
		return result;
	}

	// QCanvas::collisions(QPoint) -> sorted
	collisionsAt(x, y) {
		const probe = new QCanvasRectangle(null, x, y, 1, 1);
		probe.canvas = this;
		probe.setPen(NoPen);
		probe._vis = true;
		const l = this.collisionsOf(probe, true);
		sortItems(l);
		return l;
	}
}

// QCanvasItemList::sort(): highest z first; same z ordered by identity.
export function sortItems(list) {
	list.sort((a, b) => {
		if (a._z !== b._z) return b._z - a._z;
		return b.seq - a.seq;
	});
	return list;
}

export class QCanvasItem {
	constructor(canvas) {
		this.seq = ++SEQ;
		this.canvas = canvas;
		this._x = 0;
		this._y = 0;
		this._z = 0;
		this._vis = false;
		this._ena = false;
		this.ext = false;
		this.vx = 0;
		this.vy = 0;
		this.ani = false;
		this._gv = 0;
		this._cache = null;
		this.rtti = 0;
		if (canvas) canvas.addItem(this);
	}

	// geometry changed: drop caches
	changed() {
		this._gv++;
		this._cache = null;
		if (this.canvas) this.canvas.dirty = true;
	}
	_c() {
		if (!this._cache) this._cache = {};
		return this._cache;
	}

	x() { return this._x; }
	y() { return this._y; }
	z() { return this._z; }
	setZ(z) { this._z = z; if (this.canvas) this.canvas.dirty = true; }

	moveBy(dx, dy) {
		if (dx || dy) {
			this._x += dx;
			this._y += dy;
			this.changed();
		}
	}
	move(x, y) { this.moveBy(x - this._x, y - this._y); }
	setX(x) { this.move(x, this._y); }
	setY(y) { this.move(this._x, y); }

	setAnimated(y) {
		y = !!y;
		if (y !== this.ani) {
			this.ani = y;
			if (!this.canvas) return;
			if (y) this.canvas.addAnimation(this);
			else this.canvas.removeAnimation(this);
		}
	}
	animated() { return this.ani; }

	setVelocity(vx, vy) {
		if (this.ext || vx !== 0 || vy !== 0) {
			if (!this.ani) this.setAnimated(true);
			this.ext = true;
			this.vx = vx;
			this.vy = vy;
		}
	}
	setXVelocity(vx) { this.setVelocity(vx, this.yVelocity()); }
	setYVelocity(vy) { this.setVelocity(this.xVelocity(), vy); }
	xVelocity() { return this.ext ? this.vx : 0; }
	yVelocity() { return this.ext ? this.vy : 0; }

	advance(phase) {
		if (this.ext && phase === 1) this.moveBy(this.vx, this.vy);
	}

	setVisible(yes) {
		yes = !!yes;
		if (this._vis !== yes) {
			this._vis = yes;
			if (this.canvas) this.canvas.dirty = true;
		}
	}
	show() { this.setVisible(true); }
	hide() { this.setVisible(false); }
	isVisible() { return this._vis; }

	setEnabled(yes) { this._ena = !!yes; }
	isEnabled() { return this._ena; }

	setCanvas(c) {
		if (this.canvas === c) return;
		if (this.canvas) this.canvas.removeItem(this);
		this.canvas = c;
		if (c) {
			c.addItem(this);
			if (this.ani) c.addAnimation(this);
		}
	}

	// remove from canvas ("delete")
	destroy() {
		if (this.canvas) this.canvas.removeItem(this);
		this._vis = false;
		this._dead = true;
	}

	update() { if (this.canvas) this.canvas.dirty = true; }

	_advOffset() {
		return [ti(this._x + this.xVelocity()) - ti(this._x), ti(this._y + this.yVelocity()) - ti(this._y)];
	}

	boundingRect() { return { x: ti(this._x), y: ti(this._y), w: 0, h: 0 }; }
	boundingRectAdvanced() {
		const [dx, dy] = this._advOffset();
		const r = this.boundingRect();
		return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
	}

	_chunkRect() {
		const c = this._c();
		if (c.chunk === undefined) c.chunk = this.canvas ? this.canvas.chunkRect(this) : null;
		return c.chunk;
	}

	collisions(exact) {
		if (!this.canvas) return [];
		return this.canvas.collisionsOf(this, exact);
	}
	collidesWithItem(other) { return collidesWith(this, other); }

	// kinds for the collision double dispatch
	get isPolygonal() { return false; }
	get isRect() { return false; }
	get isEllipse() { return false; }
	get isText() { return false; }
	get noCollide() { return false; }

	draw(/* raster */) {}
}

export class QCanvasPolygonalItem extends QCanvasItem {
	constructor(canvas) {
		super(canvas);
		this._pen = pen(Qt.black, 0);
		this._brush = null;
	}
	get isPolygonal() { return true; }
	setPen(p) { this._pen = p; this.changed(); }
	pen() { return this._pen; }
	penWidth() { return this._pen ? this._pen.width : 0; }
	setBrush(b) { this._brush = b; if (this.canvas) this.canvas.dirty = true; }
	brush() { return this._brush; }
	areaPoints() { return []; }
	cachedAreaPoints() {
		const c = this._c();
		if (!c.area) c.area = this.areaPoints();
		return c.area;
	}
	areaPointsAdvanced() {
		const [dx, dy] = this._advOffset();
		return translatePoints(this.cachedAreaPoints(), dx, dy);
	}
	boundingRect() {
		const c = this._c();
		if (!c.br) c.br = boundingRectOf(this.cachedAreaPoints());
		return c.br;
	}
	// region of the advanced area, cached by offset
	regionAdvanced(winding) {
		const [dx, dy] = this._advOffset();
		const c = this._c();
		const key = (winding ? 'w' : 'e') + dx + ',' + dy;
		if (!c.reg) c.reg = {};
		let r = c.reg[key];
		if (!r) {
			r = polygonRegion(translatePoints(this.cachedAreaPoints(), dx, dy), winding);
			c.reg[key] = r;
		}
		return r;
	}
}

export class QCanvasRectangle extends QCanvasPolygonalItem {
	constructor(canvas, x = 0, y = 0, w = 32, h = 32) {
		super(canvas);
		this.w = w;
		this.h = h;
		if (x || y) { this._x = x; this._y = y; }
	}
	get isRect() { return true; }
	width() { return this.w; }
	height() { return this.h; }
	setSize(w, h) {
		w = ti(w); h = ti(h);
		if (this.w !== w || this.h !== h) {
			this.w = w;
			this.h = h;
			this.changed();
		}
	}
	areaPoints() {
		let pw = this._pen ? ti((this._pen.width + 1) / 2) : 0;
		if (this._pen && pw < 1) pw = 1;
		if (!this._pen) pw = 0;
		const x0 = ti(this._x) - pw, y0 = ti(this._y) - pw;
		return [x0, y0, x0 + this.w + pw * 2, y0, x0 + this.w + pw * 2, y0 + this.h + pw * 2, x0, y0 + this.h + pw * 2];
	}
	// QCanvasRectangle::rect() -> integer x,y,w,h
	rectXYWH() { return { x: ti(this._x), y: ti(this._y), w: this.w, h: this.h }; }
	// Rectangles use QCanvasItem::chunks() on boundingRect (areaPoints based)
}

export class QCanvasEllipse extends QCanvasPolygonalItem {
	constructor(canvas, w = 32, h = 32) {
		super(canvas);
		this.w = w;
		this.h = h;
	}
	get isEllipse() { return true; }
	width() { return this.w; }
	height() { return this.h; }
	setSize(w, h) {
		w = ti(w); h = ti(h);
		if (this.w !== w || this.h !== h) {
			this.w = w;
			this.h = h;
			this.changed();
		}
	}
	areaPoints() {
		const pts = makeEllipse(ti(this._x - this.w / 2.0 + 0.5) - 1, ti(this._y - this.h / 2.0 + 0.5) - 1, this.w + 3, this.h + 3);
		pts.push(ti(this._x), ti(this._y));
		return pts;
	}
	// the rectangle actually painted by QCanvasEllipse::drawShape
	paintRect() {
		return { x: ti(this._x - this.w / 2.0 + 0.5), y: ti(this._y - this.h / 2.0 + 0.5), w: this.w, h: this.h };
	}
}

export class QCanvasLine extends QCanvasPolygonalItem {
	constructor(canvas) {
		super(canvas);
		this.x1 = 0; this.y1 = 0; this.x2 = 0; this.y2 = 0;
	}
	setPoints(xa, ya, xb, yb) {
		xa = ti(xa); ya = ti(ya); xb = ti(xb); yb = ti(yb);
		if (this.x1 !== xa || this.x2 !== xb || this.y1 !== ya || this.y2 !== yb) {
			this.x1 = xa; this.y1 = ya; this.x2 = xb; this.y2 = yb;
			this.changed();
		}
	}
	startPoint() { return { x: this.x1, y: this.y1 }; }
	endPoint() { return { x: this.x2, y: this.y2 }; }
	areaPoints() {
		const p = new Array(8);
		const xi = ti(this._x), yi = ti(this._y);
		let pw = this.penWidth();
		const x1 = this.x1, x2 = this.x2, y1 = this.y1, y2 = this.y2;
		const dx = Math.abs(x1 - x2), dy = Math.abs(y1 - y2);
		pw = ti(pw * 4 / 3) + 2;
		const px = x1 < x2 ? -pw : pw;
		const py = y1 < y2 ? -pw : pw;
		const set = (i, x, y) => { p[i * 2] = x; p[i * 2 + 1] = y; };
		if (dx && dy && (dx > dy ? (ti(dx * 2 / dy) <= 2) : (ti(dy * 2 / dx) <= 2))) {
			if (px === py) {
				set(0, x1 + xi, y1 + yi + py);
				set(1, x2 + xi - px, y2 + yi);
				set(2, x2 + xi, y2 + yi - py);
				set(3, x1 + xi + px, y1 + yi);
			} else {
				set(0, x1 + xi + px, y1 + yi);
				set(1, x2 + xi, y2 + yi - py);
				set(2, x2 + xi - px, y2 + yi);
				set(3, x1 + xi, y1 + yi + py);
			}
		} else if (dx > dy) {
			set(0, x1 + xi + px, y1 + yi + py);
			set(1, x2 + xi - px, y2 + yi + py);
			set(2, x2 + xi - px, y2 + yi - py);
			set(3, x1 + xi + px, y1 + yi - py);
		} else {
			set(0, x1 + xi + px, y1 + yi + py);
			set(1, x2 + xi + px, y2 + yi - py);
			set(2, x2 + xi - px, y2 + yi - py);
			set(3, x1 + xi - px, y1 + yi + py);
		}
		return p;
	}
}

export class QCanvasPolygon extends QCanvasPolygonalItem {
	constructor(canvas) { super(canvas); this.poly = []; }
	setPoints(pts) { this.poly = pts.slice(); this.changed(); }
	areaPoints() { return translatePoints(this.poly, ti(this._x), ti(this._y)); }
}

// Text item. Rendering is done by the raster backend using the font spec.
export class QCanvasText extends QCanvasItem {
	constructor(canvas, text = '', font = null) {
		super(canvas);
		this._text = text;
		this._font = font || { px: 12, bold: false };
		this._color = Qt.black;
	}
	get isText() { return true; }
	setText(t) { this._text = String(t ?? ''); this.changed(); }
	text() { return this._text; }
	setFont(f) { this._font = f; this.changed(); }
	font() { return this._font; }
	setColor(c) { this._color = c; this.update(); }
	color() { return this._color; }
	boundingRect() {
		const c = this._c();
		if (!c.br) {
			const m = measureText(this._text, this._font);
			c.br = { x: ti(this._x), y: ti(this._y), w: m.w, h: m.h };
		}
		return c.br;
	}
}

// Text measurement hook, set by the renderer (needs a 2D context).
let measureImpl = (text, font) => ({ w: text.length * Math.round(font.px * 0.6), h: Math.round(font.px * 1.2) });
export function setTextMeasurer(fn) { measureImpl = fn; }
export function measureText(text, font) { return measureImpl(text, font); }

// collision_double_dispatch from qcanvas.cpp. `a` is the item asking, `b`
// the candidate (a->collidesWith(b) -> b->collidesWith(a's kinds)).
export function collidesWith(a, b) {
	if (a.noCollide || b.noCollide) return false;
	return dispatch(a, b);
}

function dispatch(i1, i2) {
	const r1 = i1.isRect, t1 = i1.isText, r2 = i2.isRect, t2 = i2.isText;
	const e1 = i1.isEllipse, e2 = i2.isEllipse;
	const p1 = i1.isPolygonal, p2 = i2.isPolygonal;
	if ((r1 || t1) && (r2 || t2)) {
		return rectsIntersect(i1.boundingRectAdvanced(), i2.boundingRectAdvanced());
	} else if (e1 && e2 && i1.w === i1.h && i2.w === i2.h) {
		// note Qt's bug: e1's velocity on both sides cancels out
		const xd = i1._x - i2._x;
		const yd = i1._y - i2._y;
		const rd = ti((i1.w + i2.w) / 2);
		return xd * xd + yd * yd <= rd * rd;
	} else if (p1 && (p2 || t2)) {
		const ra = i1.regionAdvanced(false);
		let rb;
		if (p2) rb = i2.regionAdvanced(true);
		else {
			const br = i2.boundingRectAdvanced();
			rb = rectRegion(br.x, br.y, br.w, br.h);
		}
		return regionsIntersect(ra, rb);
	} else if (p2 && t1) {
		return dispatch(i2, i1);
	}
	return false;
}

export { EMPTY_REGION };
