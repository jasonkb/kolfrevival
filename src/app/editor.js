// Port of Kolf's Editor widget (editor.cpp) and every object's Config widget
// (BridgeConfig, WindmillConfig, FloaterConfig, SignConfig, EllipseConfig,
// SlopeConfig, BlackHoleConfig, HoleConfig, PoolBallConfig).

import { h, icon } from './ui.js';
import { OBJECTS } from '../kolf/game.js';
import { gradientI18nKeys, GRADIENT_ORDER } from '../kolf/slope.js';

function check(label, checked, onChange) {
	const cb = h('input', { type: 'checkbox' });
	cb.checked = !!checked;
	cb.addEventListener('change', () => onChange(cb.checked));
	const l = h('label', { class: 'kcheck' }, cb, label);
	l.input = cb;
	l.setEnabled = (y) => { cb.disabled = !y; l.classList.toggle('disabled', !y); };
	return l;
}

function slider(min, max, step, value, onChange) {
	const s = h('input', { type: 'range', class: 'kslider grow', min, max, step });
	s.value = value;
	s.addEventListener('input', () => onChange(Number(s.value)));
	return s;
}

function spin(min, max, step, value, onChange, opts = {}) {
	const i = h('input', { type: 'number', class: 'kedit', min, max, step, style: { width: (opts.width || 70) + 'px' } });
	i.value = value;
	const fire = () => {
		let v = Number(i.value);
		if (!isFinite(v)) return;
		if (opts.wrap) {
			const span = max - min + 1;
			v = ((v - min) % span + span) % span + min;
		} else v = Math.max(min, Math.min(max, v));
		if (String(v) !== i.value) i.value = v;
		onChange(v);
	};
	i.addEventListener('change', fire);
	i.addEventListener('input', () => { if (i.value !== '' && isFinite(Number(i.value))) onChange(Math.max(min, Math.min(max, Number(i.value)))); });
	return i;
}

// KDoubleNumInput with slider
function doubleInput(min, max, step, value, onChange) {
	const s = slider(min, max, step, value, (v) => { n.value = v; onChange(v); });
	const n = h('input', { type: 'number', class: 'kedit', min, max, step: 'any', style: { width: '64px' } });
	n.value = value;
	n.addEventListener('change', () => {
		let v = Number(n.value);
		if (!isFinite(v)) return;
		v = Math.max(min, Math.min(max, v));
		n.value = v;
		s.value = v;
		onChange(v);
	});
	return h('span', { class: 'row grow', style: { display: 'flex', gap: '6px', flex: '1' } }, n, s);
}

function bridgeWalls(bridge, changed) {
	const top = check('Top', bridge.topWallVisible(), (y) => { bridge.setTopWallVisible(y); changed(); });
	const bot = check('Bottom', bridge.botWallVisible(), (y) => { bridge.setBotWallVisible(y); changed(); });
	const left = check('Left', bridge.leftWallVisible(), (y) => { bridge.setLeftWallVisible(y); changed(); });
	const right = check('Right', bridge.rightWallVisible(), (y) => { bridge.setRightWallVisible(y); changed(); });
	const grid = h('div', { class: 'grid4' },
		h('span', { text: 'Walls on:' }), top, h('span'),
		left, bot, right);
	return { el: grid, top, bot, left, right };
}

export function buildConfig(target, game) {
	let startedUp = false;
	const changed = () => { if (startedUp) game.setModified(true); };
	const cfg = target && target.config ? target.config() : null;
	const box = h('div', { class: 'cfg' });

	if (target && target === game.holeInfo) {
		const hi = game.holeInfo;
		const name = h('input', { class: 'kedit grow', value: hi.untranslatedName() });
		name.value = hi.untranslatedName();
		name.addEventListener('input', () => { hi.setName(name.value); hi.setUntranslatedName(name.value); changed(); });
		const author = h('input', { class: 'kedit grow' });
		author.value = hi.author();
		author.addEventListener('input', () => { hi.setAuthor(author.value); changed(); });
		const par = spin(1, 15, 1, hi.par(), (v) => { hi.setPar(v); changed(); }, { width: 56 });
		const maxSel = h('select', { class: 'kcombo', title: 'Maximum number of strokes player can take on this hole.' },
			h('option', { value: hi.lowestMaxStrokes(), text: 'Unlimited' }),
			Array.from({ length: 30 - hi.lowestMaxStrokes() }, (_, i) => h('option', { value: hi.lowestMaxStrokes() + 1 + i, text: String(hi.lowestMaxStrokes() + 1 + i) })));
		maxSel.value = String(hi.maxStrokes());
		maxSel.addEventListener('change', () => { hi.setMaxStrokes(Number(maxSel.value)); changed(); });
		const border = check('Show border walls', hi.borderWalls(), (y) => { hi.borderWallsChanged(y); changed(); });
		box.append(
			h('div', { class: 'row' }, h('span', { text: 'Course name: ' }), name),
			h('div', { class: 'row' }, h('span', { text: 'Course author: ' }), author),
			h('div', { style: { flex: '1' } }),
			h('div', { class: 'row' }, h('span', { text: 'Par:' }), par, h('span', { class: 'grow' }), h('span', { text: 'Maximum:' }), maxSel),
			border);
	} else if (!cfg) {
		box.append(h('div', { text: 'No configuration options' }));
	} else {
		const it = cfg.item;
		switch (cfg.kind) {
			case 'bridge': {
				box.append(bridgeWalls(it, changed).el);
				break;
			}
			case 'windmill': {
				const bw = bridgeWalls(it, changed);
				box.append(bw.el, h('div', { style: { flex: '1' } }));
				const endChanged = (bottom) => {
					it.setBottom(bottom);
					changed();
					bw.bot.setEnabled(!bottom);
					if (startedUp) {
						bw.bot.input.checked = !bottom;
						it.setBotWallVisible(!bottom);
					}
					bw.top.setEnabled(bottom);
					if (startedUp) {
						bw.top.input.checked = bottom;
						it.setTopWallVisible(bottom);
					}
				};
				const bottomCheck = check('Windmill on bottom', it.bottom(), endChanged);
				box.append(bottomCheck,
					h('div', { class: 'row' }, h('span', { text: 'Slow' }), slider(1, 10, 1, it.curSpeed(), (v) => { it.setSpeed(v); changed(); }), h('span', { text: 'Fast' })));
				endChanged(bottomCheck.input.checked);
				break;
			}
			case 'floater': {
				box.append(bridgeWalls(it, changed).el, h('div', { style: { flex: '1' } }),
					h('div', { text: 'Moving speed' }),
					h('div', { class: 'row' }, h('span', { text: 'Slow' }), slider(0, 20, 1, it.curSpeed(), (v) => { it.setSpeed(v); changed(); }), h('span', { text: 'Fast' })));
				break;
			}
			case 'sign': {
				const ed = h('input', { class: 'kedit', style: { width: '100%' } });
				ed.value = it.text();
				ed.addEventListener('input', () => { it.setText(ed.value); changed(); });
				box.append(bridgeWalls(it, changed).el, h('div', { style: { flex: '1' } }), h('div', { text: 'Sign HTML:' }), ed);
				break;
			}
			case 'ellipse': {
				let sl;
				const lSlow = h('span', { text: 'Slow' }), lFast = h('span', { text: 'Fast' });
				const enable = (on) => {
					it.setChangeEnabled(on);
					if (sl) sl.disabled = !on;
					lSlow.classList.toggle('muted', !on);
					lFast.classList.toggle('muted', !on);
					changed();
				};
				const c = check('Enable show/hide', it.changeEnabled(), enable);
				sl = slider(1, 100, 1, 100 - it.changeEvery(), (v) => { it.setChangeEvery(100 - v); changed(); });
				box.append(c, h('div', { class: 'row' }, lSlow, sl, lFast), h('div', { style: { flex: '1' } }));
				enable(it.changeEnabled());
				break;
			}
			case 'slope': {
				const combo = h('select', { class: 'kcombo' }, GRADIENT_ORDER.map((t) => h('option', { value: gradientI18nKeys[t], text: gradientI18nKeys[t] })));
				combo.value = gradientI18nKeys[it.curType()];
				combo.addEventListener('change', () => { it.setGradient(combo.value); changed(); if (game.isEditing()) game.updateHighlighter(); });
				const rev = check('Reverse direction', it.isReversed(), (y) => { it.setReversed(y); changed(); });
				const grade = doubleInput(0, 8, 1, it.curGrade(), (v) => { it.setGrade(v); changed(); });
				const stuck = check('Unmovable', it.isStuckOnGround(), (y) => { it.setStuckOnGround(y); changed(); });
				stuck.title = 'Whether or not this slope can be moved by other objects, like floaters.';
				box.append(combo, h('div', { style: { flex: '1' } }), rev, h('div', { class: 'row' }, h('span', { text: 'Grade:' }), grade), stuck);
				break;
			}
			case 'blackhole': {
				const deg = spin(0, 359, 10, it.curExitDeg(), (v) => { it.setExitDeg(v); changed(); }, { wrap: true, width: 70 });
				box.append(
					h('div', { text: 'Exiting ball angle:' }),
					h('div', { class: 'row' }, deg, h('span', { text: 'degrees' })),
					h('div', { style: { flex: '1' } }),
					h('div', { class: 'row' }, h('span', { text: 'Minimum exit speed:' }), doubleInput(0, 8, 1, it.minSpeed(), (v) => { it.setMinSpeed(v); changed(); })),
					h('div', { class: 'row' }, h('span', { text: 'Maximum:' }), doubleInput(1, 10, 1, it.maxSpeed(), (v) => { it.setMaxSpeed(v); changed(); })));
				break;
			}
			case 'poolball': {
				box.append(h('div', { style: { flex: '1' } }), h('div', { text: 'Number:' }),
					h('div', { class: 'row' }, doubleInput(1, 15, 1, it.number(), (v) => { it.setNumber(Math.round(v)); changed(); })), h('div', { style: { flex: '1' } }));
				break;
			}
			default:
				box.append(h('div', { text: 'No configuration options' }));
		}
	}
	startedUp = true; // Config::ctorDone()
	return box;
}

export class Editor {
	constructor(game, onAdd, history = {}) {
		this.game = game;
		this.el = h('div', { class: 'editor' });
		const list = h('div', { class: 'klist', role: 'listbox', 'aria-label': 'Add object' });
		for (const obj of OBJECTS) {
			const li = h('div', { class: 'li', role: 'option', text: obj.name, title: obj.plugin ? `Plugin by ${obj.author}` : '' });
			li.addEventListener('click', () => {
				for (const x of list.querySelectorAll('.li')) x.classList.remove('sel');
				li.classList.add('sel');
			});
			// KListBox::executed — single click in KDE's default single-click mode
			li.addEventListener('click', () => onAdd(obj));
			list.append(li);
		}
		this.cfgHolder = h('div', { style: { display: 'flex', flex: '2', minWidth: '0' } });
		// (browser) undo and redo every editing step
		this.undoBtn = h('button', { class: 'kbtn tb', type: 'button', title: 'Undo Edit (Ctrl+Z)', 'aria-label': 'Undo edit' }, icon('edit-undo'));
		this.redoBtn = h('button', { class: 'kbtn tb redo', type: 'button', title: 'Redo Edit (Ctrl+Shift+Z)', 'aria-label': 'Redo edit' }, icon('edit-redo'));
		this.undoBtn.addEventListener('click', () => history.undo && history.undo());
		this.redoBtn.addEventListener('click', () => history.redo && history.redo());
		this.setUndo(false, false);
		const head = h('div', { class: 'addhead' }, h('span', { text: 'Add object:' }), h('span', { class: 'undoredo' }, this.undoBtn, this.redoBtn));
		this.el.append(h('div', { class: 'addlist' }, head, list), this.cfgHolder);
	}
	setUndo(canUndo, canRedo) {
		this.undoBtn.disabled = !canUndo;
		this.redoBtn.disabled = !canRedo;
	}
	setItem(item) {
		const box = buildConfig(item, this.game);
		box.style.flex = '1';
		this.cfgHolder.replaceChildren(box);
	}
}
