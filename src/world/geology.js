import {assemble} from './assemblies.js';
// Rock shelves and alluvial fans. Keep the shoulder of each road walkable.
import * as THREE from 'three';
import {heightAt,roadDist,pavedAt} from './terrain.js';
import {freeAt,addBox,traceSurface} from './collision.js';
import {boulderGeometry,mesaGeometry} from './nature.js';
import {makeRng} from '../core/math.js';

// The mesh and the collision treads share one horizontal profile. Keep the
// weathering on each face, but leave room for a fallen shoulder at the base.
const bands=[.95,.78,.57],heights=[.14,.58,.94];
const levels=[.94,.9,.83,.745,.657,.6,.58,.564,.478,.36,.26,.167,.14,.119,.041,-1];
export function shelf(model,x,z,r,h,sides,rows,stepped=false){
  const p=model.attributes.position,y=heightAt(x,z),stride=sides+1;
  const wall=(rows+1)*stride;
  for(let j=0;j<p.count;j++){
    const cap=j>=wall&&j<wall+2*sides+1;
    const row=j<wall?Math.floor(j/stride):cap?0:rows;
    const dx=p.getX(j)-x,dz=p.getZ(j)-z,d=Math.hypot(dx,dz);
    const t=stepped?levels[row]:1-row/rows,lip=!row||stepped&&(row===6||row===12);
    const k=!stepped?1:row<6?bands[2]:row<12?bands[1]:bands[0];
    const w=r*k;
    let vx=Math.abs(dx)/(d||1),vz=Math.abs(dz)/(d||1);
    let edge=(w+.22)/Math.max(vx,vz);
    if(stepped){
      // 32 sectors place a vertex on each re-entrant 45 degree corner.
      // The next vertex sits on the second inside corner of each step.
      // Bridging it diagonally would cover a small, walkable pocket.
      const slope=Math.min(vx,vz)/Math.max(vx,vz);
      if(slope>.11&&slope<.31){
        const first=w*.2+.238,second=w*Math.sqrt(.84)+.238;
        const span=Math.hypot(first,second),a=first/span,b=second/span;
        if(vx<vz){vx=a;vz=b}else{vx=b;vz=a}
      }
      edge=0;
      for(let i=0;i<=2;i++){
        const extent=w*Math.sqrt(1-(.4*i)**2);
        edge=Math.max(edge,Math.min((w*(.4*i+.2)+.238)/vx,(extent+.238)/vz));
      }
    }
    const ridges=Math.tanh((d/r-.875)*3.1);
    const erosion=lip?.074:Math.min(.16*w,.96);
    const span=Math.min(edge,edge+erosion*(ridges-.82));
    const a=cap&&j<wall+sides||d<.0001?0:span;
    const offset=stepped&&[0,5,6,7,11,12,13].includes(row)?Math.min(.009*h,.054):lip?.052:Math.min(.04*h,.231);
    const alt=row===rows?Math.min(p.getY(j),y-3):y+h*t+offset*ridges;
    p.setXYZ(j,x+Math.sign(dx)*vx*a,alt,z+Math.sign(dz)*vz*a);
  }
  model.computeVertexNormals();
  return model;
}
// Round the transition from worn caps to side faces. A long skirt on
// downhill slopes keeps the bottom of a boulder buried after it is fitted.
export function bankStone(model,x,z,rx,rz,base,top){
  const p=model.attributes.position;
  let peak=.01;
  for(let j=0;j<p.count;j++)peak=Math.max(peak,p.getY(j)-base);
  for(let j=0;j<p.count;j++){
    let dx=p.getX(j)-x,dz=p.getZ(j)-z,t=(p.getY(j)-base)/peak;
    const f=((dx/(rx+.218))**6+(dz/(rz+.218))**6)**(1/6);
    const reach=1-.102*(1-Math.tanh((f-.849)*4.15));
    const a=f>.0001?Math.min(1.64,reach/f):1;
    dx=x+dx*a;dz=z+dz*a;
    const py=t>0?base+(top-base)*(1-(1-t)**3.65):Math.min(p.getY(j),heightAt(dx,dz)-.39);
    p.setXYZ(j,dx,py,dz);
  }
  model.computeVertexNormals();
  return model;
}

// Loose chips have no walking hull. Sink the uphill side into the
// slope so the downhill side cannot project through a prone camera.
export function screeSkin(model){
  const p=model.attributes.position;
  for(let j=0;j<p.count;j++){
    const f=heightAt(p.getX(j),p.getZ(j)),d=p.getY(j)-f;
    if(d>.161)p.setY(j,f+.161+.16*Math.tanh((d-.161)*6.25));
  }
  model.computeVertexNormals();
}
// Keep each ridge rooted beneath its downhill face, even at the edge
// of a crater. Store this before building the nav grid or blast bounds.
export function footing(x,z,w,d,y){
  for(const i of [-1,0,1])for(const j of [-1,0,1])
    y=Math.min(y,heightAt(x+i*w,z+j*d)-.75);
  return y;
}

const shelves=[
  [-60,-35,3.3,7.7],[-44,-60,4.3,8.8],[-37,-62,2.2,2.4],
  [-76,-16,3.4,3.3],[28,-68,6.4,12.8],[34,-73,3.8,8.8],[59,-48,4.5,5.4],
  [68,-34,3.3,5.4],[55,50,4.2,7.8],[49,53,3.65,4.2],
  [-50,58,3.85,4.9],[-64,42,4.25,9.8],[-74,29,3.5,2.76],
  [-92,17,4.92,8.2],[-37,117,3.64,7.1],[103,79,6.33,11],
  [45,-118,7.5,13.7],[58,-115,4.8,8.35],[-25,-131,5.8,14],
  [7,146,5.4,4.8],[-154,23,5.8,10.75],[-85,-134,7.8,9.45],
  [118,-52,6.1,5.85],[151,-7,8.3,11.7],[114,14,4.8,3.3],
  [9,72,3.2,3.68],[19,75,5.1,6.94],[-17,68,4.3,2.92],
];
export function geology(create,footprints){
  const rand=makeRng(671), clusters=[create(),create(),create(),create()];
  const zone=(x,z)=>clusters[(x>0?2:0)+(z>0?1:0)].B;
  const rubble=Array.from({length:6},(_,i)=>boulderGeometry(1,17*i+.33,1));
  const caps=Array.from({length:6},(_,i)=>boulderGeometry(1,17*i+.33,2));
  function fragment(x,z,r,k,flat=false){
    const h=heightAt(x,z),a=rand()*6.28;
    if(pavedAt(x,z)||roadDist(x,z)<4.18+r||!freeAt(x,z,.62*r))return;
    const half=r*rand.range(.71,1.19), ht=r*(flat?.49:rand.range(.9,1.33));
    // Keep a passage beside large shelves. Close fragments still add
    // texture but lie below ankle height and do not snag an incoming foot.
    const scree=ht>.87&&!freeAt(x,z,.68*Math.max(r,half)+1.14);
    assemble('rock',()=>{
      const model=zone(x,z).geo(rubble[k%6],x,h-.13*r,z,0xd2ac8e,'rock',{sx:r,sy:scree?.37:ht,sz:half,keepColor:true,ry:a,rz:rand.range(-.22,.22)});
      if(ht>.87&&!scree)bankStone(model,x,z,r*.67,half*.67,h-.13*r,h+ht*.438);
      else screeSkin(model);
      traceSurface(model);
      if(scree)return;
      if(ht>.87)addBox(x-r*.67,z-half*.67,x+r*.67,z+half*.67,footing(x,z,r*.67,half*.67,h-.66*r),h+ht*.438,{kind:'rock',noShot:true});
    });
  }
  for(const [x,z,r,h] of shelves) {
    if(roadDist(x,z)<r+5 || !freeAt(x,z,r+1.55) || pavedAt(x,z))continue;
    const y=heightAt(x,z),pit=rand.range(-.4,.4);
    const B=zone(x,z);
    assemble('rock',()=>{
      const solid=B.geo(mesaGeometry(r,h+.9,x*.137+z+pit,{radial:32,vseg:15,terraces:2+(rand()*3|0),topK:.94,broken:true,crown:h*.94+.85}),x,y-.85,z,0xfacdad,'rock',{keepColor:true});
      traceSurface(shelf(solid,x,z,r,h,32,15,true));
      // Separate the talus, main ledge and narrow cap so players can use the steps.
      for(let j=0;j<3;j++){
        const f=bands[j];
        const t=heights[j]*h;
        for(let i=-2;i<=2;i++){
          const w=r*f/5,u=2*i*w,extent=r*f*Math.sqrt(1-(.4*i)**2);
          addBox(x+u-w,z-extent,x+u+w,z+extent,footing(x+u,z,w,extent,y-.96),y+t,{kind:'rock',noShot:true,noAO:i!==0||j!==0});
        }
      }
    });
    const n=14+Math.floor(r*3);
    for(let i=0;i<n;i++){
      const a=rand()*6.28,rad=r*rand.range(.95,1.58),sz=r*rand.range(.065,.295);
      fragment(x+Math.sin(a)*rad,z+Math.cos(a)*rad,sz,i);
    }
    footprints.push({x,z,r:r*1.15});
  }
  // Small weathered caps on the scree at the foot of the distant ridges.
  for(let i=0;i<100;i++){
    const a=i*.393+rand.range(-.19,.19),r=rand.range(165,201);
    const x=Math.sin(a)*r,z=Math.cos(a)*r,w=rand.range(3.4,12.8);
    const ok=r>182 || (freeAt(x,z,w*.9) && roadDist(x,z)>6);
    if(!ok)continue;
    const y=heightAt(x,z);
    assemble('rock',()=>{
      const stone=zone(x,z).geo(r<178?caps[i%6]:rubble[i%6],x,y-1.25,z,0xf5d4bc,'rock',{sx:w,sy:w*rand.range(.56,1.12),sz:w*.8,ry:a,keepColor:true});
      if(r<178)bankStone(stone,x,z,w*.72,w*.66,y-1.25,y+w*.36);
      else {
        // Distant scenery has no walking hull. Keep its nearest facet
        // beyond the boundary instead of letting it spill into play.
        const p=stone.attributes.position,nx=x/r,nz=z/r;
        let shift=0;
        for(let j=0;j<p.count;j++)shift=Math.max(shift,176.45-p.getX(j)*nx-p.getZ(j)*nz);
        if(shift)stone.translate(shift*nx,0,shift*nz);
      }
      if (r-w<176)traceSurface(stone);
      if(r<178)addBox(x-w*.72,z-w*.66,x+w*.72,z+w*.66,footing(x,z,w*.72,w*.66,y-.67*w),y+w*.36,{kind:'rock',noShot:true});
    });
    for(let k=0;k<6;k++)fragment(x+rand.range(-1,1)*w,z+rand.range(-1,1)*w,rand.range(.6,2.8),i+k);
  }
  // Riprap, sparse in the planted streets, dense along weathered banks.
  for(let i=0;i<420;i++){
    const x=rand.range(-157,157),z=rand.range(-157,157),r=Math.hypot(x,z);
    if(r<48||r>171||roadDist(x,z)<4.4||pavedAt(x,z))continue;
    const slope=Math.abs(heightAt(x-1,z)-heightAt(x+1,z))+Math.abs(heightAt(x,z-1)-heightAt(x,z+1));
    if(slope<.24 && rand()<.91)continue;
    const high=rand.range(.19,1.17);
    for(let k=0;k<6;k++)fragment(x+rand.range(-2,2),z+rand.range(-1.5,1.5),high/(1+k*.41),i+k,true);
  }
}

export function groves(spots){
  const rand=makeRng(7123);
  const roots=[];
  for(const [x,z,rad,count] of [
    [-93,-88,28,39],[-119,-50,24,37],[-67,-61,26,25],[-42,-79,21,18],
    [-149,39,20,19],[-86,21,17,12],[-70,57,19,13],[46,70,19,11],
    [119,3,19,14],[125,-34,22,23],[139,75,14,11],[-30,104,22,15],
    [55,-101,20,12],[78,-62,21,22],[27,-105,21,11],[64,18,14,13]
  ]){
    for(let j=0;j<count;j++){
      const a=rand()*Math.PI*2, t=rand()**.67*rad;
      const xx=x+t*Math.cos(a),zz=z+t*Math.sin(a),h=heightAt(xx,zz);
      if(Math.hypot(xx,zz)>168||roadDist(xx,zz)<5.17||pavedAt(xx,zz)||!freeAt(xx,zz,1.72))continue;
      if(roots.some(p=>(xx-p.x)**2+(zz-p.z)**2<15))continue;
      const root={x:xx,y:h,z:zz,r:rand()*6,s:rand.range(.73,1.57),v:rand()*3|0,h:rand()};
      roots.push(root);
      for(let k=0;k<13;k++){
        const u=xx+rand.range(-2.7,2.7),v=zz+rand.range(-2.7,2.7);
        if(roadDist(u,v)<4.42||pavedAt(u,v)||!freeAt(u,v,.23))continue;
        (k%6?spots.grass:spots.shrubs).push({x:u,z:v,y:heightAt(u,v),r:rand()*6,s:rand.range(.48,1.16),h:rand.range(.51,.98)});
      }
    }
  }
  spots.trees.push(...roots);
  for(const plant of spots.trees){
    const {x,y,z,s}=plant;
    assemble('tree',()=>{
      const r=.213*s;
      plant.frame=addBox(x-r,z-r,x+r,z+r,y-.33,y+3.2*s,{kind:'trunk',noAO:true}).frame;
    });
  }
}
