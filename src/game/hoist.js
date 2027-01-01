// One lift trajectory for both squads and the player. The swept path goes
// up outside the building, clears the parapet and settles on the far side.
import * as THREE from 'three';
import {G} from './state.js';
import {lifts} from '../world/access.js';
import {freeAt,lineOfSight} from '../world/collision.js';
import {smooth,clamp,lerp,angDiff} from '../core/math.js';

export function nearbyLift(p){
  if(!p.ground||p.down||p.ride||p.action)return;
  for(const l of lifts){
    const desc=p.y>l.top.y-1.2,end=desc?l.top:l.base;
    if(Math.abs(end.y-p.y)>.57)continue;
    const dx=end.x-p.x,dz=end.z-p.z,d=Math.hypot(dx,dz);
    if(d>1.69||!lineOfSight(p.x,p.y+.74,p.z,end.x,end.y+.81,end.z))continue;
    return l;
  }
}
export function hook(u,l){
  if(l.anchor?.broken||u.ride||u.down||!u.ground||u.action)return false;
  const down=u.y>l.top.y-1.2;
  const end=down?l.top:l.base;
  if(Math.hypot(end.x-u.x,end.z-u.z)>1.73||Math.abs(end.y-u.y)>.64)return false;
  for(let i=0;i<=4;i++)if(!freeAt(lerp(u.x,end.x,i/4),lerp(u.z,end.z,i/4),.366,lerp(u.y,end.y,i/4)))return false;
  const asc=.11+(l.h+.82)/9.6;
  const reach=l.anchor?clamp(Math.hypot(l.top.x-l.base.x,l.top.z-l.base.z)/7.5,.42,1):.448;
  u.ride={l,down,start:G.t,t:0,asc,reach,duration:.19+asc+reach,x:u.x,y:u.y,z:u.z,w:0};
  u.speed=u.vx=u.vy=u.vz=0;u.ground=false;
  if(u.ai){
    Object.assign(u.ai,{route:null,throwing:null,slideT:0,crouchT:0});
  }else{
    u.fireBuffer=u.slideInput=u.jumpBuffer=u.slide=u.boost=u.stepLift=u.strafe=0;
    u.adsOn=u.crouchT=u.grenade=u.throwQueued=false;
    u.reload=u.inspect=u.punch=-1;u.pendingPunch=false;u.deploy=null;u.arc.length=0;
    u.raising=false;u.interact=null;u.padCd=2.1;
    G.A?.slide(false);G.A?.aim(false);
  }
  G.A?.hoist(u,0);
  return true;
}
function coast(t){
  const k=.195;
  return t<k?t*t/(2*k*(1-k)):t>1-k?1-(1-t)**2/(2*k*(1-k)):(t-k*.5)/(1-k);
}
export function rideLift(u,dt,detach=false,forward=0,side=0){
  const a=u.ride;
  if(!a)return false;
  if(a.l.anchor?.broken){
    G.A?.hoist(u,2);
    u.vy=Math.min(u.vy,.7);u.ride=null;u.ground=false;
    u.ai.route=null;u.ai.brain=0;return false;
  }
  if(!u.alive||u.down||u.blastAt>=a.start){
    if(u.down&&!(u.blastAt>=a.start))u.vy=Math.min(u.vy,1.5);
    G.A?.hoist(u,2);u.ride=null;
    if(!u.ai)u.interact=null;
    return false;
  }
  const {l,down,asc,duration,reach}=a,{base,top}=l;
  if(detach&&a.t>.186){
    G.A?.hoist(u,2);
    u.ride=u.interact=null;
    const yaw=u.yaw-Math.atan2(side,forward||.0001);
    const x=-Math.sin(yaw),z=-Math.cos(yaw);
    // Kick off the wall on a low release, keeping any sideways input.
    const approach=u.y<top.y-1.34?Math.min(0,x*l.nx+z*l.nz):0;
    u.vy=6.35;u.vx=(x-approach*1.76*l.nx)*5.67;u.vz=(z-approach*1.76*l.nz)*5.67;
    u.ground=false;u.jumps=1;u.jumpBuffer=0;
    return true;
  }
  a.t=Math.min(duration,a.t+dt);
  const catchUp=smooth(0,.19,a.t);
  const t=down?Math.min(duration-.19,duration-a.t):Math.max(0,a.t-.19);
  const travel=coast(clamp(t/asc)),cross=smooth(asc,asc+reach,t);
  const arc=1-smooth(asc+reach*.594,asc+reach,t);
  const y=lerp(base.y,top.y+.875*arc,travel);
  // Hang to the right of the cable and sweep around it, leaving both
  // the face and the first-person boom clear through the release.
  const offset=.177*smooth(0,.19,t)*(1-smooth(.626,1,cross))+.175*Math.sin(Math.PI*cross);
  const x=lerp(base.x,top.x,cross)+l.nz*offset,z=lerp(base.z,top.z,cross)-l.nx*offset;
  const prev=u.y;
  u.x=lerp(a.x,x,catchUp);u.z=lerp(a.z,z,catchUp);u.y=lerp(a.y,y,catchUp);
  u.ground=false;u.vy=(u.y-prev)/Math.max(.001,dt);
  u.speed=0;
  a.w=smooth(.02,.315,a.t)*(1-smooth(duration-.326,duration,a.t));
  a.grab=a.w*(1-smooth(.002,.091,cross));
  a.holdY=u.y+1.623+.008*Math.cos(t*44)+.032*travel;
  if(!a.running&&a.t>=.167){a.running=true;G.A?.hoist(u,1)}
  if(l.anchor&&a.running&&!a.brake&&a.t>(a.nextSound||0)){
    G.A?.wire(u);a.nextSound=a.t+.047;
  }
  if(a.t>duration-.153&&!a.brake){a.brake=true;G.A?.hoist(u,2)}
  if(u.ai){
    u.yaw+=angDiff(u.yaw,l.angle)*Math.min(1,dt*12);
    u.ai.slideT=0;
  }else{
    u.interact=a.t>.14&&a.t<duration-(down?.14:.408)?{kind:'hoist',progress:a.t/duration,text:'[空格] 跳离  ·  '+(down?'下降':'上升')}:null;
    u.eye+= (1.58-u.eye)*Math.min(1,dt*13);
    u.ads*=Math.exp(-dt*23);
    u.shake=Math.max(u.shake,.012*a.w+(a.brake?.04:0));
  }
  if(a.t===duration){
    u.ride=null;u.vy=0;u.ground=true;
    if(u.ai){u.ai.route=null;u.ai.padT=G.t+.92}
    else{u.interact=null;u.land=.42;u.jumps=0;u.swap=.305;u.raising=true}
    G.A?.contact(u,'metal','fall',l.anchor?.71:1);
  }
  return true;
}
// A temporary grapple winds back into the glove as the top is cleared.
// It belongs to the climber, so it cannot linger after a kill or reset.
const section=new THREE.CylinderGeometry(1,1,1,7);
const yellow=new THREE.MeshStandardMaterial({color:0xfc961a,emissive:0x682c00});
const iron=new THREE.MeshStandardMaterial({color:0x293643,metalness:.52});
const axis=new THREE.Vector3(0,1,0),v=new THREE.Vector3(),tip=new THREE.Vector3(),hand=new THREE.Vector3();
export function rescueLine(u){
  const c=u.char,a=u.ride;
  if(c.cord)c.cord.visible=false;
  if(!a?.l.anchor||a.t>a.duration-.08)return;
  if(!c.cord){
    c.cord=new THREE.Group();c.root.add(c.cord);
    for(const mat of [yellow,iron,yellow,iron])c.cord.add(new THREE.Mesh(section,mat));
  }
  const {l}=a,g=c.cord;
  g.visible=true;
  hand.setFromMatrixPosition(c.bones[9].matrixWorld);c.root.worldToLocal(hand);
  tip.set(l.top.x+l.nx*.149,l.top.y+.126,l.top.z+l.nz*.149);
  c.root.worldToLocal(tip);
  const cast=smooth(0,.143,a.t)*(1-smooth(a.duration-.41,a.duration-.08,a.t));
  v.subVectors(tip,hand);const length=Math.max(.001,v.length()*cast);v.normalize();
  for(let i=0;i<4;i++){
    const m=g.children[i],r=[.016,.074,.055,.043][i];
    m.position.copy(hand).addScaledVector(v,i?length-(i-1)*.078:length*.5);
    m.scale.set(r,i?.082:length,r);
    m.quaternion.setFromUnitVectors(axis,v);
  }
}
