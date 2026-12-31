import {assemble} from './assemblies.js';
import * as THREE from 'three';
const pi=Math.PI;
const dark=0x262b33,steel=0x4b5967,silver=0x929d9d,cream=0xd9dbd0,ochre=0xe89a14,cold=0x178883;

function cable(B,points,r,c,m='metal',n=15){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)),false,'catmullrom',.48);
  B.geo(new THREE.TubeGeometry(curve,n,r,8,false),0,0,0,c,m);
}
export function lift(W,y,S) {
  return assemble('tower',()=>{
  // A maintenance jib reaches over the western container. Its base does
  // not extend out into the playable approach between the two sheds.
  const {B,D}=W, H=10.7;
  B.push(-18.68,y,14.047);
  const deck=(x,y,z,w,h,d,c,m='metal')=>{
    B.box(w,h,d,x,y+h*.5,z,c,m,{grad:.37});
    S.solid(W,x,y,z,w,h,d,{kind:'platform'});
  };
  deck(0,-.22,0,2.14,.78,2.15,silver,'concrete');
  deck(0,.56,0,1.65,1.17,1.66,dark);
  deck(0,1.73,0,1.14,H-1.73,1.14,ochre,'paint');
  for(let j=0;j<4;j++){
    B.push(0,0,0,j*pi/2);
    for(const s of [-1,1]){
      B.box(.134,H-1.1,.137,s*.524,6.18,.546,steel,'metal');
      B.box(.112,2.4,.121,s*.41,3,.602,silver,'metal');
    }
    B.box(.78,5,.05,0,7.22,.597,dark,'metal');
    for(let i=0;i<9;i++)B.box(.889,.086,.132,0,5.02+i*.537,.64,ochre,'paint',{rz:(i%2?1:-1)*.511});
    D.quad(B.top,0,3.61,.602,0,.596,.637,D.text('05',{w:196,h:192,bg:'#24282e',font:'bold 115px Arial'}));
    D.quad(B.top,0,1.32,.844,0,1.41,.185,D.hazard());
    B.pop();
  }
  for(const y of [1.89,4.58,9.81,10.22,10.74])B.cyl(.941,.941,.194,0,y,0,steel,'metal',{seg:12});
  deck(1.53,H,0,7.44,.357,2.156,ochre,'paint');
  deck(-1.071,H+.36,0,1.961,1.58,2.01,steel);
  for(const s of [-1,1]) {
    B.box(7.31,.182,.12,1.49,H+.434,s*1.083,cream,'paint');
    for(let j=0;j<9;j++){
      B.box(.104,.501,.082,-2.04+j*.896,H+.18,s*1.089,dark,'metal');
    }
    for(let j=0;j<5;j++)B.box(.155,1.314,.109,-1.849+j*.379,H+1.18,s*1.01,dark,'metal');
    D.quad(B.top,-1.02,H+1.144,s*1.086,s>0?0:pi,1.317,.688,D.text('LG',{w:256,h:120,fg:'#fbe8b1',font:'900 italic 87px Arial'}));
    // Tieback cables.
    B.rod(new THREE.Vector3(-1.48,12.46,s*.82),new THREE.Vector3(1.14,15.052,s*.47),.063,silver,'metal');
    B.rod(new THREE.Vector3(1.14,15.06,s*.47),new THREE.Vector3(10.47,12.79,s*.47),.043,silver,'metal');
    B.rod(new THREE.Vector3(1.14,15.06,s*.47),new THREE.Vector3(.14,11.26,s*.803),.131,ochre,'paint');
    B.rod(new THREE.Vector3(1.14,15.06,s*.47),new THREE.Vector3(1.91,11.26,s*.803),.138,ochre,'paint');
  }
  B.box(.417,.184,1.421,1.14,15.02,0,dark,'metal');
  B.cyl(.108,.129,.231,1.14,15.209,0,0,'glow:ff3615:6');
  // Truss and telescoping reach.
  B.push(1.717,11.441,0,0,0,.107);
  for(const s of [-1,1]){
    for(const t of [-1,1])B.box(9.15,.16,.169,4.5,t*.359,s*.492,ochre,'paint',{grad:.37});
    for(let j=0;j<10;j++){
      const x=.42+j*.902;
      B.box(1.122,.091,.106,x,0,s*.492,j%3?ochre:steel,'paint',{rz:j%2?.731:-.731});
      if(s===1)B.box(.114,.102,1.07,x,.361,0,dark,'metal');
    }
    B.box(2.509,.682,.101,2.52,.012,s*.58,dark,'metal');
    D.quad(B.top,2.52,.032,s*.643,s>0?0:pi,2.37,.563,D.text('WEST HOIST',{fg:'#f4cc6a',sub:'RATED  2400 KG',font:'900 91px Arial'}));
  }
  B.pop();
  for(let j=0;j<5;j++)S.solid(W,2.536+1.82*j,11.073+.192*j,0,1.82,.928,1.068,{kind:'metal',noAO:true});
  B.box(1.243,.465,1.352,8.533,11.841,0,dark,'metal');
  for(const s of [-1,1]){
    B.cyl(.342,.342,.187,8.533,11.97,s*.654,silver,'metal',{rx:pi/2});
    B.cyl(.187,.187,.2,8.533,11.97,s*.682,ochre,'paint',{rx:pi/2});
    B.cyl(.027,.027,4.113,8.533,9.68,s*.304,dark,'metal',{seg:7});
    B.box(.068,.318,.404,8.533,7.544,s*.342,steel,'metal');
  }
  B.box(.688,.584,.908,8.533,7.438,0,ochre,'paint',{bevel:.066});
  S.solid(W,8.533,7.146,0,.681,.577,.902,{kind:'metal',noAO:true});
  D.quad(B.top,8.533,7.421,.457,0,.611,.191,D.hazard());
  cable(B,[[8.53,7.24,0],[8.53,6.98,0],[8.36,6.81,0],[8.37,6.55,0],[8.67,6.499,0],[8.76,6.72,0]],.068,steel);
  B.pop();
  });
}
export function cooling(W,y,S) {
  return assemble('tank',()=>{
  const {B,D}=W;
  B.push(17.582,y,16.13);
  for(let j=0;j<2;j++){
    const x=j*2.132,H=j?4.653:5.672;
    B.push(x,0,0);
    B.box(1.79,.475,1.76,0,.117,0,silver,'concrete');
    S.solid(W,0,-.147,0,1.759,.526,1.749,{kind:'base'});
    S.solid(W,0,.379,0,1.492,H-.2,1.618,{kind:'metal'});
    B.cyl(.801,.801,H-.635,0,H*.5-.012,0,j?cold:cream,'paint',{seg:18,grad:.46});
    B.sphere(.793,0,H-.36,0,cream,'paint',{sy:.68});
    for(const h of [.429,1.29,H-.917,H-.45]){
      B.cyl(.851,.851,.138,0,h,0,dark,'metal',{seg:18});
      B.cyl(.872,.872,.047,0,h,0,iron(j),'metal',{seg:18});
    }
    for(let k=0;k<6;k++){
      B.push(0,0,0,k*pi/3);
      B.box(.081,H-.931,.101,0,H*.5,.827,steel,'metal');
      if(k===0||k===3) {
        B.box(.836,.99,.164,0,2.54,.871,dark,'metal');
        D.quad(B.top,0,2.571,.957,0,.758,.877,D.text('C'+(j+1),{fg:'#d6fff3',stripe:'#47c2c7',font:'900 italic 150px Arial',w:324,h:310,sub:'LOW TEMP'}));
        B.box(.612,.071,.041,0,2.159,.945,0,'glow:58f0ff:3');
      }
      B.pop();
    }
    B.cyl(.19,.236,.438,0,H+.19,0,steel,'metal',{seg:9});
    B.cyl(.289,.289,.087,0,H+.394,0,cold,'paint');
    W.vents.push({x:17.582+x,y:y+H+.389,z:16.13,cold:true});
    B.pop();
  }
  cable(B,[[0,1.7,-.789],[0,1.7,-.863],[.34,1.7,-.937],[2,1.7,-.925],[2.128,2.4,-.921],[2.128,2.6,-.773]],.116,steel,'metal',23);
  cable(B,[[0,4,.75],[0,4.26,1.38],[.42,4.456,1.48],[2.31,4.422,1.45],[3.662,4.459,1.479],[4.193,4.46,2.191],[4.273,4.46,3.214]],.154,cream,'paint',29);
  S.solid(W,1.973,4.285,1.468,4.125,.31,.295,{kind:'metal',noAO:true});
  B.pop();
  });
}
const iron=i=>i===0?0x188981:0xbdb9a8;
