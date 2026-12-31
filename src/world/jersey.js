import {clip} from './rend.js';
// Jersey barriers share a continuous mould. Pre-cut aggregate stays in the
// world batch at rest. Each bay can be breached without removing its neighbours.
import * as T from 'three';
import {assemble,frame,range} from './assemblies.js';
import {traceSurface,floorAt,query} from './collision.js';

const vec=(...a)=>new T.Vector3(...a), Q=()=>new T.Quaternion();
const up=vec(0,1,0),gauge=y=>y<.08?.3:y<.3?.12+(.3-y)*.81818:y<.79?.12-(y-.3)*.062:.09-(y-.79)*.7;
const mesh=v=>{
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));
  g.setIndex([...Array(v.length/3).keys()]);return g;
};

// Cut through the full depth and make matching aggregate faces. The paint
// is clipped by the same plane; only the structural triangles form the cap.
function bisect(v,colors,center,n,rnd){
  const halves=[{v:[],colors:[],cut:-1},{v:[],colors:[],cut:1}];
  const dist=p=>(p[0]-center.x)*n.x+(p[1]-center.y)*n.y+(p[2]-center.z)*n.z;
  const tile=(dst,p,q,r)=>{
    for(const a of [p,q,r]){
      dst.v.push(a[0],a[1],a[2]);dst.colors.push(a[3],a[4],a[5]);
    }
  };
  const core=center.clone().addScaledVector(n,(rnd()-.5)*.072).toArray(),clr=new T.Color();
  for(let j=0;j<v.length;j+=9){
    const poly=[];
    for(let k=j;k<j+9;k+=3)poly.push([v[k],v[k+1],v[k+2],colors[k],colors[k+1],colors[k+2]]);
    const side=poly.map(dist);
    if(Math.max(...side)<=0){tile(halves[0],...poly);continue}
    if(Math.min(...side)>=0){tile(halves[1],...poly);continue}
    const coat=poly.every(p=>Math.abs(p[2])-gauge(p[1])>.00061);
    for(const h of halves){
      const shape=clip(poly,p=>dist(p)*h.cut);
      for(let l=2;l<shape.length;l++)tile(h,shape[0],shape[l-1],shape[l]);
      if(coat)continue;
      for(let l=0;l<shape.length;l++){
        const a=shape[l],b=shape[(l+1)%shape.length];
        if(Math.abs(dist(a))+Math.abs(dist(b))<1e-5){
          const c=clr.setHex(0xab9781).multiplyScalar(.31+rnd()*.89).toArray();
          tile(h,[...core,...c],[...b.slice(0,3),...c],[...a.slice(0,3),...c]);
        }
      }
    }
  }
  return halves;
}

export function jersey(B,L,solid){
  const base=B.top.clone(),rot=Q().setFromRotationMatrix(base),o=base.elements;
  let seed=1+Math.floor(Math.abs(103*o[12]+541*o[14]))%890287;
  const rnd=()=>((seed=seed*48271%2147483647)/2147483647);
  const half=L*.5,edges=[-half,-.638,.638,half];
  const grid=[];
  const taper=[.67+rnd()*.94,.33+rnd()*.785];
  for(let i=0;i<=9;i++){
    const bay=i/3|0;
    const x=edges[bay]+(i%3)*(edges[bay+1]-edges[bay]||0)/3;
    const e=i===3?-taper[0]:i===6?taper[1]:0;
    const slope=(rnd()-.5)*.283;
    const line=[];
    for(const y of [-.018,.08,.119+rnd()*.152,.30,.319+rnd()*.191,.527,.719,.79,.82]){
      let d=x+(rnd()-.5)*.187+(y-.42)*slope;
      if(e)d=x+e*((y-.226)*.325+(rnd()-.5)*.142);
      if(i===0||i===9)d=x;
      else d=Math.max(grid[i-1][line.length][0]+.113,Math.min(half-(9-i)*.113,d));
      line.push([d,y]);
    }
    grid.push(line);
  }
  const point=([x,y],sign)=>vec(x,y,gauge(y)*sign);
  const bays=[];
  for(let bay=0;bay<3;bay++)assemble('concrete',()=>{
    const cells=[],union=[];
    frame.wall={rot,cells,bay,bays,base,inverse:base.clone().invert(),left:grid[bay*3],right:grid[bay*3+3],lines:[]};
    bays.push(frame);
    solid((edges[bay]+edges[bay+1])*.5,edges[bay+1]-edges[bay]-.01);
    const heights=[0,2,4,8];
    for(let i=bay*3;i<(bay+1)*3;i++)for(let row=0;row<3;row++){
      const a=grid[i],b=grid[i+1],lo=heights[row],hi=heights[row+1];
      const v=[],colors=[],samples=[],c=new T.Color();
      function tri(x,y,z,col,bright=1){
        c.setHex(col).multiplyScalar(bright);
        for(const u of [x,y,z]){
          v.push(u.x,u.y,u.z);
          const shade=.49+.51*Math.min(1,Math.max(0,u.y)*3.9);
          colors.push(c.r*shade,c.g*shade,c.b*shade);
        }
      }
      function face(p,q,r,s,sign,col,bright=1){
        if(sign<0)[q,s]=[s,q];
        tri(p,q,r,col,bright);tri(p,r,s,col,bright);
      }
      function split(p,q,r,s,sign,flat){
        if(flat){face(p,q,r,s,sign,0xc1b9ad);return}
        if(sign<0)[q,s]=[s,q];
        const k=p.clone().lerp(r,.467);
        k.x+=.043*(rnd()-.5);k.z+=.074*(rnd()-.5);k.y+=.041*(rnd()-.5);
        for(const [u,w] of [[p,q],[q,r],[r,s],[s,p]])
          tri(u,w,k,0xa1907c,.43+.75*rnd());
      }
      for(let j=lo;j<hi;j++){
        for(const sign of [-1,1]){
          const p=point(a[j],sign),q=point(b[j],sign),r=point(b[j+1],sign),s=point(a[j+1],sign);
          samples.push(p,q,r,s);
          face(p,q,r,s,sign,j===0?0x7d7367:0xc1b9ad,1-.088*rnd());
          if(j===5){
            // Crop paint to each fracture. The stripe continues across the break.
            const u=t=>t.x-.71*t.y;
            const cut=(arr,edge,keep)=>{
              const out=[];
              for(let l=0;l<arr.length;l++){
                const x=arr[l],y=arr[(l+1)%arr.length];
                const inside=keep*(u(x)-edge)>=0;
                if(inside)out.push(x);
                if(inside!==(keep*(u(y)-edge)>=0))out.push(x.clone().lerp(y,(edge-u(x))/(u(y)-u(x))));
              }
              return out;
            };
            for(const t of [p,q,r,s])t.z+=sign*.0013;
            for(let l=Math.floor(u(s)/.147);l<=Math.floor(u(q)/.147);l++){
              const stripe=cut(cut(sign>0?[p,q,r,s]:[s,r,q,p],l*.147,1),(l+1)*.147,-1);
              for(let id=2;id<stripe.length;id++)
                tri(stripe[0],stripe[id-1],stripe[id],l%2?0xe3ac32:0x252729,.79+.19*rnd());
            }
          }
        }
        for(const side of [-1,1]){
          const e=side<0?a:b;
          split(point(e[j],-1),point(e[j+1],-1),point(e[j+1],1),point(e[j],1),side,e===grid[0]||e===grid[9]);
        }
      }
      for(const sign of [-1,1]){
        const n=sign===1?hi:lo;
        split(point(a[n],-1),point(a[n],1),point(b[n],1),point(b[n],-1),sign,n===0||n===8);
      }
      const center=new T.Box3().setFromPoints(samples).getCenter(vec());
      // Keep the static ray mesh independent of these hidden interior faces.
      const proj=vec();
      for(let k=0;k<v.length;k+=3){
        proj.fromArray(v,k).applyMatrix4(base);union.push(proj.x,proj.y,proj.z);
      }
      const breakAcross=row===0?vec(.86,.47,(rnd()<.5?1:-1)*.757):
        vec((i+row)%2?1:-1,.85+rnd()*.44,(rnd()-.5)*1.27);
      const halves=row===2&&i%3===(bay%2?0:2)||row===1&&i%3===1?
        bisect(v,colors,center,breakAcross.normalize(),rnd):[{v,colors,cut:0}];
      for(const part of halves){
        const shape=mesh(part.v),pts=[];
        for(let k=0;k<part.v.length;k+=3){
          proj.fromArray(part.v,k);
          if(!pts.some(w=>w.distanceToSquared(proj)<.000002))pts.push(proj.clone());
        }
        const bb=new T.Box3().setFromPoints(pts),ctr=bb.getCenter(vec());
        shape.setAttribute('color',new T.Float32BufferAttribute(part.colors,3));
        B.add(shape,'concrete',0xffffff,0,0,0,{keepColor:true});
        cells.push({shape:shape.translate(-ctr.x,-ctr.y,-ctr.z),feet:pts.map(p=>p.sub(ctr)),
          cut:part.cut,origin:ctr.applyMatrix4(base),dims:bb.getSize(vec()),row,col:i%3});
      }
    }
    traceSurface(mesh(union),'barrier');
  });
}

// Only the broken bay gets moving triangle colliders. The neighbouring
// two keep their original collision, including the irregular fracture edge.
export function spall(f,at){
  const {rot,cells}=f.wall;
  const side=vec(1,0,0).applyQuaternion(rot),normal=vec(0,0,1).applyQuaternion(rot);
  const force=f.push||f.center.clone().sub(at),sign=force.dot(normal)<0?-1:1;
  const strength=f.push?1:2.153,arr=[],rand=Math.random;
  const spreaders=f.wall.bays.flatMap(b=>b.wall.resting||[]);
  f.wall.resting=arr;
  let n=0;
  for(const src of f.ranges){
    let start=src.from;
    for(const end of src.cuts){
      const cell=cells[n++],{origin,dims,col,row,shape,cut}=cell;
      const dir=(cut>0&&row!==1?-1:1)*(col===1&&row===1||row===2&&col===2||!row&&col===0?-1:1)*sign;
      const outward=normal.clone().multiplyScalar(dir);
      const impulse=strength*(.63+rand()*.36)/(1+origin.distanceTo(at)*.34);
      const offset=[.042+rand()*.135,.55+rand()*.411,1.069+rand()*.758][row]*impulse;
      const dest=origin.clone().addScaledVector(outward,offset).addScaledVector(side,((col-1)*(.059+row*.159)+cut*(.139+.065*row)+(rand()-.5)*(.077+.121*row))*impulse);
      const angle=dir*(row===0?.051+rand()*.294:row===1?.52+rand()*1.347:1.141+rand()*.85);
      const flat=Q().setFromAxisAngle(side,angle).premultiply(Q().setFromAxisAngle(normal,cut*(rand()-.4)*.917)).premultiply(Q().setFromAxisAngle(up,(rand()-.5)*(.488+1.147*row)));
      const s={...cell,ranges:[],basis:rot,hull:shape.clone(),outward,j:5,
        masonry:true,compact:true,dest,flat,end:Q(),right:side,
        time:.142+.092*row+.102*impulse,age:-rand()*.064,spin:angle*.139,
        baseY:f.boxes[0].y0};
      balance(s);stopStone(s);spread(s,spreaders);spreaders.push(s);
      range(s,src.a,start,end);s.ranges[0].normal=src.normal;
      start=end;arr.push(s);
    }
  }
  return arr;
}
// Settle each chunk onto a broad face instead of balancing a corner on
// the ground. Descend the support height starting in the direction of flight.
function balance(s){
  const axis=vec(),local=Q(),test=Q(),tryQ=Q(),best=s.flat;
  const height=q=>{
    local.copy(q).multiply(s.basis).invert();
    axis.copy(up).applyQuaternion(local);
    let low=10;
    for(const foot of s.feet)low=Math.min(low,axis.dot(foot));
    return -low;
  };
  let value=height(best);
  for(let step=.376;step>.015;step*=.5){
    const prev=best.clone();
    for(let j=0;j<8;j++){
      const t=j*Math.PI*.25;
      tryQ.setFromAxisAngle(axis.set(Math.cos(t),0,Math.sin(t)),step);
      test.multiplyQuaternions(tryQ,prev);
      const h=height(test);
      if(h+.00004<value){value=h;best.copy(test)}
    }
  }
  // A minimum may still sit on one corner. Resolve the supporting facet
  // closest to that pose using the lowest vertices of the actual hull.
  height(best);
  const start=axis.clone(),a=vec(),b=vec(),n=vec(),goal=start.clone();
  let score=1e4;
  const near=s.feet.slice().sort((p,q)=>start.dot(p)-start.dot(q)).slice(0,9);
  for(let i=0;i<near.length;i++)for(let j=0;j<i;j++)for(let l=0;l<j;l++){
    n.crossVectors(a.subVectors(near[i],near[j]),b.subVectors(near[i],near[l]));
    const area=n.length();
    if(area<.001)continue;
    n.multiplyScalar(1/area);
    if(n.dot(start)<0)n.negate();
    const tilt=1-n.dot(start);
    if(tilt>.37)continue;
    const h=-n.dot(near[i]);
    let bottom=true;
    for(const v of s.feet)if(n.dot(v)+h<-.0025){bottom=false;break}
    const k=h+tilt*.137-Math.min(area,.084)*.213;
    if(bottom&&k<score){goal.copy(n);score=k}
  }
  local.copy(best).multiply(s.basis);
  test.setFromUnitVectors(goal.applyQuaternion(local),up);best.premultiply(test);
  local.copy(best).multiply(s.basis);
  const r=new T.Box3().setFromPoints(s.feet.map(v=>v.clone().applyQuaternion(local)));
  const w=r.getSize(axis);
  s.radius=.449*Math.sqrt(w.x*w.z);
}
// Separate resting footprints along the path of travel. Keep them within
// reach of the original bay, especially in a lane with remaining cover.
function spread(s,others){
  const p=s.dest,delta=vec();
  for(let j=0;j<4;j++){
    let moved=false;
    for(const u of others){
      if(u.proxy?.broken)continue;
      delta.copy(p).sub(u.dest).setY(0);
      const dist=Math.max(.002,delta.length()),space=s.radius+u.radius;
      if(dist>=space-.003)continue;
      delta.multiplyScalar(1/dist);
      if(delta.dot(s.outward)<.113)delta.addScaledVector(s.outward,.48).normalize();
      p.addScaledVector(delta,(space-dist)*1.024);moved=true;
    }
    if(!moved)break;
    stopStone(s);
  }
}
// Keep the resting pile clear of the surviving curb and next crate.
// Resolve the smallest horizontal overlap of the rotated hull, on the
// side it came from. The debris never blocks a pawn or a nav corridor.
function stopStone(s){
  const {dest:p,origin:o}=s;
  const q=Q().multiplyQuaternions(s.flat,s.basis);
  const r=new T.Box3().setFromPoints(s.feet.map(v=>v.clone().applyQuaternion(q)));
  for(let i=0;i<3;i++){
    let moved=false;
    for(const w of query(p.x+r.min.x,p.z+r.min.z,p.x+r.max.x,p.z+r.max.z)){
      if(w.ghost||w.y1<=s.baseY+.069||w.y0>=s.baseY+.58)continue;
      const a=w.minX-p.x-r.max.x,b=w.maxX-p.x-r.min.x,c=w.minZ-p.z-r.max.z,d=w.maxZ-p.z-r.min.z;
      if(a>.009||b<-.009||c>.009||d<-.009)continue;
      const x=(w.frame?.wall?p:o).x<(w.minX+w.maxX)*.5?a:b;
      const z=(w.frame?.wall?p:o).z<(w.minZ+w.maxZ)*.5?c:d;
      if(Math.abs(x)<Math.abs(z))p.x+=x+Math.sign(x||1)*.012;
      else p.z+=z+Math.sign(z||1)*.012;
      moved=true;
    }
    if(!moved)break;
  }
}

const sample=vec(),q=Q(),zero=Q(),last=Q(),anchor=vec();
export function restStone(s){
  s.end.copy(s.flat);
  q.multiplyQuaternions(s.end,s.basis);
  let h=-1e4;
  for(const p of s.feet){
    sample.copy(p).applyQuaternion(q);
    h=Math.max(h,floorAt(sample.x+s.dest.x,sample.z+s.dest.z,s.baseY-.13,.00035)-sample.y);
  }
  return h-.004;
}
export function dropStone(G,s,lay){
  const {age,time,dest,origin}=s,t=Math.min(1,age/time),after=age-time;
  const k=Math.min(1,Math.max(0,after/.173));
  const bounce=k*(1-k)*(.045+s.row*.06);
  anchor.lerpVectors(origin,dest,1-(1-t)**1.33);
  anchor.y=origin.y+(dest.y-origin.y)*t+(s.row?10.25*time*time:.12)*t*(1-t)+bounce;
  (s.last??=Q()).copy(zero).slerp(s.end,t*(2-t)).premultiply(last.setFromAxisAngle(s.right,s.spin*bounce*13));
  lay(s,anchor,s.last);
  if(after>=0&&!s.hit){
    s.hit=true;
    if(dest.distanceToSquared(G.E.camera.position)<2025){
      G.FX.dust(dest,s.row&&!s.cut?2:1,[.507,.424,.336],.946);
      if(s.col===1&&s.row&&s.cut<=0)G.A?.gravel(dest,s.row===2);
    }
  }
  return k===1;
}

// Draw fracture veins and exposed steel in a single bounded batch. Only the
// side that is still standing owns the steel projecting out of a broken joint.
export function weathering(G){
  const size=8820,slots=39;
  const geo=new T.BufferGeometry(),chunks=Array(slots);
  function bind(name){
    const b=new T.BufferAttribute(new Float32Array(size*slots),3);
    geo.setAttribute(name,b);return b;
  }
  const vert=bind('position'),color=bind('color'),c=new T.Color();
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  mesh.frustumCulled=false;mesh.visible=false;G.E.scene.add(mesh);
  let next=0;
  function paint(f,hit=null){
    const {base,bay,bays,lines,left,right}=f.wall;
    const bars=[];
    for(const k of [-1,1])if(bays[bay+k]?.broken)bars.push(k);
    if(!f.broken&&hit&&!lines.length&&!bars.length)return;
    let idx=chunks.indexOf(f);
    if(f.broken||!bars.length&&!lines.length){
      if(idx!==-1){
        vert.array.fill(0,idx*size,(idx+1)*size);vert.addUpdateRange(idx*size,size);
        vert.needsUpdate=true;chunks[idx]=null;
      }
      return;
    }
    if(idx===-1){
      idx=chunks.findIndex(x=>!x);
      if(idx<0)idx=next++%slots;
      chunks[idx]=f;
    }
    let cursor=idx*size;
    const tmp=vec(),limit=cursor+size;
    function tri(a,b,d,rgb,light=1){
      if(cursor+9>limit)return;
      c.setHex(rgb).multiplyScalar(light);
      for(const p of [a,b,d]){
        tmp.copy(p).applyMatrix4(base).toArray(vert.array,cursor);
        c.toArray(color.array,cursor);cursor+=3;
      }
    }
    for(const side of bars){
      const seam=side<0?left:right;
      for(const i of [2,4,6]){
        const [x,y]=seam[i],len=.139+.098*Math.abs(Math.sin(x*40));
        const start=vec(x-.071*side,y,.012),bend=vec(x+.063*side,y-.012,.022);
        const end=vec(x+len*side,y+(i===4?-.085:.027),i===2?-.067:.056);
        const blade=(a,b,r,shade)=>{
          const offset=(p,j)=>vec(p.x,p.y+r*Math.cos(j*1.257),p.z+r*Math.sin(j*1.257));
          for(let j=0;j<5;j++){
            const near=offset(a,j),m=offset(a,j+1),n=offset(b,j+1),far=offset(b,j);
            const gain=j===0||j===4?1.68:j===2?.28:.71;
            tri(near,m,n,shade,gain);tri(near,n,far,shade,gain);
            tri(far,n,b,0x9d876c,.63);
          }
        };
        blade(start,bend,.015,0x5b3c2c);blade(bend,end,.012,0x4f362c);
        for(const t of [.04,.49,.855])blade(bend.clone().lerp(end,t),bend.clone().lerp(end,t+.064),.016,0x81533b);
      }
    }
    for(const {x,y,sign,power,seed} of lines){
      let k=seed;
      const rand=()=>((k=k*48271%2147483647)/2147483647);
      const pt=(x,y)=>vec(x,y,(gauge(y)+.004)*sign);
      const r=.024+power*.059;
      for(let i=0;i<11;i++){
        const a=i*.571+rand()*.31,u=Math.cos(a),v=Math.sin(a);
        const l=r*(.71+rand()*.48),d=r*(1.05+rand()*.56);
        const edge=pt(x+u*l,y+v*l),step=pt(x+Math.cos(a+.72)*l,y+Math.sin(a+.72)*l);
        tri(pt(x,y),edge,step,0x191617,.58+rand()*.74);
        tri(edge,step,pt(x+u*d,y+v*d),v<0?0x978269:0x403935,.53+rand()*.39);
        let ox=edge.x,oy=edge.y;
        const length=power*(.16+.49*rand());
        for(let j=0;j<7;j++){
          const angle=a+(rand()-.5)*1.34;
          const ex=ox+Math.cos(angle)*length/7,ey=oy+Math.sin(angle)*length/7;
          const w=(.001+.008*power)*(1-j/8);
          if(ey>.786||ey<.033||ex<left[4][0]+.093||ex>right[4][0]-.093)break;
          const start=pt(ox,oy),tip=pt(ex,ey),off=pt(ox-v*w,oy+u*w);
          tri(start,off,tip,0x1a1211);tri(off,pt(ex-v*w*.89,ey+u*w*.89),tip,0x181518);
          tri(start,pt(ox+v*w*.83,oy-u*w*.83),tip,0x887163);
          ox=ex;oy=ey;
        }
      }
    }
    vert.array.fill(0,cursor,limit);
    for(const b of [vert,color]){b.addUpdateRange(idx*size,size);b.needsUpdate=true}
    mesh.visible=true;
    geo.setDrawRange(0,(chunks.findLastIndex(Boolean)+1)*size/3);
  }
  return {
    hit(f,pt,damage){
      const w=f.wall,p=pt.clone().applyMatrix4(w.inverse),sign=p.z<0?-1:1;
      if(p.y<.11||p.y>.74||Math.abs(p.z)<.069)return;
      const line=w.lines.find(l=>l.sign===sign);
      if(line)line.power=(f.lost+damage)/f.hp;
      else w.lines.push({x:p.x,y:p.y,sign,power:(f.lost+damage)/f.hp,seed:1+Math.floor(Math.random()*75127)});
      paint(f,true);
    },
    split(f){
      f.wall.lines.length=0;
      for(const b of f.wall.bays)paint(b);
    },
    reset(){
      for(const f of chunks)if(f)f.wall.lines.length=0;
      mesh.visible=false;vert.array.fill(0);vert.needsUpdate=true;chunks.fill(null);next=0;
    }
  };
}
