import {contactShade} from './contactShade.js';
import {spall,dropStone,restStone,weathering} from './jersey.js';
import {separate,dent,toss,roll,drumRest,seatLid} from './drum.js';
import {bulletScars} from './perforation.js';
import {scrap} from './scrap.js';
// Pallets and shipping cases keep the authored skin, ribs, hardware and
// stencils. Move those vertex ranges as complete plates when the welds fail.
import * as T from 'three';
import {tear,peel} from './rend.js';
import {assemble,patch,range} from './assemblies.js';
import {query,floorAt,poseSheet,traceSurface,sheetSkin,falling} from './collision.js';

const PI=Math.PI,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),Q=()=>new T.Quaternion();
const Y=V(0,1),X=V(1),Z=V(0,0,1),one=V(1,1,1);
const mat=()=>new T.Matrix4();
const turn=(axis,a)=>Q().setFromAxisAngle(axis,a);
const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>x*x*(3-2*x);
const world=mat(),point=V(),rot=Q(),axis=V(),slope=V(),scratch=V(),pose=mat();


function pickPlate(chunk,owner,offset,end){
  const {a}=chunk;
  // Choose the face nearest the centre of the fitting. A second criterion
  // keeps a full-height angle iron on the wall that carries it.
  let x=0,y=0,z=0;
  for(let j=offset;j<end;j+=3){x+=a.array[j];y+=a.array[j+1];z+=a.array[j+2]}
  const v=point.set(x,y,z).multiplyScalar(3/(end-offset)).applyMatrix4(owner.inverse);
  const h=owner.h,dx=2*v.x/owner.w,dz=2*v.z/owner.d;
  const dy=2*v.y/h-1;
  if(Math.abs(dy)>.81&&Math.abs(dy)>.932*Math.max(Math.abs(dx),Math.abs(dz)))return dy>0?4:5;
  return Math.abs(dx)>Math.abs(dz)?dx>0?1:3:dz>0?0:2;
}
function movePart(piece,m){
  if(piece.mesh){
    piece.mesh.matrix.multiplyMatrices(m,piece.basis);
    piece.mesh.matrixWorldNeedsUpdate=true;
    return;
  }
  const a=m.elements;
  patch(piece,r=>{
    const {from,end,normal:n}=r,xyz=r.a.array,base=r.crumpled||r.base;
    if(piece.dark&&r.material?.isMeshBasicMaterial){xyz.fill(0,from,end);return}
    if(n&&!r.normals)r.normals=n.array.slice(from,end);
    for(let i=0;i<base.length;i+=3){
      const j=i+from,x=base[i],y=base[i+1],z=base[i+2];
      xyz[j]=a[0]*x+a[4]*y+a[8]*z+a[12];
      xyz[j+1]=a[1]*x+a[5]*y+a[9]*z+a[13];
      xyz[j+2]=a[2]*x+a[6]*y+a[10]*z+a[14];
      if(n){
        const nx=r.normals[i],ny=r.normals[i+1],nz=r.normals[i+2];
        n.array[j]=a[0]*nx+a[4]*ny+a[8]*nz;
        n.array[j+1]=a[1]*nx+a[5]*ny+a[9]*nz;
        n.array[j+2]=a[2]*nx+a[6]*ny+a[10]*nz;
      }
    }
    if(n){n.addUpdateRange(from,end-from);n.needsUpdate=true}
  });
}
function lay(p,at,q){
  pose.compose(at,q,one);
  world.makeTranslation(-p.origin.x,-p.origin.y,-p.origin.z);
  movePart(p,pose.multiply(world));
  if(p.ink)p.ink(p,at,q);
  if(p.load&&!p.proxy.broken){
    // The case and both of its hit surfaces share the falling lid's pose.
    p.proxy.speed=p.age<p.time?Math.max(0,p.age*20.5-.239):0;
    for(const {b,offset,rest} of p.load){
      if(b.deck!==p.proxy)continue;
      const v=b.mesh.position.copy(offset).applyQuaternion(q).add(at);
      b.mesh.quaternion.copy(q).multiply(rest);
      const r=b.mesh.rotation;
      b.x=v.x;b.y=v.y;b.z=v.z;b.ry=r.y;b.rx=r.x;b.rz=r.z;
      b.adjust=true;
    }
  }
  if(p.proxy&&(!p.proxy.broken||p.tear)){
    pose.compose(at,baseQ.copy(q).multiply(p.orient||p.basis),one);
    poseSheet(p.proxy,p.original,pose);
    if(p.proxy.pose&&!p.curl)p.proxy.settled=true;
  }
}
function stamp(f){
  const {base}=f.shell;
  const info={...f.shell,inverse:base.clone().invert(),h:f.size.y};
  const yaw=Q().setFromRotationMatrix(base);
  const parts=[];
  const {h,w,d}=info;
  for(let j=0;j<6;j++){
    const top=j>=4,ang=top?0:j*PI*.5;
    const outward=V(Math.sin(ang),0,Math.cos(ang));
    const start=top?V(0,j===4?h-.067:.065,0):
      outward.clone().multiplyScalar((j%2?w:d)*.5-.01).setY(h*.5);
    const basis=yaw.clone().multiply(turn(Y,ang));
    const l=j%2?d:w;
    parts.push({j,ranges:[],origin:start.applyMatrix4(base),basis,
      outward:outward.applyQuaternion(yaw),dims:top?V(w,.142,d):V(l,h,.159)});
  }
  for(const src of f.ranges){
    let offset=src.from,k=0;
    for(const end of src.cuts){
      const p=parts[pickPlate(src,info,offset,end)];
      range(p,src.a,offset,end);
      const r=p.ranges.at(-1);
      r.normal=src.normal;r.geometry=src.geometry;r.material=src.material;
      r.lo??=src.indices[k];r.hi=src.indices[k+1];k+=2;
      offset=end;
    }
  }
  return parts;
}
function unpack(G,c){
  const {cap,liners,H,W,D}=G.lootGroup;
  const root=mat().makeRotationY(c.ry).setPosition(c.x,c.y,c.z),list=[];
  const yaw=turn(Y,c.ry);
  for(let i=0;i<7;i++){
    const lid=i>4,base=i===4,angle=i*PI*.5;
    const src=lid?cap:liners[i];
    const mesh=src.clone(),basis=root.clone();
    mesh.matrixAutoUpdate=false;G.E.scene.add(mesh);
    const extent=i%2?D:W;
    const dims=lid?V(W*.493,.129,D):base?V(W+.06,.143,D+.06):V(extent,H,.107);
    const local=V(Math.sin(angle),0,Math.cos(angle));
    let center;
    if(lid){
      const sign=i===5?-1:1;
      local.set(sign,0,0);
      basis.copy((i===5?c.capL:c.capR).pose);
      center=V(W*.25,.05,0).applyMatrix4(basis);
    }else{
      center=(base?V(0,.065,0):local.clone().multiplyScalar((i%2?W:D)*.5-.019).setY(H/2)).applyMatrix4(root);
    }
    const orient=Q().setFromRotationMatrix(basis);
    if(!base&&!lid)orient.multiply(turn(Y,angle));
    const part=lid?(i===5?c.capL:c.capR):c.bodyHit;
    list.push({j:lid?4:base?5:i,mesh,basis,dims,orient,cachePart:true,paint:part.wear?.get(i),
      origin:center,outward:local.applyQuaternion(yaw),compact:true,pickup:c});
  }
  return list;
}

const rng=(a,b)=>a+Math.random()*(b-a);
const yaw=Q(),pitch=Q(),quat=Q(),unit=Q();
function swing(s,e,r){
  yaw.setFromAxisAngle(Y,s.spin*e);
  pitch.setFromAxisAngle(s.right,s.flip*e+r);
  return rot.copy(yaw).multiply(pitch);
}
// Fit a supporting plane to the actual footprint. Unlike taking the
// highest corner, this lets a long rib lie down across an incline.
const contacts=new Float32Array(3*15),rail=V(),railZ=V(),baseQ=Q(),angle=Q();
function settle(s){
  if(s.masonry)return restStone(s);
  if(s.roller||s.drumbody)return drumRest(s);
  const q=quat.copy(s.flat).multiply(s.orient||s.basis);
  const {x,z}=s.dest,{x:w,y:h,z:d}=s.dims;
  const side=s.j<4;
  const depth=side?h:d;
  const center=floorAt(x,z,s.origin.y-.076,.025);
  rail.copy(X).applyQuaternion(q).setY(0).normalize();
  railZ.set(-rail.z,0,rail.x);
  const ceiling=Math.min(s.origin.y-.056,center+.143);
  let count=0;
  for(const a of [-.484,-.235,0,.235,.484])for(const b of [-.472,0,.472]){
    const dx=rail.x*w*a+railZ.x*depth*b,dz=rail.z*w*a+railZ.z*depth*b;
    const level=floorAt(x+dx,z+dz,ceiling,.018);
    contacts[count++]=dx;
    contacts[count++]=dz;
    contacts[count++]=level;
  }
  // Lower the centre while keeping all sampled contacts above the ground.
  function required(gx,gz){
    let high=-1e5;
    for(let i=0;i<count;i+=3)
      high=Math.max(high,contacts[i+2]-contacts[i]*gx-contacts[i+1]*gz);
    return high+.018*(gx*gx+gz*gz);
  }
  let gx=0,gz=0,high=required(0,0);
  for(let step=.26;step>.007;step*=.5){
    const bx=gx,bz=gz;
    for(let i=-1;i<2;i++)for(let j=-1;j<2;j++){
      const ex=bx+step*i,ez=bz+step*j;
      const val=required(ex,ez);
      if(val<high){gx=ex;gz=ez;high=val}
    }
  }
  const tilt=s.lean;
  s.bank.setFromUnitVectors(Y,slope.set(-gx+railZ.x*tilt,1,-gz+railZ.z*tilt).normalize());
  s.end.multiplyQuaternions(s.bank,s.flat);
  if(s.orbital)return propSeat(s);
  return high+(side?d:h)*.462+Math.abs(tilt)*depth*.428;
}


// Search nearby landing poses, preferring clear floor away from the pilot
// and the centre of the recovery tray. Tall pieces use a line of contacts.
function clearPod(s,face){
  const c=s.pickup,cap=s.j===4,door=s.type==='door',leg=s.type==='leg';
  if(s.j===5)return;
  const n=s.outward,aim=Math.atan2(n.x,n.z);
  const side=face.z*n.x-face.x*n.z;
  const angle=Math.acos(Math.max(-1,Math.min(1,face.dot(n))));
  const bend=Math.max(0,(door?.758:leg?.582:.723)-angle)*(side>0?1:-1);
  const target=cap?3.122:door?3.037:leg?2.439:1.795;
  const placed=c.landedParts??=[];
  const angle0=s.spin;
  const radius=cap?1.047:leg?.289:door?.604:.461;
  const len=cap?0:Math.max(0,s.dims.y*.5-radius*.7);
  const boxes=query(c.x-6,c.z-6,c.x+6,c.z+6).filter(w=>!w.ghost&&w.y1>c.y+.125&&w.y0<c.y+1.26);
  function risk(x,z,r){
    let loss=0;
    for(const w of boxes){
      const dx=Math.max(w.minX-x,0,x-w.maxX),dz=Math.max(w.minZ-z,0,z-w.maxZ);
      const d=dx*dx+dz*dz;
      if(d<r*r)loss+=120+(r-Math.sqrt(d))*180;
    }
    return loss;
  }
  let score=1e9;
  const seed=Math.random()*6.28,phase=Math.random()*6.28;
  for(let i=0;i<52;i++){
    const step=i*.214;
    const a=aim+bend+(i===0?0:Math.sin(i*2.4+seed)*Math.min(1.56,.183+step*.17));
    const r=Math.max(1.55,target+(i===0?0:Math.sin(i*1.493+phase)*Math.min(1.27,.407+step*.154)));
    const dx=Math.sin(a)*r,dz=Math.cos(a)*r,x=c.x+dx,z=c.z+dz;
    const spin=cap?angle0:a-aim+angle0+(i===0?0:Math.sin(i*.926+seed)*Math.min(1.27,.36+step));
    const ax=Math.sin(aim+spin),az=Math.cos(aim+spin);
    let loss=Math.abs(a-aim)*.44+Math.abs(r-target)*.31+Math.abs(spin-angle0)*.116;
    for(let j=-1;j<=1;j++){
      const u=x+ax*j*len,v=z+az*j*len;
      const a=u-c.x,b=v-c.z;
      loss+=risk(u,v,radius+(leg?.217:door?.153:.101));
      if(a*face.x+b*face.z>.47)loss+=Math.max(0,.548+radius-Math.abs(a*face.z-b*face.x))**2*4;
      loss+=Math.max(0,1.026+radius-Math.sqrt(a*a+b*b))**2*5.5;
      for(const p of placed){
        const dd=(u-p.x)**2+(v-p.z)**2;
        if(dd<(radius+p.r)**2)loss+=2.7*(radius+p.r-Math.sqrt(dd))**2;
      }
      if(!len||loss>=score)break;
    }
    if(loss<score){
      score=loss;s.dest.set(x,0,z);s.spin=spin;
      if(score<.008)break;
    }
  }
  for(let j=-1;j<=1;j++){
    placed.push({x:s.dest.x+j*len*Math.sin(aim+s.spin),z:s.dest.z+j*len*Math.cos(aim+s.spin),r:radius});
    if(!len)break;
  }
}
function propSeat(s){
  const q=quat.copy(s.end).multiply(s.orient),p=s.dest;
  let height=-1e4;
  for(const v of s.pads){
    point.copy(v).applyQuaternion(q);
    height=Math.max(height,floorAt(p.x+point.x,p.z+point.z,s.pickup.y-.136,.0001)-point.y);
  }
  return height-.003;
}

function podFlight(s,v,eye){
  const leg=s.type==='leg',cap=s.j===4,low=s.j===5,door=s.type==='door';
  const heavy=leg||cap;
  if(cap){
    s.outward.copy(v).multiplyScalar(-1);
    if(!s.outward.lengthSq())s.outward.copy(Z);
    s.outward.applyAxisAngle(Y,rng(-.65,.65));
  }
  const n=s.outward,force=clamp(.5+.5*v.dot(n));
  const reach=low?0:cap?rng(3.31,4.18):leg?rng(1.096,1.53):
    door?rng(1.352,2.071)+force*.45+s.hinge*.324:rng(.43,.891);
  s.right=X.clone().applyQuaternion(s.neutral||s.orient);
  s.dest=s.origin.clone().addScaledVector(n,reach).addScaledVector(s.right,low?0:heavy?rng(-.23,.23):rng(-.354,.354));
  s.spin=low?0:rng(-.65,.65)*(door?1.54:leg?.477:1);
  const pilot=V(eye.x-s.pickup.x,0,eye.z-s.pickup.z).normalize();
  clearPod(s,pilot);
  const near=pilot.dot(n)>.563;
  s.flip=low?0:cap?(Math.random()<.54?PI:0):
    (door?-1:1)*PI*.5-s.hinge;
  s.flat=swing(s,1,0).clone();s.end=Q();s.bank=Q();
  if(door){
    // Keep the hinge angle at separation. Ease out only the twist caused
    // by damage, leaving the door on the same trajectory as its collider.
    s.undo=s.neutral.clone().multiply(turn(X,s.hinge)).multiply(s.orient.clone().invert());
    s.flat.multiply(s.undo);
  }
  s.lean=low?0:cap?.064:leg?rng(-.066,.023):rng(-.114,.092);
  s.weight=cap?1.69:leg?1.258:door?1.01:.71;
  s.color=door?0xb44627:0x435464;s.lidRoll=cap?.823:door?-.42:0;
  s.dest.y=settle(s);
  const v0=low?0:cap?rng(.742,1.292):near?.14:leg?.34:door?rng(1.41,2.96):rng(.273,1.24);
  s.time=(v0+Math.sqrt(v0*v0+41*Math.max(0,s.origin.y-s.dest.y)))/20.5;
  s.age=low?0:near?-.001:-(rng(.003,.09)+(!door&&!cap?.089:0));
}

export function panels(G,debris){
  const shade=contactShade(G),weather=weathering(G),marks=bulletScars(G),moving=[],all=[],torn=new Map(),salvage=scrap(G);
  let inspect=false,pending=0;
  function invalidate(at,r){
    for(const s of all){
      if(!s.proxy||s.proxy.broken||s.tear)continue;
      if(Math.hypot(s.dest.x-at.x,s.dest.z-at.z)>r+4)continue;
      inspect=s.check=true;
    }
  }
  function resettle(){
    inspect=false;
    for(const s of all){
      if(!s.check||s.tear||s.proxy.broken)continue;
      s.check=false;
      const y=s.dest.y;
      const from=s.end.clone();
      const next=settle(s);
      if(Math.abs(next-y)<.021&&from.angleTo(s.end)<.034)continue;
      s.dest.y=next;
      if(moving.includes(s)&&!s.drop)continue;
      const start=s.proxy.frame.center.clone();
      shade.clear(s);
      s.drop={start,from:s.last?.clone()||from,time:Math.sqrt(.011+Math.abs(next-start.y)*.097)};
      s.age=0;
      if(!moving.includes(s))moving.push(s);
    }
  }
  function parts(f,hit){
    const set=torn.get(f);
    if(set)return set;
    const plates=f.wall?spall(f,hit):f.drum?separate(f):f.releaseCase?f.releaseCase():f.cache?unpack(G,f.cache):stamp(f);
    torn.set(f,plates);all.push(...plates);
    return plates;
  }
  function faceScore(f,s,v){
    if(s.j>3)return (s.j===4?1:-1)*v.y/(f.size.y*.5);
    return v.dot(s.outward)/Math.max(.06,s.origin.distanceTo(f.center));
  }
  const flex=[];
  function shake(s){
    const impulse=Math.sin(68*s.clock)*Math.exp(-s.clock*16);
    point.copy(s.origin).addScaledVector(s.outward,s.dent-impulse*.038);
    rot.setFromAxisAngle(axis.copy(X).applyQuaternion(s.basis),-s.tilt+impulse*.036);
    rot.premultiply(yaw.setFromAxisAngle(Y,s.shear+impulse*.013));
    lay(s,point,rot);marks.update(s,point,rot);
  }
  function indent(f,at,amount,hatch,shape){
    if(f.lost+amount>=f.hp)return;
    const v=scratch.copy(at).sub(f.center),t=(f.lost+amount)/f.hp;
    if(hatch){
      const h=hatch;
      const local=V().copy(at).sub(h.pivot).applyQuaternion(rot.copy(h.rotation).invert()).add(h.origin);
      h.age=0;h.wear=Math.min(.986,h.wear+amount/f.hp);
      h.lift=Math.sign(local.clone().sub(h.origin).dot(axis.copy(X).applyQuaternion(h.basis)))||1;
      f.supply.loose=true;
      marks.stamp(f,h,local,h.wear);
      h.slide=marks.update;
      h.slide(h,h.pivot,h.rotation);
      return;
    }
    if(f.cache){
      const c=f.cache,h=shape?.pose?shape:c.bodyHit;
      const {W,H,D}=G.lootGroup,lid=h!==c.bodyHit;
      const a=at.clone().applyMatrix4(h.inverse);
      const j=lid?h===c.capL?5:6:a.y<.13?4:Math.abs(a.x)*D>Math.abs(a.z)*W?a.x>0?1:3:a.z>0?0:2;
      const top=lid||j===4;
      const outward=top?V(0,1):Z.clone().applyAxisAngle(Y,j*PI*.5);
      const origin=lid?V(W*.25,.05):top?V(0,.073):outward.clone().multiplyScalar((j%2?W:D)*.5-.019).setY(H/2);
      const offset=a.clone().sub(origin).dot(outward);
      if(offset<0)outward.negate();
      const wear=h.wear??=new Map();
      let sheet=wear.get(j);
      if(!sheet){
        // Stored in the same local space as the hinge. A scorch travels
        // with the cover as it opens, drops, detaches and bounces.
        sheet={origin,basis:Q(),rotation:Q(),pivot:V(),dims:V(lid?W*.485:j%2?D:W,top?D:H)};
        sheet.follow=()=>{
          sheet.pivot.copy(origin).applyMatrix4(h.pose);
          sheet.rotation.setFromRotationMatrix(h.pose);
          marks.update(sheet,sheet.pivot,sheet.rotation);
        };
        wear.set(j,sheet);
      }
      if(top)sheet.basis.setFromAxisAngle(X,-outward.y*PI*.5);
      else sheet.basis.setFromUnitVectors(Z,outward);
      sheet.offset=Math.abs(offset)+.003;
      marks.stamp(f,sheet,a,t);sheet.follow();
      c.jolt=h;c.rattle=.159;
      if(lid)G.A?.lid?.(at,t);
      return;
    }
    let sheet,best=-Infinity;
    for(const s of parts(f)){
      const d=faceScore(f,s,v);
      if(d>best){best=d;sheet=s}
    }
    if(sheet.j>3)return;
    sheet.offset=f.kind==='container'?(sheet.j%2?.116:.064):.071;
    marks.stamp(f,sheet,at,t);
    sheet.dent=-(.011+.107*t*t);sheet.tilt=.069*t*t;
    sheet.shear=t*t*.059*Math.sign(v.dot(axis.copy(X).applyQuaternion(sheet.basis)));
    sheet.clock=0;sheet.owner=f;
    if(!flex.includes(sheet))flex.push(sheet);
    shake(sheet);
  }
  function burst(f,hit){
    if(!f.supply&&!f.cache)marks.clear(f);
    if(f.wall)weather.split(f);
    const big=f.kind==='container',lite=!!(f.cache||f.releaseCase||f.drum);
    const v=scratch.copy(hit).sub(f.center).setY(0).normalize();
    // An impact inside a hollow tray can be on the opposite side of
    // its centre. Carry momentum along the shot instead of back at the eye.
    if(f.releaseCase&&f.push&&f.push.x**2+f.push.z**2>.04)v.copy(f.push).setY(0).normalize().negate();
    const scale=lite?.63:big?1.65:1;
    const riders=f.shell&&G.deathBoxes.filter(b=>!b.fall&&!b.flight&&!b.deck&&
      Math.abs(b.y-f.bounds.max.y)<.139&&b.x>=f.bounds.min.x&&b.x<=f.bounds.max.x&&
      b.z>=f.bounds.min.z&&b.z<=f.bounds.max.z);
    const original=parts(f,hit);
    if(f.drum)toss(f,original,hit);
    const near=f.center.distanceToSquared(G.E.camera.position)<77**2;
    const faces=original.filter(s=>s.j<4);
    faces.sort((a,b)=>faceScore(f,b,v)-faceScore(f,a,v));
    const struck=faces[0],second=big?faces.find(s=>s!==struck&&s.dims.x>4):null;
    const scattered=[];
    for(const s of original){
      if(near&&!lite&&(s===struck||s===second)&&s.ranges.length&&s.ranges.every(r=>r.geometry)){
        for(const part of tear(s,hit)){
          G.E.scene.add(part.mesh);scattered.push(part);all.push(part);
        }
      }else scattered.push(s);
    }
    for(const s of scattered){
      if(s.orbital){
        podFlight(s,v,G.E.camera.position);attach(s);
        if(s.time>.04)moving.push(s);else{lay(s,s.dest,s.end);shade.mark(s)}
        continue;
      }
      if(s.masonry){
        s.dest.y=settle(s);attach(s);moving.push(s);continue;
      }
      if(s.roller){
        s.color=f.drum.color;s.weight=.91;
        s.dest.y=settle(s);attach(s);moving.push(s);continue;
      }
      const lid=s.j===4,base=s.j===5,n=s.outward;
      const force=clamp(.5+.5*v.dot(n)),mass=big&&s.dims.x>4;
      const right=s.right=X.clone().applyQuaternion(s.orient||s.basis);
      const chunk=s.halved||0;
      const reach=base?0:scale*(lid?(lite?rng(.96,1.94):rng(.31,.92)):rng(.27,1.16)+force*.49);
      const side=base?0:scale*(rng(-.41,.41)+chunk*.449);
      s.dest=s.origin.clone().addScaledVector(n,reach).addScaledVector(right,side)
        .addScaledVector(v,base?0:-(lid?.62:.14)*scale);
      if(s.cachePart&&lid)s.dest.addScaledVector(Z.clone().applyQuaternion(s.orient),rng(.771,1.317));
      s.spin=base?0:(mass?.45:1)*rng(-.73,.77)+chunk*.317;
      if(s.pin){
        s.dest.addScaledVector(right,s.pin*rng(.13,.37));
        s.spin+=s.pin*rng(2,4.4);
      }
      s.flip=base?0:lid?(lite?(Math.random()<.5?PI:-PI):0):
        (force>.71||Math.random()<.37?-1:1)*PI*.5;
      if(riders?.length){
        if(lid){
          s.dest.lerp(s.origin,.872);s.spin*=.146;
          s.load=riders.map(b=>({b,rest:b.mesh.quaternion.clone(),
            offset:V(b.x,b.y,b.z).sub(s.origin)}));
        }else if(!base)s.flip=PI*.5;
      }
      s.flat=swing(s,1,0).clone();
      s.end=Q();s.bank=Q();
      s.lean=base||s.load?0:chunk===1?rng(-.264,-.114):lid&&!lite?rng(.102,.237):rng(-.028,.039);
      if(s.neutral){
        s.undo=s.neutral.clone().multiply(s.orient.clone().invert());s.flat.multiply(s.undo);
      }else if(lid&&s.cachePart){
        const m=s.basis.elements,unhinge=turn(Z,-Math.atan2(m[1],m[5]));
        s.undo=s.orient.clone().multiply(unhinge).multiply(s.orient.clone().invert());
        s.flat.multiply(s.undo);
      }
      if(s.drumbody)seatLid(s);
      s.dest.y=settle(s);
      s.weight=big?1.55:lite?.63:1;
      s.color=f.shell?.color||f.drum?.color||0x436078;
      s.lidRoll=s.load?.046:lid&&s.pickup?.death?.26:lid&&!lite?(right.dot(v)>0?1:-1)*(big?.483:.694):0;
      attach(s);
      if(f.shell||s.cachePart)sheetSkin(s.proxy,s);
      if(s.load)for(const {b} of s.load)b.deck=s.proxy;
      const v0=s.load?.239:base?0:lid?(mass?.34:lite?rng(2.34,3.27):rng(1.47,2.19)):rng(.12,1.57)+force*.79;
      const fall=Math.max(0,s.origin.y-s.dest.y);
      s.time=(v0+Math.sqrt(v0*v0+41*fall))/20.5;
      s.age=base||s.load?0:s.cachePart&&lid?-rng(.009,.032):-((1-force)*rng(.046,.189)+(lid?.037:0));
      // A hit unzips the near seam first. The opposite end stays on its
      // last fastener until the corner between the plates has buckled.
      if(big&&s.j<4&&!s.halved){
        const side=right.dot(v);
        s.age=-((1-force)*.061+.151*Math.max(0,side));
        s.lidRoll=.157*side;
      }
      lay(s,point.copy(s.origin).addScaledVector(n,s.dent||0),rot.setFromAxisAngle(s.right,-(s.tilt||0)));
      if(s.time>.041)moving.push(s);
      else {lay(s,s.dest,s.end);shade.mark(s)}
    }
    if(f.cache)marks.clear(f);
  }
  function attach(s){
    const {x,y,z}=s.dims;
    const surf=assemble('sheet',()=>{
      const geo=s.hull||new T.BoxGeometry(x,y,z);
      s.original=geo.attributes.position.array.slice();
      const m=pose.compose(s.origin,s.orient||s.basis,one);
      return traceSurface(geo.applyMatrix4(m),s.masonry?'barrier':'metal',true);
    });
    const f=surf.frame;s.proxy=surf;
    if(s.paint?.marks){
      // Transfer the actual impact points into the loose door's bind pose.
      const old=s.paint;
      s.marks=old.marks;s.ink=marks.update;
      for(const hit of s.marks){
        hit.at.sub(old.origin).applyQuaternion(old.rotation).add(old.pivot);
        hit.basis.premultiply(old.rotation);
        hit.f=f;
      }
    }
    f.pickup=s.pickup;f.mat=s.masonry?'cement':'steel';f.hp=s.orbital?(s.j>=4?137:s.type==='leg'?88:67):s.masonry?36:s.compact?44:s.j===5?147:84;f.blast=.284;
    f.center=f.bounds.getCenter(V());f.size=f.bounds.getSize(V());
    f.burst=()=>{
      if(s.ink){marks.clear(f);s.ink=null}
      shade.clear(s);
      // A failed fastener still holds the panel up during the last twist.
      if(surf.skin)falling.add(surf);
      s.tear=s.proxy.frame.center.clone();s.age=0;s.breakTime=.096+.018*Math.min(8,pending++);
      s.angle=s.last||s.end;
      if(!moving.includes(s))moving.push(s);
    };
  }
  function tick(dt){
    for(let i=flex.length-1;i>=0;i--){
      const s=flex[i];
      if(!s.owner.broken){
        s.clock+=dt;shake(s);
        if(s.clock<.348)continue;
      }
      flex.splice(i,1);
    }
    pending=0;
    let cuts=0;
    salvage.tick(dt);
    if(inspect)resettle();
    for(let i=moving.length-1;i>=0;i--){
      const s=moving[i],{origin,dest}=s;
      if((s.age+=dt)<0)continue;
      if(s.tear!=null){
        const t=clamp(s.age/s.breakTime);
        point.copy(s.tear).addScaledVector(s.outward,.064*t);
        point.y+=.115*t;
        lay(s,point,rot.setFromAxisAngle(s.right,.151*t).multiply(s.angle));
        if(t>=1&&cuts<2){
          cuts++;
          falling.delete(s.proxy);
          if(s.masonry)debris.spray(s.proxy.frame,s.proxy.frame.shot,false);
          else if(!salvage.break(s,point,rot,s.proxy.frame.shot))debris.shred(s,point,rot,s.proxy.frame.shot);
          if(s.mesh)s.mesh.visible=false;
          else patch(s,'remove');
          moving.splice(i,1);
        }
        continue;
      }
      if(s.drop){
        const t=clamp(s.age/s.drop.time),u=t*t;
        point.lerpVectors(s.drop.start,s.dest,u);
        (s.last??=Q()).copy(s.drop.from).slerp(s.end,u);
        lay(s,point,s.last);
        if(t>=1){shade.mark(s);s.drop=null;moving.splice(i,1)}
        continue;
      }
      if(s.masonry){
        if(dropStone(G,s,lay)){shade.mark(s);moving.splice(i,1)}
        continue;
      }
      if(s.roller){
        if(roll(G,s,lay)){shade.mark(s);moving.splice(i,1)}
        continue;
      }
      if(!s.dark&&s.age>.121&&s.j!==5){
        s.dark=true;
        s.mesh?.traverse(o=>{if(o.material?.isMeshBasicMaterial&&!o.material.map)o.visible=false});
      }
      peel(s);
      const t=clamp(s.age/s.time),after=s.age-s.time;
      const u=1-(1-t)**1.48;
      const bounce=s.j===5?0:clamp(after/.275);
      const rock=Math.sin(bounce*PI*2)*(1-bounce)*(s.load?.471:1);
      point.lerpVectors(origin,dest,u);
      point.y=origin.y*(1-t)+dest.y*t+10.25*s.time*s.time*t*(1-t)+Math.abs(rock)*.143;
      if(s.dent)point.addScaledVector(s.outward,s.dent*(1-t));
      const q=swing(s,smooth(t),rock*.136-(s.tilt||0)*(1-t)+Math.sin(t*PI)*s.lidRoll);
      if(s.undo)q.multiply(quat.copy(unit).slerp(s.undo,t));
      q.premultiply(angle.copy(unit).slerp(s.bank,smooth(t)));
      (s.last??=Q()).copy(q);
      lay(s,point,q);
      if(after>=0&&!s.hit){
        s.hit=true;
        if(s.load)for(const {b} of s.load)G.A?.caseSound(b,false);
        if(s.j!==5&&dest.distanceToSquared(G.E.camera.position)<2025){
          G.FX.dust(dest,s.compact?2:5,[.56,.461,.345],1.47);
          if(s.j===4||s.halved===1||s.j===1&&!s.halved||s.weight>1.45&&s.j===3&&!s.halved)G.A?.plate(dest,s.weight,true,s.pickup?.death&&s.pickup);
        }
      }
      if(after>=.275){
        lay(s,dest,s.end);
        s.last.copy(s.end);shade.mark(s);moving.splice(i,1);
      }
    }
  }
  return {burst,tick,indent,invalidate,spider:weather.hit,dentDrum(f,pt,dir){dent(f,pt,dir,parts(f)[0])},reset(){
    inspect=false;pending=flex.length=0;marks.reset();weather.reset();shade.reset();
    for(const s of all){
      if(s.mesh){
        s.mesh.removeFromParent();
        if(s.generated)s.mesh.traverse(m=>m.geometry?.dispose());
      }
      else patch(s,'reset');
    }
    salvage.reset();moving.length=all.length=0;torn.clear();
  }};
}
