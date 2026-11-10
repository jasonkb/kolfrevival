import { newGame } from './sim.mjs';
import { Ball } from '../src/kolf/ball.js';
const g = await newGame('intro', 1); g.hidePutter(); g.ignoreEvents(true);
g.clock.advanceTo(g.clock.now + 1500);
let cd = 0; const o = Ball.prototype.collisionDetect; Ball.prototype.collisionDetect = function (...a) { cd++; return o.apply(this, a); };
const t = performance.now(); g.clock.advanceTo(g.clock.now + 1000);
const b = g.curBall();
console.log({ el: performance.now() - t, cd, x: b.x(), y: b.y(), vis: b.isVisible(), state: b.curState(), mag: b.curVector().magnitude(), timers: g.clock.timers.length });
