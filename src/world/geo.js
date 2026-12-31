import {frame,batch} from './assemblies.js';
// GeoBuilder: accumulate primitive parts with transforms and vertex colors, then merge
// into one mesh per material. The workhorse for buildings, props, weapons and characters.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color();
const cache = new Map();
function cached(key, make) { let g = cache.get(key); if (!g) { g = make(); cache.set(key, g); } return g; }

function prep(g,keepColor,keepUV) {
  // unify attribute layout: position, normal, (no uv), indexed
  let geo = g.clone();
  for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && !(keepColor&&k==='color') && !(keepUV&&k==='uv')) geo.deleteAttribute(k);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.index) {
    const n = geo.attributes.position.count;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  geo.morphAttributes = {};
  return geo;
}

export class GeoBuilder {
  constructor(materials, { skinned = false } = {}) {
    this.M = materials;
    this.skinned = skinned;
    this.bone = 0; // current bone index for skinned builds (rigid binding)
    this.buckets = new Map(); // matKey -> geometries[]
    this.stack = [new THREE.Matrix4()];
    this.tris = 0;
  }
  get top() { return this.stack[this.stack.length - 1]; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(s, s, s));
    this.stack.push(this.top.clone().multiply(_m));
    return this;
  }
  pushMatrix(m) { this.stack.push(this.top.clone().multiply(m)); return this; }
  pop() { this.stack.pop(); return this; }

  add(geo, mat, color, x = 0, y = 0, z = 0, o = {}) {
    const g = prep(geo,o.keepColor,o.keepUV);
    if(frame)g.frame=frame;
    _e.set(o.rx || 0, o.ry || 0, o.rz || 0, o.order || 'YXZ'); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    if (o.q) _m.compose(_p.set(x, y, z), o.q, _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    g.applyMatrix4(this.top.clone().multiply(_m));
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.set(color ?? 0xffffff);
    if (o.vary) { const k = 1 + (Math.random() - 0.5) * o.vary; _c.multiplyScalar(k); }
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    if (o.keepColor && g.attributes.color) { const src = g.attributes.color; for (let i = 0; i < n; i++) { col[i * 3] *= src.getX(i); col[i * 3 + 1] *= src.getY(i); col[i * 3 + 2] *= src.getZ(i); } }
    // optional vertical gradient (fake AO towards the bottom)
    if (o.grad) {
      const pos = g.attributes.position; let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) { lo = Math.min(lo, pos.getY(i)); hi = Math.max(hi, pos.getY(i)); }
      for (let i = 0; i < n; i++) { const t = (pos.getY(i) - lo) / Math.max(hi - lo, 1e-3); const k = 1 - o.grad * (1 - Math.min(1, t * 2.5)); col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (this.skinned) {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      const b = o.bone ?? this.bone;
      for (let i = 0; i < n; i++) { si[i * 4] = b; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    const key = typeof mat === 'string' ? mat : mat.uuid;
    if (!this.buckets.has(key)) this.buckets.set(key, { mat, geos: [] });
    this.buckets.get(key).geos.push(g);
    this.tris += (g.index.count / 3) | 0;
    return g;
  }
  // ---- primitives ----
  box(w, h, d, x, y, z, color, mat = 'paint', o = {}) {
    // Sub-centimetre view-model bevels need a finer profile than the world kit.
    const seg = o.seg || (o.bevel < .01 ? 2 : 1);
    const geo = o.bevel
      ? cached(`rb${w},${h},${d},${o.bevel},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(o.bevel, w / 2.01, h / 2.01, d / 2.01)))
      : cached('box', () => new THREE.BoxGeometry(1, 1, 1));
    if (!o.bevel) o = { ...o, sx: w * (o.sx ?? 1), sy: h * (o.sy ?? 1), sz: d * (o.sz ?? 1) };
    return this.add(geo, mat, color, x, y, z, o);
  }
  // box from min corner-ish convenience: base at y
  slab(w, h, d, x, y0, z, color, mat, o) { return this.box(w, h, d, x, y0 + h / 2, z, color, mat, o); }
  cyl(rt, rb, h, x, y, z, color, mat = 'metal', o = {}) {
    const seg = o.seg || 16;
    const geo = cached(`cy${rt},${rb},${seg},${o.open ? 1 : 0}`, () => new THREE.CylinderGeometry(rt, rb, 1, seg, 1, !!o.open));
    return this.add(geo, mat, color, x, y, z, { ...o, sy: h });
  }
  sphere(r, x, y, z, color, mat = 'paint', o = {}) {
    const geo = cached(`sp${o.seg || 12}`, () => new THREE.SphereGeometry(1, o.seg || 12, Math.max(6, (o.seg || 12) >> 1)));
    return this.add(geo, mat, color, x, y, z, { ...o, sx: r * (o.sx ?? 1), sy: r * (o.sy ?? 1), sz: r * (o.sz ?? 1) });
  }
  torus(r, t, x, y, z, color, mat = 'metal', o = {}) {
    const geo = cached(`to${r},${t},${o.arc || 6.283}`, () => new THREE.TorusGeometry(r, t, 8, 24, o.arc || Math.PI * 2));
    return this.add(geo, mat, color, x, y, z, o);
  }
  // cylinder between two points
  rod(a, b, r, color, mat = 'metal', seg = 8) {
    const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const geo = cached(`rod${seg}`, () => new THREE.CylinderGeometry(1, 1, 1, seg, 1, true));
    return this.add(geo, mat, color, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, { q, sx: r, sy: len, sz: r });
  }
  // extruded 2D profile (points in XY), depth along Z, centered
  extrude(pts, depth, x, y, z, color, mat = 'gun', o = {}) {
    const key = 'ex' + JSON.stringify(pts) + depth + (o.bevel || 0);
    const geo = cached(key, () => {
      const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
      if (o.holes) for (const h of o.holes) sh.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
      const b = o.bevel ?? Math.min(depth * 0.18, 0.004);
      const g = new THREE.ExtrudeGeometry(sh, { depth: depth - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: o.bevelSeg || 2, curveSegments: 6 });
      g.translate(0, 0, -(depth - b * 2) / 2);
      return g;
    });
    return this.add(geo, mat, color, x, y, z, o);
  }
  lathe(pts, x, y, z, color, mat = 'metal', o = {}) {
    const key = 'la' + JSON.stringify(pts) + (o.seg || 16);
    const geo = cached(key, () => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), o.seg || 16));
    return this.add(geo, mat, color, x, y, z, o);
  }
  geo(g, x, y, z, color, mat, o) { return this.add(g, mat, color, x, y, z, o); }

  // ---- output ----
  build({ shadow = true, receive = true, name = '' } = {}) {
    const group = new THREE.Group();
    group.name = name;
    for (const { mat, geos } of this.buckets.values()) {
      if (!geos.length) continue;
      const material = typeof mat === 'string' ? this.resolve(mat) : mat;
      // merge in chunks to stay within index limits comfortably
      const merged = mergeGeometries(geos, false);
      batch(merged,geos,material);
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = shadow && !material.transparent && !material.isMeshBasicMaterial;
      mesh.receiveShadow = receive && !material.isMeshBasicMaterial;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
  // Skinned output: one SkinnedMesh per material sharing the given skeleton.
  // Parts must be authored in bind pose (world space of the rig at rest).
  buildSkinned(skeleton, rootBone, { shadow = true } = {}) {
    const group = new THREE.Group();
    group.add(rootBone);
    for (const { mat, geos } of this.buckets.values()) {
      if (!geos.length) continue;
      const material = typeof mat === 'string' ? this.resolve(mat) : mat;
      const merged = mergeGeometries(geos, false);
      merged.computeBoundingSphere();
      const mesh = new THREE.SkinnedMesh(merged, material);
      mesh.bind(skeleton);
      mesh.castShadow = shadow && !material.isMeshBasicMaterial;
      mesh.receiveShadow = !material.isMeshBasicMaterial;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
  resolve(key) {
    if (key.startsWith('glow:')) { const [, hex, k] = key.split(':'); return this.M.glow(parseInt(hex, 16), parseFloat(k || 4)); }
    const m = this.M[key];
    if (!m) throw new Error('unknown material ' + key);
    return m;
  }
}
