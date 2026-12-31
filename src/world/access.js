import {assemble} from './assemblies.js';
// Walkable decks and ordered landings, low to high. Choose an exterior
// hoist only after neighbouring props and all roofs have been placed.
import * as THREE from 'three';
import {roadDist} from './terrain.js';
import {ground,freeAt,query} from './collision.js';
export const decks=[], roofs=[], lifts=[];
const V=THREE.Vector3;
const steel=0x243443, coat=0xe79124, trim=0xbbc7c4, grip=0x14191d;
export function buildLifts(W,pads){
  for(const s of roofs){
    let best=null,bestCost=-1e3;
    // Favour a wall with open access on the ground and clear space inside
    // the parapet. Do not place a cable in a doorway or on a launch pad.
    for(const [nx,nz,key] of [[1,0,'E'],[-1,0,'W'],[0,1,'S'],[0,-1,'N']]){
      const len=nx?s.w:s.d,along=nx?s.d:s.w;
      if(s.link===key)continue;
      for(const f of [.53,-.53,.31,-.31,.69,-.69,0]){
        if(s.doors.includes(key)&&Math.abs(f)*along<2.64)continue;
        const x=s.x+nx*len+nz*along*f,z=s.z+nz*len-nx*along*f;
        const tx=x-1.32*nx,tz=z-1.32*nz;
        if(!freeAt(tx,tz,.71,s.y))continue;
        const bx=x+2.03*nx,bz=z+2.03*nz,by=ground(bx,bz);
        const h=s.y-by;
        if(h<2.6||h>12||Math.hypot(bx,bz)>168)continue;
        if(pads.some(p=>Math.hypot(bx-p.x,bz-p.z)<3.24)||lifts.some(l=>Math.hypot(bx-l.base.x,bz-l.base.z)<4))continue;
        if(query(bx-1,bz-1,bx+1,bz+1).some(b=>!b.ghost&&b.y1>by+.25&&b.y0<s.y+2.93&&
          bx+.94>b.minX&&bz+.94>b.minZ&&bx-.94<b.maxX&&bz-.94<b.maxZ))continue;
        const diff=Math.max(Math.abs(ground(bx+.64,bz)-by),Math.abs(ground(bx-.64,bz)-by),
          Math.abs(ground(bx,bz-.64)-by),Math.abs(ground(bx,bz+.64)-by));
        // Leave room for the next stride as well as the landing. Prefer a
        // three-metre view down the roof over a close wall of machinery.
        let runway=0;
        for(const step of [.69,1.38,2.07,2.76,3.45]){
          const X=tx-step*nx,Z=tz-step*nz;
          if(Math.abs(X-s.x)>s.w-.49||Math.abs(Z-s.z)>s.d-.49||!freeAt(X,Z,.54,s.y))break;
          runway+=freeAt(X,Z,.84,s.y)?.94:.61;
        }
        const cost=runway+(freeAt(tx,tz,1.02,s.y)?2:0)+(freeAt(bx,bz,1.67,by)?3:0)+
          (freeAt(tx-.84*nx,tz-.84*nz,.61,s.y)?1.4:0)-diff*7-(roadDist(bx,bz)<4.5?4:0)-(s.doors.includes(key)?.45:0)+f*.16;
        if(cost<=bestCost)continue;
        bestCost=cost;
        best={base:{x:bx,z:bz,y:by},top:{x:tx,z:tz,y:s.y},nx,nz,h,angle:Math.atan2(nx,nz),deck:s};
      }
    }
    if(!best)continue;
    assemble(s.frame,()=>{
    lifts.push(best);
    s.turns=[[best.base,best.top]];s.rail=best;
    decks.push(s);
    winch(W,best);
    });
  }
}
function winch({B,D},r){
  const {base,angle,h}=r;
  B.push(base.x,base.y,base.z,angle);
  const glow='glow:65edff:5';
  B.cyl(.758,.808,.43,0,-.175,-.284,steel,'metal',{seg:12});
  B.cyl(.563,.603,.03,0,.045,-.284,0x66767b,'plate',{seg:12});
  B.torus(.685,.028,0,.038,-.284,0,glow,{rx:Math.PI/2});
  const line=-.45;
  B.cyl(.14,.218,.34,0,.223,line,grip,'metal',{seg:10});
  B.cyl(.152,.152,.168,0,.312,line,coat,'paint',{seg:10});
  B.cyl(.026,.026,h+3.38,0,(h+3.38)*.5,line,0xffb739,'paint',{seg:8});
  B.cyl(.006,.006,h+3.38,0,(h+3.38)*.5,line+.023,0,'glow:ffb64c:3',{seg:5});
  {
    // Reflective tracers on the jacket show the direction of travel.
    for(let k=0;k<13;k++){
      const q=.79*(h+2.47)*k/10;
      if(q>h+2.58)break;
      B.cyl(.028,.028,.119,0,q+.57,line,0x674728,'paint',{seg:8});
    }
  }
  for(let i=.664;i<h+2.46;i+=.758){
    B.cyl(.031,.031,.079,0,i,line,steel,'metal',{seg:7});
    B.cyl(.031,.031,.041,0,i+.074,line,trim,'paint',{seg:7});
  }
  for(const side of [-1,1]){
    const x=.874*side;
    B.box(.127,3.47,.17,x,h+1.72,-2.162,steel,'metal');
    B.box(.204,.59,.262,x,h+.79,-2.162,coat,'paint');
    B.box(.071,.811,.054,x,h+1.647,-2.247,0,glow);
    B.box(.193,.207,2.234,x,h+3.38,-1.287,coat,'paint');
    B.rod(new V(x,h+2.38,-2.16),new V(x,h+3.27,-1.255),.053,steel,'metal',6);
    B.cyl(.27,.27,.088,side*.33,h+3.334,line,steel,'metal',{rz:Math.PI*.5,seg:12});
    B.cyl(.162,.162,.088,side*.383,h+3.334,line,trim,'metal',{rz:Math.PI*.5,seg:10});
    B.box(.128,.018,1.21,x,h+.018,-3.012,coat,'paint');
  }
  B.box(1.932,.222,.38,0,h+3.46,line,steel,'metal');
  B.box(1.07,.053,.101,0,h+3.334,line+.123,0,glow);
  B.box(1.934,.256,.26,0,h+3.325,-2.17,steel,'metal');
  D.quad(B.top,0,h+3.327,-2.312,Math.PI,1.21,.257,D.text('LIFT',{w:176,h:40,font:'900 33px Arial',stripe:'#ffae35'}));
  D.quad(B.top,0,h+.037,-3.245,0,1.163,.354,D.hazard(),0xffffff,-Math.PI/2);
  D.quad(B.top,0,h+3.342,-.25,0,.62,.14,D.hazard());
  B.pop();
}