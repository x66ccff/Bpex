// A small pooled, chipped enamel decal. Locations are saved in panel
// space so dents and flexing latches do not leave hits floating in air.
import * as T from 'three';

export function enamel(){
  const c=document.createElement('canvas');c.width=c.height=128;
  const g=c.getContext('2d');
  let k=161;
  const rand=()=>((k=k*48271%2147483647)/2147483647);
  g.translate(64,64);
  const tint=g.createRadialGradient(0,0,7,0,0,62);
  tint.addColorStop(0,'#080604fa');tint.addColorStop(.192,'#271912a4');
  tint.addColorStop(.424,'#150e0b39');tint.addColorStop(1,'#10080300');
  g.fillStyle=tint;g.fillRect(-64,-64,128,128);
  function scar(r,cx,cy,color){
    g.fillStyle=color;g.beginPath();
    for(let j=0;j<27;j++){
      const a=j*6.283/27,d=r*(.778+rand()*.4);
      g.lineTo(cx+Math.cos(a)*d,cy+Math.sin(a)*d*.872);
    }
    g.closePath();g.fill();
  }
  scar(23,0,0,'#29282a');
  scar(20,-.7,1,'#675d51');
  for(let i=0;i<84;i++){
    const a=rand()*6.283,r=16+rand()**1.79*38;
    g.save();g.rotate(a);g.translate(r,0);
    const sign=Math.sin(a);
    g.fillStyle=i%3?'#100e0b99':sign>0?'#eee4d2ec':'#837c6eae';
    g.beginPath();g.moveTo(-2,0);g.lineTo(rand()*11,rand()*1.75);
    g.lineTo(2,rand()*3.13);g.fill();g.restore();
  }
  // Upturned flakes catch the light along one side of the tear.
  for(const [angle,span,glint] of [[.27,1.17,'#d8c6a2'],[1.63,.56,'#9f9888'],[2.44,.38,'#b7b4a8'],[4.09,.52,'#8e765d'],[5.74,.45,'#e5d0a3']]){
    g.fillStyle=glint;
    g.beginPath();
    for(let i=0;i<9;i++){
      const a=angle+i*span/9,r=16+rand()*10;
      g.lineTo(r*Math.cos(a),r*.89*Math.sin(a));
    }
    g.lineTo(0,0);g.fill();
  }
  scar(15,1,-1,'#392e24');
  scar(13,1,-2,'#0a0806');
  for(let i=0;i<13;i++){
    const a=rand()*6.283,x=Math.cos(a),y=Math.sin(a);
    g.fillStyle=i%3?'#140f0ce0':'#c1b69b9d';
    g.beginPath();g.moveTo(11*x-y*2,11*y+x*3);
    const l=18+rand()*19;
    g.lineTo(l*x,l*y);g.lineTo(14*x+y,14*y-x);g.fill();
  }
  const tex=new T.CanvasTexture(c);
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  return tex;
}
const v=new T.Vector3(),Z=new T.Vector3(0,0,1);
const mat=new T.Matrix4(),m=new T.Matrix4(),q=new T.Quaternion(),turn=new T.Quaternion();
export function bulletScars(G){
  const count=96,ring=[];
  const matl=new T.MeshBasicMaterial({map:enamel(),transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-3});
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),matl,count);
  mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=2;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);G.E.scene.add(mesh);
  let next=0;
  function pose(id,pivot){
    mesh.setMatrixAt(id,pivot);
    mesh.instanceMatrix.addUpdateRange(id*16,16);
    mesh.instanceMatrix.needsUpdate=true;
  }
  function stamp(f,s,pt,t){
    v.copy(pt).sub(s.origin).applyQuaternion(q.copy(s.basis).invert());
    const margin=Math.min(s.dims.x*.5-Math.abs(v.x),s.dims.y*.5-Math.abs(v.y));
    const size=Math.min(2.24*margin,(f.cache?.313:.213)+.056*Math.random()+.11*t);
    if(size<.058)return;
    // The collision envelope includes the latch and projecting ironwork.
    v.z=s.offset;
    q.copy(s.basis).multiply(turn.setFromAxisAngle(Z,Math.random()*6.283));
    v.applyQuaternion(s.basis).add(s.origin);
    const id=next++%count;
    const mark={f,s,id,at:v.clone(),basis:q.clone(),scale:new T.Vector3(size,size*(.67+Math.random()*.39),1)};
    ring[id]=mark;(s.marks??=[]).push(mark);
    mesh.count=Math.min(count,next);
    pose(id,mat.compose(v,q,mark.scale));
  }
  function update(s,where,rot){
    if(!s.marks)return;
    for(const j of s.marks){
      if(ring[j.id]!==j)continue;
      v.copy(j.at).sub(s.origin).applyQuaternion(rot).add(where);
      pose(j.id,mat.compose(v,q.multiplyQuaternions(rot,j.basis),j.scale));
    }
  }
  function clear(f){
    for(let i=0;i<ring.length;i++){
      if(ring[i]?.f!==f)continue;
      ring[i]=null;pose(i,m.makeTranslation(0,-2e3,0));
    }
  }
  return {stamp,update,clear,reset(){ring.length=next=mesh.count=0}};
}
