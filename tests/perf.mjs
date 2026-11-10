import { newGame } from './sim.mjs';
import { Raster } from '../src/engine/raster.js';
import { renderGameTo } from '../src/app/view.js';
const g = await newGame('intro', 1);
g.hidePutter(); g.ignoreEvents(true);
let t = performance.now();
for (let i = 0; i < 300; i++) g.clock.advanceTo(g.clock.now + 16);
console.log('sim 300 frames (4.8s virtual):', (performance.now() - t).toFixed(0), 'ms');
const r = new Raster(400, 400);
t = performance.now();
renderGameTo(r, g); t = performance.now(); for (let i = 0; i < 100; i++) renderGameTo(r, g);
console.log('render per frame:', ((performance.now() - t) / 100).toFixed(1), 'ms', 'items', g.drawList().length);
const per = {};
for (const it of g.drawList()) { const t0 = performance.now(); for (let k=0;k<5;k++) it.draw(r); const n = it.constructor.name; per[n] = (per[n]||0) + (performance.now()-t0)/5; }
console.log(Object.entries(per).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k,v])=>k+':'+v.toFixed(1)).join(' '));
