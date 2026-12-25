// Port of Kolf's ScoreBoard (a QTable): one row per player plus "Par",
// one column per hole plus "Total".

import { h } from './ui.js';
import { colorCss } from '../engine/qcolor.js';

export class ScoreBoard {
	constructor() {
		this.players = []; // {name, color}
		this.cols = []; // per hole: { par }
		this.scores = []; // [row][col] -> number|''
		this.cur = null;
		this.wrap = h('div', { class: 'scoreboard-wrap' });
		// as wide as the whole course's columns, unseen: Kolf's window has room for them
		// from the start, rather than growing as each hole adds its own
		this.holes = 0;
		this.room = h('div', { class: 'scoreboard-room', 'aria-hidden': 'true' });
		this.el = h('div', { class: 'scoreboard-box' }, this.room, this.wrap);
		this.render();
	}

	setHoles(n) {
		this.holes = n;
		this.renderRoom();
	}

	renderRoom() {
		const n = Math.max(this.holes, this.cols.length);
		const key = n + '|' + this.players.map((p) => p.name).join('|');
		if (key === this.roomKey) return;
		this.roomKey = key;
		const cells = (tag) => Array.from({ length: n }, () => h(tag, { text: '10' }));
		this.room.replaceChildren(h('table', { class: 'scoreboard' },
			h('thead', {}, h('tr', {}, h('th'), cells('th'), h('th', { text: 'Total' }))),
			h('tbody', {}, this.players.map((p) => h('tr', {}, h('th', {}, h('span', { class: 'swatch' }), p.name), cells('td'), h('td', { class: 'tot', text: '100' }))))));
	}

	// Too wide even for that? Then its scrollbar is there from the start as well.
	fit() {
		const t = this.room.firstChild;
		this.wrap.classList.toggle('scrolls', !!t && t.offsetWidth > this.wrap.clientWidth + 1);
	}

	newHole(par) {
		this.cols.push({ par });
		for (const r of this.scores) r.push('');
		this.render();
	}

	newPlayer(name, color) {
		this.players.push({ name, color });
		this.scores.push(this.cols.map(() => ''));
		this.render();
	}

	setScore(id, hole, score) {
		const row = this.scores[id - 1];
		if (!row) return;
		while (row.length < hole) row.push('');
		row[hole - 1] = score > 0 ? score : '';
		this.cur = { row: id - 1, col: hole - 1 };
		this.render();
		this._ensureVisible();
	}

	parChanged(hole, par) {
		if (this.cols[hole - 1]) this.cols[hole - 1].par = par;
		this.render();
	}

	setCurrentCell(row, col) {
		this.cur = { row, col };
		this.render();
		this._ensureVisible();
	}

	total(id) {
		if (id - 1 === this.players.length) return { name: 'Par', total: this.cols.reduce((s, c) => s + (c.par || 0), 0) };
		const row = this.scores[id - 1];
		if (!row) return { name: '', total: 0 };
		return { name: this.players[id - 1].name, total: row.reduce((s, v) => s + (Number(v) || 0), 0) };
	}

	parTotal() { return this.cols.reduce((s, c) => s + (c.par || 0), 0); }

	render() {
		const head = h('tr', {}, h('th', { text: '' }), this.cols.map((_, i) => h('th', { text: String(i + 1) })), h('th', { text: 'Total' }));
		const rows = this.players.map((p, r) =>
			h('tr', {},
				h('th', { title: p.name }, p.color ? h('span', { class: 'swatch', style: { background: colorCss(p.color) } }) : null, p.name),
				this.cols.map((_, c) => h('td', { class: this.cur && this.cur.row === r && this.cur.col === c ? 'cur' : null, text: String(this.scores[r][c] ?? '') })),
				h('td', { class: 'tot', text: String(this.total(r + 1).total) })));
		const par = h('tr', { class: 'par' }, h('th', { text: 'Par' }), this.cols.map((c) => h('td', { text: String(c.par) })), h('td', { class: 'tot', text: String(this.parTotal()) }));
		const table = h('table', { class: 'scoreboard' }, h('thead', {}, head), h('tbody', {}, rows, par));
		this.wrap.replaceChildren(table);
		this.renderRoom();
	}

	_ensureVisible() {
		const cell = this.wrap.querySelector('td.cur');
		if (cell && cell.scrollIntoView) {
			const wr = this.wrap.getBoundingClientRect(), cr = cell.getBoundingClientRect();
			if (cr.right > wr.right || cr.left < wr.left + 80) this.wrap.scrollLeft += cr.left - wr.left - wr.width / 2;
		}
	}
}
