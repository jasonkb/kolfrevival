// Alaska's coast and islands for hole 2, from the US Census Bureau's state
// boundaries (public domain), as published in GeoJSON at
//   https://raw.githubusercontent.com/glynnbird/usstatesgeojson/master/alaska.geojson
//
//   node personal/make-alaska.mjs <alaska.geojson>    writes personal/alaska.json
//
// Every polygon is kept, every one of the Aleutians included (the
// Near Islands are past 180°, so their longitudes are made negative,
// continuing west), simplified to what shows at the course's scale.
import fs from 'node:fs';

const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const polys = src.geometry.coordinates.map((p) => p[0].map(([lon, lat]) => [lon > 0 ? lon - 360 : lon, lat]));

// Douglas-Peucker, in degrees (longitude shrunk by cos 58°, as the course draws it)
const C = Math.cos(58 * Math.PI / 180);
function simplify(pts, tol) {
	if (pts.length < 4) return pts;
	const keep = new Uint8Array(pts.length);
	keep[0] = keep[pts.length - 1] = 1;
	const stack = [[0, pts.length - 1]];
	while (stack.length) {
		const [a, b] = stack.pop();
		const [ax, ay] = [pts[a][0] * C, pts[a][1]], [bx, by] = [pts[b][0] * C, pts[b][1]];
		let best = -1, bi = -1;
		for (let i = a + 1; i < b; i++) {
			const px = pts[i][0] * C, py = pts[i][1];
			const lx = bx - ax, ly = by - ay, l2 = lx * lx + ly * ly;
			const k = l2 ? Math.max(0, Math.min(1, ((px - ax) * lx + (py - ay) * ly) / l2)) : 0;
			const d = Math.hypot(px - ax - lx * k, py - ay - ly * k);
			if (d > best) { best = d; bi = i; }
		}
		if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
	}
	return pts.filter((_, i) => keep[i]);
}

const TOL = 0.11; // degrees: about 1.3 px on the course
const out = [];
for (const p of polys) {
	// (closed rings: simplify the two halves, so the far side survives)
	const half = Math.floor(p.length / 2);
	let s = [...simplify(p.slice(0, half + 1), TOL), ...simplify(p.slice(half), TOL).slice(1)];
	if (s.length > 3 && s[0][0] === s[s.length - 1][0] && s[0][1] === s[s.length - 1][1]) s = s.slice(0, -1);
	out.push(s.map(([lon, lat]) => [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000]));
}
out.sort((a, b) => b.length - a.length);
const data = {
	source: 'US Census Bureau state boundaries (public domain), via github.com/glynnbird/usstatesgeojson, simplified',
	polygons: out,
};
fs.writeFileSync(new URL('./alaska.json', import.meta.url), JSON.stringify(data));
console.log(`personal/alaska.json: ${out.length} polygons, ${out.reduce((n, p) => n + p.length, 0)} points (mainland ${out[0].length})`);
