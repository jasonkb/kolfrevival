// Compare JS makeEllipse / polygonRegion with TQt's makeArc / QRegion(QPointArray)
import { execFileSync } from 'node:child_process';
import { makeEllipse, polygonRegion } from '../src/engine/geometry.js';
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const lines = [], cases = [];
for (const [x, y, w, h] of [[13, 300, 10, 10], [0, 0, 10, 10], [5, 7, 18, 18], [100, 50, 48, 33], [3, 3, 23, 21], [-4, 9, 10, 10], [0, 0, 403, 403]]) {
	lines.push(`A ${x} ${y} ${w} ${h}`); cases.push({ kind: 'A', args: [x, y, w, h] });
}
const polys = [];
// ball-like ellipse polygons with center point appended, thin wall rects, triangles, random
for (let i = 0; i < 40; i++) {
	const x = Math.floor(rnd() * 50), y = Math.floor(rnd() * 50);
	const e = makeEllipse(x, y, 10, 10); e.push(x + 4, y + 4); polys.push(e);
}
for (let i = 0; i < 30; i++) {
	const x1 = Math.floor(rnd() * 60), y1 = Math.floor(rnd() * 60), x2 = Math.floor(rnd() * 60), y2 = Math.floor(rnd() * 60);
	polys.push([x1, y1 - 1, x2, y2 - 1, x2, y2 + 1, x1, y1 + 1]);
	polys.push([x1, y1, x2, y2, Math.floor(rnd() * 60), Math.floor(rnd() * 60)]);
}
for (let i = 0; i < 20; i++) { const p = []; const n = 3 + Math.floor(rnd() * 6); for (let k = 0; k < n; k++) p.push(Math.floor(rnd() * 40), Math.floor(rnd() * 40)); polys.push(p); }
for (const p of polys) for (const w of [0, 1]) { lines.push(`P ${w} ${p.join(' ')}`); cases.push({ kind: 'P', w, p }); }
const out = execFileSync('docker', ['run', '--rm', '-i', 'kolf-oracle', 'bash', '-c', 'xvfb-run -a regions 2>/dev/null'], { input: lines.join('\n') + '\n' }).toString().trim().split('\n');
const toSet = (rects) => { const s = new Set(); for (let i = 0; i < rects.length; i += 4) for (let y = rects[i + 1]; y < rects[i + 1] + rects[i + 3]; y++) for (let x = rects[i]; x < rects[i] + rects[i + 2]; x++) s.add(x + ',' + y); return s; };
const regSet = (r) => { const s = new Set(); r.rows.forEach((row, i) => { for (let k = 0; k < row.length; k += 2) for (let x = row[k]; x < row[k + 1]; x++) s.add(x + ',' + (r.y0 + i)); }); return s; };
let ok = 0, bad = 0;
cases.forEach((c, i) => {
	const o = out[i].split(' ').slice(1).map(Number);
	if (c.kind === 'A') {
		const j = makeEllipse(...c.args);
		const same = j.length === o.length && j.every((v, k) => v === o[k]);
		console.log('arc', c.args.join(','), same ? 'SAME' : `DIFF js=${j.length / 2}pts qt=${o.length / 2}pts\n js ${j.slice(0, 24).join(' ')}\n qt ${o.slice(0, 24).join(' ')}`);
		same ? ok++ : bad++;
	} else {
		const a = regSet(polygonRegion(c.p, !!c.w)), b = toSet(o);
		const onlyJ = [...a].filter((k) => !b.has(k)), onlyQ = [...b].filter((k) => !a.has(k));
		if (!onlyJ.length && !onlyQ.length) ok++;
		else { bad++; if (bad < 12) console.log(`poly w=${c.w} [${c.p.join(' ')}]\n  onlyJS ${onlyJ.slice(0, 12).join(' ')}\n  onlyQt ${onlyQ.slice(0, 12).join(' ')}`); }
	}
});
console.log(`${ok} same, ${bad} different`);
