// Three original charge / release variations share the same two-person
// contact rig. Time in seconds is local to the action, never global slow-mo.
import * as THREE from 'three';
import {G} from './state.js';
import {clamp} from '../core/math.js';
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
// One local prop per loadout, clipped onto the same lower-arm joint as
// the glove. The three deployable pistons retract before releasing the grip.
const tools=[];
function fieldTool(kind){
  if(tools[kind])return tools[kind];
  const root=new THREE.Group(),med=kind===3,jack=kind===0;
  const caseM=new THREE.MeshStandardMaterial({color:0x34434c,roughness:.47,metalness:.78});
  const rim=new THREE.MeshStandardMaterial({color:0xa5b1ab,roughness:.37,metalness:.63});
  const core=new THREE.MeshBasicMaterial({color:med?0x4effc3:palettes[kind][0],toneMapped:false});
  const box=new THREE.BoxGeometry(),round=new THREE.CylinderGeometry(1,1,1,12);
  const rods=[];
  const make=(parent,geo,m,x,y,z,w,h,d)=>{
    const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.scale.set(w,h,d);
    parent.add(o);return o;
  };
  make(root,round,caseM,0,0,0,.078,.142,.078);
  for(const y of [-.067,.067])make(root,round,rim,0,y,0,.082,.014,.082);
  for(let i=0;i<4;i++){
    const rail=new THREE.Group();rail.rotation.y=i*Math.PI*.5+.17;root.add(rail);
    make(rail,box,caseM,0,0,.072,.067,.121,.032);
    const slide=new THREE.Group();rail.add(slide);rods.push(slide);
    make(slide,jack?round:box,rim,0,0,.086,jack?.021:.033,.084,jack?.021:.015);
    make(slide,box,core,0,-.005,jack?.107:.096,.012,.061,.005);
    if(med)make(slide,box,core,0,0,.096,.044,.012,.005);
    if(kind===1)make(slide,box,core,0,-.072,.088,.028,.067,.016);
    if(kind===2)make(slide,round,core,0,-.04,.089,.009,.13,.009);
  }
  root.position.y=-.158;
  return tools[kind]={root,core,rods};
}
function animateTool(r,A,kind,level){
  const kit=r.tool??=fieldTool(kind),{root,core,rods}=kit;
  if(!root.parent)A.bones[12].add(root);
  const k=smooth(r.time,.26,.68)*(1-smooth(r.time,r.span-.58,r.span-.24));
  root.visible=k>0;
  root.scale.set(.94+.06*k,k,.94+.06*k);
  core.color.setHex(kind===3?0x54ffca:palettes[kind][0]).multiplyScalar(.54+2.8*level);
  const n=kind===0?.082:kind===1?.125:kind===2?.071:.029;
  for(let i=0;i<4;i++)rods[i].position.y=-n*smooth(level,i*.041,1);
  if(kind===0)root.rotation.y=r.time*level*.47;
}
export function posePair(r,dt,cue){
  const {a,b,finish:f,time:t,local}=r;
  const A=actorModel(a),B=actorModel(b),kind=a.legend;
  if(!A||!B)return;
  const step=smooth(t,.04,.64),lift=f?smooth(t,1.22,2.45):smooth(t,1.64,2.38);
  const rise=f?0:smooth(t,2.193,2.918);
  const wind=f?smooth(t,2.34,3.37)*(1-smooth(t,4.64,5.08)):0;
  const hit=f?arc(t,4.72,5.425):0;
  const recoil=f?smooth(t,5.018,5.307):0;
  const sink=f?smooth(t,5.32,6):0;
  const fall=recoil*(1-sink);
  const control=step*(1-smooth(t,f?5.05:2.64,f?5.54:2.974));
  const spasm=f?Math.sin(31*t)*wind*.026:0;
  const load=step*(1-(f?lift*.37+recoil*.58:rise));
  const breath=Math.sin(t*4.7);
  const guard=f?arc(t,1.73,2.639)+arc(t,3.407,4.231)*.65:arc(t,.96,2.04);
  const drive=f?arc(t,3.306,4.875):0;
  const tension=f?arc(t,1.5,3.87):0;
  const blend=smooth(t,.11,.71);
  // Body weight shifts onto the planted knee. The feet are solved by the
  // normal terrain-aware leg rig, never translated by the camera.
  function pose(o,u,lead,body){
    o.setVisible(true);o.root.position.set(u.x,u.y,u.z);o.root.rotation.set(0,u.yaw,0,'YXZ');
    if(o.frag)o.frag.visible=false;
    o.update(dt,{speed:lead?a.speed:0,down:!lead,helping:lead,aided:!lead,
      moveAngle:0,ground:true,hitSide:b.hitSide||1,pair:body,lod:0});
  }
  pose(A,a,true,{
    blend,kneel:load,sling:step,rise:0,
    height:.916-.367*load+.012*breath+.059*wind-.123*hit,
    x:-.055*load+.087*wind-.073*hit,z:-.033*load+.095*wind-.099*hit+.08*recoil,
    lean:.075+.293*load-.207*wind+.301*hit+.045*guard-.049*drive,
    roll:-.083*load-.124*wind+.179*hit,
    twist:.163*load-.365*wind+.426*hit+.164*guard-.114*drive,
    shoulder:-.151*load-.49*wind+.654*hit+.085*breath,
    chest:.013-.046*load-.061*hit,
    nod:-.21-.227*load+.184*lift-.17*hit+.04*breath,
    look:.196*wind+.095*Math.sin(t*2.5),bank:.097*load-.102*hit
  });
  pose(B,b,false,{
    blend,kneel:0,sling:1,rise,
    height:.424+.096*lift+.398*rise+.019*breath-.275*sink+.032*fall,
    x:.04*breath+.043*tension-.116*fall-.27*sink,z:.056-.063*lift+.197*fall+.418*sink+.053*guard,
    lean:.433-.267*lift-.083*rise-.978*fall-1.29*sink+.05*breath-.118*guard,
    roll:.093*breath-.072*lift+.221*fall+.844*sink+spasm,twist:-.193+.18*lift-.227*tension-.285*sink,
    shoulder:.312*tension-.12*lift-.232*fall+spasm-.25*guard,chest:-.12+.096*lift+.068*fall,
    nod:-.225+.438*lift-.322*rise+.456*fall+1.12*sink+spasm,
    look:.16*Math.sin(4.8*t)+.37*fall,bank:.18*breath+.41*fall+.76*sink+spasm
  });
  const hold=smooth(t,.314,.878)*control;
  const gripping=f?hold:hold*(1-smooth(t,2.582,2.84));
  // The crossing hands meet at the midpoint between their actual shoulder
  // sockets, so characters on different gradients still have matching wrists.
  at(left,A,7);at(right,B,11);
  hand.lerpVectors(left,right,.505);
  hand.y-=.237-.078*lift+.018*wind+.073*rise-.096*guard;
  hand.addScaledVector(ray.set(-Math.cos(a.yaw),0,Math.sin(a.yaw)),.043*breath);
  A.reach(true,hand,hold,-.01,true,-.08);
  at(point,A,9,.012,-.046,0);
  if(!f)point.lerp(at(right,A,8,0,-.177,0),.633*arc(t,.93,2.82));
  B.reach(false,point,gripping,.16,true,.16+tension*.48);
  // Free hand steadies the far shoulder during aid. In a finish, retract
  // along the elbow, charge the bracer and drive the palm through the guard.
  at(palm,B,3,-.104,.109,-.116);
  const stroke=kind===0?.15:kind===1?.43:.02;
  if(f){
    point.set(.534+stroke*.071,1.139+stroke+.084*breath+.185*drive,-.088-.062*stroke-.055*drive).applyMatrix4(A.root.matrixWorld);
    palm.lerp(point,wind);
    palm.y-=.036*hit;
  }else{
    palm.y+=.096+.036*Math.sin(t*10);
    palm.lerp(at(point,B,7,.009,.012,-.024),lift);
  }
  A.reach(false,palm,smooth(t,.337,.844)*(1-smooth(t,f?5.21:2.66,f?5.82:2.98)),
    .026-.17*wind-.275*hit,!(f&&kind===0&&t>2.7&&t<5.12),wind*.361+.067);
  at(point,A,12,0,-.129,0);
  if(f)point.lerp(at(right,B,5,-.211,-.046,-.215),wind);
  else{
    point.lerp(at(right,A,12,0,-.148,0),lift);
    point.y-=.133+.167*rise;
  }
  B.reach(true,point,smooth(t,.547,1.191)*control,.05,true,-.16+wind*.284);
  // After release, lower the hands in front of the torso. A fully slung
  // weapon should not pull either wrist behind the back during the handoff.
  function relax(model,w,how){
    if(w<=0)return;
    for(const side of [-1,1]){
      point.set(side*(.294+.037*how),.962+.074*how,-.237-.172*how).applyMatrix4(model.root.matrixWorld);
      model.reach(side<0,point,w,-.14,true,-.081);
    }
  }
  relax(A,f?smooth(t,5.236,5.746):smooth(t,2.53,2.94),f?.41:.2);
  if(!f)relax(B,smooth(t,2.479,2.84),.52);
  else if(t>5.1){
    // The wrists give way in opposite directions as the torso falls.
    for(const sign of [1,-1]){
      point.set(sign*.392-.145*sink,.695-.427*sink,-.32+.664*sink).applyMatrix4(B.root.matrixWorld);
      B.reach(sign<0,point,smooth(t,5.087,5.437),-.12,true,.1);
    }
  }
  if(!f&&t>2.91){
    B.s.down=0;B.s.fall=0;B.s.stand=0;A.s.help=0;
  }
  const [color,hdr]=palettes[f?kind:2];
  at(point,A,13,0,-.052,0);
  // Combat remains spatial for non-participants. Only the two principals
  // hear the close foley and see a detailed energy discharge.
  const near=local||Math.hypot(G.player.x-a.x,G.player.z-a.z)<9;
  if(!near)return;
  function sound(name,gain,rate=1,when=0){
    return G.A?._play(name,{bus:'sfx',cat:'pair',cap:9,gain:gain*(local?1:.33),rate,when,wet:.114});
  }
  if(cue(.15))sound('webbing',.41,.82);
  if(cue(.491)){sound(f?'slab':'armorThud',f?.33:.218,.86);G.FX.dust(center.set(a.x,a.y,a.z),4)}
  if(cue(.867)){
    if(f){sound('plateClack',.331,.91);sound('lock',.237,1.16,.069)}
    else {sound('webbing',.295,.892);sound('click',.107,1.146,.074)}
  }
  const charge=f?wind:arc(t,.71,2.42);
  if(local)animateTool(r,A,f?kind:3,charge);
  if(charge>.01){
    const intensity=charge*(.77+.225*Math.sin(t*28));
    if(!r.pulse||r.pulse<t){
      r.pulse=t+.041;
      G.FX.glow(point,hdr,.16+.137*intensity,.1,.135);
      if(kind!==1&&f&&t>3.22){
        G.FX.glow(point,hdr,.118,.114,.83);
        G.FX.trail(point,hdr,.078,.127);
      }
      G.FX.light(point,color,.79*intensity,.111,1.42);
      if(kind===1&&f){
        at(center,B,3,0,.19,-.112);
        G.FX.tracer(point,center,color,.005,.061,1.7);
      }
    }
  }
  if(f){
    if(cue(5.811)){sound('armorThud',.314,.647);sound('slab',.196,.82,.118)}
    if(cue(1.61)){sound('webbing',.39,.71);sound('armorThud',.231,.71,.149)}
    if(cue(2.09))sound('slab',.24,.69);
    if(cue(2.65))sound(['jetPiston','iris','servoHeal'][kind],.398,.854);
    if(cue(3.29)){
      const src=sound(['flywheel','pingSweep','reviveFlux'][kind],.323,.84);
      r.charge=src;
      if(src?.src){
        const now=G.A.ctx.currentTime,k=[.84,.98,1.03][kind],v=src.src.playbackRate;
        v.setValueAtTime(.74*k,now);
        v.linearRampToValueAtTime(1.29*k,now+1.66);
      }
    }
    if(cue(4.46))sound('webbing',.35,.716);
    if(cue(4.78))sound('draw',.453,1.34);
    if(cue(5.06)){
      at(center,B,3,0,.096,-.126);
      G.FX.light(center,color,6.8,.14,3.7);
      G.FX.shieldHit(center,'#'+color.toString(16).padStart(6,'0'),true);
      G.FX.glow(center,hdr,.527,.196,.33);G.FX.dust(point.set(b.x,b.y,b.z),9);
      if(local&&G.A?._ok())G.A._busyUntil=G.A._now()+2.43;
      sound('punch',.929,.714);sound('armorThud',.55,.63,.025);sound('plateFracture',.744,.88,.033);
      sound('split',.425,1.16,.071);
    }
  }else{
    if(cue(1.14)){sound('servoHeal',.352,1.068);sound('buckle',.18,.69,.087)}
    if(cue(2.232)){sound('webbing',.369,.88);sound('road',.19,.8,.113)}
    if(cue(2.67)){
      at(center,B,3,0,.112,-.138);
      G.FX.light(center,color,3.8,.23,2.1);
      G.FX.glow(center,hdr,.296,.254,.4);
      sound('latch',.416,1.27);
    }
  }
}

export function pairedCamera(r,dt){
  const t=r.time,f=r.finish,a=r.a,b=r.b,cam=G.E.camera;
  const k=smooth(t,.12,f?2:1.25),rise=f?0:smooth(t,1.94,2.87);
  const charge=f?smooth(t,2.03,4.62):0;
  const slam=f?arc(t,4.86,5.286):0;
  const release=f?smooth(t,5.035,5.93):0;
  const nod=f&&t>5.047?Math.exp(-12*(t-5.047))*Math.sin((t-5.047)*57):0;
  const avg=.5*(a.y+b.y);
  center.set((a.x+b.x)*.5,avg+1.028-.142*k+.156*rise+.283*charge-.213*release,(a.z+b.z)*.5);
  // Check a low ray as well as the chest. A parapet can be invisible to
  // a single chest probe but cover an entire handshake at the bottom of frame.
  if(r.side==null){
    const foot=left.copy(center);foot.y=avg+.24;
    let best=-1;
    for(const q of [1,-1]){
      let score=0;
      for(const phase of [-.46,0,.52]){
        const v=r.dir+q*(1.55+phase);
        ray.set(Math.sin(v),.163,Math.cos(v)).normalize();
        score+=raycast(center,ray,3.14)+1.38*raycast(foot,ray,2.93);
      }
      if(score>best){r.side=q;best=score}
    }
  }
  const snap=f?smooth(t,4.556,5.092):0;
  const side=r.side,ang=r.dir+side*(1.08+.659*k+.405*charge-.635*snap-.211*release-.419*rise);
  let len=(f?2.335:2.217)-.327*k-.391*charge+.567*release+.234*rise+.45*(1-smooth(t,0,.75))+.091*nod;
  const h=.421-(f?.556:.414)*k+.244*charge+.365*rise+.363*release;
  const foot=left.copy(center);foot.y=avg+.21;
  const dir=ray.set(Math.sin(ang),.048,Math.cos(ang)).normalize();
  const edge=raycast(foot,dir,len+.65);
  const target=clamp(1.13/Math.max(.56,edge)-.084,0,1.34)*(1-smooth(edge,len+.04,len+.63));
  r.over=target+((r.over??target)-target)*Math.exp(-dt*(target>r.over?17:3.1));
  const boom=ray.set(Math.sin(ang),Math.max(h,r.over),Math.cos(ang)).normalize();
  let max=raycast(center,boom,len+.19)-.166;
  if(max<1.65){
    // Score both oblique angles before trying a high shoulder in corners.
    let best=max;
    for(const tilt of [.35,1.23,2.57])for(const bias of [0,.52,-.52,1,-1]){
      point.set(Math.sin(ang+bias),tilt,Math.cos(ang+bias)).normalize();
      const travel=raycast(center,point,len+.18)-.168;
      const score=travel-.18*Math.abs(bias)-.12*tilt;
      if(score>best){best=score;hand.copy(point);}
    }
    if(best>max)boom.lerp(hand,1-smooth(max,1.08,1.65)).normalize();
    max=raycast(center,boom,len+.2)-.165;
  }
  if(r.boom){
    const d=1-Math.exp(-dt*19);
    r.boom.lerp(boom,d).normalize();
    const travel=raycast(center,r.boom,len+.18)-.162;
    if(travel>1.12||travel>=max){max=travel;boom.copy(r.boom)}
    else r.boom.copy(boom);
  }else r.boom=boom.clone();
  len=Math.min(len,Math.max(.25,max));
  if(r.boomLen<len)len=Math.min(len,r.boomLen+dt*3.4);
  r.boomLen=len;
  cam.position.copy(center).addScaledVector(boom,len);
  cam.position.y=Math.max(cam.position.y,ground(cam.position.x,cam.position.z)+.223);
  cam.lookAt(center);
  cam.rotateZ(side*(.041-.073*k+.066*charge-.073*slam+.048*nod));
  cam.fov=58-5*k-1.2*charge+5*rise+7*release+8*slam-4*nod;
  cam.fov+=clamp((1.52-len)*23,0,23);
  cam.updateProjectionMatrix();cam.updateMatrixWorld();
}
export function resetPairCamera(r){
  const p=G.player;
  r.tool?.root.removeFromParent();
  p.fovK=0;p.pitch=r.pitch;p.yaw=r.yaw;
}
