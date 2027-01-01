// The polygons clipped out of a breach still carry the original trim,
// paint and UVs. Split them on a common set of fracture planes, close up
// their exposed sides, and let each piece tumble as an independent body.
import * as T from 'three';
import {floorAt,falling} from './collision.js';

const vector=()=>new T.Vector3(),R=Math.random;
const inner=[false,true].map(m=>new T.MeshStandardMaterial({vertexColors:true,
  roughness:m?.564:.97,metalness:m?.57:.023,side:T.DoubleSide}));
const axis={x:0,y:1,z:2};
function clip(f,i,j,X,Y){
  const dx=j[0]-i[0],dy=j[1]-i[1],d=(dx*(i[0]+j[0])+dy*(i[1]+j[1]))*.5;
  let s=f.at(-1),a=s[X]*dx+s[Y]*dy-d;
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
export function masonry(G,skin,dust){
  const pieces=[],up=vector().set(0,1,0),normal=vector(),q=new T.Quaternion();
  let clang=-4;
  function release(s){
    falling.delete(s.block);
    s.obj.removeFromParent();s.obj.traverse(o=>o.geometry?.dispose());
  }
  function tear(faces,a,h,n,u,v,b,pt,metal,blast){
    if(!faces.length)return;
    const N=axis[n],I=axis[u],J=axis[v],cols=metal?3:4,rows=metal?2:4;
    const spots=[],core=inner[+metal],thick=Math.min(.396,b.bb.max[n]-b.bb.min[n]);
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++)
      spots.push([a[u]+h[u]*((i+.131+.738*R())*2/cols-1),a[v]+h[v]*((j+.15+.7*R())*2/rows-1)]);
    const sign=Math.sign(a[n]-pt[n])||1;
    const batch={sounds:0};
    for(const i of spots){
      const walls=new Map(),bounds=new T.Box3(),inside=[];
      let area=0;
      for(const [mat,face] of faces){
        let f=face;
        for(const j of spots)if(i!==j){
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
        walls.get(mat).push(local);
        // Close the sawn edge of the substrate. One face is enough.
        if(Math.abs(part)<.0004||f[0][N+3]<.68||Math.abs(f[0][N]-b.bb.max[n])>.049)continue;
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
      if(area<.035)continue;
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
      const x=(p[u]-a[u])/h[u],y=(p[v]-a[v])/h[v],d=Math.min(1,Math.hypot(x,y));
      const speed=(blast?5.544:3.382)*(1.12-.64*d)*(.759+R()*.531);
      const vel=vector();vel[n]=sign*speed;
      vel[u]=x*(blast?2.645:1.543)+(R()-.5)*2.267;
      vel[v]=y*1.978+(R()-.5)*1.68;vel.y+=blast?2.148:.579;
      const spin=vector().set(R()-.5,R()-.5,R()-.5).normalize();
      const face=vector();face[n]=R()<.385?-1:1;
      const rest=q.setFromAxisAngle(up,R()*6.28).clone().multiply(new T.Quaternion().setFromUnitVectors(face,up));
      rest.premultiply(q.setFromAxisAngle(vector().set(R()-.5,0,R()-.5).normalize(),.41*R()*R()));
      let hinge;
      if(metal&&v==='y'&&y>.09&&x>.02){
        const pivot=vector().set(0,radius.y,0),pole=vector();
        pole[u]=sign*(n==='x'?1:-1);
        hinge={pivot,pole,at:p.clone().add(pivot),span:blast?.276:.435};
      }
      if(pieces.length>=43)release(pieces.shift());
      const s={obj,vel,rest,spin,radius,batch,metal,hinge,split:!metal&&R()<.686,omega:3.033+R()*4.686,
        age:-(blast?.026:.081)*d*R(),contacts:0,floorTime:0,park:false,hp:metal?91:52};
      // Use the exact visible shard in local coordinates. Its world transform
      // follows the live tumble and a resting slab may still shelter a crawl.
      const chunks=[];
      let radius2=0;
      for(const mesh of obj.children){
        const attr=mesh.geometry.attributes.position;
        const bb=new T.Box3().setFromBufferAttribute(attr);
        chunks.push({attr,begin:0,end:attr.count,bb});
        for(let j=0;j<attr.count;j++)radius2=Math.max(radius2,normal.fromBufferAttribute(attr,j).lengthSq());
      }
      falling.add(s.block={slab:s,chunks,radius2,kind:metal?'metal':'wall',contact:vector()});
      pieces.push(s);
    }
  }
  function tick(dt){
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
            if(metal)G.A?.plate(p,.691,true);else G.A?.gravel(p,true);
            batch.sounds++;clang=G.t;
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
        if(s.floorTime>.398){
          let base=0;
          for(const mesh of obj.children){
            const attr=mesh.geometry.attributes.position;
            for(let j=0;j<attr.count;j++){
              base=Math.min(base,attr.getX(j)*normal.x+attr.getY(j)*normal.y+attr.getZ(j)*normal.z);
            }
          }
          p.y=ground-base-.013;s.park=true;
        }
      }
      if(s.age>3)s.park=true;
    }
  }
  return {tear,tick,hit(s,amount,dir){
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
  },reset(){pieces.forEach(release);pieces.length=0;clang=-4}};
}
