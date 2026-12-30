// World-space ray vs the animated suit. Reuse joint positions for a whole
// pellet fan, and keep testing against the original occluder distance.
import {Vector3} from 'three';

const from=new Vector3(),offset=new Vector3(),axis=new Vector3(),edge=new Vector3();
function ball(d,p,r,limit){
  offset.subVectors(from,p);
  const along=-offset.dot(d),dist=offset.lengthSq()-r*r;
  if(dist<=0)return 0;
  if(along<0||along>limit+r)return limit;
  const desc=along*along-dist;
  return desc>=0?Math.min(limit,along-Math.sqrt(desc)):limit;
}
function bone(d,a,b,r,limit){
  axis.subVectors(b,a);edge.subVectors(from,a);
  const ll=axis.lengthSq(),od=edge.dot(d),on=edge.dot(axis),dn=d.dot(axis);
  const A=ll-dn*dn,B=ll*od-on*dn,C=ll*(edge.lengthSq()-r*r)-on*on;
  if(C<=0&&on>=0&&on<=ll)return 0;
  const D=B*B-A*C;
  if(D>=0&&A>1e-8){
    const t=(-B-Math.sqrt(D))/A;
    const h=on+t*dn;
    if(t>=0&&t<limit&&h>0&&h<ll)return t;
  }
  return ball(d,a,r,ball(d,b,r,limit));
}
export function poseHit(o,d,u,max,c=u.char){
  const b=c.bones;
  const f=c._impactPoints??=Array.from({length:23},()=>new Vector3());
  if(c._impactFrame!==c._frame){
    c._impactFrame=c._frame;
    for(let i=1;i<20;i++)f[i].setFromMatrixPosition(b[i].matrixWorld);
    f[20].set(0,.125,-.014).applyMatrix4(b[5].matrixWorld);
    f[21].set(0,.094,-.008).applyMatrix4(b[3].matrixWorld);
    f[22].set(0,.039,.099).applyMatrix4(b[3].matrixWorld);
  }
  from.copy(o);
  // Simulation can move between animation ticks, especially at distance.
  from.x+=c.root.position.x-u.x;from.y+=c.root.position.y-u.y;from.z+=c.root.position.z-u.z;
  const d2=from.distanceToSquared(f[3]);
  const aa=Math.min(.047,Math.sqrt(d2)*.00092);
  const head=ball(d,f[20],.153+aa,max);
  let hit=bone(d,f[1],f[21],.203+aa,max);
  hit=bone(d,f[21],f[4],.157+aa,hit);
  hit=bone(d,f[22],f[21],.175+aa,hit);
  hit=bone(d,f[4],f[5],.101+aa,hit);
  for(let i=0;i<2;i++){
    const a=i?11:7,l=i?17:14;
    hit=bone(d,f[a],f[a+1],.108+aa,hit);
    hit=bone(d,f[a+1],f[a+2],.076+aa,hit);
    hit=bone(d,f[l],f[l+1],.115+aa,hit);
    hit=bone(d,f[l+1],f[l+2],.102+aa,hit);
    const toe=f[23+i]??=new Vector3();
    toe.set(0,-.017,-.121).applyMatrix4(b[l+2].matrixWorld);
    hit=bone(d,f[l+2],toe,.082+aa,hit);
  }
  if(head<max && head<hit+.067)return {d:head,head:!u.down};
  return hit<max?{d:hit,head:false}:null;
}
