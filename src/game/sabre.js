import * as THREE from 'three';
import {G} from './state.js';
import {ORDNANCE} from './defs.js';
import {damage, enemies} from './combat.js';
import {lineOfSight,raycast,hitInfo} from '../world/collision.js';
import {clamp} from '../core/math.js';

const W=ORDNANCE[3];
export const drawn=u=>u.gun===1&&u.ordnance&&u.kit===3;
export function cleave(u){
  const style=u.cutIndex=(1+(u.cutIndex??-1))%4;
  const side=style&1?1:-1;
  // Only the grip hesitates on contact. Movement and mouse input stay live.
  u.cut={at:G.t,style,side,hit:new Set(),age:0,stop:0,lag:u.ai?.208:0};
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
export function cutStep(u){
  const c=u.cut;
  if(!c)return;
  if(!u.alive||u.down||u.ride||u.action||u.air||
     u===G.player&&(!drawn(u)||u.holster||u.grenade||u.heal>=0||u.climb)){
    u.cut=null;return;
  }
  const now=G.t-c.at-c.lag,prev=c.age;
  c.age=Math.max(0,now-(c.stop?Math.min(c.stop,Math.max(0,now-c.contact)):0));
  if(c.age>.7){u.cut=null;return}
  if(c.age<.112||prev>.234||G.clinch)return;
  const yaw=c.a=u.yaw,s=Math.sin(yaw),r=Math.cos(yaw);
  const base=u.y+(u.ai?1.16:Math.min(1.23,u.eye*.81));
  const pitch=u.ai?0:clamp(u.pitch,-1.14,.85);
  // Continuous sweep over the previous frame's angular interval. The
  // lane fits three adjacent 0.8 m capsules. The end is rounded.
  for(const t of G.units){
    if(!t.alive||t.air||!enemies(u,t)||c.hit.has(t))continue;
    const x=t.x-u.x,z=t.z-u.z,f=-s*x-r*z,l=x*r-z*s;
    if(f<.06||f>W.range||Math.abs(l)>1.39||Math.hypot(f,l)>W.range+.06||
       Math.abs(l)>f*1.05+.438)continue;
    const crossing=.173+.041*l*c.side;
    if(c.age<crossing-.005||prev>crossing+.015)continue;
    const y=t.y+(t.down?.41:t.eye?Math.min(1.18,t.eye*.83):t.ai?.slideT>0?.64:1.12);
    const sweepY=base+Math.sin(pitch)*f;
    if(Math.abs(y-sweepY)>(t.down?.98:1.07)||Math.abs(t.y-u.y)>1.59)continue;
    const h=clamp(sweepY,y-.24,y+.21);
    if(!lineOfSight(u.x,base,u.z,t.x,h,t.z))continue;
    c.hit.add(t);
    const point=new THREE.Vector3(t.x+s*.21,h,t.z+r*.21),armor=t.shield>0;
    const origin={x:u.x-r*c.side*.92,z:u.z+s*c.side*.92,y:base};
    damage(t,W.dmg,u,{impact:true,point,origin,blade:true});
    if(t.down||!t.alive)c.fin=true;
    if(!c.stop){
      c.contact=now;c.stop=c.fin?.034:.025;
      c.strike=G.t;
      G.A?.slice(u===G.player?null:u,c.side,c.style,armor?2:1);
      if(u===G.player){u.shake=Math.max(.014,u.shake);u.fovK+=1.33;}
    }
    shower(point,c,G.FX,false);
    if(t.alive&&!t.action&&!t.ride){
      const k=t.down?3.76:2.16;
      t.vx+=k*(r*c.side*.67-s);t.vz+=k*(-s*c.side*.67-r);
      t.hitSide=c.side;
    }
  }
  if(!c.wall&&c.age>=.17){
    c.wall=true;
    eye.set(u.x,base,u.z);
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
