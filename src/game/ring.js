// The ring: phases, closing, damage outside, and a Bpex energy wall.
import * as THREE from 'three';
import { G, toast, banner } from './state.js';
import { RING, RING_DPS } from './defs.js';
import { damage } from './combat.js';
import { freeAt } from '../world/collision.js';
import { lerp } from '../core/math.js';

const WALL_VS = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WALL_FS = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
uniform float uTime, uR, uOpacity; uniform vec3 uCam;
float hexDist(vec2 p){ p = abs(p); return max(dot(p, normalize(vec2(1., 1.73205))), p.x); }
float hexGrid(vec2 uv){
  vec2 r = vec2(1., 1.73205), h = r * .5;
  vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float d = .5 - hexDist(gv);
  return 1. - smoothstep(.02, .07, d);
}
void main(){
  float ang = vUv.x * 6.2831853;
  vec2 p = vec2(ang * uR * .14, vW.y * .14);
  float hex = hexGrid(p + vec2(0., -uTime * .28));
  float scan = .5 + .5 * sin(vW.y * .35 - uTime * 3.5);
  float dist = length(uCam.xz - vW.xz);
  float near = smoothstep(140., 12., dist);
  // crisp Bpex orange-red ground burn + clean fading plasma curtain (no noisy sky streaks!)
  float groundBurn = exp(-max(vW.y, 0.) * .42) * 1.8;
  float hFade = (1. - smoothstep(18., 95., vW.y));
  vec3 c1 = vec3(1.0, .24, .05), c2 = vec3(1.0, .62, .22);
  vec3 col = mix(c1, c2, groundBurn * .5 + hex * .4);
  float energy = groundBurn + (.10 + hex * (.28 + .18 * scan)) * hFade;
  float a = clamp(energy, 0., .92) * uOpacity * (.12 + near * .88);
  gl_FragColor = vec4(col * 2.4 * a, a);
}`;

export function initRing() {
  if (!G.ringMesh) {
    const geo = new THREE.CylinderGeometry(1, 1, 160, 128, 1, true);
    geo.translate(0, 70, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: WALL_VS, fragmentShader: WALL_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: { value: 0 }, uR: { value: 180 }, uOpacity: { value: 1 }, uCam: { value: new THREE.Vector3() } },
    });
    G.ringMesh = new THREE.Mesh(geo, mat);
    G.ringMesh.frustumCulled = false;
    G.ringMesh.renderOrder = 30;
    G.E.scene.add(G.ringMesh);
  }
  G.ringMesh.visible = true;
  G.ring = { x: 0, z: 0, r: 180, index: 0, closing: false, start: 0, end: 0 };
  nextRing();
}

function nextRing() {
  const R = G.ring, ph = RING[R.index];
  if (!ph) { R.end = Infinity; R.closing = false; R.tx = R.x; R.tz = R.z; R.tr = R.r; return; }
  const a = Math.random() * Math.PI * 2, off = (R.r - ph[0]) * 0.47;
  let x = R.x + Math.sin(a) * off, z = R.z + Math.cos(a) * off;
  for (let i = 0; i < 60 && !freeAt(x, z, 1.45); i++) { const b = Math.random() * Math.PI * 2, l = Math.random() * off * 1.45; x = R.x + Math.sin(b) * l; z = R.z + Math.cos(b) * l; }
  if (!freeAt(x, z, 1.45)) { x = R.x; z = R.z; }
  Object.assign(R, { tx: x, tz: z, tr: ph[0], ox: R.x, oz: R.z, or: R.r, closing: false, end: G.t + ph[1] });
}

export function updateRing(dt) {
  const R = G.ring;
  if (G.t >= R.end) {
    if (R.closing) { R.x = R.tx; R.z = R.tz; R.r = R.tr; R.index++; nextRing(); if (R.r <= 0.5) banner('最终决战', '全域持续掉血', 3.5); }
    else {
      R.closing = true; R.start = G.t; R.end = G.t + RING[R.index][2];
      banner('信号圈正在收缩', `第 ${R.index + 1} 轮  ·  ${RING[R.index][2]} 秒`, 3.2, '#e8452a');
      G.A?.ringClosing();
    }
  }
  if (R.closing) {
    const k = (G.t - R.start) / (R.end - R.start);
    R.x = lerp(R.ox, R.tx, k); R.z = lerp(R.oz, R.tz, k); R.r = lerp(R.or, R.tr, k);
  }
  // visuals
  const m = G.ringMesh, cam = G.E.camera;
  m.position.set(R.x, 0, R.z);
  m.scale.set(Math.max(0.01, R.r), 1, Math.max(0.01, R.r));
  m.material.uniforms.uTime.value += dt;
  m.material.uniforms.uR.value = Math.max(1, R.r);
  m.material.uniforms.uCam.value.copy(cam.position);
  const P = G.player;
  const eye=G.watch?.unit||P,dRing=Math.hypot(eye.x-R.x,eye.z-R.z);
  m.material.uniforms.uOpacity.value = G.drop?.phase ? 0.55 : Math.max(0.3, Math.min(1, 1 - (R.r - dRing) / 160));
  G.A?.setRingBuzz(Math.max(0, 1 - Math.abs(dRing - R.r) / 25));
  // damage outside (bypasses shields: attacker null)
  R.tick = (R.tick || 0) + dt;
  const dps = RING_DPS[Math.min(R.index, RING_DPS.length - 1)];
  for (const u of G.units) {
    if (!u.alive || u.down || u.air) continue;
    const out = Math.hypot(u.x - R.x, u.z - R.z) > R.r;
    if (out) {
      u.ringAcc = (u.ringAcc || 0) + dps * dt;
      if (u.ringAcc >= 1) { const d = Math.floor(u.ringAcc); u.ringAcc -= d; damage(u, d, null); if (u === P && R.tick > 0.9) { G.A?.ringDamageTick(); R.tick = 0; } }
    }
  }
  P.outside = !G.drop?.phase && dRing > R.r;
}
