import * as THREE from 'three';
import {G,toast} from './state.js';
import {addBoxC,removeBox,freeAt,ground,topAt,query,lineOfSight} from '../world/collision.js';
import {cargoModel,relayModel} from './payload.js';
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
  for(const pod of G.supplies||[]){
    if(pod.block){obstacle(pod.block,-1);removeBox(pod.block)}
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
  const item={...point,...cargoModel(G.E.M),start:G.t,eta:G.t+8.5,open:false,landed:false,id:G.supplies.length+1};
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

function touchdown(c) {
  c.body.position.y=0;c.body.rotation.set(0,0,0);
  c.landed=true;c.ring.visible=false;
  c.block=addBoxC(c.x,c.z,2.15,2.15,c.y-.22,2.59,{kind:'metal',noAO:true});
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
  if(c.open) {
    const k=ease(Math.min(1,(G.t-c.openAt)/.72));
    c.beam.scale.y=1-k;
    if(k===1&&c.opened)return;
    for(const panel of c.doors) {
      panel.position.y=1.226-.74*k;panel.position.z=.985+.49*k;
      panel.rotation.x=-k*1.27;
    }
    if(k===1){c.beam.visible=false;c.opened=true}
  }else{
    c.beam.scale.x=c.beam.scale.z=1+.21*Math.sin(G.t*6);
    if(Math.random()<dt*5.6){
      G.FX.trail(v.set(c.x+.26*Math.sin(G.t),c.y+2.61,c.z),[.86,.14,.065],1.25,2.45);
    }
  }
}
export function updateSupplies(dt) {
  const p=G.player;
  if(G.mode!=='play'||p.air&&!G.drop.reentry)return;
  if(G.nextSupply===null)G.nextSupply=G.t+15;
  if(G.t>=G.nextSupply&&G.supplies.length<3&&G.ring.r>28)inbound();
  for(const c of G.supplies)emit(c,dt);
  if(G.watch)recoverPlayer(dt);
  if(G.relay&&G.t>G.relay.until){G.relay.mesh.removeFromParent();G.relay=null}
}

export function claimPod(p,canAct) {
  const c=G.supplies.find(c=>c.landed&&!c.open&&range(p,c)<3.52&&Math.abs(c.y-p.y)<2.66);
  if(!c)return false;
  if(p.y<c.y+2.15){
    const s=Math.max(1.12/Math.max(.01,Math.abs(p.x-c.x),Math.abs(p.z-c.z)),0);
    if(!lineOfSight(p.x,p.y+1.24,p.z,c.x+(p.x-c.x)*s,c.y+1.15,c.z+(p.z-c.z)*s))return false;
  }
  p.interact={kind:'supply',text:'[E]  接收轨道空投',sub:'红甲  ·  熔芯机枪  ·  断层重炮  ·  便携式复活器'};
  if(!canAct||!hit('KeyE')||p.throwPending)return true;
  c.open=true;c.openAt=G.t;
  advanceArmor(p,0,true);
  p.ordnance=true;p.beacons++;p.ammo=ORDNANCE.map(w=>w.cap);
  p.adsOn=p.holster=p.grenade=p.semi=false;
  p.fireBuffer=p.autoReloadAt=0;p.inspect=p.reload=-1;p.recoilIdx=0;
  p.swap=1;p.raising=true;p.fireT=.28;
  G.A?.openPod(c);
  p.interact=null;
  toast('特装武器已装配   ·   便携式复活器 +1',2.75,'knock');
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
    G.relay={mesh,until:G.t+5};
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
      ai.slideT=ai.healT=0;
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
  const x=runner.x-pod.x,z=runner.z-pod.z;
  const r=1.14/Math.max(.1,Math.abs(x),Math.abs(z));
  const canReach=dist<3.42&&Math.abs(pod.y-runner.y)<2.61&&
    (runner.y>pod.y+2.2||lineOfSight(runner.x,runner.y+1.22,runner.z,pod.x+x*r,pod.y+1.14,pod.z+z*r));
  // The center of a landed pod is solid. Choose a walkable approach
  // just outside a door, even when the shortest bearing is blocked.
  if(!ai.mission||ai.mission.pod!==pod||t>=ai.mission.until){
    let min=Infinity;
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      const spot={x:pod.x+Math.sin(a)*2.36,z:pod.z+Math.cos(a)*2.36};
      const d=range(runner,spot);
      if(d<min&&freeAt(spot.x,spot.z,.47)&&Math.abs(ground(spot.x,spot.z)-pod.y)<1.42){
        min=d;ai.mission={...spot,pod,until:t+1.15,kind:'relay'};
      }
    }
    if(!isFinite(min))ai.mission={...pod,pod,kind:'relay',until:t+1};
    ai.brain=0;
  }
  w.status=runner.name+(pod.landed?' 正在夺取召回器':' 正在赶往空投')+'  '+Math.round(dist)+'m';
  if(!canReach||!pod.landed||ai.reviving||!runner.ground)return;
  pod.open=true;pod.openAt=t;
  advanceArmor(runner,0,true);runner.beacons=1;
  runner.ordnance=true;ai.mag=42;ai.brain=0;ai.route=null;
  G.A?.openPod(pod);
  w.status=runner.name+' 已取得便携式召回器';
}
