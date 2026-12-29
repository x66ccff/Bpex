// Bpex loot bins (instanced, animated lids) and death boxes.
import * as THREE from 'three';
import { G, toast } from './state.js';
import { GeoBuilder } from '../world/geo.js';
import { TIERS, tierOf } from './defs.js';
import { topAt } from '../world/collision.js';
import { addBox } from '../world/collision.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _e = new THREE.Euler();

function toInstanced(group, count) {
  const out = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, count);
    im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    out.push(im);
  });
  return out;
}

export function buildLoot(spots) {
  const M = G.E.M;
  const W = 1.35, D = 0.72, H = 0.62;
  const body = new GeoBuilder(M);
  const dark = 0x2c343b, panel = 0x4a5a66, trim = 0x1b1f23;
  body.box(W, H - 0.08, D, 0, (H - 0.08) / 2 + 0.04, 0, panel, 'paint', { bevel: 0.05 });
  body.box(W + 0.06, 0.1, D + 0.06, 0, 0.05, 0, trim, 'metal', { bevel: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.box(0.1, H, 0.1, sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02), dark, 'metal', { bevel: 0.02 });
  body.box(W - 0.2, 0.05, 0.02, 0, H * 0.55, D / 2 + 0.01, 0, 'glow:43c8ff:5');
  body.box(W - 0.2, 0.05, 0.02, 0, H * 0.55, -D / 2 - 0.01, 0, 'glow:43c8ff:5');
  for (const sx of [-1, 1]) body.box(0.02, 0.05, D - 0.2, sx * (W / 2 + 0.01), H * 0.55, 0, 0, 'glow:43c8ff:5');
  body.box(0.3, 0.12, 0.05, 0, H * 0.3, D / 2 + 0.02, 0xd8b23a, 'paint');
  body.box(W - 0.14, 0.02, D - 0.14, 0, H - 0.02, 0, 0, 'glow:7fe6ff:3');
  const lid = new GeoBuilder(M);
  // one lid half, hinge at x=0, extends to +x
  lid.box(W / 2 - 0.02, 0.1, D + 0.02, W / 4, 0.05, 0, dark, 'paint', { bevel: 0.03 });
  lid.box(W / 2 - 0.12, 0.03, D - 0.2, W / 4, 0.11, 0, panel, 'metal');
  lid.box(0.04, 0.03, D - 0.25, W / 2 - 0.12, 0.11, 0, 0, 'glow:43c8ff:4');
  const n = spots.length;
  const bodies = toInstanced(body.build(), n), lidsL = toInstanced(lid.build(), n), lidsR = toInstanced(lid.build(), n);
  G.lootBins = spots.map((s, i) => {
    const y = s.y ?? topAt(s.x, s.z);
    const b = { x: s.x, y, z: s.z, ry: (Math.round((s.x * 7 + s.z * 3)) % 4) * (Math.PI / 2) + 0.0, open: false, openT: 0, i };
    _q.setFromEuler(_e.set(0, b.ry, 0)); _m.compose(_p.set(b.x, y, b.z), _q, _s);
    for (const im of bodies) im.setMatrixAt(i, _m);
    addBox(b.x - 0.7, b.z - 0.7, b.x + 0.7, b.z + 0.7, y, y + H, { kind: 'loot', noAO: true, ghost: false, noShot: false });
    return b;
  });
  const group = new THREE.Group();
  group.add(...bodies, ...lidsL, ...lidsR);
  G.E.scene.add(group);
  G.lootGroup = { group, bodies, lidsL, lidsR, H, W };
  for (const b of G.lootBins) placeLids(b);
}
function placeLids(b) {
  const L = G.lootGroup, k = Math.min(1, b.openT), ang = k * 1.9;
  const base = new THREE.Matrix4().compose(_p.set(b.x, b.y + L.H, b.z), _q.setFromEuler(_e.set(0, b.ry, 0)), _s);
  const mL = new THREE.Matrix4().makeTranslation(-L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(ang));
  const mR = new THREE.Matrix4().makeTranslation(L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeRotationZ(ang));
  const a = base.clone().multiply(mL), c = base.clone().multiply(mR);
  for (const im of L.lidsL) im.setMatrixAt(b.i, a);
  for (const im of L.lidsR) im.setMatrixAt(b.i, c);
  for (const im of [...L.lidsL, ...L.lidsR]) im.instanceMatrix.needsUpdate = true;
}

export function resetLoot() {
  for (const b of G.lootBins) { b.open = false; b.openT = 0; placeLids(b); }
  for (const d of G.deathBoxes) d.mesh.removeFromParent();
  G.deathBoxes = [];
}

let deathProto = null;
function deathMesh(tier) {
  if (!deathProto) {
    deathProto = {};
    for (const t of [1, 2, 3, 4]) {
      const B = new GeoBuilder(G.E.M);
      const hex = TIERS[t].color.replace('#', '');
      B.box(0.95, 0.75, 0.95, 0, 0.375, 0, 0x2a2e33, 'metal', { bevel: 0.06 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(0.06, 0.78, 0.06, sx * 0.47, 0.39, sz * 0.47, 0, `glow:${hex}:6`);
      for (const sy of [0.02, 0.76]) for (const sz of [-1, 1]) B.box(0.98, 0.05, 0.05, 0, sy, sz * 0.47, 0, `glow:${hex}:5`);
      B.box(0.5, 0.5, 0.02, 0, 0.42, 0.485, 0x15181b, 'metal');
      B.box(0.12, 0.3, 0.025, 0, 0.42, 0.49, 0, `glow:${hex}:3`);
      B.box(0.3, 0.12, 0.025, 0, 0.42, 0.49, 0, `glow:${hex}:3`);
      // holo banner pole
      B.box(0.03, 1.4, 0.03, 0.4, 1.4, 0.4, 0x6a7076, 'metal');
      B.box(0.6, 0.32, 0.01, 0.72, 1.92, 0.4, 0, `glow:${hex}:1.6`);
      deathProto[t] = B.build();
    }
  }
  return deathProto[tier].clone();
}
export function spawnDeathBox(u) {
  const y = topAt(u.x, u.z);
  const mesh = deathMesh(Math.max(1, tierOf(u.shieldMax)));
  mesh.position.set(u.x, y, u.z); mesh.rotation.y = Math.random() * 6.28;
  G.E.scene.add(mesh);
  G.deathBoxes.push({ x: u.x, y, z: u.z, mesh, death: true, name: u.name, empty: false });
  G.FX?.dust(_p.set(u.x, y, u.z), 4, [0.6, 0.5, 0.4], 1.5);
}

export function openLoot(b) {
  const P = G.player;
  if (b.death) {
    b.empty = true;
    P.items.cells += 2; P.items.batteries += 2; P.items.syringes += 2; P.items.medkits += 1; P.items.phoenix += 1;
    P.frags = Math.min(4, P.frags + 1); P.shield = Math.min(P.shieldMax, P.shield + 60);
    toast('自动拾取：大电+2 · 大血+1 · 小电+2 · 凤凰+1', 2.2);
    b.mesh.traverse((o) => { if (o.isMesh && o.material.isMeshBasicMaterial) o.visible = false; });
  } else {
    b.open = true;
    P.items.cells += 2; P.items.batteries += 1; P.items.syringes += 2; P.items.medkits += 1;
    P.shield = Math.min(P.shieldMax, P.shield + 25);
    toast('自动拾取：小电+2 · 大电+1 · 小血+2 · 大血+1', 1.8);
    for (let i = 0; i < 10; i++) G.FX?.glow(_p.set(b.x + (Math.random() - 0.5) * 1.1, b.y + 0.7, b.z + (Math.random() - 0.5) * 0.6), [0.5, 2.6, 4.2], 0.18, 0.7, 1 + Math.random() * 1.5);
  }
  G.A?.lootOpen(b); G.A?.pickup();
}

export function updateLoot(dt) {
  for (const b of G.lootBins) if (b.open && b.openT < 1) { b.openT = Math.min(1, b.openT + dt * 3.2); placeLids(b); }
}
