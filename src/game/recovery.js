// Recovery capsule. Four grades share a shell, hinges, fittings and markings.
// Only the painted inserts, light guides and the small level plate vary.
import * as THREE from 'three';
import {GeoBuilder} from '../world/geo.js';
import {TIERS} from './defs.js';
const AL=0x88939c,enamel=0xd8d6c6,rubber=0x161c22,graphite=0x31404b,slate=0x59676e,brass=0xe8a641;
const H=Math.PI*.5,coats=[0,0xcdd5d6,0x1974ce,0x8541cd,0xc82923];
const black='gun',poly='gunPaint';
const tiers=[];
let shared;

function plate(tier){
  const c=document.createElement('canvas');c.width=768;c.height=256;
  const g=c.getContext('2d');
  const ink=(col,rect)=>{g.fillStyle=col;if(rect)g.fillRect(...rect)};
  const word=(msg,x,y,size,col='#eef2ed',font='Arial')=>{
    ink(col);g.font='900 '+size+'px '+font;g.fillText(msg,x,y);
  };
  const band=TIERS[tier].color;
  ink('#101a21',[0,0,768,256]);
  ink('#48565c',[6,6,756,244]);ink('#15212a',[10,10,748,236]);
  ink(band,[22,22,206,212]);
  ink('#16202a');
  g.beginPath();g.moveTo(125,34);g.lineTo(207,76);g.lineTo(207,142);
  g.lineTo(125,221);g.lineTo(43,142);g.lineTo(43,76);g.fill();
  ink(band,[107,72,36,104]);ink(band,[73,106,104,36]);
  word('RECOVERY',258,90,57);
  word('BPEX   /   FIELD KIT    06',260,139,25,'#adbcc0','monospace');
  ink('#718087',[260,159,349,3]);
  for(let x=257,i=1;x<446;i++){
    let w=2+(i*11%5);
    ink('#f6f2da',[x,180,w,43]);x+=w+2+(i*7%5);
  }
  word('R6·1148',467,211,27,'#c9d5d6','monospace');
  ink('#080e14',[633,27,103,200]);
  word('0'+tier,645,112,69,band,'monospace');
  for(let i=0;i<4;i++)ink(i<tier?band:'#2a3942',[651,194-i*18,68,11]);
  // Light chips, baked into the same texture as the printed markings.
  for(let i=0;i<490;i++){
    ink(i%4?'#00000028':'#ffffff53',[(i*263)%768,(i*i*17+13*i)%251,1+(i*49)%6,1.1]);
  }
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  return new THREE.MeshStandardMaterial({map,roughness:.523,metalness:.23,emissiveMap:map,emissive:0x53595d});
}
function ID(m,w,x,y,z,rx=0,ry=0){
  const o=new THREE.Mesh(new THREE.PlaneGeometry(w,w/3),m);
  o.rotation.set(rx,ry,0,'YXZ');o.position.set(x,y,z);
  o.receiveShadow=true;
  return o;
}
function outline(B,w,h,d,x,y,z,color,mat=black,b=.034){
  const X=w*.5,Y=h*.5;
  B.extrude([[-X+b,-Y],[X-b,-Y],[X,-Y+b],[X,Y-b],[X-b,Y],[-X+b,Y],[-X,Y-b],[-X,-Y+b]],
    d,x,y,z,color,mat,{bevel:.006,bevelSeg:1});
}
function pin(B,x,y,z,r=.013,rx=H){
  B.cyl(r,r,.008,x,y,z,AL,black,{seg:8,rx});
  B.cyl(.46*r,.46*r,.009,x,y+.003*Math.cos(rx),z+.003*Math.sin(rx),rubber,black,{seg:6,rx});
}
function shadow(){
  const geo=new THREE.PlaneGeometry(2.12,1.42).rotateX(-H);
  const mat=new THREE.ShaderMaterial({depthWrite:false,transparent:true,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:'varying vec2 p;void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 p;void main(){vec2 v=max(abs(p)-vec2(.56,.26),0.);float d=length(v);gl_FragColor=vec4(.006,.009,.015,.67*exp(-96.*d*d)+.19*exp(-29.*d*d));}'});
  const o=new THREE.Mesh(geo,mat);o.position.y=.014;o.renderOrder=2;return o;
}

function shell(M){
  const B=new GeoBuilder(M),T=new GeoBuilder(M),C=new GeoBuilder(M),K=new GeoBuilder(M);
  // Floating inner tray, ribbed lining and impact-absorbing runners.
  B.box(1.212,.125,.661,0,.104,0,graphite,black,{bevel:.047,grad:.55});
  B.box(1.15,.049,.602,0,.17,0,rubber,poly,{bevel:.012});
  for(let j=-12;j<=12;j++)B.box(.021,.014,.544,j*.043,.198,0,0x272e31,poly);
  for(const s of [-1,1]){
    B.box(.136,.079,.697,s*.464,.043,0,rubber,poly,{bevel:.021});
    B.box(.116,.034,.706,s*.464,.072,0,slate,black,{bevel:.012});
    B.box(.079,.242,.646,s*.572,.233,0,graphite,black,{bevel:.023});
    B.box(.053,.184,.554,s*.544,.234,0,0x242b2e,poly,{bevel:.018});
    B.box(.029,.121,.559,s*.256,.248,0,slate,black,{bevel:.011});
    B.box(.015,.079,.19,s*.273,.24,.095,rubber,poly);
    // A hand loop on each short face, guarded by steel bumper ears.
    B.push(s*.607,.236,0,s*H);
    outline(B,.53,.216,.063,0,0,0,slate,black);
    outline(B,.406,.151,.031,0,0,.034,rubber,poly,.024);
    for(const a of [-1,1]){
      B.box(.061,.119,.09,.148*a,.01,.074,AL,black,{bevel:.014});
      B.cyl(.03,.03,.051,.147*a,.012,.115,graphite,black,{seg:8,rz:H});
      pin(B,.145*a,.022,.14,.012);
      for(let j=0;j<3;j++)B.box(.052,.014,.016,.225*a,-.035+.034*j,.035,rubber,black);
    }
    B.cyl(.028,.028,.273,0,.015,.119,rubber,poly,{seg:12,rz:H});
    for(let j=-5;j<=5;j++)B.cyl(.029,.029,.006,0+.019*j,.015,.119,graphite,black,{seg:10,rz:H});
    B.pop();
    B.push(0,0,0,s>0?0:Math.PI);
    outline(B,1.205,.249,.069,0,.222,.299,graphite,black);
    outline(B,1.051,.195,.036,0,.219,.346,enamel,poly);
    outline(B,.587,.173,.042,0,.221,.37,rubber,black,.024);
    for(const side of [-1,1]){
      pin(B,side*.274,.274,.393,.011);
      pin(B,side*.274,.168,.393,.011);
      // Stamped armor around the four bottom corners.
      B.box(.129,.266,.144,.569*side,.19,.294,rubber,black,{bevel:.038,grad:.5});
      B.box(.106,.241,.155,.573*side,.194,.305,slate,black,{bevel:.029});
      B.box(.054,.192,.016,.573*side,.194,.38,graphite,black,{bevel:.008,seg:1});
      for(let j=0;j<4;j++)B.box(.052,.014,.019,.574*side,.147+j*.033,.387,rubber,poly);
      B.box(.146,.061,.171,.569*side,.071,.282,rubber,poly,{bevel:.019});
      B.box(.122,.026,.086,.565*side,.11,.327,AL,black,{bevel:.01});
      B.box(.111,.19,.051,.409*side,.232,.365,graphite,black,{bevel:.021});
      B.box(.083,.166,.045,.409*side,.236,.388,rubber,black,{bevel:.016});
      B.cyl(.012,.012,.101,.409*side,.155,.41,AL,black,{seg:9,rz:H});
      if(s>0){
        C.push(.409*side,0,0);
        C.box(.074,.168,.037,0,.084,0,AL,black,{bevel:.009,seg:1});
        C.box(.055,.094,.031,0,.083,.019,0xe58326,poly,{bevel:.008,seg:1});
        C.box(.044,.012,.007,0,.055,.036,graphite,black);
        C.cyl(.017,.017,.092,0,.161,0,rubber,black,{rz:H,seg:10});
        pin(C,0,.115,.034,.009);
        C.pop();
      }else{
        B.box(.084,.146,.051,.409*side,.252,.414,slate,black,{bevel:.012});
        B.cyl(.029,.029,.192,.409*side,.343,.369,AL,black,{seg:12,rz:H});
        B.cyl(.036,.036,.103,.409*side,.343,.369,graphite,black,{seg:12,rz:H});
      }
    }
    B.pop();
  }
  // Lid coordinates are measured above the rubber seal.
  T.box(1.214,.047,.691,0,.015,0,rubber,poly,{bevel:.015});
  T.box(1.214,.112,.707,0,.08,0,graphite,black,{bevel:.035});
  T.box(1.085,.082,.677,0,.132,0,enamel,poly,{bevel:.031});
  T.box(.624,.036,.461,0,.172,0,slate,black,{bevel:.017});
  T.box(.57,.031,.243,0,.189,0,graphite,black,{bevel:.015});
  T.box(.54,.023,.21,0,.201,0,rubber,poly,{bevel:.011});
  // Foam-lined lid, pressure relief valve and hinge barrels.
  T.box(1.056,.036,.529,0,-.015,0,graphite,poly,{bevel:.015});
  for(let x=-6;x<=6;x++)T.box(.041,.019,.457,x*.075,-.036,0,slate,poly,{bevel:.008,seg:1});
  for(const s of [-1,1]){
    T.box(.142,.151,.739,.556*s,.079,0,slate,black,{bevel:.035});
    T.box(.106,.139,.748,.559*s,.092,0,rubber,black,{bevel:.033});
    T.box(.087,.049,.626,.559*s,.153,0,AL,black,{bevel:.019});
    T.box(.049,.026,.424,.559*s,.175,0,graphite,black,{bevel:.012});
    T.box(.113,.036,.409,.409*s,.181,0,graphite,black,{bevel:.012});
    for(let j=-3;j<=3;j++)T.box(.077,.021,.029,.409*s,.197,.048*j,rubber,poly,{rx:.241});
    for(const a of [-1,1]){
      T.box(.073,.048,.137,.408*s,.165,.258*a,slate,black,{bevel:.013});
      pin(T,.409*s,.191,.255*a,.015,0);
      pin(T,.561*s,.179,.258*a,.018,0);
    }
    T.box(.603,.013,.056,0,.177,.269*s,graphite,black,{bevel:.006,seg:1});
    for(let j=-5;j<=5;j++)T.box(.021,.008,.039,.047*j,.187,.269*s,brass,poly,{ry:.429});
    // Milled recesses containing the light guides.
    T.push(0,0,0,s>0?0:Math.PI);
    T.box(.731,.073,.032,0,.091,.349,0x0d171f,black,{bevel:.014});
    T.box(.995,.017,.024,0,.021,.352,AL,black);
    for(const a of [-1,1])T.box(.103,.097,.049,.409*a,.08,.344,slate,black,{bevel:.012});
    T.pop();
  }
  // Med injector, twin shield canisters, foam retainers, a field dressing.
  for(const s of [-1,1]){
    const x=.378*s;
    K.cyl(.083,.083,.438,x,.253,0,0x2680b0,poly,{rx:H});
    for(const z of [-.219,-.166,.166,.219])K.cyl(.089,.089,.019,x,.253,z,AL,black,{rx:H});
    K.box(.122,.032,.081,x,.328,0,enamel,poly,{bevel:.01});
    K.box(.105,.009,.029,x,.345,0,0x1c425b,poly);
  }
  K.box(.439,.139,.314,0,.25,.079,0xc54025,poly,{bevel:.038});
  for(const a of [-1,1])K.box(.034,.036,.291,.144*a,.311,.079,graphite,poly,{bevel:.012});
  K.box(.145,.009,.043,0,.32,.079,enamel,poly);K.box(.044,.009,.144,0,.32,.079,enamel,poly);
  K.cyl(.054,.054,.394,0,.254,-.169,0x67b497,poly,{rz:H});
  for(const s of [-1,1])K.cyl(.058,.058,.077,.148*s,.254,-.169,enamel,poly,{rz:H});
  return {body:B.build(),cover:T.build(),catches:C.build(),kit:K.build(),shadow:shadow()};
}

function trim(M,t){
  const T=new GeoBuilder(M),L=new GeoBuilder(M),F=new GeoBuilder(M);
  const color=coats[t],dot='glow:'+TIERS[t].color.slice(1)+':2.6';
  for(const s of [-1,1]){
    T.box(.18,.127,.735,.405*s,.065,0,color,poly,{bevel:.027});
    T.box(.176,.057,.644,.405*s,.153,0,color,poly,{bevel:.021});
    T.box(.024,.073,.505,.624*s,.084,0,color,poly,{bevel:.011});
    L.box(.028,.019,.321,.626*s,.095,0,0,dot);
    L.box(.021,.014,.313,.331*s,.181,0,0,dot);
    L.box(.446,.014,.017,-.029*s,.083,.368*s,0,dot);
    for(let j=0;j<t;j++)L.box(.014,.026,.018,(.229+j*.031)*s,.084,.368*s,0,dot,{rz:-.215});
  }
  // One material in the distance, including the silhouette of the bumpers.
  F.box(1.201,.33,.684,0,.183,0,graphite,'paint',{grad:.56});
  F.box(1.214,.157,.689,0,.419,0,enamel,'paint',{bevel:.036});
  for(const s of [-1,1]){
    F.box(.213,.178,.703,.396*s,.425,0,color,'paint');
    F.box(.107,.463,.716,.573*s,.254,0,slate,'paint');
    F.box(.716,.051,.022,0,.389,.352*s,color,'paint');
    F.box(.471,.149,.031,0,.226,.352*s,AL,'paint');
  }
  const paint=T.build(),light=L.build(),m=plate(t);
  paint.add(ID(m,.516,0,.214,0,-H));
  const labels=new THREE.Group();
  labels.add(ID(m,.506,0,.22,.393),ID(m,.506,0,.22,-.393,0,Math.PI));
  return {paint,light,labels,far:F.build()};
}

export function prepareCase(M){shared??=shell(M)}
export function recoveryCase(M,t){
  prepareCase(M);
  const grade=tiers[t]??=trim(M,t);
  const mesh=new THREE.Group(),near=new THREE.Group(),hinge=new THREE.Group(),latch=shared.catches.clone();
  const far=grade.far.clone(),kit=shared.kit.clone(),light=grade.light.clone();
  const cover=shared.cover.clone();cover.add(grade.paint.clone(),light);
  latch.position.set(0,.155,.422);
  hinge.position.set(0,.346,-.364);
  cover.position.z=.364;hinge.add(cover);
  near.add(shared.body.clone(),grade.labels.clone(),latch,hinge,kit,shared.shadow.clone());
  mesh.add(near,far);far.visible=false;
  mesh.userData.noMap=true;
  return {mesh,near,far,kit,hinge,latch,light,tier:t};
}

const smooth=(a,b,v)=>{const k=Math.min(1,Math.max(0,(v-a)/(b-a)));return k*k*(3-2*k)};
export function animateCase(b,dt,P){
  b.age+=dt;
  if(b.age<0)return;
  const obj=b.mesh,range=(P.x-b.x)**2+(P.z-b.z)**2;
  obj.visible=range<110*110;
  if(!obj.visible)return;
  const near=b.near.visible=range<(b.near.visible?23:19)**2;
  b.far.visible=!near&&!b.empty;
  if(b.age<.77||!b.seated){
    const t=b.age;
    const lift=.322*(1-smooth(0,.282,t));
    const impact=Math.max(0,t-.273);
    obj.position.y=b.y+lift+.048*Math.exp(-10*impact)*Math.abs(Math.sin(23*impact));
    obj.rotation.x=b.rx+.114*(1-smooth(.05,.3,t))-.049*Math.sin(28*impact)*Math.exp(-8*impact);
    obj.rotation.z=b.rz-.091*(1-smooth(.018,.317,t))+.033*Math.sin(25*impact)*Math.exp(-8*impact);
    b.seated=t>=.76;
  }
  if(!near)return;
  if(b.empty){
    b.openT=Math.min(.87,b.openT+dt);
    const t=b.openT;
    b.latch.rotation.x=1.52*smooth(0,.187,t)-.167*smooth(.3,.49,t);
    b.hinge.rotation.x=-1.92*smooth(.098,.543,t)+.163*smooth(.542,.774,t);
    b.light.visible=false;
    b.kit.visible=t<.68;
    b.kit.scale.setScalar(1-.964*smooth(.453,.696,t));
    b.kit.position.y=.251*smooth(.302,.682,t);
  }
}
