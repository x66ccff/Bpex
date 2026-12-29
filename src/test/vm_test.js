// Viewmodel test bench: world backdrop + ViewModel driven by an interactive mini-controller,
// plus deterministic posing hooks for screenshots:
//   __pose({ ...state overrides, values may be functions of t }, seconds)  -> simulates at 60 Hz, then freezes
//   __resume()  -> back to interactive mode;  __state = {...} merged every live frame
import * as THREE from 'three';
import { Engine } from '../render/engine.js';
import { buildTerrain, heightAt, flatten } from '../world/terrain.js';
import { GeoBuilder } from '../world/geo.js';
import { ViewModel } from '../game/viewmodel.js';

const settings = { quality: 1 };
flatten(0, 0, 40, 30, 0);
const E = new Engine(document.getElementById('view'), settings);
E.scene.add(buildTerrain(E.M));
const B = new GeoBuilder(E.M);
B.box(10, 6, 8, 10, 3, -20, 0xd8d0c0, 'concrete');
B.box(10.2, 0.6, 8.2, 10, 6.3, -20, 0xb94729, 'paint');
B.box(7.3, 2.9, 3, -6, 1.45, -16, 0x2f6d8a, 'corrugated');
B.box(7.3, 2.9, 3, -6, 4.35, -16, 0xc48b36, 'corrugated');
B.box(2, 1.5, 2, 2, 0.75, -10, 0x4a5258, 'metal', { bevel: 0.08 });
B.box(4, 8, 4, -20, 4, -40, 0xffffff, 'rock');
E.scene.add(B.build());
const cam = E.camera;
cam.position.set(0, heightAt(0, 10) + 1.7, 10);
cam.rotation.set(-0.03, 0.25, 0);

const vm = new ViewModel(E);
window.__E = E; window.__vm = vm;

const base = () => ({ gun: 0, ads: 0, speed: 0, sprint: false, grounded: true, crouch: false, slide: 0, step: 0, lookDX: 0, lookDY: 0, fired: false, kick: 0, mode: 'auto',
  reload: -1, swap: 0, heal: -1, inspect: -1, punch: -1, grenade: false, throwT: -1, ammo: 24, cap: 30, land: 0, holster: false, time: 0 });
const S = base();
window.__state = {};
window.__events = [];

// ---------- interactive controller
const keys = {};
let mouseL = false, mouseR = false, adsS = 0, kick = 0, fireCd = 0, timers = { reload: -1, swap: 0, heal: -1, inspect: -1, punch: -1, throwT: -1 };
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Digit1' || e.code === 'Digit2') { const g = e.code === 'Digit1' ? 0 : 1; if (g !== S.gun) { S.gun = g; S.cap = g ? 5 : 30; S.ammo = S.cap; timers.swap = 1; } S.grenade = false; }
  if (e.code === 'KeyR' && timers.reload < 0) timers.reload = 0;
  if (e.code === 'KeyF') timers.inspect = 0;
  if (e.code === 'KeyV') timers.punch = 0;
  if (e.code === 'KeyH') timers.heal = 0;
  if (e.code === 'KeyG') S.grenade = !S.grenade;
  if (e.code === 'KeyC') S.crouch = !S.crouch;
  if (e.code === 'Space' && S.grounded) { S.grounded = false; setTimeout(() => { S.grounded = true; S.land = 1; }, 600); }
});
addEventListener('keyup', (e) => (keys[e.code] = false));
const cv = document.getElementById('view');
cv.addEventListener('mousedown', (e) => { if (e.button === 0) { mouseL = true; if (S.grenade && timers.throwT < 0) timers.throwT = 0; } if (e.button === 2) mouseR = true; cv.requestPointerLock?.(); });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
let mdx = 0, mdy = 0;
addEventListener('mousemove', (e) => { if (document.pointerLockElement) { mdx += e.movementX * 0.0022; mdy -= e.movementY * 0.0022; } });

function liveState(dt) {
  const mv = (keys.KeyW ? 1 : 0) + (keys.KeyS ? 1 : 0) + (keys.KeyA ? 1 : 0) + (keys.KeyD ? 1 : 0);
  S.sprint = !!keys.ShiftLeft && mv > 0;
  S.speed = mv ? (S.sprint ? 7.2 : 4.6) : 0;
  S.step += S.speed * dt * 1.45;
  adsS = THREE.MathUtils.damp(adsS, mouseR && !S.sprint ? 1 : 0, 14, dt); S.ads = adsS;
  S.lookDX = mdx; S.lookDY = mdy; cam.rotation.y -= mdx; cam.rotation.x = THREE.MathUtils.clamp(cam.rotation.x + mdy, -1.4, 1.4); mdx = mdy = 0;
  S.fired = false; fireCd -= dt;
  if (mouseL && !S.grenade && timers.reload < 0 && timers.swap <= 0 && fireCd <= 0 && S.ammo > 0) {
    S.fired = true; S.ammo--; fireCd = S.gun ? 0.75 : 1 / 12; kick = Math.min(1.5, kick + (S.gun ? 0.9 : 0.16));
  }
  kick *= Math.exp(-dt * 5); S.kick = kick;
  const dur = { reload: S.gun ? 2.06 : 1.63, heal: 3.0, punch: 0.53, throwT: 0.9 };
  for (const k of ['reload', 'heal', 'punch', 'throwT']) if (timers[k] >= 0) { timers[k] += dt / dur[k]; if (timers[k] >= 1) { timers[k] = -1; if (k === 'reload') S.ammo = S.cap; } }
  if (timers.inspect >= 0) { timers.inspect += dt; if (timers.inspect > 2) timers.inspect = -1; }
  if (timers.swap > 0) timers.swap = Math.max(0, timers.swap - dt / 0.24);
  S.reload = timers.reload; S.heal = timers.heal; S.punch = timers.punch; S.throwT = timers.throwT; S.inspect = timers.inspect; S.swap = timers.swap;
  S.land *= Math.exp(-dt * 8);
  Object.assign(S, window.__state);
}

// ---------- deterministic posing
let frozen = false;
window.__pose = (st = {}, secs = 1, opts = {}) => {
  frozen = true;
  const s = base(); Object.assign(s, opts.base || {});
  const n = Math.max(1, Math.round(secs * 60)), dt = 1 / 60;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    for (const k in st) s[k] = typeof st[k] === 'function' ? st[k](t, i, n) : st[k];
    if (typeof st.step !== 'function') s.step = (s.step0 || 0) + t * (s.speed || 0) * 1.45;
    s.time = t;
    const ev = vm.update(dt, s);
    if (ev.length) window.__events.push(...ev.map((e) => `${t.toFixed(2)}:${e}`));
  }
  return window.__events.slice(-20);
};
window.__resume = () => { frozen = false; };
window.__vmcam = (p, t) => { const c = E.vmCamera; if (!p) { c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); } else { c.position.set(...p); c.lookAt(...t); } c.updateMatrixWorld(); };
window.__cam = (x, y, z, yaw, pitch) => { cam.position.set(x, y, z); cam.rotation.set(pitch, yaw, 0); };

let last = performance.now();
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!frozen) { liveState(dt); const ev = vm.update(dt, S); if (ev.length) window.__events.push(...ev); }
  E.render(frozen ? 0 : dt);
}
requestAnimationFrame(loop);
