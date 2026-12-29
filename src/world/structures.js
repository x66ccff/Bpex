// Bpex architecture kit: enterable buildings, containers, crates, towers, relay,
// turbines, billboards, masts, pads, poles. Everything merges into the static world builder.
import * as THREE from 'three';
import { addBox } from './collision.js';
import { rng } from '../core/math.js';

const PI = Math.PI;
const _v = new THREE.Vector3();
export const PAL = {
  concrete: 0xc9c3b8, concreteDark: 0x8d877d, interior: 0x8f8a82, core: 0x3b3e41,
  rust: 0xb6492b, ochre: 0xc8923a, teal: 0x3f7f86, slate: 0x5d6b72, offwhite: 0xe2ddd2, black: 0x1b1e21,
  steel: 0x6d7378, darkSteel: 0x34393d, yellow: 0xdcaa22, red: 0xc23a26, glass: 0x10181c,
};

// register a local-space box as world AABB using the builder's current matrix
export function solid(W, lx, ly0, lz, w, h, d, o = {}) {
  const m = W.B.top;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) for (const sy of [0, 1]) {
    _v.set(lx + sx * w, ly0 + sy * h, lz + sz * d).applyMatrix4(m);
    minX = Math.min(minX, _v.x); maxX = Math.max(maxX, _v.x); minZ = Math.min(minZ, _v.z); maxZ = Math.max(maxZ, _v.z); minY = Math.min(minY, _v.y); maxY = Math.max(maxY, _v.y);
  }
  return addBox(minX, minZ, maxX, maxZ, minY, maxY, o);
}
const local2world = (W, x, y, z) => _v.set(x, y, z).applyMatrix4(W.B.top).clone();

// ---------------------------------------------------------------------------------------------
// Enterable building
// ---------------------------------------------------------------------------------------------
export function building(W, x, z, y, w, d, h, o = {}) {
  const { B, D } = W;
  const rot = o.rot || 0, accent = o.accent ?? PAL.rust, wall = o.wall ?? PAL.offwhite, num = o.num ?? 1;
  const floors = o.floors || (h >= 6.4 ? 2 : 1);
  const doorSides = o.doors || ['S', 'N'];
  const T = 0.3; // wall thickness
  B.push(x, y, z, rot);
  // foundation plinth (sinks into terrain)
  B.box(w + 0.8, 1.4, d + 0.8, 0, -0.55, 0, PAL.concreteDark, 'concrete', { grad: 0.4 });
  B.box(w + 0.9, 0.08, d + 0.9, 0, 0.13, 0, 0x76726b, 'concrete');
  solid(W, 0, -1.2, 0, w + 0.8, 1.35, d + 0.8, { kind: 'floor' });
  const H1 = floors === 2 ? Math.min(3.5, h / 2) : h;
  const sides = { S: [0, w, d / 2], E: [PI / 2, d, w / 2], N: [PI, w, d / 2], W: [-PI / 2, d, w / 2] };
  const interiorPts = [];
  for (const [key, [ang, L, off]] of Object.entries(sides)) {
    B.push(0, 0, 0, ang);
    const doors = doorSides.includes(key) ? [{ x: (o.doorOffset?.[key] ?? 0), w: 1.9, h: 2.55 }] : [];
    // wall segments (collision + core)
    const cuts = [-L / 2, ...doors.flatMap((dd) => [dd.x - dd.w / 2, dd.x + dd.w / 2]), L / 2];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1], sw = b - a;
      if (sw <= 0.01) continue;
      B.box(sw, h, T, (a + b) / 2, h / 2, off - T / 2, PAL.interior, 'concrete');
      solid(W, (a + b) / 2, 0, off - T / 2, sw, h + 0.5, T, { kind: 'wall' });
    }
    for (const dd of doors) {
      // lintel
      B.box(dd.w, h - dd.h, T, dd.x, dd.h + (h - dd.h) / 2, off - T / 2, PAL.interior, 'concrete');
      solid(W, dd.x, dd.h, off - T / 2, dd.w, h - dd.h + 0.5, T, { kind: 'wall' });
      // frame
      B.box(0.16, dd.h + 0.16, T + 0.14, dd.x - dd.w / 2 - 0.08, (dd.h + 0.16) / 2, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      B.box(0.16, dd.h + 0.16, T + 0.14, dd.x + dd.w / 2 + 0.08, (dd.h + 0.16) / 2, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      B.box(dd.w + 0.32, 0.16, T + 0.14, dd.x, dd.h + 0.08, off - T / 2, PAL.darkSteel, 'metal', { bevel: 0.02 });
      // half-open sliding door panel
      B.box(dd.w * 0.55, dd.h - 0.05, 0.07, dd.x - dd.w * 0.62, dd.h / 2, off + 0.06, PAL.slate, 'paint');
      B.box(dd.w * 0.5, 0.05, 0.02, dd.x - dd.w * 0.62, 1.1, off + 0.1, PAL.yellow, 'paint');
      D.quad(B.top, dd.x - dd.w * 0.62, 0.22, off + 0.1, 0, dd.w * 0.52, 0.18, D.hazard());
      // awning + light
      B.box(dd.w + 1.2, 0.14, 1.1, dd.x, dd.h + 0.55, off + 0.55, accent, 'paint', { bevel: 0.03 });
      B.box(dd.w + 1.2, 0.05, 0.08, dd.x, dd.h + 0.47, off + 1.08, PAL.darkSteel, 'metal');
      B.box(dd.w * 0.7, 0.04, 0.1, dd.x, dd.h + 0.46, off + 0.6, 0, 'glow:ffd9a0:6');
      for (const s of [-1, 1]) B.rod(new THREE.Vector3(dd.x + s * (dd.w / 2 + 0.5), dd.h + 0.5, off + 1.0), new THREE.Vector3(dd.x + s * (dd.w / 2 + 0.5), dd.h + 1.25, off + 0.02), 0.025, PAL.darkSteel);
      // number plaque
      D.quad(B.top, dd.x + dd.w / 2 + 0.75, 2.05, off + 0.07, 0, 0.9, 0.45, D.text('0' + num, { bg: '#22282d', fg: '#f3efe6', w: 256, h: 128, stripe: '#e0482a' }));
      // floor threshold
      B.box(dd.w, 0.06, T + 0.3, dd.x, 0.15, off - T / 2, PAL.steel, 'plate');
    }
    // facade: base band
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i], b = cuts[i + 1], sw = b - a;
      if (sw <= 0.05) continue;
      B.box(sw, 1.05, 0.08, (a + b) / 2, 0.68, off + 0.04, PAL.concrete, 'concrete', { grad: 0.35 });
    }
    // cladding panels by bay
    const bay = L / Math.max(1, Math.round(L / 2.4));
    for (let bx = -L / 2; bx < L / 2 - 0.01; bx += bay) {
      const cx = bx + bay / 2;
      const hitsDoor = doors.some((dd) => Math.abs(cx - dd.x) < dd.w / 2 + bay / 2 - 0.05);
      const y0 = hitsDoor ? doors[0].h + 0.2 : 1.2;
      const y1 = h - 0.55;
      if (y1 - y0 > 0.3) {
        B.box(bay - 0.07, y1 - y0, 0.06, cx, (y0 + y1) / 2, off + 0.03, wall, 'paint', { vary: 0.06 });
        // windows on non-door bays
        if (!hitsDoor && o.windows !== false) {
          for (let f = 0; f < floors; f++) {
            const wy = f * H1 + 1.55, wh = Math.min(1.25, H1 - 2.0);
            if (wy + wh > y1 - 0.2 || (bx === -L / 2 && L > 6)) continue;
            const ww = bay * 0.62;
            B.box(ww, wh, 0.04, cx, wy + wh / 2, off + 0.065, PAL.glass, 'glass');
            B.box(ww + 0.12, 0.09, 0.12, cx, wy - 0.02, off + 0.09, PAL.darkSteel, 'metal');
            B.box(ww + 0.12, 0.07, 0.1, cx, wy + wh + 0.03, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.07, wh, 0.1, cx - ww / 2 - 0.03, wy + wh / 2, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.07, wh, 0.1, cx + ww / 2 + 0.03, wy + wh / 2, off + 0.08, PAL.darkSteel, 'metal');
            B.box(0.04, wh, 0.06, cx, wy + wh / 2, off + 0.09, PAL.darkSteel, 'metal');
          }
        }
      }
    }
    // mid-floor trim for 2 floors
    if (floors === 2) B.box(L + 0.08, 0.22, 0.12, 0, H1 + 0.05, off + 0.06, accent, 'paint');
    // parapet band + industrial corner steel buttresses & cantilevered sun-louvers
    B.box(L + 0.14, 0.62, 0.16, 0, h - 0.25, off + 0.06, accent, 'paint', { bevel: 0.02 });
    B.box(L + 0.2, 0.07, 0.3, 0, h + 0.09, off, PAL.darkSteel, 'metal');
    B.box(L - 0.1, 0.55, 0.16, 0, h + 0.3, off - 0.08, wall, 'paint');
    // angled steel corner buttress columns (breaks rectangular box silhouette)
    for (const sx of [-1, 1]) {
      B.box(0.38, h * 0.88, 0.38, sx * (L / 2 - 0.15), h * 0.44, off + 0.12, PAL.darkSteel, 'metal', { bevel: 0.04 });
      B.box(0.42, 1.35, 0.62, sx * (L / 2 - 0.15), 0.65, off + 0.28, PAL.concreteDark, 'concrete', { bevel: 0.05 });
    }
    // cantilevered steel roof louver canopy along top edge
    if (L >= 9) {
      B.box(L * 0.72, 0.08, 0.9, 0, h - 0.42, off + 0.52, PAL.darkSteel, 'metal', { rx: 0.22 });
      for (const sx of [-L * 0.3, 0, L * 0.3]) B.rod(new THREE.Vector3(sx, h - 0.48, off + 0.88), new THREE.Vector3(sx, h - 1.15, off + 0.08), 0.035, PAL.darkSteel);
    }
    solid(W, 0, h, off - 0.15, L, 0.62, 0.3, { kind: 'parapet' });
    // downpipe
    if (key === 'E' || key === 'W') {
      const px = L / 2 - 0.35;
      B.cyl(0.07, 0.07, h + 0.2, px, h / 2, off + 0.14, PAL.steel, 'metal', { seg: 8 });
      for (let yy = 1; yy < h; yy += 1.6) B.box(0.2, 0.05, 0.12, px, yy, off + 0.08, PAL.darkSteel, 'metal');
      // electrical box
      B.box(0.6, 0.8, 0.22, -L / 2 + 1.2, 1.7, off + 0.14, PAL.slate, 'paint', { bevel: 0.03 });
      B.box(0.5, 0.06, 0.05, -L / 2 + 1.2, 1.95, off + 0.26, PAL.yellow, 'paint');
      B.cyl(0.04, 0.04, h - 2.1, -L / 2 + 1.05, 2.1 + (h - 2.1) / 2, off + 0.12, PAL.darkSteel, 'metal', { seg: 6 });
      D.quad(B.top, 0, h * 0.58, off + 0.065, 0, Math.min(L * 0.5, 4), Math.min(L * 0.5, 4) * 0.31, D.text('SEC ' + String(num).padStart(2, '0'), { bg: null, fg: '#2a2f33', w: 512, h: 160, font: '900 140px Bahnschrift, Impact, sans-serif' }));
    }
    if (key === 'N' && o.logo !== false) D.quad(B.top, L * 0.28, h * 0.62, off + 0.065, 0, 1.6, 1.6, D.logo());
    B.pop();
  }
  // floor slab
  B.box(w - 0.2, 0.2, d - 0.2, 0, 0.05, 0, 0x7a766f, 'concrete');
  // interior wall darkening skin (inner faces)
  // roof
  B.box(w, 0.36, d, 0, h - 0.18, 0, PAL.interior, 'concrete');
  B.box(w - 0.3, 0.06, d - 0.3, 0, h + 0.03, 0, 0x6f6c66, 'asphalt');
  solid(W, 0, h - 0.36, 0, w, 0.36, d, { kind: 'roof' });
  // ceiling lights
  for (let i = -1; i <= 1; i += 2) B.box(Math.min(w * 0.5, 3), 0.05, 0.18, 0, h - 0.39, i * d * 0.2, 0, 'glow:fff1d6:5');
  // 2nd floor
  if (floors === 2) {
    const sw = 1.15, stepH = 0.3, steps = Math.ceil(H1 / stepH), run = 0.3;
    const sx0 = -w / 2 + T + sw / 2 + 0.05, sz0 = -d / 2 + T + 0.4;
    const holeLen = steps * run + 0.6;
    // slab with stair hole along -X wall
    B.box(w - 2 * T - sw - 0.1, 0.25, d - 2 * T, sw / 2 + 0.05, H1 - 0.12, 0, PAL.interior, 'concrete');
    solid(W, sw / 2 + 0.05, H1 - 0.25, 0, w - 2 * T - sw - 0.1, 0.25, d - 2 * T, { kind: 'floor' });
    const rest = d - 2 * T - holeLen;
    if (rest > 0.3) {
      B.box(sw + 0.1, 0.25, rest, sx0, H1 - 0.12, d / 2 - T - rest / 2, PAL.interior, 'concrete');
      solid(W, sx0, H1 - 0.25, d / 2 - T - rest / 2, sw + 0.1, 0.25, rest, { kind: 'floor' });
    }
    for (let i = 0; i < steps; i++) {
      const top = Math.min(H1, (i + 1) * stepH);
      const zc = sz0 + i * run + run / 2;
      B.box(sw, top, run, sx0, top / 2, zc, i % 2 ? 0x77736c : 0x807b73, 'concrete');
      B.box(sw, 0.03, 0.05, sx0, top + 0.01, zc - run / 2 + 0.03, PAL.yellow, 'paint');
      solid(W, sx0, 0, zc, sw, top, run, { kind: 'stair' });
    }
    // railing along stair hole edge
    B.box(0.05, 1.0, holeLen, sx0 + sw / 2 + 0.05, H1 + 0.5, sz0 + holeLen / 2 - 0.3, PAL.darkSteel, 'metal');
    interiorPts.push(local2world(W, w / 4, H1, 0));
    for (let i = -1; i <= 1; i += 2) B.box(Math.min(w * 0.4, 2.4), 0.05, 0.16, w * 0.15, H1 - 0.27, i * d * 0.22, 0, 'glow:fff1d6:4');
  }
  // interior props
  const R = rng;
  const ix = w / 2 - T - 0.6, iz = d / 2 - T - 0.6;
  // shelving along +X wall
  if (w > 7) {
    const sh = Math.min(2.2, H1 - 0.6), len = Math.min(d - 2.5, 4);
    B.push(ix - 0.05, 0.15, 0);
    for (const yy of [0.15, 0.85, 1.55]) if (yy < sh) B.box(0.6, 0.05, len, 0, yy + 0.3, 0, PAL.steel, 'metal');
    for (const zz of [-len / 2, len / 2]) for (const xx of [-0.28, 0.28]) B.box(0.05, sh, 0.05, xx, sh / 2, zz, PAL.darkSteel, 'metal');
    for (let k = 0; k < 4; k++) B.box(0.4, 0.3, 0.45, R.range(-0.1, 0.1), 0.3 + 0.15 + (k % 3) * 0.7 + 0.18, -len / 2 + 0.5 + k * len / 4, [PAL.ochre, PAL.teal, 0x6b6258][k % 3], 'paint', { bevel: 0.02 });
    B.pop();
    solid(W, ix - 0.05, 0.15, 0, 0.65, sh, len, { kind: 'prop' });
  }
  // table + crate
  B.box(1.6, 0.06, 0.8, -w * 0.12, 0.95, iz - 0.4, PAL.slate, 'paint');
  for (const sx of [-0.72, 0.72]) for (const sz of [-0.32, 0.32]) B.box(0.05, 0.8, 0.05, -w * 0.12 + sx, 0.55, iz - 0.4 + sz, PAL.darkSteel, 'metal');
  B.box(0.45, 0.3, 0.32, -w * 0.12 + 0.3, 1.13, iz - 0.4, 0x2a3035, 'metal', { bevel: 0.02 });
  B.box(0.38, 0.22, 0.01, -w * 0.12 + 0.3, 1.15, iz - 0.4 + 0.165, 0, 'glow:5fe8ff:2.5');
  interiorPts.push(local2world(W, -w * 0.15, 0.15, -d * 0.15), local2world(W, w * 0.12, 0.15, d * 0.1));
  // roof details
  const acN = Math.max(1, Math.floor(w * d / 45));
  for (let i = 0; i < acN; i++) {
    const ax = R.range(-w / 2 + 1.5, w / 2 - 1.5), az = R.range(-d / 2 + 1.5, d / 2 - 1.5);
    acUnit(W, ax, h + 0.06, az, R() < 0.5 ? 0 : PI / 2);
  }
  // vents
  for (let i = 0; i < 3; i++) {
    const vx = R.range(-w / 2 + 0.8, w / 2 - 0.8), vz = R.range(-d / 2 + 0.8, d / 2 - 0.8);
    B.cyl(0.18, 0.2, 0.7, vx, h + 0.4, vz, PAL.steel, 'metal', { seg: 10 });
    B.cyl(0.28, 0.28, 0.06, vx, h + 0.78, vz, PAL.darkSteel, 'metal', { seg: 10 });
  }
  // rooftop solar array + communications radome for Frontier silhouette
  if (w >= 10) {
    const sx = w * 0.22, sz = -d * 0.16;
    B.box(3.4, 0.08, 2.1, sx, h + 0.95, sz, 0x162434, 'glass', { rx: 0.32 });
    B.box(3.52, 0.1, 2.22, sx, h + 0.91, sz, PAL.darkSteel, 'metal', { rx: 0.32 });
    for (const px of [-1.3, 1.3]) {
      B.box(0.09, 1.15, 0.09, sx + px, h + 0.58, sz - 0.7, PAL.darkSteel, 'metal');
      B.box(0.09, 0.62, 0.09, sx + px, h + 0.32, sz + 0.7, PAL.darkSteel, 'metal');
    }
    // Frontier radar dome
    B.cyl(0.95, 1.05, 0.55, -w * 0.26, h + 0.32, d * 0.18, PAL.darkSteel, 'metal', { seg: 14 });
    B.sphere(0.92, -w * 0.26, h + 0.68, d * 0.18, 0xd8d3c8, 'paint', { seg: 14 });
  }
  // antenna with beacon
  if (h > 5) {
    const axn = -w / 2 + 1, azn = -d / 2 + 1;
    B.cyl(0.05, 0.08, 4.5, axn, h + 2.3, azn, PAL.steel, 'metal', { seg: 6 });
    for (let k = 0; k < 3; k++) B.box(1.2 - k * 0.25, 0.04, 0.04, axn, h + 3 + k * 0.5, azn, PAL.steel, 'metal');
    B.sphere(0.09, axn, h + 4.6, azn, 0, 'glow:ff2a14:8');
    W.beacons?.push(local2world(W, axn, h + 4.6, azn));
  }
  // rooftop ladder (visual) on E side
  B.push(0, 0, 0, PI / 2);
  for (const s of [-0.25, 0.25]) B.box(0.05, h + 1, 0.05, d * 0.3 + s, (h + 1) / 2, w / 2 + 0.35, PAL.darkSteel, 'metal');
  for (let yy = 0.4; yy < h + 0.8; yy += 0.35) B.box(0.5, 0.035, 0.035, d * 0.3, yy, w / 2 + 0.35, PAL.steel, 'metal');
  B.pop();
  B.pop();
  const lootPts = interiorPts;
  W.loot.push(...lootPts.map((p) => ({ x: p.x, y: p.y, z: p.z, indoor: true })));
  return { lootPts };
}

export function acUnit(W, x, y, z, ry = 0) {
  const { B } = W;
  B.push(x, y, z, ry);
  B.box(1.6, 0.9, 1.0, 0, 0.45, 0, 0xb8b4aa, 'paint', { bevel: 0.04 });
  B.box(1.65, 0.08, 1.05, 0, 0.04, 0, PAL.darkSteel, 'metal');
  for (const s of [-0.4, 0.4]) {
    B.cyl(0.32, 0.32, 0.04, s, 0.92, 0, 0x2b2f33, 'metal', { seg: 16 });
    B.torus(0.33, 0.025, s, 0.94, 0, PAL.steel, 'metal', { rx: PI / 2 });
    B.box(0.6, 0.02, 0.04, s, 0.95, 0, PAL.steel, 'metal', { ry: 0.6 });
    B.box(0.6, 0.02, 0.04, s, 0.95, 0, PAL.steel, 'metal', { ry: -0.6 });
  }
  for (let k = 0; k < 6; k++) B.box(1.4, 0.03, 0.03, 0, 0.2 + k * 0.1, 0.51, 0x4a4f53, 'metal');
  B.pop();
}

// ---------------------------------------------------------------------------------------------
// Shipping container
// ---------------------------------------------------------------------------------------------
const CONT_COLORS = [0xa8432a, 0x2f6f8a, 0xc58f2e, 0x4f6b4a, 0x8a2f2f, 0x5a7a7c, 0xd2cfc5, 0x34506e];
export function container(W, x, z, y, alongX = true, color = null, o = {}) {
  const { B, D } = W;
  const L = 7.2, Wd = 2.8, H = 2.9;
  color = color ?? CONT_COLORS[(Math.abs(Math.round(x * 7 + z * 13))) % CONT_COLORS.length];
  B.push(x, y, z, alongX ? 0 : PI / 2);
  // body (corrugated)
  B.box(L - 0.2, H - 0.22, Wd - 0.1, 0, H / 2, 0, color, 'corrugated', { vary: 0.08 });
  // frame
  const fr = new THREE.Color(color).multiplyScalar(0.55).getHex();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(0.16, H, 0.16, sx * (L / 2 - 0.08), H / 2, sz * (Wd / 2 - 0.08), fr, 'paint');
  for (const yy of [0.08, H - 0.08]) for (const sz of [-1, 1]) B.box(L, 0.16, 0.14, 0, yy, sz * (Wd / 2 - 0.07), fr, 'paint');
  for (const yy of [0.08, H - 0.08]) for (const sx of [-1, 1]) B.box(0.14, 0.16, Wd, sx * (L / 2 - 0.07), yy, 0, fr, 'paint');
  // corner castings
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const yy of [0.09, H - 0.09]) B.box(0.2, 0.18, 0.2, sx * (L / 2 - 0.1), yy, sz * (Wd / 2 - 0.1), 0x2a2c2e, 'metal');
  // doors (+X end)
  B.box(0.06, H - 0.3, Wd - 0.3, L / 2 - 0.07, H / 2, 0, color, 'paint');
  B.box(0.07, H - 0.3, 0.03, L / 2 - 0.04, H / 2, 0, fr, 'metal');
  for (const zz of [-0.9, -0.45, 0.45, 0.9]) {
    B.cyl(0.03, 0.03, H - 0.35, L / 2 - 0.01, H / 2, zz, 0x9a9a92, 'metal', { seg: 6 });
    for (const yy of [0.4, H - 0.4]) B.box(0.06, 0.1, 0.12, L / 2, yy, zz, 0x55595c, 'metal');
    B.box(0.05, 0.05, 0.3, L / 2 + 0.03, 1.2, zz + 0.12, 0x9a9a92, 'metal');
  }
  for (const zz of [-1, 1]) for (const yy of [0.5, 1.45, 2.4]) B.box(0.08, 0.16, 0.08, L / 2 - 0.02, yy, zz * (Wd / 2 - 0.2), 0x2c2e30, 'metal');
  // markings
  const id = 'BPXU ' + String(100000 + Math.abs(Math.round(x * 997 + z * 131)) % 899999) + ' ' + (Math.abs(Math.round(x + z)) % 9);
  for (const sz of [-1, 1]) {
    D.quad(B.top, -L * 0.18, H * 0.62, sz * (Wd / 2 + 0.005), sz > 0 ? 0 : PI, 3.6, 0.8, D.text('BPEX', { bg: null, fg: '#ece6da', w: 512, h: 120, font: '900 italic 104px Bahnschrift, Impact, sans-serif', sub: 'LOGISTICS // 07' }));
    D.quad(B.top, L * 0.32, H * 0.82, sz * (Wd / 2 + 0.005), sz > 0 ? 0 : PI, 1.5, 0.25, D.text(id, { bg: null, fg: '#e8e2d6', w: 512, h: 80, font: '700 60px Bahnschrift, Arial, sans-serif' }));
  }
  D.quad(B.top, L / 2 + 0.04, H * 0.78, -0.55, PI / 2, 0.9, 0.22, D.text(id.slice(0, 11), { bg: null, fg: '#e8e2d6', w: 384, h: 80, font: '700 56px Bahnschrift, Arial, sans-serif' }));
  B.pop();
  if (!o.noSolid) solid(W, x, y, z, alongX ? L : Wd, H, alongX ? Wd : L, { kind: 'container' });
  return H;
}

// ---------------------------------------------------------------------------------------------
// Supply crate (metal-framed) and barrels, barriers
// ---------------------------------------------------------------------------------------------
export function crate(W, x, z, y, h = 1.4, s = 2.0, ry = 0) {
  const { B } = W;
  const col = [0x5b6a5a, 0x4c5b66, 0x6e6455, 0x5f5248][Math.abs(Math.round(x * 3 + z)) % 4];
  B.push(x, y, z, ry);
  B.box(s - 0.12, h - 0.12, s - 0.12, 0, h / 2, 0, col, 'paint', { vary: 0.1 });
  const e = 0.12, fc = 0x2b2f32;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(e, h, e, sx * (s / 2 - e / 2), h / 2, sz * (s / 2 - e / 2), fc, 'metal', { bevel: 0.02 });
  for (const yy of [e / 2, h - e / 2]) {
    for (const sz of [-1, 1]) B.box(s, e, e, 0, yy, sz * (s / 2 - e / 2), fc, 'metal', { bevel: 0.02 });
    for (const sx of [-1, 1]) B.box(e, e, s, sx * (s / 2 - e / 2), yy, 0, fc, 'metal', { bevel: 0.02 });
  }
  // ribs & diagonal braces
  for (const f of [0, 1, 2, 3]) {
    B.push(0, 0, 0, (f * PI) / 2);
    B.box(s - 0.3, 0.06, 0.05, 0, h / 2, s / 2 - 0.04, fc, 'metal');
    const dlen = Math.hypot(s - 0.3, h - 0.3);
    B.box(dlen, 0.07, 0.04, 0, h / 2, s / 2 - 0.035, new THREE.Color(col).multiplyScalar(0.75).getHex(), 'paint', { rz: Math.atan2(h - 0.3, s - 0.3) });
    B.box(0.3, 0.06, 0.03, 0, h - 0.25, s / 2 - 0.02, 0, 'glow:58f0ff:3');
    B.pop();
  }
  for (const sx of [-0.4, 0.4]) B.box(0.3, 0.06, 0.08, sx * s * 0.6, h + 0.02, 0, 0x8b8f92, 'metal');
  B.pop();
  solid(W, x, y, z, s, h, s, { kind: 'crate' });
}
export function barrels(W, x, z, y, n = 3) {
  const { B } = W;
  const cols = [0x2b5d8c, 0xb03a26, 0xc7962c, 0x4d6a4b];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2 + x, r = n > 1 ? 0.42 : 0;
    const bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r, c = cols[(i + Math.round(x)) % cols.length];
    B.cyl(0.3, 0.3, 0.92, bx, y + 0.46, bz, c, 'paint', { seg: 18, vary: 0.1 });
    for (const yy of [0.18, 0.46, 0.74]) B.torus(0.3, 0.018, bx, y + yy, bz, new THREE.Color(c).multiplyScalar(0.7).getHex(), 'paint', { rx: PI / 2 });
    B.cyl(0.27, 0.27, 0.02, bx, y + 0.925, bz, 0x2a2a2a, 'metal', { seg: 18 });
  }
  solid(W, x, y, z, 1.4, 0.95, 1.4, { kind: 'prop' });
}
const JERSEY = [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.12, 0.3], [0.09, 0.82], [-0.09, 0.82], [-0.12, 0.3], [-0.3, 0.08]];
export function barrier(W, x, z, y, ry = 0, L = 3) {
  const { B, D } = W;
  B.push(x, y, z, ry);
  B.extrude(JERSEY, L, 0, 0, 0, 0xc4bdb0, 'concrete', { ry: PI / 2, bevel: 0.02 });
  D.quad(B.top, 0, 0.55, 0.11, -0.12, L * 0.9, 0.18, D.hazard(512, 48), 0xffffff, -0.12);
  D.quad(B.top, 0, 0.55, -0.11, PI + 0.12, L * 0.9, 0.18, D.hazard(512, 48), 0xffffff, -0.12);
  B.pop();
  const along = Math.abs(Math.sin(ry)) < 0.5;
  solid(W, x, y, z, along ? L : 0.6, 0.82, along ? 0.6 : L, { kind: 'barrier' });
}

// ---------------------------------------------------------------------------------------------
// Comm tower / silo
// ---------------------------------------------------------------------------------------------
export function tower(W, x, z, y, h, o = {}) {
  const { B, D } = W;
  const accent = o.accent ?? PAL.rust;
  B.push(x, y, z);
  B.box(4.2, 1.6, 4.2, 0, 0.2, 0, PAL.concreteDark, 'concrete', { bevel: 0.08, grad: 0.3 });
  B.cyl(1.55, 1.75, h - 1.8, 0, 1 + (h - 1.8) / 2, 0, PAL.offwhite, 'paint', { seg: 28 });
  for (let yy = 3; yy < h - 2; yy += 3.2) B.cyl(1.6, 1.6, 0.25, 0, yy, 0, accent, 'paint', { seg: 28 });
  B.cyl(1.82, 1.82, 0.5, 0, h - 0.6, 0, PAL.darkSteel, 'metal', { seg: 28 });
  // platform with railing
  B.cyl(2.5, 2.5, 0.18, 0, h - 0.25, 0, PAL.steel, 'plate', { seg: 28 });
  for (let k = 0; k < 16; k++) { const a = (k / 16) * PI * 2; B.box(0.05, 1.0, 0.05, Math.cos(a) * 2.42, h + 0.35, Math.sin(a) * 2.42, PAL.darkSteel, 'metal'); }
  B.torus(2.42, 0.035, 0, h + 0.85, 0, PAL.yellow, 'paint', { rx: PI / 2 });
  B.torus(2.42, 0.03, 0, h + 0.4, 0, PAL.darkSteel, 'metal', { rx: PI / 2 });
  // dome + mast
  B.sphere(1.3, 0, h, 0, PAL.offwhite, 'paint', { seg: 20, sy: 0.6 });
  B.cyl(0.08, 0.14, 7, 0, h + 4, 0, PAL.steel, 'metal', { seg: 8 });
  for (let k = 0; k < 3; k++) B.box(1.6 - k * 0.4, 0.05, 0.05, 0, h + 2.5 + k * 1.3, 0, PAL.steel, 'metal', { ry: k * 0.8 });
  B.sphere(0.14, 0, h + 7.6, 0, 0, 'glow:ff2a14:9');
  W.beacons?.push(new THREE.Vector3(x, y + h + 7.6, z));
  // dish
  B.push(1.2, h + 1.6, 0.4, -0.6, -0.3);
  B.lathe([[0, 0], [0.4, 0.04], [0.7, 0.16], [0.75, 0.2]], 0, 0, 0, 0xdedad0, 'paint', { rx: PI / 2, seg: 18 });
  B.rod(new THREE.Vector3(0, 0, 0.1), new THREE.Vector3(0, 0, 0.6), 0.02, PAL.darkSteel);
  B.pop();
  // ladder
  for (const s of [-0.22, 0.22]) B.box(0.05, h - 1, 0.05, s, h / 2 + 0.2, 1.85, PAL.darkSteel, 'metal');
  for (let yy = 1.2; yy < h - 0.3; yy += 0.34) B.box(0.44, 0.035, 0.035, 0, yy, 1.85, PAL.steel, 'metal');
  // decal
  D.quad(B.top, 0, h * 0.45, 1.79, 0, 1.6, 0.55, D.text(o.label || 'RELAY', { bg: '#1f252a', fg: '#f2ede4', w: 384, h: 128, stripe: '#e0482a' }));
  B.pop();
  solid(W, x, y - 0.6, z, 3.8, h + 0.6, 3.8, { kind: 'tower' });
  // platform is walkable (reachable via jump pads): thin collision ring approximated by a slab
  solid(W, x, y + h - 0.34, z, 4.8, 0.2, 4.8, { kind: 'platform', noAO: true });
}

// ---------------------------------------------------------------------------------------------
// Central relay — hero landmark: twin lattice towers, bridge with BPEX sign, cables
// ---------------------------------------------------------------------------------------------
export function relay(W, y) {
  const { B, D } = W;
  const H = 20;
  for (const sx of [-1, 1]) {
    const cx = sx * 7;
    B.push(cx, y, 0);
    // base
    B.box(6, 1.4, 6, 0, 0.2, 0, PAL.concreteDark, 'concrete', { bevel: 0.1, grad: 0.3 });
    B.box(5.2, 0.4, 5.2, 0, 1.1, 0, PAL.darkSteel, 'metal', { bevel: 0.05 });
    // core
    B.cyl(1.4, 1.7, H, 0, H / 2 + 1, 0, PAL.offwhite, 'paint', { seg: 24 });
    for (let yy = 4; yy < H; yy += 4) B.cyl(1.55, 1.55, 0.4, 0, yy, 0, PAL.rust, 'paint', { seg: 24 });
    // lattice legs
    const legs = [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2]];
    for (const [lx, lz] of legs) B.rod(new THREE.Vector3(lx, 1.2, lz), new THREE.Vector3(lx * 0.45, H + 1, lz * 0.45), 0.12, PAL.darkSteel, 'metal', 8);
    for (let yy = 2; yy < H; yy += 2.5) {
      const k = 1 - (yy - 1.2) / (H - 0.2) * 0.55;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
        B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k, yy, bz * k), 0.05, PAL.steel, 'metal', 6);
        const k2 = 1 - (yy + 2.5 - 1.2) / (H - 0.2) * 0.55;
        if (yy + 2.5 < H) B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k2, yy + 2.5, bz * k2), 0.035, PAL.steel, 'metal', 6);
      }
    }
    // top housing
    B.box(4.2, 2.4, 4.2, 0, H + 2.2, 0, PAL.slate, 'paint', { bevel: 0.08 });
    B.box(4.4, 0.25, 4.4, 0, H + 3.5, 0, PAL.darkSteel, 'metal');
    for (let i = 0; i < 4; i++) { B.push(0, 0, 0, (i * PI) / 2); B.box(3.2, 0.12, 0.05, 0, H + 2.6, 2.12, 0, 'glow:5fe8ff:5'); B.pop(); }
    B.cyl(0.12, 0.2, 9, 0, H + 8, 0, PAL.steel, 'metal', { seg: 8 });
    B.sphere(0.2, 0, H + 12.6, 0, 0, 'glow:ff2a14:10');
    W.beacons?.push(new THREE.Vector3(cx, y + H + 12.6, 0));
    B.pop();
    solid(W, cx, y - 0.5, 0, 4.6, H + 4, 4.6, { kind: 'tower' });
    solid(W, cx, y - 0.5, 0, 6, 1.4, 6, { kind: 'base' });
  }
  // bridge truss at height 14
  const by = y + 14;
  B.push(0, by, 0);
  B.box(10.4, 0.3, 2.6, 0, 0, 0, PAL.darkSteel, 'plate');
  for (const sz of [-1.2, 1.2]) {
    B.box(10.4, 0.2, 0.2, 0, 2.6, sz, PAL.steel, 'metal');
    B.box(10.4, 0.2, 0.2, 0, 0.1, sz, PAL.steel, 'metal');
    for (let i = 0; i <= 6; i++) {
      const xx = -5.2 + i * (10.4 / 6);
      B.box(0.12, 2.6, 0.12, xx, 1.3, sz, PAL.steel, 'metal');
      if (i < 6) B.rod(new THREE.Vector3(xx, 0.1, sz), new THREE.Vector3(xx + 10.4 / 6, 2.6, sz), 0.05, PAL.steel, 'metal', 6);
    }
  }
  // sign panel
  for (const sz of [-1, 1]) {
    B.box(8.2, 2.2, 0.15, 0, 4.1, sz * 1.25, 0x1d2227, 'paint');
    D.quad(B.top, 0, 4.1, sz * 1.34, sz > 0 ? 0 : PI, 7.8, 2.0, D.text('BPEX', { bg: '#c73a22', fg: '#fff5e6', w: 1024, h: 260, font: '900 italic 230px Bahnschrift, Impact, sans-serif' }));
    B.box(8.0, 0.08, 0.06, 0, 2.95, sz * 1.35, 0, 'glow:ff6a2a:6');
  }
  B.pop();
  solid(W, 0, by - 0.15, 0, 10.4, 0.3, 2.6, { kind: 'bridge', noAO: true });
}

// sagging cable as thin tube
export function cable(W, a, b, sag = 2, r = 0.035, color = 0x1b1d1f) {
  const pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const p = a.clone().lerp(b, t); p.y -= Math.sin(t * PI) * sag; pts.push(p); }
  for (let i = 0; i < 16; i++) W.B.rod(pts[i], pts[i + 1], r, color, 'metal', 5);
}

// ---------------------------------------------------------------------------------------------
// Wind turbine — returns rotor object for animation
// ---------------------------------------------------------------------------------------------
export function turbine(W, x, z, y, h, M, GeoBuilderCls) {
  const { B } = W;
  B.push(x, y, z);
  B.box(4, 1.2, 4, 0, 0, 0, PAL.concreteDark, 'concrete', { bevel: 0.1 });
  B.lathe([[0, 0], [1.05, 0], [0.95, h * 0.3], [0.62, h], [0, h]], 0, 0.5, 0, 0xe6e2d9, 'paint', { seg: 24 });
  B.cyl(0.98, 0.98, 0.4, 0, 2.5, 0, PAL.rust, 'paint', { seg: 24 });
  B.box(1.1, 1.5, 0.08, 0, 1.4, 1.0, PAL.darkSteel, 'metal');
  B.box(1.5, 1.6, 4.2, 0, h + 0.9, -0.4, 0xdedad0, 'paint', { bevel: 0.35, seg: 3 });
  B.box(0.06, 0.25, 3.2, 0.77, h + 1.2, -0.4, PAL.rust, 'paint');
  B.sphere(0.12, 0, h + 1.85, -1.8, 0, 'glow:ff2a14:8');
  B.pop();
  solid(W, x, y - 0.5, z, 2.2, h, 2.2, { kind: 'pole' });
  // rotor
  const R = new GeoBuilderCls(M);
  R.sphere(0.75, 0, 0, 0.35, 0xe6e2d9, 'paint', { seg: 16, sz: 1.5 });
  const blade = [[0, -0.1], [0.65, -0.32], [1.0, -0.2], [11.5, 0.12], [11.5, 0.22], [1.0, 0.35], [0, 0.22]];
  for (let i = 0; i < 3; i++) R.extrude(blade, 0.18, 0, 0, 0.25, 0xebe7de, 'paint', { rz: (i * PI * 2) / 3, bevel: 0.05 });
  for (let i = 0; i < 3; i++) R.box(1.2, 0.2, 0.2, 10.6 * Math.cos((i * PI * 2) / 3), 10.6 * Math.sin((i * PI * 2) / 3), 0.25, PAL.rust, 'paint', { rz: (i * PI * 2) / 3 });
  const rotor = R.build();
  rotor.position.set(x, y + h + 0.9, z + 1.85);
  return rotor;
}

// ---------------------------------------------------------------------------------------------
// Billboard scaffold with big '07' chevron banner
// ---------------------------------------------------------------------------------------------
export function billboard(W, x, z, y, ry) {
  const { B, D } = W;
  B.push(x, y, z, ry);
  const Hb = 15;
  for (const sx of [-3.6, 3.6]) for (const sz of [-0.8, 0.8]) B.box(0.18, Hb, 0.18, sx, Hb / 2, sz, PAL.darkSteel, 'metal');
  for (let yy = 1.5; yy < Hb; yy += 2.2) {
    for (const sz of [-0.8, 0.8]) B.box(7.4, 0.1, 0.1, 0, yy, sz, PAL.steel, 'metal');
    for (const sx of [-3.6, 3.6]) B.box(0.1, 0.1, 1.7, sx, yy, 0, PAL.steel, 'metal');
  }
  B.box(9.4, 5.6, 0.25, 0, Hb + 1.2, 0, 0x1e2328, 'paint');
  B.box(9.6, 0.2, 0.4, 0, Hb + 4.1, 0, PAL.darkSteel, 'metal');
  for (const s of [1, -1]) {
    D.quad(B.top, -2.4, Hb + 1.2, s * 0.14, s > 0 ? 0 : PI, 4.2, 4.2, D.chevron('#e0482a'));
    D.quad(B.top, 2.2, Hb + 1.9, s * 0.14, s > 0 ? 0 : PI, 4.6, 2.4, D.text('07', { bg: null, fg: '#f2ede4', w: 384, h: 200, font: '900 italic 200px Bahnschrift, Impact, sans-serif' }));
    D.quad(B.top, 2.2, Hb - 0.4, s * 0.14, s > 0 ? 0 : PI, 4.6, 0.7, D.text('FRONTIER LEAGUE', { bg: null, fg: '#e0482a', w: 768, h: 110, font: '800 84px Bahnschrift, Arial, sans-serif' }));
  }
  for (const sx of [-4, 0, 4]) { B.box(0.4, 0.25, 0.5, sx, Hb + 4.4, 0.5, PAL.darkSteel, 'metal'); B.box(0.3, 0.05, 0.3, sx, Hb + 4.28, 0.6, 0, 'glow:fff0d0:6'); }
  B.pop();
  const along = Math.abs(Math.sin(ry)) < 0.5;
  solid(W, x, y, z, along ? 7.6 : 2, Hb - 1, along ? 2 : 7.6, { kind: 'scaffold', noAO: false, ghost: false });
}

// floodlight mast
export function mast(W, x, z, y, h = 42) {
  const { B } = W;
  B.push(x, y, z);
  B.box(2.4, 1, 2.4, 0, 0, 0, PAL.concreteDark, 'concrete', { bevel: 0.08 });
  const legs = [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]];
  for (const [lx, lz] of legs) B.rod(new THREE.Vector3(lx, 0.5, lz), new THREE.Vector3(lx * 0.35, h, lz * 0.35), 0.07, PAL.steel, 'metal', 6);
  for (let yy = 2; yy < h; yy += 3) {
    const k = 1 - (yy / h) * 0.65, k2 = 1 - ((yy + 3) / h) * 0.65;
    for (let i = 0; i < 4; i++) {
      const [ax, az] = legs[i], [bx, bz] = legs[(i + 1) % 4];
      B.rod(new THREE.Vector3(ax * k, yy, az * k), new THREE.Vector3(bx * k2, Math.min(h, yy + 3), bz * k2), 0.025, PAL.steel, 'metal', 4);
    }
  }
  B.box(3.6, 1.8, 0.4, 0, h + 0.6, 0, PAL.darkSteel, 'metal');
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) B.box(0.9, 0.6, 0.08, -1.2 + i * 1.2, h + 0.25 + j * 0.75, 0.22, 0, 'glow:fff3dc:7');
  B.pop();
  solid(W, x, y - 0.5, z, 2.4, h, 2.4, { kind: 'pole' });
}

// launch pad (jump pad)
export function jumpPad(W, x, z, y) {
  const { B } = W;
  B.push(x, y, z);
  B.cyl(1.95, 2.1, 0.3, 0, 0.1, 0, PAL.darkSteel, 'metal', { seg: 32 });
  B.cyl(1.7, 1.7, 0.06, 0, 0.27, 0, 0x2a3136, 'plate', { seg: 32 });
  B.torus(1.55, 0.06, 0, 0.29, 0, 0, 'glow:39d4ff:6', { rx: PI / 2 });
  B.torus(0.7, 0.04, 0, 0.29, 0, 0, 'glow:39d4ff:4', { rx: PI / 2 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; B.box(0.5, 0.05, 0.12, Math.cos(a) * 1.15, 0.3, Math.sin(a) * 1.15, 0, 'glow:39d4ff:3', { ry: -a }); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2 + PI / 4; B.box(0.3, 0.5, 0.3, Math.cos(a) * 2.05, 0.25, Math.sin(a) * 2.05, PAL.yellow, 'paint', { ry: -a, bevel: 0.04 }); }
  B.pop();
  W.pads.push({ x, y: y + 0.3, z });
}

// power pole along roads
export function pole(W, x, z, y, ry) {
  const { B } = W;
  B.push(x, y, z, ry);
  B.cyl(0.13, 0.17, 9, 0, 4.5, 0, 0x5a4a3a, 'paint', { seg: 8 });
  B.box(2.2, 0.14, 0.14, 0, 8.4, 0, 0x4a3d30, 'paint');
  for (const s of [-0.9, 0, 0.9]) B.cyl(0.05, 0.05, 0.22, s, 8.6, 0, 0xd8d2c4, 'paint', { seg: 6 });
  B.pop();
  return [-0.9, 0, 0.9].map((s) => new THREE.Vector3(x + Math.cos(ry) * s, y + 8.62, z - Math.sin(ry) * s));
}
