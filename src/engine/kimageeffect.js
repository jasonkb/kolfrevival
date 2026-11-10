// Port of the kdelibs (KDE 3) image effects Kolf's slopes use:
// KImageEffect::gradient, ::intensity and ::blend(src, dst, opacity).
// Images are { w, h, data: Uint8ClampedArray-like RGBA } ("QImage").

export function makeImage(w, h) {
	return { w, h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) };
}

export function copyImage(img) {
	return { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) };
}

export const GradientType = {
	Vertical: 'Vertical',
	Horizontal: 'Horizontal',
	Diagonal: 'Diagonal',
	CrossDiagonal: 'CrossDiagonal',
	Elliptic: 'Elliptic',
};

function setPx(d, i, r, g, b) {
	d[i] = r & 0xff; d[i + 1] = g & 0xff; d[i + 2] = b & 0xff; d[i + 3] = 255;
}

export function gradient(w, h, ca, cb, eff) {
	const image = makeImage(w, h);
	if (w === 0 || h === 0) return image;
	const d = image.data;
	const rca = ca.r, gca = ca.g, bca = ca.b;
	const rcb = cb.r, gcb = cb.g, bcb = cb.b;
	const rDiff = rcb - rca, gDiff = gcb - gca, bDiff = bcb - bca;

	if (eff === GradientType.Vertical || eff === GradientType.Horizontal) {
		let rl = rca << 16, gl = gca << 16, bl = bca << 16;
		if (eff === GradientType.Vertical) {
			const rcdelta = Math.trunc((1 << 16) / h) * rDiff;
			const gcdelta = Math.trunc((1 << 16) / h) * gDiff;
			const bcdelta = Math.trunc((1 << 16) / h) * bDiff;
			for (let y = 0; y < h; y++) {
				rl += rcdelta; gl += gcdelta; bl += bcdelta;
				const r = rl >> 16, g = gl >> 16, b = bl >> 16;
				for (let x = 0; x < w; x++) setPx(d, (y * w + x) * 4, r, g, b);
			}
		} else {
			const rcdelta = Math.trunc((1 << 16) / w) * rDiff;
			const gcdelta = Math.trunc((1 << 16) / w) * gDiff;
			const bcdelta = Math.trunc((1 << 16) / w) * bDiff;
			const row = [];
			for (let x = 0; x < w; x++) {
				rl += rcdelta; gl += gcdelta; bl += bcdelta;
				row.push(rl >> 16, gl >> 16, bl >> 16);
			}
			for (let y = 0; y < h; y++)
				for (let x = 0; x < w; x++) setPx(d, (y * w + x) * 4, row[x * 3], row[x * 3 + 1], row[x * 3 + 2]);
		}
		return image;
	}

	const f32 = Math.fround;
	const xt = [new Int32Array(w), new Int32Array(w), new Int32Array(w)];
	const yt = [new Int32Array(h), new Int32Array(h), new Int32Array(h)];
	const uc = (v) => Math.trunc(v) & 0xff;

	if (eff === GradientType.Diagonal || eff === GradientType.CrossDiagonal) {
		const w2 = w * 2, h2 = h * 2;
		let rfd = f32(rDiff / w2), gfd = f32(gDiff / w2), bfd = f32(bDiff / w2);
		let rd = f32(rca), gd = f32(gca), bd = f32(bca);
		for (let x = 0; x < w; x++) {
			const dir = eff === GradientType.Diagonal ? x : w - x - 1;
			xt[0][dir] = uc(rd); xt[1][dir] = uc(gd); xt[2][dir] = uc(bd);
			rd = f32(rd + rfd); gd = f32(gd + gfd); bd = f32(bd + bfd);
		}
		rfd = f32(rDiff / h2); gfd = f32(gDiff / h2); bfd = f32(bDiff / h2);
		rd = gd = bd = 0;
		for (let y = 0; y < h; y++) {
			yt[0][y] = uc(rd); yt[1][y] = uc(gd); yt[2][y] = uc(bd);
			rd = f32(rd + rfd); gd = f32(gd + gfd); bd = f32(bd + bfd);
		}
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++)
				setPx(d, (y * w + x) * 4, xt[0][x] + yt[0][y], xt[1][x] + yt[1][y], xt[2][x] + yt[2][y]);
		return image;
	}

	if (eff === GradientType.Elliptic) {
		const rSign = rDiff > 0 ? 1 : -1, gSign = gDiff > 0 ? 1 : -1, bSign = bDiff > 0 ? 1 : -1;
		let rfd = f32(rDiff / w), gfd = f32(gDiff / w), bfd = f32(bDiff / w);
		let rd = f32(rDiff / 2), gd = f32(gDiff / 2), bd = f32(bDiff / 2);
		for (let x = 0; x < w; x++) {
			xt[0][x] = Math.abs(Math.trunc(rd)) & 0xff;
			xt[1][x] = Math.abs(Math.trunc(gd)) & 0xff;
			xt[2][x] = Math.abs(Math.trunc(bd)) & 0xff;
			rd = f32(rd - rfd); gd = f32(gd - gfd); bd = f32(bd - bfd);
		}
		rfd = f32(rDiff / h); gfd = f32(gDiff / h); bfd = f32(bDiff / h);
		rd = f32(rDiff / 2); gd = f32(gDiff / 2); bd = f32(bDiff / 2);
		for (let y = 0; y < h; y++) {
			yt[0][y] = Math.abs(Math.trunc(rd)) & 0xff;
			yt[1][y] = Math.abs(Math.trunc(gd)) & 0xff;
			yt[2][y] = Math.abs(Math.trunc(bd)) & 0xff;
			rd = f32(rd - rfd); gd = f32(gd - gfd); bd = f32(bd - bfd);
		}
		const hh = (h + 1) >> 1;
		for (let y = 0; y < hh; y++) {
			const y2 = Math.max(h - y - 1, y);
			const ww = (w + 1) >> 1;
			let x2 = w - 1;
			for (let x = 0; x < ww; x++, x2--) {
				const r = rcb - rSign * Math.trunc(Math.sqrt((xt[0][x] * xt[0][x] + yt[0][y] * yt[0][y]) * 2.0));
				const g = gcb - gSign * Math.trunc(Math.sqrt((xt[1][x] * xt[1][x] + yt[1][y] * yt[1][y]) * 2.0));
				const b = bcb - bSign * Math.trunc(Math.sqrt((xt[2][x] * xt[2][x] + yt[2][y] * yt[2][y]) * 2.0));
				setPx(d, (y * w + x) * 4, r, g, b);
				setPx(d, (y2 * w + x) * 4, r, g, b);
				setPx(d, (y * w + x2) * 4, r, g, b);
				setPx(d, (y2 * w + x2) * 4, r, g, b);
			}
		}
		return image;
	}
	return image;
}

// KImageEffect::intensity (non-MMX path). Modifies in place.
export function intensity(image, percent) {
	if (!image.w || !image.h) return image;
	const brighten = percent >= 0;
	if (percent < 0) percent = -percent;
	percent = Math.fround(percent);
	const seg = new Int32Array(256);
	for (let i = 0; i < 256; i++) {
		let tmp = Math.trunc(i * percent);
		if (brighten) { if (tmp > 255) tmp = 255; } else if (tmp < 0) tmp = 0;
		seg[i] = tmp;
	}
	const d = image.data;
	for (let i = 0; i < d.length; i += 4) {
		for (let c = 0; c < 3; c++) {
			const v = d[i + c];
			if (brighten) d[i + c] = v + seg[v] > 255 ? 255 : v + seg[v];
			else d[i + c] = v - seg[v] < 0 ? 0 : v - seg[v];
		}
	}
	return image;
}

// KImageEffect::blend(src, dst, opacity): dst += (src - dst) * opacity.
// Returns dst (modified).
export function blend(src, dst, opacity) {
	if (src.w !== dst.w || src.h !== dst.h) return dst;
	opacity = Math.fround(opacity);
	const s = src.data, d = dst.data;
	for (let i = 0; i < d.length; i += 4) {
		for (let c = 0; c < 3; c++) {
			d[i + c] = (d[i + c] + (Math.trunc((s[i + c] - d[i + c]) * opacity) & 0xff)) & 0xff;
		}
	}
	return dst;
}

// QPainter::drawTiledPixmap(QRect(0,0,w,h), tile)
export function tiled(tile, w, h, ox = 0, oy = 0) {
	const img = makeImage(w, h);
	const d = img.data, t = tile.data;
	for (let y = 0; y < h; y++) {
		const ty = ((y + oy) % tile.h + tile.h) % tile.h;
		for (let x = 0; x < w; x++) {
			const tx = ((x + ox) % tile.w + tile.w) % tile.w;
			const si = (ty * tile.w + tx) * 4, di = (y * w + x) * 4;
			d[di] = t[si]; d[di + 1] = t[si + 1]; d[di + 2] = t[si + 2]; d[di + 3] = 255;
		}
	}
	return img;
}
