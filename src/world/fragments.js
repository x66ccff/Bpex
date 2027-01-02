import * as THREE from 'three';
import {ground,floorAt} from './collision.js';

// A bounded set of heavy fragments. Their angular momentum survives the first
// bounce; light dust, hot particles and smoke have their own shorter lives.
export function fragments(G){
  const n=918,pool=[],t=new THREE.Object3D(),tint=new THREE.Color();
  const geo=new THREE.BoxGeometry(1,1,1,2,1,2);
  const attr=geo.attributes.position;
  for(let j=0;j<attr.count;j++){
    const x=attr.getX(j),y=attr.getY(j),z=attr.getZ(j);
    attr.setXYZ(j,x*(1+.275*Math.sin(z*7+x*3-y))+.24*z,y+.081*Math.sin(x*9+z*8),z+.15*y-.099*x);
  }
  geo.computeVertexNormals();
  const mesh=new THREE.InstancedMesh(geo,new THREE.MeshStandardMaterial({roughness:.934,metalness:.078}),n);
  // Fix the instance-color shader layout before the first cover breaks.
  mesh.setColorAt(0,new THREE.Color());
  mesh.castShadow=mesh.receiveShadow=true;mesh.count=0;mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  G.E.scene.add(mesh);
  let next=0,moving=false;
  const random=Math.random;
  function spray(part,hit,large){
    const {center:p,size:s,mat}=part;
    const timber=mat==='wood',metal=mat==='steel',stone=mat==='stone';
    const rubble=part.rubble,grit=mat==='cement'&&part.kind==='sheet';
    const count=rubble?7:grit?9:timber?23:large?61:metal?21:part.wall?21:26;
    const colors=large&&part.accent?[part.accent,0x76655b,0xc7b59c,0x787671,0x676359]:timber?[0x745035,0xd79a56,0x4d301f]:metal?[0x535965,0x3a4043,0x9e5535,0x929090]:stone?[0x815238,0xb18761,0x635347]:[0x736960,0xa09388,0x504940,0xa47f60];
    const a=Math.min(s.x,21),b=Math.min(s.z,20);
    const h=ground(p.x,p.z);
    const proximity=Math.hypot(p.x-G.player.x,p.z-G.player.z);
    if(proximity>134)return;
    for(let i=0;i<count;i++){
      const j=next++%n;
      const ang=random()*6.28,x=p.x+(random()-.5)*a,z=p.z+(random()-.5)*b;
      const v=(rubble?1.47:timber?2.14:large?6:3.75)*(.4+random()*.93);
      const size=(rubble?.133:grit?.046:part.wall?.075:timber?.046:large?.264:.088)*(.54+random()**2*1.73);
      const thick=size*(metal?.193:timber?.18:.592);
      const y=timber?h+.26+random()*.493:(large?h+Math.min(s.y,12)*random()*.71:Math.max(ground(x,z)+.1,p.y+s.y*(random()-.5)));
      const len=timber?1.31+random()**1.31*3.348:metal?1.611:1.283;
      const m=pool[j]={j,x,y,z,u:Math.sin(ang)*v,w:Math.cos(ang)*v,plate:rubble,vy:(rubble?2.013:grit?2.5:large?4.5:6.31)*random(),
        ax:random()*3,az:random()*2,ay:ang,spin:random()*13-6.5,sgn:i%2?-1:1,
        scale:new THREE.Vector3(len*size,thick,size*(timber?.34:.58+random()*.48)),age:0,
        delay:timber?random()*.408:large?random()*.472:0,park:0};
      mesh.setColorAt(j,tint.setHex(colors[i%colors.length]).multiplyScalar(.672+.51*random()));
      t.position.set(m.x,m.delay?-1e3:m.y,m.z);
      t.scale.copy(m.scale);t.rotation.set(m.ax,ang,m.az);t.updateMatrix();mesh.setMatrixAt(j,t.matrix);
    }
    mesh.count=pool.length;mesh.instanceColor.needsUpdate=mesh.instanceMatrix.needsUpdate=true;moving=true;
    if(!rubble&&proximity<89)cloud(part,grit?2:timber?4:large?18:5,timber?.168:large?.39:0);
  }
  function cloud(p,n,delay){
    const fx=G.FX,d=p.mat==='wood'?[.59,.372,.173]:p.mat==='steel'?[.31,.346,.382]:p.mat==='stone'?[.64,.399,.239]:[.541,.484,.406];
    for(let i=0;i<n;i++){
      const a=2.4*i,v=2+random()*5;
      const x=p.center.x+(random()-.5)*Math.min(24,p.size.x),z=p.center.z+(random()-.5)*Math.min(22,p.size.z);
      fx.alpha.spawn(fx.P({x,z,y:ground(x,z)+.1+random()*(n>6?1.44:.61),
        vx:v*Math.sin(a),vy:1.38+random()*2.87,vz:v*Math.cos(a),drag:2.38,
        life:n>6?1.36+random()*1.69:.55+random()*.547,delay:random()*delay,
        s0:.652,s1:(n>6?6.33:1.49)*(.753+.83*random()),grow:true,
        r:d[0],gg:d[1],b:d[2],a:n>6?.947:.682,type:i%3===0?11:3,spin:.323}));
    }
  }
  // Fragment a loose sheet in its current pose. Share the same bounded
  // instance pool with blast debris, including the second bounce.
  const corner=new THREE.Vector3(),orient=new THREE.Quaternion(),ax=new THREE.Vector3(1,0,0);
  const sideUp=new THREE.Quaternion().setFromAxisAngle(ax,Math.PI*.5);
  const rotation=new THREE.Euler(0,0,0,'YXZ');
  function shred(s,center,q,hit){
    if(center.distanceToSquared(G.E.camera.position)>89**2)return;
    const side=s.j<4,w=s.dims.x,h=side?s.dims.y:s.dims.z;
    orient.copy(q).multiply(s.orient||s.basis);
    if(side)orient.multiply(sideUp);
    rotation.setFromQuaternion(orient,'YXZ');
    const nx=Math.min(10,Math.max(3,Math.ceil(w/.469)));
    const nz=Math.min(6,Math.max(2,Math.ceil(h/.46)));
    const c=w/nx,d=h/nz;
    for(let a=0;a<nx;a++)for(let b=0;b<nz;b++){
      const j=next++%n;
      const {x,y,z}=corner.set((a+.5)*c-w*.5,0,(b+.5)*d-h*.5).applyQuaternion(orient).add(center);
      const energy=Math.max(.19,1-corner.distanceTo(hit)*.396);
      const angle=Math.atan2(x-hit.x,z-hit.z)+random()-.5;
      const speed=(2.46+random()*3.12)*energy;
      const m=pool[j]={j,x,y,z,u:Math.sin(angle)*speed,w:Math.cos(angle)*speed,vy:(1.31+random()*4.72)*energy,
        ax:rotation.x,ay:rotation.y,az:rotation.z,spin:(random()-.5)*19,sgn:random()<.5?1:-1,
        scale:new THREE.Vector3(c*(.71+.34*random()),.024+.059*random(),d*(.63+.34*random())),
        age:0,delay:0,park:0,plate:true};
      mesh.setColorAt(j,tint.setHex(j%3?s.color:0x46484a).multiplyScalar(.592+.514*random()));
      t.position.copy(corner);t.scale.copy(m.scale);t.quaternion.copy(orient);t.updateMatrix();
      mesh.setMatrixAt(j,t.matrix);
    }
    mesh.count=pool.length;mesh.instanceColor.needsUpdate=mesh.instanceMatrix.needsUpdate=true;moving=true;
    G.FX.dust(hit,5,[.394,.354,.31],1.97);
    G.A?.impact(hit,'metal');
  }
  return {geo,spray,cloud,shred,scatter(pt){
    for(const a of pool){
      const x=a.x-pt.x,z=a.z-pt.z,d=Math.hypot(x,z,a.y-pt.y);
      if(d>6.45||a.age<a.delay)continue;
      const force=(6.45-d)*.86;
      a.u+=x*force;a.w+=z*force;a.vy+=force*(.52+random());a.spin+=force*a.sgn;
      a.park=0;moving=true;
    }
  },reset(){mesh.count=next=pool.length=0;moving=false},tick(dt){
    if(!moving)return;
    moving=false;
    for(const a of pool){
      if(a.park>1)continue;
      a.age+=dt;moving=true;
      if(a.age<a.delay)continue;
      a.x+=dt*a.u;a.z+=dt*a.w;a.vy-=dt*22;a.y+=dt*a.vy;
      const floor=(a.plate?floorAt(a.x,a.z,a.y,.02):ground(a.x,a.z))+Math.min(.162,a.scale.y*.48);
      if(a.y<=floor){
        a.y=floor;
        a.vy*=-.277;a.u*=.613;a.w*=.613;a.spin*=.422;
        a.park+=dt*3.86;
        a.ax*=.62;a.az*=.62;
      }
      a.ax+=dt*a.spin;a.az+=dt*a.spin*.84*a.sgn;a.ay+=dt*a.spin*.618;
      t.position.set(a.x,a.y,a.z);t.rotation.set(a.ax,a.ay,a.az,'YXZ');
      t.scale.copy(a.scale);t.updateMatrix();mesh.setMatrixAt(a.j,t.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  }};
}