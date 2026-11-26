// kolf.golf: the Cloudflare Worker behind standalone Kolf.
//
// It serves the game (static assets, dist-site/) and the two things claude.ai
// gave the Artifact version:
//
//   /api/store      WebSocket to the Store Durable Object: one shared document
//                   database (shared courses, high scores, online games) with
//                   live subscriptions, Firestore-shaped like claude.ai's `db`.
//   /api/room/<n>   WebSocket to a Room Durable Object (one per name): presence
//                   and broadcast moments, shaped like claude.ai's `room`.
//
// Identity is anonymous: each browser keeps a random secret token, and its
// public id is a hash of that token, so nobody can write as someone else.
// Access rules match the Artifact's:
//   courses/<uid>/..., scores/<uid>/...  everyone reads; only <uid> writes
//   matches/<mid>                        everyone reads and writes
// ADMIN_UIDS (comma-separated, set in wrangler.toml or the dashboard) may write
// anywhere, to moderate.

import { DurableObject } from 'cloudflare:workers';

const MAX_DOC = 256 * 1024;
const MAX_MSG = 4096;
const MAX_PRESENCE = 1800; // stored as the socket's attachment (2 KiB cap)
const PERSONAL_HOSTS = new Set(['katz-brown.com']);
// other names for those sites (see wrangler.toml's routes)
const ALIASES = { 'jasonkatz-brown.com': 'katz-brown.com', 'jasonkatzbrown.com': 'katz-brown.com' };
const PATH_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}(\/[A-Za-z0-9_\-.~:@+]{1,200}){0,15}$/;

async function uidFor(token) {
	const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kolf:' + token)));
	let s = '';
	for (const b of bytes.slice(0, 12)) s += b.toString(36).padStart(2, '0');
	return 'u' + s;
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		// one address per site, in one hop: www.kolf.golf and kolf.golf. (the fully
		// qualified name, with its trailing dot, which browsers treat as another site)
		// go to kolf.golf; Jason's other domains, www or not, go to katz-brown.com.
		// And always https (except locally, under wrangler dev)
		const bare = url.hostname.replace(/\.+$/, '').replace(/^www\./, '');
		const canonical = ALIASES[bare] || bare;
		// (wrangler dev hands the Worker the route's address, kolf.golf, over http, from
		// a loopback address that no real visitor has)
		const local = request.headers.has('mf-original-hostname') || /^(127\.|::1$)/.test(request.headers.get('cf-connecting-ip') || '');
		if (canonical !== url.hostname || (url.protocol === 'http:' && !local)) {
			url.hostname = canonical;
			url.protocol = 'https:';
			return Response.redirect(url.toString(), 301);
		}
		if (url.pathname === '/api/store' || url.pathname.startsWith('/api/room/')) {
			if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
			const token = url.searchParams.get('t') || '';
			if (token.length < 16 || token.length > 128) return new Response('Bad token', { status: 400 });
			const uid = await uidFor(token);
			const headers = new Headers(request.headers);
			headers.set('X-Kolf-Uid', uid);
			const fwd = new Request(request.url, { headers });
			if (url.pathname === '/api/store') return env.STORE.get(env.STORE.idFromName('global')).fetch(fwd);
			const name = decodeURIComponent(url.pathname.slice('/api/room/'.length));
			if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) return new Response('Bad room name', { status: 400 });
			return env.ROOM.get(env.ROOM.idFromName(name)).fetch(fwd);
		}
		if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
		// katz-brown.com: the same Kolf, opening on Jason Katz-Brown's course (dist-site/katz-brown/)
		// (local testing: wrangler dev --var PERSONAL_PREVIEW:1, then ?personal)
		const personal = PERSONAL_HOSTS.has(url.hostname) || (!!env.PERSONAL_PREVIEW && url.searchParams.has('personal'));
		const home = personal ? '/katz-brown/' : '/';
		// an invite link, kolf.golf/KXQMP: Kolf itself, which reads the code from the address
		if (url.pathname === '/' || /^\/[A-Za-z]{5}\/?$/.test(url.pathname)) return env.ASSETS.fetch(new Request(new URL(home, url), request));
		return env.ASSETS.fetch(request);
	},
};

function send(ws, obj) {
	try { ws.send(JSON.stringify(obj)); } catch { /* closed */ }
}

// ------------------------------------------------------------------ Store
function merge(a, b) {
	for (const [k, v] of Object.entries(b)) {
		if (v && typeof v === 'object' && !Array.isArray(v) && v.__delete__ === true) delete a[k];
		else if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], v);
		else a[k] = v;
	}
	return a;
}
const CMP = {
	'==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b,
	'>': (a, b) => a > b, '>=': (a, b) => a >= b,
	in: (a, b) => Array.isArray(b) && b.includes(a), 'not-in': (a, b) => Array.isArray(b) && !b.includes(a),
	'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
};

export class Store extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.sql = ctx.storage.sql;
		this.sql.exec('CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, coll TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL)');
		this.sql.exec('CREATE INDEX IF NOT EXISTS docs_coll ON docs(coll, updated)');
		this.admins = new Set(String(env.ADMIN_UIDS || '').split(',').map((s) => s.trim()).filter(Boolean));
		// heartbeats are answered without waking this object
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	async fetch(request) {
		const uid = request.headers.get('X-Kolf-Uid');
		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1]);
		pair[1].serializeAttachment({ uid, subs: {}, bucket: 30, at: Date.now() });
		send(pair[1], { hello: { uid, admin: this.admins.has(uid) } });
		if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 3600 * 1000);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	// A game's room has been empty for a while (everyone closed Kolf without
	// pressing Leave): end it for good, so it stops being offered to rejoin.
	async abandonMatch(mid) {
		const path = `matches/${mid}`;
		const cur = this.read(path);
		if (!cur || (cur.status !== 'lobby' && cur.status !== 'playing')) return false;
		const next = { ...cur, status: cur.status === 'lobby' ? 'cancelled' : 'ended', updated: Date.now() };
		this.sql.exec('UPDATE docs SET data = ?, updated = ? WHERE path = ?', JSON.stringify(next), next.updated, path);
		this.notify(path);
		return true;
	}

	// tidy: online games untouched for a week
	async alarm() {
		this.sql.exec("DELETE FROM docs WHERE coll = 'matches' AND updated < ?", Date.now() - 7 * 86400 * 1000);
		await this.ctx.storage.setAlarm(Date.now() + 6 * 3600 * 1000);
	}

	read(path) {
		const row = this.sql.exec('SELECT data FROM docs WHERE path = ?', path).toArray()[0];
		return row ? JSON.parse(row.data) : undefined;
	}
	canRead(path) {
		const seg = path.split('/');
		return ['courses', 'scores', 'matches'].includes(seg[0]);
	}
	canWrite(uid, path) {
		if (this.admins.has(uid)) return true;
		const seg = path.split('/');
		if (seg[0] === 'courses' || seg[0] === 'scores') return seg[1] === uid;
		if (seg[0] === 'matches') return seg.length === 2;
		return false;
	}
	query(coll, q = {}) {
		let docs = this.sql.exec('SELECT path, data FROM docs WHERE coll = ? ORDER BY updated DESC LIMIT 2000', coll).toArray()
			.map((r) => ({ id: r.path.split('/').pop(), data: JSON.parse(r.data) }));
		for (const [field, op, value] of Array.isArray(q.where) ? q.where.slice(0, 10) : []) {
			const f = CMP[op];
			if (f) docs = docs.filter((d) => f(d.data[field], value));
		}
		if (q.orderBy && q.orderBy.field) {
			const { field, dir } = q.orderBy;
			docs.sort((a, b) => {
				const x = a.data[field], y = b.data[field];
				if (x === y) return 0;
				if (x === undefined) return 1;
				if (y === undefined) return -1;
				return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1);
			});
		} else docs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
		docs = docs.slice(0, Math.max(1, Math.min(1000, Number(q.limit) || 1000)));
		// keep a snapshot within one WebSocket message
		let size = 0;
		const out = [];
		for (const d of docs) {
			size += JSON.stringify(d).length;
			if (size > 900000) break;
			out.push(d);
		}
		return out;
	}

	notify(path) {
		const seg = path.split('/');
		const coll = seg.slice(0, -1).join('/');
		const docData = this.read(path);
		for (const ws of this.ctx.getWebSockets()) {
			const a = ws.deserializeAttachment() || {};
			for (const [sid, s] of Object.entries(a.subs || {})) {
				if (s.k === 'd' && s.p === path) send(ws, { sub: sid, doc: { id: seg[seg.length - 1], exists: docData !== undefined, data: docData } });
				else if (s.k === 'q' && s.c === coll) send(ws, { sub: sid, docs: this.query(coll, s.q) });
			}
		}
	}

	async webSocketMessage(ws, raw) {
		let m;
		try { m = JSON.parse(raw); } catch { return; }
		const a = ws.deserializeAttachment() || { subs: {} };
		const reply = (obj) => send(ws, { id: m.id, ...obj });
		const fail = (code, message) => reply({ error: { code, message } });
		const path = typeof m.path === 'string' ? m.path : '';
		if (m.op !== 'unsub' && (!PATH_RE.test(path) || path.split('/').some((s) => s === '.' || s === '..'))) return fail('invalid_argument', 'bad path');
		const segs = path.split('/').length;

		switch (m.op) {
			case 'get': {
				if (segs % 2 || !this.canRead(path)) return reply({ result: { exists: false } });
				const d = this.read(path);
				return reply({ result: { exists: d !== undefined, data: d } });
			}
			case 'query': {
				if (!(segs % 2) || !this.canRead(path)) return reply({ result: { docs: [] } });
				return reply({ result: { docs: this.query(path, m.q || {}) } });
			}
			case 'set': case 'update': case 'delete': {
				if (segs % 2) return fail('invalid_argument', 'not a document path');
				if (!this.canWrite(a.uid, path)) return fail('invalid_argument', 'not allowed');
				// a gentle write budget: 30 writes, refilling 2 a second
				const now = Date.now();
				a.bucket = Math.min(30, (a.bucket ?? 30) + ((now - (a.at || now)) / 1000) * 2);
				a.at = now;
				if (a.bucket < 1) { ws.serializeAttachment(a); return fail('resource_exhausted', 'too many writes; slow down'); }
				a.bucket -= 1;
				ws.serializeAttachment(a);
				const coll = path.split('/').slice(0, -1).join('/');
				if (m.op === 'delete') {
					this.sql.exec('DELETE FROM docs WHERE path = ?', path);
				} else {
					if (!m.data || typeof m.data !== 'object' || Array.isArray(m.data)) return fail('invalid_argument', 'document must be an object');
					let next = m.data;
					if (m.op === 'update') {
						const cur = this.read(path);
						if (cur === undefined) return fail('invalid_argument', 'no such document');
						next = merge(cur, m.data);
					}
					const text = JSON.stringify(next);
					if (text.length > MAX_DOC) return fail('invalid_argument', 'document over 256 KiB');
					this.sql.exec('INSERT INTO docs (path, coll, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated = excluded.updated',
						path, coll, text, now);
				}
				reply({ result: true });
				this.notify(path);
				return;
			}
			case 'sub': {
				const sid = String(m.sub || '').slice(0, 16);
				if (!sid || Object.keys(a.subs).length >= 16) return fail('resource_exhausted', 'too many subscriptions');
				if (segs % 2 === 0) {
					a.subs[sid] = { k: 'd', p: path };
					ws.serializeAttachment(a);
					const d = this.canRead(path) ? this.read(path) : undefined;
					send(ws, { sub: sid, doc: { id: path.split('/').pop(), exists: d !== undefined, data: d } });
				} else {
					const q = {};
					if (Array.isArray(m.q?.where)) q.where = m.q.where.slice(0, 10);
					if (m.q?.orderBy) q.orderBy = { field: String(m.q.orderBy.field || ''), dir: m.q.orderBy.dir === 'desc' ? 'desc' : 'asc' };
					if (m.q?.limit) q.limit = Number(m.q.limit) || undefined;
					a.subs[sid] = { k: 'q', c: path, q };
					try { ws.serializeAttachment(a); } catch { delete a.subs[sid]; return fail('invalid_argument', 'query too large'); }
					send(ws, { sub: sid, docs: this.canRead(path) ? this.query(path, q) : [] });
				}
				return;
			}
			case 'unsub': {
				delete a.subs[String(m.sub || '')];
				ws.serializeAttachment(a);
				return;
			}
			default:
				return fail('invalid_argument', 'unknown op');
		}
	}

	webSocketClose(ws) { try { ws.close(); } catch { /* already */ } }
	webSocketError(ws) { try { ws.close(); } catch { /* already */ } }
}

// ------------------------------------------------------------------ Room
const STALE_MS = 45000;
// how long a game's room may stay empty before the game ends (phones that
// doze or reload come back well within this)
const EMPTY_GRACE_MS = 5 * 60 * 1000; // EMPTY_GRACE_MS in [vars] overrides (tests)

export class Room extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	// when this socket was last heard from: a message, or a heartbeat ping
	lastHeard(ws, a) {
		const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws);
		return Math.max(a ? (a.at || a.j || 0) : 0, ping ? ping.getTime() : 0);
	}

	drop(ws, a) {
		if (a) { a.open = false; try { ws.serializeAttachment(a); } catch { /* closed */ } }
		try { ws.close(1000, 'replaced or gone quiet'); } catch { /* already */ }
		if (a) this.broadcast({ t: 'leave', peer: a.peer }, ws);
	}

	// Phones drop connections without saying goodbye; forget anyone silent too long.
	async alarm() {
		const now = Date.now();
		const sockets = this.ctx.getWebSockets();
		for (const ws of sockets) {
			const a = ws.deserializeAttachment();
			if (now - this.lastHeard(ws, a) > STALE_MS) this.drop(ws, a);
		}
		if (this.openSockets().length) {
			await this.ctx.storage.delete('emptySince');
			await this.ctx.storage.setAlarm(Date.now() + 20000);
			return;
		}
		// nobody left: a game room ends its game after a grace period
		const name = await this.ctx.storage.get('name');
		const mid = /^kolf-(m[a-z0-9]{4,40}|[a-z]{5})$/.exec(name || '')?.[1]; // (old ids, and invite codes)
		if (!mid) return;
		const since = (await this.ctx.storage.get('emptySince')) || now;
		if (now - since >= this.graceMs()) {
			await this.ctx.storage.delete('emptySince');
			try { await this.env.STORE.get(this.env.STORE.idFromName('global')).abandonMatch(mid); } catch { /* try again next time someone leaves */ }
			return;
		}
		await this.ctx.storage.put('emptySince', since);
		await this.ctx.storage.setAlarm(since + this.graceMs());
	}
	graceMs() { return Number(this.env.EMPTY_GRACE_MS) || EMPTY_GRACE_MS; }
	openSockets() {
		return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1 && ws.deserializeAttachment()?.open !== false);
	}

	async fetch(request) {
		const uid = request.headers.get('X-Kolf-Uid');
		const name = decodeURIComponent(new URL(request.url).pathname.slice('/api/room/'.length));
		if ((await this.ctx.storage.get('name')) !== name) await this.ctx.storage.put('name', name);
		await this.ctx.storage.delete('emptySince');
		const pair = new WebSocketPair();
		const peer = 'p' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
		this.ctx.acceptWebSocket(pair[1]);
		const me = { peer, by: uid, presence: {}, j: Date.now(), bucket: 80, at: Date.now() };
		pair[1].serializeAttachment(me);
		const peers = this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()).filter((a) => a && a.open !== false).map(publicPeer);
		send(pair[1], { t: 'hello', peer, by: uid, peers });
		this.broadcast({ t: 'join', peer: publicPeer(me) }, pair[1]);
		if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 20000);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	broadcast(obj, except) {
		const text = JSON.stringify(obj);
		for (const ws of this.ctx.getWebSockets()) if (ws !== except) { try { ws.send(text); } catch { /* closed */ } }
	}

	async webSocketMessage(ws, raw) {
		if (typeof raw !== 'string' || raw.length > MAX_MSG + 512) return;
		let m;
		try { m = JSON.parse(raw); } catch { return; }
		const a = ws.deserializeAttachment();
		if (!a) return;
		// about 40 messages a second, bursts of 80, like claude.ai's room
		const now = Date.now();
		a.bucket = Math.min(80, a.bucket + ((now - a.at) / 1000) * 40);
		a.at = now;
		if (a.bucket < 1) return;
		a.bucket -= 1;
		if (m.t === 'presence' && m.patch && typeof m.patch === 'object') {
			const next = { ...a.presence };
			for (const [k, v] of Object.entries(m.patch)) { if (v === null) delete next[k]; else next[k] = v; }
			if (JSON.stringify(next).length > MAX_PRESENCE) { send(ws, { t: 'error', code: 'invalid_argument', message: 'presence too large' }); return; }
			a.presence = next;
			ws.serializeAttachment(a);
			// a tab that reconnected replaces its own earlier connection
			if (typeof next.tab === 'string' && next.tab) {
				for (const other of this.ctx.getWebSockets()) {
					if (other === ws) continue;
					const o = other.deserializeAttachment();
					if (o && o.by === a.by && o.presence && o.presence.tab === next.tab) this.drop(other, o);
				}
			}
			this.broadcast({ t: 'presence', peer: a.peer, presence: next }, ws);
		} else if (m.t === 'emit' && /^[a-z][a-z0-9_.-]{0,47}$/.test(m.topic || '')) {
			ws.serializeAttachment(a);
			if (JSON.stringify(m.data ?? null).length > MAX_MSG) return;
			this.broadcast({ t: 'msg', topic: m.topic, data: m.data, peer: a.peer, by: a.by }, ws);
		} else ws.serializeAttachment(a);
	}

	leave(ws) {
		const a = ws.deserializeAttachment();
		if (a) { a.open = false; try { ws.serializeAttachment(a); } catch { /* closed */ } }
		try { ws.close(); } catch { /* already */ }
		if (a) this.broadcast({ t: 'leave', peer: a.peer }, ws);
		// the last one out: check back soon rather than in 20 s
		if (!this.openSockets().length) this.ctx.storage.setAlarm(Date.now() + 1000).catch(() => {});
	}
	webSocketClose(ws) { this.leave(ws); }
	webSocketError(ws) { this.leave(ws); }
}

function publicPeer(a) {
	return { peer: a.peer, by: a.by, presence: a.presence || {}, j: a.j };
}
