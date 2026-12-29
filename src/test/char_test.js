// Character visual / perf test bench. Build: node build.mjs --entry src/test/char_test.js --out test_char.html
import * as THREE from 'three';
import { Engine } from '../render/engine.js';
import { buildTerrain, heightAt, flatten } from '../world/terrain.js';
import { GeoBuilder } from '../world/geo.js';
import { CharacterFactory } from '../game/character.js';

const settings = { quality: 1 };
flatten(0, 0, 40, 30, 0);
const E = new Engine(document.getElementById('view'), settings);
E.scene.add(buildTerrain(E.M));
{
  // a few props for scale
  const B = new GeoBuilder(E.M);
  B.box(10, 6, 8, 14, 3, -22, 0xd8d0c0, 'concrete');
  B.box(10.2, 0.6, 8.2, 14, 6.3, -22, 0xb94729, 'paint');
  B.box(2, 1.2, 1.2, -5, 0.6, -6, 0x4a5258, 'metal', { bevel: 0.08 });
  B.box(7.3, 2.9, 3, -12, 1.45, -18, 0x2f6d8a, 'corrugated');
  E.scene.add(B.build());
}
E.drawVM = false;
const F = new CharacterFactory(E);
const cam = E.camera;
const actors = [];

function spawn(opts, x, z, yaw, mode, extra = {}) {
  const c = F.create(opts);
  c.root.position.set(x, heightAt(x, z) + (extra.y || 0), z);
  c.root.rotation.y = yaw;
  E.scene.add(c.root);
  const a = { c, mode, x, z, yaw, t: extra.t0 ?? Math.random() * 3, ...extra };
  actors.push(a);
  return a;
}
function clear() { for (const a of actors) a.c.dispose(); actors.length = 0; }

function stateFor(a, dt) {
  const st = { speed: 0, moveAngle: 0, crouch: false, air: false, vy: 0, skydive: 0, jet: false, down: false, aimPitch: 0, firing: false, reloading: false, flinch: 0, dead: false, lod: a.lod || 0 };
  const T = a.t;
  switch (a.mode) {
    case 'walk': st.speed = 1.6; break;
    case 'jog': st.speed = 4; break;
    case 'run': st.speed = 6.5; break;
    case 'sprint': st.speed = 10; break;
    case 'crouch': st.crouch = true; break;
    case 'crouchwalk': st.crouch = true; st.speed = 2.2; break;
    case 'strafe': st.speed = 5; st.moveAngle = Math.PI / 2; break;
    case 'strafeR': st.speed = 5; st.moveAngle = -Math.PI / 2; break;
    case 'back': st.speed = 4; st.moveAngle = Math.PI; break;
    case 'jump': st.air = true; st.vy = 4 * Math.cos(T * 2.5); break;
    case 'sky': st.skydive = 1; st.air = true; st.jet = true; break;
    case 'down': st.down = true; break;
    case 'crawl': st.down = true; st.speed = 1.1; break;
    case 'fire': st.firing = T % 0.11 < dt; st.aimPitch = 0.05; break;
    case 'aimup': st.aimPitch = 0.6; break;
    case 'aimdown': st.aimPitch = -0.5; break;
    case 'reload': st.reloading = true; break;
    case 'flinch': st.flinch = Math.max(0, 1 - (T % 1.3) * 4); break;
    case 'dead': st.dead = T > (a.deadAt ?? 0.4); break;
    case 'runfire': st.speed = 5.5; st.firing = T % 0.12 < dt; break;
  }
  if (a.st) Object.assign(st, a.st);
  return st;
}

let paused = false;
function tick(dt) {
  for (const a of actors) {
    a.t += dt;
    const st = stateFor(a, dt);
    if (a.move) {
      const yaw = a.c.root.rotation.y, ma = st.moveAngle;
      const dx = -Math.sin(yaw + ma), dz = -Math.cos(yaw + ma);
      a.c.root.position.x += dx * st.speed * dt; a.c.root.position.z += dz * st.speed * dt;
      a.c.root.position.y = heightAt(a.c.root.position.x, a.c.root.position.z);
    }
    if (a.lodAuto) {
      const d = a.c.root.position.distanceTo(cam.position);
      st.lod = d < 15 ? 0 : d < 40 ? 1 : 2;
    }
    a.c.update(dt, st);
  }
  if (follow) follow();
  E.render(dt);
}
let follow = null;

// ---- presets
const PRESETS = {
  main() {
    // 3 legends (ally colours) + 8 enemy palettes, idle, facing camera
    const list = [[0, -1, 1], [1, -1, 1], [2, -1, 1], [0, 0, 0], [1, 1, 0], [2, 2, 0], [0, 3, 0], [1, 4, 0], [2, 5, 0], [0, 6, 0], [1, 7, 0]];
    list.forEach(([legend, palette, ally], i) => spawn({ legend, palette, ally: !!ally }, (i - 5) * 1.25, 0, 0, 'idle'));
  },
  legends() {
    [0, 1, 2].forEach((legend, i) => spawn({ legend, ally: true }, (i - 1) * 1.3, 0, 0, 'idle'));
  },
  states() {
    const modes = ['idle', 'run', 'sprint', 'crouchwalk', 'strafe', 'jump', 'sky', 'down', 'crawl', 'fire', 'reload', 'dead'];
    modes.forEach((m, i) => spawn({ legend: i % 3, palette: i < 3 ? -1 : i % 8, ally: i < 3 }, (i - 5.5) * 1.6, 0, 0, m, { y: m === 'sky' ? 0.8 : 0, t0: 0 }));
  },
  runner(mode = 'run', legend = 0, palette = -1) {
    const a = spawn({ legend, palette, ally: palette < 0 }, -6, 0, -Math.PI / 2, mode, { move: true, t0: 0 });
    return a;
  },
};

window.__E = E;
window.__F = F;
window.__actors = actors;
window.__cam = (px, py, pz, tx, ty, tz, fov) => {
  follow = null;
  cam.position.set(px, py, pz);
  cam.lookAt(tx, ty, tz);
  if (fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
  return true;
};
window.__preset = (name, ...args) => { clear(); follow = null; PRESETS[name](...args); return actors.length; };
window.__pause = (p) => { paused = !!p; return paused; };
window.__step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) tick(dt); return true; };
window.__set = (i, mode, extra) => { const a = actors[i]; a.mode = mode; a.t = 0; if (extra) Object.assign(a, extra); return true; };
window.__follow = (i, ox, oy, oz, lookY = 1.0) => {
  follow = () => {
    const p = actors[i].c.root.position;
    cam.position.set(p.x + ox, p.y + oy, p.z + oz);
    cam.lookAt(p.x, p.y + lookY, p.z);
  };
  follow();
  return true;
};
window.__info = () => {
  const r = E.renderer.info;
  return { calls: r.render.calls, tris: r.render.triangles, geos: r.memory.geometries, progs: r.programs?.length, variants: [...F.variants.values()].map((v) => [v.key, v.tris]) };
};
window.__perf = (n = 60, frames = 120) => {
  clear(); follow = null;
  cam.position.set(0, 2.2, 14); cam.lookAt(0, 1, -10);
  const cols = 10;
  const modes = ['run', 'run', 'sprint', 'idle', 'fire', 'strafe', 'walk', 'crouchwalk', 'runfire', 'back'];
  for (let i = 0; i < n; i++) {
    const cx = (i % cols) - (cols - 1) / 2, cz = Math.floor(i / cols);
    spawn({ legend: i % 3, palette: Math.floor(i / 3) % 8, ally: i < 3 }, cx * 2.6, 8 - cz * 7, Math.PI * (0.8 + Math.random() * 0.4), modes[i % modes.length], { lodAuto: true });
  }
  const gl = E.renderer.getContext(), px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const measure = (vis) => {
    for (const a of actors) a.c.setVisible(vis);
    for (let i = 0; i < 20; i++) { tick(1 / 60); sync(); }
    let tot = 0, upd = 0;
    for (let f = 0; f < frames; f++) {
      const t0 = performance.now();
      for (const a of actors) {
        a.t += 1 / 60;
        const st = stateFor(a, 1 / 60);
        const d = a.c.root.position.distanceTo(cam.position);
        st.lod = d < 15 ? 0 : d < 40 ? 1 : 2;
        if (vis) a.c.update(1 / 60, st);
      }
      const t1 = performance.now();
      E.render(1 / 60);
      sync();
      tot += performance.now() - t0; upd += t1 - t0;
    }
    const r = E.renderer.info.render;
    return { frameMs: +(tot / frames).toFixed(2), updateMs: +(upd / frames).toFixed(3), calls: r.calls, tris: r.triangles };
  };
  const base = measure(false);
  const withChars = measure(true);
  return { n, base, withChars, callsPerChar: +((withChars.calls - base.calls) / n).toFixed(2), msPerChar: +((withChars.frameMs - base.frameMs) / n).toFixed(3), updateMsPerChar: +(withChars.updateMs / n).toFixed(4) };
};

PRESETS.main();
cam.position.set(0, 1.5, -6); cam.lookAt(0, 1.0, 0);
let last = performance.now();
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!paused) tick(dt);
}
requestAnimationFrame(loop);
