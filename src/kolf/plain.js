// Plain (non-Kolf) QCanvas items that know how to draw themselves.
import { QCanvasEllipse, QCanvasLine, QCanvasRectangle, QCanvasText } from '../engine/qcanvas.js';
import { ti } from '../engine/geometry.js';

export function drawEllipseItem(r, item) {
	const b = item._brush;
	if (!b) return;
	r.fillEllipse(item.paintRect(), b.tex ? b : b);
}

export function drawLineItem(r, item) {
	const p = item._pen;
	if (!p) return;
	const x = item.x(), y = item.y();
	// QCanvasLine::drawShape: drawLine((int)(x()+x1), ...)
	r.line(ti(x + item.x1), ti(y + item.y1), ti(x + item.x2), ti(y + item.y2), p);
}

export class PlainLine extends QCanvasLine {
	draw(r) { drawLineItem(r, this); }
}
export class PlainEllipse extends QCanvasEllipse {
	draw(r) { drawEllipseItem(r, this); }
}
export class PlainRect extends QCanvasRectangle {
	draw(r) {
		const { x, y, w, h } = this.rectXYWH();
		if (this._brush) r.fillRect(x, y, w, h, this._brush);
		if (this._pen) r.strokeRect(x, y, w, h, this._pen);
	}
}
export class PlainText extends QCanvasText {
	draw(r) {
		r.drawText(this._text, this._font, ti(this.x()), ti(this.y()), this._color);
	}
}

