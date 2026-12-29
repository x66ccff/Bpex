// World-space VFX: tracers, sparks, billboard particles (smoke, dust, flashes, shield hexes), lights.
import * as THREE from 'three';

const PVS = /* glsl */ `
attribute vec3 iPos; attribute vec4 iCol; attribute vec3 iData; // size, rotation, type
varying vec4 vCol; varying vec2 vUv; varying float vType;
void main(){
  vCol = iCol; vUv = uv; vType = iData.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.);
  float c = cos(iData.y), s = sin(iData.y);
  vec2 p = mat2(c, -s, s, c) * (position.xy * iData.x);
  mv.xy += p;
  gl_Position = projectionMatrix * mv;
}`;
const PFS = /* glsl */ `
varying vec4 vCol; varying vec2 vUv; varying float vType;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f); return mix(mix(h12(i), h12(i + vec2(1,0)), u.x), mix(h12(i + vec2(0,1)), h12(i + vec2(1,1)), u.x), u.y); }
void main(){
  vec2 q = vUv * 2. - 1.; float r = length(q);
  float a = 0.;
  if (vType < .5) { a = exp(-r * r * 3.5) * (1. - smoothstep(.85, 1., r)); }                 // soft glow
  else if (vType < 1.5) {                                                                     // muzzle star
    float ang = atan(q.y, q.x);
    float spikes = pow(abs(cos(ang * 3.)), 18.) * (1. - r) * 1.6;
    a = max(exp(-r * r * 9.) * 1.4, spikes) * (1. - smoothstep(.9, 1., r));
  } else if (vType < 2.5) {                                                                   // shield hex burst
    vec2 g = q * 4.; vec2 hq = vec2(g.x * 1.1547, g.y + g.x * .57735);
    vec2 cell = fract(hq) - .5; float hex = max(abs(cell.x), abs(cell.y));
    a = smoothstep(.36, .48, hex) * (1. - smoothstep(.55, 1., r)) * 1.4 + exp(-r * r * 6.) * .6;
  } else if (vType < 3.5) {                                                                   // smoke / dust
    float n = n2(q * 2.5 + vCol.a * 7.) * .6 + n2(q * 5. + 3.) * .4;
    a = smoothstep(1., .2, r + (n - .5) * .5) * .9;
  } else {                                                                                    // hard spark dot
    a = smoothstep(1., .3, r);
  }
  gl_FragColor = vec4(vCol.rgb * a, a * clamp(vCol.a, 0., 1.));
}`;

class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.data = new Float32Array(max * 3);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(this.data, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iData', this.aData);
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    if (additive) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; }
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 20 : 10;
    scene.add(this.mesh);
    this.list = [];
  }
  spawn(p) { if (this.list.length < this.max) this.list.push(p); else this.list[(Math.random() * this.max) | 0] = p; return p; }
  update(dt) {
    let k = 0;
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const t = p.age / p.life;
      p.vy -= (p.g || 0) * dt;
      const drag = p.drag ? Math.exp(-p.drag * dt) : 1;
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const size = p.s0 + (p.s1 - p.s0) * (p.grow ? 1 - (1 - t) * (1 - t) : t);
      const fade = p.fadeIn ? Math.min(1, t / p.fadeIn) * (1 - t) : (1 - t) * (1 - t * (p.ease ?? 0));
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      this.col[k * 4] = p.r * fade; this.col[k * 4 + 1] = p.gg * fade; this.col[k * 4 + 2] = p.b * fade; this.col[k * 4 + 3] = (p.a ?? 1) * fade;
      this.data[k * 3] = size; this.data[k * 3 + 1] = p.rot + (p.spin || 0) * p.age; this.data[k * 3 + 2] = p.type;
      L[k] = p; k++;
    }
    L.length = k; this.n = k;
    this.mesh.geometry.instanceCount = k;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aData.needsUpdate = true;
    this.aPos.clearUpdateRanges(); this.aPos.addUpdateRange(0, k * 3);
    this.aCol.clearUpdateRanges(); this.aCol.addUpdateRange(0, k * 4);
    this.aData.clearUpdateRanges(); this.aData.addUpdateRange(0, k * 3);
  }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Particles(scene, 3000, true);
    this.alpha = new Particles(scene, 1500, false);
    // tracers: instanced thin boxes
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, 0.5);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.tracers = new THREE.InstancedMesh(tg, this.tracerMat, 256);
    this.tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracers.setColorAt(0, new THREE.Color());
    this.tracers.frustumCulled = false; this.tracers.count = 0;
    scene.add(this.tracers);
    this.tlist = [];
    this.lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa050, 0, 14, 2); l.castShadow = false; scene.add(l); return { l, t: 0, life: 0.1, i: 0 }; });
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3(); this._c = new THREE.Color();
  }
  P(o) {
    return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0.3, s0: 0.2, s1: 0.4, r: 1, gg: 1, b: 1, a: 1, rot: Math.random() * 6.28, type: 0, ...o };
  }
  tracer(a, b, color = 0xffd9a0, width = 0.025, life = 0.06, intensity = 6) {
    this.tlist.push({ a: a.clone(), b: b.clone(), c: new THREE.Color(color).multiplyScalar(intensity), w: width, life, age: 0 });
    if (this.tlist.length > 256) this.tlist.shift();
  }
  light(p, color = 0xffa050, intensity = 40, life = 0.08, range = 12) {
    const L = this.lights.reduce((a, b) => (a.t < b.t ? a : b));
    L.l.position.copy(p); L.l.color.set(color); L.l.distance = range; L.i = intensity; L.t = life; L.life = life;
  }
  muzzle(p, dir, color = [1, 0.62, 0.3], scale = 1) {
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, life: 0.05, s0: 0.55 * scale, s1: 0.75 * scale, r: color[0] * 9, gg: color[1] * 9, b: color[2] * 9, type: 1 }));
    this.add.spawn(this.P({ x: p.x + dir.x * 0.25, y: p.y + dir.y * 0.25, z: p.z + dir.z * 0.25, life: 0.04, s0: 0.35 * scale, s1: 0.2, r: 8, gg: 5, b: 2.5, type: 0 }));
  }
  impact(p, n, kind = 'sand') {
    const col = kind === 'metal' ? [1, 0.75, 0.45] : kind === 'flesh' ? [1, 0.5, 0.25] : [1, 0.82, 0.55];
    for (let i = 0; i < (kind === 'metal' ? 7 : 4); i++) {
      const v = this._v.set(n.x + (Math.random() - 0.5) * 1.6, n.y + Math.random() * 0.9, n.z + (Math.random() - 0.5) * 1.6).normalize().multiplyScalar(3 + Math.random() * 6);
      this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, g: 14, drag: 1.5, life: 0.18 + Math.random() * 0.25, s0: 0.05, s1: 0.02, r: col[0] * 6, gg: col[1] * 6, b: col[2] * 6, type: 4 }));
    }
    if (kind !== 'flesh') {
      const dust = kind === 'sand' ? [0.62, 0.46, 0.32] : [0.55, 0.53, 0.5];
      for (let i = 0; i < 2; i++) this.alpha.spawn(this.P({ x: p.x + n.x * 0.1, y: p.y + n.y * 0.1, z: p.z + n.z * 0.1, vx: n.x * 1.2 + (Math.random() - 0.5), vy: n.y * 1.2 + Math.random() * 0.8, vz: n.z * 1.2 + (Math.random() - 0.5), drag: 3, life: 0.7 + Math.random() * 0.5, s0: 0.15, s1: 0.9 + Math.random() * 0.5, grow: true, r: dust[0], gg: dust[1], b: dust[2], a: 0.55, type: 3 }));
    }
  }
  shieldHit(p, color) {
    const c = this._c.set(color);
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, life: 0.22, s0: 0.4, s1: 1.0, grow: true, r: c.r * 5, gg: c.g * 5, b: c.b * 5, type: 2 }));
    for (let i = 0; i < 5; i++) this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 6, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 6, g: 9, life: 0.3, s0: 0.05, s1: 0.02, r: c.r * 7, gg: c.g * 7, b: c.b * 7, type: 4 }));
  }
  fleshHit(p) {
    for (let i = 0; i < 6; i++) this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 5, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 5, g: 12, life: 0.25, s0: 0.06, s1: 0.02, r: 7, gg: 2.2, b: 0.8, type: 4 }));
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, life: 0.1, s0: 0.25, s1: 0.4, r: 4, gg: 1.2, b: 0.4, type: 0 }));
  }
  explosion(p) {
    this.light(p, 0xff9a40, 260, 0.25, 22);
    for (let i = 0; i < 18; i++) {
      const v = this._v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 7);
      this.add.spawn(this.P({ x: p.x, y: p.y + 0.4, z: p.z, vx: v.x, vy: v.y, vz: v.z, drag: 4, life: 0.35 + Math.random() * 0.3, s0: 1.2, s1: 3.2, grow: true, r: 9, gg: 4, b: 1.4, type: 0 }));
    }
    for (let i = 0; i < 26; i++) {
      const v = this._v.set(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).normalize().multiplyScalar(8 + Math.random() * 14);
      this.add.spawn(this.P({ x: p.x, y: p.y + 0.3, z: p.z, vx: v.x, vy: v.y, vz: v.z, g: 16, drag: 1, life: 0.4 + Math.random() * 0.6, s0: 0.09, s1: 0.03, r: 9, gg: 5, b: 2, type: 4 }));
    }
    for (let i = 0; i < 14; i++) {
      const v = this._v.set(Math.random() - 0.5, Math.random() * 0.7 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 3);
      this.alpha.spawn(this.P({ x: p.x, y: p.y + 0.6, z: p.z, vx: v.x, vy: v.y, vz: v.z, drag: 1.4, life: 2.5 + Math.random() * 1.5, s0: 1.4, s1: 5.5, grow: true, r: 0.22, gg: 0.2, b: 0.19, a: 0.85, type: 3, fadeIn: 0.05 }));
    }
  }
  dust(p, n = 6, color = [0.66, 0.5, 0.36], spread = 2.5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      this.alpha.spawn(this.P({ x: p.x, y: p.y + 0.15, z: p.z, vx: Math.cos(a) * spread, vy: Math.random() * 0.8, vz: Math.sin(a) * spread, drag: 2.2, life: 1 + Math.random() * 0.8, s0: 0.4, s1: 2.2, grow: true, r: color[0], gg: color[1], b: color[2], a: 0.5, type: 3 }));
    }
  }
  trail(p, color, size = 0.6, life = 1.4) {
    this.alpha.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 0.3, vy: 0.2, vz: (Math.random() - 0.5) * 0.3, drag: 1, life, s0: size * 0.6, s1: size * 2.2, grow: true, r: color[0], gg: color[1], b: color[2], a: 0.55, type: 3 }));
  }
  glow(p, color, size = 0.5, life = 0.3, vy = 0) {
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vy, life, s0: size, s1: size * 0.3, r: color[0], gg: color[1], b: color[2], type: 0 }));
  }
  update(dt) {
    this.add.update(dt); this.alpha.update(dt);
    // tracers
    let k = 0;
    const m = this._m, q = this._q, s = this._s;
    const L = this.tlist;
    for (let i = 0; i < L.length; i++) {
      const t = L[i]; t.age += dt;
      if (t.age >= t.life) continue;
      const f = 1 - t.age / t.life;
      const d = this._v.subVectors(t.b, t.a); const len = d.length();
      // travel: segment slides from a to b over life
      const head = Math.min(1, (t.age / t.life) * 1.6 + 0.35), tail = Math.max(0, head - 0.55);
      const p0 = t.a.clone().addScaledVector(d, tail);
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
      m.compose(p0, q, s.set(t.w, t.w, len * (head - tail)));
      this.tracers.setMatrixAt(k, m);
      this.tracers.setColorAt(k, this._c.copy(t.c).multiplyScalar(f));
      L[k] = t; k++;
    }
    L.length = k;
    this.tracers.count = k;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
    for (const L2 of this.lights) {
      if (L2.t > 0) { L2.t -= dt; L2.l.intensity = Math.max(0, L2.t / L2.life) * L2.i; } else L2.l.intensity = 0;
    }
  }
}
