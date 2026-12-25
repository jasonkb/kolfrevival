// Port of KolfGame (game.cpp, KDE 3.5). This is the hole/round controller:
// turns, putting, shot resolution, undo, hazards, the course file loader and
// saver, and edit mode.

import { QCanvas, sortItems, pen, lastSeq } from '../engine/qcanvas.js';
import { Qt, parseColor } from '../engine/qcolor.js';
import { Vector } from '../engine/vector.js';
import { ti } from '../engine/geometry.js';
import { KConfig } from '../engine/kconfig.js';
import { VirtualClock } from '../engine/timers.js';
import { Rtti } from './canvasitem.js';
import { Ball, BallState, centreOver } from './ball.js';
import { Wall, WallPoint, WindmillGuard, Putter, StrokeCircle, HoleInfo, Puddle, Sand, Cup, Windmill, BlackHole, Bridge, Sign, Bumper } from './items.js';
import { PlainRect, PlainText } from './plain.js';
import { Slope } from './slope.js';
import { Floater } from './floater.js';
import { PoolBall } from './poolball.js';
import { getPixmap } from './pixmaps.js';
import { font } from './fonts.js';

export class Player {
	constructor() {
		this.m_ball = new Ball(null);
		this.m_scores = [];
		this.m_name = '';
		this.m_id = 0;
	}
	ball() { return this.m_ball; }
	stateInfo(hole) {
		return {
			spot: { x: ti(this.m_ball.x()), y: ti(this.m_ball.y()) },
			state: this.m_ball.curState(),
			score: this.score(hole),
			beginningOfHole: this.m_ball.beginningOfHole(),
			id: this.m_id,
		};
	}
	scores() { return this.m_scores.slice(); }
	setScores(s) { this.m_scores = s.slice(); }
	score(hole) { return this.m_scores[hole - 1] ?? 0; }
	lastScore() { return this.m_scores.length ? this.m_scores[this.m_scores.length - 1] : 0; }
	addStrokeToHole(hole) { this.m_scores[hole - 1] = (this.m_scores[hole - 1] ?? 0) + 1; }
	setScoreForHole(score, hole) { this.m_scores[hole - 1] = score; }
	subtractStrokeFromHole(hole) { this.m_scores[hole - 1]--; }
	resetScore(hole) { this.m_scores[hole - 1] = 0; }
	addHole() { this.m_scores.push(0); }
	numHoles() { return this.m_scores.length; }
	name() { return this.m_name; }
	setName(n) { this.m_name = n; this.m_ball.setName(n); }
	setId(id) { this.m_id = id; }
	id() { return this.m_id; }
}

// The object factory list (Kolf::initPlugins order)
export const OBJECTS = [
	{ name: 'Slope', _name: 'slope', make: (c) => new Slope({ x: 0, y: 0, w: 40, h: 40 }, c) },
	{ name: 'Puddle', _name: 'puddle', make: (c) => new Puddle(c) },
	{ name: 'Wall', _name: 'wall', make: (c) => new Wall(c) },
	{ name: 'Cup', _name: 'cup', make: (c) => new Cup(c), addOnNewHole: true },
	{ name: 'Sand', _name: 'sand', make: (c) => new Sand(c) },
	{ name: 'Windmill', _name: 'windmill', make: (c) => new Windmill({ x: 0, y: 0, w: 80, h: 40 }, c) },
	{ name: 'Black Hole', _name: 'blackhole', make: (c) => new BlackHole(c) },
	{ name: 'Floater', _name: 'floater', make: (c) => new Floater({ x: 0, y: 0, w: 80, h: 40 }, c) },
	{ name: 'Bridge', _name: 'bridge', make: (c) => new Bridge({ x: 0, y: 0, w: 80, h: 40 }, c) },
	{ name: 'Sign', _name: 'sign', make: (c) => new Sign(c) },
	{ name: 'Bumper', _name: 'bumper', make: (c) => new Bumper(c) },
	// the example plugin that shipped with Kolf
	{ name: 'Pool Ball', _name: 'poolball', make: (c) => new PoolBall(c), plugin: true, author: 'Jason Katz-Brown' },
];

class StateDB {
	constructor() { this.points = new Map(); this.name = ''; }
	setName(n) { this.name = n; }
	setPoint(p) { this.points.set(this.name, { x: p.x, y: p.y }); }
	point() { return this.points.get(this.name) || { x: 0, y: 0 }; }
	clear() { this.points.clear(); }
}

function makeGroup(id, hole, name, x, y) {
	return `${hole}-${name}@${x},${y}|${id}`;
}
function makeStateGroup(id, name) {
	return `${name}|${id}`;
}

export class KolfGame {
	// host: { clock, ui } — ui provides dialogs & sound; may be minimal for tests
	constructor(players, courseText, opts = {}) {
		this.host = opts.host || {};
		this.clock = opts.clock || new VirtualClock();
		this.listeners = {};

		this.regAdv = false;
		this.curHole = 0;
		this.cfg = null;
		this.filename = opts.filename ?? null;
		this.setCourseText(courseText);
		this.players = players;
		this.curPlayerIdx = players.length - 1;
		this.paused = false;
		this.modified = false;
		this.inPlay = false;
		this.putting = false;
		this.stroking = false;
		this.finishStroking = false;
		this.editing = false;
		this.strict = false;
		// (browser) has this round had anything strict mode doesn't allow (undo, reset,
		// switching or adding holes, editing)? If not, it counts as a strict one
		this.strictBroken = false;
		this.lastDelId = -1;
		this.m_showInfo = false;
		this.ballStateList = [];
		this.ballStateList.canUndo = false;
		this.fastAdvancedExist = false;
		this.dontAddStroke = false;
		this.addingNewHole = false;
		this.scoreboardHoles = 0;
		this.infoShown = false;
		this.m_useMouse = true;
		this.m_useAdvancedPutting = true;
		this.m_sound = true;
		this._newPhysics = false; // (browser) solid walls and round balls: see Ball.sweepSolids
		this.m_ignoreEvents = false;
		// (browser addition) the app turns this on: golf's turn order (farthest from the
		// hole goes next) instead of round robin, and a ball knocked into a hazard by
		// someone else's shot goes back where it was, with no penalty
		this.golfRules = false;
		this.preShot = null;
		this.highestHole = 0;
		this.recalcHighestHole = false;
		this.items = [];
		this.holeGen = 0; // (browser) see holeShot
		this.extraMoveable = [];
		this.fastAdvancers = [];
		this.borderWalls = [];
		this.selectedItem = null;
		this.movingItem = null;
		this.moving = false;
		this.mouse = { x: 200, y: 200 };
		this.focused = true;
		this.stateDB = new StateDB();
		this.playerWhoMaxed = '';
		this.strength = 0;
		this.maxStrength = 55;
		this.puttCount = 0;
		this.puttReverse = false;

		this.holeInfo = new HoleInfo();
		this.holeInfo.setGame(this);
		this.holeInfo.setAuthor('Course Author');
		this.holeInfo.setName('Course Name');
		this.holeInfo.setUntranslatedName('Course Name');
		this.holeInfo.setMaxStrokes(10);

		this.width = 400;
		this.height = 400;
		this.grass = parseColor('#35760D');
		this.margin = 10;

		this.course = new QCanvas(this.width, this.height);
		this.course.backgroundColor = Qt.white;
		this.course.backgroundPixmap = getPixmap('grass');

		for (const p of players) p.ball().setCanvas(this.course);

		// highlighter shows current item
		this.highlighter = new PlainRect(this.course, 0, 0, 32, 32);
		this.highlighter.setPen(pen(Qt.yellow, 1));
		this.highlighter.setBrush(null);
		this.highlighter.setVisible(false);
		this.highlighter.setZ(10000);

		// shows some info about hole
		this.infoText = new PlainText(this.course, '', font(12));
		this.infoText.setColor(Qt.white);
		this.infoText.move(15, this.width / 2);
		this.infoText.setZ(10001);
		this.infoText.setVisible(false);

		// create the advanced putting indicator
		this.strokeCircle = new StrokeCircle(this.course);
		this.strokeCircle.move(this.width - 90, this.height - 90);
		this.strokeCircle.setSize(80, 80);
		this.strokeCircle.setThickness(8);
		this.strokeCircle.setVisible(false);
		this.strokeCircle.setValue(0);
		this.strokeCircle.setMaxValue(360);

		// whiteBall marks the spot of the hole whilst editing
		this.whiteBall = new Ball(this.course);
		this.whiteBall.setGame(this);
		this.whiteBall.setColor(Qt.white);
		this.whiteBall.setVisible(false);
		this.whiteBall.setDoDetect(false);

		this.holeInfo.borderWallsChanged(true);

		let highestLog = 0;
		for (const p of players) {
			if (p.scores().length > highestLog) highestLog = p.scores().length;
			p.ball().setGame(this);
			p.ball().setAnimated(true);
		}
		// here only for saved games
		if (highestLog) this.curHole = highestLog;

		this.putter = new Putter(this.course);

		// border walls
		const m = this.margin, w = this.width, h = this.height;
		this.addBorderWall(m, m, w - m, m);
		this.addBorderWall(m, h - m - 1, w - m, h - m - 1);
		this.addBorderWall(m, m, m, h - m);
		this.addBorderWall(w - m - 1, m, w - m - 1, h - m);
		this.holeInfo.borderWallsChanged(true);

		this.timer = this.clock.timer(() => this.timeout());
		this.timerMsec = 300;
		this.fastTimer = this.clock.timer(() => this.fastTimeout());
		this.fastTimerMsec = 11;
		this.autoSaveTimer = this.clock.timer(() => {});
		this.autoSaveMsec = 5 * 1000 * 60;

		// setUseAdvancedPutting() sets maxStrength!
		this.setUseAdvancedPutting(false);

		this.putting = false;
		this.putterTimer = this.clock.timer(() => this.putterTimeout());
		this.putterTimerMsec = 20;
	}

	// --- signals ---
	on(sig, fn) { (this.listeners[sig] ||= []).push(fn); return this; }
	emit(sig, ...args) { for (const fn of this.listeners[sig] || []) fn(...args); }

	singleShot(msec, fn) { return this.clock.singleShot(msec, () => { if (!this.dead) fn(); }); }
	// (browser) a timer of the hole's own (a black hole's hum and its ball coming out):
	// dropped if the hole is gone by the time it fires. Kolf's went off on the next
	// hole, so the first hole's black holes could still be heard on the second
	holeShot(msec, fn) {
		const gen = this.holeGen;
		return this.singleShot(msec, () => { if (this.holeGen === gen) fn(); });
	}

	// --- dialogs via host ---
	async info(text, caption, dontShowAgain) { if (this.host.information) await this.host.information(text, caption, dontShowAgain); }
	async askHazard(name, options, def) {
		if (this.host.comboBoxDialog) return await this.host.comboBoxDialog('What would you like to do for your next shot?', `${name} is in a Hazard`, options, def, 'hazardOptions');
		return def;
	}

	setCourseText(text) {
		this.cfg = new KConfig(text || '');
	}
	courseText() { return this.cfg.toString(); }
	setFilename(f) { this.filename = f; }
	curFilename() { return this.filename; }
	canvas() { return this.course; }
	currentHole() { return this.curHole; }
	isEditing() { return this.editing; }
	isPaused() { return this.paused; }
	curPlayer() { return this.players[this.curPlayerIdx]; }
	curBall() { return this.players[this.curPlayerIdx].ball(); }
	curSelectedItem() { return this.selectedItem; }
	isInPlay() { return this.inPlay; }
	setInPlay(y) { this.inPlay = y; }
	isInfoShowing() { return this.m_showInfo; }
	hasFocus() { return this.focused; }
	setStrict(y) { this.strict = y; }
	courseName() { return this.holeInfo.name(); }
	hidePutter() { this.putter.setVisible(false); }
	ignoreEvents(y) { this.m_ignoreEvents = y; }
	get newPhysics() { return this._newPhysics; }
	set newPhysics(on) {
		this._newPhysics = !!on;
		// boxes square up their bottom corners (Bridge._sideWalls)
		for (const it of this.items || []) if (typeof it._sideWalls === 'function') it._sideWalls();
	}
	removeItem(item) { const i = this.items.indexOf(item); if (i >= 0) this.items.splice(i, 1); }
	emitLargestHole() { this.emit('largestHole', this.highestHole); }
	setUseMouse(y) { this.m_useMouse = y; }

	destroy() {
		this.dead = true;
		this.timer.stop();
		this.fastTimer.stop();
		this.putterTimer.stop();
		this.autoSaveTimer.stop();
	}

	async startFirstHole(hole) {
		if (this.curHole > 0) {
			// if there was saved game, sync scoreboard with number of holes
			for (; this.scoreboardHoles < this.curHole; ++this.scoreboardHoles) {
				this.cfg.setGroup(`${this.scoreboardHoles + 1}-hole@-50,-50|0`);
				this.emit('newHole', this.cfg.readNumEntry('par', 3));
			}
			// lets load all of the scores from saved game if there are any
			for (let h = 1; h <= this.curHole; ++h)
				for (const p of this.players) this.emit('scoreChanged', p.id(), h, p.score(h));
		}

		this.curHole = hole - 1;

		// this increments curHole, etc
		this.recalcHighestHole = true;
		await this.startNextHole();
		this.paused = true;
		this.unPause();
	}

	setModified(mod = true) {
		this.modified = mod;
		this.emit('modifiedChanged', mod);
		if (mod) this.noteEdit();
	}

	// ---- (browser addition) editor undo and redo
	// Every editing step leaves a snapshot of the hole (the text Save would
	// write). A drag is one step, taken when the mouse comes up; changes in the
	// object settings panel become a step once they pause.
	editSnapshot() {
		const c = new KConfig(this.cfg.toString());
		// a moving platform saves at the end of its track; put it back after
		const floaters = this.items.filter((i) => i instanceof Floater).map((f) => [f, f.x(), f.y()]);
		this.writeHole(c, false);
		for (const [f, x, y] of floaters) if (f.x() !== x || f.y() !== y) { f.noUpdateZ = true; f.move(x, y); f.noUpdateZ = false; }
		return c.toString();
	}
	resetEditHistory() {
		clearTimeout(this.editTimer);
		this.editTimer = null;
		this.editPending = false;
		this.undoStack = [this.editSnapshot()];
		this.redoStack = [];
		this.savedSnapshot = this.modified ? null : this.undoStack[0];
		this.emit('undoChanged');
	}
	noteEdit() {
		if (!this.editing || this.restoringEdit || !this.undoStack) return;
		clearTimeout(this.editTimer);
		this.editTimer = null;
		if (this.moving) { this.editPending = true; return; } // the drag ends the step
		this.editTimer = setTimeout(() => this.commitEdit(), 500);
	}
	commitEdit() {
		clearTimeout(this.editTimer);
		this.editTimer = null;
		this.editPending = false;
		if (!this.editing || !this.undoStack || this.batchEdit) return;
		const snap = this.editSnapshot();
		if (snap === this.undoStack[this.undoStack.length - 1]) return;
		this.undoStack.push(snap);
		if (this.undoStack.length > 200) this.undoStack.shift();
		this.redoStack = [];
		this.emit('undoChanged');
	}
	canUndoEdit() { return !!(this.editing && this.undoStack && (this.undoStack.length > 1 || this.editTimer || this.editPending)); }
	canRedoEdit() { return !!(this.editing && this.redoStack && this.redoStack.length); }
	undoEdit() {
		if (!this.editing || !this.undoStack || this.moving) return;
		if (this.editTimer || this.editPending) this.commitEdit();
		if (this.undoStack.length < 2) return;
		this.redoStack.push(this.undoStack.pop());
		this.restoreEdit(this.undoStack[this.undoStack.length - 1]);
	}
	redoEdit() {
		if (!this.editing || !this.redoStack || !this.redoStack.length || this.moving) return;
		if (this.editTimer || this.editPending) this.commitEdit();
		if (!this.redoStack.length) return;
		const snap = this.redoStack.pop();
		this.undoStack.push(snap);
		this.restoreEdit(snap);
	}
	restoreEdit(snap) {
		const keep = this.selectedItem && this.selectedItem.isCanvasItem ? [this.selectedItem.curId(), this.selectedItem.typeName()] : null;
		const saved = this.cfg;
		this.restoringEdit = true;
		try {
			this.cfg = new KConfig(snap);
			this.openFile();
		} finally {
			this.cfg = saved;
			this.restoringEdit = false;
		}
		this.highlighter.setVisible(false);
		this.moving = false;
		this.selectedItem = null;
		this.modified = snap !== this.savedSnapshot;
		this.emit('modifiedChanged', this.modified);
		// keep the same object selected, if it's still there
		const again = keep && this.items.find((i) => i.isCanvasItem && i.curId() === keep[0] && i.typeName() === keep[1]);
		if (again) this.selectItem(again);
		else this.emit('newSelectedItem', this.holeInfo);
		this.emit('undoChanged');
	}
	selectItem(item) {
		this.selectedItem = item;
		this.emit('newSelectedItem', item);
		this.updateHighlighter();
		this.highlighter.setVisible(true);
	}

	pause() {
		if (this.paused) {
			// play along with people who call pause() again, instead of unPause()
			this.unPause();
			return;
		}
		this.paused = true;
		this.timer.stop();
		this.fastTimer.stop();
		this.putterTimer.stop();
	}

	unPause() {
		if (!this.paused) return;
		this.paused = false;
		this.timer.start(this.timerMsec);
		this.fastTimer.start(this.fastTimerMsec);
		if (this.putting || this.stroking) this.putterTimer.start(this.putterTimerMsec);
	}

	addBorderWall(x1, y1, x2, y2) {
		const wall = new Wall(this.course);
		wall.setPoints(x1, y1, x2, y2);
		wall.setVisible(true);
		wall.setGame(this);
		wall.setZ(998.7);
		this.borderWalls.push(wall);
	}

	// (browser) the ends of the hole's walls
	wallEnds() {
		const out = [];
		for (const w of this.items) if (w instanceof Wall && !(w instanceof WindmillGuard) && w.startItem) out.push(w.startItem, w.endItem);
		return out;
	}
	wallEndsAt(x, y, except) {
		return this.wallEnds().filter((p) => p !== except && p.wall !== except.wall && Math.abs(p.x() - x) < 0.5 && Math.abs(p.y() - y) < 0.5);
	}
	nearestWallEnd(x, y, skip) {
		const SNAP = 6;
		let best = null, bestD = SNAP;
		for (const p of this.wallEnds()) {
			if (skip.includes(p)) continue;
			const d = Math.hypot(p.x() - x, p.y() - y);
			if (d <= bestD) { best = p; bestD = d; }
		}
		return best;
	}

	updateHighlighter() {
		if (!this.selectedItem) return;
		const rect = this.selectedItem.boundingRect();
		this.highlighter.move(rect.x + 1, rect.y + 1);
		this.highlighter.setSize(rect.w, rect.h);
	}

	// --- mouse ---
	mouseDoubleClick(e) { this.mousePress(e); }

	mousePress(e) {
		if (this.m_ignoreEvents) return;
		if (this.editing) {
			if (this.inPlay) return;
			if (this.editTimer) this.commitEdit(); // finish the settings change before a drag begins
			this.storedMousePos = { x: e.x, y: e.y };

			const list = this.course.collisionsAt(e.x, e.y);
			if (list[0] === this.highlighter) list.shift();

			this.moving = false;
			this.highlighter.setVisible(false);
			this.selectedItem = null;
			this.movingItem = null;

			if (list.length < 1) {
				this.emit('newSelectedItem', this.holeInfo);
				return;
			}
			const first = list[0];
			// only items we keep track of
			if (!(this.items.includes(first) || first === this.whiteBall || this.extraMoveable.includes(first))) {
				this.emit('newSelectedItem', this.holeInfo);
				return;
			}
			if (!first.isCanvasItem || !first.moveable()) {
				this.emit('newSelectedItem', this.holeInfo);
				return;
			}
			if (e.button === 0) {
				this.selectedItem = first;
				this.movingItem = this.selectedItem;
				this.moving = true;
				this.emit('cursor', first.cornerResize() ? 'nwse-resize' : 'move');
				this.emit('newSelectedItem', first);
				this.highlighter.setVisible(true);
				const rect = this.selectedItem.boundingRect();
				this.highlighter.move(rect.x + 1, rect.y + 1);
				this.highlighter.setSize(rect.w, rect.h);
				// (browser) a wall end where walls meet takes the other ends with it,
				// unless Shift pulls just this one away
				this.dragRaw = { x: first.x(), y: first.y() };
				this.joined = first instanceof WallPoint && !e.shiftKey ? this.wallEndsAt(first.x(), first.y(), first) : [];
			}
		} else if (this.m_useMouse) {
			if (!this.inPlay && e.button === 0) this.puttPress();
			else if (e.button === 2) this.toggleShowInfo();
		}
	}

	mouseMove(e) {
		this.mouse = { x: e.x, y: e.y };
		if (this.inPlay || !this.putter || this.m_ignoreEvents) return;

		if (!this.editing) {
			this.updateMouse();
			return;
		}

		if (!this.moving) {
			// lets change the cursor to a hand if we're hovering over something
			const list = this.course.collisionsAt(e.x, e.y);
			this.emit('cursor', list.length > 0 ? 'pointer' : 'default');
			return;
		}

		let moveX = this.storedMousePos.x - e.x;
		let moveY = this.storedMousePos.y - e.y;

		// (browser) a wall end snaps onto another wall end it comes near
		if (this.movingItem instanceof WallPoint && this.dragRaw) {
			const pt = this.movingItem;
			this.dragRaw.x -= moveX;
			this.dragRaw.y -= moveY;
			let to = this.dragRaw;
			const near = this.nearestWallEnd(to.x, to.y, [pt, ...this.joined, pt.start ? pt.wall.endItem : pt.wall.startItem]);
			if (near) to = { x: near.x(), y: near.y() };
			moveX = pt.x() - to.x;
			moveY = pt.y() - to.y;
			this.snappedTo = near;
		}

		// moving counts as modifying
		if (moveX || moveY) this.setModified(true);

		this.highlighter.moveBy(-moveX, -moveY);
		this.movingItem.moveBy(-moveX, -moveY);
		for (const other of this.joined || []) other.moveBy(-moveX, -moveY);
		const brect = this.movingItem.boundingRect();
		this.emit('newStatusText', `${brect.x}x${brect.y}`);
		this.storedMousePos = { x: e.x, y: e.y };
	}

	updateMouse() {
		// don't move putter if in advanced putting sequence
		if (!this.m_useMouse || ((this.stroking || this.putting) && this.m_useAdvancedPutting)) return;
		const b = this.curBall();
		const cursor = this.mouse;
		this.putter.setAngleRad(-Vector.fromPoints(ti(cursor.x), ti(cursor.y), ti(b.x()), ti(b.y())).direction());
	}

	mouseRelease(e) {
		this.emit('cursor', 'default');
		if (this.editing) {
			this.emit('newStatusText', '');
			this.moving = false;
			this.joined = [];
			this.dragRaw = null;
			// a drag is one step to undo
			if (this.editPending) this.commitEdit();
		}
		if (this.m_ignoreEvents) return;
		if (!this.editing && this.m_useMouse) {
			if (!this.inPlay && e.button === 0) this.puttRelease();
			else if (e.button === 2) this.toggleShowInfo();
		}
	}

	// --- keyboard ---
	keyPress(e) {
		if (this.inPlay || this.editing || this.m_ignoreEvents) return;
		switch (e.key) {
			case 'ArrowUp':
				if (!e.repeat) this.toggleShowInfo();
				break;
			case 'Escape':
				this.putting = false;
				this.stroking = false;
				this.finishStroking = false;
				this.strokeCircle.setVisible(false);
				this.putterTimer.stop();
				this.putter.setOrigin(this.curBall().x(), this.curBall().y());
				break;
			case 'ArrowLeft':
			case 'ArrowRight':
				// don't move putter if in advanced putting sequence
				if ((!this.stroking && !this.putting) || !this.m_useAdvancedPutting)
					this.putter.go(e.key === 'ArrowLeft' ? 'left' : 'right', e.shiftKey ? 'more' : e.ctrlKey ? 'less' : 'normal');
				break;
			case ' ':
			case 'ArrowDown':
				this.puttPress();
				break;
		}
	}

	keyRelease(e) {
		if (e.repeat || this.m_ignoreEvents) return;
		if (e.key === ' ' || e.key === 'ArrowDown') this.puttRelease();
		else if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey) {
			if (this.editing && !this.moving && this.selectedItem) this.deleteSelected();
		} else if (e.key === 'i' || e.key === 'I' || e.key === 'ArrowUp') this.toggleShowInfo();
	}

	deleteSelected() {
		let citem = this.selectedItem;
		if (!citem || !citem.isCanvasItem) return;
		citem = citem.itemToDelete();
		if (!citem) return;
		if (citem.deleteable()) {
			this.lastDelId = citem.curId();
			this.highlighter.setVisible(false);
			this.removeItem(citem);
			citem.hideInfo();
			citem.aboutToDelete();
			citem.aboutToDie();
			citem.destroy();
			this.selectedItem = null;
			this.emit('newSelectedItem', this.holeInfo);
			this.setModified(true);
			this.commitEdit();
		}
	}

	toggleShowInfo() { this.setShowInfo(!this.m_showInfo); }
	updateShowInfo() { this.setShowInfo(this.m_showInfo); }

	setShowInfo(yes) {
		this.m_showInfo = yes;
		if (this.m_showInfo) {
			for (const item of this.items) if (item.isCanvasItem) item.showInfo();
			for (const p of this.players) p.ball().showInfo();
			this.showInfo();
		} else {
			for (const item of this.items) if (item.isCanvasItem) item.hideInfo();
			for (const p of this.players) p.ball().hideInfo();
			this.hideInfo();
		}
		this.emit('showInfoChanged', yes);
	}

	puttPress() {
		// Advanced putting: 1st click start putting sequence, 2nd determine strength, 3rd determine precision
		if (!this.putting && !this.stroking && !this.inPlay) {
			this.puttCount = 0;
			this.puttReverse = false;
			this.putting = true;
			this.stroking = false;
			this.strength = 0;
			if (this.m_useAdvancedPutting) {
				this.strokeCircle.setValue(0);
				let pw = this.putter.endPoint().x - this.putter.startPoint().x;
				if (pw < 0) pw = -pw;
				const px = ti(this.putter.x()) + ti(pw / 2);
				const py = ti(this.putter.y());
				const sc = this.strokeCircle;
				if (px > this.width / 2 && py < this.height / 2) sc.move(px - ti(pw / 2) - 10 - sc.width(), py + 10);
				else if (px > this.width / 2) sc.move(px - ti(pw / 2) - 10 - sc.width(), py - 10 - sc.height());
				else if (py < this.height / 2) sc.move(px + ti(pw / 2) + 10, py + 10);
				else sc.move(px + ti(pw / 2) + 10, py - 10 - sc.height());
				sc.setVisible(true);
			}
			this.putterTimer.start(this.putterTimerMsec);
		} else if (this.m_useAdvancedPutting && this.putting && !this.editing) {
			this.putting = false;
			this.stroking = true;
			this.puttReverse = false;
			this.finishStroking = false;
		} else if (this.m_useAdvancedPutting && this.stroking) {
			this.finishStroking = true;
			this.putterTimeout();
		}
	}

	puttRelease() {
		if (!this.m_useAdvancedPutting && this.putting && !this.editing) {
			this.putting = false;
			this.stroking = true;
		}
	}

	stoppedBall() {
		if (!this.inPlay) {
			this.inPlay = true;
			this.dontAddStroke = true;
		}
	}

	timeout() {
		const curBall = this.curBall();

		// test if the ball is gone; in this case we want to stop the ball and later undo the shot
		for (const p of this.players) {
			const b = p.ball();
			if (!this.course.rectContains(ti(b.x()), ti(b.y()))) {
				b.setState(BallState.Stopped);
				// don't do it if he's past maxStrokes
				if (p.score(this.curHole) < this.holeInfo.maxStrokes() - 1 || !this.holeInfo.hasMaxStrokes()) this.loadStateList();
				this.shotDone();
				return;
			}
		}

		for (const p of this.players) {
			const b = p.ball();
			if (b.forceStillGoing() || (b.curState() === BallState.Rolling && b.curVector().magnitude() > 0 && b.isVisible())) return;
		}

		const curState = curBall.curState();
		if (curState === BallState.Stopped && this.inPlay) {
			this.inPlay = false;
			this.singleShot(0, () => this.shotDone());
		}

		if (curState === BallState.Holed && this.inPlay) {
			this.emit('inPlayEnd');
			this.emit('playerHoled', this.curPlayer());

			let curScore = this.curPlayer().score(this.curHole);
			if (!this.dontAddStroke) curScore++;

			if (curScore === 1) this.playSound('holeinone');

			// (Kolf stacked balls in the cup by score here; now the last one in is on
			// top: see Ball.setState)

			if (this.allPlayersDone()) {
				this.inPlay = false;
				if (this.curHole > 0 && !this.dontAddStroke) {
					this.curPlayer().addStrokeToHole(this.curHole);
					this.emit('scoreChanged', this.curPlayer().id(), this.curHole, this.curPlayer().score(this.curHole));
				}
				this.singleShot(600, () => this.holeDone());
			} else {
				this.inPlay = false;
				this.singleShot(0, () => this.shotDone());
			}
		}
	}

	fastTimeout() {
		// do regular advance every other time
		const advanced = this.regAdv;
		if (this.regAdv) this.course.advance();
		this.regAdv = !this.regAdv;

		if (!this.editing) {
			for (const p of this.players) p.ball().doAdvance();
			if (this.fastAdvancedExist) for (const c of this.fastAdvancers) c.doAdvance();
			for (const p of this.players) p.ball().fastAdvanceDone();
			if (this.fastAdvancedExist) for (const c of this.fastAdvancers) c.fastAdvanceDone();
		}
		// (browser addition) shot recording, for Replay Shot and online play
		if (this.onTick) this.onTick(advanced);
	}

	ballMoved() {
		if (this.putter.isVisible()) {
			this.putter.move(this.curBall().x(), this.curBall().y());
			this.updateMouse();
		}
	}

	putterTimeout() {
		if (this.inPlay || this.editing) return;

		if (this.m_useAdvancedPutting) {
			if (this.putting) {
				const base = 2.0;
				if (this.puttReverse && this.strength <= 0) {
					// aborted
					this.putting = false;
					this.strokeCircle.setVisible(false);
				} else if (this.strength > this.maxStrength || this.puttReverse) {
					// decreasing strength as we've reached the top
					this.puttReverse = true;
					this.strength -= Math.pow(base, this.strength / this.maxStrength) - 1.8;
					if (ti(this.strength) < this.puttCount * 2) {
						this.puttCount--;
						if (this.puttCount >= 0) this.putter.go('forwards');
					}
				} else {
					// make the increase at high strength faster
					this.strength += Math.pow(base, this.strength / this.maxStrength) - 0.3;
					if (ti(this.strength) > this.puttCount * 2) {
						this.putter.go('backwards');
						this.puttCount++;
					}
				}
				// make the visible steps at high strength smaller
				this.strokeCircle.setValue(Math.pow(this.strength / this.maxStrength, 0.8) * 360);
			} else if (this.stroking) {
				let al = this.strokeCircle.value();
				if (al >= 45) al -= 0.2 + this.strength / 50 + al / 100;
				else al -= 0.2 + this.strength / 50;

				if (this.puttReverse) {
					// show the stroke
					this.puttCount--;
					if (this.puttCount >= 0) this.putter.go('forwards');
					else {
						this.strokeCircle.setVisible(false);
						this.finishStroking = false;
						this.putterTimer.stop();
						this.putting = false;
						this.stroking = false;
						this.shotStart();
					}
				} else if (al < -45 || this.finishStroking) {
					this.strokeCircle.setValue(al);
					let deg;
					const rnd = () => Math.floor(Math.random() * 2147483647);
					// if > 45 or < -45 then bad stroke
					if (al > 45) {
						deg = this.putter.curDeg() - 45 + rnd() % 90;
						this.strength -= rnd() % Math.max(1, ti(this.strength));
					} else if (!this.finishStroking) {
						deg = this.putter.curDeg() - 45 + rnd() % 90;
						this.strength -= rnd() % Math.max(1, ti(this.strength));
					} else deg = this.putter.curDeg() + ti(this.strokeCircle.value() / 3);

					if (deg < 0) deg += 360;
					else if (deg > 360) deg -= 360;

					this.putter.setDeg(deg);
					this.puttReverse = true;
				} else {
					this.strokeCircle.setValue(al);
					this.putterTimer.changeInterval(ti(this.putterTimerMsec / 10));
				}
			}
		} else {
			if (this.putting) {
				this.putter.go('backwards');
				this.puttCount++;
				this.strength += 1.5;
				if (this.strength > this.maxStrength) {
					this.putting = false;
					this.stroking = true;
				}
			} else if (this.stroking) {
				if (this.putter.curLen() < this.curBall().height() + 2) {
					this.stroking = false;
					this.putterTimer.stop();
					this.putting = false;
					this.stroking = false;
					this.shotStart();
				}
				this.putter.go('forwards');
				this.putterTimer.changeInterval(ti(this.putterTimerMsec / 10));
			}
		}
	}

	recreateStateList() {
		this.stateDB.clear();
		for (const item of this.items) {
			if (item.isCanvasItem) {
				this.stateDB.setName(makeStateGroup(item.curId(), item.typeName()));
				item.saveState(this.stateDB);
			}
		}
		const list = [];
		for (const p of this.players) list.push(p.stateInfo(this.curHole));
		list.canUndo = true;
		this.ballStateList = list;
	}

	undoShot() {
		if (!this.ballStateList.canUndo) return;
		this.strictBroken = true;
		this.loadStateList();
	}

	loadStateList() {
		this.splash = null;
		for (const item of this.items) {
			if (item.isCanvasItem) {
				this.stateDB.setName(makeStateGroup(item.curId(), item.typeName()));
				item.loadState(this.stateDB);
			}
		}
		for (const info of this.ballStateList) {
			const player = this.players[info.id - 1];
			player.ball().move(info.spot.x, info.spot.y);
			player.ball().setBeginningOfHole(info.beginningOfHole);
			if (this.curPlayer().id() === info.id) this.ballMoved();
			else player.ball().setVisible(!info.beginningOfHole);
			player.setScoreForHole(info.score, this.curHole);
			player.ball().setState(info.state);
			this.emit('scoreChanged', info.id, this.curHole, info.score);
		}
	}

	async shotDone() {
		this.inPlay = false;
		this.emit('inPlayEnd');

		const ball = this.curBall();
		const oldx = ball.x(), oldy = ball.y();

		if (!this.dontAddStroke && this.curPlayer().numHoles()) this.curPlayer().addStrokeToHole(this.curHole);

		this.dontAddStroke = false;

		if (this.golfRules) this.replaceKnockedBalls();

		// do hack stuff, shouldn't be done here
		for (const p of this.players) {
			if (p.ball().addStroke()) {
				for (let i = 1; i <= p.ball().addStroke(); ++i) p.addStrokeToHole(this.curHole);
				// emit that we have a new stroke count
				this.emit('scoreChanged', p.id(), this.curHole, p.score(this.curHole));
			}
			p.ball().setAddStroke(0);
		}

		for (const p of this.players) {
			const b = p.ball();
			if (b.curState() === BallState.Holed) continue;

			if (b.placeOnGround()) {
				const v = b.placeOnGroundVector();
				b.setPlaceOnGround(false);

				const placeOutside = 'Drop Outside of Hazard';
				const rehit = 'Rehit From Last Location';
				// (browser) a host can drop the ball out for you, and offer the rehit after
				const auto = !!(this.host.autoDrop && this.host.autoDrop());
				this.hazardDialogOpen = !auto;
				const choice = auto ? placeOutside : await this.askHazard(p.name(), [placeOutside, rehit], placeOutside);
				this.hazardDialogOpen = false;
				if (this.dead) return;

				const splash = { player: p, x: b.x(), y: b.y(), v };
				let rehitInstead = false;
				if (choice === placeOutside) rehitInstead = this.dropOutside(b, v);
				if (choice === rehit || rehitInstead) this.putBack(b, this.curPlayer());

				b.setVisible(true);
				b.setState(BallState.Stopped);
				b.setDoDetect(true);
				b.collisionDetect(oldx, oldy);
				if (auto) { this.splash = splash; splash.rehit = rehitInstead; }
			}
		}

		// emit again
		this.emit('scoreChanged', this.curPlayer().id(), this.curHole, this.curPlayer().score(this.curHole));

		ball.setVelocity(0, 0);

		for (const p of this.players) {
			const b = p.ball();
			const curStrokes = p.score(this.curHole);
			// (browser fix) only a ball still in play can reach the maximum: Kolf
			// used to re-announce everyone already out of the hole after every
			// shot, and to say "sorry" to someone who holed out on their last stroke
			if (b.curState() === BallState.Holed) continue;
			if (curStrokes >= this.holeInfo.maxStrokes() && this.holeInfo.hasMaxStrokes()) {
				b.setState(BallState.Holed);
				b.setVisible(false);
				// move to center in case he/she hit out
				b.move(this.width / 2, this.height / 2);
				this.playerWhoMaxed = p.name();
				this.emit('maxStrokesHit', p.name()); // (browser) at once, before the state is shared online

				if (this.allPlayersDone()) {
					await this.startNextHole();
					this.singleShot(100, () => this.emitMax());
					return;
				}
				this.singleShot(100, () => this.emitMax());
			}
		}

		// change player to next player; skip player if he's Holed
		const next = this.golfRules ? this.farthestPlayer() : -1;
		if (next >= 0) this.curPlayerIdx = next;
		else {
			let guard = 0;
			do {
				this.curPlayerIdx++;
				if (this.curPlayerIdx >= this.players.length) this.curPlayerIdx = 0;
			} while (this.curBall().curState() === BallState.Holed && guard++ < 100);
		}

		this.emit('newPlayersTurn', this.curPlayer());

		this.curBall().setVisible(true);

		this.putter.setAngleFor(this.curBall());
		this.putter.setOrigin(this.curBall().x(), this.curBall().y());
		this.updateMouse();

		this.inPlay = false;
		this.curBall().collisionDetect(oldx, oldy);
	}

	emitMax() { this.emit('maxStrokesReached', this.playerWhoMaxed); }

	// Drop a ball out of the hazard it's in, back the way it came (v). (browser)
	// Says whether it can't be, and has to be a rehit instead.
	dropOutside(b, v) {
		let rehitInstead = false;
		b.setDoDetect(false);
		const x0 = b.x(), y0 = b.y();
		let x = b.x(), y = b.y();
		// back the way it came. (browser) A ball that was already still when it
		// was called in has no way it came: Kolf backed it out to the left,
		// whatever was there; it backs straight away from the hazard instead
		let sx = -Math.cos(v.direction()), sy = Math.sin(v.direction());
		if (this.newPhysics && !v.magnitude()) {
			const hz = b.collisions(true).find((item) => item.rtti === Rtti.DontPlaceOn);
			const dx = hz ? x - hz.x() : 0, dy = hz ? y - hz.y() : 0, len = Math.hypot(dx, dy);
			if (len) { sx = dx / len; sy = dy / len; }
		}
		let guard = 0;
		while (guard++ < 2000) {
			const list = b.collisions(true);
			let keepMoving = false;
			for (const item of list) if (item.rtti === Rtti.DontPlaceOn) keepMoving = true;
			if (!keepMoving) break;
			const movePixel = 3.0;
			x += sx * movePixel;
			y += sy * movePixel;
			b.move(x, y);
		}
		// move another two pixels away
		x += sx * 2;
		y += sy * 2;
		// (browser) a drop that would go through a wall, or off the course, can't
		// be: it's a rehit instead (Kolf could leave the ball where the hazard
		// called it in again, a stroke each time, up to the hole's maximum)
		if (this.newPhysics && (guard > 2000 || this.wallBetween(x0, y0, b.x(), b.y()))) rehitInstead = true;
		return rehitInstead;
	}

	// Put a ball back where `who` last putted from, for a rehit.
	putBack(b, who) {
		for (const info of this.ballStateList) {
			if (info.id === who.id()) {
				if (info.beginningOfHole) b.move(this.whiteBall.x(), this.whiteBall.y());
				else b.move(info.spot.x, info.spot.y);
				break;
			}
		}
		// (browser) where it was hit from is in the hazard now (it was on a
		// floater that has moved on): back to the tee, rather than into the
		// hazard again, a stroke each time
		if (this.newPhysics && this.inHazard(b)) b.move(this.whiteBall.x(), this.whiteBall.y());
	}

	// (browser) After the host had the ball dropped out of the water for you, until
	// the next shot: rehit from where you putted instead, or drop it out again now
	// (from where it went in, as things stand now: onto a floater just come by)
	splashed() {
		const sp = this.splash;
		if (!sp || this.inPlay || this.editing || this.curPlayer() !== sp.player) return null;
		return sp;
	}
	retakeSplash(how) {
		const sp = this.splashed();
		if (!sp) return;
		const b = sp.player.ball();
		b.setVisible(false);
		b.move(sp.x, sp.y);
		const rehitInstead = how === 'drop' ? this.dropOutside(b, sp.v) : true;
		if (rehitInstead) this.putBack(b, sp.player);
		sp.rehit = rehitInstead;
		b.setVisible(true);
		b.setState(BallState.Stopped);
		b.setDoDetect(true);
		b.collisionDetect(b.x(), b.y());
		this.putter.setAngleFor(b);
		this.putter.setOrigin(b.x(), b.y());
		this.ballMoved();
		this.emit('splashRetaken');
	}

	// (browser) is this ball's centre over a hazard (and not on a bridge or floater above it)?
	inHazard(b) {
		const at = this.canvas().collisionsAt(ti(b.x()), ti(b.y()));
		for (const it of at) {
			if (it.isSurface && !centreOver(b, it)) continue;
			if (it instanceof Bridge && it.isVisible()) return false;
			if (it.rtti === Rtti.DontPlaceOn) return true;
		}
		return false;
	}

	// (browser) can a ball be put down at (bx, by), coming from (ax, ay)? Not if the
	// way there crosses a visible wall, it's off the course, or it would sit in a
	// wall (which would push it back out, maybe into the hazard it left)
	wallBetween(ax, ay, bx, by) {
		const inside = (x, y) => x > 0 && y > 0 && x < this.width && y < this.height;
		if (!inside(bx, by)) return true;
		const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
		for (const w of this.canvas().allItems()) {
			if (w.rtti !== Rtti.Wall || !w.isVisible()) continue;
			const sp = w.startPoint(), ep = w.endPoint();
			const cx = sp.x + w.x(), cy = sp.y + w.y(), dx = ep.x + w.x(), dy = ep.y + w.y();
			if (o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0) return true;
			const lx = dx - cx, ly = dy - cy, l2 = lx * lx + ly * ly;
			const k = l2 ? Math.max(0, Math.min(1, ((bx - cx) * lx + (by - cy) * ly) / l2)) : 0;
			if (Math.hypot(bx - cx - lx * k, by - cy - ly * k) < 6) return true;
		}
		return false;
	}

	// (browser addition) A ball at rest that another player's shot knocked into a
	// hazard is put back where it was, and its owner takes no penalty.
	replaceKnockedBalls() {
		const shooter = this.curPlayer();
		this.players.forEach((p, i) => {
			const b = p.ball();
			if (p === shooter || !b.placeOnGround() || !this.preShot || !this.preShot[i]) return;
			b.setPlaceOnGround(false);
			b.setAddStroke(0);
			b.setDoDetect(false);
			b.setVelocity(0, 0);
			b.setState(BallState.Stopped);
			b.move(this.preShot[i].x, this.preShot[i].y);
			b.setVisible(true);
			b.setDoDetect(true);
			this.emit('ballReplaced', p);
		});
	}

	// (browser addition) The rules of golf: everyone tees off first, in turn;
	// after that, whoever is farthest from the hole plays next. Ties go in turn
	// order. Returns -1 to fall back to round robin.
	farthestPlayer() {
		const n = this.players.length;
		const live = [];
		for (let k = 1; k <= n; k++) {
			const i = (this.curPlayerIdx + k) % n;
			if (this.players[i].ball().curState() !== BallState.Holed) live.push(i);
		}
		if (!live.length) return -1;
		const teeing = live.find((i) => this.players[i].ball().beginningOfHole());
		if (teeing !== undefined) return teeing;
		const cups = this.items.filter((it) => it instanceof Cup);
		if (!cups.length) return -1;
		const dist = (i) => {
			const b = this.players[i].ball();
			return Math.min(...cups.map((c) => Math.hypot(c.x() - b.x(), c.y() - b.y())));
		};
		let best = live[0], bestD = dist(best);
		for (const i of live) {
			const d = dist(i);
			if (d > bestD) { best = i; bestD = d; }
		}
		return best;
	}

	startBall(vector) {
		this.splash = null;
		this.emit('beforeShot');
		this.playSound('hit', 1, { speed: vector.magnitude() });
		this.emit('inPlayStart');
		this.putter.setVisible(false);

		this.curBall().setState(BallState.Rolling);
		this.curBall().setVector(vector);

		for (const item of this.items) if (item.isCanvasItem) item.shotStarted();

		this.inPlay = true;
	}

	shotStart() {
		// ensure we never hit the ball back into the hole which can cause hole skippage
		if (this.curBall().curState() === BallState.Holed) return;

		// save state
		this.recreateStateList();
		this.preShot = this.players.map((p) => ({ x: p.ball().x(), y: p.ball().y() }));

		this.putter.saveAngle(this.curBall());
		this.strength /= 8;
		if (!this.strength) this.strength = 1;

		this.startBall(new Vector(this.strength, this.putter.curAngle() + Math.PI));

		this.addHoleInfo(this.ballStateList);
		this.emit('shot', { player: this.curPlayer().id(), strength: this.strength });
	}

	addHoleInfo(list) {
		list.player = this.curPlayer().id();
		list.vector = this.curBall().curVector();
		list.hole = this.curHole;
	}

	async sayWhosGoing() {
		if (this.players.length >= 2) await this.info(`${this.curPlayer().name()} will start off.`, 'New Hole', 'newHole');
	}

	async holeDone() {
		for (const p of this.players) p.ball().setVisible(false);
		await this.startNextHole();
		// (the original also announced who starts after the last hole)
		if (!this.roundOver) await this.sayWhosGoing();
	}

	// this function is WAY too smart for it's own good; ie, bad design :-(
	async startNextHole() {
		let reset = true;
		if (await this.askSave(true)) {
			if (this.allPlayersDone()) {
				// we'll reload this hole, but not reset
				this.curHole--;
				reset = false;
			} else return;
		} else this.setModified(false);

		this.pause();

		this.dontAddStroke = false;
		this.inPlay = false;
		this.timer.stop();
		this.putter.resetAngles();

		const oldCurHole = this.curHole;
		this.curHole++;
		this.emit('currentHole', this.curHole);

		if (reset) {
			this.whiteBall.move(this.width / 2, this.height / 2);
			this.holeInfo.borderWallsChanged(true);
		}

		let leastScore = 2147483647;

		// to get the first player to go first on every hole, don't do the score stuff below
		this.curPlayerIdx = 0;
		const oldx = this.curBall().x(), oldy = this.curBall().y();

		for (let idx = 0; idx < this.players.length; idx++) {
			const p = this.players[idx];
			if (this.curHole > 1) {
				let ahead = false;
				if (p.lastScore() !== 0) {
					if (p.lastScore() < leastScore) ahead = true;
					else if (p.lastScore() === leastScore) {
						for (let i = this.curHole - 1; i > 0; --i) {
							const thisScore = p.score(i);
							const thatScore = this.curPlayer().score(i);
							if (thisScore < thatScore) { ahead = true; break; }
							else if (thisScore > thatScore) break;
						}
					}
				}
				if (ahead) {
					this.curPlayerIdx = idx;
					leastScore = p.lastScore();
				}
			}

			if (reset) p.ball().move(this.width / 2, this.height / 2);
			else p.ball().move(this.whiteBall.x(), this.whiteBall.y());

			p.ball().setState(BallState.Stopped);

			// this gets set to false when the ball starts to move by the Mr. Ball himself.
			p.ball().setBeginningOfHole(true);
			if (p.scores().length < this.curHole) p.addHole();
			p.ball().setVelocity(0, 0);
			p.ball().setVisible(false);
		}

		this.emit('newPlayersTurn', this.curPlayer());

		if (reset) this.openFile();
		if (this.dead) return;

		this.inPlay = false;
		this.timer.start(this.timerMsec);

		if (oldCurHole !== this.curHole) {
			for (const p of this.players) p.ball().setPlaceOnGround(false);

			// here we have to make sure the scoreboard shows all of the holes up until now
			for (; this.scoreboardHoles < this.curHole; ++this.scoreboardHoles) {
				this.cfg.setGroup(`${this.scoreboardHoles + 1}-hole@-50,-50|0`);
				this.emit('newHole', this.cfg.readNumEntry('par', 3));
			}

			this.resetHoleScores();
			this.updateShowInfo();

			// this is from shotDone()
			this.curBall().setVisible(true);
			this.putter.setOrigin(this.curBall().x(), this.curBall().y());
			this.updateMouse();

			this.ballStateList.canUndo = false;

			this.curBall().collisionDetect(oldx, oldy);
		}

		this.unPause();
	}

	showInfo() {
		const text = `Hole ${this.curHole}: par ${this.holeInfo.par()}, maximum ${this.holeInfo.maxStrokes()} strokes`;
		this.infoText.setText(text);
		// I hate this text! Let's not show it
		this.emit('newStatusText', text);
	}

	async showInfoDlg(addDontShowAgain = false) {
		await this.info(`Course name: ${this.holeInfo.name()}\nCreated by ${this.holeInfo.author()}\n${this.highestHole} holes`, 'Course Information',
			addDontShowAgain ? this.holeInfo.name() + ' ' + this.holeInfo.author() : null);
	}

	hideInfo() {
		this.infoText.setText('');
		this.infoText.setVisible(false);
		this.emit('newStatusText', '');
	}

	openFile() {
		// (browser addition) items made from here on belong to this hole; see netstate.js
		this.holeSeqStart = lastSeq();
		this.holeGen++;
		for (const item of this.items) {
			if (item.isCanvasItem) {
				// sometimes info is still showing
				item.hideInfo();
				item.aboutToDie();
			}
			item.destroy();
		}
		this.items = [];
		this.extraMoveable = [];
		this.fastAdvancers = [];
		this.fastAdvancedExist = false;
		this.selectedItem = null;

		const cfg = this.cfg;
		// will tell basic course info
		cfg.setGroup('0-course@-50,-50');
		this.holeInfo.setAuthor(cfg.readEntry('author', this.holeInfo.author()));
		this.holeInfo.setName(cfg.readEntry('Name', cfg.readEntry('name', this.holeInfo.name())));
		this.holeInfo.setUntranslatedName(cfg.readEntryUntranslated('Name', cfg.readEntry('name', this.holeInfo.untranslatedName())));
		this.emit('titleChanged', this.holeInfo.name());

		cfg.setGroup(`${this.curHole}-hole@-50,-50|0`);
		const curPar = cfg.readNumEntry('par', 3);
		this.holeInfo.setPar(curPar);
		this.holeInfo.borderWallsChanged(cfg.readBoolEntry('borderWalls', this.holeInfo.borderWalls()));
		this.holeInfo.setMaxStrokes(cfg.readNumEntry('maxstrokes', 10));
		const hasFinalLoad = cfg.readBoolEntry('hasFinalLoad', true);

		const missingPlugins = [];
		const groups = cfg.groupList();

		let numItems = 0;
		let _highestHole = 0;

		for (const g of groups) {
			// [<holeNum>-<name>@<x>,<y>|<id>]
			cfg.setGroup(g);
			const dashIndex = g.indexOf('-');
			const holeNum = parseInt(g.substring(0, dashIndex), 10) || 0;
			if (holeNum > _highestHole) _highestHole = holeNum;

			const atIndex = g.indexOf('@');
			const name = g.substring(dashIndex + 1, atIndex);

			if (holeNum !== this.curHole) {
				// if we've had one, break, cause list is sorted; erps, no, cause we need to know highest hole!
				if (numItems && !this.recalcHighestHole) break;
				continue;
			}
			numItems++;

			const commaIndex = g.indexOf(',', atIndex);
			const pipeIndex = g.indexOf('|');
			const x = parseInt(g.substring(atIndex + 1, commaIndex), 10) || 0;
			const y = parseInt(g.substring(commaIndex + 1, pipeIndex < 0 ? g.length : pipeIndex), 10) || 0;

			// will tell where ball is
			if (name === 'ball') {
				for (const p of this.players) p.ball().move(x, y);
				this.whiteBall.move(x, y);
				continue;
			}

			const id = pipeIndex < 0 ? 0 : (parseInt(g.substring(pipeIndex + 1), 10) || 0);

			let loaded = false;
			for (const obj of OBJECTS) {
				if (name !== obj._name) continue;
				const newItem = obj.make(this.course);
				this.items.push(newItem);

				newItem.setId(id);
				newItem.setGame(this);
				newItem.editModeChanged(this.editing);
				newItem.setTypeName(obj._name);
				if (newItem instanceof Ball) newItem.setName(obj._name);
				this.addItemsToMoveableList(newItem.moveableItems());
				if (newItem.fastAdvance()) this.addItemToFastAdvancersList(newItem);

				newItem.move(x, y);
				newItem.firstMove(x, y);

				newItem.setVisible(true);

				// make things actually show
				if (!hasFinalLoad) {
					cfg.setGroup(makeGroup(id, this.curHole, newItem.typeName(), x, y));
					newItem.load(cfg);
				}

				loaded = true;
				break;
			}

			if (!loaded && name !== 'hole' && !missingPlugins.includes(name)) missingPlugins.push(name);
		}

		if (missingPlugins.length) this.emit('missingPlugins', missingPlugins, `${this.holeInfo.untranslatedName()}${this.curHole} warning`);

		this.lastDelId = -1;

		// if it's the first hole let's not
		if (!numItems && this.curHole > 1 && !this.addingNewHole && this.curHole >= _highestHole) {
			// we're done, let's quit
			this.curHole--;
			this.pause();
			this.roundOver = true;
			this.emit('holesDone');

			// tidy things up
			this.setBorderWalls(false);
			this.clearHole();
			this.setModified(false);
			for (const p of this.players) p.ball().setVisible(false);
			return;
		}

		// do it down here; if !hasFinalLoad, do it up there!
		if (hasFinalLoad) {
			const todo = [];
			for (const item of this.items) {
				if (item.loadLast()) todo.push(item);
				else {
					cfg.setGroup(makeGroup(item.curId(), this.curHole, item.typeName(), ti(item.x()), ti(item.y())));
					item.load(cfg);
				}
			}
			for (const item of todo) {
				cfg.setGroup(makeGroup(item.curId(), this.curHole, item.typeName(), ti(item.x()), ti(item.y())));
				item.load(cfg);
			}
		}

		for (const item of this.items) if (item.isCanvasItem) item.updateZ();

		if (this.curHole > _highestHole) _highestHole = this.curHole;

		if (this.recalcHighestHole) {
			this.highestHole = _highestHole;
			this.recalcHighestHole = false;
			this.emit('largestHole', this.highestHole);
		}

		if (this.curHole === 1 && this.filename && !this.infoShown) this.infoShown = true;

		this.setModified(false);
		this.course.update();
		this.holeLoadCount = (this.holeLoadCount || 0) + 1;
		this.splash = null;
		this.emit('holeLoaded');
	}

	addItemsToMoveableList(list) { for (const i of list) this.extraMoveable.push(i); }
	addItemToFastAdvancersList(item) {
		this.fastAdvancers.push(item);
		this.fastAdvancedExist = this.fastAdvancers.length > 0;
	}

	addNewObject(obj) {
		const newItem = obj.make(this.course);
		this.items.push(newItem);
		newItem.setVisible(true);

		// we need to find a number that isn't taken
		let i = this.lastDelId > 0 ? this.lastDelId : this.items.length - 30;
		if (i <= 0) i = 0;
		for (;; ++i) {
			if (!this.items.some((it) => it.isCanvasItem && it.curId() === i)) break;
		}
		newItem.setId(i);
		newItem.setGame(this);

		if (this.m_showInfo) newItem.showInfo();
		else newItem.hideInfo();

		newItem.editModeChanged(this.editing);
		newItem.setTypeName(obj._name);
		if (newItem instanceof Ball) newItem.setName(obj._name);
		this.addItemsToMoveableList(newItem.moveableItems());
		if (newItem.fastAdvance()) this.addItemToFastAdvancersList(newItem);

		newItem.move(this.width / 2 - 18, this.height / 2 - 18);

		if (this.selectedItem) newItem.selectedItem(this.selectedItem);

		this.setModified(true);
		this.commitEdit();
		return newItem;
	}

	// returns whether it was a cancel
	async askSave(noMoreChances) {
		if (!this.modified) return false;
		const result = this.host.warningYesNoCancel
			? await this.host.warningYesNoCancel('There are unsaved changes to current hole. Save them?', 'Unsaved Changes', 'Save', noMoreChances ? 'Discard' : 'Save Later', noMoreChances ? 'DiscardAsk' : 'SaveAsk')
			: 'no';
		switch (result) {
			case 'yes':
				await this.save();
			// fallthrough
			case 'no':
				return false;
			case 'cancel':
				return true;
		}
		return false;
	}

	async addNewHole() {
		this.strictBroken = true;
		if (await this.askSave(true)) return;
		// either it's already false because it was saved by askSave(), or the user pressed the 'discard' button
		this.setModified(false);

		this.addingNewHole = true;
		this.curHole = this.highestHole;
		this.recalcHighestHole = true;
		await this.startNextHole();
		this.addingNewHole = false;
		this.emit('currentHole', this.curHole);

		// make sure even the current player isn't showing
		for (const p of this.players) p.ball().setVisible(false);

		this.whiteBall.setVisible(this.editing);
		this.highlighter.setVisible(false);
		this.putter.setVisible(!this.editing);
		this.inPlay = false;

		// add default objects
		for (const obj of OBJECTS) if (obj.addOnNewHole) this.addNewObject(obj);

		await this.save();
	}

	// kantan deshou ;-)
	async resetHole() {
		this.strictBroken = true;
		if (await this.askSave(true)) return;
		this.setModified(false);
		this.curHole--;
		await this.startNextHole();
		this.resetHoleScores();
	}

	resetHoleScores() {
		for (const p of this.players) {
			p.resetScore(this.curHole);
			this.emit('scoreChanged', p.id(), this.curHole, 0);
		}
	}

	clearHole() {
		this.holeGen++;
		for (const item of this.items) {
			if (item.isCanvasItem) item.aboutToDie();
			item.destroy();
		}
		this.items = [];
		this.emit('newSelectedItem', this.holeInfo);

		// add default objects (one step to undo, with the clearing)
		this.batchEdit = true;
		try { for (const obj of OBJECTS) if (obj.addOnNewHole) this.addNewObject(obj); } finally { this.batchEdit = false; }

		this.setModified(true);
		this.commitEdit();
	}

	async switchHole(hole) {
		if (this.inPlay) return;
		if (hole < 1 || hole > this.highestHole) return;
		this.strictBroken = true;

		const wasEditing = this.editing;
		if (this.editing) this.toggleEditMode();

		if (await this.askSave(true)) return;
		this.setModified(false);

		this.curHole = hole;
		await this.resetHole();

		if (wasEditing) this.toggleEditMode();
	}

	nextHole() { return this.switchHole(this.curHole + 1); }
	prevHole() { return this.switchHole(this.curHole - 1); }
	firstHole() { return this.switchHole(1); }
	lastHole() { return this.switchHole(this.highestHole); }
	randHole() {
		const newHole = 1 + ti(Math.random() * (this.highestHole - 1));
		return this.switchHole(newHole);
	}

	async save() {
		if (this.host.beforeSave && !(await this.host.beforeSave(this))) return false;

		this.emit('parChanged', this.curHole, this.holeInfo.par());
		this.emit('titleChanged', this.holeInfo.name());

		this.writeHole(this.cfg, true);

		if (this.host.sync) await this.host.sync(this, this.cfg.toString());

		this.setModified(false);
		if (this.editing) this.resetEditHistory(); // a fresh start, with nothing to undo past the save
		return true;
	}

	// Write the current hole into `cfg` (Kolf's save, split out so the editor can
	// also take undo snapshots). `clean` lets wall ends settle onto each other.
	writeHole(cfg, clean) {
		// we use this bool for optimization in openFile().
		let hasFinalLoad = false;
		this.fastAdvancedExist = false;

		for (const item of this.items) {
			if (item.isCanvasItem) {
				item.aboutToSave();
				if (item.loadLast()) hasFinalLoad = true;
			}
		}

		// wipe out all groups from this hole
		for (const g of cfg.groupList()) {
			const holeNum = parseInt(g.substring(0, g.indexOf('-')), 10);
			if (holeNum === this.curHole) cfg.deleteGroup(g);
		}
		for (const item of this.items) {
			if (item.isCanvasItem) {
				if (clean) item.clean();
				cfg.setGroup(makeGroup(item.curId(), this.curHole, item.typeName(), ti(item.x()), ti(item.y())));
				item.save(cfg);
			}
		}

		// save where ball starts (whiteBall tells all)
		cfg.setGroup(`${this.curHole}-ball@${ti(this.whiteBall.x())},${ti(this.whiteBall.y())}`);
		cfg.writeEntry('dummykey', true);

		cfg.setGroup('0-course@-50,-50');
		cfg.writeEntry('author', this.holeInfo.author());
		cfg.writeEntry('Name', this.holeInfo.untranslatedName());

		// save hole info
		cfg.setGroup(`${this.curHole}-hole@-50,-50|0`);
		cfg.writeEntry('par', this.holeInfo.par());
		cfg.writeEntry('maxstrokes', this.holeInfo.maxStrokes());
		cfg.writeEntry('borderWalls', this.holeInfo.borderWalls());
		cfg.writeEntry('hasFinalLoad', hasFinalLoad);

		for (const item of this.items) if (item.isCanvasItem) item.savingDone();
		this.fastAdvancedExist = this.fastAdvancers.length > 0;

	}

	toggleEditMode() {
		this.strictBroken = true;
		this.moving = false;
		this.selectedItem = null;

		this.editing = !this.editing;

		if (this.editing) {
			this.emit('editingStarted');
			this.emit('newSelectedItem', this.holeInfo);
		} else {
			clearTimeout(this.editTimer);
			this.editTimer = null;
			this.undoStack = this.redoStack = null;
			this.emit('undoChanged');
			this.emit('editingEnded');
			this.emit('cursor', 'default');
		}

		// alert our items
		for (const item of this.items) if (item.isCanvasItem) item.editModeChanged(this.editing);

		for (let idx = 0; idx < this.players.length; idx++) {
			const b = this.players[idx].ball();
			// curplayer shouldn't be hidden no matter what
			if (b.beginningOfHole() && idx !== this.curPlayerIdx) b.setVisible(false);
			else b.setVisible(!this.editing);
		}

		this.whiteBall.setVisible(this.editing);
		this.highlighter.setVisible(false);

		// shouldn't see putter whilst editing
		this.putter.setVisible(!this.editing);

		this.inPlay = false;
		if (this.editing) this.resetEditHistory();
	}

	// Kolf 1.1 computed `vol` but never applied it (KVolumeControl was commented
	// out in 2002); the browser host shapes each sound from `opts` ({ speed, x })
	// instead.
	playSound(file, vol = 1, opts = {}) {
		if (vol > 1) vol = 1;
		else if (vol <= 0.01) return;
		if (opts.x === undefined && this.curBall()) opts = { ...opts, x: this.curBall().x() };
		if (this.onSound) this.onSound(file, vol, opts);
		if (!this.m_sound) return;
		if (this.host.playSound) this.host.playSound(file, vol, opts);
	}

	allPlayersDone() {
		for (const p of this.players) if (p.ball().curState() !== BallState.Holed) return false;
		return true;
	}

	setBorderWalls(showing) {
		for (const w of this.borderWalls) w.setVisible(showing);
	}

	setUseAdvancedPutting(yes) {
		this.m_useAdvancedPutting = yes;
		// increase maxStrength in advanced putting mode
		this.maxStrength = yes ? 65 : 55;
	}

	setShowGuideLine(yes) { this.putter.setShowGuideLine(yes); }
	setSound(yes) { this.m_sound = yes; }

	static courseInfo(text) {
		const cfg = typeof text === 'string' ? new KConfig(text) : text;
		cfg.setGroup('0-course@-50,-50');
		const info = { author: 'Course Author', name: 'Course Name', untranslatedName: 'Course Name', holes: 0, par: 0 };
		info.author = cfg.readEntry('author', info.author);
		info.name = cfg.readEntry('Name', cfg.readEntry('name', info.name));
		info.untranslatedName = info.name;
		let hole = 1, par = 0;
		while (hole < 1000) {
			const group = `${hole}-hole@-50,-50|0`;
			if (!cfg.hasGroup(group)) { hole--; break; }
			cfg.setGroup(group);
			par += cfg.readNumEntry('par', 3);
			hole++;
		}
		info.par = par;
		info.holes = hole;
		return info;
	}

	parForHole(h) {
		this.cfg.setGroup(`${h}-hole@-50,-50|0`);
		return this.cfg.readNumEntry('par', 3);
	}

	// items in draw order (z ascending)
	drawList() {
		const l = [];
		for (const i of this.course.items) if (i._vis) l.push(i);
		l.sort((a, b) => (a._z - b._z) || (a.seq - b.seq));
		return l;
	}
}
