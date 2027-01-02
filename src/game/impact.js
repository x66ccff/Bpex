// Shared launch, flight and recovery. The dynamic body follows the same
// solid walls, steps and breakable surfaces used by locomotion.
import * as T from 'three';
import {inertia} from './ragdoll.js';
import {G} from './state.js';
import {clamp} from '../core/math.js';
import {moveUnit,freeAt,footSurface,lineOfSight,query,treadAt} from '../world/collision.js';
import {noise} from './perception.js';

const s=T.MathUtils.smoothstep;
const pt=new T.Vector3();

export function throwBody(u,x,z,speed,lift,power,hand=false){
  // A medic's brace keeps the pair together, even under gunfire.
  if(u.action&&!u.action.finish||hand&&(u.shove||G.t<u.bracedUntil))return;
  const len=Math.hypot(x,z);
  if(len<.014){x=Math.sin(u.yaw);z=Math.cos(u.yaw)}
  else{x/=len;z/=len}
  const side=x*Math.cos(u.yaw)-z*Math.sin(u.yaw);
  const back=x*Math.sin(u.yaw)+z*Math.cos(u.yaw);
  const weight=hand?.24:.47;
  u.vx=u.vx*weight+x*speed;u.vz=u.vz*weight+z*speed;
  u.vy=Math.max(u.vy,lift);
  u.ground=false;u.blastAt=G.t;u.impulse=power;
  u.brawl=u.cut=null;
  if(u.ai){
    u.ai.slideT=0;u.ai.throwing=u.ai.route=u.ai.reel=null;
  }
  if(power<.204)return;
  const load=u===G.player&&(u.shove?.load||u.climb?.load||u.reload>=0);
  u.shove={load,hand,power,x,z,back,side,sign:Math.sign(side||back||1),age:0,rest:0,span:hand?.394:.536+power*.433,w:0};
  if(u.char)inertia(u.char,u.shove,u);
  if(u===G.player){
    u.arc.length=0;u.deploy=u.climb=u.interact=null;
    u.slide=u.fireBuffer=u.jumpBuffer=u.slideInput=u.boost=0;
    u.adsOn=u.grenade=u.throwPending=u.throwQueued=u.pendingPunch=false;
    u.punch=u.throwT=u.reload=u.inspect=-1;
    u.shake=Math.max(u.shake,hand?.031:.04*power);
    G.A?.slide(false);
  }
}

function thud(u,f,wall){
  const P=G.player;
  if(Math.hypot(u.x-P.x,u.z-P.z)>25)return;
  if(u===P&&u.down&&!wall)u.kneeContact=true;
  const level=.524+Math.min(.32,Math.abs(u.landVy||0)*.034)+f.power*.273;
  G.A?.contact(u,wall?'metal':footSurface(u,true),wall?'rifle':'fall',wall?.62:level);
  if(u===P){P.land=wall?.22:.61;P.shake=wall?.039:.029}
  G.FX?.dust(pt.set(u.x,u.y+(wall?.61:.022),u.z),wall?3:f.hand?4:7);
  noise(u,wall?10:16);
}

export function airborne(u,dt){
  const f=u.shove;
  const steps=Math.max(1,Math.ceil(dt*108)),h=dt/steps;
  for(let i=0;i<steps;i++){
    f.age+=h;
    const slow=Math.exp(-h*(u.ground?16:f.hand?1.224:.68));
    u.vx*=slow;u.vz*=slow;u.vy-=23*h;
    u.blockedX=u.blockedZ=false;
    moveUnit(u,h,.4,176);
    // Ascending past the lip of a crater is different from landing.
    // A real head strike clears vertical speed before the floor test.
    if(u.ground&&u.landVy>0){u.vy=u.landVy;u.ground=false}
    if(u.blockedX||u.blockedZ){
      if(!f.wall&&Math.hypot(u.vx,u.vz)>4.6){
        f.wall=f.age;thud(u,f,true);
      }
      if(u.blockedX)u.vx*=-.143;
      if(u.blockedZ)u.vz*=-.143;
    }
    if(!u.ground)f.rest=0;
    else{
      if(!f.rest&&!f.hit){f.hit=f.age;thud(u,f,false)}
      f.rest+=h;
    }
  }
  u.speed=Math.hypot(u.vx,u.vz);
  f.up=s(f.rest,f.hand?.059:.107,f.span);
  f.w=s(f.age,0,f.hand?.111:.216)*(1-f.up);
  if(u.ai){
    u.fireTimer=Math.max(.061,u.fireTimer-dt);
    u.ai.brain=0;
  }else{
    u.ads*=Math.exp(-24*dt);
    u.eye=T.MathUtils.lerp(u.down?.62:1.65,(f.hand?1.164:.754)-(f.hand?.257:.314)*s(f.rest,0,.115),f.w);
    u.stepLift=u.strafe=0;
    if(u.ground)u.jumps=0;
  }
  if(f.rest>=f.span){
    u.shove=null;u.bracedUntil=G.t+.663;
    u.vx=u.vz=u.speed=0;
  }
}

// A runner can see the raised edge of a torn roof before reaching it.
// Use the existing jump and landing physics, even if its support gives way.
const ledges=[];
function bound(u,dt){
  const a=u.ai;
  if(!a||!u.ground||u.vy>0||u.ride||u.action||u.brawl||a.slideT||a.reviving||
     a.throwing||a.ledgeUntil>G.t||a.probeAt>G.t)return;
  const v=Math.hypot(u.vx,u.vz);
  if(v<2.7)return;
  a.probeAt=G.t+.058;
  const t=.33+.38/v,x=u.x+t*u.vx,z=u.z+t*u.vz;
  query(x-.13,z-.13,x+.13,z+.13,ledges);
  for(const b of ledges){
    if(!b.frame?.ride||!b.frame.start||b.kind!=='barrier'||b.ghost||
       x<b.minX-.13||x>b.maxX+.13||z<b.minZ-.13||z>b.maxZ+.13)continue;
    const rise=b.y1-u.y;
    if(rise<.451||rise>1.488||!freeAt(x,z,.37,b.y1+.13)||
       !freeAt(u.x,u.z,.39,b.y1+.27))continue;
    u.vy=Math.sqrt(46*(rise+.168))-11.5*dt;
    u.ground=false;a.ledgeUntil=G.t+.823;a.toe=false;
    if(Math.hypot(G.player.x-u.x,G.player.z-u.z)<19)G.A?.contact(u,footSurface(u,true),'takeoff',.66);
    return;
  }
}
// Resolve body contact before the wall sweep. Both sides see the other
// body's most recent position. Keep the turn local to this move so a dash
// can brush a shoulder and resume its heading instead of veering away.
export function advance(u,dt){
  const {vx,vz}=u,pl=u.isPlayer;
  if(dt>0&&!u.down&&!u.shove){
    if(!pl)bound(u,dt);
    if(pl){
      for(const b of G.units)if(b.team||b!==u&&(!u.ground||!b.ground))pass(u,b,dt);
    }else if(u.team||!u.ground||!G.player.ground)pass(u,G.player,dt);
  }
  moveUnit(u,dt);
  u.vx=vx;u.vz=vz;
  if(pl)return;
  if(u.ground)u.arcPush=u.arcSide=0;
  const a=u.ai;
  // Contact on the moving surface precedes the capsule settling on a
  // stair. Keep the metallic attack with the leading boot, only once.
  if(a?.ledgeUntil>G.t&&!a.toe&&!u.ground&&u.vy< -3&&!u.down&&!u.shove&&
     Math.hypot(G.player.x-u.x,G.player.z-u.z)<22){
    const f=treadAt(u.x,u.z,u.y,.092);
    if(u.y-f<.064&&f-u.y<.22){
      G.A?.contact(u,footSurface(u,true),'toe',Math.min(.89,.11*-u.vy));
      a.toe=true;
    }
  }
}

// A jumper commits to one shoulder early. The lateral part of the arc
// fades as soon as the trajectories separate. The input speed is unchanged.
function arc(u,b,x,z,y,dt){
  const vx=u.vx,vz=u.vz,v=Math.hypot(vx,vz);
  const rx=vx-b.vx,rz=vz-b.vz,q=Math.hypot(rx,rz);
  if(v<1.6||q<2){u.arcPush=u.arcSide=0;return}
  const a=rz/q,c=-rx/q;
  const t=-(x*rx+z*rz)/(q*q);
  const miss=x*a+z*c;
  const height=y+(u.vy-b.vy)*t-(b.ground?11.5*t*(t-dt):0);
  let want=0;
  if(t>0&&t<.488&&Math.abs(miss)<.916&&height<(b.eye??1.65)+.227&&height>-1.879){
    if(!u.arcSide){
      let side=Math.sign(miss)||1;
      const px=b.x+t*b.vx,pz=b.z+t*b.vz;
      if(!freeAt(px+side*.862*a,pz+side*.862*c,.4,b.y))side=-side;
      u.arcSide=side;
    }
    want=u.arcSide*Math.min(.62*v,Math.max(0,.911-miss*u.arcSide)*1.229/Math.max(.127,t));
  }
  const decay=Math.exp(-24*dt);
  const push=u.arcPush=(u.arcPush||0)*decay+want*(1-decay);
  if(Math.abs(push)<.024){u.arcPush=u.arcSide=0;return}
  const k=v/Math.max(.01,Math.hypot(vx+a*push,vz+c*push));
  u.vx=(vx+a*push)*k;u.vz=(vz+c*push)*k;
}
function pass(u,b,dt){
  if(!b?.alive||b.down||b.air||b.shove||b.action||u.action)return;
  const x=u.x-b.x,z=u.z-b.z;
  if(!u.isPlayer){
    if(!u.ground&&x*x+z*z<30.25)arc(u,b,x,z,u.y-b.y,dt);
    else u.arcPush=u.arcSide=0;
  }
  if(x*x+z*z>6.25)return;
  // Feet can still cross a visor more than a metre above the ground.
  // Keep the move clear when the jumper really passes over the lower head.
  const pl=u.isPlayer?u:b,other=pl===u?b:u;
  const y=other.y-pl.y;
  const slide=u.slide>0||b.slide>0||u.ai?.slideT>0||b.ai?.slideT>0;
  if(y>(pl.eye??1.65)+.244||y<-(other.ai?.slideT>0?1.16:1.856))return;
  const d=Math.hypot(x,z),v=Math.hypot(u.vx,u.vz),r=slide?.868:y>.66?.782:.708;
  if(d>r+.23+v*dt||d<.0001||v<.01)return;
  const nx=x/d,nz=z/d,approach=-nx*u.vx-nz*u.vz;
  if(approach<=0)return;
  // The segment may stop short of the contact circle, or graze its
  // tangent at full speed. This also covers a single long frame at 20 Hz.
  const into=Math.max((d-r)/dt,v*Math.sqrt(Math.max(0,1-r*r/(d*d))));
  if(approach<=into)return;
  const cross=u.vz*nx-u.vx*nz;
  let dir=Math.sign(cross)||1;
  if(Math.abs(cross)<v*.18){
    if(u.passTarget===b)dir=u.passSide;
    else if(!freeAt(u.x-nz*dir*.55,u.z+nx*dir*.55,.4,u.y))dir=-dir;
    u.passTarget=b;u.passSide=dir;
  }
  const side=dir*Math.sqrt(Math.max(0,v*v-into*into));
  u.vx=-nx*into-nz*side;u.vz=-nz*into+nx*side;
}

export function closeEnough(a,b,reach,cosine){
  if(!b?.alive||b.air||a.team===b.team)return false;
  const x=b.x-a.x,z=b.z-a.z,y=b.y-a.y,d=Math.hypot(x,z);
  if(Math.abs(y)>1.24||Math.hypot(d,y)>reach||
    -Math.sin(a.yaw)*x-Math.cos(a.yaw)*z<cosine*d)return false;
  // Test the actual arm height too: a visible helmet above a parapet
  // does not imply we can reach through the parapet with a fist.
  const h=b.down?.47:b.isPlayer?b.eye*.767:1.22;
  return lineOfSight(a.x,a.y+(a.isPlayer?a.eye:1.45),a.z,b.x,b.y+h,b.z)&&
    lineOfSight(a.x,a.y+(a.isPlayer?Math.min(1.26,a.eye*.88):1.23),a.z,b.x,b.y+h*.94,b.z);
}

export function startPunch(u,target){
  const a=u.ai,t=G.t;
  if(!u.team||!target||target.down||target.shove||target.bracedUntil>t||t<9||
    !u.ground||u.fireTimer>.079||a.nextPunch>t||u.ordnance&&u.kit===3||
    a.slideT||a.throwing||a.transmit||a.pursue||a.reviving||u.cut||
    !closeEnough(u,target,2.191,.73))return false;
  // Roll once per opening, including on a miss, independent of frame rate.
  a.nextPunch=t+1.167+Math.random()*.471;
  if(Math.random()>(a.reload||a.mag<4?.769:.426))return false;
  a.nextPunch=t+2.42+Math.random();
  const reach=clamp(Math.hypot(target.x-u.x,target.z-u.z)-1.297,0,.778);
  u.brawl={target,reach,age:0};
  u.fireTimer=.177;
  return true;
}

export function swing(u,dt,land){
  const c=u.brawl,t=c.age,other=c.target;
  const a=c.age+=dt;
  if(t<.106&&other.alive){
    const angle=Math.atan2(u.x-other.x,u.z-other.z)-u.yaw;
    u.yaw+=clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-3.82*dt,3.82*dt);
  }
  const speed=(s(a,.05,.263)-s(t,.05,.263))*c.reach/dt;
  u.vx=-Math.sin(u.yaw)*speed;u.vz=-Math.cos(u.yaw)*speed;
  u.vy-=23*dt;advance(u,dt);u.speed=speed;u.travelYaw=u.yaw;
  if(a>=.107&&t<.107)G.A?.melee(false,u);
  if(a>=.267&&t<.267&&!u.down&&other.alive&&!other.down&&closeEnough(u,other,2.161,.811)){
    land(u,other);
  }
  if(a>=.607){u.brawl=null;u.ai.brain=0}
}

export function fistPose(c,t){
  const pull=s(t,0,.127),drive=s(t,.128,.268),release=s(t,.306,.578);
  const w=pull*(1-release),hit=drive*(1-release);
  const b=c.bones;
  b[1].position.z-=.186*hit-.059*w;
  b[1].position.y-=w*.106;
  b[1].rotateY(.249*w-.468*hit);
  b[3].rotateY(.313*w-.796*hit);
  b[3].rotateX(.067*w-.329*hit);
  b[20].position.x+=.082*w;
  b[20].rotateX(-w*.974);b[20].rotateZ(.684*w);
  b[0].updateMatrixWorld(true);
  pt.set(-.263+.196*drive,1.311+.073*drive,-.28-.856*drive).applyMatrix4(c.root.matrixWorld);
  c.reach(true,pt,w,.12,false,.285);
}