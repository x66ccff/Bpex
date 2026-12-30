// Spectator controls are independent of the eliminated unit. In particular
// they must never turn its corpse into a bait point for surviving squadmates.
import * as THREE from 'three';
import { G } from './state.js';
import { hit,input } from '../core/input.js';
import { raycast,ground } from '../world/collision.js';
import { clamp,damp,angDiff } from '../core/math.js';
const pivot=new THREE.Vector3(),boom=new THREE.Vector3();
export function spectate(dt) {
  const w=G.watch;
  if(!w||G.mode!=='play')return;
  const live=G.my.filter(u=>u.alive&&!u.down);
  if(!live.length)return;
  const prev=live.indexOf(w.unit);
  const next=hit('Digit2')||hit('KeyE')||hit('Mouseleft')?1:hit('Digit1')||hit('Mouseright')?-1:0;
  const u=live[prev<0?0:(prev+next+live.length)%live.length];
  if(w.unit!==u){
    w.unit=u;w.yaw=u.yaw;w.pitch=-.19;w.angle=0;w.len=2.78;w.height=u.y+1.32;
  }
  if(!G.ui.map){
    if(input.mouse.dx||input.mouse.dy){
      w.angle-=input.mouse.dx*.0032;
      w.pitch=clamp(w.pitch-input.mouse.dy*.0032,-.91,.39);
      w.manual=G.t;
    }
    if(G.t-(w.manual??-99)>1.63){
      w.angle+=angDiff(w.angle,0)*(1-Math.exp(-dt*4.2));
      w.pitch=damp(w.pitch,-.177,5,dt);
    }
  }
  w.yaw+=angDiff(w.yaw,u.yaw+w.angle)*(1-Math.exp(-dt*8.4));
  w.height=Math.max(u.y+.8,damp(w.height,u.y+(u.ai.crouchT>0?1.05:1.42),23,dt));
  pivot.set(u.x,w.height,u.z);
  const c=G.E.camera;
  c.rotation.set(w.pitch,w.yaw,0,'YXZ');
  // Shift toward the clear shoulder before shortening the follow arm.
  let side=.21,clearance=0;
  for(const dx of [.21,-.28,.62,-.67]){
    boom.set(dx,.053,1).normalize().applyQuaternion(c.quaternion);
    const len=Math.max(.13,raycast(pivot,boom,3.69)-.21);
    if(len>clearance+.12||!clearance){clearance=len;side=dx}
    if(clearance>2.6)break;
  }
  boom.set(side,.053,1).normalize().applyQuaternion(c.quaternion);
  w.len=Math.min(clearance,damp(w.len,clearance,7.5,dt));
  c.position.copy(pivot).addScaledVector(boom,w.len);
  c.position.y=Math.max(c.position.y,ground(c.position.x,c.position.z)+.25);
  if(w.len<1.03){
    u.char?.setVisible(false);
    c.position.set(u.x,u.y+1.54,u.z);
  }
  c.fov=72;c.updateProjectionMatrix();c.updateMatrixWorld();
}

export function returnPilot(u,spot){
  G.watch=G.personalKiller=null;
  u.air=true;u.landed=false;
  u.pitch=-.43;u.yaw=Math.atan2(spot.x-G.ring.x,spot.z-G.ring.z);
  Object.assign(G.drop,{phase:'dive',ready:false,reentry:true,jumpT:G.drop.t});
  G.ping=G.toast=G.banner=null;
  G.ui.map=G.ui.inv=false;
  G.dirHits.length=G.dmgNums.length=0;
  G.hit={t:-9};
  G.opposition.safeAfter=G.t+18;
  G.A?.dropJump();
}
