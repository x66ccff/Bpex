// Reconstruct the play in the live 3D scene. Store local transforms, not
// pixels. An unchanged prop needs only its index in the rest pose. No game
// logic runs here: seeking a hit cannot damage, score or award it again.
import * as T from 'three';
import {watchEdits} from '../world/assemblies.js';

const p=new T.Vector3(),r=new T.Quaternion();
const PAGE=384;
function upload(a,array,i=0){
  if(!array.length)return;
  a.array.set(array,i);a.addUpdateRange(i,array.length);a.needsUpdate=true;
}
function pose(o,a,i){
  o.position.toArray(a,i);
  o.quaternion.toArray(a,i+3);
  o.scale.toArray(a,i+7);
  return a;
}
function tween(o,a,i,b,j,t){
  o.position.fromArray(a,i).lerp(p.fromArray(b,j),t);
  o.quaternion.fromArray(a,i+3).slerp(r.fromArray(b,j+3),t);
  o.scale.fromArray(a,i+7).lerp(p.fromArray(b,j+7),t);
}

export class Stage {
  objects=new Map();buffers=new WeakMap();
  data=new Float32Array(16384);
  pages=new Map();edits=new Set();atlas=[];land=[];
  constructor(G){
    this.G=G;
    watchEdits((a,from,end)=>{
      if(!G.player?.landed||G.mode!=='play'||!a)return;
      // Small copy-on-write pages for torn panels, buildings and craters.
      let pages=this.pages.get(a);
      if(!pages)this.pages.set(a,pages=[]);
      for(let k=Math.floor(from/PAGE);k*PAGE<end;k++){
        let m=pages[k];
        if(!m){
          const i=k*PAGE;
          m=pages[k]={a,i,base:a.array.slice(i,i+PAGE),slot:this.atlas.length};
          this.atlas.push(m);
        }
        this.edits.add(m);
      }
    });
  }
  save(q,full=false){
    const {G}=this,{E}=G;
    const flags=q.flags=new Int32Array(this.objects.size+128);
    q.parents=new Map();q.uniforms=[];q.arrays=[];q.counts=[];
    let at=2;
    const slot=(a,n)=>{
      if(!a)return;
      const count=n==null?a.array.length:Math.min(a.array.length,n*a.itemSize);
      let v=this.buffers.get(a);
      if(!v||v.id!==a.version||v.val.length!==count){
        v={id:a.version,val:a.array.slice(0,count)};
        this.buffers.set(a,v);
      }
      q.arrays.push(a,v.val);
    };
    const visit=o=>{
      let record=this.objects.get(o);
      if(!record){
        record={i:this.objects.size,base:pose(o,[],0),parent:o.parent};
        this.objects.set(o,record);
      }
      const {i,base}=record;
      if(i>=q.flags.length){
        const old=q.flags;
        q.flags=new Int32Array(i*2);q.flags.set(old);
      }
      if(record.parent!==o.parent)q.parents.set(o,o.parent);
      let loc=1;
      if(!o.matrixAutoUpdate){
        q.uniforms.push([o,o.matrix.clone()]);
      }else{
        const {position:a,quaternion:b,scale:c}=o;
        if(a.x!==base[0]||a.y!==base[1]||a.z!==base[2]||
           b.x!==base[3]||b.y!==base[4]||b.z!==base[5]||b.w!==base[6]||
           c.x!==base[7]||c.y!==base[8]||c.z!==base[9]){
          if(at+10>this.data.length){
            const old=this.data;
            this.data=new Float32Array(at*2);this.data.set(old);
          }
          loc=at;pose(o,this.data,at);at+=10;
        }
      }
      q.flags[i]=o.visible?loc:-loc;
      if(o.isLight)q.uniforms.push([o,o.intensity,o.distance,o.color.clone()]);
      if(o.material?.transparent)q.uniforms.push([o.material,o.material.opacity]);
      if(o.isInstancedMesh){
        q.counts.push(o,o.count);
        slot(o.instanceMatrix,o.count);slot(o.instanceColor,o.count);
      }
      const g=o.geometry;
      if(o.arc&&g)slot(g.attributes.position);
      if(g?.isInstancedBufferGeometry){
        q.counts.push(g,g.instanceCount);
        for(const a of Object.values(g.attributes))if(a.isInstancedBufferAttribute)slot(a,g.instanceCount);
      }
    };
    for(const scene of [E.scene,E.vmScene])if(full)scene.traverse(visit);else scene.traverseVisible(visit);
    visit(E.camera);visit(E.vmCamera);
    q.flags=q.flags.slice(0,this.objects.size);
    q.pose=this.data.slice(0,at);
    q.fov=E.camera.fov;q.zoom=E.camera.zoom;q.vm=E.drawVM;q.lens=E.vmCamera.fov;
    q.wind=G.rt;q.shot=G.VM.flash.material.uniforms.shot.value.clone();
    for(const u of G.units){
      const c=u.char;
      if(c&&(full||c.root.visible))q.uniforms.push([c,c.struck.clone(),c.tint.clone()]);
    }
    if(this.edits.size){
      this.land=this.land.slice();
      for(const m of this.edits)this.land[m.slot]=m.a.array.slice(m.i,m.i+PAGE);
      this.edits.clear();
    }
    q.land=this.land;
    return q;
  }
  // Save all hidden nodes too, so reparented hands and recycled props
  // return to their exact pre-replay state on skip, rematch or menu.
  begin(){
    this.back=this.save({},true);
    const {g,tex}=this.G.VM.guns[0].counter;
    g.fillStyle='#0a171f';g.fillRect(0,0,128,64);
    g.fillStyle='#77c8c8';g.fillRect(29,29,70,6);tex.needsUpdate=true;
  }
  place(a,b=a,t=0){
    const {E,VM,MAP}=this.G;
    const q=t<.5?a:b;
    for(const [o,{i,base,parent}] of this.objects){
      let from=a.flags[i]||0,to=b.flags[i]||0;
      const visible=q.flags[i]||0;
      o.visible=visible>0;
      if(!visible){
        if(q===this.back&&o.parent===E.scene)o.removeFromParent();
        continue;
      }
      const dest=q.parents.get(o)||parent;
      if(dest&&o.parent!==dest)dest.add(o);
      if(!o.matrixAutoUpdate)continue;
      const aa=from?a:b,bb=to?b:a;
      from=Math.abs(from||to);to=Math.abs(to||from);
      if(from===1&&to===1){
        o.position.fromArray(base);o.quaternion.fromArray(base,3);o.scale.fromArray(base,7);
      }else tween(o,from===1?base:aa.pose,from===1?0:from,to===1?base:bb.pose,to===1?0:to,t);
    }
    if(q!==this.active){
      this.active=q;
      for(const [o,x,y,z] of q.uniforms){
        if(o.struck){o.struck.copy(x);o.tint.copy(y)}
        else if(o.isLight){o.intensity=x;if(y!=null)o.distance=y;o.color.copy(z)}
        else if(o.isMaterial)o.opacity=x;
        else {o.matrix.copy(x);o.matrixWorldNeedsUpdate=true}
      }
      for(let i=0;i<q.counts.length;i+=2){
        const m=q.counts[i],n=q.counts[i+1];
        if(m.isInstancedMesh)m.count=n;else m.instanceCount=n;
      }
      for(let i=0;i<q.arrays.length;i+=2){
        const attr=q.arrays[i],val=q.arrays[i+1],m=this.buffers.get(attr);
        if(m.last===val)continue;
        attr.clearUpdateRanges();upload(attr,val);m.last=val;
      }
      for(const m of this.atlas){
        const val=q.land[m.slot]||m.base;
        if(m.last===val)continue;
        upload(m.a,val,m.i);m.last=val;
      }
      VM.flash.material.uniforms.shot.value.copy(q.shot);
    }
    for(const m of MAP.windMats)m.userData.wind.uTime.value=T.MathUtils.lerp(a.wind,b.wind,t);
    E.drawVM=q.vm;
    const c=E.camera;
    c.fov=T.MathUtils.lerp(a.fov,b.fov,t);c.zoom=T.MathUtils.lerp(a.zoom,b.zoom,t);
    E.vmCamera.fov=T.MathUtils.lerp(a.lens,b.lens,t);
    c.updateProjectionMatrix();c.updateMatrixWorld(true);E.vmCamera.updateProjectionMatrix();
  }
  dispose(){
    if(this.back){
      this.place(this.back);
      this.G.VM.guns[0].counter.last='';
      this.G.E.drawVM=false;
      this.back=null;
    }
    this.body?.dispose();this.body=null;
  }
}