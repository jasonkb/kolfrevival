// Port of Kolf's Floater (floater.h / floater.cpp).

import { QCanvasRectangle, collidesWith, pen } from '../engine/qcanvas.js';
import { light } from '../engine/qcolor.js';
import { Vector } from '../engine/vector.js';
import { ti } from '../engine/geometry.js';
import { Rtti } from './canvasitem.js';
import { Bridge, Wall } from './items.js';
import { centreOver } from './ball.js';

export class FloaterGuide extends Wall {
	constructor(floater, canvas) {
		super(canvas);
		this.floater = floater;
		this.almostDead = false;
	}
	aboutToDelete() {
		if (this.game) this.game.removeItem(this.floater);
		this.aboutToDie();
		this.floater.aboutToDie();
		this.floater.destroy();
		this.almostDead = true;
	}
	aboutToDie() {
		if (this.almostDead) return;
		super.aboutToDie();
	}
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (this.floater) this.floater.reset();
	}
	setPoints(xa, ya, xb, yb) {
		if (Math.abs(xa - xb) > 0 || Math.abs(ya - yb) > 0) {
			super.setPoints(xa, ya, xb, yb);
			if (this.floater) this.floater.reset();
		}
	}
	config() { return this.floater.config(); }
}

export class Floater extends Bridge {
	constructor(rect, canvas) {
		super(rect, canvas);
		this.speedfactor = 16;
		this.speed = 0;
		this.isDeck = true; // (browser) a ball on it rides above the course: see Ball.sweepSolids
		this.wall = null;
		this.setEnabled(true);
		this.noUpdateZ = false;
		this.haventMoved = true;
		this.origin = { x: 0, y: 0 };
		this.vector = new Vector();
		this.firstPoint = { x: 0, y: 0 };
		this.wall = new FloaterGuide(this, canvas);
		this.wall.setPoints(100, 100, 200, 200);
		this.wall.setPen(pen(light(this.wall.pen().color), this.wall.pen().width - 1));
		this.move(this.wall.endPoint().x, this.wall.endPoint().y);

		this.setTopWallVisible(false);
		this.setBotWallVisible(false);
		this.setLeftWallVisible(false);
		this.setRightWallVisible(false);

		this.newSize(this.width(), this.height());
		this.moveBy(0, 0);
		this.setSpeed(0);

		this.editModeChanged(false);
		this.reset();
	}

	configKind() { return 'floater'; }
	collision(ball, id) { Bridge.prototype.collision.call(this, ball, id); return false; }
	loadLast() { return true; }
	moveable() { return false; }
	curSpeed() { return this.speed; }

	setGame(game) {
		super.setGame(game);
		if (this.wall) this.wall.setGame(game);
	}

	editModeChanged(changed) {
		if (!this.wall) return Bridge.prototype.editModeChanged.call(this, changed);
		if (changed) this.wall.editModeChanged(true);
		Bridge.prototype.editModeChanged.call(this, changed);
		this.wall.setVisible(changed);
	}

	advance(phase) {
		if (!this.isEnabled()) return;
		super.advance(phase);
		if (phase === 1 && (this.xVelocity() || this.yVelocity())) {
			if (Vector.fromPoints(this.origin.x, this.origin.y, ti(this.x()), ti(this.y())).magnitude() > this.vector.magnitude()) {
				this.vector.setDirection(this.vector.direction() + Math.PI);
				const sp = this.wall.startPoint(), ep = this.wall.endPoint();
				this.origin = (this.origin.x === sp.x && this.origin.y === sp.y) ? { x: ep.x, y: ep.y } : { x: sp.x, y: sp.y };
				this.setVelocity(-this.xVelocity(), -this.yVelocity());
			}
		}
	}

	// (browser) a ball is wedged between this floater and a fixed wall (see
	// Ball.sweepSolids). A solid platform can't pass through the ball, so it
	// turns back, as at the end of its track; (nx, ny) is the way it's pushing
	// the ball, and if it's already going the other way, there's nothing to do.
	turnBack(nx, ny) {
		if (this.xVelocity() * nx + this.yVelocity() * ny <= 0) return;
		this.reverse();
	}

	// (browser) does this floater's deck, somewhere along its track, pass over
	// (part of) wall w? Then a ball caught between the two isn't crushed: the deck
	// slides under it, as in Kolf, and carries it over the wall.
	passesOver(w) {
		const t = this.wall;
		if (!t) return false;
		const ax = t.startPoint().x + t.x(), ay = t.startPoint().y + t.y();
		const bx = t.endPoint().x + t.x(), by = t.endPoint().y + t.y();
		const sp = w.startPoint(), ep = w.endPoint();
		const wx0 = sp.x + w.x(), wy0 = sp.y + w.y(), wx1 = ep.x + w.x(), wy1 = ep.y + w.y();
		const key = [ax, ay, bx, by, this.width(), this.height(), wx0, wy0, wx1, wy1].join();
		if (!this._over) this._over = new Map();
		if (this._over.get(w)?.key === key) return this._over.get(w).v;
		// the deck's top left goes from A to B; a point q is under it at some t in
		// [0, 1] if, on each axis, A + (B - A) t < q < A + (B - A) t + size (a margin in)
		const m = 2, W = this.width(), H = this.height();
		const span = (q, a, d, size) => {
			// t with a + d t + m < q < a + d t + size - m
			const lo = q - size + m - a, hi = q - m - a;
			if (Math.abs(d) < 1e-9) return lo < 0 && 0 < hi ? [0, 1] : null;
			const t0 = d > 0 ? lo / d : hi / d, t1 = d > 0 ? hi / d : lo / d;
			return [Math.max(0, t0), Math.min(1, t1)];
		};
		let v = false;
		const n = Math.max(2, Math.ceil(Math.hypot(wx1 - wx0, wy1 - wy0)));
		for (let k = 0; k <= n && !v; k++) {
			const qx = wx0 + (wx1 - wx0) * k / n, qy = wy0 + (wy1 - wy0) * k / n;
			const sx = span(qx, ax, bx - ax, W), sy = span(qy, ay, by - ay, H);
			if (sx && sy && Math.max(sx[0], sy[0]) < Math.min(sx[1], sy[1])) v = true;
		}
		this._over.set(w, { key, v });
		return v;
	}

	reverse() {
		this.vector.setDirection(this.vector.direction() + Math.PI);
		const sp = this.wall.startPoint(), ep = this.wall.endPoint();
		this.origin = (this.origin.x === sp.x && this.origin.y === sp.y) ? { x: ep.x, y: ep.y } : { x: sp.x, y: sp.y };
		this.setVelocity(-this.xVelocity(), -this.yVelocity());
	}

	reset() {
		const w = this.wall;
		const start = { x: w.startPoint().x + ti(w.x()), y: w.startPoint().y + ti(w.y()) };
		const end = { x: w.endPoint().x + ti(w.x()), y: w.endPoint().y + ti(w.y()) };
		this.vector = Vector.fromPoints(end.x, end.y, start.x, start.y);
		this.origin = end;
		this.move(this.origin.x, this.origin.y);
		this.setSpeed(this.speed);
	}

	moveableItems() {
		const ret = this.wall.moveableItems().slice();
		ret.push(this.wall);
		ret.push(this.point);
		return ret;
	}

	aboutToDie() {
		if (this.wall) this.wall.setVisible(false);
		Bridge.prototype.aboutToDie.call(this);
		this.setEnabled(false);
		if (this.wall && !this.wall.almostDead) {
			this.wall.aboutToDie();
			this.wall.destroy();
		}
	}

	setSpeed(news) {
		if (!this.wall || news < 0) return;
		this.speed = news;
		if (news === 0) {
			this.setVelocity(0, 0);
			return;
		}
		const factor = this.speed / 3.5;
		this.setVelocity(-Math.cos(this.vector.direction()) * factor, -Math.sin(this.vector.direction()) * factor);
	}

	aboutToSave() {
		this.setVelocity(0, 0);
		this.noUpdateZ = true;
		this.move(this.wall.endPoint().x + this.wall.x(), this.wall.endPoint().y + this.wall.y());
		this.noUpdateZ = false;
	}
	savingDone() { this.setSpeed(this.speed); }

	moveBy(dx, dy) {
		if (!this.isEnabled()) return;

		for (const it of this.collisions(false)) {
			const item = it.isCanvasItem ? it : null;
			if (!this.noUpdateZ && item && item.canBeMovedByOthers()) item.updateZ(this);

			if (it.z() >= this.z()) {
				// (browser, with newPhysics) a ball rides only with its centre on the deck
				const onDeck = it.rtti !== Rtti.Ball || !(this.game && this.game.newPhysics) || centreOver(it, this);
				if (item && item.canBeMovedByOthers() && onDeck && collidesWith(this, it)) {
					if (it.rtti === Rtti.Ball) {
						it.riding = this; // (browser) carried, not rolling: see Ball.sweepSolids
						it.moveBy(dx, dy);
						it.riding = null;
						if (this.game && this.game.hasFocus() && !this.game.isEditing() && this.game.curBall() === it) this.game.ballMoved();
					} else if (it.rtti !== Rtti.Putter) it.moveBy(dx, dy);
				}
			}
		}

		this.point.dontMove();
		this.point.move(this.x() + this.width(), this.y() + this.height());

		// this call must come after we have tested for collisions, otherwise we skip them when saving!
		QCanvasRectangle.prototype.moveBy.call(this, dx, dy);

		// because we don't do Bridge::moveBy();
		this.topWall.move(this.x(), this.y());
		this.botWall.move(this.x(), this.y() - 1);
		this.leftWall.move(this.x(), this.y());
		this.rightWall.move(this.x(), this.y());

		if (this.game && this.game.isEditing()) this.game.updateHighlighter();
	}

	saveState(db) { db.setPoint({ x: ti(this.x()), y: ti(this.y()) }); }
	loadState(db) {
		const p = db.point();
		this.move(p.x, p.y);
	}

	save(cfg) {
		const w = this.wall;
		cfg.writeEntry('speed', this.speed);
		cfg.writeEntry('startPoint', { x: w.startPoint().x + ti(w.x()), y: w.startPoint().y + ti(w.y()) });
		cfg.writeEntry('endPoint', { x: w.endPoint().x + ti(w.x()), y: w.endPoint().y + ti(w.y()) });
		this.doSave(cfg);
	}

	load(cfg) {
		this.move(this.firstPoint.x, this.firstPoint.y);
		const w = this.wall;
		let start = { x: w.startPoint().x + ti(w.x()), y: w.startPoint().y + ti(w.y()) };
		start = cfg.readPointEntry('startPoint', start);
		let end = { x: w.endPoint().x + ti(w.x()), y: w.endPoint().y + ti(w.y()) };
		end = cfg.readPointEntry('endPoint', end);
		w.setPoints(start.x, start.y, end.x, end.y);
		w.move(0, 0);

		this.setSpeed(cfg.readNumEntry('speed', -1));

		this.doLoad(cfg);
		this.reset();
	}

	firstMove(x, y) { this.firstPoint = { x, y }; }
}
