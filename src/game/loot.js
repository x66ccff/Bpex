// Bpex loot bins (instanced, animated lids) and death boxes.
import * as THREE from 'three';
import { G, toast } from './state.js';
import { GeoBuilder } from '../world/geo.js';
import { tierOf } from './defs.js';
import {prepareCase,recoveryCase,animateCase} from './recovery.js';
import { topAt, floorAt, ground, query, freeAt } from '../world/collision.js';
import { addBox } from '../world/collision.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _e = new THREE.Euler();

function toInstanced(group, count) {
  const out = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, count);
    im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    out.push(im);
  });
  return out;
}

// Fit the oriented footprint to a real floor. Try turning the case or
// shifting along the wall before giving up on a cramped shelf corner.
function fitCache(origin) {
  const {x:ox,z:oz}=origin, oy=origin.y??ground(ox,oz),turn=Math.round(ox*7+oz*3);
  for(const stride of [0,.38,.76,1.14,1.55,2.02,2.53,3.04]) {
    const n=stride?12:1;
    for(let j=0;j<n;j++){
      const a=j*2*Math.PI/n,x=ox+Math.sin(a)*stride,z=oz+Math.cos(a)*stride;
      if(G.MAP.lifts?.some(r=>[r.base,r.top].some(p=>Math.abs(oy-p.y)<1&&Math.hypot(p.x-x,p.z-z)<1.52)))continue;
      const y=floorAt(x,z,oy,.05);
      if(Math.abs(y-oy)>(origin.indoor?.23:.42))continue;
      for(const angle of [turn,turn+1]){
        const rx=angle&1?.39:.705,rz=angle&1?.705:.39;
        const dx=rx+.035,dz=rz+.035;
        if(query(x-dx,z-dz,x+dx,z+dz).some(b=>!b.ghost&&b.y0<y+1.2&&b.y1>y+.066&&
          x+dx>b.minX&&x-dx<b.maxX&&z+dz>b.minZ&&z-dz<b.maxZ))continue;
        if([[-rx,-rz],[rx,-rz],[-rx,rz],[rx,rz]].some(([u,v])=>Math.abs(floorAt(x+u,z+v,y,.02)-y)>.18))continue;
        if(!freeAt(x,z-rz-.6,.42,y)&&!freeAt(x,z+rz+.6,.42,y)&&
           !freeAt(x-rx-.6,z,.42,y)&&!freeAt(x+rx+.6,z,.42,y))continue;
        addBox(x-rx,z-rz,x+rx,z+rz,y,y+.72,{kind:'loot',noAO:true});
        return {x,z,y,ry:(angle%4)*Math.PI/2};
      }
    }
  }
  return null;
}

export function buildLoot(spots) {
  const M = G.E.M;
  prepareCase(M);
  const W = 1.35, D = 0.72, H = 0.62;
  const body = new GeoBuilder(M);
  const dark = 0x2c343b, panel = 0x4a5a66, trim = 0x1b1f23;
  body.box(W, H - 0.08, D, 0, (H - 0.08) / 2 + 0.04, 0, panel, 'paint', { bevel: 0.05 });
  body.box(W + 0.06, 0.1, D + 0.06, 0, 0.05, 0, trim, 'metal', { bevel: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.box(0.1, H, 0.1, sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02), dark, 'metal', { bevel: 0.02 });
  body.box(W - 0.2, 0.05, 0.02, 0, H * 0.55, D / 2 + 0.01, 0, 'glow:43c8ff:5');
  body.box(W - 0.2, 0.05, 0.02, 0, H * 0.55, -D / 2 - 0.01, 0, 'glow:43c8ff:5');
  for (const sx of [-1, 1]) body.box(0.02, 0.05, D - 0.2, sx * (W / 2 + 0.01), H * 0.55, 0, 0, 'glow:43c8ff:5');
  body.box(0.3, 0.12, 0.05, 0, H * 0.3, D / 2 + 0.02, 0xd8b23a, 'paint');
  body.box(W - 0.14, 0.02, D - 0.14, 0, H - 0.02, 0, 0, 'glow:7fe6ff:3');
  const lid = new GeoBuilder(M);
  // one lid half, hinge at x=0, extends to +x
  lid.box(W / 2 - 0.02, 0.1, D + 0.02, W / 4, 0.05, 0, dark, 'paint', { bevel: 0.03 });
  lid.box(W / 2 - 0.12, 0.03, D - 0.2, W / 4, 0.11, 0, panel, 'metal');
  lid.box(0.04, 0.03, D - 0.25, W / 2 - 0.12, 0.11, 0, 0, 'glow:43c8ff:4');
  const fitted=spots.map(fitCache).filter(Boolean);
  const n = fitted.length;
  const bodies = toInstanced(body.build(), n), lidsL = toInstanced(lid.build(), n), lidsR = toInstanced(lid.build(), n);
  G.lootBins = fitted.map((s, i) => {
    const b={...s,open:false,openT:0,i},y=b.y;
    _q.setFromEuler(_e.set(0, b.ry, 0)); _m.compose(_p.set(b.x, y, b.z), _q, _s);
    for (const im of bodies) im.setMatrixAt(i, _m);
    return b;
  });
  const group = new THREE.Group();
  group.add(...bodies, ...lidsL, ...lidsR);
  G.E.scene.add(group);
  G.lootGroup = { group, bodies, lidsL, lidsR, H, W };
  for (const b of G.lootBins) placeLids(b);
}
function placeLids(b) {
  const L = G.lootGroup, k = Math.min(1, b.openT), ang = k * 1.9;
  const base = new THREE.Matrix4().compose(_p.set(b.x, b.y + L.H, b.z), _q.setFromEuler(_e.set(0, b.ry, 0)), _s);
  const mL = new THREE.Matrix4().makeTranslation(-L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(ang));
  const mR = new THREE.Matrix4().makeTranslation(L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeRotationZ(ang));
  const a = base.clone().multiply(mL), c = base.clone().multiply(mR);
  for (const im of L.lidsL) im.setMatrixAt(b.i, a);
  for (const im of L.lidsR) im.setMatrixAt(b.i, c);
  for (const im of [...L.lidsL, ...L.lidsR]) im.instanceMatrix.needsUpdate = true;
}

export function resetLoot() {
  for (const b of G.lootBins) { b.open = false; b.openT = 0; placeLids(b); }
  for (const d of G.deathBoxes) d.mesh.removeFromParent();
  G.deathBoxes = [];G.receipt=null;
}

// Test each corner of the shell before placing it. Turn the handle toward
// the approach and avoid putting a case through a wall or another case.
function caseSite(u){
  const y0=floorAt(u.x,u.z,u.y,.05);
  const face=Math.atan2(G.player.x-u.x,G.player.z-u.z);
  for(let i=0;i<26;i++){
    const a=face+i*2.39996,r=i===0?0:i<9?.58:i<17?1.13:1.6;
    const x=u.x+r*Math.sin(a),z=u.z+r*Math.cos(a);
    const y=floorAt(x,z,y0,.05);
    if(Math.abs(y-y0)>.45||G.deathBoxes.some(b=>Math.abs(b.y-y)<.64&&Math.hypot(x-b.x,z-b.z)<1.39))continue;
    for(let j=0;j<2;j++){
      const ry=face+j*Math.PI/2,cs=Math.cos(ry),sn=Math.sin(ry);
      const dx=.73*Math.abs(cs)+.445*Math.abs(sn),dz=.73*Math.abs(sn)+.445*Math.abs(cs);
      if(query(x-dx,z-dz,x+dx,z+dz).some(b=>!b.ghost&&b.y0<y+.86&&b.y1>y+.126&&
        x+dx>b.minX&&x-dx<b.maxX&&z+dz>b.minZ&&z-dz<b.maxZ))continue;
      const h=(a,b)=>floorAt(x+a*cs+b*sn,z+b*cs-a*sn,y,.013);
      const l=h(-.57,0),r=h(.57,0),front=h(0,.35),back=h(0,-.35);
      const rx=Math.atan2(back-front,.70),rz=Math.atan2(r-l,1.14);
      if(Math.abs(rx)>.454||Math.abs(rz)>.445)continue;
      let error=0,high=0;
      for(const a of [-.58,.58])for(const b of [-.33,.33]){
        const diff=h(a,b)-y-a*Math.tan(rz)+b*Math.tan(rx);
        error=Math.max(error,Math.abs(diff));high=Math.max(high,diff);
      }
      if(error<.097)return {x,z,y:y+high*.66,rx,ry,rz};
    }
  }
  return {x:u.x,y:y0,z:u.z,rx:0,ry:face,rz:0};
}

export function spawnDeathBox(u) {
  const site=caseSite(u),data=recoveryCase(G.E.M,Math.max(1,tierOf(u.shieldMax)));
  const {x,y,z,rx,ry,rz}=site;
  data.mesh.position.set(x,y,z);data.mesh.rotation.set(rx,ry,rz,'YXZ');
  const age=u.char&&u.eliminated?-.813:0;
  data.mesh.visible=age>=0;
  G.E.scene.add(data.mesh);
  G.deathBoxes.push({...site,...data,age,openT:0,death:true,name:u.name,empty:false});
}

export function openLoot(b,automatic=false) {
  if(b.empty||b.open||b.age<0)return;
  const P = G.player;
  if (b.death) {
    b.empty = true;
    P.items.cells += 2; P.items.batteries += 2; P.items.syringes += 2; P.items.medkits += 1; P.items.phoenix += 1;
    const grenade=P.frags<4?1:0,gain=Math.min(P.shieldMax-P.shield,60);
    P.frags+=grenade;P.shield+=gain;
    const t=G.t;
    let r=G.receipt;
    if(!r||r.start<t-1.45)r=G.receipt={n:0,grenades:0,shield:0};
    r.start=t;r.n++;r.grenades+=grenade;r.shield+=gain;
    r.auto=automatic;r.tier=b.tier;
    G.A?.caseSound(b,true,automatic);return;
  } else {
    b.open = true;
    P.items.cells += 2; P.items.batteries += 1; P.items.syringes += 2; P.items.medkits += 1;
    P.shield = Math.min(P.shieldMax, P.shield + 25);
    toast('自动拾取：小电+2 · 大电+1 · 小血+2 · 大血+1', 1.8);
    for (let i = 0; i < 10; i++) G.FX?.glow(_p.set(b.x + (Math.random() - 0.5) * 1.1, b.y + 0.7, b.z + (Math.random() - 0.5) * 0.6), [0.5, 2.6, 4.2], 0.18, 0.7, 1 + Math.random() * 1.5);
  }
  G.A?.lootOpen(b); G.A?.pickup();
}

export function updateLoot(dt) {
  for(const b of G.deathBoxes){
    const age=b.age;
    animateCase(b,dt,G.player);
    if(age<.274&&b.age>=.274&&b.near.visible&&b.mesh.visible){
      G.A?.caseSound(b,false);
      G.FX?.dust(_p.set(b.x,b.y,b.z),4,[.5,.43,.33],1.18);
    }
  }
  for (const b of G.lootBins) if (b.open && b.openT < 1) { b.openT = Math.min(1, b.openT + dt * 3.2); placeLids(b); }
}
