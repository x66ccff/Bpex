// Bone-local components of the three suits. Rigid armour sits on the ribcage,
// with layered cloth rings bridging the bending sections at shoulder and waist.
import {coal,black,gun,iron,ivory,copper} from './kit.js';
const pi=Math.PI;
const side=(p,s)=>p.map(([x,y])=>[x*s,y]);
export function torso(k,id){
  const {B,P,A,F,G,team,box,oval,disc,panel,light,wrap,hinge,patch,tube}=k;
  const flight=id===0,scout=id===1, medic=id===2;
  const shell=flight?0xb7b4a7:scout?0x384d53:0xcdd7cf;
  const cloth=flight?0x424044:scout?0x3d4b50:0x435653;
  const trim=flight?0xa44629:scout?0x857157:0x266051;
  const safety=P.name?0xdc462c:P.accent;
  // Under suit, vents on the back and a layered belly panel that compresses as the pelvis bends.
  wrap([[-195,140,110,117,.5],[-150,135,115,108,.83],[-86,127,111,110,.67],
    [-31,137,111,107,.9],[8,146,110,110],[72,164,122,116],[140,177,124,115],
    [184,187,111,115],[215,188,96,106],[242,148,84,99],[261,86,81,90]],
    cloth,F,22,.78,(x,y,z,t,a)=>[x,y+2*Math.sin(a*6),z,t*(.88+.09*Math.cos(a*12))]);
  for(let i=0;i<5;i++){
    const y=i*31-142;
    wrap([[y,135,111,115,.45],[y+7,144,125,123,.86],[y+18,143,127,121,1],[y+33,140,121,116,.62]],i%2?coal:0x303639,F,16,.8);
    panel([[-101,12],[-59,24],[0,20],[59,24],[101,12],[92,3],[21,-9],[-21,-9],[-92,3]],12,0,y,-124,flight?0x48494a:cloth,flight?A:F,2);
    box(68,4,5,0,y+4,-131,i===2?safety:gun,A,1.9);
  }
  // Webbing on the sides follows the vest. The belt and thigh holster
  // stay on the pelvis so they move in opposition to these pockets.
  const tape=medic?0x466659:scout?0x665748:0x686351;
  {
    for(let j=0;j<3;j++){
      const w=164+j*3,h=j*43-122;
      wrap([[h-16,w-11,120,122,.61],[h-12,w,133,136],[h+10,w,133,136],[h+14,w-6,123,128,.64]],j===1?tape:cloth,F,18,.78,
       (x,y,z,v,a)=>[x+2*Math.sin(9*a),y+Math.sin(2*a)*4,z,v]);
      for(let i=-2;i<=2;i++)box(17,30,14,42*i,h,132-2*i*i,i===-2?gun:tape,F,2.1);
    }
  }
  for(const s of [-1,1]){
    // A folded magazine pocket and metal pull tabs on one side, a slim
    // layered panel on the other. Both sit below the elbow arc.
    B.push(s*.149,-.081,s*.017,-s*1.37,-.079,s*.04);
    box(139,143,s>0?41:64,0,0,0,tape,F,14);
    for(const u of [-1,1]){
      const x=u*31,z=s>0?-23:-34;
      box(59,98,27,x,-7,z,cloth,F,9);
      box(62,55,33,x,34,z-3,tape,F,11,{rx:-.12});
      box(19,108,6,x,5,z-18,coal,F,2);
      box(28,31,12,x,-9,z-21,gun,A,3);
      box(18,9,5,x,-6,z-28,u===s?iron:P.accent,A,1.2);
    }
    B.pop();
  }
  // Short, padded collar with piping; the collar remains behind the chin.
  wrap([[193,122,88,90,.65],[213,139,114,121,.86],[235,146,123,129],[271,118,103,116,.91],
    [291,107,103,110,.63],[328,102,96,112],[342,86,87,99,.64]],
    P.cloth2,F,25,.84,(x,y,z,v,a,t)=>[x,y-24*Math.cos(a)+8*Math.cos(a*2+3*t),z,v]);
  for(let i=0;i<4;i++){
    const y=234+i*20,w=151-i*11;
    wrap([[y,w-13,105,116,.43],[y+7,w,130-i*6,127-i*4,1],[y+24,w-9,124-i*7,121-i*4,.72]],
      i===2?trim:cloth,F,28,.92,(x,y,z,v,a,t)=>[x,y+Math.sin(a+.57*i)*12-32*Math.cos(a)+5*Math.sin(3*a+t*2),z,v]);
  }
  if(flight)pilotRig(k);
  else if(scout)scoutRig(k);
  else rescueRig(k);
  // Load-bearing harness and serviceable clasps. Each strap follows the shoulder.
  for(const s of [-1,1]){
    const x=s*(medic?136:131),y=109;
    const color=flight?0x433b32:medic?0x293f3d:0x4f4232;
    const front=scout?-142:-157;
    const ang=.134*s;
    B.push(x*.001,y*.001,front*.001,-.209*s,0,-ang);
    box(43,266,15,0,2,0,color,F,5.7);
    for(const d of [-1,1]) {
      box(2.4,252,3.4,d*17,0,-7.6,0x918062,F,.9);
      for(let n=0;n<8;n++)box(4.7,1.75,2,d*14,20*n-62,-9,0xbaab96,F);
    }
    for(const j of [-1,1]){
      const b=j*72;
      box(54,36,17,0,b,-5,gun,A,3.5);
      box(39,23,9,0,b,-11,black,F,2.2);
      box(35,15,8,0,b+1,-14,color,F,2.2);
      box(53,5.7,5,0,b+1,-17.4,iron,A,1.8);
      box(21,7,4,0,b+1,-20,safety,A,.7);
    }
    if(flight||s===1) {
      for(let j=0;j<3;j++)box(41,17,8,0,25*j-23,-9,j===1?trim:0x5c564f,F,2);
    }
    B.pop();
    // Personal affiliation lights use the same code on front and back.
    if(P.name){
      box(52,99,16,s*113,177,-151,0xe64527,F,4.6,{rz:-s*.26,ry:-s*.29});
      box(41,17,8,s*115,209,-162,0xffb152,A,2,{rz:-s*.26,ry:-s*.29});
    }
    box(47,20,15,s*82,158,-156,coal,A,5);
    light(box(45,12,6,s*82,160,-166,team,G,1.5),2.55);
    light(box(18,36,19,s*118,175,221,team,G,3),2);
  }
}

function pilotRig(k){
  const {P,A,F,G,team,box,disc,panel,light,wrap,hinge,patch,tube}=k;
  const guard=0xd4cbb8,harness=0x605749;
  const silhouette=[[0,-83],[89,-64],[126,-21],[159,45],[137,95],[77,104],[0,74],[-77,104],[-137,95],[-159,45],[-126,-21],[-89,-64]];
  panel(silhouette,42,0,119,-108,coal,A,7);
  for(const s of [-1,1]){
    panel(side([[7,168],[52,204],[133,223],[161,174],[130,95],[70,59],[5,104]],s),29,0,0,-146,guard,A,4,{ry:-s*.213});
    panel(side([[7,161],[51,191],[108,201],[132,172],[115,120],[62,94],[8,114]],s),14,0,0,-158,P.accent,A,2.6,{ry:-s*.208});
    panel(side([[7,105],[80,71],[125,104],[95,29],[47,18],[9,31]],s),21,0,0,-147,gun,A,2.5,{ry:-s*.22});
    box(75,11,7,s*60,100,-154,coal,A,2.7,{ry:-s*.2,rz:-s*.44});
    for(let n=0;n<4;n++)box(6,24,7,s*(36+n*12),58-n*3,-147,black,A,2,{rz:s*.19});
    for(const [xx,y] of [[19,155],[92,182],[97,128],[87,87],[34,81]])hinge(s*xx,y,-166+xx*.195,4);
    // Rear variable vanes with protected hinges protrude above either shoulder.
    panel(side([[53,229],[78,217],[138,239],[239,366],[231,378],[158,349],[108,301]],s),64,0,0,128,gun,A,5);
    panel(side([[112,263],[226,361],[175,345],[128,315]],s),43,0,0,97,guard,A,4);
    box(27,85,39,s*170,321,82,P.accent,A,3,{rz:-s*.76});
    for(let j=0;j<3;j++)box(42,6,12,s*(145+12*j),304+11*j,57,coal,A,1,{rz:s*.5});
    disc(36,37,103*s,253,64,coal);
    disc(25,22,103*s,253,42,copper);
    disc(19,13,103*s,253,27,gun);
  }
  box(167,142,26,0,134,225,gun,A,9);
  box(139,61,15,0,96,239,coal,A,5);patch(12,105,45,0,96,247,{ry:0});
  for(let i=0;i<5;i++)box(122,8,16,0,147+12*i,237,i===4?copper:black,A,2);
  for(const s of [-1,1])tube([[s*92,107,218],[s*79,137,252],[s*81,221,249],[s*122,259,201]],7,s<0?iron:P.accent,A);
  patch(0,72,32,53,149,-161,{ry:Math.PI-.196});
  // Flight computer on a quick release plate.
  panel([[-41,52],[35,52],[49,28],[39,-42],[18,-58],[-27,-58],[-47,-31]],25,0,22,-163,coal,A,5);
  disc(32,18,0,30,-181,iron);disc(27,19,0,30,-185,black);
  disc(22,10,0,30,-193,P.accent);
  light(disc(7,5,0,30,-198,team,G),3.1);
  for(let j=0;j<5;j++){
    const a=j*2*Math.PI/5;
    hinge(Math.cos(a)*24,30+Math.sin(a)*24,-195,2.8);
  }
  tube([[-28,92,-157],[-69,147,-175],[-121,230,-171],[-137,263,-98],[-128,260,27]],9,coal,A,17,10);
  for(let j=0;j<3;j++)box(21,10,27,-82-8*j,161+12*j,-175,j===1?copper:iron,A,2.1,{rz:.46});
}

function scoutRig(k) {
  const {B,P,A,F,G,team,box,disc,panel,light,wrap,hinge,patch,tube}=k;
  // Split poncho, ridges radiating from neck to hem. One long tail falls
  // towards the non-firing side so it doesn't cover the weapon.
  const rings=[
    [22,241,153,177,.63],[33,238,152,181,.86],[42,245,161,180,1],[67,240,155,175],
    [116,236,148,177],[164,245,145,180],[208,258,145,184],[223,258,152,182],
    [236,218,135,176,.84],[249,191,135,166,.77],[278,134,120,135,1],[309,102,107,116,.69]];
  const drape=(x,y,z,q,a,t)=>{
    const h=(1-t)**1.31, side=Math.sin(a),back=Math.cos(a);
    const pleat=(Math.sin(a*14+t*3)+.48*Math.cos(a*22-t*4))*(1.06+.74*h);
    return [x+side*pleat*4.8-h*36,
      y+h*(100*back-92*Math.max(0,-side)+31*Math.sin(a*3+1.3)-88*Math.max(0,-back)),
      z-back*pleat*(5.6+2*h),q*(.87+.102*pleat)];
  };
  wrap(rings,0x3b5058,F,52,.84,drape);
  wrap(rings.slice(0,3).map(([y,w,f,b,q])=>[y,w+1.6,f+1.6,b+1.6,q]),P.accent,F,52,.84,(x,y,z,q,a,t)=>drape(x,y,z,q,a,t*2/(rings.length-1)));
  box(133,102,21,0,147,199,0x384043,F,7);
  patch(6,106,49,0,142,211,{ry:0});
  for(const s of [-1,1])tube([[s*47,104,204],[s*62,117,213],[s*69,171,212],[s*45,200,186]],4.5,0x877966,F);
  // Scarf in a restrained warm neutral to separate it from the optics.
  for(let j=0;j<5;j++){
    const y=177+j*24,r=203-j*16,d=172-6*j;
    wrap([[y,r-11,d-13,d,.59],[y+7,r,d,d,.86],[y+19,r-3,d+3,d+3,1],[y+31,r-7,d-2,d,.74]],
      j===0?P.accent:0x726856,F,34,.94,(x,y,z,q,a,t)=>[x+11*Math.sin(y),y-20*Math.cos(a)+20*Math.sin(a*2+j*.53)-16*Math.cos(a*3-t),z+4*Math.sin(7*a),q]);
  }
  signalHarness(k);
  panel([[-65,37],[48,37],[68,-12],[39,-43],[-49,-43]],33,3,48,-135,gun,A,4);
  patch(6,92,36,8,51,-153);
  for(let j=0;j<3;j++)box(16,5,15,24*j-18,32,-154,iron,A,1.3);
  // Side-mounted communications unit, routed around the shoulder.
  box(57,105,51,-128,131,-149,0x675d49,F,6,{rz:.206});
  box(49,71,31,-133,143,-171,gun,A,4,{rz:.206});
  for(let j=-2;j<=2;j++)box(32,4.6,6,-131,134+j*8,-188,black,A,.9,{rz:.206});
  light(box(19,5,4,-140,165,-189,team,G),2.7);
  tube([[-133,184,-164],[-141,217,-174],[-167,261,-106],[-164,276,-29],[-151,257,49]],6,black,F,14,7);
  // Two pieces of woven tape hold the conductive cable to the poncho.
  for(const j of [0,1])box(26,12,24,-137-5*j,199+12*j,-169-j*4,iron,A,1.7,{rz:.27});
}

function signalHarness(k){
  const {P,A,F,box,panel,patch,hinge}=k;
  for(const s of [-1,1]){
    box(82,41,18,s*63,100,-139,P.armor2,F,4.4,{rz:s*.18});
    for(let j=0;j<3;j++)box(12,30,9,(46+14*j)*s,100+j*2,-149,0x9f8864,A,1,{rz:s*.18});
  }
  patch(1,76,31,73,211,-171,{ry:pi-.26,rz:.28});
  hinge(-102,173,-169,6);
}

function rescueRig(k){
  const {B,P,A,F,G,team,box,disc,panel,light,wrap,hinge,patch,tube}=k;
  // Recessed medical case, compression straps, buckles and bleed valves.
  box(249,304,59,0,78,298,0x49534b,F,24);
  box(167,161,20,0,101,319,P.armor,A,9);
  box(144,137,14,0,101,328,0x41413a,A,8);
  box(158,53,29,0,-14,326,coal,F,9);
  patch(5,111,41,0,-14,341,{ry:0});
  for(const s of [-1,1]){
    const x=s*110;
    box(32,336,23,x,86,310,coal,F,6);
    box(21,329,8,x,86,322,0x9c906f,F,2);
    for(const y of [13,177]){
      box(46,61,22,x,y,322,gun,A,5);
      box(27,37,8,x,y,333,coal,A,2);
      box(23,7,8,x,y+6,337,P.accent,A,2);
    }
    for(let i=0;i<3;i++)box(19,8,23,x,70+28*i,318,iron,A,2);
    for(let j=0;j<3;j++){
      const y=j*96-29;
      B.cyl(.049,.049,.022,s*.19,y*.001,.21,coal,F,{seg:12});
      box(32,19,14,s*190,y,257,j===1?P.accent:iron,A,2.6);
    }
    tube([[s*25,244,306],[s*72,281,301],[s*137,251,273],[s*186,224,226],[s*190,214,209]],7,s===1?P.accent:iron,F);
  }
  box(125,24,27,0,234,302,gun,A,4);
  for(let j=-2;j<=2;j++)box(14,13,4,j*21,235,317,j<1?0xc0bda9:black,A,2);
  // Cross-body trauma vest with a bright inset sign, packed dressings,
  // cartridge rack and a coiled insulated line.
  wrap([[5,151,118,119,.64],[27,172,137,145,.94],[102,172,144,143],[177,178,130,144],
    [199,163,119,145],[229,133,109,118,.71]],0x245248,F,24,.81);
  for(const s of [-1,1]){
    panel(side([[9,89],[116,72],[130,157],[141,205],[92,218],[11,177]],s),21,0,0,-128,ivory,A,3.8,{ry:-s*.14});
    box(47,68,27,s*157,204,-91,ivory,A,7,{ry:-s*.28,rz:s*.32});
    box(58,73,24,s*147,270,16,ivory,A,7,{rz:-s*.18});
    tube([[s*175,147,172],[s*200,258,133],[s*173,304,47],[s*146,270,-65],[s*130,205,-141]],12,P.accent,F,16,8);
    tube([[s*175,147,173],[s*200,258,134],[s*173,304,48],[s*146,270,-64],[s*130,205,-140]],7,gun,F,12);
    for(let j=0;j<3;j++)box(32,7,21,s*143,248+j*12,-12,black,A,2);
  }
  box(152,107,45,-14,27,-151,0x354841,F,11);
  box(142,63,33,-14,48,-172,P.accent,F,8);
  box(58,5,6,27,35,-188,ivory);
  for(const s of [-1,1])box(19,72,12,s*51-14,16,-185,gun,F,3.2);
  patch(5,77,31,-14,47,-189.6);
  patch(2,83,31,-52,146,-149,{ry:pi+.12,rz:.1});
  box(70,57,11,49,141,-147,P.accent,A,6);
  box(17,46,5,49,141,-155,ivory,A,1.7);box(46,17,5,49,141,-155.4,ivory,A,1.7);
  for(let i=0;i<3;i++){
    const x=75+i*24;
    B.cyl(.0104,.0104,.096,x*.001,.048,-.166,ivory,A,{seg:10});
    B.cyl(.0114,.0114,.021,x*.001,.09,-.166,[0xf19a35,0x7dc4bc,0xe0664a][i],A,{seg:10});
  }
  for(const y of [21,67])box(76,14,23,99,y,-166,coal,F,3);
  box(12,201,13,0,164,-147,coal,F,3);
  box(17,29,12,0,199,-156,iron,A,3);hinge(0,204,-164);
  tube([[123,171,-179],[107,67,-187],[133,14,-201],[140,-52,-167],[77,-89,-146],[34,-79,-125]],4.5,gun,A,18,7);
}

export function shoulder(k,id,s){
  const {B,P,A,F,G,box,oval,disc,panel,light,wrap,hinge,patch,tube}=k;
  const heavy=id===0&&s<0, scout=id===1;
  const base=scout?0x3a4445:id===2?0x3c524a:0x454345;
  const color=P.name?(s<0?P.armor:0x8b3a25):id===0?s===1?ivory:P.accent:id===2?ivory:0x63808b;
  wrap([[-268,59,59,60,.57],[-252,60,64,64],[-245,58,57,59,.69],[-237,66,67,65],
    [-210,65,69,67,.76],[-184,71,71,70],[-168,69,74,68],[-140,68,72,75],[-118,71,71,73,.59],
    [-106,75,78,75],[-89,75,74,75,.81],[-64,75,81,76],[-48,74,84,81,.8],[-30,77,87,84],[13,84,85,84],[57,27,25,28]],
    base,F,18,.9,(x,y,z,q,a,t)=>[x+s*2,y+6*Math.sin(2*a+t*16),z+2*Math.cos(a*5+t*19),q]);
  // Upper arm ID band and fabric fastener.
  wrap([[-190,71,73,74,.61],[-184,73,77,79],[-140,76,76,79],[-134,71,72,73,.61]],coal,F,15,.89);
  // Identification survives an over-the-shoulder view, without a label.
  // Two narrow strips on hostile suits and one wider strip on the squad.
  const band=P.name?0xcb321e:0x2fa3b5;
  wrap([[-181,75,79,80,.71],[-175,77,81,82,1],[-152,76,79,82],[-145,76,78,80,.7]],band,F,16,.89);
  for(const y of P.name?[-176,-159]:[-170])
    light(wrap([[y,78,82,83,.74],[y+(P.name?6:11),78,82,83]],k.team,G,16,.89),1.11);
  box(61,39,15,s*9,-162,-73,gun,F,4);
  patch(id===2?3:id,54,29,s*9,-162,-81.5);
  // Rounded overlapping shoulder scales follow the upper arm roll.
  const R=heavy?101:scout?84:92;
  B.push(s*.012,.003,0,0,0,s*.16);
  oval(R*.97,83,R*1.03,0,-11,0,base,F);
  // The lower lip turns back into the lining instead of ending in a sheet.

  for(let n=0;n<(heavy?3:scout?1:2);n++){
    const off=27*n,rad=R+3*n;
    wrap([[-79+off,rad*.62,rad*.73,rad*.72,.33],[-87+off,rad-13,rad-3,rad-4,.51],[-81+off,rad,rad+5,rad+4,.91],
      [-73+off,rad+1,rad+6,rad+5],[-42+off,rad,rad+5,rad+4],[-23+off,rad-3,rad+1,rad,.74]],
      n===0?gun:n===1?P.armor2:color,A,16,.74,(x,y,z,q,a)=>[x,y+s*x*.23,z,q]);
  }
  wrap([[-39,R*.69,R*.82,R*.83,.4],[-44,R,R+7,R+7,.54],[-35,R+4,R+10,R+10,.87],[12,R,R+6,R+7],
    [45,R*.91,R*.95,R*.93],[70,R*.65,R*.68,R*.7],[79,32,37,35],[81,4,5,4]],
    color,A,20,scout?.91:.72,(x,y,z,q,a,t)=>[x,y+s*(1-t)*x*.36,z,q]);
  wrap([[-46,R*.79,R*.84,R*.85,.36],[-59,R+5,R+9,R+9,.73],[-53,R+7,R+11,R+11],[-26,R+6,R+11,R+11],[-21,R+4,R+8,R+8,.76]],
    P.name?0x9f2a18:0x296579,A,18,.74,(x,y,z,q,a,t)=>[x,y+s*x*.18,z,q]);
  for (const sign of [-1,1]){
    box(84,23,12,0,16,sign*(R+8),coal,A,3.2,{rz:s*.11});
    const wide=P.name?32:69;
    for(const dx of P.name?[-21,21]:[0])
      light(box(wide,12,7,dx,17+s*dx*.11,sign*(R+14),k.team,G,2,{rz:s*.11}),2.46);
  }
  light(box(13,11,89,s*(R+6),-32,0,k.team,G,3,{rx:.05}),1.82);
  box(82,44,15,0,-9,-R-8,coal,A,5.1,{rz:s*.11});
  patch(id===2?3:heavy?4:scout?6:0,74,34,0,-9,-R-16,{rz:s*.11});
  for(const u of [-1,1])hinge(u*41,-5,-R-14,3.4);
  if(heavy){
    for(let n=0;n<3;n++){
      panel(side([[54,43],[110,63],[142,58],[124,43],[76,22]],s),42,0,-n*23,-31,n===0?ivory:gun,A,2);
      box(31,5,45,s*113,53-n*23,-31,P.accent,A,1.7,{rz:s*.17});
    }
  }else if(id===2){
    box(29,51,28,s*91,9,-17,P.accent,A,6);
    box(8,40,39,s*106,8,-17,ivory,A,3.1);
  }else {
    for(let j=0;j<3;j++)box(14,8,93,s*(R-2),14-j*15,6,j===1?P.accent:gun,A,2.9);
  }
  B.pop();
}

// The wrist tapers down into the glove. One watch and two split cuffs,
// with cloth visible in the gaps so the forearms can fold at the elbow.
export function bracelet(k,id,s){
  const {P,A,F,G,wrap,box,light,disc,patch}=k;
  const c=id===2?0xbac4ad:id===0?P.armor:0x455350;
  wrap([[-274,27,29,29,.57],[-260,35,36,35],[-253,38,40,39,.79],[-243,35,38,37,.56],
    [-237,42,44,43,.81],[-226,44,46,45,.91],[-221,42,43,42,.69],[-213,43,44,46,.59],
    [-161,49,52,54],[-99,57,61,61],[-62,61,64,62],[-48,59,59,61,.78],
    [-41,56,55,57,.61],[-29,61,58,62,.87],[-17,54,54,57,.68],[14,42,45,47]],0x45413b,F,16,.84,
    (x,y,z,v,a,t)=>[x,y+6*Math.sin(3*a+14*t),z,v]);
  wrap([[-197,43,46,47,.53],[-190,51,52,53,.79],[-184,54,53,55],[-86,60,62,64],[-76,59,61,62],[-66,53,54,56,.57]],c,A,16,.72,
    (x,y,z,v,a,t)=>[x,y+8*Math.cos(a)-s*x*.12,z,v]);
  for(const j of [-1,1]){
    const y=-135+j*69,r=56+8*j;
    wrap([[y-16,r-5,r-4,r-3,.64],[y-13,r,r+2,r+3],[y+9,r+1,r+4,r+4],[y+13,r-4,r-3,r-2,.59]],coal,F,16,.84);
    box(45,26,10,0,y,-r-1,iron,A,3);box(32,16,6,0,y,-r-7,coal,F,2);
    box(7,17,7,5,y,-r-8,P.accent,A,1);
  }
  // Compression cuff, elbow gusset and two overlapping splints. Keep the
  // point of the elbow round even when it flexes back against the sleeve.
  k.oval(57,69,59,0,3,4,0x393a35,F);
  k.oval(48,58,32,0,12,42,P.armor2,A);
  for(const d of [-1,1]){
    box(18,54,59,d*48,2,14,gun,A,7,{rz:d*.04,rx:-.23});
    box(9,31,38,d*55,6,9,P.armor2,A,4,{rx:-.23});
  }
  wrap([[-248,36,38,39,.57],[-245,43,44,44],[-228,45,45,46],[-223,43,43,44,.61]],0x272722,F,15,.87);
  box(29,21,12,29*s,-232,-34,id===2?ivory:iron,A,3,{ry:-s*.62});
  for(let i=0;i<3;i++)box(59-6*i,17,13,0,26-21*i,72,gun,A,5,{rx:.055*i});
  box(74,96,13,0,-135,-56,P.armor2,A,5,{rx:-.076});
  if(s<0){
    box(61,67,10,0,-135,-63,black,A,3);
    for(let i=0;i<5;i++)light(box(39-i*4,3,4,-2*i,-156+10*i,-69,i?0x51a798:0xf1bc65,G),1.46);
  }else patch(id===2?3:7,63,31,0,-138,-64);
}
