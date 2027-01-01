// Recovery capsule. Four grades share a shell, hinges, fittings and markings.
// Only the painted inserts, light guides and the small level plate vary.
import * as THREE from 'three';
import {GeoBuilder} from '../world/geo.js';
import {enamel as chippedPaint} from '../world/perforation.js';
import {assemble} from '../world/assemblies.js';
import {traceSurface,poseSheet,removeBox} from '../world/collision.js';
import {TIERS} from './defs.js';
const AL=0x88939c,enamel=0xd8d6c6,rubber=0x161c22,graphite=0x31404b,slate=0x59676e,brass=0xe8a641;
const H=Math.PI*.5,coats=[0x42535d,0xcdd5d6,0x1974ce,0x8541cd,0xc82923];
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
  const band=TIERS[tier]?.color||'#889ba4';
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
  if(!tier){
    // The segmented field display remains legible once the lid falls shut.
    ink('#10181e',[13,13,742,230]);
    ink('#98a9af',[28,27,201,202]);
    ink('#202932',[47,49,163,158]);ink('#c9d0cd',[66,110,126,37]);
    word('EMPTY',251,152,117,'#d9dfdc');
    for(let x=255;x<651;x+=38){
      g.save();g.translate(x,178);g.transform(1,0,-.42,1,0,0);
      ink('#69797f',[0,0,19,30]);g.restore();
    }
    for(let j=0;j<4;j++)ink('#53666f',[681,37+j*48,47,28]);
  }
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
  o.userData.screen=true;o.receiveShadow=true;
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
  const base=new GeoBuilder(M),T=new GeoBuilder(M),clips=[new GeoBuilder(M),new GeoBuilder(M)],K=new GeoBuilder(M),med=new GeoBuilder(M);
  const sides=Array.from({length:4},()=>new GeoBuilder(M));
  let B=base;
  // Floating inner tray, ribbed lining and impact-absorbing runners.
  B.box(1.212,.125,.661,0,.104,0,graphite,black,{bevel:.047,grad:.55});
  B.box(1.15,.049,.602,0,.17,0,rubber,poly,{bevel:.012});
  for(let j=-12;j<=12;j++)B.box(.021,.014,.544,j*.043,.198,0,0x272e31,poly);
  for(const s of [-1,1]){
    B=base;
    B.box(.136,.079,.697,s*.464,.043,0,rubber,poly,{bevel:.021});
    B.box(.116,.034,.706,s*.464,.072,0,slate,black,{bevel:.012});
    B=sides[s>0?1:3];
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
    B=sides[s>0?0:2];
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
        const C=clips[side>0?1:0];C.push(.409*side,0,0);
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
  med.box(.439,.139,.314,0,.25,.079,0xc54025,poly,{bevel:.038});
  for(const a of [-1,1])med.box(.034,.036,.291,.144*a,.311,.079,graphite,poly,{bevel:.012});
  med.box(.145,.009,.043,0,.32,.079,enamel,poly);med.box(.044,.009,.144,0,.32,.079,enamel,poly);
  med.cyl(.054,.054,.394,0,.254,-.169,0x67b497,poly,{rz:H});
  for(const s of [-1,1])med.cyl(.058,.058,.077,.148*s,.254,-.169,enamel,poly,{rz:H});
  const kit=new THREE.Group();
  kit.add(med.build(),K.build());
  const tray=base.build(),walls=sides.map(s=>s.build());
  const combined=new GeoBuilder(M);
  for(const group of [tray,...walls])group.traverse(m=>{
    if(m.isMesh)combined.add(m.geometry,m.material,0xffffff,0,0,0,{keepColor:true});
  });
  const catches=new THREE.Group();
  catches.add(...clips.map(c=>c.build()));
  // The collision mesh shares the hinge opening. A shot through the
  // gap can hit the liner, inside of a rail or open air beyond the case.
  const liner=new GeoBuilder(M),lid=new GeoBuilder(M);
  liner.box(1.206,.182,.664,0,.114,0,0,black);
  lid.box(1.239,.188,.733,0,.075,0,0,black);
  lid.box(1.06,.037,.533,0,-.027,0,0,black);
  lid.box(.61,.025,.47,0,.183,0,0,black);
  lid.box(.548,.021,.218,0,.203,0,0,black);
  for(const side of [-1,1]){
    liner.box(1.232,.266,.128,0,.216,side*.329,0,black);
    liner.box(.109,.266,.592,side*.572,.216,0,0,black);
    lid.box(.184,.044,.723,side*.408,.175,0,0,black);
  }
  const shell=liner.build().children[0].geometry,cap=lid.build().children[0].geometry;
  const scar=new THREE.Mesh(new THREE.PlaneGeometry(.214,.214),
    new THREE.MeshBasicMaterial({map:chippedPaint(),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
  return {shell,cap,tray,walls,body:combined.build(),cover:T.build(),catches,kit,shadow:shadow(),scar};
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
  // Keep the silhouette, plate, canisters and folded lid consistent
  // across detail levels. Fine screws and knurling only run up close.
  const base=new GeoBuilder(M),back=new GeoBuilder(M),kit=new GeoBuilder(M),opened=new GeoBuilder(M);
  function lower(B,split){
    B.box(1.215,.12,.663,0,.103,0,graphite,'paint',{grad:.56});
    B.box(1.154,.041,.609,0,.171,0,rubber,'paint');
    for(const s of [-1,1]){
      B.box(.138,.084,.699,.464*s,.045,0,rubber,'paint');
      if(split)continue;
      B.box(1.202,.249,.069,0,.222,.299*s,graphite,'paint',{grad:.41});
      B.box(1.053,.197,.036,0,.219,.346*s,enamel,'paint');
      B.box(.587,.171,.042,0,.221,.37*s,rubber,'paint');
      B.box(.077,.257,.643,.574*s,.224,0,graphite,'paint');
      B.box(.109,.231,.077,.614*s,.215,0,slate,'paint');
      B.box(.046,.112,.463,.683*s,.229,0,rubber,'paint');
      B.box(.067,.036,.312,.713*s,.237,0,graphite,'paint');
      for(const sign of [-1,1]){
        B.box(.143,.272,.162,.57*sign,.179,.303*s,slate,'paint');
        B.box(.069,.194,.021,.571*sign,.192,.387*s,graphite,'paint');
        B.box(.102,.179,.059,.411*sign,.234,.373*s,graphite,'paint');
        B.box(.099,.13,.046,.409*sign,.226,.39*s,rubber,'paint');
      }
    }
  }
  if(t){lower(F,false);lower(back,false);lower(base,true)}
  for(const top of t?[F,opened]:[opened]){
    const y=top===F?.346:0,z=top===F?0:.364;
    top.box(1.215,.139,.71,0,.072+y,z,graphite,'paint',{bevel:.019});
    top.box(1.087,.082,.677,0,.132+y,z,enamel,'paint');
    top.box(.613,.051,.454,0,.174+y,z,slate,'paint');
    for(const s of [-1,1]){
      top.box(.174,.178,.735,.405*s,.078+y,z,color,'paint');
      top.box(.127,.161,.739,.554*s,.083+y,z,slate,'paint');
      top.box(.439,.025,.023,0,.081+y,z+.366*s,color,'paint');
      if(top===F){
        top.box(.085,.174,.047,.408*s,.236,.413,AL,'paint');
        top.box(.047,.071,.023,.408*s,.234,.435,0xef922b,'paint');
      }
    }
  }
  opened.box(1.056,.035,.529,0,-.015,.364,graphite,'paint');
  for(let i=-6;i<=6;i++)opened.box(.041,.019,.457,.075*i,-.036,.364,slate,'paint');
  const paint=T.build(),fold=opened.build(),m=plate(t);
  if(!t)return {paint,fold,m};
  for(const s of [-1,1]){
    kit.cyl(.084,.084,.442,.38*s,.253,0,0x2876b5,'paint',{rx:H,seg:8});
    for(const z of [-.218,.218])kit.cyl(.089,.089,.023,.38*s,.253,z,AL,'paint',{rx:H,seg:8});
    kit.box(.035,.036,.289,.143*s,.313,.078,graphite,'paint');
  }
  kit.box(.439,.141,.313,0,.248,.081,0xc54025,'paint',{bevel:.031});
  kit.box(.138,.011,.041,0,.323,.079,enamel,'paint');
  kit.box(.043,.011,.141,0,.323,.079,enamel,'paint');
  const light=L.build();light.userData.caseLED=true;
  paint.add(ID(m,.516,0,.214,0,-H));
  const labels=new THREE.Group();
  labels.add(ID(m,.506,0,.22,.393),ID(m,.506,0,.22,-.393,0,Math.PI));
  const whole=F.build(),empty=back.build();
  whole.add(labels.clone(),ID(m,.516,0,.56,0,-H));
  empty.add(labels.clone());
  return {paint,light,labels,far:whole,base:base.build(),back:empty,small:kit.build(),fold};
}

export function prepareCase(M){shared??=shell(M)}
export function recoveryCase(M,t){
  prepareCase(M);
  const grade=tiers[t]??=trim(M,t);shared.off??=trim(M,0);
  const mesh=new THREE.Group(),near=new THREE.Group(),hinge=new THREE.Group(),latch=shared.catches.clone();
  const far=grade.far.clone(),kit=shared.kit.clone(),light=grade.light.clone();
  const cover=shared.cover.clone();cover.add(grade.paint.clone(),light);
  latch.position.set(0,.155,.422);
  hinge.position.set(0,.346,-.364);
  cover.position.z=.364;hinge.add(cover);
  const body=shared.body.clone(),labels=grade.labels.clone();
  const pad=shared.shadow.clone();near.add(body,labels,latch,hinge,kit,pad);
  const low=new THREE.Group(),back=grade.back.clone(),small=grade.small.clone(),fold=grade.fold.clone();
  const tray=grade.base.clone();
  fold.position.copy(hinge.position);low.add(tray,back,small,fold);
  mesh.add(near,far,low);low.visible=far.visible=false;
  mesh.userData.noMap=true;
  return {mesh,pad,near,far,low,back,small,fold,tray,body,labels,cover,kit,hinge,latch,light,tier:t};
}

const smooth=(a,b,v)=>{const k=Math.min(1,Math.max(0,(v-a)/(b-a)));return k*k*(3-2*k)};
// Each piece keeps the same tier geometry until its kit is gone. Switch
// instances, including any loose panels, without repainting other boxes.
function powerDown(b){
  b.cleared=true;
  const grade=tiers[b.tier],off=shared.off;
  const unlit=o=>{
    if(o.userData.screen)o.material=off.m;
    if(o.userData.caseLED)o.visible=false;
    if(o.geometry===grade.paint.children[0].geometry)o.geometry=off.paint.children[0].geometry;
    if(o.geometry===grade.fold.children[0].geometry)o.geometry=off.fold.children[0].geometry;
  };
  b.mesh.traverse(unlit);
  for(const mesh of b.loose||[])mesh.traverse(unlit);
  b.loose=null;
}
export function animateCase(b,dt,P){
  b.age+=dt;
  if(b.age<0)return;
  const obj=b.mesh,range=(P.x-b.x)**2+(P.z-b.z)**2;
  const near=b.near.visible=range<((b.near.visible?23:19)*(1+.557*(P.ads||0)))**2;
  obj.visible=true;
  b.far.visible=!near&&!b.empty&&!b.lidOff&&!b.rattle;
  b.low.visible=!near&&!b.far.visible;
  b.back.visible=!b.shattered;b.fold.visible=!b.lidOff;b.tray.visible=!!b.shattered;
  b.small.visible=!b.empty;
  if(b.flight||b.deck){
    obj.scale.setScalar(1);
  }else if(b.age<.77||!b.seated){
    const t=b.bump!=null?.273+(b.bump+=dt):b.age;
    const lift=.017*(1-smooth(.087,.281,t))+.084*Math.sin(Math.PI*smooth(0,.24,t));
    const unfold=smooth(0,.178,t);
    obj.scale.set(.904+.096*unfold,.782+.218*unfold,.91+.09*unfold);
    const impact=Math.max(0,t-.273);
    obj.position.y=b.y+lift+.048*Math.exp(-10*impact)*Math.abs(Math.sin(23*impact));
    obj.rotation.x=b.rx+.062*(1-smooth(.05,.3,t))-.049*Math.sin(28*impact)*Math.exp(-8*impact);
    obj.rotation.z=b.rz-.042*(1-smooth(.018,.317,t))+.033*Math.sin(25*impact)*Math.exp(-8*impact);
    b.seated=t>=.76;
  }
  let angle=0;
  if(b.rattle){
    const steps=Math.max(1,Math.ceil(dt*117)),step=dt/steps;
    for(let j=0;j<steps;j++){
      b.swing+=(-183*b.sway-13.2*b.swing)*step;
      b.sway=Math.max(-.397,Math.min(b.empty?.301:.012,b.sway+step*b.swing));
    }
    if(Math.abs(b.sway)+Math.abs(b.swing)<.002){b.sway=b.swing=b.rattle=0}
    b.latch.rotation.x=-b.sway*1.49;
  }
  if(b.empty){
    b.openT=Math.min(.99,b.openT+dt);
    const t=b.openT;
    if(!b.cleared&&t>=.922)powerDown(b);
    b.latch.rotation.x=1.52*smooth(0,.187,t)-.167*smooth(.3,.49,t);
    angle=-1.92*smooth(.098,.543,t)+.163*smooth(.542,.774,t);
    b.light.visible=false;
    // Lift over the rim first. The dressing and canisters then travel
    // separately toward the belt on the side the pickup came from.
    b.kit.visible=t<.941;
    if(b.kit.visible&&t>.427){
      if(!b.draw){
        const x=P.x-b.x,z=P.z-b.z,c=Math.cos(b.ry),s=Math.sin(b.ry),k=.66/Math.max(.83,Math.hypot(x,z));
        b.draw=[k*(c*x-s*z),k*(c*z+s*x)];
      }
      for(let i=0;i<2;i++){
        const a=b.kit.children[i],v=(t-.427-i*.163)/.351;
        if(v<0)continue;
        a.visible=v<1;
        const pull=smooth(.25,1,v),size=1-.96*smooth(.454,1,v);
        a.scale.setScalar(size);
        a.position.set(b.draw[0]*pull,.336*smooth(0,.736,v)+.235*(1-size)+.108*pull,b.draw[1]*pull);
        a.rotation.set(-.274*pull,0,(i?-.208:.27)*pull);
      }
    }
  }
  if(b.closeT!==undefined&&!b.lidOff){
    if(b.closeT<.618){b.closeT+=dt;b.adjust=true}
    const t=b.closeT,h=smooth(0,.318,t);
    const bump=Math.max(0,t-.318);
    angle=angle*(1-h)-.198*h-.109*Math.abs(Math.sin(23*bump))*Math.exp(-10*bump);
    b.latch.rotation.x*=1-.67*h;
  }
  b.hinge.rotation.x=angle+(b.sway||0)-(b.wear||0)*smooth(.05,.6,b.openT)*(1-smooth(0,.3,b.closeT||0));
  b.hinge.rotation.z=(b.twist||0)*smooth(.046,.6,b.openT);
  b.fold.rotation.copy(b.hinge.rotation);
}

// The lid and tray have independent hit surfaces. Neither is a movement
// obstacle and a pickup ray can ignore the case it is trying to reach.
const vector=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const axisY=vector(0,1);
const quat=()=>new THREE.Quaternion();
function shellPiece(b,source,world,j,local,dims){
  const mesh=source.clone(),basis=world.clone();
  const yaw=j===4?0:j*H;
  const rot=quat().setFromAxisAngle(axisY,yaw),turn=quat().setFromAxisAngle(axisY,b.ry);
  const orient=quat();
  basis.decompose(vector(),orient,vector());orient.multiply(rot);
  const neutral=turn.clone().multiply(rot);
  const origin=local.applyMatrix4(world);
  const outward=j===4?vector(0,0,-1).applyQuaternion(turn):vector(0,0,1).applyQuaternion(neutral);
  mesh.matrixAutoUpdate=false;mesh.matrix.copy(world);mesh.visible=true;
  mesh.updateMatrixWorld(true);
  b.mesh.parent.add(mesh);
  if(!b.cleared)(b.loose??=[]).push(mesh);
  return {j,mesh,origin,basis,orient,outward,dims,compact:true,pickup:b,neutral};
}
function releaseCase(b,lid){
  b.mesh.updateMatrixWorld(true);
  if(lid){
    const top=shellPiece(b,b.cover,b.cover.matrixWorld,4,vector(0,.087,0),vector(1.257,.197,.743));
    const clips=b.latch.children.map((child,i)=>{
      const s=shellPiece(b,child,child.matrixWorld,0,vector(i?.409:-.409,.084,.018),vector(.086,.169,.052));
      s.pin=i?1:-1;
      return s;
    });
    b.hinge.visible=b.latch.visible=false;b.lidOff=true;
    b.far.visible=false;b.low.visible=!b.near.visible;b.fold.visible=false;
    return [top,...clips];
  }
  b.body.visible=b.labels.visible=b.back.visible=false;b.shattered=true;
  b.near.add(shared.tray.clone());
  const walls=[];
  for(let j=0;j<4;j++){
    const side=!!(j%2),y=j*H,d=side?.618:.357;
    const s=shellPiece(b,shared.walls[j],b.mesh.matrixWorld,j,
      vector(Math.sin(y)*d,.204,Math.cos(y)*d),vector(side?.727:1.238,.306,side?.154:.117));
    if(!side)s.mesh.add(b.labels.children[j/2].clone());
    for(const hole of b.dents||[])if(hole.userData.face===j)s.mesh.add(hole);
    walls.push(s);
  }
  b.dents=null;
  return walls;
}
function casing(b,top){
  const node=top?b.cover:b.mesh;
  const geo=(top?shared.cap:shared.shell).clone();
  const start=geo.attributes.position.array.slice();
  const block=assemble('recovery',()=>traceSurface(geo.applyMatrix4(node.matrixWorld),'metal',true));
  const f=block.frame;
  f.center=f.bounds.getCenter(vector());f.size=f.bounds.getSize(vector());
  f.mat='steel';f.hp=top?52:98;f.blast=top?.17:.324;
  f.pickup=b;f.releaseCase=()=>releaseCase(b,top);f.top=top;
  f.jolt=(hit,dir)=>{
    const inv=node.matrixWorld.clone().invert(),p=hit.clone().applyMatrix4(inv);
    if(!b.lidOff){
      b.rattle=1;
      b.sway??=0;
      const facing=dir?dir.x*Math.sin(b.ry)+dir.z*Math.cos(b.ry):-1;
      const kick=b.empty?(top?5.88:3.899):(top?2.34:1.08);
      b.swing=(b.swing||0)*.21+(facing>0&&b.empty?1:-1)*kick;
      b.wear=Math.min(.317,(b.wear||0)+(top?.079:.043));
      b.twist=Math.max(-.088,Math.min(.088,(b.twist||0)-p.x*.137));
    }
    const n=block.contact.clone().transformDirection(inv);
    if(n.lengthSq()<.9)return;
    const hole=shared.scar.clone();
    hole.quaternion.setFromUnitVectors(vector(0,0,1),n);
    hole.rotateZ(Math.random()*6.283);
    // Bring cut metal just outside the light guides and printed plates.
    if(top){
      if(n.y>.9)p.y=Math.abs(p.x)<.269&&Math.abs(p.z)<.11?.215:Math.max(p.y,.177);
      if(Math.abs(n.z)>.9)p.z=n.z*.374;
      b.cover.add(hole);
    }else if(n.y>.9&&p.y<.218){
      // Leave the hole on the bottom even after all four walls tear free.
      p.y=.21;hole.scale.setScalar(1.2);b.near.add(hole);
    }else{
      const side=Math.abs(p.z)<.264||Math.abs(n.x)>.9;
      if(n.z*p.z>.299)p.z=n.z*(Math.abs(p.x)<.29?.394:Math.abs(p.x)>.342?.41:.366);
      if(n.x*p.x>.5)p.x=n.x*.637;
      if(n.y>.9)hole.scale.setScalar(.652);
      hole.userData.face=side?(p.x>0?1:3):(p.z>0?0:2);
      (b.dents??=[]).push(hole);b.body.add(hole);
    }
    hole.position.copy(p).addScaledVector(n,.002);
  };
  return {node,block,start,old:node.matrixWorld.clone()};
}
export function seatCase(b){
  if(b.age<.26||b.fall)return;
  if(b.hull&&b.hull.every(x=>x.block.broken))return;
  if(!b.hull){
    b.mesh.updateMatrixWorld(true);
    const lid=casing(b,true),base=casing(b,false);
    base.block.frame.rests.push(lid.block.frame);
    b.hull=[lid,base];return;
  }
  if(b.seated&&!b.adjust&&!(b.empty&&b.openT<.87)&&!b.buzz&&!b.rattle)return;
  b.mesh.updateMatrixWorld(true);
  for(const a of b.hull){
    if(a.block.broken||a.old.equals(a.node.matrixWorld))continue;
    a.old.copy(a.node.matrixWorld);poseSheet(a.block,a.start,a.old);
  }
  b.adjust=false;b.buzz=b.rattle>0||b.openT>0&&b.openT<.87;
}
export function clearCase(b){
  for(const a of b.hull||[])removeBox(a.block);
}
