// Third-person procedural soldier characters (bots / teammates / enemies).
// Everything is built from code: rigid-skinned armour/fabric/glow parts merged into ONE SkinnedMesh per
// material (3 draw calls per character), geometry shared per (legend, palette, ally) variant, each
// instance owns its own bones. Procedural animation: gait with foot plant (2-bone IK), strafing/backpedal,
// crouch, jump, skydive + jet flames, knocked-down kneel/crawl, recoil, aim pitch, flinch, death collapse.
import * as THREE from 'three';
import { GeoBuilder } from '../world/geo.js';
import { triplanar } from '../render/materials.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion;
const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrap = (a) => { a = (a + PI) % TAU; if (a < 0) a += TAU; return a - PI; };

// ---------------------------------------------------------------- palettes (gritty Bpex military tones)
export const LEGENDS = [
  { name: '岚锋', role: 'assault', pal: { armor: 0x4b535c, armor2: 0x22262c, cloth: 0x32373e, cloth2: 0x1b1e22, accent: 0xc95524, boot: 0x212428, metal: 0x5c626a } },
  { name: '夜枭', role: 'recon', pal: { armor: 0x434e54, armor2: 0x1f272c, cloth: 0x344247, cloth2: 0x171d20, accent: 0x3da8bc, boot: 0x1e2428, metal: 0x505a62 } },
  { name: '白鹭', role: 'support', pal: { armor: 0x9aa096, armor2: 0x363e3c, cloth: 0x46524e, cloth2: 0x222826, accent: 0x49b884, boot: 0x282d2b, metal: 0x6b7370 } },
];
export const ENEMY_PALETTES = [
  { name: 'crimson', armor: 0x9a2226, armor2: 0x2b2a2d, cloth: 0x3d2e2d, cloth2: 0x1e1818, accent: 0xff4a32, boot: 0x231d1d, metal: 0x5b5555 },
  { name: 'desert', armor: 0xc8a978, armor2: 0x5d5040, cloth: 0x7b6a4f, cloth2: 0x3a3226, accent: 0xe2782a, boot: 0x4a3d2e, metal: 0x6c6458 },
  { name: 'olive', armor: 0x606d3b, armor2: 0x2f3425, cloth: 0x4a5037, cloth2: 0x24271c, accent: 0xc9d34a, boot: 0x2b2c22, metal: 0x5c5f52 },
  { name: 'navy', armor: 0x253b66, armor2: 0x161a22, cloth: 0x2c3544, cloth2: 0x161a22, accent: 0x4fa3ff, boot: 0x1a1d24, metal: 0x575e6a },
  { name: 'charcoal', armor: 0x393c41, armor2: 0x1b1c1f, cloth: 0x27292c, cloth2: 0x141516, accent: 0xff5a1f, boot: 0x18191b, metal: 0x55575a },
  { name: 'bone', armor: 0xdcd5c5, armor2: 0x6f685d, cloth: 0x8d8679, cloth2: 0x45413a, accent: 0xb83a2e, boot: 0x3e3a34, metal: 0x7d776c },
  { name: 'purple', armor: 0x5c3484, armor2: 0x201a29, cloth: 0x3c3148, cloth2: 0x1b1622, accent: 0xd65cff, boot: 0x1c1822, metal: 0x5d5866 },
  { name: 'rust', armor: 0xa04d24, armor2: 0x3b2b23, cloth: 0x5b4131, cloth2: 0x2a1f18, accent: 0xffb347, boot: 0x2c211b, metal: 0x6a5a50 },
];
export const ALLY_GLOW = 0x48e2ff;
export const ENEMY_GLOW = 0xff4012;

// ---------------------------------------------------------------- rig
const ROOT = 0, HIPS = 1, SPINE = 2, CHEST = 3, NECK = 4, HEAD = 5;
const CLAV_L = 6, UARM_L = 7, LARM_L = 8, HAND_L = 9, CLAV_R = 10, UARM_R = 11, LARM_R = 12, HAND_R = 13;
const THIGH_L = 14, SHIN_L = 15, FOOT_L = 16, THIGH_R = 17, SHIN_R = 18, FOOT_R = 19;
const GUN = 20, JET_L = 21, JET_R = 22, FLASH = 23, ANT = 24;
const UARM_LEN = 0.3, LARM_LEN = 0.265, THIGH_LEN = 0.43, SHIN_LEN = 0.415, ANKLE = 0.085;
const MUZZLE = new V3(0, 0.04, -0.635);

const J = {
  root: [0, 0, 0], hips: [0, 0.97, 0], spine: [0, 1.07, 0], chest: [0, 1.24, 0], neck: [0, 1.49, 0], head: [0, 1.575, 0],
  clavL: [-0.035, 1.44, 0], uarmL: [-0.195, 1.425, 0.01], larmL: [-0.195, 1.125, 0.01], handL: [-0.195, 0.86, 0.01],
  clavR: [0.035, 1.44, 0], uarmR: [0.195, 1.425, 0.01], larmR: [0.195, 1.125, 0.01], handR: [0.195, 0.86, 0.01],
  thighL: [-0.1, 0.93, 0], shinL: [-0.1, 0.5, 0], footL: [-0.1, ANKLE, 0],
  thighR: [0.1, 0.93, 0], shinR: [0.1, 0.5, 0], footR: [0.1, ANKLE, 0],
  gun: [0.125, 1.295, -0.27],
};
// per-legend rig extras: jet thruster housings (centre in world bind space, tilt, length), antenna base, gun holster depth
const RIG = [
  { jet: { c: [0.13, 1.41, 0.19], rx: -0.35, rz: 0.2, len: 0.2 }, ant: [0, 1.8, 0], holsterZ: 0.25 },
  { jet: { c: [0.085, 1.13, 0.135], rx: -0.5, rz: 0.15, len: 0.1 }, ant: [0.128, 1.785, 0.05], holsterZ: 0.24 },
  { jet: { c: [0.1, 1.085, 0.22], rx: -0.2, rz: 0.1, len: 0.08 }, ant: [0, 1.8, 0], holsterZ: 0.34 },
];
function jetFrame(r, s) {
  const q = new Q().setFromEuler(new THREE.Euler(r.rx, 0, s * r.rz, 'YXZ'));
  const dir = new V3(0, -1, 0).applyQuaternion(q);
  const c = new V3(s * r.c[0], r.c[1], r.c[2]);
  return { q, dir, c, exit: c.clone().addScaledVector(dir, r.len * 0.5 + 0.01) };
}

function makeTemplate(legend) {
  const r = RIG[legend];
  const jl = jetFrame(r.jet, -1), jr = jetFrame(r.jet, 1);
  const I = new Q();
  const defs = [
    ['root', -1, J.root], ['hips', ROOT, J.hips], ['spine', HIPS, J.spine], ['chest', SPINE, J.chest], ['neck', CHEST, J.neck], ['head', NECK, J.head],
    ['clavL', CHEST, J.clavL], ['uarmL', CLAV_L, J.uarmL], ['larmL', UARM_L, J.larmL], ['handL', LARM_L, J.handL],
    ['clavR', CHEST, J.clavR], ['uarmR', CLAV_R, J.uarmR], ['larmR', UARM_R, J.larmR], ['handR', LARM_R, J.handR],
    ['thighL', HIPS, J.thighL], ['shinL', THIGH_L, J.shinL], ['footL', SHIN_L, J.footL],
    ['thighR', HIPS, J.thighR], ['shinR', THIGH_R, J.shinR], ['footR', SHIN_R, J.footR],
    ['gun', CHEST, J.gun], ['jetL', CHEST, jl.exit.toArray(), jl.q], ['jetR', CHEST, jr.exit.toArray(), jr.q],
    ['flash', GUN, new V3().fromArray(J.gun).add(MUZZLE).toArray()], ['ant', HEAD, r.ant],
  ].map(([name, parent, pos, q]) => ({ name, parent, wpos: new V3().fromArray(pos), wq: (q || I).clone() }));
  for (const d of defs) {
    if (d.parent < 0) { d.lpos = d.wpos.clone(); d.lquat = d.wq.clone(); continue; }
    const p = defs[d.parent], pi = p.wq.clone().invert();
    d.lpos = d.wpos.clone().sub(p.wpos).applyQuaternion(pi);
    d.lquat = pi.multiply(d.wq);
  }
  const bones = defs.map((d) => { const b = new THREE.Bone(); b.name = d.name; b.position.copy(d.lpos); b.quaternion.copy(d.lquat); return b; });
  defs.forEach((d, i) => { if (d.parent >= 0) bones[d.parent].add(bones[i]); });
  bones[0].updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  return { defs, bones, skeleton, inverses: skeleton.boneInverses, jl, jr, rig: r };
}

// ---------------------------------------------------------------- geometry helpers
const _gc = new Map();
const gc = (k, f) => { let g = _gc.get(k); if (!g) { g = f(); _gc.set(k, g); } return g; };
// rounded box with independent top/bottom X/Z taper (normals corrected for the taper)
function taperGeo(w, h, d, r, seg, txT, tzT, txB, tzB) {
  return gc(`tp${w},${h},${d},${r},${seg},${txT},${tzT},${txB},${tzB}`, () => {
    const g = r <= 0 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
    if (txT === 1 && tzT === 1 && txB === 1 && tzB === 1) return g;
    const p = g.attributes.position, n = g.attributes.normal;
    const dkx = (txT - txB) / h, dkz = (tzT - tzB) / h;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = y / h + 0.5;
      const kx = lerp(txB, txT, t), kz = lerp(tzB, tzT, t);
      p.setXYZ(i, x * kx, y, z * kz);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      const mx = nx / kx, mz = nz / kz, my = ny - (x * dkx / kx) * nx - (z * dkz / kz) * nz;
      const l = Math.hypot(mx, my, mz) || 1;
      n.setXYZ(i, mx / l, my / l, mz / l);
    }
    return g;
  });
}
const band = (ts, tl, seg) => gc(`band${ts},${tl},${seg}`, () => new THREE.CylinderGeometry(1, 1, 1, seg, 1, true, ts, tl));
const sphP = (ps, pl, ts, tl, ws = 18, hs = 8) => gc(`sph${ps},${pl},${ts},${tl},${ws},${hs}`, () => new THREE.SphereGeometry(1, ws, hs, ps, pl, ts, tl));
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();
// recon cowl: sphere shell with a face opening, deformed into a peaked hood that drapes onto the shoulders
function hoodGeo(open) {
  return gc('hood' + open, () => {
    const g = open ? new THREE.SphereGeometry(1, 16, 7, -PI / 2 + 0.95, TAU - 1.9, 0.95, 1.3) : new THREE.SphereGeometry(1, 18, 5, 0, TAU, 0, 0.95);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const top = Math.max(0, y), low = Math.max(0, -y);
      if (z < 0) { z -= 0.3 * top * -z; y += 0.1 * top * -z; }
      if (z > 0) { z += 0.18 * top * z + 0.3 * low * z; y -= 0.12 * low * z; }
      y += 0.12 * Math.max(0, y - 0.75) * (z > 0 ? 1 : 0.3);
      x *= 1 + 0.3 * low;
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const ONE = new V3(1, 1, 1);

// ---------------------------------------------------------------- variant builder
function buildVariant(M, legend, P, glowHex, mats, T) {
  const B = new GeoBuilder(M, { skinned: true });
  const A = mats.paint, F = mats.fabric, G = mats.glow;
  const _mm = new THREE.Matrix4();
  const at = (bone, pos, q) => {
    B.bone = bone; B.stack.length = 1;
    if (q) { _mm.compose(new V3().fromArray(pos), q, ONE); B.pushMatrix(_mm); } else B.push(pos[0], pos[1], pos[2]);
  };
  const bx = (w, h, d, x, y, z, c, m = A, o = {}) =>
    B.add(taperGeo(w, h, d, o.r ?? Math.min(w, h, d) * 0.3, o.seg ?? 1, o.tx ?? 1, o.tz ?? 1, o.bx ?? 1, o.bz ?? 1), m, c, x, y, z, o);
  const el = (rx, ry, rz, x, y, z, c, m = A, o = {}) => B.sphere(1, x, y, z, c, m, { seg: 10, ...o, sx: rx, sy: ry, sz: rz });
  const lathe = (pts, x, y, z, c, m = F, o = {}) => B.lathe(pts, x, y, z, c, m, { seg: 10, ...o });
  const cap = (r, l, x, y, z, c, m = F, o = {}) => B.add(gc(`cap${r},${l}`, () => new THREE.CapsuleGeometry(r, l, 3, 10)), m, c, x, y, z, o);
  const cyl = (rt, rb, h, x, y, z, c, m = A, o = {}) => B.cyl(rt, rb, h, x, y, z, c, m, { seg: 12, ...o });
  const glow = (g, k) => { const a = g.attributes.color.array; for (let i = 0; i < a.length; i++) a[i] *= k; return g; };
  const L = legend;
  const ps = [1.04, 0.86, 1.1][L]; // pauldron scale
  const accentGlow = P.accent;

  // ---------------- hips (full tactical utility belt + pelvis armor bridging torso & thighs cleanly)
  at(HIPS, J.hips);
  el(0.172, 0.132, 0.13, 0, -0.045, 0.005, P.cloth, F);
  bx(0.37, 0.072, 0.258, 0, 0.03, 0, P.armor2, A, { r: 0.022 });
  bx(0.08, 0.056, 0.036, 0, 0.032, -0.132, P.metal, A, { r: 0.008 });
  glow(bx(0.034, 0.008, 0.006, 0, 0.032, -0.15, glowHex, G, { r: 0 }), 3);
  for (const s of [-1, 1]) {
    bx(0.078, 0.095, 0.058, s * 0.134, 0.002, -0.105, P.cloth2, F, { r: 0.015, ry: -s * 0.45 });
    bx(0.115, 0.165, 0.036, s * 0.184, -0.065, -0.01, P.armor, A, { r: 0.012, rz: s * 0.18, ry: s * 0.12, bx: 1.1 });
    bx(0.068, 0.095, 0.056, s * 0.105, 0.0, 0.126, P.cloth2, F, { r: 0.015 });
  }
  bx(0.135, 0.115, 0.036, 0, -0.078, -0.114, P.armor2, A, { r: 0.012, rx: -0.12, bx: 0.72 });

  // ---------------- spine
  at(SPINE, J.spine);
  bx(0.27, 0.2, 0.19, 0, 0.07, 0.005, P.cloth, F, { r: 0.06, seg: 2, tx: 1.12, tz: 1.05 });
  bx(0.17, 0.055, 0.03, 0, 0.045, -0.098, P.armor2, A, { r: 0.012 });
  bx(0.18, 0.055, 0.03, 0, 0.108, -0.102, P.armor2, A, { r: 0.012 });

  // ---------------- chest
  at(CHEST, J.chest);
  bx(0.36, 0.27, 0.22, 0, 0.1, 0.012, P.cloth, F, { r: 0.07, seg: 2, bx: 0.8, bz: 0.88 });
  // multi-layered angled Pilot/Legend breastplate + tactical harness + chest pouches
  bx(0.37, 0.21, 0.085, 0, 0.128, -0.088, P.armor, A, { r: 0.03, seg: 2, bx: 0.74, rx: -0.12 });
  bx(0.24, 0.11, 0.04, 0, 0.165, -0.12, P.armor2, A, { r: 0.015, rx: -0.14, bx: 0.82 });
  bx(0.045, 0.15, 0.022, 0, 0.115, -0.135, P.accent, A, { r: 0.008, rx: -0.1, bx: 0.6 });
  for (const s of [-1, 1]) {
    bx(0.042, 0.22, 0.025, s * 0.11, 0.14, -0.118, P.cloth2, F, { r: 0.006, rx: -0.1, rz: s * 0.14 });
    bx(0.056, 0.078, 0.036, s * 0.11, 0.02, -0.118, P.cloth2, F, { r: 0.01 });
  }
  bx(0.3, 0.07, 0.06, 0, 0.0, -0.082, P.armor2, A, { r: 0.02, bx: 0.9 });
  bx(0.33, 0.25, 0.065, 0, 0.12, 0.11, P.armor2, A, { r: 0.03, bx: 0.8 });
  // sculpted high armored collar
  B.torus(0.092, 0.042, 0, 0.258, 0.012, P.armor2, A, { rx: PI / 2 });
  bx(0.24, 0.068, 0.14, 0, 0.265, 0.045, P.armor, A, { r: 0.02, rx: 0.22 });
  B.lathe([[0.1, 0.0], [0.098, 0.03], [0.078, 0.06]], 0, 0.235, 0.008, P.armor2, A, { seg: 14 });
  for (const s of [-1, 1]) el(0.085, 0.05, 0.08, s * 0.1, 0.215, 0.02, P.cloth, F);
  glow(bx(0.036, 0.012, 0.008, 0.095, 0.175, -0.143, glowHex, G, { r: 0, rx: -0.12 }), 4.5);

  // ---------------- neck
  at(NECK, J.neck);
  cap(0.058, 0.04, 0, 0.04, 0.01, P.cloth2, F);
  cyl(0.062, 0.078, 0.085, 0, 0.035, 0.008, P.armor2, A, { seg: 14 });

  // ---------------- arms
  for (const s of [-1, 1]) {
    const l = s < 0;
    at(l ? CLAV_L : CLAV_R, l ? J.clavL : J.clavR);
    el(0.075, 0.032, 0.085, s * 0.085, 0.02, 0.01, P.armor2, A);

    at(l ? UARM_L : UARM_R, l ? J.uarmL : J.uarmR);
    lathe([[0, -0.31], [0.052, -0.29], [0.058, -0.2], [0.066, -0.09], [0.064, 0], [0.046, 0.035], [0, 0.045]], 0, 0, 0, P.cloth, F);
    el(0.1 * ps, 0.064 * ps, 0.11 * ps, s * 0.024, 0.035, 0, P.armor, A, { rz: -s * 0.3, seg: 14 });
    el(0.092 * ps, 0.045 * ps, 0.1 * ps, s * 0.045, -0.03, 0, P.armor2, A, { rz: -s * 0.45 });
    bx(0.13 * ps, 0.026, 0.15 * ps, s * 0.035, 0.088 * ps, 0, P.armor, A, { r: 0.012, rz: -s * 0.3, tx: 0.8, tz: 0.85 });
    bx(0.03, 0.02, 0.16 * ps, s * 0.075, 0.085 * ps, 0, P.accent, A, { r: 0.008, rz: -s * 0.55 });

    at(l ? LARM_L : LARM_R, l ? J.larmL : J.larmR);
    lathe([[0, -0.275], [0.038, -0.265], [0.042, -0.2], [0.052, -0.08], [0.05, 0], [0.034, 0.03], [0, 0.035]], 0, 0, 0, P.cloth, F);
    bx(0.096, 0.17, 0.1, 0, -0.13, 0, P.armor, A, { r: 0.024, bx: 0.82, bz: 0.84 });
    bx(0.1, 0.03, 0.104, 0, -0.04, 0, P.armor2, A, { r: 0.01 });
    el(0.05, 0.055, 0.045, 0, 0, 0.03, P.armor2, A);
    glow(bx(0.006, 0.045, 0.012, s * 0.044, -0.12, -0.025, glowHex, G, { r: 0 }), 3);

    at(l ? HAND_L : HAND_R, l ? J.handL : J.handR);
    bx(0.042, 0.09, 0.088, 0, -0.045, 0, P.cloth2, F, { r: 0.016 });
    bx(0.042, 0.05, 0.082, -s * 0.024, -0.095, 0, P.cloth2, F, { r: 0.016 });
    cap(0.014, 0.035, -s * 0.018, -0.045, -0.05, P.cloth2, F, { rx: 0.5, rz: s * 0.3 });
    bx(0.014, 0.055, 0.07, s * 0.022, -0.06, 0, P.armor2, A, { r: 0 });
  }

  // ---------------- legs
  for (const s of [-1, 1]) {
    const l = s < 0;
    at(l ? THIGH_L : THIGH_R, l ? J.thighL : J.thighR);
    lathe([[0, -0.46], [0.062, -0.44], [0.072, -0.37], [0.088, -0.24], [0.102, -0.1], [0.1, -0.02], [0.082, 0.035], [0, 0.06]], 0, 0, 0, P.cloth, F, { sz: 0.92 });
    bx(0.1, 0.19, 0.045, s * 0.065, -0.17, -0.066, P.armor, A, { r: 0.016, ry: -s * 0.6, bx: 0.82 });
    if (!l) {
      bx(0.06, 0.15, 0.11, 0.095, -0.2, 0.01, P.cloth2, F, { r: 0.02 });
      B.torus(0.088, 0.012, 0, -0.27, 0, P.cloth2, F, { rx: PI / 2 });
    } else bx(0.05, 0.08, 0.075, -0.095, -0.13, 0.005, P.cloth2, F, { r: 0.015 });
    if (L === 1) bx(0.13, 0.4, 0.022, s * 0.01, -0.17, 0.105, P.cloth, F, { r: 0.008, rx: 0.06, bx: 1.25 }); // coat tails

    at(l ? SHIN_L : SHIN_R, l ? J.shinL : J.shinR);
    lathe([[0, -0.4], [0.05, -0.38], [0.055, -0.3], [0.074, -0.14], [0.072, -0.04], [0.062, 0.02], [0, 0.045]], 0, 0, 0, P.cloth, F);
    el(0.066, 0.08, 0.055, 0, 0, -0.054, P.armor2, A);
    el(0.038, 0.036, 0.02, 0, 0.01, -0.102, P.accent, A);
    bx(0.095, 0.21, 0.05, 0, -0.175, -0.054, P.armor, A, { r: 0.018, bx: 0.78, rx: 0.04 });
    bx(0.122, 0.14, 0.138, 0, -0.33, 0.004, P.boot, A, { r: 0.032 });

    at(l ? FOOT_L : FOOT_R, l ? J.footL : J.footR);
    bx(0.114, 0.09, 0.245, 0, -0.02, -0.055, P.boot, A, { r: 0.032, tx: 0.92 });
    bx(0.124, 0.032, 0.265, 0, -0.069, -0.058, 0x1b1b1c, A, { r: 0.01 });
    el(0.054, 0.038, 0.06, 0, -0.018, -0.145, P.armor2, A);
  }

  // ---------------- rifle (gun bone; local: origin at top of pistol grip, barrel -Z)
  at(GUN, J.gun);
  const gm = 0x26282c, gm2 = 0x34373c, poly = mix(P.armor2, 0x2c2e32, 0.5);
  bx(0.052, 0.075, 0.3, 0, 0.035, -0.03, gm, A, { r: 0.01 });
  bx(0.046, 0.05, 0.11, 0, -0.005, -0.07, gm2, A, { r: 0.008 });
  bx(0.058, 0.062, 0.27, 0, 0.035, -0.315, poly, A, { r: 0.012 });
  bx(0.061, 0.012, 0.16, 0, 0.05, -0.33, P.accent, A, { r: 0 });
  bx(0.028, 0.014, 0.4, 0, 0.079, -0.15, gm, A, { r: 0 });
  cyl(0.012, 0.012, 0.16, 0, 0.04, -0.52, gm, A, { rx: PI / 2, seg: 8 });
  cyl(0.02, 0.02, 0.06, 0, 0.04, -0.6, gm2, A, { rx: PI / 2, seg: 8 });
  bx(0.03, 0.035, 0.12, 0, 0.04, 0.17, gm, A, { r: 0.008 });
  bx(0.045, 0.085, 0.16, 0, 0.02, 0.27, poly, A, { r: 0.014 });
  bx(0.05, 0.11, 0.025, 0, 0.01, 0.355, 0x18191b, A, { r: 0.008 });
  bx(0.032, 0.1, 0.045, 0, -0.045, 0.035, poly, A, { r: 0.01, rx: -0.3 });
  bx(0.012, 0.012, 0.07, 0, -0.025, -0.01, gm, A, { r: 0 });
  bx(0.03, 0.13, 0.06, 0, -0.08, -0.075, gm2, A, { r: 0.008, rx: 0.22 });
  bx(0.038, 0.05, 0.1, 0, 0.11, -0.06, gm, A, { r: 0.01 });
  glow(bx(0.026, 0.026, 0.004, 0, 0.115, -0.112, glowHex, G, { r: 0 }), 2.5);
  // muzzle flash (scaled to 0 when idle)
  at(FLASH, new V3().fromArray(J.gun).add(MUZZLE).toArray());
  const oct = gc('oct', () => new THREE.OctahedronGeometry(1, 0));
  glow(B.add(oct, G, 0xffc070, 0, 0, -0.12, { sx: 0.045, sy: 0.045, sz: 0.16 }), 7);
  for (let k = 0; k < 3; k++) glow(B.add(oct, G, 0xff9a40, 0, 0, -0.05, { sx: 0.012, sy: 0.1, sz: 0.06, rz: (k * PI) / 3 }), 5);

  // ---------------- jet flames (scaled by jet bones)
  for (const [bone, jf] of [[JET_L, T.jl], [JET_R, T.jr]]) {
    at(bone, jf.exit.toArray(), jf.q);
    const big = L === 0 ? 1.15 : 0.9;
    glow(cyl(0.05 * big, 0.0, 0.55 * big, 0, -0.275 * big, 0, glowHex, G, { open: true, seg: 10 }), 3);
    glow(cyl(0.028 * big, 0.0, 0.3 * big, 0, -0.15 * big, 0, 0xfff1d8, G, { open: true, seg: 8 }), 7);
    glow(cyl(0.042 * big, 0.042 * big, 0.012, 0, -0.006, 0, 0xffffff, G, { seg: 10 }), 5);
  }
  // thruster housings live on the chest
  const housing = (jf, s, r0, r1, len, col) => {
    at(CHEST, J.chest);
    const c = jf.c.clone().sub(new V3().fromArray(J.chest));
    B.add(gc(`cy${r1},${r0},12`, () => new THREE.CylinderGeometry(r1, r0, 1, 12)), A, col, c.x, c.y, c.z, { q: jf.q, sy: len });
    const e = c.clone().addScaledVector(jf.dir, len * 0.5);
    B.add(gc(`cy${r0},${r0 * 1.25},12o`, () => new THREE.CylinderGeometry(r0, r0 * 1.25, 1, 12, 1, true)), A, 0x1c1d20, e.x, e.y, e.z, { q: jf.q, sy: 0.05 });
    return c;
  };

  // ---------------- legend specifics
  if (L === 0) {
    // ===== Assault Pilot helmet: angular ballistic dome, smoked faceplate, razor-thin V-slit visor
    at(HEAD, J.head);
    bx(0.186, 0.16, 0.215, 0, 0.148, 0.014, P.armor, A, { r: 0.052, seg: 2, tx: 0.86, bx: 0.78 });
    bx(0.195, 0.055, 0.175, 0, 0.212, 0.004, P.armor, A, { r: 0.02, tx: 0.8, rx: -0.14 });
    bx(0.022, 0.032, 0.16, 0, 0.244, 0.018, P.accent, A, { r: 0.006 });
    // smoked ballistic faceplate + angular jaw respirator
    bx(0.156, 0.095, 0.11, 0, 0.132, -0.068, 0x101418, A, { r: 0.025, bx: 0.72 });
    bx(0.152, 0.075, 0.105, 0, 0.062, -0.068, P.armor2, A, { r: 0.018, tx: 1.04, bx: 0.52 });
    for (const s of [-1, 1]) bx(0.044, 0.088, 0.115, s * 0.088, 0.096, -0.038, P.armor, A, { r: 0.012, ry: -s * 0.32 });
    // razor-sharp tactical HUD optic slit (no chunky robot bar!)
    glow(B.geo(band(PI - 1.15, 2.3, 18), 0, 0.148, -0.012, glowHex, G, { sx: 0.104, sy: 0.012, sz: 0.116 }), 4.2);
    bx(0.196, 0.022, 0.072, 0, 0.178, -0.098, P.armor2, A, { r: 0.007, rx: 0.18 });
    for (const s of [-1, 1]) {
      cyl(0.04, 0.04, 0.035, s * 0.122, 0.14, 0.012, P.armor2, A, { rz: PI / 2 });
      glow(cyl(0.012, 0.012, 0.01, s * 0.142, 0.14, 0.012, accentGlow, G, { rz: PI / 2, seg: 8 }), 3);
    }
    at(CHEST, J.chest);
    bx(0.22, 0.25, 0.1, 0, 0.13, 0.165, P.armor2, A, { r: 0.03 });
    bx(0.16, 0.08, 0.04, 0, 0.06, 0.22, P.armor, A, { r: 0.012 });
    for (const s of [-1, 1]) {
      const jf = s < 0 ? T.jl : T.jr;
      const c = housing(jf, s, 0.052, 0.042, 0.2, P.armor);
      const r = c.clone().addScaledVector(jf.dir, -0.02);
      B.add(gc('cy.056,.056,12', () => new THREE.CylinderGeometry(0.056, 0.056, 1, 12)), A, P.accent, r.x, r.y, r.z, { q: jf.q, sy: 0.03 });
      at(CHEST, J.chest);
      glow(bx(0.012, 0.1, 0.012, s * 0.098, 0.13, 0.218, accentGlow, G, { r: 0 }), 3);
      bx(0.04, 0.03, 0.25, s * 0.12, 0.25, 0, P.cloth2, F, { r: 0.01 });
    }
    // asymmetric heavy left shoulder
    at(UARM_L, J.uarmL);
    el(0.07, 0.03, 0.095, -0.035, 0.1, 0, P.accent, A, { rz: 0.35 });
  } else if (L === 1) {
    // ===== Recon (夜枭): fitted tactical cowl + dark respirator mask + razor-thin optic slit
    at(HEAD, J.head);
    bx(0.176, 0.152, 0.20, 0, 0.145, 0.008, P.armor2, A, { r: 0.048, seg: 2, tx: 0.85, bx: 0.78 });
    B.geo(hoodGeo(false), 0, 0.138, 0.014, P.cloth, F, { sx: 0.138, sy: 0.152, sz: 0.152 });
    B.geo(hoodGeo(true), 0, 0.138, 0.014, P.cloth, F, { sx: 0.138, sy: 0.152, sz: 0.152 });
    bx(0.18, 0.14, 0.05, 0, 0.042, 0.108, P.cloth, F, { r: 0.02, rx: 0.32 });
    bx(0.142, 0.082, 0.095, 0, 0.142, -0.066, 0x101418, A, { r: 0.022 });
    glow(B.geo(band(PI - 1.1, 2.2, 18), 0, 0.152, -0.01, glowHex, G, { sx: 0.102, sy: 0.011, sz: 0.114 }), 4.6);
    bx(0.142, 0.076, 0.09, 0, 0.065, -0.068, 0x181c20, A, { r: 0.024, bx: 0.6 });
    for (const s of [-1, 1]) cyl(0.022, 0.022, 0.035, s * 0.055, 0.06, -0.112, P.metal, A, { rx: PI / 2, seg: 10 });
    at(ANT, T.rig.ant);
    cyl(0.012, 0.016, 0.03, 0, 0.015, 0, P.metal, A, { seg: 8 });
    B.rod(new V3(0, 0.02, 0), new V3(0.015, 0.3, 0.05), 0.0045, P.metal, A, 6);
    glow(el(0.011, 0.011, 0.011, 0.015, 0.305, 0.05, accentGlow, G, { seg: 8 }), 6);
    at(CHEST, J.chest);
    B.torus(0.115, 0.05, 0, 0.235, 0.01, P.cloth2, F, { rx: PI / 2 });
    bx(0.14, 0.12, 0.04, 0, 0.17, -0.125, P.cloth2, F, { r: 0.015, rx: -0.15, bx: 0.6 });
    bx(0.16, 0.17, 0.065, 0, 0.11, 0.17, P.armor2, A, { r: 0.02 });
    glow(bx(0.1, 0.008, 0.006, 0, 0.15, 0.204, accentGlow, G, { r: 0 }), 3);
    for (const s of [-1, 1]) housing(s < 0 ? T.jl : T.jr, s, 0.04, 0.034, 0.1, P.metal);
  } else {
    // ===== Support (白鹭): gritty combat-medic tactical FAST helmet + ballistic goggles + respirator (no cartoon round ball!)
    at(HEAD, J.head);
    bx(0.186, 0.145, 0.21, 0, 0.162, 0.014, P.armor, A, { r: 0.05, seg: 2, tx: 0.88, bx: 0.84 });
    bx(0.194, 0.032, 0.12, 0, 0.198, -0.045, P.armor2, A, { r: 0.008, rx: 0.15 }); // helmet brow + NVG mount
    bx(0.048, 0.042, 0.04, 0, 0.215, -0.095, P.metal, A, { r: 0.008 });
    // smoked ballistic goggles + twin subtle optic lenses + dark jaw mask
    bx(0.158, 0.065, 0.09, 0, 0.142, -0.074, 0x111518, A, { r: 0.018 });
    for (const s of [-1, 1]) glow(bx(0.042, 0.014, 0.008, s * 0.038, 0.146, -0.118, glowHex, G, { r: 0 }), 3.8);
    bx(0.144, 0.078, 0.095, 0, 0.065, -0.068, P.armor2, A, { r: 0.02, bx: 0.62 });
    for (const s of [-1, 1]) {
      bx(0.026, 0.068, 0.062, s * 0.098, 0.132, 0.012, P.armor2, A, { r: 0.008 }); // tactical headset earpro
      bx(0.01, 0.042, 0.018, s * 0.112, 0.132, 0.012, P.accent, A, { r: 0.003 });
    }
    at(CHEST, J.chest);
    bx(0.34, 0.4, 0.19, 0, 0.08, 0.21, P.armor, A, { r: 0.05, seg: 2, tx: 0.95 });
    bx(0.3, 0.08, 0.2, 0, 0.27, 0.21, P.armor2, A, { r: 0.03 });
    const mint = mix(P.accent, 0xffffff, 0.15);
    for (const s of [-1, 1]) {
      cyl(0.045, 0.045, 0.28, s * 0.19, 0.06, 0.21, mint, A);
      cyl(0.05, 0.05, 0.03, s * 0.19, 0.19, 0.21, P.armor2, A);
      cyl(0.05, 0.05, 0.03, s * 0.19, -0.07, 0.21, P.armor2, A);
      bx(0.045, 0.03, 0.25, s * 0.12, 0.25, 0, P.cloth2, F, { r: 0.01 });
    }
    glow(bx(0.12, 0.035, 0.012, 0, 0.1, 0.308, accentGlow, G, { r: 0 }), 3.5);
    glow(bx(0.035, 0.12, 0.012, 0, 0.1, 0.308, accentGlow, G, { r: 0 }), 3.5);
    // drone dock
    el(0.075, 0.035, 0.075, 0, 0.335, 0.21, P.armor, A);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      B.torus(0.035, 0.007, a * 0.075, 0.345, 0.21 + b * 0.075, P.armor2, A, { rx: PI / 2 });
      bx(0.06, 0.012, 0.012, a * 0.04, 0.34, 0.21 + b * 0.04, P.armor2, A, { r: 0, ry: (a * b * PI) / 4 });
    }
    glow(el(0.016, 0.012, 0.01, 0, 0.335, 0.135, glowHex, G, { seg: 8 }), 4);
    for (const s of [-1, 1]) housing(s < 0 ? T.jl : T.jr, s, 0.045, 0.04, 0.08, P.metal);
    at(UARM_L, J.uarmL);
    cyl(0.062, 0.062, 0.045, 0, -0.12, 0, P.accent, A, { seg: 14 });
    glow(bx(0.006, 0.03, 0.01, -0.064, -0.12, 0, accentGlow, G, { r: 0 }), 3);
    glow(bx(0.006, 0.01, 0.03, -0.064, -0.12, 0, accentGlow, G, { r: 0 }), 3);
  }

  const group = B.buildSkinned(T.skeleton, T.bones[0]);
  const parts = [];
  for (const m of group.children) if (m.isSkinnedMesh) parts.push({ geometry: m.geometry, material: m.material, shadow: !m.material.isMeshBasicMaterial });
  // draw order: opaque PBR first, glow last
  parts.sort((a, b) => (a.shadow === b.shadow ? 0 : a.shadow ? -1 : 1));
  group.remove(T.bones[0]);
  return { parts, tris: B.tris };
}

// ---------------------------------------------------------------- factory
const IDENT = new THREE.Matrix4();
export class CharacterFactory {
  constructor(E) {
    this.E = E;
    this.templates = [0, 1, 2].map(makeTemplate);
    this.variants = new Map();
    // character-scale variants of the shared triplanar sets (finer wear / weave at body scale)
    const sets = E.M.sets;
    this.mats = {
      paint: triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.2, vertexColors: true }), sets.paint, { scale: 1.6, normalScale: 0.45, roughMul: 1 }),
      fabric: triplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true }), sets.fabric, { scale: 4.5, normalScale: 0.8 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false, fog: true, side: THREE.DoubleSide }),
    };
  }
  variant(legend, palette, ally) {
    const key = `${legend}|${palette}|${ally ? 1 : 0}`;
    let v = this.variants.get(key);
    if (!v) {
      const P = palette < 0 ? LEGENDS[legend].pal : ENEMY_PALETTES[palette % ENEMY_PALETTES.length];
      const T = this.templates[legend];
      const built = buildVariant(this.E.M, legend, P, ally ? ALLY_GLOW : ENEMY_GLOW, this.mats, T);
      v = { key, legend, defs: T.defs, inverses: T.inverses, rig: T.rig, ...built };
      this.variants.set(key, v);
    }
    return v;
  }
  // palette: 0..7 enemy palettes; -1 (or omitted) = the legend's signature colours.
  // Allies always wear the legend's signature colours unless forcePalette is set.
  create({ legend = 0, palette = -1, ally = false, forcePalette = false, muzzleFlash = true } = {}) {
    legend = ((legend | 0) % 3 + 3) % 3;
    let pal = palette == null ? -1 : palette | 0;
    if (ally && !forcePalette) pal = -1;
    return new Character(this.variant(legend, pal, ally), { muzzleFlash });
  }
  dispose() {
    for (const v of this.variants.values()) for (const p of v.parts) p.geometry.dispose();
    this.variants.clear();
  }
}

// ---------------------------------------------------------------- character
const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _v5 = new V3(), _v6 = new V3(), _v7 = new V3();
const _q1 = new Q(), _q2 = new Q(), _q3 = new Q(), _q4 = new Q(), _q5 = new Q(), _qRoot = new Q();
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const DOWN = new V3(0, -1, 0);
const QH_R = new Q().setFromEuler(new THREE.Euler(1.2, 0, 0));
const QH_L = new Q().setFromEuler(new THREE.Euler(0, 0, PI / 2));
const PALM_R = new V3(-0.032, -0.058, 0), PALM_L = new V3(0.03, -0.052, 0);
const GRIP_R = new V3(0, -0.05, 0.035), GRIP_L = new V3(0, -0.018, -0.24), MAGWELL = new V3(0, -0.09, -0.08);
const HOLSTER_Q = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(0.8, 0.6, 0), new V3(0, 0, 1), new V3(0.6, -0.8, 0)));
const qe = (x, y, z, out = _q1) => out.setFromEuler(_e.set(x, y, z, 'YXZ'));
function worldQuat(o, out) { _m3.extractRotation(o.matrixWorld); return out.setFromRotationMatrix(_m3); }
function setWorldQuat(bone, wq) { worldQuat(bone.parent, _q5).invert(); bone.quaternion.copy(_q5).multiply(wq); }
// FK helper: point a bone (rest axis -Y) along a direction given in its parent's frame
function aimLocal(dir, out) { return out.setFromUnitVectors(DOWN, _v7.copy(dir).normalize()); }

// world-space analytic two-bone IK. poleSign: +1 if the joint protrudes along local +Z (elbow), -1 for -Z (knee)
const _ikX = new V3(), _ikY = new V3(), _ikZ = new V3(), _ikU = new V3(), _ikL = new V3(), _ikP = new V3(), _ikD = new V3(), _ikS = new V3(), _ikE = new V3();
const _qU = new Q(), _qL = new Q();
function ik2(upper, lower, target, pole, a, b, poleSign, outU, outL) {
  _ikS.setFromMatrixPosition(upper.matrixWorld);
  _ikD.subVectors(target, _ikS);
  let d = _ikD.length();
  if (d < 1e-5) _ikD.set(0, -1, 0), (d = 1e-5);
  _ikD.divideScalar(d);
  d = clamp(d, Math.abs(a - b) + 1e-3, (a + b) * 0.9995);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  _ikP.copy(pole).addScaledVector(_ikD, -pole.dot(_ikD));
  if (_ikP.lengthSq() < 1e-8) _ikP.set(0, 0, poleSign);
  _ikP.normalize();
  _ikU.copy(_ikD).multiplyScalar(cosA).addScaledVector(_ikP, sinA);
  _ikE.copy(_ikS).addScaledVector(_ikU, a);
  _ikL.copy(_ikS).addScaledVector(_ikD, d).sub(_ikE).normalize();
  _ikY.copy(_ikU).negate();
  _ikZ.copy(_ikP).addScaledVector(_ikU, -_ikP.dot(_ikU)).normalize().multiplyScalar(poleSign);
  _ikX.crossVectors(_ikY, _ikZ);
  _qU.setFromRotationMatrix(_m1.makeBasis(_ikX, _ikY, _ikZ));
  _ikY.copy(_ikL).negate();
  _ikZ.crossVectors(_ikX, _ikY);
  _qL.setFromRotationMatrix(_m1.makeBasis(_ikX, _ikY, _ikZ));
  worldQuat(upper.parent, outU).invert().multiply(_qU);
  outL.copy(_qU).invert().multiply(_qL);
}

let _slot = 0;
class Character {
  constructor(variant, opts = {}) {
    this.variant = variant;
    this.legend = variant.legend;
    this.opts = opts;
    const root = (this.root = new THREE.Group());
    root.name = 'character';
    const bones = (this.bones = variant.defs.map((d) => {
      const b = new THREE.Bone(); b.name = d.name; b.position.copy(d.lpos); b.quaternion.copy(d.lquat); return b;
    }));
    variant.defs.forEach((d, i) => { if (d.parent >= 0) bones[d.parent].add(bones[i]); });
    root.add(bones[0]);
    this.restPos = variant.defs.map((d) => d.lpos);
    this.restQ = variant.defs.map((d) => d.lquat);
    this.skeleton = new THREE.Skeleton(bones, variant.inverses);
    this.meshes = [];
    for (const p of variant.parts) {
      const m = new THREE.SkinnedMesh(p.geometry, p.material);
      m.bind(this.skeleton, IDENT);
      m.castShadow = p.shadow; m.receiveShadow = p.shadow;
      m.boundingSphere = new THREE.Sphere(new V3(0, 0.9, 0), 1.8);
      root.add(m);
      this.meshes.push(m);
    }
    // animation state
    this.t = Math.random() * 100;
    this.phase = Math.random();
    this.s = { speed: 0, ma: 0, legYaw: 0, crouch: 0, air: 0, sky: 0, down: 0, jet: 0, reload: 0, pitch: 0, sprint: 0, crawl: 0 };
    this.back = false;
    this.rec = { x: 0, v: 0 };
    this.fl = { x: 0, v: 0, dir: 1, last: 0 };
    this.fireT = 9; this.flashT = 0; this.flashRoll = 0;
    this.reloadT = 0;
    this.deadT = -1; this.deadDir = 1; this.deadSide = 1; this.deadH0 = 0.95; this.deadYaw0 = 0; this._recYaw = 0;
    this.ant = { x: 0, v: 0, z: 0, vz: 0 };
    this._acc = 0; this._frame = 0; this._slot = _slot++ % 3; this._pendingFire = false;
    this._lastRootPos = new V3(); this._vel = new V3(); this._lastVel = new V3();
    this._gunDropA = new THREE.Matrix4(); this._gunDropB = new THREE.Matrix4();
    this._qIK = [new Q(), new Q(), new Q(), new Q()];
    this._qFK = [new Q(), new Q()];
    this.update(0, {});
  }

  // ------------------------------------------------------------ public API
  muzzleWorld(out = new V3()) { return out.copy(MUZZLE).applyMatrix4(this.bones[GUN].matrixWorld); }
  headWorld(out = new V3()) { return out.set(0, 0.145, 0).applyMatrix4(this.bones[HEAD].matrixWorld); }
  chestWorld(out = new V3()) { return out.set(0, 0.1, 0).applyMatrix4(this.bones[CHEST].matrixWorld); }
  setVisible(v) { this.root.visible = !!v; }
  dispose() { this.root.removeFromParent(); this.skeleton.dispose(); }

  update(dt, st = {}) {
    if (st.firing) this._pendingFire = true;
    this._acc += dt;
    this._frame++;
    const lod = st.lod | 0;
    const shadow = lod < 2;
    if (shadow !== this._shadow) { this._shadow = shadow; for (const m of this.meshes) m.castShadow = shadow && !m.material.isMeshBasicMaterial; }
    if (lod >= 2 && (this._frame + this._slot) % 3 !== 0 && !this._pendingFire && !(st.dead && this.deadT < 1)) return;
    const step = Math.min(this._acc, 0.1);
    this._acc = 0;
    this._animate(step, st, lod);
    this._pendingFire = false;
  }

  _startDeath() {
    this.deadT = 0;
    this.deadDir = Math.random() < 0.6 ? 1 : -1;
    this.deadSide = Math.random() < 0.5 ? -1 : 1;
    this.deadH0 = this.bones[HIPS].position.y;
    this.deadYaw0 = this._hipsYaw || 0;
    // gun: from current pose (root-local) to lying on the ground beside the body
    const root = this.root;
    root.updateMatrixWorld(true);
    _m2.copy(root.matrixWorld).invert();
    this._gunDropA.multiplyMatrices(_m2, this.bones[GUN].matrixWorld);
    const side = this.deadSide;
    _q1.setFromEuler(_e.set(0, (Math.random() - 0.5) * 1.6 + side * 0.5, PI / 2, 'YXZ'));
    this._gunDropB.compose(_v1.set(0.38 * side, 0.03, -0.25 * this.deadDir + 0.1), _q1, ONE);
  }

  _animate(dt, st, lod) {
    const b = this.bones, S = this.s, root = this.root;
    const t = (this.t += dt);
    const kf = (r) => damp(r, dt);

    // ---------------- inputs & smoothing
    const speed = Math.max(0, st.speed || 0);
    S.speed += (speed - S.speed) * kf(9);
    const v = S.speed;
    if (speed > 0.12) S.ma += wrap((st.moveAngle || 0) - S.ma) * kf(9);
    S.ma = wrap(S.ma);
    const mx = -Math.sin(S.ma), mz = -Math.cos(S.ma); // movement dir in root frame
    const skyT = clamp(st.skydive || 0, 0, 1);
    const inAir = !!st.air && skyT < 0.01;
    S.crouch += ((st.crouch && !st.down ? 1 : 0) - S.crouch) * kf(9);
    S.air += ((inAir ? 1 : 0) - S.air) * kf(inAir ? 10 : 16);
    S.sky += (skyT - S.sky) * kf(4);
    S.down += ((st.down ? 1 : 0) - S.down) * kf(4);
    S.jet += ((st.jet ? 1 : 0) - S.jet) * kf(10);
    S.reload += ((st.reloading ? 1 : 0) - S.reload) * kf(8);
    S.pitch += (clamp(st.aimPitch || 0, -1.25, 1.25) - S.pitch) * kf(16);
    if (this._pendingFire) {
      this.fireT = 0;
      this.rec.v += 7 + Math.random() * 2;
      if (this.opts.muzzleFlash !== false) { this.flashT = 0.055; this.flashRoll = Math.random() * TAU; }
      this._recYaw = (Math.random() - 0.5) * 0.04;
    } else this.fireT += dt;
    this.reloadT = st.reloading ? this.reloadT + dt : 0;
    const flin = clamp(st.flinch || 0, 0, 1);
    if (flin > this.fl.last + 0.05) { this.fl.v += 9 * (flin - this.fl.last + 0.3); this.fl.dir = Math.random() < 0.5 ? -1 : 1; }
    this.fl.last = flin;
    // springs (recoil, flinch)
    for (const [sp, k, c] of [[this.rec, 520, 30], [this.fl, 260, 18]]) {
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
      for (let i = 0; i < n; i++) { sp.v += (-k * sp.x - c * sp.v) * h; sp.x += sp.v * h; }
    }
    const rec = this.rec.x, fl = this.fl.x + flin * 0.15;
    if (st.dead) { if (this.deadT < 0) this._startDeath(); this.deadT += dt; } else this.deadT = -1;
    const dT = this.deadT;
    const wDead = dT < 0 ? 0 : sstep(0, 0.3, dT);
    const wantSprint = v > 7.8 && this.fireT > 0.6 && !st.crouch && !st.down && !st.reloading && !inAir ? 1 : 0;
    S.sprint += (wantSprint - S.sprint) * kf(6);
    const sky = S.sky, down = S.down, crouch = S.crouch, air = S.air * (1 - sky);
    const hold = (1 - sky) * (1 - down) * (1 - wDead);
    const runW = sstep(2.2, 6.5, v);
    const wL = sstep(0.12, 1.0, v) * (1 - sky) * (1 - wDead);
    S.crawl += ((v > 0.25 && st.down ? 1 : 0) - S.crawl) * kf(5);
    const crawl = S.crawl * down;

    // ---------------- gait parameters
    let stepLen = (0.32 + 0.2 * v - 0.0075 * v * v) * lerp(1, 0.72, crouch);
    stepLen = lerp(stepLen, 0.32, down);
    stepLen = Math.max(stepLen, 0.25);
    const freq = v / (2 * stepLen);
    this.phase = (this.phase + freq * dt) % 1;
    const ph = this.phase;
    const duty = lerp(0.62, 0.33, sstep(1.8, 8, v)) + crouch * 0.08;
    const D = Math.min(2 * stepLen * duty, lerp(0.92, 0.62, crouch));
    const lift = lerp(0.1, 0.24, runW) * lerp(1, 0.65, crouch);

    // leg yaw: hips turn toward movement for strafing; backpedal flips (with hysteresis)
    const a = S.ma;
    if (!this.back && Math.abs(a) > 1.85) this.back = true;
    else if (this.back && Math.abs(a) < 1.3) this.back = false;
    let ly = this.back ? wrap(a - PI) : a;
    ly = clamp(ly, -1.25, 1.25) * 0.6;
    S.legYaw += (ly * wL - S.legYaw) * kf(7);
    const idleBlade = -0.22 * (1 - wL) * (1 - sky) * (1 - down);
    const hyaw = S.legYaw + idleBlade;
    const twist = -0.11 * Math.cos(TAU * ph) * wL * (0.4 + 0.6 * runW) * (1 - crouch * 0.5);
    let hipsYaw = hyaw + twist;

    // ---------------- hips
    let hy = lerp(0.952, 0.9, runW) - 0.015 * S.sprint;
    hy = lerp(hy, lerp(0.64, 0.67, wL), crouch);
    const c2 = Math.cos(4 * PI * (ph - duty * 0.5));
    hy += wL * c2 * lerp(0.018, -0.04, runW) * (1 - crouch * 0.5);
    hy += (1 - wL) * 0.004 * Math.sin(t * 1.7);
    hy = lerp(hy, lerp(0.5, 0.4, S.crawl), down);
    hy = lerp(hy, 1.0, sky);
    let hx = (1 - wL) * (1 - sky) * 0.018 * Math.sin(t * 0.45), hz = 0;
    const fwdComp = -mz;
    let lean = 0.04 + wL * (0.05 + 0.2 * runW) * fwdComp + 0.14 * S.sprint + 0.3 * crouch;
    lean += air * 0.08;
    lean = lerp(lean, 0.42 + 0.4 * S.crawl + 0.05 * Math.sin(t * 1.3), down);
    lean = lerp(lean, 1.38 + 0.05 * Math.sin(t * 1.9), sky);
    let roll = -mx * 0.09 * runW * wL + 0.02 * Math.sin(TAU * ph) * wL * (1 - runW) + sky * 0.07 * Math.sin(t * 1.3 + 1) + down * 0.05 * Math.sin(t * 1.1);
    let hipsRX = -lean;
    if (dT >= 0) {
      const eD = sstep(0, 0.4, dT), eF = Math.pow(clamp((dT - 0.1) / 0.6, 0, 1), 2);
      const dd = this.deadDir;
      hy = lerp(this.deadH0, 0.56, eD);
      hy = lerp(hy, 0.17, eF);
      if (dT > 0.7) hy += 0.035 * Math.exp(-(dT - 0.7) * 9) * Math.abs(Math.sin((dT - 0.7) * 22));
      hz = 0.75 * eF * dd;
      hipsRX = lerp(-0.25 * eD, dd * 1.5, eF);
      hipsYaw = lerp(this.deadYaw0, this.deadYaw0 + this.deadSide * 0.25, eF);
      roll = this.deadSide * 0.12 * eF;
    }
    this._hipsYaw = hipsYaw;
    b[HIPS].position.set(hx, hy, hz);
    qe(hipsRX, hipsYaw, roll, b[HIPS].quaternion);

    // ---------------- spine / chest / neck
    const aimOn = (1 - sky) * (1 - wDead);
    const blade = lerp(-0.3, -0.1, S.sprint) * (1 - down) * aimOn;
    const counter = (blade - hipsYaw) * aimOn * (1 - down * 0.6);
    const pitchUse = S.pitch * aimOn * (1 - down * 0.7);
    const breath = Math.sin(t * 1.6) * 0.018 * (1 + runW);
    const leanComp = (lean - 0.04) * 0.3 * hold * (1 - S.sprint) * (1 - crouch * 0.4);
    const deadSlump = dT >= 0 ? sstep(0, 0.5, dT) : 0;
    qe(pitchUse * 0.25 + breath * 0.4 - down * 0.12 + sky * 0.1 + deadSlump * -0.15 * this.deadDir,
      counter * 0.45, fl * 0.08 * this.fl.dir - roll * 0.4 * hold, b[SPINE].quaternion);
    qe(pitchUse * 0.3 + breath + leanComp + rec * 0.03 + fl * 0.22 - down * 0.1 + sky * 0.15,
      counter * 0.55 + fl * 0.15 * this.fl.dir + (this._recYaw || 0) * rec, -roll * 0.3 * hold, b[CHEST].quaternion);
    qe(-down * 0.15 + sky * 0.2, 0, 0, b[NECK].quaternion);
    const shrug = Math.sin(t * 1.6) * 0.012;
    qe(0, -rec * 0.02, -shrug, b[CLAV_L].quaternion);
    qe(0, -0.06 * hold - rec * 0.04, shrug, b[CLAV_R].quaternion);

    root.updateMatrixWorld(true);
    worldQuat(root, _qRoot);

    // ---------------- head (aim-stabilised, blended with FK)
    {
      const wAim = aimOn * (1 - down);
      qe(down * (-0.25 + 0.08 * Math.sin(t * 0.9)) + sky * 0.95 + (dT >= 0 ? 0.15 : 0), dT >= 0 ? this.deadSide * 0.8 * wDead : 0.05 * Math.sin(t * 0.8) * down,
        dT >= 0 ? this.deadSide * 0.2 * wDead : 0, _q2);
      if (wAim > 0.001) {
        _q3.copy(_qRoot).multiply(qe(S.pitch * 0.85 + fl * 0.3, 0.04 * Math.sin(t * 0.37) * (1 - wL), 0, _q4));
        worldQuat(b[NECK], _q4).invert().multiply(_q3);
        _q2.slerp(_q4, wAim);
      }
      b[HEAD].quaternion.copy(_q2);
    }

    // ---------------- gun pose
    const chestM = b[CHEST].matrixWorld;
    const gunPos = _v1, gunQ = _q3;
    {
      _v2.setFromMatrixPosition(chestM);
      const bob = wL * (0.012 + 0.02 * runW) * Math.sin(4 * PI * (ph + 0.1));
      const swayY = 0.025 * Math.sin(TAU * ph) * wL + 0.01 * Math.sin(t * 0.7) * (1 - wL);
      const swayP = 0.012 * Math.sin(t * 1.1) * (1 - wL) + bob * 0.6;
      _v3.set(0.125, 0.055 + bob + air * 0.02 - crouch * 0.01, -0.27 + rec * 0.05);
      // sprint carry & reload offsets
      _v3.lerp(_v4.set(0.06, -0.02, -0.22), S.sprint);
      _v3.add(_v4.set(-0.03, -0.04, 0.05).multiplyScalar(S.reload));
      _q2.copy(_qRoot).multiply(qe(S.pitch * 0.65, 0, 0, _q4));
      gunPos.copy(_v3).applyQuaternion(_q2).add(_v2);
      gunQ.copy(_qRoot).multiply(qe(S.pitch + rec * 0.07 + swayP + fl * 0.1, swayY + (this._recYaw || 0) * rec, 0, _q4));
      if (S.sprint > 0.001) { _q2.copy(_qRoot).multiply(qe(-0.55, 0.75, 0.5, _q4)); gunQ.slerp(_q2, S.sprint); }
      if (S.reload > 0.001) gunQ.multiply(qe(-0.2 * S.reload, 0, 0.55 * S.reload, _q4));
      // holster on the back (skydive / downed)
      const hw = Math.max(sky, down) * (1 - wDead);
      if (hw > 0.001) {
        _v4.set(0.05, 0.12, this.variant.rig.holsterZ).applyMatrix4(chestM);
        gunPos.lerp(_v4, hw);
        worldQuat(b[CHEST], _q2).multiply(HOLSTER_Q);
        gunQ.slerp(_q2, hw);
      }
      if (dT >= 0) {
        const g = clamp(dT / 0.5, 0, 1), gg = g * g;
        _m2.multiplyMatrices(root.matrixWorld, this._gunDropA).decompose(_v5, _q2, _v6);
        _m2.multiplyMatrices(root.matrixWorld, this._gunDropB).decompose(_v4, _q4, _v6);
        gunPos.copy(_v5).lerp(_v4, gg);
        gunPos.y += Math.sin(g * PI) * 0.06;
        gunQ.copy(_q2).slerp(_q4, g);
      }
      const gb = b[GUN];
      _m2.copy(chestM).invert();
      gb.position.copy(gunPos).applyMatrix4(_m2);
      worldQuat(b[CHEST], _q2).invert();
      gb.quaternion.copy(_q2).multiply(gunQ);
      gb.updateMatrixWorld(true);
    }

    // ---------------- arms
    {
      const gunM = b[GUN].matrixWorld;
      const ikR = this._qIK, fk = this._qFK;
      for (let side = -1; side <= 1; side += 2) {
        const L = side < 0;
        const ua = b[L ? UARM_L : UARM_R], la = b[L ? LARM_L : LARM_R], hd = b[L ? HAND_L : HAND_R];
        // FK pose (directions in chest frame)
        const wFK = 1 - hold;
        if (wFK > 0.001) {
          _v2.set(0, 0, 0); _v3.set(0, 0, 0);
          if (sky > 0.001) {
            const wob = 0.08 * Math.sin(t * 2.1 + side);
            _v2.addScaledVector(_v4.set(side * 0.92, 0.3 + wob, 0.05), sky);
            _v3.addScaledVector(_v4.set(side * 0.2, 0.9, -0.3), sky);
          }
          if (down > 0.001) {
            const cr = S.crawl, cyc = Math.sin(TAU * ph + (L ? 0 : PI));
            if (L) { _v2.addScaledVector(_v4.set(0.15, -0.8, -0.55 - cr * 0.3 * cyc), down); _v3.addScaledVector(_v4.set(0.8, 0.2 - cr * 0.6, -0.55), down); }
            else { _v2.addScaledVector(_v4.set(0.15, -0.85, -0.5 - cr * 0.4 * cyc), down); _v3.addScaledVector(_v4.set(0.05, -0.95, -0.3 - cr * 0.3), down); }
          }
          if (wDead > 0.001) {
            const z = 0.2 * this.deadDir;
            _v2.addScaledVector(_v4.set(side * 0.75, -0.62, z), wDead * 1.5);
            _v3.addScaledVector(_v4.set(side * 0.4, -0.88, z + 0.1), wDead * 1.5);
          }
          if (_v2.lengthSq() < 1e-6) _v2.set(0, -1, 0);
          if (_v3.lengthSq() < 1e-6) _v3.set(0, -1, 0);
          aimLocal(_v2, fk[0]);
          _v3.normalize().applyQuaternion(_q4.copy(fk[0]).invert());
          aimLocal(_v3, fk[1]);
        }
        if (hold > 0.001) {
          // grip targets
          const hq = _q2.copy(gunQ).multiply(L ? QH_L : QH_R);
          _v5.copy(L ? GRIP_L : GRIP_R).applyMatrix4(gunM);
          _v5.sub(_v4.copy(L ? PALM_L : PALM_R).applyQuaternion(hq));
          if (L && S.reload > 0.01) {
            // left hand: handguard -> magwell -> belt pouch -> magwell -> handguard
            const u = (this.reloadT % 1.7) / 1.7;
            _v6.copy(MAGWELL).applyMatrix4(gunM);
            _v6.y -= 0.03; _v6.x -= 0.03;
            const pouch = _v4.set(-0.13, 1.0, -0.12).applyMatrix4(root.matrixWorld);
            let w1 = sstep(0.0, 0.2, u) * (1 - sstep(0.8, 1.0, u));
            let w2 = sstep(0.25, 0.42, u) * (1 - sstep(0.55, 0.72, u));
            _v6.lerp(pouch, w2);
            _v5.lerp(_v6, w1 * S.reload);
          }
          if (lod >= 2 && this._ikCached && !this._pendingFire && S.reload < 0.01) {
            // far LOD: reuse cached arm IK solution
          } else {
            _v6.set(side * (L ? 0.35 : 0.45), -0.85, L ? 0.1 : 0.25).applyQuaternion(_qRoot);
            ik2(ua, la, _v5, _v6, UARM_LEN, LARM_LEN, 1, ikR[L ? 0 : 2], ikR[L ? 1 : 3]);
          }
          ua.quaternion.copy(ikR[L ? 0 : 2]);
          la.quaternion.copy(ikR[L ? 1 : 3]);
          if (wFK > 0.001) { ua.quaternion.slerp(fk[0], wFK); la.quaternion.slerp(fk[1], wFK); }
          ua.updateMatrixWorld(true);
          setWorldQuat(hd, hq);
          if (wFK > 0.001) hd.quaternion.slerp(this.restQ[L ? HAND_L : HAND_R], wFK);
        } else {
          ua.quaternion.copy(fk[0]); la.quaternion.copy(fk[1]); hd.quaternion.copy(this.restQ[L ? HAND_L : HAND_R]);
        }
      }
      this._ikCached = true;
      b[CLAV_L].updateMatrixWorld(true);
      b[CLAV_R].updateMatrixWorld(true);
    }

    // ---------------- legs
    {
      const legFK = Math.max(clamp(air + sky, 0, 1), dT >= 0 ? sstep(0.12, 0.5, dT) : 0);
      const cy = Math.cos(hyaw), sy = Math.sin(hyaw);
      const lat = lerp(0.105, 0.155, crouch);
      const rootM = root.matrixWorld;
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1, L = side < 0;
        const th = b[L ? THIGH_L : THIGH_R], sh = b[L ? SHIN_L : SHIN_R], ft = b[L ? FOOT_L : FOOT_R];
        // idle stance (left foot forward, slight blade)
        const ix = side * lat, iz = L ? lerp(-0.06, -0.17, crouch) : lerp(0.06, 0.13, crouch);
        let tx = ix * cy + iz * sy, tz = -ix * sy + iz * cy, ty = 0, pitch = 0;
        // gait
        if (wL > 0.001) {
          const p = (ph + i * 0.5) % 1;
          let gx, gy, gp;
          if (p < duty) {
            const s = p / duty;
            gx = D * (0.5 - s);
            gp = -0.45 * sstep(0.7, 1, s) * (0.4 + runW);
            gy = 0;
          } else {
            const s = (p - duty) / (1 - duty), e = s * s * (3 - 2 * s);
            gx = D * (-0.5 + e);
            gy = lift * Math.sin(PI * Math.pow(s, lerp(1, 0.7, runW)));
            gp = lerp(-0.6 * (0.4 + runW), 0.3, sstep(0.05, 0.85, s)) * (1 - sstep(0.85, 1, s) * 0.6);
          }
          gy += 0.12 * Math.max(0, Math.sin(-gp)) + 0.05 * Math.max(0, Math.sin(gp));
          const lx = side * lat * cy, lz = -side * lat * sy;
          const gX = lx + mx * gx, gZ = lz + mz * gx;
          tx = lerp(tx, gX, wL); tz = lerp(tz, gZ, wL); ty = lerp(ty, gy, wL); pitch = lerp(pitch, gp, wL);
        }
        let poleOut = lerp(0.12, 0.45, crouch), poleY = 0;
        if (down > 0.001) {
          // kneel on left knee, right foot planted; crawl shuffles both
          const cr = S.crawl, cyc = Math.sin(TAU * ph + (L ? 0 : PI));
          const dx = L ? -0.13 : 0.16, dz = (L ? 0.36 : -0.28) + cr * (L ? -0.02 : 0.5) + cr * 0.12 * cyc, dyy = L ? 0.015 : 0.0 + cr * 0.0;
          const kx = dx * cy + dz * sy, kz = -dx * sy + dz * cy;
          tx = lerp(tx, kx, down); tz = lerp(tz, kz, down); ty = lerp(ty, dyy + cr * 0.03 * Math.max(0, cyc), down);
          pitch = lerp(pitch, L ? -1.2 : 0, down);
          if (L || cr > 0.5) poleY = -0.8 * down;
        }
        _v2.set(tx, ty + ANKLE, tz).applyMatrix4(rootM);
        _v3.set(side * poleOut * cy - sy, poleY, -side * poleOut * sy - cy).applyQuaternion(_qRoot);
        if (legFK < 0.999) {
          ik2(th, sh, _v2, _v3, THIGH_LEN, SHIN_LEN, -1, _q1, _q2);
          th.quaternion.copy(_q1); sh.quaternion.copy(_q2);
        }
        if (legFK > 0.001) {
          // FK leg pose (directions in hips frame)
          _v4.set(0, 0, 0); _v5.set(0, 0, 0);
          if (air > 0.001) {
            const up = sstep(-3, 3, st.vy || 0);
            if (L) { _v4.addScaledVector(_v6.set(0, lerp(-0.85, -0.55, up), lerp(-0.5, -0.83, up)), air); _v5.addScaledVector(_v6.set(0, lerp(-0.95, -0.75, up), lerp(0.3, 0.65, up)), air); }
            else { _v4.addScaledVector(_v6.set(0.05, -0.95, lerp(-0.1, -0.35, up)), air); _v5.addScaledVector(_v6.set(0, -0.88, lerp(0.4, 0.5, up)), air); }
          }
          if (sky > 0.001) {
            const wob = 0.06 * Math.sin(t * 1.7 + side);
            _v4.addScaledVector(_v6.set(side * 0.32, -0.92, 0.2 + wob), sky);
            _v5.addScaledVector(_v6.set(side * 0.15, -0.5, 0.85), sky);
          }
          if (dT >= 0) {
            const w = sstep(0.12, 0.5, dT) * 1.5, dd = this.deadDir;
            if (dd > 0) { _v4.addScaledVector(_v6.set(side * 0.15 + 0.05, -0.95, L ? -0.3 : -0.1), w); _v5.addScaledVector(_v6.set(side * 0.08, -0.95, L ? 0.35 : 0.1), w); }
            else { _v4.addScaledVector(_v6.set(side * 0.18, -0.97, 0.12), w); _v5.addScaledVector(_v6.set(side * 0.05, -0.9, L ? 0.3 : 0.05), w); }
          }
          if (_v4.lengthSq() < 1e-6) _v4.set(0, -1, 0);
          if (_v5.lengthSq() < 1e-6) _v5.set(0, -1, 0);
          aimLocal(_v4, _q3);
          _v5.normalize().applyQuaternion(_q4.copy(_q3).invert());
          aimLocal(_v5, _q4);
          th.quaternion.slerp(_q3, legFK); sh.quaternion.slerp(_q4, legFK);
        }
        th.updateMatrixWorld(true);
        // foot orientation (world): flat on ground along leg yaw, with roll-off pitch
        const footYaw = hyaw + (L ? -0.05 : 0.28) * (1 - wL) * (1 - down);
        _q1.copy(_qRoot).multiply(qe(pitch, footYaw, 0, _q2));
        setWorldQuat(ft, _q1);
        if (legFK > 0.001) ft.quaternion.slerp(qe(air * 0.35 + sky * 0.5 + (dT >= 0 ? 0.4 : 0), 0, 0, _q2), legFK);
        ft.updateMatrixWorld(true);
      }
    }

    // ---------------- jets, muzzle flash, antenna
    {
      const jw = S.jet;
      for (let i = 0; i < 2; i++) {
        const jb = b[i ? JET_R : JET_L];
        if (jw < 0.01) jb.scale.setScalar(1e-4);
        else {
          const f = 0.85 + 0.18 * Math.sin(t * 61 + i * 2.1) + 0.1 * Math.sin(t * 37.7 + i) + (lod < 2 ? (Math.random() - 0.5) * 0.12 : 0);
          jb.scale.set(jw * (0.9 + 0.1 * f), jw * f * 1.1, jw * (0.9 + 0.1 * f));
        }
        jb.updateMatrixWorld(true);
      }
      const fb = b[FLASH];
      if (this.flashT > 0) {
        this.flashT -= dt;
        const s = 0.75 + Math.random() * 0.5;
        fb.scale.set(s, s, s * (0.8 + Math.random() * 0.6));
        fb.quaternion.setFromAxisAngle(_v2.set(0, 0, 1), this.flashRoll);
      } else fb.scale.setScalar(1e-4);
      fb.updateMatrixWorld(true);
      if (this.legend === 1 && lod < 2) {
        // antenna: spring driven by body acceleration + gait bob
        _v2.setFromMatrixPosition(b[HEAD].matrixWorld);
        if (dt > 0) {
          _v3.subVectors(_v2, this._lastRootPos).divideScalar(Math.max(dt, 1e-3));
          _v4.subVectors(_v3, this._lastVel);
          this._lastVel.copy(_v3);
          _v4.applyQuaternion(_q1.copy(_qRoot).invert());
          const A = this.ant;
          A.v += (-clamp(_v4.z, -40, 40) * 0.02 - 160 * A.x - 7 * A.v) * dt;
          A.vz += (clamp(_v4.x, -40, 40) * 0.02 - 160 * A.z - 7 * A.vz) * dt;
          A.x = clamp(A.x + A.v * dt, -0.5, 0.5); A.z = clamp(A.z + A.vz * dt, -0.5, 0.5);
        }
        this._lastRootPos.copy(_v2);
        qe(this.ant.x, 0, this.ant.z, b[ANT].quaternion);
        b[ANT].updateMatrixWorld(true);
      }
    }
  }
}

export { Character };
