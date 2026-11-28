// Shot recording and game-state snapshots (browser addition).
//
// Replay Shot (the "&Replay Shot" action that sat commented out in kolf.cpp
// since 2002) and online play both need to capture what happened during a
// shot and put it back on a canvas later. They share this module:
//
//   tagItems()      gives everything that can move during a shot a stable index:
//                   the players' balls first, then every canvas item created
//                   while the current hole loaded, in creation order. Any Kolf
//                   that loads the same hole of the same course with the same
//                   players agrees on these indices.
//   ShotRecorder    records each moved/shown/hidden item every 22 ms (every
//                   canvas advance) and the sounds played, from the putt until
//                   every ball has stopped.
//   applyChanges()  sets positions directly, without any of the items' own
//                   moveBy() logic, so playing a recording never runs physics.
//   exportState()/applyState()   the authoritative between-shots state
//                   (scores, whose turn, every ball) for online play.

import { Ball, BallState } from './ball.js';
import { Vector } from '../engine/vector.js';

export const FRAME_MS = 22;

export function tagItems(game) {
	const balls = game.players.map((p) => p.ball());
	const start = game.holeSeqStart ?? 0;
	const hole = game.course.allItems().filter((i) => i.seq > start && !balls.includes(i)).sort((a, b) => a.seq - b.seq);
	game.netItems = balls.concat(hole);
	game.netHome = game.netItems.map((i) => [i._x, i._y, i._vis]);
}

function setPos(item, x, y) {
	if (item._x === x && item._y === y) return;
	item._x = x;
	item._y = y;
	item.changed();
}
function setVis(item, v) {
	if (item._vis === v) return;
	if (item instanceof Ball) item.setVisible(v); // keeps its name label in step
	else item._vis = v;
	if (item.canvas) item.canvas.dirty = true;
}
function placeLabels(game) {
	for (const p of game.players) {
		const b = p.ball();
		if (b.label) setPos(b.label, b._x + b.width(), b._y + b.height());
	}
}

// changes: flat [k, x, y, ...]; vis: flat [k, 0|1, ...]
export function applyChanges(game, changes, vis) {
	const items = game.netItems || [];
	if (changes) for (let i = 0; i + 2 < changes.length; i += 3) {
		const it = items[changes[i]];
		if (it) setPos(it, changes[i + 1], changes[i + 2]);
	}
	if (vis) for (let i = 0; i + 1 < vis.length; i += 2) {
		const it = items[vis[i]];
		if (it) setVis(it, !!vis[i + 1]);
	}
	placeLabels(game);
}

// Every tagged item's [x, y, visible].
export function captureAll(game) {
	return (game.netItems || []).map((i) => [i._x, i._y, i._vis]);
}
export function applyAll(game, all) {
	const items = game.netItems || [];
	for (let k = 0; k < all.length && k < items.length; k++) {
		setPos(items[k], all[k][0], all[k][1]);
		setVis(items[k], !!all[k][2]);
	}
	placeLabels(game);
}

// Nothing is moving: no ball rolling (a ball the next player tees up on a
// slope rolls off by itself, even between turns), none in a black hole.
export function allStill(game) {
	for (const it of game.netItems || []) {
		if (!(it instanceof Ball)) continue;
		if (it.forceStillGoing()) return false;
		if (it._vis && it.curState() === BallState.Rolling && it.curVector().magnitude() > 0) return false;
	}
	return true;
}

export class ShotRecorder {
	constructor(game) {
		this.game = game;
		this.rec = null;
		this.pendingSounds = [];
		this.onFrame = null;
	}
	get active() { return !!this.rec; }
	start() {
		const g = this.game;
		if (!g.netItems) tagItems(g);
		this.last = captureAll(g);
		this.pendingSounds = [];
		this.rec = {
			hole: g.curHole, holeLoad: g.holeLoadCount, player: g.curPlayer().id(), name: g.curPlayer().name(),
			key: this.last.map((a) => a.slice()), frames: [], done: false,
		};
	}
	sound(file, vol, opts) {
		if (!this.rec) return;
		const o = {};
		if (typeof opts.speed === 'number') o.speed = opts.speed;
		if (typeof opts.x === 'number') o.x = opts.x;
		this.pendingSounds.push([file, vol, o]);
	}
	frame() {
		if (!this.rec) return;
		// (a hole whose pool balls are still rolling when you hole out keeps the
		// shot recording past the change of hole; the new hole's items aren't this
		// recording's)
		const g = this.game;
		if (g.curHole !== this.rec.hole || g.holeLoadCount !== this.rec.holeLoad) return;
		const items = g.netItems;
		const c = [], v = [];
		for (let k = 0; k < items.length; k++) {
			const it = items[k], l = this.last[k];
			if (it._x !== l[0] || it._y !== l[1]) { c.push(k, it._x, it._y); l[0] = it._x; l[1] = it._y; }
			if (it._vis !== l[2]) { v.push(k, it._vis ? 1 : 0); l[2] = it._vis; }
		}
		const f = {};
		if (c.length) f.c = c;
		if (v.length) f.v = v;
		if (this.pendingSounds.length) { f.s = this.pendingSounds; this.pendingSounds = []; }
		this.rec.frames.push(f);
		if (this.onFrame) this.onFrame(this.rec);
	}
	// The shot is over once every ball is still (keep recording any drift after
	// inPlayEnd), or the hole changes. The last frame also catches sounds played
	// in the same breath (the hole-in-one fanfare comes just after inPlayEnd).
	finish(cb) {
		if (!this.rec || this.finishing) return;
		this.finishing = true;
		const rec = this.rec;
		const began = Date.now();
		const check = () => {
			if (this.rec !== rec) { this.finishing = false; return; }
			const g = this.game;
			const moved = g.curHole !== rec.hole || g.holeLoadCount !== rec.holeLoad || g.roundOver || g.dead;
			if (!moved && !(allStill(g) && !g.inPlay) && Date.now() - began < 30000) { setTimeout(check, 25); return; }
			this.finishing = false;
			if (!moved) this.frame();
			else if (this.pendingSounds.length) { rec.frames.push({ s: this.pendingSounds }); this.pendingSounds = []; }
			rec.done = true;
			this.rec = null;
			cb(rec);
		};
		setTimeout(check, 0);
	}
	cancel() { this.rec = null; }
}

// ---- compact encoding for the network and the database ----
// positions to 1/8 px; sounds as [file, vol*1000, speed*1000|-1, x]
const q = (n) => Math.round(n * 8);
export function encodeFrame(f) {
	const out = [];
	out[0] = f.c ? f.c.map((n, i) => (i % 3 === 0 ? n : q(n))) : 0;
	out[1] = f.v || 0;
	out[2] = f.s ? f.s.map(([file, vol, o]) => [file, Math.round(vol * 1000), typeof o.speed === 'number' ? Math.round(o.speed * 1000) : -1, typeof o.x === 'number' ? Math.round(o.x) : -1]) : 0;
	while (out.length && !out[out.length - 1]) out.pop();
	return out;
}
export function decodeFrame(a) {
	const f = {};
	if (!Array.isArray(a)) return f;
	if (Array.isArray(a[0])) f.c = a[0].map((n, i) => (i % 3 === 0 ? n | 0 : Number(n) / 8));
	if (Array.isArray(a[1])) f.v = a[1].map((n) => n | 0);
	if (Array.isArray(a[2])) f.s = a[2].filter((s) => Array.isArray(s) && typeof s[0] === 'string').map(([file, vol, sp, x]) => {
		const o = {};
		if (sp >= 0) o.speed = sp / 1000;
		if (x >= 0) o.x = x;
		return [file.slice(0, 32), Math.max(0, Math.min(1, vol / 1000)), o];
	});
	return f;
}
export function encodeRecording(r) {
	return {
		hole: r.hole, player: r.player, name: String(r.name).slice(0, 40),
		key: r.key.map(([x, y, v]) => [q(x), q(y), v ? 1 : 0]),
		frames: r.frames.map(encodeFrame),
	};
}
export function decodeRecording(e) {
	if (!e || !Array.isArray(e.key) || !Array.isArray(e.frames)) return null;
	return {
		hole: e.hole | 0, player: e.player | 0, name: String(e.name || ''),
		key: e.key.map((a) => [Number(a[0]) / 8, Number(a[1]) / 8, !!a[2]]),
		frames: e.frames.map(decodeFrame), done: true,
	};
}

// What a watcher's canvas needs before the first frame of a streamed shot:
// whatever is not where the hole put it (balls, windmill blades, floaters).
export function startChanges(game, rec) {
	const home = game.netHome || [];
	const c = [], v = [];
	rec.key.forEach(([x, y, vis], k) => {
		const h = home[k];
		if (k < game.players.length || !h || h[0] !== x || h[1] !== y) c.push(k, x, y);
		if (k < game.players.length || !h || h[2] !== vis) v.push(k, vis ? 1 : 0);
	});
	return { c, v };
}

// ---- between-shots state ----
export function exportState(game) {
	const items = game.netItems || [];
	const nPlayers = game.players.length;
	const it = [];
	for (let k = nPlayers; k < items.length; k++) {
		const i = items[k];
		if (i instanceof Ball) it.push([k, i._x, i._y, i._vis ? 1 : 0, i.curState()]);
	}
	return {
		hole: game.curHole,
		cur: game.curPlayerIdx,
		over: !!game.roundOver,
		p: game.players.map((p) => {
			const b = p.ball();
			const ov = b.placeOnGroundVector();
			return {
				sc: p.scores(), x: b._x, y: b._y, st: b.curState(), v: b._vis ? 1 : 0, z: b.z(),
				boh: b.beginningOfHole() ? 1 : 0, pog: b.placeOnGround() ? 1 : 0, ov: [ov.magnitude(), ov.direction()], add: b.addStroke(),
			};
		}),
		it,
	};
}

// Adopt `s` on a game that is on the same hole. Never runs physics.
export function applyState(game, s) {
	const items = game.netItems || [];
	game.players.forEach((p, i) => {
		const d = s.p[i];
		if (!d) return;
		p.setScores(d.sc);
		const b = p.ball();
		b.setVelocity(0, 0);
		b.setState(d.st);
		if (Number.isFinite(d.z)) b.setZ(d.z); // which ball lies on top in the cup
		b.setBeginningOfHole(!!d.boh);
		setPos(b, d.x, d.y);
		setVis(b, !!d.v);
		b.m_placeOnGround = !!d.pog;
		if (Array.isArray(d.ov)) b.oldVector = new Vector(d.ov[0], d.ov[1]);
		b.setAddStroke(d.add | 0);
		b.setCollisionLock(false);
	});
	for (const [k, x, y, v, st] of s.it || []) {
		const i = items[k];
		if (!(i instanceof Ball)) continue;
		i.setVelocity(0, 0);
		i.setState(st);
		setPos(i, x, y);
		setVis(i, !!v);
	}
	placeLabels(game);
	game.inPlay = false;
	game.dontAddStroke = false;
	game.ballStateList.canUndo = false;
	game.curPlayerIdx = Math.max(0, Math.min(game.players.length - 1, s.cur | 0));
	for (const p of game.players) for (let h = 1; h <= game.curHole; h++) game.emit('scoreChanged', p.id(), h, p.score(h));
	game.emit('newPlayersTurn', game.curPlayer());
	if (s.over) {
		game.roundOver = true;
		if (!game.isPaused()) game.pause();
		game.hidePutter();
	} else {
		const b = game.curBall();
		if (b.curState() !== BallState.Holed) setVis(b, true);
		game.putter.setAngleFor(b);
		game.putter.setOrigin(b.x(), b.y());
	}
}
