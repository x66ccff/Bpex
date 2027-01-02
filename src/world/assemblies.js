// During procedural construction, keep a map from physical assemblies back
// to the ranges in each batch. No additional draw call per building.
import * as THREE from 'three';
export const frames=[];
export let frame=null;
let lists=[];
export let edited;
export function watchEdits(fn){edited=fn}
export function track(...arrays){lists=arrays}
export function assemble(kind,fn){
  // Pallets in an upper storey can break independently. If the floor
  // fails first, the pallet falls with it, never the other way round.
  const host=frame;
  if(host&&kind!=='crate'&&kind!=='container'&&kind!=='drum'&&kind!=='concrete')return fn();
  const fresh=typeof kind==='string', part=fresh?{
    kind,boxes:[],ranges:[],bounds:new THREE.Box3(),bits:[],objects:[],rests:[],
    lost:0,broken:false
  }:kind;
  if(!part)return fn();
  const before=lists.map(l=>l.length);
  frame=part;
  let result;
  try{result=fn()}finally{frame=host}
  if(host)host.rests.push(part);
  if(fresh)frames.push(part);
  if(result?.isObject3D)part.objects.push(result);
  lists.forEach((list,i)=>{
    for(let j=before[i];j<list.length;j++){
      const obj=list[j];
      obj.frame=part;
      part.bits.push({list,obj,j});
    }
  });
  return result;
}
export function range(part,a,from,end){
  if(!part)return;
  const p=part.ranges.at(-1);
  if(p&&p.a===a&&p.end===from){p.end=end;p.cuts.push(end)}
  else part.ranges.push({a,from,end,cuts:[end]});
}
export function batch(geometry,sources,material){
  let v=0,before=0;
  for(const item of sources){
    const end=v+item.attributes.position.count*3;
    range(item.frame,geometry.attributes.position,v,end);
    if(item.frame&&!material.transparent){
      // Retain the contiguous triangle span, even for a building batched
      // with several streets. During a fall its visible faces still stop rays.
      const part=item.frame.ranges.at(-1);
      part.index=geometry.index.array;
      part.first??=before;part.after=before+item.index.count;
    }
    if(item.frame&&(item.frame.start||item.frame.shell||item.frame.drum||item.frame.wall))item.frame.ranges.at(-1).normal=geometry.attributes.normal;
    if(item.frame&&(item.frame.shell||item.frame.drum||item.frame.start||item.frame.kind==='house'||item.frame.kind==='hangar'||item.frame.kind==='wreck')){
      const span=item.frame.ranges.at(-1);
      span.geometry=geometry;span.material=material;
      (span.indices??=[]).push(before,before+item.index.count);
    }
    before+=item.index.count;
    v=end;
  }
}
export function bind(b,owner=frame){
  if(!owner)return;
  b.frame=owner;
  owner.boxes.push(b);
  owner.bounds.union(b.bb);
}
export function patch(part,method){
  for(const r of part.ranges){
    const {a,from,end}=r;
    if(method!=='reset'&&edited){edited(a,from,end);if(r.normal)edited(r.normal,from,end)}
    if(!r.base)r.base=a.array.slice(from,end);
    if(method==='remove')a.array.fill(0,from,end);
    else if(method==='reset'){a.array.set(r.base,from);r.base=r.motion=r.hull=null}
    else method(r);
    a.addUpdateRange(from,end-from);a.needsUpdate=true;
    if(method==='reset'&&r.normals){
      r.normal.array.set(r.normals,from);r.normal.addUpdateRange(from,end-from);
      r.normal.needsUpdate=true;r.normals=null;
    }
  }
}
export function linkFrames(){
  const towers=frames.filter(p=>p.kind==='container');
  const props=frames.filter(p=>p.kind==='pole'||p.kind==='relay'||p.kind==='tower');
  for(const p of frames){
    if(!p.boxes.length){
      for(const {a,from,end} of p.ranges)for(let j=from;j<end;j+=3){
        const v=a.array;
        p.bounds.expandByPoint(_p.set(v[j],v[j+1],v[j+2]));
      }
    }
    if(p.bounds.isEmpty())continue;
    const center=p.bounds.getCenter(new THREE.Vector3());
    p.center=center;p.size=p.bounds.getSize(new THREE.Vector3());
    if(p.kind==='container'){
      for(const below of towers){
        if(below===p||Math.abs(p.bounds.min.y-below.bounds.max.y)>.22)continue;
        if(Math.abs(center.x-below.bounds.min.x)<.05||center.x<=below.bounds.min.x||center.x>=below.bounds.max.x||center.z<=below.bounds.min.z||center.z>=below.bounds.max.z)continue;
        below.rests.push(p);
      }
    }
    if(p.kind==='wire'){
      for(const post of props)if(p.ends?.some(pt=>post.bounds.distanceToPoint(pt)<3.61))post.rests.push(p);
    }
  }
}
const _p=new THREE.Vector3();
export function caseSkin(B,w,h,d,x,y,z,color,material='paint',options={}){
  if(frame)frame.shell={base:B.top.clone(),w,h,d,color};
  // Split the original solid backing into a pallet, a roof and four walls.
  // Their world-space vertices stay in the level's existing material batches.
  const t=Math.min(.088,h*.146);
  for(const sign of [-1,1]){
    B.box(w,t,d,x,y+sign*(h-t)*.5,z,color,material,options);
    B.box(w,h-2*t,t,x,y,z+sign*(d-t)*.5,color,material,options);
    B.box(t,h-2*t,d-2*t,x+sign*(w-t)*.5,y,z,color,material,options);
  }
}
