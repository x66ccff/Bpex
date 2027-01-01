import {assemble} from '../world/assemblies.js';
import * as THREE from 'three';
import {G,toast} from './state.js';
import {poseSheet,floorAt,traceSurface,addBoxC,removeBox,freeAt,ground,topAt,query,lineOfSight} from '../world/collision.js';
import {cargoModel,relayModel,rupture} from './payload.js';
import {advanceArmor,makeUnit,alive} from './combat.js';
import {initPlayer} from './player.js';
import {returnPilot} from './watch.js';
import {initBot} from './ai.js';
import {obstacle} from './navigation.js';
import {dropCall} from './comms.js';
import {down,hit} from '../core/input.js';
import {ORDNANCE} from './defs.js';
const v=new THREE.Vector3();
const range=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const ease=t=>t*t*(3-2*t);

export function resetSupplies(){
  for(const c of G.salvage||[])c.group.removeFromParent();
  G.salvage=[];
  for(const pod of G.supplies||[]){
    if(pod.block){if(!pod.block.broken)obstacle(pod.block,-1);removeBox(pod.block)}
    pod.group.removeFromParent();
  }
  G.relay?.mesh.removeFromParent();
  G.relay=null;G.supplies=[];G.nextSupply=null;
}

function chooseSite(){
  const p=G.watch?.unit||G.my.find(alive)||G.player,r=G.ring;
  let best=null,high=-Infinity;
  // Bias the first approach toward the player's view and later ones toward safety.
  for(let i=0;i<194;i++){
    const a=p.yaw+(i%2?1:-1)*(i<22?i*.066:i*2.39996);
    const radius=G.supplies.length?23+Math.random()*52:28+Math.random()*26;
    const x=p.x-Math.sin(a)*radius,z=p.z-Math.cos(a)*radius;
    const y=ground(x,z);
    if(Math.hypot(x,z)>163||Math.hypot(x-r.x,z-r.z)>r.r-5||!freeAt(x,z,2.16,y))continue;
    if(G.supplies.some(c=>Math.hypot(c.x-x,c.z-z)<13)||
       G.lootBins.some(c=>Math.hypot(c.x-x,c.z-z)<6.2)||
       G.MAP.pads.some(c=>Math.hypot(c.x-x,c.z-z)<4.6)||G.MAP.lifts.some(l=>Math.hypot(l.base.x-x,l.base.z-z)<3.3))continue;
    if(query(x-1.47,z-1.47,x+1.47,z+1.47).some(b=>b.y1>y+.16&&x+1.47>b.minX&&x-1.47<b.maxX&&z+1.47>b.minZ&&z-1.47<b.maxZ))continue;
    let tilt=0;
    for(let j=0;j<8;j++)tilt=Math.max(tilt,Math.abs(ground(x+Math.sin(j*.7854)*1.52,z+Math.cos(j*.7854)*1.52)-y));
    if(tilt>.29)continue;
    const dr=Math.hypot(x-r.tx,z-r.tz);
    const sight=lineOfSight(p.x,p.y+1.48,p.z,x,y+2,z);
    const score=(sight?21:0)+Math.cos(a-p.yaw)*12-tilt*24-Math.max(0,dr-r.tr+4)*1.6-.09*radius;
    if(score>high){high=score;best={x,y,z}}
  }
  return best;
}
function inbound() {
  const point=chooseSite();
  if(!point){G.nextSupply=G.t+4;return}
  const choices=[1,2,3].filter(id=>!G.supplies.some(p=>p.kit===id));
  const kit=choices[Math.floor(choices.length*Math.random())];
  const item={...point,...cargoModel(G.E.M),kit,start:G.t,eta:G.t+8.5,open:false,landed:false,id:G.supplies.length+1};
  G.supplies.push(item);G.nextSupply=G.t+(item.id===1?77:62);
  item.group.position.set(item.x,item.y,item.z);
  item.body.position.y=129;
  G.E.scene.add(item.group);
  let squad=null,nearest=82;
  for(const team of G.squads) {
    const lead=team.find(u=>alive(u)&&!u.air);
    if(!lead||!lead.team)continue;
    const d=range(lead,item);
    if(d<nearest&&d>11){nearest=d;squad=team}
  }
  if(squad)for(const u of squad)u.objective=item;
  G.A?.incoming(item);dropCall();
  toast('轨道空投来袭   ·   红甲与特装武器',2.7,'knock');
}

function hardness(kind,hp,make,burst){
  const b=assemble(kind,make),p=b.frame;
  p.hp=hp;p.blast=hp/440;p.mat='steel';p.burst=burst;
  p.center=b.bb.getCenter(new THREE.Vector3());p.size=b.bb.getSize(new THREE.Vector3());
  return b;
}

// The movement hull stays low and convex. Gunfire follows the octagonal
// liner, corner posts and the actual travel of the four hatch actuators.
function impactHull(c){
  const b=addBoxC(c.x,c.z,2.15,2.15,c.y-.22,2.59,{kind:'metal',noAO:true,noShot:true});
  const view=c.body;
  view.updateWorldMatrix(true,true);
  const steel=geo=>traceSurface(geo.applyMatrix4(view.matrixWorld),'metal');
  const round=(a,b,h,y)=>steel(new THREE.CylinderGeometry(a,b,h,8).rotateY(Math.PI/8).translate(0,y,0));
  round(.94,1.157,.343,.165);round(.969,.964,1.623,1.134);round(.693,1.03,.577,2.181);
  c.shell=c.doors.map((door,j)=>{
    const theta=j*Math.PI*.5;
    steel(new THREE.BoxGeometry(.345,2.403,.337).translate(0,1.228,1.031).rotateY(theta+Math.PI*.25));
    const g=new THREE.BoxGeometry(1.143,1.383,.176).translate(0,0,.034);
    const start=g.attributes.position.array.slice();
    const block=traceSurface(g.applyMatrix4(door.matrixWorld),'metal',true);
    const basis=new THREE.Quaternion().setFromRotationMatrix(door.matrixWorld);
    const origin=new THREE.Vector3().setFromMatrixPosition(door.matrixWorld);
    const s=block.hatch={door,block,basis,origin,start,dims:new THREE.Vector3(1.142,1.378,.179),
      offset:.124,pivot:origin.clone(),rotation:new THREE.Quaternion(),inverse:basis.clone().invert(),age:1,wear:0,lift:0};
    return s;
  });
  return b;
}
function actuate(c,k,dt){
  c.loose=false;
  if(c.open){c.beam.scale.y=1-k;if(k===1){c.beam.visible=false;c.opened=true}}
  for(const s of c.shell){
    const {door,wear}=s;
    s.age+=dt;
    const knock=wear?Math.sin(72*s.age)*Math.exp(-17*s.age):0;
    const ripple=knock*.066;
    const pry=wear**3*(1-k);
    door.position.y=1.226-.74*k-.093*pry;
    door.position.z=.985+.49*k+.122*pry-ripple;
    door.rotation.set(-k*1.27-pry*.202+ripple*.825,pry*s.lift*.124,pry*.078*s.lift);
    if(wear){
      for(const mesh of door.children)if(mesh.material?.isMeshBasicMaterial&&!mesh.material.map)
        mesh.visible=wear<.56||s.age<.23&&Math.cos(s.age*80)>.164;
      if(s.age<.467)c.loose=true;
      if(s.age<.12&&wear>.498&&Math.random()<dt*22){
        G.FX.trail(v.set(s.origin.x,s.origin.y+.548,s.origin.z),[1,.302,.047],.27,.56);
      }
    }
    door.updateWorldMatrix(true,false);
    poseSheet(s.block,s.start,door.matrixWorld);
    s.pivot.setFromMatrixPosition(door.matrixWorld);
    s.rotation.setFromRotationMatrix(door.matrixWorld).multiply(s.inverse);
    s.slide?.(s,s.pivot,s.rotation);
  }
}
function touchdown(c) {
  c.body.position.y=0;c.body.rotation.set(0,0,0);
  c.landed=true;c.ring.visible=false;
  c.y=c.group.position.y=ground(c.x,c.z);
  c.block=hardness('pod',382,()=>impactHull(c),()=>spill(c));
  const f=c.block.frame;
  f.supply=f.pickup=c;f.releaseCase=()=>rupture(c);
  obstacle(c.block);
  for(const u of G.bots)if(u.ai&&range(u,c)<22)u.ai.route=null;
  // An occupant rides onto the lid instead of getting trapped under the hull.
  for(const u of G.units)if(u.alive&&!u.air&&u.y<c.y+2.38&&Math.abs(u.x-c.x)<1.51&&Math.abs(u.z-c.z)<1.51){
    u.y=c.y+2.37;u.vy=0;u.ground=true;
  }
  G.FX.dust(v.set(c.x,c.y,c.z),29,[.77,.55,.41],7.6);
  G.FX.light(v.set(c.x,c.y+.48,c.z),0xff8227,18,.17,8);
  G.A?.landPod(c);
  const p=G.player;
  p.shake=Math.max(p.shake,.046*Math.max(0,1-range(p,c)/32));
}
const up=new THREE.Vector3(0,1,0),tangent=new THREE.Vector3();
function spill(c){
  c.destroyed=true;c.burstTime=G.t;c.body.visible=false;
  c.stock.visible=true;c.pack.visible=!c.open;
}
const slope=(x,z,r=.61)=>tangent.set(ground(x-r,z)-ground(x+r,z),2*r,ground(x,z-r)-ground(x,z+r)).normalize();
function scatter(c){
  const age=G.t-c.burstTime;
  c.y=c.group.position.y=ground(c.x,c.z);
  const k=ease(Math.min(1,age/.549));
  const foot=c.anchor;
  if(foot?.proxy?.broken&&!c.footLost)c.footLost=G.t;
  const pad=c.footLost?.298*(1-Math.min(1,(G.t-c.footLost)/.211)**2):
    Math.max(0,(foot?.proxy?.y1??c.y+.34)-c.y-.037);
  c.stock.position.y=pad+Math.sin(k*Math.PI)*.374;
  c.stock.quaternion.setFromUnitVectors(up,slope(c.x,c.z));
  c.beam.visible=!c.open;
  if(c.open&&c.pack.visible){
    const u=ease(Math.min(1,(G.t-c.openAt)/.253));
    c.pack.position.y=.421*u;c.pack.rotation.y=u*.418;
    c.pack.scale.setScalar(1-u*u);c.pack.visible=u<1;
  }
}
function emit(c,dt) {
  const t=G.t-c.eta;
  if(t<0) {
    const f=-t/8.5;
    const height=129*f*(.43+.57*f);
    c.body.position.y=height;c.body.rotation.y=f*f*3.1;c.body.rotation.z=.13*f*Math.sin(3*G.t);
    c.ring.rotation.y=G.t*.62;c.ring.scale.setScalar(1+.047*Math.sin(G.t*9));
    if(!c.burn&&t> -2.5){c.burn=true;G.A?.brakePod(c)}
    if(Math.random()<dt*42){
      G.FX.trail(v.set(c.x,c.y+height+1.25,c.z),[.83,.255,.113],1.12,1.84);
      if(height<28)for(const s of [-1,1]){
        G.FX.glow(v.set(c.x+s*.81,c.y+height,c.z-s*.73),[5.8,1.26,.28],1.51,.19,-5);
      }
      if(height<3.8)G.FX.dust(v.set(c.x,c.y,c.z),2,[.79,.51,.34],5.7);
    }
    return;
  }
  if(!c.landed)touchdown(c);
  if(c.destroyed){scatter(c);return}
  if(c.loose||c.open&&!c.opened)actuate(c,c.open?ease(Math.min(1,(G.t-c.openAt)/.72)):0,dt);
  if(!c.open){
    c.beam.scale.x=c.beam.scale.z=1+.21*Math.sin(G.t*6);
    if(Math.random()<dt*5.6){
      G.FX.trail(v.set(c.x+.26*Math.sin(G.t),c.y+2.61,c.z),[.86,.14,.065],1.25,2.45);
    }
  }
}
// A fallen kit is a transfer of the original two magazines. It never
// spends a delivery slot or grants another shield or recall charge.
export function dropArms(u,slot){
  if(!u.ordnance)return;
  const kit=u.kit||1,ammo=u.ammo?.slice()||[100,ORDNANCE[kit].cap];
  if(u.ai)ammo[u.gun||0]=u.ai.mag;
  u.ordnance=false;
  const {stock,beam,ring,pack}=cargoModel(G.E.M),group=new THREE.Group();
  const c={kit,ammo,group,beam,stock,ring,x:u.x,y:u.y,z:u.z,vy:0,landed:true,salvaged:true,start:G.t};
  if(slot){c.x=slot.x;c.y=slot.y;c.z=slot.z;c.start-=.33}
  else for(let i=0;i<14;i++){
    const a=u.yaw+1.57+i*2.4,x=u.x+1.17*Math.sin(a),z=u.z+1.17*Math.cos(a);
    if(!freeAt(x,z,.451,u.y)||G.salvage.some(b=>Math.hypot(b.x-x,b.z-z)<1.42)||
       !lineOfSight(u.x,u.y+.73,u.z,x,u.y+.73,z))continue;
    c.x=x;c.z=z;break;
  }
  stock.remove(pack);
  stock.visible=true;
  G.CF.armory.rack(stock,kit);
  stock.rotation.y=slot?.stock.rotation.y??u.yaw;
  beam.material=scarlet??=new THREE.MeshBasicMaterial({color:new THREE.Color(2.44,.006,.023),transparent:true,opacity:.84,depthWrite:false,fog:false});
  const glow=beam.clone();
  glow.material=haze??=new THREE.MeshBasicMaterial({color:0xff0015,transparent:true,opacity:.21,blending:THREE.AdditiveBlending,depthWrite:false,fog:false});
  glow.scale.set(2.7,1,2.7);glow.position.y=0;beam.add(glow);beam.scale.y=2;
  ring.scale.setScalar(.357);ring.position.y=.046;
  group.add(stock,beam,ring);
  G.salvage.push(c);G.E.scene.add(group);seat(c,0);
}
let scarlet,haze;
function seat(c,dt){
  const h=floorAt(c.x,c.z,c.y,.09);
  c.y=Math.max(h,c.y+(c.vy-=23*dt)*dt);
  if(c.y===h)c.vy=0;
  const k=Math.min(1,(G.t-c.start)*3.1);
  const d=range(c,G.watch?.unit||G.player),s=THREE.MathUtils.smoothstep;
  c.beam.position.y=82.631+1.86*(1-s(d,2.5,6))+.39*(1-k*k);
  c.beam.scale.x=c.beam.scale.z=.65+.51*s(d,2,12)+1.33*s(d,19,126)+.083*Math.sin(G.t*5);
  c.ring.rotation.y=G.t*.73;
  c.stock.position.y=.39*(1-k*k);
  c.group.position.set(c.x,c.y,c.z);
}
const nightmare=()=>(G.opposition?.base??G.difficulty)===3;
export function updateSupplies(dt) {
  const p=G.player;
  if(G.mode!=='play'||p.air&&!G.drop.reentry)return;
  if(G.nextSupply===null)G.nextSupply=G.t+15;
  if(G.t>=G.nextSupply&&G.supplies.length<3&&G.ring.r>28)inbound();
  for(const c of G.supplies){
    emit(c,dt);
    if(nightmare()&&!c.open)contest(c,dt);
  }
  for(let i=G.salvage.length-1;i>=0;i--){
    const c=G.salvage[i];seat(c,dt);contest(c,dt);
  }
  if(G.watch)recoverPlayer(dt);
  if(G.relay&&G.t>G.relay.until){G.relay.mesh.removeFromParent();removeBox(G.relay.block);G.relay=null}
}

// Doors, reach, visibility and ownership are shared by all three claimants.
function reachable(p,c){
  if(c.salvaged)return !c.vy&&range(p,c)<2.58&&Math.abs(p.y-c.y)<1.38&&
    lineOfSight(p.x,p.y+Math.min(1.4,p.eye||1.4),p.z,c.x,c.y+.64,c.z);
  const x=p.x-c.x,z=p.z-c.z;
  if(Math.hypot(x,z)>3.46||Math.abs(p.y-c.y)>2.63)return false;
  if(p.y>c.y+2.18)return true;
  const r=c.destroyed?0:1.16/Math.max(.12,Math.abs(x),Math.abs(z));
  return lineOfSight(p.x,p.y+1.21,p.z,c.x+x*r,c.y+1.17,c.z+z*r,c);
}
function issue(p,c){
  c.open=true;c.openAt=G.t;c.owner=p.id;
  if(p.ordnance)dropArms(p,c.salvaged?c:null);
  if(c.salvaged){
    c.group.removeFromParent();G.salvage.splice(G.salvage.indexOf(c),1);
  }else{
    advanceArmor(p,0,true);p.beacons=(p.beacons||0)+1;
  }
  p.ordnance=true;p.kit=c.kit||1;
  p.ammo=c.ammo||[ORDNANCE[0].cap,ORDNANCE[p.kit].cap];
  if(p.ai){
    const a=p.ai;
    p.gun=1;
    a.mag=p.ammo[1];a.reload=a.brain=0;
    p.fireTimer=Math.max(.391,p.fireTimer);
    a.drawAt=G.t;a.prevArm=0;
    a.burst=7;a.blockedTube=a.shift=0;
    a.route=a.dropGoal=a.flank=a.cover=null;
  }
  for(const m of G.bots)if(m.objective===c||m.ai?.dropGoal?.pod===c){
    m.objective=m.ai.dropGoal=m.ai.route=null;m.ai.brain=0;
  }
  c.raider=null;
  if(c.salvaged){if(p===G.player)G.A?.pickup(false)}else G.A?.openPod(c);
}
function approach(u,c){
  if(c.salvaged)return {x:c.x,y:c.y,z:c.z,pod:c,kind:'relay',until:G.t+.85};
  let best=null,min=Infinity;
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    const x=c.x+Math.sin(a)*2.36,z=c.z+Math.cos(a)*2.36;
    const d=Math.hypot(x-u.x,z-u.z),y=ground(x,z);
    if(d<min&&Math.abs(y-c.y)<1.42&&freeAt(x,z,.47,y)&&reachable({x,y,z},c)){
      min=d;best={x,y,z,pod:c,until:G.t+1.15,kind:'relay'};
    }
  }
  return best||{x:c.x,z:c.z,pod:c,kind:'relay',until:G.t+1};
}
function contest(c,dt){
  let u=c.raider;
  const fit=m=>m&&(m.team?nightmare():c.salvaged)&&
    alive(m)&&!m.air&&!m.action&&!m.shove&&!m.ordnance&&m.ai&&!m.ai.reviving&&!m.ai.guarding;
  // A distant runner cannot reserve a rack against someone already there.
  if(c.salvaged&&c.raider&&(!fit(u)||!reachable(u,c))&&G.t>=(c.scan||0)){
    c.scan=G.t+.16;
    for(const m of G.bots)if(m!==u&&fit(m)&&!m.ai.dropGoal&&reachable(m,c)){
      if(u.ai.dropGoal?.pod===c)u.ai.dropGoal=u.ai.route=null;
      u.ai.brain=0;u=c.raider=m;c.take=0;c.retry=G.t+8;break;
    }
  }
  const outside=range(c,G.ring)>G.ring.r-3;
  if(!fit(u)||range(u,c)>97||G.t>c.retry||outside&&(!c.salvaged||!reachable(u,c))){
    if(u?.ai){u.ai.dropGoal=null;u.ai.brain=0;u.ai.route=null}
    c.raider=null;c.take=0;
    if(G.t<(c.check||0))return;
    c.check=G.t+.44;
    if(outside&&!c.salvaged)return;
    let close=c.salvaged?34:94;
    for(const m of G.bots){
      if(!fit(m)||m.ai.dropGoal)continue;
      const d=range(m,c);
      if(d<close&&(m.team||d<11)&&(!outside&&!m.ai.mission||reachable(m,c))){close=d;c.raider=m}
    }
    u=c.raider;
    if(!u)return;
    c.retry=G.t+24;
  }
  const ai=u.ai;
  if(!ai.mission&&(!ai.dropGoal||G.t>=ai.dropGoal.until)){
    ai.dropGoal=approach(u,c);ai.brain=0;
  }
  if(c.salvaged&&!u.team&&alive(G.player)&&!G.player.ordnance&&range(c,G.player)<4&&G.t-c.start<4||
    !c.landed||!u.ground||ai.throwing||ai.slideT>0||u.ride||!reachable(u,c)){
    c.take=0;return;
  }
  // Give the player a chance to contest the crate. Exactly one owner
  // gets the equipment, even if several squads approach on the same tick.
  c.take=(c.take||0)+dt;
  if(c.take<.69)return;
  issue(u,c);
  if(range(c,G.watch?.unit||G.player)<61)toast((c.salvaged?(u.team?'敌方':u.name)+'拾取':'敌方夺取空投')+'  ·  '+ORDNANCE[u.kit].name,1.94,'kill');
}

export function claimPod(p,canAct,box) {
  let c=G.supplies.find(c=>c.landed&&!c.open&&reachable(p,c));
  if(G.salvage.length){
    const offset=a=>{
      const d=range(p,a),f=((p.x-a.x)*Math.sin(p.yaw)+(p.z-a.z)*Math.cos(p.yaw))/Math.max(.01,d);
      return 8*(1-f)+.36*Math.abs(p.pitch-Math.atan2(a.y+(a.salvaged?.52:a.death?.42:1.19)-p.y-p.eye,d))+.061*d;
    };
    let best=c?offset(c):Infinity;
    if(box&&offset(box)<best){best=offset(box);c=null}
    for(const a of G.salvage)if(reachable(p,a)){
      const s=offset(a);
      if(s<best){best=s;c=a}
    }
  }
  if(!c)return false;
  const special=ORDNANCE[c.kit||1];
  p.interact={kind:'supply',pod:c,text:c.salvaged?(p.ordnance?'交换整套 · 放下熔芯和'+ORDNANCE[p.kit].name:'拾取空投武器'):c.destroyed?'回收空投物资':'接收轨道空投'};
  if(!canAct||!hit('KeyE')||p.throwPending)return true;
  issue(p,c);
  p.adsOn=p.holster=p.grenade=p.semi=false;
  p.cut=null;p.fireBuffer=p.autoReloadAt=0;p.inspect=p.reload=-1;p.recoilIdx=0;
  if(c.salvaged)p.gun=1;
  p.swap=1;p.raising=true;p.fireT=.28;
  if(!p.ammo[p.gun])p.autoReloadAt=G.t+.36;
  p.interact=null;
  toast('熔芯  ·  '+special.name+(c.salvaged?'':'  ·  便携式复活器 +1'),2.75,'knock');
  return true;
}

// A deployed transmitter commits only after the uninterrupted hold.
function spawnSpace(p,side) {
  for(let j=0;j<30;j++){
    const a=p.yaw+side*(1.1+j*2.4),r=2.55+j*.175;
    const x=p.x-Math.sin(a)*r,z=p.z-Math.cos(a)*r,y=topAt(x,z);
    if(Math.abs(y-p.y)<2.5&&freeAt(x,z,.58,y)&&Math.hypot(x,z)<173)return {x,y,z};
  }
  return null;
}
function recall(u,spot) {
  const {id,name,legend,char,kills,assists,damage,knocks}=u;
  Object.assign(u,makeUnit({id,name,legend,char,kills,assists,damage,knocks,team:0,
    x:spot.x,z:spot.z,y:spot.y+32,goal:spot,dropAfter:true,air:true,
    reviver:null,deathT:null,flinch:0}));
  if(u===G.player){
    initPlayer(u);returnPilot(u,spot);return;
  }
  initBot(u);char.dead=false;char.deadT=-1;char.setVisible(true);
  char.root.position.set(u.x,u.y,u.z);
}

export function deployRelay(p,dt,canAct){
  if(!down('KeyH')||!canAct||p.throwPending||!p.ground||p.slide>0){
    p.deploy=null;return false;
  }
  const lost=G.my.filter(u=>u.eliminated);
  if(!p.beacons||!lost.length||G.relay){
    if(hit('KeyH'))toast(!p.beacons?'需要空投中的便携式复活器':!lost.length?'暂无已淘汰队友':'复活器正在引导返场',1.45);
    p.deploy=null;return false;
  }
  if(!p.deploy){
    if(G.t-p.lastHit<.38||p.relayLock>G.t)return false;
    const pos=spawnSpace(p,1);
    if(!pos){toast('附近缺少开阔落点',1.6);return false}
    p.deploy={start:G.t,x:p.x,z:p.z,pos};
  }
  const d=p.deploy;
  if(range(p,d)>1.45||p.lastHit>=d.start){
    p.relayLock=G.t+.54;p.deploy=null;toast('复活引导中断',1.1);return true;
  }
  const k=Math.min(1,(G.t-d.start)/2.5);
  p.reload=-1;p.adsOn=false;p.inspect=-1;p.autoReloadAt=0;
  p.interact={kind:'relay',text:'[H] 引导队友返场  '+(2.5*(1-k)).toFixed(1)+'s',progress:k};
  if(k>=1)activateRelay(p,d,lost);
  return true;
}

function activateRelay(p,d,lost){
    const mesh=relayModel(G.E.M),{x,y,z}=d.pos;
    mesh.position.set(x,y,z);G.E.scene.add(mesh);
    const block=hardness('beacon',94,()=>addBoxC(x,z,.63,.63,y,y+1.42,{kind:'metal',ghost:true,shot:true,noAO:true}),()=>{mesh.visible=false});
    G.relay={mesh,block,until:G.t+5};
    p.beacons--;p.deploy=null;p.interact=null;
    for(const [i,u] of lost.entries())recall(u,i?spawnSpace(p,-1)||d.pos:d.pos);
    G.A?.signalRelay();G.FX.light(v.set(x,y+1.72,z),0x4affbd,19,1.14,9);
    toast('返场信标已启动   ·   '+lost.map(u=>u.name).join('、')+' 正在空降',2.48,'ult');
}

// An available teammate must physically reach an unopened pod. Only this
// carrier can spend the beacon. No pod, no free return on a timer.
function recoverPlayer(dt) {
  const w=G.watch,team=G.my.filter(u=>u.alive&&!u.down&&!u.air);
  if(!team.length)return;
  const t=G.t,R=G.ring,inside=c=>range(c,R)<R.r-1;
  let runner=w.runner,pod=w.pod;
  if(!team.includes(runner)||!runner.beacons&&(!pod||pod.open||!inside(pod))){
    let best=Infinity;
    pod=null;runner=team.find(a=>a.beacons);
    if(!runner){
      for(const a of team)for(const c of G.supplies){
        if(c.open||!inside(c))continue;
        const score=range(a,c);
        if(score<best){best=score;pod=c;runner=a}
      }
    }
    w.runner=runner;w.pod=pod;w.stage=0;
    for(const a of G.my)if(a.ai){a.ai.transmit=null;a.ai.mission=null;a.ai.brain=0;a.ai.route=null;}
  }
  if(!runner){
    const more=G.supplies.length<3&&R.r>28;
    if(more)G.nextSupply=Math.min(G.nextSupply,t+2);
    w.status=more?'等待轨道空投':'无可用空投 · 观战至小队结算';
    // With no remaining beacon, play the ring together.
    for(const u of team)u.ai.mission={x:R.tx+2*(u.id%2?1:-1),z:R.tz,kind:'guard'};
    return;
  }
  const ai=runner.ai;
  for(const m of team)if(m!==runner){
    const d=range(m,runner);
    m.ai.mission={x:runner.x+(m.id%2?4:-4),z:runner.z-2,kind:d>9?'relay':'guard'};
  }
  if(runner.beacons){
    ai.mission={x:runner.x,z:runner.z,kind:'relay'};
    if(ai.reviving||!runner.ground||t-runner.lastHit<1.26||G.relay||!inside(runner)){
      if(!inside(runner))ai.mission={x:R.tx,z:R.tz,kind:'relay'};
      w.status=runner.name+(ai.reviving?' 正在救援队友':' 正在寻找安全落点');
      ai.transmit=null;w.stage=0;return;
    }
    if(!ai.transmit){
      const pos=spawnSpace(runner,1);
      if(!pos){
        ai.mission={x:R.tx,z:R.tz,kind:'relay'};
        w.status='正在寻找开阔落点';return;
      }
      ai.transmit={start:t,pos,x:runner.x,z:runner.z};
      ai.slideT=0;
      runner.vx=runner.vz=0;
      G.A?.aidKit();
    }
    const a=ai.transmit;
    if(runner.lastHit>=a.start||range(runner,a)>1.45){
      ai.transmit=null;w.stage=0;return;
    }
    w.stage=Math.min(1,(t-a.start)/2.5);
    w.status=runner.name+' 正在部署召回器  '+(2.5*(1-w.stage)).toFixed(1)+'s';
    if(w.stage>=1){
      activateRelay(runner,a,G.my.filter(u=>u.eliminated));
      for(const m of team){m.ai.mission=m.ai.transmit=m.ai.route=null;m.ai.brain=0;}
    }
    return;
  }
  const dist=range(pod,runner);
  if(!ai.mission||ai.mission.pod!==pod||t>=ai.mission.until){
    ai.mission=approach(runner,pod);ai.brain=0;
  }
  w.status=runner.name+(pod.landed?' 正在夺取召回器':' 正在赶往空投')+'  '+Math.round(dist)+'m';
  if(!reachable(runner,pod)||!pod.landed||ai.reviving||!runner.ground)return;
  issue(runner,pod);
  w.status=runner.name+' 已取得便携式召回器';
}
