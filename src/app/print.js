// Game → Print, after Kolf::print() / KolfGame::print() (kolf.cpp, game.cpp).
//
// The original printed at KPrinter's default 72 dpi, so one canvas pixel was one
// point: the 400×400 hole is centred on the page, outlined with a 2-pt black pen,
// and (with "Draw title text", the one option on the "Kolf Options" print page)
// "<course> - Hole <n>; by <author>" is set in 18 pt, centred, its baseline
// 20 pt + one line height above the hole.
//
// The claude.ai viewer refuses the browser's print dialog, so the same page is
// also written out as a PDF: the hole as a crisp bitmap, the title as real text.

const PAPER = {
	letter: { w: 612, h: 792, label: 'US Letter' },
	a4: { w: 595, h: 842, label: 'A4' },
};
const HOLE = 400;          // points (= canvas pixels at 72 dpi)
const SCALE = 4;           // bitmap upscale: 288 dpi, each pixel a hard square
const TITLE_PT = 18;
const FONT_CSS = `${TITLE_PT}px Helvetica, Arial, "Liberation Sans", sans-serif`;

export function defaultPaper() {
	const loc = (navigator.language || 'en-US').toUpperCase();
	return /-(US|CA|MX|PH|CL|CO|VE|PR|GT|CR|PA|SV|NI|HN|DO|BO)\b/.test(loc) ? 'letter' : 'a4';
}

export function paperSizes() { return PAPER; }

export function defaultTitle(game) {
	return `${game.holeInfo.name()} - Hole ${game.currentHole()}; by ${game.holeInfo.author()}`;
}

function measure(text) {
	const c = document.createElement('canvas').getContext('2d');
	c.font = FONT_CSS;
	const m = c.measureText(text);
	return { w: m.width, h: Math.ceil(TITLE_PT * 1.17) };
}

// Page geometry in points, origin top-left (as QPainter on the printer).
export function layout(paper, title) {
	const P = PAPER[paper] || PAPER.letter;
	const x = Math.round(P.w / 2 - HOLE / 2);
	const y = Math.round(P.h / 2 - HOLE / 2);
	const out = { pw: P.w, ph: P.h, x, y, size: HOLE };
	if (title) {
		const m = measure(title);
		out.title = { text: title, x: P.w / 2 - m.w / 2, baseline: y - 20 - m.h, w: m.w };
	}
	return out;
}

// RGBA (w×h) → RGB upscaled by SCALE with nearest-neighbour.
function upscaleRGB(rgba, w, h) {
	const W = w * SCALE, H = h * SCALE;
	const out = new Uint8Array(W * H * 3);
	const row = new Uint8Array(W * 3);
	for (let y = 0; y < h; y++) {
		let o = 0;
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
			for (let k = 0; k < SCALE; k++) { row[o++] = r; row[o++] = g; row[o++] = b; }
		}
		for (let k = 0; k < SCALE; k++) out.set(row, (y * SCALE + k) * W * 3);
	}
	return { data: out, w: W, h: H };
}

async function deflate(bytes) {
	if (typeof CompressionStream === 'undefined') return null;
	const cs = new CompressionStream('deflate'); // zlib wrapper, as /FlateDecode expects
	const stream = new Blob([bytes]).stream().pipeThrough(cs);
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

// PDF string literal in WinAnsiEncoding (Latin-1 plus the usual Windows extras).
const WINANSI_EXTRA = {
	'€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a,
	'‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
	'˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
function pdfString(s) {
	let out = '(';
	for (const ch of s) {
		let c = ch.codePointAt(0);
		if (WINANSI_EXTRA[ch]) c = WINANSI_EXTRA[ch];
		else if (c > 0xff || (c >= 0x80 && c < 0xa0)) c = 0x3f; // '?'
		if (c === 0x28 || c === 0x29 || c === 0x5c) out += '\\' + String.fromCharCode(c);
		else if (c < 0x20 || c > 0x7e) out += '\\' + c.toString(8).padStart(3, '0');
		else out += String.fromCharCode(c);
	}
	return out + ')';
}

const f2 = (n) => (Math.round(n * 100) / 100).toString();

// Build a one-page PDF. `pixels` is the 400×400 RGBA hole image.
export async function buildPdf(pixels, { paper, title, docTitle }) {
	const L = layout(paper, title);
	const img = upscaleRGB(pixels, HOLE, HOLE);
	const packed = await deflate(img.data);

	const enc = new TextEncoder();
	const chunks = [];
	let len = 0;
	const offsets = [];
	const push = (b) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); len += u.length; };
	const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
	const obj = (n, body, stream) => {
		offsets[n] = len;
		push(`${n} 0 obj\n`);
		push(body);
		if (stream) { push('\nstream\n'); push(stream); push('\nendstream'); }
		push('\nendobj\n');
	};

	// PDF space is bottom-up.
	const bx = L.x, by = L.ph - L.y - L.size;
	let content = `q ${L.size} 0 0 ${L.size} ${bx} ${by} cm /Im0 Do Q\n`;
	content += `0 0 0 RG 2 w ${bx} ${by} ${L.size} ${L.size} re S\n`;
	if (L.title) content += `BT /F1 ${TITLE_PT} Tf 0 0 0 rg ${f2(L.title.x)} ${f2(L.ph - L.title.baseline)} Td ${pdfString(L.title.text)} Tj ET\n`;
	const contentBytes = latin1(content);

	push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
	obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
	obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
	obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${L.pw} ${L.ph}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 6 0 R >> >> >>`);
	obj(4, `<< /Length ${contentBytes.length} >>`, contentBytes);
	obj(5, `<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate false${packed ? ' /Filter /FlateDecode' : ''} /Length ${(packed || img.data).length} >>`, packed || img.data);
	obj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
	const info = latin1(`<< /Title ${pdfString(docTitle || 'Kolf')} /Creator (Kolf) /Producer (Kolf) >>`);
	obj(7, info);
	const xref = len;
	let x = `xref\n0 8\n0000000000 65535 f \n`;
	for (let n = 1; n <= 7; n++) x += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
	x += `trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	push(x);

	const out = new Uint8Array(len);
	let o = 0;
	for (const c of chunks) { out.set(c, o); o += c.length; }
	return out;
}

// Draw the page into a canvas (for the dialog's preview and the browser print path).
export function drawPage(canvas, pixels, { paper, title }, pxPerPt) {
	const L = layout(paper, title);
	canvas.width = Math.round(L.pw * pxPerPt);
	canvas.height = Math.round(L.ph * pxPerPt);
	const c = canvas.getContext('2d');
	c.fillStyle = '#fff';
	c.fillRect(0, 0, canvas.width, canvas.height);
	const src = document.createElement('canvas');
	src.width = HOLE; src.height = HOLE;
	src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), HOLE, HOLE), 0, 0);
	c.imageSmoothingEnabled = pxPerPt < 1;
	c.drawImage(src, L.x * pxPerPt, L.y * pxPerPt, L.size * pxPerPt, L.size * pxPerPt);
	c.strokeStyle = '#000';
	c.lineWidth = 2 * pxPerPt;
	c.strokeRect(L.x * pxPerPt, L.y * pxPerPt, L.size * pxPerPt, L.size * pxPerPt);
	if (L.title) {
		c.fillStyle = '#000';
		c.font = `${TITLE_PT * pxPerPt}px Helvetica, Arial, "Liberation Sans", sans-serif`;
		c.textBaseline = 'alphabetic';
		c.fillText(L.title.text, L.title.x * pxPerPt, L.title.baseline * pxPerPt);
	}
	return canvas;
}

// Browser print path (used only outside the claude.ai viewer): a print-only copy
// of the page, sized in points, then window.print().
export function printWithBrowser(pixels, opts) {
	const L = layout(opts.paper, opts.title);
	const page = drawPage(document.createElement('canvas'), pixels, opts, SCALE);
	const style = document.createElement('style');
	style.textContent = `@page { size: ${L.pw}pt ${L.ph}pt; margin: 0 }
@media print { body > *:not(.kolf-print) { display: none !important } .kolf-print { display: block !important } }
.kolf-print { display: none } .kolf-print img { width: ${L.pw}pt; height: ${L.ph}pt; display: block }`;
	const holder = document.createElement('div');
	holder.className = 'kolf-print';
	const im = document.createElement('img');
	im.src = page.toDataURL('image/png');
	holder.append(im);
	document.head.append(style);
	document.body.append(holder);
	const cleanup = () => { holder.remove(); style.remove(); removeEventListener('afterprint', cleanup); };
	addEventListener('afterprint', cleanup);
	return im.decode().catch(() => {}).then(() => {
		try { window.print(); } catch { cleanup(); }
	});
}
