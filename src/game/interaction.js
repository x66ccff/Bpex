// Grounded, interruptible pair actions. One record owns the actor, victim,
// camera, speech and finish time. The rest of the match never pauses.
import * as THREE from 'three';
import {G,toast} from './state.js';
import {down} from '../core/input.js';
import {lineOfSight,moveUnit,freeAt,floorAt} from '../world/collision.js';
import {clamp,angDiff,lerp} from '../core/math.js';
import {pairCall,interruptCall} from './comms.js';
import {posePair,pairedCamera,resetPairCamera} from './choreography.js';

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const visible=(a,b)=>Math.abs(a.y-b.y)<.87&&lineOfSight(a.x,a.y+1.23,a.z,b.x,b.y+.55,b.z);
export function finishTarget(u,reach=2.62) {
  if(!u.ground||u.down||u.air||u.action||u.finishAfter>G.t)return null;
  let best=null,score=Infinity;
  for(const v of G.units){
    if(!v.down||v.team===u.team||v.air||!v.alive||v.reviver||v.action||!v.ground)continue;
    const d=dist(u,v);
    if(d>reach)continue;
    const facing=((u.x-v.x)*Math.sin(u.yaw)+(u.z-v.z)*Math.cos(u.yaw))/Math.max(.001,d);
    if(u===G.player&&d>1.05&&facing<.41)continue;
    if(!visible(u,v))continue;
    const k=d-.8*facing;
    if(k<score){best=v;score=k}
  }
  return best;
}
export function beginPair(a,b,finish=false) {
  if(!a||!b||!a.alive||a.down||!b.alive||!b.down||a.action||b.action||
    finish===(a.team===b.team)||a.air||b.air||!a.ground||!b.ground||
    !visible(a,b)||dist(a,b)>2.9||b.reviver&&b.reviver!==a)return false;
  const local=a===G.player||b===G.player;
  const r={a,b,local,finish,span:finish?6:3,start:G.t,prev:-1,time:0,
    dir:Math.atan2(a.x-b.x,a.z-b.z),cue:Math.random()<.5?30:31,
    shout:finish&&(a.team===0||a.legend===0)&&G.t-(G.comms?.calls['com'+a.legend+'_54']??-18)>17};
  a.action=b.action=r;G.actions.push(r);
  if(!finish){
    b.reviver=a;b.recover=.001;
    if(a.ai)a.ai.reviving=b;else a.reviving=b;
  }
  for(const u of [a,b]){
    u.vx=u.vz=u.vy=u.speed=0;
    if(u.ai){
      u.ai.throwing=u.ai.flank=u.ai.pursue=u.ai.route=null;
      u.ai.slideT=u.ai.reload=u.ai.healT=u.ai.crouchT=0;
    }
  }
  if(local){
    const p=G.player,model=G.drop.pilot;
    r.yaw=p.yaw;r.pitch=p.pitch;
    if(!finish){
      const ally=a===p?b:a;
      for(const sign of [ally.ai.strafe,-ally.ai.strafe]){
        const dx=sign*Math.cos(r.dir),dz=-sign*Math.sin(r.dir);
        const x=ally.x+dx,z=ally.z+dz;
        if(freeAt(x,z,.44,ally.y)&&Math.abs(floorAt(x,z,ally.y)-ally.y)<.37&&
          lineOfSight(ally.x,ally.y+.45,ally.z,x,ally.y+.45,z)){
          r.aside={dx,dz};break;
        }
      }
    }
    G.pair=r;G.restoreView=false;G.ui.inv=G.ui.map=false;
    G.banner=G.toast=null;G.ui.healWheel=G.ui.wheel=null;
    p.swap=p.kick=p.punchCam=p.land=p.fireBuffer=p.jumpBuffer=p.pitchReturn=p.yawReturn=p.autoReloadAt=p.ads=p.slide=p.boost=0;
    p.throwT=p.reload=p.punch=p.inspect=p.heal=-1;
    p.grenade=p.throwPending=p.throwQueued=p.pendingPunch=p.adsOn=false;
    p.interact=p.deploy=p.climb=null;p.arc.length=0;
    G.A?.slide(false);G.A?.aim(false);
    if(!finish)G.A?.aidKit();
    model.dead=false;model.deadT=-1;model.toppled=false;model.setVisible(true);
    model.root.rotation.set(0,p.yaw,0,'YXZ');model.root.position.set(p.x,p.y,p.z);
    Object.assign(model.s,{air:0,sky:0,sprint:0,jet:0,slide:0,speed:0,turn:0,stand:0,down:p.down?1:0,fall:p.down?1:0,startFall:p.down?1:0,startUp:0,sight:0,help:0,yaw:p.yaw});
    model._lastRootPos.copy(model.root.position);
  }
  if(finish&&b.team===0)interruptCall(b);
  return true;
}
function release(r,why){
  const {a,b}=r;
  if(r.done)return;
  r.done=true;
  const at=G.actions.indexOf(r);if(at!==-1)G.actions.splice(at,1);
  for(const u of [a,b]){
    u.action=null;
    u.char?.gear.clench(false);
    if(u.ai){
      u.ai.reviving=u.ai.pursue=u.ai.route=null;u.ai.brain=0;u.ai.goal=null;
      u.fireTimer=Math.max(u.fireTimer,.22);
    }
  }
  if(b.reviver===a){b.reviver=null;b.recover=0}
  if(a.reviving===b)a.reviving=null;
  if(!why&&!r.finish){a.vx=a.vz=0;b.vx=b.vz=0;}
  if(why==='hit'&&a.ai)a.ai.target=null;
  if(r.finish)a.finishAfter=G.t+(why==='release'&&a===G.player?.171:why?3.6:.39);
  if(r.local){
    const p=G.player;
    G.pair=null;G.drop.pilot.setVisible(false);
    resetPairCamera(r);
    G.restoreView=true;p.interact=null;p.fireBuffer=0;
    p.actionLatch=down('KeyE');p.shake=0;p.roll=0;
    if(!why&&!p.holster){G.VM.st.hol=.527;G.VM.st.gm=0;}
    if(r.charge?.end>G.A?.ctx?.currentTime){
      r.charge.g.gain.setTargetAtTime(0,G.A.ctx.currentTime,.023);
    }
    if(why&&why!=='release'){
      toast(r.finish?'处决被打断':'救援中断',1.14,'knock');
      G.A?._play('snap',{bus:'ui',gain:.42,rate:.78});
    }
    if(why&&G.radio?.action===r){
      G.A?.endSpeech();G.radio=null;G.comms.next=G.t;
    }
  }
}
export function clearPairs(){
  while(G.actions?.length)release(G.actions.at(-1),'release');
}
export function cancelPair(u,why='hit') {
  const r=u?.action;
  if(r)release(r,why);
}
const follow=(u,v,k)=>{u.yaw+=angDiff(u.yaw,Math.atan2(u.x-v.x,u.z-v.z))*k};
// Kneeling or separating at a ledge must not move either participant
// over empty air. Keep supported steps, including on slopes and stairs.
function plant(u,other,dt,r){
  if(!u.ground||!u.vx&&!u.vz)return;
  const y=floorAt(u.x+u.vx*dt,u.z+u.vz*dt,u.y,r*.95);
  if(y<u.y-.43||Math.abs(y-other.y)>Math.max(.56,Math.abs(u.y-other.y)+.005))u.vx=u.vz=0;
}
export function updatePairs(dt,revive,eliminate) {
  for(let i=G.actions.length-1;i>=0;i--){
    const r=G.actions[i];if(!r||r.done)continue;
    const {a,b,local,finish}=r;
    if(a===G.player)a.fireT=Math.max(0,a.fireT-dt);
    const t=r.time=Math.min(r.span,G.t-r.start+dt);
    if(a===G.player&&(!down('KeyE')||G.ui.map||G.ui.inv)){release(r,'release');continue}
    if(!a.alive||a.down||!b.alive||!b.down||a.air||b.air||G.mode!=='play'||
        finish&&(!visible(a,b)||dist(a,b)>3.02)){release(r,'lost');continue}
    const k=1-Math.exp(-dt*11.5);
    const stepAside=r.aside&&t>2.47;
    if(!stepAside||a!==G.player)follow(a,b,k);
    if(!stepAside||b!==G.player)follow(b,a,k);
    const d=dist(a,b);
    const goal=finish
      ?1.088-.118*THREE.MathUtils.smoothstep(t,1.38,1.88)+.107*THREE.MathUtils.smoothstep(t,5.1,5.6)
      :1.031-.107*THREE.MathUtils.smoothstep(t,.288,1.08)+.121*THREE.MathUtils.smoothstep(t,1.36,2.47);
    const v=stepAside?0:clamp((d-goal)*9.3,-2.38,4.12);
    const pull=!finish&&a===G.player&&v>0?THREE.MathUtils.smoothstep(t,.211,.334)*.571:0;
    const angle=d>.025?Math.atan2(a.x-b.x,a.z-b.z):r.dir;
    const x=v*Math.sin(angle),z=v*Math.cos(angle);
    a.vx=-x*(1-pull);a.vz=-z*(1-pull);
    b.vx=x*pull;b.vz=z*pull;
    if(stepAside){
      // Part naturally on standing; leave the human's aim and feet still.
      const ally=a===G.player?b:a;
      const ease=2.54*Math.sin(Math.PI*(t-2.47)/.53);
      ally.vx=r.aside.dx*ease;ally.vz=r.aside.dz*ease;
    }
    plant(a,b,dt,.4);
    a.vy-=23*dt;moveUnit(a,dt,.4,176);a.speed=Math.hypot(a.vx,a.vz);
    plant(b,a,dt,.39);
    b.vy-=23*dt;moveUnit(b,dt,.39,176);
    if(finish&&t>.78&&(dist(a,b)>1.29||dist(a,b)<.52||Math.abs(a.y-b.y)>.57)){
      release(r,'reach');continue;
    }
    if(!finish)b.recover=t;
    const cue=(time)=>r.prev<time&&t>=time;
    const onScreen=local||dist(G.watch?.unit||G.player,a)<95;
    if(onScreen)posePair(r,dt,cue);
    if(local){
      if(cue(finish?Math.max(.61,r.reply||0):.48))pairCall(r,finish?r.cue:33);
      // The attacker speaks before the uppercut. A landing call belongs
      // to the impact on the floor, after the airborne beat is over.
      if(finish){
        if(r.shout&&cue(4.432))pairCall(r,54);
        if(!r.shout&&a.legend!==0&&cue(a.legend===2?4.724:5.11))pairCall(r,32);
        if(!r.shout&&a.legend===0&&a===G.player&&cue(5.875))pairCall(r,32);
      }
      pairedCamera(r,dt);
    }
    r.prev=t;
    if(t<r.span-.00001)continue;
    release(r,null);
    if(finish){
      if(onScreen&&b.char)b.char.toppled=true;
      a.finishes=(a.finishes||0)+1;
      // Only a committed six-second takedown restores the executor.
      a.hp=100;a.shield=a.shieldMax;a.shortage=null;a.restored=G.t;
      eliminate(b,a);
      if(a===G.player){
        a.hurt=0;a.crackedAt=-9;
        toast('处决  '+b.name,1.9,'kill');
        G.A?._play('latch',{bus:'ui',gain:.49,rate:1.17,when:.33});
        G.A?._play('servoHeal',{bus:'ui',gain:.25,rate:1.41,when:.25});
      }
    }else{
      a.revives=(a.revives||0)+1;revive(b);
      if(local)G.A?._play('lock',{bus:'sfx',cat:'tool',gain:.38,rate:1.14});
    }
  }
}
