// Online course sharing + global high scores.
//
// When Kolf runs as a published claude.ai Artifact it gets a shared document
// store (`db`) and a viewer identity (`user`). Layout:
//   courses/<uid>                      { courses: { <cid>: summary } }   (index of what <uid> shared)
//   courses/<uid>/kourses/<cid>        { text, name, author, holes, par, updated }
//   scores/<uid>                       { best: { <courseKey>: [entries] } }
//   matches/<mid>                      a live online game (see net.js)
// Rules (declared at publish): everyone reads; each person writes only their
// own courses/<uid> and scores/<uid> subtrees; the owner can moderate.
//
// Outside claude.ai (or with ?mockdb) a localStorage-backed mock is used so
// everything can be exercised locally.

const state = {
	db: null,
	user: null,
	uid: null,
	mode: 'none', // 'claude' | 'site' (kolf.golf) | 'mock' | 'none'
	readOnly: false,
	ready: null,
	profiles: {},
};

function withTimeout(p, ms, fallback = null) {
	return Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms))]);
}

// ---------- mock db (localStorage + BroadcastChannel) ----------
function makeMockDb(uid) {
	// In memory per page, persisted to localStorage, and kept in step across
	// tabs by broadcasting each write (another tab's localStorage can lag).
	const KEY = 'kolf.mockdb';
	let mem;
	try { mem = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { mem = {}; }
	const load = () => mem;
	let lastPath = null;
	const save = (o) => { mem = o; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* ignore */ } };
	const listeners = new Set();
	let bc = null;
	try {
		bc = new BroadcastChannel('kolf-mockdb');
		bc.onmessage = (ev) => {
			const m = ev.data || {};
			if (typeof m.path !== 'string') return;
			if (m.data === null) delete mem[m.path]; else mem[m.path] = m.data;
			fire();
		};
	} catch { /* ignore */ }
	const fire = () => { for (const l of listeners) l(); };
	const changed = () => {
		fire();
		if (bc && lastPath) bc.postMessage({ path: lastPath, data: mem[lastPath] === undefined ? null : mem[lastPath] });
	};
	const snap = (path, data) => ({
		id: path.split('/').pop(), exists: data !== undefined,
		data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))),
		metadata: { fromCache: false, hasPendingWrites: false },
	});
	const canWrite = (path) => {
		const seg = path.split('/');
		if (seg[0] === 'matches') return true; // live games: any contributor may write
		return (seg[0] === 'courses' || seg[0] === 'scores') && seg[1] === uid;
	};
	const docRef = (path) => ({
		id: path.split('/').pop(), path,
		async get() { return snap(path, load()[path]); },
		async set(data) {
			if (!canWrite(path)) throw { code: 'invalid_argument', message: 'not allowed' };
			const o = load(); o[path] = JSON.parse(JSON.stringify(data)); save(o); lastPath = path; changed();
		},
		async update(data) {
			const o = load();
			if (!o[path]) throw { code: 'invalid_argument', message: 'missing' };
			if (!canWrite(path)) throw { code: 'invalid_argument', message: 'not allowed' };
			const merge = (a, b) => {
				for (const [k, v] of Object.entries(b)) {
					if (v && typeof v === 'object' && !Array.isArray(v) && v.__delete__) delete a[k];
					else if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object') merge(a[k], v);
					else a[k] = v;
				}
			};
			merge(o[path], JSON.parse(JSON.stringify(data)));
			save(o); lastPath = path; changed();
		},
		async delete() {
			if (!canWrite(path)) throw { code: 'invalid_argument', message: 'not allowed' };
			const o = load(); delete o[path]; save(o); lastPath = path; changed();
		},
		onSnapshot(next) {
			const f = () => next(snap(path, load()[path]));
			listeners.add(f); setTimeout(f, 0);
			return () => listeners.delete(f);
		},
		collection(sub) { return collRef(path + '/' + sub); },
	});
	const collRef = (cpath) => {
		const q = {
			path: cpath,
			doc: (id) => docRef(cpath + '/' + (id || Math.random().toString(36).slice(2, 12))),
			where() { return q; }, orderBy() { return q; }, limit() { return q; },
			async get() {
				const o = load();
				const depth = cpath.split('/').length + 1;
				const docs = Object.keys(o).filter((p) => p.startsWith(cpath + '/') && p.split('/').length === depth).sort().map((p) => snap(p, o[p]));
				return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false } };
			},
			onSnapshot(next) {
				const f = async () => next(await q.get());
				listeners.add(f); setTimeout(f, 0);
				return () => listeners.delete(f);
			},
		};
		return q;
	};
	return { doc: docRef, collection: collRef };
}

export function initOnline() {
	if (state.ready) return state.ready;
	state.ready = (async () => {
		const params = new URLSearchParams(location.search);
		if (params.has('mockdb')) {
			state.uid = params.get('uid') || localStorage.getItem('kolf.mockuid') || ('u_mock' + Math.random().toString(36).slice(2, 7));
			try { localStorage.setItem('kolf.mockuid', state.uid); } catch { /* ignore */ }
			state.db = makeMockDb(state.uid);
			state.mode = 'mock';
			return state;
		}
		if (window.KOLF_SITE) {
			// standalone Kolf: our own Worker (worker/index.js) via site.js
			const { connectSite } = await import('./site.js');
			const site = await connectSite();
			if (!site) return state;
			state.db = site.db;
			state.uid = site.uid;
			state.admin = site.admin;
			state.mode = 'site';
			return state;
		}
		const claude = window.claude;
		if (!claude || typeof claude.use !== 'function') return state;
		const [db, user] = await Promise.all([
			withTimeout(claude.use('db').catch(() => null), 10000),
			withTimeout(claude.use('user').catch(() => null), 10000),
		]);
		if (!db) return state;
		state.db = db;
		state.user = user;
		state.uid = user ? await withTimeout(user.id(), 5000) : null;
		if (user) {
			try {
				const can = await user.can('data.write');
				if (can === false) state.readOnly = true;
			} catch { /* ignore */ }
		}
		if (!state.uid) state.readOnly = true;
		state.mode = 'claude';
		return state;
	})();
	return state.ready;
}

export function onlineState() { return state; }
// where online features come from, for messages shown when they're unavailable
export function onlineWhere() { return window.KOLF_SITE ? 'when Kolf can reach its server' : 'when Kolf is opened from its claude.ai link'; }
export function isOnline() { return !!state.db; }
export function canShare() { return !!state.db && !!state.uid && !state.readOnly; }

export async function profiles(ids) {
	if (!state.user || !ids.length) return {};
	try {
		const ps = await state.user.profiles(ids);
		Object.assign(state.profiles, ps);
		return ps;
	} catch { return {}; }
}

export function subscribeSharedCourses(cb, onError) {
	if (!state.db) return () => {};
	let done = false;
	const timer = setTimeout(() => { if (!done && onError) onError({ code: 'timeout' }); }, 10000);
	return state.db.collection('courses').onSnapshot((snap) => {
		done = true;
		clearTimeout(timer);
		const out = [];
		for (const d of snap.docs) {
			const data = d.data() || {};
			const courses = data.courses || {};
			for (const [cid, s] of Object.entries(courses)) {
				if (!s || typeof s !== 'object') continue;
				out.push({
					uid: d.id, cid,
					name: String(s.name || 'Untitled').slice(0, 120),
					author: String(s.author || '').slice(0, 120),
					holes: Number(s.holes) || 0, par: Number(s.par) || 0,
					updated: Number(s.updated) || 0,
					thumb: typeof s.thumb === 'string' && s.thumb.startsWith('data:image/png;base64,') && s.thumb.length < 60000 ? s.thumb : null,
				});
			}
		}
		out.sort((a, b) => b.updated - a.updated);
		cb(out);
	}, (e) => { done = true; clearTimeout(timer); if (onError) onError(e); });
}

export async function getSharedCourseText(uid, cid) {
	const s = await state.db.doc(`courses/${uid}/kourses/${cid}`).get();
	if (!s.exists) return null;
	const d = s.data();
	return typeof d.text === 'string' ? d.text : null;
}

export async function shareCourse({ cid, text, name, author, holes, par, thumb }) {
	if (!canShare()) throw new Error('Sharing is not available here.');
	cid = cid || ('c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
	const updated = Date.now();
	await state.db.doc(`courses/${state.uid}/kourses/${cid}`).set({ text, name, author, holes, par, updated });
	const idx = state.db.doc(`courses/${state.uid}`);
	const cur = await idx.get();
	const data = cur.exists ? JSON.parse(JSON.stringify(cur.data() || {})) : {};
	const summary = { name, author, holes, par, updated };
	if (thumb) summary.thumb = thumb;
	data.courses = { ...(data.courses || {}), [cid]: summary };
	data.updated = updated;
	await idx.set(data);
	return { uid: state.uid, cid };
}

export async function unshareCourse(cid) {
	if (!canShare()) return;
	await state.db.doc(`courses/${state.uid}/kourses/${cid}`).delete();
	const idx = state.db.doc(`courses/${state.uid}`);
	const cur = await idx.get();
	if (cur.exists) {
		const data = JSON.parse(JSON.stringify(cur.data() || {}));
		if (data.courses) delete data.courses[cid];
		data.updated = Date.now();
		await idx.set(data);
	}
}

// ---- global high scores ----
let myScoresCache = null;
export async function submitScores(courseKey, courseName, par, entries) {
	if (!canShare()) return false;
	const ref = state.db.doc(`scores/${state.uid}`);
	const cur = await ref.get();
	const data = cur.exists ? JSON.parse(JSON.stringify(cur.data() || {})) : {};
	const best = data.best || {};
	const key = safeKey(courseKey);
	const list = Array.isArray(best[key]) ? best[key] : [];
	for (const e of entries) list.push({ name: String(e.name).slice(0, 40), score: e.score, par, date: e.date || Date.now(), course: String(courseName).slice(0, 80) });
	list.sort((a, b) => a.score - b.score || a.date - b.date);
	const trimmed = list.slice(0, 5);
	data.best = { ...best, [key]: trimmed };
	data.updated = Date.now();
	await ref.set(JSON.parse(JSON.stringify(data)));
	myScoresCache = null;
	return true;
}

export async function fetchScores(courseKey) {
	if (!state.db) return [];
	const key = safeKey(courseKey);
	const snap = await state.db.collection('scores').get();
	const out = [];
	for (const d of snap.docs) {
		const data = d.data() || {};
		const l = data.best && data.best[key];
		if (!Array.isArray(l)) continue;
		for (const e of l) {
			if (typeof e.score !== 'number') continue;
			out.push({ uid: d.id, name: String(e.name || '?').slice(0, 40), score: e.score, par: e.par, date: e.date || 0, mine: d.id === state.uid });
		}
	}
	out.sort((a, b) => a.score - b.score || a.date - b.date);
	return out.slice(0, 20);
}

export function safeKey(k) {
	return String(k).replace(/[^A-Za-z0-9_\-:@+~]/g, '_').slice(0, 150);
}
