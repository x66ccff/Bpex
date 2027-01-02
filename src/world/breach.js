// Cut the same opening out of the batched wall and the collision grid.
// Only primitives crossing the blast are lifted out of the static batch.
// Retain interpolated normals, vertex tints and UVs along the new boundary.
import * as T from 'three';
import {edited} from './assemblies.js';
import {GeoBuilder} from './geo.js';
import {masonry} from './masonry.js';
import {etch,erase} from './erosion.js';
import {addBox,removeBox,trimCover} from './collision.js';
const V=()=>new T.Vector3(),R=Math.random;
const channels={position:3,normal:3,color:3,uv:2};
const {min,max}=Math;
function subtract(face,box,out){
  // The outside of each plane survives. Split only the inside against
  // the next plane. Entirely disjoint triangles keep their original data.
  const {low,high}=box;
  for(let a=0;a<3;a++)if(face.every(v=>v[a]<=low[a])||face.every(v=>v[a]>=high[a])){
    out.push(face);return;
  }
  for(let a=0;a<3;a++)for(const s of [1,-1]){
    const lim=s>0?low[a]:high[a],keep=[],test=[];
    let u=face.at(-1),d=s*(u[a]-lim);
    for(const v of face){
      const h=s*(v[a]-lim);
      if((d<0)!==(h<0)){
        const t=d/(d-h),w=u.map((x,i)=>x+(v[i]-x)*t);
        keep.push(w);test.push(w);
      }
      (h<0?keep:test).push(v);
      u=v;d=h;
    }
    if(keep.length>=3)out.push(keep);
    if(test.length<3)return;
    face=test;
  }
  return face;
}
function touch(a,i,j,restore){
  if(restore)a.array.set(restore,i);
  else{edited?.(a,i,j);a.array.fill(0,i,j)}
  a.addUpdateRange(i,j-i);a.needsUpdate=true;
}
function gather(p,c){
  const v=V();
  for(const piece of [p,...(p.slabs||[]).flat()])for(const r of piece.ranges){
    if(!r.geometry)continue;
    let first=r.from,k=0;
    for(const end of r.cuts){
      const bb=new T.Box3();
      for(let i=first;i<end;i+=3)bb.expandByPoint(v.fromArray(r.a.array,i));
      c.parts.push({bb,r,first,end,k});first=end;k+=2;
    }
  }
}
function vertex(geometry,n){
  const q=geometry.index?.array[n]??n,v=[];
  for(const key in channels){
    const attr=geometry.attributes[key],l=channels[key];
    for(let i=0;i<l;i++)v.push(attr?.array[l*q+i]??0);
  }
  return v;
}
function collect(c,box){
  for(const chunk of c.parts){
    if(chunk.orig||!box.intersectsBox(chunk.bb))continue;
    const {r,first:i,end:j,k}=chunk,{geometry,indices,material,a}=r;
    const pieces=c.walls.get(material)||[];
    c.walls.set(material,pieces);
    const vert=n=>vertex(geometry,n);
    for(let j=indices[k];j<indices[k+1];j+=3)pieces.push([vert(j),vert(j+1),vert(j+2)]);
    chunk.orig=a.array.slice(i,j);
    touch(a,i,j);
  }
  for(const [mat,faces] of c.walls){
    const out=[];
    for(const face of faces){
      const cut=subtract(face,box,out);
      if(cut&&c.debris)c.debris.push([mat,cut]);
    }
    c.walls.set(mat,out);
  }
}
function skin(c){
  for(const [mat,faces] of c.walls){
    if(!faces.length)continue;
    // One allocation per channel. The fragments are non-indexed triangle
    // fans with a known size, including the fresh fractured edge.
    let count=0,k=0;
    for(const f of faces)count+=3*(f.length-2);
    const pos=new Float32Array(count*3),norm=new Float32Array(count*3),color=new Float32Array(count*3),uv=new Float32Array(count*2);
    const emit=v=>{
      const j=3*k,i=2*k++;
      pos[j]=v[0];pos[j+1]=v[1];pos[j+2]=v[2];norm[j]=v[3];norm[j+1]=v[4];norm[j+2]=v[5];
      color[j]=v[6];color[j+1]=v[7];color[j+2]=v[8];uv[i]=v[9];uv[i+1]=v[10];
    };
    for(const f of faces)for(let j=2;j<f.length;j++){emit(f[0]);emit(f[j-1]);emit(f[j])}
    const geo=new T.BufferGeometry();
    for(const [key,arr] of Object.entries({position:pos,normal:norm,color,uv}))geo.setAttribute(key,new T.BufferAttribute(arr,channels[key]));
    const o=new T.Mesh(geo,mat);
    o.receiveShadow=true;o.castShadow=!mat.transparent;
    c.obj.add(o);
  }
}
function discard(c){
  c.unmask?.();c.unmask=null;
  if(!c.obj)return;
  c.obj.removeFromParent();
  c.obj.traverse(o=>o.geometry?.dispose());
  c.obj=null;
}
function axis(p,b){
  if(b.plane)return b.plane;
  const w=b.maxX-b.minX,d=b.maxZ-b.minZ;
  if(b.kind==='wall'||p.kind==='hangar'&&b.kind==='metal'){
    if(b.noAO&&max(w,d)>7)return 'y';
    return w<d?'x':'z';
  }
  if(b.kind==='roof'||b.kind==='floor'&&b!==p.boxes[0])return 'y';
}
function divide(p,c,b,box,n,u,v){
  const a=b.bb.clone(),hit=a.clone().intersect(box);
  if(hit.isEmpty()||[u,v,n].some(k=>hit.max[k]-hit.min[k]<.002))return false;
  b.broken=true;
  const metal=p.kind==='hangar';
  for(const d of [u,v])for(const s of [-1,1]){
    const edge=s<0?'min':'max',bound=box[edge][d];
    if((a[edge][d]-bound)*s<.002)continue;
    const part=a.clone(),along=u===d?v:u;
    part[s<0?'max':'min'][d]=bound;a[edge][d]=bound;
    const {min:l,max:h}=part;
    const cell=addBox(l.x,l.z,h.x,h.z,l.y,h.y,{frame:p,kind:b.kind,plane:n,noAO:b.noAO});
    p.boxes.push(cell);
    const x=hit.getCenter(V());x[d]=bound;
    c.edges.push({x,n,d,along,s,metal,len:hit.max[along]-hit.min[along],
      depth:b.bb.max[n]-b.bb.min[n],box});
  }
  return true;
}
// Build the two fractured lips around a shared spine. Aggregate tears
// across the thickness of concrete. Steel curls into folded sharp strips.
function edges(B,c,p){
  const positions=[],colors=[];
  const metal=p.mat==='steel';
  const tint=new T.Color();
  for(const {x,n,d,along:t,s,len,depth,box} of c.edges){
    // Keep the previous lip in place when another panel of the wall goes.
    let seed=Math.floor((1134+x.x+3*x.z+x.y+len)*7367);
    const R=()=>((seed=seed*48271%2147483647)/2147483647);
    const steps=Math.ceil(len/(metal?.122:.065));
    const below=d==='y'&&s<0,along=V(),across=V();along[t]=1;across[n]=1;
    const handed=along.cross(across)[d]*s;
    let prev;
    for(let i=0;i<=steps;i++){
      const q=x.clone(),r=R()-.5,f=i/steps-.5;
      q[t]+=len*f;q[d]+=.021*s;
      if(c.holes.some(b=>b!==box&&b.containsPoint(q))){prev=null;continue}
      const toes=below&&x.y<p.boxes[0].y1+.081;
      const reach=toes?.047:metal?.107:.096;
      const rake=Math.sin(f*23+x.y*4)*.31+Math.cos(13*f)*.22;
      const tooth=(1.28+rake+r*.89)*reach;
      q[d]-=s*tooth;
      const bands=[];
      for(const sign of [-1,1]){
        const flip=handed*sign>0;
        const outside=n==='y'?sign>0:(x[n]-p.center[n])*sign>0;
        const a=depth*.5+(outside?(metal?.093:n==='y'?.027:.068):.014);
        const curve=(dx,dz,j=0)=>{
          const u=q.clone();
          u[d]+=s*dx;u[n]+=sign*dz;u[t]+=j;return u;
        };
        const bend=.076+(.071+.057*rake)*Math.cos(f*31)+R()*.045;
        const strip=metal?[q,curve(r*.16,a*.64),curve(-.037-r*.112,a+bend,.084*r),
          curve(tooth+.081,a+.022+R()*.04),curve(tooth+.129+.033*R(),a-.012)]:
          [q,curve(r*.08,a*.57),curve(R()*.077,a+.027*R(),r*.073),
           curve(tooth*.96,a+.022+R()*.037),curve(tooth+.084+.044*rake+R()*.102,a+.003),
           curve(tooth+.118+R()*.121,a-.022)];
        const paint=metal?[0x282f32,0x586775,i%11===0?0xa3856e:0x425969,0x22405d]:
          [0x87766b,0xb8a090,0xa49585,0x827c72,0xb2aba1];
        const old=prev?.[bands.length];bands.push(strip);
        if(!old)continue;
        const tri=(a,b,c,col)=>{
          tint.setHex(col).multiplyScalar(.538+R()*.852);
          for(const u of flip?[a,c,b]:[a,b,c]){
            positions.push(u.x,u.y,u.z);colors.push(tint.r,tint.g,tint.b);
          }
        };
        for(let k=1;k<strip.length;k++){
          tri(old[k-1],strip[k-1],strip[k],paint[k-1]);
          tri(old[k-1],strip[k],old[k],paint[k-1]);
        }
        if(!metal&&!below&&R()<.32){
          const l=tooth+.109+R()*.223;
          tri(curve(tooth,a+.048),curve(tooth+.011,a+.038,.014),curve(l,a+.001,r*.56),0x2c2521);
        }
      }
      prev=bands;
      if(!metal&&!below&&i%6===3){
        q[n]+=r*.16;
        const a=q.clone(),h=q.clone();
        a[d]+=s*.158;q[d]-=s*(.091+R()*.134);
        h[d]=q[d]-s*(.044+R()*.161);h[t]+=r*.461;h[n]+=.368*r;
        B.rod(a,q,.014,0x3b302a);B.rod(q,h,.014,0x705142);
      }
    }
  }
  if(!positions.length)return;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  B.add(geo,metal?'metal':'concrete',0xffffff,0,0,0,{keepColor:true});
  geo.dispose();
}
function carve(p,c,box,n,u,v){
  const count=p.boxes.length;
  let open=false;
  for(let i=0;i<count;i++){
    const b=p.boxes[i];
    if(!b.broken&&axis(p,b)===n&&divide(p,c,b,box,n,u,v))open=true;
  }
  if(!open)return false;
  c.holes.push(box);box.low=box.min.toArray();box.high=box.max.toArray();
  collect(c,box);
  return true;
}
export const building=p=>p.kind==='house'||p.kind==='hangar';
export function breaches(G,dust,dirty){
  const sites=new Map(),live=new Set(),chunks=masonry(G,skin,dust);
  function unmark(q){erase(q);live.delete(q)}
  function state(p){
    let c=sites.get(p);
    if(!c){
      c={holes:[],edges:[],parts:[],walls:new Map(),count:p.boxes.length,hits:[]};
      sites.set(p,c);
    }
    return c;
  }
  function open(p,b,pt,blast){
    const c=state(p),n=axis(p,b),deck=n==='y',u=n==='x'?'z':'x',v=deck?'z':'y';
    const middle=b.bb.getCenter(V()),metal=p.kind==='hangar',base=p.boxes[0].y1;
    const r=blast?1.41:1.076,a=middle.clone(),h=V();
    const seat=(d,pad)=>T.MathUtils.clamp(pt[d],p.bounds.min[d]+r+pad,p.bounds.max[d]-r-pad);
    a[u]=seat(u,deck?1.046:.833);h[u]=r;
    if(deck){
      a.z=seat('z',1.046);h.z=r*.876;h.y=metal?2.445:.356;
    }else{
      const floor=p.boxes.find(b=>b.kind==='floor'&&b.y1>base+.5)?.y1;
      const low=floor&&pt.y>=floor-.08?floor:base;
      const high=metal?b.noAO?p.bounds.max.y-.1:base+3.74:floor&&low<floor?floor-.317:p.boxes.find(b=>b.kind==='roof').y0-.09;
      const y=max(low+.021,min(high-2.345,pt.y-(b.noAO?1.237:1.992)));
      h.y=min((high-y)*.5,blast?1.356:1.242);
      a.y=y+h.y;h[n]=.69;
    }
    if(!c.parts.length)gather(p,c);
    const box=new T.Box3(a.clone().sub(h),a.clone().add(h));
    if(!deck){
      // Stop just behind the inner skin. Stairs and desks can touch
      // the wall, but should still be there when it is gone.
      if(p.center[n]<a[n])box.min[n]=b.bb.min[n]-.035;
      else box.max[n]=b.bb.max[n]+.035;
    }
    const cap=box.clone();
    cap.min[v]=box.max[v]-min(.548,h[v]*.342);
    box.max[v]=cap.min[v];
    cap.min[u]+=.26;cap.max[u]-=.412;
    c.debris=a.distanceToSquared(G.E.camera.position)<52**2?[]:null;
    let hit=carve(p,c,box,n,u,v);
    if(carve(p,c,cap,n,u,v))hit=true;
    if(c.debris&&hit)chunks.tear(c.debris,a,h,n,u,v,b,pt,metal,blast);
    c.debris=null;
    if(!hit)return;
    for(const q of c.hits)if(box.distanceToPoint(q.at)<1.16||cap.distanceToPoint(q.at)<1.11)unmark(q);
    discard(c);
    const B=new GeoBuilder(G.E.M);
    edges(B,c,p);
    c.obj=B.build();
    skin(c);G.E.scene.add(c.obj);c.unmask=trimCover(p,c.obj);
    dirty(p);G.cacheCheck=true;
    h[n]=.193;
    dust.spray({center:a,size:h.multiplyScalar(2),mat:p.mat},pt,false);
    G.FX.dust(a,7,metal?[.33,.321,.303]:[.65,.536,.447],1.68);
    if(metal)G.A?.plate(a,1.28,false);else G.A?.breach(a);
  }
  return {
    tick:chunks.tick,wake:chunks.wake,hit:chunks.hit,invalidate:chunks.invalidate,
    // Keep the original peeled paint and bent reinforcing bars attached
    // to the concrete. Read the triangle runs before the batch is cleared.
    breakWreck(p,pt,blast){
      const faces=[],n=p.size.x>p.size.z?'z':'x',u=n==='x'?'z':'x';
      const distance=p.center.distanceTo(G.E.camera.position);
      const near=distance<(p.start?158:84);
      // The crater and its hairline fractures split on the same planes
      // as the stone beneath them, retaining their original winding.
      let focal=pt,gap=.29;
      for(const q of sites.get(p)?.hits||[])if(q.mark){
        if(near){
          const {geometry,material}=q.mark;
          const d=q.at.distanceToSquared(pt);
          if(d<gap){gap=d;focal=q.at}
          for(let j=0;j<geometry.attributes.position.count;j+=3)
            faces.push([material,[vertex(geometry,j),vertex(geometry,j+1),vertex(geometry,j+2)]]);
        }
        unmark(q);
      }
      if(!near)return;
      const deck=p.start&&p.origin,si=deck?Math.sin(p.angle):0,co=deck?Math.cos(p.angle):1;
      // Cut a sloped roof in its own flat plane. Do not resurrect vertices
      // already removed when the player punched a hole through the roof.
      const local=v=>{
        const x=v[0]-deck.x,y=v[1]-deck.y,X=v[3],Y=v[4];
        v[0]=co*x+si*y;v[1]=co*y-si*x;v[2]-=deck.z;
        v[3]=co*X+si*Y;v[4]=co*Y-si*X;
      };
      for(const {material,geometry,first,after,indices} of p.ranges){
        if(!geometry||material.transparent)continue;
        const cache=new Map(),idx=geometry.index.array;
        const get=j=>{
          const n=idx[j];
          let v=cache.get(n);
          if(!v){
            v=vertex(geometry,j);
            if(deck){
              if(!v[0]&&!v[1]&&!v[2])return null;
              local(v);
            }
            cache.set(n,v);
          }
          return v;
        };
        // Roofing, flashing and the steel rib can share a material but
        // have different thicknesses. Derive each from its own index run.
        const spans=deck?indices:[first,after];
        for(let j=0;j<spans.length;j+=2){
          const member=deck?{steel:material.metalness>.1}:null;
          for(let i=spans[j];i<spans[j+1];i+=3){
            const a=get(i),b=get(i+1),c=get(i+2);
            if(a&&b&&c)faces.push([material,[a,b,c],member]);
          }
        }
      }
      if(deck){
        const h=V().set(p.l*.5,.273,p.b*.5),q=pt.clone().sub(deck);
        q.set(co*q.x+si*q.y,co*q.y-si*q.x,q.z);
        q.x=max(-h.x,min(h.x,q.x));q.z=max(-h.z,min(h.z,q.z));
        return chunks.tear(faces,V(),h,'y','x','z',null,q,false,blast,true,p,distance);
      }
      return chunks.tear(faces,p.center,p.size.clone().multiplyScalar(.5),n,u,'y',p.boxes[0],focal,false,blast,true,null,distance);
    },
    shot(p,b,pt,amount){
      if(b.kind==='trim'){
        let d=.67,wall;
        for(const w of p.boxes)if(!w.broken&&axis(p,w)){
          const gap=w.bb.distanceToPoint(pt);
          if(gap<d){wall=w;d=gap}
        }
        if(!wall)return;
        b=wall;
      }
      const wreck=p.kind==='wreck',n=wreck?p.size.x>p.size.z?'z':'x':axis(p,b);
      if(wreck)b=p.boxes.at(-1);
      if(b.broken||!n)return;
      const c=state(p),metal=p.kind==='hangar';
      const sign=pt[n]*2>b.bb.max[n]+b.bb.min[n]?1:-1;
      let q=c.hits.find(h=>h.n===n&&h.sign===sign&&h.at.distanceToSquared(pt)<(wreck?.23:1.53));
      if(!q){
        if(c.hits.length>27)unmark(c.hits.shift());
        c.hits.push(q={at:pt.clone(),n,sign,total:0,step:-1,seed:1+Math.floor(R()*87241)});
      }
      q.total+=amount;
      const ratio=q.total/(wreck?p.hp:metal?142:186);
      if(ratio>=1){
        unmark(q);c.hits.splice(c.hits.indexOf(q),1);
        open(p,b,pt,false);
      }else if(Math.floor(ratio*5)>q.step&&G.E.camera.position.distanceToSquared(pt)<83**2){
        if(!wreck&&!c.parts.length)gather(p,c);
        q.step=Math.floor(ratio*5);
        if(!live.has(q)&&live.size>=43)unmark(live.values().next().value);
        etch(G,p,c,b,q,n==='x'?'z':'x',n==='y'?'z':'y',ratio);live.add(q);
        if(q.step===2||q.step===4){
          G.FX.dust(pt,2,metal?[.34,.348,.386]:[.72,.621,.54],1.18);
          G.A?.impact(pt,metal?'metal':'concrete');
        }
      }
    },
    blast(p,pt){
      let dist=3.678,target;
      for(const b of p.boxes){
        if(b.broken||!axis(p,b))continue;
        const d=b.bb.distanceToPoint(pt);
        if(d<dist){dist=d;target=b}
      }
      if(target)open(p,target,pt,true);
    },
    fall(p,t){
      const c=sites.get(p);
      if(c?.hits.length){c.hits.forEach(unmark);c.hits.length=0}
      if(!c?.obj)return;
      c.obj.position.y=-(max(0,t-.14)**2)*(p.size.y+1.3)*1.92;
      if(t>.88)discard(c);
    },
    reset(){
      for(const [p,c] of sites){
        discard(c);
        for(const b of p.boxes.splice(c.count))removeBox(b);
        for(const b of p.boxes)b.broken=false;
        for(const {orig,r,first,end} of c.parts)if(orig)touch(r.a,first,end,orig);
      }
      chunks.reset();live.forEach(erase);live.clear();sites.clear();
    }
  };
}
