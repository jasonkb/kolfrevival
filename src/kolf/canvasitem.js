// Port of Kolf's CanvasItem (canvasitem.h/.cpp): the mixin interface every
// Kolf object implements on top of its QCanvas base class.

import { sortItems } from '../engine/qcanvas.js';

export const Rtti = {
	NoCollision: 1001,
	DontPlaceOn: 1002,
	Ball: 1003,
	Putter: 1004,
	WallPoint: 1005,
	Wall: 1006,
	Slope: 1031,
};

export const CanvasItemMixin = (Base) => class extends Base {
	constructor(...args) {
		super(...args);
		this.game = null;
		this._id = 0;
		this._typeName = '';
	}
	get isCanvasItem() { return true; }

	load(/* cfg */) {}
	loadState(/* db */) {}
	loadLast() { return false; }
	selectedItem(/* item */) {}
	firstMove(/* x, y */) {}
	save(cfg) { cfg.writeEntry('dummykey', true); }
	saveState(/* db */) {}
	shotStarted() {}
	aboutToSave() {}
	savingDone() {}
	editModeChanged(/* editing */) {}
	aboutToDie() {}
	itemToDelete() { return this; }
	aboutToDelete() {}
	deleteable() { return true; }
	fastAdvance() { return false; }
	fastAdvanceDone() {}
	doAdvance() {}
	terrainCollisions() { return false; }
	vStrut() { return false; }
	showInfo() {}
	hideInfo() {}
	updateZ(/* vStrut */) {}
	clean() {}
	canBeMovedByOthers() { return false; }
	config() { return null; } // null = "No configuration options"
	moveableItems() { return []; }
	moveable() { return true; }
	cornerResize() { return false; }

	setId(id) { this._id = id; }
	curId() { return this._id; }
	typeName() { return this._typeName; }
	setTypeName(n) { this._typeName = n; }

	// opts (browser addition): { speed, x } of the impact, for sound.js
	playSound(file, vol = 1, opts) {
		if (this.game) this.game.playSound(file, vol, opts);
	}

	collision(/* ball, id */) { return true; }

	setGame(game) { this.game = game; }

	// returns the highest vertical strut the item is on
	onVStrut() {
		const l = sortItems(this.collisions(true));
		let aboveVStrut = false;
		let qitem = null;
		for (const it of l) {
			if (it.isCanvasItem) {
				qitem = it;
				if (it.vStrut()) {
					aboveVStrut = true;
					break;
				}
			}
		}
		return aboveVStrut && qitem && qitem.isRect ? qitem : null;
	}
};
