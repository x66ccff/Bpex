// Bake the view-model's actual finger poses once. All actors share these
// rigid glove meshes. Only the wrist needs to move on the world skeleton.
import * as THREE from 'three';
import {GeoBuilder} from '../world/geo.js';

function grasp(vm,h,socket,pose=socket.userData.pose,spread=false){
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
      if(spread){
        // The thumb splays as the heel of the glove and fingertips take
        // weight. Bake this into the open pose only, before instancing it.
        const t=Math.min(1,Math.max(0,(-p.z-.058)/.059));
        const d=t*t*(3-2*t);
        p.y-=spread*(.0137*d+.003*Math.max(0,Math.min(1,(-p.z-.108)*24)));
        n.z-=spread*n.y*1.393*t*(1-t);
        p.x*=1+spread*.081*d;
        if(spread>.93&&p.y<-.0207){
          p.y=-.0207+.00285*Math.expm1((p.y+.0207)*351);
          n.y*=1.35;
        }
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

function firearm(vm,g,part,id=0){
  const m=vm.mat,B=new GeoBuilder(vm.E.M), details=[];
  const inv=g.root.matrixWorld.clone().invert(),M=new THREE.Matrix4();
  const shift=new THREE.Vector3(),rot=new THREE.Quaternion(),scale=new THREE.Vector3();
  function walk(node){
    // A muzzle socket carries the first-person effect, not solid hardware.
    // Its transparent strips would otherwise be baked into every squad rifle.
    if(node===g.rotor||node===g.drum||node===g.muzzle||node===vm.flash||node===g.lshell||g.pips?.includes(node))return;
    if(node===g.cannon&&id!==4||node===g.payload&&id!==2&&id!==3||node===g.rack&&id!==1)return;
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
  const result=B.build();
  for(const o of details)result.add(o);
  return result;
}

export function armory(vm){
  vm.root.updateMatrixWorld(true);
  const g=vm.guns[0],m=vm.mat;
  const sockets=[g.rGrip,g.lGuard];
  const hand=vm.hands.map((h,i)=>grasp(vm,h,sockets[i]));
  // The nearer glove releases its grip one digit at a time. Bake the
  // articulation once per hand. All squad members reuse the same poses.
  const spread=[.018,.06,.035,.027,.067,.047,.03,.07,.045,.07,.095,.072,.134,.91,.12,.382,.073,.026];
  const flat=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],spread,1));
  const opening=Array.from({length:4},(_,j)=>vm.hands.map((h,i)=>{
    const t=(j+1)*.2,p=sockets[i].userData.pose;
    const curl=spread.map((v,k)=>{
      const finger=k<12?Math.floor(k/3):1;
      const x=Math.min(1,Math.max(0,1.34*t-.11*finger));
      return p[k]+(v-p[k])*x*x*(3-2*x);
    });
    return grasp(vm,h,sockets[i],curl,t*t);
  }));
  // More padding under the metacarpals when the glove is open.
  for(const palm of flat)palm.scale.set(1.09,1.19,1.04);
  const hold=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],vm.carryGrip));
  const fist=vm.hands.map((h,i)=>grasp(vm,h,sockets[i],vm.closedFist));
  const main=firearm(vm,g,g.root),mag=firearm(vm,g,g.mag),bolt=firearm(vm,g,g.ch);
  const alt=[null];
  for(const id of [1,2,3,4]){
    const w=vm.guns[id===2?0:1];
    alt.push(firearm(vm,w,w.root,id));
  }
  const guard=[vm.guns[1].rGrip,vm.guns[1].lGuard];
  // The viewmodel and the world use different lights and cameras.
  // Keep the shared field kit on a world material even when the player's
  // rifle is in view during an elimination.
  const skin=new Map(),world=new Map();
  for(const part of [main,mag,bolt,...hand,...flat,...alt.slice(1)])for(const obj of part.children){
    const base=obj.material;
    if(base===m.accent||base===m.accentGlow)continue;
    if(!world.has(base)){
      const field=base.clone();
      field.onBeforeCompile=base.onBeforeCompile;
      field.customProgramCacheKey=base.customProgramCacheKey;
      world.set(base,field);
    }
    obj.material=world.get(base);
  }
  return {sockets,
    rack(root,kit){
      const gun=alt[2].clone(),special=(kit===3?vm.blade:alt[kit+2]).clone();
      gun.add(mag.clone(),bolt.clone(),vm.guns[0].rotor.clone());
      if(kit===2)special.add(vm.guns[1].drum.clone());
      if(kit===3)for(const o of special.children.slice())if(o.isLight)o.removeFromParent();
      gun.rotation.set(-1.339,-1.57,0);gun.position.set(-.163,.479,-.189);
      special.visible=true;
      special.rotation.set(1.361,kit===3?0:1.57,kit===3?-1.614:0);
      special.position.set(kit===3?-.467:.21,.482,.217);
      special.scale.setScalar(kit===3?.814:1);
      root.add(gun,special);
    },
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
      const mount=(proto,i=0)=>{
        const obj=proto.clone();
        for(const o of obj.children){
          if(o.material===m.accent)o.material=palette[0];
          if(o.material===m.accentGlow)o.material=palette[1];
        }
        bones[i<3?20:i%2?13:9].add(obj);
        return obj;
      };
      const pieces=[main,mag,bolt,...hand,...flat].map(mount),arms=[main];
      let clenched=false;
      return {pieces,mag:pieces[1],bolt:pieces[2],unfold(i,t){
        const dst=pieces[5+i],slot=Math.min(4,Math.floor(t*5));
        if(dst.curl===slot)return;
        dst.curl=slot;
        const src=(opening[slot]||flat)[i];
        dst.children.forEach((m,j)=>m.geometry=src.children[j].geometry);
        const f=(slot+1)*.2;
        dst.scale.set(1+.09*f,1+.19*f,1+.04*f);
      },select(id){
        if(this.id===id)return;
        if(this.id>0&&this.id<5)arms[this.id].visible=false;
        this.hub=null;
        if(id>0&&id<5){
          const arm=arms[id]??=mount(alt[id]);arm.visible=true;
          if(id===2||id===4){
            if(!arm.hub){
              arm.hub=(id===2?vm.guns[0].rotor:vm.guns[1].drum).clone();
              arm.add(arm.hub);
            }
            this.hub=arm.hub;
          }
        }
        pieces[0].visible=id===0;
        pieces[1].visible=pieces[2].visible=id===0||id===2;
        if(this.blade)this.blade.visible=id===5;
        this.id=id;
        this.grip=id===1||id===3||id===4?guard:sockets;
      },armBlade(){
        const item=this.blade=vm.blade.clone();
        for(const m of item.children.slice())if(m.isLight)m.removeFromParent();
        this.grips=[vm.blade.r,vm.blade.l];
        bones[20].add(item);
        return item;
      },clench(use){
        if(clenched===use)return;
        clenched=use;
        for(let i=0;i<2;i++){
          // In a one-handed salute the firing hand stays closed on the grip.
          const src=(use===2?hold:use&&(use!==3||i)?fist:hand)[i].children;
          pieces[3+i].children.forEach((o,k)=>o.geometry=src[k].geometry);
        }
      }};
    },
    dispose(){
      for(const m of world.values())m.dispose();
      for(const colors of skin.values())for(const m of colors)m.dispose();
      for(const obj of [main,mag,bolt,...hand,...flat,...opening.flat(),...fist,...hold,...alt.slice(1)])for(const o of obj.children)if(!o.material.map)o.geometry.dispose();
    }
  };
}
