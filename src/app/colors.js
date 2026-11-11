// How alike two ball colors look (CIEDE2000), so online players never end up
// with balls you can't tell apart.

function lab(hex) {
	const n = parseInt(String(hex).replace('#', ''), 16);
	const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
	const r = lin((n >> 16) & 255), g = lin((n >> 8) & 255), b = lin(n & 255);
	const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
	const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
	const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
	const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const rad = Math.PI / 180;
export function colorDistance(hexA, hexB) { return deltaE([...lab(hexA)], [...lab(hexB)]); }
export function deltaE([L1, a1, b1], [L2, a2, b2]) {
	const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
	const Cb7 = ((C1 + C2) / 2) ** 7;
	const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + 25 ** 7)));
	const ap1 = a1 * (1 + G), ap2 = a2 * (1 + G);
	const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
	const hp = (b, a) => { if (!b && !a) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
	const hp1 = hp(b1, ap1), hp2 = hp(b2, ap2);
	const dL = L2 - L1, dC = Cp2 - Cp1;
	let dh = 0;
	if (Cp1 * Cp2) { dh = hp2 - hp1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
	const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh / 2) * rad);
	const Lb = (L1 + L2) / 2, Cb = (Cp1 + Cp2) / 2;
	let hb = hp1 + hp2;
	if (Cp1 * Cp2) { if (Math.abs(hp1 - hp2) > 180) hb += hb < 360 ? 360 : -360; hb /= 2; }
	const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
	const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
	const Sc = 1 + 0.045 * Cb, Sh = 1 + 0.015 * Cb * T;
	const Cb7p = Cb ** 7;
	const Rt = -2 * Math.sqrt(Cb7p / (Cb7p + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad);
	return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

// Below this, two balls on the green are easy to mix up at a glance.
export const TOO_CLOSE = 20;
