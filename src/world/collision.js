// Static collision world: axis-aligned boxes in a uniform grid + terrain heightfield.
// Used for unit movement, floors, line-of-sight and hitscan.
import * as THREE from 'three';
import { heightAt } from './terrain.js';

export const STEP = 0.45; // max step-up height
const CELL = 8, ORIGIN = -320, N = 80;
export const boxes = [];
const grid = Array.from({ length: N * N }, () => []);
let stamp = 1;

// ---- terrain height cache (bilinear) ----
const HS = 1, HN = 641, HO = -320;
let hgrid = null;
export function buildHeightCache() {
  hgrid = new Float32Array(HN * HN);
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) hgrid[j * HN + i] = heightAt(HO + i * HS, HO + j * HS);
}
export function ground(x, z) {
  if (!hgrid) return heightAt(x, z);
  let fx = (x - HO) / HS, fz = (z - HO) / HS;
  if (fx < 0 || fz < 0 || fx >= HN - 1 || fz >= HN - 1) return heightAt(x, z);
  const i = fx | 0, j = fz | 0; fx -= i; fz -= j;
  const a = hgrid[j * HN + i], b = hgrid[j * HN + i + 1], c = hgrid[(j + 1) * HN + i], d = hgrid[(j + 1) * HN + i + 1];
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function addBox(minX, minZ, maxX, maxZ, y0, y1, o = {}) {
  const b = { minX, minZ, maxX, maxZ, y0, y1, id: boxes.length, ...o };
  b.bb = new THREE.Box3(new THREE.Vector3(minX, y0, minZ), new THREE.Vector3(maxX, y1, maxZ));
  boxes.push(b);
  const i0 = Math.max(0, Math.floor((minX - ORIGIN) / CELL)), i1 = Math.min(N - 1, Math.floor((maxX - ORIGIN) / CELL));
  const j0 = Math.max(0, Math.floor((minZ - ORIGIN) / CELL)), j1 = Math.min(N - 1, Math.floor((maxZ - ORIGIN) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * N + i].push(b);
  return b;
}
// centered convenience
export function addBoxC(x, z, w, d, y0, h, o) { return addBox(x - w / 2, z - d / 2, x + w / 2, z + d / 2, y0, y0 + h, o); }

export function query(minX, minZ, maxX, maxZ, out = []) {
  out.length = 0; stamp++;
  const i0 = Math.max(0, Math.floor((minX - ORIGIN) / CELL)), i1 = Math.min(N - 1, Math.floor((maxX - ORIGIN) / CELL));
  const j0 = Math.max(0, Math.floor((minZ - ORIGIN) / CELL)), j1 = Math.min(N - 1, Math.floor((maxZ - ORIGIN) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const b of grid[j * N + i]) if (b._s !== stamp) { b._s = stamp; out.push(b); }
  return out;
}
const _q = [];
// floor height under a circle at (x,z), only surfaces at or below y+STEP
export function floorAt(x, z, y, r = 0.38) {
  let f = ground(x, z);
  query(x - r, z - r, x + r, z + r, _q);
  for (const b of _q) {
    if (b.y1 <= y + STEP && b.y1 > f && x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && !b.noFloor) f = b.y1;
  }
  return f;
}
// is a point free of solid boxes (for spawn spots)
export function freeAt(x, z, margin = 0.6, y = null) {
  query(x - margin, z - margin, x + margin, z + margin, _q);
  for (const b of _q) {
    if (b.ghost) continue;
    const gy = y ?? ground(x, z);
    if (b.y1 > gy + STEP && b.y0 < gy + 1.8 && x + margin > b.minX && x - margin < b.maxX && z + margin > b.minZ && z - margin < b.maxZ) return false;
  }
  return true;
}
export function topAt(x, z) {
  let f = ground(x, z);
  query(x - 0.4, z - 0.4, x + 0.4, z + 0.4, _q);
  for (const b of _q) if (!b.ghost && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.y1 > f) f = b.y1;
  return f;
}

// Move a unit {x,y,z,vx,vy,vz,ground,height} with radius r; gravity applied by caller.
export function moveUnit(u, dt, r = 0.4, boundR = 176) {
  const sp = Math.hypot(u.vx, u.vz);
  const n = Math.min(8, Math.ceil(Math.max(1, (sp * dt) / 0.3)));
  const sdt = dt / n, H = u.height || 1.8;
  for (let s = 0; s < n; s++) {
    for (const ax of [0, 1]) {
      if (ax === 0) u.x += u.vx * sdt; else u.z += u.vz * sdt;
      query(u.x - r - 0.1, u.z - r - 0.1, u.x + r + 0.1, u.z + r + 0.1, _q);
      for (const b of _q) {
        if (b.ghost || b.y1 <= u.y + STEP || b.y0 >= u.y + H) continue;
        if (u.x + r > b.minX && u.x - r < b.maxX && u.z + r > b.minZ && u.z - r < b.maxZ) {
          if (ax === 0) { u.x = u.vx > 0 ? b.minX - r - 0.001 : u.vx < 0 ? b.maxX + r + 0.001 : (u.x < (b.minX + b.maxX) / 2 ? b.minX - r : b.maxX + r); u.blockedX = true; }
          else { u.z = u.vz > 0 ? b.minZ - r - 0.001 : u.vz < 0 ? b.maxZ + r + 0.001 : (u.z < (b.minZ + b.maxZ) / 2 ? b.minZ - r : b.maxZ + r); u.blockedZ = true; }
        }
      }
    }
  }
  const d = Math.hypot(u.x, u.z);
  if (d > boundR) { u.x *= boundR / d; u.z *= boundR / d; }
  // vertical
  const prevY = u.y;
  u.y += u.vy * dt;
  if (u.vy > 0) {
    // head bump
    query(u.x - r, u.z - r, u.x + r, u.z + r, _q);
    for (const b of _q) {
      if (b.ghost) continue;
      if (b.y0 >= prevY + H - 0.05 && b.y0 < u.y + H && u.x + r > b.minX && u.x - r < b.maxX && u.z + r > b.minZ && u.z - r < b.maxZ) { u.y = b.y0 - H; u.vy = 0; }
    }
  }
  const f = floorAt(u.x, u.z, Math.max(prevY, u.y), r * 0.95);
  const wasGround = u.ground;
  if (u.y <= f + (wasGround && u.vy <= 0 ? STEP : 0)) {
    u.landVy = wasGround ? 0 : u.vy;
    u.y = f; u.vy = 0; u.ground = true;
  } else u.ground = false;
  return u;
}

// ---- ray casting ----
const _inv = new THREE.Vector3();
function rayBox(o, d, b, tmax) {
  let t0 = 0, t1 = tmax;
  for (const [oa, da, mn, mx] of [[o.x, d.x, b.minX, b.maxX], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.minZ, b.maxZ]]) {
    if (Math.abs(da) < 1e-9) { if (oa < mn || oa > mx) return -1; continue; }
    let ta = (mn - oa) / da, tb = (mx - oa) / da;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}
// returns distance to first hit (boxes + terrain) up to max; sets lastHit info
export const hitInfo = { box: null, terrain: false, normal: new THREE.Vector3() };
export function raycast(o, d, max = 300, { terrain = true, skipGhost = true } = {}) {
  let best = max; hitInfo.box = null; hitInfo.terrain = false;
  // DDA over grid cells
  stamp++;
  let x = o.x, z = o.z;
  let i = Math.floor((x - ORIGIN) / CELL), j = Math.floor((z - ORIGIN) / CELL);
  const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
  const dtx = Math.abs(d.x) > 1e-9 ? CELL / Math.abs(d.x) : Infinity, dtz = Math.abs(d.z) > 1e-9 ? CELL / Math.abs(d.z) : Infinity;
  let tx = Math.abs(d.x) > 1e-9 ? ((sx > 0 ? (i + 1) * CELL + ORIGIN - x : x - (i * CELL + ORIGIN)) / Math.abs(d.x)) : Infinity;
  let tz = Math.abs(d.z) > 1e-9 ? ((sz > 0 ? (j + 1) * CELL + ORIGIN - z : z - (j * CELL + ORIGIN)) / Math.abs(d.z)) : Infinity;
  let t = 0;
  for (let k = 0; k < 200 && t < best; k++) {
    if (i >= 0 && j >= 0 && i < N && j < N) {
      for (const b of grid[j * N + i]) {
        if (b._s === stamp || (skipGhost && (b.ghost || b.noShot))) continue;
        b._s = stamp;
        const h = rayBox(o, d, b, best);
        if (h >= 0 && h < best) { best = h; hitInfo.box = b; }
      }
    }
    if (tx < tz) { t = tx; tx += dtx; i += sx; } else { t = tz; tz += dtz; j += sz; }
  }
  if (terrain) {
    // march terrain
    const step = 1.2; let prev = 0, prevAbove = o.y - ground(o.x, o.z);
    if (prevAbove > -0.05) {
      for (let s = step; s <= best + step; s += step) {
        const tt = Math.min(s, best);
        const px = o.x + d.x * tt, py = o.y + d.y * tt, pz = o.z + d.z * tt;
        const above = py - ground(px, pz);
        if (above < 0) {
          let a = prev, bb = tt;
          for (let q = 0; q < 6; q++) { const m = (a + bb) / 2; if (o.y + d.y * m - ground(o.x + d.x * m, o.z + d.z * m) < 0) bb = m; else a = m; }
          if (bb < best) { best = bb; hitInfo.box = null; hitInfo.terrain = true; }
          break;
        }
        prev = tt; prevAbove = above;
        if (tt >= best) break;
      }
    }
  }
  if (hitInfo.box) {
    const p = _inv.copy(d).multiplyScalar(best).add(o), b = hitInfo.box, e = 0.02;
    hitInfo.normal.set(Math.abs(p.x - b.minX) < e ? -1 : Math.abs(p.x - b.maxX) < e ? 1 : 0, Math.abs(p.y - b.y0) < e ? -1 : Math.abs(p.y - b.y1) < e ? 1 : 0, Math.abs(p.z - b.minZ) < e ? -1 : Math.abs(p.z - b.maxZ) < e ? 1 : 0);
    if (hitInfo.normal.lengthSq() === 0) hitInfo.normal.set(0, 1, 0); else hitInfo.normal.normalize();
  } else if (hitInfo.terrain) hitInfo.normal.set(0, 1, 0);
  return best;
}
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
export function lineOfSight(ax, ay, az, bx, by, bz) {
  _o.set(ax, ay, az); _d.set(bx - ax, by - ay, bz - az);
  const len = _d.length(); if (len < 0.01) return true;
  _d.divideScalar(len);
  return raycast(_o, _d, len) >= len - 0.05;
}
