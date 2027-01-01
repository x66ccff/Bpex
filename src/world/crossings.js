// Two traversable highway crossings. Local X follows the span, local Z
// follows the road. Both ends have foot access and the centre lane stays
// open to squads on the ground. The whole crossing is one structural frame.
import * as THREE from 'three';
import {assemble} from './assemblies.js';
import {decks} from './access.js';
import {heightAt,flatten,hardstand} from './terrain.js';
import {solid,crate,barrier} from './structures.js';
const sites=[
  [0,76,.87,0,18,'南线转运站'],
  [-81,0,1.48,1,21,'西岸泵站']
];
export function reserveRoutes(m){
  for(const [x,z,y] of sites){
    flatten(x,z,15.4,11.6,y);
    m.footprints.push({x,z,r:16.7});
  }
}
const iron=0x33434b,edge=0x829098,cream=0xddd9c9,black=0x202b31,amber=0xe6a332;
const v=(...a)=>new THREE.Vector3(...a);
export function routes(m,newW){
 for(const [x,z,base,west,n,name] of sites){
  const W=newW(),{B,D}=W;
  const h=n*.238,colour=west?0x147b9a:0xb33e24;
  const w=9.55,d=2.62;
  const angle=west?Math.PI/2:0;
  const art=(a,b,c,X,Y,Z,k=iron,mat='paint',options)=>B.box(a,b,c,X,Y,Z,k,mat,options);
  const line=(p,q,r,c=iron)=>B.rod(v(...p),v(...q),r,c,'metal',7);
  const text=(x,y,z,s,w,t)=>D.quad(B.top,x,y,z,s>0?0:Math.PI,w,w*.182,D.text(t,{bg:'#202c35',fg:'#fff5d9',stripe:west?'#4dd4f0':'#f19037',font:'900 66px Bahnschrift,Arial',w:600,h:106}));
  const slab=(X,Y,Z,a,b,c,k,mat='paint',kind='metal')=>{
    art(a,b,c,X,Y+b*.5,Z,k,mat);
    solid(W,X,Y,Z,a,b,c,{kind,noAO:Y>1.82});
  };
  const world=(x,y,z)=>v(x,y,z).applyMatrix4(B.top);
  m.names.push({x,z,name});
  hardstand(x,z,west?9:21,west?21:9);
  B.push(x,base,z,angle);
  assemble('bridge',()=>{
    const deck={x,z,w:west?d:w,d:west?w:d,y:base+h,turns:[]};
    decks.push(deck);
    slab(0,h-.31,0,2*w,.31,2*d,edge,'plate','bridge');
    for(let i=-6;i<=6;i++){
      const X=i*1.38;
      art(.024,.012,5.23,X,h,0,iron);
      art(.182,.42,5.31,X,h-.407,0,iron,'metal');
      for(const s of [-1,1])art(.15,.38,.084,X,h-.312,s*2.727,edge);
    }
    for(const s of [-1,1]){
      const Z=s*d,X=s*7.68;
      art(19.19,.56,.156,0,h-.276,Z,iron,'metal');
      art(19.22,.18,.194,0,h-.391,Z,colour);
      art(19.24,.072,.2,0,h-.078,Z,amber);
      art(18.83,.012,.092,0,h+.001,1.63*s,cream);
      for(let i=-9;i<=9;i+=2)art(.632,.013,.116,i,h+.002,s*1.82,amber);
      for(const side of [-1,1]){
        const z0=side*1.817;
        slab(X,-.208,z0,1.13,1.34,1.17,0x968e80,'concrete','base');
        slab(X,1,z0,.762,h-1.27,.763,iron,'metal');
        for(const [Y,b,k] of [[.83,.201,colour],[.999,.085,cream],[h-.69,.335,colour]]){
          const a=Y<1?1.17:1.023;
          art(a,b,a,X,Y,z0,k);
        }
        art(.178,h-1.7,.093,X,h*.5+.295,z0+side*.392,amber);
        line([X,h-1.98,z0],[X-s*2,h-.449,z0],.218);
        for(let k=-1;k<=1;k+=2)art(.067,h-1.69,.083,X+.329*k,h*.5+.293,z0+side*.381,edge,'metal');
      }
      // Alternating entries leave the downhill half of the road visible.
      const sign=west?-s:s,run=.424,toe=d+n*run;
      const approach=world(X,0,sign*(toe+.96));
      approach.y=heightAt(approach.x,approach.z);
      deck.turns.push([approach,world(X,h,.52*sign)]);
      const start=approach.y-base;
      for(let i=0;i<n;i++){
        const top=start+(h-start)*(i+1)/n,edgeZ=sign*(toe-i*run),z0=edgeZ-sign*run*.5;
        // Closed stringers keep a mover from getting wedged below a step.
        solid(W,X,-.211,z0,2.5,top+.211,run,{kind:'tread',noAO:true});
        art(2.5,.113,run+.007,X,top-.056,z0,edge,'plate');
        art(2.49,.052,.08,X,top-.021,edgeZ-.034*sign,i%4?cream:amber);
        art(2.38,top+.018,run+.001,X,(top-.227)*.5,z0,iron,'metal',{grad:.45});
        if(i%4===1)for(const t of [-1,1]){
          art(.08,.152,run+.003,X+t*1.192,top-.205,z0,colour);
          art(.049,.058,.181,X+t*1.242,top-.19,z0,0,'glow:ffc577:4');
        }
      }
      for(const t of [-1,1]){
        const a=X+t*1.242;
        line([a,start-.091,sign*toe],[a,h-.091,sign*d],.092);
        line([a,start+.041,sign*toe],[a,h+.041,sign*d],.04,amber);
        const span=toe-d;
        art(.181,.304,Math.hypot(span,h-start),a-t*.027,(start+h)/2-.238,sign*(toe+d)/2,colour,'paint',{rx:sign*Math.atan2(h-start,span)});
        art(.152,.412,span,a-t*.021,.098,sign*(toe+d)/2,black);
        for(let j=0;j<3;j++){
          const z0=d+span*j*.25,hi=h-.32-(h-start)*j*.25;
          art(.186,hi,.25,a-t*.028,hi*.5,sign*z0,edge,'metal');
          line([a,.257,sign*(z0+span*.25)],[a,hi-.192,sign*z0],.104,edge);
          art(.209,.452,.294,a-t*.032,.444,sign*z0,colour);
        }
        for(let i=0;i<4;i++)art(.098,.019,.456,X+(.243+i*.305)*t,h+.016,sign*.985,amber,'paint',{ry:sign*t*.53});
      }
      for(const dx of [-2.75,0,2.75]){
        art(1.96,.16,.602,dx,h-.443,s*1.531,black);
        art(1.74,.051,.4,dx,h-.535,s*1.531,0,'glow:ffedc7:5');
      }
      const label=west?'P-04   WATER WORKS':'S-07    SHUTTLE';
      if(!west){
        // Open-ended freight cabin, staggered armour and paired firing ports.
        const side=s*2.348;
        for(const a of [-4.55,-1.53,1.53,4.55]){
          slab(a,h,side,.36,2.97,.467,colour);
          art(.196,2.62,.053,a,h+1.41,side+s*.25,cream);
          art(.44,.223,.54,a,h+.292,side,black);
          line([a,h+2.2,side],[a,h+2.99,side-.818*s],.106,amber);
        }
        for(const i of [-1,0,1]){
          const tall=i===s, a=3.04*i,top=tall?2.34:.908;
          slab(a,h,side,2.87,top,.29,i?cream:colour,i&&tall?'corrugated':'paint');
          art(2.81,.234,.04,a,h+.332,side+.155*s,colour);
          art(2.95,.097,.385,a,h+top,side,iron);
          if(!tall)art(2.61,.098,.037,a,h+.824,side-.164*s,amber);
          else {
            art(1.865,1.353,.044,a,h+1.41,side+.164*s,colour);
            text(a,h+1.42,side+.192*s,s,1.761,'   07  /  CARGO');
            for(let j=-1;j<=1;j++)art(.64,.093,.07,a,h+.938+j*.146,side+.221*s,black);
          }
        }
        slab(0,h+2.242,side,9.572,.745,.431,colour);
        text(0,h+2.588,side+s*.225,s,3.67,label);
        art(8.95,.052,.052,0,h+2.871,side-s*.223,0,'glow:ffc17a:5');
        for(let j=0;j<5;j++)art(.169,.385,.091,s*(2.36+j*.35),h+2.584,side+s*.237,cream,'paint',{rz:-.4*s});
      }else{
        // Process pipes hung on a braced gantry. Each tower shelters a
        // stairhead. The centre has a clear view over the west approach.
        const side=s*2.419;
        slab(0,h,side,9.38,.811,.276,colour);
        art(9.47,.102,.363,0,h+.814,side,iron);
        for(let j=-4;j<=4;j++)art(.071,.71,.34,j,h+.37,side,edge,'metal');
        art(4.237,.686,.061,0,h+.427,side+s*.173,black);
        text(0,h+.44,side+s*.212,s,3.515,label);
        const a=4.018*s;
        slab(a,h,side,1.359,4.37,.642,iron,'metal');
        art(1.16,3.725,.19,a,h+2.12,side+s*.366,colour);
        art(.762,.103,.105,a,h+3.676,side+s*.501,0,'glow:89eaff:6');
        for(let j=0;j<6;j++)art(.811,.159,.228,a,h+1.44+j*.249,side+s*.432,j?black:amber);
        line([a,h+1.27,side],[a,h+3.387,0],.187,edge);
        for(const [k,r] of [[.647,.477],[1.478,.242]]){
          const z=s*k,y=h+3.46;
          B.cyl(r,r,10.22,0,y,z,k>1?amber:colour,'paint',{rz:Math.PI/2,seg:16});
          solid(W,0,y-r,z,10.22,2*r,2*r,{kind:'metal',noAO:true});
          for(let j=-5;j<=5;j+=2){
            B.cyl(r+.07,r+.07,.168,j,y,z,iron,'metal',{rz:Math.PI/2,seg:14});
            if(Math.abs(j)===5)B.cyl(r+.12,r+.12,.072,j,y,z,cream,'paint',{rz:Math.PI/2,seg:14});
          }
        }
        slab(a,h+2.842,0,.465,.266,5.53,iron,'metal');
        // End manifold. Four feeds come together above the deck, then
        // two curved elbows turn down into an offset pump on the verge.
        const X=s*5.121,Y=h+3.457,Z=s*4.61;
        slab(X,Y-.67,0,.5,1.341,3.82,iron,'metal');
        for(const sign of [-1,1]){
          const x=X+sign*.436;
          const curve=new THREE.CatmullRomCurve3([v(X+sign*.125,Y,s*1.384),v(x,Y,s*2.744),v(x,Y,s*3.71),v(x,Y-.328,s*4.368),v(x,Y-1.11,Z),v(x,Y-1.73,Z)],false,'catmullrom',.43);
          const r=sign>0?.332:.249;
          B.geo(new THREE.TubeGeometry(curve,15,r,12),0,0,0,sign>0?colour:amber,'paint');
          B.cyl(r+.069,r+.069,.137,x,Y,s*3.219,black,'metal',{rx:Math.PI/2});
        }
        solid(W,X,Y-.45,s*2.883,1.49,.8,2.629,{kind:'metal',noAO:true});
        const cap=h+1.871;
        B.cyl(1.021,1.063,cap,X,cap*.5,Z,0x7f928e,'metal',{seg:18});
        solid(W,X,-.19,Z,1.987,cap+.43,1.987,{kind:'tank'});
        for(const [q,k,t] of [[.07,black,.55],[.58,colour,.49],[1.68,iron,.17],[cap*.52,colour,1.79],[cap-.35,iron,.42],[cap,cream,.18]])
          B.cyl(1.103,1.103,t,X,q,Z,k,'paint',{seg:18});
        for(let i=0;i<6;i++){
          const a=i*Math.PI/3;
          art(.11,cap-.71,.11,X+1.076*Math.cos(a),cap*.497,Z+1.076*Math.sin(a),edge,'metal');
        }
        const F=Z+s*1.094;
        text(X,cap*.54,F+s*.024,s,1.315,'P 04');
        B.cyl(.232,.232,.472,X,1.264,F,iron,'metal',{rx:Math.PI/2});
        B.torus(.336,.047,X,1.264,F+s*.262,0xc73815,'paint');
        for(let i=0;i<3;i++)art(.651,.041,.038,X,1.264,F+s*.256,colour,'metal',{rz:Math.PI/3*i});

      }
    }
    if(!west){
      slab(0,h+2.909,0,9.89,.276,5.11,edge,'plate','roof');
      for(let i=-2;i<=2;i++){
        art(.133,.198,5.18,i*2.1,h+3.149,0,iron,'metal');
        art(.513,.073,2.443,i*2.126,h+2.89,0,0,'glow:fff0cf:4');
      }
    }
  });
  B.pop();
  for(const s of [-1,1]){
    const x0=x+(west?s*6.22:s*11.91),z0=z+(west?s*11.91:-s*5.51);
    crate(W,x0,z0,heightAt(x0,z0),s<0?1.47:2.138,2.19);
    const a=x+(west?-s*11.45:-s*5),b=z+(west?s*5.4:s*11.45);
    if(!west&&s<0)serviceRig(W,5.26,67.57,0);
    else barrier(W,a,b,heightAt(a,b),angle,3.4);
    // Keep the long side parallel to the parapet so players can sprint
    // shoulder to shoulder through the middle, clear of either cache.
    const loc=west?{x:x-1.69*s,z:z-2.57*s}:{x:x-2.4*s,z:z-1.61*s};
    m.loot.push({...loc,y:base+h});
  }
 }
}

// Parked service tanker, short engine bay and a low gap under the axles.
// Wheels, cab, tank and chassis belong to the same breakable vehicle.
function serviceRig(W,x,z,a){
  assemble('tank',()=>{
    const {B,D}=W;
    B.push(x,heightAt(x,z)-.04,z,a);
    const box=(w,h,d,x,y,z,c,m='paint',o)=>B.box(w,h,d,x,y,z,c,m,o);
    const orange=0xbc4923,off=0x11191d,ry=Math.PI/2;
    const bar=(p,q,r=.023,k=iron)=>B.rod(v(...p),v(...q),r,k,'metal',6);
    const stripe=D.hazard(282,58);
    const stencil=(t)=>D.text(t,{bg:null,font:'900 84px Bahnschrift,Arial',w:240,h:90});
    const axle=(x,y,z,r,d,k)=>B.cyl(r,r,d,x,y,z,k,'metal',{rz:ry,seg:18});
    const tank=(r,d,z,k,m='paint')=>B.cyl(r,r,d,0,1.878,z,k,m,{rx:ry,seg:24});
    box(2.28,.56,6.39,0,.804,0,black,'metal');
    solid(W,0,.372,0,2.45,.79,6.47,{kind:'metal'});
    box(2.34,1.7,1.971,0,1.669,-2.038,orange,'paint',{bevel:.122,grad:.54});
    solid(W,0,1,-2.01,2.354,1.578,2.074,{kind:'metal'});
    box(2.396,.15,2.092,0,2.522,-2.044,cream,'paint',{bevel:.036});
    box(2.179,.847,.109,0,2.038,-3.024,off,'rubber',{bevel:.048});
    box(2.416,.081,.403,0,2.472,-2.979,black,'metal',{rx:-.1,bevel:.032});
    box(1.491,.167,.202,0,2.63,-2.593,iron,'metal');
    box(1.731,.613,.095,0,1.245,-3.025,black,'rubber');
    for(let j=0;j<6;j++)box(1.606,.057,.122,0,.988+j*.101,-3.051,j===5?cream:iron,'metal',{rx:.38});
    box(.232,.179,.094,0,1.244,-3.109,edge,'metal',{bevel:.034});
    box(2.49,.329,.32,0,.733,-3.175,iron,'metal',{bevel:.067,grad:.43});
    D.quad(B.top,0,.74,-3.34,Math.PI,.669,.162,stripe);
    for(const s of [-1,1]){
      box(1.012,.723,.058,s*.535,2.034,-3.079,0,'glass',{rx:.046,bevel:.027});
      bar([s*.428,1.632,-3.161],[s*.668,1.792,-3.162]);
      bar([s*.192,1.729,-3.164],[s*.921,1.824,-3.144],.017,black);
      box(.416,.107,.218,s*.535,2.702,-2.598,0,'glow:ff871c:2.3',{bevel:.041});
      box(.312,.462,.183,s*.996,1.186,-3.015,off,'rubber',{bevel:.05});
      box(.205,.134,.057,s*.998,1.242,-3.111,0,'glow:ffe4ad:3.8');
      box(.197,.068,.057,s*.998,1.078,-3.111,0,'glow:ff912d:2.1');
      box(.153,.206,.198,s*.677,.626,-3.278,orange,'paint',{bevel:.041});
      B.torus(.089,.022,s*.677,.556,-3.386,edge);
      box(.054,1.261,1.651,s*1.164,1.81,-2.073,off,'rubber');
      box(.073,.483,1.574,s*1.173,1.454,-2.075,orange,'paint',{bevel:.032});
      box(.078,.648,1.453,s*1.181,2.047,-2.083,0,'glassBlue',{bevel:.039});
      box(.066,.713,.041,s*1.21,2.05,-2.431,black,'metal');
      box(.081,.073,.227,s*1.228,1.545,-1.559,black,'rubber');
      bar([s*1.143,2.34,-2.799],[s*1.443,2.303,-2.943],.037);
      bar([s*1.18,1.718,-2.802],[s*1.435,1.84,-2.929]);
      box(.231,.507,.13,s*1.434,2.07,-2.947,iron,'metal',{bevel:.052});
      box(.168,.406,.062,s*1.434,2.07,-2.904,0,'glass');
      box(.206,.057,.049,s*1.434,1.984,-3.006,amber);
      D.quad(B.top,s*1.217,1.472,-2.289,s*ry,.653,.259,stencil('S - 07'));
      box(.17,.185,4.197,s*1.133,1.164,.983,iron,'metal');
      D.quad(B.top,s*1.223,1.174,-.448,s*ry,.773,.139,stripe);
      box(.058,.169,2.782,s*1.193,.673,1.593,iron,'metal');
      box(.49,.521,.75,s*.955,.674,-.364,0x657270,'metal',{bevel:.063});
      box(.197,.12,1.052,s*1.236,.687,-1.33,edge,'plate');
      for(const dz of [-2,1,2.414]){
        const X=1.115*s;
        axle(X,.552,dz,.577,.399,off);
        axle(X+s*.193,.552,dz,.391,.057,black);
        axle(X+s*.208,.552,dz,.314,.061,edge);
        axle(X+s*.229,.552,dz,.268,.053,iron);
        axle(X+s*.251,.552,dz,.129,.114,edge);
        B.torus(.632,.073,X+s*.166,.552,dz,iron,'paint',{ry,arc:Math.PI});
        for(let i=0;i<8;i++){
          const a=i*ry*.5;
          axle(X+s*.261,.552+.19*Math.cos(a),dz+.19*Math.sin(a),.034,.032,i%2?edge:off);
        }
        solid(W,X,0,dz,.44,1.174,1.19,{kind:'metal'});
        for(let i=0;i<22;i++){
          const a=i*Math.PI/11;
          box(.414,.083,.126,X,.552+.56*Math.cos(a),dz+.56*Math.sin(a),black,'rubber',{rx:a,rz:i%2?.056:-.056});
        }
      }
      D.quad(B.top,s*1.054,1.928,.722,s*ry,.828,.283,stencil('FUEL'));
      for(const y of [1.476,2.337]){
        bar([s*.967,y,-.862],[s*.967,y,2.917],.036,edge);
      }
      box(.283,.253,.266,s*.998,.862,3.142,0xbd271a,'paint',{bevel:.036});
      box(.204,.09,.04,s*.998,.884,3.275,0,'glow:ff3012:2');
    }
    for(const x of [.413,.831])bar([x,.753,3.2],[x,2.785,3.2],.034,edge);
    for(let i=0;i<7;i++){
      const y=1.004+i*.27;
      bar([.41,y,3.19],[.836,y,3.19],.029);
      if(i%3===0)bar([.524,y,2.632],[.524,y,3.19],.04);
    }
    box(2.41,.182,.235,0,.57,3.174,iron,'metal',{bevel:.036});
    D.quad(B.top,0,.574,3.302,0,.907,.133,stripe);
    bar([-.632,1.684,2.782],[-.632,1.684,3.208],.142);
    bar([-.632,.878,3.208],[-.632,1.714,3.208],.133);
    B.torus(.186,.029,-.63,1.381,3.364,orange,'paint');
    bar([-.63,1.381,3.166],[-.63,1.381,3.364],.046);
    bar([-.808,1.381,3.364],[-.45,1.381,3.364],.018);
    tank(1.015,3.899,1.008,0xadb9ad,'paint');
    solid(W,0,1.023,.994,1.94,1.82,3.918,{kind:'tank'});
    for(const dz of [-.794,-.583,.722,1.381,2.585,2.811])tank(1.049,dz===.722?.996:.145,dz,dz===.722?orange:iron);
    tank(.572,.173,2.986,iron,'metal');tank(.417,.207,3.036,edge);
    B.cyl(.32,.345,.198,0,2.938,1.27,iron,'metal');
    D.quad(B.top,0,1.923,3.147,0,.684,.282,D.hazard(192,96));
    B.pop();
  });
}
