// Drop sequence: dropship flight (3rd-person orbit cam), jump, skydive steering, landing,
// bot squad releases and teammate formation.
import * as THREE from 'three';
import { G, toast, banner } from './state.js';
import { down, hit, input } from '../core/input.js';
import { GeoBuilder } from '../world/geo.js';
import { topAt, ground } from '../world/collision.js';
import { freeSpot } from './ai.js';
import { clamp, lerp, damp } from '../core/math.js';

const SHIP_Y = 112, Z0 = 160, SPEED = 32, AUTO_JUMP = 9.6;
const _v = new THREE.Vector3();

export function buildShip(M) {
  // Angular IMC Goblin-style heavy military VTOL dropship
  const B = new GeoBuilder(M);
  const hull = 0xd2cdc3, slate = 0x454d54, dark = 0x22272c, red = 0xc83a24, yellow = 0xd9a826;
  // main faceted armored fuselage (extruded side profile)
  const sideProf = [[-15.5, -1.0], [-12.0, -2.5], [10.5, -2.5], [14.0, -1.2], [14.0, 2.2], [8.0, 3.2], [-6.0, 3.0], [-11.5, 1.5], [-15.5, 0.2]];
  B.extrude(sideProf, 5.4, 0, 0, 0, hull, 'paint', { ry: -Math.PI / 2, bevel: 0.32 });
  // upper armored dorsal spine + dark trim
  B.box(3.4, 1.1, 17, 0, 3.1, 0.5, slate, 'paint', { bevel: 0.22 });
  B.box(5.8, 0.45, 5.2, 0, 1.8, 2.5, red, 'paint', { bevel: 0.08 });
  B.box(5.8, 0.28, 1.2, 0, 1.8, -4.5, yellow, 'paint', { bevel: 0.05 });
  // heavy ventral belly armor + landing skids
  B.box(4.8, 1.1, 19, 0, -2.7, -0.5, dark, 'metal', { bevel: 0.2 });
  for (const s of [-1, 1]) {
    B.box(0.55, 0.45, 12, s * 2.5, -3.55, -0.5, dark, 'metal', { bevel: 0.08 });
    B.box(1.1, 2.2, 13, s * 3.1, -0.4, -0.5, slate, 'paint', { bevel: 0.2 });
    B.box(0.14, 0.14, 16, s * 3.68, -1.1, -0.5, 0, 'glow:58d8ff:6');
  }
  // angular armored cockpit canopy + chin sensor turret
  B.box(3.2, 1.45, 4.4, 0, 1.05, -11.4, 0x0b1218, 'glass', { rx: 0.28, bevel: 0.18 });
  B.box(3.4, 0.22, 0.28, 0, 1.55, -10.8, dark, 'metal');
  B.box(0.24, 1.5, 0.24, 0, 1.05, -13.1, dark, 'metal');
  B.cyl(0.65, 0.55, 0.9, 0, -2.4, -12.6, dark, 'metal', { seg: 12 });
  B.cyl(0.14, 0.14, 2.4, 0, -2.55, -14.0, 0x1a1e22, 'metal', { rx: Math.PI / 2, seg: 8 });
  // forward swept heavy stub wings + twin tilt-rotor VTOL pods
  for (const s of [-1, 1]) {
    B.extrude([[0, 0], [8.5, 1.5], [10.8, 1.8], [10.8, 4.0], [0, 6.2]], 0.78, s * 2.8, 0.9, 0.6, hull, 'paint', { rx: Math.PI / 2, ry: s > 0 ? 0 : Math.PI, bevel: 0.14 });
    // main VTOL nacelle pod
    B.box(3.4, 2.6, 7.6, s * 9.8, 0.35, 2.6, dark, 'metal', { bevel: 0.28 });
    B.box(3.6, 0.65, 6.2, s * 9.8, 1.2, 2.4, red, 'paint', { bevel: 0.08 });
    B.box(2.5, 1.7, 0.4, s * 9.8, 0.35, -1.25, 0x0d1014, 'metal');
    B.box(2.4, 1.6, 0.22, s * 9.8, 0.35, 6.45, 0, 'glow:58d8ff:10');
    // ventral hover thruster ring
    B.cyl(1.15, 1.25, 0.6, s * 9.8, -1.1, 2.6, dark, 'metal', { seg: 14 });
    B.cyl(0.92, 0.92, 0.2, s * 9.8, -1.35, 2.6, 0, 'glow:58d8ff:8', { seg: 14 });
    // wingtip vertical stabilizer + nav light
    B.box(0.32, 3.0, 2.8, s * 11.7, 1.9, 4.2, slate, 'paint', { bevel: 0.08 });
    B.box(0.36, 0.55, 2.4, s * 11.7, 3.0, 4.2, red, 'paint');
    B.sphere(0.22, s * 11.9, 0.6, 2.8, 0, s > 0 ? 'glow:30ff60:10' : 'glow:ff3020:10');
    // canted twin tail fins
    B.extrude([[0, 0], [3.4, 0], [4.8, 4.6], [2.8, 4.6]], 0.38, s * 2.1, 2.6, 11.2, slate, 'paint', { ry: Math.PI / 2, rz: s * 0.28, bevel: 0.08 });
  }
  // open rear troop ramp + warm cabin bay lighting
  B.box(3.8, 0.28, 4.6, 0, -2.9, 15.2, dark, 'plate', { rx: 0.42 });
  B.box(3.2, 2.6, 0.25, 0, -0.6, 13.8, 0, 'glow:ffb068:4');
  const g = B.build({ name: 'ship' });
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function initDrop() {
  const ship = G.drop?.ship || buildShip(G.E.M);
  if (!ship.parent) G.E.scene.add(ship);
  ship.visible = true;
  G.drop = { phase: 'ship', t: 0, ship, sx: 0, sz: Z0, camYaw: Math.PI * 0.9, camPitch: -0.25, landT: 0 };
  const P = G.player;
  P.air = true; P.x = 0; P.y = SHIP_Y; P.z = Z0; P.yaw = 0; P.pitch = -0.6;
  // bot release schedule
  for (const sq of G.squads) {
    if (sq === G.my) continue;
    const cz = sq.reduce((a, u) => a + u.goal.z, 0) / sq.length;
    const rel = clamp((Z0 - cz) / SPEED, 0.3, AUTO_JUMP - 0.4) + Math.random() * 0.6;
    for (const u of sq) { u.release = rel; u.air = true; u.x = 0; u.y = SHIP_Y; u.z = Z0; if (u.char) u.char.setVisible(false); }
  }
  for (const u of G.my) if (u !== P) { u.air = true; if (u.char) u.char.setVisible(false); }
}

export function updateDrop(dt) {
  const D = G.drop, P = G.player, cam = G.E.camera;
  if (!D || !D.phase) { updateLateBots(dt); return; }
  D.t += dt;
  D.sz = Z0 - SPEED * D.t;
  D.ship.position.set(0, SHIP_Y + 1.5 + Math.sin(D.t * 0.9) * 0.4, D.sz);
  D.ship.rotation.set(Math.sin(D.t * 0.7) * 0.01, 0, Math.sin(D.t * 0.5) * 0.02);
  if (D.sz < -260) D.ship.visible = false;
  updateLateBots(dt);
  if (D.phase === 'ship') {
    P.x = 0; P.y = SHIP_Y; P.z = D.sz;
    // orbit camera
    D.camYaw += P.lookDX; D.camPitch = clamp(D.camPitch + P.lookDY, -0.9, 0.35);
    const dist = 38;
    _v.set(Math.sin(D.camYaw) * Math.cos(D.camPitch), -Math.sin(D.camPitch), Math.cos(D.camYaw) * Math.cos(D.camPitch)).multiplyScalar(dist);
    cam.position.set(0 + _v.x, SHIP_Y + 4 + _v.y, D.sz + _v.z);
    cam.lookAt(0, SHIP_Y + 1, D.sz - 4);
    cam.fov = damp(cam.fov, 70, 4, dt); cam.updateProjectionMatrix();
    P.yaw = cam.rotation.y; // keep heading for jump
    D.left = AUTO_JUMP - D.t;
    if ((hit('KeyE') && !G.ui.map) || D.t >= AUTO_JUMP) jump();
    G.A?.setShipHum(1);
    return;
  }
  G.A?.setShipHum(Math.max(0, 1 - (D.t - D.jumpT) * 0.5));
  if (D.phase === 'dive') {
    const e = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0) + input.stick.x;
    const fw = clamp(1 + 0.45 * ((down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0) - input.stick.y), 0.3, 1.45);
    const g = topAt(P.x, P.z);
    const alt = P.y - g;
    const iF = clamp(1.37 + P.pitch, 0.34, 1.22) * fw;
    const s = alt >= 11 ? 19 : 7;
    const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
    P.x += (cy * e * 0.8 - sy * iF) * s * dt;
    P.z += (-sy * e * 0.8 - cy * iF) * s * dt;
    const r = Math.hypot(P.x, P.z); if (r > 168) { P.x *= 168 / r; P.z *= 168 / r; }
    const vy = alt < 8 ? 6 : 10 + Math.max(0, -P.pitch) * 5.5;
    P.y -= vy * dt;
    P.diveSpeed = Math.hypot(s * iF, vy);
    if (g > 10 && P.y < 25 + g - 10 && P.y - g < 12) {
      // don't land on mesas: nudge to nearest free spot
      const f = freeSpot(P.x, P.z); P.x = f.x; P.z = f.z;
    }
    G.A?.setSkydive(clamp((P.diveSpeed - 6) / 16, 0, 1));
    // camera
    cam.position.set(P.x, P.y + 1.6, P.z);
    cam.rotation.set(P.pitch, P.yaw, Math.sin(D.t * 1.3) * 0.015 - e * 0.05);
    cam.fov = damp(cam.fov, 84 + clamp(vy - 10, 0, 8), 3, dt); cam.updateProjectionMatrix();
    // trail for formation mates + speed lines
    if (Math.random() < 0.8) G.FX.trail(_v.set(P.x + (Math.random() - 0.5) * 3, P.y - 2.5, P.z + (Math.random() - 0.5) * 3), [0.75, 0.8, 0.85], 0.4, 0.6);
    // teammates hold formation
    G.my.forEach((u, i) => {
      if (u === P || !u.air) return;
      const side = i === 1 ? 1 : -1;
      u.x = damp(u.x, P.x + cy * 3.4 * side - sy * 5, 4, dt);
      u.z = damp(u.z, P.z - sy * 3.4 * side - cy * 5, 4, dt);
      u.y = damp(u.y, P.y - 1.2, 4, dt);
      u.yaw = P.yaw;
      skyPose(u, dt, true);
    });
    if (P.y <= g + 0.05) land();
  }
}

function jump() {
  const D = G.drop, P = G.player;
  D.phase = 'dive'; D.jumpT = D.t;
  P.x = 0 + (Math.random() - 0.5) * 2; P.z = D.sz + 12; P.y = SHIP_Y - 3;
  P.pitch = clamp(G.E.camera.rotation.x, -1.24, -0.24);
  P.yaw = G.E.camera.rotation.y;
  G.A?.dropJump();
  toast('W A S D 调整航向  ·  视角向下加速  ·  低空自动制动', 3);
  G.my.forEach((u, i) => { if (u !== P) { u.x = P.x; u.z = P.z; u.y = P.y; if (u.char) u.char.setVisible(true); } });
}

function land() {
  const D = G.drop, P = G.player;
  P.air = false; P.landed = true; P.ground = true; P.vy = 0; P.vx = P.vz = 0;
  P.y = topAt(P.x, P.z);
  P.pitch = -0.06; P.shake = 0.03;
  D.phase = '';
  G.banner = null;
  G.A?.landing(); G.A?.setSkydive(0);
  G.FX.dust(_v.set(P.x, P.y, P.z), 10);
  if (G.ping) G.ping.until = Math.max(G.ping.until, G.t + 21);
  toast('已着陆  ·  中键标点，按住中键下令', 2.4);
  // teammates drop on their goal near the player
  G.my.forEach((u, i) => {
    if (u === P) return;
    const side = i === 1 ? 1 : -1;
    const f = freeSpot(P.x + side * 4, P.z + 3);
    u.goal = f; u.dropAfter = true;
  });
}

function skyPose(u, dt, jet) {
  if (!u.char) return;
  u.char.root.position.set(u.x, u.y, u.z);
  u.char.root.rotation.y = u.yaw;
  u.char.update(dt, { speed: 0, moveAngle: 0, air: true, vy: -12, skydive: u.y - topAt(u.x, u.z) > 9 ? 1 : 0.3, jet, down: false, aimPitch: 0, firing: false, lod: Math.hypot(u.x - G.player.x, u.z - G.player.z) < 40 ? 0 : 1 });
  if (Math.random() < 0.5) G.FX.trail(_v.set(u.x, u.y + 0.8, u.z), u.team === 0 ? [0.45, 0.75, 0.95] : [0.95, 0.55, 0.35], 0.5, 1.2);
}

// airborne bots (enemy squads after release, teammates after the player lands)
function updateLateBots(dt) {
  const D = G.drop, P = G.player;
  for (const u of G.units) {
    if (u === P || !u.air || !u.alive) continue;
    if (u.team === 0) {
      if (!u.dropAfter) continue;
      // descend fast to goal
      u.x = damp(u.x, u.goal.x, 3, dt); u.z = damp(u.z, u.goal.z, 3, dt);
      u.y -= 12 * dt;
      const g = topAt(u.x, u.z);
      skyPose(u, dt, true);
      if (u.y <= g + 0.05) { u.y = g; u.air = false; u.ground = true; u.dropAfter = false; u.fireTimer = 0.96; u.vx = u.vy = u.vz = 0; }
      continue;
    }
    if (!D || D.t < u.release) continue;
    if (u.flyT === undefined) { u.flyT = 0; u.fx = 0; u.fz = Z0 - SPEED * u.release; if (u.char) u.char.setVisible(true); }
    u.flyT += dt;
    const k = Math.min(1, u.flyT / 8.8);
    const e = 1 - Math.pow(1 - k, 1.6);
    const gx = u.goal.x, gz = u.goal.z;
    u.x = lerp(u.fx, gx, e); u.z = lerp(u.fz, gz, e);
    const g = topAt(u.x, u.z);
    u.y = lerp(SHIP_Y, g, k);
    u.yaw = Math.atan2(-(gx - u.fx), -(gz - u.fz));
    const dP = Math.hypot(u.x - P.x, u.z - P.z);
    if (dP < 160) skyPose(u, dt, true); else if (u.char) u.char.setVisible(false);
    if (k >= 1) { u.air = false; u.ground = true; u.y = g; u.vx = u.vy = u.vz = 0; u.fireTimer = 1 + Math.random(); }
  }
}
