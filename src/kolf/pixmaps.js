// Registry for the original Kolf pixmaps (grass, puddle, sand, cup).
// The browser front-end decodes the PNGs and registers them; headless tests
// get flat-colored stand-ins.

import { intensity, copyImage, makeImage } from '../engine/kimageeffect.js';

const pixmaps = new Map();

export function registerPixmap(name, img) {
	pixmaps.set(name, img);
	pixmaps.delete(name + ':point');
}

function solid(w, h, r, g, b, a = 255) {
	const img = makeImage(w, h);
	for (let i = 0; i < w * h; i++) {
		img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = a;
	}
	return img;
}

const FALLBACK = {
	grass: () => solid(100, 100, 0x35, 0x76, 0x0d),
	puddle: () => solid(20, 20, 0x30, 0x60, 0xd0),
	sand: () => solid(20, 20, 0xe0, 0xd0, 0x80),
	cup: () => solid(15, 15, 0x80, 0x80, 0x80),
};

export function getPixmap(name) {
	let p = pixmaps.get(name);
	if (!p) {
		p = FALLBACK[name] ? FALLBACK[name]() : solid(16, 16, 255, 0, 255);
		pixmaps.set(name, p);
	}
	return p;
}

// KPixmapEffect::intensity(pic, .45): the brightened brush used for the
// resize handle of puddles/sand
export function getPointPixmap(name) {
	const key = name + ':point';
	let p = pixmaps.get(key);
	if (!p) {
		p = intensity(copyImage(getPixmap(name)), 0.45);
		pixmaps.set(key, p);
	}
	return p;
}
