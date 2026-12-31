// A soft contact patch on the support, independent of the sun's shadow map.
// The ring follows the terrain and vanishes at the edge of a drop.
import * as T from 'three';
import {floorAt} from './collision.js';

export function contactShade(G){
  const count=272,n=10,rows=3,k=n*rows+1;
  const geo=new T.BufferGeometry(),indices=[],owners=[];
  function attr(name,stride){
    const a=new T.BufferAttribute(new Float32Array(count*k*stride),stride);
    geo.setAttribute(name,a);a.setUsage(T.DynamicDrawUsage);return a;
  }
  const pts=attr('position',3),rgba=attr('color',4);
  for(let i=0;i<count;i++){
    const start=i*k;
    for(let j=0;j<n;j++){
      let a=start+1+j,b=start+1+(j+1)%n;
      indices.push(start,b,a);
      for(let h=1;h<rows;h++){
        indices.push(a,b,b+n,a,b+n,a+n);a+=n;b+=n;
      }
    }
  }
  geo.setIndex(indices);
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,vertexColors:true,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
  }));
  mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=-2;G.E.scene.add(mesh);
  const axis=new T.Vector3(),q=new T.Quaternion();
  let head=0;
  function clear(s){
    if(s.proxy)s.proxy.rested=false;
    const i=s.stamp;
    if(owners[i]!==s)return;
    owners[i]=null;pts.array.fill(0,i*k*3,(i+1)*k*3);
    pts.addUpdateRange(i*k*3,k*3);pts.needsUpdate=true;
  }
  function mark(s){
    if(!s.proxy||s.proxy.broken)return;
    const b=s.proxy,f=b.frame;b.rested=true;
    const i=owners[s.stamp]===s?s.stamp:head++%count;
    owners[i]=s;s.stamp=i;
    const at=f.center,d=s.dims;
    q.copy(s.end).multiply(s.orient||s.basis);
    if(s.roller||s.j<4&&d.y>d.x)axis.set(0,1,0);
    else axis.set(1,0,0);
    axis.applyQuaternion(q).setY(0).normalize();
    if(axis.lengthSq()<.1)axis.set(1,0,0);
    const {x,z}=axis;
    let ru=0,rv=0;
    const xyz=b.attr.array;
    for(let j=0;j<xyz.length;j+=3){
      const a=xyz[j]-at.x,c=xyz[j+2]-at.z;
      ru=Math.max(ru,Math.abs(x*a+z*c));rv=Math.max(rv,Math.abs(x*c-z*a));
    }
    ru=ru*1.27+.093;rv=rv*1.27+.093;
    const y0=b.y0;
    let id=i*k;
    function vertex(u,v,opacity){
      const a=at.x+u*x-v*z,c=at.z+u*z+v*x;
      const h=floorAt(a,c,y0-.31,.001);
      const diff=Math.abs(h-y0);
      pts.setXYZ(id,a,(diff>.23?y0:h)+.006,c);
      rgba.setXYZW(id++,.015,.009,.007,opacity*Math.max(0,1-diff*5.4));
    }
    vertex(0,0,.61);
    for(let h=0;h<rows;h++){
      const r=[.44,.712,1][h];
      for(let j=0;j<n;j++){
        const a=j*Math.PI*2/n;
        vertex(r*ru*Math.cos(a),r*rv*Math.sin(a),h===0?.497:h===1?.263:0);
      }
    }
    for(const a of [pts,rgba]){a.addUpdateRange(i*k*a.itemSize,k*a.itemSize);a.needsUpdate=true}
    geo.setDrawRange(0,Math.min(count,head)*n*15);mesh.visible=true;
  }
  return {mark,clear,reset(){owners.length=head=0;mesh.visible=false}};
}
