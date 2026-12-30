// World-space VFX: tracers, sparks, billboard particles (smoke, dust, flashes, shield hexes), lights.
import * as THREE from 'three';

const PVS = /* glsl */ `
attribute vec3 iVel; attribute vec3 iPos; attribute vec4 iCol; attribute vec3 iData; // size, rotation, type
varying vec4 vCol; varying vec2 vUv; varying float vType;
void main(){
  vCol = iCol; vUv = uv; vType = iData.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.);
  float c = cos(iData.y), s = sin(iData.y);
  vec2 p = mat2(c, -s, s, c) * (position.xy * iData.x);
  if(iData.z>4.5 && iData.z<5.5) {
    // Project actual spark velocity for a short, foreshortened streak.
    vec2 v=(modelViewMatrix*vec4(iVel,0.)).xy;
    vec2 dir=v/max(length(v),.0001);
    p=dir*position.x*(min(length(v)*.009,.139)+iData.x)+vec2(-dir.y,dir.x)*position.y*iData.x;
  }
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
    vec2 grid = vec2(1.0, 1.73205);
    vec2 uv = q * 3.6;
    vec2 h0 = mod(uv+.5*grid, grid)-.5*grid, h1 = mod(uv,grid)-.5*grid;
    vec2 cell = abs(dot(h0,h0)<dot(h1,h1) ? h0 : h1);
    float hex = max(cell.x, dot(cell,vec2(.5,.866025)));
    float ring=smoothstep(.14,.49,r)*(1.-smoothstep(.61,.99,r));
    a=(smoothstep(.402,.48,hex)*.97+.076)*ring+exp(-r*r*35.)*.18;
  } else if (vType < 3.5) {                                                                   // smoke / dust
    float n = n2(q * 2.5 + vCol.a * 7.) * .6 + n2(q * 5. + 3.) * .4;
    a = (1.-smoothstep(.16, 1., r + (n - .5) * .73)) * .9;
  } else if(vType>6.5){
    float n=.51*n2(q*3.28+vCol.a*2.96)+.31*n2(q*7.9-vCol.a*2.85)+.18*n2(q*16.);
    float t=r+.86*(n-.46);
    a=(1.-smoothstep(.08,.98,t))*(.31+.71*smoothstep(.24,.78,n));
  } else if(vType>5.5){
    float edge=max(abs(q.x+.27*q.y),abs(q.y-q.x*.19));
    a=(1.-smoothstep(.62,.86,edge))*(.46+.49*step(q.y,q.x*.5));
  } else {                                                                                    // hard spark dot
    a = 1.-smoothstep(.3, 1., r);
  }
  gl_FragColor = vec4(vCol.rgb * a, a * clamp(vCol.a, 0., 1.));
}`;

class Particles {
  constructor(scene, max, additive) {
    this.additive = additive; this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.data = new Float32Array(max * 3);
    this.vel=new Float32Array(max*3);
    this.aVel=new THREE.InstancedBufferAttribute(this.vel,3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iVel',this.aVel);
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
      if (p.type===5) { this.vel[k*3]=p.vx; this.vel[k*3+1]=p.vy; this.vel[k*3+2]=p.vz; }
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      const energy = this.additive ? fade : fade * p.a;
      this.col[k * 4] = p.r * energy; this.col[k * 4 + 1] = p.gg * energy; this.col[k * 4 + 2] = p.b * energy; this.col[k * 4 + 3] = (p.a ?? 1) * fade;
      this.data[k * 3] = size; this.data[k * 3 + 1] = p.rot + (p.spin || 0) * p.age; this.data[k * 3 + 2] = p.type;
      L[k] = p; k++;
    }
    L.length = k; this.n = k;
    this.mesh.geometry.instanceCount = k;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aData.needsUpdate = true;
    if(this.additive&&k){this.aVel.needsUpdate=true;this.aVel.clearUpdateRanges();this.aVel.addUpdateRange(0,k*3);}
    this.aPos.clearUpdateRanges(); this.aPos.addUpdateRange(0, k * 3);
    this.aCol.clearUpdateRanges(); this.aCol.addUpdateRange(0, k * 4);
    this.aData.clearUpdateRanges(); this.aData.addUpdateRange(0, k * 3);
  }
}

// Darken contact areas and chip painted surfaces with two bounded instance pools.
function surfaceMarks(scene, count, contact) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const fill = g.createRadialGradient(32,32,0,32,32,32);
  if (contact) {
    fill.addColorStop(0,'#100900bc'); fill.addColorStop(.5,'#130b004c');
  } else {
    fill.addColorStop(0,'#060607ff');fill.addColorStop(.21,'#12120ff7');
    fill.addColorStop(.285,'#847865fa'); fill.addColorStop(.39,'#493525aa');fill.addColorStop(.62,'#19110d40');
  }
  fill.addColorStop(1,'#00000000');
  g.fillStyle = fill; g.fillRect(0,0,64,64);
  if (!contact) {
    g.strokeStyle='#20181189'; g.lineWidth=1.24;
    for(let j=0;j<9;j++) {
      const a=j*2.46;
      g.beginPath();g.moveTo(32+6*Math.cos(a),32+6*Math.sin(a));
      for(let k=1;k<4;k++){
        const q=a+.17*Math.sin(32.3*j+k*9.3),rr=6+k*(4+2*Math.sin(j*k));
        g.lineTo(32+rr*Math.cos(q),32+rr*Math.sin(q));
      }
      g.stroke();
    }
    g.fillStyle = '#201510a6';
    for (let i=0;i<40;i++) {
      const a=i*2.4, r=10+Math.sin(i*7.5)*6;
      g.fillRect(32+r*Math.cos(a),32+r*Math.sin(a),3,2);
    }
  }
  const mat = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mat, count);
  pool.count = 0; pool.frustumCulled = false; pool.renderOrder = 2;
  pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(pool);
  return pool;
}
const forward = new THREE.Vector3(0,0,1);

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Particles(scene, 3000, true);
    this.alpha = new Particles(scene, 1500, false);
    this.feet = surfaceMarks(scene,60,true);
    this.chips = surfaceMarks(scene,144,false);
    this.chip = 0; this.ventTimer = 0;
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
  impact(p, n, kind = 'sand', local=false, distance=0, secondary=false, box=null) {
    // Leave marks only on planar, supported faces and keep their margins inside the edge.
    if (box && (kind==='metal'||kind==='concrete') && !['barrel','tower','pole','barrier','prop','trunk'].includes(box.kind)) {
      const dx=Math.min(p.x-box.minX,box.maxX-p.x);
      const dy=Math.min(p.y-box.y0,box.y1-p.y);
      const dz=Math.min(p.z-box.minZ,box.maxZ-p.z);
      const margin=Math.abs(n.x)>.95?Math.min(dy,dz):Math.abs(n.y)>.95?Math.min(dx,dz):Math.abs(n.z)>.95?Math.min(dx,dy):0;
      const r=Math.min(.075+.039*Math.random(),margin*1.98);
      if(r>.022) {
        const inset=['crate','container'].includes(box.kind)?.047:0;
        this._q.setFromUnitVectors(forward,n);
        this._m.compose(this._v.copy(p).addScaledVector(n,.002-inset),this._q,this._s.set(r,r,1));
        this.chips.setMatrixAt(this.chip++%144,this._m);
        this.chips.count=Math.min(this.chip,144);
        this.chips.instanceMatrix.needsUpdate=true;
      }
    }
    const metal=kind==='metal', loose=kind==='sand', rock=kind==='rock';
    const near=local?Math.min(1,.27+distance*.061):.77;
    const scale=(secondary?.62:1)*(local?1+Math.min(.66,distance*.011):.78);
    const dust=metal?[.31,.30,.29]:loose?[.67,.41,.22]:rock?[.54,.28,.17]:[.49,.46,.42];
    const at={x:p.x+n.x*.038,y:p.y+n.y*.038,z:p.z+n.z*.038};
    if(metal) {
      this.add.spawn(this.P({...at,life:.091,s0:.52*scale,s1:.16*scale,r:8,gg:3.15,b:.71,type:1}));
      this.add.spawn(this.P({...at,life:.12,s0:.92*scale,s1:.3,r:1.5,gg:.51,b:.11,type:0}));
    }
    const sparks=metal?(local?10:6):loose?0:2;
    for(let i=0;i<sparks;i++){
      const v=this._v.set(n.x+(Math.random()-.5)*2.72,n.y+Math.random()*1.72-.36,n.z+(Math.random()-.5)*2.72).normalize().multiplyScalar(4+Math.random()*9.5);
      this.add.spawn(this.P({...at,vx:v.x,vy:v.y,vz:v.z,g:18,drag:3.1,life:.104+Math.random()*.255,
        s0:.022*scale*near,s1:.005,r:11,gg:3.7+Math.random()*3,b:1,type:5}));
    }
    for(let i=0;i<(metal||secondary?2:local?8:4);i++){
      const v=this._v.set(n.x+(Math.random()-.5)*1.97,n.y*.81+Math.random()*1.3,n.z+(Math.random()-.5)*1.97).normalize().multiplyScalar(1.3+Math.random()*5);
      const k=Math.random()*.59+.12;
      this.alpha.spawn(this.P({...at,vx:v.x,vy:v.y,vz:v.z,g:17,drag:1.47,life:.26+Math.random()*.36,
        spin:Math.random()*37-18,s0:(.032+.038*Math.random())*scale,s1:.008,r:dust[0]*k,gg:dust[1]*k,b:dust[2]*k,type:6}));
    }
    if (loose&&!secondary) {
      for(let i=0;i<(local?6:2);i++){
        const a=i*2.399, v=.57+Math.random()*1.56;
        this.alpha.spawn(this.P({...at,vx:Math.cos(a)*v,vy:.85+Math.random()*2.62,vz:Math.sin(a)*v,
          drag:2.65,g:1.44,life:.32+Math.random()*.38,s0:.13*scale,s1:.53*scale,grow:true,r:.55,gg:.31,b:.13,a:.82,type:3}));
      }
    }
    const nDust=metal||secondary?1:local?4:2;
    for(let i=0;i<nDust;i++){
      const k=metal?.58:1, fast=i===0;
      const v=(fast?2.4:1.12)*k;
      this.alpha.spawn(this.P({...at,vx:n.x*v+(Math.random()-.5)*1.5,vy:n.y*v+Math.random()*.75,vz:n.z*v+(Math.random()-.5)*1.5,
        drag:fast?4.2:2.95,life:(fast?.43:.64+Math.random()*.43)*k,s0:(fast?.38:.14)*scale,s1:(fast?.87:1.02+Math.random()*.53)*k*scale,grow:true,
        r:dust[0],gg:dust[1],b:dust[2],a:fast?.74:.4,type:3}));
    }
  }
  shieldHit(p, color, broken=false) {
    const c = this._c.set(color);
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, life:broken?.178:.125, s0:.233, s1:broken?.94:.59, ease:.55, grow:true, r:c.r*3.86, gg:c.g*3.86, b:c.b*3.86, type:2 }));
    for (let i = 0; i < (broken?10:4); i++) this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 6, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 6, g: 9, life: .238, s0: .036, s1: .01, r: c.r * 7, gg: c.g * 7, b: c.b * 7, type: 4 }));
  }
  fleshHit(p) {
    for (let i = 0; i < 6; i++) this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 5, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 5, g: 12, life: 0.25, s0: 0.06, s1: 0.02, r: 7, gg: 2.2, b: 0.8, type: 4 }));
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, life: 0.1, s0: 0.25, s1: 0.4, r: 4, gg: 1.2, b: 0.4, type: 0 }));
  }
  explosion(p) {
    this.light(p,0xff9a40,318,.162,22);
    this.add.spawn(this.P({x:p.x,y:p.y+.29,z:p.z,life:.097,s0:.56,s1:3.26,grow:true,r:9,gg:6.1,b:2.63,type:0}));
    for(let i=0;i<16;i++){
      const a=i*2.41,v=2.5+Math.random()*8.75,y=.9+5.7*Math.random(),k=Math.random();
      const dir={x:p.x,y:p.y+.266,z:p.z,vx:Math.cos(a)*v,vy:y,vz:Math.sin(a)*v,drag:5.2};
      this.add.spawn(this.P({...dir,life:.22+.296*k,s0:.317,s1:1.523+1.48*k,grow:true,
        r:5.567,gg:1.67+.51*k,b:.322,type:7,rot:a,spin:1.34}));
      this.alpha.spawn(this.P({...dir,life:1.453+1.16*k,s0:.28,s1:2.87+k*1.85,grow:true,
        drag:2.84,vy:y*.94,r:.154,gg:.13,b:.122,a:.86,type:3,fadeIn:.128,rot:-a,spin:-.66}));
      const u=16+Math.random()*10;
      this.alpha.spawn(this.P({x:p.x,y:p.y+.118,z:p.z,vx:u*Math.sin(a),vy:.48+Math.random()*1.29,
        vz:u*Math.cos(a),drag:4.36,life:.697+.47*k,s0:.25,s1:2.24,grow:true,r:.51,gg:.359,b:.231,a:.538,type:3}));
    }
    for(let i=0;i<48;i++){
      const v=this._v.set(Math.random()-.5,Math.random()**2*.64+.035,Math.random()-.5).normalize().multiplyScalar(9+Math.random()*23);
      const dir={x:p.x,y:p.y+.221,z:p.z,vx:v.x,vy:v.y,vz:v.z,g:21,drag:1.48};
      if(i<29)this.add.spawn(this.P({...dir,life:.162+Math.random()*.547,s0:.045,s1:.007,r:8,gg:3.49,b:1.28,type:5}));
      else this.alpha.spawn(this.P({...dir,life:.63+Math.random()*.56,s0:.062+Math.random()*.095,s1:.031,
        r:.073,gg:.057,b:.048,a:.93,type:6,spin:12+Math.random()*21}));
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
  reset() {
    this.chip = this.chips.count = this.feet.count = this.tracers.count = 0;
    this.add.list.length = this.alpha.list.length = this.tlist.length = 0;
    for (const l of this.lights) l.t = 0;
  }
  update(dt, bots, camera, vents) {
    this.ventTimer -= dt;
    if (this.ventTimer <= 0) {
      this.ventTimer += .19;
      for (const p of vents) this.alpha.spawn(this.P(p.cold?{
        ...p,type:3,life:1.32+Math.random()*.6,fadeIn:.052,s0:.35,s1:2.88,
        vx:.97+Math.random()*.57,vy:2.91+Math.random()*.59,vz:.47-Math.random()*.47,
        g:1.74,spin:.517,r:1.59,gg:1.78,b:1.84,a:.33
      }:{ ...p, type:3, life:5.5, fadeIn:.06,
        s0:1.45,s1:7.6,vx:1.2+Math.random()*.7,vy:2.65+Math.random()*.4,vz:.28,
        g:.39,spin:.18, r:1.22,gg:1.33,b:1.48,a:.24 }));
    }
    this.feet.count = 0;
    for (const u of bots) {
      if (!u.ground || u.air || !u.alive || this._v.set(u.x,u.y,u.z).distanceToSquared(camera)>1800) continue;
      this._m.makeRotationX(-Math.PI/2);
      this._m.scale(this._s.set(u.down ? 1.8 : 1.2,1.1,1));
      this._m.setPosition(u.x,u.y+.035,u.z);
      this.feet.setMatrixAt(this.feet.count++,this._m);
    }
    if (this.feet.count) this.feet.instanceMatrix.needsUpdate = true;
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
      q.setFromUnitVectors(forward, d.normalize());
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
