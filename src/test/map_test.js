// Map visual test
import * as THREE from 'three';
import { Engine } from '../render/engine.js';
import { buildMap } from '../world/map.js';
import { ground, boxes } from '../world/collision.js';

const E = new Engine(document.getElementById('view'), { quality: 1 });
const t0 = performance.now();
const MAP = buildMap(E);
console.log('map built in', Math.round(performance.now() - t0), 'ms; boxes', boxes.length);
const cam = E.camera;
window.__view = (x, y, z, yaw, pitch, rel = true) => { cam.position.set(x, (rel ? ground(x, z) : 0) + y, z); cam.rotation.set(pitch, yaw, 0); };
__view(0, 1.7, 30, 0, -0.02);
E.drawVM = false;
let last = performance.now(), frames = 0, acc = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  for (const r of MAP.rotors) r.rotation.z += dt * 0.3;
  for (const m of MAP.windMats) m.userData.wind.uTime.value += dt;
  E.render(dt);
  frames++; acc += dt;
  if (acc > 2) { window.__fps = frames / acc; window.__calls = E.renderer.info.render.calls; window.__tris = E.renderer.info.render.triangles; frames = 0; acc = 0; }
}
requestAnimationFrame(loop);
window.__E = E;
