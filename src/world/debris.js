import * as THREE from 'three';
import {heightAt,pavedAt,normalAt,roadDist} from './terrain.js';

// Impact scatter is instanced, with a bounded pool for long matches.
export function groundDamage(scene,terrain,cover){
  const capacity=2560, rock=new THREE.IcosahedronGeometry(1,0);
  const p=rock.attributes.position,colors=new THREE.BufferAttribute(new Float32Array(p.count*3),3);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const scale=1+.31*Math.sin(4*x+11*z-3*y);
    p.setXYZ(i,x*scale+.248*z,y>0?.54+.228*y+.16*x:y-.15*x,z*scale-.126*y);
    const c=y>0?.9+.14*y:.43;
    colors.setXYZ(i,c,c,c);
  }
  rock.setAttribute('color',colors);rock.computeVertexNormals();
  const chunks=new THREE.InstancedMesh(rock,new THREE.MeshStandardMaterial({roughness:.92,vertexColors:true}),capacity);
  chunks.setColorAt(0,new THREE.Color());
  chunks.frustumCulled=false;chunks.count=0;chunks.receiveShadow=true;scene.add(chunks);
  const disc=new THREE.CircleGeometry(1,9),up=new THREE.Vector3(0,0,1),normal=new THREE.Vector3();
  const shade=new THREE.BufferAttribute(new Float32Array(disc.attributes.position.count*3).fill(1),3);
  shade.setXYZ(0,.145,.114,.084);
  disc.setAttribute('color',shade);
  const shadows=new THREE.InstancedMesh(disc,new THREE.MeshBasicMaterial({
    vertexColors:true,blending:THREE.MultiplyBlending,premultipliedAlpha:true,transparent:true,depthWrite:false,
    toneMapped:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-1}),capacity);
  shadows.frustumCulled=false;shadows.count=0;scene.add(shadows);
  const tmp=new THREE.Object3D(),col=new THREE.Color();
  const soil=terrain.userData.soil;
  const original=cover.map(m=>m.instanceMatrix.array.slice());
  let next=0;
  function expose(x,z,r){
    for(let n=0;n<cover.length;n++){
      const plant=n<2,m=cover[n],a=m.instanceMatrix.array,src=original[n];
      if(!plant){
        const {center,radius}=m.boundingSphere;
        if((x-center.x)**2+(z-center.z)**2>(radius+r*1.47)**2)continue;
      }
      let changed=false;
      for(let i=0;i<m.count*16;i+=16){
        const dx=a[i+12]-x,dz=a[i+14]-z;
        if(Math.abs(dx)>r*1.47||Math.abs(dz)>r*1.47)continue;
        const d=Math.hypot(dx,dz)/r;
        if(d>1.47)continue;
        if(plant&&d<.987)a[i+13]=-1000;
        else if(a[i+13]>-500){
          a[i+13]=heightAt(a[i+12],a[i+14])-(n===0?.052:n===1?.144:0);
          if(plant){
            const tilt=Math.min(1,(1.47-d)*2);
            a[i+5]=src[i+5]*(1-.857*tilt);
            a[i+4]=src[i+5]*dx/d/r*tilt;
            a[i+6]=src[i+5]*dz/d/r*tilt;
          }
        }
        m.instanceMatrix.addUpdateRange(i,16);changed=true;
      }
      if(changed)m.instanceMatrix.needsUpdate=true;
    }
  }
  return {
    reset(){
      soil.reset();
      if(!chunks.count)return;
      next=shadows.count=chunks.count=0;
      cover.forEach((m,i)=>{
        m.instanceMatrix.array.set(original[i]);
        m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.needsUpdate=true;
      });
    },
    blast(g){
      const r=soil.blast(g);
      if(!r)return 0;
      const {x,z}=g,hard=pavedAt(x,z),a=chunks.instanceMatrix.array;
      expose(x,z,r);
      for(let i=0;i<chunks.count;i++){
        const k=i*16,dx=a[k+12]-x,dz=a[k+14]-z;
        if(dx*dx+dz*dz<r*r*2.18)a[k+13]=shadows.instanceMatrix.array[k+13]=-1000;
      }
      const rand=Math.random;
      const asphalt=hard&&roadDist(x,z)<3.86;
      const amount=hard?103:59;
      let cluster=rand()*6.28;
      for(let j=0;j<amount;j++){
        if(j%8===0)cluster+=1.7+rand()*1.23;
        const t=j<14?j*2.399+rand()*.66:cluster+rand()*.343;
        const d=j<14?.656+rand()*.322:.466+rand()*.862;
        const px=x+Math.sin(t)*r*d,pz=z+Math.cos(t)*r*d;
        const size=(j<14?.142+rand()*.276:.023+rand()**3*.117)*(hard?1:.783);
        tmp.position.set(px,heightAt(px,pz)+.004,pz);
        tmp.quaternion.setFromUnitVectors(up,normalAt(px,pz,normal));
        tmp.scale.set(size*1.71,size*1.436,1);tmp.updateMatrix();
        shadows.setMatrixAt(next,tmp.matrix);
        tmp.position.y-=size*.087;
        tmp.rotation.set((.5-rand())*.52-.239,t,(rand()-.5)*.336,'YXZ');
        tmp.scale.set(size,size*(hard?.274:.591),size*(.323+rand()*.624));
        tmp.updateMatrix();
        chunks.setMatrixAt(next,tmp.matrix);
        col.setHex(hard?(asphalt?(j%3===2?0x786757:0x453e3c):(j%2?0x968877:0x746657)):j%2?0xb28253:0x8d643e);
        chunks.setColorAt(next,col.multiplyScalar((.617+rand()*.683)*Math.min(1,d)));
        next=(next+1)%capacity;
      }
      shadows.count=chunks.count=Math.min(capacity,chunks.count+amount);
      shadows.instanceMatrix.needsUpdate=true;
      chunks.instanceMatrix.needsUpdate=chunks.instanceColor.needsUpdate=true;
      return r;
    }
  };
}
