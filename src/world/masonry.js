// The polygons clipped out of a breach still carry the original trim,
// paint and UVs. Split them on a common set of fracture planes, close up
// their exposed sides, and let each piece tumble as an independent body.
import * as T from 'three';
import {floorAt,falling} from './collision.js';

const vector=()=>new T.Vector3(),R=Math.random;
const inner=[false,true].map(m=>new T.MeshStandardMaterial({vertexColors:true,
  roughness:m?.564:.97,metalness:m?.57:.023,side:T.DoubleSide}));
const axis={x:0,y:1,z:2};
const empty=[];
// Small details (studs, cables, reinforcement) are usually wholly inside
// one convex cell. No clipping against the rest of the cells is needed.
function owner(face,spots,X,Y){
  let last;
  for(const v of face){
    let d=Infinity,near;
    for(const q of spots){
      const dx=v[X]-q[0],dy=v[Y]-q[1],r=dx*dx+dy*dy;
      if(r<d){near=q;d=r}
    }
    if(last&&near!==last)return;
    last=near;
  }
  return last;
}
function clip(f,i,j,X,Y){
  const dx=j[0]-i[0],dy=j[1]-i[1],d=(dx*(i[0]+j[0])+dy*(i[1]+j[1]))*.5;
  let s=f[f.length-1],a=s[X]*dx+s[Y]*dy-d;
  let k=0;
  while(k<f.length-1&&(f[k][X]*dx+f[k][Y]*dy>d)===(a>0))k++;
  if(k===f.length-1)return a>0?empty:f;
  const next=[];
  for(const e of f){
    const b=e[X]*dx+e[Y]*dy-d;
    if((a>0)!==(b>0)){
      const t=a/(a-b);
      next.push(s.map((x,k)=>x+(e[k]-x)*t));
    }
    if(b<=0)next.push(e);
    a=b;s=e;
  }
  return next;
}
// Intersect each structural member with a 3D cell. The same bisectors
// cross the weather coat, concrete and flashing. Each new rim participates
// in subsequent cuts so oblique cracks cannot leave open corners.
function shear(faces,site,spots){
  for(const j of spots)if(j!==site){
    const x=j[0]-site[0],y=j[2]-site[2],z=j[1]-site[1];
    const d=.5*(x*(j[0]+site[0])+z*(j[1]+site[1]));
    const keep=[],rims=new Map();
    for(const item of faces){
      const f=item[1],key=item[2];
      let s=f.at(-1),h=s[0]*x+s[1]*y+s[2]*z-d,cut;
      for(let k=0;k<f.length;k++){
        const v=f[k],b=v[0]*x+v[1]*y+v[2]*z-d;
        if((b>0)!==(h>0)){
          cut??=h>0?[]:f.slice(0,k);
          const t=h/(h-b),e=s.map((w,i)=>w+(v[i]-w)*t);
          cut.push(e);
          let rim=rims.get(key);
          if(!rim)rims.set(key,rim=[]);
          if(!rim.some(a=>Math.abs(a[0]-e[0])+Math.abs(a[1]-e[1])+Math.abs(a[2]-e[2])<.00001))
            rim.push(e);
        }
        if(cut&&b<=0)cut.push(v);
        h=b;s=v;
      }
      if(!cut){if(h<=0)keep.push(item)}
      else if(cut.length>2)keep.push([item[0],cut,key]);
    }
    if(!keep.length)return empty;
    const len=Math.hypot(x,y,z),nx=x/len,ny=y/len,nz=z/len;
    for(const [key,rim] of rims){
      if(rim.length<3)continue;
      let X=0,Y=0,Z=0;
      for(const a of rim){X+=a[0];Y+=a[1];Z+=a[2]}
      X/=rim.length;Y/=rim.length;Z/=rim.length;
      const cap=[];
      for(const a of rim){
        const dx=a[0]-X,dy=a[1]-Y,dz=a[2]-Z;
        const tone=.53+R()*.45;
        const e=[a[0],a[1],a[2],nx,ny,nz,...(key.steel?[.31,.301,.271]:[.346,.253,.175]).map(k=>k*tone),0,0];
        e.angle=Math.atan2(ny*(nx*dx+nz*dz)-(nx*nx+nz*nz)*dy,nx*dz-nz*dx);
        cap.push(e);
      }
      cap.sort((a,b)=>a.angle-b.angle);
      keep.push([inner[+key.steel],cap,key]);
    }
    faces=keep;
  }
  return faces;
}

export function masonry(G,skin,dust){
  const pieces=[],up=vector().set(0,1,0),normal=vector(),q=new T.Quaternion();
  let clang=-4,opened=-1,load=0;
  // Preserve newly released and visible sections when a second hit comes
  // in. Prefer a small settled stone or a fragment behind the camera.
  function reserve(){
    if(pieces.length<43)return;
    const cam=G.E.camera,m=cam.matrixWorld.elements;
    let best=-Infinity,old=0;
    for(let i=0;i<pieces.length;i++){
      const s=pieces[i],d=normal.copy(s.obj.position).sub(cam.position);
      const back=d.x*m[8]+d.y*m[9]+d.z*m[10]>.81;
      const score=(back?1384:0)+(s.park?586:0)+(s.age<.123?-212:0)
        +Math.min(1326,d.lengthSq()*.44)+Math.min(6,s.age)*14-Math.min(1.8,s.block.radius2)*69;
      if(score>best){best=score;old=i}
    }
    release(pieces.splice(old,1)[0]);
  }
  function release(s){
    falling.delete(s.block);
    s.obj.removeFromParent();s.obj.traverse(o=>o.geometry?.dispose());
  }
  function tear(faces,a,h,n,u,v,b,pt,metal,blast,wreck=false,roof=null,distance=0){
    if(!faces.length)return;
    // Each additional section in the same impact gets fewer cells.
    // The skirt and coating still use the original displaced vertices.
    if(G.t-opened>.061||G.t<opened){opened=G.t;load=0}
    const tier=wreck?(distance>66||load>=15?1:distance>34||load>=8?2:3):3;
    const N=axis[n],I=axis[u],J=axis[v],cols=metal||wreck?tier:4,rows=tier<3?2:roof?3:metal?2:wreck?h.y<.7?2:3:4;
    const spots=[],core=inner[+metal],thick=wreck?.326:Math.min(.396,b.bb.max[n]-b.bb.min[n]);
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++)
      spots.push([a[u]+h[u]*((i+.131+.738*R())*2/cols-1),a[v]+h[v]*((j+.15+.7*R())*2/rows-1)]);
    if(wreck&&!blast&&tier===3){
      // Three fracture planes emanate from the point of impact. Avoid
      // centring a solid slab on the line of fire.
      for(let k=spots.length-1;k>=0;k--)
        if(Math.hypot(spots[k][0]-pt[u],spots[k][1]-pt[v])<.452)spots.splice(k,1);
      const phase=R()*2.094;
      for(let i=0;i<3;i++){
        const t=phase+2.0944*i;
        spots.push([pt[u]+.172*Math.cos(t),pt[v]+.172*Math.sin(t)]);
      }
    }
    load+=spots.length;
    const sign=Math.sign(a[n]-pt[n])||1;
    const batch={sounds:0,rib:!!roof};
    if(roof)for(const p of spots)p.push((R()-.5)*.79);
    else for(const f of faces)f.owner=owner(f[1],spots,I,J);
    for(const i of spots){
      const walls=new Map(),bounds=new T.Box3(),inside=[];
      let area=0;
      for(const item of roof?shear(faces,i,spots):faces){
        if(item.owner&&item.owner!==i)continue;
        const mat=item[0];let f=item[1];
        if(!roof&&!item.owner)for(const j of spots)if(i!==j){
          f=clip(f,i,j,I,J);if(f.length<3)break;
        }
        if(f.length<3)continue;
        const local=[];
        let s=f.at(-1),part=0;
        for(const e of f){
          part+=e[I]*s[J]-e[J]*s[I];
          local.push(e.slice());bounds.expandByPoint(normal.fromArray(e));s=e;
        }
        area+=Math.abs(part);
        if(!walls.has(mat))walls.set(mat,[]);
        if(roof&&mat===core){
          // Rough aggregate within the section, preserving its coherent rim.
          const mid=local[0].slice();
          for(let k=0;k<3;k++){
            mid[k]=local.reduce((s,v)=>s+v[k],0)/local.length-.026*mid[k+3];
            mid[6+k]*=.53;
          }
          for(let j=0;j<local.length;j++)walls.get(mat).push([local[j].slice(),local[(j+1)%local.length].slice(),mid.slice()]);
        }else walls.get(mat).push(local);
        if(roof)continue;
        // Close the sawn edge of the substrate. One face is enough.
        if(Math.abs(part)<.0004||f[0][N+3]<.68)continue;
        if(Math.abs(f[0][N]-b.bb.max[n]+(wreck?.021:0))>(wreck?.004:.049))continue;
        for(const e of f){
          const dx=e[I]-s[I],dy=e[J]-s[J],len=Math.hypot(dx,dy);
          if(len>.003){
            const k=.37+R()*.41,shade=metal?[.101,.114,.131]:[.326,.269,.227];
            const side=(p,z,gain=1)=>{
              const r=[p[0],p[1],p[2],0,0,0,...shade.map(w=>w*k*gain),0,0];
              r[N]-=z;r[I+3]=dy/len;r[J+3]=-dx/len;return r;
            };
            if(metal)inside.push([side(s,0),side(e,0),side(e,thick),side(s,thick)]);
            else{
              // Offset the aggregate inside the fracture, keeping the
              // original surface corners exactly on their cut planes.
              const center=side(e,thick*(.23+R()*.56),.502);
              center[I]-=dx*.594+.058*dy/len;
              center[J]-=dy*.594-.058*dx/len;
              const vtx=[side(s,0),side(e,0),side(e,thick,.423),side(s,thick,.675)];
              for(let r=0;r<4;r++)inside.push([vtx[r].slice(),vtx[(r+1)%4].slice(),center.slice()]);
            }
          }
          s=e;
        }
      }
      if(area<(roof?.0001:.035))continue;
      if(inside.length)walls.set(core,inside);
      const obj=new T.Group(),p=bounds.getCenter(obj.position),radius=bounds.getSize(vector()).multiplyScalar(.48);
      if(metal)radius[n]=.016;
      for(const rows of walls.values())for(const f of rows)for(const e of f){
        e[0]-=p.x;e[1]-=p.y;e[2]-=p.z;
        if(metal){
          const a=e[I]/Math.max(.04,radius[u]),t=e[J]/Math.max(.04,radius[v]);
          e[N]=e[N]*.126+sign*(.116*a*a-.079*a*t+.027*t*t*t);
          radius[n]=Math.max(radius[n],Math.abs(e[N]));
        }
      }
      skin({walls,obj});G.E.scene.add(obj);
      const origin=wreck&&!blast?pt:a;
      const x=T.MathUtils.clamp((p[u]-origin[u])/h[u],-1,1),y=T.MathUtils.clamp((p[v]-origin[v])/h[v],-1,1),d=Math.min(1,Math.hypot(x,y));
      const speed=(blast?5.544:3.382)*(1.12-.64*d)*(.759+R()*.531);
      const vel=vector();vel[n]=sign*speed;
      vel[u]=x*(blast?2.645:1.543)+(R()-.5)*2.267;
      vel[v]=y*1.978+(R()-.5)*1.68;vel.y+=blast?2.148:.579;
      if(roof){
        // Release the plate and its flashing as one rigid chunk. Pieces
        // close to the strike kick up. The far edge mostly keeps falling.
        const r=Math.hypot(p.x-pt.x,p.z-pt.z);
        const kick=(blast?2.14:.885)*Math.exp(-r*r*.541);
        vel.set(x*(blast?2.27:1.23)+(R()-.5)*.413,kick*(.93+.75*R()),y*(blast?2.84:1.48));
        obj.quaternion.setFromAxisAngle(normal.set(0,0,1),roof.angle);
        p.applyQuaternion(obj.quaternion).add(roof.origin);
        vel.applyQuaternion(obj.quaternion);vel.y+=roof.vy*.84;
        if(roof.ride?.caught&&r<1.41){
          // The caught edge peels away from the point of contact.
          const dx=p.x-(roof.origin.x+pt.x*Math.cos(roof.angle)),dz=p.z-roof.origin.z-pt.z;
          const push=(1.41-r)*2.69/Math.max(.087,Math.hypot(dx,dz));
          vel.x+=dx*push;vel.z+=dz*push;
          vel.y+=.62;
        }
      }else if(wreck&&!blast){
        const x=i[0]-pt[u],y=i[1]-pt[v],r=Math.max(.15,Math.hypot(x,y));
        // The core fans out. The larger unsupported outer pieces buckle
        // and topple under their own weight.
        vel[n]*=.752;
        vel[u]=x/r*(.66+1.49*Math.exp(-r*r*2.4))+(R()-.5)*.382;
        vel.y=y/r*(.59+1.27*Math.exp(-r*r*2.87))-.187;
      }
      const spin=vector().set(R()-.5,R()-.5,R()-.5).normalize();
      const face=vector();face[n]=!roof&&R()<.385?-1:1;
      const rest=q.setFromAxisAngle(up,roof?(R()-.5)*1.42:R()*6.28).clone().multiply(new T.Quaternion().setFromUnitVectors(face,up));
      rest.premultiply(q.setFromAxisAngle(vector().set(R()-.5,0,R()-.5).normalize(),.41*R()*R()));
      let hinge;
      if(metal&&v==='y'&&y>.09&&x>.02){
        const pivot=vector().set(0,radius.y,0),pole=vector();
        pole[u]=sign*(n==='x'?1:-1);
        hinge={pivot,pole,at:p.clone().add(pivot),span:blast?.276:.435};
      }
      reserve();
      const s={obj,vel,rest,spin,radius,batch,metal,hinge,split:!metal&&R()<(wreck?.264:.686),omega:roof?1.36+R()*3.163:3.033+R()*4.686,
        age:-(blast?.026:wreck?.059:.081)*d*R(),contacts:0,floorTime:0,park:false,hp:metal?91:wreck?24:52};
      // Use the exact visible shard in local coordinates. Its world transform
      // follows the live tumble and a resting slab may still shelter a crawl.
      const chunks=[];
      let radius2=0;
      for(const mesh of obj.children){
        if(mesh.material.isMeshBasicMaterial)continue;
        const attr=mesh.geometry.attributes.position;
        const bb=new T.Box3().setFromBufferAttribute(attr);
        chunks.push({attr,begin:0,end:attr.count,bb});
        for(let j=0;j<attr.count;j++)radius2=Math.max(radius2,normal.fromBufferAttribute(attr,j).lengthSq());
      }
      falling.add(s.block={slab:s,chunks,radius2,kind:metal?'metal':'wall',contact:vector()});
      pieces.push(s);
    }
    return true;
  }
  function invalidate(p){
    // A slab can come to rest on a roof that is itself destructible.
    // Reconsider parked contacts only when a support in their area moves.
    const {min,max}=p.bounds;
    for(const s of pieces){
      if(!s.park)continue;
      const at=s.obj.position;
      if(at.x<min.x-.17||at.x>max.x+.17||at.z<min.z-.17||at.z>max.z+.17)continue;
      const d=s.floor-floorAt(at.x,at.z,at.y-.338,.055);
      if(!(d>.031))continue;
      s.park=s.split=false;s.age=s.contacts=s.floorTime=s.batch.sounds=0;
      s.vel.set(0,-.13,0);s.omega=Math.min(1.15,.36+d*.42);
    }
  }
  // A descending shard can strike a shin. Transfer the remaining lateral
  // impulse to the loose piece, never to the movement capsule. A parked
  // block remains stationary when another actor later walks past.
  const side=vector();
  function glance(s){
    const {obj,vel,radius}=s,p=obj.position;
    const reach=Math.sqrt(s.block.radius2);
    for(const u of G.units){
      if(!u.alive||u.air||u.y>p.y+.28||u.y+1.42<p.y)continue;
      let dx=p.x-u.x,dz=p.z-u.z,d=dx*dx+dz*dz;
      if(d>(reach+.56)**2)continue;
      d=Math.sqrt(d);
      if(d<.001){dx=1;dz=0}else{dx/=d;dz/=d}
      side.set(dx,0,dz).applyQuaternion(q.copy(obj.quaternion).invert());
      const width=Math.abs(side.x)*radius.x+Math.abs(side.y)*radius.y+Math.abs(side.z)*radius.z;
      const clip=Math.min(reach,width)+(u.down?.558:.466)-d;
      if(clip<=0)continue;
      const out=dx*vel.x+dz*vel.z;
      const push=Math.min(4.74,clip*13.6+.286)-out;
      if(push>0){vel.x+=dx*push;vel.z+=dz*push}
      if(clip>.083)return true;
    }
    return false;
  }
  function tick(dt){
    let loudest=0,strike;
    for(let i=pieces.length-1;i>=0;i--){
      const s=pieces[i];
      const {obj,vel,rest,radius,metal,batch}=s,p=obj.position;
      if(s.park)continue;
      s.age+=dt;if(s.age<0)continue;
      const h=Math.min(s.age,dt);
      if(s.hinge){
        const {pole,pivot,at,span}=s.hinge,t=s.age/span;
        if(t<1){
          obj.quaternion.setFromAxisAngle(pole,.638*(1-Math.cos(5.62*t)*Math.exp(-.592*t)));
          p.copy(at).sub(normal.copy(pivot).applyQuaternion(obj.quaternion));
          continue;
        }
        s.hinge=null;vel.multiplyScalar(.473);vel.y=-1.284;
        if(G.t-clang>.096){G.A?.plate(p,.441,false);clang=G.t}
      }
      vel.y-=21.63*h;p.addScaledVector(vel,h);
      obj.rotateOnAxis(s.spin,s.omega*h);
      if(s.contacts){
        s.floorTime+=h;
        obj.quaternion.slerp(rest,1-Math.exp(-12*h));s.omega*=Math.exp(-11*h);
      }
      normal.copy(up).applyQuaternion(q.copy(obj.quaternion).invert());
      const height=Math.abs(normal.x)*radius.x+Math.abs(normal.y)*radius.y+Math.abs(normal.z)*radius.z;
      const ground=floorAt(p.x,p.z,p.y-.338,.055);
      if(vel.y<0&&p.y-height<=ground){
        p.y=ground+height*.892;
        if(!s.contacts&&vel.y< -1.743){
          if(batch.sounds<3&&G.t-clang>.123){
            if(metal){G.A?.plate(p,.691,true);batch.sounds++;clang=G.t}
            else{
              // Pick the largest transfer of energy from this simulation
              // step. A tiny chip must not steal a heavy slab's impact.
              const energy=radius.x*radius.y*radius.z*vel.y*vel.y;
              if(energy>loudest){loudest=energy;strike=s}
            }
          }
          if(s.split&&vel.y< -3.387){
            dust.spray({center:p,size:radius,mat:'cement',rubble:true},p,false);
            G.FX.dust(p,4,[.581,.543,.463],.72);
            release(s);pieces.splice(i,1);continue;
          }
          if(R()<.51)G.FX.dust(p,2,metal?[.24,.271,.298]:[.633,.542,.446],.89);
        }
        s.contacts++;
        vel.y*=-.221;vel.x*=.577;vel.z*=.577;
        const sliding=s.age<.842&&glance(s);
        if(!sliding&&s.floorTime>.398){
          let base=0;
          for(const mesh of obj.children){
            const attr=mesh.geometry.attributes.position;
            for(let j=0;j<attr.count;j++){
              base=Math.min(base,attr.getX(j)*normal.x+attr.getY(j)*normal.y+attr.getZ(j)*normal.z);
            }
          }
          p.y=ground-base-.013;s.floor=ground;s.park=true;
        }
      }
      if(s.age>3&&s.contacts)s.floorTime=1;
    }
    if(strike&&G.t-clang>.123){
      const {x,y,z}=strike.obj.position;
      G.A?.gravel({x,y,z,debris:strike.batch},true,Math.min(1.18,.42+Math.sqrt(loudest)*.697));
      strike.batch.sounds++;clang=G.t;
    }
  }
  return {tear,tick,invalidate,hit(s,amount,dir){
    if((s.hp-=amount)<=0){
      const i=pieces.indexOf(s);if(i<0)return;
      dust.spray({center:s.obj.position,size:s.radius,mat:s.metal?'steel':'cement',rubble:true},s.obj.position,false);
      release(s);pieces.splice(i,1);
    }else if(dir){
      s.park=false;s.hinge=null;s.age=s.contacts=s.floorTime=0;
      s.vel.addScaledVector(dir,Math.min(amount*.047,2.2));s.vel.y+=.62;
    }
  },wake(pt){
    for(const s of pieces){
      const dir=normal.copy(s.obj.position).sub(pt),d=dir.length();
      if(d>6||s.age<.161)continue;
      s.hinge=null;s.park=false;s.floorTime=0;s.contacts=s.age=0;s.omega=3.5+R()*4;
      s.vel.addScaledVector(dir,(6-d)/Math.max(.531,d));s.vel.y+=3.2;
    }
  },reset(){pieces.forEach(release);pieces.length=load=0;opened=-1;clang=-4}};
}
