import {ribbon,slash} from '../render/blade.js';
import {flung} from './ragdoll.js';
import {armory} from './equip.js';
import { contacts,footShade,fallShade } from './contact.js';
import { belt,pant,shin,boot } from './strides.js';
import {torso,shoulder,bracelet} from './outfit.js';
import {kitMats,tailored} from './kit.js';
import {headgear} from './headgear.js';
// Third-person procedural soldier characters (bots / teammates / enemies).
// Everything is built from code: rigid-skinned armour/fabric/glow parts merged into ONE SkinnedMesh per
// material (3 draw calls per character), geometry shared per (legend, palette, ally) variant, each
// instance owns its own bones. Procedural animation: gait with foot plant (2-bone IK), strafing/backpedal,
// crouch, jump, skydive + jet flames, knocked-down kneel/crawl, recoil, aim pitch, flinch, death collapse.
import * as THREE from 'three';
import { settlePose,settleGun,restRifle,brace,guideFall } from './tumble.js';
import { distantBody } from './range.js';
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
  { name: '岚锋', role: 'assault', pal: { armor: 0x939ba7, armor2: 0x22262c, cloth: 0x32373e, cloth2: 0x1b1e22, accent: 0xff571b, boot: 0x212428, metal: 0x5c626a } },
  { name: '夜枭', role: 'recon', pal: { armor: 0x597582, armor2: 0x1f272c, cloth: 0x344247, cloth2: 0x171d20, accent: 0x3da8bc, boot: 0x1e2428, metal: 0x505a62 } },
  { name: '白鹭', role: 'support', pal: { armor: 0xe3e6dc, armor2: 0x363e3c, cloth: 0x46524e, cloth2: 0x222826, accent: 0x49b884, boot: 0x282d2b, metal: 0x6b7370 } },
];
export const ENEMY_PALETTES = [
  { name: 'crimson', armor: 0x9a2226, armor2: 0x2b2a2d, cloth: 0x3d2e2d, cloth2: 0x1e1818, accent: 0xff4a32, boot: 0x231d1d, metal: 0x5b5555 },
  { name: 'desert', armor: 0xc8a978, armor2: 0x5d5040, cloth: 0x7b6a4f, cloth2: 0x3a3226, accent: 0xe2782a, boot: 0x4a3d2e, metal: 0x6c6458 },
  { name: 'olive', armor: 0x606d3b, armor2: 0x2f3425, cloth: 0x4a5037, cloth2: 0x24271c, accent: 0xd5ad42, boot: 0x2b2c22, metal: 0x5c5f52 },
  { name: 'navy', armor: 0x253b66, armor2: 0x161a22, cloth: 0x2c3544, cloth2: 0x161a22, accent: 0xd16b3d, boot: 0x1a1d24, metal: 0x575e6a },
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
const reaches=[.558,.59,.628,.649,.649,.558,.558];
const guardBlade={age:0,side:1,load:0,style:0};
const MUZZLE = new V3(0,.045,-.558);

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

export function makeTemplate(legend) {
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
    ...(legend===2?[['lids',HEAD,[0,1.704,-.1]],['gaze',25,[0,1.704,-.1]]]:[]),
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
  const L = legend, kit=tailored(B,mats,P,glowHex);

  const accentGlow = glowHex;

  // ---------------- hips (full tactical utility belt + pelvis armor bridging torso & thighs cleanly)
  at(HIPS, J.hips);
  belt(kit,L);

  // ---------------- spine
  at(SPINE, J.spine);
  bx(0.30, 0.26, 0.22, 0, 0.045, 0.005, P.cloth, F, { r: 0.06, seg: 2, tx: 1.12, tz: 1.05 });
  bx(0.17, 0.055, 0.03, 0, 0.045, -0.098, P.armor2, A, { r: 0.012 });
  bx(0.18, 0.055, 0.03, 0, 0.108, -0.102, P.armor2, A, { r: 0.012 });

  at(CHEST,J.chest);
  torso(kit,L);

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
    shoulder(kit,L,s);

    at(l ? LARM_L : LARM_R, l ? J.larmL : J.larmR);
    lathe([[0, -0.275], [0.038, -0.265], [0.042, -0.2], [0.052, -0.08], [0.05, 0], [0.034, 0.03], [0, 0.035]], 0, 0, 0, P.cloth, F);
    bracelet(kit,L,s);
    el(0.05, 0.055, 0.045, 0, 0, 0.03, P.armor2, A);
    glow(bx(0.006, 0.045, 0.012, s * 0.044, -0.12, -0.025, glowHex, G, { r: 0 }), 3);

  }
  for(const s of [-1,1]){
    const l=s<0;
    at(l?THIGH_L:THIGH_R,l?J.thighL:J.thighR);
    pant(kit,L,s);
    at(l?SHIN_L:SHIN_R,l?J.shinL:J.shinR);
    shin(kit,L,s);
    at(l?FOOT_L:FOOT_R,l?J.footL:J.footR);
    boot(kit,L,s);
  }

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

  } else if (L === 1) {
    at(ANT, T.rig.ant);
    cyl(0.012, 0.016, 0.03, 0, 0.015, 0, P.metal, A, { seg: 8 });
    B.rod(new V3(0, 0.02, 0), new V3(0.015, 0.3, 0.05), 0.0045, P.metal, A, 6);
    glow(el(0.011, 0.011, 0.011, 0.015, 0.305, 0.05, accentGlow, G, { seg: 8 }), 6);
    at(CHEST, J.chest);

    bx(0.14, 0.12, 0.04, 0, 0.17, -0.125, P.cloth2, F, { r: 0.015, rx: -0.15, bx: 0.6 });
    bx(0.16, 0.17, 0.065, 0, 0.11, 0.17, P.armor2, A, { r: 0.02 });
    glow(bx(0.1, 0.008, 0.006, 0, 0.15, 0.204, accentGlow, G, { r: 0 }), 3);
    for (const s of [-1, 1]) housing(s < 0 ? T.jl : T.jr, s, 0.04, 0.034, 0.1, P.metal);
  } else {
    at(CHEST, J.chest);
    bx(.327, .374, .185, 0,.08,.21, P.armor2, F, {r:.047,seg:2,tx:.93});
    bx(.29,.078,.185,0,.253,.21,P.armor2,F,{r:.028});
    const mint = mix(P.accent,0x868277,.61);
    for (const s of [-1, 1]) {
      cyl(0.045, 0.045, 0.28, s * 0.19, 0.06, 0.21, mint, A);
      cyl(0.05, 0.05, 0.03, s * 0.19, 0.19, 0.21, P.armor2, A);
      cyl(0.05, 0.05, 0.03, s * 0.19, -0.07, 0.21, P.armor2, A);
      bx(0.045, 0.03, 0.25, s * 0.12, 0.25, 0, P.cloth2, F, { r: 0.01 });
    }
    glow(bx(0.12, 0.035, 0.012, 0, 0.1, 0.341, accentGlow, G, { r: 0 }), 3.5);
    glow(bx(0.035, 0.12, 0.012, 0, 0.1, 0.341, accentGlow, G, { r: 0 }), 3.5);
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

  at(NECK,J.neck);
  cyl(.074,.108,.134,0,.047,.001,P.cloth2,F,{seg:18});
  for(let i=0;i<3;i++) cyl(.09-i*.004,.094-i*.004,.012,0,.032+.021*i,.001,P.metal,A);
  at(HEAD,J.head);
  headgear(kit,L);


  const group = B.buildSkinned(T.skeleton, T.bones[0]);
  const parts = [];
  for (const m of group.children) if (m.isSkinnedMesh) parts.push({ geometry: m.geometry, material: m.material, shadow: !m.material.isMeshBasicMaterial });
  // draw order: opaque PBR first, glow last
  parts.sort((a, b) => (a.shadow === b.shadow ? 0 : a.shadow ? -1 : 1));
  group.remove(T.bones[0]);
  return { parts, tris: B.tris, ...distantBody(M,L,P,glowHex,mats,T) };
}

// ---------------------------------------------------------------- factory
const IDENT = new THREE.Matrix4();
export class CharacterFactory {
  constructor(E,vm) {
    this.E = E;
    this.armory=armory(vm);
    this.templates = [0, 1, 2].map(makeTemplate);
    this.variants = new Map();
    // character-scale variants of the shared triplanar sets (finer wear / weave at body scale)
    const sets = E.M.sets;
    this.mats = {
      ...kitMats(),
      range:new THREE.MeshStandardMaterial({roughness:.773,metalness:.14,vertexColors:true}),
      paint: triplanar(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.88,metalness:.093,vertexColors:true}), sets.shell, {scale:2.57,normalScale:.84,roughMul:.79,extra:`
        float rub = smoothstep(.078,.321,1.-max(max(abs(tn.x),abs(tn.y)),abs(tn.z)));
        float wear = smoothstep(.101,.44,triOrm.b+.138*rub);
        float chalk = smoothstep(.44,.91,triOrm.g)*(.056+.122*(1.-smoothstep(.12,.72,vTriP.y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.235,.143),chalk);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.47,.431,.382),.82*wear);
        triOrm.g*=1.-.2*wear;
      ` }),
      fabric: triplanar(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.96,metalness:0,vertexColors:true}), sets.fabric, {scale:4.8,normalScale:.92,extra:`
        // Cross-dyed yarn and a broader field of dust in the nap.
        vec3 soil=texture2D(tAlb,(tp.xy+.31*tp.zy)*.294).rgb;
        float grit=smoothstep(.307,.50,1.-soil.r)*(1.-smoothstep(.12,.93,vTriP.y));
        triAlbedo*=clamp(1.63*soil+.125,.61,1.41);
        diffuseColor.rgb=diffuseColor.rgb*1.31+vec3(.052,.038,.022)*grit;
      `}),
      glow: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false, fog: true, side: THREE.DoubleSide }),
    };
    for(const m of [this.mats.paint,this.mats.fabric,this.mats.range,this.mats.skin]){
      const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
      m.customProgramCacheKey=()=>key+'|suit';
      m.onBeforeCompile=(shader,renderer)=>{
        previous.call(m,shader,renderer);
        shader.vertexShader='attribute float guardSide; varying float vGuard; varying vec3 vPanel;\n'+shader.vertexShader.replace('#include <project_vertex>',`
          #include <project_vertex>
          vPanel=transformed;
          vGuard=guardSide*(.54+.46*smoothstep(.72,1.39,position.y))*(.443+.557*smoothstep(.65,6.3,-mvPosition.z));
        `);
        shader.fragmentShader='varying float vGuard; varying vec3 vPanel; uniform vec4 uStrike; uniform vec4 uPlate;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
          float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
          float shade=1.-smoothstep(.015,.26,max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b));
          outgoingLight+=shade*diffuseColor.rgb*.197;
          outgoingLight+=rim*(vec3(.032,.047,.068)+.137*diffuseColor.rgb)*(.56+.44*normal.y);
          vec3 bounce=vGuard<0.?vec3(.026,.509,.681):vec3(1.072,.068,.035);
          float edgeLight=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),1.72);
          // A shoulder in shade should separate from painted cover even
          // when the silhouette is only a few pixels wide. Keep near
          // materials intact and leave the range falloff to the fog.
          float depth=vViewPosition.z;
          float range=smoothstep(6.,23.,depth)*(1.-smoothstep(73.,132.,depth));
          float body=abs(vGuard),sky=max(0.,normal.y);
          float accent=.029+.474*edgeLight+range*(.032+.184*edgeLight+.045*sky*shade);
          outgoingLight+=body*bounce*accent*(.86+.14*normal.y)*(.76+.24*shade);
          outgoingLight+=range*body*(.019+.026*shade)*vec3(.756,.873,1.)*(sky+rim*.63);
          if(uStrike.w<1.){
            float t=uStrike.w,broken=uPlate.w;
            vec3 d=vPanel-uStrike.xyz;
            float r=length(d);
            float wave=abs(r-(.043+(.262+.144*broken)*sqrt(t)));
            float arc=1.-smoothstep(.022,.12,wave);
            float pulse=(.78+.69*broken)*(1.-t)*(1.-.77*t);
            float fresnel=.046+1.17*edgeLight;
            outgoingLight+=uPlate.rgb*fresnel*(.24*exp(-r*15.)+arc)*pulse;
          }
          #include <opaque_fragment>
        `);
      };
    }
  }
  variant(legend, palette, ally) {
    const key = `${legend}|${palette}|${ally ? 1 : 0}`;
    let v = this.variants.get(key);
    if (!v) {
      const P = palette < 0 ? LEGENDS[legend].pal : ENEMY_PALETTES[palette % ENEMY_PALETTES.length];
      const T = this.templates[legend];
      const built = buildVariant(this.E.M, legend, P, ally ? ALLY_GLOW : ENEMY_GLOW, this.mats, T);
      // Cache the faction per shared mesh. The rim uses the rig's REST
      // height, so crouching and kneeling keep light on the visor and guards.
      for(const m of built.parts.concat(built.far)){
        if(![this.mats.paint,this.mats.fabric,this.mats.range,this.mats.skin].includes(m.material))continue;
        const geo=m.geometry,n=geo.attributes.position.count;
        geo.setAttribute('guardSide',new THREE.BufferAttribute(new Int8Array(n).fill(ally?-1:1),1));
      }
      v = { key, legend, gear:this.armory,accent:P.accent, defs: T.defs, inverses: T.inverses, rig: T.rig, ...built };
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
    for (const v of this.variants.values()) for (const p of v.parts.concat(v.far)) p.geometry.dispose();
    this.variants.clear();
    this.armory.dispose();
  }
}

// ---------------------------------------------------------------- character
const _v1 = new V3(), _v2 = new V3(), _v3 = new V3(), _v4 = new V3(), _v5 = new V3(), _v6 = new V3(), _v7 = new V3();
const _q1 = new Q(), _q2 = new Q(), _q3 = new Q(), _q4 = new Q(), _q5 = new Q(), _qRoot = new Q();
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const DOWN = new V3(0, -1, 0);
const HAND_REST=[new Q().setFromEuler(new THREE.Euler(-1.45,0,-1.25,'XZY')),
                 new Q().setFromEuler(new THREE.Euler(-1.45,0,1.25,'XZY'))];
const MAGWELL = new V3(-.075,-.11,-.029);
// A length of webbing under load connects the sling eye to the shoulder.
// Flat shoulder webbing with two woven edges and a sliding keeper.
const web=new THREE.BoxGeometry(.036,1,.007,8,22,1);
{
  const p=web.attributes.position,c=new THREE.Color(),colors=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),lock=y>.175&&y<.25;
    if(lock)p.setXYZ(i,x*1.24,y,p.getZ(i)*2.63);
    c.setHex(lock?0xd7aa71:Math.abs(Math.abs(x)-.0135)<.001?0x967052:0x302f2d);
    colors.push(c.r,c.g,c.b);
  }
  web.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
}
const cloth=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.758,metalness:.123,side:THREE.DoubleSide});
const upAxis=new THREE.Vector3(0,1,0);
const TURN_Q = new Q(-.386,-.483,-.516,.593).normalize();
const HOLSTER_Q = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(-.8,-.6,0),new V3(0,0,1),new V3(-.6,.8,0)));
const qe = (x, y, z, out = _q1) => out.setFromEuler(_e.set(x, y, z, 'YXZ'));

// Solve in world space. Lock a contact on the *unrolled* sole, then put the
// heel/toe offset back with the planted heading. The swing unwinds any
// correction without dragging the loaded boot around a turning capsule.
function stepContact(pin,to,root,dt,p,stance,yaw,roll,w,st,joint){
  if(!st.floor||!st.pivot||st.down||st.air||st.dead||st.pair||st.slide){
    pin.on=pin.swap=pin.strain=false;pin.reseat=0;pin.dx=pin.dz=pin.da=pin.h=pin.blend=0;
    pin.lastX=pin.boot=pin.baseY=null;pin.step=0;return yaw;
  }
  pin.set=false;pin.shiftX=pin.shiftZ=0;
  const a=root.rotation.y+yaw;
  const x=to.x-roll*Math.sin(a),z=to.z-roll*Math.cos(a);
  let load=p<stance&&w>(pin.on?.054:.24);
  // A planted boot cannot teleport into an idle stance. Unload it,
  // lift the heel and take up the excess over a short gathering step.
  if(pin.on&&!load&&st.speed<.94&&pin.lastX!=null){
    const gap=Math.hypot(pin.lastX-to.x,pin.lastZ-to.z);
    if(gap>.081&&gap<.839){
      pin.x0=pin.lastX;pin.z0=pin.lastZ;
      pin.reseat=.001;
      pin.transfer=clamp(.117+gap*.184,.133,.209);
      pin.pickup=clamp(.015+.118*gap,.029,.063);
    }
  }
  if(pin.reseat){
    pin.reseat+=dt;
    if(pin.reseat<pin.transfer){
      load=false;pin.swap=false;pin.blend=pin.dx=pin.dz=0;
    }else pin.reseat=0;
  }
  // At a hard reversal the other leg changes sides in the gait cycle.
  // Carry over the actual free foot instead of changing both contacts at once.
  if(pin.swap&&pin.lastX!=null){
    pin.tx=pin.lastX-x-(pin.dx||0);pin.tz=pin.lastZ-z-(pin.dz||0);pin.swap=false;pin.blend=1;
    if(load){
      // A foot that was already bearing weight keeps its contact and
      // orientation as the driving leg takes over.
      if(!pin.on){pin.x=pin.lastX;pin.z=pin.lastZ;pin.a=a;}
      pin.on=true;pin.p=p;
    }
  }
  if(load){
    if(!pin.on||p<pin.p-.48||Math.hypot(root.position.x-pin.x,root.position.z-pin.z)>.87){
      // A heel already skimming the surface should finish its current
      // step before the torso returns to the narrower idle stance.
      if(pin.lastX!=null&&Math.hypot(pin.lastX-x,pin.lastZ-z)<.714&&(st.speed<1.49||pin.strain)){
        pin.x=pin.lastX-roll*Math.sin(a);pin.z=pin.lastZ-roll*Math.cos(a);
      }else{pin.x=x;pin.z=z;}
      pin.a=a;
    }
    // The desired ankle passes the support foot when the stride collapses
    // into a stop. Limit reach from the pelvis, never from that moving goal.
    pin.da=clamp(wrap(pin.a-a),-.49,.49);
    const q=a+pin.da;
    const ox=pin.x+roll*Math.sin(q)-joint[12],oz=pin.z+roll*Math.cos(q)-joint[14];
    const dy=joint[13]-to.y-(pin.h||0);
    // A flexed leg can hold its planted sole much longer at a stop.
    const span=Math.max(.146,(THIGH_LEN+SHIN_LEN-.003)**2-dy*dy);
    const d=ox*ox+oz*oz,pull=d>span?1-Math.sqrt(span/d):0;
    pin.dx=pin.x-x-ox*pull;pin.dz=pin.z-z-oz*pull;
  }
  pin.p=p;pin.on=load;
  if(!load){
    const f=1-damp(17,dt);
    pin.dx=(pin.dx||0)*f;pin.dz=(pin.dz||0)*f;pin.da=(pin.da||0)*f;
  }
  const turn=pin.da;
  to.x=x+pin.dx+roll*Math.sin(a+turn);
  to.z=z+pin.dz+roll*Math.cos(a+turn);
  if(pin.blend>.001){
    pin.blend*=1-damp(16,dt);
    if(!load){to.x+=pin.tx*pin.blend;to.z+=pin.tz*pin.blend;}
    else pin.blend=0;
  }
  if(pin.reseat){
    const t=pin.reseat/pin.transfer,f=sstep(0,1,t);
    to.x=lerp(pin.x0,to.x,f);to.z=lerp(pin.z0,to.z,f);
    to.y+=pin.pickup*Math.sin(PI*t);
  }
  pin.strain=false;
  if(!load&&pin.lastX!=null){
    const dx=to.x-pin.lastX,dz=to.z-pin.lastZ,r=Math.hypot(dx,dz);
    // Rising out of stance or a mirrored stride can move the swing
    // target abruptly. A low ankle has to catch up over time.
    const reach=dt*(.69+2.29*(st.speed||0)+1.77*sstep(.006,.059,to.y-root.position.y-ANKLE));
    if(r>reach&&r<.717){
      to.x=pin.lastX+dx*reach/r;to.z=pin.lastZ+dz*reach/r;
      pin.strain=true;
    }
  }
  pin.lastX=to.x;pin.lastZ=to.z;
  const base=root.position,dy=base.y-(pin.baseY??base.y);
  const h=st.floor(to.x,to.z,base.y,.067)-base.y;
  // Reach the lip on the swing. Keep the trailing toe back while the
  // knee comes forward. A step in the collision root is not a leg jump.
  const last=(pin.h||0)-dy;
  let y=h<-.523?-.053:clamp(h,-.258,.369);
  if(w>.35&&pin.baseY!=null&&dt>0){
    const vx=(base.x-pin.bx)/dt,vz=(base.z-pin.bz)/dt;
    if(vx*vx+vz*vz<142){
      const ahead=st.floor(to.x+vx*.072,to.z+vz*.072,base.y,.059)-base.y;
      if(ahead>h+(load?.211:.147)){
        const lift=load?.369+.263*sstep(.53,1,p/stance):.784;
        y+=Math.min(.226,ahead-h)*lift;
      }
    }
  }
  pin.h=Math.max(y-.037,lerp(last,y,damp(y>last?39:22,dt)));
  to.y+=pin.h;
  if(Math.abs(dy)>.062&&Math.abs(dy)<.629)pin.step=.197;
  if(pin.step>0&&pin.boot!=null){
    pin.step-=dt;
    const level=base.y+h+.087;
    const goal=Math.min(to.y,Math.max(level,pin.boot+.047)+.024);
    to.y=clamp(goal,pin.boot-dt*3.7,pin.boot+dt*(load?4.94:4.37));
    if(load&&h<.38&&level-to.y<.056)to.y=Math.max(to.y,level);
    const stay=sstep(.072,.312,level-to.y);
    to.x=lerp(to.x,pin.fx,stay);to.z=lerp(to.z,pin.fz,stay);
  }
  pin.bx=base.x;pin.bz=base.z;pin.baseY=base.y;
  pin.fx=to.x;pin.fz=to.z;pin.boot=to.y;
  return yaw+turn;
}

// Support passes diagonally, from a palm to the opposite kneepad. During
// stance the pad travels backwards in body space at ground speed. Derive
// pelvis height from that knee, blending the two legs across heel exchange.
const pullStep=.292,plantZ=.069;
function swing(p,start){
  const q=clamp((p-start)/(1-start),0,1);
  return q-Math.sin(TAU*q)/TAU;
}
function supportHeight(p,x,z,q){
  const side=p<.5?1:-1;
  const f=(p% .5)*2;
  _v4.set(side*.1,-.04,0).applyQuaternion(q);
  const dx=side*.161-x-_v4.x;
  const dz=plantZ+pullStep*(f-.5)-z-_v4.z;
  return .094-_v4.y+Math.sqrt(Math.max(.046,THIGH_LEN**2-dx*dx-dz*dz));
}
function pullHeight(p,x,z,lean,yaw,roll){
  const q=qe(-lean,yaw,roll,_q1);
  const r=(p+.031)%1,over=r% .5;
  const y=supportHeight(r,x,z,q);
  if(over<.369)return y;
  return lerp(y,supportHeight(r<.5?.5:0,x,z,q),sstep(.369,.5,over));
}
// When a sentry pivots, keep one boot planted in world space. Resolve
// the two target headings independently so the pelvis can follow the eyes.
function swivel(actor,dy,dt,enabled,crouch,ready){
  actor.plant=0;
  const q=actor.swivel??={spread:[crouch,crouch],lag:[0,0],foot:-1,p:0,lift:0,load:0};
  if(!enabled||Math.abs(dy)>.67){
    for(let i=0;i<2;i++)q.spread[i]+=(crouch-q.spread[i])*Math.min(1,dt*13);
    q.lag[0]=q.lag[1]=q.lift=q.load=0;q.foot=-1;
    return q;
  }
  const lag=q.lag;
  for(let i=0;i<2;i++)lag[i]=clamp(lag[i]-dy,-1.34,1.34);
  if(q.foot<0){
    const l=Math.abs(lag[0]),r=Math.abs(lag[1]);
    // Allow the stance to remain open once the turn has settled.
    if(Math.max(l,r)>(Math.abs(dy)<1.31*dt?.575:.306)){
      q.foot=Math.abs(l-r)<.05?(dy>0?0:1):l>r?0:1;
      q.p=0;q.sweep=Math.max(l,r);
      q.span=clamp(.193-.0097*Math.abs(dy)/Math.max(.001,dt),.104,.193);
    }
  }
  if(q.foot>=0){
    const i=q.foot,was=q.p;
    // Finish on the nearest frame. Once the sole returns to the ground,
    // the rest of this step cannot drag it along with the torso.
    q.p=was+dt/q.span;
    if(q.p>1-.34*dt/q.span)q.p=1;
    const ease=sstep(.055,.927,was);
    const k=(sstep(.055,.927,q.p)-ease)/Math.max(.0001,1-ease);
    const rate=dy/Math.max(.001,dt);
    const lead=clamp(rate*.054,-.438,.438)+clamp(rate,-9,9)*q.span*(1-q.p);
    // Shift weight by bending the knees, and move the free boot only.
    // A sentry adopts a staggered stance while swinging the rifle around.
    lag[i]=lerp(lag[i],lead,k);
    const wide=Math.max(crouch,ready?.893:Math.min(.37,q.sweep*.32));
    q.spread[i]=lerp(q.spread[i],wide,k);
    const push=Math.sin(PI*q.p);
    q.lift=push*Math.min(.122,.063+q.sweep*.055);
    q.load=(i? -1:1)*push;
    if(q.p===1){
      actor.plant=i+1;q.foot=-1;q.lift=q.load=0;
    }
  }
  return q;
}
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

// Lift a joint out of the supporting surface by swinging its parent,
// preserving the length and twist of the segment. In a fall the upper
// segment meets the ground first, then the wrist or heel can roll out.
function contactJoint(bone,end,height,support,rootY,rest=0,palm=false){
  const p=_v1.setFromMatrixPosition(bone.matrixWorld);
  const q=end?_v2.setFromMatrixPosition(end.matrixWorld):_v2.set(0,palm?-.019:-.058,palm?-.124:-.177).applyMatrix4(bone.matrixWorld);
  const axis=_v3.subVectors(q,p),len=axis.length();
  if(len<.001)return;
  axis.multiplyScalar(1/len);
  const target=_v4;
  let changed=false;
  for(let i=0;i<5;i++){
    const floor=support?support(q.x,q.z,rootY,.028):rootY;
    let next=floor+height;
    if(q.y>=next){
      const weight=i?0:rest;
      // A heel or wrist hanging over a ledge drops until the joint
      // reaches its limit. A planted segment stays on its own tread.
      next=lerp(q.y,Math.max(next,p.y-.774*len),weight);
    }
    const move=Math.abs(next-q.y)>.0002;
    if(move){
      const y=clamp((next-p.y)/len,-.999,.999);
      target.subVectors(q,p);target.y=0;
      if(target.lengthSq()<1e-6)target.z=-1;
      target.normalize().multiplyScalar(Math.sqrt(1-y*y));target.y=y;
      q.copy(p).addScaledVector(target,len);
    }
    if(!brace(p,q,rootY,len,height*.64)&&!move)break;
    changed=true;
  }
  if(!changed)return;
  target.subVectors(q,p).normalize();
  _q1.setFromUnitVectors(axis,target).multiply(worldQuat(bone,_q2));
  setWorldQuat(bone,_q1);bone.updateMatrixWorld(true);
}

let _slot = 0;
class Character {
  constructor(variant, opts = {}) {
    this.variant = variant;
    this.legend = variant.legend;
    this.opts = opts;
    const root = (this.root = new THREE.Group());
    root.name = 'character';
    root.add(this.contact=contacts());
    const bones = (this.bones = variant.defs.map((d) => {
      const b = new THREE.Bone(); b.name = d.name; b.position.copy(d.lpos); b.quaternion.copy(d.lquat); return b;
    }));
    variant.defs.forEach((d, i) => { if (d.parent >= 0) bones[d.parent].add(bones[i]); });
    root.add(bones[0]);
    this.jets=[bones[JET_L],bones[JET_R]];
    this.restPos = variant.defs.map((d) => d.lpos);
    this.restQ = variant.defs.map((d) => d.lquat);
    this.skeleton = new THREE.Skeleton(bones, variant.inverses);
    // The suit materials share compiled programs and textures. Keep
    // the hit position on this rig so two bots in the same kit stay isolated.
    this.struck=new THREE.Vector4(0,0,0,1);
    this.tint=new THREE.Vector4();
    const bind = (parts,visible) => parts.map(p=>{
      const m = new THREE.SkinnedMesh(p.geometry, p.material);
      if(p.geometry.attributes.guardSide){
        const base=p.material;
        const suit=m.material=new THREE.MeshStandardMaterial({
          roughness:base.roughness,metalness:base.metalness,vertexColors:true
        });
        suit.customProgramCacheKey=base.customProgramCacheKey;
        suit.onBeforeCompile=(s,r)=>{
          base.onBeforeCompile(s,r);
          s.uniforms.uStrike={value:this.struck};
          s.uniforms.uPlate={value:this.tint};
          if(s.vertexShader.includes('vDerm')){
            s.uniforms.uLid={value:bones[25].scale};
            s.uniforms.uGaze={value:bones[26].position};
          }
        };
      }
      m.bind(this.skeleton, IDENT);
      m.castShadow = p.shadow; m.receiveShadow = p.shadow;
      m.boundingSphere = new THREE.Sphere(new V3(0, 0.9, 0), 1.8);
      root.add(m);
      m.visible=visible;
      return m;
    });
    this.meshes=bind(variant.parts,true);
    this.low=bind(variant.far,false);
    this.far=false;
    this.gear=variant.gear.issue(bones,variant.accent);
    this.strap=new THREE.Mesh(web,cloth);
    this.strap.visible=false;bones[CHEST].add(this.strap);
    // animation state
    this.t = Math.random() * 100;
    this.phase = Math.random();
    this.s = { speed: 0, ma: 0, legYaw: 0, sight: 0, crouch: 0, air: 0, sky: 0, down: 0, jet: 0, reload: 0, pitch: 0, sprint: 0, crawl: 0,
      fall:0,stand:0,slide:0,help:0,aided:0,turn:0,load:0,yaw:0,land:0,glance:0,check:0,tuck:0 };
    this.feet=[{},{}];
    this.back = false;
    this.rec = { x: 0, v: 0 };
    this.fl={front:1,side:0,dir:1,power:.72,at:-1,arm:0,head:0,edge:.31,fold:0,heavy:0,hand:0};
    this.blink=this.t+1.82+Math.random()*2;
    this.impulses=[this.fl];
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
  muzzleWorld(out = new V3()) { return out.copy(MUZZLE).setZ(-reaches[this.weapon||0]).applyMatrix4(this.bones[GUN].matrixWorld); }
  barrelWorld(out) { return out.set(0,0,-1).transformDirection(this.bones[GUN].matrixWorld); }
  portWorld(out,velocity){
    const m=this.bones[GUN].matrixWorld;
    velocity.set(1,.37+.33*Math.random(),.26*Math.random()-.11).transformDirection(m).multiplyScalar(2.1+Math.random()*.5);
    return out.set(.03,.047,-.03).applyMatrix4(m);
  }
  headWorld(out = new V3()) { return out.set(0, 0.145, 0).applyMatrix4(this.bones[HEAD].matrixWorld); }
  chestWorld(out = new V3()) { return out.set(0, 0.1, 0).applyMatrix4(this.bones[CHEST].matrixWorld); }
  setVisible(v) { this.root.visible = !!v; }
  // A local impact flexes the loaded knee. Do not change the path,
  // firing direction, or the player's view.
  absorb(x,z,force){
    if(this.jolt&&this.t-this.jolt.at<.23&&this.jolt.force>=force*.94)return;
    const a=this.root.rotation.y,c=Math.cos(a),s=Math.sin(a),r=Math.max(.452,Math.hypot(x,z));
    this.jolt={at:this.t,side:(x*c-z*s)/r,front:(z*c+x*s)/r,force};
  }
  dispose() {
    if(this.edge){this.edge.geometry.dispose();this.edge.material.dispose()}
    this.root.removeFromParent(); this.skeleton.dispose(); this.contact.material.dispose();this.contact.pad?.dispose();
    for(const m of this.meshes.concat(this.low))if(m.geometry.attributes.guardSide)m.material.dispose();
  }

  // Keep the elbow attached below the eye plane as the torso spins.
  // Re-solve around the world-space wrist so knuckles stay on target.
  povArms(cam,guard){
    this.viewArms=true;
    for(const i of [UARM_L,UARM_R]){
      const side=i===UARM_L?-1:1,u=this.bones[i],l=this.bones[i+1],h=this.bones[i+2];
      _v2.setFromMatrixPosition(h.matrixWorld);
      worldQuat(h,_q4);
      if(guard>0){
        _v2.lerp(_v4.set(side*.319,-.305,-.238).applyMatrix4(cam.matrixWorld),guard);
        worldQuat(cam,_qRoot).multiply(qe(.36,side*.29,side*.81,_q1));
        _q4.slerp(_qRoot,guard);
      }
      _v3.set(side*.47,-.815,.24).transformDirection(cam.matrixWorld);
      _v4.set(side*.187,-.201,.044).applyMatrix4(cam.matrixWorld);
      const k=clamp(_v2.distanceTo(_v4)/.559,1,1.156);
      u.position.copy(_v4).applyMatrix4(_m2.copy(u.parent.matrixWorld).invert());
      u.scale.setScalar(k);h.scale.setScalar(1/k);u.updateMatrixWorld(true);
      ik2(u,l,_v2,_v3,UARM_LEN*k,LARM_LEN*k,1,_q1,_q2);
      u.quaternion.copy(_q1);l.quaternion.copy(_q2);u.updateMatrixWorld(true);
      setWorldQuat(h,_q4);h.updateMatrixWorld(true);
    }
  }

  releaseViewArms(){
    if(!this.viewArms)return;
    this.viewArms=false;
    for(const i of [UARM_L,UARM_R]){
      this.bones[i].position.copy(this.restPos[i]);
      this.bones[i].scale.setScalar(1);this.bones[i+2].scale.setScalar(1);
    }
  }

  // Place an ankle in the character's frame, then solve both joints
  // from the actual hip position. The knee pole swings with the kick.
  boot(left,x,y,z,w,pitch=0,yaw=0,out=.33,high=0,roll=0){
    if(w<=.001)return;
    const b=this.bones,j=left?THIGH_L:THIGH_R,u=b[j],l=b[j+1],foot=b[j+2];
    const body=worldQuat(this.root,_qRoot);
    _v2.set(x,y,z).applyMatrix4(this.root.matrixWorld);
    _v3.set((left?-1:1)*out,high,-1).applyQuaternion(body);
    ik2(u,l,_v2,_v3,THIGH_LEN,SHIN_LEN,-1,_q1,_q2);
    u.quaternion.slerp(_q1,w);l.quaternion.slerp(_q2,w);
    u.updateMatrixWorld(true);
    worldQuat(l,_q2).invert().multiply(body).multiply(qe(pitch,yaw,roll,_q1));
    foot.quaternion.slerp(_q2,w);foot.updateMatrixWorld(true);
  }

  // World-space grasp after both torsos have their final transforms.
  reach(left,where,amount,angle=0,open=true,high=0,salute=false){
    if(amount<=.001)return;
    const b=this.bones,sg=left?-1:1;
    const upper=b[left?UARM_L:UARM_R],lower=b[left?LARM_L:LARM_R],palm=b[left?HAND_L:HAND_R];
    const body=worldQuat(this.root,_qRoot);
    _v3.set(sg*.392,-.841+high,.224).applyQuaternion(body);
    ik2(upper,lower,where,_v3,UARM_LEN,LARM_LEN,1,_q1,_q2);
    upper.quaternion.slerp(_q1,amount);lower.quaternion.slerp(_q2,amount);
    upper.updateMatrixWorld(true);
    _q4.copy(body).multiply(salute?qe(.243,-1.379,.29,_q1):qe(-.33+angle,sg*.29,sg*.81,_q1));
    worldQuat(lower,_q2).invert().multiply(_q4);
    palm.quaternion.slerp(_q2,amount);palm.updateMatrixWorld(true);
    if(amount>.28){
      this.gear.pieces[left?4:3].visible=!open;
      this.gear.pieces[left?6:5].visible=open;
    }
    this._impactFrame=-1;
  }

  // Decompose a blow in the target's frame. Shoulder torque depends on
  // the ray's offset from the spine, so front and rear hits twist oppositely.
  strike(point,tint,broken){
    // Use posed object space. An arm raised across the face should light
    // the visor instead of the hip next to it in the bind pose.
    const p=_v1.copy(point).applyMatrix4(_m2.copy(this.root.matrixWorld).invert());
    this.struck.set(p.x,p.y,p.z,0);
    const col=new THREE.Color(tint);
    this.tint.set(col.r,col.g,col.b,broken?1:0);
  }

  takeHit(t,from,point,power,head){
    const x=t.x-from.x,z=t.z-from.z,k=1/(Math.hypot(x,z)||1);
    const c=Math.cos(t.yaw),s=Math.sin(t.yaw);
    const q=this.impulses,rest=sstep(.058,.227,this.t-this.fl.at);
    const f=this.fl=q.length<4?{}:q.shift();
    f.rest=rest;
    f.at=this.t;q.push(f);
    f.arm=point?clamp(((point.x-t.x)*c-(point.z-t.z)*s)*5.5,-1,1):0;
    f.front=(s*x+c*z)*k;f.side=(c*x-s*z)*k;
    const spin=point?((point.z-t.z)*x-(point.x-t.x)*z)*k*4.36:-.32;
    f.edge=clamp(spin,-1,1);
    f.dir=Math.sign(f.edge||-f.side||1);
    f.heavy=sstep(.492,1.14,power);
    f.hand=Math.abs(f.edge)>.185?Math.sign(f.edge):Math.abs(f.side)>.46?-Math.sign(f.side):-1;
    f.fold=point&&!head?clamp((1.284+t.y-point.y)*4.11,0,1):0;
    f.power=power/(1+Math.max(0,power-.77)*.64);f.head=head?1:0;
    // Squint once on impact. Successive rounds do not hold the lids shut.
    if(this.legend===2&&this.t-(this.wince??-1)>(head?.211:.424)){
      this.wince=this.t;
      this.winceDepth=head?.986:.589+.318*f.heavy;
    }
  }

  // A broken grip can leave a forearm extended or a knee raised.
  // Settle the actual local joint angles back into locomotion.
  capture(yaw){
    const joints=this.bones.slice(0,GUN+1).map(b=>[b.position.clone(),b.quaternion.clone()]);
    joints[ROOT][1].premultiply(_q1.setFromAxisAngle(_v1.set(0,1,0),this.root.rotation.y-yaw));
    return joints;
  }
  detach(yaw){this.unwind={joints:this.capture(yaw),age:0}}
  blendFrom(joints,w){
    for(let i=0;i<joints.length;i++){
      this.bones[i].position.lerp(joints[i][0],w);
      this.bones[i].quaternion.slerp(joints[i][1],w);
    }
  }

  update(dt, st = {}) {
    this.stepRise=0;
    this.releaseViewArms();
    if(this.struck.w<1)this.struck.w+=(this.struck.w?dt:Math.min(.012,dt))/(this.tint.w?.115:.078);
    if (st.firing) this._pendingFire = true;
    this._acc += dt;
    this._frame++;
    const lod = st.lod | 0;
    const shadow = lod < 2;
    if (this.far !== (lod>0) || shadow!==this._shadow) {
      this._shadow=shadow;
      this.far=lod>0;
      for (const m of this.meshes) m.visible=!this.far;
      for (const m of this.gear.pieces)m.visible=!this.far;
      for (const m of this.low) {
        m.visible=this.far;
        m.castShadow=shadow && !m.material.isMeshBasicMaterial;
      }
    }
    const kit=this.gear;
    const id=st.cut?5:st.weapon||0;
    if(id===5&&!kit.blade){kit.armBlade();this.edge=ribbon(this.root)}
    if(this.weapon!==id){
      this.bones[FLASH].position.z+=reaches[this.weapon||0]-reaches[id];
      this.weapon=id;
    }
    kit.select(lod?6:id);
    if (lod >= 2 && (this._frame + this._slot) % 3 !== 0 && !this._pendingFire && !(st.dead && this.deadT < 1)) return;
    const step = Math.min(this._acc, 0.1);
    this._acc = 0;
    if(!st.dead){this.toppled=false;this.landedPose=this.heels=null}
    this._animate(step, st, lod);
    const q=this.unwind;
    if(q){
      const w=1-sstep(0,q.struck?.306:st.down?.276:.207,q.age+=step);
      if(st.dead||st.firing||st.pair||w<=0)this.unwind=null;
      else{
        this.blendFrom(q.joints,w);
        if(q.struck){
          const a=sstep(0,.082,q.age)*(1-sstep(.106,.304,q.age)),f=this.fl;
          this.bones[HIPS].position.y-=.107*a;
          this.bones[SPINE].rotateX(a*(.217*f.front-.096));
          this.bones[CHEST].rotateZ(-a*.356*f.side);
          this.bones[HEAD].rotateY(a*(.176*f.side+.126*f.edge));
        }
        this.bones[ROOT].updateMatrixWorld(true);
      }
    }
    if(st.shove)flung(this,st.shove,ik2,contactJoint);
    if(this.edge)slash(this.edge,kit.blade,!lod&&st.cut,this.t);
    if(kit.hub){
      if(id===2)kit.hub.rotation.z+=step*27*(1-sstep(.026,.25,this.fireT));
      else if(this.fireT<.4)kit.hub.rotation.z+=PI/3*(sstep(.1,.391,this.fireT)-sstep(.1,.391,this.fireT-step));
    }
    this._pendingFire = false;
  }

  _startDeath(shot,landing) {
    this.deadT = 0;
    // The uppercut has already put the body on its side. Leave the loose
    // rifle to its own arc and roll the skeleton out of the contact pose.
    if(this.toppled){
      this.landedPose=this.capture(this.root.rotation.y).slice(0,THIGH_L);
      this.heels=this.bones.slice(THIGH_L,GUN).map(b=>worldQuat(b,new Q()));
    }
    this.fromKnee=this.s.down>.48;
    this.deadDir = this.toppled?1:this.fromKnee?-1:Math.random() < 0.6 ? 1 : -1;
    this.deadSide = this.toppled?1:Math.random() < 0.5 ? -1 : 1;
    this.finalImpact=shot&&!this.toppled&&!this.fromKnee;
    if(this.finalImpact){
      this.deadSide=Math.abs(this.fl.side)>.38?Math.sign(this.fl.side):-this.fl.hand;
      this.deadDir=Math.sign(this.fl.front-.52*this.fl.fold)||1;
    }
    this.deadH0 = this.bones[HIPS].position.y;
    this.deadYaw0 = this._hipsYaw || 0;
    guideFall(this,landing);
    this.splay=Math.sin(this.t*13.16+this.deadYaw0*5.1+this.root.rotation.y*13.641);
    // gun: from current pose (root-local) to lying on the ground beside the body
    const root = this.root;
    root.updateMatrixWorld(true);
    _m2.copy(root.matrixWorld).invert();
    this._gunDropA.multiplyMatrices(_m2, this.bones[GUN].matrixWorld);
    const m=this._gunDropA.elements;
    const side=Math.abs(m[12])>.102?Math.sign(m[12]):this.deadSide;
    const out=clamp(Math.abs(m[12])+.566,.68,1.22)*side;
    const z=clamp(m[14]-.106*this.deadDir,-.71,.962);
    _q1.setFromEuler(_e.set(0, (Math.random() - .5)*1.35+side*.51,PI/2,'YXZ'));
    this._gunDropB.compose(_v1.set(out,.049,z),_q1,ONE);
    this.weaponT=0;
  }

  _animate(dt, st, lod) {
    const b = this.bones, S = this.s, root = this.root;
    const t = (this.t += dt);
    const kf = (r) => damp(r, dt);

    // ---------------- inputs & smoothing
    const speed = Math.max(0, st.speed || 0);
    const beginAir=S.air;
    const yawDelta=wrap(root.rotation.y-S.yaw);S.yaw=root.rotation.y;
    S.turn+=(clamp(yawDelta/Math.max(.001,dt*5),-1,1)-S.turn)*kf(10);
    S.load+=(clamp((speed-S.speed)*.65,-1,1)-S.load)*kf(11);
    S.speed += (speed - S.speed) * kf(st.down?14:17);
    const v = S.speed;
    // A change of leading foot is not a turn through 180 degrees.
    const delta=wrap((st.moveAngle||0)-S.ma);
    // The movement controller publishes its heading above .3 m/s.
    // Preserve the last one while stopped, including on the frame when
    // the next step crosses the reversal threshold.
    const heading=st.down||speed>(st.pivot?.3:.12);
    const reverse=st.pivot&&!st.down&&heading&&Math.abs(delta)>2.47;
    if(reverse){
      S.ma+=delta;this.back=!this.back;
      this.feet[0].swap=this.feet[1].swap=true;
      this.phase=(1+(S.duty||.46)-this.phase)%1;
    }else if(heading)S.ma+=delta*kf(st.down?18:16);
    S.ma = wrap(S.ma);
    const mx = -Math.sin(S.ma), mz = -Math.cos(S.ma); // movement dir in root frame
    const skyT = clamp(st.skydive || 0, 0, 1);
    const inAir = !!st.air && skyT < 0.01;
    if(inAir&&!S.leaping)S.lead=this.phase<.218||this.phase>.726;
    S.leaping=inAir;
    // Stay soft in the knees through a burst. Decouple the transfer of
    // weight from both the stance switch and the weapon's recoil.
    const guard=st.pivot&&st.focus&&!st.reloading&&st.speed<1.5;
    const sit=st.crouch&&!st.down?1:guard?(this.fireT<.31?.367:.218):0;
    S.crouch+=(sit-S.crouch)*kf(guard&&sit<S.crouch?4.54:9);
    S.air += ((inAir ? 1 : 0) - S.air) * kf(inAir ? 10 : 16);
    S.sky += (skyT - S.sky) * kf(4);
    // Knee contact, catching the upper body, and the push back to a boot
    // are separate beats. A finishing hit continues the fall from that pose.
    if(st.down){
      if(!S.fall){S.side=st.hitSide||this.fl.dir;S.startFall=S.down;}
      S.fall+=dt;S.stand=0;
      S.down=lerp(S.startFall,1,sstep(.039,.603,S.fall));
    }else if(!st.dead&&S.down>0){
      if(!S.stand)S.startUp=S.down;
      S.stand+=dt;S.down=S.startUp*(1-sstep(.084,.697,S.stand));S.fall=0;
    }else if(!st.dead){S.fall=S.stand=0;}
    const sideHit=S.side||1,blast=st.blast||0;
    const toss=st.toss??-1;
    const tossW=sstep(.005,.16,toss)*(1-sstep(.679,.932,toss));
    const wind=sstep(.119,.387,toss),cast=sstep(.382,.578,toss);
    const followThrough=sstep(.541,.728,toss);
    const buckle=st.down?Math.sin(PI*sstep(0,.341,S.fall)):0;
    const impact=st.down?Math.sin(PI*sstep(.385,.829,S.fall)):0;
    const push=S.stand?Math.sin(PI*sstep(0,.585,S.stand)):0;
    // Let the outside of the thigh take a low crossing slide, then
    // lift the chest to load the bent knee on the way out.
    const low=st.slide&&st.dip&&!st.down&&!inAir;
    S.dip=clamp((S.dip||0)+dt*(low?5.84:-4.23),0,1);
    const dip=sstep(0,.977,S.dip)*(1-S.down);
    const driveUp=low?0:4*dip*(1-dip),fold=st.fold??1;
    if(low)S.slide=Math.min(1,S.slide+dt*6.36);
    else S.slide+=((st.slide&&!st.down&&!inAir?1:0)-S.slide)*kf(st.slide?14:S.dip?5.3:10);
    const skim=dip*(1-S.reload)*(1-S.help)*(st.cut||st.dead||st.pair||st.reloading?0:1);
    S.help+=((st.helping&&!st.down?1:0)-S.help)*kf(8);
    S.aided+=((st.aided&&st.down?1:0)-S.aided)*kf(5);
    S.land=Math.max(S.land*Math.exp(-dt*9),(!inAir&&beginAir>.69)?beginAir*(1-.316*(st.bound||0)):0);
    const pose=st.pair;
    const slide=S.slide,help=pose?.kneel??S.help,weight=Math.max(help,S.down);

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
    const n=Math.max(1,Math.ceil(dt/.008)),h=dt/n,r=this.rec;
    for(let i=0;i<n;i++){r.v+=(-520*r.x-30*r.v)*h;r.x+=r.v*h}
    const rec=r.x;
    // Each impact has an independent clock. A change of hit side must not
    // rotate an earlier impulse into the new direction during a burst.
    const f=this.fl,elapsed=(1-clamp(st.flinch||0,0,1))*.25;
    const recoil=st.slashAge<.498&&(st.hitSide||1)*sstep(0,.112,st.slashAge)*(1-sstep(.121,.498,st.slashAge));
    let force=0,fl=0,tilt=recoil*.147,torque=recoil*.447,drag=0,dragSide=0,collar=0;
    let leftPull=0,rightPull=0,headDrop=0,headYaw=0,headRoll=0,foldHit=0,armKick=0;
    let wrist=0,wristRoll=0,barrel=0;
    let weightShift=0,loadSide=0,loadBack=0,loadLow=0,loadTwist=0;
    for(let i=this.impulses.length;elapsed<.25&&i;){
      const h=this.impulses[--i],age=elapsed+f.at-h.at;
      if(age>=.25)break;
      const u=h.power*(1-.54*S.down)*(1-(st.pair?.blend||0));
      const j=(.23+.77*h.heavy)*(1-.62*h.fold);
      const side=h.hand*(1-.79*Math.abs(h.side))*(1-.36*h.head);
      const push=h.front*(1-.67*h.fold)-.69*h.fold;
      // Collar first, then the trunk and gun stock. Their recovery passes
      // neutral once. The braced feet stay on the independent stride solve.
      const snap=(.425+.575*sstep(0,.022,age))*(1-sstep(.026,.106,age));
      const fresh=h.rest??1;
      const rise=lerp(.119+.881*sstep(-.004,.057,age),.283+.717*sstep(-.005,.044,age),fresh);
      const whip=rise*(1-sstep(.057,.151,age))
        -.126*sstep(.135,.182,age)*(1-sstep(.182,.246,age));
      const hit=u*whip*(1-.138*h.heavy);
      const give=u*j*sstep(.014,.076,age)*(1-sstep(.081,.19,age));
      const shoulder=u*snap*(1-.72*h.fold)*(1-.53*h.head);
      leftPull+=shoulder*h.front*(.052+.327*Math.max(0,-h.arm));
      rightPull-=shoulder*h.front*(.052+.327*Math.max(0,h.arm));
      armKick+=shoulder*side*.17;
      collar+=u*(snap*(.08+.051*j)+whip*.057);
      force+=hit;fl+=hit*push;foldHit+=hit*h.fold;
      drag+=give;dragSide+=give*side;
      // Brace after the first impact. Keep axial compression and shoulder
      // height, but limit the constant left-right search in a close burst.
      const turn=.722+.278*fresh;
      const bend=(-h.side*.265+h.edge*.076+side*j*.124)*turn;
      const twist=(h.edge*.344-h.side*.144+side*j*.139)*turn;
      // The stock rides the shoulder. The fore-end swings a fraction later,
      // carrying the supporting wrist through centre as the rifle settles.
      const loose=u*(sstep(.027,.092,age)*(1-sstep(.095,.19,age))
        -.157*sstep(.167,.199,age)*(1-sstep(.199,.249,age)));
      const lagged=loose-hit;
      wrist+=lagged*twist;
      wristRoll+=lagged*bend;
      barrel+=lagged*(.194*push-.098-.15*h.fold);
      tilt+=hit*bend+give*side*.064;
      torque+=hit*twist+give*side*.063;
      // A visor impact snaps the head directly. A torso hit reaches
      // the neck later, with a smaller and longer follow-through.
      const nod=u*(h.head?(.135+.865*sstep(-.006,.054,age)):sstep(.022,.087,age))*
        (1-sstep(.089,.213,age))-.113*u*sstep(.179,.216,age)*(1-sstep(.216,.25,age));
      headDrop+=nod*(push*.118+(.44+.56*h.head)*(h.front*.282-.154*h.fold));
      headYaw+=nod*twist*(.503+.137*fresh+.664*h.head);
      headRoll+=nod*(bend+h.edge*(.055+.07*h.head));
      const sink=h.power*sstep(.014,.074,age)*(1-sstep(.075,.186,age));
      weightShift+=sink;loadSide+=sink*h.side;loadBack+=sink*h.front;
      loadLow+=sink*h.fold;loadTwist+=sink*h.fold*h.hand;
    }
    if (st.dead) { if (this.deadT < 0) this._startDeath(st.flinch>.64,st.landing); this.deadT=st.collapse??(this.deadT+dt); } else this.deadT = -1;
    const dT = this.deadT;
    const stun=dT>=0&&this.finalImpact?(sstep(0,.094,dT)*(1-sstep(.124,.41,dT)))*(.59+.41*f.heavy):0;
    const wDead = dT < 0 ? 0 : sstep(0, 0.3, dT);
    // Ease into low-ready while jogging, then draw the rifle across the
    // chest at speed. An acquired sightline takes priority over the carry.
    const wantSprint=!st.focus&&this.fireT>.6&&!st.crouch&&!st.down&&!st.reloading&&!inAir
      ? sstep(2.94,6.71,v)*sstep(-.32,.84,-mz):0;
    S.sprint+=(wantSprint-S.sprint)*kf(st.focus?14:6.5);
    const sky = S.sky, down = S.down*(1-(pose?.rise||0)), crouch = S.crouch, air = S.air * (1 - sky);
    if(S.drawBack)S.drawBack=st.firing?0:Math.max(0,S.drawBack-dt);
    const releasing=st.down&&!st.dead&&!pose&&sky<.01&&help<.01&&S.fall<.677;
    const sling=S.drawBack?sstep(0,.24,S.drawBack):st.down?sstep(.033,.662,S.fall):S.stand?1-sstep(.186,.787,S.stand):down;
    const hw=Math.max(sky,sling,help,pose?.sling||0)*(1-wDead);
    const hold=(1-sky)*(1-Math.max(weight,sling))*(1-wDead);
    const ready=!st.portrait && !st.reloading && !st.down && (st.focus||this.fireT<.63);
    S.sight+=(Number(ready)-S.sight)*kf(ready?16:7);
    S.tuck+=((st.tuck||0)-S.tuck)*kf(st.tuck?18:10);
    const sight=S.sight*hold*(1-S.sprint)*(1-S.reload);
    // Clear an opening with the head first. Cast the shoulder and barrel
    // along that sightline a beat later, leaving the leg solve untouched.
    const glanceTarget=ready?0:(st.glance||0)*.891;
    if(ready||!st.glance)S.check+=(0-S.check)*kf(ready?16:10);
    else S.check+=(S.glance-S.check)*kf(8.7);
    const change=(glanceTarget-S.glance)*kf(st.glance?15:13);
    const room=Math.max(0,dt*9.63-Math.abs(yawDelta));
    const rate=change*yawDelta>0?Math.max(dt*2.3,room):dt*8.87;
    S.glance+=clamp(change,-rate,rate);
    const check=pose||st.dead?0:hold*(1-S.reload)*(1-slide);
    const sweep=S.check*check*(1-.76*S.sprint)*(1-S.sight);
    const runW = sstep(1.8, 5.85, v);
    const wL = sstep(.083, 1.29, v) * (1 - sky) * (1 - wDead);
    S.crawl += ((st.down&&!st.aided&&S.fall>.57?sstep(.08,.76,v):0)-S.crawl)*kf(9);
    const crawl = S.crawl * down;

    // ---------------- gait parameters
    // Speed determines cadence. The limited contact span shortens stance as
    // speed rises, leaving time to fold the heel and drive the opposite knee.
    const sideStep=mx*mx;
    // Retreat with the weapon shouldered. Shorter, quicker steps under
    // the hips with a low recovery, rather than a reversed running kick.
    S.backing=lerp(S.backing||0,sstep(.18,.913,mz)*sight,kf(13.4));
    const retreat=S.backing*hold*wL*(1-air)*(1-slide)*(1-down);
    const stepLen=lerp(Math.max(.28,v/(2*(.767+.271*v/(1+.104*v))))*
      (1-.119*crouch)*(1-(.143+.059*sight)*sideStep)*(1-.203*retreat),pullStep,down);
    const freq=(.39*v+.61*speed)/(2*stepLen);
    this.phase=(this.phase+Math.min(2.38,freq)*dt*(1-slide)*(1-.77*air)*(1-sky))%1;
    const ph=this.phase;
    const pivot=sstep(.608,.894,Math.abs(Math.sin(S.ma-S.legYaw)));
    const lateral=sstep(.43,.89,sideStep)*sight;
    const maxSpan=lerp(lerp(.68,.787,runW)-.194*sideStep-.13*crouch-.13*pivot-.077*retreat,.461-.068*crouch,lateral);
    const duty=S.duty=Math.min(.635+.08*crouch,maxSpan/(2*stepLen));
    const D=2*stepLen*duty;
    const braking=sstep(.18,.78,-S.load);
    const lift=(lerp(.099,.289,runW)*(1-.52*crouch)*(1-.418*sideStep)+.011*lateral)*(1-.325*braking)*(1-.512*retreat)*(1-.337*lateral);
    const cycle=TAU*(ph-.5*duty);
    const stride=Math.cos(cycle)*wL*hold*(1-air)*(1-slide);
    const thrust=Math.cos(TAU*(ph-.028))*wL*hold*(1-air)*(1-slide);
    const limp=Math.sin(TAU*(ph+.035))*crawl,heave=Math.sin(t*3.42+.43*this.legend);
    const haul=Math.cos(TAU*(ph+.031))*crawl;
    const wait=(1-S.crawl)*(1-S.aided)*down*(1-push)*(1-impact);
    const shudder=wait*(.51*Math.sin(4.02*t)+.24*Math.sin(t*1.72)+.18*Math.sin(t*6.5));
    const quiet=(1-wL)*(1-sight)*hold*(st.portrait?0:1);
    const freeBody=st.pair||st.portrait?0:hold*(1-slide)*(1-air);
    // Inertial response to a real change of velocity. The pelvis brakes
    // first. Sternum, head and the hanging weight of the weapon settle later.
    const lateralSpeed=mx*speed;
    S.coast=lerp(S.coast||0,lateralSpeed,kf(6.9));
    const transfer=clamp((lateralSpeed-S.coast)*.517,-1,1);
    S.press=lerp(S.press||0,transfer,kf(16));
    S.carry=lerp(S.carry||0,S.press,kf(11));
    S.pulse=lerp(S.pulse||0,stride,kf(15));
    S.checkStep=lerp(S.checkStep||0,S.load,kf(8));
    const shift=S.press*freeBody,lag=S.carry*freeBody,shoulder=S.pulse*freeBody;
    const brake=S.checkStep*freeBody;
    // A loaded vest settles later than the hips. Follow the supporting
    // shoulder while aiming, without swinging the muzzle off its sightline.
    S.falloff=lerp(S.falloff||0,S.carry+.63*S.pulse,kf(8.6));
    S.settle=lerp(S.settle||0,S.checkStep,kf(7.2));
    const followVest=freeBody*S.falloff;
    const checkGun=freeBody*(S.checkStep-S.settle);
    const bladeTurn=.139*lag-.052*shift+.086*shoulder-.081*followVest;
    const compress=freeBody*(.074*shoulder-.091*lag-.083*brake+.057*S.settle);

    // leg yaw: hips turn toward movement for strafing; backpedal flips (with hysteresis)
    const a = S.ma;
    if (!this.back && Math.abs(a) > 1.85) this.back = true;
    else if (this.back && Math.abs(a) < 1.3) this.back = false;
    let ly = this.back ? wrap(a - PI) : a;
    ly = clamp(ly, -1.443, 1.443) * (.693-.417*sideStep*sight);
    S.legYaw += (ly * wL * (1-down) - S.legYaw) * kf(7);
    const idleBlade = -0.22 * (1 - wL) * (1 - sky) * (1 - down);
    const turn=swivel(this,yawDelta,dt,st.pivot&&wL<.3&&air<.1&&slide<.15&&hold>.89,crouch,ready);
    const hip=(turn.lag[0]+turn.lag[1])*.249;
    const trim=turn.trim=lerp(turn.trim||0,hip,kf(19.3));
    const hyaw = S.legYaw + idleBlade;
    const twist=-.155*thrust*(1-.36*crouch)*(1-.3*sideStep);
    let hipsYaw=hyaw+trim+twist-.155*S.turn*hold-.094*shift+.059*quiet*Math.sin(t*1.15);
    hipsYaw=lerp(hipsYaw,-.352*sideHit*(1-S.crawl)+.32*haul+.055*limp,down);
    hipsYaw=lerp(hipsYaw,.29,help);
    hipsYaw=lerp(hipsYaw,hyaw-.286,slide);

    // The pelvis moves toward the loaded foot before the shoulders follow.
    const c2=Math.cos(cycle*2-.19);
    let hy=st.portrait?.952:lerp(.906,.857,runW)-.01*S.sprint;
    hy=lerp(hy,lerp(.64,.674,wL),crouch);
    hy+=wL*lerp(.017*c2-.014,-.032*c2,runW)*(1-.52*crouch)
      +quiet*.006*Math.sin(t*1.7)-.057*Math.max(0,-S.load)-.116*S.land;
    hy-=retreat*(.047-.024*crouch)+freeBody*(.019*lateral+.028*Math.abs(shift)+.01*Math.abs(shoulder));
    hy=lerp(hy,.277+.013*Math.sin(t*17),slide)-.094*dip;
    hy=lerp(hy,.543+.014*Math.sin(t*6.38),help);
    hy=lerp(hy,.399+.01*heave-.028*shudder+.068*crawl+.054*S.aided,down);
    hy+=-.043*impact-.052*buckle+.056*push;
    hy=lerp(hy,1,sky);
    let hx=quiet*.031*Math.sin(t*.78)-stride*lerp(.034,.017,runW)*Math.cos(hyaw);
    let hz=stride*.026*Math.sin(hyaw)+.038*Math.sin(cycle*2)*runW*wL*hold-.032*S.load;
    hx+=turn.load*.046-.064*shift+.032*lag;hz+=turn.load*.019+.036*brake+retreat*(.021-.017*Math.sin(cycle*2));
    hz-=.139*driveUp;hy-=.042*driveUp;
    hy-=.248*turn.lift+.034*Math.abs(trim);
    hx=lerp(hx,-sideHit*(.074*(1-S.crawl)-.021*shudder)+.021*limp+.016*haul,down)+sideHit*(.072*buckle+.034*impact);
    hz=lerp(hz,.088+.014*heave+.049*wait+.028*shudder+crawl*(-.031+.007*Math.cos(2*TAU*ph)),down)+.073*buckle-.056*impact;
    // A lagging weight transfer follows the shoulder impulse, most visible
    // on low shots. Keep the support foot locked and springs independent.
    const brace=loadLow*hold;
    hy-=hold*weightShift*.011+brace*.097+drag*.026;
    hx+=hold*(loadSide*.032-loadTwist*.05)-dragSide*.014;
    hz+=hold*loadBack*.028;
    const fwdComp=-mz;
    let lean=.071+.094*sight*(1-wL)*(1-crouch)+wL*(.097+.104*runW)*fwdComp+.081*S.sprint+.255*crouch+
      .12*S.load+.071*air+.102*S.land;
    lean+=freeBody*(.036*(1-sight)+.032*wL*Math.sin(2*cycle+.79)+.037*Math.abs(shift))-.062*brake;
    lean+=retreat*(.184+.066*runW-.061*crouch)+brace*.078+.114*sideStep*wL*(1-slide)-.447*blast+tossW*(-.193*wind+.397*cast);
    hipsYaw+=tossW*(-.27*wind+.57*cast);
    lean=lerp(lean,-.172,slide)-(.432+.335*fold)*dip+.127*driveUp;
    lean=lerp(lean,.465+.042*Math.sin(t*6.38),help);
    lean=lerp(lean,1.068+.148*crawl+.026*heave+.043*shudder-.115*S.aided,down)+.142*impact-.28*buckle+.182*push;
    lean=lerp(lean,1.38+.05*Math.sin(t*1.9),sky);
    let roll=-mx*.121*runW*wL+.065*stride-.152*shift+.084*lag+.102*S.turn*wL+sky*.07*Math.sin(t*1.3+1);
    roll=lerp(roll,-.206*sideHit*(1-S.crawl)-.168*haul-.058*limp+.027*heave+.046*sideHit*shudder,down);
    roll-=.413*dip+sideHit*(.131*buckle+.073*impact);
    // The front foot takes the load before the pelvis and shoulders.
    const rise=root.position.y-(S.height??root.position.y);S.height=root.position.y;
    if(st.pivot&&st.floor&&freeBody>.61&&!st.down&&Math.abs(rise)<.667){
      if(!st.air&&rise>.116&&speed>1.1)this.stepRise=rise;
      const old=S.step||0;
      let lower=0,up=0;
      if(speed>1.1){
        const f=root.rotation.y+S.ma,reach=.351+speed*.073,r=root.position;
        const drop=r.y-st.floor(r.x-Math.sin(f)*reach,r.z-Math.cos(f)*reach,r.y,.076);
        if(drop>.082&&drop<.75)lower=Math.min(.193,.49*drop);
        if(drop<-.084&&drop>-.54)up=sstep(.081,.235,-drop);
      }
      S.ramp=lerp(S.ramp||0,Math.max(up,sstep(.108,.284,rise)),kf(up?18:7.4));
      S.step=clamp(lerp(old+(Math.abs(rise)>.026?rise:0),lower,kf(lower?15:8.91)),-.189,.351);
      const d=S.step*freeBody;
      hy-=d*(1-.43*crouch);lean+=d*.278+.057*S.ramp;hz+=d*.112;
    }else S.step=S.ramp=0;
    if(this.jolt){
      const {at,side,front,force}=this.jolt,age=t-at;
      if(age>.57)this.jolt=null;
      else{
        const bend=force*freeBody*sstep(.009,.108,age)*(1-sstep(.119,.559,age));
        const shrug=force*freeBody*sstep(0,.069,age)*(1-sstep(.084,.332,age));
        hy-=.195*bend*(1-.72*crouch)*(1-.612*sstep(.086,.294,S.step));hx+=.067*side*bend;hz+=.079*front*bend;
        lean+=.118*bend+(.087-.114*front)*shrug;roll-=side*(.122*shrug+.073*bend);
        hipsYaw+=side*.108*bend;
      }
    }
    if(crawl>.001&&!pose){
      const load=clamp(pullHeight(ph,hx,hz,lean,hipsYaw,roll),.454,.54);
      S.support=lerp(S.support??load,load,kf(30));
      hy=lerp(hy,S.support,crawl);
    }else S.support=null;
    if(pose){
      const blend=pose.blend;
      hy=lerp(hy,pose.height,blend);hx=lerp(hx,pose.x,blend);hz=lerp(hz,pose.z,blend);
      lean=lerp(lean,pose.lean,blend);roll=lerp(roll,pose.roll,blend);
      hipsYaw=lerp(hipsYaw,pose.twist,blend);
    }
    let hipsRX=-lean;
    if (dT >= 0) {
      const side=this.deadSide,dd=this.deadDir;
      const sit=sstep(.037,.422,dT),land=sstep(.281,.596,dT);
      const fall=clamp((dT-.057)/.551,0,1)**1.89;
      const shock=Math.max(0,dT-.594),settle=Math.sin(shock*32)*Math.exp(-shock*16);
      const catchLeg=Math.sin(Math.PI*sstep(.107,.603,dT));
      hy=lerp(this.deadH0,this.fromKnee?.369:.581,sit);
      hy=lerp(hy,.173,land)+.073*Math.max(0,settle);
      hx+=side*(.172*land+.112*catchLeg);
      hz=(this.fromKnee?.07:0)*(1-land)+dd*(.664*land+.076*catchLeg);
      hipsRX=lerp(this.fromKnee?-1:-.327*catchLeg,dd*1.532,fall)-dd*.152*settle;
      hipsYaw=this.deadYaw0+side*(.54*land+.233*catchLeg);
      roll=side*(.183*land+.317*catchLeg+.143*settle);
      if(stun>0){
        // Let the upper body rotate before the hips meet the floor. The
        // contact solver still owns the landing, including steps and slopes.
        hy-=stun*.061;
        hx+=side*stun*.106;
        hz+=dd*stun*.097;
        hipsRX+=dd*stun*(.32+.213*air);
        hipsYaw+=side*.348*stun;
        roll-=side*(.262+.139*air)*stun;
      }
      if(this.toppled){
        const land=sstep(0,.28,dT);
        hx=-.271-.074*land;hy=lerp(this.deadH0,.174,land)+.017*Math.sin(27*dT)*Math.exp(-9*dT);
        hz=.41+land*.092;hipsRX=1.134+.405*land;roll=.779-.39*land;
      }
    }
    this._hipsYaw = hipsYaw;
    b[HIPS].position.set(hx, hy, hz);
    qe(hipsRX, hipsYaw, roll, b[HIPS].quaternion);

    // ---------------- spine / chest / neck
    const aimOn = (1 - sky) * (1 - wDead);
    const blade = lerp(-0.3, -0.1, S.sprint) * (1 - down) * aimOn;
    const follow=(.133*thrust+.044*stride-.052*shoulder)*(.91+.51*runW)*(1-.68*sight)+bladeTurn;
    const counter = (blade-hipsYaw+follow+.134*S.turn*hold+.486*sweep)*aimOn*(1-down*.59)
      +.208*sideHit*buckle-.102*limp-.185*haul-.08*shudder-.164*help+tossW*(-.44*wind+.88*cast)-.087*blast;
    const cut=st.cut||st.weapon===5&&!st.dead&&!st.down&&guardBlade,travel=cut?cut.side*(2*sstep(.058,.281,cut.age)-1)*cut.load:0;
    const pitchUse = S.pitch * aimOn * (1 - weight*.94);
    const breath = Math.sin(t * 1.9) * .016 * (1 + runW) + .017*heave*down;
    const leanComp = (lean - 0.04) * 0.31 * hold * (1 - S.sprint) * (1 - crouch * 0.4);
    const deadSlump = dT >= 0 ? sstep(0, 0.5, dT) : 0;
    qe(fl*.079+pitchUse * 0.25 + breath * .4 - down*.259-.065*crawl - .14*slide+.247*dip + sky * 0.1 + deadSlump*(-.049-.101*down)*this.deadDir,
      counter*.45+torque*.31, tilt*.52 - roll * .51 * hold+.38*compress+.077*limp+.073*help, b[SPINE].quaternion);
    qe(.083*brake+.11*checkGun-.028*freeBody+.024*freeBody*c2*wL+pitchUse * 0.3 + breath + leanComp + rec * 0.03 + fl * .183 - foldHit*.099 - down*.197 - slide*.137 + .281*dip + sky * 0.15,
      counter*.55-.56*travel+torque*.69+(this._recYaw||0)*rec, tilt*.48-roll*.38*hold+.05*stride-.087*lag+.029*shoulder+.69*compress+.035*quiet*Math.cos(t*1.08)-sideHit*.09*impact, b[CHEST].quaternion);
    qe((headDrop-fl*.24)*.42+down*(.411+.072*crawl-.137*impact)+sky*.2,-.11*limp+.095*haul,.068*limp+.129*sideHit*wait+.65*(headRoll-tilt), b[NECK].quaternion);
    if(pose){
      b[SPINE].quaternion.slerp(qe(-.08,pose.shoulder*.37,-roll*.26,_q1),pose.blend);
      b[CHEST].quaternion.slerp(qe(pose.chest,pose.shoulder*.63,-roll*.41,_q1),pose.blend);
      b[NECK].quaternion.slerp(qe(.06,0,0,_q1),pose.blend);
    }
    const shrug = .055*shoulder-.052*lag+collar+Math.sin(t * 1.6) * .012+.058*thrust-.054*stride;
    const scap=.145*bladeTurn-.078*followVest+.087*shoulder+.109*checkGun;
    const pull=.078*limp-.045*haul;
    qe(0,leftPull-rec*.02-.345*sight+.114*lag+.09*shoulder+pull-.23*down-.18*help,-shrug+scap+pull-armKick-.201*sight+down*.176,b[CLAV_L].quaternion);
    qe(0,rightPull-.06*hold-rec*.04+.19*sight-.117*lag-.083*shoulder-pull+.23*down+.18*help,shrug+scap-pull-armKick+.324*sight-down*.176,b[CLAV_R].quaternion);

    root.updateMatrixWorld(true);
    if(st.landing)settlePose(this,st.landing);
    worldQuat(root, _qRoot);

    // ---------------- head (aim-stabilised, blended with FK)
    {
      const wAim = aimOn * (1 - down);
      qe(down*(.562+.119*heave+.211*S.crawl+.246*S.aided-.143*impact-.093*shudder) + sky * 0.95 + (dT >= 0 ? 0.15 : 0), dT >= 0 ? this.deadSide * 0.8 * wDead : down*(.28*Math.sin(t*1.45)+.181*sideHit-.141*limp+.102*haul),
        dT >= 0 ? this.deadSide * 0.2 * wDead : 0, _q2);
      if (wAim > 0.001) {
        _q3.copy(_qRoot).multiply(qe(S.pitch*.85+headDrop-.081*runW*hold-.057*freeBody*(1-sight)-.054*S.load+.076*brake+.021*c2*wL-.17*help,
          S.glance*check+headYaw+recoil*.29+quiet*(.133*Math.sin(t*.95)+.083*Math.sin(t*1.58))+.15*S.turn*(1-sight)+.024*thrust,
          headRoll+recoil*.068+.044*stride+.093*S.turn-.07*help, _q4));
        worldQuat(b[NECK], _q4).invert().multiply(_q3);
        _q2.slerp(_q4, wAim);
      }
      if(st.portrait) {
        const glance=.112*Math.sin(t*.705+.9*this.legend)+.14*(st.lookX||0);
        _q2.multiply(qe(.025*Math.sin(t*1.81),glance,.036*Math.sin(t*.88+this.legend),_q4));
      }
      if(pose){
        _q3.copy(_qRoot).multiply(qe(pose.nod,pose.look,pose.bank,_q1));
        worldQuat(b[NECK],_q4).invert().multiply(_q3);
        _q2.slerp(_q4,pose.blend);
      }
      b[HEAD].position.copy(this.restPos[HEAD]);
      if(sight>.001){
        b[HEAD].position.add(_v5.set(.026,-.045,-.04).multiplyScalar(sight));
        _q2.multiply(qe(-.049*sight,.056*sight,-.17*sight,_q4));
      }
      b[HEAD].quaternion.copy(_q2);
      b[HEAD].updateMatrixWorld(true);
      if(this.legend===2 && !lod){
        const passed=t-this.blink,after=t-(this.wince??-1);
        const flinch=after<.316?this.winceDepth*sstep(.017,.054,after)*
          (1-.789*sstep(.076,.172,after)-.211*sstep(.119,.316,after)):0;
        const blink=st.dead?1:Math.max(flinch,sstep(0,.064,passed)*(1-sstep(.084,.193,passed)));
        if(passed>.202)this.blink=t+2.67+Math.random()*3.1;
        b[25].scale.y=1-.991*blink;
        const gaze=st.portrait?.0011*Math.sin(t*.67)-.0031*(st.lookX||0):-.00054*Math.sin(t*1.51);
        b[26].position.set(gaze-.004*headYaw,.00055*Math.sin(t*.88)+.002*headDrop,.001*flinch);
      }
    }

    // ---------------- gun pose
    const chestM = b[CHEST].matrixWorld;
    const gunPos = _v1, gunQ = _q3;
    {
      _v2.setFromMatrixPosition(chestM);
      const swing=(wL*Math.sin(TAU*(ph+.12))-.294*shoulder)*(1-slide)*(1-air)*(1-sight);
      const bob=wL*(.013+.023*runW)*Math.sin(2*cycle+.61)*(1-slide)-.023*S.land;
      const swayY=(.087*lag+.027*shoulder)*(1-sight)+.494*sweep+.086*swing+.021*quiet*Math.sin(t*.88)+.076*S.turn*(1-sight);
      const swayP = (1-sight)*(-.169*brake+.039*shoulder-.027*quiet)+0.012 * Math.sin(t * 1.1) * (1 - wL) + bob * 0.6;
      _v3.set(.127-.039*swing,.119+bob+.021*air-.018*crouch-.055*runW,-.27+.05*rec+.024*thrust);
      // sprint carry & reload offsets
      _v3.lerp(_v4.set(.096-.092*swing,-.044+.051*thrust+bob,-.25+.08*swing), S.sprint);
      _v3.add(_v4.set(-0.03, -0.04, 0.05).multiplyScalar(S.reload));
      _v3.y+=.044*Math.abs(sweep)-.035*quiet+.027*brake-.026*checkGun;
      _v3.x+=.034*lag-.028*shoulder+.021*followVest;
      _v3.z+=.096*Math.abs(sweep);
      _q2.copy(_qRoot).multiply(qe(S.pitch * 0.65, .518*sweep, 0, _q4));
      gunPos.copy(_v3).applyQuaternion(_q2).add(_v2);
      gunQ.copy(_qRoot).multiply(qe(S.pitch + rec * 0.07 + swayP + barrel*.61 + fl*.244-force*.149-.128*foldHit,swayY+(this._recYaw||0)*rec+torque*.677+wrist*.543+dragSide*.083,tilt+.61*wristRoll+.061*followVest-.192*force+dragSide*.221,_q4));
      if (sight>.001) {
        // Match the iron sight plane to the leading eye. Shorten the reach if
        // a backwards step would take the fore-end beyond the wrist.
        _v3.set(.128,.074,-.092).applyMatrix4(b[HEAD].matrixWorld);
        _v3.add(_v4.set(0,-.112,-.246+rec*.064).applyQuaternion(gunQ));
        _v4.copy(this.variant.gear.sockets[1].position).applyQuaternion(gunQ).add(_v3);
        _v6.setFromMatrixPosition(b[UARM_L].matrixWorld);
        _v4.sub(_v6);
        const length=_v4.length();
        if(length>.549)_v3.addScaledVector(_v4,.549/length-1);
        gunPos.lerp(_v3,sight);
      }
      if(elapsed<.25){
        gunPos.add(_v4.set(-.067*wrist,.042*wristRoll,.063*barrel).applyQuaternion(_qRoot));
      }
      if(dip>.002)gunQ.multiply(qe(.145*dip,.17*dip,-.31*dip,_q4));
      if(S.tuck>.001&&sight>.001){
        gunPos.addScaledVector(_v4.set(-.03,-.126,.204).applyQuaternion(gunQ),S.tuck*sight);
        gunQ.multiply(qe(0,0,-.24*S.tuck*sight,_q4));
      }
      if(drag>0){
        gunQ.multiply(qe(-drag*.139,0,-dragSide*.075,_q4));
        gunPos.addScaledVector(_v4.set(-.029*dragSide/drag,-.084,.052).applyQuaternion(_qRoot),drag);
      }
      if(!st.portrait)gunQ.multiply(qe(-.235*(1-sight),(.322+.076*quiet)*(1-sight),-.024+.087*(1-sight),_q4));
      if (S.sprint > 0.001) { _q2.copy(_qRoot).multiply(qe(-.428+.15*thrust+.059*c2,.803+.18*swing,.39-.182*thrust, _q4)); gunQ.slerp(_q2, S.sprint); }
      if (S.reload > 0.001) gunQ.multiply(qe(-0.2 * S.reload, 0, 0.55 * S.reload, _q4));
      if (st.portrait) {
        const i=this.legend,entry=st.entry||0,carry=st.carry||0;
        const motion=Math.max(0,Math.sin(t*.74+1.32*i))**5;
        gunPos.set(.128+(i===2?.019:0),[-.03,-.061,-.059][i]+.012*Math.sin(t*1.6)-.093*entry+.017*motion-.034*carry,
          -.269-.04*entry+.026*carry).applyQuaternion(_qRoot).add(_v2);
        gunQ.copy(_qRoot).multiply(qe([-.404,-.116,-.271][i]+swayP-.32*entry+.053*motion-.618*carry,
          [1.2,1.37,1.22][i]+swayY+.09*motion-.164*carry,[.062,.273,-.143][i]+.09*entry,_q4));
      }
      if(st.winch){
        gunQ.multiply(qe(-.652*st.winch,-.132*st.winch,-.24*st.winch,_q4));
        gunPos.addScaledVector(_v4.set(.089,-.126,.062).applyQuaternion(_qRoot),st.winch);
      }
      if(tossW>.001){
        gunPos.addScaledVector(_v4.set(-.174,-.141,.029).applyQuaternion(_qRoot),tossW);
        gunQ.multiply(qe(-.812*tossW,.292*tossW,.21*tossW,_q4));
      }
      // holster on the back (skydive / downed)
      if(releasing){
        // Preserve the original grip in chest space. The chest pitches while
        // the rifle swings past the upper arm. A fixed intermediate rotation
        // keeps interpolation on the same side of the shoulder throughout.
        const start=this.releaseGrip??={p:new V3(),q:new Q()};
        if(!start.active||S.fall<=dt+.0001){
          start.p.copy(b[GUN].position);start.q.copy(b[GUN].quaternion);
          start.active=true;
        }
        const swing=Math.sin(PI*sling),over=Math.sin(PI*sstep(.254,.663,S.fall));
        gunPos.copy(start.p).lerp(_v4.set(.029,.099,this.variant.rig.holsterZ-.018),sling)
          .addScaledVector(_v5.set(.408,-.114,-.036),swing);
        gunPos.z+=.199*over*over;
        gunPos.applyMatrix4(chestM);
        gunQ.copy(start.q).slerp(TURN_Q,sstep(.032,.391,S.fall))
          .slerp(HOLSTER_Q,sstep(.202,.652,S.fall)).premultiply(worldQuat(b[CHEST],_q2));
      }else if(hw>.001) {
        // Swing the muzzle down, keep the rifle outside the right shoulder
        // as it clears the helmet, then engage the pack mount.
        _v4.set(.029,.099,this.variant.rig.holsterZ-.018).applyMatrix4(chestM);
        worldQuat(b[CHEST],_q2).multiply(HOLSTER_Q);
        const arc=Math.sin(hw*PI);
        gunPos.lerp(_v4,hw);
        gunPos.addScaledVector(_v5.set(.224,-.088,-.019).applyQuaternion(_qRoot),arc);
        gunQ.slerp(_q2,hw);
        _q4.copy(_qRoot).multiply(qe(-1.129,-.286,.612,_q1));
        gunQ.slerp(_q4,arc*.878);
      }
      if (dT >= 0) {
        _m2.multiplyMatrices(root.matrixWorld,this._gunDropA).decompose(_v5,_q2,_v6);
        _m2.multiplyMatrices(root.matrixWorld,this._gunDropB).decompose(_v4,_q4,_v6);
        if(st.landing)settleGun(_v4,_q4,root.position,st.landing);
        // Free flight has constant lateral speed. The receiver skips
        // twice on the ground while the remaining slide loses momentum.
        const h=Math.max(0,_v5.y-_v4.y),u=this.toppled?.781:this.finalImpact?1.13:.591;
        const air=(u+Math.sqrt(u*u+39.2*h))/19.6;
        const slide=clamp(.181+.097*air,.18,.265);
        this.weaponT=st.air?Math.min(.097,this.weaponT+dt):this.weaponT+dt;
        const t=Math.max(0,this.weaponT-.014),a=Math.min(air,t),v=Math.max(0,t-air),z=Math.min(slide,v);
        const k=(a+z*(1-.5*z/slide))/(air+.5*slide);
        gunPos.copy(_v5).lerp(_v4,k);
        const skip=v<.117?v*(.117-v):v<.185?(v-.117)*(.185-v):0;
        gunPos.y=lerp(_v5.y,_v4.y,a/air)+9.8*(a*(air-a)+skip);
        gunQ.copy(_q2).slerp(_q4,.911*a/air+.089*k);
        gunQ.multiply(qe(29*skip-stun*.261,.427*this.deadSide*stun,.175*stun-34*skip,_q1));
        if(st.landing){
          if(t>=air)st.landing.weapon=true;
          if(t>=air*.57)restRifle(gunPos,gunQ,root.position.y);
        }
      }
      if(cut){
        const w=cut.load,raise=Math.sin(Math.PI*sstep(.01,.361,cut.age));
        const slope=[-.23,.34,-.531,-.013][cut.style];
        gunPos.set(.182*(1-w)+travel*.30,.084*raise-.143*travel*slope*cut.side-.039,-.389-.233*raise)
          .applyQuaternion(_qRoot).add(_v2.setFromMatrixPosition(chestM));
        gunQ.copy(_qRoot).multiply(qe(-.59-raise*.868+travel*slope*cut.side,
          -travel*1.29,travel*.136,_q4));
      }
      // Break cheek weld before the stock drops. Keep the hands on
      // their actual sockets while changing from rifle to blade.
      if(st.handle){
        const h=st.handle;
        gunPos.addScaledVector(_v4.set(.092,-.273,.067).applyQuaternion(_qRoot),h);
        gunQ.multiply(qe((cut?-.713:-.739)*h,.312*h,.38*h,_q4));
      }
      if(!releasing&&this.releaseGrip)this.releaseGrip.active=false;
      const gb = b[GUN];
      _m2.copy(chestM).invert();
      gb.position.copy(gunPos).applyMatrix4(_m2);
      worldQuat(b[CHEST], _q2).invert();
      gb.quaternion.copy(_q2).multiply(gunQ);
      gb.updateMatrixWorld(true);
      const slingMesh=this.strap;
      slingMesh.visible=!lod&&hw>.055&&dT<0&&!pose&&!sky;
      if(slingMesh.visible){
        const a=_v4.set(.197,.204,-.054);
        const b=_v5.set(.021,.054,-.076).applyMatrix4(gb.matrix);
        slingMesh.position.lerpVectors(a,b,.5);
        const v=b.sub(a);
        slingMesh.scale.y=v.length();
        slingMesh.quaternion.setFromUnitVectors(upAxis,v.normalize());
      }
    }

    // ---------------- arms
    {
      const gunM = b[GUN].matrixWorld;
      const mag=this.gear.mag;
      mag.position.set(0,0,0);mag.rotation.set(0,0,0);
      this.gear.bolt.position.z=.038*rec;
      const ikR = this._qIK, fk = this._qFK;
      for (let side = -1; side <= 1; side += 2) {
        const L = side < 0;
        const trail=L?skim*(1-.118*driveUp):0;
        const ua = b[L ? UARM_L : UARM_R], la = b[L ? LARM_L : LARM_R], hd = b[L ? HAND_L : HAND_R];
        // FK pose (directions in chest frame)
        const detach=releasing&&S.fall<.551;
        const handHold=detach?1:(1-sky)*(1-wDead)*(1-sstep(L?.061:.457,L?.409:.803,Math.max(sling,help,pose?.sling||0)));
        const wFK = 1 - handHold;
        if (wFK > 0.001) {
          _v2.set(0, 0, 0); _v3.set(0, 0, 0);
          if (sky > 0.001) {
            const wob = 0.08 * Math.sin(t * 2.1 + side);
            _v2.addScaledVector(_v4.set(side * 0.92, 0.3 + wob, 0.05), sky);
            _v3.addScaledVector(_v4.set(side * 0.2, 0.9, -0.3), sky);
          }
          if (weight>0.001||sling>.001) {
            const cr=S.crawl,cyc=Math.sin(TAU*ph+(L?0:PI));
            if (L) { _v2.addScaledVector(_v4.set(0.15, -0.8, -0.55 - cr * 0.3 * cyc), down); _v3.addScaledVector(_v4.set(0.8, 0.2 - cr * 0.6, -0.55), down); }
            else { _v2.addScaledVector(_v4.set(0.15, -0.85, -0.5 - cr * 0.4 * cyc), down); _v3.addScaledVector(_v4.set(0.05, -0.95, -0.3 - cr * 0.3), down); }
          }
          if (wDead > 0.001) {
            const farArm=side===this.deadSide;
            const flail=Math.sin(PI*sstep(.143,.72,dT));
            const z=this.deadDir*(.078-.164*flail);
            _v2.addScaledVector(_v4.set(side*(.72+.41*flail-.109*this.splay),farArm?-.527-.082*this.splay:-.75,z),wDead*1.84);
            _v3.addScaledVector(_v4.set(side*(farArm?.886:.238+.153*this.splay),farArm?.412-.197*this.splay:-.846,z-.073),wDead*1.96);
          }
          if (_v2.lengthSq() < 1e-6) _v2.set(0, -1, 0);
          if (_v3.lengthSq() < 1e-6) _v3.set(0, -1, 0);
          aimLocal(_v2, fk[0]);
          _v3.normalize().applyQuaternion(_q4.copy(fk[0]).invert());
          aimLocal(_v3, fk[1]);
        }
        if (handHold > 0.001) {
          // grip targets
          const socket=(cut?this.gear.grips:this.gear.grip)[L?1:0];
          const hq=_q2.copy(gunQ).multiply(socket.quaternion);
          _v5.copy(socket.position).applyMatrix4(gunM);
          if (L && S.reload>.01 && st.reloading && !cut) {
            const u=Math.min(this.reloadT/1.7,1);
            const approach=sstep(0,.178,u)*(1-sstep(.696,.912,u));
            const drop=sstep(.187,.293,u)*(1-sstep(.559,.649,u));
            const reach=sstep(.269,.419,u)*(1-sstep(.467,.571,u));
            const cant=.18*drop+.16*reach;
            mag.rotation.set(-.157*drop,.13*drop,cant,'YXZ');
            mag.position.set(-.013*drop,-.143*drop,-.028*drop);
            if(reach>0){
              _v6.set(-.14,1.09,-.175).applyMatrix4(root.matrixWorld).applyMatrix4(_m2.copy(gunM).invert());
              mag.position.lerp(_v6,reach);
            }
            _v6.copy(MAGWELL).applyQuaternion(mag.quaternion).add(mag.position).applyMatrix4(gunM);
            _v5.lerp(_v6,approach);
            hq.slerp(_q4.copy(gunQ).multiply(mag.quaternion).multiply(socket.quaternion),approach);
          }
          // Release the fore-end, sweep the palm out past the left
          // knee and brush the ground with the elbow still flexed.
          if(trail>.001){
            _v6.setFromMatrixPosition(ua.matrixWorld);
            _v6.add(_v4.set(-.216,0,.169).applyQuaternion(_qRoot));
            let y=root.position.y;
            if(st.floor)y+=clamp(st.floor(_v6.x,_v6.z,y,.066)-y,-.085,.131);
            _v6.y=y+.036;
            _v5.lerp(_v6,trail);
            _v5.addScaledVector(_v4.set(-.191,.042,.012).applyQuaternion(_qRoot),Math.sin(trail*PI));
            hq.slerp(_q4.copy(_qRoot).multiply(qe(-.014,.162,.048,_q1)),trail);
          }
          if (lod >= 2 && this._ikCached && !this._pendingFire && S.reload < 0.01) {
            // far LOD: reuse cached arm IK solution
          } else {
            _v6.set(side * (L ? .35 : .45)-.215*wrist-.546*trail, -.85+(L?.11:-.16)*wristRoll+.792*trail, (L?.1:.25)+.067*barrel+.42*trail).applyQuaternion(_qRoot);
            ik2(ua, la, _v5, _v6, UARM_LEN, LARM_LEN, 1, ikR[L ? 0 : 2], ikR[L ? 1 : 3]);
          }
          ua.quaternion.copy(ikR[L ? 0 : 2]);
          la.quaternion.copy(ikR[L ? 1 : 3]);
          if (wFK > 0.001) { ua.quaternion.slerp(fk[0], wFK); la.quaternion.slerp(fk[1], wFK); }
          ua.updateMatrixWorld(true);
          setWorldQuat(hd, hq);
          if (wFK > 0.001) hd.quaternion.slerp(HAND_REST[L?0:1], wFK);
        } else {
          ua.quaternion.copy(fk[0]); la.quaternion.copy(fk[1]); hd.quaternion.copy(HAND_REST[L?0:1]);
        }
        if(!L&&tossW>.001){
          _v2.set(.194+.141*wind-.191*cast,
            1.063+.76*wind-.112*cast-.524*followThrough,
            -.137+.368*wind-.988*cast+.161*followThrough).applyMatrix4(root.matrixWorld);
          _v3.set(.833,.12,.336).applyQuaternion(_qRoot);
          ik2(ua,la,_v2,_v3,UARM_LEN,LARM_LEN,1,_q1,_q2);
          ua.quaternion.slerp(_q1,tossW);la.quaternion.slerp(_q2,tossW);
          ua.updateMatrixWorld(true);
          worldQuat(la,_q2).invert().multiply(_qRoot).multiply(qe(.44*wind-.815*cast,-.328,.995,_q1));
          hd.quaternion.slerp(_q2,tossW);
        }
        // Open, independently planted palms. Opposite hand and knee reach
        // together. Only the unloaded hand is allowed to lift or swing.
        let support=Math.max(help,sstep(.056+(side===sideHit?.11:0),.716,down))*(1-wDead)*(1-sky);
        if(releasing)support=sstep(L?.046:.154,L?.429:.531,S.fall);
        else if(!L&&st.down)support*=sstep(.438,.829,sling);
        if(!lod){
          const open=trail>.241||support>.084||(!L&&toss>.507&&toss<.8);
          this.gear.unfold(L?1:0,detach?sstep(.09,.764,support):1);
          this.gear.pieces[L?4:3].visible=!open;
          this.gear.pieces[L?6:5].visible=open;
        }
        if(support>.001){
          const p=(ph+(L?0:.5))%1;
          // Bring the next palm down a fraction before the supporting one releases.
          const lift=sstep(.532,1,p);
          const raised=Math.sin(PI*lift)*sstep(.596,.962,crawl);
          const reach=(p-.266-swing(p,.532))*crawl;
          const leading=side===sideHit;
          const sore=leading?(1-sstep(.025,.663,S.crawl))*(1-push)*(1-impact)*sstep(.021,.483,S.fall||.5):0;
          _v2.set(side*(.233+.065*raised*raised-.183*sore+.014*shudder),
            .0284+.128*raised+.268*sore-.02*sore*shudder,
            -.468+pullStep*2*reach+.014*side-.041*impact+.277*sore+.047*wait);
          if(help>.001){
            const pulse=Math.sin(t*6.38+(L?1.07:0));
            _v2.lerp(_v4.set(side*.138,.497+.064*pulse,-.628+(L?-.045:.039)+.052*pulse),help);
          }
          _v2.applyMatrix4(root.matrixWorld);
          // The free palm reaches, the planted one pulls against the floor.
          // Release the constraint before wrist IK runs out of reach.
          const palm=this.feet[L?0:1];
          let plant=false;
          if(st.floor&&st.down&&!pose&&sore<.5){
            const touch=down>(S.fall<.75?.817:.9)&&raised<.035&&sore<.034;
            if(touch&&!palm.set){plant=S.fall<.765;palm.x0=_v2.x;palm.z0=_v2.z;}
            palm.set=touch;
            if(touch){
              const x=palm.x0-_v2.x,z=palm.z0-_v2.z;
              const allowance=.117+(palm.braced?.14*(1-sstep(.09,.71,S.crawl)):0);
              const k=allowance/Math.max(allowance,Math.hypot(x,z));
              palm.shiftX=k*x;palm.shiftZ=k*z;
            }else {
              palm.braced=false;
              palm.shiftX=(palm.shiftX||0)*(1-kf(22));
              palm.shiftZ=(palm.shiftZ||0)*(1-kf(22));
            }
            _v2.x+=palm.shiftX;_v2.z+=palm.shiftZ;
            const h=st.floor(_v2.x,_v2.z,root.position.y,.064)-root.position.y;
            _v2.y+=clamp(h,-.12,.22)*down;
          }else {palm.set=palm.braced=false;palm.shiftX=palm.shiftZ=0;}
          if(help<.01&&down>.598&&sore<.201){
            // At full extension, pull the wrist in before lifting it.
            _v4.setFromMatrixPosition(ua.matrixWorld);
            const dx=_v2.x-_v4.x,dz=_v2.z-_v4.z;
            const reach=Math.sqrt(Math.max(.003,.561**2-(_v2.y-_v4.y)**2));
            const len=Math.hypot(dx,dz);
            if(len>reach){
              const draw=(1-reach/len)*sstep(.598,.945,down)*(1-sstep(.04,.201,sore));
              _v2.x-=dx*draw;_v2.z-=dz*draw;
            }
          }
          // Latch the reachable point. The nominal stride target can be
          // beyond arm span until the torso has folded over the knees.
          if(plant){palm.braced=true;palm.planted=false;}
          _v3.set(side*(.459+.53*sore+.146*raised),-.195,1).applyQuaternion(_qRoot);
          // Move the wrist continuously from the real grip towards the
          // ground, then solve the elbow. Blending two solved elbow poses
          // instead can send the hand backwards through the shoulder.
          if(detach&&support<1){
            _v2.lerp(_v4.copy(this.gear.grip[L?1:0].position).applyMatrix4(gunM),1-support);
            _v2.addScaledVector(_v4.set(.073*side,.116,-.167).applyQuaternion(_qRoot),Math.sin(PI*support));
            _v3.lerp(_v4.set(side*(L?.35:.45),-.85,L?.1:.25).applyQuaternion(_qRoot),1-support);
          }
          ik2(ua,la,_v2,_v3,UARM_LEN,LARM_LEN,1,_q1,_q2);
          ua.quaternion.slerp(_q1,detach?1:support);la.quaternion.slerp(_q2,detach?1:support);
          ua.updateMatrixWorld(true);
          _q4.copy(_qRoot).multiply(qe(-.009-.191*raised*raised+.47*sore-.24*help,
            side*(-.202+.21*raised+1.57*sore+.42*help),side*(1.08*sore-.14*help),_q1));
          worldQuat(la,_q2).invert().multiply(_q4);
          const free=sstep(.07,.204,_v2.y-root.position.y);
          // Let the wrist follow the forearm on the way off the ground.
          _q2.slerp(HAND_REST[L?0:1],free*(1-help)*(1-sore)*.13);
          hd.quaternion.slerp(_q2,support);
          if(palm.braced&&palm.set&&!palm.planted){
            _v4.setFromMatrixPosition(hd.matrixWorld);
            palm.x0=_v4.x;palm.z0=_v4.z;
            palm.planted=_v4.y-_v2.y<.036;
          }
        }
      }
      this._ikCached = true;
      b[CLAV_L].updateMatrixWorld(true);
      b[CLAV_R].updateMatrixWorld(true);
    }

    // ---------------- legs
    {
      // Extend toward the actual surface before impact. Hip compression
      // must not pull a free-swinging boot below a rebounding roof.
      let floating=air;
      if(air>.001&&st.pivot&&st.floor&&!st.down&&!st.dead&&sky<.01){
        const at=root.position;
        if(!inAir)floating=0;
        else if(st.vy<-.5)floating*=sstep(.052,.393,at.y-st.floor(at.x,at.z,at.y,.094));
      }
      const legFK = Math.max(clamp(floating + sky, 0, 1), dT >= 0 ? sstep(.244,.608,dT) : 0);
      const cy = Math.cos(hyaw), sy = Math.sin(hyaw);
      const lat = lerp(.125, .162, crouch);
      const cross=-Math.sin(S.ma-hyaw),skate=Math.abs(cross);
      const stance=lerp(lat+.021*retreat+.046*sideStep+.014*skate+.048*pivot,.227+.025*crouch,lateral);
      const rootM = root.matrixWorld;
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1, L = side < 0;
        const th = b[L ? THIGH_L : THIGH_R], sh = b[L ? SHIN_L : SHIN_R], ft = b[L ? FOOT_L : FOOT_R];
        // idle stance (left foot forward, slight blade)
        const spread=turn.spread[i];
        const ix=side*lerp(.125,.162,spread), iz=side*(.06+(L?.11:.07)*spread);
        let tx = ix * cy + iz * sy, tz = -ix * sy + iz * cy, ty = 0, pitch = 0;
        // gait
        let rollOff=0;
        const p=(ph+i*.5)%1;
        if (wL > 0.001) {
          const fwd=Math.cos(S.ma-hyaw);
          const heel=lerp(lerp(.141,.056,runW),.194,retreat)*fwd;
          const toe=-(lerp(lerp(.385,.717,runW),.193,retreat)+.143*S.ramp)*fwd*(1-.38*braking);
          let gx,gy,gp,free=0;
          if(p<duty) {
            const s=p/duty;
            gx=D*(.5-s);
            gp=heel*(1-sstep(0,.23,s))+toe*sstep(.701-.152*S.ramp,1,s);
            gy=0;
          } else {
            const s=(p-duty)/(1-duty),e=s*s*(3-2*s);
            const flow=2*stepLen*(1-duty)*s*(1-s)*(1-2*s)/
              (1+(1.9*runW+1.5*sideStep)*s*(1-s)*4);
            gx=D*(e-.5)-flow*(1-.881*lateral)*(1-.493*retreat);
            const rise=Math.sin(PI*Math.pow(s,lerp(.94,.694,runW*(1-retreat)*(1-.71*lateral))));
            gy=(lift+.033*S.ramp)*rise**(1.22-.456*lateral);
            // The lateral recovery passes close to the ground between
            // contacts. The rear knee does not lift into a running skip.
            gy*=1-.61*lateral*(1-sstep(.025,.359,Math.min(s,1-s)));
            free=sstep(.114,.62,rise);
            gp=lerp(toe,heel,sstep(.102,.807,s))-(.17+.41*runW)*fwd*Math.sin(PI*s*2)*rise*(1-.831*retreat)*(1-.48*lateral);
          }
          // Keep the same point on the sole fixed as the heel lifts.
          const zPivot=gp<0?-.177:.068,sn=Math.sin(gp),cs=Math.cos(gp);
          const dz=zPivot*(1-cs)+ANKLE*sn;rollOff=dz*wL;
          gy+=zPivot*sn-ANKLE*(1-cs);
          // Only steer a foot during its swing. Avoid clipping the supporting shin
          // on fast strafes and preserve the exact contact point in stance.
          const gap=.131-(stance+side*gx*cross);
          // Keep a boot-width lane between the passing feet. Establish
          // that space before landing, so a loaded sole need not move.
          const pass=lateral*sstep(-.058,.136,gap)*(1-.728*crouch);
          const amount=stance+.046*pass+free*.5*(gap+Math.sqrt(gap*gap+.00051))*(1-.605*lateral);
          const lx=side*amount*cy,lz=-side*amount*sy;
          const scissor=sight*sideStep*.074*side;
          const gX=lx+mx*gx+sy*(dz+scissor),gZ=lz+mz*gx+cy*(dz+scissor);
          tx=lerp(tx,gX,wL);tz=lerp(tz,gZ,wL);ty=lerp(ty,gy,wL);pitch=lerp(pitch,gp,wL);
        }
        const swivelYaw=turn.lag[i];
        if(swivelYaw||turn.foot===i){
          const angle=hyaw+swivelYaw,cc=Math.cos(angle),ss=Math.sin(angle);
          tx=ix*cc+iz*ss;tz=-ix*ss+iz*cc;
          if(turn.foot===i){
            ty=turn.lift;pitch=-.22*Math.sin(TAU*turn.p);
            tx+=side*turn.lift*.492*sstep(.016,.102,turn.lift);
          }
        }
        let poleOut = lerp(.12+.134*sideStep*wL, .363, crouch)+lateral*wL*(.059-.128*crouch), poleY = 0, kneeLock=0;
        if(side===-f.hand)poleOut+=brace*.62;
        if(slide>.001){
          const sx=L?-.191-.065*dip:.255,sz=L?-.746+.154*driveUp:-.146+.078*driveUp;
          tx=lerp(tx,sx*cy+sz*sy,slide);
          tz=lerp(tz,-sx*sy+sz*cy,slide);
          pitch=lerp(pitch,L?.98:.074,slide);
          ty=lerp(ty,L?.022:.009,slide);
          poleOut=lerp(poleOut,L?.382:.93,slide);
        }
        if(weight>.001){
          // Pick up the near knee before swinging the boot around. On the way
          // up the outside boot steps under the chest first.
          const trail=side===sideHit;
          const p=(ph+(L?.5:0)+.031)%1;
          const rise=Math.sin(PI*sstep(.463,.986,p))*crawl;
          const pad=sstep(trail?.427:.043,trail?.99:.667,down);
          const kneel=Math.max(pad*(1-(trail?.92:0)*push),L?help:0);
          const plant=Math.max(trail?push:0,L?0:help);
          if(plant>.001){
            tx=lerp(tx,side*.236,plant);
            tz=lerp(tz,-.343,plant);
            poleOut=lerp(poleOut,.496,plant);
            ty=lerp(ty,.034*Math.sin(PI*plant),plant);
            pitch*=1-plant;
          }
          if(kneel>.001){
            // The pad is the contact constraint. Solve from hip to pad and
            // from pad to toe instead of driving the knee through the floor.
            const M=th.matrixWorld.elements;
            _v5.set(M[12],M[13],M[14]).applyMatrix4(_m2.copy(rootM).invert());
            const step=2*(p-.25-swing(p,.5));
            const ky=.094+.063*rise;
            let dy=clamp(ky-_v5.y,-.421,.34);
            let dx=side*(.057+.052*rise+(trail?.092:.004)*(1-S.crawl));
            dx=lerp(dx,side*(.161+.084*rise)-_v5.x,crawl);
            let dz=-Math.sqrt(Math.max(.0004,THIGH_LEN**2-dy*dy-dx*dx));
            // Keep the shin trailing while the thigh crosses over the pad.
            // The unloaded knee moves out and forward to clear the road.
            const strideZ=plantZ+pullStep*step-_v5.z-.181*rise;
            const free=clamp(strideZ,-.329,.154);
            // A thigh cannot extend below the pad. During weight transfer
            // shift the knee forward around the hip, then roll off the pad.
            dz=lerp(dz,lerp(Math.min(free,dz),free,sstep(.81,.988,crawl)*sstep(.482,.519,hy)),crawl);
            if(crawl>0)dy=-Math.sqrt(Math.max(.003,THIGH_LEN**2-dz*dz-dx*dx));
            const bx=side*(.027+.073*rise+.029*wait),by=.19+.044*rise-_v5.y-dy;
            const bz=Math.sqrt(Math.max(.001,SHIN_LEN**2-bx*bx-by*by));
            _v6.set(dx,dy,dz).normalize();
            kneeLock=sstep(.35,.93,kneel);
            tx=lerp(tx,_v5.x+dx+bx,kneel);
            tz=lerp(tz,_v5.z+dz+bz,kneel);
            ty=lerp(ty,.105+.044*rise,kneel)+.074*Math.sin(PI*kneel);
            pitch=lerp(pitch,-1.427+.214*rise+side*.061*wait,kneel);
            poleOut=lerp(poleOut,.15+.13*rise,kneel);
            poleY=-1.34*kneel;
          }
        }
        // Keep the push-off leg behind through first contact and put
        // that heel down a beat after the supporting foot.
        if(st.hurdle&&st.pivot&&!st.down&&!st.dead){
          const w=inAir?sstep(2.89,5.31,-st.vy):S.land;
          const front=L===S.lead,push=front?.076:-.192;
          tx+=mx*push*w;tz+=mz*push*w;
          if(!front){
            ty+=.107*sstep(.318,.936,w);
            pitch-=.37*w;
          }
        }
        _v2.set(tx,ty+ANKLE,tz).applyMatrix4(rootM);
        const footYaw=stepContact(this.feet[i],_v2,root,dt,p,duty,
          hyaw+swivelYaw+(L?-.05:.28)*(1-wL)*(1-down)-side*.27*down,rollOff,wL,st,th.matrixWorld.elements);
        _v3.set(side * poleOut * cy - sy, poleY, -side * poleOut * sy - cy);
        if(swivelYaw)_v3.applyAxisAngle(DOWN,-swivelYaw*.68);
        if(kneeLock>0)_v3.lerp(_v6,kneeLock);
        _v3.applyQuaternion(_qRoot);
        if (legFK < 0.999) {
          ik2(th, sh, _v2, _v3, THIGH_LEN, SHIN_LEN, -1, _q1, _q2);
          th.quaternion.copy(_q1); sh.quaternion.copy(_q2);
        }
        if (legFK > 0.001) {
          // FK leg pose (directions in hips frame)
          _v4.set(0, 0, 0); _v5.set(0, 0, 0);
          if (air > 0.001) {
            const vy=st.vy||0,lead=L===S.lead,run=sstep(.62,3.14,v);
            const up=sstep(-5.4,3.7,vy),fold=up*(1-.37*sstep(3.5,7.5,vy))*run;
            const fwd=lead?-.59-.373*fold:-(.16+.04*up)+.391*fold;
            _v4.set(side*(.055+.084*fold),lead?-.84+.68*fold:-.95+.21*fold,fwd).multiplyScalar(air);
            _v5.set(0,lead?-.979+.214*fold:-.839+.496*fold,
              lead?.146+.54*up:.417+.446*fold).multiplyScalar(air);
            // During a short evasive bound, open the leading hip into
            // the step, without the knee tuck of a full jump.
            if(st.bound){
              const w=st.bound*run,step=(lead?.343:-.219)*w;
              _v4.x+=mx*step;_v4.y-=w*(lead?.342:.073);
              _v4.z+=mz*step+w*(lead?.32:-.149);
              _v5.x+=mx*step*.658;_v5.z-=w*.21;
            }
          }
          if (sky > 0.001) {
            const wob = 0.06 * Math.sin(t * 1.7 + side);
            _v4.addScaledVector(_v6.set(side * 0.32, -0.92, 0.2 + wob), sky);
            _v5.addScaledVector(_v6.set(side * 0.15, -0.5, 0.85), sky);
          }
          if (dT >= 0) {
            const w = sstep(0.12, 0.5, dT) * 1.5, dd = this.deadDir;
            const bend=side===this.deadSide,flex=Math.sin(PI*sstep(.138,.691,dT));
            if(air>.01){
              _v4.z-=(bend?1.18:.29)*stun*air;
              _v5.z+=(bend?.31:1.31)*stun*air;
            }
            _v4.addScaledVector(_v6.set(side*(bend?.479+.143*this.splay:.168),-.97,-(dd>0?(bend?.684:.197)+.36*flex:.032)),w);
            _v5.addScaledVector(_v6.set(side*(bend?-.143:.187),-.95,(bend?.482:.097)+flex*.744),w);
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
        _q1.copy(_qRoot).multiply(qe(pitch, footYaw, 0, _q2));
        setWorldQuat(ft, _q1);
        if (legFK > 0.001) ft.quaternion.slerp(qe(air * 0.35 + sky * 0.5 + (dT >= 0 ? 0.4 : 0), 0, 0, _q2), legFK);
        ft.updateMatrixWorld(true);
      }
    }

    if(st.dead){
      if(this.landedPose){
        const w=1-sstep(0,.456,dT);
        if(w>0){
          const gun=b[GUN];
          _m1.copy(gun.matrixWorld);
          this.blendFrom(this.landedPose,w);
          b[ROOT].updateMatrixWorld(true);
          // The view rig parents the weapon to the chest. Keep the
          // detached weapon on its world path through the body blend.
          _m2.copy(chestM).invert().multiply(_m1).decompose(gun.position,gun.quaternion,_v1);
          gun.updateMatrixWorld(true);
        }else this.landedPose=null;
      }
      // Both boots are already descending when the helmet hits. Keep
      // the shins in the impact direction as the pelvis rolls beneath them.
      if(this.heels){
        for(let j=THIGH_L;j<GUN;j++){
          const side=j<THIGH_R?-1:1;
          const part=(j-THIGH_L)%3;
          const flex=part===2?0:(part?-.68:1)*(side<0?.144:.32)*sstep(.02,.18,dT)*(1-sstep(.177,.518,dT));
          _q1.setFromAxisAngle(_v1.set(0,1,0),-side*.153*sstep(.018,.393,dT));
          _q1.multiply(_q2.setFromAxisAngle(_v1.set(1,0,0).applyQuaternion(_qRoot),flex));
          setWorldQuat(b[j],_q1.multiply(this.heels[j-THIGH_L]));
          b[j].updateMatrixWorld(true);
        }
      }
      const y=root.position.y, prone=this.deadDir<0;
      // Let gravity finish the roll after impact. The trailing heel hits
      // later. Keep only the leading knee flexed when lying on the back.
      const rest=st.air?0:sstep(.571,.817,dT);
      for(const j of [THIGH_L,THIGH_R]){
        const bent=(j===THIGH_L?-1:1)===this.deadSide;
        const drop=this.heels&&!st.air?sstep(0,bent?.357:.245,dT):bent&&!st.air?sstep(.637,.873,dT):rest;
        contactJoint(b[j],b[j+1],.112,st.floor,y,(prone?.852:bent?.239:.71)*drop);
        contactJoint(b[j+1],b[j+2],.103,st.floor,y,drop);
        contactJoint(b[j+2],null,.021,st.floor,y,prone?.62*drop:0);
      }
      for(const j of [UARM_L,UARM_R]){
        contactJoint(b[j],b[j+1],.095,st.floor,y,.68*rest);
        contactJoint(b[j+1],b[j+2],.077,st.floor,y,.89*rest);
        contactJoint(b[j+2],null,.044,st.floor,y,rest*.662,true);
      }
    }
    if(lod===0&&st.landing&&dT>.38)fallShade(this,st.floor);
    else footShade(this,lod===0&&!st.portrait&&!st.air&&!st.dead,weight);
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
