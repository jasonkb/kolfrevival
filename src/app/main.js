// Port of Kolf's main window (kolf.cpp / kolfui.rc) plus app bootstrap.

import assets from './assets.gen.js';
import {
	h, Action, MenuBar, ToolBar, popupMenu, icon, isDialogOpen, setToastSink, information, informationList, sorry, warningYesNoCancel,
	comboBoxDialog, getText, notifyResetAll, toast, questionYesNo, dialog, closeAllPopups, errorBox,
} from './ui.js';
import { GameView, renderThumbnail, renderGameTo } from './view.js';
import { buildPdf, drawPage, printWithBrowser, defaultPaper, defaultTitle, paperSizes } from './print.js';
import { Raster } from '../engine/raster.js';
import { ShotRecorder, tagItems } from '../kolf/netstate.js';
import { FramePlayer } from './replay.js';
import { NetMatch, waitingRoom, createMatch, lastMatchId, STALE_GAME_MS, codeFromUrl, forgetUrlCode } from './net.js';
import { ScoreBoard } from './scoreboard.js';
import { Editor } from './editor.js';
import { newGameDialog, showHighScores, askScoreNames, isGenericName, pickSavedGame, aboutKolf, aboutKDE, handbook, showPlugins, importCourseFiles, validateCourseText, START_COLORS } from './dialogs.js';
import { courseText, infoFor, isReadOnlyRef, scoreKeyFor, invalidateInfo, PERSONAL, PERSONAL_REF } from './catalog.js';
import { getSettings, setSetting, putLocalCourse, newLocalId, getLocalCourse, putSavedGame, addLocalScore } from './storage.js';
import { initOnline, isOnline, canShare, shareCourse, unshareCourse, submitScores, onlineState, onlineWhere } from './online.js';
import { unlockAudio, playSound, playTurnChime } from './sound.js';
import { TurnCue } from './turncue.js';
import { PuttBar } from './puttbar.js';
import { registerPixmap } from '../kolf/pixmaps.js';
import { setTextMeasurer } from '../engine/qcanvas.js';
import { measureTextPx } from '../engine/raster.js';
import { KolfGame, Player, OBJECTS } from '../kolf/game.js';
import { KConfig } from '../engine/kconfig.js';
import { parseColor, colorName, Qt } from '../engine/qcolor.js';

// the part of the window under the course, with one player's scoreboard in it
const SCOREBOARD_HEIGHT = 71.5;
const TUTORIAL_REF = 'builtin:tutorial.kolf';

setTextMeasurer((text, font) => {
	const m = measureTextPx(text, font);
	return { w: m.w, h: m.h };
});

async function loadImage(url) {
	const img = new Image();
	img.src = url;
	await img.decode();
	const c = document.createElement('canvas');
	c.width = img.naturalWidth; c.height = img.naturalHeight;
	const ctx = c.getContext('2d', { willReadFrequently: true });
	ctx.drawImage(img, 0, 0);
	const d = ctx.getImageData(0, 0, c.width, c.height);
	return { w: c.width, h: c.height, data: d.data };
}

const isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);

class Kolf {
	constructor(root) {
		this.root = root;
		this.competition = false;
		this.game = null;
		this.editor = null;
		this.spacer = null;
		this.scoreboard = null;
		this.isTutorial = false;
		this.courseRef = null;
		this.loadedGameName = null;
		this.title = '';
		this.courseModified = false;
		this.settings = getSettings();
		this.tempStatusBarText = '';

		this.view = new GameView();
		this.view.onUserGesture = () => unlockAudio();
		this.view.canvas.addEventListener('pointerdown', () => { if (this.turnCue) this.turnCue.dismiss(); }, true);
		this.view.canvas.addEventListener('pointermove', (e) => {
			if (this.turnCue && e.pointerType === 'mouse') this.turnCue.aiming(Math.hypot(e.movementX || 0, e.movementY || 0));
		});
		this.view.canvas.addEventListener('pointerdown', (e) => { if (this.replayer) { e.stopImmediatePropagation(); this.stopReplay(); } }, true);

		// (browser) the mouse aims and putts from the desktop round Kolf's window too,
		// as if over the course (a press there is caught by the course, like one on
		// it), but for a press that only closes an open menu
		const onDesktop = (e) => e.pointerType === 'mouse' && (e.target === document.documentElement || e.target === document.body || (e.target.classList && e.target.classList.contains('desktop')));
		const playing = () => this.game && !this.game.isEditing() && !document.querySelector('.popup');
		document.addEventListener('pointermove', (e) => { if (onDesktop(e) && playing()) this.view.pointerMoveFrom(e); });
		document.addEventListener('pointerdown', (e) => {
			if (!onDesktop(e) || e.button !== 0 || !playing()) return;
			if (this.replayer) { this.stopReplay(); return; }
			if (this.turnCue) this.turnCue.dismiss();
			this.view.pointerDownFrom(e);
		}, true);

		this.initGUI();
		this.buildLayout();
		this.applyZoom();
		addEventListener('resize', () => this.applyZoom());

		this.closeGame(true);
		this.loop();
	}

	// ------------------------------------------------------------ actions
	act(opts) {
		const a = new Action(opts);
		if (opts.shortcut) {
			a.shortcutText = isMac && opts.macShortcut ? opts.macShortcut : opts.shortcut.replace('Ctrl', isMac ? '⌘' : 'Ctrl');
		}
		this.actions.push(a);
		return a;
	}

	initGUI() {
		this.actions = [];
		const g = () => this.game;
		this.newAction = this.act({ text: '&New...', icon: 'document-new', shortcut: 'Ctrl+N', onTrigger: () => this.newGame() });
		this.endAction = this.act({ text: '&End Game', icon: 'window-close', shortcut: 'Ctrl+End', onTrigger: () => this.closeGame() });
		this.quitAction = this.act({ text: '&Quit', icon: 'application-exit', shortcut: 'Ctrl+Q', onTrigger: () => this.closeGame() });
		this.saveAction = this.act({ text: 'Save &Course', icon: 'document-save', shortcut: 'Ctrl+S', onTrigger: () => this.save() });
		this.saveAsAction = this.act({ text: 'Save &Course As...', icon: 'document-save-as', onTrigger: () => this.saveAs() });
		this.saveGameAction = this.act({ text: '&Save Game', onTrigger: () => this.saveGame() });
		this.saveGameAsAction = this.act({ text: '&Save Game As...', onTrigger: () => this.saveGameAs() });
		this.playOnlineAction = this.act({ text: 'Play &Online...', icon: 'goto', onTrigger: () => this.playOnline() });
		this.loadGameAction = this.act({ text: 'Load Saved Game...', icon: 'document-open', shortcut: 'Ctrl+O', onTrigger: () => this.loadGame() });
		this.printAction = this.act({ text: '&Print...', icon: 'document-print', shortcut: 'Ctrl+P', onTrigger: () => this.print() });
		this.highScoreAction = this.act({ text: 'Show &High Scores', shortcut: 'Ctrl+H', onTrigger: () => this.showHighScores() });
		this.shareAction = this.act({ text: 'S&hare Course Online...', icon: 'fileexport', onTrigger: () => this.shareCourse() });
		this.exportAction = this.act({ text: 'E&xport Course File...', icon: 'fileexport', onTrigger: () => this.exportCourse() });
		this.importAction = this.act({ text: '&Import Course Files...', icon: 'fileimport', onTrigger: () => this.importCourses() });

		this.editingAction = this.act({ text: '&Edit', icon: 'pencil', shortcut: 'Ctrl+E', checkable: true, onTrigger: () => g() && g().toggleEditMode() });
		this.newHoleAction = this.act({ text: '&New', icon: 'document-new', shortcut: 'Ctrl+Shift+N', onTrigger: () => g() && g().addNewHole() });
		this.clearHoleAction = this.act({ text: '&Clear', icon: 'locationbar_erase', shortcut: 'Ctrl+Delete', onTrigger: () => g() && g().clearHole() });
		this.resetHoleAction = this.act({ text: '&Reset', shortcut: 'Ctrl+R', macShortcut: '⌃R', onTrigger: () => g() && g().resetHole() });
		this.undoEditAction = this.act({ text: 'U&ndo Edit', icon: 'edit-undo', shortcut: 'Ctrl+Z', onTrigger: () => g() && g().undoEdit() });
		this.redoEditAction = this.act({ text: 'Re&do Edit', icon: 'edit-redo', shortcut: 'Ctrl+Shift+Z', onTrigger: () => g() && g().redoEdit() });
		this.undoEditAction.setEnabled(false);
		this.redoEditAction.setEnabled(false);
		this.undoShotAction = this.act({ text: '&Undo Shot', icon: 'edit-undo', shortcut: 'Ctrl+Z', onTrigger: () => g() && g().undoShot() });
		this.replayAction = this.act({ text: '&Replay Shot', icon: 'reload', onTrigger: () => this.replayShot() });
		this.replayAction.setEnabled(false);

		this.nextAction = this.act({ text: '&Next Hole', icon: 'forward', shortcut: 'Alt+Right', onTrigger: () => g() && g().nextHole() });
		this.prevAction = this.act({ text: '&Previous Hole', icon: 'back', shortcut: 'Alt+Left', onTrigger: () => g() && g().prevHole() });
		this.firstAction = this.act({ text: '&First Hole', icon: 'go-home', shortcut: 'Ctrl+Home', onTrigger: () => g() && g().firstHole() });
		this.lastAction = this.act({ text: '&Last Hole', shortcut: 'Ctrl+Shift+End', onTrigger: () => g() && g().lastHole() });
		this.randAction = this.act({ text: '&Random Hole', icon: 'goto', onTrigger: () => g() && g().randHole() });

		const s = this.settings;
		this.useMouseAction = this.act({ text: 'Enable &Mouse for Moving Putter', checkedText: 'Disable &Mouse for Moving Putter', checkable: true, checked: s.useMouse,
			onToggle: (y) => { setSetting('useMouse', y); if (g()) g().setUseMouse(y); } });
		this.useAdvancedPuttingAction = this.act({ text: 'Enable &Advanced Putting', checkedText: 'Disable &Advanced Putting', checkable: true, checked: s.useAdvancedPutting,
			onToggle: (y) => { setSetting('useAdvancedPutting', y); if (g()) g().setUseAdvancedPutting(y); } });
		this.showInfoAction = this.act({ text: 'Show &Info', checkedText: 'Hide &Info', icon: 'info', shortcut: 'Ctrl+I', checkable: true, checked: s.showInfo,
			onToggle: (y) => { setSetting('showInfo', y); if (g()) g().setShowInfo(y); } });
		this.showGuideLineAction = this.act({ text: 'Show Putter &Guideline', checkedText: 'Hide Putter &Guideline', checkable: true, checked: s.showGuideLine,
			onToggle: (y) => { setSetting('showGuideLine', y); if (g()) g().setShowGuideLine(y); } });
		this.soundAction = this.act({ text: 'Play &Sounds', checkable: true, checked: s.sound,
			onToggle: (y) => { setSetting('sound', y); if (g()) g().setSound(y); if (y) unlockAudio(); } });
		this.enableAllAction = this.act({ text: 'Enable All Dialog Boxes', onTrigger: () => { notifyResetAll(); toast('All dialog boxes will be shown again.'); } });
		this.reloadPluginsAction = this.act({ text: '&Reload Plugins', onTrigger: () => toast('Plugins reloaded.') });
		this.showPluginsAction = this.act({ text: 'Show &Plugins', onTrigger: () => showPlugins(OBJECTS) });

		this.aboutAction = this.act({ text: '&About Course', onTrigger: () => g() && g().showInfoDlg() });
		this.tutorialAction = this.act({ text: '&Tutorial', onTrigger: () => this.tutorial() });
		this.handbookAction = this.act({ text: 'Kolf &Handbook', icon: 'help', shortcut: 'F1', onTrigger: () => handbook() });
		this.aboutKolfAction = this.act({ text: '&About Kolf', icon: 'help-about', onTrigger: () => aboutKolf() });
		this.aboutKDEAction = this.act({ text: 'About &KDE', icon: 'about_kde', onTrigger: () => aboutKDE() });

		this.zoomActions = ['auto', 1, 1.5, 2, 3].map((z) => this.act({
			text: z === 'auto' ? '&Fit to Window' : `${z * 100}%`, checkable: true, checked: String(this.settings.zoom) === String(z),
			onToggle: () => { this.settings.zoom = z; setSetting('zoom', z); for (const a of this.zoomActions) a.setChecked(a === this.zoomActions.find((x) => x.zoom === z)); this.applyZoom(); },
		}));
		['auto', 1, 1.5, 2, 3].forEach((z, i) => { this.zoomActions[i].zoom = z; });
		for (const a of this.zoomActions) a.setChecked(String(a.zoom) === String(this.settings.zoom));

		this.holeItems = [];
		const switchHoleMenu = { text: 'Switch to Hole', list: () => this.holeItems.length ? this.holeItems.map((n) => new Action({
			text: String(n), checkable: true, checked: this.game && this.game.currentHole() === n, enabled: this.holeAction.enabled,
			onTrigger: () => this.game && this.game.switchHole(n),
		})) : [new Action({ text: '(none)', enabled: false })] };
		this.holeAction = this.act({ text: 'Switch to Hole' });

		this.menubar = new MenuBar([
			{ text: '&Game', items: () => [this.newAction, this.playOnlineAction, this.loadGameAction, '-', this.saveAction, this.saveAsAction, this.saveGameAction, this.saveGameAsAction, '-', this.printAction, '-', this.shareAction, this.exportAction, this.importAction, '-', this.endAction, '-', this.highScoreAction, '-', this.aboutAction, '-', this.quitAction] },
			{ text: 'Ho&le', items: () => [this.editingAction, ...(this.game && this.game.isEditing() ? [this.undoEditAction, this.redoEditAction] : []), '-', this.newHoleAction, this.clearHoleAction, '-', this.resetHoleAction, '-', this.showInfoAction, this.undoShotAction, this.replayAction] },
			{ text: '&Go', items: () => [switchHoleMenu, '-', this.nextAction, this.prevAction, this.firstAction, this.lastAction, '-', this.randAction] },
			{ text: '&Settings', items: () => [this.useMouseAction, this.useAdvancedPuttingAction, this.showGuideLineAction, this.soundAction, '-', { text: '&Zoom', items: this.zoomActions }, '-', this.enableAllAction, '-', this.reloadPluginsAction, this.showPluginsAction] },
			{ text: '&Help', items: () => [this.handbookAction, '-', this.tutorialAction, '-', this.aboutKolfAction, this.aboutKDEAction] },
		]);

		this.toolbar = new ToolBar();
		this.toolbar.addAction(this.newAction);
		this.toolbar.addAction(this.saveAction);
		this.toolbar.addSeparator();
		this.toolbar.addAction(this.endAction);
		this.toolbar.addSeparator();
		this.toolbar.addAction(this.showInfoAction);
		this.toolbar.addAction(this.undoShotAction);
		this.toolbar.addAction(this.editingAction);
		this.toolbar.addSeparator();
		this.toolbar.addAction(this.prevAction);
		this.toolbar.addAction(this.nextAction);
		this.toolbar.addSeparator();
		this.holeCombo = h('select', { class: 'kcombo', title: 'Switch to Hole', 'aria-label': 'Switch to Hole' });
		this.holeCombo.addEventListener('change', () => {
			const n = Number(this.holeCombo.value);
			if (this.game && n) this.game.switchHole(n);
			this.view.canvas.focus();
		});
		this.holeAction.listeners.add(() => { this.holeCombo.disabled = !this.holeAction.enabled; });
		this.toolbar.addWidget(h('span', { class: 'tb-label', text: 'Hole:' }));
		this.toolbar.addWidget(this.holeCombo);
		// katz-brown.com: the one thing Kolf didn't have, a link to Jason's résumé
		if (PERSONAL && PERSONAL.resume) {
			this.toolbar.addWidget(h('a', { class: 'tb-btn tb-text', href: PERSONAL.resume, target: '_blank', rel: 'noopener', title: 'Jason’s résumé (opens in a new tab)' }, 'Jason’s résumé'));
		}

		document.addEventListener('keydown', (e) => this.onKeyDown(e));
		document.addEventListener('keyup', (e) => this.onKeyUp(e));
		addEventListener('beforeunload', (e) => {
			if (this.game && this.game.modified) { e.preventDefault(); e.returnValue = ''; }
		});
	}

	buildLayout() {
		this.captionEl = h('span', { class: 'cap', text: 'Kolf' });
		const titlebar = h('div', { class: 'kwin-title' },
			h('img', { src: assets.pics['hi16-app-kolf'], alt: '' }),
			this.captionEl,
			h('span', { class: 'kwin-btn', title: 'Kolf' }, h('img', { src: assets.pics['hi16-app-kolf'], alt: '', style: { width: '12px', height: '12px' } })));
		this.lower = h('div', { class: 'lower' });
		this.statusMsg = h('span', { class: 'msg', role: 'status', 'aria-live': 'polite' });
		this.onlineEl = h('span', { class: 'online', title: '' });
		// brief notes ("Course saved.") show here for a few seconds, like KStatusBar::message(text, ms)
		this.statusNote = h('span', { class: 'msg note', role: 'status', 'aria-live': 'polite', hidden: true });
		// katz-brown.com: after the water drops your ball out for you, the other ways out of it
		const splashLink = (text, how) => {
			const a = h('button', { class: 'linkbtn', type: 'button', text });
			a.addEventListener('click', () => { if (this.game) this.game.retakeSplash(how); this.view.canvas.focus({ preventScroll: true }); });
			return a;
		};
		this.splashText = h('span');
		this.splashRehit = splashLink('Rehit from where you putted', 'rehit');
		this.splashDrop = splashLink('Drop again now', 'drop');
		this.splashEl = h('span', { class: 'splash', hidden: true }, this.splashText, this.splashRehit, this.splashDrop);
		this.statusbar = h('div', { class: 'statusbar' }, this.statusMsg, this.statusNote, this.splashEl, this.onlineEl, h('span', { class: 'grip' }));
		setToastSink((text, ms) => {
			this.statusNote.textContent = text;
			this.statusNote.hidden = false;
			this.statusMsg.hidden = true;
			clearTimeout(this.statusNoteTimer);
			this.statusNoteTimer = setTimeout(() => { this.statusNote.hidden = true; this.statusMsg.hidden = false; }, ms);
		});
		this.turnCue = this.turnCue || new TurnCue(this.view.canvas);
		const holder = h('div', { class: 'game-holder' }, h('div', { class: 'course-frame' }, this.view.canvas, this.turnCue.canvas));
		this.puttBar = this.puttBar || new PuttBar(this);
		this.view.aimOnly = () => this.puttBar.aimOnly;
		this.view.onTouch = () => this.puttBar.noticeTouch();
		this.central = h('div', { class: 'central' }, holder, this.puttBar.el, this.lower);
		this.kwin = h('div', { class: 'kwin' }, titlebar,
			h('div', { class: 'kwin-body' }, this.menubar.el, this.toolbar.el, this.central, this.statusbar));
		this.root.replaceChildren(h('div', { class: 'desktop' }, this.kwin));
		// what's around the course changes height (the intro's buttons, a scoreboard,
		// the editor, a toolbar wrapping): fit the course again, so the window never
		// runs past the bottom of the browser's
		if (window.ResizeObserver) {
			const heights = new Map();
			const ro = new ResizeObserver((entries) => {
				let changed = false;
				for (const e of entries) {
					const hgt = Math.round(e.contentRect.height);
					if (heights.get(e.target) !== hgt) { heights.set(e.target, hgt); changed = true; }
				}
				if (changed) this.applyZoom();
			});
			for (const el of [this.menubar.el, this.toolbar.el, this.puttBar.el, this.lower, this.statusbar]) ro.observe(el);
		}
		this.updateOnlineIndicator();
	}

	updateOnlineIndicator() {
		const st = onlineState();
		this.onlineEl.replaceChildren();
		if (st.mode === 'none') {
			this.onlineEl.append(h('span', { class: 'online-dot off' }), 'Offline');
			this.onlineEl.title = `Course sharing, online play and global high scores work ${onlineWhere()}.`;
		} else {
			this.onlineEl.append(h('span', { class: 'online-dot' }), st.readOnly ? 'Online (view only)' : 'Online');
			this.onlineEl.title = st.readOnly ? 'You can play shared courses; sharing needs edit access to this page.' : 'Shared courses and global high scores are available.';
		}
	}

	applyZoom() {
		let z = this.settings.zoom;
		const dpr = window.devicePixelRatio || 1;
		if (z === 'auto' || !z) {
			// as big as the window allows: what's around the course (menus, toolbar,
			// scoreboard or editor, status bar) measured as it stands
			const small = innerWidth <= 520;
			const availW = Math.min(innerWidth, document.documentElement.clientWidth || innerWidth) - (small ? 12 : 48);
			if (this.scoreboard) this.scoreboard.fit();
			// (the intro's buttons are shorter than a scoreboard: leave room for one all the
			// same, so the course doesn't change size between the intro and a round)
			const spare = Math.max(0, SCOREBOARD_HEIGHT - this.lower.getBoundingClientRect().height);
			const kh = this.kwin.getBoundingClientRect().height + spare, ch = this.view.canvas.getBoundingClientRect().height;
			const chrome = kh && ch ? kh - ch + (small ? 0 : 42) : (this.game && this.game.isEditing() ? 330 : 250);
			const availH = innerHeight - chrome;
			const fit = Math.max(0.5, Math.min(availW / 420, Math.max(availH, 300) / 420, 3));
			// a whole number of screen pixels across
			z = Math.floor(fit * 420 * dpr) / (420 * dpr);
		}
		this.view.setZoom(Number(z));
		this.kwin.style.width = '';
	}

	loop() {
		if (new URLSearchParams(location.search).has('noloop')) return;
		let last = performance.now();
		const frame = (now) => {
			let dt = now - last;
			last = now;
			if (dt > 100) dt = 100; // tab was hidden or the machine hiccuped
			const g = this.game || this.spacer;
			if (g) {
				g.clock.advanceTo(g.clock.now + dt);
				if (this.replayer) this.replayer.tick(dt);
				if (this.net && g === this.game) this.net.frame(dt);
				this.view.render();
				if (this.turnCue) this.turnCue.update(this);
				if (this.puttBar) this.puttBar.update();
			}
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}

	// ------------------------------------------------------------ keyboard
	onKeyDown(e) {
		if (isDialogOpen()) return;
		if (this.turnCue) this.turnCue.dismiss();
		if (e.key === 'Escape' && document.querySelector('.popup')) { closeAllPopups(); return; }
		if (this.replayer && (e.key === 'Escape' || e.key === ' ')) { e.preventDefault(); this.stopReplay(); return; }
		const t = e.target;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
		const k = e.key;
		// ⌘R (and ⌘⇧R) reloads the page, as the browser means it to; Reset is Control+R on a Mac
		if (e.metaKey && !e.ctrlKey && k.toLowerCase() === 'r') return;
		const ctrl = e.ctrlKey || e.metaKey;
		const sc = (ctrl ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey && (ctrl || e.altKey) ? 'Shift+' : '') + (k.length === 1 ? k.toUpperCase() : k.replace('Arrow', ''));
		const map = {
			'Ctrl+N': this.newAction, 'Ctrl+End': this.endAction, 'Ctrl+S': this.saveAction, 'Ctrl+O': this.loadGameAction, 'Ctrl+P': this.printAction, 'Ctrl+H': this.highScoreAction,
			'Ctrl+E': this.editingAction, 'Ctrl+Shift+N': this.newHoleAction, 'Ctrl+Delete': this.clearHoleAction, 'Ctrl+R': this.resetHoleAction,
			'Ctrl+Z': this.undoShotAction, 'Ctrl+I': this.showInfoAction, 'Alt+Right': this.nextAction, 'Alt+Left': this.prevAction,
			'Ctrl+Home': this.firstAction, 'Ctrl+Shift+End': this.lastAction, F1: this.handbookAction,
		};
		// while editing, Ctrl+Z undoes edits, and Ctrl+Shift+Z or Ctrl+Y redoes them
		if (this.game && this.game.isEditing()) {
			if (sc === 'Ctrl+Z') map[sc] = this.undoEditAction;
			if (sc === 'Ctrl+Shift+Z' || sc === 'Ctrl+Y') map[sc] = this.redoEditAction;
		}
		const a = map[sc];
		if (a) {
			e.preventDefault();
			if (!e.repeat) a.trigger();
			return;
		}
		if (ctrl || e.altKey || e.metaKey) return;
		const g = this.game;
		if (!g) return;
		if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Escape', 'Delete', 'Backspace'].includes(k)) e.preventDefault();
		if (k === ' ' || k === 'ArrowDown') unlockAudio();
		g.keyPress(e);
	}
	onKeyUp(e) {
		if (isDialogOpen()) return;
		const t = e.target;
		if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const g = this.game;
		if (!g) return;
		g.keyRelease(e);
	}

	// ------------------------------------------------------------ game lifecycle
	async startNewGame(opts) {
		// opts: { players: [{name,color,scores?}], competition, strictBroken, courseRef, text, firstHole }
		closeAllPopups();
		const text = opts.text;
		if (this.net && this.net !== opts.net) { this.net.leave(); this.net = null; }
		this.net = opts.net || null;
		this.stopReplay();
		this.closeStartOff();
		this.lastRec = null;
		this.gameOverShown = false;
		this.competition = !!opts.competition;
		this.courseRef = opts.courseRef ?? null;

		this.destroySpacer();
		if (this.game) { this.game.destroy(); this.game = null; }
		this.editingEnded();

		this.scoreboard = new ScoreBoard();
		this.lower.replaceChildren(this.scoreboard.el);

		const players = opts.players.map((p, i) => {
			const pl = new Player();
			pl.ball().setColor(p.color);
			pl.setName(p.name);
			pl.setId(i + 1);
			if (p.scores) pl.setScores(p.scores);
			return pl;
		});
		this.players = players;
		for (const p of players) this.scoreboard.newPlayer(p.name(), p.ball().color());

		const game = new KolfGame(players, text || '', { filename: this.courseRef, host: this.gameHost() });
		this.game = game;
		game.setStrict(this.competition);
		game.strictBroken = !!opts.strictBroken;
		game.golfRules = true; // farthest from the hole putts next; knocked-in balls are replaced
		game.newPhysics = true; // walls are solid (corners too) and balls collide as discs
		this.view.setGame(game);

		game.on('newHole', (par) => this.scoreboard.newHole(par));
		game.on('scoreChanged', (id, hole, score) => this.scoreboard.setScore(id, hole, score));
		game.on('parChanged', (hole, par) => this.scoreboard.parChanged(hole, par));
		game.on('modifiedChanged', (m) => this.updateModified(m));
		game.on('newPlayersTurn', (p) => this.newPlayersTurn(p));
		for (const ev of ['newPlayersTurn', 'splashRetaken', 'beforeShot', 'holeLoaded', 'editingStarted', 'editingEnded', 'scoreChanged']) game.on(ev, () => this.updateSplash());
		game.on('holesDone', () => this.gameOver());
		game.on('checkEditing', () => this.editingAction.setChecked(true));
		game.on('editingStarted', () => this.editingStarted());
		game.on('editingEnded', () => this.editingEnded());
		game.on('inPlayStart', () => this.inPlayStart());
		game.on('inPlayEnd', () => this.inPlayEnd());
		const maxText = (name) => `${name}'s score has reached the maximum for this hole.`;
		game.on('maxStrokesReached', (name) => { if (!(this.net && this.game === game)) sorry(maxText(name)); });
		// online, everyone hears it with the shot's result, and nobody is left with a box to close
		game.on('maxStrokesHit', (name) => {
			if (!(this.net && this.game === game)) return;
			toast(maxText(name), 4000);
			this.net.pendingNote = this.net.pendingNote ? this.net.pendingNote + ' ' + maxText(name) : maxText(name);
		});
		game.on('largestHole', (n) => { this.updateHoleMenu(n); this.scoreboard.setHoles(n); });
		game.on('titleChanged', (t) => this.titleChanged(t));
		game.on('newStatusText', (t) => this.newStatusText(t));
		game.on('currentHole', (n) => this.setCurrentHole(n));
		game.on('cursor', (c) => { this.view.canvas.style.cursor = c; });
		game.on('showInfoChanged', (y) => { if (this.showInfoAction.checked !== y) this.showInfoAction.setChecked(y); });
		game.on('missingPlugins', (list, name) => informationList('<http://katzbrown.com/kolf/Plugins/>\nThis hole uses the following plugins, which you do not have installed:', list, 'Information', name));
		game.on('newSelectedItem', (item) => { if (this.editor) this.editor.setItem(item); });
		game.on('undoChanged', () => { if (game === this.game) this.updateUndoEdit(); });

		// shot recording: Replay Shot, and the frames online watchers see
		const recorder = new ShotRecorder(game);
		this.recorder = recorder;
		game.on('holeLoaded', () => { tagItems(game); this.updateReplayAction(); });
		game.on('beforeShot', () => {
			this.stopReplay();
			recorder.start();
			if (this.net && this.game === game) this.net.onShotStart(recorder.rec);
		});
		game.onTick = (advanced) => { if (advanced && recorder.active) recorder.frame(); };
		game.onSound = (f, v, o) => recorder.sound(f, v, o);
		game.on('inPlayEnd', () => recorder.finish((r) => this.onShotRecorded(r, game)));
		if (this.net) this.net.attach(game);

		game.setUseMouse(this.useMouseAction.checked);
		game.setUseAdvancedPutting(this.useAdvancedPuttingAction.checked);
		game.setShowInfo(this.showInfoAction.checked);
		game.setShowGuideLine(this.showGuideLineAction.checked);
		game.setSound(this.soundAction.checked);

		this.setEditingEnabled(true);
		this.endAction.setEnabled(true);
		this.setHoleMovementEnabled(true);
		this.setHoleOtherEnabled(true);
		this.aboutAction.setEnabled(true);
		this.highScoreAction.setEnabled(true);
		this.saveAction.setEnabled(true);
		this.saveAsAction.setEnabled(true);
		this.saveGameAction.setEnabled(!this.net);
		this.saveGameAsAction.setEnabled(!this.net);
		this.shareAction.setEnabled(true);
		this.exportAction.setEnabled(true);
		this.printAction.setEnabled(true);

		this.clearHoleAction.setEnabled(false);
		this.newHoleAction.setEnabled(false);
		this.newAction.setEnabled(false);
		this.playOnlineAction.setEnabled(false);
		this.loadGameAction.setEnabled(false);
		this.tutorialAction.setEnabled(false);

		this.view.canvas.focus({ preventScroll: true });
		await game.startFirstHole(opts.firstHole || 1);
		if (this.net && this.game === game) this.net.updateControl();
		if (!text) {
			// "Create New": start on hole 1 the way Hole -> New would, ready to edit
			for (const obj of OBJECTS) if (obj.addOnNewHole) game.addNewObject(obj);
			game.toggleEditMode();
			this.editingAction.setChecked(true);
			this.updateHoleMenu(1);
			toast('New course: add objects from the list, then Game \u2192 Save Course.', 4500);
		}
		this.applyZoom();
	}

	gameHost() {
		return {
			information: (text, caption, dsa) => {
				// "X will start off.": the turn cue on the course says it now
				if (caption === 'New Hole' && this.turnCue) return Promise.resolve();
				const p = information(text, caption, dsa);
				// "X will start off." goes stale once play moves on; remember it so it can close itself
				if (caption === 'New Hole') {
					const box = [...document.querySelectorAll('.kdialog')].pop();
					if (box && box.textContent.includes(text)) this.startOffBox = box;
				}
				return p;
			},
			comboBoxDialog: (text, caption, items, value, name) => comboBoxDialog(text, caption, items, value, name),
			warningYesNoCancel: (text, caption, yes, no, name) => warningYesNoCancel(text, caption, yes, no, name),
			// katz-brown.com's first hole plays silent: its cascade all at once is a lot
			playSound: (f, vol, opts) => { if (!(this.courseRef === PERSONAL_REF && this.game && this.game.currentHole() === 1)) playSound(f, vol, opts); },
			// katz-brown.com drops a ball out of the water for you, with a rehit there after
			autoDrop: () => !!PERSONAL && !this.net,
			beforeSave: (game) => this.beforeSave(game),
			sync: (game, text) => this.syncCourse(game, text),
		};
	}

	// New Game and Play Online open the same dialog, on its local or online side.
	async newGame(online = false, code = '') {
		this.isTutorial = false;
		unlockAudio();
		if (this.game || (code && isDialogOpen())) return;
		const r = await newGameDialog({ enableCourses: true, online, code });
		if (code) forgetUrlCode();
		if (!r || this.game) return;
		if (r.kind === 'host') return this.hostOnline(r);
		if (r.kind === 'join') return this.enterMatch(r.id, 'player', r.me);
		if (r.kind === 'rejoin' || r.kind === 'watch') return this.enterMatch(r.id, r.kind === 'rejoin' ? 'player' : 'watch', null);
		let text = '';
		let ref = null;
		if (r.course && r.course.kind !== 'new') {
			text = await courseText(r.course.ref).catch(() => null);
			if (text == null) { await errorBox('That course could not be loaded.'); return; }
			ref = r.course.ref;
		}
		this.loadedGameName = null;
		await this.startNewGame({ players: r.players, competition: r.competition, courseRef: ref, text });
	}

	async tutorial() {
		const cfg = new KConfig(assets.courses['tutorial.kolf'] ? '[0 Saved Game]\nCompetition=false\nCurrent Hole=1\nPlayers=1\n\n[1]\nColor=#bbffd4\nName=Player 1\nScores=0\n' : '');
		cfg.setGroup('1');
		this.isTutorial = true;
		this.loadedGameName = null;
		await this.startNewGame({
			players: [{ name: cfg.readEntry('Name'), color: parseColor(cfg.readEntry('Color', '#ffffff')), scores: [0] }],
			competition: false, courseRef: TUTORIAL_REF, text: assets.courses['tutorial.kolf'], firstHole: 1,
		});
	}

	async closeGame(initial = false) {
		if (this.net && this.game && !this.gameOverShown && !initial) {
			const last = this.net.data && this.net.data.status === 'playing' && !this.net.othersPlaying();
			const ok = await questionYesNo(last ? 'Leave this online game? Nobody else is still here, so leaving ends the game for good.'
				: 'Leave this online game? The others can keep playing — after a few seconds they’ll putt for you — and you can rejoin from Game → Play Online.', 'Leave Online Game', last ? '&End Game' : '&Leave', '&Stay');
			if (!ok) return;
		}
		if (this.net) { this.net.leave({ explicit: !initial && !this.gameOverShown }); this.net = null; }
		this.stopReplay();
		this.lastRec = null;
		this.updateReplayAction();
		if (this.game) {
			if (await this.game.askSave(true)) return;
			this.game.pause();
		}
		this.courseRef = null;
		this.editingEnded();
		if (this.game) this.game.destroy();
		this.game = null;
		this.view.setGame(null);
		this.loadedGameName = null;

		this.editingAction.setChecked(false);
		this.setEditingEnabled(false);
		this.endAction.setEnabled(false);
		this.aboutAction.setEnabled(false);
		this.highScoreAction.setEnabled(false);
		this.saveAction.setEnabled(false);
		this.saveAsAction.setEnabled(false);
		this.saveGameAction.setEnabled(false);
		this.saveGameAsAction.setEnabled(false);
		this.shareAction.setEnabled(false);
		this.exportAction.setEnabled(false);
		this.printAction.setEnabled(false);
		this.setHoleMovementEnabled(false);
		this.setHoleOtherEnabled(false);

		this.clearHoleAction.setEnabled(false);
		this.newHoleAction.setEnabled(false);
		this.newAction.setEnabled(true);
		this.playOnlineAction.setEnabled(true);
		this.loadGameAction.setEnabled(true);
		this.tutorialAction.setEnabled(true);

		this.titleChanged('');
		this.updateModified(false);
		this.updateHoleMenu(0);
		this.lower.replaceChildren(this.welcomePanel());
		this.statusMsg.textContent = '';

		// katz-brown.com opens on its course, a game already going (unless it was
		// opened from an online game's invite)
		if (initial && PERSONAL && !codeFromUrl()) { setTimeout(() => this.startPersonal(), 0); return; }
		setTimeout(() => this.createSpacer(), initial ? 0 : 100);
	}

	async startPersonal() {
		if (this.game) return;
		const saved = (this.settings.players || [])[0];
		const name = saved && !isGenericName(saved.name) ? saved.name : 'Guest';
		await this.startNewGame({ players: [{ name, color: START_COLORS[0] }], competition: false, courseRef: PERSONAL_REF, text: PERSONAL.course });
	}

	welcomePanel() {
		const btn = (text, ic, fn) => { const b = h('button', { class: 'kbtn' }, icon(ic), text); b.addEventListener('click', fn); return b; };
		return h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', padding: '6px 0 4px' } },
			btn('New Game...', 'document-new', () => this.newGame()),
			btn('Play Online...', 'goto', () => this.playOnline()),
			btn('Tutorial', 'help', () => this.tutorial()),
			btn('Load Saved Game...', 'document-open', () => this.loadGame()));
	}

	async createSpacer() {
		if (this.game) return;
		this.destroySpacer();
		const p = new Player();
		p.ball().setColor(Qt.yellow);
		p.setName('player');
		p.setId(1);
		// (on katz-brown.com, with how to get in touch on a sign)
		const intro = PERSONAL && PERSONAL.introSign ? assets.courses.intro.replace(/\n*$/, '\n\n') + PERSONAL.introSign : assets.courses.intro;
		const spacer = new KolfGame([p], intro, { filename: 'intro', host: {} });
		this.spacer = spacer;
		spacer.setSound(false);
		await spacer.startFirstHole(1);
		if (this.spacer !== spacer) return;
		spacer.hidePutter();
		spacer.ignoreEvents(true);
		this.view.setGame(spacer);
	}

	destroySpacer() {
		if (this.spacer) {
			this.spacer.destroy();
			this.spacer = null;
		}
	}

	// Does this round go on the high score lists? Any strict game does, and any other
	// in which nobody has done what strict mode doesn't allow (but for the tutorial).
	countsForHighScores() {
		if (this.competition) return true;
		return !!this.game && !this.game.strictBroken && this.courseRef !== TUTORIAL_REF;
	}

	// Before scores go on the global list: whoever is only "Player 1" or "Guest" says
	// what name theirs goes under (or that it doesn't). The name is kept for next time.
	async nameScores(scores) {
		const unnamed = scores.filter((s) => isGenericName(s.name));
		if (!unnamed.length) return;
		const names = await askScoreNames(unnamed);
		const online = !!this.net;
		const saved = getSettings().players;
		const players = Array.isArray(saved) && saved.length ? saved.slice() : [];
		unnamed.forEach((s, i) => {
			if (!names[i]) { s.post = false; return; }
			s.name = names[i];
			const p = { name: s.name, color: colorName(s.color) };
			if (online) setSetting('onlineMe', p);
			else if (s.seat < players.length ? isGenericName(players[s.seat].name) : s.seat === players.length) players[s.seat] = p;
		});
		if (!online && players.length) setSetting('players', players);
	}

	async gameOver() {
		if (this.gameOverShown) return;
		this.gameOverShown = true;
		const counts = this.countsForHighScores();
		const sb = this.scoreboard;
		const mySeat = this.net ? this.net.mySeat() : -1;
		const curPar = sb.parTotal();
		let lowScore = Infinity;
		let names = [];
		const highScores = [];
		for (let i = 1; i <= sb.players.length; i++) {
			const { name, total } = sb.total(i);
			if (total === 0) continue;
			// online, each Kolf records only its own player's score
			if (!this.net || i - 1 === mySeat) highScores.push({ name, score: total, seat: i - 1, color: sb.players[i - 1].color });
			if (total < lowScore) { names = [name]; lowScore = total; }
			else if (total === lowScore) names.push(name);
		}

		// only announce a winner if more than one player
		if (sb.players.length >= 2 && names.length) {
			if (names.length > 1) await information(`${names.join(' and ')} tied`);
			else await information(`${names[0]} won!`);
		}

		if (counts && highScores.length && this.game && (!this.net || mySeat >= 0)) {
			const info = KolfGame.courseInfo(this.game.courseText());
			const key = scoreKeyFor(this.courseRef, info);
			const online = isOnline() && canShare();
			if (online) await this.nameScores(highScores);
			// (a date each, which tells this round's scores from the others in the lists)
			const now = Date.now();
			highScores.forEach((hs, i) => {
				hs.date = now + i;
				addLocalScore(key, { name: hs.name, score: hs.score, par: curPar, date: hs.date });
			});
			const posted = online ? highScores.filter((hs) => hs.post !== false) : [];
			const posting = posted.length ? submitScores(key, info.name, curPar, posted).catch(() => { toast('Your score couldn’t be posted online.'); return false; }) : null;
			await showHighScores(this.courseRef, info, { scores: highScores, posted, posting });
		}

		setTimeout(() => this.closeGame(), 700);
	}

	async showHighScores() {
		if (!this.game) return;
		const info = KolfGame.courseInfo(this.game.courseText());
		await showHighScores(this.courseRef, info);
	}

	// ------------------------------------------------------------ saving courses
	async beforeSave(game) {
		if (game !== this.game) return true;
		if (!this.courseRef || isReadOnlyRef(this.courseRef)) {
			return await this.askCourseName(game, true);
		}
		return true;
	}

	async askCourseName(game, forSaveAs) {
		const cur = game.holeInfo.untranslatedName();
		const builtinName = this.courseRef && this.courseRef.startsWith('builtin:');
		const suggestion = !this.courseRef ? (cur === 'Course Name' ? 'My Course' : cur) : (builtinName || this.courseRef.startsWith('shared:') ? `${cur} (my copy)` : cur);
		const note = this.courseRef && isReadOnlyRef(this.courseRef)
			? 'This course can’t be changed in place, so your edits will be saved as a new course in your library.'
			: 'Your course is kept in this browser. Use Game → Share Course Online to let others play it.';
		const name = await getText('Pick Kolf Course to Save To', 'Course name:', suggestion, { note });
		if (name === null) return false;
		const nm = name.trim() || 'My Course';
		game.holeInfo.setName(nm);
		game.holeInfo.setUntranslatedName(nm);
		if (game.holeInfo.author() === 'Course Author') game.holeInfo.setAuthor(this.players?.[0]?.name() || 'Course Author');
		this.courseRef = newLocalId();
		game.setFilename(this.courseRef);
		if (this.editor) this.editor.setItem(game.holeInfo);
		return true;
	}

	async syncCourse(game, text) {
		if (game !== this.game || !this.courseRef || !this.courseRef.startsWith('local:')) return;
		const info = KolfGame.courseInfo(text);
		const prev = getLocalCourse(this.courseRef);
		putLocalCourse({ id: this.courseRef, text, name: info.name, author: info.author, sharedCid: prev?.sharedCid });
		invalidateInfo(this.courseRef);
		this.titleChanged(info.name);
		if (prev?.sharedCid && canShare()) {
			// keep the shared copy current
			const thumb = await renderThumbnail(KolfGame, Player, text, 1, 120).catch(() => null);
			shareCourse({ cid: prev.sharedCid, text, name: info.name, author: info.author, holes: info.holes, par: info.par, thumb })
				.then(() => toast('Saved — your shared copy was updated too.'))
				.catch(() => toast('Saved locally; the shared copy couldn’t be updated.'));
		} else toast('Course saved.');
	}

	async save() {
		if (!this.game) return;
		await this.game.save();
		this.view.canvas.focus();
	}

	async saveAs() {
		if (!this.game) return;
		if (!(await this.askCourseName(this.game, true))) return;
		await this.game.save();
		this.view.canvas.focus();
	}

	// ------------------------------------------------------------ saved games
	async saveGameAs() {
		if (!this.game) return;
		const def = this.loadedGameName || `${this.game.courseName()} — ${new Date().toLocaleDateString()}`;
		const name = await getText('Pick Saved Game to Save To', 'Saved game name:', def);
		if (!name) return;
		this.loadedGameName = name.trim();
		await this.saveGame();
	}

	async saveGame() {
		if (!this.game) return;
		if (!this.loadedGameName) return this.saveGameAs();
		const cfg = new KConfig();
		cfg.setGroup('0 Saved Game');
		cfg.writeEntry('Competition', this.competition);
		cfg.writeEntry('Strict So Far', this.countsForHighScores());
		cfg.writeEntry('Course', this.courseRef || '');
		cfg.writeEntry('Players', this.players.length);
		cfg.writeEntry('Current Hole', this.game.currentHole());
		for (const p of this.players) {
			cfg.setGroup(String(p.id()));
			cfg.writeEntry('Name', p.name());
			cfg.writeEntry('Color', colorName(p.ball().color()));
			cfg.writeEntry('Scores', p.scores().map(String));
		}
		putSavedGame({ name: this.loadedGameName, text: cfg.toString(), courseText: this.game.courseText(), courseName: this.game.courseName(), hole: this.game.currentHole() });
		toast(`Game saved as “${this.loadedGameName}”.`);
	}

	async loadGame() {
		const g = await pickSavedGame();
		if (!g) return;
		const cfg = new KConfig(g.text);
		cfg.setGroup('0 Saved Game');
		const ref = cfg.readEntry('Course', '') || null;
		let text = ref ? await courseText(ref).catch(() => null) : null;
		if (!text) text = g.courseText;
		if (!text) { await errorBox('The course for this saved game could not be found.'); return; }
		const competition = cfg.readBoolEntry('Competition', false);
		const strictBroken = !cfg.readBoolEntry('Strict So Far', competition);
		const firstHole = cfg.readNumEntry('Current Hole', 1);
		const n = cfg.readNumEntry('Players', 0);
		const players = [];
		for (let i = 1; i <= n; i++) {
			cfg.setGroup(String(i));
			players.push({ name: cfg.readEntry('Name'), color: parseColor(cfg.readEntry('Color', '#ffffff')) || Qt.white, scores: cfg.readListEntry('Scores').map((s) => parseInt(s, 10) || 0) });
		}
		if (!players.length) return;
		this.isTutorial = false;
		this.loadedGameName = g.name;
		await this.startNewGame({ players, competition, strictBroken, courseRef: ref, text, firstHole });
	}

	// ------------------------------------------------------------ sharing
	async shareCourse() {
		if (!this.game) return;
		await initOnline();
		if (!isOnline()) {
			await information(`Course sharing works ${onlineWhere()}. You can still use Game → Export Course File to send a course to a friend.`, 'Share Course Online');
			return;
		}
		if (!canShare()) {
			await information('You can play shared courses here, but sharing your own needs Contributor access to this Kolf page. Ask its owner, or export the course file instead.', 'Share Course Online');
			return;
		}
		if (this.game.modified || !this.courseRef || !this.courseRef.startsWith('local:')) {
			const ok = await questionYesNo('Only saved courses in your library can be shared. Save this course now?', 'Share Course Online', '&Save', '&Cancel');
			if (!ok) return;
			if (!(await this.game.save())) return;
			if (!this.courseRef || !this.courseRef.startsWith('local:')) return;
		}
		const local = getLocalCourse(this.courseRef);
		const info = KolfGame.courseInfo(local.text);
		const thumbUrl = await renderThumbnail(KolfGame, Player, local.text, 1, 200).catch(() => null);
		const body = h('div', { class: 'sharebox' },
			h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start' } },
				thumbUrl ? h('img', { src: thumbUrl, width: 120, height: 120, style: { border: '1px solid #888', imageRendering: 'auto' }, alt: '' }) : null,
				h('div', {}, h('div', { style: { fontWeight: 'bold', fontSize: '13px' }, text: info.name }), h('div', { text: `By ${info.author}` }), h('div', { text: `${info.holes} holes, par ${info.par}` }),
					h('p', { class: 'note', text: local.sharedCid ? 'This course is shared. Sharing again updates everyone’s copy with your latest save.' : 'Everyone who opens this Kolf link will be able to play it from the Shared Online section of the New Game dialog. The course name and author come from the hole settings (click the grass while editing).' }))));
		const buttons = [
			{ text: local.sharedCid ? '&Update Shared Copy' : '&Share', value: 'share', default: true, icon: 'fileexport' },
			{ text: '&Cancel', value: null, cancel: true, icon: 'cancel' },
		];
		if (local.sharedCid) buttons.unshift({ text: 'S&top Sharing', value: 'unshare', left: true, icon: 'edittrash' });
		const r = await dialog({ title: 'Share Course Online', body, buttons });
		if (r === 'share') {
			try {
				const small = await renderThumbnail(KolfGame, Player, local.text, 1, 120).catch(() => null);
				const res = await shareCourse({ cid: local.sharedCid, text: local.text, name: info.name, author: info.author, holes: info.holes, par: info.par, thumb: small });
				putLocalCourse({ id: local.id, sharedCid: res.cid });
				await information(`“${info.name}” is shared!\n\nEveryone who opens this Kolf link can now find it under Shared Online in the New Game dialog.`, 'Share Course Online');
			} catch (e) {
				await errorBox(e && e.code === 'quota_exceeded' ? 'The shared course space is full. Try again later.' : 'The course couldn’t be shared right now. Please try again.');
			}
		} else if (r === 'unshare') {
			try {
				await unshareCourse(local.sharedCid);
				putLocalCourse({ id: local.id, sharedCid: null });
				toast('Your course is no longer shared.');
			} catch {
				await errorBox('Sharing couldn’t be stopped right now. Please try again.');
			}
		}
	}

	async exportCourse() {
		if (!this.game) return;
		const text = this.game.courseText();
		const name = (this.game.courseName() || 'course').replace(/[^\w\- ]+/g, '').trim() || 'course';
		const filename = `${name}.kolf.txt`;
		const claude = window.claude;
		if (claude && typeof claude.use === 'function') {
			const dl = await claude.use('downloads').catch(() => null);
			if (dl) {
				try { await dl.save({ filename, data: text }); } catch (e) { if (e && e.code !== 'declined') toast('The file couldn’t be saved.'); }
				return;
			}
		}
		try {
			const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: filename });
			document.body.append(a);
			a.click();
			a.remove();
		} catch {
			await getText('Export Course File', 'Copy this course file:', text, { multiline: true, rows: 14 });
		}
	}

	// Kolf::print(): a KPrinter dialog with the "Kolf Options" page ("Draw title text").
	async print() {
		const game = this.game;
		if (!game) return;
		const r = new Raster(400, 400);
		renderGameTo(r, game);
		const pixels = new Uint8ClampedArray(r.toImageData().data);
		const s = this.settings;
		const opts = { paper: s.printPaper || defaultPaper(), drawTitle: s.printTitle !== false, title: defaultTitle(game) };
		const optsFor = () => ({ paper: opts.paper, title: opts.drawTitle ? opts.title.trim() : '' });

		const preview = h('canvas', { class: 'print-preview', 'aria-label': 'Page preview' });
		const redraw = () => drawPage(preview, pixels, optsFor(), 2 * 0.36);
		const titleCheck = h('input', { type: 'checkbox' });
		titleCheck.checked = opts.drawTitle;
		const titleEdit = h('input', { class: 'kedit', type: 'text', value: opts.title, 'aria-label': 'Title text', style: { width: '100%' } });
		titleEdit.disabled = !opts.drawTitle;
		titleCheck.addEventListener('change', () => { opts.drawTitle = titleCheck.checked; titleEdit.disabled = !opts.drawTitle; redraw(); });
		titleEdit.addEventListener('input', () => { opts.title = titleEdit.value; redraw(); });
		const paperSel = h('select', { class: 'kcombo', 'aria-label': 'Paper size' },
			...Object.entries(paperSizes()).map(([k, v]) => h('option', { value: k, text: v.label })));
		paperSel.value = opts.paper;
		paperSel.addEventListener('change', () => { opts.paper = paperSel.value; redraw(); });
		redraw();

		const inViewer = !!(window.claude && typeof window.claude.use === 'function');
		const body = h('div', { class: 'print-dialog' },
			h('div', { class: 'print-preview-wrap' }, preview),
			h('div', { class: 'print-options' },
				h('div', { class: 'kgroup' }, h('span', { class: 'kgroup-title', text: 'Kolf Options' }),
					h('label', { class: 'kcheck' }, titleCheck, 'Draw title text'),
					h('div', { style: { marginTop: '6px' } }, titleEdit)),
				h('div', { class: 'kgroup' }, h('span', { class: 'kgroup-title', text: 'Paper' }),
					h('label', { class: 'print-row' }, 'Page size: ', paperSel)),
				h('p', { class: 'note', text: inViewer
					? 'Saves the page as a PDF, ready to print.'
					: 'Print sends the page to your printer; Save as PDF keeps a copy.' })));
		const buttons = [];
		if (!inViewer) buttons.push({ text: '&Print', icon: 'document-print', default: true, value: 'print' });
		buttons.push({ text: 'Save as P&DF', icon: inViewer ? 'document-print' : 'document-save', default: inViewer, value: 'pdf' });
		buttons.push({ text: '&Cancel', icon: 'cancel', cancel: true, value: null });
		const choice = await dialog({ title: `Print ${game.courseName()} - Hole ${game.currentHole()}`, body, buttons, wide: '560px' });
		if (!choice) return;
		setSetting('printPaper', opts.paper);
		setSetting('printTitle', opts.drawTitle);
		this.settings.printPaper = opts.paper;
		this.settings.printTitle = opts.drawTitle;

		const o = optsFor();
		if (choice === 'print') { await printWithBrowser(pixels, o); return; }
		const base = `${game.courseName() || 'Kolf'} - Hole ${game.currentHole()}`;
		const data = await buildPdf(pixels, { ...o, docTitle: base });
		const filename = `${base.replace(/[^\w\- ]+/g, '').trim() || 'Kolf'}.pdf`;
		if (inViewer) {
			const dl = await window.claude.use('downloads').catch(() => null);
			if (dl) {
				try { await dl.save({ filename, data: new Blob([data], { type: 'application/pdf' }) }); } catch (e) { if (e && e.code !== 'declined') toast('The PDF couldn’t be saved.'); }
				return;
			}
		}
		const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
		const a = h('a', { href: url, download: filename });
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 60000);
	}

	async importCourses() {
		const added = await importCourseFiles();
		if (added.length) toast(`${added.length} course${added.length > 1 ? 's' : ''} added to your library. Start a New Game to play.`);
	}

	// ------------------------------------------------------------ slots
	newPlayersTurn(player) {
		this.closeStartOff();
		const g = this.game;
		const why = g && g.golfRules && !player.ball().beginningOfHole() && g.players.filter((p) => p.ball().curState() !== 2).length > 1 ? ' — farthest from the hole' : '';
		this.tempStatusBarText = `${player.name()}'s turn${why}`;
		this.statusMsg.textContent = this.tempStatusBarText;
		if (this.scoreboard && this.game) this.scoreboard.setCurrentCell(player.id() - 1, this.game.currentHole() - 1);
		if (this.net) { this.net.statusText = ''; this.net.updateControl(); }
	}

	// Close a "X will start off." box that play has moved past.
	closeStartOff() {
		const box = this.startOffBox;
		this.startOffBox = null;
		if (box && box._finish && document.body.contains(box)) { box._finish(undefined); this.startOffClosed = (this.startOffClosed || 0) + 1; }
	}

	setNetStatus(text) {
		this.tempStatusBarText = text;
		this.statusMsg.textContent = text;
	}

	// ------------------------------------------------------------ Replay Shot
	// kolf.cpp had "&Replay Shot" in the Hole menu, commented out since 2002.
	onShotRecorded(rec, game) {
		if (game !== this.game) return;
		this.setLastRecording(rec, game);
		if (this.net) this.net.onShotFinished(rec);
	}

	setLastRecording(rec, game) {
		if (rec.holeLoad === undefined) rec.holeLoad = game.holeLoadCount;
		this.lastRec = { rec, game };
		this.updateReplayAction();
	}

	canReplay() {
		const g = this.game, l = this.lastRec;
		return !!(g && l && l.game === g && l.rec.hole === g.currentHole() && l.rec.holeLoad === g.holeLoadCount && g.netItems
			&& !g.inPlay && !g.isEditing() && !this.replayer && !(this.net && this.net.player) && !(this.recorder && this.recorder.active) && !g.roundOver);
	}

	updateReplayAction() {
		this.replayAction.setEnabled(this.canReplay());
	}

	replayShot() {
		if (!this.canReplay()) return;
		const g = this.game;
		const rec = this.lastRec.rec;
		const wasIgnoring = g.m_ignoreEvents;
		g.ignoreEvents(true);
		this.replayer = new FramePlayer(g, {
			key: rec.key, restore: true,
			onDone: () => {
				this.replayer = null;
				if (this.net) this.net.updateControl();
				else g.ignoreEvents(wasIgnoring);
				this.newStatusText('');
				this.updateReplayAction();
			},
		});
		this.replayer.addAll(rec.frames);
		this.replayer.end(rec.frames.length - 1);
		this.statusMsg.textContent = `Replaying ${rec.name ? rec.name + '\u2019s' : 'the last'} shot — click or press Esc to stop`;
		this.updateReplayAction();
	}

	stopReplay() {
		if (this.replayer) this.replayer.stop();
	}

	onRemoteShotDone() { this.updateReplayAction(); }
	onRemoteShotStart() { this.closeStartOff(); }

	// ------------------------------------------------------------ online play
	playOnline() { return this.newGame(true); }

	async hostOnline(r) {
		if (!r.course) return;
		const ref = r.course.ref;
		const text = await courseText(ref).catch(() => null);
		if (!text) { await errorBox('That course could not be loaded.'); return; }
		const info = KolfGame.courseInfo(text);
		const me = r.me;
		let mid;
		try {
			mid = await createMatch({ course: { name: info.name, author: info.author, holes: info.holes, par: info.par, ref: /^(builtin|shared):/.test(ref) ? ref : null, text }, me });
		} catch (e) {
			await errorBox(e && e.code === 'quota_exceeded' ? 'There are too many online games stored right now. Try again later.' : 'The online game couldn’t be created. You may need Contributor access to this Kolf page.');
			return;
		}
		return this.enterMatch(mid, 'player', me);
	}

	async enterMatch(mid, role, me) {
		if (this.game) return;
		const net = new NetMatch(this, mid, role, me);
		this.lobbyNet = net; // the match being joined, before its game starts
		this.statusMsg.textContent = 'Connecting…';
		const ok = await net.connect();
		this.statusMsg.textContent = '';
		if (!ok || !net.data || net.data.status === 'cancelled' || net.data.status === 'ended') {
			await net.leave();
			await errorBox(net.data && net.data.status === 'ended' ? 'That game has ended: everyone left.' : 'That game is no longer available.');
			return;
		}
		if (net.data.status === 'lobby') {
			const v = await waitingRoom(net, net.data.course || {});
			if (v !== 'start' || !(await net.whenStarted())) { await net.leave(); return; }
			if (net.role === 'watch' && role === 'player') toast('The game was full, so you’re watching.', 4000);
		}
		if (net.left) return;
		await this.startOnlineGame(net);
	}

	rosterPlayers(net, st) {
		return net.data.roster.map((r, i) => ({
			name: r.name, color: parseColor(r.color) || Qt.white,
			scores: st ? st.p[i].sc.slice(0, st.hole) : undefined,
		}));
	}

	async startOnlineGame(net) {
		const d = net.data;
		const st = d.state && net.validState(d.state) ? d.state : null;
		if (st) net.pendingState = st;
		await this.startNewGame({ players: this.rosterPlayers(net, st), competition: true, courseRef: d.course.ref || null, text: d.course.text, firstHole: st ? st.hole : 1, net });
		this.isTutorial = false;
		this.loadedGameName = null;
		net.maybeApplyState();
		if (net.role === 'watch') toast('You’re watching this game.', 3000);
	}

	async rebuildOnlineGame(net, st) {
		await this.startNewGame({ players: this.rosterPlayers(net, st), competition: true, courseRef: net.data.course.ref || null, text: net.data.course.text, firstHole: st.hole, net });
	}

	// online: it's your turn now (the course shows it; this is for when you're not looking)
	onMyTurn(net) {
		if (net !== this.net || !this.game || this.game.roundOver) return;
		if (net.lastShooterIsMe && net.appliedSeq) return; // you just shot and you're up again: you're already looking
		if (this.soundAction.checked) playTurnChime();
		try { if (navigator.vibrate) navigator.vibrate([25, 70, 25]); } catch { /* ignore */ }
		if (document.hidden) {
			document.title = '● Your turn — ' + document.title.replace(/^● Your turn — /, '');
			const back = () => { if (!document.hidden) { this.titleChanged(this.title); document.removeEventListener('visibilitychange', back); } };
			document.addEventListener('visibilitychange', back);
		}
	}

	onlineGameOver() { this.gameOver(); }

	// everyone else left (or this device was away until the server ended it)
	async onlineGameEnded(net) {
		if (this.net !== net) return;
		await information('Everyone else left, so this online game has ended.', 'Online Game');
		if (this.net === net) { this.gameOverShown = true; await this.closeGame(); }
	}

	async offerRejoin() {
		const mid = lastMatchId();
		if (!mid || this.game) return;
		const st = await initOnline();
		if (!st.db || !st.uid) return;
		const snap = await st.db.doc(`matches/${mid}`).get().catch(() => null);
		const d = snap && snap.exists ? snap.data() : null;
		if (!d || d.status !== 'playing' || !(Number(d.updated) > Date.now() - STALE_GAME_MS) || !Array.isArray(d.roster) || !d.roster.some((r) => r.uid === st.uid)) { try { localStorage.removeItem('kolf.netmatch'); } catch { /* ignore */ } return; }
		const name = String(d.course?.name || 'a course').slice(0, 80);
		if (this.game || isDialogOpen()) return;
		const yes = await questionYesNo(`You’re in an online game of ${name}. Rejoin it?`, 'Online Game', '&Rejoin', '&Not Now');
		if (yes && !this.game) await this.enterMatch(mid, 'player', null);
		else if (!yes) { try { localStorage.removeItem('kolf.netmatch'); } catch { /* ignore */ } }
	}

	updateSplash() {
		const sp = this.game && this.game.splashed();
		this.splashEl.hidden = !sp;
		if (!sp) return;
		this.splashText.textContent = sp.rehit ? 'Into the water: a stroke, and back where you putted from.' : 'Into the water: a stroke, and dropped out of it.';
		this.splashRehit.hidden = sp.rehit;
		this.splashDrop.textContent = sp.rehit ? 'Drop it out now' : 'Drop again now';
	}

	newStatusText(text) {
		this.statusMsg.textContent = text ? text : this.tempStatusBarText;
	}

	editingStarted() {
		if (!this.game) return;
		this.lastRec = null;
		this.updateReplayAction();
		this.editor = new Editor(this.game, (obj) => {
			this.game.addNewObject(obj);
			this.view.canvas.focus();
		}, { undo: () => this.undoEditAction.trigger(), redo: () => this.redoEditAction.trigger() });
		this.updateUndoEdit();
		this.lower.replaceChildren(this.editor.el);
		this.editingAction.setChecked(true);
		this.clearHoleAction.setEnabled(true);
		this.newHoleAction.setEnabled(true);
		this.setHoleOtherEnabled(false);
		this.view.canvas.focus();
		this.applyZoom();
	}

	updateUndoEdit() {
		const g = this.game;
		const u = !!(g && g.canUndoEdit()), r = !!(g && g.canRedoEdit());
		this.undoEditAction.setEnabled(u);
		this.redoEditAction.setEnabled(r);
		if (this.editor) this.editor.setUndo(u, r);
	}

	editingEnded() {
		this.editor = null;
		this.updateUndoEdit();
		if (this.scoreboard && this.game) this.lower.replaceChildren(this.scoreboard.el);
		this.editingAction.setChecked(false);
		this.clearHoleAction.setEnabled(false);
		this.newHoleAction.setEnabled(false);
		this.setHoleOtherEnabled(true);
		if (this.game) this.view.canvas.focus();
		this.applyZoom();
	}

	inPlayStart() {
		this.closeStartOff();
		this.updateReplayAction();
		this.setEditingEnabled(false);
		this.setHoleOtherEnabled(false);
		this.setHoleMovementEnabled(false);
	}

	inPlayEnd() {
		setTimeout(() => this.updateReplayAction(), 0);
		this.setEditingEnabled(true);
		this.setHoleOtherEnabled(true);
		this.setHoleMovementEnabled(true);
	}

	updateHoleMenu(largest) {
		this.holeItems = [];
		for (let i = 1; i <= largest; i++) this.holeItems.push(i);
		const cur = this.game ? String(this.game.currentHole()) : this.holeCombo.value;
		this.holeCombo.replaceChildren(...this.holeItems.map((n) => h('option', { value: n, text: String(n) })));
		if (cur) this.holeCombo.value = cur;
		this.holeCombo.disabled = !this.holeAction.enabled || !largest;
	}

	setCurrentHole(hole) {
		this.holeCombo.value = String(hole);
		this.updateReplayAction();
	}

	setHoleMovementEnabled(yes) {
		if (this.competition) yes = false;
		this.holeAction.setEnabled(yes);
		this.holeCombo.disabled = !yes || !this.holeItems?.length;
		this.nextAction.setEnabled(yes);
		this.prevAction.setEnabled(yes);
		this.firstAction.setEnabled(yes);
		this.lastAction.setEnabled(yes);
		this.randAction.setEnabled(yes);
	}

	setHoleOtherEnabled(yes) {
		if (this.competition) yes = false;
		this.resetHoleAction.setEnabled(yes);
		this.undoShotAction.setEnabled(yes);
	}

	setEditingEnabled(yes) {
		this.editingAction.setEnabled(this.competition ? false : yes);
	}

	updateModified(mod) {
		this.courseModified = mod;
		this.titleChanged(this.title);
	}

	titleChanged(t) {
		this.title = t || '';
		const cap = (this.title ? this.title + (this.courseModified ? ' [modified]' : '') + ' - ' : '') + 'Kolf';
		this.captionEl.textContent = cap;
		document.title = cap;
	}
}

async function boot() {
	for (const name of ['grass', 'puddle', 'sand', 'cup']) registerPixmap(name, await loadImage(assets.graphics[name]));
	const link = document.querySelector('link[rel=icon]') || h('link', { rel: 'icon' });
	link.href = (PERSONAL && PERSONAL.favicon) || assets.pics['hi32-app-kolf']; // (katz-brown.com: JKB in walls)
	document.head.append(link);
	const root = document.getElementById('kolf') || document.body.appendChild(h('div', { id: 'kolf' }));
	const app = new Kolf(root);
	window.kolf = app;
	// opened from an invite (kolf.golf/KXQMP, or #KXQMP): straight to joining that game
	const code = codeFromUrl();
	if (code) setTimeout(() => app.newGame(true, code), 0);
	initOnline().then(() => { app.updateOnlineIndicator(); return code ? null : app.offerRejoin(); }).catch(() => {});
}

boot();
