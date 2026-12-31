// Bake the view-model's actual finger poses once. All actors share these
// rigid glove meshes. Only the wrist needs to move on the world skeleton.
import * as THREE from 'three';
import {GeoBuilder} from '../world/geo.js';

function grasp(vm,h,socket,pose=socket.userData.pose){
  const B=new GeoBuilder(vm.E.M),m=vm.mat;
  vm.solveHand(h,[[socket,1,pose]],new THREE.Vector3(0,-.1,.28),0);
  h.hand.position.set(0,0,0);
  h.hand.quaternion.identity();h.fore.quaternion.identity();
  h.grp.updateMatrixWorld(true);
  const p=new THREE.Vector3(),n=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3();
  for(const mesh of h.grp.children){
    if(!mesh.isSkinnedMesh)continue;
    const g=mesh.geometry.clone(),sk=mesh.skeleton;
    const {position:pos,normal:norm,skinIndex:id,skinWeight:w}=g.attributes;
    const matrices=sk.bones.map((o,i)=>new THREE.Matrix4().multiplyMatrices(o.matrixWorld,sk.boneInverses[i]));
    const idx=[],src=g.index.array;
    for(let i=0;i<src.length;i+=3){
      if(id.getX(src[i])!==1)idx.push(src[i],src[i+1],src[i+2]);
    }
    if(!idx.length)continue;
    g.setIndex(idx);
    for(let i=0;i<pos.count;i++){
      p.set(0,0,0);n.set(0,0,0);
      for(let j=0;j<4;j++){
        const k=w.array[i*4+j];if(!k)continue;
        const M=matrices[id.array[i*4+j]];
        p.addScaledVector(a.fromBufferAttribute(pos,i).applyMatrix4(M),k);
        n.addScaledVector(b.fromBufferAttribute(norm,i).transformDirection(M),k);
      }
      n.normalize();
      pos.setXYZ(i,p.x,p.y,p.z);norm.setXYZ(i,n.x,n.y,n.z);
    }
    const accent=mesh.material===m.accent;
    B.add(g,accent?m.accent:m.glove,0xffffff,0,0,0,{keepColor:true});
    g.dispose();
  }
  return B.build({name:'glove'});
}

function firearm(vm,g,part){
  const m=vm.mat,B=new GeoBuilder(vm.E.M), details=[];
  const inv=g.root.matrixWorld.clone().invert(),M=new THREE.Matrix4();
  const shift=new THREE.Vector3(),rot=new THREE.Quaternion(),scale=new THREE.Vector3();
  function walk(node){
    // A muzzle socket carries the first-person effect, not solid hardware.
    // Its transparent strips would otherwise be baked into every squad rifle.
    if(node===g.muzzle||node===vm.flash)return;
    if(node!==part&&(node===g.mag||node===g.ch))return;
    if(node.isMesh){
      const mat=node.material,geo=node.geometry;
      if(node===g.reticle||node===g.counter||mat===m.lens||(mat.isMeshBasicMaterial&&mat.map))return;
      M.multiplyMatrices(inv,node.matrixWorld);
      M.decompose(shift,rot,scale);
      if(mat.map){
        const o=new THREE.Mesh(geo,mat);
        o.position.copy(shift);o.quaternion.copy(rot);o.scale.copy(scale);
        o.receiveShadow=true;details.push(o);
      }else{
        const paint=mat===m.accent||mat===m.accentGlow;
        const use=paint?mat:mat===m.paint?m.paint:(mat===m.poly||mat===m.rubber)?m.poly:m.gun;
        B.add(geo,use,mat===m.accentGlow||mat===m.accent?0xffffff:mat.color,
          shift.x,shift.y,shift.z,{q:rot,sx:scale.x,sy:scale.y,sz:scale.z,keepColor:true});
      }
    }else for(const c of node.children)walk(c);
  }
  walk(part);
  const result=B.build({name:'AR-30'});
  for(const o of details)result.add(o);
  return result;
}

export function armory(vm){
  vm.root.updateMatrixWorld(true);
  const g=vm.guns[0],m=vm.mat;
  const sockets=[g.rGrip,g.lGuard];
  const hand=vm.hands.map((h,i)=>grasp(vm,h,sockets[i]));
  const flat=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],
    [.018,.06,.035,.027,.067,.047,.03,.07,.045,.07,.095,.072,.134,.91,.12,.382,.073,.026]));
  const hold=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],vm.carryGrip));
  const fist=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],vm.closedFist));
  const main=firearm(vm,g,g.root),mag=firearm(vm,g,g.mag),bolt=firearm(vm,g,g.ch);
  const skin=new Map();
  return {sockets,
    issue(bones,color){
      let palette=skin.get(color);
      if(!palette) {
        const coat=m.accent.clone();
        coat.color.setHex(color);
        coat.onBeforeCompile=m.accent.onBeforeCompile;
        coat.customProgramCacheKey=m.accent.customProgramCacheKey;
        const dot=new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(2.2),toneMapped:false});
        skin.set(color,palette=[coat,dot]);
      }
      const pieces=[main,mag,bolt,...hand,...flat].map((proto,i)=>{
        const obj=proto.clone();
        for(const o of obj.children){
          if(o.material===m.accent)o.material=palette[0];
          if(o.material===m.accentGlow)o.material=palette[1];
        }
        bones[i<3?20:i%2?13:9].add(obj);
        return obj;
      });
      let clenched=false;
      return {pieces,mag:pieces[1],bolt:pieces[2],armBlade(){
        const item=this.blade=vm.blade.clone();
        for(const m of item.children.slice())if(m.isLight)m.removeFromParent();
        this.grips=[vm.blade.r,vm.blade.l];
        bones[20].add(item);
        return item;
      },clench(use){
        if(clenched===use)return;
        clenched=use;
        for(let i=0;i<2;i++){
          const src=(use===2?hold:use?fist:hand)[i].children;
          pieces[3+i].children.forEach((o,k)=>o.geometry=src[k].geometry);
        }
      }};
    },
    dispose(){
      for(const colors of skin.values())for(const m of colors)m.dispose();
      for(const obj of [main,mag,bolt,...hand,...flat,...fist,...hold])for(const o of obj.children)if(!o.material.map)o.geometry.dispose();
    }
  };
}
