// Clip the existing paint, frame and stencil triangles on each side of
// a jagged seam. The ragged edge is generated only for the failed wall.
import * as T from 'three';
import {patch} from './assemblies.js';

const V=()=>new T.Vector3(),p=V(),one=new T.Vector3(1,1,1);
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const lerp=(a,b,t)=>a+(b-a)*t;
export function clip(poly,distance){
  const out=[];
  if(!poly.length)return out;
  let a=poly.at(-1),da=distance(a);
  for(const b of poly){
    const db=distance(b);
    if((da>=0)!==(db>=0)){
      const t=da/(da-db);
      out.push(a.map((v,i)=>lerp(v,b[i],t)));
    }
    if(db>=0)out.push(b);
    a=b;da=db;
  }
  return out;
}

function shape(s,hit){
  const {x:w,y:h}=s.dims;
  const inv=s.basis.clone().invert();
  p.copy(hit).sub(s.origin).applyQuaternion(inv);
  const at=clamp(p.x,-w*.245,w*.245);
  const yc=clamp(p.y,-h*.277,h*.277);
  const tilt=(Math.random()-.5)*.52;
  const count=10,seam=[];
  const amp=Math.min(.204,w*.091),thick=Math.min(.126,w*.048);
  for(let i=0;i<=count;i++){
    const y=(i/count-.5)*(h+.22),dist=Math.abs(y-yc);
    const x=at+(y-yc)*tilt+amp*(Math.random()-.5)*1.42;
    const gap=thick*(.135+.51*Math.random()+1.51*Math.exp(-dist*dist*9));
    seam.push({y,x:clamp(x,-w*.32,w*.32),gap});
  }
  const min=Math.min(...seam.map(r=>r.x-r.gap));
  const max=Math.max(...seam.map(r=>r.x+r.gap));
  function edge(y,sign){
    const t=clamp((y/(h+.22)+.5)*count,0,count-.00001);
    const i=t|0,a=seam[i],b=seam[i+1];
    return lerp(a.x+a.gap*sign,b.x+b.gap*sign,t-i);
  }
  return {inv,at,w,h,yc,seam,min,max,edge,thick};
}
function bends(c,sign,depth,y){
  const d=Math.min(1,depth/Math.min(.254,c.w*.145));
  const lip=(1-d)*(1-d),wave=.135*Math.sin(y*29)+.147*Math.cos(y*13);
  return (sign<0?.89:-.73)*lip*c.thick*(1.26+wave+.84*Math.exp(-7*(y-c.yc)**2));
}
function shell(s,c,sign){
  const {w,h,at}=c;
  const x=(sign*w*.5+at)*.5;
  const origin=p.set(x,0,0).applyQuaternion(s.basis).add(s.origin).clone();
  const mesh=new T.Group();
  mesh.matrixAutoUpdate=false;
  const dims=s.dims.clone().setX(w*.5-sign*at);
  const basis=new T.Matrix4().compose(origin,s.basis,one);
  const part={mesh,basis,origin,dims,orient:s.basis,j:s.j,halved:sign,
    outward:s.outward,dent:s.dent,tilt:s.tilt,generated:true};
  // A matching two-sided collision strip follows the torn profile.
  const coords=[],indices=[];
  for(let i=0;i<c.seam.length;i++){
    const y=clamp(c.seam[i].y,-h*.492,h*.492);
    const cut=c.edge(y,sign);
    for(let k=0;k<2;k++){
      for(const a of [w*.5*sign,cut+sign*Math.min(.26,.119*w),cut]){
        const z=bends(c,sign,Math.abs(a-cut),y)+(.5-k)*s.dims.z;
        coords.push(a-x,y,z);
      }
    }
    if(i){
      const k=(i-1)*6;
      for(const j of [0,1,3,4]){
        const v=k+j;
        indices.push(v,v+1,v+6,v+1,v+7,v+6);
      }
      for(const j of [0,2]){
        const v=k+j;
        indices.push(v,v+3,v+6,v+3,v+9,v+6);
      }
    }
  }
  const hull=part.hull=new T.BufferGeometry();
  hull.setAttribute('position',new T.Float32BufferAttribute(coords,3));hull.setIndex(indices);
  const mats=new Map();
  const band=Math.min(.254,w*.145);
  function push(poly,mat){
    if(poly.length<3||mat.isMeshBasicMaterial)return;
    // Isolate a narrow bend next to the seam. A single large triangle
    // stretched across the wall would swallow the paint and distant text.
    let low=Infinity,high=-Infinity;
    const distance=v=>sign*(v[0]-c.edge(v[1],sign));
    for(const v of poly){const a=distance(v);low=Math.min(low,a);high=Math.max(high,a)}
    if(low>=band||high<=.045){append(poly,mat);return}
    if(high>band){
      append(clip(poly,v=>distance(v)-band),mat);
      poly=clip(poly,v=>band-distance(v));
    }
    if(low<.045&&high>.045){
      append(clip(poly,v=>distance(v)-.045),mat);
      poly=clip(poly,v=>.045-distance(v));
    }
    append(poly,mat);
  }
  function append(poly,mat){
    if(poly.length<3||mat.isMeshBasicMaterial)return;
    let data=mats.get(mat);
    if(!data)mats.set(mat,data={pos:[],uv:[],rgb:[],curls:[]});
    const {pos,uv,rgb,curls}=data;
    const points=poly.map(v=>{
      const dx=sign*(v[0]-c.edge(v[1],sign)),d=Math.max(0,dx);
      const dy=v[1]-c.yc;
      const burn=1-.891*Math.exp(-d*7.4)-.17*Math.exp(-2*d-4*dy*dy);
      const rim=Math.max(0,1-d*66)*(.13+.22*Math.abs(Math.sin(v[1]*43)));
      return [v[0]-x,v[1],v[2],
        v[3]*Math.max(.051,burn)+rim,v[4]*Math.max(.047,burn)+rim*.897,v[5]*Math.max(.049,burn)+rim*.793,v[6],v[7],bends(c,sign,d,v[1])];
    });
    for(let i=1;i<points.length-1;i++)for(const v of [points[0],points[i],points[i+1]]){
      if(Math.abs(v[8])>.0001)curls.push(pos.length+2,v[2],v[8],Math.min(.68,Math.abs(v[1]-c.yc)*.43));
      pos.push(v[0],v[1],v[2]);rgb.push(v[3],v[4],v[5]);uv.push(v[6],v[7]);
    }
  }
  function finish(){
    for(const [material,data] of mats){
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(data.pos,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(data.rgb,3));
      geo.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));
      geo.computeVertexNormals();
      if(data.curls.length)(part.curl??=[]).push({geo,list:data.curls});
      const item=new T.Mesh(geo,material);
      item.castShadow=!material.map;item.receiveShadow=true;mesh.add(item);
    }
  }
  return {part,push,finish};
}

export function tear(s,hit){
  const c=shape(s,hit),left=shell(s,c,-1),right=shell(s,c,1);
  for(const span of s.ranges){
    const geo=span.geometry,mat=span.material;
    const ix=geo.index?.array;
    const {color,uv,position}=geo.attributes;
    // Read the unbent vertices even when several rounds dented this wall.
    const arr=span.base||position.array,offset=span.base?span.from:0;
    function vertex(i){
      const j=ix?ix[i]:i;
      p.fromArray(arr,3*j-offset).sub(s.origin).applyQuaternion(c.inv);
      return [p.x,p.y,p.z,color.getX(j),color.getY(j),color.getZ(j),uv?.getX(j)||0,uv?.getY(j)||0];
    }
    for(let i=span.lo;i<span.hi;i+=3){
      const a=vertex(i),b=vertex(i+1),d=vertex(i+2),tri=[a,b,d];
      if(Math.max(a[0],b[0],d[0])<c.min-.256){left.push(tri,mat);continue}
      if(Math.min(a[0],b[0],d[0])>c.max+.256){right.push(tri,mat);continue}
      const low=Math.min(a[1],b[1],d[1]),high=Math.max(a[1],b[1],d[1]);
      for(let k=1;k<c.seam.length;k++){
        const from=c.seam[k-1].y,to=c.seam[k].y;
        if(to<low||from>high)continue;
        const row=clip(clip(tri,v=>v[1]-from),v=>to-v[1]);
        left.push(clip(row,v=>c.edge(v[1],-1)-v[0]),mat);
        right.push(clip(row,v=>v[0]-c.edge(v[1],1)),mat);
      }
    }
  }
  left.finish();right.finish();
  patch(s,'remove');
  return [left.part,right.part];
}

export function peel(s){
  if(!s.curl)return;
  const t=s.age/.143;
  for(const {geo,list} of s.curl){
    const a=geo.attributes.position;
    for(let i=0;i<list.length;i+=4){
      const u=clamp((t-list[i+3])*2.99,0,1);
      a.array[list[i]]=list[i+1]+list[i+2]*(u*u*(3-2*u));
    }
    a.needsUpdate=true;
    if(t>=1)geo.computeVertexNormals();
  }
  if(t>=1)s.curl=null;
}
