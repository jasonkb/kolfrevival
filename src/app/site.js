// Standalone Kolf (kolf.golf): the shared database and live rooms come from our
// own Cloudflare Worker (worker/index.js) instead of claude.ai. This adapter
// gives the rest of the app the same shapes it uses on claude.ai: a
// Firestore-like `db` (doc/collection/get/set/update/delete/onSnapshot/where/
// orderBy/limit) and a `room` with join(name) → emit/on/presence/peers/onPeers.
//
// Identity is an anonymous random token kept in this browser; the Worker turns
// it into a public player id.

function token() {
	try {
		const params = new URLSearchParams(location.search);
		// local testing only: ?as=alice gives a distinct player per tab
		if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && params.get('as')) return 'dev-player-token-' + params.get('as');
		let t = localStorage.getItem('kolf.token');
		if (!t) {
			const b = new Uint8Array(24);
			crypto.getRandomValues(b);
			t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
			localStorage.setItem('kolf.token', t);
		}
		return t;
	} catch { return 'ephemeral-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
}

function wsUrl(path) {
	return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}${path.includes('?') ? '&' : '?'}t=${encodeURIComponent(token())}`;
}

// Heartbeats: phones drop connections when they sleep, often without either side
// noticing. Ping every 15 s (the server answers without waking up); if nothing
// comes back for 40 s, or within 6 s of the page waking up, reconnect.
function keepAlive(getWs) {
	let heard = Date.now();
	const check = (patience) => {
		const ws = getWs();
		if (!ws || ws.readyState !== 1) return;
		const sent = Date.now();
		try { ws.send('ping'); } catch { /* closing */ }
		setTimeout(() => { if (getWs() === ws && heard < sent && Date.now() - heard > patience) { try { ws.close(); } catch { /* ignore */ } } }, Math.min(patience, 6000));
	};
	const timer = setInterval(() => {
		const ws = getWs();
		if (ws && ws.readyState === 1 && Date.now() - heard > 40000) { try { ws.close(); } catch { /* ignore */ } return; }
		check(40000);
	}, 15000);
	const wake = () => { if (document.visibilityState !== 'hidden') check(5000); };
	document.addEventListener('visibilitychange', wake);
	addEventListener('online', wake);
	addEventListener('pageshow', wake);
	return {
		heard() { heard = Date.now(); },
		stop() { clearInterval(timer); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); removeEventListener('pageshow', wake); },
	};
}

const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const docSnap = (id, exists, data) => ({ id, exists: !!exists, data: () => (exists ? copy(data) : undefined), metadata: { fromCache: false, hasPendingWrites: false } });
const querySnap = (docs) => {
	const list = docs.map((d) => docSnap(d.id, true, d.data));
	return { docs: list, size: list.length, empty: !list.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
};

// ---------------------------------------------------------------- store
export function connectSite() {
	return new Promise((resolve) => {
		let ws = null;
		let uid = null;
		let nextId = 1;
		const pending = new Map();   // id -> { resolve, reject, msg }
		const subs = new Map();      // sid -> { msg, next }
		let resolved = false;
		let backoff = 500;

		const sendRaw = (msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
		const alive = keepAlive(() => ws);
		const open = () => {
			ws = new WebSocket(wsUrl('/api/store'));
			ws.onmessage = (ev) => {
				alive.heard();
				if (ev.data === 'pong') return;
				let m;
				try { m = JSON.parse(ev.data); } catch { return; }
				if (m.hello) {
					uid = m.hello.uid;
					backoff = 500;
					for (const p of pending.values()) sendRaw(p.msg);
					for (const s of subs.values()) sendRaw(s.msg);
					if (!resolved) { resolved = true; resolve({ db, uid, admin: !!m.hello.admin }); }
					return;
				}
				if (m.id && pending.has(m.id)) {
					const p = pending.get(m.id);
					pending.delete(m.id);
					if (m.error) p.reject(m.error); else p.resolve(m.result);
					return;
				}
				if (m.sub && subs.has(m.sub)) {
					const s = subs.get(m.sub);
					if (m.doc) s.next(docSnap(m.doc.id, m.doc.exists, m.doc.data));
					else if (Array.isArray(m.docs)) s.next(querySnap(m.docs));
				}
			};
			ws.onclose = () => {
				ws = null;
				setTimeout(open, backoff);
				backoff = Math.min(backoff * 2, 10000);
			};
			ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
		};
		open();
		setTimeout(() => { if (!resolved) { resolved = true; resolve(null); } }, 10000);

		const call = (msg) => new Promise((res, rej) => {
			const id = nextId++;
			msg = { ...msg, id };
			const timer = setTimeout(() => { if (pending.delete(id)) rej({ code: 'unavailable', message: 'no answer' }); }, 15000);
			pending.set(id, { msg, resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
			sendRaw(msg);
		});
		const subscribe = (msg, next) => {
			const sid = 's' + (nextId++);
			const full = { ...msg, op: 'sub', sub: sid };
			subs.set(sid, { msg: full, next });
			sendRaw(full);
			return () => { subs.delete(sid); sendRaw({ op: 'unsub', sub: sid, path: '' }); };
		};

		const docRef = (path) => ({
			id: path.split('/').pop(), path,
			async get() { const r = await call({ op: 'get', path }); return docSnap(path.split('/').pop(), r.exists, r.data); },
			set: (data) => call({ op: 'set', path, data }),
			update: (data) => call({ op: 'update', path, data }),
			delete: () => call({ op: 'delete', path }),
			onSnapshot(next) { return subscribe({ path }, next); },
			collection: (sub) => collRef(path + '/' + sub),
		});
		const collRef = (path, q = {}) => {
			const query = {
				path,
				where: (field, op, value) => collRef(path, { ...q, where: [...(q.where || []), [field, op, value]] }),
				orderBy: (field, dir = 'asc') => collRef(path, { ...q, orderBy: { field, dir } }),
				limit: (n) => collRef(path, { ...q, limit: n }),
				async get() { const r = await call({ op: 'query', path, q }); return querySnap(r.docs || []); },
				onSnapshot(next) { return subscribe({ path, q }, next); },
				doc: (id) => docRef(path + '/' + (id || Math.random().toString(36).slice(2, 12))),
				async add(data) { const ref = docRef(path + '/' + Math.random().toString(36).slice(2, 12)); await ref.set(data); return ref; },
			};
			return query;
		};
		const db = { doc: docRef, collection: (p) => collRef(p) };
	});
}

// ---------------------------------------------------------------- rooms
export function makeSiteRoom(uid) {
	const rooms = new Map();

	function named(name) {
		return new Promise((resolve, reject) => {
			let ws = null;
			let me = null;          // my peer label
			let mine = {};          // my presence
			let others = new Map(); // peer -> { peer, by, presence, j, updatedAt }
			const topicHandlers = new Map();
			const peerHandlers = new Set();
			const connHandlers = new Set();
			let snapshot = Object.freeze([]);
			let left = false;
			let connected = false;
			let resolved = false;
			let backoff = 500;

			const rebuild = () => {
				const self = me ? [Object.freeze({ peer: me, by: uid, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze({ ...mine }), updatedAt: Date.now() })] : [];
				snapshot = Object.freeze([...self, ...[...others.values()].map((o) => Object.freeze({
					peer: o.peer, by: o.by, isMe: o.by === uid, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.updatedAt,
				}))]);
			};
			const firePeers = (joined = [], leftPeers = [], updated = []) => {
				rebuild();
				const change = { peers: snapshot, joined, left: leftPeers, updated };
				for (const fn of peerHandlers) { try { fn(change); } catch (e) { console.error(e); } }
			};
			const setConnected = (y) => {
				if (connected === y) return;
				connected = y;
				for (const fn of connHandlers) { try { fn(y); } catch { /* ignore */ } }
			};
			const sendRaw = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
			const alive = keepAlive(() => ws);

			const api = {
				name,
				async emit(topic, data) {
					const size = new TextEncoder().encode(JSON.stringify(data ?? null)).length;
					if (size > 4096) throw { code: 'invalid_argument', message: `data is ${size} bytes; the limit is 4096` };
					sendRaw({ t: 'emit', topic, data });
				},
				on(topic, fn) {
					if (!topicHandlers.has(topic)) topicHandlers.set(topic, new Set());
					topicHandlers.get(topic).add(fn);
					return () => topicHandlers.get(topic)?.delete(fn);
				},
				async presence(patch) {
					const next = { ...mine };
					for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
					if (JSON.stringify(next).length > 1800) throw { code: 'invalid_argument', message: 'presence too large' };
					mine = next;
					sendRaw({ t: 'presence', patch });
					firePeers([], [], me ? [me] : []);
				},
				peers: () => snapshot,
				onPeers(fn) {
					peerHandlers.add(fn);
					setTimeout(() => fn({ peers: snapshot, joined: snapshot, left: [], updated: [] }), 0);
					return () => peerHandlers.delete(fn);
				},
				connected: () => connected,
				onConnection(fn) { connHandlers.add(fn); setTimeout(() => fn(connected), 0); return () => connHandlers.delete(fn); },
				async leave() {
					left = true;
					alive.stop();
					rooms.delete(name);
					if (ws) try { ws.close(); } catch { /* ignore */ }
				},
			};

			const open = () => {
				if (left) return;
				ws = new WebSocket(wsUrl('/api/room/' + encodeURIComponent(name)));
				ws.onmessage = (ev) => {
					alive.heard();
					if (ev.data === 'pong') return;
					let m;
					try { m = JSON.parse(ev.data); } catch { return; }
					if (m.t === 'hello') {
						me = m.peer;
						others = new Map();
						for (const p of m.peers || []) if (p.peer !== me) others.set(p.peer, { ...p, presence: Object.freeze({ ...(p.presence || {}) }), updatedAt: Date.now() });
						backoff = 500;
						setConnected(true);
						// a reconnect is a new peer label: say who we are again
						if (Object.keys(mine).length) sendRaw({ t: 'presence', patch: mine });
						firePeers(snapshot.map((p) => p.peer));
						if (!resolved) { resolved = true; resolve(api); }
					} else if (m.t === 'join' && m.peer) {
						others.set(m.peer.peer, { ...m.peer, presence: Object.freeze({ ...(m.peer.presence || {}) }), updatedAt: Date.now() });
						firePeers([m.peer.peer]);
					} else if (m.t === 'leave') {
						if (others.delete(m.peer)) firePeers([], [m.peer]);
					} else if (m.t === 'presence') {
						const o = others.get(m.peer);
						if (o) { o.presence = Object.freeze({ ...(m.presence || {}) }); o.updatedAt = Date.now(); firePeers([], [], [m.peer]); }
					} else if (m.t === 'msg') {
						const msg = { topic: m.topic, data: m.data, peer: m.peer, by: m.by, isMe: m.by === uid, sameTab: false, kind: 'viewer', guest: false };
						for (const fn of topicHandlers.get(m.topic) || []) { try { fn(msg); } catch (e) { console.error(e); } }
					}
				};
				ws.onclose = () => {
					ws = null;
					setConnected(false);
					if (left) return;
					setTimeout(open, backoff);
					backoff = Math.min(backoff * 2, 10000);
				};
				ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
			};
			open();
			setTimeout(() => { if (!resolved) { resolved = true; left = true; reject({ code: 'upstream_error', message: 'no answer' }); } }, 10000);
		});
	}

	return {
		async join(name) {
			if (!rooms.has(name)) rooms.set(name, named(name));
			try { return await rooms.get(name); } catch (e) { rooms.delete(name); throw e; }
		},
		connected: () => true,
	};
}
