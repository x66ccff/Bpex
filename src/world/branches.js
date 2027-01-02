// Split a fork out of a batched tree only when one of its limbs gives way.
// A fork owns four seven-sided cylinders, three shoots and nine leaf cards.
import * as T from 'three';
import {falling,ground,addBox,removeBox} from './collision.js';
import {locate,unplant} from './foliage.js';

const axis=new T.Vector3(),point=new T.Vector3(),buried=new T.Matrix4().makeTranslation(0,-900,0);
const N=42,foot=10*N,fork=N*4,leaves=9*6;

export function place(t,m){
  if(t.slots){
    for(const slot of t.slots)if(slot)place(slot,m);
    return;
  }
  for(const mesh of [t.trunks,t.canopy]){
    if(!mesh)continue;
    mesh.setMatrixAt(t.i,m);
    mesh.instanceMatrix.addUpdateRange(16*t.i,16);
    mesh.instanceMatrix.needsUpdate=true;
    if(t.batch)mesh.boundingSphere=null;
  }
}

export function branches(G){
  const standing=new Set(),loose=[],pieces=[],groups=new Map(),tint=new T.Color();
  // Split only damaged trees. Like parts of each species always share
  // one draw call, while each instance keeps its own pose for the reel.
  function slot(t,k){
    let group=groups.get(t.trunks);
    if(!group)groups.set(t.trunks,group=[]);
    const make=(src,start,count)=>{
      const geo=src.geometry.clone();
      geo.setDrawRange(start,count);
      const m=new T.InstancedMesh(geo,src.material,src.count);
      m.castShadow=src.castShadow;m.receiveShadow=true;m.count=0;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      src.parent.add(m);return m;
    };
    const {trunks,canopy}=group[k]??={
      trunks:k===5?make(t.trunks,0,foot):make(t.trunks,foot+fork*k,fork),
      canopy:k===5?null:make(t.canopy,leaves*k,leaves)
    };
    const i=trunks.count;
    for(const [m,src] of [[trunks,t.trunks],[canopy,t.canopy]]){
      if(!m)continue;
      m.count++;
      if(src.instanceColor){
        src.getColorAt(t.i,tint);m.setColorAt(i,tint);m.instanceColor.needsUpdate=true;
      }
    }
    return {i,trunks,canopy,batch:true};
  }
  function sever(t,k,dir,spill=false){
    if(t.sight.cut&1<<k)return;
    standing.add(t);
    const pose=t.wood.pose;
    if(!t.rest){
      t.rest={slots:Array.from({length:6},(_,j)=>slot(t,j))};
      place(t,buried);place(t.rest,pose);
      t.original=t.wood.chunks;
      const index=t.trunks.geometry.index.array.slice();
      t.wood.chunks=t.original.map(c=>({...c,index}));
    }
    const piece=t.rest.slots[k],start=foot+fork*k;
    t.rest.slots[k]=null;
    t.wood.chunks[0].index.fill(0,start,start+fork);
    t.sight.cut=(t.sight.cut||0)|(1<<k);
    const shape=piece.trunks.geometry;
    const attr=shape.attributes.position,index=shape.index.array;
    const at=new T.Vector3(),tip=at.clone(),bb=new T.Box3();
    const base=(10+k*4)*16;
    for(let i=0;i<7;i++){
      at.add(point.fromBufferAttribute(attr,base+8+i));
      tip.add(point.fromBufferAttribute(attr,base+16+i));
    }
    at.multiplyScalar(1/7).applyMatrix4(pose);
    tip.multiplyScalar(1/7).applyMatrix4(pose);
    const arm=tip.sub(at),length=Math.max(.1,Math.hypot(arm.x,arm.z));
    const out=new T.Vector3(arm.x/length,0,arm.z/length);
    const v=out.clone().multiplyScalar(.82);
    if(dir)v.addScaledVector(dir,spill?.45:.773);
    if(spill){v.y=-2.8;v.x+=out.x*.21;v.z+=out.z*.21}
    const samples=[];
    for(let i=0;i<64;i++){
      point.fromBufferAttribute(attr,base+i);
      bb.expandByPoint(point);
      if(i%4===0)samples.push(point.clone().applyMatrix4(pose).sub(at));
    }
    const wood={bb:bb.clone(),attr,index,chunks:[{bb,begin:start,end:start+fork}],
      kind:'trunk',pose:pose.clone(),inverse:t.wood.inverse.clone(),contact:new T.Vector3(),scale:t.wood.scale};
    const f={piece,wood,at,arm,age:0,v,out,samples,angle:0,spill,
      base:new T.Matrix4().makeTranslation(-at.x,-at.y,-at.z).multiply(pose),crown:t.crown};
    wood.bb.applyMatrix4(pose);
    locate(f,pose);f.sight.cut=31^(1<<k);
    place(piece,pose);
    loose.push(f);pieces.push(f);falling.add(wood);
    if(!spill){
      G.A?.twig(at,false);G.FX.dust(at,3,[.417,.205,.093],.42);
    }
  }
  function strike(t,face,damage,dir){
    if(!(face>=foot))return false;
    const k=Math.floor((face-foot)/fork);
    t.wear??=new Float32Array(5);
    const thin=(face-foot)%fork>=2*N;
    standing.add(t);
    if((t.wear[k]+=damage*(thin?1.7:1))>=28*t.wood.scale)sever(t,k,dir);
    return true;
  }
  function tick(dt){
    for(let i=loose.length-1;i>=0;i--){
      const f=loose[i],{at,arm,out,wood,piece}=f;
      const a=f.age+=dt,pause=f.spill?0:.158,hinge=f.spill?0:Math.min(1,a/.158);
      const free=Math.max(0,a-pause);
      const pitch=Math.atan2(arm.y,Math.hypot(arm.x,arm.z));
      const slide=f.land?Math.max(0,f.land-pause)+.128*(1-Math.exp(-9*(a-f.land))):free;
      const x=at.x+f.v.x*slide,z=at.z+f.v.z*slide;
      const slope=Math.atan2(ground(x+arm.x,z+arm.z)-ground(x,z),Math.hypot(arm.x,arm.z));
      const end=pitch-slope;
      f.angle=hinge*hinge*.312+(end-(f.spill?0:.312))*Math.min(1,free*1.27);
      if(f.land)f.angle=end+(f.bend-end)*Math.exp(-7*(a-f.land))+.052*Math.sin((a-f.land)*21)*Math.exp(-6*(a-f.land));
      axis.set(out.z,0,-out.x);wood.pose.makeRotationAxis(axis,f.angle);
      let floor=-Infinity;
      for(const sample of f.samples){
        point.copy(sample).applyMatrix4(wood.pose);
        floor=Math.max(floor,ground(x+point.x,z+point.z)-point.y);
      }
      const y=at.y+free*f.v.y-9.86*free*free;
      if(y<=floor&&!f.land){
        f.land=a;f.bend=f.angle;
        point.set(x,floor,z);
        if(!f.spill){
          G.FX.dust(point,4,[.5,.327,.195],.512);G.A?.twig(point,true);
        }

      }
      const bounce=f.land?Math.max(0,Math.sin((a-f.land)*17))*.085:0;
      wood.pose.setPosition(x,Math.max(y,floor+bounce),z).multiply(f.base);
      wood.inverse.copy(wood.pose).invert();
      wood.bb.copy(wood.chunks[0].bb).applyMatrix4(wood.pose);
      place(piece,wood.pose);
      locate(f,wood.pose);
      if(f.land&&a-f.land>.572){
        // Resting wood returns to the local broad phase. It never
        // becomes an invisible ledge or blocks routes under a canopy.
        loose.splice(i,1);falling.delete(wood);
        const {min,max}=wood.bb;
        f.still=addBox(min.x,min.z,max.x,max.z,min.y,max.y,{...wood,shot:true,ghost:true,noAO:true});
      }
    }
  }
  function reset(){
    for(const t of standing){
      t.wear=null;
      if(!t.rest)continue;
      t.wood.chunks=t.original;t.original=null;
      t.sight.cut=0;t.rest=null;place(t,t.base);
    }
    for(const f of pieces){
      unplant(f);falling.delete(f.wood);
      if(f.still)removeBox(f.still);
    }
    for(const group of groups.values())for(const pair of group){
      if(!pair)continue;
      for(const m of [pair.trunks,pair.canopy])if(m){
        m.removeFromParent();m.geometry.dispose();m.dispose();
      }
    }
    groups.clear();loose.length=pieces.length=0;standing.clear();
  }
  return {strike,tick,reset,sever};
}
