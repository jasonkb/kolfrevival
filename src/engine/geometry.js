// Polygon helpers emulating Qt 3 / X11 behaviour:
//  - QPointArray::makeArc (VanAken/Simar parametric ellipse, fixed point)
//  - polygon -> pixel spans, using the X11 fill rule (pixel centres sit on
//    integer coordinates, left/top boundaries are inside, right/bottom out).
// The same span code is used for collision regions (QRegion(QPointArray))
// and for drawing, so what you see is exactly what collides.

export const ti = Math.trunc;

function qtrElips(out, off, qn, dxP, dyP, dxQ, dyQ, dxK, dyK, m) {
	const HALF = 32768;
	const xP = ti(dxP * 65536.0), yP = ti(dyP * 65536.0);
	const xQ = ti(dxQ * 65536.0), yQ = ti(dyQ * 65536.0);
	const xK = ti(dxK * 65536.0), yK = ti(dyK * 65536.0);

	let vx = xK - xQ;
	let ux = xK - xP;
	let vy = yK - yQ;
	let uy = yK - yP;
	const xJ = xP - vx + HALF;
	const yJ = yP - vy + HALF;

	let r;
	ux -= (r = ux >> (2 * m + 3));
	ux -= (r >>= (2 * m + 4));
	ux -= r >> (2 * m + 3);
	ux += vx >> (m + 1);
	uy -= (r = uy >> (2 * m + 3));
	uy -= (r >>= (2 * m + 4));
	uy -= r >> (2 * m + 3);
	uy += vy >> (m + 1);

	for (let i = 0; i < qn; i++) {
		out[(off + i) * 2] = (xJ + vx) >> 16;
		out[(off + i) * 2 + 1] = (yJ + vy) >> 16;
		ux -= vx >> m;
		vx += ux >> m;
		uy -= vy >> m;
		vy += uy >> m;
	}
}

// Returns a flat array [x0,y0,x1,y1,...] of a full ellipse, as
// QPointArray::makeArc(x, y, w, h, 0, 360*16) / makeEllipse produce.
export function makeEllipse(x, y, w, h) {
	const PIV2 = 102944;
	if (--w < 0 || --h < 0) return [];
	const xP = x + w, yP = y + h / 2.0;
	const xQ = x + w / 2.0, yQ = y;
	const xK = x + w, yK = y;
	let m = 3;
	let max;
	const q = ti(Math.max(Math.abs(xP - xQ), Math.abs(yP - yQ)));
	do {
		m++;
		max = 4 * (1 + (PIV2 >> (16 - m)));
	} while (max < q && m < 16);
	const qn = PIV2 >> (16 - m);
	const out = new Array(qn * 8);
	let P = [xP, yP], Q = [xQ, yQ], K = [xK, yK];
	qtrElips(out, 0, qn, P[0], P[1], Q[0], Q[1], K[0], K[1], m);
	P = Q; Q = [x, y + h / 2.0]; K = [x, y];
	qtrElips(out, qn, qn, P[0], P[1], Q[0], Q[1], K[0], K[1], m);
	P = Q; Q = [x + w / 2.0, y + h]; K = [x, y + h];
	qtrElips(out, qn * 2, qn, P[0], P[1], Q[0], Q[1], K[0], K[1], m);
	P = Q; Q = [x + w, y + h / 2.0]; K = [x + w, y + h];
	qtrElips(out, qn * 3, qn, P[0], P[1], Q[0], Q[1], K[0], K[1], m);
	return out;
}

export function translatePoints(pts, dx, dy) {
	if (!dx && !dy) return pts;
	const out = new Array(pts.length);
	for (let i = 0; i < pts.length; i += 2) {
		out[i] = pts[i] + dx;
		out[i + 1] = pts[i + 1] + dy;
	}
	return out;
}

export function boundingRectOf(pts) {
	if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (let i = 0; i < pts.length; i += 2) {
		const x = pts[i], y = pts[i + 1];
		if (x < x0) x0 = x;
		if (x > x1) x1 = x;
		if (y < y0) y0 = y;
		if (y > y1) y1 = y;
	}
	// QPointArray::boundingRect: QRect(QPoint(minx,miny), QPoint(maxx,maxy))
	return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// A Region is { y0, rows: [ [x0,x1, x0,x1, ...] per row ] } where spans are
// half-open [xa, xb). Empty region: rows.length === 0.
export const EMPTY_REGION = { y0: 0, rows: [], minX: 0, maxX: -1 };

export function rectRegion(x, y, w, h) {
	if (w <= 0 || h <= 0) return EMPTY_REGION;
	const rows = new Array(h);
	const span = [x, x + w];
	for (let i = 0; i < h; i++) rows[i] = span;
	return { y0: y, rows, minX: x, maxX: x + w - 1 };
}

// (old floating-point scan converter, kept for reference/tests)
export function polygonRegionFloat(pts, winding = false) {
	const n = pts.length >> 1;
	if (n < 3) return EMPTY_REGION;
	let ymin = Infinity, ymax = -Infinity;
	for (let i = 1; i < pts.length; i += 2) {
		if (pts[i] < ymin) ymin = pts[i];
		if (pts[i] > ymax) ymax = pts[i];
	}
	// edges
	const edges = [];
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n;
		const x1 = pts[i * 2], y1 = pts[i * 2 + 1];
		const x2 = pts[j * 2], y2 = pts[j * 2 + 1];
		if (y1 === y2) continue;
		if (y1 < y2) edges.push({ ya: y1, yb: y2, xa: x1, slope: (x2 - x1) / (y2 - y1), dir: 1 });
		else edges.push({ ya: y2, yb: y1, xa: x2, slope: (x1 - x2) / (y1 - y2), dir: -1 });
	}
	const y0 = Math.ceil(ymin);
	const y1 = Math.ceil(ymax) - 1;
	const rows = [];
	let minX = Infinity, maxX = -Infinity;
	const xs = [];
	for (let y = y0; y <= y1; y++) {
		xs.length = 0;
		for (const e of edges) {
			if (y >= e.ya && y < e.yb) {
				xs.push(e.xa + (y - e.ya) * e.slope, e.dir);
			}
		}
		const row = [];
		if (xs.length) {
			// sort pairs by x
			const cnt = xs.length >> 1;
			const order = new Array(cnt);
			for (let k = 0; k < cnt; k++) order[k] = k;
			order.sort((a, b) => xs[a * 2] - xs[b * 2]);
			if (!winding) {
				for (let k = 0; k + 1 < cnt; k += 2) {
					const a = Math.ceil(xs[order[k] * 2]);
					const b = Math.ceil(xs[order[k + 1] * 2]);
					if (b > a) row.push(a, b);
				}
			} else {
				let w = 0;
				let start = 0;
				for (let k = 0; k < cnt; k++) {
					const x = xs[order[k] * 2];
					const prev = w;
					w += xs[order[k] * 2 + 1];
					if (prev === 0 && w !== 0) start = x;
					else if (prev !== 0 && w === 0) {
						const a = Math.ceil(start), b = Math.ceil(x);
						if (b > a) row.push(a, b);
					}
				}
			}
			// merge touching spans
			if (row.length > 2) {
				const merged = [row[0], row[1]];
				for (let k = 2; k < row.length; k += 2) {
					const last = merged.length - 1;
					if (row[k] <= merged[last]) merged[last] = Math.max(merged[last], row[k + 1]);
					else merged.push(row[k], row[k + 1]);
				}
				row.length = 0;
				row.push(...merged);
			}
			if (row.length) {
				if (row[0] < minX) minX = row[0];
				if (row[row.length - 1] - 1 > maxX) maxX = row[row.length - 1] - 1;
			}
		}
		rows.push(row);
	}
	// trim empty rows at ends
	let s = 0, e = rows.length;
	while (s < e && rows[s].length === 0) s++;
	while (e > s && rows[e - 1].length === 0) e--;
	if (s >= e) return EMPTY_REGION;
	return { y0: y0 + s, rows: rows.slice(s, e), minX, maxX };
}

export function regionsIntersect(a, b) {
	if (!a.rows.length || !b.rows.length) return false;
	if (a.maxX < b.minX || b.maxX < a.minX) return false;
	const ys = Math.max(a.y0, b.y0);
	const ye = Math.min(a.y0 + a.rows.length, b.y0 + b.rows.length);
	for (let y = ys; y < ye; y++) {
		const ra = a.rows[y - a.y0], rb = b.rows[y - b.y0];
		if (!ra.length || !rb.length) continue;
		let i = 0, j = 0;
		while (i < ra.length && j < rb.length) {
			if (ra[i + 1] <= rb[j]) i += 2;
			else if (rb[j + 1] <= ra[i]) j += 2;
			else return true;
		}
	}
	return false;
}

export function regionContains(r, x, y) {
	const row = r.rows[y - r.y0];
	if (!row) return false;
	for (let i = 0; i < row.length; i += 2) if (x >= row[i] && x < row[i + 1]) return true;
	return false;
}

export function rectsIntersect(a, b) {
	return a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 &&
		a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// Wide/thin line polygon as X11 would draw with FlatCap.
export function linePolygon(x1, y1, x2, y2, width) {
	const dx = x2 - x1, dy = y2 - y1;
	const len = Math.sqrt(dx * dx + dy * dy);
	if (len === 0) return null;
	const hw = width / 2;
	const nx = -dy / len * hw, ny = dx / len * hw;
	return [x1 + nx, y1 + ny, x2 + nx, y2 + ny, x2 - nx, y2 - ny, x1 - nx, y1 - ny];
}

// Bresenham thin line points (inclusive of both ends, as X11 zero-width lines).
export function bresenham(x0, y0, x1, y1, cb) {
	let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
	let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
	let err = dx + dy;
	let i = 0;
	for (;;) {
		cb(x0, y0, i++);
		if (x0 === x1 && y0 === y1) break;
		const e2 = 2 * err;
		if (e2 >= dy) { err += dy; x0 += sx; }
		if (e2 <= dx) { err += dx; y0 += sy; }
	}
}

// Exact port of Xlib's XPolygonRegion (libX11 PolyReg.c), which is what
// QRegion(QPointArray) used on X11. Integer Bresenham edge walking.
export function polygonRegion(pts, winding = false) {
	const count = pts.length >> 1;
	const X = (i) => pts[i * 2], Y = (i) => pts[i * 2 + 1];
	// special case a rectangle
	if (count === 4 &&
		((Y(0) === Y(1) && X(1) === X(2) && Y(2) === Y(3) && X(3) === X(0)) ||
		 (X(0) === X(1) && Y(1) === Y(2) && X(2) === X(3) && Y(3) === Y(0)))) {
		// Qt's copy of this code uses QRect (inclusive right/bottom), so the
		// region is one pixel wider and taller than Xlib's
		const x1 = Math.min(X(0), X(2)), y1 = Math.min(Y(0), Y(2));
		const x2 = Math.max(X(0), X(2)), y2 = Math.max(Y(0), Y(2));
		return rectRegion(x1, y1, x2 - x1 + 1, y2 - y1 + 1);
	}
	if (count < 2) return EMPTY_REGION;

	// CreateETandAET
	const ET = []; // { scanline, edges: [] } sorted by scanline
	let ymin = 2147483647, ymax = -2147483648;
	let prev = count - 1;
	for (let cur = 0; cur < count; cur++) {
		let top, bottom, clockWise;
		if (Y(prev) > Y(cur)) { bottom = prev; top = cur; clockWise = 0; }
		else { bottom = cur; top = prev; clockWise = 1; }
		if (Y(bottom) !== Y(top)) {
			const e = { ymax: Y(bottom) - 1, clockWise, minor: 0, d: 0, m: 0, m1: 0, incr1: 0, incr2: 0 };
			const dy = Y(bottom) - Y(top);
			// BRESINITPGON
			e.minor = X(top);
			const dx = X(bottom) - e.minor;
			if (dx < 0) {
				e.m = Math.trunc(dx / dy);
				e.m1 = e.m - 1;
				e.incr1 = -2 * dx + 2 * dy * e.m1;
				e.incr2 = -2 * dx + 2 * dy * e.m;
				e.d = 2 * e.m * dy - 2 * dx - 2 * dy;
			} else {
				e.m = Math.trunc(dx / dy);
				e.m1 = e.m + 1;
				e.incr1 = 2 * dx - 2 * dy * e.m1;
				e.incr2 = 2 * dx - 2 * dy * e.m;
				e.d = -2 * e.m * dy + 2 * dx;
			}
			// InsertEdgeInET
			const scan = Y(top);
			let k = 0;
			while (k < ET.length && ET[k].scanline < scan) k++;
			if (k === ET.length || ET[k].scanline > scan) ET.splice(k, 0, { scanline: scan, edges: [] });
			const list = ET[k].edges;
			let j = 0;
			while (j < list.length && list[j].minor < e.minor) j++;
			list.splice(j, 0, e);
			if (Y(prev) > ymax) ymax = Y(prev);
			if (Y(prev) < ymin) ymin = Y(prev);
		}
		prev = cur;
	}
	if (!ET.length) return EMPTY_REGION;

	const bresIncr = (e) => {
		if (e.m1 > 0) {
			if (e.d > 0) { e.minor += e.m1; e.d += e.incr1; }
			else { e.minor += e.m; e.d += e.incr2; }
		} else if (e.d >= 0) { e.minor += e.m1; e.d += e.incr1; }
		else { e.minor += e.m; e.d += e.incr2; }
	};
	const loadAET = (aet, edges) => {
		// merge-insert keeping sorted by minor (ties: new edge after existing smaller only)
		let i = 0;
		for (const e of edges) {
			while (i < aet.length && aet[i].minor < e.minor) i++;
			aet.splice(i, 0, e);
			i++;
		}
	};
	const insertionSort = (aet) => {
		let changed = false;
		for (let i = 1; i < aet.length; i++) {
			const e = aet[i];
			let j = i;
			while (j > 0 && aet[j - 1].minor > e.minor) j--;
			if (j !== i) {
				aet.splice(i, 1);
				aet.splice(j, 0, e);
				changed = true;
			}
		}
		return changed;
	};
	const computeWAET = (aet) => {
		const w = [];
		let inside = 1, isInside = 0;
		for (const e of aet) {
			if (e.clockWise) isInside++; else isInside--;
			if ((!inside && !isInside) || (inside && isInside)) {
				w.push(e);
				inside = !inside ? 1 : 0;
			}
		}
		return new Set(w);
	};

	const outPts = []; // x, y pairs in emission order

	let aet = [];
	let si = 0;
	let wset = null;
	let fixWAET = false;
	for (let y = ymin; y < ymax; y++) {
		if (si < ET.length && y === ET[si].scanline) {
			loadAET(aet, ET[si].edges);
			if (winding) wset = computeWAET(aet);
			si++;
		}
		const xs = [];
		const next = [];
		for (const e of aet) {
			if (!winding || wset.has(e)) xs.push(e.minor);
			if (e.ymax === y) { fixWAET = true; continue; }
			bresIncr(e);
			next.push(e);
		}
		aet = next;
		for (const x of xs) outPts.push(x, y);
		if (winding) {
			if (insertionSort(aet) || fixWAET) { wset = computeWAET(aet); fixWAET = false; }
		} else insertionSort(aet);
	}

	// PtsToRegion, as copied into qregion_x11.cpp -- including its merge test
	// `pts[1].x() == rects->right()`, which compares against an inclusive
	// right edge and so widens some rows by a pixel.
	const NUMPTSTOBUFFER = 200;
	const rects = []; // [left, top, right(incl), bottom(incl)]
	const npts = outPts.length >> 1;
	for (let blockStart = 0; blockStart < npts; blockStart += NUMPTSTOBUFFER) {
		const blockPts = Math.min(NUMPTSTOBUFFER, npts - blockStart);
		let i = blockPts >> 1;
		for (let p = blockStart; i--; p += 2) {
			const x0 = outPts[p * 2], y0 = outPts[p * 2 + 1], x1 = outPts[p * 2 + 2], y1 = outPts[p * 2 + 3];
			if (x0 === x1) continue;
			const last = rects[rects.length - 1];
			if (rects.length && x0 === last[0] && y0 === last[3] + 1 && x1 === last[2] &&
				(rects.length === 1 || rects[rects.length - 2][1] !== last[1]) &&
				(i && outPts[p * 2 + 5] > y1)) {
				last[3] = y1;
				continue;
			}
			rects.push([x0, y0, x1 - 1, y1]);
		}
	}
	const rowsMap = new Map();
	for (const [l, t, r, b] of rects) {
		for (let y = t; y <= b; y++) {
			let row = rowsMap.get(y);
			if (!row) rowsMap.set(y, (row = []));
			if (r >= l) row.push(l, r + 1);
			else row.push(r + 1, l);
		}
	}
	if (!rowsMap.size) return EMPTY_REGION;
	const ys = [...rowsMap.keys()].sort((a, b) => a - b);
	const y0 = ys[0], y1 = ys[ys.length - 1];
	const rows = [];
	let minX = Infinity, maxX = -Infinity;
	for (let y = y0; y <= y1; y++) {
		const r = rowsMap.get(y);
		if (!r) { rows.push([]); continue; }
		// sort + merge spans
		const sp = [];
		for (let k = 0; k < r.length; k += 2) sp.push([r[k], r[k + 1]]);
		sp.sort((a, b) => a[0] - b[0]);
		const out = [];
		for (const [a, b] of sp) {
			if (out.length && a <= out[out.length - 1]) out[out.length - 1] = Math.max(out[out.length - 1], b);
			else out.push(a, b);
		}
		if (out[0] < minX) minX = out[0];
		if (out[out.length - 1] - 1 > maxX) maxX = out[out.length - 1] - 1;
		rows.push(out);
	}
	return { y0, rows, minX, maxX };
}
