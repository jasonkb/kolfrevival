// Port of Kolf's Vector class (vector.cpp, by Ryan Cummings).
// A 2D vector stored as magnitude + direction (radians).

export class Vector {
	constructor(magnitude = 0, direction = 0) {
		this._magnitude = magnitude;
		this._direction = direction;
	}

	// Vector(source, dest): note the "backwards" math is intentional and
	// matches the original: direction = atan2(src.y - dst.y, src.x - dst.x).
	static fromPoints(sx, sy, dx, dy) {
		const v = new Vector();
		v._magnitude = Math.sqrt(Math.pow(sx - dx, 2) + Math.pow(sy - dy, 2));
		v._direction = Math.atan2(sy - dy, sx - dx);
		return v;
	}

	clone() { return new Vector(this._magnitude, this._direction); }

	componentX() { return this._magnitude * Math.cos(this._direction); }
	componentY() { return this._magnitude * Math.sin(this._direction); }

	setComponents(x, y) {
		this._direction = Math.atan2(y, x);
		this._magnitude = Math.sqrt(x * x + y * y);
	}
	setComponentX(x) { this.setComponents(x, this.componentY()); }
	setComponentY(y) { this.setComponents(this.componentX(), y); }

	magnitude() { return this._magnitude; }
	direction() { return this._direction; }
	setMagnitude(m) { this._magnitude = m; }
	setDirection(d) { this._direction = d; }

	plus(v) {
		const x = this.componentX() + v.componentX();
		const y = this.componentY() + v.componentY();
		return new Vector(Math.sqrt(x * x + y * y), Math.atan2(y, x));
	}
	minus(v) {
		const x = this.componentX() - v.componentX();
		const y = this.componentY() - v.componentY();
		return new Vector(Math.sqrt(x * x + y * y), Math.atan2(y, x));
	}
	addEq(v) { this.setComponents(this.componentX() + v.componentX(), this.componentY() + v.componentY()); return this; }
	subEq(v) { this.setComponents(this.componentX() - v.componentX(), this.componentY() - v.componentY()); return this; }
	dot(v) { return this.componentX() * v.componentX() + this.componentY() * v.componentY(); }

	mulEq(m) { this._magnitude *= m; return this; }
	divEq(m) { this._magnitude /= m; return this; }

	unit() { return new Vector(1.0, this._direction); }
}

export function rad2deg(r) {
	// (int)((360L / (2L * M_PI)) * theDouble)
	return Math.trunc((360 / (2 * Math.PI)) * r);
}

export function deg2rad(d) {
	return ((2 * Math.PI) / 360) * d;
}
