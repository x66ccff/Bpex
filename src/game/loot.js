import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {assemble} from '../world/assemblies.js';
import {refresh} from '../game/navigation.js';
// Bpex loot bins (instanced, animated lids) and death boxes.
import * as THREE from 'three';
import { G, toast } from './state.js';
import { GeoBuilder } from '../world/geo.js';
import { tierOf } from './defs.js';
import {prepareCase,recoveryCase,animateCase,seatCase,clearCase} from './recovery.js';
import { topAt, floorAt, ground, query, freeAt } from '../world/collision.js';
import { landingFloor } from './tumble.js';
import { addBox,moveUnit,footSurface,instanceCover,syncCover } from '../world/collision.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _e = new THREE.Euler();

function toInstanced(group, count) {
  const out = [];
  const batches=new Map();
  for(const part of Array.isArray(group)?group:[group])part.traverse(o=>{
    if(!o.isMesh)return;
    let batch=batches.get(o.material);
    if(!batch)batches.set(o.material,batch={o,geo:[]});
    batch.geo.push(o.geometry);
  });
  for(const {o,geo} of batches.values()){
    const im = new THREE.InstancedMesh(geo.length===1?o.geometry:mergeGeometries(geo,false),o.material,count);
    im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    out.push(im);
  }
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
        const block=assemble('cache',()=>addBox(x-rx,z-rz,x+rx,z+rz,y,y+.72,{kind:'loot',noAO:true}));
        return {x,z,y,block,startY:y,ry:(angle%4)*Math.PI/2};
      }
    }
  }
  return null;
}

export function buildLoot(spots) {
  const M = G.E.M;
  prepareCase(M);
  const W = 1.35, D = 0.72, H = 0.62;
  const dark=0x2c343b,panel=0x4a5a66,trim=0x1b1f23;
  const liners=[];
  for(let i=0;i<4;i++){
    const face=new GeoBuilder(M),span=i%2?D:W,off=(i%2?W:D)*.5;
    face.push(0,0,0,i*Math.PI/2);
    face.box(span-.032,H-.089,.076,0,H*.5,off-.036,panel,'paint',{bevel:.021,grad:.353});
    face.box(span-.127,.125,.037,0,H*.56,off-.003,trim,'metal',{bevel:.012});
    face.box(span-.228,.033,.024,0,H*.56,off+.018,0,'glow:43c8ff:4');
    for(const sign of [-1,1]){
      face.box(.062,.087,.034,sign*(span*.5-.107),H*.56,off+.009,0x6c8595,'metal');
      face.box(.084,.169,.084,sign*(span*.5-.069),H-.164,off-.031,dark,'metal');
      face.box(.042,.024,.032,sign*(span*.5-.069),H-.163,off+.012,0xa7b2b4,'metal');
    }
    if(!(i%2)){
      face.box(.31,.092,.043,0,H*.32,off+.017,0xdaa021,'paint',{bevel:.008});
      face.box(.18,.026,.018,0,H*.32,off+.041,dark,'metal');
      for(const sign of [-1,1])face.box(.099,H-.056,.106,sign*(span*.5-.026),H*.487,off-.018,dark,'metal',{bevel:.014});
    }
    face.pop();liners.push(face.build());
  }
  const body=new GeoBuilder(M);
  body.box(W+.06,.105,D+.06,0,.053,0,trim,'metal',{bevel:.021});
  for(let i=-4;i<=4;i++)body.box(.066,.039,.49,i*.133,.117,0,0x344353,'metal');
  for(const sign of [-1,1]){
    body.box(.043,.037,.311,sign*.562,.144,0,0,'glow:4bcffa:2');
    for(const h of [-1,1]){
      body.box(.142,.112,.132,sign*.611,.091,h*.323,0x687887,'metal',{bevel:.012});
      body.box(.049,.11,.031,sign*.609,.129,h*.377,0x242f3a,'metal');
    }
  }
  liners.push(body.build());
  const lid = new GeoBuilder(M);
  // one lid half, hinge at x=0, extends to +x
  lid.box(W / 2 - 0.02, 0.1, D + 0.02, W / 4, 0.05, 0, dark, 'paint', { bevel: 0.03 });
  lid.box(W / 2 - 0.12, 0.03, D - 0.2, W / 4, 0.11, 0, panel, 'metal');
  // The lamp must sit above the plate or it shimmers when aiming.
  lid.box(.037,.012,D-.247,W/2-.12,.129,0,0,'glow:43c8ff:4');
  const fitted=spots.map(fitCache).filter(Boolean);
  const n = fitted.length;
  const cap=lid.build();
  const bodies=toInstanced(liners,n),lidsL=toInstanced(cap,n),lidsR=toInstanced(cap,n);
  const loose=new GeoBuilder(M);
  loose.box(.413,.219,.32,.247,.138,.034,0xcb452d,'paint',{bevel:.036});
  for(const w of [true,false])loose.box(w?.21:.062,.01,w?.062:.206,.251,.249,.034,0xffffff,'paint');
  for(let i=0;i<3;i++){
    const x=-.433+i*.158;
    loose.cyl(.077,.077,.294,x,.111,0,0x4883d6,'paint',{rx:1.57,seg:10});
    for(const m of [-1,1]){
      loose.cyl(.082,.082,.054,x,.111,m*.147,0xdce7eb,'metal',{rx:1.57,seg:10});
      loose.cyl(.084,.084,.018,x,.111,m*.109,0,'glow:47bcff:4',{rx:1.57,seg:10});
    }
  }
  const kit=loose.build({name:'salvage'});
  const hull=instanceCover(bodies),lidHit=instanceCover(lidsL);
  G.lootBins = fitted.map((s, i) => {
    const b={...s,open:false,openT:0,i},y=b.y;
    const f=s.block.frame;
    f.bounds=s.block.bb;f.center=f.bounds.getCenter(new THREE.Vector3());f.size=f.bounds.getSize(new THREE.Vector3());
    f.cache=b;b.block.noShot=true;
    b.bodyHit=hull(f);b.capL=lidHit(f);b.capR=lidHit(f);
    f.burst=()=>{
      b.beforeHit=b.openT;
      b.destroyed=true;b.openT=1;
      if(!b.open){
        b.pack=kit.clone();b.pack.rotation.y=b.ry+.187;
        G.E.scene.add(b.pack);
      }
      seat(b,b.y);
    };
    _q.setFromEuler(_e.set(0, b.ry, 0)); _m.compose(_p.set(b.x, y, b.z), _q, _s);
    for (const im of bodies) im.setMatrixAt(i, _m);
    syncCover(b.bodyHit,bodies[0],i);
    return b;
  });
  const group = new THREE.Group();
  group.add(...bodies, ...lidsL, ...lidsR);
  G.E.scene.add(group);
  for(const batch of [bodies,lidsL,lidsR])G.E.visibility.register(batch);
  G.lootGroup = { group, bodies, lidsL, lidsR, H, W, D, cap, liners };
  for (const b of G.lootBins) placeLids(b);
}
function placeLids(b) {
  const L=G.lootGroup,k=Math.min(1,b.openT);
  const kick=b.rattle>0?.093*b.rattle/.159*Math.abs(Math.sin(b.rattle*77)):0;
  const angle=h=>k*1.9+(h===b.jolt||!b.open?(k>.5?-1:1)*kick:0);
  const base = new THREE.Matrix4().compose(_p.set(b.x,b.destroyed?-1e3:b.y+L.H,b.z), _q.setFromEuler(_e.set(0, b.ry, 0)), _s);
  const mL = new THREE.Matrix4().makeTranslation(-L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(angle(b.capL)));
  const mR = new THREE.Matrix4().makeTranslation(L.W / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeRotationZ(angle(b.capR)));
  const a = base.clone().multiply(mL), c = base.clone().multiply(mR);
  for (const im of L.lidsL) im.setMatrixAt(b.i, a);
  for (const im of L.lidsR) im.setMatrixAt(b.i, c);
  if(!b.destroyed){
    syncCover(b.capL,L.lidsL[0],b.i);
    syncCover(b.capR,L.lidsR[0],b.i);
  }
  for (const im of [...L.lidsL, ...L.lidsR]) im.instanceMatrix.needsUpdate = true;
}

// Move the actual two lid instances and their body together with the
// collision volume when a floor collapses or a blast takes out its base.
function seat(b,y){
  b.y=y;
  const c=b.block;
  c.y0=c.bb.min.y=y;c.y1=c.bb.max.y=y+.72;
  c.bb.getCenter(c.frame.center);
  if(b.pack)b.pack.position.set(b.x,y+.131,b.z);
  _m.compose(_p.set(b.x,b.destroyed?-1e3:y,b.z),_q.setFromEuler(_e.set(0,b.ry,0)),_s);
  for(const im of G.lootGroup.bodies){im.setMatrixAt(b.i,_m);im.instanceMatrix.needsUpdate=true}
  if(!b.destroyed)syncCover(b.bodyHit,G.lootGroup.bodies[0],b.i);
  placeLids(b);
}
function resettle(dt){
  const check=G.cacheCheck;
  G.cacheCheck=false;
  for(const b of G.lootBins){
    if(check)b.support=floorAt(b.x,b.z,b.y,.167);
    if(b.support==null)continue;
    if(Math.abs(b.support-b.y)<.001){b.support=null;b.dropSpeed=0;continue}
    b.dropSpeed=(b.dropSpeed||0)+22*dt;
    seat(b,Math.max(b.support,b.y-b.dropSpeed*dt));
    refresh(b.block.minX,b.block.minZ,b.block.maxX,b.block.maxZ);
  }
  for(const b of G.deathBoxes){
    if(b.fall)continue;
    if(b.deck&&!b.deck.broken)continue;
    const lost=b.deck;b.deck=null;
    if(check||lost){
      const at=b.flight?.end||b,y=floorAt(at.x,at.z,at.y,.16);
      if(Math.abs(at.y-y)>(lost?.018:.175)){
        const end=caseSite({x:at.x,y,z:at.z},b,b.ry);
        const v=b.flight?.v||lost?.speed||0;
        // A second explosion may open the next floor during the fall.
        // Keep the current speed. The lid, loot and bullet marks stay live.
        const h=Math.max(.001,b.mesh.position.y-end.y);
        b.flight={end,v,from:b.mesh.position.clone(),h,t:0,ry:b.ry,rx:b.rx,rz:b.rz,
          span:(Math.sqrt(v*v+44*h)-v)/22};
      }
    }
    if(b.flight)dropCase(b,dt);
  }
}
function dropCase(b,dt){
  const f=b.flight,to=f.end;
  const t=Math.min(f.span-f.t,dt);
  f.t+=t;
  f.h-=(f.v+11*t)*t;f.v+=22*t;
  const k=f.t/f.span,l=k*k*(3-2*k),a=Math.sin(k*Math.PI)*Math.min(.207,f.span*.56);
  b.x=f.from.x+(to.x-f.from.x)*l;b.z=f.from.z+(to.z-f.from.z)*l;
  b.y=to.y+Math.max(0,f.h)+a*.46;
  b.ry=f.ry+(to.ry-f.ry)*l;b.rx=f.rx+(to.rx-f.rx)*l+a;b.rz=f.rz+(to.rz-f.rz)*l-.49*a;
  b.adjust=true;b.mesh.position.copy(b);
  b.mesh.rotation.set(b.rx,b.ry,b.rz,'YXZ');
  b.pad.visible=f.h<.08;
  if(k<.999999)return;
  b.flight=null;b.bump=0;b.seated=false;
  Object.assign(b,to);
  if(Math.hypot(b.x-G.player.x,b.z-G.player.z)<28){
    G.A?.caseSound(b,false);
    G.FX?.dust(_p.set(b.x,b.y+.03,b.z),4,[.581,.498,.381],1.29);
  }
}
export function resetLoot() {
  for (const b of G.lootBins) { b.pack?.removeFromParent();b.pack=null;b.destroyed=false;b.rattle=0;b.jolt=b.bodyHit.wear=b.capL.wear=b.capR.wear=null;b.open = false; b.openT = 0; b.dropSpeed=0;b.support=null;seat(b,b.startY); }
  for (const d of G.deathBoxes){d.fall?.restore?.();d.remains?.restore?.();clearCase(d);d.mesh.removeFromParent()}
  G.deathBoxes = [];G.receipt=null;
}

// Test each corner of the shell before placing it. Turn the handle toward
// the approach and avoid putting a case through a wall or another case.
function caseSite(u,owner,yaw){
  const y0=floorAt(u.x,u.z,u.y,.05);
  const face=yaw??Math.atan2(G.player.x-u.x,G.player.z-u.z);
  for(let i=0;i<26;i++){
    const a=face+i*2.39996,r=i===0?0:i<9?.58:i<17?1.13:1.6;
    const x=u.x+r*Math.sin(a),z=u.z+r*Math.cos(a);
    const y=floorAt(x,z,y0,.05);
    if(Math.abs(y-y0)>.45||G.deathBoxes.some(b=>b!==owner&&Math.abs(b.y-y)<.64&&Math.hypot(x-b.x,z-b.z)<1.39))continue;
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

function placeCase(b,point){
  Object.assign(b,caseSite(point,b));
  b.mesh.position.set(b.x,b.y,b.z);
  b.mesh.rotation.set(b.rx,b.ry,b.rz,'YXZ');
  b.age=0;b.seated=false;b.adjust=true;
}

export function spawnDeathBox(u){
  const data=recoveryCase(G.E.M,Math.max(1,tierOf(u.shieldMax)));
  const b={x:u.x,y:u.y,z:u.z,...data,age:-1,openT:0,death:true,name:u.name,empty:false};
  if(u.eliminated&&u.char){
    // Keep moving a lightweight copy of the body. An early recall can
    // reuse the character without dragging the previous box along with it.
    b.fall={x:u.x,y:u.y,z:u.z,vx:u.vx,vy:u.vy,vz:u.vz,ground:u.ground,
      height:1.49,shove:u.shove,unit:u,at:u.deathT,model:u.char,time:0,clock:0,hit:u.flinch||0};
    b.mesh.visible=false;
  }else placeCase(b,u);
  G.E.scene.add(b.mesh);
  G.deathBoxes.push(b);
}

// The suit and weapon retain their shadow and depth ordering until
// contact. Blend them over the road as the folded case opens up under
// the pack. Shared materials must be restored before the next rig draws.
export function transfer(f,root){
  const saved=[];
  let src,dst,mode,alpha;
  const before=(r,s,c,g,m)=>{
    src=m.blendSrc;dst=m.blendDst;mode=m.blending;alpha=m.blendAlpha;
    m.blending=THREE.CustomBlending;
    m.blendSrc=THREE.ConstantAlphaFactor;m.blendDst=THREE.OneMinusConstantAlphaFactor;
    m.blendAlpha=f.ink;
  };
  const after=(r,s,c,g,m)=>{
    m.blendSrc=src;m.blendDst=dst;m.blending=mode;m.blendAlpha=alpha;
  };
  root.traverse(o=>{
    if(!o.isGroup&&(!o.isMesh||o.material.transparent))return;
    saved.push([o,o.renderOrder,o.onBeforeRender,o.onAfterRender,o.castShadow]);
    o.renderOrder=18;
    if(o.isMesh){o.onBeforeRender=before;o.onAfterRender=after}
  });
  f.restore=()=>{
    for(const [o,order,incoming,out,shadow] of saved){
      o.renderOrder=order;o.onBeforeRender=incoming;o.onAfterRender=out;o.castShadow=shadow;
    }
    f.restore=null;
  };
  f.dropShadow=()=>{for(const [o] of saved)o.castShadow=false};
}

// A folded field kit slides off the free shoulder. In doorways and on
// narrow ledges the gear must stay at the original pickup point.
function slideKit(c,f,b){
  const bone=i=>new THREE.Vector3().setFromMatrixPosition(c.bones[i].matrixWorld);
  const hip=bone(1),axis=bone(5).sub(hip).setY(0);
  if(axis.lengthSq()<.066)return;
  const normal=new THREE.Vector3(axis.z,0,-axis.x).normalize();
  if(bone(20).sub(hip).dot(normal)>0)normal.negate();
  if(Math.hypot(b.x-hip.x,b.z-hip.z)>.46||Math.abs(b.y-f.y)>.15)return;
  // Unfold down from the armour. The lower edge clears the higher of
  // the two knees, even in the braced landing pose.
  const x=hip.x+.375*normal.x,z=hip.z+.375*normal.z;
  if(!freeAt(x,z,.225,f.y))return;
  const high=Math.max(...[1,3,7,8,9,11,12,13,15,18].map(i=>bone(i).y))-b.y;
  const h=Math.min(.692,Math.max(.446,high*1.32+.192));
  f.slide={x,z,h,sign:normal.x*Math.cos(b.ry)-normal.z*Math.sin(b.ry)>0?1:-1};
}
function tossKit(f,b,t){
  const m=b.mesh,a=f.slide,u=THREE.MathUtils.clamp((t-.683)/.321,0,1);
  const k=THREE.MathUtils.smoothstep(u,0,1),h=1-k;
  m.visible=u>.022;b.pad.visible=u>.901;
  const bounce=Math.max(0,t-1.004);
  m.position.set(b.x+(a.x-b.x)*h,b.y+a.h*(1-u*u)+.044*Math.sin(16*bounce)*Math.exp(-4*bounce),b.z+(a.z-b.z)*h);
  m.rotation.set(b.rx+.387*h,b.ry-.414*h*a.sign,b.rz+.19*h*a.sign,'YXZ');
  const size=THREE.MathUtils.smoothstep(u,0,.285);
  m.scale.set(.477+.182*size+.341*k,.211+.237*size+.552*k,.316+.198*size+.486*k);
}
function fadeBody(b){
  const f=b.remains,c=f.model,u=f.unit;
  const active=!u.alive&&u.deathT===f.at&&u.char===c;
  if(!active||b.age>.287||Math.abs(floorAt(f.x,f.z,f.y,.056)-f.y)>.236){
    f.restore();b.remains=null;
    if(!b.flight){b.pad.visible=true;b.mesh.position.x=b.x;b.mesh.position.z=b.z;b.mesh.rotation.y=b.ry}
    if(active)c.setVisible(false);
    return;
  }
  f.ink=0;c.setVisible(false);
  if(f.ink<.71){f.dropShadow();c.contact.visible=false}
}
function settle(b,dt){
  const f=b.fall,u=f.unit,c=f.model;
  const active=!u.alive&&u.deathT===f.at&&u.char===c;
  f.time+=dt;
  // A body in free fall folds to a loose tuck. Save the shoulder impact
  // for contact with the actual roof, stair or terrain below it.
  const steps=Math.max(1,Math.ceil(dt*100)),h=dt/steps;
  for(let i=0;i<steps;i++){
    const friction=Math.exp(-(f.ground?10.6:.48)*h);
    f.vx*=friction;f.vz*=friction;f.vy-=23*h;
    moveUnit(f,h,.359,176);
    if(f.blockedX)f.vx=0;
    if(f.blockedZ)f.vz=0;
    f.height=1.52-Math.min(1,f.clock*1.67)*1.03;
    f.clock+=f.ground?h:h*Math.max(.0,1-f.clock/.409);
  }
  if(active){
    c.root.position.set(f.x,f.y,f.z);
    const a=f.shove;
    if(a){
      a.age+=dt;
      if(f.ground)a.rest+=dt;
      a.up=THREE.MathUtils.smoothstep(a.rest,.012,.376);
      a.w=THREE.MathUtils.smoothstep(a.age,0,.146)*(1-a.up);
      if(a.up===1)f.shove=null;
    }
    c.update(dt,{dead:true,shove:a,floor:landingFloor,landing:f.ground?f:null,collapse:f.clock,air:!f.ground,vy:f.vy,
      flinch:Math.max(0,f.hit-4*(f.time-dt)),lod:c.far?1:0});
  }
  if(f.restore&&(!active||!f.ground)){
    f.restore();b.mesh.visible=false;b.pad.visible=true;f.slide=null;
  }
  if(!f.ground)return;
  if(active&&f.weapon&&!f.clack){
    f.clack=true;
    _p.setFromMatrixPosition(c.bones[20].matrixWorld);
    if(_p.distanceToSquared(G.E.camera.position)<24**2)G.A?.contact(_p,footSurface(_p),'rifle');
  }
  if(f.clock>.567&&!f.contact){
    f.contact=true;
    if(Math.hypot(f.x-G.player.x,f.z-G.player.z)<23){
      const material=footSurface(f);
      G.A?.contact(f,material,'fall');
      if(material==='sand')G.FX?.dust(f,4,[.56,.43,.31],1.22);
    }
  }
  if(active&&f.clock>.637&&f.clock<.906&&c.root.visible&&
      (f.restore||Math.hypot(f.x-G.E.camera.position.x,f.z-G.E.camera.position.z)<30)){
    if(!f.restore){
      _p.setFromMatrixPosition(c.bones[1].matrixWorld);
      if(Math.abs(floorAt(_p.x,_p.z,f.y,.049)-f.y)>.189)_p.copy(f);
      placeCase(b,{x:f.x+.86*(_p.x-f.x),y:f.y,z:f.z+.86*(_p.z-f.z)});
      b.age=-1;
      slideKit(c,f,b);
      transfer(f,c.root);
    }
    if(f.slide){
      f.ink=1-THREE.MathUtils.smoothstep(f.clock,.646,.886);
      if(f.ink<.71){f.dropShadow();c.contact.visible=false}
      tossKit(f,b,f.clock);
    }else{
    f.ink=(1-THREE.MathUtils.smoothstep(f.clock,.707,.867))**1.33;
    if(f.ink<.742){f.dropShadow();c.contact.visible=false}
    const k=THREE.MathUtils.smoothstep(f.clock,.75,.896);
    b.mesh.visible=k>.01;
    b.mesh.scale.set(.53+.374*k,.047+.735*k,.44+.47*k);
    b.mesh.position.y=b.y+.018;
    }
  }
  if(active&&f.clock>.76&&!f.haze){
    f.haze=true;
    if(Math.hypot(f.x-G.player.x,f.z-G.player.z)<21){
      _p.setFromMatrixPosition(c.bones[1].matrixWorld);
      G.A?.contact(_p,footSurface(f),'pack',f.slide?.483:1);
      G.FX?.trail(_p,[.522,.483,.415],.856,.351);
      _p.setFromMatrixPosition(c.bones[3].matrixWorld);
      G.FX?.trail(_p,[.49,.475,.446],.746,.388);
    }
  }
  if(f.clock<.906)return;
  if(f.slide&&active){
    b.age=0;
    b.remains=f;b.fall=null;
    return;
  }
  if(f.restore)f.restore();
  if(active){
    // Transfer the case at the torso, provided it is on the same ledge.
    _p.setFromMatrixPosition(c.bones[1].matrixWorld);
    if(Math.abs(floorAt(_p.x,_p.z,f.y,.049)-f.y)<.189){
      f.x+=.86*(_p.x-f.x);f.z+=.86*(_p.z-f.z);
    }
    c.setVisible(false);
  }
  placeCase(b,f);
  b.fall=null;
}

export function openLoot(b,automatic=false) {
  if(b.empty||b.open||b.age<0)return;
  const P = G.player;
  if (P.frags >= 4) {
    if (!automatic) toast('破片手雷已满', .94);
    return;
  }
  P.frags++;
  if (b.death) {
    b.empty = true;
    const t=G.t;
    let r=G.receipt;
    if(!r||r.start<t-1.45)r=G.receipt={n:0};
    r.start=t;r.n++;r.auto=automatic;r.tier=b.tier;
    G.A?.caseSound(b,true,automatic);return;
  } else {
    b.open = true;b.pack?.removeFromParent();b.pack=null;
    toast((automatic?'自动拾取':'获得补给')+'　破片手雷 +1', 1.46);
    for (let i = 0; i < 10; i++) G.FX?.glow(_p.set(b.x + (Math.random() - 0.5) * 1.1, b.y + 0.7, b.z + (Math.random() - 0.5) * 0.6), [0.5, 2.6, 4.2], 0.18, 0.7, 1 + Math.random() * 1.5);
  }
  if(!b.destroyed&&!automatic)G.A?.lootOpen(b);
  G.A?.pickup(automatic);
}

export function updateLoot(dt) {
  resettle(dt);
  for(const b of G.deathBoxes){
    if(b.remains)fadeBody(b);
    if(b.fall){
      settle(b,dt);
      if(b.fall)continue;
    }
    const age=b.age;
    // A scavenged lid can obstruct a reach or block the view of a
    // casualty. A passing boot pushes it down against its soft stop.
    if(b.empty&&b.openT>.936&&!b.lidOff&&b.closeT===undefined&&G.t>(b.checkAt||0)){
      b.checkAt=G.t+.117;
      const s=Math.sin(b.ry),c=Math.cos(b.ry);
      if(G.units.some(u=>{
        if(!u.alive||u.air||Math.abs(u.y-b.y)>.833)return false;
        const x=u.x-b.x,z=u.z-b.z;
        return Math.abs(x*c-z*s)<.955&&Math.abs(x*s+z*c+.483)<(u.down?.781:.497);
      }))b.closeT=0;
    }
    const was=b.closeT;
    animateCase(b,dt,G.player);
    if(b.remains&&!b.deck&&!b.flight&&b.age<.263)tossKit(b.remains,b,.906+b.age);
    else if(b.remains&&!b.flight){b.mesh.position.x=b.x;b.mesh.position.z=b.z;b.mesh.rotation.y=b.ry;b.pad.visible=true}
    seatCase(b);
    if(was<.303&&b.closeT>=.303&&G.A?.foleyLoaded){
      const sp=G.A._spatial({x:b.x,y:b.y+.495,z:b.z,pickup:b},15,3.89);
      if(sp)G.A._play('plateClack',{bus:'sfx',cat:'case',sp,gain:.349,rate:.824,wet:.116});
    }
    const contact=b.remains?.098:.274;
    if(age<contact&&b.age>=contact&&!b.flight&&!b.deck&&b.bump==null&&b.near.visible&&b.mesh.visible){
      G.A?.caseSound(b,false);
      G.FX?.dust(_p.set(b.x,b.y,b.z),4,[.5,.43,.33],1.18);
    }
  }
  for (const b of G.lootBins) {
    if(b.open&&b.openT<1){b.openT=Math.min(1,b.openT+dt*3.2);placeLids(b)}
    else if(b.rattle>0){b.rattle=Math.max(0,b.rattle-dt);placeLids(b)}
  }
}
