import {assemble} from './assemblies.js';
// Working settlements of the Red Sand basin. The plan also drives terrain pads,
// landing goals, map labels, ground acoustics, interior light probes and loot.
import * as THREE from 'three';
import { flatten, heightAt, hardstand } from './terrain.js';
import * as S from './structures.js';
const PI=Math.PI, H=PI/2;
const v=(...p)=>new THREE.Vector3(...p);
const steel=0x2b353c, zinc=0x9ca9aa, chalk=0xe9d8b9, safety=0xe19526;
const schemes=[0xd45731,0xb47532,0xa7301d,0x287796,0x33756e,0xad7337,0x334e73,0xba7139,0x7c3932,0x436791,0x447c78,0xc9502d];

// x, z, radius of pad, surveyed elevation.
export const sites=[
  [-20,127,22,-2.9], [35,129,21,8.6], [82,105,23,-5.2],
  [132,48,23,6.2], [128,-22,21,2.1], [96,-93,23,12.8],
  [7,-133,22,7.2], [-51,-119,22,-2.84], [-105,-77,22,5.6],
  [-136,-11,21,10.37], [-125,48,21,-2.16], [-84,96,22,6.7]
];
export function planDistricts(map){
  for(const [x,z,r,y] of sites){
    flatten(x,z,r,16+Math.abs(y)*.684,y);
    map.footprints.push({x,z,r:r+2.8});
    map.spawnSquads.push({x,z});
  }
}

function rod(B,a,b,r=.085,c=steel,seg=7) {B.rod(v(...a),v(...b),r,c,'metal',seg);}
function placard(W,label,x,y,z,a,width,bg='#202933'){
  const {D,B}=W;
  D.quad(B.top,x,y,z,a,width,width*.227,D.text(label,{bg,fg:'#fff4d4',stripe:'#e78023',w:496,h:112,font:'900 83px Bahnschrift,Arial'}));
}
function pier(W,x,z,h,w=.43) {
  return assemble('column',()=>{
  const B=W.B;
  B.box(w,h+.25,w,x,h*.5-.125,z,steel,'metal',{grad:.27});
  B.box(w+.34,.56,w+.34,x,.11,z,0x8b8274,'concrete',{grad:.4});
  B.box(w+.044,.19,w+.04,x,.83,z,safety,'paint');
  S.solid(W,x,-.19,z,w,h+.19,w,{kind:'metal'});
  });
}
function tube(W,x,z,y,length,r,c,along=true){
  return assemble('beam',()=>{
  const B=W.B;
  B.push(x,y,z,along?0:H);
  B.cyl(r,r,length,0,0,0,c,'paint',{rz:H,seg:12});
  S.solid(W,0,-r,0,length,2*r,1.86*r,{kind:'metal',noAO:true});
  for(let j=0;j<=4;j++){
    const q=(length-.25)*(j/4-.5);
    B.cyl(r+.066,r+.066,.122,q,0,0,steel,'metal',{rz:H,seg:12});
    B.cyl(r+.079,r+.079,.05,q,0,0,zinc,'metal',{rz:H,seg:12});
  }
  B.pop();
  });
}
function tank(W,x,z,h,r,c){
  return assemble('tank',()=>{
  const B=W.B;B.push(x,0,z);
  B.cyl(r+.17,r+.31,.49,0,.12,0,0x847a6e,'concrete',{seg:20});
  B.cyl(r,r,h,0,h*.5,0,0xc4c4b6,'paint',{seg:24,grad:.32});
  B.cyl(r+.02,r+.02,.96,0,h*.68,0,c,'paint',{seg:24});
  B.cyl(.58*r,r,.43,0,h+.215,0,zinc,'metal',{seg:24});
  B.cyl(.24,.32,.56,0,h+.7,0,steel,'metal');
  for(const yy of [.46,h*.41,h*.6,h-.1]){
    B.cyl(r+.084,r+.084,.082,0,yy,0,steel,'metal',{seg:24});
  }
  for(let k=0;k<10;k++){
    B.push(0,0,0,k*PI/5);
    B.box(.079,.925,.09,0,h+.4,r*.91,steel,'metal');B.pop();
  }
  B.torus(r*.91,.048,0,h+.83,0,safety,'paint',{rx:H});
  for(const dx of [-.31,.31])B.box(.05,h+.72,.05,dx,h*.5+.36,r+.18,steel,'metal');
  for(let yy=.3;yy<h+.6;yy+=.42)B.box(.62,.048,.065,0,yy,r+.18,safety,'paint');
  // Approximate a circular footprint with a few independent strips.
  for(let i=-3;i<=3;i++){
    const xx=i*r/3.5,wide=Math.sqrt(r*r-xx*xx);
    S.solid(W,xx,-.18,0,r/3.5,h+.56,wide*2,{kind:'tower'});
  }
  B.pop();
  });
}
function canopy(W,x,z,rot,w,d,c){
  return assemble('awning',()=>{
  const {B}=W;
  B.push(x,0,z,rot);
  const nx=12,nz=9, g=new THREE.PlaneGeometry(w,d,nx,nz);
  g.rotateX(-H);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const u=2*p.getX(i)/w,t=2*p.getZ(i)/d;
    p.setY(i,3.71+u*t*.73-.57*(1-u*u)-.21*(1-t*t)+.054*(1-t*t)*Math.cos(u*18+t*6));
  }
  g.computeVertexNormals();
  B.geo(g,0,0,0,c,'paint');
  const idx=g.index;
  for(let i=0;i<idx.count;i+=3){const a=idx.getX(i);idx.setX(i,idx.getX(i+1));idx.setX(i+1,a);}
  g.computeVertexNormals();B.geo(g,0,-.032,0,0x875237,'fabric');
  for(const i of [-1,1])for(const j of [-1,1]) {
    const xx=i*w/2,zz=j*d/2,h=3.71+i*j*.73;
    pier(W,xx,zz,h+.23,.15);
    B.cyl(.125,.125,.092,xx,h+.21,zz,safety,'paint',{seg:8});
  }
  for(let i=0;i<=nx;i+=nx){
    for(let j=0;j<nz;j++){
      const k=j*(nx+1)+i;
      B.rod(v().fromBufferAttribute(p,k),v().fromBufferAttribute(p,k+nx+1),.036,steel,'metal');
    }
  }
  B.pop();
  });
}


function hangar(W,x,z,rot,w,d,c,label) {
  return assemble('hangar',()=>{
  const {B}=W;
  const h=3.9, rise=Math.min(4.8,w*.234), foot=w*.5;
  B.push(x,0,z,rot);
  B.box(w+.8,.86,d+.82,0,-.31,0,0x8c847a,'concrete',{grad:.48});
  S.solid(W,0,-.7,0,w+.8,.82,d+.82,{kind:'floor'});
  for(const side of [-1,1]){
    B.box(.23,h,d,side*(foot-.105),h*.5,0,c,'corrugated');
    S.solid(W,side*(foot-.105),0,0,.23,h,d,{kind:'metal'});
    B.box(.34,1.1,d,side*(foot-.073),.54,0,0x505254,'concrete');
    B.box(.45,.29,d+.7,side*foot,h-.1,0,steel,'metal');
    for(let j=-2;j<=2;j++){
      B.box(.44,h+.4,.29,side*(foot-.05),h*.5,j*(d-.46)/4,steel,'metal');
      B.box(.46,.22,.31,side*(foot-.05),1.1,j*(d-.46)/4,safety,'paint');
    }
    const opening=w*.44;
    // Both bay doors stay open. Side wings and lintels stop rounds.
    B.push(0,0,side*d*.5,side>0?0:PI);
    const wing=(w-opening)*.5;
    for(const i of [-1,1]){
      B.box(wing,h,.23,i*(w-wing)*.5,h/2,0,c,'corrugated');
      S.solid(W,i*(w-wing)*.5,0,0,wing,h,.23,{kind:'metal'});
      B.box(.29,h+.12,.56,i*(opening/2+.14),h*.5,0,steel,'metal');
      for(let j=0;j<4;j++)B.box(.31,.17,.15,i*(opening/2+.14),.59+j*.34,.265,safety,'paint',{rz:i*.22});
    }
    for(let i=-7;i<=7;i++){
      const u=i/7.5, top=rise*Math.sqrt(1-u*u);
      B.box(w/15,top,.21,u*foot,h+top*.5,0,i%3?chalk:0xd0bda1,'paint');
      S.solid(W,u*foot,h,0,w/15,top,.21,{kind:'metal',noAO:true});
    }
    B.box(w*.66,1.23,.36,0,h+.6,.11,steel,'metal');
    placard(W,label,0,h+.61,.31,0,5.26);
    B.box(w*.44,.15,.49,0,h-.03,.12,0,'glow:fff1d6:5');
    B.pop();
  }
  // Barrel roof with a translucent skylight, alternating ribs and insulated panels.
  const sections=18;
  for(let i=0;i<sections;i++){
    const a=PI*i/sections, b=PI*(i+1)/sections;
    const ax=foot*Math.cos(a), bx=foot*Math.cos(b), ay=h+rise*Math.sin(a), by=h+rise*Math.sin(b);
    const mid=(ax+bx)*.5, y=(ay+by)*.5, rw=Math.hypot(ax-bx,ay-by), rz=Math.atan2(ay-by,ax-bx);
    B.box(rw+.092,.134,d+.57,mid,y,0,i===9||i===8?0x35465b:i%3?0xd2c5b1:0x988a79,i===9||i===8?'glass':'paint',{rz});
    S.solid(W,mid,Math.min(ay,by)-.04,0,ax-bx,Math.abs(ay-by)+.085,d+.47,{kind:'metal',noAO:true});
    for(let j=-2;j<=2;j++)B.box(rw+.097,.32,.25,mid,y,j*(d+.28)/4,steel,'metal',{rz});
  }
  for(let j=-1;j<=1;j++){
    const z=j*d*.27;
    B.box(w-.18,.164,.17,0,h+.35,z,steel,'metal');
    for(const a of [-1,1]){
      B.box(w*.2,.14,.22,a*w*.245,h+.239,z,0,'glow:fff1d6:5');
      B.box(.095,.018,d-.15,a*2.4,.134,0,safety,'paint');
    }
  }
  for(const i of [-1,1]) {
    S.crate(W,i*(foot-1.69),-i*d*.244,.12,1.45,2.02);
    S.crate(W,i*(foot-1.6),i*d*.11,.12,1.1,1.66);
  }
  B.pop();
  });
}

// Partly collapsed freight trestle, with an opening beneath it and offset spans.
function trestle(W,x,z,rot,c){
  return assemble('bridge',()=>{
  const B=W.B;
  B.push(x,0,z,rot);
  for(const side of [-1,1]){
    const h=side<0?5.12:4.28, len=side<0?14.1:9.8;
    B.push(side*(len/2+1.86),0,0);
    B.box(len,.49,5.47,0,h-.245,0,0x887f74,'concrete',{grad:.24});
    B.box(len,.08,5.24,0,h,0,0x484a4c,'asphalt');
    S.solid(W,0,h-.49,0,len,.54,5.47,{kind:'bridge',noAO:true});
    for(const a of [-1,1]) {
      B.box(len,.35,.24,0,h-.27,a*2.69,c,'paint');
      B.box(len,.065,.206,0,h-.73,a*2.5,safety,'paint');
      B.box(len,.29,.19,0,h-.565,a*2.5,steel,'metal');
      B.box(len-.33,.025,.12,0,h+.045,a*2.22,safety,'paint');
      for(let j=0;j<4;j++){
        const xx=(j/3-.5)*(len-.37);
        B.box(.11,1.08,.095,xx,h+.33,a*2.63,steel,'metal');
        if(j!==3)B.box(len/3+.01,.065,.081,xx+len/6-.04,h+.85,a*2.63,steel,'metal');
      }
      for(const xx of [-1,1]){
        pier(W,xx*(len/2-1.32),a*1.86,h-.31,.73);
        rod(B,[xx*(len/2-1.32),h-2.15,a*1.86],[xx*(len/2-3.6),h-.43,a*1.86],.142);
      }
    }
    for(let i=0;i<10;i++){
      const sy=-1.84+i*.41, q=-side*len*.5;
      rod(B,[q,h-.23,sy],[q-side*(.55+.48*Math.sin(i*5)),h-.56+.39*Math.sin(i),sy+.16],.045,steel);
    }
    if(side<0){
      S.crate(W,-1,.51,h+.043,1.31,1.94);
      S.crate(W,-2,-1.24,h+.043,1.73,1.38);
    }
    B.pop();
  }
  for(const i of [-1,1])S.cable(W,v(-1.91,4.8,i*2.5),v(1.91,4.1,i*2.5),1.72,.083);
  B.pop();
  });
}
function antenna(W,x,z,c) {
  return assemble('tower',()=>{
  const B=W.B;B.push(x,0,z);
  B.cyl(3.1,3.6,1.32,0,.52,0,0x938577,'concrete',{seg:12});
  B.cyl(1.64,2.28,8.7,0,5,0,0xd6d3bd,'paint',{seg:16});
  for(const y of [2,3,8.6])B.cyl(y<4?2.32:2.06,y<4?2.32:2.06,.31,0,y,0,c,'paint');
  S.solid(W,0,-.11,0,5.62,1.29,5.62,{kind:'tower'});
  S.solid(W,0,1.1,0,3.48,8.62,3.48,{kind:'tower'});
  B.push(0,9.51,0,1.54,.705);
  const profile=Array.from({length:13},(_,i)=>[i*.594,(i/12)**2*2.37]);
  B.lathe([...profile,...profile.slice().reverse().map(([r,h])=>[r,h-.19])],0,0,0,0xd8ddda,'paint',{seg:40});
  B.torus(7.09,.152,0,2.37,0,c,'paint',{rx:H});
  for(let j=0;j<16;j++){
    B.push(0,0,0,j*PI/8);
    for(let k=0;k<12;k+=3)rod(B,[0,profile[k][1]-.23,profile[k][0]],[0,profile[k+3][1]-.23,profile[k+3][0]],.072,steel);
    rod(B,[0,-.74,0],[0,1.93,6.96],.079);
    if(j%4===0)rod(B,[0,2.32,6.92],[0,6.03,0],.074);
    B.pop();
  }
  B.cyl(.29,.72,1.04,0,5.99,0,c,'metal');
  B.sphere(.22,0,6.58,0,0,'glow:ff2a14:8');
  B.pop(); B.pop();
  });
}


function drill(W,x,z,rot,c) {
  return assemble('tower',()=>{
  const B=W.B;
  B.push(x,0,z,rot);
  B.box(8.2,.5,5.15,0,.01,0,0x938c7a,'concrete');
  S.solid(W,0,-.23,0,8.2,.49,5.15,{kind:'floor'});
  for(const side of [-1,1]){
    for(const k of [-1,1]){
      const ax=2.44*k;
      rod(B,[ax,0,side*1.95],[.39*k,9.2,.52*side],.31,steel);
      for(let i=0;i<4;i++){
        const scale=1-i*.205;
        rod(B,[ax*scale,2.3*i,side*1.95*scale],[-ax*(scale-.21),2.3*(i+1),side*1.95*(scale-.185)],.085,c);
      }
      S.solid(W,ax*.91,.28,side*1.72,.65,2.61,.62,{kind:'metal'});
    }
    B.box(.53,1.04,6.2,side*2.8,1.35,0,c,'metal');
    S.solid(W,side*2.8,.83,0,.53,1.04,6.2,{kind:'metal'});
  }
  for(let i=0;i<5;i++){
    const y=.7+i*1.81,r=1.01-i*.13;
    B.cyl(r,r+.035,1.72,0,y+.7,0,c,'paint',{seg:14});
    B.cyl(r+.12,r+.12,.24,0,y,0,steel,'metal',{seg:14});
  }
  S.solid(W,0,.26,0,1.69,8.65,1.69,{kind:'tower'});
  B.push(0,9.1,0,0,0,-.19);
  B.box(17.8,1.09,1.4,-1,0,0,c,'paint',{bevel:.12});
  B.box(17.88,.16,1.41,-1,-.39,0,steel,'metal');
  for(let i=-7;i<=6;i++)B.box(.2,.97,1.42,i,.06,0,safety,'paint',{rz:-.29});
  B.cyl(.89,.89,2.11,0,-.07,0,steel,'metal',{rx:H});
  B.cyl(.54,.54,2.2,0,-.07,0,safety,'paint',{rx:H});
  B.box(1.16,3.9,1.68,-9.43,-.83,0,steel,'metal',{bevel:.16});
  B.pop();
  for(const a of [-.46,.46])rod(B,[7.36,7.71,a],[7.36,.31,a],.079,zinc);
  B.cyl(1.12,1.43,1.24,7.36,.59,0,steel,'metal');
  S.solid(W,7.36,0,0,2.04,1.24,2.04,{kind:'tower'});
  B.pop();
  });
}

// Place structures directly in axis-aligned world space. The local industrial pieces
// use quarter-turns, so their collision, backplates and doors rotate together.
export function buildDistricts(map,create,names) {
  for(const [k,[x,z,r,y]] of sites.entries()){
    const W=create(),B=W.B,c=schemes[k];
    const ground=(a,b)=>heightAt(x+a,z+b);
    const hut=(a,b,w,d,h,doors='SN',plant=-1)=>{
      const px=x+a,pz=z+b,py=ground(a,b);
      hardstand(px,pz,w+3.7,d+4.2);
      S.building(W,px,pz,py,w,d,h,{accent:c,wall:k%3===2?0xbaafa0:0xd1ccc1,
        num:100+k,doors:doors.split(''),logo:false});
      if(plant>=0)S.facility(W,px,py+h,pz,plant,c);
    };
    const freight=(a,b,turn=false,layers=1)=>{
      const h=ground(a,b);
      for(let i=0;i<layers;i++)S.container(W,x+a,z+b,h+2.9*i,turn,i%2===0?c:null);
      hardstand(x+a,z+b,turn?8.8:4.3,turn?4.3:8.8);
    };
    const chest=(a,b,h=1.35,s=2.1)=>S.crate(W,x+a,z+b,ground(a,b),h,s);
    const rail=(a,b,turn=false)=>S.barrier(W,x+a,z+b,ground(a,b),turn?H:0);
    const cache=(a,b)=>map.loot.push({x:x+a,z:z+b,y:ground(a,b)});
    const pad=(a,b)=>S.jumpPad(W,x+a,z+b,ground(a,b));
    const silo=(a,b,h)=>S.tower(W,x+a,z+b,ground(a,b),h,{accent:c,label:names[k]});
    const bay=(a,b,turn,w,d,name)=>{
      B.push(x,ground(a,b),z);
      hangar(W,a,b,turn?H:0,w,d,c,name);B.pop();
      const wx=turn?d:w, wz=turn?w:d;
      hardstand(x+a,z+b,wx+3,wz+4);
      W.rooms.push({x:x+a,z:z+b,w:wx*.5,d:wz*.5,y0:ground(a,b),y1:ground(a,b)+5.45,lightY:ground(a,b)+3.66,tint:0xffdeb7});
      map.loot.push({x:x+a+(turn?-.8:1.6),z:z+b+(turn?1.62:-.8),y:ground(a,b)+.128,indoor:true});
    };
    B.push(x,y,z);
    switch(k) {
      case 0: // South market, protected by two sails
        canopy(W,6,5,0,8,10,0xc94919);canopy(W,5,-7,0,10,9,0xe8c28c);
        tank(W,-12,-10,5,2.1,c);break;
      case 1:
        trestle(W,0,-5,0,c);break;
      case 2: // Mineral extraction
        drill(W,-6,2,H,c);tank(W,10,-8,11,2.84,c);tank(W,3,-11,7,2.36,0xf7bb32);
        tube(W,6,-7.4,4.63,10.2,.45,c);break;
      case 3:
        canopy(W,-9,10,H,7,11,0x476b84);break;
      case 4:
        canopy(W,-6,8,0,10,11,0xd6c392);canopy(W,6,7,0,9,9,0x427373);
        tank(W,13,-5,3.9,1.73,c);break;
      case 5:
        antenna(W,-7,1,c); break;
      case 6:
        assemble('bridge',()=>{
        for(const a of [1,-1]){
          pier(W,-7+a*5.8,3,6.45,.62);pier(W,-7+a*5.8,5,6.45,.62);
          tube(W,-7,4+a*.57,6.36,18,.45,a>0?c:safety);
        }
        B.box(8.9,1.88,.38,-7,6.04,5.08,steel,'metal');
        placard(W,'NORTH  06',-7,6.02,5.29,0,7.4);
        S.solid(W,-7,5.1,5.08,8.9,1.88,.38,{kind:'metal',noAO:true});
        });
        break;
      case 7:
        trestle(W,4,2,H,c);break;
      case 8:
        canopy(W,-4,-7,H,8.4,11.9,0xb74a24);
        canopy(W,9,-7,H,9,8,0xe9c990);break;
      case 9:
        antenna(W,-5,-2,c);tank(W,-5,10,6,1.95,c);break;
      case 10:
        drill(W,0,-6,0,c);tank(W,-12,-6,8,2.4,c);tank(W,-12,1,6,2.35,c);break;
      case 11:
        for(const i of [-1,1]){
          pier(W,i*9.2,4,5.42,.52);
          tube(W,0,4+i*.37,5.72,18.5,.33,c);
        }
        break;
    }
    B.pop();
    switch(k){
      case 0:
        hut(-7,4,10,13,6.5,'SN');chest(5,-5);chest(8,6,1.85);freight(-1,-15,true);
        rail(9,-1,true);cache(4,4);cache(8,-9);pad(13,-3);break;
      case 1:
        hut(8,7,12,9,4.72,'EW');freight(-10,6,true,2);chest(1,0);chest(-6,-13);rail(-3,8);pad(2,-9);cache(-5,-4);cache(1,6);break;
      case 2:
        hut(7,7,10,11,6.7,'EW',1);freight(-13,4);freight(-4,13,true);
        chest(-3,-10);chest(1,1,1.72);cache(-8,7);cache(11,-1);pad(0,8);break;
      case 3:
        bay(4,-4,true,13.2,20,'EAST FREIGHT');freight(3,10,true,2);freight(12,9);chest(-11,9);rail(-10,2);cache(-6,9);break;
      case 4:
        hut(-3,-6,13,9,4.24,'EW');chest(1,7);chest(-9,10,1.14,2.47);
        freight(-13,-4);cache(6,7);cache(-5,6);silo(12,-13,8);break;
      case 5:
        hut(7,-3,9,15,7.92,'SN');chest(-3,9);chest(-11,-8,1.81);rail(0,0,true);
        freight(7,10,true);pad(-2,-6);cache(-9,6);cache(9,-13);break;
      case 6:
        hut(6,2,12,14,8.2,'SN',2);freight(6,-11,true);silo(-17,1,12);
        chest(1,13);rail(-12,-3,true);cache(3,-8);cache(-14,8);break;
      case 7:
        freight(-6,-9,true,2);freight(-7,-5,true);freight(-10,6,false,2);
        freight(-2,6);freight(12,2);chest(-5,0);chest(10,-8);rail(-9,12);
        cache(3,4);cache(-6,8);pad(11,10);break;
      case 8:
        hut(-8,6,10,9,4.3,'SN');freight(5,8,true);chest(6,-7);rail(-2,-5,true);
        chest(10,1,1.31);cache(-6,-5);cache(10,-6);break;
      case 9:
        hut(8,0,8.8,12,5.62,'EW');chest(4,-11,1.83);chest(-13,-4);rail(-8,5);
        cache(6,11);cache(-11,0);pad(0,-8);break;
      case 10:
        hut(5,7,13,9,4.51,'EW');freight(-7,8);chest(13,-3,1.42);rail(-4,-12);
        cache(-5,2);cache(9,-10);break;
      case 11:
        bay(-3,-6,false,14.2,12.5,'YARD  11');freight(11,-3);freight(8,10,true,2);
        chest(-9,11);chest(2,9);cache(-4,9);pad(12,4);break;
    }
    hardstand(x,z,k%3===2?21:12,k%3===1?19:10);
    map.names.push({x,z,name:names[k]});
  }
}
