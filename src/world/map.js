// Red Sand Canyon (赤砂峡谷) layout: plans flattening, builds terrain, structures, nature and
// registers collision, loot spots, jump pads and animated objects.
import * as THREE from 'three';
import { makeRng, hypot } from '../core/math.js';
import { flatten, heightAt, buildTerrain, bakeTerrainAO, roadDist, ROAD_R } from './terrain.js';
import { GeoBuilder } from './geo.js';
import { Decals } from './decals.js';
import { boxes, buildHeightCache, freeAt, addBox } from './collision.js';
import * as S from './structures.js';
import { mesaGeometry, boulderGeometry, canyonGeometry, farMountains, buildVegetation, buildDustMotes } from './nature.js';

const PI = Math.PI;

export const MAP = {
  loot: [], pads: [], rotors: [], beacons: [], spawnSquads: [], windMats: [], footprints: [], names: [],
};

// ---- static layout data (from the original design, mirrored per quadrant) ----
const QUAD_BUILDINGS = [[28, 24, 14, 10, 6.8], [46, 8, 10, 12, 5], [12, 48, 11, 9, 5.5]];
const QUAD_CONTAINERS = [[14, 15, false], [35, 41, false], [49, 30, true], [28, 5, false]];
const QUAD_CRATES = [[19, 28, 1.56, 2.1], [18, 31.2, 2.2, 2.1], [26, 33, 1.3, 2.1], [5.9, 22, 1.4, 2.6], [8, 21, 2.65, 2.1], [7, 36, 1.45, 3.1], [36, 13, 1.56, 2.1], [37, 15.2, 2.75, 2.1], [52, 20, 1.3, 3], [14, 7, 1.38, 2.9], [43, 39, 1.56, 2.1]];
const QUAD_LOOT = [[17, 23], [31, 36], [45, 19], [9, 11], [27, 15], [10, 40], [36, 6]];
const TURBINES = [[-76, -43], [52, -75], [74, 37], [-42, 79], [-9, -87], [84, -17]];
const BILLBOARDS = [[-31, 28], [29, -29], [-56, -33], [46, 45], [-32, -48]];
const ROCKS = [[-17, 39, 7, 7], [22, 22, 6, 5], [38, -21, 8, 7], [-38, -14, 7, 10], [18, -34, 8, 9], [-16, -8, 6, 6], [-28, -37, 8, 8], [-5, 26, 4, 3], [5, -19, 4, 4], [8, 62, 6, 6], [-55, 32, 7, 11], [51, 21, 6, 7]];
const SETTLEMENT_NAMES = ['南谷聚落', '断桥补给点', '赤岩矿场', '东崖仓库', '日落营地', '风蚀台地', '北岭哨站', '沙丘中转站', '红杉检查站', '西坡雷达站', '枯井哨所', '锈铁工坊'];

function overlaps(x, z, r) {
  return MAP.footprints.some((f) => hypot(f.x - x, f.z - z) < f.r + r);
}
function footprint(x, z, r) { MAP.footprints.push({ x, z, r }); }
function minH(x, z, r) { let m = heightAt(x, z); for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return m; }

export function planMap() {
  // core plaza is flat by construction; settlements get flattened pads
  for (let k = 0; k < 12; k++) {
    const a = (k * 2 * PI) / 12;
    const bx = Math.round(122 * Math.sin(a)), bz = Math.round(122 * Math.cos(a));
    flatten(bx, bz, 25, 16);
    footprint(bx, bz, 26);
  }
  for (let e = -1; e <= 1; e += 2) for (let t = -1; t <= 1; t += 2) footprint(32 * e, 26 * t, 30);
  footprint(0, 0, 16);
}

export function buildMap(E, onProgress = () => {}) {
  const M = E.M, scene = E.scene;
  const R = makeRng(4242);
  planMap();
  const terrain = buildTerrain(M);
  scene.add(terrain);
  buildHeightCache();
  onProgress(0.25);
  const D = new Decals();
  const clusters = [];
  const newW = () => { const W = { B: new GeoBuilder(M), D, loot: MAP.loot, pads: MAP.pads, beacons: MAP.beacons }; clusters.push(W); return W; };

  // ---- central relay + plaza ----
  {
    const W = newW();
    const y = heightAt(0, 0);
    W.B.box(30, 0.5, 30, 0, y - 0.18, 0, 0x8e8a82, 'concrete');
    W.B.box(30.4, 0.12, 0.25, 0, y + 0.08, 15.1, 0x5a5650, 'concrete');
    for (const s of [-1, 1]) for (let i = -3; i <= 3; i++) W.B.box(0.5, 0.02, 3, i * 4, y + 0.08, s * 11, 0xe0d8c0, 'paint');
    S.relay(W, y);
    for (const [x, z, ry] of [[-11, 9, 0], [11, -9, 0], [-12, -10, PI / 2], [12, 10, PI / 2]]) S.barrier(W, x, z, y + 0.07, ry);
    S.crate(W, 3, 9, y + 0.07, 1.4, 2); S.crate(W, -3.5, -9.5, y + 0.07, 1.6, 2.2); S.barrels(W, 9.5, 4, y + 0.07, 3); S.barrels(W, -9, -4, y + 0.07, 2);
    MAP.loot.push({ x: 4, y: y + 0.07, z: -4 }, { x: -4, y: y + 0.07, z: 4 });
    MAP.names.push({ x: 0, z: 0, name: '中央中继站' });
  }
  onProgress(0.35);
  // ---- quadrant core ----
  let n = 0;
  for (let e = -1; e <= 1; e += 2) for (let t = -1; t <= 1; t += 2) {
    n++;
    const W = newW();
    const accent = n % 2 ? S.PAL.rust : S.PAL.ochre;
    const wall = [S.PAL.offwhite, 0xd6d0c2, 0xc9ccc6, 0xdcd4c4][n - 1];
    QUAD_BUILDINGS.forEach(([x, z, w, d, h], i) => {
      S.building(W, x * e, z * t, heightAt(x * e, z * t), w, d, h, { accent, wall, num: n * 10 + i, doors: i === 1 ? ['E', 'W'] : ['S', 'N'], logo: i === 0 });
    });
    for (const [x, z, ax] of QUAD_CONTAINERS) S.container(W, x * e, z * t, heightAt(x * e, z * t), ax);
    // stacked container next to the big building for verticality
    S.container(W, 35 * e, 41 * t, heightAt(35 * e, 41 * t) + 2.9, false, null);
    for (const [x, z, h, s] of QUAD_CRATES) S.crate(W, x * e, z * t, heightAt(x * e, z * t), h, s);
    S.tower(W, 58 * e, 17 * t, heightAt(58 * e, 17 * t), 12, { accent, label: 'RELAY ' + n });
    for (const [x, z] of QUAD_LOOT) MAP.loot.push({ x: x * e, y: heightAt(x * e, z * t), z: z * t });
    S.jumpPad(W, 22 * e, 36 * t, heightAt(22 * e, 36 * t));
    // extra cover
    S.barrier(W, 20 * e, 12 * t, heightAt(20 * e, 12 * t), 0);
    S.barrier(W, 40 * e, 26 * t, heightAt(40 * e, 26 * t), PI / 2);
    S.barrels(W, 31 * e, 18 * t, heightAt(31 * e, 18 * t), 3);
    S.barrels(W, 16 * e, 40 * t, heightAt(16 * e, 40 * t), 2);
    // cables from relay to quadrant towers
    const relayTop = new THREE.Vector3(7 * e, heightAt(0, 0) + 21, 0);
    const tw = new THREE.Vector3(58 * e, heightAt(58 * e, 17 * t) + 12.5, 17 * t);
    S.cable(W, relayTop, tw, 5, 0.05);
  }
  MAP.names.push({ x: 32, z: -26, name: '东北街区' }, { x: -32, z: -26, name: '西北街区' }, { x: 32, z: 26, name: '东南街区' }, { x: -32, z: 26, name: '西南街区' });
  onProgress(0.5);
  // ---- outer settlements ----
  for (let k = 0; k < 12; k++) {
    const W = newW();
    const a = (k * 2 * PI) / 12;
    const bx = Math.round(122 * Math.sin(a)), bz = Math.round(122 * Math.cos(a));
    const gy = (x, z) => heightAt(x, z);
    const accent = [S.PAL.rust, S.PAL.ochre, S.PAL.teal][k % 3];
    S.building(W, bx - 10, bz + 5, gy(bx - 10, bz + 5), 12, 9, 6, { accent, wall: k % 2 ? 0xd8d2c6 : 0xcfd2cc, num: 100 + k, doors: ['S', 'N'] });
    S.container(W, bx + 9, bz - 4, gy(bx + 9, bz - 4), false, 0x597876);
    S.container(W, bx + 12.2, bz - 4, gy(bx + 12.2, bz - 4), false);
    S.crate(W, bx - 1, bz - 13, gy(bx - 1, bz - 13), 1.56, 2.1);
    S.crate(W, bx + 5, bz + 8, gy(bx + 5, bz + 8), 1.4, 3);
    S.tower(W, bx + 16, bz + 15, gy(bx + 16, bz + 15), 14, { accent, label: 'OUTPOST ' + (k + 1) });
    S.barrier(W, bx + 2, bz - 6, gy(bx + 2, bz - 6), PI / 2);
    S.barrels(W, bx - 3, bz + 12, gy(bx - 3, bz + 12), 3);
    if (k % 2 === 0) S.jumpPad(W, bx - 2, bz + 1, gy(bx - 2, bz + 1));
    MAP.loot.push({ x: bx + 5, y: gy(bx + 5, bz + 1), z: bz + 1 }, { x: bx - 5, y: gy(bx - 5, bz - 4), z: bz - 4 });
    MAP.names.push({ x: bx, z: bz, name: SETTLEMENT_NAMES[k] });
    // rock outcrop
    const rx = bx - 20, rz = bz - 17, rh = R.range(7, 17);
    const g = mesaGeometry(5.2, rh, k * 3.1, { radial: 30, vseg: 18 });
    W.B.geo(g, rx, gy(rx, rz), rz, 0xffffff, 'rock', { keepColor: true, ry: R() * 6 });
    addBox(rx - 4.5, rz - 4.5, rx + 4.5, rz + 4.5, gy(rx, rz) - 1, gy(rx, rz) + rh, { kind: 'rock' });
    footprint(rx, rz, 8);
  }
  onProgress(0.62);
  // ---- landmarks ----
  {
    const W = newW();
    for (const [x, z] of TURBINES) {
      const h = R.range(24, 34);
      MAP.rotors.push(S.turbine(W, x, z, heightAt(x, z), h, M, GeoBuilder));
      footprint(x, z, 4);
    }
    BILLBOARDS.forEach(([x, z], i) => { S.billboard(W, x, z, heightAt(x, z), i % 2 ? PI / 2 : 0); footprint(x, z, 5); });
    for (let k = 0; k < 4; k++) {
      const a = (k * PI) / 2 + 0.32, x = Math.cos(a) * 65, z = Math.sin(a) * 65;
      S.mast(W, x, z, heightAt(x, z), 42); footprint(x, z, 3);
    }
    // power poles along roads
    const poleTops = [];
    for (let i = -150; i <= 150; i += 30) {
      if (Math.abs(i) < 25) continue;
      for (const [px, pz, ry] of [[i, 7, 0], [7, i, PI / 2]]) {
        if (overlaps(px, pz, 2)) { poleTops.push(null); continue; }
        poleTops.push({ key: ry, tops: S.pole(W, px, pz, heightAt(px, pz), ry) });
      }
    }
    for (let i = 0; i + 2 < poleTops.length; i++) {
      const a = poleTops[i], b = poleTops[i + 2];
      if (!a || !b || a.key !== b.key) continue;
      for (let k = 0; k < 3; k++) if (a.tops[k].distanceTo(b.tops[k]) < 34) S.cable(W, a.tops[k], b.tops[k], 1.6, 0.018);
    }
  }
  onProgress(0.7);
  // ---- rocks: cover rocks + mesas + boulders ----
  {
    const W = newW();
    for (const [x, z, s, h] of ROCKS) {
      if (overlaps(x, z, s * 0.6)) continue;
      const g = mesaGeometry(s * 0.62, h, x * 0.37 + z, { radial: 28, vseg: 16, terraces: 3 });
      W.B.geo(g, x, heightAt(x, z), z, 0xffffff, 'rock', { keepColor: true, ry: x + z });
      addBox(x - s / 2, z - s / 2, x + s / 2, z + s / 2, heightAt(x, z) - 1, heightAt(x, z) + h, { kind: 'rock' });
      footprint(x, z, s * 0.7);
    }
    const W2 = newW();
    for (let k = 0; k < 20; k++) {
      const a = (k + 0.49) * (2 * PI) / 20, r = k % 2 ? 94 : 148;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (overlaps(x, z, 9)) continue;
      const h = R.range(14, 33), rad = R.range(5.2, 7.2);
      const g = mesaGeometry(rad, h, k * 1.7 + 0.3, { radial: 44, vseg: 28 });
      (k % 2 ? W : W2).B.geo(g, x, heightAt(x, z) - 0.5, z, 0xffffff, 'rock', { keepColor: true, ry: k });
      addBox(x - rad * 0.95, z - rad * 0.95, x + rad * 0.95, z + rad * 0.95, heightAt(x, z) - 1, heightAt(x, z) + h, { kind: 'rock' });
      footprint(x, z, rad + 2);
    }
    // boulders
    const bgeo = [0, 1, 2, 3, 4].map((i) => boulderGeometry(1, i * 5.3 + 1));
    for (let i = 0; i < 160; i++) {
      const x = R.range(-168, 168), z = R.range(-168, 168);
      if (hypot(x, z) > 172 || overlaps(x, z, 2) || roadDist(x, z) < 5) continue;
      const s = Math.pow(R(), 2.2) * 2.2 + 0.35;
      const WW = x > 0 ? W : W2;
      WW.B.geo(bgeo[i % 5], x, heightAt(x, z), z, 0xffffff, 'rock', { keepColor: true, ry: R() * 6, sx: s, sy: s * R.range(0.7, 1.2), sz: s * R.range(0.8, 1.3) });
      if (s > 1.0) addBox(x - s * 0.8, z - s * 0.8, x + s * 0.8, z + s * 0.8, heightAt(x, z) - 0.5, heightAt(x, z) + s * 0.55, { kind: 'rock', noAO: true });
    }
  }
  onProgress(0.8);
  // ---- canyon walls & far mountains ----
  {
    const cg = canyonGeometry(214, 7);
    const wall = new THREE.Mesh(cg, M.rock);
    wall.receiveShadow = true; wall.castShadow = true;
    scene.add(wall);
    // rock spires in front of the wall for depth
    const W = newW();
    for (let k = 0; k < 46; k++) {
      const a = (k / 46) * PI * 2 + R() * 0.08, r = R.range(184, 205);
      const x = Math.cos(a) * r, z = Math.sin(a) * r, h = R.range(18, 58), rad = R.range(5, 13);
      W.B.geo(mesaGeometry(rad, h, k * 2.3, { radial: 40, vseg: 26, terraces: 4 }), x, minH(x, z, rad * 1.4) - 1.5, z, 0xffffff, 'rock', { keepColor: true, ry: R() * 6 });
    }
    const fm = new THREE.Mesh(farMountains(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    scene.add(fm);
  }
  onProgress(0.88);
  // ---- vegetation ----
  {
    const spots = { grass: [], shrubs: [], trees: [] };
    for (let i = 0; i < 5200; i++) {
      const x = R.range(-175, 175), z = R.range(-175, 175);
      if (hypot(x, z) > 176 || roadDist(x, z) < 3.2) continue;
      if (!freeAt(x, z, 1.2)) continue;
      if (Math.abs(x) < 15 && Math.abs(z) < 15) continue;
      const clump = Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.021 + z * 0.03);
      if (clump < -0.2 && R() < 0.7) continue;
      const y = heightAt(x, z);
      const kind = R();
      if (kind < 0.86) spots.grass.push({ x, y, z, r: R() * 6, s: R.range(0.6, 1.4), h: R() });
      else if (kind < 0.985) spots.shrubs.push({ x, y, z, r: R() * 6, s: R.range(0.6, 1.3), h: R() });
      else if (freeAt(x, z, 3) && !overlaps(x, z, 3)) spots.trees.push({ x, y, z, r: R() * 6, s: R.range(0.8, 1.35), h: R(), v: (R() * 3) | 0 });
    }
    // extra grass around buildings' bases & rocks
    const veg = buildVegetation(E, spots);
    scene.add(veg);
    MAP.windMats.push(...veg.userData.windMats);
    const motes = buildDustMotes(260);
    scene.add(motes);
    MAP.windMats.push({ userData: { wind: motes.userData.wind } });
  }
  // ---- finalize ----
  for (const W of clusters) {
    const g = W.B.build();
    scene.add(g);
  }
  scene.add(D.build());
  for (const r of MAP.rotors) scene.add(r);
  bakeTerrainAO(terrain, boxes);
  MAP.terrain = terrain;
  onProgress(1);
  return MAP;
}
