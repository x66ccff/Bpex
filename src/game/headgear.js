import { surface,signed,vec,black,gun,iron,copper,coal,ivory } from './kit.js';
const PI=Math.PI;
const mirrored=(pts,s)=>pts.map(([x,y])=>[x*s,y]);

function driver(k){
  const {B,P,A,V,F,G,team,box,oval,disc,panel,light,wrap,hinge,patch,tube}=k;
  // Crown, fabric gasket, nape and lower frame.
  wrap([[-17,43,51,49,.41],[-8,63,78,68,.56],[24,81,103,82],[74,88,103,96],[157,97,107,117],[196,83,86,101],[228,41,45,49],[233,2,2,2]],coal,F);
  wrap([[133,105,108,118,.46],[150,111,113,125,.7],[169,109,119,127],[196,102,103,118],[219,85,89,101],[233,63,71,77],[241,28,36,46],[243,.5,1,1]],ivory,A,26,.81,(x,y,z,q,a,t)=>[x,y+Math.cos(a)*7*(1-t),z,q]);
  // The broad driver shield is convex in both axes, with a moulded rim.
  const shield=(u,t,growth)=>{
    const a=(u-.5)*2.64,side=Math.abs(Math.sin(a));
    const y0=65+32*side**2.1,y1=158+14*side;
    const w=107-7*(1-t)**2+growth;
    return [Math.sin(a)*w,y0+(y1-y0)*t+growth*(t*2-1),-12-(122+growth*1.55-13*(2*t-1)**2)*Math.cos(a),.91-.4*(1-t),.84+t*.24,.64+t*.41,.49+.41*t];
  };
  for(const [growth,c,mat] of [[6.5,black,A],[4,gun,A],[0,0x873413,V]]){
    const g=surface(32,9,(u,t)=>{
      const p=shield(u,t,growth);
      if(growth)p[2]+=growth*2.3;
      return p;
    });
    B.geo(g,0,0,0,c,mat,{keepColor:true});
  }
  const edge=(t,x)=>shield(x,t,0).slice(0,3);
  for(const [t,r,c] of [[0,4.5,coal],[1,5,black]]){
    tube(Array.from({length:15},(_,j)=>edge(t,j/14)),r,c,A,25,7);
  }
  // Moulded racing stripe continues over the head to the nape.
  for(const s of [-1,1]){
    const ridge=(offset,w,c)=>{
      const path=[[173,-125,1],[194,-113,1],[219,-92,.94],[240,-57,.85],[249,-12,.83],[247,33,.9],[232,79,.97],[207,103,1],[169,121,.97],[135,119,.94]];
      const g=surface(6,path.length-1,(u,t,i,j)=>{
        const [y,z,mul]=path[j],x=offset+w*u;
        const bulge=Math.sin(u*PI)*2.2-x*x*.0012;
        return [s*x*mul,y+bulge,z-bulge*Math.cos(t*PI),1];
      },s<0);
      B.geo(g,0,0,0,c,A);
    };
    ridge(0,31,P.accent);ridge(33,4,coal);
    panel(mirrored([[4,166],[61,172],[94,159],[86,181],[54,194],[0,187]],s),14,0,0,-110,P.accent,A,2.8,{ry:-s*.24});
    panel(mirrored([[1,161],[61,165],[87,160],[85,169],[46,177],[3,173]],s),11,0,0,-123,coal,A,1.9,{ry:-s*.289});
    // Cheekbone laminate with flexible vent, hinge and air feed.
    panel(mirrored([[43,4],[82,22],[106,66],[95,113],[78,88],[69,62],[26,25]],s),47,0,0,-52,ivory,A,3.8,{ry:-s*.21});
    panel(mirrored([[38,16],[98,65],[94,91],[71,69],[34,34]],s),13,0,0,-102,0xb9b6a8,A,1.4,{ry:-s*.344});
    panel(mirrored([[51,37],[88,68],[85,80],[46,50]],s),9,0,0,-110,P.accent,A,1.2,{ry:-s*.34});
    for(let j=0;j<3;j++)box(24,3.6,9,s*(71-j*3.1),48-j*6,-95,black,A,1,{rz:s*.64,ry:-s*.28});
    for(const [xx,r,w,c] of [[100,47,29,coal],[114,40,16,P.accent],[123,29,7,gun],[127,18,5,black],[131,8,4,iron]])
      disc(r,w,s*xx,114,8,c,A,{rz:PI/2,rx:0,seg:20});
    hinge(s*86,73,-91,4.1);
    tube([[s*53,58,-107],[s*74,45,-83],[s*95,63,-42],[s*102,97,-28]],5,coal);
    // Short range-finding strips are mounted under the lip.
    light(tube([[s*32,144,-127],[s*63,146,-111],[s*82,149,-92],[s*91,151,-75]],3.24,team,G,6));
  }
  panel([[-62,61],[-23,82],[0,95],[23,82],[62,61],[50,27],[23,8],[-23,8],[-50,27]],52,0,0,-95,coal,A,3);
  panel([[-37,47],[-29,66],[0,84],[29,66],[37,47],[23,20],[-23,20]],25,0,0,-121,gun,A,2);
  panel([[-25,52],[0,69],[25,52],[19,25],[-19,25]],11,0,0,-132,black,A,1.5);
  for(let j=0;j<5;j++)box(31+3*Math.sin(j*.9),2.1,5,0,31+j*6,-139,iron);
  for(const s of [-1,1]){
    const x=s*44;
    disc(18,21,x,46,-115,black,A,{seg:16});
    disc(14,10,x,46,-124,copper,A,{seg:16});
    disc(11,7,x,46,-129,coal);
    for(let i=-1;i<2;i++)box(14,2,2,x,46+4*i,-133.5,iron);
  }
  box(54,15,16,0,174,-122,gun,A,2.1);
  patch(0,48,14,0,174,-130.4);
  box(19,4,3,0,13,-127,P.accent);
}

// A waterproof raised hood wraps around the acoustic rangefinder.
// Open sector angles follow the jaw and taper towards the peak.
function scout(k){
  const {B,P,A,V,F,G,team,box,oval,disc,panel,light,wrap,hinge,patch,tube}=k;
  wrap([[-19,61,63,68,.51],[14,86,104,101],[54,95,111,117],[142,103,118,131],[191,92,99,119],[225,67,66,89],[238,2,6,10]],0x232d36,F);
  const seams=[
    [-25,144,157,.48],[3,136,145,.56],[25,126,143,.63],[50,129,155,.72],
    [87,121,149,.79],[127,126,144,.84],[158,128,152,.77],[186,126,167,.72],
    [205,114,176,.57],[218,101,172,.37],[223,93,164,.21],[227,89,161,.02],
    [234,88,138,0],[251,72,86,0],[267,42,52,0],[271,2,2,0]
  ];
  function point(u,j,scale=1) {
    const [h,w,d,start]=seams[j];
    const a=start+u*(2*PI-start*2),c=Math.cos(a),s=Math.sin(a);
    const sag=3.9*Math.sin(a*7+.041*h)+2.4*Math.sin(a*13-.017*h);
    const f=Math.max(0,1-h/265),fold=sag*(.67+f);
    const x=(w+fold)*s*scale;
    const y=h+10*f*Math.sin(a*3+.027*h)-12*f*Math.cos(a)+Math.sin(a)*4;
    const z=9-(d+fold)*c*scale;
    return [x,y,z,.82+fold*.026+.12*Math.sin(h*.062)+.076*Math.cos(a*3+h*.11)];
  }
  for(const [scale,c,reverse] of [[1,0x45575c,false],[.958,0x19252d,true]]){
    const g=surface(48,seams.length-1,(u,t,i,j)=>point(u,j,scale),reverse);
    B.geo(g,0,0,0,c,F,{keepColor:true});
  }
  for(const s of [0,1]){
    const edge=Array.from({length:12},(_,i)=>point(s,i).slice(0,3));
    tube(edge,6.4,coal,F,25,8);
    tube(edge.map(([x,y,z])=>[x,y,z-3.6]),3.7,P.accent,F,26,7);
    for(let n=0;n<3;n++){
      const u=s===0?.028+n*.11:.972-n*.11;
      const seam=seams.map((_,j)=>point(u,j,1.008).slice(0,3));
      tube(seam,1.43,n===0?0x9ca998:0x253238,F,23,5);
    }
  }
  // Raised left scope and two secondary instrument lenses in a single metal shroud.
  panel([[-91,-41],[-96,7],[-60,38],[12,30],[65,39],[91,8],[72,-39],[7,-18],[-56,-42]],54,0,133,-96,0x242c32,A,4);
  for(const [x,y,r] of [[33,142,36],[-45,159,16],[-64,124,9]]){
    const z=r>30?-147:-141;
    disc(r+7,32,x,y,z+20,black,A,{seg:22});
    disc(r+3,24,x,y,z+4,iron,A,{seg:22});
    disc(r+1,26,x,y,z+2,coal,A,{seg:22});
    disc(r*.82,7,x,y,z-11,0x499aab,V,{seg:22});
    B.torus(r*.00078,.0017,x*.001,y*.001,z*.001-.015,0x829a98,A);
    light(B.torus(r*.00057,.00281,x*.001,y*.001,z*.001-.0155,team,G),2.15);
    oval(r*.51,r*.51,5,x,y,z-15,0x0c2535,V);
    disc(r*.204,3,x,y,z-20,0x071423);
    light(disc(r*.132,2,x-3,y+4,z-21,team,G));
    light(oval(2.7,1.63,1.4,x+.27*r,y+.37*r,z-20,ivory,G),1.52);
    if(r>30)for(let j=0;j<12;j++){
      const a=j*PI/6;
      box(2,j%3===0?6:3.4,1.5,x+Math.sin(a)*r*.93,y+Math.cos(a)*r*.93,z-12,ivory,A,0,{rz:-a});
    }
  }
  for(const s of [-1,1]){
    box(44,14,34,s*57,184,-119,gun,A,4,{rz:-s*.15});
    hinge(s*56,190,-141);
    tube([[s*90,140,-103],[s*99,87,-86],[s*76,50,-97],[s*31,36,-121]],6,coal,A);
  }
  panel([[-17,-7],[-13,9],[14,9],[20,-7]],11,-33,119,-144,gun,A,1.5);
  light(box(23,3.5,5,-33,119,-150,team,G));
  // Tri-fold woven face wrap; the outer edge remains separate from the optics.
  wrap([[-14,76,119,91,.63],[2,109,138,111],[13,109,137,107,.57],[27,108,142,111],[37,104,132,109,.41],[48,103,134,103],[67,96,130,104,.8],[80,88,124,114],[91,83,117,104,.73]],0x324049,F,28,.69,(x,y,z,v,a,t)=>[x,y+Math.sin(a*1.8+t*4)*8+Math.cos(a)*5,z+2*Math.cos(7*a),v]);
  tube([[-72,69,-90],[-46,62,-123],[-10,60,-132],[34,43,-135],[67,31,-117]],2.4,P.accent,F);
  panel([[-24,19],[0,30],[21,17],[16,-14],[-5,-21],[-23,-12]],26,-35,44,-132,gun,A,1.7);
  for(let i=-2;i<=2;i++)box(26,2.6,6,-37,47+i*5,-145,coal,A,0,{rz:-.15});
  patch(6,39,16,46,27,-137,{rz:.13});
}

// Open brow, a soft-shell filtration mask and a tied braid. The face and
// eyelids occupy a shallow curved surface, avoiding flat image impostors.
function medic(k){
  const {B,P,A,V,F,G,team,box,oval,disc,panel,light,wrap,hinge,patch,tube}=k;
  const skin=0xc6845e,hair=0x281a1c,S=k.m.skin;
  wrap([[3,42,89,59,.6],[18,56,102,77],[57,76,103,100],[103,88,101,105],[123,90,99,111],[140,90,98,111],[157,91,101,114],[173,89,104,112],[190,84,99,106],[209,66,83,88],[230,37,53,61],[235,2,4,8]],skin,S,56,.85,
    (x,y,z,v,a)=>{
      const d=(Math.abs(x)-36)/23,u=(y-132)/17,eye=Math.exp(-(d*d+u*u)),front=Math.max(0,Math.cos(a));
      const nose=Math.exp(-x*x/166-((y-106)**2)/1360)*18;
      const cheek=Math.exp(-((Math.abs(x)-49)**2+(y-106)**2)/426)*front;
      const shadow=Math.exp(-((y-161)**2)/178)*front;
      const socket=eye*(4.41-5.16*Math.exp(-((y-119)**2)/117));
      const under=Math.max(0,Math.min(1,(y-126)/46))*Math.max(0,Math.min(1,(.34-Math.cos(a))*2.7));
      return [x*(1-.105*under),y,z*(1-.128*under)+(socket-nose-3.97*cheek)*front,v*(1-.312*eye+.07*front+.09*nose/18-.26*shadow),
        1+.092*cheek,.975-.128*eye-.128*cheek,.99-.066*eye-.093*cheek];
    });
  // Sweep the roots round the crown into a twisted knot. The dark valleys
  // follow the comb lines rather than using the sleeve's repeating weave.
  const crown=Array.from({length:15},(_,j)=>{
    const q=j/14*2.153-.59,z=Math.cos(q);
    return [170+104*Math.sin(q),95*z,88*z,108*z];
  });
  wrap(crown,hair,S,104,1,(x,y,z,v,a,t)=>{
    const ridge=.5+.5*Math.sin(17*a+2.35*t+.51*Math.sin(4*a+5*t));
    const full=.986+.041*ridge;
    return [x*full-34*t**3,y+ridge*1.94,z*full+7+62*t**3,.52+1.05*ridge];
  });
  oval(55,45,50,-36,255,83,hair,S,{seg:19});
  for(let n=0;n<11;n++){
    const locks=[],twine=[];
    for(let j=0;j<=11;j++){
      const t=j/11,h=Math.sin(t*PI),a=n*.5712+1.76*t+.11*Math.sin(7*t+n);
      const radius=16+38*h+4*Math.sin(5*t+n*3),y=212+89*t+5*Math.sin(n+t*4);
      const strand=(r,b)=>[-34+Math.sin(b)*r-8*t,y,78+Math.cos(b)*r];
      locks.push(strand(radius,a));
      twine.push(strand(radius+13*h,a+.13*Math.sin(13*t)));
    }
    tube(locks,16.4,n%2?0x372224:hair,S,14,8);
    tube(twine,4.25,n%3===1?0x57352c:0x432927,S,14,5);
  }
  for(let j=0;j<2;j++)tube(Array.from({length:19},(_,i)=>{
    const a=i*PI/9;
    return [-35+53*Math.sin(a),219+7*j+7*Math.sin(a),83+54*Math.cos(a)];
  }),4,j?copper:coal,A,24,6);
  wrap([[134,101,109,125,.47],[151,110,119,136],[164,107,114,129,.68],[174,112,120,129],[188,109,114,130],[199,104,111,130,.7],[205,96,108,125],[211,90,107,131]],ivory,F,32,.82,
    (x,y,z,v,a,t)=>[x,y-23*Math.abs(Math.sin(a))**2+31*Math.cos(a)-9*t+6*Math.sin(2*a),z,v]);
  for(const s of [-1,1]){
    // Eye corners turn around the temples. Low-poly eyelids follow the
    // eye surface. The fragment shader places the iris behind both lids.
    const eye=(u,t)=>{
      const h=Math.sin(u*PI)**.9,x=18+37*u;
      const y=130.02+3.47*u+h*(-4.21+10.69*t+.361*s+.84*Math.cos(u*PI));
      return [s*x,y,-97+u*10-6.2*h-1.4*Math.sin(t*PI)*h];
    };
    const head=B.bone;
    B.bone=25;
    const sclera=surface(18,6,(u,t)=>[...eye(u,t),.47+.38*(1-t)],s<0);
    const eyeMesh=B.geo(sclera,0,0,0,0xead7c9,S,{keepColor:true});
    // The unused third weight is zero. Tag only the wet part of the eye
    // so the lid and eye can share one skinned draw.
    const ids=eyeMesh.attributes.skinIndex;
    for(let i=0;i<ids.count;i++)ids.setZ(i,26);
    for(const [t,r,c] of [[1,1.02,0x2e1e22],[0,.31,0x994f3e]]){
      const pts=Array.from({length:12},(_,i)=>eye(i/11,t));pts.forEach(p=>p[2]-=.96);
      tube(pts,r,c,S,14,5);
      const lid=surface(18,8,(u,v)=>{
        const [x,y,z]=eye(u,t),arc=Math.sin(u*PI);
        const lift=(t?10.6:-10.65)*v*(.53+.47*arc**.63);
        // A recessed crease follows the upper lid when the eye closes.
        const crease=arc**.641*Math.exp(-((v-.389)**2)/.0056);
        const depth=t?z-.94-1.32*arc*Math.sin(v*PI)+(13.8-4*arc)*v*v+.35*crease
          :z-.39+v*(3.18+v*(13.1-2.18*arc));
        return [x+s*4*v*(u-.5),y+lift,depth,t?.802+.189*v-.462*crease:.751+.204*v];
      },(s<0)===(t===1));
      const skinGeo=B.geo(lid,0,0,0,t?0xb27356:0xc58261,S,{keepColor:true});
      const {skinIndex:ids,skinWeight:w,normal}=skinGeo.attributes;
      for(let i=0;i<ids.count;i++){
        const a=Math.floor(i/19)/8;
        ids.setY(i,head);w.setX(i,1-a);w.setY(i,a);
        if(!t){
          // Blend out into the cheek instead of exposing the lower arc
          // as a separate rim in the side light.
          const p=i%19/18,amount=Math.min(1,.19+a*2.31);
          const n=vec(0,0,0).fromBufferAttribute(normal,i)
            .lerp(vec(s*(.14+.411*p),-.095,-1).normalize(),amount).normalize();
          normal.setXYZ(i,n.x,n.y,n.z);
        }
      }
    }
    B.bone=head;

    // The brow has a thick inner arch and tapers around the temple.
    const arch=(u,v)=>{
      const a=Math.sin(PI*u),w=(.5-v)*(.35+5.52*(1-u)+3.32*a)*Math.min(.36+11*u,1);
      const x=13+54*u;
      return [s*x,148.32+7.89*Math.sin(2.92*u)+w+s*.746*(1-u),-105.4+.0065*x*x-1.37*Math.sin(PI*v),.463+.41*a+.129*v];
    };
    B.geo(surface(23,4,arch,s>0),0,0,0,0x392420,S,{keepColor:true});
    // Trace individual hairs on the curve itself. Even at the temples
    // each root meets the brow and recedes into the skin at the tip.
    for(let j=0;j<21;j++){
      const t=j/23,a=Math.sin(j*57.3+s*76.2);
      tube(Array.from({length:5},(_,i)=>{
        const u=t+i*(.012+.009*t);
        const [x,y,z]=arch(u,.871+.105*a-i*(.194-.064*t));
        return [x,y,z-.22];
      }),(.263+.068*a)*(1-.41*t),j%3===0?0x663929:0x261716,S,4,3);
    }
    B.bone=25;
    // The outside lashes share the same moving margin as the lid.
    for(let j=0;j<7;j++){
      const x=.597+j*.054,q=eye(x,1);
      q[2]-=.96;
      tube([q,[q[0]+s*1.41,q[1]+.51,q[2]-1.37],[q[0]+s*(1.93+.156*j),q[1]+1.56-.56*Math.sin(j*.95),q[2]-2.86]],.196+.033*(j%3),coal,S,3,3);
    }
    const corner=eye(.938,1);
    corner[2]-=.96;
    tube([corner,[s*55.1,134.94,-88.73],[s*57.3,136.24,-87.49]],.716,coal,S,5,4);
    B.bone=head;
    // Gasket band and audio headset.
    tube([[s*75,92,-52],[s*92,140,-28],[s*92,168,3],[s*73,213,6]],14,P.armor2,F);
    disc(39,28,s*103,110,4,coal,A,{rx:0,rz:PI/2});
    disc(36,19,s*117,110,4,ivory,A,{rx:0,rz:PI/2});
    disc(22,10,s*125,110,4,P.accent,A,{rx:0,rz:PI/2});
    box(13,68,47,s*90,99,-37,ivory,A,5,{rz:s*.17});
    light(box(14,34,11,s*91,105,-61,team,G,1.6));
    tube([[s*100,118,-16],[s*93,88,-53],[s*72,64,-79],[s*40,54,-117]],6.3,P.armor2,F);
    // Interleaved braids terminating in copper beads.
    for(let n=0;n<(s===1?3:1);n++){
      const pts=[];
      for(let j=0;j<=12;j++){
        const t=j/12;
        const p=[s*(74+n*9+15*t+Math.sin(5*t)*4),195-t*(122+n*28),-69+n*5-Math.sin(t*3+.3)*8];
        pts.push(p);
        oval(6.2,9.4,6.6,p[0]+1.4*(j%2),p[1],p[2],j%2===0?0x54312b:hair,S,{seg:8,rz:.48*s});
      }
      tube(pts,5.7,hair,S,13);
      const p=pts[11];B.cyl(.007,.007,.012,p[0]*.001,p[1]*.001,p[2]*.001,copper,A,{seg:9});
    }
  }
  // Raised rescue goggles sit above the eyes.
  for(const s of [-1,1]){
    const points=mirrored([[4,-12],[15,-25],[65,-25],[91,-13],[94,23],[4,21]],s);
    panel(points,33,0,205,-119,coal,A,4,{ry:-s*.29,rx:-.11});
    panel(points.map(([x,y])=>[x*.85,y*.79]),19,4*s,206,-131,0x317373,V,2,{ry:-s*.29,rx:-.11});
    box(25,3,3,40*s,217,-132,ivory,A,0,{ry:-s*.27});
  }
  box(18,26,13,0,201,-142,ivory,A,3);
  box(12,14,3,0,203,-149,P.accent,A);
  // The mask edge rises to the nasal bridge, then slopes towards the ears.
  wrap([[0,40,81,58,.61],[16,66,113,67,.7],[41,81,120,72],[75,87,115,69],[89,89,111,69],[94,89,119,72,.74],[97,89,121,71]],0x234340,F,44,.78,
    (x,y,z,q,a,t)=>[x,y+24*Math.exp(-x*x/425)*t*t*Math.max(0,Math.cos(a)),z-6*t*t*Math.exp(-x*x/580),q]);
  for(const s of [-1,1]){
    panel(mirrored([[6,31],[60,56],[74,84],[31,89],[3,100]],s),19,0,0,-111,ivory,A,2,{ry:-s*.34});
    box(26,5,4,s*54,73,-106,P.accent,A,1.2,{ry:-s*.38,rz:s*.47});
  }
  disc(26,25,0,53,-116,coal,A,{seg:24});disc(22,14,0,53,-128,P.accent,A,{seg:24});
  disc(17,8,0,53,-134,gun,A);
  for(let j=-2;j<=2;j++)box(23,2.7,5,0,53+j*4.5,-138,black);
  tube([[-102,116,-14],[-125,91,-42],[-124,77,-96],[-92,62,-126],[-69,58,-136]],2.2,coal);
  box(28,14,16,-64,58,-137,black,F,5.8);
}

export function headgear(k,id){
  if(id===0)driver(k);
  else if(id===1)scout(k);
  else medic(k);
}
