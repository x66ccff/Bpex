// A drum tips around its bottom rim, then rolls about its long axis.
// The pressure lid is a separate piece, with its own velocity and hit test.
import * as T from 'three';
import {range,patch} from './assemblies.js';
import {floorAt,query} from './collision.js';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const Q=()=>new T.Quaternion(),Y=V(0,1),X=V(1),PI=Math.PI;
const clamp=t=>Math.min(1,Math.max(0,t)),smooth=t=>t*t*(3-2*t);
const tint=V(),normal=V();
const q=Q(),local=Q(),pose=V(),spin=Q(),test=[];
const turn=(axis,a)=>Q().setFromAxisAngle(axis,a);

export function separate(f){
  const origin=f.center.clone(),outward=V(0,0,1);
  const barrel={j:0,roller:true,compact:true,ranges:[],origin,basis:Q(),outward,
    dims:V(.62,.916,.62),hull:new T.CylinderGeometry(.303,.303,.914,16)};
  barrel.origin.y=f.bounds.min.y+.458;
  const lid={j:4,compact:true,ranges:[],origin:V(f.center.x,f.bounds.min.y+.938,f.center.z),
    basis:Q(),outward:V(),dims:V(.615,.058,.615),hull:new T.CylinderGeometry(.304,.304,.058,18)};
  for(const src of f.ranges){
    let from=src.from,j=0;
    for(const end of src.cuts){
      let y=0;
      for(let i=from+1;i<end;i+=3)y+=src.a.array[i];
      const s=y*3/(end-from)>f.bounds.min.y+.91?lid:barrel;
      range(s,src.a,from,end);
      const r=s.ranges.at(-1);
      r.geometry=src.geometry;r.normal=src.normal;r.material=src.material;
      r.lo??=src.indices[j];r.hi=src.indices[j+1];
      from=end;j+=2;
    }
  }
  return [barrel,lid];
}

export function dent(f,at,dir,body){
  if(dir)f.drum.push=dir.clone();
  const n=normal.copy(f.center).sub(at).setY(0).normalize();
  patch(body,r=>{
    const verts=r.crumpled??=r.base.slice();
    for(let i=0;i<verts.length;i+=3){
      const d=tint.fromArray(verts,i).distanceTo(at);
      if(d>.26)continue;
      const amount=Math.pow(1-d/.26,2)*.106;
      tint.addScaledVector(n,amount).toArray(verts,i);
    }
    r.a.array.set(verts,r.from);
  });
}

const obstacles=[],scores=[],probe=V();
const clockAngles=[0,.273,-.273,.557,-.557,.868,-.868,1.236,-1.236,1.573,-1.573,1.94,-1.94,2.28,-2.28,2.71,-2.71,PI];
function survey(s){
  const {x,y,z}=s.origin;
  query(x-3.72,z-3.72,x+3.72,z+3.72,test);
  obstacles.length=0;
  s.base=y-.458;
  for(const b of test){
    if(b.ghost||b.y0>s.base+1.18||b.y1<=s.base+.028)continue;
    obstacles.push(b);
  }
}
// Axes of the obstacle and of the projected cylinder. A point test of
// the centre alone misses the end cap beside a wall or another drum.
function overlap(x,z,n,length,width){
  const ax=Math.abs(n.x),az=Math.abs(n.z);
  for(const b of obstacles){
    const u=(b.maxX-b.minX)*.5,v=(b.maxZ-b.minZ)*.5;
    const dx=x-u-b.minX,dz=z-v-b.minZ;
    if(Math.abs(dx)>u+length*ax+width*az||Math.abs(dz)>v+length*az+width*ax)continue;
    if(b.kind==='barrel'){
      const edge=Math.max(0,Math.abs(dx*n.x+dz*n.z)-length);
      const side=Math.max(0,Math.abs(dx*n.z-dz*n.x)-width);
      if(edge*edge+side*side>.302**2)continue;
    }
    if(Math.abs(dx*n.x+dz*n.z)>length+ax*u+az*v)continue;
    if(Math.abs(dx*n.z-dz*n.x)>width+az*u+ax*v)continue;
    return true;
  }
  return false;
}
function freePath(s,yaw,distance){
  const n=s.outward.set(Math.sin(yaw),0,Math.cos(yaw));
  s.orient=turn(Y,yaw);s.right=X.clone().applyQuaternion(s.orient);
  const o=s.origin;
  for(const u of [.28,.55,.86,1]){
    const l=.456*u+.296*Math.sqrt(1-u*u);
    if(overlap(o.x+n.x*distance*u,o.z+n.z*distance*u,n,l,.309))return false;
  }
  return true;
}
function travel(s,max){
  const n=s.outward,o=s.origin;
  let previous=s.base,span=0;
  const startX=o.x+n.x*s.reach,startZ=o.z+n.z*s.reach;
  for(let i=0;i<=9;i++){
    const offset=max*i/9,x=startX+s.right.x*offset,z=startZ+s.right.z*offset;
    if(overlap(x,z,n,.478,.312))break;
    const alt=floorAt(x,z,previous-.265,.056);
    if(alt-previous>.153)break;
    span=offset;previous=alt;
  }
  return {span,weight:Math.abs(span)-1.64*(previous-s.base)};
}
function path(s,a,length){
  survey(s);
  let best=-1e5,goal=a,reach=.526,run=0;
  for(const r of [.551,.391,.227]){
    for(const da of clockAngles){
      if(!freePath(s,a+da,r))continue;
      s.reach=r;
      const left=travel(s,-length),right=travel(s,length);
      const step=left.weight>right.weight?left:right;
      const grade=step.weight-Math.abs(da)*.642+(r-.551)*1.8;
      if(grade>best){best=grade;goal=a+da;reach=r;run=step.span}
      if(best>=Math.abs(length)-.024)break;
    }
    if(best>-.68)break;
  }
  s.reach=reach;
  freePath(s,goal,s.reach);
  return run;
}
export function seatLid(s){
  const body=s.drumbody,origin=s.origin;
  survey(body);
  s.base=body.base;
  const n=body.outward;
  const angle=Math.atan2(s.dest.x-origin.x,s.dest.z-origin.z);
  let best=Infinity;
  for(const r of [.892,1.348,1.824,2.383])for(const da of clockAngles){
    const x=origin.x+Math.sin(angle+da)*r,z=origin.z+Math.cos(angle+da)*r;
    if(overlap(x,z,n,.313,.313))continue;
    const dx=x-body.dest.x,dz=z-body.dest.z;
    if(Math.abs(dx*n.x+dz*n.z)<.821&&Math.abs(dx*n.z-dz*n.x)<.672)continue;
    const d=floorAt(x,z,body.base-.224,.031);
    let diff=0;
    for(const q of [0,PI*.5,PI,1.5*PI]){
      diff=Math.max(diff,Math.abs(floorAt(x+Math.sin(q)*.28,z+Math.cos(q)*.28,d-.317,.026)-d));
    }
    const cost=Math.abs(da)+r*.43+diff*4.1;
    if(cost>=best)continue;
    best=cost;s.dest.set(x,0,z);
  }
}
export function drumRest(s){
  const {x,z}=s.dest;
  const n=s.roller?s.outward:s.drumbody.outward;
  const axis=s.roller?s.right:s.drumbody.right;
  const limit=s.roller?.453:.292,thick=s.roller?.302:.029;
  let h=1e5,dip=0;
  scores.length=0;
  for(const point of [-1,-.5,0,.5,1])for(const span of [-1,0,1]){
    const t=limit*point,r=span*(s.roller?.143:Math.sqrt(1-point*point)*.292);
    const y=floorAt(x+t*n.x+r*axis.x,z+t*n.z+r*axis.z,s.base-.39,.013);
    scores.push(t,y+(s.roller?Math.sqrt(thick*thick-r*r):thick));
  }
  for(let step=.267;step>.009;step*=.5){
    const old=dip;
    for(const k of [0,-1,1]){
      const slope=old+k*step;
      let high=-Infinity;
      for(let i=0;i<scores.length;i+=2)high=Math.max(high,scores[i+1]-slope*scores[i]);
      high+=.021*slope*slope;
      if(high<h){h=high;dip=slope}
    }
  }
  s.bank.setFromAxisAngle(axis,-Math.atan(dip));
  s.end.multiplyQuaternions(s.bank,s.flat);
  // Seat on the lowest point of the rotated rim, including both end caps.
  const verts=s.original||s.hull.attributes.position.array;
  let seat=-1e5;
  spin.copy(s.end).multiply(s.orient||s.basis);
  for(let j=0;j<verts.length;j+=3){
    probe.fromArray(verts,j).applyQuaternion(spin);
    if(probe.y>.013)continue;
    const y=floorAt(x+probe.x,z+probe.z,s.base-.401,.006);
    seat=Math.max(seat,y-probe.y);
  }
  return seat+.005;
}
export function toss(f,parts,hit){
  const [s,lid]=parts;
  const n=s.outward.copy(f.center).sub(hit).setY(0);
  if(f.drum.push&&hit.distanceTo(f.center)<.627){
    n.normalize().multiplyScalar(.32).addScaledVector(f.drum.push,.91).setY(0);
  }
  if(n.lengthSq()<.001)n.set(.66,0,.46);
  n.normalize();
  const a=Math.atan2(n.x,n.z);
  const close=hit.distanceTo(s.origin)<.567;
  const length=path(s,a,.538+Math.random()*(close?.86:1.51));
  const sign=Math.sign(length)||1;
  lid.outward.copy(n).multiplyScalar(.47).addScaledVector(s.right,-sign*.89).normalize();
  lid.drumbody=s;
  s.travel=length;
  s.dest=s.origin.clone().addScaledVector(n,s.reach).addScaledVector(s.right,length);
  s.flip=PI*.5;s.spin=0;s.lean=.023;
  s.flat=turn(n,-length/.302).multiply(turn(s.right,PI*.5));
  s.bank=Q();s.end=Q();s.age=0;s.tiltTime=close?.402:.318;
  s.time=s.tiltTime+.399+Math.abs(length)*.466;
  s.loft=close?.014:.143;
}
export function roll(G,s,lay){
  const t=clamp(s.age/s.tiltTime),angle=PI*.5*(.24*t+.76*t*t);
  const u=clamp((s.age-s.tiltTime)/(s.time-s.tiltTime));
  const v=1-(1-u)**2.07;
  const after=Math.min(.397,Math.max(0,s.age-s.tiltTime));
  const kick=Math.abs(Math.sin(after*17))*Math.exp(-after*8);
  const n=s.outward;
  pose.copy(s.origin).addScaledVector(n,s.reach*Math.sin(angle)).addScaledVector(s.right,s.travel*v);
  const bottom=floorAt(pose.x,pose.z,s.base-.259,.061);
  const natural=.456*Math.cos(angle)+.305*Math.sin(angle);
  const y=bottom+natural+s.loft*Math.sin(PI*t)+kick*.21;
  const drop=Math.max(0,s.origin.y-.456-bottom);
  pose.y=y+Math.max(0,drop-10.26*s.age*s.age);
  pose.y+=(s.dest.y-pose.y)*smooth(u);
  q.setFromAxisAngle(s.right,angle-kick*.217);
  q.premultiply(local.setFromAxisAngle(n,-s.travel*v/.302));
  q.premultiply(spin.identity().slerp(s.bank,smooth(u)));
  (s.last??=Q()).copy(q);lay(s,pose,q);
  if(t>=1&&!s.hit){
    s.hit=true;
    if(pose.distanceToSquared(G.E.camera.position)<2000){
      G.A?.plate(pose,.88,true);G.FX.dust(pose,4,[.486,.395,.327],1.657);
    }
  }
  return u>=1;
}
