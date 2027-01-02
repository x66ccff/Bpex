// Draw only the instance ranges used by the current camera or shadow.
// Physics, craters and highlights always see the original, stable indices.
import * as T from 'three';
const eye=new T.Frustum(),clip=new T.Matrix4();
const sphere=new T.Sphere();

// Keep scatter resident on the GPU. Only a crater or a reset edits it.
export function stones(mesh){
  const groups=new Map(),data=mesh.instanceMatrix.array;
  for(let i=0;i<mesh.count;i++){
    const key=Math.floor(data[i*16+12]/76)+64*Math.floor(data[i*16+14]/76);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
  }
  const col=new T.Color(),mat=new T.Matrix4();
  return Array.from(groups.values(),indices=>{
    const tile=new T.InstancedMesh(mesh.geometry,mesh.material,indices.length);
    indices.forEach((i,k)=>{
      mesh.getMatrixAt(i,mat);mesh.getColorAt(i,col);
      tile.setMatrixAt(k,mat);tile.setColorAt(k,col);
    });
    tile.receiveShadow=true;
    tile.computeBoundingSphere();
    tile.boundingSphere.radius+=1.8; // Rim displacement and excavation.
    return tile;
  });
}

export function visibility(){
  const batches=[];
  function register(list,scale=1){
    const src=list[0];
    let radius=0;
    const items=list.map(o=>{
      if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
      const ball=o.geometry.boundingSphere;
      radius=Math.max(radius,ball.center.length()+ball.radius);
      // A sphere computed while the first subset is active must not
      // cull an entirely different subset after a turn or replay seek.
      o.frustumCulled=false;
      const plain=o.instanceMatrix,color=o.instanceColor;
      const copy=a=>a?.clone().setUsage(T.DynamicDrawUsage);
      return {o,plain,color,pose:copy(plain),tone:copy(color),n:o.count,version:-1};
    });
    batches.push({items,radius:radius*scale,count:-1,order:new Int32Array(src.count)});
  }
  function select(camera,sun){
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    eye.setFromProjectionMatrix(clip);
    sun.updateMatrixWorld();sun.shadow.updateMatrices(sun);
    const shade=sun.shadow.getFrustum();
    for(const b of batches){
      const {items,order}=b,first=items[0];
      const m=first.plain.array;
      sphere.radius=b.radius+.04;
      let dirty=false,n=0;
      for(let j=0;j<first.n;j++){
        sphere.center.fromArray(m,j*16+12);
        if(sphere.center.y<-500||!eye.intersectsSphere(sphere)&&!shade.intersectsSphere(sphere))continue;
        if(order[n]!==j){dirty=true;order[n]=j}
        n++;
      }
      dirty||=n!==b.count;b.count=n;
      for(const slot of items){
        const {o,pose,tone,plain,color}=slot;
        if(dirty||plain.version!==slot.version||color?.version!==slot.tint){
          const out=pose.array,src=plain.array;
          for(let j=0;j<n;j++)for(let k=0;k<16;k++)out[16*j+k]=src[16*order[j]+k];
          if(tone)for(let j=0;j<n;j++)for(let k=0;k<3;k++)tone.array[3*j+k]=color.array[3*order[j]+k];
          slot.version=plain.version;slot.tint=color?.version;
          for(const a of [pose,tone])if(a){
            a.clearUpdateRanges();if(n)a.addUpdateRange(0,a.itemSize*n);
            a.needsUpdate=true;
          }
        }
        o.instanceMatrix=pose;if(tone)o.instanceColor=tone;
        o.count=n;
      }
    }
  }
  function restore(){
    for(const b of batches)for(const {o,plain,color,n} of b.items){
      o.instanceMatrix=plain;o.instanceColor=color;o.count=n;
    }
  }
  return {register,select,restore};
}
