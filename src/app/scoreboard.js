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
		this.el = h('div', { class: 'scoreboard-wrap' });
		this.render();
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
		this.el.replaceChildren(table);
	}

	_ensureVisible() {
		const cell = this.el.querySelector('td.cur');
		if (cell && cell.scrollIntoView) {
			const wr = this.el.getBoundingClientRect(), cr = cell.getBoundingClientRect();
			if (cr.right > wr.right || cr.left < wr.left + 80) this.el.scrollLeft += cr.left - wr.left - wr.width / 2;
		}
	}
}
