// First-person glove geometry in millimetres. The finger walls are continuous
// across knuckles, with soft skin weights and independent protective pads.
import * as THREE from 'three';

const PI=Math.PI, TAU=2*PI;
const vertex=(list)=>new THREE.Float32BufferAttribute(list,3);
const pow=(v,p)=>Math.sign(v)*Math.pow(Math.abs(v),p);

// Rings ordered from fingertip to elbow. A section has a different centre,
// radius, cross-section and occlusion at each crease.
function loft(B,m,col,rows,n=16,exp=.86,flex=null) {
  const positions=[],colors=[],indices=[];
  for(let i=0;i<rows.length;i++){
    const [z,x,y,w,h,ao=1,fold=0,tilt=0]=rows[i];
    for(let j=0;j<n;j++) {
      const a=j*TAU/n, c=pow(Math.cos(a),exp),s=pow(Math.sin(a),exp);
      const roll=Math.sin(a*2+.034*z)+.46*Math.sin(a*5-.081*z);
      const k=fold*roll;
      positions.push((x+c*(w+k))*.001,(y+s*(h+k))*.001,(z+tilt*c+k*.67)*.001);
      const tint=ao*(.95+.05*s+.025*roll);
      colors.push(tint,tint,tint);
      if(i>0){
        const l=(i-1)*n+j,r=(i-1)*n+(j+1)%n;
        indices.push(l,r,l+n,r,r+n,l+n);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',vertex(positions));
  g.setAttribute('color',vertex(colors));g.setIndex(indices);g.computeVertexNormals();
  const mesh=B.geo(g,0,0,0,col,m,{keepColor:true});
  if(flex) {
    const {skinIndex:id,skinWeight:w}=mesh.attributes;
    rows.forEach((row,i)=>{
      const [a,b,weight]=flex(row[0]);
      for(let j=0;j<n;j++){
        id.setXY(i*n+j,a,b);w.setXY(i*n+j,1-weight,weight);
      }
    });
  }
}

function finger(B,m,sd,chain,x,y,z,lengths,width,thumb=false) {
  const [a,b,c]=lengths.map(v=>v*1000);
  x*=1000;y*=1000;z*=1000;
  const r=width*500, h=r*.936, t=a+b+c;
  const pad=thumb?1.04:1;
  const sections=[
    [t,.045,.01,.7],[t-1,.45,.015],[t-3,.716,.035],[t-6,.867,.05],
    [a+b+c*.5,.91,.025],[a+b+3.6,.893,.01,.87],[a+b+.65,.852,0,.65],
    [a+b,.9,0,.72],[a+b-3,.957,.025],[a+b*.58,.96,0],
    [a+4.2,.953,.02,.95],[a+.65,.916,.02,.7],[a-.8,1,.03,.85],
    [a-3.3,1.012,.017],[a*.56,1.01,0],[a*.28,1.09,.012],
    [5,1.117,.09,.91],[.5,1.096,.16,.83],[-4,1.16,.12,.93],[-8,1.1,.03],[-11,.2,0,.72]
  ];
  loft(B,m.glove,thumb?0x595558:0x504e4e,
    sections.map(([u,f,d,ao])=>[z-u,x,y+h*d,r*f*pad,h*f,ao]),12,.84,zz=>{
      const u=z-zz;
      const i=u<a*.48?0:u<a+b*.5?1:2;
      const pivot=[0,a,a+b][i], size=i===0?10:6.4;
      const w=Math.min(1,Math.max(0,.5+.5*(u-pivot)/size));
      return [i?chain[i-1]:0,chain[i],w];
    });
  let start=z;
  for(const [i,l] of [a,b,c].entries()){
    B.bone=chain[i];
    const thick=i===0?1.65:1.22;
    const center=start-l*.51;
    const extent=l*(i===0?.63:i===1?.57:.51);
    const width=r*(i===0?1.54:1.39);
    B.box(width*.001,thick*.002,extent*.001,x*.001,(y+h*(i===2?.8:.92))*.001,center*.001,i===0?0x544f48:0x292c30,m.glove,{bevel:.00125,seg:1});
    // Wrapped leather on the finger pads and a lighter stitched edge.
    B.sphere(r*.001,x*.001,(y-h*.72)*.001,center*.001,0x23272e,m.glove,{sx:.77,sy:.32,sz:extent/(1.85*r),seg:10});
    const lineY=(y+h*.4)*.001;
    for(const d of [-1,1]) {
      const x0=(x+r*d*(i===2?.815:.925))*.001;
      B.box(.0008,.00112,extent*.001,x0,lineY,center*.001,0x968665,m.glove);
    }
    // A double rib on the knuckle guards allows individual fingers to read in silhouette.
    for(const side of [-1,1]){
      B.box(width*.00077,.001, .0011,x*.001,(y+h*(i===2?.8:.92)+thick)*.001,
        (center+side*extent*.261)*.001,i===0?0x2e302f:0x44484a,m.glove);
    }
    if(thumb&&i===1){
      B.box(.014,.002,.004,x*.001,(y+h*1.095)*.001,(center+1)*.001,0xffffff,m.accent,{bevel:.0008,seg:1});
      B.box(.011,.002,.0015,x*.001,(y+h*1.095)*.001,(center-3)*.001,0xbab29d,m.paint);
    }
    start-=l;
  }
}
// Arm cross sections taper and twist independently from the hand skeleton.
function bracer(B,m,sd) {
  B.bone=1;
  const skin=0x373c42,web=0x1e2022;
  loft(B,m.glove,skin,[
    [-13,0,0,17,16,.58],[-9,0,0,23,20,.74],[-2,0,0,29,22,.9],[4,0,-1,32,24,1,.5],
    [14,0,-2,32,26,.93,1],[17,1,-1,34,28,.93,1],[21,1,-2,33,26,.56,1],
    [28,1,-2,34,27,.79,1],[38,2,-2,35,29,.68,1],[49,1,-2,36,29,.91,.7],
    [63,0,-2,35,31,.98,1],[91,1,-1,37,32,.93,.6],[106,1,0,39,33,.75,1],
    [115,2,0,40,35,.76,1.1],[123,1,0,42,36,.99,1.46,1],[128,1,-1,39,35,.59,1.5,-1],
    [134,1,-1,43,37,.99,2.4,-1],[139,1,-2,43,37,.87,1.3,-2],[145,0,-2,40,34,.54,1],
    [159,-2,0,43,36,.7,.4],[171,-2,0,42,36,.63,1],[180,-2,0,48,41,.91,1.9,-1.4],
    [185,-1,0,47,40,1,1.2],[195,0,0,45,39,.78,2.3,2.3],[201,1,1,48,42,.95,2.4,2.5],
    [215,1,2,48,41,.74,1.4],[229,-1,0,48,42,.97,1.6],[237,0,2,45,39,.74,1.46],
    [253,1,2,50,44,.99,1.75],[290,0,2,49,46,.89,1.78],[351,0,2,47,44,.92]
  ],26,.9);
  // Closure tapes with rolled thread edges.
  for(const [z,r,d] of [[31,37,20],[108,43,25],[156,47,23],[226,51,18]]) {
    const lo=z-d/2, hi=z+d/2;
    const band=(where,k,ao)=>[where,0,-1,r+k,(r+k)*.861,ao,0,-sd*1.6];
    loft(B,m.glove,web,[band(lo-1,-4,.52),band(lo,0,.79),band(lo+1.7,.6,1),band(hi-1.7,1,1),band(hi,.56,.84),band(hi+1,-3,.52)],24,.91);
    for(const pos of [lo+2.9,hi-2.9]){
      loft(B,m.glove,z===31?0x957d53:0x58564f,[band(pos-.52,.78,.8),band(pos,1.23,1),band(pos+.52,.78,.9)],24,.91);
    }
  }
  function at(angle,z) {B.push(0,-.001,z*.001,0,0,angle-PI/2)}
  const part=(w,h,d,x,y,z,color,mat,bev=0,rz=0,ry=0)=>B.box(w*.001,h*.001,d*.001,x*.001,y*.001,z*.001,color,mat,{bevel:bev*.001,seg:1,rz,ry});
  // Flexible two-piece armour with overlapping scales, latch and safety paint.
  for(const angle of [-1.96,1.31]){
    at(angle,74);
    part(62,11,71,0,30,-1,0x191c20,m.glove,4);
    for(const dir of [-1,1]){
      part(22,7,56,dir*26.2,24.5,-1,0x343b40,m.paint,2,-dir*.76);
      for(let k=0;k<5;k++)part(16,2.8,3,dir*28.4,27.8,-17+k*8.3,0x181c20,m.gun,1,-dir*.76);
    }
    part(44,8,71,0,33,0,0x4c5357,m.paint,3.2);
    part(40,5,66,0,36.2,0,0x252a30,m.gun,1.9);
    part(34,3,60,0,38.6,-.3,0x716956,m.paint,1.1);
    part(29,1.6,45,0,40,-1.5,0x2b3138,m.glove,.62);
    // Original field-unit mark on a recessed woven patch.
    for(const k of [-1,1]){
      for(const h of [-1,1])part(13.6,1.32,4.4,h*5.28,41.18,k*4.9,0xffffff,m.accent,.42,0,-h*.66*sd);
    }
    for(let j=0;j<3;j++)part(11-j*2,1,.72,0,41.15,sd*(13+j*1.95),0xd2cdbf,m.paint);
    part(4,2.4,39,-15.7,40.1,-3,0xffffff,m.accent,.74);
    for(const dir of [-1,1])for(const u of [-1,1]){
      B.cyl(.00207,.0024,.00188,dir*.012,.0405,u*.026,0x939a9a,m.gun,{seg:8});
      part(2.9,.54,.65,dir*12,41.48,u*26,0x22242a,m.gun,0,0,dir*u);
    }
    B.pop();
  }
  for(const angle of [-.45,2.8]){
    at(angle,76);
    part(24,6,85,0,36,-2,0x171d20,m.glove,2.4);
    part(19,4,68,0,39,3,0x514e43,m.paint,1.8);
    part(9,2,57,0,41,2,0xffffff,m.accent,.78);
    part(14,2,18,0,42.1,-9,0x24292e,m.gun,.92);
    B.pop();
  }
  for(const angle of [-1.7,1.54]){
    at(angle,154);
    part(40,6,30,0,39.1,2,0x2f3335,m.paint,2.2);
    part(32,6,21,0,41.1,1,0x111317,m.glove,2.1);
    part(23,4,18,0,43.1,0,0x615b4f,m.gun,1.6);
    for(const i of [-1,0,1])part(17,1.9,1.5,0,45.1,i*4,0x25292b,m.gun,.58);
    part(7.5,4.3,12,15,41.8,.5,0xffffff,m.accent,.86);
    B.pop();
  }
}
export function dressHands(B,m,sd,fingers,thumb,KX,KY,KZ,LEN,WID,TL) {
  B.bone=0;
  loft(B,m.glove,0x515254,[
    [-94,-6*sd,2,9,4,.62],[-89,-2*sd,2,28,12,.84,0,-sd*3],[-82,0,2,36,15,.92,0,sd*3],
    [-73,0,2,38,16,1,.2,sd*3],[-57,-sd,0,38,16.8,.95,.4,sd*2],
    [-46,-1*sd,0,37,17.5,.91,.54],[-39,-3*sd,-1,37.5,18,.91,.64],
    [-30,-4*sd,-2,37,19.2,.94,.48],[-23,-4*sd,-1,36,19.4,.97,.58],
    [-13,-2*sd,-1,32,19.3,1,.65],[-7,0,0,30,20,.81,.64],
    [1,0,0,30,22,.74,.69],[9,0,0,30,23,.6,.72],[15,0,1,25,18,.5]
  ],20,.74,z=>[0,1,Math.min(.81,Math.max(0,(z+11)/32))]);
  B.sphere(.022,-sd*.021,-.009,-.031,0x3e403e,m.glove,{sx:.94,sy:.72,sz:1.35});
  B.sphere(.015,sd*.021,-.009,-.038,0x333634,m.glove,{sx:1,sz:1.7,sy:.7});
  for(const side of [-1,1]){
    B.box(.024,.006,.04,side*.013,-.016,-.056,0x272b2b,m.glove,{bevel:.0027,ry:side*.16,seg:1});
    for(let j=0;j<5;j++)
      B.box(.016,.0016,.0011,side*.013,-.019,-.063+j*.004,0x393b3c,m.glove,{ry:side*.34});
  }
  B.box(.057,.007,.038,0,.015,-.045,0x222729,m.glove,{bevel:.003,seg:1});
  for(const d of [-1,0,1])B.box(.009,.003,.026,d*.013,.019,-.044,0x545043,m.glove,{bevel:.0012,ry:d*.15,seg:1});
  for(let i=0;i<4;i++){
    const x=KX[i]*sd,z=KZ[i];
    B.bone=0;
    B.sphere(.011,x,.013,z+.009,0x393839,m.glove,{sy:.77,sz:1.46,seg:10});
    B.box(.014,.006,.017,x,.019,z+.009,i===0?0xffffff:0x545658,i===0?m.accent:m.paint,{bevel:.0028,seg:1});
    B.box(.011,.0014,.002,x,.022,z+.012,0x151a1e,m.gun);
    finger(B,m,sd,fingers[i],x,KY[i],z,LEN[i],WID[i]);
  }
  finger(B,m,sd,thumb,-.024*sd,-.009,-.024,TL,.025,true);
  // Thenar pad and gusset shared with the metacarpal. Keep the lower
  // edge of the thumb joined to the palm when the thumb is opposed.
  B.bone=0;
  const gusset=B.sphere(.021,-.024*sd,-.006,-.042,0x505054,m.glove,{sx:.83,sy:.77,sz:1.55,seg:16});
  const {position,skinIndex,skinWeight}=gusset.attributes;
  for(let i=0;i<position.count;i++) {
    const edge=(-sd*position.getX(i)-.014)/.023,tip=(-position.getZ(i)-.018)/.042;
    const w=Math.min(.91,Math.max(0,edge*.85*tip+.07));
    skinIndex.setXY(i,0,thumb[0]);skinWeight.setXY(i,1-w,w);
  }
  bracer(B,m,sd);
}
