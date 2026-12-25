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
import { gameList, lookalike, distinctColor, parseCode, findMatchByCode } from './net.js';

// where anyone can get this Kolf's source (it's GPL)
const SOURCE_URL = 'https://github.com/jasonkb/kolfrevival';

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

// One view for every way to start a game. The same two panes whichever way you
// play: the course on the left, the players on the right. On this computer,
// everyone takes turns here; online, you're one player, and you either host
// (and get an invite code to send your friends) or join someone else's game
// with their code, or from the open games listed.
export async function newGameDialog({ enableCourses, online: startOnline = false, code: startCode = '' }) {
	const settings = getSettings();
	const editors = [];
	let unsubShared = () => {};
	let online = !!startOnline;
	let finish = () => {};
	let joinResult = null;

	// ---- where: here or online ----
	const segBtn = (mode, title, sub) => {
		const b = h('button', { class: 'seg', type: 'button', role: 'radio', 'data-mode': mode },
			h('span', { class: 'seg-title', text: title }), h('span', { class: 'seg-sub', text: sub }));
		b.addEventListener('click', () => setMode(mode === 'online'));
		return b;
	};
	const hereSeg = segBtn('local', 'On This Computer', 'Everyone takes turns here');
	const onlineSeg = segBtn('online', 'Online', 'Each on their own device');
	const openBadge = h('span', { class: 'badge' });
	onlineSeg.querySelector('.seg-title').append(openBadge);
	const modeBar = h('div', { class: 'segbar', role: 'radiogroup', 'aria-label': 'Where to play' }, hereSeg, onlineSeg);

	// ---- join (online only): by code, or one of the open games ----
	const codeInput = h('input', { class: 'kedit codeinput', placeholder: 'ABCDE', maxlength: 80, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Invite code' });
	codeInput.value = startCode || '';
	const codeBtn = h('button', { class: 'kbtn', type: 'button', text: 'Join' });
	const codeMsg = h('span', { class: 'codemsg' });
	let codeFound = null; // a game found by code that asks a second click (watching one already started)
	codeInput.addEventListener('input', () => { codeFound = null; codeMsg.textContent = ''; codeMsg.className = 'codemsg'; codeBtn.textContent = 'Join'; });
	const games = gameList({ onChange: () => updateButtons(), onAction: (c) => join(c) });
	const joinPane = h('div', { class: 'ng-join' },
		h('div', { class: 'ng-code' }, h('label', { class: 'ng-h', text: 'Join with a code' }),
			h('div', { class: 'coderow' }, codeInput, codeBtn), codeMsg),
		h('div', { class: 'ng-open' }, h('div', { class: 'ng-h', text: 'Open games' }), games.el));
	const hostHead = h('div', { class: 'ng-or' }, h('span', { text: 'Or host a new game' }));

	// ---- players ----
	const grass = h('div', { class: 'players-scroller' });
	grass.style.backgroundImage = `url(${assets.graphics.grass})`;
	const addButton = h('button', { class: 'kbtn addplayer', type: 'button' }, '+ Add Player');
	const enableButtons = () => {
		addButton.disabled = editors.length >= START_COLORS.length;
		for (const e of editors) if (e.removeBtn) e.removeBtn.disabled = editors.length < 2;
	};
	const playerRow = (ed, { removable = true } = {}) => {
		const nameInput = h('input', { class: 'kedit', 'aria-label': 'Player name', maxlength: 40 });
		nameInput.value = ed.name;
		nameInput.addEventListener('input', () => { ed.name = nameInput.value; });
		const picker = h('input', { type: 'color', 'aria-label': 'Ball color' });
		picker.value = colorName(ed.color);
		const cbtn = h('span', { class: 'colorbtn', style: { background: colorCss(ed.color) }, title: 'Ball color' }, picker);
		picker.addEventListener('input', () => { ed.color = parseColor(picker.value); ed.colorTouched = true; cbtn.style.background = picker.value; });
		if (removable) {
			ed.removeBtn = h('button', { class: 'kbtn xbtn', type: 'button', title: 'Remove player', 'aria-label': 'Remove player', text: '×' });
			ed.removeBtn.addEventListener('click', () => {
				if (editors.length < 2) return;
				editors.splice(editors.indexOf(ed), 1);
				ed.row.remove();
				enableButtons();
			});
		}
		ed.input = nameInput;
		ed.row = h('div', { class: 'player-editor' }, cbtn, nameInput, ed.removeBtn || null);
		return ed.row;
	};
	const addPlayer = (name, color) => {
		if (editors.length >= START_COLORS.length) return null;
		// a color nobody has yet
		const used = new Set(editors.map((e) => colorName(e.color)));
		const free = START_COLORS.find((c) => !used.has(colorName(c))) || START_COLORS[editors.length];
		const ed = { name: name || `Player ${editors.length + 1}`, color: color || free };
		editors.push(ed);
		localRows.append(playerRow(ed));
		enableButtons();
		return ed;
	};
	const localRows = h('div', { class: 'rows here' });
	addButton.addEventListener('click', () => {
		const ed = addPlayer();
		if (ed) setTimeout(() => { ed.input.focus(); ed.input.select(); ed.row.scrollIntoView({ block: 'nearest' }); }, 0);
	});
	if (Array.isArray(settings.players) && settings.players.length) {
		for (const p of settings.players.slice(0, START_COLORS.length)) addPlayer(p.name, parseColor(p.color));
	}
	if (!editors.length) { addPlayer(); addPlayer(); }

	// online, you're one player: your name and ball, then room for your friends
	const saved = settings.onlineMe || (settings.players || [])[0] || {};
	const me = { name: saved.name || 'Player 1', color: parseColor(saved.color) || START_COLORS[0] };
	const onlineRows = h('div', { class: 'rows me' }, playerRow(me, { removable: false }),
		h('div', { class: 'player-slot', text: 'Friends join with your invite code' }));
	grass.append(localRows, onlineRows);

	const strict = h('input', { type: 'checkbox' });
	strict.checked = !!settings.competition;
	const strictLabel = h('label', { class: 'kcheck' }, strict, 'Strict mode');
	const strictNote = h('div', { class: 'note' });
	const playersHead = h('div', { class: 'ng-h' });
	const playersPane = h('div', { class: 'ng-players' }, playersHead, grass, addButton, h('div', { class: 'ng-strict' }, strictLabel, strictNote));

	// ---- course ----
	let currentCourse = null;
	let entries = [];
	let shared = [];
	let sharedStatus = isOnline() ? 'loading' : 'offline';
	const courseList = h('div', { class: 'klist courselist', role: 'listbox', 'aria-label': 'Courses', tabindex: 0 });
	const dName = h('div', { class: 'name' });
	const dAuthor = h('div', { class: 'sub' });
	const dStats = h('div', { class: 'sub' });
	const thumb = h('img', { class: 'thumb', alt: '' });
	const scoresBtn = h('button', { class: 'kbtn', type: 'button' }, 'High Scores');
	const addBtn = h('button', { class: 'kbtn', type: 'button', title: 'Add a .kolf course file to your courses' }, 'Add…');
	const removeBtn = h('button', { class: 'kbtn', type: 'button', title: 'Remove this course from your courses' }, 'Remove');
	const detail = h('div', { class: 'course-detail' }, thumb, dName, dAuthor, dStats, h('div', { class: 'btnrow' }, scoresBtn));
	const coursePane = h('div', { class: 'ng-course' }, h('div', { class: 'ng-h', text: 'Course' }),
		h('div', { class: 'course-pick' }, h('div', { class: 'course-col' }, courseList, h('div', { class: 'btnrow' }, addBtn, removeBtn)), detail));

	const NEW = { ref: null, kind: 'new', name: 'Create New', author: 'You', holes: 0, par: 0 };
	const rebuild = () => {
		const locals = localEntries();
		entries = [];
		courseList.replaceChildren();
		const group = (title) => courseList.append(h('div', { class: 'grp', text: title }));
		const note = (text) => courseList.append(h('div', { class: 'li muted', text }));
		const add = (e) => {
			entries.push(e);
			const li = h('div', { class: 'li', role: 'option' },
				h('span', { class: 'cname', text: e.name }), e.kind === 'shared' && e.author ? h('span', { class: 'sub', text: ` — ${e.author}` }) : null,
				e.holes ? h('span', { class: 'holes', text: String(e.holes) }) : null);
			li.addEventListener('click', () => select(e));
			li.addEventListener('dblclick', () => { select(e); primary(); });
			e.li = li;
			courseList.append(li);
		};
		group('Kolf Courses');
		builtinEntries().forEach(add);
		if (locals.length) { group('Your Courses'); locals.forEach(add); }
		group('Shared Online');
		if (sharedStatus === 'offline') note(`Courses other people shared are available ${onlineWhere()}.`);
		else if (sharedStatus === 'loading') note('Loading…');
		else if (sharedStatus === 'error') note('Shared courses can’t be reached right now.');
		else if (!shared.length) note('Nobody has shared a course yet. Make one and use Game → Share Course Online!');
		else shared.forEach((s) => add({ ref: `shared:${s.uid}/${s.cid}`, kind: 'shared', name: s.name, author: s.author, holes: s.holes, par: s.par, thumb: s.thumb, uid: s.uid, untranslatedName: s.name }));
		if (!online) { group('Make Your Own'); add(NEW); }
		const keep = currentCourse && entries.find((e) => e.ref === currentCourse.ref && e.kind === currentCourse.kind);
		select(keep || entries.find((e) => e.ref === settings.lastCourse) || entries.find((e) => e.kind === 'builtin'), true);
	};
	const select = async (e, quiet) => {
		currentCourse = e;
		for (const x of entries) if (x.li) { x.li.classList.toggle('sel', x === e); x.li.setAttribute('aria-selected', String(x === e)); }
		if (e.li) e.li.scrollIntoView({ block: 'nearest' });
		dName.textContent = e.name;
		dAuthor.textContent = e.kind === 'new' ? 'Opens the editor with an empty hole' : `by ${e.author}`;
		dStats.textContent = e.kind === 'new' ? '' : `${e.holes} holes · par ${e.par}`;
		removeBtn.disabled = e.kind !== 'local';
		scoresBtn.disabled = e.kind === 'new';
		thumb.removeAttribute('src');
		thumb.classList.toggle('empty', e.kind === 'new');
		updateButtons();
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

	const mainPanes = h('div', { class: 'ng-main' }, enableCourses ? coursePane : null, playersPane);

	// ---- joining ----
	const name = () => me.name.trim() || 'Player';
	async function join(c) {
		if (!c) return;
		joinResult = c;
		finish('join');
	}
	// (confirm: opened from an invite link, so show whose game it is and let
	// them set their name first, rather than joining straight away)
	async function joinByCode(confirm = false) {
		if (codeFound) return join(codeFound);
		const code = parseCode(codeInput.value);
		const say = (t, warn = true) => { codeMsg.textContent = t; codeMsg.className = 'codemsg' + (warn ? ' warn' : ''); };
		if (!code) { say(codeInput.value.trim() ? 'Invite codes are five letters, like KXQMP.' : 'Type the code your friend sent you.'); codeInput.focus(); return; }
		codeInput.value = code;
		codeBtn.disabled = true;
		say('Looking…', false);
		const r = await findMatchByCode(code);
		codeBtn.disabled = false;
		if (r.error) {
			say({ none: `There’s no game with the code ${code}. Check the letters?`, offline: 'Online play isn’t available right now.', unreachable: 'Online games can’t be reached right now. Try again?' }[r.error] || 'That isn’t a game code.');
			return;
		}
		if (!r.action) { say(r.why === 'over' ? `${code} is a finished game.` : `The game ${code} has ended.`); return; }
		if (r.action === 'watch') {
			codeFound = { action: 'watch', id: r.id, row: r };
			codeBtn.textContent = 'Watch';
			say(r.status === 'playing' ? `${r.hostName || 'That'}’s game of ${r.course.name} has already started. You can watch it.` : 'You can watch this game.', false);
			return;
		}
		if (confirm) {
			codeFound = { action: r.action, id: r.id, row: r };
			codeBtn.textContent = r.action === 'rejoin' ? 'Rejoin' : 'Join';
			const who = r.roster.map((p) => p.name).join(', ');
			say(`${r.hostName || 'Someone'}’s game of ${r.course.name}${who ? ` (${who})` : ''}. ${r.action === 'rejoin' ? 'You’re in it.' : 'Set your name and ball, then press Join.'}`, false);
			codeMsg.classList.add('found');
			setTimeout(() => (r.action === 'join' && !settings.onlineMe ? me.input : codeBtn).focus(), 0);
			return;
		}
		join({ action: r.action, id: r.id, row: r });
	}
	codeBtn.addEventListener('click', () => joinByCode());

	// ---- buttons ----
	let okBtn = null;
	const primary = () => { if (okBtn && !okBtn.disabled) okBtn.click(); };
	const setLabel = (b, text) => { if (b) b.lastChild.textContent = text; };
	function updateButtons() {
		if (!okBtn) return;
		const n = games.openCount();
		openBadge.textContent = n ? `${n} open` : '';
		if (!online) {
			setLabel(okBtn, currentCourse && currentCourse.kind === 'new' ? 'Start Editing' : 'Start Game');
			okBtn.disabled = false;
			return;
		}
		setLabel(okBtn, 'Host Game');
		okBtn.disabled = !games.available() || games.state.readOnly || !currentCourse || currentCourse.kind === 'new';
	}
	function setMode(on) {
		online = on;
		hereSeg.classList.toggle('on', !on); hereSeg.setAttribute('aria-checked', String(!on));
		onlineSeg.classList.toggle('on', on); onlineSeg.setAttribute('aria-checked', String(on));
		joinPane.hidden = !on;
		hostHead.hidden = !on;
		localRows.hidden = on;
		onlineRows.hidden = !on;
		addButton.hidden = on;
		playersHead.textContent = on ? 'You' : 'Players';
		strict.disabled = on;
		strictLabel.classList.toggle('disabled', on);
		strictLabel.lastChild.textContent = on ? 'Strict mode (always, online)' : 'Strict mode';
		if (on) strict.checked = true; else strict.checked = !!settings.competition;
		strictNote.textContent = on ? 'No undo or editing; scores go on the high score lists.' : 'No undo, editing, or skipping holes. Without it, a round still makes the high score lists if nobody does any of those.';
		if (enableCourses) rebuild();
		updateButtons();
	}
	strict.addEventListener('change', () => { if (!online) settings.competition = strict.checked; });

	if (enableCourses && isOnline()) {
		unsubShared = subscribeSharedCourses((list) => { shared = list; sharedStatus = 'ok'; rebuild(); }, () => { sharedStatus = 'error'; rebuild(); });
	}

	const pending = dialog({
		title: 'New Game', className: 'newgamedlg', wide: '780px',
		body: h('div', { class: 'newgame' }, modeBar, joinPane, hostHead, mainPanes),
		onKey: (e) => {
			if (e.key !== 'Enter' || (e.target && (e.target.tagName === 'BUTTON' || e.target.tagName === 'TEXTAREA'))) return false;
			if (e.target === codeInput) joinByCode();
			else if (codeFound && (e.target === me.input)) joinByCode();
			else primary();
			return true;
		},
		buttons: [
			{ text: '&Start Game', value: () => 'ok', default: true, icon: 'ok', el: (b) => { okBtn = b; } },
			{ text: '&Cancel', value: null, cancel: true, icon: 'cancel' },
		],
	});
	setTimeout(() => {
		const box = document.querySelector('.kdialog.newgamedlg');
		if (box && box._finish) finish = box._finish;
		if (startCode) joinByCode(true);
		else if (online) (games.openCount() ? codeInput : me.input).focus();
	}, 0);
	setMode(online); // now that the buttons exist
	const result = await pending;
	unsubShared();
	games.destroy();
	if (!result) return null;
	if (enableCourses && currentCourse && result !== 'join') setSetting('lastCourse', currentCourse.ref);
	if (online || result === 'join') {
		const you = { name: name(), color: me.color };
		if (result === 'join') {
			const c = joinResult;
			if (!c) return null;
			// a ball color nobody in that game already has (unless you picked yours)
			const taken = c.row.roster || [];
			if (c.action === 'join' && !me.colorTouched && lookalike(colorName(you.color), taken)) you.color = parseColor(distinctColor(taken.map((p) => p.color)));
			setSetting('onlineMe', { name: you.name, color: colorName(you.color) });
			return { kind: c.action, id: c.id, me: { name: you.name, color: colorName(you.color) } };
		}
		setSetting('onlineMe', { name: you.name, color: colorName(you.color) });
		return { kind: 'host', me: { name: you.name, color: colorName(you.color) }, course: currentCourse };
	}
	const players = editors.map((e) => ({ name: e.name.trim() || 'Player', color: e.color }));
	setSetting('players', players.map((p) => ({ name: p.name, color: colorName(p.color) })));
	setSetting('competition', strict.checked);
	return { kind: 'local', players, competition: strict.checked, course: enableCourses ? currentCourse : null };
}

// ---------------- High scores ----------------

// a name that says nothing about who's playing: Kolf's own defaults, or none
export function isGenericName(name) {
	return /^((player|guest)\s*\d*)?$/i.test(String(name ?? '').trim());
}

// What name should each of these scores ({ name, score, color }) go under on the global
// list? Gives a name for each, or null for one that isn't to be posted.
export async function askScoreNames(scores) {
	const one = scores.length === 1;
	const inputs = scores.map((s, i) => h('input', { class: 'kedit', type: 'text', maxlength: 40, spellcheck: 'false', autocomplete: 'nickname', autofocus: i === 0, placeholder: one ? 'Your name' : 'Name', 'aria-label': one ? 'Your name' : `Name for ${s.name}` }));
	const missing = h('div', { class: 'note warn', role: 'alert' });
	const rows = scores.map((s, i) => h('div', { class: 'score-name' },
		h('span', { class: 'ballswatch', style: { background: colorCss(s.color) } }), one ? null : h('span', { class: 'who', text: `${s.name}: ${s.score}` }), inputs[i]));
	const names = () => inputs.map((el) => el.value.trim() || null);
	const ok = await dialog({
		title: 'High Score', className: 'scorenames',
		body: h('div', { class: 'score-names' },
			h('div', { text: one ? `You finished in ${scores[0].score}. What name should your score go under on the high score list?` : 'What names should these scores go under on the high score list?' }),
			rows,
			h('div', { class: 'note', text: 'Everyone who plays this course can see the list.' + (one ? '' : ' Leave a name blank to keep that score off it.') }),
			missing),
		buttons: [
			{ text: '&Post Score' + (one ? '' : 's'), value: true, default: true, icon: 'ok', validate: () => {
				if (names().some(Boolean)) return true;
				missing.textContent = one ? 'Type a name first.' : 'Type at least one name first.';
				inputs[0].focus();
				return false;
			} },
			{ text: '&Don’t Post', value: false, cancel: true, icon: 'cancel' },
		],
	});
	return ok ? names() : scores.map(() => null);
}

// `round`: the scores of a round just played, to pick out ({ scores, posted: those of them
// that went on the global list, posting: a promise of whether they got there })
export async function showHighScores(ref, info, round = null) {
	if (!info.untranslatedName) info = { ...info, untranslatedName: info.name };
	const key = scoreKeyFor(ref, info);
	const local = getLocalScores(key);
	const tableFor = (rows, online) => {
		const fresh = (round && (online ? round.posted : round.scores)) || [];
		const isNew = (r) => (!online || r.mine) && fresh.some((s) => s.date === r.date);
		const missed = fresh.filter((s) => !rows.some((r) => isNew(r) && r.date === s.date));
		if (!rows.length) return h('div', { style: { padding: '14px 4px', color: '#555' }, text: online ? 'No one has posted a score on this course yet.' : 'No high scores yet. Finish a round without undoing, editing or skipping holes to record one.' });
		const table = h('table', { class: 'hiscores' },
			h('thead', {}, h('tr', {}, h('th', { text: 'Rank' }), h('th', { text: 'Name' }), h('th', { text: 'Par' }), h('th', { class: 'num', text: 'Score' }))),
			h('tbody', {}, rows.map((r, i) => h('tr', { class: isNew(r) ? 'now' : r.mine ? 'me' : null },
				h('td', { text: '#' + (i + 1) }), h('td', {}, r.name, isNew(r) ? h('span', { class: 'newscore', text: 'New' }) : null), h('td', { text: String(r.par ?? '') }), h('td', { class: 'num', text: String(r.score) })))));
		if (!missed.length) return table;
		const rank = online && missed.length === 1 ? local.findIndex((r) => r.date === missed[0].date) + 1 : 0;
		const here = rank ? ` It’s #${rank} on This Computer.` : '';
		const what = missed.length === 1 ? `This round’s ${missed[0].score} isn’t` : `This round’s ${missed.map((s) => s.score).join(' and ')} aren’t`;
		return h('div', {}, table, h('div', { class: 'missed', text: `${what} listed: ${online ? 'the list keeps the 20 best, with up to 5 from each player' : 'the list keeps the 10 best'}.${here}` }));
	};
	const content = h('div', { style: { minWidth: 'min(380px, 80vw)' } });
	const tabs = h('div', { class: 'tabs' });
	const tLocal = h('div', { class: 'tab on', text: 'This Computer' });
	const tOnline = h('div', { class: 'tab', text: 'Everyone Online' });
	tabs.append(tLocal, tOnline);
	const note = (text) => h('div', { style: { padding: '14px 4px', color: '#555' }, text });
	const pick = (tab) => { for (const t of [tLocal, tOnline]) t.classList.toggle('on', t === tab); };
	let fetched = null; // the global list, a score just played getting there first
	const onlineRows = () => fetched || (fetched = (async () => {
		if (round && round.posting && !(await round.posting)) round.posted = [];
		return fetchScores(key);
	})().catch((e) => { fetched = null; throw e; }));
	const showLocal = () => { pick(tLocal); content.replaceChildren(tableFor(local, false)); };
	const showOnline = async () => {
		pick(tOnline);
		if (!isOnline()) { content.replaceChildren(note(`Global high scores are kept ${onlineWhere()}.`)); return; }
		content.replaceChildren(note('Loading…'));
		const el = await onlineRows().then((rows) => tableFor(rows, true), () => note('High scores can’t be reached right now.'));
		if (tOnline.classList.contains('on')) content.replaceChildren(el);
	};
	let picked = false;
	tLocal.addEventListener('click', () => { picked = true; showLocal(); });
	tOnline.addEventListener('click', () => { picked = true; showOnline(); });
	// open on everyone's list if someone from this computer is on it, on this computer's
	// if not (or if that isn't known in a moment)
	if (isOnline()) {
		content.replaceChildren(note('Loading…'));
		Promise.race([onlineRows().then((rows) => rows.some((r) => r.mine), () => false), new Promise((res) => setTimeout(res, 2500, false))])
			.then((mine) => { if (!picked) { if (mine) showOnline(); else showLocal(); } });
	} else showLocal();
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
		h('p', { style: { color: '#555', marginTop: '12px', lineHeight: '1.4' }, text: 'This browser edition is a faithful port of Kolf as it shipped with KDE 3.5, before the 2006 Qt 4 rewrite. The physics, courses, graphics and sounds are the originals. Licensed under the GNU General Public License, version 2 or later.' }),
		h('p', { style: { color: '#555', lineHeight: '1.4' } }, 'Its source code is at ', h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener', text: 'github.com/jasonkb/kolfrevival' }), '.'));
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
		P('In strict mode, undo, resetting or switching holes, and editing are not allowed. High scores are kept for strict games, and for any other round in which nobody did any of those — on this computer and, when online, on a global board for each course.'),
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
