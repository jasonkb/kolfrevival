// Minimal KConfig (KDE 3 INI) reader/writer for .kolf course files and
// saved games. Groups are kept sorted, as KConfig's QMap kept them, which
// matters: Kolf creates hole objects in groupList() order.

function unescapeValue(v) {
	let out = '';
	for (let i = 0; i < v.length; i++) {
		const c = v[i];
		if (c === '\\' && i + 1 < v.length) {
			const n = v[++i];
			if (n === 'n') out += '\n';
			else if (n === 't') out += '\t';
			else if (n === 'r') out += '\r';
			else if (n === 's') out += ' ';
			else if (n === '\\') out += '\\';
			else out += '\\' + n;
		} else out += c;
	}
	return out;
}

function escapeValue(v) {
	let out = '';
	for (let i = 0; i < v.length; i++) {
		const c = v[i];
		if (c === '\\') out += '\\\\';
		else if (c === '\n') out += '\\n';
		else if (c === '\t') out += '\\t';
		else if (c === '\r') out += '\\r';
		else if (c === ' ' && (i === 0 || i === v.length - 1)) out += '\\s';
		else out += c;
	}
	return out;
}

function fmtDouble(d) {
	// QString::number(double) => printf %g with 6 significant digits
	if (!isFinite(d)) return String(d);
	let s = Number(d).toPrecision(6);
	if (s.includes('e')) {
		let [m, e] = s.split('e');
		if (m.includes('.')) m = m.replace(/\.?0+$/, '');
		const en = parseInt(e, 10);
		return m + 'e' + (en < 0 ? '-' : '+') + String(Math.abs(en)).padStart(2, '0');
	}
	if (s.includes('.')) s = s.replace(/\.?0+$/, '');
	return s;
}

export class KConfig {
	constructor(text = '') {
		this.groups = new Map(); // name -> Map(key -> value)
		this.group = '<default>';
		if (text) this.parse(text);
	}

	static fromText(text) { return new KConfig(text); }

	parse(text) {
		let cur = this._g('<default>');
		for (let raw of text.split(/\r?\n/)) {
			const line = raw.replace(/^\s+/, '');
			if (!line || line[0] === '#' || line[0] === ';') continue;
			if (line[0] === '[') {
				const end = line.lastIndexOf(']');
				const name = line.substring(1, end > 0 ? end : line.length);
				cur = this._g(name);
				continue;
			}
			const eq = line.indexOf('=');
			if (eq < 0) continue;
			const key = line.substring(0, eq).trim();
			const val = line.substring(eq + 1).replace(/^\s+/, '');
			cur.set(key, unescapeValue(val.replace(/\s+$/, '')));
		}
	}

	_g(name) {
		let g = this.groups.get(name);
		if (!g) {
			g = new Map();
			this.groups.set(name, g);
		}
		return g;
	}

	setGroup(name) { this.group = name; }
	hasGroup(name) { return this.groups.has(name) && name !== '<default>'; }
	groupList() {
		return [...this.groups.keys()].filter((g) => g !== '<default>' && this.groups.get(g).size > 0).sort(cmp);
	}
	deleteGroup(name) { this.groups.delete(name); }

	hasKey(key) {
		const g = this.groups.get(this.group);
		return !!g && g.has(key);
	}
	_raw(key) {
		const g = this.groups.get(this.group);
		if (!g) return undefined;
		return g.get(key);
	}
	readEntry(key, def = '') {
		const v = this._raw(key);
		return v === undefined ? def : v;
	}
	readEntryUntranslated(key, def = '') { return this.readEntry(key, def); }
	readNumEntry(key, def = 0) {
		const v = this._raw(key);
		if (v === undefined) return def;
		const s = v.trim();
		if (!/^[+-]?\d+$/.test(s)) return def;
		return parseInt(s, 10);
	}
	readDoubleNumEntry(key, def = 0) {
		const v = this._raw(key);
		if (v === undefined) return def;
		const n = parseFloat(v);
		return isNaN(n) ? def : n;
	}
	readBoolEntry(key, def = false) {
		const v = this._raw(key);
		if (v === undefined) return def;
		const s = v.trim().toLowerCase();
		if (s === 'true' || s === 'on' || s === 'yes' || s === '1') return true;
		if (s === 'false' || s === 'off' || s === 'no' || s === '0') return false;
		return def;
	}
	readPointEntry(key, def = { x: 0, y: 0 }) {
		const v = this._raw(key);
		if (v === undefined) return def;
		const m = /^\s*([+-]?\d+)\s*,\s*([+-]?\d+)/.exec(v);
		if (!m) return def;
		return { x: parseInt(m[1], 10), y: parseInt(m[2], 10) };
	}
	readListEntry(key) {
		const v = this._raw(key);
		if (v === undefined || v === '') return [];
		return v.split(',');
	}

	writeEntry(key, value) {
		let s;
		if (typeof value === 'boolean') s = value ? 'true' : 'false';
		else if (typeof value === 'number') s = Number.isInteger(value) ? String(value) : fmtDouble(value);
		else if (Array.isArray(value)) s = value.join(',');
		else if (value && typeof value === 'object' && 'x' in value) s = `${Math.trunc(value.x)},${Math.trunc(value.y)}`;
		else s = String(value ?? '');
		this._g(this.group).set(key, s);
	}
	writeDouble(key, d) { this._g(this.group).set(key, fmtDouble(d)); }

	toString() {
		const out = [];
		for (const name of this.groupList()) {
			out.push(`[${name}]`);
			const g = this.groups.get(name);
			for (const k of [...g.keys()].sort(cmp)) out.push(`${k}=${escapeValue(g.get(k))}`);
			out.push('');
		}
		return out.join('\n');
	}

	clone() { return new KConfig(this.toString()); }
}

function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

export { fmtDouble };
