import {bind} from './assemblies.js';
// Static collision world: axis-aligned boxes in a uniform grid + terrain heightfield.
// Used for unit movement, floors, line-of-sight and hitscan.
import * as THREE from 'three';
import { heightAt, groundHit, pavedAt, roadDist } from './terrain.js';

export const STEP = 0.45; // max step-up height
const CELL = 8, ORIGIN = -320, N = 80;
export const boxes = [];
const grid = Array.from({ length: N * N }, () => []);
let stamp = 1;

// Shared triangular heightfield for movement, ballistics and rendering.
export const ground=heightAt;

export function addBox(minX, minZ, maxX, maxZ, y0, y1, o = {}) {
  const b = { minX, minZ, maxX, maxZ, y0, y1, id: boxes.length, ...o };
  b.bb = new THREE.Box3(new THREE.Vector3(minX, y0, minZ), new THREE.Vector3(maxX, y1, maxZ));
  bind(b);
  boxes.push(b);
  indexBox(b,true);
  return b;
}
function indexBox(b,add){
  const {minX,maxX,minZ,maxZ}=b;
  const i0=Math.max(0,Math.floor((minX-ORIGIN)/CELL)),i1=Math.min(N-1,Math.floor((maxX-ORIGIN)/CELL));
  const j0=Math.max(0,Math.floor((minZ-ORIGIN)/CELL)),j1=Math.min(N-1,Math.floor((maxZ-ORIGIN)/CELL));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cell=grid[j*N+i];
    if(add)cell.push(b);
    else {const k=cell.indexOf(b);if(k>=0)cell.splice(k,1)}
  }
}
// Keep the authored ribs, corner posts and the curled edge of a ripped
// cargo door in its hit surface. Ranges in the static batch already move
// in world space. A torn piece has its own mesh with local coordinates.
export function sheetSkin(b,s){
  const chunks=[];
  const add=(attr,index,start,end)=>{
    for(let begin=start;begin<end;begin+=120){
      chunks.push({attr,index,begin,end:Math.min(begin+120,end),bb:new THREE.Box3()});
    }
  };
  if(s.halved||s.cachePart){
    b.pose=s.mesh.matrix;
    b.inverse=new THREE.Matrix4();
    for(const o of s.mesh.children)if(!o.material.transparent&&!o.material.alphaTest&&!o.material.isMeshBasicMaterial){
      const a=o.geometry.attributes.position,index=o.geometry.index?.array;
      add(a,index,0,index?.length??a.count);
    }
  }else for(const r of s.ranges){
    if(r.geometry&&!r.material.transparent&&!r.material.alphaTest&&!r.material.isMeshBasicMaterial)
      add(r.a,r.geometry.index?.array,r.lo??r.from/3,r.hi??r.end/3);
  }
  if(chunks.length){b.chunks=chunks;b.skin=new THREE.Box3()}
  else b.pose=b.inverse=null;
}

function fitSkin(b){
  b.skin.makeEmpty();
  for(const r of b.chunks){
    r.bb.makeEmpty();
    for(let j=r.begin;j<r.end;j++){
      r.bb.expandByPoint(ta.fromBufferAttribute(r.attr,r.index?r.index[j]:j));
    }
    b.skin.union(r.bb);
  }
}
// Rigid instances all share one local triangle set. Only their poses and
// broad phase cells can change. Keep the walkable box independent.
export function instanceCover(meshes,kind='loot'){
  const hull={};
  sheetSkin(hull,{ranges:meshes.map(({geometry,material})=>({
    geometry,material,a:geometry.attributes.position,lo:0,hi:geometry.index.count
  }))});
  fitSkin(hull);
  return frame=>{
    const b=addBox(0,0,0,0,0,0,{...hull,frame,ghost:true,shot:true,noAO:true,kind,
      settled:true,pose:new THREE.Matrix4(),inverse:new THREE.Matrix4(),contact:new THREE.Vector3()});
    frame.boxes.push(b);
    return b;
  };
}
export function syncCover(b,im,index){
  im.getMatrixAt(index,b.pose);
  poseSheet(b);
  b.wear?.forEach(s=>s.follow());
}

// Update a detached, moving sheet without erasing or re-registering a
// world frame. Broad phase grid, triangle clusters and blast extents agree.
export function poseSheet(b,base,matrix){
  const {bb,attr}=b;
  indexBox(b,false);
  if(b.skin){
    // Only refit local clusters while the cut edge is still curling.
    if(!b.pose||!b.settled)fitSkin(b);
    bb.copy(b.skin);
    if(b.pose){
      bb.applyMatrix4(b.pose);
      b.inverse.copy(b.pose).invert();
    }
  }else{
    attr.array.set(base);attr.applyMatrix4(matrix);
    bb.setFromBufferAttribute(attr);
    b.chunks[0].bb.copy(bb);
  }
  const {min,max}=bb;
  b.minX=min.x;b.minZ=min.z;b.maxX=max.x;b.maxZ=max.z;b.y0=min.y;b.y1=max.y;
  const f=b.frame;
  indexBox(b,true);
  // Trees keep a small footprint for movement, blast distance and support.
  if(f.cache||f.tree)return;
  if(f.supply){
    f.bounds.makeEmpty();
    for(const shape of f.boxes)f.bounds.union(shape.bb);
  }else f.bounds.copy(bb);
  bb.getCenter(f.center);bb.getSize(f.size);
}
// Only temporary scenery uses removal. Leave the static colliders in place.
export function removeBox(b) {
  const index=boxes.indexOf(b);
  if(index<0)return;
  indexBox(b,false);
  boxes.splice(index,1);
  for(let i=index;i<boxes.length;i++)boxes[i].id=i;
}
// centered convenience
export function addBoxC(x, z, w, d, y0, h, o) { return addBox(x - w / 2, z - d / 2, x + w / 2, z + d / 2, y0, y0 + h, o); }

export function query(minX, minZ, maxX, maxZ, out = []) {
  out.length = 0; stamp++;
  const i0 = Math.max(0, Math.floor((minX - ORIGIN) / CELL)), i1 = Math.min(N - 1, Math.floor((maxX - ORIGIN) / CELL));
  const j0 = Math.max(0, Math.floor((minZ - ORIGIN) / CELL)), j1 = Math.min(N - 1, Math.floor((maxZ - ORIGIN) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const b of grid[j * N + i]) if (!b.broken&&b._s !== stamp) { b._s = stamp; out.push(b); }
  return out;
}
const _q = [];
// floor height under a circle at (x,z), only surfaces at or below y+STEP
export function floorAt(x, z, y, r = 0.38) {
  let f = ground(x, z);
  query(x - r, z - r, x + r, z + r, _q);
  for (const b of _q) {
    if (!b.ghost && b.y1 <= y + STEP && b.y1 > f && x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && !b.noFloor) f = b.y1;
  }
  return f;
}
// Match the sound to the actual supporting collider, including low floors.
const boot=new THREE.Vector3(),downward=new THREE.Vector3(0,-1,0);
// Only bodies following the ground use loose masonry. A broken block
// supplies a tread but never a new wall, AI obstacle or support for itself.
let tread=null;
export function treadAt(x,z,y,r=.38){
  const floor=floorAt(x,z,y,r);
  let top=floor;tread=null;
  // Feet and hands follow the actual upper skin, not the five low
  // steps of the movement hull. The hull never bounces the camera.
  if(r<.125)for(const b of _q){
    const p=b.frame;
    if(!p?.ride?.hit||!p.start||b.ghost||b.y1!==floor||
       x<b.minX-r||x>b.maxX+r||z<b.minZ-r||z>b.maxZ+r)continue;
    const h=p.origin.y+(x-p.origin.x)*Math.tan(p.angle)+.212/Math.cos(p.angle);
    if(Math.abs(h-floor)<.215)top=Math.max(top,h);
  }
  if(y>floor+1.36||!falling.size)return top;
  const limit=Math.min(y+STEP,floor+.434);
  for(const b of falling){
    const s=b.slab;
    if(!s?.park)continue;
    const p=s.obj.position,dx=p.x-x,dz=p.z-z;
    if(p.y<floor-.097||p.y>floor+.743)continue;
    // From the edge of a broken board the centre of a boot can hang
    // over air while the ball of the foot still bears the actor's weight.
    const d2=dx*dx+dz*dz,sole=Math.min(.209,r*.74);
    if(d2>b.radius2*2+sole*sole*2)continue;
    const radius=Math.sqrt(b.radius2);
    if(d2>(radius+sole)**2)continue;
    const origin=p.y+radius+.006;
    if(origin<top)continue;
    boot.set(x,origin,z);
    let at=traceTriangles(boot,downward,b,origin-top);
    if(at<0||b.contact.y<.31){
      if(!d2)continue;
      const w=Math.min(1,sole/Math.sqrt(d2));
      boot.x+=dx*w;boot.z+=dz*w;
      at=traceTriangles(boot,downward,b,origin-top);
      if(at<0||b.contact.y<.31)continue;
    }
    const h=Math.min(limit,origin-at);
    if(h>top){top=h;tread=s;if(top===limit)return top}
  }
  return top;
}
// World-space palm seat shared by the arm solver and contact foley.
export function palmSeat(v,p,j,reach=0,impact=0){
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw),sign=j?-1:1;
  const side=sign*(.376+.069*reach+.041*(1-p.drag));
  const front=.684-.113*j*(1-p.drag)+.07*impact-.094*reach;
  v.set(p.x+side*c-front*s,p.y,p.z-side*s-front*c);
  if(!freeAt(v.x,v.z,.085,p.y)) {
    v.x=p.x+(v.x-p.x)*.512;v.z=p.z+(v.z-p.z)*.512;
  }
  v.y=treadAt(v.x,v.z,p.y,.065);
  return v;
}
export function footSurface(u,debris=false) {
  if(falling.size&&Math.abs(treadAt(u.x,u.z,u.y)-u.y)<.095&&tread)return tread.metal?'tin':'grit';
  query(u.x-.31,u.z-.31,u.x+.31,u.z+.31,_q);
  if(debris)for(const b of _q){
    if(!b.rested||b.y0>u.y+.26||b.y1<u.y-.03||u.x+.18<b.minX||u.x-.18>b.maxX||
        u.z+.18<b.minZ||u.z-.18>b.maxZ)continue;
    boot.set(Math.max(b.minX+.016,Math.min(b.maxX-.016,u.x)),u.y+.37,
      Math.max(b.minZ+.016,Math.min(b.maxZ-.016,u.z)));
    if(traceTriangles(boot,downward,b,.419)>0)return b.kind==='barrier'?'grit':'tin';
  }
  for(const b of _q) {
    if (b.ghost || b.noFloor || Math.abs(b.y1-u.y)>.1 ||
        u.x+.31<b.minX || u.x-.31>b.maxX || u.z+.31<b.minZ || u.z-.31>b.maxZ) continue;
    const p=b.frame;
    if(p?.ride?.hit&&p.start){
      // Painted steel flashing runs along the outside edges only.
      const x=u.x-p.origin.x,z=u.z-p.origin.z,a=Math.cos(p.angle);
      const rim=(x,z)=>p.offset*p.i>0&&Math.abs(p.l*.5-(x+.2*Math.sin(p.angle))*p.i/a)<.329||
        Math.abs(p.b*.5-z*p.j)<.381;
      if(rim(x,z))return 'metal';
      const c=u.char;
      if(c&&debris)for(const j of [16,19]){
        const m=c.bones[j].matrixWorld.elements;
        if(rim(x+m[12]-c.root.position.x,z+m[14]-c.root.position.z))return 'metal';
      }
    }
    return ['floor','rock','base','stair','barrier'].includes(b.kind) ? 'concrete':'metal';
  }
  if(Math.hypot(u.x,u.z)<141 && roadDist(u.x,u.z)<3.68)return 'asphalt';
  return pavedAt(u.x,u.z)?'concrete':'sand';
}

// A separate box probe keeps the current bullet impact (hitInfo) intact.
const acousticDir = new THREE.Vector3();
export function acousticWall(o, p) {
  const d = acousticDir.set(p.x-o.x,(p.y??o.y)-o.y,p.z-o.z);
  const len=d.length();
  if (len<1) return false;
  d.divideScalar(len);invertRay(_inv,d);
  query(Math.min(o.x,p.x),Math.min(o.z,p.z),Math.max(o.x,p.x),Math.max(o.z,p.z),_q);
  for (const b of _q) {
    if (b.broken||(p.pickup&&b.frame?.pickup===p.pickup)||(b.ghost&&!b.shot)||b.noShot||b.y1<Math.min(o.y,p.y)) continue;
    if (rayBox(o,d,b,len-.18)>=0) return true;
  }
  for(const b of falling)if((!p.debris||p.debris!==b.slab?.batch)&&traceTriangles(o,d,b,len-.18)>0)return true;
  return false;
}
// is a point free of solid boxes (for spawn spots)
export function freeAt(x, z, margin = 0.6, y = null) {
  query(x - margin, z - margin, x + margin, z + margin, _q);
  for (const b of _q) {
    if (b.ghost) continue;
    const gy = y ?? ground(x, z);
    if (b.y1 > gy + STEP && b.y0 < gy + 1.8 && x + margin > b.minX && x - margin < b.maxX && z + margin > b.minZ && z - margin < b.maxZ) return false;
  }
  return true;
}
export function topAt(x, z) {
  let f = ground(x, z);
  query(x - 0.4, z - 0.4, x + 0.4, z + 0.4, _q);
  for (const b of _q) if (!b.ghost && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && b.y1 > f) f = b.y1;
  return f;
}

// Move a unit {x,y,z,vx,vy,vz,ground,height} with radius r; gravity applied by caller.
// Slide the capsule around the rounded lip of an open doorway. This only
// applies within a small lateral tolerance and cannot push through cover.
const clearance=[];
function passJamb(u,b,axis,r,H,dt){
  if(b.jambX==null)return false;
  const crossX=b.maxX-b.minX<b.maxZ-b.minZ;
  if(crossX!==(axis===0))return false;
  const value=crossX?u.z:u.x,edge=crossX?b.jambZ:b.jambX;
  const d=value-edge, overlap=r-Math.abs(d);
  if(overlap<0||overlap>.192)return false;
  const dir=Math.sign(d);
  if(dir*(crossX?u.vz:u.vx)<-1.3)return false;
  const adjust=dir*Math.min(overlap+.002,Math.hypot(u.vx,u.vz)*dt*.86+.002);
  const x=crossX?u.x:u.x+adjust,z=crossX?u.z+adjust:u.z;
  for(const q of query(x-r,z-r,x+r,z+r,clearance)){
    if(q===b||q.ghost||q.y1<=u.y+STEP||q.y0>=u.y+H)continue;
    if(x+r>q.minX&&x-r<q.maxX&&z+r>q.minZ&&z-r<q.maxZ)return false;
  }
  u.x=x;u.z=z;
  return Math.abs(adjust)>=overlap;
}
// A square movement envelope catches the front corners of otherwise open
// lanes. At an exposed corner use the actual cylinder and keep the tangent.
function roundCorner(u,b,r,H){
  if(b.jambX!=null||b.kind==='stair')return false;
  const dx=u.x<b.minX?u.x-b.minX:u.x>b.maxX?u.x-b.maxX:0;
  const dz=u.z<b.minZ?u.z-b.minZ:u.z>b.maxZ?u.z-b.maxZ:0;
  if(!dx||!dz)return false;
  const dd=dx*dx+dz*dz;
  if(dd>=r*r)return true;
  const d=Math.sqrt(dd),nx=dx/d,nz=dz/d;
  const x=u.x+nx*(r+.0006-d),z=u.z+nz*(r+.0006-d);
  for(const other of query(x-r,z-r,x+r,z+r,clearance)){
    if(other===b||other.ghost||other.y1<=u.y+STEP||other.y0>=u.y+H)continue;
    const rx=Math.max(other.minX-x,0,x-other.maxX),rz=Math.max(other.minZ-z,0,z-other.maxZ);
    if(rx*rx+rz*rz<r*r-1e-6)return false;
  }
  u.x=x;u.z=z;
  const into=u.vx*nx+u.vz*nz;
  if(into<0){
    u.vx-=nx*into;u.vz-=nz*into;
    if(Math.abs(nx)>.978)u.blockedX=true;
    if(Math.abs(nz)>.978)u.blockedZ=true;
  }
  return true;
}
export function moveUnit(u, dt, r = 0.4, boundR = 176) {
  const sp = Math.hypot(u.vx, u.vz);
  const n = Math.min(10,Math.ceil(Math.max(1,sp*dt/.178)));
  const sdt = dt / n, H = u.height || 1.8;
  for (let s = 0; s < n; s++) {
    for (const ax of [0, 1]) {
      if (ax === 0) u.x += u.vx * sdt; else u.z += u.vz * sdt;
      query(u.x - r - 0.1, u.z - r - 0.1, u.x + r + 0.1, u.z + r + 0.1, _q);
      for (const b of _q) {
        if (b.ghost || b.y1 <= u.y + STEP || b.y0 >= u.y + H) continue;
        if (u.x + r > b.minX && u.x - r < b.maxX && u.z + r > b.minZ && u.z - r < b.maxZ) {
          if(passJamb(u,b,ax,r,H,sdt)||roundCorner(u,b,r,H))continue;
          if (ax === 0) { u.x = u.vx > 0 ? b.minX - r - 0.001 : u.vx < 0 ? b.maxX + r + 0.001 : (u.x < (b.minX + b.maxX) / 2 ? b.minX - r : b.maxX + r); u.blockedX = true; }
          else { u.z = u.vz > 0 ? b.minZ - r - 0.001 : u.vz < 0 ? b.maxZ + r + 0.001 : (u.z < (b.minZ + b.maxZ) / 2 ? b.minZ - r : b.maxZ + r); u.blockedZ = true; }
        }
      }
    }
    // Carry the current supporting tread into the next horizontal substep.
    // A single frame can cross two risers while sprinting on a slow device.
    if(s+1<n&&u.ground&&u.vy<=0){
      const f=treadAt(u.x,u.z,u.y,r*.95);
      if(Math.abs(f-u.y)<=STEP)u.y=f;
    }
  }
  const d = Math.hypot(u.x, u.z);
  if (d > boundR) { u.x *= boundR / d; u.z *= boundR / d; }
  // vertical
  const prevY = u.y;
  u.y += u.vy * dt;
  if (u.vy > 0) {
    // head bump
    query(u.x - r, u.z - r, u.x + r, u.z + r, _q);
    for (const b of _q) {
      if (b.ghost) continue;
      if (b.y0 >= prevY + H - 0.05 && b.y0 < u.y + H && u.x + r > b.minX && u.x - r < b.maxX && u.z + r > b.minZ && u.z - r < b.maxZ) { u.y = b.y0 - H; u.vy = 0; }
    }
  }
  const f = treadAt(u.x, u.z, Math.max(prevY, u.y), r * 0.95);
  const wasGround = u.ground;
  if (u.y <= f + (wasGround && u.vy <= 0 ? STEP : 0)) {
    u.landVy = wasGround ? 0 : u.vy;
    u.y = f; u.vy = 0; u.ground = true;
  } else u.ground = false;
  return u;
}

// ---- ray casting ----
const _inv = new THREE.Vector3();
const probe=new THREE.Ray(), ta=new THREE.Vector3(),tb=new THREE.Vector3(),tc=new THREE.Vector3(),thit=new THREE.Vector3();
const crossNormal=new THREE.Vector3();
// Detached structural panels participate in sight, shots and acoustic
// occlusion. They have no standing surface or route-blocking footprint.
export const falling=new Set();
// Merged scenery retains a small spatial index of only the irregular faces used as cover.
// Movers keep their simpler stepped supports. Shots and sight lines use the visible silhouette.
export function traceSurface(geo,kind='rock',rigid=false){
  const attr=geo.attributes.position, index=geo.index.array, chunks=[];
  geo.computeBoundingBox();
  const {min,max}=geo.boundingBox;
  const chunk=rigid?index.length:120;
  for(let begin=0;begin<index.length;begin+=chunk){
    const bb=new THREE.Box3(),end=Math.min(begin+chunk,index.length);
    for(let i=begin;i<end;i++)bb.expandByPoint(ta.fromBufferAttribute(attr,index[i]));
    chunks.push({begin,end,bb});
  }
  return addBox(min.x,min.z,max.x,max.z,min.y,max.y,{
    ghost:true,shot:true,noAO:true,kind,chunks,attr,index,contact:new THREE.Vector3()
  });
}
// Intersect protruding armour, canopy lips and broken wall faces with
// shots and sight lines. Movement still uses the navigable shell. Each
// local hierarchy is flat. A miss skips a whole subtree without allocating.
export function trimCover(frame,patch){
  const parts=[],wreck=frame.kind==='wreck';
  function part(attr,index,begin,end){
    const bb=new THREE.Box3();
    for(let i=begin;i<end;i++)bb.expandByPoint(ta.fromBufferAttribute(attr,index?index[i]:i));
    const {x,y,z}=bb.getSize(ta);
    // Include even the narrow posts of a cargo door. Bounds allow for
    // rocking and dents while the triangles themselves track the skin.
    if(!(x||y||z))return;
    if(frame.shell)bb.expandByScalar(.42);
    else if(!patch&&!wreck&&Math.max(x*y,x*z,y*z)<.124)return;
    parts.push({attr,index,begin,end,bb});
  }
  if(patch){
    patch.traverse(o=>{
      if(!o.geometry||o.material.transparent)return;
      const a=o.geometry.attributes.position,idx=o.geometry.index?.array,n=idx?idx.length:a.count;
      for(let i=0;i<n;i+=72)part(a,idx,i,Math.min(i+72,n));
    });
  }else for(const r of frame.ranges){
    if(!r.index)continue;
    let i=r.first;
    for(const cut of r.cuts){
      const start=i;
      while(i<r.after&&r.index[i]<cut/3)i++;
      if(i>start)part(r.a,r.index,start,i);
    }
  }
  if(!parts.length)return;
  const chunks=[];
  function split(q){
    if(q.length===1){chunks.push(q[0]);return}
    const bb=new THREE.Box3(),node={bb};
    chunks.push(node);
    for(const t of q)bb.union(t.bb);
    const {x,y,z}=bb.getSize(ta),k=x>y&&x>z?'x':y>z?'y':'z';
    q.sort((a,b)=>a.bb.min[k]+a.bb.max[k]-b.bb.min[k]-b.bb.max[k]);
    split(q.splice(q.length>>1));split(q);node.skip=chunks.length;
  }
  split(parts);
  const bb=chunks[0].bb,{min:l,max:h}=bb;
  const b={minX:l.x,minZ:l.z,maxX:h.x,maxZ:h.z,y0:l.y,y1:h.y,bb,frame,patch,
    ghost:true,shot:true,noAO:true,kind:frame.shell?frame.kind:'trim',chunks,contact:new THREE.Vector3()};
  if(frame.shell||wreck)for(const hull of frame.boxes)hull.noShot=true;
  // A ruin is born and destroyed during the round. Register its ray mesh
  // with the same lifetime as the supports, including a full match reset.
  if(wreck){
    b.kind='barrier';b.id=boxes.length;
    boxes.push(b);frame.boxes.push(b);
  }
  indexBox(b,true);
  if(patch)return ()=>indexBox(b,false);
}

// Cache reciprocals per ray. The hierarchy probes thousands of boxes
// during a firefight. A parallel ray exactly on the face is still inside.
function invertRay(v,d){
  v.x=Math.abs(d.x)<1e-9?0:1/d.x;
  v.z=Math.abs(d.z)<1e-9?0:1/d.z;
  v.y=Math.abs(d.y)<1e-9?0:1/d.y;
  return v;
}
function entry(o,v,bb,limit){
  let t=0;
  const l=bb.min,h=bb.max;
  if(v.x){
    const a=(l.x-o.x)*v.x,b=(h.x-o.x)*v.x;
    t=Math.max(t,Math.min(a,b));limit=Math.min(limit,Math.max(a,b));
    if(t>limit)return -1;
  }else if(o.x<l.x||o.x>h.x)return -1;
  if(v.z){
    const a=(l.z-o.z)*v.z,b=(h.z-o.z)*v.z;
    t=Math.max(t,Math.min(a,b));limit=Math.min(limit,Math.max(a,b));
    if(t>limit)return -1;
  }else if(o.z<l.z||o.z>h.z)return -1;
  if(v.y){
    const a=(l.y-o.y)*v.y,b=(h.y-o.y)*v.y;
    t=Math.max(t,Math.min(a,b));limit=Math.min(limit,Math.max(a,b));
    if(t>limit)return -1;
  }else if(o.y<l.y||o.y>h.y)return -1;
  return t;
}

const localO=new THREE.Vector3(),localD=new THREE.Vector3(),localV=new THREE.Vector3(),orient=new THREE.Quaternion();
function traceTriangles(o,d,b,limit){
  let inv=_inv;
  if(b.pose){
    if(entry(o,inv,b.bb,limit)<0)return -1;
    // TransformDirection normalizes. A uniformly scaled tree needs its
    // length limit and the winning hit in matching local / world units.
    if(b.scale)limit/=b.scale;
    o=localO.copy(o).applyMatrix4(b.inverse);
    d=localD.copy(d).transformDirection(b.inverse);
    inv=invertRay(localV,d);
  }else if(b.slab){
    const {position,quaternion}=b.slab.obj;
    localO.subVectors(o,position);
    const t=Math.min(limit,Math.max(0,-localO.dot(d)));
    if(localD.copy(localO).addScaledVector(d,t).lengthSq()>b.radius2)return -1;
    orient.copy(quaternion).invert();
    o=localO.applyQuaternion(orient);
    d=localD.copy(d).applyQuaternion(orient);
    inv=invertRay(localV,d);
  }else if(b.motion&&entry(o,inv,b.bb,limit)<0)return -1;
  probe.set(o,d);
  let closest=limit;
  for(let k=0;k<b.chunks.length;){
    const chunk=b.chunks[k++];
    if(entry(o,inv,chunk.bb,closest)<0){
      if(chunk.skip)k=chunk.skip;
      continue;
    }
    if(chunk.skip)continue;
    const {attr,index}=chunk.attr?chunk:b;
    for(let i=chunk.begin;i<chunk.end;i+=3){
      ta.fromBufferAttribute(attr,index?index[i]:i);
      tb.fromBufferAttribute(attr,index?index[i+1]:i+1);
      tc.fromBufferAttribute(attr,index?index[i+2]:i+2);
      if(!probe.intersectTriangle(ta,tb,tc,false,thit))continue;
      const dist=thit.sub(o).dot(d);
      if(dist<0||dist>=closest)continue;
      closest=dist;
      if(b.kind==='trunk')b.face=i;
      THREE.Triangle.getNormal(ta,tb,tc,crossNormal);
      if(crossNormal.dot(d)>0)crossNormal.negate();
      b.contact.copy(crossNormal);
    }
  }
  if(b.pose&&closest<limit)b.contact.transformDirection(b.pose);
  if(b.slab&&closest<limit)b.contact.applyQuaternion(b.slab.obj.quaternion);
  return closest<limit?closest*(b.scale||1):-1;
}

function rayBox(o, d, b, tmax) {
  // A breached skin is a separate mesh descending along Y. Its XZ cells
  // stay fixed, so transform the ray once, keeping every triangle in sync.
  if(b.patch){
    localO.copy(o);localO.y-=b.patch.position.y;o=localO;
  }else if(b.frame?.folding||b.frame?.shell&&b.frame.free)return -1;
  const t=entry(o,_inv,b.bb,tmax);
  return t<0||!b.chunks?t:traceTriangles(o,d,b,tmax);
}
// returns distance to first hit (boxes + terrain) up to max; sets lastHit info
export const hitInfo = { box: null, terrain: false, normal: new THREE.Vector3() };
export function raycast(o, d, max = 300, { terrain = true, skipGhost = true, omit = null } = {}) {
  let best = max; hitInfo.box = null; hitInfo.terrain = false;
  invertRay(_inv,d);
  // DDA over grid cells
  stamp++;
  let x = o.x, z = o.z;
  let i = Math.floor((x - ORIGIN) / CELL), j = Math.floor((z - ORIGIN) / CELL);
  const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
  const dtx = Math.abs(d.x) > 1e-9 ? CELL / Math.abs(d.x) : Infinity, dtz = Math.abs(d.z) > 1e-9 ? CELL / Math.abs(d.z) : Infinity;
  let tx = Math.abs(d.x) > 1e-9 ? ((sx > 0 ? (i + 1) * CELL + ORIGIN - x : x - (i * CELL + ORIGIN)) / Math.abs(d.x)) : Infinity;
  let tz = Math.abs(d.z) > 1e-9 ? ((sz > 0 ? (j + 1) * CELL + ORIGIN - z : z - (j * CELL + ORIGIN)) / Math.abs(d.z)) : Infinity;
  let t = 0;
  for (let k = 0; k < 200 && t < best; k++) {
    if (i >= 0 && j >= 0 && i < N && j < N) {
      for (const b of grid[j * N + i]) {
        if (b.broken||b._s === stamp || b.noShot || (omit&&b.frame?.pickup===omit) || (skipGhost && b.ghost && !b.shot)) continue;
        b._s = stamp;
        const h = rayBox(o, d, b, best);
        if (h >= 0 && h < best) { best = h; hitInfo.box = b; }
      }
    }
    if (tx < tz) { t = tx; tx += dtx; i += sx; } else { t = tz; tz += dtz; j += sz; }
  }
  for(const b of falling){
    const h=traceTriangles(o,d,b,best);
    if(h>=0&&h<best){best=h;hitInfo.box=b}
  }
  if(terrain){
    const h=groundHit(o,d,best);
    if(h<best){best=h;hitInfo.box=null;hitInfo.terrain=true}
  }
  if(hitInfo.box?.contact)hitInfo.normal.copy(hitInfo.box.contact);
  else if (hitInfo.box) {
    const p = _inv.copy(d).multiplyScalar(best).add(o), b = hitInfo.box, e = 0.02;
    hitInfo.normal.set(Math.abs(p.x - b.minX) < e ? -1 : Math.abs(p.x - b.maxX) < e ? 1 : 0, Math.abs(p.y - b.y0) < e ? -1 : Math.abs(p.y - b.y1) < e ? 1 : 0, Math.abs(p.z - b.minZ) < e ? -1 : Math.abs(p.z - b.maxZ) < e ? 1 : 0);
    if (hitInfo.normal.lengthSq() === 0) hitInfo.normal.set(0, 1, 0); else hitInfo.normal.normalize();
  } else if(hitInfo.terrain){
    const x=o.x+d.x*best,z=o.z+d.z*best;
    hitInfo.normal.set(ground(x-.19,z)-ground(x+.19,z),.38,ground(x,z-.19)-ground(x,z+.19)).normalize();
  }
  return best;
}
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
export function lineOfSight(ax, ay, az, bx, by, bz, omit=null) {
  _o.set(ax, ay, az); _d.set(bx - ax, by - ay, bz - az);
  const len = _d.length(); if (len < 0.01) return true;
  _d.divideScalar(len);
  return raycast(_o, _d, len, omit?{omit}:undefined) >= len - 0.05;
}
