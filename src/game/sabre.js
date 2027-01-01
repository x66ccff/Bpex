import * as THREE from 'three';
import {G} from './state.js';
import {ORDNANCE,DASH_SPEED,DASH_TIME} from './defs.js';
import {damage, enemies} from './combat.js';
import {throwBody,advance} from './impact.js';
import {moveUnit,lineOfSight,raycast,hitInfo} from '../world/collision.js';
import {clamp} from '../core/math.js';

const W=ORDNANCE[3],reach=DASH_SPEED*DASH_TIME*.5;
export const drawn=u=>u.gun===1&&u.ordnance&&u.kit===3;
export function cleave(u){
  const style=u.cutIndex=(1+(u.cutIndex??-1))%4;
  const side=style&1?1:-1;
  // Only the grip hesitates on contact. Movement and mouse input stay live.
  u.cut={at:G.t,style,side,hit:new Set(),sent:0,y:u.y,age:0,stop:0,lag:u.ai?.208:0};
  u.lastShot=G.t;
  G.A?.slice(u===G.player?null:u,side,style,0,u.cut.lag);
}

const eye=new THREE.Vector3(),dir=new THREE.Vector3();
function shower(pt,c,fx,rock){
  const sx=Math.cos(c.a)*c.side,sz=-Math.sin(c.a)*c.side;
  const y=[-.44,.58,-1.12,.073][c.style];
  const end=pt.clone(),step=new THREE.Vector3(sx,y,sz).normalize();
  fx.tracer(end.addScaledVector(step,-.52),pt.clone().addScaledVector(step,.71),0xff0529,.045,.096,8);
  fx.tracer(end.clone().addScaledVector(step,.11),pt.clone().addScaledVector(step,.67),0xff9184,.014,.065,6);
  fx.glow(pt,[5.76,.124,.07],.424,.088);
  fx.light(pt,0xff2026,rock?4:7,.103,3.2);
  for(let i=0;i<(rock?13:19);i++){
    const v=2+Math.random()*6,dr=Math.random()-.5;
    fx.add.spawn(fx.P({x:pt.x+sx*dr*.484,y:pt.y+y*dr*.484,z:pt.z+sz*dr*.484,
      vx:v*(sx+.82*(Math.random()-.5)),vy:v*(y+.05+(Math.random()-.5)*1.73),
      vz:v*(sz+1.15*(Math.random()-.5)),g:16,drag:4.64,
      s0:.046+Math.random()*.089,s1:.006,life:.093+Math.random()*.212,
      r:5.3,gg:i%3?.21:1.49,b:.084,type:1.25}));
  }
}
// Fold a half dash into normal swept movement. The root impulse and the
// blade share the actual collision path. It never changes Q's cooldown.
export function drive(u,dt){
  const c=u.cut;
  if(!c||!u.alive||u.down||u.ride||u.action||u.air||
     !u.ai&&(!drawn(u)||u.holster||u.grenade||u.climb)){
    u.cut=null;
    advance(u,dt);return;
  }
  const now=G.t-c.at-c.lag,prev=c.age;
  c.age=Math.max(0,now-(c.stop?Math.min(c.stop,Math.max(0,now-c.contact)):0));
  const k=THREE.MathUtils.smoothstep(c.age,.109,.109+DASH_TIME*1.116);
  const step=c.block?0:k*reach-c.sent;
  if(k>0)c.a??=u.yaw;
  const yaw=c.a??u.yaw,s=Math.sin(yaw),r=Math.cos(yaw);
  const {x:X,z:Z,y:Y,vx,vz}=u;
  if(dt>0){u.vx-=s*step/dt;u.vz-=r*step/dt}
  u.blockedX=u.blockedZ=false;
  moveUnit(u,dt);
  u.vx=vx;u.vz=vz;
  const dx=u.x-X,dz=u.z-Z;
  const covered=Math.max(0,-s*dx-r*dz);
  if(step>0&&(u.blockedX&&Math.abs(s)>.001||u.blockedZ&&Math.abs(r)>.001))c.block=true;
  c.surge=c.block?0:4*k*(1-k);
  const left=reach-c.sent;c.sent=k*reach;
  if(c.age>.7){u.cut=null;return}
  if(G.clinch||!k||!step&&prev>.264)return;
  const base=Y+(u.ai?1.16:Math.min(1.23,u.eye*.81));
  const pitch=u.ai?0:clamp(u.pitch,-1.14,.85);
  // Continuous blade corridor plus the sweep of the forward edge. A
  // fast step can pass several capsules even at a low display rate.
  for(const t of G.units){
    if(!t.alive||t.air||!enemies(u,t)||c.hit.has(t))continue;
    const x=t.x-X,z=t.z-Z,f=-s*x-r*z;
    if(f<-.001||f>Math.max(left,covered)+.016)continue;
    const along=clamp(f/Math.max(.001,covered),0,1);
    const l=(x-dx*along)*r-(z-dz*along)*s;
    if(Math.abs(l)>1.39)continue;
    const crossing=.173+.041*l*c.side;
    if(f>covered+.016&&(c.age<crossing-.005||prev>.253||
       Math.hypot(f-covered,l)>W.range+.06))continue;
    const y=t.y+(t.down?.41:t.eye?Math.min(1.18,t.eye*.83):t.ai?.slideT>0?.64:1.12);
    const sy=base+(u.y-Y)*along;
    // When vaulting from the same deck, follow through towards the feet.
    // The shoulder ray still has to clear any intervening floor or lip.
    const dive=!u.ground&&t.y<=c.y+.23?clamp(Y-c.y,0,1.056):0;
    const sweepY=sy-dive+Math.sin(pitch)*Math.max(0,f-covered);
    if(Math.abs(y-sweepY)>(t.down?.98:1.07)||Math.abs(t.y-Y)>(dive?1.94:1.59))continue;
    const h=clamp(sweepY,y-.24,y+.21);
    if(!lineOfSight(X+dx*along,sy,Z+dz*along,t.x,h,t.z))continue;
    c.hit.add(t);
    const point=new THREE.Vector3(t.x+s*.21,h,t.z+r*.21),armor=t.shield>0;
    const origin={x:u.x-r*c.side*.92,z:u.z+s*c.side*.92,y:base};
    damage(t,W.dmg,u,{impact:true,point,origin,blade:true});
    if(t.down||!t.alive)c.fin=true;
    if(!c.stop){
      c.contact=now;c.stop=c.fin?.05:.043;
      c.strike=G.t;
      G.A?.slice(u===G.player?null:u,c.side,c.style,armor?2:1);
      if(u===G.player){u.shake=Math.max(.014,u.shake);u.fovK+=1.33;}
    }
    if(c.hit.size>1&&u===G.player){
      u.shake=Math.max(.012,u.shake);c.strike=G.t;
    }
    shower(point,c,G.FX,false);
    if(t.alive&&!t.action&&!t.ride){
      // Cast the victim across the sweep. Leave the surge distance
      // intact, including when several targets occupy the same lane.
      const side=Math.abs(l)<.27?c.side:Math.sign(l);
      throwBody(t,r*side-.44*s,-s*side-.44*r,t.down?5.72:8.03,1.82,.193,true);
      t.hitSide=side;t.sliced=G.t;
    }
  }
  if(!c.wall&&(c.block||c.age>=.17)){
    c.wall=true;
    eye.set(u.x,base+u.y-Y,u.z);
    dir.set(-s*Math.cos(pitch),Math.sin(pitch),-r*Math.cos(pitch));
    const d=raycast(eye,dir,W.range);
    if(d<W.range-.01){
      const pt=eye.addScaledVector(dir,d),box=hitInfo.box;
      if(!c.hit.size){
        G.A?.slice(u===G.player?null:u,c.side,c.style,3);
        c.solid=G.t;
        shower(pt,c,G.FX,true);
      }
      G.fracture?.strike(box,pt,W.dmg,dir);
    }
  }
}
