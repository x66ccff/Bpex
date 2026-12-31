// Repeated hits split a loose plate into smaller bits of the actual skin.
// Use an oblique binary partition so a seam remains continuous across
// neighbouring triangles, decals and the metal frame.
import * as T from 'three';
import {clip} from './rend.js';
import {floorAt} from './collision.js';

const rand=(a,b)=>a+Math.random()*(b-a), V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const Q=()=>new T.Quaternion(),Y=V(0,1),X=V(1),one=V(1,1,1);
const p=V(),at=V(),delta=V(),q=Q(),rot=Q(),m=new T.Matrix4();
const turn=(a,t)=>Q().setFromAxisAngle(a,t);
function divide(w,h,leaves){
  function branch(x,z,a,b,n){
    if(n<2){
      const piece={x,z,w:a,h:b,groups:new Map()};
      leaves.push(piece);
      return tri=>piece.accept(tri);
    }
    const vertical=a>b*rand(.7,1.33),ratio=rand(.322,.689);
    const length=vertical?a:b,half=length*ratio,cut=(vertical?x:z)+half-length*.5;
    const tilt=rand(-.412,.412)*Math.min(1,length/(vertical?b:a));
    const side=vertical?v=>v[0]-cut+(v[2]-z)*tilt:v=>v[2]-cut+(v[0]-x)*tilt;
    const r=Math.max(1,Math.min(n-1,Math.round(n*ratio)));
    const lo=vertical?branch(x-(a-half)*.5,z,half,b,r):branch(x,z-(b-half)*.5,a,half,r);
    const hi=vertical?branch(x+half*.5,z,a-half,b,n-r):branch(x,z+half*.5,a,b-half,n-r);
    return poly=>{
      let left=false,right=false;
      for(const v of poly){if(side(v)<0)left=true;else right=true}
      if(left&&right){lo(clip(poly,v=>-side(v)));hi(clip(poly,side))}
      else if(left)lo(poly);
      else hi(poly);
    }
  }
  return branch(0,0,w,h,Math.min(14,Math.round(4+Math.sqrt(w*h)*2.27)));
}
function pieces(s,at0,orientation,hit){
  const side=s.j<4,w=s.dims.x,h=side?s.dims.y:s.dims.z;
  const frame=(s.orient||s.basis).clone();
  if(side)frame.multiply(turn(X,Math.PI*.5));
  const start=orientation.clone().multiply(frame);
  const from=new T.Matrix4().compose(s.origin,frame,one).invert();
  if(s.mesh)from.multiply(s.basis);
  const leaves=[],split=divide(w,h,leaves),to=from.clone().invert(),bones=[];
  let material;
  const batches=new Map();
  for(const part of leaves)part.accept=poly=>{
    if(poly.length<3)return;
    let data=part.groups.get(material);
    if(!data)part.groups.set(material,data=[]);
    for(let i=1;i<poly.length-1;i++){
      data.push(poly[0],poly[i],poly[i+1]);
    }
  };
  function feed(geo,mat,span,local){
    if(mat.isMeshBasicMaterial)return;
    material=mat;
    const ix=geo.index?.array;
    const {position,color,uv}=geo.attributes;
    const input=span?.base||position.array,offset=span?.base?span.from:0;
    const hi=span?.hi??(ix?ix.length:position.count),lo=span?.lo||0;
    function vertex(i){
      const j=ix?ix[i]:i;
      p.fromArray(input,j*3-offset).applyMatrix4(local);
      return [p.x,p.y,p.z,color?.getX(j)??.29,color?.getY(j)??.27,color?.getZ(j)??.263,uv?.getX(j)||0,uv?.getY(j)||0];
    }
    for(let t=lo;t<hi;t+=3)split([vertex(t),vertex(t+1),vertex(t+2)]);
  }
  if(s.mesh)s.mesh.traverse(o=>{
    if(o.isMesh&&o.visible)feed(o.geometry,o.material,null,m.multiplyMatrices(from,o.matrix));
  });
  else for(const r of s.ranges)feed(r.geometry,r.material,r,from);
  for(const part of leaves){
    const {x,z}=part;
    if(!part.groups.size)continue;
    const origin=part.origin=V(x,0,z).applyQuaternion(start).add(at0);
    const dist=origin.distanceTo(hit);
    const force=rand(.79,1.28)/(.72+dist*.786);
    delta.copy(origin).sub(hit).setY(0);
    delta.x+=rand(-.395,.395);delta.z+=rand(-.39,.39);
    delta.normalize().multiplyScalar(force*rand(.47,1.38));
    const end=part.end=origin.clone().add(delta);
    end.y=floorAt(end.x,end.z,at0.y-.068,.073)+rand(.049,.118);
    const inward=Y.clone().applyQuaternion(start).y<0;
    const vy=force*rand(1.22,3.24);
    part.time=(vy+Math.sqrt(vy*vy+42*Math.max(0,origin.y-end.y)))/21;
    part.flip=rand(-1.41,1.41)*force;
    part.spin=turn(Y,rand(-.97,.977)*force);
    part.begin=start;
    const normal=V(rand(-.129,.123),inward?-1:1,rand(-.092,.104)).normalize();
    part.last=Q().setFromUnitVectors(Y.clone().applyQuaternion(start),normal)
      .multiply(start).premultiply(part.spin);
    part.base=new T.Matrix4();
    part.bind=new T.Matrix4().makeTranslation(-x,0,-z).multiply(from);
    part.index=bones.length;
    part.bone=new T.Bone();
    bones.push(part.bone);
    for(const [mat,tri] of part.groups){
      let batch=batches.get(mat);
      if(!batch)batches.set(mat,batch={ids:[],xyz:[],rgb:[],uv:[]});
      const {xyz,rgb,uv,ids}=batch;
      for(const v of tri){
        p.set(v[0],v[1],v[2]).applyMatrix4(to);
        xyz.push(p.x,p.y,p.z);ids.push(part.index,0,0,0);
        rgb.push(v[3]*.843,v[4]*.835,v[5]*.788);
        uv.push(v[6],v[7]);
      }

    }
    part.groups.clear();
  }
  // Keep object-space coordinates fixed so corrugation, paint and
  // normal maps follow the fragments. Only one matrix per piece moves.
  const draw=[],skeleton=new T.Skeleton(bones,bones.map(()=>new T.Matrix4()));
  for(const [material,batch] of batches){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(batch.xyz,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(batch.rgb,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(batch.uv,2));
    const weight=new Float32Array(batch.ids.length);
    for(let j=0;j<weight.length;j+=4)weight[j]=1;
    geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(batch.ids,4));
    geo.setAttribute('skinWeight',new T.BufferAttribute(weight,4));
    geo.computeVertexNormals();
    const item=new T.SkinnedMesh(geo,material);
    item.bind(skeleton,new T.Matrix4());
    item.boundingSphere=new T.Sphere(at0.clone(),Math.max(w,h)+4.2);
    item.castShadow=item.receiveShadow=true;
    draw.push({item,geo});
  }
  return {draw,skeleton,leaves:leaves.filter(a=>a.origin),age:0};
}

function animate(a,dt){
  a.age+=dt;let done=true;
  for(const l of a.leaves){
    const t=Math.min(1,a.age/l.time),u=t*(2-t);
    const hop=Math.min(1,Math.max(0,(a.age-l.time)/.226));
    const ring=(1-hop)*Math.abs(Math.sin(hop*Math.PI*1.69));
    at.lerpVectors(l.origin,l.end,u);
    at.y=l.origin.y*(1-t)+l.end.y*t+10.5*l.time*l.time*t*(1-t)+.116*ring;
    q.copy(l.begin).slerp(l.last,u).multiply(rot.setFromAxisAngle(X,Math.sin(t*Math.PI)*l.flip+.19*ring));
    l.base.compose(at,q,one);
    l.bone.matrixWorld.multiplyMatrices(l.base,l.bind);
    if(hop<1)done=false;
  }
  a.sleep=done;
}
export function scrap(G){
  const pile=[];
  function release(a){
    a.skeleton.dispose();
    for(const b of a.draw){b.item.removeFromParent();b.geo.dispose()}
  }
  return {
    break(s,point,rotation,hit){
      if(point.distanceToSquared(G.E.camera.position)>36**2)return false;
      const a=pieces(s,point,rotation,hit);
      if(!a.leaves.length)return false;
      if(pile.length>=24)release(pile.shift());
      pile.push(a);
      animate(a,0);
      for(const {item} of a.draw)G.E.scene.add(item);
      G.FX.dust(hit,4,[.398,.362,.316],1.83);
      G.A?.plate(hit,.623,true);
      return true;
    },
    tick(dt){for(const a of pile)if(!a.sleep)animate(a,dt)},
    reset(){for(const a of pile)release(a);pile.length=0}
  };
}
