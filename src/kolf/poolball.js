// Port of the "poolball" example plugin that shipped with Kolf (objects/poolball).

import { Qt } from '../engine/qcolor.js';
import { ti } from '../engine/geometry.js';
import { Ball, BallState } from './ball.js';

export class PoolBall extends Ball {
	constructor(canvas) {
		super(canvas);
		this.setBrush(Qt.black);
		this.m_number = 1;
	}
	deleteable() { return true; }
	fastAdvance() { return true; }
	number() { return this.m_number; }
	setNumber(n) { this.m_number = n; this.update(); }
	config() { return { kind: 'poolball', item: this }; }
	save(cfg) { cfg.writeEntry('number', this.number()); }
	saveState(db) { db.setPoint({ x: ti(this.x()), y: ti(this.y()) }); }
	load(cfg) { this.setNumber(cfg.readNumEntry('number', 1)); }
	loadState(db) {
		const p = db.point();
		this.move(p.x, p.y);
		this.setVelocity(0, 0);
		this.setState(BallState.Stopped);
	}
	draw(r) {
		// "we should draw the number here" -- it never did
		r.fillEllipse(this.paintRect(), this._brush || Qt.black);
	}
}
