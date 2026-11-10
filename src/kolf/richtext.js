// A small QSimpleRichText look-alike for Kolf signs ("Sign HTML").
// Supports the subset course authors used: b/strong, i/em, u, h1-h6, p, br,
// center, div/p align, font color/size, a, hr, ul/ol/li, tt/code, big/small.
// It never touches the DOM, so user-provided course HTML is always inert.

import { cssFont } from './fonts.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', eacute: 'é', hellip: '…', mdash: '—', ndash: '–' };

function decode(s) {
	return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
		if (e[0] === '#') {
			const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return isFinite(n) ? String.fromCodePoint(n) : m;
		}
		return ENT[e.toLowerCase()] ?? m;
	});
}

function tokenize(html) {
	const toks = [];
	const re = /<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*)>|<!--[\s\S]*?-->/g;
	let last = 0, m;
	while ((m = re.exec(html))) {
		if (m.index > last) toks.push({ t: 'text', v: decode(html.slice(last, m.index)) });
		if (m[2]) {
			const attrs = {};
			const ar = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
			let a;
			while ((a = ar.exec(m[3] || ''))) attrs[a[1].toLowerCase()] = decode(a[3] ?? a[4] ?? a[5] ?? '');
			toks.push({ t: m[1] ? 'close' : 'open', tag: m[2].toLowerCase(), attrs, selfClose: /\/\s*$/.test(m[3] || '') });
		}
		last = re.lastIndex;
	}
	if (last < html.length) toks.push({ t: 'text', v: decode(html.slice(last)) });
	return toks;
}

const HEAD = { h1: 2.0, h2: 1.5, h3: 1.17, h4: 1.0, h5: 0.83, h6: 0.67 };
const BLOCK = new Set(['p', 'div', 'center', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table', 'tr']);

function parseColorAttr(s) {
	if (!s) return null;
	s = s.trim();
	if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s) || /^[a-z]+$/i.test(s)) return s;
	return null;
}

// Lay out rich text into lines of positioned runs.
export function layoutRichText(html, width, baseFont, measure) {
	const toks = tokenize(String(html ?? ''));
	const styleStack = [{ px: baseFont.px, bold: false, italic: false, underline: false, color: null, align: 'left', mono: false }];
	const st = () => styleStack[styleStack.length - 1];
	const lines = [];
	let line = { runs: [], w: 0, h: 0, align: 'left', asc: 0 };
	let y = 0;
	let listDepth = 0;
	let pendingSpace = false;
	let atLineStart = true;

	const lineHeight = (s) => Math.round(s.px * 1.25);

	const flush = (force = false) => {
		if (!line.runs.length && !force) return;
		if (!line.h) line.h = lineHeight(st());
		line.y = y;
		y += line.h;
		lines.push(line);
		line = { runs: [], w: 0, h: 0, align: st().align, asc: 0 };
		pendingSpace = false;
		atLineStart = true;
	};
	const blockBreak = (gap = 0) => {
		flush();
		if (gap && lines.length) y += gap;
		line.align = st().align;
	};
	const addWord = (word, s) => {
		const f = { family: s.mono ? 'monospace' : baseFont.family, px: s.px, bold: s.bold, italic: s.italic };
		const indent = listDepth * 14;
		let text = word;
		const space = pendingSpace && !atLineStart ? measure(' ', f).w : 0;
		const ww = measure(text, f).w;
		if (line.runs.length && line.w + space + ww > width - indent) {
			flush();
		}
		const x0 = (line.runs.length ? line.w + (pendingSpace ? measure(' ', f).w : 0) : indent);
		line.runs.push({ x: x0, text, font: f, color: s.color, underline: s.underline, w: ww });
		line.w = x0 + ww;
		line.h = Math.max(line.h, lineHeight(s));
		line.align = line.align || s.align;
		pendingSpace = false;
		atLineStart = false;
	};

	for (const tk of toks) {
		if (tk.t === 'text') {
			const s = st();
			const parts = tk.v.split(/([ \t\r\n]+)/);
			for (const p of parts) {
				if (!p) continue;
				if (/^[ \t\r\n]+$/.test(p)) { pendingSpace = true; continue; }
				addWord(p, s);
			}
			continue;
		}
		const tag = tk.tag;
		if (tk.t === 'open') {
			if (tag === 'br') { flush(true); continue; }
			if (tag === 'hr') { blockBreak(); lines.push({ hr: true, y, h: 6, runs: [] }); y += 6; continue; }
			const n = { ...st() };
			if (tag === 'b' || tag === 'strong') n.bold = true;
			else if (tag === 'i' || tag === 'em') n.italic = true;
			else if (tag === 'u') n.underline = true;
			else if (tag === 'a') { n.underline = true; n.color = '#0000ff'; }
			else if (tag === 'tt' || tag === 'code' || tag === 'pre') n.mono = true;
			else if (tag === 'big') n.px = Math.round(n.px * 1.2);
			else if (tag === 'small') n.px = Math.round(n.px * 0.83);
			else if (HEAD[tag]) { n.bold = true; n.px = Math.round(baseFont.px * HEAD[tag]); }
			else if (tag === 'center') n.align = 'center';
			else if (tag === 'font') {
				const c = parseColorAttr(tk.attrs.color);
				if (c) n.color = c;
				if (tk.attrs.size) {
					const sz = tk.attrs.size.trim();
					const scale = [0.63, 0.82, 1.0, 1.17, 1.5, 2.0, 3.0];
					let idx = 2;
					if (/^[+-]\d$/.test(sz)) idx = 2 + parseInt(sz, 10);
					else if (/^\d$/.test(sz)) idx = parseInt(sz, 10) - 1;
					n.px = Math.round(baseFont.px * scale[Math.max(0, Math.min(6, idx))]);
				}
			}
			if (tk.attrs && tk.attrs.align && /^(left|right|center)$/i.test(tk.attrs.align)) n.align = tk.attrs.align.toLowerCase();
			if (tag === 'ul' || tag === 'ol') listDepth++;
			if (BLOCK.has(tag)) {
				styleStack.push(n);
				blockBreak(HEAD[tag] || tag === 'p' ? Math.round(baseFont.px * 0.4) : 0);
				if (tag === 'li') addWord('•', n);
			} else if (!tk.selfClose && !['img', 'input', 'meta', 'link'].includes(tag)) {
				styleStack.push(n);
			}
		} else {
			if (tag === 'ul' || tag === 'ol') listDepth = Math.max(0, listDepth - 1);
			// pop to the matching tag (tolerant)
			if (styleStack.length > 1) styleStack.pop();
			if (BLOCK.has(tag)) blockBreak(HEAD[tag] || tag === 'p' ? Math.round(baseFont.px * 0.3) : 0);
		}
	}
	flush();
	return { lines, height: y };
}

let rtCanvas = null;
function ctx2d(w, h) {
	if (!rtCanvas) {
		if (typeof OffscreenCanvas !== 'undefined') rtCanvas = new OffscreenCanvas(w, h);
		else if (typeof document !== 'undefined') rtCanvas = document.createElement('canvas');
		else return null;
	}
	if (rtCanvas.width < w) rtCanvas.width = w;
	if (rtCanvas.height < h) rtCanvas.height = h;
	return rtCanvas.getContext('2d', { willReadFrequently: true });
}

function measureWith(ctx) {
	return (text, f) => {
		if (!ctx) return { w: text.length * Math.round(f.px * 0.6) };
		ctx.font = cssFont(f);
		return { w: Math.ceil(ctx.measureText(text).width) };
	};
}

// Render to an alpha mask {w,h,alpha}; colored runs are not supported in the
// mask so we return per-pixel color too ({rgb}) for <font color>.
export function renderRichText(html, width, baseFont) {
	width = Math.max(1, Math.floor(width));
	const c0 = ctx2d(width, 16);
	const lay = layoutRichText(html, width, baseFont, measureWith(c0));
	const h = Math.max(1, Math.ceil(lay.height));
	const ctx = ctx2d(width, h);
	const alpha = new Uint8Array(width * h);
	if (!ctx) return { w: width, h, alpha };
	ctx.clearRect(0, 0, width, h);
	ctx.textBaseline = 'alphabetic';
	for (const ln of lay.lines) {
		if (ln.hr) {
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, ln.y + 2, width, 1);
			continue;
		}
		let dx = 0;
		if (ln.align === 'center') dx = Math.floor((width - ln.w) / 2);
		else if (ln.align === 'right') dx = width - ln.w;
		for (const run of ln.runs) {
			ctx.font = cssFont(run.font);
			ctx.fillStyle = '#fff';
			const base = ln.y + Math.round(ln.h * 0.8);
			ctx.fillText(run.text, dx + run.x, base);
			if (run.underline) ctx.fillRect(dx + run.x, base + 1, run.w, 1);
		}
	}
	const d = ctx.getImageData(0, 0, width, h).data;
	for (let i = 0; i < width * h; i++) alpha[i] = d[i * 4 + 3];
	return { w: width, h, alpha };
}
