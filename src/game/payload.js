// Reusable rescue transmitter and four-sided orbital cargo frame.
import * as THREE from 'three';
import {GeoBuilder} from '../world/geo.js';
const white=0xd7d9d0,black=0x131c24,steel=0x5e7077,red=0xce321d,brass=0xf1ab37;
const hot='glow:ff5224:5',cold='glow:63edcf:5';
const half=Math.PI/2;
let kit,transmitter;
function stencil() {
  const c=document.createElement('canvas'); c.width=512;c.height=288;
  const g=c.getContext('2d');
  g.fillStyle='#fff';g.textAlign='center';g.font='italic 900 137px Arial';
  g.fillText('RX',243,124);
  for(let i=0;i<2;i++) {
    g.beginPath();g.moveTo(99,122+i*38);g.lineTo(256,159+i*38);g.lineTo(413,122+i*38);
    g.lineTo(413,148+i*38);g.lineTo(256,185+i*38);g.lineTo(99,148+i*38);g.fill();
  }
  g.font='bold 32px monospace';g.fillText('ORBITAL   /   04',256,270);
  const map=new THREE.CanvasTexture(c);map.anisotropy=4;
  const m=new THREE.MeshStandardMaterial({map,roughness:.68,transparent:true,depthWrite:false});
  const obj=new THREE.Mesh(new THREE.PlaneGeometry(.876,.511),m);
  obj.position.set(0,.073,.121);obj.receiveShadow=true;return obj;
}
function makeParts(M){
  const base=new GeoBuilder(M),hatch=new GeoBuilder(M),mounts=[];
  // Bake the same parts into a single batch for an intact pod. When the
  // latch ring ruptures, the hull comes apart along these exact joints.
  const foot=new GeoBuilder(M),cap=new GeoBuilder(M);
  const piston=new GeoBuilder(M),column=new GeoBuilder(M);
  function mount(part,type,j,angle,r,y,w,h,d){
    const pos=new THREE.Vector3(Math.sin(angle)*r,y,Math.cos(angle)*r);
    base.push(pos.x,y,pos.z,angle);
    for(const m of part.children)base.add(m.geometry,m.material,0xffffff,0,0,0,{keepColor:true});
    base.pop();
    mounts.push({part,type,j,angle,pos,dims:new THREE.Vector3(w,h,d)});
  }
  foot.push(0,-.16,0);
  foot.cyl(.94,1.16,.29,0,.135,0,black,'metal',{seg:8,ry:Math.PI/8});
  foot.cyl(1.03,1.03,.09,0,.29,0,brass,'metal',{seg:8,ry:Math.PI/8});
  for(let i=0;i<8;i++){
    foot.push(0,0,0,i*half/2);
    foot.box(.41,.039,.103,0,.347,.846,steel,'metal');
    foot.box(.16,.049,.114,0,.351,.846,i%2?black:red,'paint');
    foot.pop();
  }
  cap.push(0,-2.216,0);
  for(const [r,t,y,col,mat='metal'] of [
    [.92,.061,1.916,0,hot],[1.02,.21,2.08,black],[.951,.094,2.225,white],[.74,.13,2.31,red],[.44,.08,2.395,steel]]){
    cap.cyl(r,r,t,0,y,0,col,mat,{seg:8,ry:Math.PI/8});
  }
  cap.cyl(.25,.32,.098,0,2.465,0,0,hot);
  cap.cyl(.62,.577,.128,0,1.958,0,steel,'metal',{seg:12});
  for(let i=0;i<12;i++){
    cap.push(0,0,0,i*Math.PI/6);
    cap.box(.058,.083,.302,0,1.902,.404,black,'metal');
    cap.box(.056,.031,.132,0,1.86,.376,brass,'metal');
    cap.pop();
  }
  mount(foot.build(),'foot',5,0,0,.16,2.132,.34,2.132);
  mount(cap.build(),'cap',4,0,0,2.216,1.91,.639,1.91);
  piston.push(0,-1.166,-.786);
  piston.box(.85,1.636,.164,0,1.151,.714,black,'metal',{bevel:.037});
  piston.box(.804,.169,.202,0,.438,.81,steel,'metal');
  piston.box(.719,.064,.128,0,.539,.823,0,hot);
  piston.box(.553,.752,.085,0,1.197,.627,0x3b4851,'metal');
  for(let i=-2;i<=2;i++)piston.box(.497,.055,.028,0,1.131+i*.128,.574,black,'metal');
  // Recessed shock strut, twin actuators and red emergency latch.
  piston.box(.57,1.27,.095,0,1.221,.81,0x324452,'metal',{bevel:.04});
  piston.box(.5,.64,.125,0,1.07,.87,red,'paint',{bevel:.056});
  for(const s of [-1,1]){
    piston.cyl(.042,.042,1.46,s*.303,1.222,.83,brass,'metal',{seg:9});
    piston.cyl(.065,.065,.53,s*.303,.812,.83,steel,'metal',{seg:10});
    for(let j=0;j<5;j++)piston.box(.128,.04,.02,s*.129,.888+j*.071,.937,black,'metal');
  }
  for(const y of [.679,1.725])piston.box(.458,.034,.024,0,y,.875,0,hot);
  column.push(0,-1.23,.071);
  column.box(.33,1.93,.273,0,1.22,-.103,0x37444b,'metal',{bevel:.044});
  column.box(.217,1.24,.082,0,1.284,.056,white,'paint',{bevel:.023});
  column.box(.073,.711,.024,0,1.4,.106,black,'metal');
  column.box(.031,.513,.027,0,1.48,.114,0,hot);
  for(const y of [.57,1.99]){
    column.box(.343,.18,.354,0,y,-.093,red,'paint',{bevel:.03});
    for(const s of [-1,1])column.cyl(.039,.039,.038,s*.092,y,.095,black,'metal',{seg:6,rx:half});
  }
  column.cyl(.163,.227,.31,0,.291,-.038,steel,'metal',{seg:10});
  column.cyl(.186,.2,.057,0,.124,-.039,0,hot,{seg:10});
  column.box(.41,.125,.52,0,.043,-.028,black,'metal',{bevel:.04});
  column.box(.263,.438,.226,0,2.31,-.135,white,'paint',{rx:-.22,bevel:.042});
  column.box(.194,.043,.234,0,2.409,-.144,0,hot,{rx:-.22});
  const vent=piston.build(),leg=column.build();
  for(let i=0;i<4;i++){
    mount(vent,'vent',i,i*half,.786,1.166,.817,1.638,.321);
    mount(leg,'leg',i,i*half+half*.5,1.058,1.23,.383,2.418,.461);
  }
  hatch.box(1.146,1.394,.112,0,0,0,white,'paint',{bevel:.071});
  hatch.box(.957,1.16,.099,0,.011,.066,red,'paint',{bevel:.048});
  for(const s of [-1,1]){
    hatch.box(.061,.97,.102,s*.536,0,.039,black,'metal',{bevel:.022});
    hatch.box(.049,.293,.09,s*.535,.082,.065,0,hot);
    for(const y of [.622,-.62])hatch.box(.198,.168,.14,s*.445,y,.042,0x394651,'metal',{bevel:.026});
  }
  hatch.box(.746,.165,.09,0,-.44,.134,0x262e33,'metal',{bevel:.024});
  for(let i=-3;i<=3;i++)hatch.box(.045,.091,.025,i*.087,-.442,.183,brass,'paint',{rz:-.38});
  hatch.box(.423,.081,.037,0,.465,.126,black,'metal',{bevel:.012});
  hatch.box(.339,.025,.038,0,.465,.147,0,hot);
  const door=hatch.build();door.add(stencil());
  const landing=new THREE.Group();
  const mark=new THREE.MeshBasicMaterial({color:0xff511c,side:THREE.DoubleSide,transparent:true,opacity:.73,depthWrite:false});
  for(let i=0;i<8;i++){
    const arc=new THREE.Mesh(new THREE.RingGeometry(2.655,2.756,18,1,i*Math.PI/4,.64),mark);
    arc.rotation.x=-half;landing.add(arc);
  }
  const pillar=new THREE.Mesh(new THREE.CylinderGeometry(.19,.074,82,8),new THREE.MeshBasicMaterial({
    color:0xff4922,blending:THREE.AdditiveBlending,transparent:true,opacity:.58,depthWrite:false,fog:false
  }));
  pillar.position.y=41;
  const rack=new GeoBuilder(M);
  rack.box(1.545,.296,.794,0,.191,0,black,'metal',{bevel:.049});
  for(const x of [-1,1]){
    rack.box(.282,.347,.838,x*.659,.231,0,red,'paint',{bevel:.028});
    for(const z of [-1,1])rack.box(.133,.037,.02,x*.658,.319,z*.42,0,hot);
    rack.cyl(.09,.09,.699,x*.507,.369,0,white,'metal',{seg:8,rx:half});
  }
  for(let i=-2;i<=2;i++)rack.box(.135,.047,.6,i*.167,.358,0,i?steel:brass,'metal');
  rack.box(.873,.047,.018,0,.247,.401,0,hot);
  // A removable armoured insert sits in a separate, persistent cradle.
  const insert=new GeoBuilder(M);
  insert.box(.896,.222,.588,0,.471,0,0x2a303c,'metal',{bevel:.037});
  for(const k of [-1,1]){
    insert.box(.361,.12,.529,.192*k,.606,0,red,'paint',{rz:k*.144,bevel:.036});
    insert.box(.141,.314,.52,k*.397,.493,0,white,'paint',{bevel:.032});
    insert.box(.067,.031,.481,k*.393,.656,0,0,hot);
    insert.box(.309,.094,.056,k*.181,.579,k*.292,brass,'metal');
    for(const side of [-1,1]){
      insert.box(.163,.056,.036,k*.151,.454,side*.301,0,hot);
      rack.box(.123,.093,.04,k*.687,.161,side*.429,steel,'metal');
      rack.box(.066,.032,.048,k*.687,.161,side*.439,black,'metal');
    }
  }
  insert.box(.073,.061,.508,0,.592,0,0,hot);
  return {base:base.build(),mounts,door,pillar,landing,stock:rack.build(),pack:insert.build()};
}

export function cargoModel(M){
  kit??=makeParts(M);
  const group=new THREE.Group(),body=kit.base.clone(),doors=[];
  for(let i=0;i<4;i++){
    const hinge=new THREE.Group(),panel=kit.door.clone();
    hinge.rotation.y=i*half;
    panel.position.set(0,1.226,.985);
    hinge.add(panel);body.add(hinge);doors.push(panel);
  }
  const beam=kit.pillar.clone(),ring=kit.landing.clone();
  ring.position.y=.095;
  const stock=kit.stock.clone(),pack=kit.pack.clone();
  stock.add(pack);stock.visible=false;
  group.add(body,beam,ring,stock);
  return {group,body,doors,beam,ring,stock,pack};
}


// Break out the baked support hardware and the four doors at their
// current hinge angles, even when the lid is only partly open.
const Y=new THREE.Vector3(0,1,0);
export function rupture(c){
  c.group.updateMatrixWorld(true);
  const list=[];
  function detach(source,type,j,angle,basis,dims,tilt=0){
    const mesh=source.clone(),orient=new THREE.Quaternion().setFromRotationMatrix(basis);
    const origin=new THREE.Vector3().setFromMatrixPosition(basis);
    const outward=new THREE.Vector3(Math.sin(angle),0,Math.cos(angle));
    const s={mesh,type,j,basis,origin,orient,outward,dims,hinge:tilt,pickup:c,orbital:true};
    if(j>3){
      s.hull=new THREE.CylinderGeometry(j===4?.98:.99,j===4?1.022:1.156,dims.y,8).rotateY(half*.25);
      if(j===5)c.anchor=s;
    }
    if(type==='door'){
      s.paint=c.shell[j];
      s.neutral=new THREE.Quaternion().setFromAxisAngle(Y,angle);
      s.hull=new THREE.BoxGeometry(1.144,1.394,.183).translate(0,0,.039);
    }
    s.pads=[];
    if(s.hull){
      const v=s.hull.attributes.position;
      for(let i=0;i<(type==='door'?24:18);i++)s.pads.push(new THREE.Vector3().fromBufferAttribute(v,i));
    }else for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5])
      s.pads.push(new THREE.Vector3(x*dims.x,y*dims.y,z*dims.z));
    mesh.matrixAutoUpdate=false;mesh.matrix.copy(basis);
    mesh.matrixWorldNeedsUpdate=true;mesh.visible=true;
    c.group.parent.add(mesh);list.push(s);
  }
  for(const {part,type,j,angle,pos,dims} of kit.mounts){
    const basis=new THREE.Matrix4().makeRotationY(angle).setPosition(pos).premultiply(c.body.matrixWorld);
    detach(part,type,j,angle,basis,dims);
  }
  c.doors.forEach((door,j)=>{
    const m=door.matrixWorld.clone();
    detach(door,'door',j,j*half,m,new THREE.Vector3(1.143,1.394,.237),door.rotation.x);
  });
  return list;
}

export function relayModel(M){
  if(!transmitter) {
    const b=new GeoBuilder(M);
    b.cyl(.34,.47,.26,0,.158,0,black,'metal',{seg:8});
    b.cyl(.312,.364,.106,0,.302,0,white,'paint',{seg:8});
    b.cyl(.097,.144,.967,0,.78,0,steel,'metal',{seg:8});
    for(const y of [.466,1.247])b.cyl(.219,.219,.092,0,y,0,0,cold);
    for(let i=0;i<3;i++){
      b.push(0,0,0,i*Math.PI*2/3);
      b.box(.117,.685,.154,0,.333,.353,white,'paint',{rx:-.658,bevel:.014});
      b.box(.41,.343,.077,0,.864,.131,0x125c56,'paint',{bevel:.042});
      b.box(.252,.082,.028,0,.864,.184,0,cold);
      b.box(.082,.252,.028,0,.864,.184,0,cold);
      b.pop();
    }
    b.torus(.406,.024,0,1.314,0,0,cold,{rx:half});
    transmitter=b.build();
  }
  return transmitter.clone();
}