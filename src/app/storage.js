// Local persistence (this browser only): settings, your courses, saved games,
// local high scores. Everything is wrapped so a blocked localStorage just
// degrades to in-memory state.

const mem = new Map();

function read(key, def) {
	try {
		const v = localStorage.getItem(key);
		if (v === null) return mem.has(key) ? mem.get(key) : def;
		return JSON.parse(v);
	} catch {
		return mem.has(key) ? mem.get(key) : def;
	}
}
function write(key, val) {
	mem.set(key, val);
	try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

// ---- settings (kapp->config(), group "Settings") ----
const DEFAULT_SETTINGS = {
	useMouse: true,
	useAdvancedPutting: false,
	showInfo: false,
	showGuideLine: true,
	sound: true,
	zoom: 'auto',
	competition: false,
	lastCourse: 'builtin:Easy.kolf',
	players: null, // [{name, color}]
	hideTips: false,
};
export function getSettings() { return { ...DEFAULT_SETTINGS, ...read('kolf.settings', {}) }; }
export function setSetting(k, v) {
	const s = read('kolf.settings', {});
	s[k] = v;
	write('kolf.settings', s);
}

// ---- local course library ----
// id -> { id, text, name, author, holes, par, updated, sharedId? }
export function listLocalCourses() {
	const o = read('kolf.courses', {});
	return Object.values(o).sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
export function getLocalCourse(id) { return read('kolf.courses', {})[id] || null; }
export function putLocalCourse(c) {
	const o = read('kolf.courses', {});
	o[c.id] = { ...o[c.id], ...c, updated: Date.now() };
	write('kolf.courses', o);
	return o[c.id];
}
export function deleteLocalCourse(id) {
	const o = read('kolf.courses', {});
	delete o[id];
	write('kolf.courses', o);
}
export function newLocalId() {
	return 'local:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---- saved games ----
// name -> { name, text (KConfig "0 Saved Game"), courseRef, courseText, date }
export function listSavedGames() {
	return Object.values(read('kolf.savedgames', {})).sort((a, b) => b.date - a.date);
}
export function putSavedGame(g) {
	const o = read('kolf.savedgames', {});
	o[g.name] = { ...g, date: Date.now() };
	write('kolf.savedgames', o);
}
export function deleteSavedGame(name) {
	const o = read('kolf.savedgames', {});
	delete o[name];
	write('kolf.savedgames', o);
}

// ---- local high scores (KScoreDialog) ----
// group -> [{name, score, par, date}]
export function getLocalScores(group) { return read('kolf.highscores', {})[group] || []; }
export function addLocalScore(group, entry) {
	const o = read('kolf.highscores', {});
	const l = o[group] || [];
	l.push({ ...entry, date: Date.now() });
	l.sort((a, b) => a.score - b.score || a.date - b.date);
	o[group] = l.slice(0, 10);
	write('kolf.highscores', o);
	return o[group];
}
