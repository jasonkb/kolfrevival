// Port of Kolf's Ball (ball.h / ball.cpp), KDE 3.5 era.

import { QCanvasEllipse, sortItems } from '../engine/qcanvas.js';
import { PlainText } from './plain.js';
import { Qt } from '../engine/qcolor.js';
import { Vector } from '../engine/vector.js';
import { ti } from '../engine/geometry.js';
import { CanvasItemMixin, Rtti } from './canvasitem.js';
import { appFont } from './fonts.js';

export const BallState = { Rolling: 0, Stopped: 1, Holed: 2 };

// Balls at rest sit at z 1000; each ball that drops in goes just above every
// ball dropped in before it.
let holedSeq = 0;
export function raiseAboveHoled(ball) {
	holedSeq = (holedSeq + 1) % 50000;
	ball.setZ(1001 + holedSeq * 0.001);
}
const INT_MAX = 2147483647;

// Lines::ccw / intersects, as written by Charles Samuels
function ccw(p0x, p0y, p1x, p1y, p2x, p2y) {
	const dx1 = p1x - p0x, dy1 = p1y - p0y;
	const dx2 = p2x - p0x, dy2 = p2y - p0y;
	if (dx1 * dy2 > dy1 * dx2) return +1;
	if (dx1 * dy2 < dy1 * dx2) return -1;
	if ((dx1 * dx2 < 0) || (dy1 * dy2 < 0)) return -1;
	if ((dx1 * dx1 + dy1 * dy1) < (dx2 * dx2 + dy2 * dy2)) return +1;
	return 0;
}

export function linesIntersect(xa1, ya1, xb1, yb1, xa2, ya2, xb2, yb2) {
	return ((ccw(xa1, ya1, xb1, yb1, xa2, ya2) * ccw(xa1, ya1, xb1, yb1, xb2, yb2)) <= 0) &&
		((ccw(xa2, ya2, xb2, yb2, xa1, ya1) * ccw(xa2, ya2, xb2, yb2, xb1, yb1)) <= 0);
}

export class Ball extends CanvasItemMixin(QCanvasEllipse) {
	constructor(canvas) {
		super(canvas, 7, 7);
		this.rtti = Rtti.Ball;
		this.m_doDetect = true;
		this.m_collisionLock = false;
		this.m_beginningOfHole = false;
		this.m_blowUp = false;
		this.blowUpCount = 0;
		this.setPen({ color: Qt.black, width: 0 });
		this.resetSize();
		this.collisionId = 0;
		this.m_addStroke = 0;
		this.m_placeOnGround = false;
		this.m_forceStillGoing = false;
		this.frictionMultiplier = 1.0;
		this.m_vector = new Vector();
		this.oldVector = new Vector();
		this.m_color = Qt.white;
		this.m_moved = false;
		this.label = new PlainText(canvas, '', appFont());
		this.label.setColor(Qt.white);
		this.label.setVisible(false);

		this.setState(BallState.Stopped);
		this.label.setZ(this.z() - 0.1);
	}

	aboutToDie() {
		this.label.destroy();
	}

	resetSize() { this.setSize(7, 7); }

	currentState() { return this.state; }
	curState() { return this.state; }
	setState(newState) {
		// (browser) the latest ball into the cup lies on top of the ones already there
		if (newState === BallState.Holed && this.state !== BallState.Holed) raiseAboveHoled(this);
		this.state = newState;
		if (this.state === BallState.Stopped) this.setZ(1000);
		else this.setBeginningOfHole(false);
	}

	color() { return this.m_color; }
	setColor(c) { this.m_color = c; this.setBrush(c); }

	setMoved(y) { this.m_moved = y; }
	moved() { return this.m_moved; }
	setBlowUp(y) { this.m_blowUp = y; this.blowUpCount = 0; }
	blowUp() { return this.m_blowUp; }
	setFrictionMultiplier(n) { this.frictionMultiplier = n; }

	addStroke() { return this.m_addStroke; }
	setAddStroke(n) { this.m_addStroke = n; }
	placeOnGround() { return this.m_placeOnGround; }
	placeOnGroundVector() { return this.oldVector; }
	setPlaceOnGround(yes) { this.m_placeOnGround = yes; this.oldVector = this.m_vector.clone(); }

	beginningOfHole() { return this.m_beginningOfHole; }
	setBeginningOfHole(y) { this.m_beginningOfHole = y; }
	forceStillGoing() { return this.m_forceStillGoing; }
	setForceStillGoing(y) { this.m_forceStillGoing = y; }

	curVector() { return this.m_vector.clone(); }

	collisionLock() { return this.m_collisionLock; }
	setCollisionLock(y) { this.m_collisionLock = y; }
	fastAdvanceDone() { this.setCollisionLock(false); }

	setDoDetect(y) { this.m_doDetect = y; }
	doDetect() { return this.m_doDetect; }

	deleteable() { return false; }
	canBeMovedByOthers() { return true; }

	advance(phase) {
		// not used anymore; can be used to make ball wobble
		if (phase === 1 && this.m_blowUp) {
			if (this.blowUpCount >= 50) {
				this.setBlowUp(false);
				this.resetSize();
				return;
			}
			const diff = 8;
			const width = 6 + Math.random() * diff;
			const height = 6 + Math.random() * diff;
			this.setSize(width, height);
			this.blowUpCount++;
		}
	}

	friction() {
		if (this.state === BallState.Stopped || this.state === BallState.Holed || !this.isVisible()) {
			this.setVelocity(0, 0);
			return;
		}
		const subtractAmount = 0.027 * this.frictionMultiplier;
		if (this.m_vector.magnitude() <= subtractAmount) {
			this.state = BallState.Stopped;
			this.setVelocity(0, 0);
			this.game.timeout();
			return;
		}
		this.m_vector.setMagnitude(this.m_vector.magnitude() - subtractAmount);
		this.setVector(this.m_vector);
		this.frictionMultiplier = 1.0;
	}

	setVelocity(vx, vy) {
		super.setVelocity(vx, vy);
		if (vx === 0 && vy === 0) {
			this.m_vector.setDirection(0);
			this.m_vector.setMagnitude(0);
			return;
		}
		const ballAngle = Math.atan2(-vy, vx);
		this.m_vector.setDirection(ballAngle);
		this.m_vector.setMagnitude(Math.sqrt(vx * vx + vy * vy));
	}

	setVector(newVector) {
		this.m_vector = newVector.clone();
		if (newVector.magnitude() === 0) {
			this.setVelocity(0, 0);
			return;
		}
		QCanvasEllipse.prototype.setVelocity.call(this,
			Math.cos(newVector.direction()) * newVector.magnitude(),
			-Math.sin(newVector.direction()) * newVector.magnitude());
	}

	moveBy(dx, dy) {
		const oldx = this.x(), oldy = this.y();
		super.moveBy(dx, dy);

		if (this.game && !this.game.isPaused()) this.collisionDetect(oldx, oldy);

		if ((dx || dy) && this.game && this.game.curBall() === this) this.game.ballMoved();

		this.label.move(this.x() + this.width(), this.y() + this.height());
	}

	doAdvance() {
		QCanvasEllipse.prototype.advance.call(this, 1);
	}

	collisionDetect(oldx, oldy) {
		if (!this.isVisible() || this.state === BallState.Holed || !this.m_doDetect) return;

		if (this.collisionId >= INT_MAX - 1) this.collisionId = 0;
		else this.collisionId++;

		// every other time, do friction
		if ((this.collisionId % 2) && !(this.xVelocity() === 0 && this.yVelocity() === 0)) this.friction();

		const minSpeed = 0.06;

		const list = sortItems(this.collisions(true));

		let jump = 'none'; // 'end' | 'wallCheck'
		let doTerrain = true;

		outer:
		for (let idx = 0; idx < list.length; idx++) {
			const item = list[idx];

			if (item.rtti === Rtti.NoCollision || item.rtti === Rtti.Putter) continue;

			if (item.rtti === this.rtti && !this.m_collisionLock) {
				// it's one of our own kind, a ball
				const oball = item;
				if (!oball.isCanvasItem || oball.collisionLock()) continue;
				oball.setCollisionLock(true);

				if ((oball.x() - this.x() !== 0 && oball.y() - this.y() !== 0) && this.state === BallState.Rolling && oball.curState() !== BallState.Holed) {
					this.m_collisionLock = true;
					// move this ball to where it was barely touching
					const ballAngle = this.m_vector.direction();
					let guard = 0;
					while (this.collisions(true).includes(item) && guard++ < 2000)
						this.move(this.x() - Math.cos(ballAngle) / 2.0, this.y() + Math.sin(ballAngle) / 2.0);

					// make a 2 pixel separation
					this.move(this.x() - 2 * Math.cos(ballAngle), this.y() + 2 * Math.sin(ballAngle));

					const bvector = oball.curVector();
					this.m_vector.subEq(bvector);

					let unit1 = Vector.fromPoints(ti(this.x()), ti(this.y()), ti(oball.x()), ti(oball.y()));
					unit1 = unit1.unit();

					const unit2 = this.m_vector.unit();

					const cos = unit1.dot(unit2);

					// (browser addition) the two balls click
					// together, as loud as the head-on part of their closing speed
					this.playSound('clack', 1, { speed: Math.abs(this.m_vector.magnitude() * cos), x: (this.x() + oball.x()) / 2 });

					unit1.mulEq(this.m_vector.magnitude() * cos);
					this.m_vector.subEq(unit1);
					this.m_vector.addEq(bvector);

					bvector.addEq(unit1);

					oball.setVector(bvector);
					this.setVector(this.m_vector);

					oball.setState(BallState.Rolling);
					this.setState(BallState.Rolling);

					oball.doAdvance();
				}

				continue;
			} else if (item.rtti === Rtti.WallPoint) {
				// gather the rest of the wall points we are on
				const points = [];
				for (let p = idx; p < list.length; p++) {
					if (list[p].rtti === Rtti.WallPoint) points.unshift(list[p]);
				}

				let finalPoint = null;
				let leastAngleDifference = 9999;

				for (const iterpoint of points) {
					const parentWall = iterpoint.parentWall();
					const qpx = ti(iterpoint.x() + parentWall.x()), qpy = ti(iterpoint.y() + parentWall.y());
					const sp = parentWall.startPoint(), ep = parentWall.endPoint();
					const isStart = sp.x === qpx && sp.y === qpy;
					const ox = (isStart ? ep.x : sp.x) + ti(parentWall.x());
					const oy = (isStart ? ep.y : sp.y) + ti(parentWall.y());

					// vector of wall
					const v = Vector.fromPoints(qpx, qpy, ox, oy);

					const ourDir = this.m_vector.direction();
					const wallDir = Math.PI - v.direction();

					const angleDifference = Math.abs(Math.PI - Math.abs(ourDir - wallDir));

					if (angleDifference < leastAngleDifference) {
						leastAngleDifference = angleDifference;
						finalPoint = iterpoint;
					}
				}

				if (!finalPoint) continue;

				finalPoint.collision(this, this.collisionId);

				jump = 'end';
				break outer;
			}

			if (!this.isVisible() || this.state === BallState.Holed) return;

			if (item.isCanvasItem) {
				if (!item.terrainCollisions()) {
					if (!item.collision(this, this.collisionId)) {
						if (item.vStrut() || item.rtti === Rtti.Wall) jump = 'end';
						else jump = 'wallCheck';
						break outer;
					}
				}
				break;
			}
		}

		if (jump === 'none' && doTerrain) {
			for (const citem of list) {
				if (citem.isCanvasItem && citem.terrainCollisions()) {
					if (!citem.collision(this, this.collisionId)) break;
				}
			}
		}

		if (jump !== 'end') {
			// Charles's smart wall check: did I go through a wall?
			const items = this.game ? this.game.canvas().allItems() : [];
			for (const wall of items) {
				if (wall.rtti !== Rtti.Wall) continue;
				if (!wall.isVisible()) continue;
				const sp = wall.startPoint(), ep = wall.endPoint();
				if (linesIntersect(
					sp.x + wall.x(), sp.y + wall.y(),
					ep.x + wall.x(), ep.y + wall.y(),
					oldx, oldy, this.x(), this.y())) {
					wall.collision(this, this.collisionId);
					break;
				}
			}
		}

		// end:
		if (this.m_vector.magnitude() < minSpeed && this.m_vector.magnitude()) {
			this.setVelocity(0, 0);
			this.setState(BallState.Stopped);
		}
	}

	showInfo() { this.label.setVisible(this.isVisible()); }
	hideInfo() { this.label.setVisible(false); }
	setName(name) { this.label.setText(name); }

	setCanvas(c) {
		super.setCanvas(c);
		this.label.setCanvas(c);
	}

	setVisible(yes) {
		super.setVisible(yes);
		this.label.setVisible(yes && !!this.game && this.game.isInfoShowing());
	}

	draw(r) {
		r.fillEllipse(this.paintRect(), this._brush || this.m_color);
	}
}
