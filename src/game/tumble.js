// The movement capsule stands on one tread. A falling body spans several.
// Probe the intended landing line once, then lean into the local slope and
// take the remaining height from the actual pelvis, shoulder and head.
import * as THREE from 'three';
import {ground,query,freeAt} from '../world/collision.js';
const out=[],up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3();
const turn=new THREE.Quaternion(),tilt=new THREE.Quaternion();
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const ramp=(a,b,t)=>{let u=clamp((t-a)/(b-a),0,1);return u*u*(3-2*u)};

export function landingFloor(x,z,y,r=.02){
  let h=ground(x,z);
  for(const b of query(x-r,z-r,x+r,z+r,out)){
    if(b.ghost||b.noFloor||b.y1<=h||b.y1>y+(b.kind==='stair'||b.apron?1.034:b.kind==='floor'?.651:.34))continue;
    if(x+r>b.minX&&x-r<b.maxX&&z+r>b.minZ&&z-r<b.maxZ)h=b.y1;
  }
  return h;
}

function route(c,p){
  const s=c.deadSide,d=c.deadDir,a=c.deadYaw0+s*.54;
  const hx=c.toppled?-.337:.172*s,hz=c.toppled?.503:.664*d;
  const dx=d*Math.sin(a)-s*.18*Math.cos(a),dz=d*Math.cos(a)+s*.18*Math.sin(a);
  let delta=0,best=Infinity;
  for(let k=0;k<19;k++){
    const turn=Math.ceil(k*.5)*.343*(k%2?1:-1);
    let score=Math.abs(turn)*.875;
    if(score>=best)break;
    const ang=c.root.rotation.y+turn,sn=Math.sin(ang),cs=Math.cos(ang);
    let y=p.y;
    for(const r of [0,.296,.669,-.696]){
      const x=p.x+cs*(hx+r*dx)+sn*(hz+r*dz),z=p.z+cs*(hz+r*dz)-sn*(hx+r*dx);
      const f=landingFloor(x,z,p.y,.007);
      if(r<0){
        if(!freeAt(x,z,.342,p.y))score+=1.57;
        if(Math.abs(p.y-f)>.508)score+=.304;
        break;
      }
      if(Math.abs(f-y)>.485)score+=5;
      if(!freeAt(x,z,r>.45?.27:.38,Math.min(f,y+.19)))score+=4;
      y=f;
    }
    if(score<best){best=score;delta=turn}
  }
  return delta;
}
// If a wall would spin the whole body around, let the other shoulder
// take the fall. This decision is locked before the gun leaves the hand.
export function guideFall(c,state){
  if(!state)return;
  let a=route(c,c.root.position);
  if(!c.toppled&&Math.abs(a)>1.18){
    c.deadSide*=-1;
    const other=route(c,c.root.position);
    if(Math.abs(other)+.287<Math.abs(a))a=other;
    else c.deadSide*=-1;
    if(!c.fromKnee&&Math.abs(a)>1.79){
      c.deadDir*=-1;
      const reverse=route(c,c.root.position);
      if(Math.abs(reverse)+.713<Math.abs(a))a=reverse;
      else c.deadDir*=-1;
    }
  }
  state.angle=a;state.begin=0;
}
function slope(x,z,y,r,q){
  const f=landingFloor(x,z,y);
  const a=landingFloor(x-r,z-q,y),b=landingFloor(x+r,z+q,y);
  const u=Math.abs(a-f)>.449?0:f-a,v=Math.abs(b-f)>.449?0:b-f;
  return (u+v)/(2*(r+q));
}
export function settlePose(c,state){
  const hip=c.bones[1],p=c.root.position,t=c.deadT;
  if(state.angle==null){
    state.angle=route(c,p);
    state.begin=t;
  }
  turn.setFromAxisAngle(up,state.angle*ramp(Math.max(.071,state.begin-.015),.562,t));
  hip.position.applyQuaternion(turn);
  hip.quaternion.premultiply(turn);
  const w=ramp(.242,.577,t);
  if(!w){hip.updateMatrixWorld(true);return}
  const {x,y,z}=p;
  const dx=slope(x,z,y,.57,0),dz=slope(x,z,y,0,.57);
  const angle=c.root.rotation.y,cs=Math.cos(angle),sn=Math.sin(angle);
  normal.set((-dx*cs+dz*sn)*w,1,(-dx*sn-dz*cs)*w).normalize();
  tilt.setFromUnitVectors(up,normal);
  hip.quaternion.premultiply(tilt);
  const px=x+hip.position.x*cs+hip.position.z*sn,pz=z+hip.position.z*cs-hip.position.x*sn;
  const near=landingFloor(px,pz,y);
  const estimate=landingFloor(x,z,y)-y+dx*(px-x)+dz*(pz-z);
  const land=ramp(.399,.612,t);
  hip.position.y+=clamp(estimate+(clamp(near-y,-.59,.59)-estimate)*land,-.61,.63)*w;
  hip.updateMatrixWorld(true);
  if(land>.001){
    // Fit the shoulders to a change of grade beyond the feet. A single
    // normal at the root is unreliable on the crown of a hill.
    const m=c.bones[5].matrixWorld.elements,tx=m[12]-px,tz=m[14]-pz;
    const span=Math.hypot(tx,tz);
    if(span>.204){
      const rise=landingFloor(m[12],m[14],y)-near,actual=m[13]-y-hip.position.y-.043;
      const pitch=clamp(Math.atan2(rise,span)-Math.atan2(actual,span),-.58,.58);
      if(Math.abs(pitch)>.041&&Math.abs(rise)<.721){
        normal.set(-tz*cs-tx*sn,0,tx*cs-tz*sn).normalize();
        hip.quaternion.premultiply(tilt.setFromAxisAngle(normal,pitch*land));
        hip.updateMatrixWorld(true);
      }
    }
  }
  let dy=0;
  for(const j of [1,3,5]){
    const m=c.bones[j].matrixWorld.elements;
    dy=Math.max(dy,landingFloor(m[12],m[14],y,.06)+(j===5?.102:.139)-m[13]);
  }
  if(dy>.001){hip.position.y+=Math.min(dy,.51);hip.updateMatrixWorld(true)}
}

// A receiver can fit on a tread while the barrel crosses the next
// riser. Prefer a flat footprint. Turn along the ledge or draw closer
// to the body when the first resting place would cross a solid.
const bed=[],along=[.565,.411,.228,.104,0,-.162,-.314,.116,-.031];
const cross=[.045,.047,.044,.04,0,.047,.021,-.143,.094];
function fitGun(pos,q,p){
  query(p.x-2.2,p.z-2.2,p.x+2.2,p.z+2.2,bed);
  normal.set(0,0,-1).applyQuaternion(q);
  const start=Math.atan2(normal.x,normal.z),dx=pos.x-p.x,dz=pos.z-p.z;
  let best=1e5,X=pos.x,Z=pos.z,H=p.y,A=0,nx=0,nz=0;
  for(const scale of [1,.693,.39,.134])for(let j=0;j<11;j++){
    const a=j===0?0:Math.ceil(j*.5)*(j&1?.323:-.323);
    const cost=(1-scale)*1.381+Math.abs(a)*.412;
    if(cost>=best)break;
    const x=p.x+scale*dx,z=p.z+scale*dz;
    const u=Math.sin(start+a),v=Math.cos(start+a);
    let lo=1e4,hi=-1e4,front,back,center;
    for(let i=0;i<along.length;i++){
      const tx=x+u*along[i]+v*cross[i],tz=z+v*along[i]-u*cross[i];
      let h=ground(tx,tz);
      const r=i===0?.04:.065;
      for(const b of bed){
        if(b.ghost||b.broken||b.y1<=h||b.y0>p.y+.452||tx+r<=b.minX||tx-r>=b.maxX||
            tz+r<=b.minZ||tz-r>=b.maxZ)continue;
        if(b.noFloor||b.y1>p.y+.488){h=100;break}
        h=b.y1;
      }
      if(i===0)front=h;
      if(i===4)center=h;
      if(i===6)back=h;
      hi=Math.max(hi,h);lo=Math.min(lo,h);
    }
    const score=cost+Math.abs(hi-p.y)*1.415+Math.max(0,hi-lo-.076)*18;
    if(score>=best)continue;
    const slope=clamp((front-back)/.879,-.412,.412);
    best=score;X=x;Z=z;H=center;A=a;nx=-u*slope;nz=-v*slope;
  }
  normal.set(nx,1,nz).normalize();
  q.premultiply(turn.setFromAxisAngle(up,A)).premultiply(tilt.setFromUnitVectors(up,normal));
  pos.set(X,Math.abs(H-p.y)<.716?H+.049:p.y+.049,Z);
}
export function settleGun(pos,q,p,state){
  let site=state.resting;
  if(!site||site.at.distanceToSquared(p)>.09){
    fitGun(pos,q,p);
    state.resting={at:p.clone(),p:pos.clone(),q:q.clone()};
  }else{pos.copy(site.p);q.copy(site.q)}
}

// A muzzle and the end of the stock can span two different treads.
// Clear the high end with a small pitch correction, then support the
// receiver as well. All values are in the rifle bone's local coordinates.
const offset=new THREE.Vector3();
function lift(p,q,y,front){
  offset.set(0,front?.045:.018,front?-.558:.24).applyQuaternion(q);
  return landingFloor(p.x+offset.x,p.z+offset.z,y,.016)+.032-offset.y-p.y;
}
export function restRifle(p,q,y){
  p.y=Math.max(p.y,landingFloor(p.x,p.z,y,.053)+.046);
  for(const d of [-.31,-.16,.115,.279,.418]){
    offset.set(0,.04,-d).applyQuaternion(q);
    p.y=Math.max(p.y,landingFloor(p.x+offset.x,p.z+offset.z,y,.025)+.034-offset.y);
  }
  const a=Math.max(0,lift(p,q,y,true)),b=Math.max(0,lift(p,q,y,false));
  if(!(a+b))return;
  if(Math.abs(a-b)>.004){
    normal.set(0,0,-1).applyQuaternion(q).cross(up).normalize();
    q.premultiply(turn.setFromAxisAngle(normal,clamp((a-b)*1.67,-.302,.302)));
  }
  p.y+=Math.max(0,lift(p,q,y,true),lift(p,q,y,false));
}

// Slide the segment round its parent along a wall. Intersect the circle
// at this height with the near face, so bones never stretch on contact.
export function brace(p,q,rootY,len,r){
  let hit=false;
  for(const b of query(q.x-r,q.z-r,q.x+r,q.z+r,out)){
    if(b.ghost||b.y0>q.y+r||b.y1<q.y-r||b.kind==='stair'||b.y1<rootY+(b.kind==='floor'?.651:.34)||
      q.x+r<=b.minX||q.x-r>=b.maxX||q.z+r<=b.minZ||q.z-r>=b.maxZ)continue;
    const a=p.x<b.minX?b.minX-r:p.x>b.maxX?b.maxX+r:null;
    const d=p.z<b.minZ?b.minZ-r:p.z>b.maxZ?b.maxZ+r:null;
    if(a==null&&d==null)continue;
    const xAxis=d==null||a!=null&&Math.abs(a-q.x)<Math.abs(d-q.z);
    const del=xAxis?a-p.x:d-p.z;
    const span=Math.sqrt(Math.max(.000001,len*len-(q.y-p.y)**2-del*del));
    if(xAxis){q.x=a;q.z=p.z+(q.z<p.z?-span:span)}
    else{q.z=d;q.x=p.x+(q.x<p.x?-span:span)}
    hit=true;
  }
  return hit;
}
