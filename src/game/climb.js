// A mantle has two distinct paths. Keep the capsule outside the wall
// during the pull, then pass over the lip with the feet already clear.
import {G} from './state.js';
import {query,ground,footSurface} from '../world/collision.js';
import {clamp,lerp,damp} from '../core/math.js';
import {noise} from './perception.js';

const grid=[];
const sat=t=>clamp(t,0,1);
function smooth(x,a,b){const u=sat((x-a)/(b-a));return u*u*(3-2*u)}
function overlaps(b,x,z,r){
  return !b.broken&&!b.ghost&&x+r>b.minX&&x-r<b.maxX&&z+r>b.minZ&&z-r<b.maxZ;
}

export function grab(p,forward,pressed){
  if(p.wallUsed||p.ride||p.down||p.slide||p.cut||p.punch>=0||p.deploy||
    p.boost>0||p.throwT>=0||p.throwPending||forward<-.13||p.vy<-10.8||!pressed&&(p.ground||forward<.28))return;
  const x=p.x,y=p.y,z=p.z,fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw);
  const reach=forward>.25?1.244:1.018;
  let face,nx,nz,gap,best=reach;
  query(x-1.95,z-1.95,x+1.95,z+1.95,grid);
  for(const b of grid){
    if(b.ghost||b.noFloor||b.kind==='stair'||b.y1-y<.478||b.y0-y>1.72)continue;
    for(const lateral of [0,1]){
      const f=lateral?fx:fz,s=Math.sign(f);
      if(Math.abs(f)<.495)continue;
      const d=s*((lateral?(s>0?b.minX:b.maxX):(s>0?b.minZ:b.maxZ))-(lateral?x:z));
      const t=d/Math.abs(f);
      if(d<.318||t>best||!overlaps(b,x+fx*t,z+fz*t,.042))continue;
      best=t;gap=d;face=b;nx=lateral?s:0;nz=lateral?0:s;
    }
  }
  if(!face)return;
  const px=x+nx*gap,pz=z+nz*gap;
  const depth=Math.min(.557,(nx?face.maxX-face.minX:face.maxZ-face.minZ)*.5);
  const tx=px+nx*depth,tz=pz+nz*depth;
  if(!overlaps(face,tx,tz,.055)||Math.hypot(tx,tz)>175.52)return;
  // Resolve stacked courses and parapets, but never pull through a
  // ceiling. Ignore the sky above a crate under a bridge.
  let top=face;
  for(let i=0;i<8;i++){
    const prev=top;
    for(const b of grid)if(b.y1>top.y1&&b.y0<top.y1+.43&&overlaps(b,tx,tz,.396)){
      if(b.noFloor)return;
      top=b;
    }
    if(prev===top)break;
  }
  const high=top.y1-y,over=high>8.45;
  const h=over?3.68:high;
  const approach=Math.max(0,h-1.542),catchAt=.077+approach*.173;
  if(!over&&(ground(tx,tz)>top.y1+.1||!overlaps(top,tx,tz,.24)))return;
  const grip=Math.max(0,gap-.465);
  for(const b of grid){
    if(b.y0>=y+h+1.913||b.y1<=y+.45||b.ghost)continue;
    // The standing column, column at the handhold and entire crossing.
    if(overlaps(b,x,z,.387)||overlaps(b,x+nx*grip,z+nz*grip,.387))return;
    if(!over&&b.y1>top.y1+.01&&overlaps(b,tx,tz,.398))return;
  }
  p.climb={load:p.reload>=0,face,top,h,x,y,z,nx,nz,px,pz,tx,tz,grip,over,age:0,t:0,w:0,
    carry:clamp(p.vx*nx+p.vz*nz,0,7),approach,catchAt,duration:catchAt+.552};
  p.wallUsed=true;p.ground=p.adsOn=p.grenade=p.pendingPunch=false;
  p.interact=null;p.inspect=p.reload=-1;p.arc.length=0;
  p.slide=p.strafe=p.stepLift=p.jumpBuffer=p.fireBuffer=p.land=p.speed=0;p.height=1.8;
  p.vx=p.vy=p.vz=0;p.jumps=1;
  G.A?.aim(false);G.A?.jump();noise(p,7);
}

export function climbStep(p,dt,hold,back){
  const c=p.climb;
  const {h,x,y,z,nx,nz,top,face,over}=c;
  const t=c.t=Math.min(1,(c.age+=dt)/c.duration);
  const letGo=back||(!hold&&h>3.31&&c.age>.139)||-Math.sin(p.yaw)*nx-Math.cos(p.yaw)*nz<.082;
  const lost=face.broken||top.broken||p.down;
  if(lost||letGo&&c.age<c.catchAt+.284||over&&c.age>=c.catchAt+.352){
    p.climb=null;p.vy=lost?0:1.93;
    const push=lost?0:over?4.32:2.92;
    p.vx=-push*nx;p.vz=-push*nz;p.eye=Math.max(1.18,p.eye);
    return;
  }
  const hand=c.age-c.catchAt;
  const crest=over?0:smooth(hand,.324,.552),reach=smooth(c.age,0,.191);
  const u=sat(c.age/c.catchAt),lift=c.lift=smooth(hand,.027,.34);
  const pull=c.approach*(u+.273*u*(1-u));
  const rise=pull+(h-c.approach)*lift;
  const step=c.step=pull/1.41,curl=c.curl=smooth(hand,-.133,.053);
  c.w=smooth(c.age,0,.144)*(1-smooth(hand,.341,.54));
  const load=Math.sin(2*Math.PI*step)*(1-curl);
  const y1=y+rise+.076*Math.sin(Math.PI*sat((hand-.282)/.27));
  const x1=lerp(x+nx*c.grip*reach,c.tx,crest),z1=lerp(z+nz*c.grip*reach,c.tz,crest);
  for(const b of query(x1-.41,z1-.41,x1+.41,z1+.41,grid)){
    if(b.y0<y1+1.81&&b.y1>y1+.406&&overlaps(b,x1,z1,.389)){
      p.climb=null;p.vx=p.vy=p.vz=0;return;
    }
  }
  p.x=x1;p.y=y1;p.z=z1;p.ground=false;
  p.eye=damp(p.eye,1.65-(.162+.437*lift+.041*load)*c.w,17,dt);
  p.ads=damp(p.ads,0,24,dt);
  const foot=Math.floor(step);
  if(!c.seated&&hand>-.02&&!over){
    c.seated=true;G.A?.contact(p,face.kind==='wall'?'concrete':'metal','grip',1.92);
  }else if(c.last!==foot&&hand<-.129){
    c.last=foot;G.A?.contact(p,face.kind==='wall'?'concrete':'metal','grip',1.37);
  }
  if(t===1){
    p.climb=null;p.ground=true;p.jumps=0;p.land=.27;p.landVy=0;p.lastFloor=G.t;
    p.vx=nx*c.carry*.53;p.vz=nz*c.carry*.53;
    G.A?.footstep(footSurface(p),.91);noise(p,10);
  }
}