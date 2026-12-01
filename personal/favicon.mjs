// katz-brown.com's favicon: JKB in Kolf's dark red walls, a little haphazard,
// on grass, 32 x 32 pixels, as a PNG data URL (written out by hand: no canvas
// in node)
import zlib from 'node:zlib';

const N = 32;
const GRASS = [0x2f, 0x7a, 0x14], LIGHT = [0x3b, 0x8c, 0x1e], DARK = [0x25, 0x66, 0x0e], WALL = [0x80, 0x00, 0x00];

// each letter a few walls (end points on the 32 x 32 grid), each letter at its own tilt
const LETTERS = [
	// J: a bar over a stem, hooked back up at the foot
	[[[2, 6], [11, 5]], [[8, 5], [8.5, 20]], [[8.5, 20], [7, 24], [4, 24.5], [2, 21]]],
	// K
	[[[13, 9], [13.5, 26]], [[20, 8], [14, 17.5]], [[15, 16.5], [20.5, 26]]],
	// B: a stem and two bumps, the bottom one the bigger
	[[[22.5, 11], [23, 27]], [[22.5, 11], [26, 11], [28, 13], [28, 16], [26, 18.5], [23, 18.5]], [[23, 18.5], [27, 18.5], [29, 20.5], [29, 24.5], [27, 27], [23, 27]]],
];

export function favicon() {
	const px = [];
	let seed = 11;
	const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
	for (let i = 0; i < N * N; i++) { const r = rnd(); px.push(r < 0.12 ? LIGHT : r < 0.24 ? DARK : GRASS); }
	// a wall: a 2 px brush dragged along each stretch
	const plot = (x, y) => { for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const X = Math.round(x) + dx, Y = Math.round(y) + dy; if (X >= 0 && Y >= 0 && X < N && Y < N) px[Y * N + X] = WALL; } };
	for (const letter of LETTERS) for (const pts of letter) for (let i = 1; i < pts.length; i++) {
		const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
		const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4);
		for (let k = 0; k <= n; k++) plot(x0 + (x1 - x0) * k / n - 0.5, y0 + (y1 - y0) * k / n - 0.5);
	}
	// round corners, their edges fading out over a pixel or so, so it's not a hard square
	const R = 7;
	const alpha = (x, y) => {
		const cx = Math.min(Math.max(x + 0.5, R), N - R), cy = Math.min(Math.max(y + 0.5, R), N - R);
		const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - R; // past the rounded edge
		return Math.round(255 * Math.min(1, Math.max(0, 0.75 - d / 1.5)));
	};
	return 'data:image/png;base64,' + png(px.map((c, i) => [...c, alpha(i % N, Math.floor(i / N))])).toString('base64');
}

// (8-bit RGBA)
function png(px) {
	const row = 1 + N * 4;
	const raw = Buffer.alloc(N * row);
	for (let y = 0; y < N; y++) {
		raw[y * row] = 0;
		for (let x = 0; x < N; x++) px[y * N + x].forEach((v, c) => { raw[y * row + 1 + x * 4 + c] = v; });
	}
	const chunk = (type, data) => {
		const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type), data]);
		const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
		return Buffer.concat([len, td, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function crc32(buf) {
	let c = ~0;
	for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
	return ~c >>> 0;
}
