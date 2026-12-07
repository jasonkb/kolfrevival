// Port of the hole objects defined in Kolf's game.h / game.cpp (KDE 3.5).
//
// NOTE on constructors: C++ resolves virtual calls made inside a base class
// constructor to the base implementation. JavaScript does not, so wherever the
// original constructor calls a virtual method we call the specific class's
// prototype method explicitly (e.g. Wall.prototype.moveBy.call(this, ...)).

import {
	QCanvasItem, QCanvasEllipse, QCanvasLine, QCanvasRectangle, QCanvasText, NoPen, pen, collidesWith,
} from '../engine/qcanvas.js';
import { Qt, parseColor, light, dark, rgb, colorName } from '../engine/qcolor.js';
import { Vector, deg2rad, rad2deg } from '../engine/vector.js';
import { ti } from '../engine/geometry.js';
import { CanvasItemMixin, Rtti } from './canvasitem.js';
import { BallState, centreOver } from './ball.js';
import { getPixmap, getPointPixmap } from './pixmaps.js';
import { renderRichText } from './richtext.js';
import { PlainLine, PlainEllipse, PlainRect, PlainText, drawEllipseItem, drawLineItem } from './plain.js';
import { appFont } from './fonts.js';

const INT_MAX = 2147483647;

// QCanvasRectangle i(QRect(ball->x(), ball->y(), 1, 1)); i.collidesWith(item)
export function centerIn(ball, item) {
	const probe = new QCanvasRectangle(null, ti(ball.x()), ti(ball.y()), 1, 1);
	probe._vis = true;
	return collidesWith(probe, item);
}


/////////////////////////

export class RectPoint extends CanvasItemMixin(QCanvasEllipse) {
	constructor(color, rect, canvas) {
		super(canvas, 32, 32);
		this.setZ(9999);
		this.setSize(10, 10);
		this.rect = rect;
		this.setBrush(color);
		this.m_sizeFactor = 1.0;
		this.dontmove = false;
	}
	dontMove() { this.dontmove = true; }
	setSizeFactor(f) { this.m_sizeFactor = f; }
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (this.dontmove) {
			this.dontmove = false;
			return;
		}
		const qitem = this.rect;
		if (!qitem) return;
		const nw = this.m_sizeFactor * Math.abs(this.x() - qitem.x());
		const nh = this.m_sizeFactor * Math.abs(this.y() - qitem.y());
		if (nw <= 0 || nh <= 0) return;
		this.rect.newSize(ti(nw), ti(nh));
	}
	config() { return this.rect.config ? this.rect.config() : null; }
	deleteable() { return false; }
	cornerResize() { return true; }
	itemToDelete() { return this.rect; }
	draw(r) { drawEllipseItem(r, this); }
}

/////////////////////////

export class Arrow extends QCanvasLine {
	constructor(canvas) {
		super(canvas);
		this.line1 = new PlainLine(canvas);
		this.line2 = new PlainLine(canvas);
		this.m_angle = 0;
		this.m_length = 20;
		this.m_reversed = false;
		this.setPen(pen(Qt.black, 0));
		this.updateSelf();
		this.setVisible(false);
	}
	setAngle(a) { this.m_angle = a; }
	angle() { return this.m_angle; }
	setLength(l) { this.m_length = l; }
	length() { return this.m_length; }
	setReversed(y) { this.m_reversed = y; }
	reversed() { return this.m_reversed; }
	setPen(p) {
		super.setPen(p);
		if (this.line1) { this.line1.setPen(p); this.line2.setPen(p); }
	}
	setZ(z) {
		super.setZ(z);
		if (this.line1) { this.line1.setZ(z); this.line2.setZ(z); }
	}
	setVisible(y) {
		super.setVisible(y);
		if (this.line1) { this.line1.setVisible(y); this.line2.setVisible(y); }
	}
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (this.line1) { this.line1.moveBy(dx, dy); this.line2.moveBy(dx, dy); }
	}
	aboutToDie() {
		this.line1.destroy();
		this.line2.destroy();
	}
	destroy() { this.aboutToDie(); super.destroy(); }
	updateSelf() {
		let start = this.startPoint();
		let end = { x: ti(this.m_length * Math.cos(this.m_angle)), y: ti(this.m_length * Math.sin(this.m_angle)) };
		if (this.m_reversed) {
			const tmp = start;
			start = end;
			end = tmp;
		}
		this.setPoints(start.x, start.y, end.x, end.y);
		const lineLen = this.m_length / 2;
		const angle1 = this.m_angle - Math.PI / 2 - 1;
		this.line1.move(end.x + this.x(), end.y + this.y());
		start = end;
		end = { x: ti(lineLen * Math.cos(angle1)), y: ti(lineLen * Math.sin(angle1)) };
		this.line1.setPoints(0, 0, end.x, end.y);
		const angle2 = this.m_angle + Math.PI / 2 + 1;
		this.line2.move(start.x + this.x(), start.y + this.y());
		end = { x: ti(lineLen * Math.cos(angle2)), y: ti(lineLen * Math.sin(angle2)) };
		this.line2.setPoints(0, 0, end.x, end.y);
	}
	draw(r) { drawLineItem(r, this); }
}

/////////////////////////

export class Bridge extends CanvasItemMixin(QCanvasRectangle) {
	constructor(rect, canvas) {
		super(canvas, rect.x, rect.y, rect.w, rect.h);
		const color = parseColor('#92772D');
		this.setBrush(color);
		this.setPen(NoPen);
		this.setZ(998);

		this.topWall = new Wall(canvas);
		this.topWall.setAlwaysShow(true);
		this.botWall = new Wall(canvas);
		this.botWall.setAlwaysShow(true);
		this.leftWall = new Wall(canvas);
		this.leftWall.setAlwaysShow(true);
		this.rightWall = new Wall(canvas);
		this.rightWall.setAlwaysShow(true);
		// (browser) a bridge's walls move with it (floaters): see Ball.sweepSolids
		for (const w of [this.topWall, this.botWall, this.leftWall, this.rightWall]) w.carrier = this;

		this.setWallZ(this.z() + 0.01);
		this.setWallColor(color);

		this.topWall.setVisible(false);
		this.botWall.setVisible(false);
		this.leftWall.setVisible(false);
		this.rightWall.setVisible(false);

		this.point = new RectPoint(color, this, canvas);
		// C++ resolves these virtual calls to Bridge's own versions while
		// the Bridge part is being constructed
		this._bridgeCtor = true;
		Bridge.prototype.editModeChanged.call(this, false);
		Bridge.prototype.newSize.call(this, this.width(), this.height());
		this._bridgeCtor = false;
	}
	_mv(dx, dy) {
		if (this._bridgeCtor) Bridge.prototype.moveBy.call(this, dx, dy);
		else this.moveBy(dx, dy);
	}
	configKind() { return 'bridge'; }
	config() { return { kind: this.configKind(), item: this }; }
	get isSurface() { return true; }
	collision(ball) {
		ball.setFrictionMultiplier(0.63);
		return false;
	}
	setWallZ(z) {
		this.topWall.setZ(z);
		this.botWall.setZ(z);
		this.leftWall.setZ(z);
		this.rightWall.setZ(z);
	}
	wallZ() { return this.topWall.z(); }
	setGame(game) {
		super.setGame(game);
		this.topWall.setGame(game);
		this.botWall.setGame(game);
		this.leftWall.setGame(game);
		this.rightWall.setGame(game);
		this._sideWalls();
	}
	setWallColor(color) {
		this.topWall.setPen(pen(dark(color), 3));
		this.botWall.setPen(this.topWall.pen());
		this.leftWall.setPen(this.topWall.pen());
		this.rightWall.setPen(this.topWall.pen());
	}
	wallPen() { return this.topWall.pen(); }
	aboutToDie() {
		this.point.destroy();
		for (const w of [this.topWall, this.botWall, this.leftWall, this.rightWall]) {
			w.aboutToDie();
			w.destroy();
		}
	}
	editModeChanged(changed) {
		this.point.setVisible(changed);
		this._mv(0, 0);
	}
	moveBy(dx, dy) {
		QCanvasRectangle.prototype.moveBy.call(this, dx, dy);
		this._bridgeAfterMove();
	}
	_bridgeAfterMove() {
		this.point.dontMove();
		this.point.move(this.x() + this.width(), this.y() + this.height());

		this.topWall.move(this.x(), this.y());
		this.botWall.move(this.x(), this.y() - 1);
		this.leftWall.move(this.x(), this.y());
		this.rightWall.move(this.x(), this.y());

		for (const it of this.collisions(true)) {
			if (it.isCanvasItem) it.updateZ();
		}
	}
	load(cfg) { this.doLoad(cfg); }
	doLoad(cfg) {
		this.newSize(cfg.readNumEntry('width', this.width()), cfg.readNumEntry('height', this.height()));
		this.setTopWallVisible(cfg.readBoolEntry('topWallVisible', this.topWallVisible()));
		this.setBotWallVisible(cfg.readBoolEntry('botWallVisible', this.botWallVisible()));
		this.setLeftWallVisible(cfg.readBoolEntry('leftWallVisible', this.leftWallVisible()));
		this.setRightWallVisible(cfg.readBoolEntry('rightWallVisible', this.rightWallVisible()));
	}
	save(cfg) { this.doSave(cfg); }
	doSave(cfg) {
		cfg.writeEntry('width', this.width());
		cfg.writeEntry('height', this.height());
		cfg.writeEntry('topWallVisible', this.topWallVisible());
		cfg.writeEntry('botWallVisible', this.botWallVisible());
		cfg.writeEntry('leftWallVisible', this.leftWallVisible());
		cfg.writeEntry('rightWallVisible', this.rightWallVisible());
	}
	vStrut() { return true; }
	moveableItems() { return [this.point]; }
	newSize(w, h) { Bridge.prototype.setSize.call(this, w, h); }
	setSize(w, h) {
		QCanvasRectangle.prototype.setSize.call(this, w, h);
		w = this.width(); h = this.height();
		this.topWall.setPoints(0, 0, w, 0);
		this.botWall.setPoints(0, h, w, h);
		this._sideWalls();
		this._mv(0, 0);
	}
	// (browser) Kolf draws the bottom wall 1 px up (botWall.move(x, y - 1)) but runs the
	// side walls the full height, so they poke 1 px out below the box: two little stubs a
	// ball could catch on and bounce off at a crazy angle. Here the side walls stop at
	// the bottom wall, so the bottom corners are flush (in every game, the intro too).
	_sideWalls() {
		const w = this.width();
		const flush = this.botWall.isVisible();
		const h = this.height() - (flush ? 1 : 0);
		const l = this.leftWall, r = this.rightWall;
		if (l.endPoint().y === h && r.endPoint().y === h && r.startPoint().x === w) return;
		l.setPoints(0, 0, 0, h);
		r.setPoints(w, 0, w, h);
	}
	setTopWallVisible(y) { this.topWall.setVisible(y); }
	setBotWallVisible(y) { this.botWall.setVisible(y); this._sideWalls(); }
	setLeftWallVisible(y) { this.leftWall.setVisible(y); }
	setRightWallVisible(y) { this.rightWall.setVisible(y); }
	topWallVisible() { return this.topWall.isVisible(); }
	botWallVisible() { return this.botWall.isVisible(); }
	leftWallVisible() { return this.leftWall.isVisible(); }
	rightWallVisible() { return this.rightWall.isVisible(); }

	draw(r) {
		const { x, y, w, h } = this.rectXYWH();
		r.fillRect(x, y, w, h, this._brush);
	}
}

/////////////////////////

export class Windmill extends Bridge {
	constructor(rect, canvas) {
		super(rect, canvas);
		this.speedfactor = 16;
		this.m_bottom = true;
		this.guard = new WindmillGuard(canvas);
		this.guard.setPen(pen(Qt.black, 5));
		this.guard.setVisible(true);
		this.guard.setAlwaysShow(true);
		this.setSpeed(5);
		this.guard.setZ(this.wallZ() + 0.1);

		this.left = new Wall(canvas);
		this.left.setPen(this.wallPen());
		this.left.setAlwaysShow(true);
		this.right = new Wall(canvas);
		this.right.setPen(this.wallPen());
		this.right.setAlwaysShow(true);
		this.left.setZ(this.wallZ());
		this.right.setZ(this.wallZ());
		this.left.setVisible(true);
		this.right.setVisible(true);

		this.setTopWallVisible(false);
		this.setBotWallVisible(false);
		this.setLeftWallVisible(true);
		this.setRightWallVisible(true);

		this.newSize(this.width(), this.height());
		this.moveBy(0, 0);
	}
	configKind() { return 'windmill'; }
	aboutToDie() {
		super.aboutToDie();
		for (const w of [this.guard, this.left, this.right]) {
			w.aboutToDie();
			w.destroy();
		}
	}
	setSpeed(news) {
		if (news < 0) return;
		this.speed = news;
		this.guard.setXVelocity((news / 3) * (this.guard.xVelocity() > 0 ? 1 : -1));
	}
	curSpeed() { return this.speed; }
	setGame(game) {
		super.setGame(game);
		if (this.guard) {
			this.guard.setGame(game);
			this.left.setGame(game);
			this.right.setGame(game);
		}
	}
	save(cfg) {
		cfg.writeEntry('speed', this.speed);
		cfg.writeEntry('bottom', this.m_bottom);
		this.doSave(cfg);
	}
	load(cfg) {
		this.setSpeed(cfg.readNumEntry('speed', -1));
		this.doLoad(cfg);
		this.left.editModeChanged(false);
		this.right.editModeChanged(false);
		this.guard.editModeChanged(false);
		this.setBottom(cfg.readBoolEntry('bottom', true));
	}
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (!this.guard) return; // during Bridge construction
		this.left.move(this.x(), this.y());
		this.right.move(this.x(), this.y());
		this.guard.moveBy(dx, dy);
		this.guard.setBetween(ti(this.x()), ti(this.x() + this.width()));
		this.update();
	}
	setSize(w, h) {
		if (!this.guard) return Bridge.prototype.setSize.call(this, w, h);
		this.newSize(w, h);
	}
	setBottom(yes) {
		this.m_bottom = yes;
		this.newSize(this.width(), this.height());
	}
	bottom() { return this.m_bottom; }
	newSize(width, height) {
		Bridge.prototype.setSize.call(this, width, height);
		if (!this.guard) return;
		width = this.width(); height = this.height();
		const indent = ti(width / 4);
		const indentY = this.m_bottom ? height : 0;
		this.left.setPoints(0, indentY, indent, indentY);
		this.right.setPoints(width - indent, indentY, width, indentY);
		this.guard.setBetween(ti(this.x()), ti(this.x() + width));
		const guardY = this.m_bottom ? height + 4 : -4;
		this.guard.setPoints(0, guardY, indent / 1.07 - 2, guardY);
	}
}

/////////////////////////

const SIGN_DROP = 5;

export class Sign extends Bridge {
	constructor(canvas) {
		super({ x: 0, y: 0, w: 110, h: 40 }, canvas);
		this.setZ(998.8);
		this.m_text = this.m_untranslatedText = 'New Text';
		this.setBrush(Qt.white);
		this.setWallColor(Qt.black);
		this.setWallZ(this.z() + 0.01);

		this.setTopWallVisible(true);
		this.setBotWallVisible(true);
		this.setLeftWallVisible(true);
		this.setRightWallVisible(true);
		this._rt = null;
	}
	configKind() { return 'sign'; }
	vStrut() { return false; }
	load(cfg) {
		this.m_text = cfg.readEntry('Comment', this.m_text);
		this.m_untranslatedText = cfg.readEntryUntranslated('Comment', this.m_untranslatedText);
		this._rt = null;
		this.doLoad(cfg);
	}
	save(cfg) {
		cfg.writeEntry('Comment', this.m_untranslatedText);
		this.doSave(cfg);
	}
	setText(text) {
		this.m_text = text;
		this.m_untranslatedText = text;
		this._rt = null;
		this.update();
	}
	text() { return this.m_text; }
	draw(r) {
		super.draw(r);
		const indent = this.wallPen().width + 3;
		const tw = this.width() - 2 * indent;
		if (!this._rt || this._rt.width !== tw) this._rt = { width: tw, img: renderRichText(this.m_text, tw, appFont(), Qt.black) };
		const x = ti(this.x()) + indent, y = ti(this.y());
		// (browser) Qt 3 set the words right against the top wall, and cut them off
		// short of the bottom one by as much as their indent at the sides; here they
		// run down to the bottom wall, and are dropped a few pixels, for a little
		// more room above them than at their sides, as far as the sign has room to
		// spare below them (all but a pixel of it: a line's own height already has
		// a little room under its letters)
		const pw = this.wallPen().width;
		const drop = Math.max(0, Math.min(SIGN_DROP, this.height() - pw - this._rt.img.h - 1));
		r.setClip(x, y, this.width() - indent, this.height() - pw);
		r.drawMask(this._rt.img, x, y + drop, Qt.black);
		r.clearClip();
	}
}

/////////////////////////

export class Ellipse extends CanvasItemMixin(QCanvasEllipse) {
	constructor(canvas) {
		super(canvas, 32, 32);
		this.dontHide = false;
		this.m_changeEnabled = false;
		this.setChangeEnabled(false);
		this.setChangeEvery(50);
		this.count = 0;
		this.setVisible(true);

		this.point = new RectPoint(Qt.black, this, canvas);
		this.point.setSizeFactor(2.0);
	}
	configKind() { return 'ellipse'; }
	config() { return { kind: this.configKind(), item: this }; }
	changeEvery() { return this.m_changeEvery; }
	setChangeEvery(n) { this.m_changeEvery = n; }
	changeEnabled() { return this.m_changeEnabled; }
	setChangeEnabled(c) {
		this.m_changeEnabled = c;
		this.setAnimated(c);
		if (!c) this.setVisible(true);
	}
	aboutToDie() { this.point.destroy(); }
	moveableItems() { return [this.point]; }
	newSize(w, h) { QCanvasEllipse.prototype.setSize.call(this, w, h); }
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (!this.point) return;
		this.point.dontMove();
		this.point.move(this.x() + ti(this.width() / 2), this.y() + ti(this.height() / 2));
	}
	editModeChanged(changed) {
		this.point.setVisible(changed);
		this.moveBy(0, 0);
	}
	advance(phase) {
		super.advance(phase);
		if (phase === 1 && this.m_changeEnabled && !this.dontHide) {
			if (this.count > (this.m_changeEvery + 10) * 1.8) this.count = 0;
			if (this.count === 0) this.setVisible(!this.isVisible());
			this.count++;
		}
	}
	load(cfg) {
		this.setChangeEnabled(cfg.readBoolEntry('changeEnabled', this.changeEnabled()));
		this.setChangeEvery(cfg.readNumEntry('changeEvery', this.changeEvery()));
		let newWidth = this.width(), newHeight = this.height();
		newWidth = cfg.readNumEntry('width', newWidth);
		newHeight = cfg.readNumEntry('height', newHeight);
		this.newSize(newWidth, newHeight);
	}
	save(cfg) {
		cfg.writeEntry('changeEvery', this.changeEvery());
		cfg.writeEntry('changeEnabled', this.changeEnabled());
		cfg.writeEntry('width', this.width());
		cfg.writeEntry('height', this.height());
	}
	aboutToSave() {
		this.setVisible(true);
		this.dontHide = true;
	}
	savingDone() { this.dontHide = false; }
	draw(r) { drawEllipseItem(r, this); }
}

export class Puddle extends Ellipse {
	constructor(canvas) {
		super(canvas);
		this.setSize(45, 30);
		this.setBrush({ tex: getPixmap('puddle') });
		this.point.setBrush({ tex: getPointPixmap('puddle') });
		this.setZ(-25);
		this.rtti = Rtti.DontPlaceOn;
	}
	get isSurface() { return true; }
	collision(ball) {
		if (ball.isVisible()) {
			if (centerIn(ball, this)) {
				this.playSound('puddle', 1, { speed: ball.curVector().magnitude(), x: ball.x() });
				ball.setAddStroke(ball.addStroke() + 1);
				ball.setPlaceOnGround(true);
				ball.setVisible(false);
				ball.setState(BallState.Stopped);
				ball.setVelocity(0, 0);
				if (this.game && this.game.curBall() === ball) this.game.stoppedBall();
			} else return true;
		}
		return false;
	}
}

export class Sand extends Ellipse {
	constructor(canvas) {
		super(canvas);
		this.setSize(45, 40);
		this.setBrush({ tex: getPixmap('sand') });
		this.point.setBrush({ tex: getPointPixmap('sand') });
		this.setZ(-26);
	}
	get isSurface() { return true; }
	collision(ball) {
		if (centerIn(ball, this)) {
			if (ball.curVector().magnitude() > 0) ball.setFrictionMultiplier(7);
			else {
				ball.setVelocity(0, 0);
				ball.setState(BallState.Stopped);
			}
		}
		return true;
	}
}

/////////////////////////

export class Inside extends CanvasItemMixin(QCanvasEllipse) {
	constructor(item, canvas) {
		super(canvas, 32, 32);
		this.item = item;
	}
	collision(ball, id) { return this.item.collision(ball, id); }
	draw(r) { drawEllipseItem(r, this); }
}

export class Bumper extends CanvasItemMixin(QCanvasEllipse) {
	constructor(canvas) {
		super(canvas, 20, 20);
		this.setZ(-25);
		this.firstColor = parseColor('#E74804');
		this.secondColor = light(this.firstColor);
		this.count = 0;
		this.setBrush(this.firstColor);
		this.setAnimated(false);

		this.inside = new Inside(this, canvas);
		this.inside.setBrush(light(this.firstColor, 109));
		this.inside.setSize(this.width() / 2.6, this.height() / 2.6);
		this.inside.show();
	}
	aboutToDie() { this.inside.destroy(); }
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (this.inside) this.inside.move(this.x(), this.y());
	}
	editModeChanged(changed) { this.inside.setVisible(!changed); }
	advance(phase) {
		super.advance(phase);
		if (phase === 1) {
			this.count++;
			if (this.count > 2) {
				this.count = 0;
				this.setBrush(this.firstColor);
				this.update();
				this.setAnimated(false);
			}
		}
	}
	collision(ball) {
		this.setBrush(this.secondColor);

		let speed = 1.8 + ball.curVector().magnitude() * 0.9;
		if (speed > 8) speed = 8;

		const betweenVector = Vector.fromPoints(ti(this.x()), ti(this.y()), ti(ball.x()), ti(ball.y()));
		betweenVector.setMagnitude(speed);

		// add some randomness so we don't go indefinitely
		betweenVector.setDirection(betweenVector.direction() + deg2rad(Math.floor(Math.random() * 3) - 1));

		ball.setVector(betweenVector);
		// for some reason, x is always switched...
		ball.setXVelocity(-ball.xVelocity());
		ball.setState(BallState.Rolling);

		// (browser addition) the bumper kicks back
		const now = this.game ? this.game.clock.now : 0;
		if (this._kickAt === undefined || now - this._kickAt > 150) this.playSound('bumper', 1, { speed, x: this.x() });
		this._kickAt = now;

		this.setAnimated(true);
		return true;
	}
	draw(r) { drawEllipseItem(r, this); }
}

/////////////////////////

export class Hole extends CanvasItemMixin(QCanvasEllipse) {
	constructor(color, canvas) {
		super(canvas, 15, 15);
		this.setZ(998.1);
		this.setPen(pen(Qt.black, 0));
		this.setBrush(color);
	}
	place() { return true; }
	collision(ball) {
		const r = this.result(ball, ball.curVector().magnitude());
		if (r === 'holed') {
			this.place(ball, false);
			return false;
		}
		if (centerIn(ball, this)) this.lipOut(ball);
		return true;
	}
	lipOut() {}
	result(ball, s) {
		const longestRadius = this.width() > this.height() ? this.width() : this.height();
		if (s > longestRadius / 5.0) return 'miss';
		return centerIn(ball, this) ? 'holed' : 'miss';
	}
	draw(r) { drawEllipseItem(r, this); }
}

export class Cup extends Hole {
	constructor(canvas) {
		super(parseColor('#808080'), canvas);
		this.pixmap = getPixmap('cup');
	}
	canBeMovedByOthers() { return true; }
	// (browser addition) too fast to drop: the ball
	// rattles across the rim.
	lipOut(ball) {
		const now = this.game ? this.game.clock.now : 0;
		if (this._lipAt !== undefined && now - this._lipAt < 400) return;
		this._lipAt = now;
		this.playSound('lip', 1, { speed: ball.curVector().magnitude(), x: this.x() });
	}
	draw(r) {
		r.drawImage(this.pixmap, ti(this.x() - ti(this.width() / 2)), ti(this.y() - ti(this.height() / 2)));
	}
	place(ball) {
		ball.setState(BallState.Holed);
		this.playSound('holed');
		// the picture's center is a little different
		ball.move(this.x() - 1, this.y());
		ball.setVelocity(0, 0);
		if (this.game && this.game.curBall() === ball) this.game.stoppedBall();
		return true;
	}
	save(cfg) { cfg.writeEntry('dummykey', true); }
}

/////////////////////////

export class BlackHoleExit extends CanvasItemMixin(QCanvasLine) {
	constructor(blackHole, canvas) {
		super(canvas);
		this.rtti = Rtti.NoCollision;
		this.blackHole = blackHole;
		this.arrow = new Arrow(canvas);
		this.setZ(blackHole.z());
		this.arrow.setZ(this.z() - 0.00001);
		this.updateArrowLength();
		this.arrow.setVisible(false);
	}
	aboutToDie() {
		this.arrow.aboutToDie();
		this.arrow.destroy();
	}
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (!this.arrow) return;
		this.arrow.move(this.x(), this.y());
		this.blackHole.updateInfo();
	}
	setPen(p) {
		super.setPen(p);
		if (this.arrow) this.arrow.setPen(pen(p.color, 1));
	}
	updateArrowAngle() {
		// arrows work in a different angle system
		this.arrow.setAngle(-deg2rad(this.blackHole.curExitDeg()));
		this.arrow.updateSelf();
	}
	updateArrowLength() {
		this.arrow.setLength(10.0 + 5.0 * (this.blackHole.minSpeed() + this.blackHole.maxSpeed()) / 2.0);
		this.arrow.updateSelf();
	}
	editModeChanged(editing) {
		if (editing) this.showInfo();
		else this.hideInfo();
	}
	showInfo() { this.arrow.setVisible(true); }
	hideInfo() { this.arrow.setVisible(false); }
	deleteable() { return false; }
	canBeMovedByOthers() { return true; }
	config() { return this.blackHole.config(); }
	itemToDelete() { return this; }
	draw(r) { drawLineItem(r, this); }
}

export class BlackHole extends Hole {
	constructor(canvas) {
		super(Qt.black, canvas);
		this.exitDeg = 0;
		this.infoLine = null;
		this.m_minSpeed = 3.0;
		this.m_maxSpeed = 5.0;
		this.runs = 0;

		const v = Math.floor(Math.random() * 0x01000000);
		const myColor = rgb((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);

		this.outside = new PlainEllipse(canvas, 32, 32);
		this.outside.setZ(this.z() - 0.001);
		this.outside.setBrush(myColor);
		this.setBrush(Qt.black);

		this.exitItem = new BlackHoleExit(this, canvas);
		this.exitItem.setPen(pen(myColor, 6));
		this.exitItem.setX(300);
		this.exitItem.setY(100);

		this.setSize(this.width(), this.width() / 0.8);
		const factor = Math.fround(1.3);
		this.outside.setSize(this.width() * factor, this.height() * factor);
		this.outside.setVisible(true);

		this.moveBy(0, 0);
		this.finishMe();
	}
	configKind() { return 'blackhole'; }
	config() { return { kind: 'blackhole', item: this }; }
	canBeMovedByOthers() { return true; }
	minSpeed() { return this.m_minSpeed; }
	maxSpeed() { return this.m_maxSpeed; }
	setMinSpeed(n) { this.m_minSpeed = n; this.exitItem.updateArrowLength(); }
	setMaxSpeed(n) { this.m_maxSpeed = n; this.exitItem.updateArrowLength(); }
	curExitDeg() { return this.exitDeg; }
	editModeChanged(editing) { this.exitItem.editModeChanged(editing); }
	shotStarted() { this.runs = 0; }

	showInfo() {
		if (this.infoLine) this.infoLine.destroy();
		this.infoLine = new PlainLine(this.canvas);
		this.infoLine.setVisible(true);
		this.infoLine.setPen(pen(this.exitItem.pen().color, 2));
		this.infoLine.setZ(10000);
		this.infoLine.setPoints(this.x(), this.y(), this.exitItem.x(), this.exitItem.y());
		this.exitItem.showInfo();
	}
	hideInfo() {
		if (this.infoLine) this.infoLine.destroy();
		this.infoLine = null;
		this.exitItem.hideInfo();
	}
	aboutToDie() {
		this.outside.destroy();
		this.exitItem.aboutToDie();
		this.exitItem.destroy();
		if (this.infoLine) this.infoLine.destroy();
	}
	updateInfo() {
		if (this.infoLine) {
			this.infoLine.setVisible(true);
			this.infoLine.setPoints(this.x(), this.y(), this.exitItem.x(), this.exitItem.y());
			this.exitItem.showInfo();
		}
	}
	moveBy(dx, dy) {
		QCanvasEllipse.prototype.moveBy.call(this, dx, dy);
		if (!this.outside) return;
		this.outside.move(this.x(), this.y());
		this.updateInfo();
	}
	setExitDeg(newdeg) {
		this.exitDeg = newdeg;
		if (this.game && this.game.isEditing() && this.game.curSelectedItem() === this.exitItem) this.game.updateHighlighter();
		this.exitItem.updateArrowAngle();
		this.finishMe();
	}
	moveableItems() { return [this.exitItem]; }

	place(ball) {
		// most number is 10
		if (this.runs > 10 && this.game && this.game.isInPlay()) return false;

		this.playSound('blackholeputin', 1, { x: this.x() });

		const diff = this.m_maxSpeed - this.m_minSpeed;
		const speed = this.m_minSpeed + ball.curVector().magnitude() * (diff / 3.75);

		ball.setVelocity(0, 0);
		ball.setState(BallState.Stopped);
		ball.setVisible(false);
		ball.setForceStillGoing(true);

		const magnitude = Vector.fromPoints(ti(this.x()), ti(this.y()), ti(this.exitItem.x()), ti(this.exitItem.y())).magnitude();
		const msec = ti(magnitude * 2.5 - speed * 35 + 500);
		if (this.game) {
			this.game.singleShot(ti(msec / 2), () => this.halfway());
			this.game.singleShot(msec, () => this.eject(ball, speed));
		}

		this.playSound('blackhole', 1, { x: this.x() });
		return false;
	}

	eject(ball, speed) {
		ball.move(this.exitItem.x(), this.exitItem.y());

		const v = new Vector();
		v.setMagnitude(10);
		v.setDirection(deg2rad(this.exitDeg));
		ball.setVector(v);

		// advance ball 10
		ball.doAdvance();

		v.setMagnitude(speed);
		ball.setVector(v);

		ball.setForceStillGoing(false);
		ball.setVisible(true);
		ball.setState(BallState.Rolling);

		this.runs++;

		this.playSound('blackholeeject', 1, { speed, x: this.exitItem.x() });
	}

	// the hum travels from the black hole towards its exit
	halfway() { this.playSound('blackhole', 1, { x: (this.x() + this.exitItem.x()) / 2 }); }

	load(cfg) {
		const exit = cfg.readPointEntry('exit', { x: ti(this.exitItem.x()), y: ti(this.exitItem.y()) });
		this.exitItem.setX(exit.x);
		this.exitItem.setY(exit.y);
		this.exitDeg = cfg.readNumEntry('exitDeg', this.exitDeg);
		this.m_minSpeed = cfg.readDoubleNumEntry('minspeed', this.m_minSpeed);
		this.m_maxSpeed = cfg.readDoubleNumEntry('maxspeed', this.m_maxSpeed);
		this.exitItem.updateArrowAngle();
		this.exitItem.updateArrowLength();
		this.finishMe();
	}

	finishMe() {
		const radians = deg2rad(this.exitDeg);
		const width = 15;
		// midPoint is (0,0), so the first branch is always taken
		const start = { x: ti(-width * Math.sin(radians)), y: ti(-width * Math.cos(radians)) };
		const end = { x: ti(width * Math.sin(radians)), y: ti(width * Math.cos(radians)) };
		this.exitItem.setPoints(start.x, start.y, end.x, end.y);
		this.exitItem.setVisible(true);
	}

	save(cfg) {
		cfg.writeEntry('exit', { x: ti(this.exitItem.x()), y: ti(this.exitItem.y()) });
		cfg.writeEntry('exitDeg', this.exitDeg);
		cfg.writeDouble('minspeed', this.m_minSpeed);
		cfg.writeDouble('maxspeed', this.m_maxSpeed);
	}
}

/////////////////////////

export class WallPoint extends CanvasItemMixin(QCanvasEllipse) {
	constructor(start, wall, canvas) {
		super(canvas, 32, 32);
		this.rtti = Rtti.WallPoint;
		this.wall = wall;
		this.start = start;
		this.alwaysShow = false;
		this.editing = false;
		this.visibleFlag = true;
		this.lastId = INT_MAX - 10;
		this.dontmove = false;

		this.move(0, 0);
		const p = start ? wall.startPoint() : wall.endPoint();
		this.setX(p.x);
		this.setY(p.y);
	}
	setAlwaysShow(y) { this.alwaysShow = y; this.updateVisible(); }
	dontMove() { this.dontmove = true; }
	parentWall() { return this.wall; }
	deleteable() { return false; }
	itemToDelete() { return this.wall; }
	config() { return this.wall.config(); }

	clean() {
		const oldWidth = this.width();
		this.setSize(7, 7);
		let onPoint = null;
		for (const it of this.collisions(true)) if (it.rtti === this.rtti) onPoint = it;
		if (onPoint) this.move(onPoint.x(), onPoint.y());
		this.setSize(oldWidth, oldWidth);
	}

	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (!this.wall) return; // during construction
		if (!this.editing) this.updateVisible();

		if (this.dontmove) {
			this.dontmove = false;
			return;
		}

		const w = this.wall;
		if (this.start) {
			w.setPoints(this.x(), this.y(), w.endPoint().x + w.x(), w.endPoint().y + w.y());
		} else {
			w.setPoints(w.startPoint().x + w.x(), w.startPoint().y + w.y(), this.x(), this.y());
		}
		w.move(0, 0);
	}

	updateVisible() {
		if (!this.wall.isVisible()) {
			this.visibleFlag = false;
			return;
		}
		if (this.alwaysShow) this.visibleFlag = true;
		else {
			this.visibleFlag = true;
			for (const it of this.collisions(true)) if (it.rtti === this.rtti) this.visibleFlag = false;
		}
	}

	editModeChanged(changed) {
		this.editing = changed;
		this.setVisible(true);
		if (!this.editing) this.updateVisible();
	}

	collision(ball, id) {
		if (ball.curVector().magnitude() <= 0) return false;

		const tempLastId = this.lastId;
		this.lastId = id;
		for (const it of this.collisions(true)) {
			if (it.rtti === this.rtti) it.lastId = id;
		}

		const ballVector = ball.curVector();

		let allowableDifference = 1;
		if (ballVector.magnitude() < 0.30) allowableDifference = 8;
		else if (ballVector.magnitude() < 0.50) allowableDifference = 6;
		else if (ballVector.magnitude() < 0.65) allowableDifference = 4;
		else if (ballVector.magnitude() < 0.95) allowableDifference = 2;

		if (Math.abs(id - tempLastId) <= allowableDifference) {
			// skip
		} else {
			let weirdBounce = this.visibleFlag;

			const relStart = this.start ? this.wall.startPoint() : this.wall.endPoint();
			const relEnd = this.start ? this.wall.endPoint() : this.wall.startPoint();
			const wallVector = Vector.fromPoints(relStart.x, relStart.y, relEnd.x, relEnd.y);
			wallVector.setDirection(-wallVector.direction());

			// find the angle between vectors, between 0 and PI
			{
				let difference = Math.abs(wallVector.direction() - ballVector.direction());
				while (difference > 2 * Math.PI) difference -= 2 * Math.PI;
				if (difference < Math.PI / 2 || difference > 3 * Math.PI / 2) weirdBounce = false;
			}

			this.playSound('wall', ball.curVector().magnitude() / 10.0, { speed: ball.curVector().magnitude(), x: ball.x() });

			ballVector.divEq(this.wall.dampening);
			const ballAngle = ballVector.direction();

			let wallAngle = wallVector.direction();

			// opposite bounce, because we're the endpoint
			if (weirdBounce) wallAngle += Math.PI / 2;

			const collisionAngle = ballAngle - wallAngle;
			const leavingAngle = wallAngle - collisionAngle;

			ballVector.setDirection(leavingAngle);
			ball.setVector(ballVector);
			this.wall.lastId = id;
		}

		this.wall.lastId = id;
		return false;
	}

	draw(r) { drawEllipseItem(r, this); }
}

export class Wall extends CanvasItemMixin(QCanvasLine) {
	constructor(canvas) {
		super(canvas);
		this.rtti = Rtti.Wall;
		this.editing = false;
		this.lastId = INT_MAX - 10;
		this.dampening = 1.2;
		this.startItem = null;
		this.endItem = null;

		Wall.prototype.moveBy.call(this, 0, 0);
		Wall.prototype.setZ.call(this, 50);

		this.startItem = new WallPoint(true, this, canvas);
		this.endItem = new WallPoint(false, this, canvas);
		this.startItem.setVisible(true);
		this.endItem.setVisible(true);
		Wall.prototype.setPen.call(this, pen(Qt.darkRed, 3));

		Wall.prototype.setPoints.call(this, -15, 10, 15, -5);

		Wall.prototype.moveBy.call(this, 0, 0);

		Wall.prototype.editModeChanged.call(this, false);
	}

	selectedItem(item) {
		if (item.rtti === Rtti.WallPoint) {
			this.setPoints(this.startPoint().x, this.startPoint().y, item.x() - this.x(), item.y() - this.y());
		}
	}
	clean() {
		this.startItem.clean();
		this.endItem.clean();
	}
	setAlwaysShow(y) {
		this.startItem.setAlwaysShow(y);
		this.endItem.setAlwaysShow(y);
	}
	setVisible(yes) {
		super.setVisible(yes);
		if (!this.startItem) return;
		this.startItem.setVisible(yes);
		this.endItem.setVisible(yes);
		this.startItem.updateVisible();
		this.endItem.updateVisible();
	}
	setZ(z) {
		super.setZ(z);
		if (this.startItem) this.startItem.setZ(z + 0.002);
		if (this.endItem) this.endItem.setZ(z + 0.001);
	}
	setPen(p) {
		super.setPen(p);
		if (this.startItem) this.startItem.setBrush(p.color);
		if (this.endItem) this.endItem.setBrush(p.color);
	}
	aboutToDie() {
		this.startItem.destroy();
		this.endItem.destroy();
	}
	setGame(game) {
		super.setGame(game);
		this.startItem.setGame(game);
		this.endItem.setGame(game);
	}
	moveableItems() { return [this.startItem, this.endItem]; }
	moveBy(dx, dy) {
		QCanvasLine.prototype.moveBy.call(this, dx, dy);
		if (!this.startItem || !this.endItem) return;
		this.startItem.dontMove();
		this.endItem.dontMove();
		this.startItem.move(this.startPoint().x + this.x(), this.startPoint().y + this.y());
		this.endItem.move(this.endPoint().x + this.x(), this.endPoint().y + this.y());
	}
	// must reimp because we gotta move the end items, and we do that in moveBy()
	setPoints(xa, ya, xb, yb) {
		QCanvasLine.prototype.setPoints.call(this, xa, ya, xb, yb);
		this.moveBy(0, 0);
	}
	areaPoints() {
		// editing we want full width for easy moving
		if (this.editing) return super.areaPoints();
		const xi = ti(this.x()), yi = ti(this.y());
		const x1 = this.x1, x2 = this.x2, y1 = this.y1, y2 = this.y2;
		const dx = Math.abs(x1 - x2), dy = Math.abs(y1 - y2);
		if (dx > dy) {
			return [x1 + xi, y1 + yi - 1, x2 + xi, y2 + yi - 1, x2 + xi, y2 + yi + 1, x1 + xi, y1 + yi + 1];
		}
		return [x1 + xi - 1, y1 + yi, x2 + xi - 1, y2 + yi, x2 + xi + 1, y2 + yi, x1 + xi + 1, y1 + yi];
	}
	editModeChanged(changed) {
		this.editing = changed;
		this.changed();

		this.startItem.setZ(this.z() + 0.002);
		this.endItem.setZ(this.z() + 0.001);
		this.startItem.editModeChanged(this.editing);
		this.endItem.editModeChanged(this.editing);

		const neww = changed ? 10 : this.pen().width;
		this.startItem.setSize(neww, neww);
		this.endItem.setSize(neww, neww);

		this.moveBy(0, 0);
	}
	collision(ball, id) {
		if (ball.curVector().magnitude() <= 0) return false;

		const tempLastId = this.lastId;
		this.lastId = id;
		this.startItem.lastId = id;
		this.endItem.lastId = id;

		const ballVector = ball.curVector();

		let allowableDifference = 1;
		if (ballVector.magnitude() < 0.30) allowableDifference = 8;
		else if (ballVector.magnitude() < 0.50) allowableDifference = 6;
		else if (ballVector.magnitude() < 0.75) allowableDifference = 4;
		else if (ballVector.magnitude() < 0.95) allowableDifference = 2;
		if (Math.abs(id - tempLastId) <= allowableDifference) return false;

		this.playSound('wall', ball.curVector().magnitude() / 10.0, { speed: ball.curVector().magnitude(), x: ball.x() });

		ballVector.divEq(this.dampening);
		const ballAngle = ballVector.direction();

		const sp = this.startPoint(), ep = this.endPoint();
		const wallAngle = -Vector.fromPoints(sp.x, sp.y, ep.x, ep.y).direction();
		const collisionAngle = ballAngle - wallAngle;
		const leavingAngle = wallAngle - collisionAngle;

		ballVector.setDirection(leavingAngle);
		ball.setVector(ballVector);
		return false;
	}
	load(cfg) {
		let start = this.startPoint();
		start = cfg.readPointEntry('startPoint', start);
		let end = this.endPoint();
		end = cfg.readPointEntry('endPoint', end);

		this.setPoints(start.x, start.y, end.x, end.y);

		this.moveBy(0, 0);
		this.startItem.move(start.x, start.y);
		this.endItem.move(end.x, end.y);
	}
	save(cfg) {
		cfg.writeEntry('startPoint', { x: ti(this.startItem.x()), y: ti(this.startItem.y()) });
		cfg.writeEntry('endPoint', { x: ti(this.endItem.x()), y: ti(this.endItem.y()) });
	}
	draw(r) { drawLineItem(r, this); }
}

export class WindmillGuard extends Wall {
	constructor(canvas) {
		super(canvas);
		this.min = 0;
		this.max = 0;
	}
	setBetween(newmin, newmax) { this.max = newmax; this.min = newmin; }
	// (browser) a ball is wedged between the guard and a fixed wall: if the guard
	// is still pushing it that way (nx, ny), it turns back
	turnBack(nx, ny) {
		if (this.xVelocity() * nx <= 0) return;
		this.setXVelocity(-this.xVelocity());
	}
	advance(phase) {
		super.advance(phase);
		if (phase === 1) {
			if (this.x() + this.startPoint().x <= this.min) this.setXVelocity(Math.abs(this.xVelocity()));
			else if (this.x() + this.endPoint().x >= this.max) this.setXVelocity(-Math.abs(this.xVelocity()));
		}
	}
}

/////////////////////////

export class Putter extends CanvasItemMixin(QCanvasLine) {
	constructor(canvas) {
		super(canvas);
		this.rtti = Rtti.Putter;
		this.m_showGuideLine = true;
		this.oneDegree = Math.PI / 180;
		this.len = 9;
		this.angle = 0;
		this.angleMap = new Map();

		this.guideLine = new PlainLine(canvas);
		this.guideLine.setPen(pen(Qt.white, 1, 'dot'));
		this.guideLine.setZ(998.8);

		this.setPen(pen(Qt.black, 4));
		this.putterWidth = 11;
		this.maxAngle = 2 * Math.PI;

		this.hideInfo();

		// this also sets Z
		this.resetAngles();
	}
	curLen() { return this.len; }
	curAngle() { return this.angle; }
	curDeg() { return rad2deg(this.angle); }
	curMaxAngle() { return this.maxAngle; }
	setAngleRad(a) { this.angle = a; this.finishMe(); }
	setDeg(d) { this.angle = deg2rad(d); this.finishMe(); }
	saveAngle(ball) { this.angleMap.set(ball, this.angle); }
	setAngleFor(ball) {
		this.angle = this.angleMap.has(ball) ? this.angleMap.get(ball) : 0;
		this.finishMe();
	}
	resetAngles() { this.angleMap.clear(); this.setZ(999999); }
	canBeMovedByOthers() { return true; }

	showInfo() { this.guideLine.setVisible(this.isVisible()); }
	hideInfo() { this.guideLine.setVisible(this.m_showGuideLine ? this.isVisible() : false); }
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (this.guideLine) this.guideLine.move(this.x(), this.y());
	}
	setShowGuideLine(y) {
		this.m_showGuideLine = y;
		this.setVisible(this.isVisible());
	}
	setVisible(y) {
		super.setVisible(y);
		if (this.guideLine) this.guideLine.setVisible(this.m_showGuideLine ? y : false);
	}
	setOrigin(x, y) {
		this.setVisible(true);
		this.move(ti(x), ti(y));
		this.len = 9;
		this.finishMe();
	}
	go(d, amount = 'normal') {
		const addition = amount === 'more' ? 6 * this.oneDegree : amount === 'less' ? 0.5 * this.oneDegree : 2 * this.oneDegree;
		switch (d) {
			case 'forwards':
				this.len -= 1;
				this.guideLine.setVisible(false);
				break;
			case 'backwards':
				this.len += 1;
				this.guideLine.setVisible(false);
				break;
			case 'left':
				this.angle += addition;
				if (this.angle > this.maxAngle) this.angle -= this.maxAngle;
				break;
			case 'right':
				this.angle -= addition;
				if (this.angle < 0) this.angle = this.maxAngle - Math.abs(this.angle);
				break;
		}
		this.finishMe();
	}
	finishMe() {
		const mx = ti(Math.cos(this.angle) * this.len);
		const my = ti(-Math.sin(this.angle) * this.len);
		let sx, sy, ex, ey;
		if (my || !mx) {
			sx = ti(mx - this.putterWidth * Math.sin(this.angle));
			sy = ti(my - this.putterWidth * Math.cos(this.angle));
			ex = ti(mx + this.putterWidth * Math.sin(this.angle));
			ey = ti(my + this.putterWidth * Math.cos(this.angle));
		} else {
			sx = mx;
			sy = my + this.putterWidth;
			ey = my - this.putterWidth;
			ex = mx;
		}
		this.guideLine.setPoints(mx, my, -Math.cos(this.angle) * this.len * 4, Math.sin(this.angle) * this.len * 4);
		this.setPoints(sx, sy, ex, ey);
	}
	// (browser) online, while someone else lines up their putt, their putter (which
	// everyone watches move live) is drawn see-through in their ball's colour, so it
	// never looks like yours to play. null: your own, Kolf's solid black.
	setShooter(color) {
		const key = color ? colorName(color) : '';
		if (key === (this.shooterKey || '')) return;
		this.shooterKey = key;
		if (!color) {
			this.setPen(pen(Qt.black, 4));
			this.guideLine.setPen(pen(Qt.white, 1, 'dot'));
		} else {
			this.setPen({ ...pen(color, 4), alpha: 170 });
			this.guideLine.setPen({ ...pen(color, 1, 'dot'), alpha: 200 });
		}
	}
	draw(r) { drawLineItem(r, this); }
}

/////////////////////////

export class HoleInfo extends CanvasItemMixin(class { constructor() {} }) {
	constructor() {
		super();
		this.m_lowestMaxStrokes = 4;
		this.m_par = 3;
		this.m_maxStrokes = 10;
		this.m_author = '';
		this.m_name = '';
		this.m_untranslatedName = '';
		this.m_borderWalls = true;
	}
	setPar(p) { this.m_par = p; }
	par() { return this.m_par; }
	setMaxStrokes(n) { this.m_maxStrokes = n; }
	lowestMaxStrokes() { return this.m_lowestMaxStrokes; }
	maxStrokes() { return this.m_maxStrokes; }
	hasMaxStrokes() { return this.m_maxStrokes !== this.m_lowestMaxStrokes; }
	setAuthor(a) { this.m_author = a; }
	author() { return this.m_author; }
	setName(n) { this.m_name = n; }
	setUntranslatedName(n) { this.m_untranslatedName = n; }
	name() { return this.m_name; }
	untranslatedName() { return this.m_untranslatedName; }
	config() { return { kind: 'hole', item: this }; }
	borderWallsChanged(yes) {
		this.m_borderWalls = yes;
		if (this.game) this.game.setBorderWalls(yes);
	}
	borderWalls() { return this.m_borderWalls; }
}

/////////////////////////

export class StrokeCircle extends QCanvasItem {
	constructor(canvas) {
		super(canvas);
		this.dvalue = 0;
		this.dmax = 360;
		this.iwidth = 100;
		this.iheight = 100;
		this.ithickness = 8;
		this.setZ(10000);
	}
	get noCollide() { return true; }
	setValue(v) {
		this.dvalue = v;
		if (this.dvalue > this.dmax) this.dvalue = this.dmax;
		this.update();
	}
	value() { return this.dvalue; }
	setMaxValue(m) {
		this.dmax = m;
		if (this.dvalue > this.dmax) this.dvalue = this.dmax;
		this.update();
	}
	setSize(w, h) {
		if (w > 0) this.iwidth = w;
		if (h > 0) this.iheight = h;
		this.update();
	}
	setThickness(t) {
		if (t > 0) this.ithickness = t;
		this.update();
	}
	thickness() { return this.ithickness; }
	width() { return this.iwidth; }
	height() { return this.iheight; }
	boundingRect() { return { x: ti(this.x()), y: ti(this.y()), w: this.iwidth, h: this.iheight }; }
	draw(p) {
		const al = ti((this.dvalue * 360 * 16) / this.dmax);
		let length, deg;
		if (al < 0) {
			deg = 270 * 16;
			length = -al;
		} else if (al <= 270 * 16) {
			deg = 270 * 16 - al;
			length = al;
		} else {
			deg = 360 * 16 - (al - 270 * 16);
			length = al;
		}
		const x = ti(this.x()), y = ti(this.y());
		const th = this.ithickness, w = this.iwidth, h = this.iheight;
		const ht = ti(th / 2);
		p.arc(x + ht, y + ht, w - th, h - th, 0, 360 * 16, pen(Qt.white, ht));
		const red = ti(ti(0xff * this.dvalue) / this.dmax);
		const col = rgb(Math.max(0, Math.min(255, red)), 0, Math.max(0, Math.min(255, 0xff - red)));
		if (length) p.arc(x + ht, y + ht, w - th, h - th, deg, length, pen(col, th));

		p.arc(x, y, w, h, 0, 360 * 16, pen(Qt.white, 1));
		p.arc(x + th, y + th, w - th * 2, h - th * 2, 0, 360 * 16, pen(Qt.white, 1));
		const wp = pen(Qt.white, 3);
		p.line(x + ti(w / 2), y + h - th * 1.5, x + ti(w / 2), y + h, wp);
		p.line(x + ti(w / 4) - ti(w / 20), y + h - ti(h / 4) + ti(h / 20), x + ti(w / 4) + ti(w / 20), y + h - ti(h / 4) - ti(h / 20), wp);
		p.line(x + w - ti(w / 4) + ti(w / 20), y + h - ti(h / 4) + ti(h / 20), x + w - ti(w / 4) - ti(w / 20), y + h - ti(h / 4) - ti(h / 20), wp);
	}
}
