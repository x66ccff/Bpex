import {coal,black,gun,iron,ivory,copper} from './kit.js';
const pi=Math.PI;
const web=[0x574e45,0x46463c,0x465e55];
const twill=[0x4b4949,0x454643,0x394449];
const shell=[0xc6bba9,0x516265,0xc7d1cc];
function soften(geo,other,alpha) {
  const {position:p,skinIndex:b,skinWeight:w}=geo.attributes;
  for(let i=0;i<p.count;i++){
    const a=alpha(p.getY(i)*1000,p.getZ(i)*1000);
    if(a>0){b.setY(i,other);w.setX(i,1-a);w.setY(i,a)}
  }
}
const sat=x=>Math.max(0,Math.min(1,x));
export function belt(k,id){
  const {P,A,F,G,team,B,wrap,box,disc,hinge,patch,tube,light}=k;
  wrap([[-166,112,83,98,.39],[-106,172,110,123,.76],[-63,188,132,139],
    [-27,181,132,137],[-14,178,132,129,.52],[34,147,114,123],[66,135,96,91]],twill[id],F,22,.78,
    (x,y,z,c,a)=>[x,y+13*Math.cos(a)+19*Math.abs(Math.sin(a)),z,c]);
  wrap([[-21,186,125,140,.75],[-16,196,137,147],[30,188,134,146],[39,171,124,128,.62]],web[id],F,22,.74,
    (x,y,z,c,a)=>[x,y+11*Math.sin(2*a)-10*Math.cos(a),z,c]);
  for(const s of [-1,1]){
    B.push(s*.105,-.015,-.118,-s*.34,0,s*.09);
    const wide=s<0&&id!==1,w=wide?88:69;
    box(w,wide?96:73,62,0,-24,0,web[id],F,10);
    box(w+4,37,21,0,9,-25,coal,F,6);
    for (let n=0;n<2;n++)box(15,47,5,-w*.255+n*w*.51,-14,-33,gun,F,1.6);
    if(wide)patch(id===2?3:7,46,22,0,8,-36);
    else {
      box(26,26,14,0,-9,-38,black,A,3);
      box(16,8,6,0,-8,-45,P.accent,A,1.8);
    }
    B.pop();
    box(94,117,63,s*104,-22,123,web[id],F,13,{ry:s*.256});
    box(99,31,38,s*109,9,141,coal,F,8,{ry:s*.256});
    if(id===0)tube([[s*87,30,-134],[s*152,19,-102],[s*186,-73,-57],[s*195,-118,-28],[s*210,-141,21]],8,s>0?copper:gun,F);
  }
  box(92,54,24,1,-2,-141,iron,A,6);
  box(73,42,13,1,-2,-155,coal,A,4);
  for(let i=0;i<3;i++)box(7,31,4,-14+i*15,-2,-163,i?gun:P.accent,A,1,{rz:-.27});
  light(box(22,5,4,0,-24,-158,team,G),2);
  box(118,55,61,0,2,137,P.armor2,A,8);
}
export function pant(k,id,s){
  const {P,A,F,G,team,B,wrap,box,disc,hinge,patch,tube,light,panel}=k;
  const soft=web[id],scout=id===1;
  const leg=wrap([[-478,18,16,16,.44],[-441,60,59,58,.42],[-402,72,69,73],[-371,76,76,75,.74],
    [-354,82,83,81],[-345,76,76,78,.71],[-328,85,87,88],[-307,88,93,88],
    [-282,84,83,81,.67],[-252,88,85,87],[-229,96,92,94],[-209,89,86,91,.8],
    [-177,98,99,96],[-125,102,106,107],[-44,103,107,115,.59],[17,91,98,111],[55,51,54,55,.33]],
    twill[id],F,18,.852,(x,y,z,v,a,t)=>[x+3*s,y+7*Math.sin(a*2.1+17*t),z-3.4*Math.sin(4*a+14*t),v*(1-.17*Math.cos(5*a+12*t))]);
  soften(leg,1,y=>.73*sat((y-819)/157));
  for(let j=0;j<2;j++){
    const y=j?-252:-102,r=j?90:104;
    wrap([[y-16,r,r,r,.43],[y-13,r+6,r+7,r+7],[y+14,r+6,r+7,r+7],[y+18,r,r,r,.7]],coal,F,16,.79,
      (x,y,z,v,a)=>[x,y+14*s*Math.sin(a)+3*Math.cos(a),z,v]);
    box(43,31,14,-s*12,y,-r-5,gun,A,2);
    box(31,21,9,-s*12,y,-r-14,black,F,2);
    box(8,23,7,-s*12,y,-r-19,j===id?P.accent:iron,A,1);
  }
  if(s<0&&id!==2) {
    B.push(s*.098,-.177,-.035,-s*1.11,.077,s*.13);
    const top=[[-48,89],[53,80],[65,-31],[30,-78],[-35,-71],[-57,-24]];
    panel(top,48,0,0,0,gun,A,4);
    panel(top,22,0,3,-23,P.armor,A,4,{sx:.84,sy:.89});
    patch(id?6:0,63,31,1,8,-35);
    box(65,7,9,0,-22,-33,P.accent,A,2);
    for(let i of [-32,33])hinge(i,50,-34);
    B.pop();
  } else if(id===0) {
    // Thigh scabbard with a retention tab and exposed grip.
    B.push(.113,-.18,.019,-1.38,.217);
    box(95,159,67,0,-14,0,black,F,15);
    box(55,129,47,9,-3,-25,gun,A,7);
    box(39,93,41,9,76,-10,coal,A,7);
    for(let i=0;i<5;i++)box(43,6,44,9,57+12*i,-10,i===2?P.accent:gun,A,1.6);
    box(82,21,66,0,6,-18,web[0],F,3);
    B.pop();
  } else {
    B.push(s*.104,-.164,-.033,-s*1.08,0,s*.171);
    box(131,159,76,0,0,0,soft,F,13);
    box(139,61,38,0,47,-26,id===1?coal:ivory,F,10);
    for(const t of [-1,1]){
      box(17,117,10,t*43,5,-43,gun,F,3);
      box(24,26,14,t*43,12,-48,black,A,3);
      box(17,11,5,t*43,13,-56,P.accent,A,1.3);
    }
    patch(id===1?6:3,52,28,0,45,-47);
    if(id===2&&s===1)for(const x of [-18,14]){
      disc(14,74,x,-34,-43,ivory,A,{rx:0});
      disc(15,15,x,-3,-43,P.accent,A,{rx:0});
      disc(11,12,x,10,-43,gun,A,{rx:0});
    }
    B.pop();
  }
  if(scout) {
    // Split cloth tails follow the pelvis at the top and trailing leg below.
    const flap=wrap([[-398,77,6,7,.68,156],[-378,84,9,9,1,157],
      [-348,85,10,9,.87,152],[-272,89,12,10,1,143],[-100,95,9,9,1,129],[35,81,10,12,.45,122]],soft,F,16,.61,
      (x,y,z,v,a,t)=>[x+s*(19-6*t),y-s*x*(.49-.45*t),z+13*Math.cos(x*.073+2*t),v*(.9+.13*Math.cos(x*.088))]);
    soften(flap,1,y=>.13+.87*sat((y-617)/318));
  }
}

// Shin guard follows the tibia. Soft fabric above it also follows the thigh
// to keep the joint closed through the deepest part of the run.
export function shin(k,id,s){
  const {P,A,F,G,team,B,wrap,box,disc,oval,hinge,patch,tube,light,panel}=k;
  const slim=id===1;
  const calf=wrap([[-414,43,50,42,.73],[-360,60,62,61],[-318,58,59,60,.73],[-302,66,68,72],
    [-244,69,72,77],[-217,65,60,80,.62],[-190,71,63,84],[-138,78,71,93],[-109,78,76,89,.76],
    [-73,78,75,81],[-42,74,78,69],[22,70,67,62],[61,35,39,38,.5],[78,1,3,2]],
    twill[id],F,16,.89,(x,y,z,v,a,t)=>[x,y+4*Math.sin(3*a+24*t),z,v]);
  soften(calf,s<0?14:17,y=>.73*sat((y-467)/96));
  for (let j=0;j<2;j++){
    const y=j?-112:-11;
    wrap([[y-15,76,76,81,.64],[y-11,84,79,91],[y+12,83,79,91],[y+16,76,76,81,.72]],black,F,16,.831);
  }
  const edge=slim?52:60;
  B.push(s*.003,-.006,-.074,0,-.09,-s*.058);
  panel([[-edge,31],[-42,65],[35,69],[edge,32],[edge-3,-30],[30,-77],[-23,-77],[-edge,-29]],
    46,0,0,0,coal,F,6.4);
  const plate=id===0?[[-49,38],[-24,52],[39,52],[56,21],[43,-27],[7,-63],[-18,-61],[-47,-25]]
    :id===1?[[-36,50],[5,59],[45,26],[39,-13],[2,-64],[-34,-30]]
    :[[-53,27],[-31,51],[33,51],[53,24],[47,-22],[19,-54],[-19,-54],[-49,-19]];
  panel(plate,29,0,0,-24,id?P.armor:s>0?gun:ivory,A,5);
  panel(plate,13,0,-2,-37,id===1?coal:gun,A,3.5,{sx:.68,sy:.58});
  for(let j=0;j<3;j++)box(52-j*6,6,8,0,13-j*13,-43,j===0?P.accent:black,A,1.4);
  for(const t of [-1,1])hinge(33*t,31,-38,4.5);
  B.pop();
  disc(32,23,75*s,-9,1,gun,A,{rx:0,rz:pi/2});
  disc(21,7,88*s,-9,1,coal,A,{rx:0,rz:pi/2});
  disc(10,9,91*s,-9,1,P.accent,A,{rx:0,rz:pi/2,seg:6});
  if(!slim) {
    panel([[-46,73],[40,74],[52,14],[31,-93],[-24,-104],[-43,-34]],24,0,-171,-69,
      id===2?P.armor:gun,A,4,{rx:.066});
    box(25,108,15,0,-175,-82,id===2?gun:P.armor,A,3,{rx:.066});
    box(27,14,15,0,-131,-86,P.accent,A,2);
    if(id===0)tube([[s*78,-23,-12],[s*85,-97,-11],[s*79,-201,-18],[s*61,-304,7]],9,iron,A);
  } else {
    for(let i=0;i<3;i++)wrap([[-177-i*38,68,72,85,.6],[-152-i*38,78,76,92],[-142-i*38,71,74,87]],
      i===1?web[1]:coal,F,14,.85,(x,y,z,v,a)=>[x,y+16*Math.sin(a)*s,z,v]);
  }
  // Heel pull tab, gaiter and ratchet straps.
  wrap([[-411,63,69,68,.66],[-374,74,79,73],[-356,70,78,76,.8],[-316,74,75,79],
    [-289,75,76,77],[-279,71,70,72,.5]],P.boot,F,18,.78);
  for (let i=0;i<2;i++){
    const y=-315-i*45;
    wrap([[y-12,74,79,82,.69],[y-9,78,84,82],[y+10,77,84,82],[y+12,74,81,82,.74]],i?coal:web[id],F,16,.77);
    box(43,22,13,s*29,y,-81,gun,A,3.1,{ry:-s*.34});
    box(27,14,6,s*29,y,-90,i?iron:P.accent,A,1.2,{ry:-s*.34});
  }
}
export function boot(k,id,s){
  const {P,A,F,B,wrap,box,tube,disc,panel}=k;
  // The footprint rolls up at the caps around the same toe and heel pivots as the gait.
  const curve=(x,y,z,v,a,t)=>{
    const heel=Math.max(0,z-42),toe=Math.max(0,-z-161);
    return [x+s*Math.min(8,Math.max(0,(-z-70)*.067)),y+.013*toe*toe+.006*heel*heel,z,v];
  };
  wrap([[-85,61,180,71,.65],[-81,71,195,77,.69],[-66,76,198,82],[-57,75,199,81],
    [-51,72,189,79,.59]],0x191c21,A,22,.61,curve);
  box(102,15,220,0,-76,-51,black,A,4);
  wrap([[-63,75,193,79,.8],[-58,78,201,83],[-48,76,195,82],[-41,71,185,77,.74]],
    id===0?gun:id===1?0x6f6553:0x98a6a4,A,22,.63,curve);
  wrap([[-52,73,185,73,.58],[-39,76,192,72],[-21,73,185,74],[-13,68,169,72],
    [-2,66,148,70],[13,64,117,69],[43,65,83,72],[78,62,67,66],[89,33,44,40,.42]],P.boot,F,24,.71,curve);
  wrap([[-45,75,74,29,.63,-122],[-32,76,79,38,1,-122],[-19,71,70,37,1,-119],
    [-8,62,61,31,1,-112],[-3,42,47,26,.75,-111]],id===0?gun:coal,A,16,.69,curve);
  for(let j=0;j<4;j++){
    box(84-j*4,11,12,0,2+j*13,-131+j*15,web[id],F,2.4,{rx:-.66,rz:j%2?.093:-.093});
  }
  for (let j=0;j<6;j++)box(19,21,16,s*(j<4?70:65),-63,-140+j*37,black,A,2,{rx:.26});
  tube([[s*53,-22,-139],[s*68,-8,-89],[s*71,7,-48],[s*66,24,25],[s*51,46,60]],6,id===1?web[1]:P.accent,F);
  disc(23,9,s*66,4,-3,gun,A,{rx:0,rz:pi/2});
  disc(13,7,s*73,4,-3,coal,A,{rx:0,rz:pi/2,seg:7});
  box(32,52,13,0,62,72,P.accent,F,3,{rx:.14});
}
