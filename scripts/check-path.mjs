// Камера не проходит сквозь машину, не ныряет под землю и не дёргается.
import assert from 'node:assert';
import { poseAt, toPosition, END } from '../src/path.js';
let prev, prevV, min = 99, maxJerk = 0; const dt = 1 / 60;
for (let t = 0; t <= END; t += dt) {
  const p = toPosition(poseAt(t));
  const gap = Math.hypot(Math.max(Math.abs(p[0]) - 1.1, 0), Math.max(Math.abs(p[2]) - 2.45, 0));
  min = Math.min(min, gap); assert(p[1] > .6 && p[1] < 1.05, `высота ${p[1]} на ${t}`);
  if (prev) { const v = p.map((x, i) => (x - prev[i]) / dt); if (prevV) maxJerk = Math.max(maxJerk, Math.hypot(...v.map((x, i) => x - prevV[i]))); prevV = v; }
  prev = p;
}
assert(min > 1.5, `камера в ${min} м от кузова`); assert(maxJerk < 2.5, `рывок ${maxJerk} м/с за кадр`);
console.log('путь ок: зазор', min.toFixed(2), 'м, макс. изменение скорости за кадр', maxJerk.toFixed(2), 'м/с');
