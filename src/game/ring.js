// The ring: phases, closing, damage outside, and a Bpex energy wall.
import * as THREE from 'three';
import { G, toast, banner } from './state.js';
import { RING, RING_DPS } from './defs.js';
import { damage } from './combat.js';
import { freeAt } from '../world/collision.js';
import { lerp } from '../core/math.js';

const WALL_VS = /* glsl */ `
attribute float bed;
varying float foot; varying vec3 clipXY;
varying vec3 vW; varying vec2 vUv;
void main(){ vUv = uv; foot = bed; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; clipXY=gl_Position.xyw; }`;
const WALL_FS = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
varying float foot; varying vec3 clipXY;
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
  float t=uTime;
  float y=max(0.,vW.y-foot),d=length(uCam.xz-vW.xz);
  float close=1.-smoothstep(12.,152.,d);
  float x=(vUv.x-.5)*6.2831853*uR;
  float run=sin(.54*vW.x+.37*vW.z+t*.81);
  float bend=sin(1.74*vW.z-.991*vW.x-t*1.42+.53*run);
  float breakUp=sin(9.1*vW.z+5.6*vW.x+t*2.37+1.5*bend);
  float flow=t*2.81-.72*y+run+1.7*bend;
  float cell=hexGrid(vec2(x*.242,vW.y*.242-t*.059));
  float flare=pow(.5+.5*sin(flow*.37+run*2.9+.21*y),9.);
  float ribbon=.26+.133*run+.071*bend+.027*breakUp;
  float line=1.-smoothstep(.019,.047+fwidth(y),abs(y-ribbon));
  float sheet=exp(-y*(.62+.154*run+.097*bend));
  float climb=.5+.5*sin(flow+breakUp*.19);
  float veins=pow(max(.0,.5+.5*sin(flow*.384+.56*run)),5.)*cell;
  float air=(.054+cell*.196+veins*.327+flare*(.124+.362*cell))*(1.-smoothstep(17.,81.,y));
  float heat=sheet*(.634+climb*.296)+line*.31;
  float reveal=smoothstep(.24,2.42,d);
  float a=min(.923,(heat+air)*(.128+.872*close))*uOpacity*(.213+.787*reveal);
  vec3 col=mix(vec3(1.47,.185,.036),vec3(1.62,.526,.079),climb*.58+veins*.42);
  col+=vec3(1.54,.735,.26)*(line+flare*cell+.29*sheet);
  // Read silhouettes and track a target through a close energy seam.
  vec2 ndc=clipXY.xy/max(.001,clipXY.z);
  a*=.438+.562*smoothstep(.039,.267,length(ndc*vec2(1.56,1.)));
  gl_FragColor=vec4(col*a,a);
}`;

export function initRing() {
  if (!G.ringMesh) {
    const geo = new THREE.CylinderGeometry(1, 1, 160, 768, 1, true);
    geo.translate(0, 70, 0);
    geo.setAttribute('bed',new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count),1));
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
  // Follow the terrain along both rows of the cylinder, including
  // changes to the ground left by a blast. Continue to resample stationary walls after blasts.
  if(!R.nextBed||G.t>=R.nextBed){
    const {bed,position}=m.geometry.attributes,n=bed.count/2;
    for(let j=0;j<n;j++){
      const y=G.groundAt(R.x+position.getX(j)*R.r,R.z+position.getZ(j)*R.r);
      bed.array[j]=bed.array[j+n]=y;
    }
    bed.needsUpdate=true;R.nextBed=G.t+(R.closing?.064:.314);
  }
  m.position.set(R.x, 0, R.z);
  m.scale.set(Math.max(0.01, R.r), 1, Math.max(0.01, R.r));
  m.material.uniforms.uTime.value += dt;
  m.material.uniforms.uR.value = Math.max(1, R.r);
  m.material.uniforms.uCam.value.copy(cam.position);
  const P = G.player;
  const eye=G.watch?.unit||P,dRing=Math.hypot(eye.x-R.x,eye.z-R.z);
  m.material.uniforms.uOpacity.value = G.drop?.phase ? 0.55 : Math.max(0.3, Math.min(1, 1 - (R.r - dRing) / 160));
  const edge=R.r-dRing;
  const pan=((eye.x-R.x)*Math.cos(cam.rotation.y)-(eye.z-R.z)*Math.sin(cam.rotation.y))/Math.max(.01,dRing);
  G.A?.setRingBuzz(Math.max(0,1-Math.abs(edge)/25),pan*.756*Math.tanh(edge*.43));
  // damage outside (bypasses shields: attacker null)
  const unsafe=!G.drop?.phase&&edge<0;
  if(unsafe!==!!P.outside&&P.alive&&!P.air){
    G.A?.ringPass(unsafe);R.tick=0;
  }
  R.tick=(R.tick||0)+dt;
  const dps = RING_DPS[Math.min(R.index, RING_DPS.length - 1)];
  for (const u of G.units) {
    if (!u.alive || u.down || u.air) continue;
    const out = Math.hypot(u.x - R.x, u.z - R.z) > R.r;
    if (out) {
      u.ringAcc = (u.ringAcc || 0) + dps * dt;
      if (u.ringAcc >= 1) { const d = Math.floor(u.ringAcc); u.ringAcc -= d; damage(u, d, null); if (u === P && R.tick > 0.9) { G.A?.ringDamageTick(); R.tick = 0; } }
    }
  }
  P.outside=unsafe;
}
