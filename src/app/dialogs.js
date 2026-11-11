// Kolf dialogs: New Game (NewGameDialog), High Scores (KScoreDialog),
// handbook, about, saved games, and the course sharing dialogs.

import assets from './assets.gen.js';
import { h, dialog, icon, information, questionYesNo, toast, errorBox } from './ui.js';
import { Qt, parseColor, colorName, colorCss } from '../engine/qcolor.js';
import { KConfig } from '../engine/kconfig.js';
import { KolfGame, Player } from '../kolf/game.js';
import { builtinEntries, localEntries, courseText, infoFor, invalidateInfo, scoreKeyFor } from './catalog.js';
import { getSettings, setSetting, putLocalCourse, newLocalId, deleteLocalCourse, getLocalScores, listSavedGames, deleteSavedGame } from './storage.js';
import { isOnline, canShare, subscribeSharedCourses, fetchScores, onlineState, profiles, onlineWhere } from './online.js';
import { renderThumbnail } from './view.js';
import { gameList, lookalike, distinctColor } from './net.js';

// "lots o' colors :)"
// Kolf 1.1 started with yellow and blue; the first two players now get bright pink and bright purple
export const BRIGHT_PINK = '#ff1493', BRIGHT_PURPLE = '#9b30ff';
export const START_COLORS = [BRIGHT_PINK, BRIGHT_PURPLE, 'yellow', 'blue', 'red', 'lightGray', 'cyan', 'darkBlue', 'darkGray', 'darkYellow'].map((n) => (n.startsWith('#') ? parseColor(n) : Qt[n]));

const thumbCache = new Map();
async function thumbFor(ref, text) {
	if (thumbCache.has(ref)) return thumbCache.get(ref);
	const p = renderThumbnail(KolfGame, Player, text, 1, 200).catch(() => null);
	thumbCache.set(ref, p);
	return p;
}

export function validateCourseText(text) {
	if (typeof text !== 'string' || text.length > 2_000_000) return 'That file is too large to be a Kolf course.';
	const cfg = new KConfig(text);
	const groups = cfg.groupList();
	if (!groups.some((g) => /^\d+-hole@/.test(g)) && !groups.some((g) => /^\d+-\w+@-?\d+,-?\d+/.test(g)))
		return 'That does not look like a Kolf course file.';
	return null;
}

export function pickFiles(accept = '', multiple = true) {
	return new Promise((resolve) => {
		const input = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
		input.addEventListener('change', async () => {
			const out = [];
			for (const f of input.files) {
				try { out.push({ name: f.name, text: await f.text() }); } catch { /* ignore */ }
			}
			input.remove();
			resolve(out);
		});
		document.body.append(input);
		input.click();
		// if the user cancels we never hear back; that's fine
	});
}

export async function importCourseFiles() {
	const files = await pickFiles('.kolf,.kourse,text/plain,*', true);
	const added = [];
	let dup = false;
	for (const f of files) {
		const err = validateCourseText(f.text);
		if (err) { await errorBox(`${f.name}: ${err}`); continue; }
		const info = KolfGame.courseInfo(f.text);
		const existing = localEntries().find((c) => c.name === info.name && c.author === info.author && c.holes === info.holes);
		if (existing) { dup = true; continue; }
		const c = putLocalCourse({ id: newLocalId(), text: f.text, name: info.name, author: info.author });
		added.push(c.id);
	}
	if (dup) await information('Chosen course is already on course list.');
	return added;
}

// ---------------- New Game ----------------

// One dialog for every way to start: everyone on this computer (the original
// New Game), or online, where you are one player and either host a game on
// the chosen course or join one somebody else is hosting.
export async function newGameDialog({ enableCourses, online: startOnline = false }) {
	const settings = getSettings();
	const editors = [];
	let unsubShared = () => {};
	let online = !!startOnline;

	// ---- Players page: on this computer ----
	const scroller = h('div', { class: 'players-scroller' });
	scroller.style.backgroundImage = `url(${assets.graphics.grass})`;
	const addButton = h('button', { class: 'kbtn' }, ' New Player');
	const enableButtons = () => { addButton.disabled = editors.length >= START_COLORS.length; };
	const playerRow = (ed, { removable = true } = {}) => {
		const nameInput = h('input', { class: 'kedit', 'aria-label': 'Player name', maxlength: 40 });
		nameInput.value = ed.name;
		nameInput.addEventListener('input', () => { ed.name = nameInput.value; });
		const picker = h('input', { type: 'color', 'aria-label': 'Ball color' });
		picker.value = colorName(ed.color);
		const cbtn = h('span', { class: 'colorbtn', style: { background: colorCss(ed.color) }, title: 'Ball color' }, picker);
		picker.addEventListener('input', () => { ed.color = parseColor(picker.value); ed.colorTouched = true; cbtn.style.background = picker.value; });
		ed.setColor = (c) => { ed.color = c; picker.value = colorName(c); cbtn.style.background = colorCss(c); };
		let remove = null;
		if (removable) {
			remove = h('button', { class: 'kbtn' }, 'Remove');
			remove.addEventListener('click', () => {
				if (editors.length < 2) return;
				editors.splice(editors.indexOf(ed), 1);
				ed.row.remove();
				enableButtons();
			});
		}
		ed.row = h('div', { class: 'player-editor' }, nameInput, cbtn, remove);
		return ed.row;
	};
	const addPlayer = (name, color) => {
		if (editors.length >= START_COLORS.length) return;
		const ed = { name: name || `Player ${editors.length + 1}`, color: color || START_COLORS[editors.length] };
		editors.push(ed);
		scroller.append(playerRow(ed));
		enableButtons();
		return ed;
	};
	addButton.addEventListener('click', () => {
		const ed = addPlayer();
		if (ed) setTimeout(() => ed.row.querySelector('input').select(), 0);
	});
	if (Array.isArray(settings.players) && settings.players.length) {
		for (const p of settings.players.slice(0, START_COLORS.length)) addPlayer(p.name, parseColor(p.color));
	}
	if (!editors.length) { addPlayer(); addPlayer(); }
	const localPane = h('div', { class: 'pane' }, addButton, scroller);

	// ---- Players page: online ----
	const saved = settings.onlineMe || (settings.players || [])[0] || {};
	const me = { name: saved.name || 'Player 1', color: parseColor(saved.color) || START_COLORS[0] };
	const meScroller = h('div', { class: 'players-scroller me' }, playerRow(me, { removable: false }));
	meScroller.style.backgroundImage = `url(${assets.graphics.grass})`;
	if (startOnline) me.row.querySelector('input.kedit').setAttribute('autofocus', '');
	const games = gameList({ onChange: () => updateButtons(), onActivate: () => joinBtn && !joinBtn.disabled && joinBtn.click() });
	const hostCourse = h('b');
	const chooseCourse = h('button', { class: 'kbtn' }, 'Choose Course...');
	const onlinePane = h('div', { class: 'pane netlobby' },
		meScroller,
		h('h4', { text: 'Join a game' }), games.el,
		h('h4', { text: 'Or host a new one' }),
		h('div', { class: 'hostrow' }, h('span', {}, 'Course: ', hostCourse), chooseCourse),
		h('p', { class: 'note', text: 'Up to 6 players, each on their own device. Friends join from Play Online.' }));

	const playersTitle = h('h3');
	const playerPage = h('div', { class: 'page' }, playersTitle, localPane, onlinePane);

	// ---- Play: here or online ----
	const modeName = `playmode${Math.random().toString(36).slice(2, 7)}`;
	const hereRadio = h('input', { type: 'radio', name: modeName });
	const onlineRadio = h('input', { type: 'radio', name: modeName });
	const openBadge = h('span', { class: 'badge' });
	const modeBar = h('div', { class: 'playmode', role: 'radiogroup', 'aria-label': 'Where to play' },
		h('label', { class: 'kcheck' }, hereRadio, 'Everyone on this computer'),
		h('label', { class: 'kcheck' }, onlineRadio, 'Online, each on their own device', openBadge));
	hereRadio.addEventListener('change', () => setMode(false));
	onlineRadio.addEventListener('change', () => setMode(true));

	// ---- Course page ----
	let currentCourse = null;
	let entries = [];
	let shared = [];
	let sharedStatus = isOnline() ? 'loading' : 'offline';
	const courseList = h('div', { class: 'klist', role: 'listbox', 'aria-label': 'Courses', tabindex: 0 });
	const dName = h('div', { class: 'name' });
	const dAuthor = h('div');
	const dPar = h('span');
	const dHoles = h('span');
	const thumb = h('img', { class: 'thumb', alt: '' });
	const scoresBtn = h('button', { class: 'kbtn' }, 'Highscores');
	const addBtn = h('button', { class: 'kbtn' }, 'Add...');
	const removeBtn = h('button', { class: 'kbtn' }, 'Remove');
	const detail = h('div', { class: 'course-detail' }, dName, dAuthor, h('div', { style: { display: 'flex', gap: '10px' } }, dPar, dHoles), thumb,
		h('div', { class: 'btnrow' }, scoresBtn), h('hr', { style: { border: 'none', borderTop: '1px solid #c8c8c8', width: '100%', margin: '2px 0' } }),
		h('div', { class: 'btnrow' }, addBtn, removeBtn));

	const NEW = { ref: null, kind: 'new', name: 'Create New', author: 'You', holes: 0, par: 0 };
	const rebuild = () => {
		const locals = localEntries();
		entries = [];
		courseList.replaceChildren();
		const group = (title) => courseList.append(h('div', { class: 'grp', text: title }));
		const add = (e) => {
			entries.push(e);
			const li = h('div', { class: 'li' + (e.ref === currentCourse?.ref && e.kind === currentCourse?.kind ? ' sel' : ''), role: 'option' },
				e.name, e.kind === 'shared' && e.author ? h('span', { class: 'sub', text: ` — ${e.author}` }) : null);
			li.addEventListener('click', () => select(e));
			li.addEventListener('dblclick', () => { select(e); box._ok && box._ok(); });
			e.li = li;
			courseList.append(li);
		};
		if (locals.length) { group('Your Courses'); locals.forEach(add); }
		group('Shared Online');
		if (sharedStatus === 'offline') courseList.append(h('div', { class: 'li', style: { whiteSpace: 'normal', color: '#666' }, text: `Courses other people shared are available ${onlineWhere()}.` }));
		else if (sharedStatus === 'loading') courseList.append(h('div', { class: 'li', style: { color: '#666' }, text: 'Loading…' }));
		else if (sharedStatus === 'error') courseList.append(h('div', { class: 'li', style: { color: '#666' }, text: 'Shared courses can’t be reached right now.' }));
		else if (!shared.length) courseList.append(h('div', { class: 'li', style: { color: '#666', whiteSpace: 'normal' }, text: 'Nobody has shared a course yet. Make one and use Game → Share Course Online!' }));
		else shared.forEach((s) => add({ ref: `shared:${s.uid}/${s.cid}`, kind: 'shared', name: s.name, author: s.author, holes: s.holes, par: s.par, thumb: s.thumb, uid: s.uid, untranslatedName: s.name }));
		group('Kolf Courses');
		builtinEntries().forEach(add);
		if (!online) add(NEW);
		updateButtons();
		if (!currentCourse || !entries.find((e) => e.ref === currentCourse.ref && e.kind === currentCourse.kind)) {
			select(entries.find((e) => e.ref === settings.lastCourse) || entries.find((e) => e.kind === 'builtin') || NEW, true);
		} else select(entries.find((e) => e.ref === currentCourse.ref && e.kind === currentCourse.kind), true);
	};
	const select = async (e, quiet) => {
		currentCourse = e;
		updateButtons();
		for (const x of entries) if (x.li) x.li.classList.toggle('sel', x === e);
		if (!quiet && e.li) e.li.scrollIntoView({ block: 'nearest' });
		dName.textContent = e.name;
		dAuthor.textContent = `By ${e.author}`;
		dPar.textContent = `Par ${e.par}`;
		dHoles.textContent = `${e.holes} Holes`;
		removeBtn.disabled = e.kind !== 'local';
		scoresBtn.disabled = e.kind === 'new';
		thumb.removeAttribute('src');
		thumb.style.visibility = e.kind === 'new' ? 'hidden' : 'visible';
		if (e.kind === 'new') return;
		let url = e.thumb || null;
		if (!url) {
			const text = await courseText(e.ref).catch(() => null);
			if (text && currentCourse === e) url = await thumbFor(e.ref + (e.updated || ''), text);
		}
		if (currentCourse === e && url) thumb.src = url;
	};
	scoresBtn.addEventListener('click', async () => {
		if (!currentCourse || currentCourse.kind === 'new') return;
		await showHighScores(currentCourse.ref, currentCourse);
	});
	addBtn.addEventListener('click', async () => {
		const added = await importCourseFiles();
		rebuild();
		if (added.length) select(entries.find((e) => e.ref === added[added.length - 1]));
	});
	removeBtn.addEventListener('click', async () => {
		if (!currentCourse || currentCourse.kind !== 'local') return;
		if (!(await questionYesNo(`Remove "${currentCourse.name}" from your courses? This can't be undone.`, 'Remove Course', '&Remove', '&Cancel'))) return;
		deleteLocalCourse(currentCourse.ref);
		currentCourse = null;
		rebuild();
	});
	courseList.addEventListener('keydown', (ev) => {
		if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
		ev.preventDefault();
		const sel = entries.filter((x) => x.li);
		let i = sel.indexOf(currentCourse);
		i = Math.max(0, Math.min(sel.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)));
		select(sel[i]);
	});

	const coursePage = h('div', { class: 'page' }, h('h3', { text: 'Choose Course to Play' }),
		h('div', { class: 'course-page' }, courseList, detail));

	// ---- Options page ----
	const mode = h('input', { type: 'checkbox' });
	mode.checked = !!settings.competition;
	const optionsPage = h('div', { class: 'page' }, h('h3', { text: 'Game Options' }),
		h('label', { class: 'kcheck' }, mode, 'Strict mode'),
		h('div', { style: { maxWidth: '380px' }, text: 'In strict mode, undo, editing, and switching holes is not allowed. This is generally for competition. Only in strict mode are highscores kept.' }));

	// ---- tree list ----
	const pages = [{ name: 'Players', el: playerPage }];
	if (enableCourses) pages.push({ name: 'Course', el: coursePage });
	const optionsEntry = { name: 'Options', el: optionsPage };
	pages.push(optionsEntry);
	const nav = h('div', { class: 'klist nav' });
	const pageHolder = h('div', { class: 'page', style: { flex: '1' } });
	let shown = pages[0];
	const show = (p) => {
		shown = p;
		for (const x of pages) x.li.classList.toggle('sel', x === p);
		pageHolder.replaceChildren(p.el);
	};
	for (const p of pages) {
		p.li = h('div', { class: 'li', text: p.name });
		p.li.addEventListener('click', () => show(p));
		nav.append(p.li);
	}
	show(pages[0]);
	chooseCourse.addEventListener('click', () => show(pages[1]));
	const box = h('div', { class: 'treelist' }, nav, pageHolder);
	const coursePageTitle = coursePage.querySelector('h3');

	// ---- buttons ----
	let okBtn = null, joinBtn = null;
	const setLabel = (b, text) => { if (b) b.lastChild.textContent = text; };
	function updateButtons() {
		if (!okBtn) return;
		hostCourse.textContent = currentCourse && currentCourse.kind !== 'new' ? currentCourse.name : '—';
		const n = games.openCount();
		openBadge.textContent = n ? ` (${n} open)` : '';
		if (!online) {
			joinBtn.hidden = true;
			okBtn.disabled = false;
			setLabel(okBtn, 'OK');
			okBtn.classList.add('default');
			return;
		}
		const c = games.choice();
		joinBtn.hidden = !games.state.visible.length;
		joinBtn.disabled = !c;
		setLabel(joinBtn, c ? { join: 'Join', rejoin: 'Rejoin', watch: 'Watch' }[c.action] : 'Join');
		setLabel(okBtn, 'Host Game');
		okBtn.disabled = !games.available() || games.state.readOnly || !currentCourse || currentCourse.kind === 'new';
		// Enter joins the chosen game, or hosts when there isn't one
		joinBtn.classList.toggle('default', !!c);
		okBtn.classList.toggle('default', !c);
	}
	function setMode(on) {
		online = on;
		hereRadio.checked = !on;
		onlineRadio.checked = on;
		localPane.hidden = on;
		onlinePane.hidden = !on;
		playersTitle.textContent = on ? 'You' : 'Players';
		if (coursePageTitle) coursePageTitle.textContent = on ? 'Choose Course to Host' : 'Choose Course to Play';
		// online games are always strict (competition) games
		optionsEntry.li.hidden = on;
		if (on && shown === optionsEntry) show(pages[0]);
		if (enableCourses) rebuild();
		updateButtons();
	}

	if (enableCourses) {
		if (isOnline()) {
			unsubShared = subscribeSharedCourses((list) => { shared = list; sharedStatus = 'ok'; rebuild(); }, () => { sharedStatus = 'error'; rebuild(); });
		}
	}

	const pending = dialog({
		title: 'New Game', body: h('div', { class: 'newgame' }, modeBar, box), wide: '680px',
		onKey: (e) => {
			if (e.key !== 'Enter' || (e.target && (e.target.tagName === 'BUTTON' || e.target.tagName === 'TEXTAREA'))) return false;
			const b = online && !joinBtn.hidden && !joinBtn.disabled ? joinBtn : okBtn;
			if (!b.disabled) b.click();
			return true;
		},
		buttons: [
			{ text: '&Join', value: () => 'join', icon: 'forward', el: (b) => { joinBtn = b; } },
			{ text: '&OK', value: () => 'ok', default: true, icon: 'ok', el: (b) => { okBtn = b; box._ok = () => b.click(); } },
			{ text: '&Cancel', value: null, cancel: true, icon: 'cancel' },
		],
	});
	setMode(online); // now that the buttons exist
	const result = await pending;
	unsubShared();
	const joinChoice = games.choice();
	games.destroy();
	if (!result) return null;
	if (enableCourses && currentCourse && !(online && result === 'join')) setSetting('lastCourse', currentCourse.ref);
	if (online) {
		const you = { name: me.name.trim() || 'Player', color: me.color };
		if (result === 'join') {
			if (!joinChoice) return null;
			// a ball color nobody in that game already has (unless you picked yours)
			const taken = joinChoice.row.roster;
			if (!me.colorTouched && lookalike(colorName(you.color), taken)) you.color = parseColor(distinctColor(taken.map((p) => p.color)));
		}
		setSetting('onlineMe', { name: you.name, color: colorName(you.color) });
		const out = { name: you.name, color: colorName(you.color) };
		if (result === 'join') return { kind: joinChoice.action, id: joinChoice.id, me: out };
		return { kind: 'host', me: out, course: currentCourse };
	}
	const players = editors.map((e) => ({ name: e.name.trim() || 'Player', color: e.color }));
	setSetting('players', players.map((p) => ({ name: p.name, color: colorName(p.color) })));
	setSetting('competition', mode.checked);
	return { kind: 'local', players, competition: mode.checked, course: enableCourses ? currentCourse : null };
}

// ---------------- High scores ----------------

export async function showHighScores(ref, info, highlight = null) {
	if (!info.untranslatedName) info = { ...info, untranslatedName: info.name };
	const key = scoreKeyFor(ref, info);
	const local = getLocalScores(key);
	const tableFor = (rows, online) => {
		if (!rows.length) return h('div', { style: { padding: '14px 4px', color: '#555' }, text: online ? 'No one has posted a strict-mode score on this course yet.' : 'No high scores yet. Play in strict mode to record them.' });
		return h('table', { class: 'hiscores' },
			h('thead', {}, h('tr', {}, h('th', { text: 'Rank' }), h('th', { text: 'Name' }), h('th', { text: 'Par' }), h('th', { class: 'num', text: 'Score' }))),
			h('tbody', {}, rows.map((r, i) => h('tr', { class: (highlight && highlight.includes(r)) || r.mine ? 'me' : null },
				h('td', { text: '#' + (i + 1) }), h('td', { text: r.name }), h('td', { text: String(r.par ?? '') }), h('td', { class: 'num', text: String(r.score) })))));
	};
	const content = h('div', { style: { minWidth: 'min(380px, 80vw)' } });
	const tabs = h('div', { class: 'tabs' });
	const tLocal = h('div', { class: 'tab on', text: 'This Computer' });
	const tOnline = h('div', { class: 'tab', text: 'Everyone Online' });
	tabs.append(tLocal, tOnline);
	const showLocal = () => { tLocal.classList.add('on'); tOnline.classList.remove('on'); content.replaceChildren(tableFor(local, false)); };
	const showOnline = async () => {
		tOnline.classList.add('on'); tLocal.classList.remove('on');
		if (!isOnline()) { content.replaceChildren(h('div', { style: { padding: '14px 4px', color: '#555' }, text: `Global high scores are kept ${onlineWhere()}.` })); return; }
		content.replaceChildren(h('div', { style: { padding: '14px 4px' }, text: 'Loading…' }));
		try {
			const rows = await fetchScores(key);
			content.replaceChildren(tableFor(rows, true));
		} catch {
			content.replaceChildren(h('div', { style: { padding: '14px 4px', color: '#555' }, text: 'High scores can’t be reached right now.' }));
		}
	};
	tLocal.addEventListener('click', showLocal);
	tOnline.addEventListener('click', showOnline);
	showLocal();
	const body = h('div', {}, h('div', { style: { fontWeight: 'bold', marginBottom: '6px' }, text: `High Scores for ${info.name}` }), tabs, content);
	await dialog({ title: 'High Scores', body, buttons: [{ text: '&Close', value: true, default: true, cancel: true, icon: 'window-close' }] });
}

// ---------------- Saved games ----------------

export async function pickSavedGame() {
	const games = listSavedGames();
	if (!games.length) {
		await information('You have no saved games yet. Use Game → Save Game while playing to save one.', 'Load Saved Game');
		return null;
	}
	let sel = games[0];
	const list = h('div', { class: 'klist', style: { minHeight: '180px', maxHeight: '300px', minWidth: 'min(380px, 80vw)' } });
	const render = () => {
		list.replaceChildren();
		for (const g of listSavedGames()) {
			const li = h('div', { class: 'li' + (g.name === sel?.name ? ' sel' : '') }, g.name, h('span', { class: 'sub', text: `  ${g.courseName || ''} — hole ${g.hole} — ${new Date(g.date).toLocaleString()}` }));
			li.addEventListener('click', () => { sel = g; render(); });
			li.addEventListener('dblclick', () => { sel = g; list._ok(); });
			list.append(li);
		}
	};
	render();
	const del = h('button', { class: 'kbtn' }, icon('edittrash'), 'Delete');
	del.addEventListener('click', async () => {
		if (!sel) return;
		if (!(await questionYesNo(`Delete the saved game "${sel.name}"?`, 'Delete Saved Game', '&Delete', '&Cancel'))) return;
		deleteSavedGame(sel.name);
		sel = listSavedGames()[0] || null;
		render();
	});
	const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, h('div', { text: 'Pick Kolf Saved Game' }), list, h('div', {}, del));
	const r = await dialog({
		title: 'Load Saved Game', body,
		buttons: [{ text: '&Open', value: true, default: true, el: (b) => { list._ok = () => b.click(); } }, { text: '&Cancel', value: false, cancel: true, icon: 'cancel' }],
	});
	return r && sel ? sel : null;
}

// ---------------- About / Handbook ----------------

export async function aboutKolf() {
	const people = [
		['Jason Katz-Brown', 'Main author'],
		['Niklas Knutsson', 'Advanced putting mode'],
		['Rik Hemsley', 'Border around course'],
		['Ryan Cumming', 'Vector class'],
		['Daniel Matza-Brown', 'Working wall-bouncing algorithm'],
		['Timo A. Hummel', 'Some good sound effects'],
	];
	const credits = [['Rob Renaud', 'Wall-bouncing help'], ['Aaron Seigo', 'Suggestions, bug reports']];
	const body = h('div', { style: { maxWidth: '440px' } },
		h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '10px' } },
			h('img', { src: assets.pics['hi64-app-kolf'], width: 64, height: 64, alt: '' }),
			h('div', {}, h('div', { style: { fontSize: '16px', fontWeight: 'bold' }, text: 'Kolf 1.1.1' }), h('div', { text: 'KDE Minigolf Game' }), h('div', { style: { color: '#555' }, text: '(c) 2002-2005, Jason Katz-Brown' }))),
		h('div', { style: { fontWeight: 'bold', margin: '8px 0 2px' }, text: 'Authors' }),
		...people.map(([n, r]) => h('div', {}, h('b', { text: n }), ' — ', r)),
		h('div', { style: { fontWeight: 'bold', margin: '8px 0 2px' }, text: 'Thanks To' }),
		...credits.map(([n, r]) => h('div', {}, h('b', { text: n }), ' — ', r)),
		h('p', { style: { color: '#555', marginTop: '12px', lineHeight: '1.4' }, text: 'This browser edition is a faithful port of Kolf as it shipped with KDE 3.5, before the 2006 Qt 4 rewrite. The physics, courses, graphics and sounds are the originals. Licensed under the GNU General Public License, version 2 or later.' }));
	await dialog({ title: 'About Kolf', body, buttons: [{ text: '&Close', value: true, default: true, cancel: true, icon: 'window-close' }] });
}

export async function aboutKDE() {
	await information('The K Desktop Environment, version 3.5\n\nKDE is a powerful Free Software graphical desktop environment. Kolf was part of the kdegames package from KDE 3.0 through KDE 3.5.', 'About KDE');
}

export async function handbook() {
	const H = (t) => h('h2', { text: t });
	const P = (...c) => h('p', {}, ...c);
	const K = (t) => h('kbd', { text: t });
	const body = h('div', { class: 'handbook' },
		H('Introduction'),
		P('Kolf is a miniature golf game with block graphics and a 2d top-down view. Courses are dynamic, and up to 10 people can play at once in competition. Kolf comes with a tutorial course (Help → Tutorial), which is the easiest way to get started.'),
		H('Hitting the Ball'),
		P('To aim, line up the mouse behind the ball so the putter aims in the direction you want to hit it, or press ', K('Left'), ' (counterclockwise) or ', K('Right'), ' (clockwise). Hold ', K('Shift'), ' to rotate faster, ', K('Ctrl'), ' to rotate more slowly.'),
		P('To hit the ball, press and hold the left mouse button or ', K('Down'), '. The longer you hold, the more strength the putt will have. Press ', K('Esc'), ' to abort a putt while you are still pulling the putter back. On a touch screen, put your finger behind the ball and hold.'),
		P('Hit the ball into the hole (gray circle) to move on to the next.'),
		H('Advanced Putting'),
		P('Settings → Enable Advanced Putting. Click (or press ', K('Down'), ') once to begin the swing, again when the strength gauge is filled as much as you want, and a third time as close as possible to the center line. The closer the last click, the truer the putt.'),
		H('Slopes, Puddles and Sand'),
		P('Slopes push the ball; the light comes from the upper left, so the brightest slopes push towards the upper-left. Choose Hole → Show Info (or press ', K('Up'), ' or the right mouse button) to see arrows and grades from 1 to 8.'),
		P('Puddles are blue: rolling in adds a penalty stroke and lets you drop outside or rehit. Sand is yellow: balls roll through it very slowly.'),
		H('Windmills, Black Holes, Floaters, Bridges, Bumpers'),
		P('Windmills have a black arm sweeping the opening. Black holes teleport the ball to their exit (same color rim) and eject it at the exit’s angle. Floaters carry the ball along their path. Bridges lift the ball above whatever is under them. Bumpers kick the ball away.'),
		H('Strict Mode & High Scores'),
		P('In strict mode, undo, editing, and switching holes are not allowed. Only in strict mode are high scores kept — on this computer and, when online, on a global board for each course.'),
		H('Editing Courses'),
		P('Start a game on any course (or Create New), then toggle Hole → Edit (', K('Ctrl+E'), '). Click an object in the "Add object" list to drop it in the middle of the hole. Drag objects to move them; drag the small circle at the lower-right corner to resize; drag wall end points to reshape walls. Click an object to see its settings; click the grass for hole settings (course name, author, par, maximum strokes, border walls). Press ', K('Delete'), ' to remove the selected object. Hole → New adds a hole, Hole → Clear empties one. Save with Game → Save Course.'),
		H('Sharing Courses'),
		P('Game → Share Course Online publishes your saved course so everyone using this Kolf link can play it from the Shared Online section of the New Game dialog. You can also export the .kolf file, or import one with the Add… button.'),
		H('Keyboard Shortcuts'),
		P(K('Ctrl+N'), ' new game · ', K('Ctrl+O'), ' load game · ', K('Ctrl+S'), ' save course · ', K('Ctrl+End'), ' end game · ', K('Ctrl+E'), ' edit · ', K('Ctrl+I'), ' show info · ', K('Ctrl+Z'), ' undo shot · ', K('Ctrl+R'), ' reset hole · ', K('Alt+Left/Right'), ' previous/next hole · ', K('Ctrl+Home'), ' first hole'),
	);
	await dialog({ title: 'The Kolf Handbook', body, wide: '620px', buttons: [{ text: '&Close', value: true, default: true, cancel: true, icon: 'window-close' }] });
}

export async function showPlugins(objects) {
	const plugins = objects.filter((o) => o.plugin);
	const body = h('div', {}, h('h3', { style: { margin: '0 0 6px' }, text: 'Currently Loaded Plugins' }),
		h('ol', {}, plugins.map((o) => h('li', { text: `${o.name} - by ${o.author}` }))));
	await dialog({ title: 'Plugins', body, buttons: [{ text: '&OK', value: true, default: true, cancel: true, icon: 'ok' }] });
}

// ---------------- Sharing ----------------

export function shareLinkHint() {
	return 'Everyone who opens this Kolf link can now find it under Shared Online in the New Game dialog.';
}

export { toast, onlineState, canShare, profiles, invalidateInfo, infoFor };
