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

// ---- (browser) solid walls and round balls ---------------------------------
// Kolf bounced a ball off a wall by mirroring its direction whenever the two
// overlapped in a frame, without moving the ball back out, and then ignored that
// wall for a few frames so it wouldn't bounce twice. In a corner the ball could
// meet the second wall during that pause, or overlap both at once, and slip
// through. Here, with game.newPhysics, each frame's path is swept against every
// wall as a solid segment with round ends: the ball stops exactly where it
// first touches, bounces off the true surface (an end's own round normal at a
// corner), and goes on for the rest of the frame, so a ball driven into a box
// corner comes back out off both walls. Balls meet as discs at the instant
// they touch and trade momentum along the line between their centres.
//
// A floater is a platform riding above the course. A ball on its deck goes
// over the walls below (carried across them, or rolling); only the floater's
// own walls stop it, and to a ball riding along they stand still, so it bounces
// off them as off any wall. A ball on the ground meets the floater's walls as
// moving walls, and their motion goes into the bounce.
export const BALL_R = 3.5;

// (browser, with newPhysics) is the ball's centre over this water, sand, bridge,
// sign, windmill or floater, as it's painted? (Kolf took a ball onto one as soon
// as its edge touched, and into water or sand with its centre a pixel and a half
// outside, in the lip that its collision outline adds round an ellipse)
export function centreOver(ball, item) {
	const x = ball.x(), y = ball.y();
	if (item.isEllipse) {
		const r = item.paintRect(), a = r.w / 2, b = r.h / 2;
		const dx = (x - r.x - a) / a, dy = (y - r.y - b) / b;
		return dx * dx + dy * dy <= 1;
	}
	return x >= item.x() && x <= item.x() + item.width() && y >= item.y() && y <= item.y() + item.height();
}
const BALL_E = 0.9; // golf ball on golf ball: nearly elastic
const SKIN = 0.01;

// first t in [0,1] at which a point moving S -> S+d comes within R of segment AB
function sweepCapsule(sx, sy, dx, dy, ax, ay, bx, by, R) {
	let best = null;
	const lx = bx - ax, ly = by - ay;
	const len = Math.hypot(lx, ly);
	if (len > 1e-9) {
		const ux = lx / len, uy = ly / len;
		let nx = -uy, ny = ux;
		let d0 = (sx - ax) * nx + (sy - ay) * ny;
		if (d0 < 0) { nx = -nx; ny = -ny; d0 = -d0; }
		const rate = dx * nx + dy * ny;
		if (rate < 0 && d0 >= R) {
			const t = (d0 - R) / -rate;
			if (t <= 1) {
				const proj = (sx + dx * t - ax) * ux + (sy + dy * t - ay) * uy;
				if (proj >= 0 && proj <= len) best = { t, nx, ny };
			}
		}
	}
	for (const [cx, cy] of [[ax, ay], [bx, by]]) {
		const hit = sweepCircle(sx, sy, dx, dy, cx, cy, R);
		if (hit && (!best || hit.t < best.t)) best = hit;
	}
	return best;
}
// first t in [0,1] at which a point moving S -> S+d comes within R of C
function sweepCircle(sx, sy, dx, dy, cx, cy, R) {
	const fx = sx - cx, fy = sy - cy;
	const c = fx * fx + fy * fy - R * R;
	if (c < 0) return null; // already inside: see overlap()
	const a = dx * dx + dy * dy;
	if (a < 1e-12) return null;
	const b = 2 * (fx * dx + fy * dy);
	if (b >= 0) return null; // not closing in
	const disc = b * b - 4 * a * c;
	if (disc < 0) return null;
	const t = (-b - Math.sqrt(disc)) / (2 * a);
	if (t < 0 || t > 1) return null;
	const px = sx + dx * t, py = sy + dy * t;
	const m = Math.hypot(px - cx, py - cy) || 1;
	return { t, nx: (px - cx) / m, ny: (py - cy) / m };
}
// how far a point P is inside R of segment AB, and which way is out
function overlapSegment(px, py, ax, ay, bx, by, R, dx, dy) {
	const lx = bx - ax, ly = by - ay;
	const l2 = lx * lx + ly * ly;
	let k = l2 > 1e-12 ? ((px - ax) * lx + (py - ay) * ly) / l2 : 0;
	k = Math.max(0, Math.min(1, k));
	const cx = ax + lx * k, cy = ay + ly * k;
	let ox = px - cx, oy = py - cy;
	const dist = Math.hypot(ox, oy);
	if (dist >= R - 1e-9) return null;
	if (dist > 1e-9) { ox /= dist; oy /= dist; } else {
		// dead on the line: out the way we came from
		const m = Math.hypot(dx, dy);
		if (m > 1e-9) { ox = -dx / m; oy = -dy / m; } else if (l2 > 1e-12) { const l = Math.sqrt(l2); ox = -ly / l; oy = lx / l; } else { ox = 0; oy = -1; }
	}
	return { depth: R - dist, nx: ox, ny: oy };
}
// a wall's velocity (windmill guards move; so do a floater's walls), in the
// ball's units: a ball moves every 11 ms physics tick, but walls move on the
// canvas's advance, every other tick, so a wall covers half its velocity per tick
function wallVel(w) {
	const c = w.carrier && w.carrier.xVelocity ? w.carrier : w;
	return [c.xVelocity() / 2, c.yVelocity() / 2];
}
// what moves a moving wall: a floater moves its sides; a windmill's guard moves itself
const mover = (w) => (w.carrier && w.carrier.xVelocity ? w.carrier : w);
function wallRadius(w) {
	// Kolf's walls collide over a band 2 px wide whatever their pen; a thicker
	// pen (the windmill's guard) is that much more solid
	const pw = w.pen ? w.pen().width : 3;
	return Math.max(1, pw / 2 - 0.5);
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

		const solid = !!(this.game && this.game.newPhysics);
		if (solid) {
			this.sweepSolids(oldx, oldy);
			if (!this.isVisible() || this.state === BallState.Holed) return;
		}

		const list = sortItems(this.collisions(true));

		let jump = 'none'; // 'end' | 'wallCheck'
		let doTerrain = true;

		outer:
		for (let idx = 0; idx < list.length; idx++) {
			const item = list[idx];

			if (item.rtti === Rtti.NoCollision || item.rtti === Rtti.Putter) continue;
			// (walls and other balls were handled by sweepSolids)
			if (solid && (item.rtti === this.rtti || item.rtti === Rtti.Wall || item.rtti === Rtti.WallPoint)) continue;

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

			// (browser) water, sand, a bridge or a floater only under the ball's centre:
			// with just its edge over one, it's on whatever is below
			if (solid && item.isSurface && !centreOver(this, item)) continue;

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

		if (jump !== 'end' && !solid) {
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

		// end: (with solid walls, a ball can also be brought to a dead stop, wedged
		// between a moving wall and a fixed one; Kolf's test skipped a ball at exactly
		// 0, which then stayed Rolling and the shot never ended)
		if (this.m_vector.magnitude() < minSpeed && (this.m_vector.magnitude() || (solid && this.state === BallState.Rolling))) {
			this.setVelocity(0, 0);
			this.setState(BallState.Stopped);
		}
	}

	// (browser) move without setting off collision detection again
	placeAt(x, y) {
		const dx = x - this.x(), dy = y - this.y();
		if (!dx && !dy) return;
		QCanvasEllipse.prototype.moveBy.call(this, dx, dy);
		if (this.game && this.game.curBall() === this) this.game.ballMoved();
		this.label.move(this.x() + this.width(), this.y() + this.height());
	}

	// (browser) this frame's path, from (oldx, oldy) to here, against every wall
	// and ball; see the note at the top of this file
	sweepSolids(oldx, oldy) {
		const items = this.game.canvas().allItems();
		// on a floater's deck? (the topmost one under the ball's centre)
		let deck = null;
		for (const it of items) {
			if (!it.isDeck || !it.isVisible() || (deck && deck.z() > it.z())) continue;
			if (oldx >= it.x() && oldx <= it.x() + it.width() && oldy >= it.y() && oldy <= it.y() + it.height()) deck = it;
		}
		// carried along by it, with everything else on it: nothing moved relative to anything
		if (deck && this.riding === deck) return;
		const walls = [], balls = [];
		for (const it of items) {
			if (it === this || !it.isVisible()) continue;
			if (it.rtti === Rtti.Wall) { if (!deck || it.carrier === deck) walls.push(it); }
			else if (it.rtti === this.rtti && it.isCanvasItem && it.curState() !== BallState.Holed && it.doDetect()) balls.push(it);
		}
		// to a ball on the deck, the deck's walls stand still
		const wallVelocity = (w) => deck ? [0, 0] : wallVel(w);
		let tx = this.x(), ty = this.y();
		// only a rolling ball (or one carried along, by a floater) travels the
		// path between; anything else was put somewhere (out of bounds and back,
		// undo, the tee), and only needs to be clear of things where it landed
		const travelled = this.state === BallState.Rolling || Math.hypot(tx - oldx, ty - oldy) <= 12;
		let fx = travelled ? oldx : tx, fy = travelled ? oldy : ty;
		let moved = false;
		const bouncedOff = new Set(); // each wall or ball bounces us once a frame at most
		const wedged = new Map(); // moving thing -> [which way it's pushing us, the fixed wall it's pushing us into]
		const contacts = [];
		let settled = false;
		for (let iter = 0; iter < 8; iter++) {
			const dx = tx - fx, dy = ty - fy;
			let hit = null;
			const take = (h) => { if (h && (!hit || h.t < hit.t)) hit = h; };
			for (const w of walls) {
				const sp = w.startPoint(), ep = w.endPoint();
				const ax = sp.x + w.x(), ay = sp.y + w.y(), bx = ep.x + w.x(), by = ep.y + w.y();
				// (a moving wall is swept where it is now; its own motion counts in the bounce)
				const [wvx, wvy] = wallVelocity(w);
				const R = BALL_R + wallRadius(w);
				const o = overlapSegment(fx, fy, ax, ay, bx, by, R, dx, dy);
				if (o) {
					// (a moving wall that came into us only changes our velocity here; the
					// shove out happens below, where it can't go through a fixed wall)
					const mv = wvx || wvy;
					take({ t: 0, nx: o.nx, ny: o.ny, wall: w, wv: [wvx, wvy], moving: !!mv, px: mv ? fx : fx + o.nx * (o.depth + SKIN), py: mv ? fy : fy + o.ny * (o.depth + SKIN) });
					continue;
				}
				const h = sweepCapsule(fx, fy, dx, dy, ax, ay, bx, by, R);
				if (h) take({ ...h, wall: w, wv: [wvx, wvy], moving: !!(wvx || wvy), px: fx + dx * h.t + h.nx * SKIN, py: fy + dy * h.t + h.ny * SKIN });
			}
			for (const b of balls) {
				const R = BALL_R * 2;
				const rdx = dx, rdy = dy; // (the other ball is swept where it is now, too)
				const ox = fx - b.x(), oy = fy - b.y();
				const dist = Math.hypot(ox, oy);
				if (dist < R - 1e-6) {
					// overlapping already (a ball rolled into a resting one sideways, or both moved)
					const m = dist > 1e-9 ? dist : 1;
					const nx = dist > 1e-9 ? ox / m : -dx / (Math.hypot(dx, dy) || 1), ny = dist > 1e-9 ? oy / m : -dy / (Math.hypot(dx, dy) || 1);
					take({ t: 0, nx, ny, ball: b, px: b.x() + nx * (R + SKIN), py: b.y() + ny * (R + SKIN) });
					continue;
				}
				const h = sweepCircle(fx, fy, rdx, rdy, b.x(), b.y(), R);
				if (h) take({ ...h, ball: b, px: fx + rdx * h.t + h.nx * SKIN, py: fy + rdy * h.t + h.ny * SKIN });
			}
			if (!hit) { settled = true; break; }
			if (hit.wall) contacts.push({ nx: hit.nx, ny: hit.ny, moving: hit.moving, wall: hit.wall });
			// carried by a floater (off its deck, against its side) into a fixed wall: wedged
			if (hit.wall && !hit.moving && this.riding && this.riding.xVelocity) wedged.set(this.riding, [-hit.nx, -hit.ny, hit.wall]);

			let vx = this.xVelocity(), vy = this.yVelocity();
			const n = [hit.nx, hit.ny];
			let bounced = false;
			if (hit.wall) {
				const [wvx, wvy] = hit.wv;
				const rvx = vx - wvx, rvy = vy - wvy;
				const vn = rvx * n[0] + rvy * n[1];
				if (vn < 0 && !bouncedOff.has(hit.wall)) {
					bouncedOff.add(hit.wall);
					// the part of the speed into the wall comes back, damped as in Kolf
					// (a head-on bounce keeps 1/1.2 of its speed); the part along it carries on
					const e = 1 / (hit.wall.dampening || 1.2);
					vx = rvx - (1 + e) * vn * n[0] + wvx;
					vy = rvy - (1 + e) * vn * n[1] + wvy;
					bounced = true;
					this.playSound('wall', -vn / 10.0, { speed: -vn, x: hit.px });
				}
			} else {
				const b = hit.ball;
				const bvx = b.xVelocity(), bvy = b.yVelocity();
				const u = (vx - bvx) * n[0] + (vy - bvy) * n[1];
				if (u < 0 && !bouncedOff.has(b)) {
					bouncedOff.add(b);
					// equal masses: each gets the impulse along the line between centres
					const j = -(1 + BALL_E) * u / 2;
					vx += j * n[0]; vy += j * n[1];
					b.setVelocity(bvx - j * n[0], bvy - j * n[1]);
					if (b.curState() !== BallState.Rolling) b.setState(BallState.Rolling);
					bounced = true;
					this.playSound('clack', 1, { speed: -u, x: (hit.px + b.x()) / 2 });
				}
			}
			// stand exactly where we touched, then use the rest of the frame
			this.placeAt(hit.px, hit.py);
			moved = true;
			if (bounced) {
				this.setVelocity(vx, vy);
				if (vx || vy) this.setState(BallState.Rolling);
			}
			const rest = 1 - hit.t;
			fx = hit.px; fy = hit.py;
			tx = fx + vx * rest; ty = fy + vy * rest;
			if (!rest || (!vx && !vy)) { tx = fx; ty = fy; settled = true; break; }
			// still pressed against something it already bounced off this frame:
			// stay at the contact, rather than going on into it
			if (!bounced && hit.t === 0 && bouncedOff.has(hit.wall || hit.ball)) { tx = fx; ty = fy; settled = true; break; }
		}
		// out of tries with contacts still to resolve: stop where we last touched
		if (!settled) { tx = fx; ty = fy; }
		// caught between a moving wall and a fixed one, from opposite sides: a
		// crushed ball doesn't roll on (and mustn't be pumped faster each bounce)
		for (const a of contacts) {
			if (!a.moving) continue;
			const b = contacts.find((b) => !b.moving && a.nx * b.nx + a.ny * b.ny < -0.3);
			if (b) wedged.set(mover(a.wall), [a.nx, a.ny, b.wall]);
		}
		if (wedged.size) this.setVelocity(0, 0);
		// settle: a wall that moved into us (a floater, a windmill's guard) leaves
		// us overlapping it; step out, with the fixed walls having the last word
		const ends = (w) => { const sp = w.startPoint(), ep = w.endPoint(); return [sp.x + w.x(), sp.y + w.y(), ep.x + w.x(), ep.y + w.y()]; };
		const moving = walls.filter((w) => { const [vx, vy] = wallVelocity(w); return vx || vy; });
		const still = walls.filter((w) => !moving.includes(w));
		// moving walls shove us once, but never through a fixed one...
		let px = 0, py = 0;
		const pushers = [];
		for (const w of moving) {
			const o = overlapSegment(tx, ty, ...ends(w), BALL_R + wallRadius(w), this.xVelocity(), this.yVelocity());
			if (o) { px += o.nx * (o.depth + SKIN); py += o.ny * (o.depth + SKIN); pushers.push([w, o.nx, o.ny]); }
		}
		if (px || py) {
			let k = 1, nx = 0, ny = 0, by = null;
			for (const w of still) {
				const h = sweepCapsule(tx, ty, px, py, ...ends(w), BALL_R + wallRadius(w));
				if (h && h.t < k) { k = h.t; nx = h.nx; ny = h.ny; by = w; }
			}
			// the shove is blocked by a fixed wall: we're wedged
			if (k < 1) for (const [w, nx, ny] of pushers) wedged.set(mover(w), [nx, ny, by]);
			tx += px * k + nx * SKIN; ty += py * k + ny * SKIN;
			moved = true;
		}
		// whatever has us wedged against a fixed wall can't go through us: if it's still
		// coming on, it turns back (a floater, as at the end of its track; a windmill's
		// guard). But a floater that passes over that wall slides under us instead, as
		// in Kolf, and carries us over it on its deck.
		for (const [m, [nx, ny, fixed]] of wedged) {
			if (!m || !m.turnBack) continue;
			if (fixed && m.passesOver && m.passesOver(fixed)) continue;
			m.turnBack(nx, ny);
		}
		// ...and the fixed walls have the last word
		for (let k = 0; k < 4; k++) {
			let any = false;
			for (const w of still) {
				const o = overlapSegment(tx, ty, ...ends(w), BALL_R + wallRadius(w), this.xVelocity(), this.yVelocity());
				if (!o) continue;
				tx += o.nx * (o.depth + SKIN);
				ty += o.ny * (o.depth + SKIN);
				any = moved = true;
			}
			if (!any) break;
		}
		if (moved) this.placeAt(tx, ty);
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
