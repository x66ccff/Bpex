import * as THREE from 'three';
import {G} from './state.js';
import {clamp,lerp,angDiff} from '../core/math.js';
import {ground,raycast} from '../world/collision.js';
const V=THREE.Vector3;
const point=new V(),hand=new V(),palm=new V(),left=new V(),right=new V(),ray=new V(),center=new V();
const smooth=(x,a,b)=>THREE.MathUtils.smoothstep(x,a,b);
const arc=(x,a,b)=>Math.sin(Math.PI*smooth(x,a,b));
const at=(out,model,i,x=0,y=0,z=0)=>out.set(x,y,z).applyMatrix4(model.bones[i].matrixWorld);
const actorModel=u=>u===G.player?G.drop.pilot:u.char;
const palettes=[
  [0xff8a3e,[3.95,.81,.13]],[0x42e6ff,[.24,2.44,4.08]],[0x80ffb1,[.14,3.27,1.61]]
];

// Timestamps are shared by both skeletons, the eye camera and contact foley.
// The simulation, bleed clock and hit detection keep running in real time.
const strikes=[.864,1.457,1.976,2.233,2.471,2.864,3.08,3.266,3.448,3.815,4.028,4.277,4.967];
const v=new V(),up=new V(0,1,0),eye=new V(),aim=new V(),socket=new V();
const local=(out,o,x,y,z)=>out.set(x,y,z).applyMatrix4(o.root.matrixWorld);
const body=(o,u,dt,pose,spin=0)=>{
  o.setVisible(true);
  if(o.frag)o.frag.visible=false;
  o.root.position.set(u.x,u.y,u.z);
  o.root.rotation.set(0,u.yaw+spin,0,'YXZ');
  o.update(dt,{down:u.down,aided:u.down,speed:0,ground:true,pair:pose,lod:0});
};
function sound(r,key,gain,rate=1,when=0,pan=0){
  const a=G.A;
  if(!a)return;
  const sp=r.local?null:a._spatial(r.a,23,4);
  if(!r.local&&!sp)return;
  const v=a._play(key,{bus:'sfx',cat:'pair',cap:16,gain:gain*(r.local?1:.59),rate,when,pan,sp,wet:.094});
  if(v&&r.local&&r.finish)(r.foley??=[]).push(v);
  return v;
}
export function posePair(r,dt,cue){
  const A=actorModel(r.a),B=actorModel(r.b);
  if(!A||!B)return;
  A.gear.clench(r.finish?1:2);B.gear.clench(r.finish?0:2);
  if(r.finish)fight(r,A,B,dt,cue);
  else pullUp(r,A,B,dt,cue);
}


// A small medical cuff stays with the helper's right forearm.
let kit;
function cuff(r,A,w){
  if(!kit){
    kit=new THREE.Group();
    const ring=new THREE.CylinderGeometry(1,1,1,16);
    const dark=new THREE.MeshStandardMaterial({color:0x243543,roughness:.36,metalness:.68});
    const green=new THREE.MeshBasicMaterial({color:0x50ffd4,toneMapped:false});
    for(const y of [0,.037,-.037]){
      const o=new THREE.Mesh(ring,y?green:dark);
      o.scale.set(y?.075:.074,y?.004:.077,y?.075:.074);o.position.y=y;kit.add(o);
    }
    for(const a of [0,Math.PI/2]){
      const o=new THREE.Mesh(new THREE.BoxGeometry(.039,.011,.163),green);
      o.rotation.z=a;kit.add(o);
    }
    // A retaining rail and three charge segments follow the wrist.
    const pad=new THREE.BoxGeometry(.054,.052,.014);
    const steel=new THREE.MeshStandardMaterial({color:0x89b6c6,metalness:.54,roughness:.34});
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      const slot=new THREE.Mesh(pad,i%2?dark:steel);
      slot.rotation.y=a;slot.position.set(.075*Math.sin(a),0,.075*Math.cos(a));
      if(i%4===0)slot.scale.set(.93,.9,.48);
      kit.add(slot);
    }
    const mark=new THREE.BoxGeometry(.014,.028,.004);
    for(let i=-1;i<2;i++){
      const bar=new THREE.Mesh(mark,green);
      bar.position.set(-.085,0,.017*i);bar.rotation.y=-Math.PI/2;kit.add(bar)
    }
    kit.position.y=-.122;
  }
  if(!kit.parent)A.bones[12].add(kit);
  kit.scale.setScalar(w);
}
// The casualty braces on one palm. The helper keeps a split stance, transfers
// weight to the rear boot, then pulls the casualty up through their forearm.
function pullUp(r,A,B,dt,cue){
  const {a,b,time:t}=r,s=(x,y)=>smooth(t,x,y);
  const blend=s(.014,.534),dip=s(.035,.712),brace=dip*(1-s(1.335,2.325));
  const getUp=s(1.192,2.46),knee=s(.848,1.733),feet=s(1.639,2.476);
  const seated=1-s(.728,1.554),back=s(1.144,1.962)*(1-s(2.268,2.916));
  const load=arc(t,.827,1.784),push=arc(t,1.392,2.55);
  const release=s(2.256,2.866),idle=Math.sin(t*5.74);
  // Keep the wrist under tension through the final planted foot. The
  // supporting hand peels off first and returns to the chest buckle.
  const grip=s(.171,.744)*(1-s(2.546,2.839)),haul=arc(t,1.734,2.825);
  const q=r.aside;
  const step=q?Math.sin(Math.PI*q.first)+Math.sin(Math.PI*q.last):0;
  const shift=q?q.first-q.last:0;
  const fwd=.282*brace-.039*back;
  body(A,a,dt,{
    blend,kneel:0,sling:s(-.052,.369),rise:0,
    height:.909-.293*brace-.037*load+.028*back-(q?.u===a?.05*step+.127*shift:0),
    x:-.067*brace+.063*back,z:-.073*brace+.069*back,
    lean:.092+fwd+.031*load-.047*back,roll:-.135*brace+.051*back-(q?.u===a?q.side*(.099*step-.214*shift):0),
    twist:-.151*brace+.227*back,shoulder:-.19*brace+.138*back,
    chest:-.079*brace-.012*load,nod:-.696+.563*getUp,
    look:.066*load,bank:-.074*brace
  });
  body(B,b,dt,{
    blend,kneel:0,sling:1,rise:getUp,
    height:.161+.251*knee+.502*feet+.017*idle-(q?.u===b?.05*step+.127*shift:0),
    x:-.206*seated+.043*push,z:.032+.097*seated-.048*push,
    lean:-.424*seated+.239*push+.096*feet,
    roll:.763*seated+.096*push,twist:.28*seated-.129*push,
    shoulder:.143*seated-.28*push,chest:.086*seated-.09*push,
    nod:.456*seated+.198*push-.135*feet,look:.17*seated,
    bank:.375*seated-.14*push
  });
  const gather=s(1.853,2.414),tip=arc(t,1.848,2.42);
  A.boot(true,-.203+.051*gather,.088+.069*tip,-.295+.175*gather,blend,.025-.18*tip,-.093);
  A.boot(false,.234-.082*gather,.093+.088*load,.235-.131*gather,blend,-.435*load,.32-.21*gather);
  B.boot(true,-.282+.128*feet,.094+.037*push,-.424+.37*feet,blend,.29*seated,.18,.77);
  B.boot(false,.21,.12-.032*feet,-.368+.64*knee-.16*feet,blend,.14*seated-.86*push,.115,.57,-.82*push);
  if(q){
    // The leading boot clears the ground first. Keep its partner in
    // place through weight transfer, then bring it under the hip.
    const o=q.u===a?A:B;
    for(const side of [-1,1]){
      const u=q.side*side>0?q.first:q.last,h=Math.sin(Math.PI*u);
      const k=u-(q.first+q.last)*.5;
      const fore=side<0?-.12:.104;
      const rear=q.u===b?1-u:0;
      o.boot(side<0,side*(.152+(side<0?.002:.058)*rear)+k*q.side,.089+h*.112,
             fore+q.back*k+rear*(side<0?.066:.008),1,-.324*h,side*.108,.46,0,side*h*.128);
    }
    if(cue(2.762))sound(r,'road',.203,.88);
    if(cue(2.956))sound(r,'webbing',.185,1.145);
  }
  at(left,A,7);at(right,B,11);
  hand.lerpVectors(left,right,.506-.051*back);
  hand.y-=.094-.057*load+.094*feet-.13*haul;
  hand.addScaledVector(ray.set(Math.cos(a.yaw),0,-Math.sin(a.yaw)),.028-.087*push);
  A.reach(true,hand,grip,.518-.372*back,t<.615||t>2.61,.166);
  at(point,A,9,.025,-.034,-.045);
  point.lerp(at(v,A,8,0,-.157,0),.549*arc(t,.676,2.789));
  B.reach(false,point,grip,.465,t<.633||t>2.574,.21);
  // The second hand catches the upper arm; it never mirrors the casualty.
  at(palm,B,12,.008,-.152,-.013);
  palm.lerp(at(v,A,9,.017,-.027,.012),.206);
  const peel=s(2.303,2.685),out=arc(t,2.285,2.752);
  // The supporting palm rolls off to the outside before the first grip opens.
  palm.addScaledVector(ray.set(Math.cos(a.yaw),0,-Math.sin(a.yaw)),.048+.175*out);
  palm.y+=.061-.036*load+.064*out;
  palm.lerp(local(v,A,.317,1.211,-.341),peel);
  A.reach(false,palm,s(.351,.946),.248+.197*load-.28*peel,t<.857||t>2.393,.185);
  local(point,B,-.462+.181*feet,.069+.893*feet+.216*knee,.148-.484*knee);
  B.reach(true,point,blend*(1-release),-.215+.594*knee,true,.32);
  if(t>2.312){
    for(const o of [A,B])for(const side of [-1,1]){
      const pulling=(o===A)===(side<0);
      if(pulling)local(point,o,side*.282,1.052,-.264);
      else if(o===A)local(point,o,.193,1.216,-.217);
      else local(point,o,-.362,.994,-.275);
      o.reach(side<0,point,pulling?s(2.569,2.892):s(2.419,2.91),pulling?-.079:.243,pulling||t<2.81);
    }
  }
  if(t>2.91)B.s.fall=B.s.stand=B.s.down=A.s.help=0;
  if(r.local)cuff(r,A,s(.221,.526)*(1-s(2.45,2.84)));
  if(cue(.161))sound(r,'webbing',.34,.84);
  if(cue(.422)){sound(r,'road',.32,.79);G.FX.dust(center.set(a.x,a.y,a.z),1)}
  if(cue(.718)){sound(r,'armorThud',.263,.94);sound(r,'buckle',.301,.88,.06)}
  if(cue(1.12))sound(r,'servoHeal',.316,1.086);
  if(cue(1.59)){sound(r,'webbing',.468,.698);sound(r,'road',.148,.839,.11)}
  if(cue(2.193))sound(r,'armorThud',.242,.84);
  if(cue(2.57)){
    sound(r,'latch',.411,1.24);
    at(point,B,3,0,.127,-.16);
    G.FX.light(point,0x4effba,2.55,.25,1.93);
    G.FX.glow(point,palettes[2][1],.225,.227,.255);
  }
  if(r.local&&grip>.26&&t>(r.pulse||0)){
    at(point,A,12,0,-.158,0);
    r.pulse=t+.058;
    G.FX.light(point,0x42edbd,.68+.47*load,.118,1.21);
    G.FX.glow(point,palettes[2][1],.117,.114,.08);
  }
}


// Double roundhouse into a changing left/right rhythm, load the right hip,
// then release one rising punch. All translations are skeletal, so the
// collider and the action's interruption rules stay on the match clock.
function fight(r,A,B,dt,cue){
  const {a,b,time:t,local:close}=r;
  const s=(x,y)=>smooth(t,x,y),wave=(u,d,e)=>s(u-d,u)*(1-s(u,u+e));
  if(r.room==null){
    const room=raycast(point.set(b.x,b.y+.875,b.z),up,4);
    r.room=clamp(room-.958,.12,1.283);
    ray.set(-Math.sin(a.yaw),0,-Math.cos(a.yaw));
    r.back=clamp(raycast(point,ray,1.7)-.317,.027,1.25);
  }
  const k1=wave(.864,.227,.197),k2=wave(1.457,.214,.232);
  const kick=k1+k2,turn=s(.247,.964),spin=turn*Math.PI*2+.326*k1-.218*k2;
  const chamber=wave(.432,.245,.245),vault=arc(t,.497,1.189);
  const step=s(.042,.305),reset=s(5.55,5.924);
  const punch=s(1.52,1.922)*(1-s(4.389,4.715));
  let l=0,j=0,hook=0,bodyShot=0,reaction=0,shake=0,bias=0,fold=0,stagger=0;
  const age=t-4.967,load=wave(4.694,.396,.28),rise=wave(5.18,.405,.52);
  const impact=wave(4.967,.207,.135),hop=arc(t,4.915,5.552);
  const ko=s(4.96,5.094),drop=s(5.366,5.929);
  const air=clamp(age/.915,0,1);
  const launch=4*air*(1-air)*r.room;
  const fall=ko*(1-drop);
  const bounce=arc(t,5.865,6);
  for(let i=0;i<strikes.length;i++){
    const mark=strikes[i],d=t-mark,side=i%2?1:-1;
    if(i>=2&&i<12&&Math.abs(d)<.24){
      const w=wave(mark,i<5?.157:.115,i>9?.172:.13);
      if(side<0)l=w;else j=w;
      if(i===4||i===7||i===11)hook=w;
      if(i===3||i===6||i===8)bodyShot=w;
    }
    // A body shot folds the torso for the following hook. Carry weight
    // across the combination instead of returning to guard on every beat.
    if(i>=2&&i<12&&d>=0&&d<.69){
      const bend=i===3||i===6||i===8;
      const trail=s(mark,mark+.105)*(1-s(mark+.183,mark+(bend?.679:.507)));
      if(bend)fold+=trail;
      else stagger+=trail*side*(i===4||i===7||i===11?1.22:.71);
    }
    if(d>=0&&d<.43){
      const strength=i===12?2.4:i<2?1.58:i===11?1.37:1;
      const rec=s(mark-.01,mark+.077)*(1-s(mark+.077,mark+(i<2?.357:.22)));
      if(i<12){reaction+=rec*strength;bias+=rec*side}
      shake+=strength*Math.cos(d*41)*Math.exp(-15*d);
    }
    if(cue(mark)){
      r.hits=i+1;r.impact=t;r.sign=side;
    }
  }
  bias+=.463*stagger;
  const wear=s(1.99,4.375)*(1-s(4.61,4.966));
  const cross=j-l,snap=Math.max(j,l),breath=.015*Math.sin(t*8.21);
  r.shake=shake;
  r.swing=.282*arc(t,.218,.711)-.156*arc(t,.692,1.206)+.151*k2-.072*cross+.102*load-.091*rise;
  const tall=s(1.09,1.812),guard=s(.084,.572)*(1-s(4.851,5.279));
  const danger=clamp((b.y-a.y)*.85,-.291,.31);

  body(A,a,dt,{
    blend:step,kneel:0,sling:step,rise:0,
    height:.857-.177*chamber+.224*vault-.073*punch-.042*bodyShot-.319*load+.035*rise+.142*hop-.064*wave(5.613,.125,.202),
    x:.076*chamber-.042*kick-.064*cross+.103*load-.065*rise,
    z:-.066*step-.112*kick-.05*snap+.097*load-.14*rise+.069*reset,
    lean:.053-.222*kick+.14*chamber+.081*snap+.053*bodyShot+.237*load-.168*rise,
    roll:-.262*k1+.307*k2-.12*cross-.223*load+.198*rise,
    twist:.136+.229*cross-.36*load+.681*rise-.196*chamber,
    shoulder:.067+.35*cross+.15*hook*Math.sign(cross)-.667*load+.525*rise,
    chest:-.038*punch+.059*rise,nod:-.372+.243*tall-.19*load+.24*rise,
    look:-.212*cross-.45*chamber-.4*rise,bank:.069*k1-.13*k2-.052*cross
  },spin);
  body(B,b,dt,{
    blend:s(.016,.465),kneel:0,sling:1,rise:tall*(1-drop),
    height:.384+.067*s(.483,.874)+.236*tall+.041*reaction+.026*breath-.079*wear-.061*fold+launch-.503*drop+.045*bounce,
    x:.092*bias+.042*Math.sin(7*t)*guard-.269*drop,
    z:.058-.014*tall+.054*reaction-.026*load+.068*wear+Math.min(.405,r.back)*s(4.974,5.714),
    lean:.22-.101*tall+.206*fold+.087*wear-.183*reaction+.066*load-.834*fall-1.25*drop,
    roll:.082+.174*bias-.127*load+.354*fall+.681*drop,
    twist:-.11+.136*bias+.106*stagger-.22*drop,
    shoulder:.32*bias+.134*stagger-.19*load+.182*fall,
    chest:-.012-.041*load-.122*fold+.108*reaction+.127*fall,nod:.276-.158*tall+.339*reaction+.132*fold-.265*load+.867*fall+1.185*drop,
    look:.332*bias-.17*drop,bank:.197*bias+.54*fall+.73*drop
  });
  // Fold the support leg under the jumper. Aim the boot, not the toe,
  // through the plate. Opposite hip and shoulder supply the counterweight.
  for(const sign of [-1,1]){
    const L=sign<0,k=L?k2:k1,wind=L?wave(1.219,.178,.23):wave(.608,.24,.256);
    const carry=L?vault:0,plant=L?-.197:.192;
    const gy=.089+.181*hop+.369*carry+.312*wind+.249*vault;
    A.boot(L,sign*(.212+.08*chamber+.101*wind-.096*k),
      lerp(gy,(L?1.127:.997)+danger,k),lerp(plant+.33*carry-.29*wind,-.876,k),
      step,-.062-.692*carry-.136*wind+.375*k,sign*(.223+.774*k),.287+.671*k,.872*k,-sign*1.163*k);
    B.boot(L,sign*(.217+.093*ko)-.16*drop,
      .089+launch*(L?.798:.55)+.162*fall+.11*drop,-.241+.491*Number(!L)*tall-.378*ko-.134*drop,
      s(.45,1.659),.076-.653*fall+.928*drop,sign*(.293+.415*ko),.441+.29*ko,-.15);
  }
  const upper=s(4.71,4.98)*(1-s(5.231,5.62));
  const closeHands=s(.017,.251);
  for(const sign of [-1,1]){
    const L=sign<0,w=L?l:j,sw=L?0:upper;
    const circle=Math.sin(Math.PI*w);
    const x=sign*(.219+.242*vault+.223*kick+.116*chamber+.107*circle);
    const y=1.371+breath-.075*L-.297*kick+.091*vault-.232*load-.33*reset;
    local(hand,A,x,y,-.315+.171*kick-.061*L-.044*reset);
    // The target is a socket on the moving opponent. Place the knuckles
    // at contact, keeping both shoulders within the two-bone reach.
    at(point,B,bodyShot>.1?3:5,-sign*.049,bodyShot>.1?.081:.051,-.223);
    point.y-=.066;
    hand.lerp(point,w);
    local(palm,A,.335,.706,-.247);
    if(!L)hand.lerp(palm,load);
    if(sw>0){
      local(point,A,.093+.239*s(5.018,5.315),1.408+.61*s(4.979,5.227)+danger,-.635+.118*rise);
      at(palm,B,5,-.063,-.013,-.202);
      point.lerp(palm,impact);
      hand.lerp(point,sw);
    }
    A.reach(L,hand,closeHands,.752-.356*w+.752*sw,false,.199+.388*hook*w);
    // Deflect one glove while the other stays high. Thrown arms go slack.
    local(point,B,sign*(.213+.091*reaction+.297*fall)-.164*drop+.075*bias,
      .84+.32*tall+.065*sign+.104*reaction-.171*fold-(L?.284:.145)*wear+launch*.694-.97*drop+.075*Math.sin(10*t+sign)*guard,
      -.312+.129*reaction+.454*fall+.63*drop+.056*Math.sin(t*7+sign));
    B.reach(L,point,s(.143,.66),.663-.465*fall,true,.16+.35*reaction);
  }
  combatFX(r,A,B,cue,kick,load,rise);
}


function combatFX(r,A,B,cue,kick,load,rise){
  const t=r.time,[color,hdr]=palettes[r.a.legend],fx=G.FX;
  const near=r.local||Math.hypot(G.player.x-r.a.x,G.player.z-r.a.z)<21;
  if(!near)return;
  if(cue(.155))sound(r,'webbing',.405,.803);
  if(cue(.446)){
    sound(r,'jetPiston',.42,1.217);
    sound(r,'flywheel',.263,1.32,.023);
    fx.dust(point.set(r.a.x,r.a.y,r.a.z),6);
  }
  if(cue(1.165))sound(r,'road',.32,.883);
  if(cue(1.694))sound(r,'armorThud',.27,.736);
  if(cue(4.377)){
    sound(r,'flywheel',.338,1.235);
    sound(r,'webbing',.539,.689,.108);
  }
  if(cue(4.811))sound(r,'jetPiston',.523,1.61);
  if(cue(5.872)){
    sound(r,'slab',.423,.676);sound(r,'armorThud',.452,.664,.043);
    fx.dust(point.set(r.b.x,r.b.y,r.b.z),7,undefined,2.21,.663);
  }
  // The helmet breaks on contact. Reserve the short body impact
  // and the shield refill for a completed takedown.
  if(t>=r.span&&r.prev<r.span){
    at(point,B,3,0,.054,-.061);fx.shieldHit(point,color,false);
    sound(r,'armorThud',.336,.76);
    if(r.local&&G.A?._ok())G.A._busyUntil=G.A._now()+.831;
  }
  // Short streaks follow the leading boot or knuckles, not a screen overlay.
  const striking=kick>.1||rise>.091||load>.164;
  if(striking){
    at(point,A,kick>.1?(t<1.19?19:16):13,0,0,-.098);
    if(r.tip&&r.tip.distanceTo(point)<.66)fx.tracer(r.tip,point,color,.023,.086,2.1);
    (r.tip??=new V()).copy(point);
    if(t>(r.pulse||0)){
      r.pulse=t+.033;
      fx.glow(point,hdr,.119+.088*load,.107,.141);
      fx.light(point,color,.795,.098,1.467);
    }
  }else r.tip=null;
  for(let i=0;i<strikes.length;i++){
    const atTime=strikes[i],side=i%2?1:-1,last=i===12;
    if(cue(atTime-(i<2?.183:.089)))sound(r,'handRush',i<2?.731:i%2?.249:.292,i<2?.63:i%2?1.28:.963,0,-side*.34);
    if(!cue(atTime))continue;
    const strength=last?1:i<2?.79:i===11?.72:i%3?.523:.622;
    const rate=last?.712:i<2?.816:i%4===1?1.09:.928+i%3*.078;
    const pan=(r.b===G.player?-1:1)*side*.189;
    const stress=i===4||i===8||i===11,heavy=last||i<2||stress;
    const bodyHit=i===3||i===6||i===8;
    sound(r,'strike',strength*(heavy?.912:bodyHit?.279:.697),rate*(heavy?.84:bodyHit?.749:1.168),0,pan);
    if(bodyHit)sound(r,'bodyStrike',strength*1.14,rate*.851,.004,pan);
    if(heavy)sound(r,'armorThud',strength*.55,rate*.838,.021,pan);
    if(i<2||last)sound(r,'punch',strength*.81,rate,0,pan);
    if(i<2)sound(r,'strike',.678,.603,.021,pan);
    if(bodyHit)sound(r,'armorThud',.317,.724,.026,pan);
    else if(i>1&&!last)sound(r,'punch',i===11?.417:.246,1.146,.011,pan);
    if(stress||i<2)sound(r,'plateClack',strength*.435,rate+.119,.023,pan);
    else if(i===2||i===9)sound(r,'snap',strength*.424,1.257,.009,-pan);
    if(i===4||i===7||i===11)sound(r,'shear',i===11?.352:.254,i===4?1.366:1.12,.016,pan);
    if(i===6||i===9)sound(r,'webbing',.172,.79,.045,-pan);
    at(center,B,i===3||i===6||i===8?3:5,0,.034,-.136);
    fx.light(center,color,last?(r.b===G.player?3.48:5.21):strength*.976,last?.134:.081,2.7);
    if(last){
      fx.shieldHit(center,color,r.a===G.player);fx.glow(center,hdr,r.b===G.player?.236:.323,.111,.29);
      fx.dust(point.set(r.b.x,r.b.y,r.b.z),6,undefined,2.18,.735);
      sound(r,'bodyStrike',.496,.724,.022);
      sound(r,'handRush',.347,.689,.06);
      sound(r,'plateFracture',r.a===G.player?.728:.397,.883,0,pan);
      sound(r,'split',.417,1.141,.023,-pan);
    }else{
      fx.glow(center,hdr,.133*strength,.095,.569);
      for(let j=0;j<4;j++){
        point.copy(center);point.x+=.297*Math.cos(i+j*1.55);
        point.y+=.199*Math.sin(i+j*1.71);point.z+=.129*Math.sin(j*2.132);
        fx.tracer(center,point,color,.004,.073,3.15);
      }
    }
  }
}


// Eye point is derived from the player's neck and helmet joint, never a
// detached orbit. Spot the opponent through the turn, as a martial artist
// would. The world remains steady while the hips go through 360 degrees.
export function pairedCamera(r,dt){
  const p=G.player,lead=p===r.a,f=r.finish,t=r.time;
  const own=G.drop.pilot,other=actorModel(lead?r.b:r.a),cam=G.E.camera;
  const s=(a,b)=>smooth(t,a,b),end=s(r.span-.405-.094*Math.abs(angDiff(r.dir+(lead?0:Math.PI),r.yaw)),r.span);
  const yaw=lead?r.dir:r.dir+Math.PI;
  const sx=Math.sin(yaw),sz=Math.cos(yaw);
  const impulse=f?(r.shake||0):0,bank=f?(r.swing||0):-.074*arc(t,.413,2.373);
  const who=lead?.72:1;
  const swing=bank*who;
  at(eye,own,5);
  eye.x-=.076*sx;eye.z-=.076*sz;eye.y+=.127;
  if(!f&&!lead)eye.y+=.036*arc(t,.65,2.32);
  // The pilot shares a mesh with every squadmate. Swap only this skeleton's
  // bind matrices, leaving the hands, boots and partner in world space.
  const sk=own.skeleton;
  if(!r.full){
    r.full=sk.boneInverses;
    const skip=new THREE.Matrix4().makeScale(.00001,.00001,.00001);
    sk.boneInverses=r.full.map((m,i)=>i>=7&&i<=19&&i!==10?m:skip);
  }
  own.bones[20].scale.setScalar(.0001);
  own.bones[20].updateMatrixWorld(true);
  const from=point.set(p.x,p.y+.88,p.z);
  ray.subVectors(eye,from);
  const len=ray.length();
  if(len>.051){
    ray.normalize();
    const room=raycast(from,ray,len+.081);
    if(room<len+.071)eye.copy(from).addScaledVector(ray,Math.max(.012,room-.074));
  }
  eye.y=Math.max(ground(eye.x,eye.z)+.21,eye.y);
  at(aim,other,5,0,.056);
  at(center,other,3,0,.086,-.034);
  aim.lerp(center,f?lead?.39:.306:lead?.264:.19);
  if(!f){
    at(hand,own,lead?9:13);
    at(right,other,lead?13:9);
    hand.lerp(right,.5);
    aim.lerp(hand,(lead?.626:.212+.177*arc(t,1.541,2.691))*s(.033,.652)*(1-s(2.345,2.794)));
  }
  if(f&&lead){
    aim.y-=.085+.146*arc(t,.373,1.65);
    eye.y+=.011*impulse;
  }
  aim.x+=sz*swing*.551;aim.z-=sx*swing*.551;
  const c=r.eye??=eye.clone(),g=r.target??=aim.clone();
  c.lerp(eye,1-Math.exp(-dt*32));
  g.lerp(aim,1-Math.exp(-dt*(f?14:12)));
  cam.position.copy(c);
  const dx=g.x-c.x,dz=g.z-c.z;
  let x=Math.atan2(g.y-c.y,Math.max(.19,Math.hypot(dx,dz)));
  let y=yaw+clamp(angDiff(yaw,Math.atan2(-dx,-dz)),-.566,.566);
  let z=bank+(r.sign||1)*impulse*(lead?.014:.046);
  if(!lead&&f){
    x+=impulse*.061+.42*s(4.97,5.286);
    z+=s(5.089,5.927)*.612;
  }else if(lead)x-=impulse*.021;
  // A downed player may be facing away or staring over a ledge. Start
  // at the real eye and progressively focus on the incoming hand.
  const wait=r.firstView??=Math.max(0,t-dt);
  const enter=s(wait,(lead?wait+.363:.428)+.088*Math.abs(angDiff(r.yaw,yaw)));
  const u=enter*(1-((!f||lead)?end:0));
  const home=enter<1?r.origin:point.set(p.x,p.y+1.65,p.z);
  cam.position.lerp(home,1-u);
  cam.rotation.set(lerp(r.pitch,clamp(x,-1.353,1.391),u),r.yaw+(angDiff(r.yaw,yaw)+angDiff(yaw,y))*u,lerp(r.roll*(1-enter),z,u),'YXZ');
  r.baseFov??=cam.fov;
  cam.fov=lerp(r.baseFov,(f?88:86)+Math.abs(bank)*13+impulse*2,u);
  cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
  own.povArms(cam,lead&&f?(1-s(.792,1.031))*(1-.743*arc(t,0,.354)):1-s(.081,.526));
}
export function resetPairCamera(r){
  const p=G.player,A=G.drop.pilot;
  kit?.removeFromParent();A.releaseViewArms();A.gear.clench(false);
  if(r.full)A.skeleton.boneInverses=r.full;
  A.bones[20].scale.setScalar(1);
  p.fovK=0;p.pitch=r.pitch;p.yaw=r.yaw;
}
