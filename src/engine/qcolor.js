// Faithful port of the bits of Qt 3's QColor that Kolf relies on:
// integer HSV conversion (QColor::hsv / QColor::setHsv) and light()/dark().
// Colors are plain {r,g,b} objects with 0-255 integer channels.

export function rgb(r, g, b) {
	return { r: r & 0xff, g: g & 0xff, b: b & 0xff };
}

const NAMED = {
	black: [0, 0, 0],
	white: [255, 255, 255],
	darkGray: [128, 128, 128],
	gray: [160, 160, 164],
	lightGray: [192, 192, 192],
	red: [255, 0, 0],
	green: [0, 255, 0],
	blue: [0, 0, 255],
	cyan: [0, 255, 255],
	magenta: [255, 0, 255],
	yellow: [255, 255, 0],
	darkRed: [128, 0, 0],
	darkGreen: [0, 128, 0],
	darkBlue: [0, 0, 128],
	darkCyan: [0, 128, 128],
	darkMagenta: [128, 0, 128],
	darkYellow: [128, 128, 0],
};

export const Qt = {};
for (const k of Object.keys(NAMED)) Qt[k] = rgb(...NAMED[k]);

export function parseColor(s) {
	if (!s) return null;
	if (typeof s === 'object') return s;
	s = String(s).trim();
	if (NAMED[s]) return rgb(...NAMED[s]);
	let m = /^#([0-9a-f]{6})$/i.exec(s);
	if (m) {
		const v = parseInt(m[1], 16);
		return rgb((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
	}
	m = /^#([0-9a-f]{3})$/i.exec(s);
	if (m) {
		const h = m[1];
		return rgb(parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16));
	}
	return null;
}

export function colorName(c) {
	const h = (n) => n.toString(16).padStart(2, '0');
	return '#' + h(c.r) + h(c.g) + h(c.b);
}

export function colorCss(c, a) {
	if (a === undefined) return `rgb(${c.r},${c.g},${c.b})`;
	return `rgba(${c.r},${c.g},${c.b},${a})`;
}

export function packColor(c, a = 255) {
	// little-endian RGBA in a Uint32
	return ((a & 0xff) << 24 | (c.b & 0xff) << 16 | (c.g & 0xff) << 8 | (c.r & 0xff)) >>> 0;
}

// QColor::hsv
export function toHsv(c) {
	const r = c.r, g = c.g, b = c.b;
	let max = r, whatmax = 0;
	if (g > max) { max = g; whatmax = 1; }
	if (b > max) { max = b; whatmax = 2; }
	let min = r;
	if (g < min) min = g;
	if (b < min) min = b;
	const delta = max - min;
	const v = max;
	const s = max ? Math.trunc((510 * delta + max) / (2 * max)) : 0;
	let h;
	if (s === 0) {
		h = -1;
	} else {
		const div = (n) => Math.trunc(n / (2 * delta));
		switch (whatmax) {
			case 0:
				if (g >= b) h = div(120 * (g - b) + delta);
				else h = div(120 * (g - b + delta) + delta) + 300;
				break;
			case 1:
				if (b > r) h = 120 + div(120 * (b - r) + delta);
				else h = 60 + div(120 * (b - r + delta) + delta);
				break;
			case 2:
				if (r > g) h = 240 + div(120 * (r - g) + delta);
				else h = 180 + div(120 * (r - g + delta) + delta);
				break;
		}
	}
	return { h, s, v };
}

// QColor::setHsv
export function fromHsv(h, s, v, fallback) {
	if (h < -1 || s < 0 || s > 255 || v < 0 || v > 255) return fallback || rgb(0, 0, 0);
	let r = v, g = v, b = v;
	if (!(s === 0 || h === -1)) {
		if (h >= 360) h %= 360;
		const f = h % 60;
		h = Math.trunc(h / 60);
		const p = Math.trunc((2 * v * (255 - s) + 255) / 510);
		if (h & 1) {
			const q = Math.trunc((2 * v * (15300 - s * f) + 15300) / 30600);
			switch (h) {
				case 1: r = q; g = v; b = p; break;
				case 3: r = p; g = q; b = v; break;
				case 5: r = v; g = p; b = q; break;
			}
		} else {
			const t = Math.trunc((2 * v * (15300 - (s * (60 - f))) + 15300) / 30600);
			switch (h) {
				case 0: r = v; g = t; b = p; break;
				case 2: r = p; g = v; b = t; break;
				case 4: r = t; g = p; b = v; break;
			}
		}
	}
	return rgb(r, g, b);
}

// QColor::light(int factor = 150). Factor is an int in Qt; callers in Kolf
// pass doubles that get truncated by the int conversion.
export function light(c, factor = 150) {
	factor = Math.trunc(factor);
	if (factor <= 0) return c;
	if (factor < 100) return dark(c, Math.trunc(10000 / factor));
	let { h, s, v } = toHsv(c);
	v = Math.trunc((factor * v) / 100);
	if (v > 255) {
		s -= v - 255;
		if (s < 0) s = 0;
		v = 255;
	}
	return fromHsv(h, s, v, c);
}

// QColor::dark(int factor = 200)
export function dark(c, factor = 200) {
	factor = Math.trunc(factor);
	if (factor <= 0) return c;
	if (factor < 100) return light(c, Math.trunc(10000 / factor));
	let { h, s, v } = toHsv(c);
	v = Math.trunc((v * 100) / factor);
	return fromHsv(h, s, v, c);
}
