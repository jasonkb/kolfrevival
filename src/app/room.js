// The live "room" for online play: the claude.ai `room` capability when Kolf
// runs as a published Artifact, or (with ?mockdb) a BroadcastChannel stand-in
// with the same shape, so several local tabs can play each other.

import { initOnline } from './online.js';

let roomPromise = null;

export function getRoom() {
	if (roomPromise) return roomPromise;
	roomPromise = (async () => {
		const st = await initOnline();
		if (st.mode === 'mock') return makeMockRoom(st.uid);
		if (st.mode === 'site') { const { makeSiteRoom } = await import('./site.js'); return makeSiteRoom(st.uid); }
		const claude = window.claude;
		if (st.mode !== 'claude' || !claude || typeof claude.use !== 'function') return null;
		return await Promise.race([
			claude.use('room').catch(() => null),
			new Promise((r) => setTimeout(() => r(null), 10000)),
		]);
	})();
	return roomPromise;
}

// ---- mock: same calls as Claude.room.NamedRoom, over BroadcastChannel ----
function makeMockRoom(uid) {
	const peerId = 'p' + Math.random().toString(36).slice(2, 10);
	const rooms = new Map();
	const LIMIT = 4096;

	function named(name) {
		const bc = new BroadcastChannel('kolf-room-' + name);
		let mine = {};
		const others = new Map(); // peer -> { peer, by, presence, seen, updatedAt }
		const topicHandlers = new Map();
		const peerHandlers = new Set();
		let snapshot = Object.freeze([]);
		let left = false;

		const meAsPeer = () => ({ peer: peerId, by: uid, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze({ ...mine }), updatedAt: Date.now() });
		const rebuild = () => {
			snapshot = Object.freeze([meAsPeer(), ...[...others.values()].map((o) => Object.freeze({
				peer: o.peer, by: o.by, isMe: o.by === uid, sameTab: false, kind: 'viewer', guest: false, presence: o.presence, updatedAt: o.updatedAt,
			}))]);
		};
		const firePeers = (joined = [], leftPeers = [], updated = []) => {
			rebuild();
			const change = { peers: snapshot, joined, left: leftPeers, updated };
			for (const fn of peerHandlers) setTimeout(() => fn(change), 0);
		};
		const post = (m) => { if (!left) try { bc.postMessage(m); } catch { /* closed */ } };
		const announce = () => post({ t: 'p', peer: peerId, by: uid, presence: mine });

		bc.onmessage = (ev) => {
			const m = ev.data || {};
			if (m.peer === peerId) return;
			if (m.t === 'p') {
				const had = others.get(m.peer);
				const changed = !had || JSON.stringify(had.presence) !== JSON.stringify(m.presence);
				others.set(m.peer, { peer: m.peer, by: m.by, presence: changed ? Object.freeze({ ...m.presence }) : had.presence, seen: Date.now(), updatedAt: changed ? Date.now() : had.updatedAt });
				if (!had) { announce(); firePeers([m.peer]); }
				else if (changed) firePeers([], [], [m.peer]);
			} else if (m.t === 'bye') {
				if (others.delete(m.peer)) firePeers([], [m.peer]);
			} else if (m.t === 'e') {
				const msg = { topic: m.topic, data: m.data, peer: m.peer, by: m.by, isMe: m.by === uid, sameTab: false, kind: 'viewer', guest: false };
				for (const fn of topicHandlers.get(m.topic) || []) fn(msg);
			}
		};
		const beat = setInterval(() => {
			announce();
			const now = Date.now();
			const gone = [];
			for (const [p, o] of others) if (now - o.seen > 3500) { others.delete(p); gone.push(p); }
			if (gone.length) firePeers([], gone);
		}, 1000);
		addEventListener('pagehide', () => post({ t: 'bye', peer: peerId }));
		rebuild();
		announce();

		return {
			name,
			async emit(topic, data) {
				const size = new TextEncoder().encode(JSON.stringify(data ?? null)).length;
				if (size > LIMIT) throw { code: 'invalid_argument', message: `data is ${size} bytes; the limit is ${LIMIT}` };
				post({ t: 'e', topic, data, peer: peerId, by: uid });
				const msg = { topic, data, peer: peerId, by: uid, isMe: true, sameTab: true, kind: 'viewer', guest: false };
				setTimeout(() => { for (const fn of topicHandlers.get(topic) || []) fn(msg); }, 0);
			},
			on(topic, fn) {
				if (!topicHandlers.has(topic)) topicHandlers.set(topic, new Set());
				topicHandlers.get(topic).add(fn);
				return () => topicHandlers.get(topic).delete(fn);
			},
			async presence(patch) {
				const next = { ...mine };
				for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
				if (new TextEncoder().encode(JSON.stringify(next)).length > LIMIT) throw { code: 'invalid_argument', message: 'presence too large' };
				mine = next;
				announce();
				firePeers([], [], [peerId]);
			},
			peers() { return snapshot; },
			onPeers(fn) {
				peerHandlers.add(fn);
				setTimeout(() => fn({ peers: snapshot, joined: snapshot, left: [], updated: [] }), 0);
				return () => peerHandlers.delete(fn);
			},
			connected() { return !left; },
			onConnection(fn) { setTimeout(() => fn(!left), 0); return () => {}; },
			async leave() {
				if (left) return;
				post({ t: 'bye', peer: peerId });
				left = true;
				clearInterval(beat);
				bc.close();
				rooms.delete(name);
			},
		};
	}

	return {
		async join(name) {
			if (!rooms.has(name)) rooms.set(name, named(name));
			return rooms.get(name);
		},
		connected: () => true,
	};
}
