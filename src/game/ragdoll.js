// Active ragdoll. The swept capsule owns translation, angular momentum
// rolls the pelvis; each free wrist / ankle has its own velocity and a
// tether to the moving shoulder / hip. Two-bone solves preserve lengths.
import * as T from 'three';
import {landingFloor as floor} from './tumble.js';
import {fallShade} from './contact.js';
import {raycast} from '../world/collision.js';

const v=()=>new T.Vector3();
const {smoothstep:s,clamp,lerp}=T.MathUtils;
const axis=v(),a=v(),d=v(),x=v(),end=v(),pole=v(),normal=v(),goal=v();
const q=new T.Quaternion(),upper=new T.Quaternion(),lower=new T.Quaternion();
const rot=new T.Euler(0,0,0,'YXZ');
const pos=(c,i)=>v().setFromMatrixPosition(c.bones[i].matrixWorld);
const turn=(x,y,z)=>q.setFromEuler(rot.set(x,y,z));

export function inertia(c,f,u){
  const limbs=[7,11,14,17].map(j=>{
    const arm=j<14,side=j===7||j===14?-1:1;
    const speed=arm?.846:.653;
    const tangent=(arm?1.857:.817)*side;
    const v=new T.Vector3(u.vx*speed+f.z*tangent,u.vy*(arm?1.07:.759)+side*(arm?1.24:.959),u.vz*speed-f.x*tangent);
    return {j,side,arm,v,p:pos(c,j+2),anchor:pos(c,j),tip:pos(c,j+2).sub(c.root.position),swing:c.bones[j].quaternion.clone(),bend:c.bones[j+1].quaternion.clone()};
  });
  f.rig={limbs,time:0,flight:u.vy*2/23,angle:0,omega:f.hand?4.29:4.17+f.power*1.49,twist:0,spin:f.sign*(f.hand?.796:1.39)};
}

function trail(m,base,n,h,span,root,plant){
  const {p,v,anchor,arm,side}=m;
  const radius=arm?.076:.112;
  const ground=floor(p.x,p.z,root.y)+radius;
  // Advance the anchor too, rather than moving the entire chain a frame
  // late at a low frame rate. Resolve the outward velocity at full reach.
  for(let i=1;i<=n;i++){
    a.lerpVectors(anchor,base,i/n);
    v.multiplyScalar(Math.exp(-h*(arm?1.112:.831)));
    v.y-=19.6*h;
    d.subVectors(goal,p);
    v.addScaledVector(d,h*(18+plant*46));
    p.addScaledVector(v,h);
    d.subVectors(p,a);
    const len=d.length();
    if(len>span){
      d.divideScalar(len);
      p.copy(a).addScaledVector(d,span);
      const out=v.dot(d)-normal.subVectors(base,anchor).dot(d)/(h*n);
      if(out>0)v.addScaledVector(d,-out*1.18);
    }
    if(p.y<ground){
      p.y=ground;
      v.y=Math.abs(v.y)*.169;v.x*=.741;v.z*=.741;
    }
  }
  anchor.copy(base);
  d.subVectors(p,base);
  const len=d.length();
  if(len>.02){
    d.divideScalar(len);
    const reach=raycast(base,d,len+radius,{terrain:false})-radius;
    if(reach<len){
      p.copy(base).addScaledVector(d,Math.max(.091,reach));
      v.addScaledVector(d,-Math.max(0,v.dot(d))*1.21);
    }
  }
  end.copy(p);
}

export function flung(c,f,ik,contact){
  const b=c.bones,hip=b[1],root=c.root.position;
  const {age,rest,hand,sign,back,side,w,up}=f;
  if(!f.rig||w<=.001)return;
  const r=f.rig,dt=Math.min(.1,age-r.time);
  const n=Math.max(1,Math.ceil(dt*105)),h=dt/n;
  r.time=age;
  if(f.wall&&!r.bump){r.omega*=-.49;r.spin+=sign*1.5;r.bump=true}
  for(let i=0;i<n;i++){
    if(rest){
      r.omega+=((hand?.583:1.418)-s(rest,.064,f.span*.564)*(hand?.523:1.17)-r.angle)*h*98;
      r.spin+=(sign*.121-r.twist)*h*53;
    }
    r.omega*=Math.exp(-h*(rest?13.47:hand?3.147:2.136));
    r.spin*=Math.exp(-h*(rest?11:1.65));
    r.angle=clamp(r.angle+h*r.omega,-.677,2.409);
    r.twist+=h*r.spin;
  }
  const when=rest||Math.min(0,age-r.flight);
  const plant=s(when,-.081,f.span*.46),push=Math.sin(Math.PI*up);
  const rebound=rest?.099*Math.sin(31*rest)*Math.exp(-7.47*rest):0;
  const drop=hand?.431:.596;
  const height=.847-drop*s(age,.097,hand?.421:.532)+rebound;
  const load=hand?.72:1;
  axis.set(back,0,-side).normalize();
  hip.quaternion.slerp(q.setFromAxisAngle(axis,r.angle),w);
  hip.rotateY(w*r.twist);
  hip.position.lerp(x.set(-.054*sign*plant,height,.061*plant),w);
  hip.position.y-=.144*push;
  hip.position.z-=.156*push;
  b[2].quaternion.slerp(turn(-.212,-.19*sign,.174*side),w);
  b[3].quaternion.slerp(turn(-.14-.29*plant,.218*sign,.134*side),w);
  b[4].quaternion.slerp(turn(-.091,.168*sign,.087*side),w);
  b[5].quaternion.slerp(turn(-.198-.12*plant,.252*sign,.147*side),w);
  // Recover over one knee; the outside palm stays low until the boot
  // takes the load. Pitch towards the feet before the shoulders rise.
  b[3].rotateX(-.412*push*load);
  hip.rotateX(-.271*push*load);
  const gun=b[20],retention=w*(1-s(up,.147,.79)*.378);
  gun.position.lerp(x.set(.153,.097,-.288),retention);
  gun.quaternion.slerp(turn(-.569,1.103,-.218),retention);
  hip.updateMatrixWorld(true);
  let clear=0;
  for(const j of [1,3,5,7,11]){
    x.setFromMatrixPosition(b[j].matrixWorld);
    clear=Math.max(clear,floor(x.x,x.z,root.y)+(j===5?.191:j===3?.211:j===1?.15:.133)-x.y);
  }
  if(clear>0){hip.position.y+=Math.min(.54,clear);hip.updateMatrixWorld(true)}
  for(const m of r.limbs){
    const {j,arm,side:k}=m;
    const start=b[j],mid=b[j+1],tip=b[j+2];
    const hold=j===11;
    x.setFromMatrixPosition(start.matrixWorld);
    // Free knee folds first. The leading boot then sweeps forward, the
    // second leg trails and the off hand posts before the hips come up.
    const lead=k===sign;
    const reach=arm?.54:lead?.713:.801;
    const tuck=s(age,.07,hand?.269:.424);
    const brace=s(when,arm?-.159:lead?-.211:-.109,f.span*(arm?.214:lead?.437:.549));
    pole.set(k*(arm?.67:.358),arm?-.73:-.032,arm?.38:-1).transformDirection(start.parent.matrixWorld);
    goal.set(k*(arm?.388:.152),arm?-.276:-.666,arm?-.184:lead?.121:.369).transformDirection(start.parent.matrixWorld);
    goal.multiplyScalar(reach).add(x);
    pole.lerp(d.set(k*.43,arm?-.36:.198,arm?.353:-1).transformDirection(c.root.matrixWorld),brace);
    trail(m,x,n,Math.max(h,1e-6),reach,root,brace);
    if(hold)end.copy(c.variant.gear.sockets[0].position).applyMatrix4(gun.matrixWorld);
    else {
      end.lerp(goal,tuck*(arm?.213:lead?.514:.271));
      a.set(k*(arm?.397:lead?.212:.19),arm?.078:.114,arm?-.418:lead?-.368:.216).applyMatrix4(c.root.matrixWorld);
      if(arm)a.lerp(x,.695);
      a.y=floor(a.x,a.z,root.y)+(arm?.081:.106);
      end.lerp(a,brace);
      a.addVectors(m.tip,root);
      end.sub(a).clampLength(0,Math.max(.007,dt*(arm?6.1:4.39))).add(a);
    }
    ik(start,mid,end,pole,arm?.3:.43,arm?.265:.415,arm?1:-1,upper,lower);
    const strength=hold?w:Math.min(1,w*(arm?1.064:1.278));
    start.quaternion.slerp(upper,strength);mid.quaternion.slerp(lower,strength);
    const limit=Math.max(.001,dt)*(arm?14.7:10.6)*(1+up*up*.659);
    start.quaternion.copy(m.swing.rotateTowards(start.quaternion,limit));
    mid.quaternion.copy(m.bend.rotateTowards(mid.quaternion,limit*1.174));
    start.updateMatrixWorld(true);
    if(hold){
      mid.getWorldQuaternion(upper).invert();
      gun.getWorldQuaternion(q).multiply(c.variant.gear.sockets[0].quaternion);
      tip.quaternion.slerp(upper.multiply(q),w);
    }else tip.quaternion.slerp(turn(arm?-.154:.291,k*.193,k*.14),strength);
    tip.updateMatrixWorld(true);
    if(rest||f.wall||age>.249){
      contact(start,mid,arm?.094:.112,floor,root.y);
      contact(mid,tip,arm?.077:.104,floor,root.y);
      contact(tip,null,arm?.041:.025,floor,root.y,0,arm);
    }
    m.tip.setFromMatrixPosition(tip.matrixWorld).sub(root);
    m.swing.copy(start.quaternion);m.bend.copy(mid.quaternion);
  }
  if(!c.far&&rest)fallShade(c,floor);
  c._impactFrame=-1;
}