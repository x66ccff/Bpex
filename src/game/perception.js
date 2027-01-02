// A sound belongs to its source location, even if the source later moves.
// Gameplay hears the same stride / report with or without an audio device.
import {G} from './state.js';
import {lineOfSight} from '../world/collision.js';
import {concealed} from '../world/foliage.js';
import {freeSpot} from './navigation.js';

export function noise(u,r){
  const v=u.noise??={};
  if(v.r>r&&G.t-v.t<.72)return;
  v.t=G.t;v.x=u.x;v.y=u.y;v.z=u.z;v.r=r;
}

// Sound triggers a look, never a firing solution. A wall muffles a report
// and the search area grows with distance. Only a sighting can replace it.
export function listen(u,e){
  const a=u.ai,v=e.noise,t=G.t;
  if(!v||v.t<=(a.listened??-1)||t-v.t>.88)return;
  const x=v.x-u.x,z=v.z-u.z,d2=x*x+z*z+(v.y-u.y)**2;
  if(d2>v.r*v.r)return;
  const shot=v.r>=35;
  const clear=lineOfSight(u.x,u.y+1.39,u.z,v.x,v.y+(shot?1.36:.37),v.z);
  const range=clear?v.r:v.r*(shot?.614:.476);
  if(d2>range*range)return;
  const d=Math.sqrt(d2),bias=(shot?.58:0)-d/range-d*.021+(u.hitBy===e&&t-u.lastHit<1?2:0);
  if(a.sound&&bias<a.sound.bias-(t-a.sound.t)*1.63&&t<a.sound.faceUntil)return;
  const fuzz=.29+Math.min(3,d*(clear?.048:.133)),phi=5.43*e.id+u.id*2.31+Math.floor(v.t*1.44);
  a.sound={kind:'search',foot:!shot,x:v.x+Math.cos(phi)*fuzz,z:v.z+Math.sin(phi)*fuzz,bias,t,
    faceUntil:t+(shot?1.04:.733),until:t+(shot?4.1:2.21)};
}

// A close body can fill the entire view of a distant shooter. Recheck
// the sightline on every tracking step so a crossing can actually block it.
function screened(u,e,h){
  const x=u.x-e.x,z=u.z-e.z,d=x*x+z*z;
  if(d<.82)return false;
  const y=e.y+e.eye;
  for(const b of G.units){
    if(b===e||b===u||!b.alive||b.air||b.down||b.shove)continue;
    const X=b.x-e.x,Z=b.z-e.z;
    if(X*X+Z*Z>67)continue;
    const dot=x*X+z*Z;
    if(dot<=0||dot>=d)continue;
    const off=x*Z-z*X;
    if(off*off>d*.081)continue;
    const at=y+(h-y)*dot/d-b.y+.336*(b.char?.s.crouch||0);
    if(at>.57&&at<1.804&&off*off<d*(at>1.548?.047:.081))return true;
  }
  return false;
}

// A selected target can step behind a corner between two decisions.
// Resolve visibility before steering, picking a grenade solution or aiming.
export function visible(u,e){
  const eye=e.down?.5:e.isPlayer?Math.min(1.27,e.eye*.806):1.27-.29*(e.char?.s.crouch||0);
  const y=u.y+1.54-.277*(u.char?.s.crouch||0);
  return lineOfSight(u.x,y,u.z,e.x,e.y+eye,e.z)&&
    (e===G.player
      ? !screened(u,e,y)&&!concealed(e.x,e.y+e.eye,e.z,u.x,y-.21,u.z,u.ai.target===e)
      : !concealed(u.x,y,u.z,e.x,e.y+eye,e.z,u.ai.target===e))&&
    !G.FX?.alpha.obscures(u.x,y,u.z,e.x,e.y+eye,e.z,u.ai.target===e);
}

function record(u,e){
  const a=u.ai,t=G.t;
  // A squadmate may still refer to the previous lead. Never update a
  // point after losing its source or switching to a different contact.
  const q=a.target===e&&a.spot||{kind:'search'};
  q.x=e.x;q.y=e.y;q.z=e.z;q.t=t;q.until=t+3.74;
  a.spot=G.squads[u.team].spot=q;
}

export function track(u){
  const a=u.ai,e=a.target;
  if(!e)return;
  if(e.alive&&!e.air&&!(e.down&&e.action)&&visible(u,e)){
    record(u,e);return;
  }
  if(a.spot)a.spot.faceUntil=G.t+.72;
  a.target=null;
  a.brain*=.57;
}

export function observe(u,target){
  const a=u.ai,t=G.t;
  if(target){
    record(u,target);
    a.sound=null;
  }else if(a.sound?.faceUntil>t){
    a.brain*=.394;
  }else if(a.target&&a.spot)a.spot.faceUntil=t+.66;
  a.listened=t-.00001;
}

// Patrol a reachable approach near supplies when the squad has no lead.
// No access to live enemy positions, even for the squad leader.
export function search(u,ring){
  const a=u.ai,t=G.t;
  const cue=G.squads[u.team].spot;
  const dist=p=>Math.hypot(p.x-u.x,p.z-u.z);
  const inside=p=>Math.hypot(p.x-ring.x,p.z-ring.z)<ring.r-2;
  let latest;
  for(const p of [a.spot,a.sound,cue]){
    if(p?.until>t&&(!latest||p.t>latest.t)&&inside(p))latest=p;
  }
  if(latest&&dist(latest)>1.1)return latest;
  let q=a.patrol;
  if(q&&t<q.until&&inside(q)&&dist(q)>3.31)return q;
  let goal,low=Infinity;
  for(const bin of G.lootBins){
    if(bin.destroyed||bin.open||bin.i===a.previous||!inside(bin))continue;
    const d=dist(bin);
    if(d<13||d>112)continue;
    const score=d+Math.hypot(bin.x-(ring.tx??ring.x),bin.z-(ring.tz??ring.z))*.46+Math.sin(u.id*17.1+bin.i*6.712)*6;
    if(score<low){goal=bin;low=score}
  }
  a.previous=q?.bin;
  const angle=u.id*2.4+t*.29;
  const base=goal||{x:ring.x+Math.cos(angle)*ring.r*.4,z:ring.z+Math.sin(angle)*ring.r*.4};
  q=freeSpot(base.x,base.z);
  q.until=t+4.3+dist(q)/4.6;q.bin=goal?.i;
  return a.patrol=q;
}
