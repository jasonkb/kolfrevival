// Tiny KDE-3-flavoured widget toolkit: actions, menus, toolbar, dialogs.

import assets from './assets.gen.js';

export function h(tag, attrs = {}, ...children) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs || {})) {
		if (v === undefined || v === null || v === false) continue;
		if (k === 'class') el.className = v;
		else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
		else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
		else if (k === 'text') el.textContent = v;
		else el.setAttribute(k, v === true ? '' : v);
	}
	for (const c of children.flat()) {
		if (c === null || c === undefined || c === false) continue;
		el.append(c instanceof Node ? c : document.createTextNode(String(c)));
	}
	return el;
}

export function iconUrl(name, size = 16) {
	return assets.icons[`cr${size}-action-${name}`] || assets.icons[`cr16-action-${name}`] || assets.icons[`cr22-action-${name}`] || null;
}
export function icon(name, size = 16) {
	// KDE 3's crystal set here has no redo arrow: mirror the undo one
	if (name === 'edit-redo' && !iconUrl(name, size)) { const i = icon('edit-undo', size); i.style.transform = 'scaleX(-1)'; return i; }
	const u = iconUrl(name, size);
	return u ? h('img', { src: u, alt: '', width: size, height: size, draggable: 'false' }) : h('span');
}

// ---- KAction ----
export class Action {
	constructor(opts) {
		Object.assign(this, { enabled: true, checkable: false, checked: false }, opts);
		this.listeners = new Set();
	}
	setEnabled(y) { if (this.enabled !== !!y) { this.enabled = !!y; this.changed(); } }
	setChecked(y) { if (this.checked !== !!y) { this.checked = !!y; this.changed(); } }
	setText(t) { this.text = t; this.changed(); }
	changed() { for (const l of this.listeners) l(this); }
	trigger(...args) {
		if (!this.enabled) return;
		if (this.checkable) {
			this.checked = !this.checked;
			this.changed();
			if (this.onToggle) this.onToggle(this.checked);
		}
		if (this.onTrigger) this.onTrigger(...args);
	}
	label() { return this.checkable && this.checked && this.checkedText ? this.checkedText : this.text; }
}

export function stripAmp(s) { return String(s).replace(/&(.)/g, '$1').replace(/&&/g, '&'); }

function closeAllPopups() {
	for (const p of document.querySelectorAll('.popup')) p.remove();
	for (const m of document.querySelectorAll('.menubar')) {
		m.classList.remove('active');
		for (const i of m.querySelectorAll('.mb-item.open')) i.classList.remove('open');
	}
	document.removeEventListener('pointerdown', onDocDown, true);
}
function onDocDown(e) {
	if (!e.target.closest('.popup') && !e.target.closest('.menubar')) closeAllPopups();
}

// items: array of Action | '-' | { text, items } (submenu) | { text, list: () => [...] }
export function popupMenu(items, x, y, opts = {}) {
	const pop = h('div', { class: 'popup', role: 'menu' });
	const entries = [];
	for (const it of items) {
		if (it === '-') { pop.append(h('div', { class: 'sep' })); continue; }
		if (it.items || it.list) {
			const row = h('div', { class: 'mi' + (it.enabled === false ? ' disabled' : ''), role: 'menuitem' },
				h('span', { class: 'ic' }), h('span', { text: stripAmp(it.text) }), h('span'), h('span', { class: 'sub', text: '▶' }));
			row.addEventListener('pointerenter', () => openSub(row, it));
			row.addEventListener('click', () => openSub(row, it));
			pop.append(row);
			entries.push(row);
			continue;
		}
		const a = it;
		const row = h('div', { class: 'mi' + (a.enabled ? '' : ' disabled'), role: 'menuitem' });
		const ic = h('span', { class: 'ic' });
		if (a.checkable && !a.icon) ic.append(h('span', { class: 'check' + (a.checked ? ' on' : '') }));
		else if (a.icon) ic.append(icon(a.icon, 16));
		if (a.checkable && a.icon && a.checked) row.style.fontWeight = 'bold';
		row.append(ic, h('span', { text: stripAmp(a.label()) }), h('span', { class: 'acc', text: a.shortcutText || '' }), h('span'));
		row.addEventListener('click', (e) => {
			e.stopPropagation();
			if (!a.enabled) return;
			closeAllPopups();
			a.trigger();
		});
		row.addEventListener('pointerenter', () => { for (const s of pop.querySelectorAll(':scope ~ .popup.sub-of')) s.remove(); closeSubs(pop); });
		pop.append(row);
		entries.push(row);
	}
	document.body.append(pop);
	const r = pop.getBoundingClientRect();
	let px = x, py = y;
	if (px + r.width > innerWidth - 4) px = Math.max(4, innerWidth - r.width - 4);
	if (py + r.height > innerHeight - 4) py = Math.max(4, innerHeight - r.height - 4);
	pop.style.left = px + 'px';
	pop.style.top = py + 'px';
	pop._subs = [];
	function closeSubs(p) { for (const s of p._subs || []) { closeSubs(s); s.remove(); } p._subs = []; }
	function openSub(row, it) {
		closeSubs(pop);
		const rr = row.getBoundingClientRect();
		const list = it.list ? it.list() : it.items;
		const sub = popupMenu(list, rr.right - 2, rr.top - 3, { nested: true });
		pop._subs.push(sub);
	}
	if (!opts.nested) setTimeout(() => document.addEventListener('pointerdown', onDocDown, true), 0);
	return pop;
}

export class MenuBar {
	constructor(menus) {
		this.el = h('div', { class: 'menubar', role: 'menubar' });
		this.menus = menus;
		for (const m of menus) {
			const item = h('div', { class: 'mb-item', role: 'menuitem', text: stripAmp(m.text) });
			const open = () => {
				closeAllPopups();
				this.el.classList.add('active');
				item.classList.add('open');
				const r = item.getBoundingClientRect();
				popupMenu(typeof m.items === 'function' ? m.items() : m.items, r.left, r.bottom);
			};
			item.addEventListener('pointerdown', (e) => {
				e.preventDefault();
				if (item.classList.contains('open')) { closeAllPopups(); return; }
				open();
			});
			item.addEventListener('pointerenter', () => {
				if (this.el.classList.contains('active') && !item.classList.contains('open')) open();
			});
			m.el = item;
			this.el.append(item);
		}
	}
}

export class ToolBar {
	constructor() {
		this.el = h('div', { class: 'toolbar', role: 'toolbar' });
	}
	addAction(a) {
		const b = h('button', { class: 'tb-btn', title: stripAmp(a.text) + (a.shortcutText ? ` (${a.shortcutText})` : ''), 'aria-label': stripAmp(a.text) }, icon(a.icon, 22));
		const sync = () => {
			b.disabled = !a.enabled;
			b.classList.toggle('on', a.checkable && a.checked);
			b.title = stripAmp(a.label()) + (a.shortcutText ? ` (${a.shortcutText})` : '');
		};
		a.listeners.add(sync);
		sync();
		b.addEventListener('click', () => a.trigger());
		b.addEventListener('mousedown', (e) => e.preventDefault());
		this.el.append(b);
		return b;
	}
	addSeparator() { this.el.append(h('div', { class: 'tb-sep' })); }
	addWidget(w) { this.el.append(w); }
}

// ---- dialogs ----
let dialogDepth = 0;
export function isDialogOpen() { return dialogDepth > 0; }

export function dialog({ title, body, buttons = [], icon: ic, onKey, wide, className }) {
	return new Promise((resolve) => {
		dialogDepth++;
		const prevFocus = document.activeElement;
		const titlebar = h('div', { class: 'kwin-title' },
			h('img', { src: assets.pics['hi16-app-kolf'], alt: '' }),
			h('span', { class: 'cap', text: title || 'Kolf' }));
		const btnRow = h('div', { class: 'dbuttons' });
		const box = h('div', { class: 'kdialog' + (className ? ' ' + className : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Kolf' },
			titlebar, h('div', { class: 'dbody' }, body), btnRow);
		if (wide) box.style.maxWidth = wide;
		const ov = h('div', { class: 'overlay' }, box);
		let done = false;
		const finish = (v) => {
			if (done) return;
			done = true;
			dialogDepth--;
			ov.remove();
			document.removeEventListener('keydown', keyh, true);
			if (prevFocus && prevFocus.focus) prevFocus.focus();
			resolve(v);
		};
		let defBtn = null;
		for (const b of buttons) {
			const el = h('button', { class: 'kbtn' + (b.default ? ' default' : '') + (b.left ? ' left' : '') }, b.icon ? icon(b.icon) : null, stripAmp(b.text));
			el.addEventListener('click', async () => {
				if (b.validate && !(await b.validate())) return;
				finish(typeof b.value === 'function' ? b.value() : b.value);
			});
			if (b.default) defBtn = el;
			if (b.el) b.el(el);
			btnRow.append(el);
		}
		if (!buttons.length) btnRow.remove();
		const keyh = (e) => {
			if (!document.body.contains(ov)) return;
			// only the topmost dialog handles keys
			const all = document.querySelectorAll('.overlay');
			if (all[all.length - 1] !== ov) return;
			if (onKey && onKey(e, finish)) { e.preventDefault(); e.stopPropagation(); return; }
			if (e.key === 'Escape') {
				const c = buttons.find((b) => b.cancel);
				e.preventDefault(); e.stopPropagation();
				finish(c ? (typeof c.value === 'function' ? c.value() : c.value) : undefined);
			} else if (e.key === 'Enter' && defBtn && !(e.target && e.target.tagName === 'TEXTAREA')) {
				if (e.target && e.target.tagName === 'BUTTON') return;
				e.preventDefault(); e.stopPropagation();
				defBtn.click();
			} else {
				e.stopPropagation();
			}
		};
		document.addEventListener('keydown', keyh, true);
		document.body.append(ov);
		const f = box.querySelector('[autofocus]') || defBtn || box.querySelector('button');
		// like a KDE line edit: a text field that gets focus starts with its text selected, ready to type over
		if (f) setTimeout(() => { f.focus(); if (f.tagName === 'INPUT' && f.type === 'text' && f.select) f.select(); }, 0);
		box._finish = finish;
	});
}

function msgBody(kind, text, extra) {
	const iconName = kind === 'warning' ? 'messagebox_warning' : kind === 'error' ? 'messagebox_critical' : 'messagebox_info';
	const t = h('div', { class: 'text' });
	if (text instanceof Node) t.append(text);
	else t.textContent = text;
	if (extra) t.append(extra);
	return h('div', { class: 'msgbox' }, h('img', { class: 'big', src: assets.icons['cr32-action-' + iconName], alt: '' }), t);
}

// "Don't show again" storage (KMessageBox::dontShowAgain)
const NOTIFY_KEY = 'kolf.notify';
export function notifyGet(name) {
	try { return JSON.parse(localStorage.getItem(NOTIFY_KEY) || '{}')[name]; } catch { return undefined; }
}
export function notifySet(name, v) {
	try {
		const o = JSON.parse(localStorage.getItem(NOTIFY_KEY) || '{}');
		o[name] = v;
		localStorage.setItem(NOTIFY_KEY, JSON.stringify(o));
	} catch { /* ignore */ }
}
export function notifyResetAll() {
	try { localStorage.removeItem(NOTIFY_KEY); } catch { /* ignore */ }
}

export async function information(text, caption = 'Information', dontShowAgainName = null, extra = null) {
	if (dontShowAgainName && notifyGet(dontShowAgainName)) return;
	let cb = null;
	const body = h('div', {}, msgBody('info', text, extra));
	if (dontShowAgainName) {
		cb = h('input', { type: 'checkbox' });
		body.append(h('div', { class: 'dontask' }, h('label', { class: 'kcheck' }, cb, "Do not show this message again")));
	}
	await dialog({ title: caption, body, buttons: [{ text: '&OK', value: true, default: true, cancel: true, icon: 'ok' }] });
	if (cb && cb.checked) notifySet(dontShowAgainName, true);
}

export async function sorry(text, caption = 'Sorry') {
	await dialog({ title: caption, body: msgBody('warning', text), buttons: [{ text: '&OK', value: true, default: true, cancel: true, icon: 'ok' }] });
}

export async function errorBox(text, caption = 'Error') {
	await dialog({ title: caption, body: msgBody('error', text), buttons: [{ text: '&OK', value: true, default: true, cancel: true, icon: 'ok' }] });
}

export async function informationList(text, list, caption = 'Information', dontShowAgainName = null) {
	const ul = h('ul', {}, list.map((s) => h('li', { text: s })));
	return information(text, caption, dontShowAgainName, ul);
}

// returns 'yes' | 'no' | 'cancel'
export async function warningYesNoCancel(text, caption, yesText = '&Yes', noText = '&No', dontAskName = null) {
	if (dontAskName) {
		const prev = notifyGet(dontAskName);
		if (prev === 'yes' || prev === 'no') return prev;
	}
	let cb = null;
	const body = h('div', {}, msgBody('warning', text));
	if (dontAskName) {
		cb = h('input', { type: 'checkbox' });
		body.append(h('div', { class: 'dontask' }, h('label', { class: 'kcheck' }, cb, 'Do not ask again')));
	}
	const r = await dialog({
		title: caption || 'Warning', body,
		buttons: [
			{ text: yesText, value: 'yes', default: true },
			{ text: noText, value: 'no' },
			{ text: '&Cancel', value: 'cancel', cancel: true, icon: 'cancel' },
		],
	});
	if (cb && cb.checked && (r === 'yes' || r === 'no')) notifySet(dontAskName, r);
	return r ?? 'cancel';
}

export async function questionYesNo(text, caption, yesText = '&Yes', noText = '&No') {
	const r = await dialog({
		title: caption || 'Question', body: msgBody('info', text),
		buttons: [{ text: yesText, value: true, default: true }, { text: noText, value: false, cancel: true }],
	});
	return !!r;
}

// KComboBoxDialog::getItem
export async function comboBoxDialog(text, caption, items, value, dontAskAgainName) {
	if (dontAskAgainName) {
		const prev = notifyGet(dontAskAgainName);
		if (prev && items.includes(prev)) return prev;
	}
	const combo = h('select', { class: 'kcombo', autofocus: true }, items.map((i) => h('option', { value: i, text: i, selected: i === value })));
	let cb = null;
	const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minWidth: '280px' } }, h('div', { text }), combo);
	if (dontAskAgainName) {
		cb = h('input', { type: 'checkbox' });
		body.append(h('label', { class: 'kcheck' }, cb, 'Do not ask again'));
	}
	await dialog({ title: caption, body, buttons: [{ text: '&OK', value: true, default: true, cancel: true, icon: 'ok' }] });
	const t = combo.value;
	if (cb && cb.checked && dontAskAgainName && t) notifySet(dontAskAgainName, t);
	return t;
}

export async function getText(caption, label, value = '', opts = {}) {
	const input = h(opts.multiline ? 'textarea' : 'input', { class: 'kedit', autofocus: true, rows: opts.rows || 8, spellcheck: 'false' });
	input.value = value;
	const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 'min(360px, 80vw)' } }, h('label', { text: label }), input);
	if (opts.note) body.append(h('div', { class: 'hint', style: { color: '#555', fontSize: '11px' }, text: opts.note }));
	setTimeout(() => { input.focus(); if (input.select) input.select(); }, 10);
	const ok = await dialog({
		title: caption, body,
		buttons: [{ text: '&OK', value: true, default: true, icon: 'ok' }, { text: '&Cancel', value: false, cancel: true, icon: 'cancel' }],
	});
	return ok ? input.value : null;
}

// A brief note. Kolf shows it in its own status bar (see main.js); this
// floating one is only for before there's a Kolf window.
let toastSink = null;
export function setToastSink(fn) { toastSink = fn; }
export function toast(text, ms = 2600) {
	if (toastSink) { toastSink(text, Math.max(ms, 3500)); return; }
	for (const old of document.querySelectorAll('.toast')) old.remove();
	const t = h('div', { class: 'toast', role: 'status', text });
	document.body.append(t);
	setTimeout(() => t.remove(), ms);
}

export { closeAllPopups };
