// Live online games (browser addition).
//
// One Kolf is the authority for each shot: the shooter's. Everyone else is a
// watcher for that shot, and never simulates it:
//
//  1. While the ball rolls, the shooter's Kolf streams the recorded frames
//     (positions of everything that moved, sounds) on the room's `shot` topic,
//     about five messages a second. Watchers play them ~0.3 s behind, so
//     they see exactly what the shooter saw — no second simulation that could
//     drift (Chrome and Safari round trig slightly differently, and a long
//     bank shot amplifies that).
//  2. When the ball settles (after any hazard choice, the next player's turn
//     or the next hole), the shooter writes the authoritative state — every
//     ball's exact position and flags, scores, whose turn — to the match
//     document, with a sequence number. Every Kolf adopts it exactly,
//     whatever it showed. Room messages can drop; the document can't.
//  3. Whose Kolf putts next follows from that state: the current player's own
//     Kolf, or, if they've been gone 10 s, the first other player still here
//     (they putt for them until they come back). Only that Kolf takes input.
//
// The shooter's aim (putter angle, backswing, advanced-putting circle) rides in
// room presence, so everyone watches the putter move live.
//
// Data:  matches/<mid>  { v, host, hostName, course: {name, author, holes, par, ref, text},
//                         status: lobby|playing|over|cancelled, created, updated,
//                         hostSeat, roster: [{seat, uid, name, color}], state: {...seq, by (seat), t}, lastShot }
// Room:  named room "kolf-<mid>"; presence { mid, seat, uid, role, nm, col, j, aim };
//
// Players are SEATS, not accounts: one person on their phone and their laptop
// is two players. A seat is "<account id>~<device id>"; two tabs in one
// browser share a seat, and only the first one plays. If your device goes
// away, the same account on another device can take its seat back.
//        topic "shot".

import { h, dialog, toast, information, questionYesNo, errorBox, icon } from './ui.js';
import { initOnline, onlineState, canShare, onlineWhere } from './online.js';
import { getRoom } from './room.js';
import { encodeFrame, decodeFrame, encodeRecording, decodeRecording, startChanges, exportState, applyState, allStill } from '../kolf/netstate.js';
import { FramePlayer } from './replay.js';
import { BallState, raiseAboveHoled } from '../kolf/ball.js';
import { parseColor, colorName, colorCss, Qt } from '../engine/qcolor.js';
import { colorDistance, TOO_CLOSE } from './colors.js';

export const MAX_PLAYERS = 6;
const SUBSTITUTE_MS = 10000;
const STREAM_MS = 200;
const LOBBY_WINDOW_MS = 6 * 3600 * 1000;
// bright pink and purple first, like a new game; then colors far from both
const PALETTE = ['#ff1493', '#9b30ff', '#ffff00', '#00ffff', '#ff0000', '#ffffff', '#ff8c00', '#0000ff'];
const MSG_BUDGET = 3800;

const db = () => onlineState().db;
const myUid = () => onlineState().uid;

function deviceId() {
	try {
		const params = new URLSearchParams(location.search);
		const testing = onlineState().mode === 'mock' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
		if (testing && params.get('seat')) return params.get('seat').slice(0, 24);
		let d = localStorage.getItem('kolf.device');
		if (!d) { d = Math.random().toString(36).slice(2, 12); localStorage.setItem('kolf.device', d); }
		return d;
	} catch { return 'tab' + Math.random().toString(36).slice(2, 8); }
}
export function mySeatId() { return `${myUid()}~${deviceId()}`; }
const str = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

// this page load; survives reconnects, so a dead connection's leftover presence
// is recognisably ours (not "another tab")
const TAB_ID = 't' + Math.random().toString(36).slice(2, 10);

export function lastMatchId() { try { return localStorage.getItem('kolf.netmatch'); } catch { return null; } }
function rememberMatch(mid) { try { if (mid) localStorage.setItem('kolf.netmatch', mid); else localStorage.removeItem('kolf.netmatch'); } catch { /* ignore */ } }

// ---------------------------------------------------------------- lobby
export function subscribeMatches(cb, onError) {
	if (!db()) return () => {};
	const since = Date.now() - LOBBY_WINDOW_MS;
	let done = false;
	const timer = setTimeout(() => { if (!done && onError) onError({ code: 'timeout' }); }, 10000);
	return db().collection('matches').where('updated', '>', since).orderBy('updated', 'desc').limit(40).onSnapshot((snap) => {
		done = true;
		clearTimeout(timer);
		const out = [];
		for (const d of snap.docs) {
			const m = d.data() || {};
			if (!m || typeof m !== 'object' || !(Number(m.updated) > since)) continue;
			if (m.status === 'cancelled' || m.status === 'ended') continue;
			out.push({ id: d.id, ...summarize(m) });
		}
		out.sort((a, b) => b.updated - a.updated);
		cb(out);
	}, (e) => { done = true; clearTimeout(timer); if (onError) onError(e); });
}

function summarize(m) {
	const roster = Array.isArray(m.roster) ? m.roster.slice(0, MAX_PLAYERS).map((r) => ({ seat: str(r.seat || r.uid, 120), uid: str(r.uid, 80), name: str(r.name, 40), color: str(r.color, 20) })) : [];
	return {
		host: str(m.host, 80), hostName: str(m.hostName, 40), status: str(m.status, 12), updated: Number(m.updated) || 0,
		course: { name: str(m.course?.name, 80), author: str(m.course?.author, 60), holes: Number(m.course?.holes) || 0 },
		roster, hole: Number(m.state?.hole) || (m.status === 'playing' ? 1 : 0),
	};
}

// Invite codes: every game's id is a short code people can read out or type,
// five letters with nothing that looks like a digit (no I, O), e.g. KXQMP. The
// id is its lower case (room names are lower case); older games have long ids
// and no code.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LEN = 5;
export function codeOf(mid) { return /^[a-z]{5}$/.test(mid || '') ? mid.toUpperCase() : null; }
// what someone typed (or pasted, link and all) -> a code, or null
export function parseCode(text) {
	const t = String(text || '').trim();
	const m = t.match(/(?:^|[/#=])([A-Za-z]{5})\/?$/) || t.replace(/[\s-]/g, '').match(/^([A-Za-z]{5})$/);
	if (!m) return null;
	const c = m[1].toUpperCase();
	return [...c].every((ch) => CODE_LETTERS.includes(ch)) ? c : null;
}
// the link that opens Kolf straight into joining this game: kolf.golf/KXQMP;
// elsewhere, this page with #KXQMP (on claude.ai, only the #part reaches Kolf)
export function inviteLink(code) {
	if (!code) return null;
	if (window.KOLF_SITE) return `${location.origin}/${code}`;
	const ref = (document.referrer || '').match(/^https:\/\/claude\.ai\/(?:code\/)?artifact\/[\w-]+/);
	if (ref) return `${ref[0]}#${code}`;
	if (/^https?:$/.test(location.protocol) && !/claudeusercontent|sandbox/.test(location.hostname)) return `${location.origin}${location.pathname}#${code}`;
	return null;
}
// the invite code this page was opened with, if any (kolf.golf/KXQMP, or #KXQMP)
export function codeFromUrl() {
	const fromHash = parseCode(decodeURIComponent((location.hash || '').replace(/^#(join=)?/, '')));
	if (fromHash && location.hash.length <= 12) return fromHash;
	const m = location.pathname.match(/^\/([A-Za-z]{5})\/?$/);
	return m ? parseCode(m[1]) : null;
}
export function forgetUrlCode() {
	try { if (codeFromUrl()) history.replaceState(null, '', (window.KOLF_SITE ? '/' : location.pathname) + location.search); } catch { /* ignore */ }
}

export async function createMatch({ course, me }) {
	const uid = myUid();
	const seat = mySeatId();
	const now = Date.now();
	// a fresh code: not one a game still in progress (or recently over) is using
	let mid = null;
	for (let i = 0; i < 6 && !mid; i++) {
		const c = Array.from({ length: CODE_LEN }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('').toLowerCase();
		const snap = await db().doc(`matches/${c}`).get().catch(() => null);
		const d = snap && snap.exists ? snap.data() : null;
		if (!d || !(Number(d.updated) > now - 24 * 3600 * 1000)) mid = c;
	}
	if (!mid) mid = 'm' + now.toString(36) + Math.random().toString(36).slice(2, 7);
	await db().doc(`matches/${mid}`).set({
		v: 1, host: uid, hostSeat: seat, hostName: str(me.name, 40), status: 'lobby', created: now, updated: now,
		course: { name: str(course.name, 80), author: str(course.author, 60), holes: course.holes | 0, par: course.par | 0, ref: course.ref || null, text: course.text },
		roster: [{ seat, uid, name: str(me.name, 40), color: me.color }],
	});
	return mid;
}

// the game with this code, if there is one: { id, action: join|rejoin|watch|null, why, ...summary }
export async function findMatchByCode(code) {
	const st = await initOnline();
	if (!st.db) return { error: 'offline' };
	const id = String(code || '').toLowerCase();
	if (!/^[a-z]{5}$/.test(id)) return { error: 'bad' };
	let snap;
	try { snap = await st.db.doc(`matches/${id}`).get(); } catch { return { error: 'unreachable' }; }
	const m = snap && snap.exists ? snap.data() : null;
	if (!m || typeof m !== 'object') return { error: 'none' };
	const r = { id, ...summarize(m) };
	r.mine = r.roster.some((p) => p.uid === st.uid);
	if (r.status === 'lobby') r.action = st.readOnly ? 'watch' : 'join';
	else if (r.status === 'playing' && Number(m.updated) > Date.now() - STALE_GAME_MS) r.action = r.mine ? 'rejoin' : 'watch';
	else { r.action = null; r.why = r.status === 'over' ? 'over' : 'ended'; }
	return r;
}

const hex = (c) => (parseColor(c) ? colorName(parseColor(c)) : '');
// the player in `players` whose ball looks too much like `color`, if any
export function lookalike(color, players) {
	const c = hex(color);
	return c ? players.find((p) => hex(p.color) && colorDistance(c, hex(p.color)) < TOO_CLOSE) || null : null;
}
// the palette color least like any of `taken`
export function distinctColor(taken) {
	const t = taken.map(hex).filter(Boolean);
	let best = PALETTE[0], bestD = -1;
	for (const c of PALETTE) {
		const d = t.length ? Math.min(...t.map((x) => colorDistance(c, x))) : Infinity;
		if (d > bestD) { best = c; bestD = d; }
	}
	return best;
}
// Everyone keeps their chosen ball color unless it looks like the ball of
// someone earlier in the list.
export function assignColors(players) {
	const used = [];
	return players.map((p) => {
		let color = hex(p.color);
		if (!color || lookalike(color, used.map((c) => ({ color: c })))) color = distinctColor(used);
		used.push(color);
		return { ...p, color };
	});
}

// ---------------------------------------------------------------- one match
export class NetMatch {
	constructor(app, mid, role, me) {
		this.app = app;
		this.mid = mid;
		this.role = role; // 'player' | 'watch'
		this.me = me || null; // { name, color } while in the lobby
		this.uid = myUid();
		this.seat = mySeatId();
		this.data = null;
		this.room = null;
		this.game = null;
		this.appliedSeq = 0;
		this.latestSeq = 0;
		this.appliedT = 0;
		this.lastShooterIsMe = false;
		this.lastPublished = '';
		this.publishTimer = null;
		this.publishing = false;
		this.publishAgain = false;
		this.player = null;          // FramePlayer for a remote shot
		this.remoteShotId = null;
		this.doneShots = new Set();
		this.pendingState = null;
		this.queuedShotMsgs = [];
		this.rebuilding = false;
		this.absentSince = new Map();
		this.lastAimJson = '';
		this.lastAimAt = 0;
		this.stream = null;
		this.overShown = false;
		this.listeners = [];
		this.joinedAt = Date.now();
		this.lastFrameMsgAt = 0;
		this.statusText = '';
		this.recording = null;
	}

	ref() { return db().doc(`matches/${this.mid}`); }

	async connect() {
		const room = await getRoom();
		if (room) {
			try {
				this.room = await room.join('kolf-' + this.mid);
			} catch { this.room = null; }
		}
		if (this.room) {
			this.listeners.push(this.room.on('shot', (m) => this.onShotMsg(m)));
			this.listeners.push(this.room.onPeers(() => { this.onPeersChanged(); }));
			await this.room.presence({ mid: this.mid, seat: this.seat, uid: this.uid, role: this.role, nm: str(this.me?.name, 40), col: this.me?.color || '', j: this.joinedAt, tab: TAB_ID }).catch(() => {});
		}
		await new Promise((resolve) => {
			let first = true;
			const t = setTimeout(() => { if (first) { first = false; resolve(); } }, 10000);
			this.listeners.push(this.ref().onSnapshot((snap) => {
				this.onDoc(snap.exists ? snap.data() : null);
				if (first) { first = false; clearTimeout(t); resolve(); }
			}, () => { if (first) { first = false; clearTimeout(t); resolve(); } }));
		});
		this.tickTimer = setInterval(() => { this.maybeTakeBackSeat(); this.updateControl(); this.watchdog(); }, 1000);
		rememberMatch(this.role === 'player' ? this.mid : null);
		return !!this.data;
	}

	// Leaving on purpose: if nobody else is still playing, the game is over for good.
	async leave({ explicit = false } = {}) {
		if (explicit && !this.left && this.data && this.data.status === 'playing' && !this.othersPlaying()) {
			await this.ref().update({ status: 'ended', updated: Date.now() }).catch(() => {});
		}
		this.left = true;
		clearInterval(this.tickTimer);
		clearTimeout(this.publishTimer);
		this.stopStream();
		for (const u of this.listeners) try { u(); } catch { /* ignore */ }
		this.listeners = [];
		if (this.player) { this.player.opts.onDone = null; this.player.stop(); this.player = null; }
		if (this.room) await this.room.leave().catch(() => {});
		this.room = null;
		rememberMatch(null);
	}

	// ---- people
	presentPeers() {
		if (!this.room) return [];
		return this.room.peers().filter((p) => p.presence && p.presence.mid === this.mid);
	}
	// anyone besides this page (and its own dead connections) still in as a player
	othersPlaying() {
		return this.presentPeers().some((p) => !p.sameTab && p.presence.tab !== TAB_ID && p.presence.role === 'player');
	}
	// a peer's seat, if its presence names one that belongs to its account
	peerSeat(p) {
		const s = p.presence && p.presence.seat;
		if (typeof s !== 'string' || !s) return null;
		if (p.by && !s.startsWith(p.by + '~')) return null;
		return s;
	}
	presentSeats() {
		const s = new Set(this.presentPeers().map((p) => this.peerSeat(p)).filter(Boolean));
		s.add(this.seat);
		return s;
	}
	roster() { return (this.data?.roster || []).map((r) => ({ ...r, seat: r.seat || r.uid })); }
	hostSeat() { return this.data ? (this.data.hostSeat || this.data.host) : null; }
	isHost() { return this.hostSeat() === this.seat; }
	isPrimaryTab() {
		// With one seat open in two places (two tabs of one browser), the most
		// recently opened plays. Phones drop connections when they sleep, and
		// can reload a sleeping tab, leaving a dead copy of us in the room for a
		// while: one from this page's earlier connection carries our tab id and is
		// still us; one from before a reload is older, so we win anyway.
		const others = this.presentPeers().filter((p) => !p.sameTab && this.peerSeat(p) === this.seat && p.presence.role === 'player' && p.presence.tab !== TAB_ID);
		if (!others.length) return true;
		return others.every((p) => this.joinedAt > (Number(p.presence.j) || 0) || (this.joinedAt === Number(p.presence.j) && TAB_ID > String(p.presence.tab || '')));
	}
	lobbyPlayers() {
		const seen = new Map();
		for (const p of this.presentPeers()) {
			if (p.presence.role !== 'player') continue;
			const seat = this.peerSeat(p);
			if (!seat || seen.has(seat)) continue;
			seen.set(seat, { seat, uid: p.by || str(p.presence.uid, 80), name: str(p.presence.nm, 40) || 'Player', color: str(p.presence.col, 20), j: Number(p.presence.j) || 0 });
		}
		const host = this.hostSeat();
		return [...seen.values()].sort((a, b) => (a.seat === host ? -1 : b.seat === host ? 1 : a.j - b.j));
	}
	onPeersChanged() {
		const present = this.presentSeats();
		const now = Date.now();
		for (const r of this.roster()) {
			if (present.has(r.seat)) this.absentSince.delete(r.seat);
			else if (!this.absentSince.has(r.seat)) this.absentSince.set(r.seat, now);
		}
		this.maybeTakeBackSeat();
		this.keepMyColorDistinct();
		if (this.onLobbyChange) this.onLobbyChange();
		this.updateControl();
	}
	// In the lobby, earlier arrivals keep their colors; if ours looks like one
	// of theirs, switch to one that doesn't (and say so).
	keepMyColorDistinct() {
		if (!this.me || !this.data || this.data.status !== 'lobby' || this.role !== 'player') return;
		const players = this.lobbyPlayers();
		const i = players.findIndex((p) => p.seat === this.seat);
		if (i <= 0) return;
		const mine = assignColors(players)[i].color;
		if (mine === hex(this.me.color)) return;
		const like = lookalike(this.me.color, players.slice(0, i));
		this.setMyColor(mine);
		if (like) toast(`Your ball looked like ${like.name}’s, so it’s a new color. Click it to pick another.`, 4500);
	}
	setMyColor(color) {
		if (!this.me) return;
		this.me = { ...this.me, color: hex(color) };
		if (this.room) this.room.presence({ col: this.me.color }).catch(() => {});
		if (this.onLobbyChange) this.onLobbyChange();
	}
	// Whose Kolf putts for roster seat `idx`.
	authorityFor(idx) {
		const roster = this.roster();
		const owner = roster[idx];
		if (!owner) return null;
		const present = this.presentSeats();
		if (present.has(owner.seat)) return owner.seat;
		const since = this.absentSince.get(owner.seat) ?? Date.now();
		if (Date.now() - since < SUBSTITUTE_MS) return null;
		for (const r of roster) if (present.has(r.seat)) return r.seat;
		return null;
	}
	mySeat() { return this.roster().findIndex((r) => r.seat === this.seat); }
	// Rejoining from a different device: take back this account's seat once it
	// has been empty for a few seconds.
	maybeTakeBackSeat() {
		if (this.wantsSeat !== true || !this.data || this.data.status !== 'playing' || this.mySeat() >= 0) return;
		const present = this.presentSeats();
		const now = Date.now();
		const r = this.roster().find((x) => x.uid === this.uid && !present.has(x.seat) && now - (this.absentSince.get(x.seat) ?? now) >= 3000);
		if (!r) return;
		this.seat = r.seat;
		this.role = 'player';
		if (this.room) this.room.presence({ seat: this.seat, role: 'player' }).catch(() => {});
		toast(`You’re back in as ${r.name}.`, 3000);
		this.updateControl();
	}

	// ---- lobby: host starts the game
	async start() {
		const players = this.lobbyPlayers().slice(0, MAX_PLAYERS);
		if (!players.find((p) => p.seat === this.seat)) players.unshift({ seat: this.seat, uid: this.uid, name: this.me?.name || 'Player', color: this.me?.color || PALETTE[0] });
		const roster = assignColors(players.slice(0, MAX_PLAYERS)).map((p) => ({ seat: p.seat, uid: p.uid, name: p.name, color: p.color }));
		const now = Date.now();
		const upd = { status: 'playing', roster, started: now, updated: now, state: null, lastShot: null };
		await this.ref().update(upd);
		// our own write may come back after we start building the game: use it now
		if (!this.data || this.data.status === 'lobby') this.onDoc({ ...(this.data || {}), ...upd });
	}

	// resolves once this Kolf has seen the game start (or leave)
	whenStarted(ms = 10000) {
		return new Promise((resolve) => {
			const t0 = Date.now();
			const check = () => {
				if (this.left || !this.data) return resolve(false);
				if (this.data.status === 'playing' || this.data.status === 'over') return resolve(true);
				if (Date.now() - t0 > ms) return resolve(false);
				setTimeout(check, 50);
			};
			check();
		});
	}
	async cancel() {
		if (this.data && this.isHost() && this.data.status === 'lobby') await this.ref().update({ status: 'cancelled', updated: Date.now() }).catch(() => {});
	}

	// ---- the match document
	onDoc(data) {
		if (this.left) return;
		if (!data || typeof data !== 'object') { this.data = null; if (this.onLobbyChange) this.onLobbyChange(); return; }
		this.data = data;
		if (data.status === 'ended' && this.game && !this.endedShown) {
			this.endedShown = true;
			this.app.onlineGameEnded(this);
		}
		if (this.role === 'player' && data.status !== 'lobby' && this.mySeat() < 0) {
			this.role = 'watch';
			// same account, different device: may take its seat back (see maybeTakeBackSeat)
			if (this.wantsSeat === undefined) this.wantsSeat = this.roster().some((r) => r.uid === this.uid);
		}
		this.onPeersChanged();
		const st = data.state;
		if (st && typeof st === 'object') {
			const seq = Number(st.seq) || 0;
			if (seq > this.latestSeq) this.latestSeq = seq;
			const newer = seq > this.appliedSeq || (seq === this.appliedSeq && st.by !== this.seat && st.t !== this.appliedT);
			if (newer && this.validState(st)) {
				this.pendingState = st;
				if (data.lastShot && Number(data.lastShot.seq) === seq) this.pendingShot = data.lastShot;
				this.maybeApplyState();
			}
		}
		if (this.onLobbyChange) this.onLobbyChange();
	}
	validState(st) {
		const n = (this.data?.roster || []).length;
		return Array.isArray(st.p) && st.p.length === n && Number(st.hole) >= 1 && st.p.every((p) => p && Array.isArray(p.sc) && isFinite(p.x) && isFinite(p.y));
	}

	async maybeApplyState() {
		const st = this.pendingState;
		if (!st || this.rebuilding || !this.game) return;
		if (this.player) {
			// still showing the shot; if its frames stopped coming, finish now
			if (Date.now() - this.lastFrameMsgAt > 2500) this.player.end();
			return;
		}
		if (this.recorderBusy()) return; // our own shot is still rolling
		this.pendingState = null;
		const shot = this.pendingShot; this.pendingShot = null;
		const g = this.game;
		this.lastShooterIsMe = st.by === this.seat;
		if (st.hole !== g.currentHole() || (!!st.over !== !!g.roundOver && !st.over)) {
			this.rebuilding = true;
			try { await this.app.rebuildOnlineGame(this, st); } finally { this.rebuilding = false; }
		}
		applyState(this.game, st);
		this.release();
		if (typeof st.note === 'string' && st.by !== this.seat) toast(str(st.note, 160), 4000);
		this.appliedSeq = Number(st.seq) || 0;
		this.appliedT = st.t;
		this.lastShooterIsMe = st.by === this.seat;
		this.lastPublished = JSON.stringify(exportState(this.game));
		if (shot) {
			const rec = decodeRecording(shot);
			if (rec && rec.hole === this.game.currentHole()) this.app.setLastRecording(rec, this.game);
		}
		if (st.over && !this.overShown) { this.overShown = true; this.app.onlineGameOver(this); }
		this.updateControl();
		// shot messages that arrived for the new hole while we rebuilt
		const q = this.queuedShotMsgs; this.queuedShotMsgs = [];
		for (const m of q) this.onShotMsg(m);
		if (this.pendingState) this.maybeApplyState();
	}
	recorderBusy() { return this.app.recorder && this.app.recorder.active; }
	// Belt and braces: if play ever stalls so that nobody can shoot, mend it.
	//  - the turn sits with a ball that's out of the hole while others play on:
	//    the Kolf that would putt next moves the turn along and shares it
	//  - it's our turn but this Kolf's game clock is stopped: start it
	watchdog() {
		const g = this.game;
		if (!g || this.left || g.roundOver || this.role !== 'player' || !this.data || this.data.status !== 'playing') { this.stallSince = 0; return; }
		const idle = this.settled() && !this.busy() && !this.publishing && !this.unpublished && !this.app.replayer;
		const strandedTurn = idle && g.curBall().curState() === BallState.Holed && !g.allPlayersDone();
		const stoppedClock = this.isActing && g.isPaused() && !this.holdPaused && !this.player && !this.rebuilding && !this.app.replayer;
		if (!strandedTurn && !stoppedClock) { this.stallSince = 0; return; }
		const now = Date.now();
		if (!this.stallSince) { this.stallSince = now; return; }
		if (now - this.stallSince < 3000) return;
		this.stallSince = 0;
		if (stoppedClock) {
			console.warn('Kolf online: it was our turn with the game paused; resuming');
			g.unPause();
			return;
		}
		let next = g.farthestPlayer();
		if (next < 0) next = g.players.findIndex((p) => p.ball().curState() !== BallState.Holed);
		if (next < 0 || this.authorityFor(next) !== this.seat) return;
		console.warn('Kolf online: the turn was stuck on a ball out of the hole; passing it to', g.players[next].name());
		g.curPlayerIdx = next;
		const b = g.curBall();
		b.setVisible(true);
		g.putter.setAngleFor(b);
		g.putter.setOrigin(b.x(), b.y());
		g.emit('newPlayersTurn', g.curPlayer());
		this.lastShooterIsMe = true;
		this.schedulePublish();
		this.updateControl();
	}
	// still catching up on a shot: positions on screen aren't final yet
	busy() { return !!(this.player || this.holdPaused || this.pendingState || this.rebuilding || this.appliedSeq < this.latestSeq); }
	release() {
		if (!this.holdPaused) return;
		this.holdPaused = false;
		const g = this.game;
		if (g && g.isPaused() && !g.roundOver) g.unPause();
	}

	// ---- the game
	attach(game) {
		this.game = game;
		const later = () => this.schedulePublish();
		for (const ev of ['inPlayEnd', 'newPlayersTurn', 'currentHole', 'holesDone', 'scoreChanged']) game.on(ev, later);
		this.updateControl();
	}

	// our shot began: start streaming it
	onShotStart(rec) {
		if (!this.room || this.role !== 'player') return;
		this.lastShooterIsMe = true;
		this.stream = { id: `${this.appliedSeq}.${this.seat}.${Date.now().toString(36)}`, rec, sent: 0, part: 0, hole: rec.hole, start: startChanges(this.game, rec) };
		this.flushStream(false);
		this.streamTimer = setInterval(() => this.flushStream(false), STREAM_MS);
	}
	onShotFinished(rec) {
		if (this.stream && this.stream.rec === rec) {
			this.flushStream(true);
			this.stopStream();
		}
		this.myLastShot = rec;
		this.schedulePublish();
	}
	stopStream() { clearInterval(this.streamTimer); this.streamTimer = null; this.stream = null; }
	flushStream(end) {
		const s = this.stream;
		if (!s || !this.room) return;
		const frames = s.rec.frames;
		const send = (msg) => this.room.emit('shot', msg).catch(() => {});
		const base = { m: this.mid, id: s.id, h: s.hole };
		if (s.part === 0) {
			const start = { c: s.start.c.map((n, i) => (i % 3 === 0 ? n : Math.round(n * 8))), v: s.start.v };
			let msg = { ...base, p: 0, s: start, i: 0, f: [] };
			if (JSON.stringify(msg).length > MSG_BUDGET) msg = { ...base, p: 0, i: 0, f: [] }; // too much to say; frames will catch up
			send(msg);
			s.part = 1;
		}
		while (s.sent < frames.length) {
			const chunk = [];
			let size = 120;
			let i = s.sent;
			while (i < frames.length) {
				const enc = encodeFrame(frames[i]);
				const len = JSON.stringify(enc).length + 1;
				if (chunk.length && size + len > MSG_BUDGET) break;
				if (!chunk.length && len > MSG_BUDGET) { chunk.push([]); i++; break; } // a monster frame: skip it
				chunk.push(enc);
				size += len;
				i++;
			}
			send({ ...base, p: s.part++, i: s.sent, f: chunk });
			s.sent = i;
		}
		if (end) send({ ...base, p: s.part++, i: s.sent, f: [], e: 1, n: frames.length });
	}

	// a shot frame message from someone else
	onShotMsg(m) {
		if (this.left || !m || m.sameTab) return;
		const d = m.data;
		if (!d || d.m !== this.mid || typeof d.id !== 'string' || !this.game) return;
		if (this.doneShots.has(d.id)) return;
		if (this.rebuilding || d.h !== this.game.currentHole()) {
			// frames for a hole we haven't loaded yet: wait for the state that takes us there
			if (this.queuedShotMsgs.length < 400) this.queuedShotMsgs.push(m);
			if (!this.rebuilding && this.pendingState && this.pendingState.hole === d.h) this.maybeApplyState();
			return;
		}
		if (this.recorderBusy()) return;
		this.lastFrameMsgAt = Date.now();
		if (!this.player || this.remoteShotId !== d.id) {
			if (this.player) { this.player.opts.onDone = null; this.player.stop(); }
			this.app.stopReplay();
			this.app.onRemoteShotStart();
			this.remoteShotId = d.id;
			const start = d.s && Array.isArray(d.s.c) ? { c: d.s.c.map((n, i) => (i % 3 === 0 ? n | 0 : Number(n) / 8)), v: Array.isArray(d.s.v) ? d.s.v : [] } : null;
			// the ball being shot may drop into the cup: on top, as it will be on the shooter's Kolf
			raiseAboveHoled(this.game.curBall());
			this.player = new FramePlayer(this.game, {
				start, delay: 300, keepPaused: true,
				onDone: (pl) => {
					// stay frozen until the authoritative state lands, so this Kolf
					// never simulates anything on its own in between
					if (!pl.wasPaused) { this.holdPaused = true; this.holdSince = Date.now(); }
					this.doneShots.add(d.id);
					this.player = null;
					this.remoteShotId = null;
					this.app.onRemoteShotDone();
					this.maybeApplyState();
					this.updateControl();
				},
			});
			this.updateControl();
		}
		if (Array.isArray(d.f)) d.f.forEach((f, k) => this.player.add((d.i | 0) + k, decodeFrame(f)));
		if (d.e) this.player.end((d.n | 0) - 1);
	}

	// ---- publishing the settled state (only the Kolf whose shot it was)
	schedulePublish() {
		if (!this.lastShooterIsMe || this.role !== 'player') return;
		this.unpublished = true;
		clearTimeout(this.publishTimer);
		this.publishTimer = setTimeout(() => this.tryPublish(), 120);
	}
	settled() {
		const g = this.game;
		return g && !g.inPlay && !g.hazardDialogOpen && (!g.isPaused() || g.roundOver) && !this.recorderBusy() && !this.player && !this.rebuilding && (g.roundOver || allStill(g));
	}
	async tryPublish() {
		if (this.left || !this.game) return;
		if (!this.lastShooterIsMe) { this.unpublished = false; return; }
		if (!this.settled()) { this.publishTimer = setTimeout(() => this.tryPublish(), 150); return; }
		const st = exportState(this.game);
		const json = JSON.stringify(st);
		if (json === this.lastPublished) { this.unpublished = false; this.updateControl(); return; }
		if (this.publishing) { this.publishAgain = true; return; }
		this.unpublished = false;
		this.publishing = true;
		this.lastPublished = json;
		const seq = Math.max(this.appliedSeq, this.latestSeq) + 1;
		st.seq = seq; st.by = this.seat; st.t = Date.now();
		if (this.pendingNote) { st.note = this.pendingNote; this.pendingNote = null; }
		this.appliedSeq = seq; this.appliedT = st.t; this.latestSeq = seq;
		const upd = { state: st, updated: st.t, status: st.over ? 'over' : 'playing' };
		if (this.myLastShot) {
			const enc = encodeRecording(this.myLastShot);
			enc.seq = seq;
			if (JSON.stringify(enc).length < 150000) upd.lastShot = enc;
			this.myLastShot = null;
		}
		this.updateControl();
		try {
			await this.ref().update(upd);
		} catch (e) {
			toast('Your shot couldn’t be sent to the other players. Retrying…');
			this.lastPublished = '';
			this.appliedSeq = seq - 1;
			setTimeout(() => this.schedulePublish(), 1500);
		} finally {
			this.publishing = false;
			if (this.publishAgain) { this.publishAgain = false; this.schedulePublish(); }
			this.updateControl();
		}
	}

	// ---- whose turn, and who may putt
	acting() {
		const g = this.game;
		if (!g || this.role !== 'player' || g.roundOver || this.player || this.rebuilding || this.pendingState) return false;
		if (this.publishing || this.unpublished) return false;
		if (this.appliedSeq < this.latestSeq) return false;
		if (g.curBall().curState() === BallState.Holed) return false; // the hole is wrapping up
		return this.authorityFor(g.curPlayerIdx) === this.seat && this.isPrimaryTab();
	}
	updateControl() {
		const g = this.game;
		if (!g || this.left) return;
		const acting = this.acting() || (g.inPlay && this.recorderBusy());
		g.ignoreEvents(!acting);
		// it just became our turn (not merely our shot rolling to a stop)
		if (acting && !this.isActing && !g.inPlay && this.app.onMyTurn) this.app.onMyTurn(this);
		this.isActing = acting;
		const roster = this.roster();
		const cur = roster[g.curPlayerIdx];
		let text = '';
		if (g.roundOver) text = 'Game over';
		else if (cur) {
			const who = this.authorityFor(g.curPlayerIdx);
			const mine = cur.seat === this.seat;
			if (this.player) text = `${mine ? 'Your' : `${cur.name}'s`} shot`;
			else if (acting) text = mine ? 'Your turn' : `Your turn — putting for ${cur.name}, who's away`;
			else if (who === null) text = `${cur.name}'s turn — waiting for them to come back…`;
			else if (who !== cur.seat) text = `${cur.name}'s turn — ${roster.find((r) => r.seat === who)?.name || 'someone'} is putting for them`;
			else if (mine && !this.isPrimaryTab()) text = 'Your turn — you’re playing in a newer tab or window';
			else if (mine) text = 'Your turn';
			else text = `${cur.name}'s turn`;
		}
		if (this.role === 'watch') text = 'Watching — ' + text;
		if (text !== this.statusText) {
			this.statusText = text;
			this.app.setNetStatus(text);
		}
	}

	// every animation frame
	frame(dt) {
		if (this.player) this.player.tick(dt);
		if (this.holdPaused && !this.player && Date.now() - this.holdSince > 4000) this.release();
		if (this.pendingState && !this.player) this.maybeApplyState();
		const g = this.game;
		if (!g || !this.room || this.left || g.roundOver) return;
		g.putter.setShooter(this.isActing ? null : g.curBall().color());
		if (this.isActing && !g.inPlay) {
			const now = performance.now();
			if (now - this.lastAimAt < 45) return;
			const sc = g.strokeCircle;
			const aim = { p: g.curPlayer().id(), h: g.currentHole(), a: Math.round(g.putter.curAngle() * 10000) / 10000, l: g.putter.curLen(), v: g.putter.isVisible() ? 1 : 0,
				c: sc.isVisible() ? [Math.round(sc.value()), Math.round(sc.x()), Math.round(sc.y())] : 0 };
			const json = JSON.stringify(aim);
			if (json !== this.lastAimJson) {
				this.lastAimJson = json;
				this.lastAimAt = now;
				this.room.presence({ aim }).catch(() => {});
			}
		} else if (!this.isActing && !this.player && !g.inPlay) {
			const who = this.authorityFor(g.curPlayerIdx);
			if (!who || who === this.seat) return;
			const peer = this.presentPeers().find((p) => this.peerSeat(p) === who && p.presence.aim);
			const aim = peer && peer.presence.aim;
			if (!aim || aim.p !== g.curPlayer().id() || aim.h !== g.currentHole()) return;
			const b = g.curBall();
			const pt = g.putter;
			if (!aim.v) { if (pt.isVisible()) g.hidePutter(); }
			else {
				if (!pt.isVisible() || Math.trunc(pt.x()) !== Math.trunc(b.x()) || Math.trunc(pt.y()) !== Math.trunc(b.y())) pt.setOrigin(b.x(), b.y());
				if (pt.curAngle() !== aim.a || pt.curLen() !== aim.l) { pt.angle = Number(aim.a) || 0; pt.len = Math.max(0, Math.min(200, Number(aim.l) || 9)); pt.finishMe(); }
			}
			const sc = g.strokeCircle;
			if (Array.isArray(aim.c)) {
				sc.setVisible(true);
				sc.setValue(Number(aim.c[0]) || 0);
				if (sc.x() !== aim.c[1] || sc.y() !== aim.c[2]) sc.move(Number(aim.c[1]) || 0, Number(aim.c[2]) || 0);
			} else if (sc.isVisible()) sc.setVisible(false);
		}
	}
}

// ---------------------------------------------------------------- dialogs
// The list of online games, for the New Game dialog's online side. Picks the
// game you most likely want (one waiting for players, or yours in progress).
export const STALE_GAME_MS = 30 * 60 * 1000; // a game nobody has touched this long was abandoned
export function gameList({ onChange = () => {}, onAction = () => {} } = {}) {
	const el = h('div', { class: 'netlist', role: 'list', 'aria-label': 'Online games' });
	const s = { status: 'loading', rows: [], visible: [], readOnly: false, uid: null };
	let unsub = () => {};
	let dead = false;
	const choiceFor = (r) => {
		if (!r || r.status === 'over') return null;
		if (r.status === 'lobby') return s.readOnly ? 'watch' : 'join';
		return r.mine ? 'rejoin' : 'watch';
	};
	const render = () => {
		el.replaceChildren();
		const msg = (text) => el.append(h('div', { class: 'netmsg', text }));
		if (s.status === 'loading') return msg('Looking for games…');
		if (s.status === 'error') return msg('Online games can’t be reached right now.');
		if (s.status === 'offline') return msg(window.KOLF_SITE ? 'Kolf can’t reach its server right now, so online play isn’t available. Check your connection and try again.' : 'Online play works when Kolf is opened from its claude.ai link.');
		if (!s.visible.length) return msg('No open games right now.');
		for (const r of s.visible) {
			const what = r.status === 'lobby' ? 'waiting for players' : r.status === 'playing' ? `hole ${r.hole} of ${r.course.holes}` : 'finished';
			const people = r.status === 'lobby' ? `${r.hostName || 'Someone'}’s game` : r.roster.map((p) => p.name).join(', ');
			const action = choiceFor(r);
			const btn = action ? h('button', { class: 'kbtn', text: { join: 'Join', rejoin: 'Rejoin', watch: 'Watch' }[action] }) : null;
			if (btn) btn.addEventListener('click', () => onAction({ action, id: r.id, row: r }));
			el.append(h('div', { class: 'netrow' + (r.status === 'over' ? ' done' : ''), role: 'listitem', 'data-id': r.id },
				h('span', { class: 'swatches' }, ...r.roster.map((p) => h('span', { class: 'ballswatch', style: { background: colorCss(parseColor(p.color) || Qt.white) } }))),
				h('div', { class: 'nr-main' }, h('b', { text: r.course.name || 'Course' }), h('div', { class: 'nr-sub', text: `${people} · ${what}` })),
				btn));
		}
	};
	render();
	initOnline().then(() => {
		if (dead) return;
		const st = onlineState();
		s.uid = st.uid;
		s.readOnly = !!st.readOnly;
		if (!st.db) { s.status = 'offline'; render(); onChange(); return; }
		unsub = subscribeMatches((rows) => {
			const fresh = Date.now() - STALE_GAME_MS;
			s.rows = rows;
			for (const r of rows) r.mine = r.roster.some((p) => p.uid === s.uid);
			s.visible = rows.filter((r) => r.status === 'lobby' || (r.status === 'playing' && r.updated > fresh) || (r.status === 'over' && r.mine));
			// open games first, then yours, then others' to watch
			const rank = (r) => (r.status === 'lobby' ? 0 : r.mine ? 1 : 2);
			s.visible.sort((x, y) => rank(x) - rank(y) || y.updated - x.updated);
			s.status = 'ok';
			render();
			onChange();
		}, () => { s.status = 'error'; render(); onChange(); });
	});
	return {
		el, state: s,
		available: () => s.status === 'ok' || s.status === 'loading',
		openCount: () => s.visible.filter((r) => r.status === 'lobby').length,
		destroy: () => { dead = true; unsub(); },
	};
}

// The invite panel: the game's code, big, and its link to copy or share.
export function invitePanel(mid) {
	const code = codeOf(mid);
	if (!code) return null;
	const link = inviteLink(code);
	const note = h('span', { class: 'invite-note' });
	const flash = (t) => { note.textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { note.textContent = ''; }, 2500); };
	const copy = async (text, what) => {
		try { await navigator.clipboard.writeText(text); flash(`${what} copied`); } catch { flash('Select it and copy'); }
	};
	const buttons = [];
	if (link) {
		const b = h('button', { class: 'kbtn', text: 'Copy Link' });
		b.addEventListener('click', () => copy(link, 'Link'));
		buttons.push(b);
		if (navigator.share && matchMedia('(pointer: coarse)').matches) {
			const sb = h('button', { class: 'kbtn', text: 'Share…' });
			sb.addEventListener('click', () => navigator.share({ title: 'Kolf', text: `Play Kolf with me! Code ${code}`, url: link }).catch(() => {}));
			buttons.push(sb);
		}
	} else {
		const b = h('button', { class: 'kbtn', text: 'Copy Code' });
		b.addEventListener('click', () => copy(code, 'Code'));
		buttons.push(b);
	}
	return h('div', { class: 'invite' },
		h('div', { class: 'invite-head', text: 'Invite friends' }),
		h('div', { class: 'invite-code', 'aria-label': `Invite code ${code.split('').join(' ')}` }, ...[...code].map((c) => h('span', { text: c }))),
		link ? h('input', { class: 'kedit invite-link', readonly: true, value: link, 'aria-label': 'Invite link', onfocus: (e) => e.target.select() }) : null,
		h('div', { class: 'invite-btns' }, ...buttons, note),
		h('div', { class: 'invite-how', text: link ? 'Send them the link, or have them enter the code under Game → Play Online.' : 'Friends open this Kolf, choose Game → Play Online, and enter the code.' }));
}

// Waiting room: resolves 'start' once the game begins, or null if left.
export function waitingRoom(net, courseInfo) {
	const isHost = () => net.isHost();
	const list = h('div', { class: 'klist netplayers', 'aria-label': 'Players' });
	const status = h('p', { class: 'note' });
	const colorNote = h('p', { class: 'note warn' });
	let startBtn = null;
	const render = () => {
		const players = assignColors(net.lobbyPlayers());
		list.replaceChildren(...players.map((p, i) => {
			const you = p.seat === net.seat;
			const swatch = h('span', { class: 'ballswatch' + (you ? ' mine' : ''), style: { background: colorCss(parseColor(p.color) || Qt.white) }, title: you ? 'Change your ball color' : '' });
			if (you) {
				// your own ball: click to pick another color (one nobody else's looks like)
				const picker = h('input', { type: 'color', 'aria-label': 'Your ball color', value: p.color });
				picker.addEventListener('change', () => {
					const like = lookalike(picker.value, players.filter((x) => x.seat !== net.seat));
					if (like) { colorNote.textContent = `That looks too much like ${like.name}’s ball. Try another color.`; picker.value = p.color; return; }
					colorNote.textContent = '';
					net.setMyColor(picker.value);
				});
				swatch.append(picker);
			}
			return h('div', { class: 'li' }, swatch,
				h('span', { text: p.name + (you ? ' (you)' : '') + (p.seat === net.hostSeat() ? ' — host' : '') }),
				i >= MAX_PLAYERS ? h('span', { class: 'sub', text: ' (watching: game is full)' }) : null);
		}));
		if (!players.length) list.append(h('div', { class: 'li muted', text: 'Connecting…' }));
		if (startBtn) startBtn.disabled = !isHost() || !players.length;
		status.textContent = !net.data ? 'This game is no longer available.'
			: net.data.status === 'cancelled' ? 'The host cancelled this game.'
			: isHost() ? 'When everyone is here, press Start Game.'
			: 'Waiting for the host to start the game…';
		if (net.data && (net.data.status === 'playing' || net.data.status === 'over')) finishWith('start');
		if (net.data && net.data.status === 'cancelled' && !isHost()) setTimeout(() => finishWith(null), 1500);
	};
	let finishWith = () => {};
	const body = h('div', { class: 'netwait' },
		h('div', { class: 'netwait-course' }, h('b', { text: courseInfo.name || 'Course' }),
			h('span', { class: 'sub', text: ` · ${courseInfo.holes} holes${courseInfo.author ? ' · by ' + courseInfo.author : ''}` })),
		invitePanel(net.mid),
		h('h4', { text: 'Players' }), list, colorNote, status);
	const p = dialog({
		title: 'Online Game', body, className: 'netwaitdlg', wide: '440px',
		buttons: [
			{ text: '&Start Game', icon: 'forward', default: true, value: 'startclick', el: (b) => { startBtn = b; b.hidden = !isHost(); } },
			{ text: isHost() ? '&Cancel Game' : '&Leave', icon: 'cancel', cancel: true, value: null },
		],
	});
	setTimeout(() => {
		const box = document.querySelector('.kdialog.netwaitdlg');
		finishWith = (v) => { if (box && box._finish) box._finish(v); };
		net.onLobbyChange = render;
		render();
	}, 0);
	return p.then(async (v) => {
		net.onLobbyChange = null;
		if (v === 'startclick') {
			try { await net.start(); } catch { await errorBox('The game couldn’t be started. Please try again.'); return null; }
			return 'start';
		}
		if (v === null && isHost()) await net.cancel();
		return v;
	});
}
