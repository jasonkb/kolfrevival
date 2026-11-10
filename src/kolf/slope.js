// Port of Kolf's Slope (slope.h / slope.cpp), KDE 3.5 era.

import { QCanvasRectangle } from '../engine/qcanvas.js';
import { parseColor, light, dark, Qt } from '../engine/qcolor.js';
import { Vector } from '../engine/vector.js';
import { makeEllipse, ti, polygonRegionFloat as polygonRegion, bresenham } from '../engine/geometry.js';
import { gradient, intensity, blend, tiled, GradientType, copyImage } from '../engine/kimageeffect.js';
import { fmtDouble } from '../engine/kconfig.js';
import { CanvasItemMixin, Rtti } from './canvasitem.js';
import { BallState } from './ball.js';
import { RectPoint, Arrow } from './items.js';
import { PlainText } from './plain.js';
import { getPixmap } from './pixmaps.js';
import { font } from './fonts.js';

export const gradientKeys = {
	[GradientType.Vertical]: 'Vertical',
	[GradientType.Horizontal]: 'Horizontal',
	[GradientType.Diagonal]: 'Diagonal',
	[GradientType.CrossDiagonal]: 'Opposite Diagonal',
	[GradientType.Elliptic]: 'Elliptic',
};
export const gradientI18nKeys = {
	[GradientType.Vertical]: 'Vertical',
	[GradientType.Horizontal]: 'Horizontal',
	[GradientType.Diagonal]: 'Diagonal',
	[GradientType.CrossDiagonal]: 'Opposite Diagonal',
	[GradientType.Elliptic]: 'Circular',
};
// QMap iteration order is by key (the KImageEffect enum value):
// Vertical=0, Horizontal=1, Diagonal=2, CrossDiagonal=3, ..., Elliptic=7
export const GRADIENT_ORDER = [GradientType.Vertical, GradientType.Horizontal, GradientType.Diagonal, GradientType.CrossDiagonal, GradientType.Elliptic];

export class Slope extends CanvasItemMixin(QCanvasRectangle) {
	constructor(rect, canvas) {
		super(canvas, rect.x, rect.y, rect.w, rect.h);
		this.rtti = Rtti.Slope;
		this.type = GradientType.Vertical;
		this.grade = 4;
		this.reversed = false;
		this.color = parseColor('#327501');
		this.stuckOnGround = false;
		this.showingInfo = false;
		this.arrows = [];
		this.pixmap = null;

		this.setZ(-50);

		this.grass = getPixmap('grass');

		this.point = new RectPoint(light(this.color), this, canvas);

		this.text = new PlainText(canvas, '', font(18));
		this.text.setZ(99999.99);
		this.text.setColor(Qt.white);

		this.editModeChanged(false);
		this.hideInfo();

		// this does updatePixmap
		this.setGradient('Vertical');
	}

	configKind() { return 'slope'; }
	config() { return { kind: 'slope', item: this }; }
	terrainCollisions() { return true; }
	canBeMovedByOthers() { return !this.stuckOnGround; }
	curType() { return this.type; }
	curGrade() { return this.grade; }
	isReversed() { return this.reversed; }
	isStuckOnGround() { return this.stuckOnGround; }
	setStuckOnGround(y) { this.stuckOnGround = y; this.updateZ(); }
	setColor(c) { this.color = c; this.updatePixmap(); }
	setReversed(r) { this.reversed = r; this.updatePixmap(); }

	showInfo() {
		this.showingInfo = true;
		for (const a of this.arrows) {
			a.setZ(this.z() + 0.01);
			a.setVisible(true);
		}
		this.text.setVisible(true);
	}
	hideInfo() {
		this.showingInfo = false;
		for (const a of this.arrows) a.setVisible(false);
		this.text.setVisible(false);
	}
	aboutToDie() {
		this.point.destroy();
		this.clearArrows();
		this.text.destroy();
	}
	clearArrows() {
		for (const a of this.arrows) {
			a.setVisible(false);
			a.aboutToDie();
			a.destroy();
		}
		this.arrows = [];
	}
	moveableItems() { return [this.point]; }

	setGrade(g) {
		if (g >= 0 && g < 11) {
			this.grade = g;
			this.updatePixmap();
		}
	}
	setSize(w, h) { this.newSize(w, h); }
	newSize(width, height) {
		if (this.type === GradientType.Elliptic) {
			QCanvasRectangle.prototype.setSize.call(this, width, width);
			// move point back to good spot
			this.moveBy(0, 0);
			if (this.game && this.game.isEditing()) this.game.updateHighlighter();
		} else QCanvasRectangle.prototype.setSize.call(this, width, height);

		this.updatePixmap();
		this.updateZ();
	}
	moveBy(dx, dy) {
		super.moveBy(dx, dy);
		if (!this.point) return;
		this.point.dontMove();
		this.point.move(this.x() + this.width(), this.y() + this.height());
		this.moveArrow();
		this.updateZ();
	}
	moveArrow() {
		let xavg = 0, yavg = 0;
		const r = this.areaPoints();
		const n = r.length >> 1;
		for (let i = 0; i < n; i++) {
			xavg += r[i * 2];
			yavg += r[i * 2 + 1];
		}
		xavg = ti(xavg / n);
		yavg = ti(yavg / n);

		for (const a of this.arrows) a.move(xavg, yavg);

		if (this.showingInfo) this.showInfo();
		else this.hideInfo();

		const br = this.text.boundingRect();
		this.text.move(xavg - ti(br.w / 2), yavg - ti(br.h / 2));
	}
	editModeChanged(changed) {
		this.point.setVisible(changed);
		this.moveBy(0, 0);
	}
	updateZ(vStrut) {
		const area = this.height() * this.width();
		const defaultz = -50;
		let newZ = 0;
		let rect = null;
		if (!this.stuckOnGround) rect = vStrut ? vStrut : this.onVStrut();
		if (rect) {
			if (area > rect.width() * rect.height()) newZ = defaultz;
			else newZ = rect.z();
		} else newZ = defaultz;
		this.setZ(1 / (area === 0 ? 1 : area) + newZ);
	}
	load(cfg) {
		this.stuckOnGround = cfg.readBoolEntry('stuckOnGround', this.stuckOnGround);
		this.grade = cfg.readDoubleNumEntry('grade', this.grade);
		this.reversed = cfg.readBoolEntry('reversed', this.reversed);

		// bypass updatePixmap which newSize normally does
		QCanvasRectangle.prototype.setSize.call(this, cfg.readNumEntry('width', this.width()), cfg.readNumEntry('height', this.height()));
		this.updateZ();

		const gradientType = cfg.readEntry('gradient', gradientKeys[this.type]);
		this.setGradient(gradientType);
	}
	save(cfg) {
		cfg.writeEntry('reversed', this.reversed);
		cfg.writeEntry('width', this.width());
		cfg.writeEntry('height', this.height());
		cfg.writeEntry('gradient', gradientKeys[this.type]);
		cfg.writeDouble('grade', this.grade);
		cfg.writeEntry('stuckOnGround', this.stuckOnGround);
	}
	draw(r) {
		if (this.pixmap) r.drawImage(this.pixmap, ti(this.x()), ti(this.y()));
	}
	areaPoints() {
		const x = ti(this.x()), y = ti(this.y()), w = this.width(), h = this.height();
		switch (this.type) {
			case GradientType.CrossDiagonal:
				return [x, y, x + w, y + h, ...(this.reversed ? [x + w, y] : [x, y + h])];
			case GradientType.Diagonal:
				return [x + w, y, x, y + h, ...(!this.reversed ? [x + w, y + h] : [x, y])];
			case GradientType.Elliptic:
				return makeEllipse(x, y, w, h);
			default:
				return super.areaPoints();
		}
	}

	collision(ball) {
		if (this.grade <= 0) return false;

		let vx = ball.xVelocity();
		let vy = ball.yVelocity();
		let addto = 0.013 * this.grade;

		const diag = this.type === GradientType.Diagonal || this.type === GradientType.CrossDiagonal;
		const circle = this.type === GradientType.Elliptic;

		let slopeAngle = 0;

		if (diag) slopeAngle = Math.atan(this.width() / this.height());
		else if (circle) {
			const sx = ti(this.x() + ti(this.width()) / 2.0), sy = ti(this.y() + ti(this.height()) / 2.0);
			const betweenVector = Vector.fromPoints(sx, sy, ti(ball.x()), ti(ball.y()));
			const factor = betweenVector.magnitude() / (this.width() / 2.0);
			slopeAngle = betweenVector.direction();

			// this little bit by Daniel
			addto *= factor * Math.PI / 2;
			addto = Math.sin(addto);
		}

		switch (this.type) {
			case GradientType.Horizontal:
				this.reversed ? vx += addto : vx -= addto;
				break;
			case GradientType.Vertical:
				this.reversed ? vy += addto : vy -= addto;
				break;
			case GradientType.Diagonal:
			case GradientType.Elliptic:
				this.reversed ? vx += Math.cos(slopeAngle) * addto : vx -= Math.cos(slopeAngle) * addto;
				this.reversed ? vy += Math.sin(slopeAngle) * addto : vy -= Math.sin(slopeAngle) * addto;
				break;
			case GradientType.CrossDiagonal:
				this.reversed ? vx -= Math.cos(slopeAngle) * addto : vx += Math.cos(slopeAngle) * addto;
				this.reversed ? vy += Math.sin(slopeAngle) * addto : vy -= Math.sin(slopeAngle) * addto;
				break;
		}

		ball.setVelocity(vx, vy);
		// check if the ball is at the center of a pit or mound or has otherwise stopped.
		if (vx === 0 && vy === 0) ball.setState(BallState.Stopped);
		else ball.setState(BallState.Rolling);

		// do NOT do terrain collisions
		return false;
	}

	setGradient(text) {
		for (const t of GRADIENT_ORDER) {
			if (gradientKeys[t] === text) { this.setType(t); return; }
		}
		// extra forgiveness ;-) (note it's i18n keys)
		for (const t of GRADIENT_ORDER) {
			if (gradientI18nKeys[t] === text) { this.setType(t); return; }
		}
	}
	setType(type) {
		this.type = type;
		this.changed();
		if (type === GradientType.Elliptic) this.newSize(this.width(), this.height());
		else this.updatePixmap();
	}

	updatePixmap() {
		this.changed();
		this.clearArrows();

		const w = this.width(), h = this.height();
		const type = this.type;
		const grade = this.grade;
		const diag = type === GradientType.Diagonal || type === GradientType.CrossDiagonal;
		const circle = type === GradientType.Elliptic;

		const darkColor = dark(this.color, ti(100 + grade * (circle ? 20 : 10)));
		const lightColor = diag || circle ? light(this.color, ti(110 + (diag ? 5 : 0.5) * grade)) : this.color;
		// hack only for circles
		const _reversed = circle ? !this.reversed : this.reversed;
		const gradientImage = gradient(w, h, _reversed ? darkColor : lightColor, _reversed ? lightColor : darkColor, type);

		const grassImg = tiled(this.grass, w, h);

		const length = Math.sqrt(w * w + h * h) / 4;
		let pix;

		if (circle) {
			const otherLightColor = light(this.color, ti(110 + 15 * grade));
			const otherDarkColor = dark(darkColor, ti(110 + 20 * grade));
			const otherGradientImage = gradient(w, h, this.reversed ? otherDarkColor : otherLightColor, this.reversed ? otherLightColor : otherDarkColor, GradientType.Diagonal);

			const finalGradientImage = blend(otherGradientImage, gradientImage, 0.60);
			pix = blend(grassImg, finalGradientImage, 0.40);

			let angle = 0;
			for (let i = 0; i < 4; ++i) {
				angle += Math.PI / 2;
				const arrow = new Arrow(this.canvas);
				arrow.setLength(length);
				arrow.setAngle(angle);
				arrow.setReversed(this.reversed);
				arrow.updateSelf();
				this.arrows.push(arrow);
			}
		} else {
			const arrow = new Arrow(this.canvas);
			let ratio = 0;
			let factor = 1;
			let angle = 0;
			switch (type) {
				case GradientType.Horizontal:
					angle = 0;
					factor = 0.32;
					break;
				case GradientType.Vertical:
					angle = Math.PI / 2;
					factor = 0.32;
					break;
				case GradientType.Diagonal:
					angle = Math.atan(w / h);
					factor = 0.45;
					break;
				case GradientType.CrossDiagonal:
					angle = Math.atan(w / h);
					angle = Math.PI - angle;
					factor = 0.05;
					break;
			}
			const factorPart = Math.fround(factor * 2);
			// gradePart is out of 1
			const gradePart = Math.fround(grade / 8.0);
			ratio = Math.fround(factorPart * gradePart);
			// reverse the reversed ones
			if (this.reversed) ratio *= -1;
			else angle += Math.PI;

			intensity(grassImg, ratio);

			// okay, now we have a grass image that's appropriately lit, and a gradient; lets blend..
			pix = blend(gradientImage, grassImg, 0.42);
			arrow.setAngle(angle);
			arrow.setLength(length);
			arrow.updateSelf();
			this.arrows.push(arrow);
		}

		this.text.setText(fmtDouble(grade));

		if (diag || circle) {
			// make cleared bitmap: polygon fill + outline (pen color1)
			const pts = this.areaPoints().slice();
			const ox = ti(this.x()), oy = ti(this.y());
			for (let i = 0; i < pts.length; i += 2) { pts[i] -= ox; pts[i + 1] -= oy; }
			const mask = new Uint8Array(w * h);
			const reg = polygonRegion(pts, false);
			for (let i = 0; i < reg.rows.length; i++) {
				const yy = reg.y0 + i;
				if (yy < 0 || yy >= h) continue;
				const row = reg.rows[i];
				for (let k = 0; k < row.length; k += 2)
					for (let xx = Math.max(0, row[k]); xx < Math.min(w, row[k + 1]); xx++) mask[yy * w + xx] = 1;
			}
			const n = pts.length >> 1;
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				bresenham(pts[i * 2], pts[i * 2 + 1], pts[j * 2], pts[j * 2 + 1], (xx, yy) => {
					if (xx >= 0 && yy >= 0 && xx < w && yy < h) mask[yy * w + xx] = 1;
				});
			}
			for (let i = 0; i < w * h; i++) pix.data[i * 4 + 3] = mask[i] ? 255 : 0;
		}

		this.pixmap = pix;
		this.moveArrow();
		this.update();
	}
}

export function slopeTypeFromI18n(name) {
	for (const t of GRADIENT_ORDER) if (gradientI18nKeys[t] === name) return t;
	return null;
}
