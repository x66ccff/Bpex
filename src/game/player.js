import {airborne,closeEnough} from './impact.js';
import {grab,climbStep} from './climb.js';
import {concealed} from '../world/foliage.js';
import {noise} from './perception.js';
import {cleave,drive,drawn} from './sabre.js';
import {finishTarget,beginPair,cancelPair,canHelp} from './interaction.js';
// First-person player controller: movement, camera, weapons, abilities, items, interactions, pings.
import * as THREE from 'three';
import { claimPod,deployRelay } from './supplies.js';
import { confirmPing } from './comms.js';
import { G, toast } from './state.js';
import { input, down, hit } from '../core/input.js';
import { settings } from '../core/settings.js';
import { WEAPONS, equipped, DASH_SPEED, DASH_TIME, LEGENDS, PING_KINDS } from './defs.js';
import { palmSeat, moveUnit, footSurface, freeAt, raycast, hitInfo, lineOfSight } from '../world/collision.js';
import { damage, punchHit, bombard, hitscan, predictGrenade, throwGrenade, alive, enemies, revive } from './combat.js';
import { clamp, lerp, damp } from '../core/math.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _n = new THREE.Vector2(), _q = new THREE.Quaternion();
import {nearbyLift,hook,rideLift} from './hoist.js';
const GRAV = 23;

export function initPlayer(P) {
  Object.assign(P, {
    isPlayer:true,rejoin:null,ride:null,gun:0,ordnance:false,kit:1,beacons:0,deploy:null, ammo: [WEAPONS[0].cap, WEAPONS[1].cap], adsOn: false, ads: 0, fireT: 0, reload: -1, swap: 0,
    kick: 0, punchCam: 0, recoilIdx: 0, lastFire: -9, slide: 0, slideCd: 0, dash: 0, ult: 0, boost: 0, frags: 2, grenade: false,
    inspect: -1, punch: -1, holster: false, semi: false, hurt: 0, shake: 0, land: 0, step: 0, crouchT: false,
    jumps: 0, padCd: 0, eye: 1.65, speed: 0, throwT: -1, throwPending:false, throwQueued: false, fireBuffer:0, jumpBuffer:0,
    nextShot:[0,0], drawGrenade:0, pitchReturn:0, yawReturn:0, stepLift:0, lastFloor:-1, strafe:0, slideInput:0, lookDX: 0, lookDY: 0, fovK: 0, interact: null, reviving: null,
    crawl:0,drag:0,downPing:-10,pingClick: -9, mmbDown: -1, arc: [], roll: 0, lastStep: 0, ultActive: -1,
  });
}

function camDir(out = _d) { return out.set(0, 0, -1).applyQuaternion(G.E.camera.quaternion); }

function steer(P,dt,tvx,tvz,target) {
  if (P.boost <= 0) {
    if (P.slide > 0) {
      // Retain speed on a descent. Lateral input bends the path without adding energy.
      const speed=Math.hypot(P.vx,P.vz)||.01;
      const turn=clamp((P.vx*tvz-P.vz*tvx)/(speed*target),-1,1);
      const angle=turn*dt*1.65;
      const forward=(P.vx*tvx+P.vz*tvz)/(speed*target);
      const drag=Math.exp(-dt*(.715+Math.max(0,-forward)*3));
      const vx=(P.vx*Math.cos(angle)-P.vz*Math.sin(angle))*drag;
      P.vz=(P.vx*Math.sin(angle)+P.vz*Math.cos(angle))*drag;
      P.vx=vx;
      if (Math.hypot(P.vx, P.vz) < 4.5) P.slide = 0;
    } else if (P.ground) {
      P.vx=damp(P.vx,tvx,16,dt); P.vz=damp(P.vz,tvz,16,dt);
    } else {
      // Air steering accelerates along the wish direction without erasing slide momentum.
      const sp=Math.hypot(P.vx,P.vz), wish=Math.hypot(tvx,tvz);
      const drag=Math.exp(-dt*(wish ? .41 : .72));
      P.vx*=drag; P.vz*=drag;
      if (wish>.01) {
        const add=clamp(wish-(P.vx*tvx+P.vz*tvz)/wish,0,dt*22)/wish;
        P.vx+=tvx*add;P.vz+=tvz*add;
        const scale=Math.min(1,Math.max(sp*drag,target)/Math.max(.001,Math.hypot(P.vx,P.vz)));
        P.vx*=scale;P.vz*=scale;
      }
    }
  }
}

// Extrapolate the existing movement through the wind-up. Run the same steering
// and collision code on a scratch capsule, without consuming jump/slide inputs.
const leadBody={},leadOrigin=new THREE.Vector3();
function releaseAt(P,camera,delay,tvx,tvz,target){
  const u=leadBody;
  for(const key of ['x','y','z','vx','vy','vz','height','ground','slide','boost'])u[key]=P[key];
  const n=Math.max(1,Math.ceil(delay*45)),h=delay/n;
  for(let i=0;i<n;i++){
    u.boost=Math.max(0,u.boost-h);u.slide=Math.max(0,u.slide-h);
    steer(u,h,tvx,tvz,target);
    u.vy-=GRAV*h;u.blockedX=u.blockedZ=false;
    moveUnit(u,h,.4,176);
    if(u.blockedX)u.vx=0;
    if(u.blockedZ)u.vz=0;
  }
  return leadOrigin.set(camera.x+u.x-P.x,camera.y+u.y-P.y,camera.z+u.z-P.z);
}

// A vault or a blast occupies both hands. Retain the intent only on
// that action, never the elapsed reload time or any unseated rounds.
function carryReload(P,action,ready){
  const W=equipped(P),armed=ready&&!G.ui.wheel&&!P.down&&!P.holster&&!W.loose;
  const ammo=P.ammo[P.gun];
  if(hit('KeyR')||P.autoReloadAt&&!ammo)action.load=true;
  if(!armed||ammo>=W.cap||ammo&&(hit('Mouseleft')||input.mouse.left))action.load=false;
  return armed;
}
function releaseGrip(P,action){
  if(action.load){P.autoReloadAt=0;startReload(P)}
  if(settings.adsHold&&input.mouse.right){
    P.adsHoldStart=G.rt;P.adsOn=true;G.A?.aim(true);
  }
}

export function updatePlayer(dt) {
  // Release before consuming the same frame's aim, melee or fire inputs.
  if(G.player.action?.a===G.player&&!down('KeyE')){
    cancelPair(G.player,'release');
    // This tick already supplies a fresh camera, including the shot ray.
    G.restoreView=false;
  }
  if(!G.player.alive||G.player.action){G.player.cut=null;return;}
  if(!down('KeyE'))G.player.actionLatch=false;
  const P = G.player, E = G.E, cam = E.camera, W = equipped(P), A = G.A;
  const playing = G.mode === 'play'&&!G.clinch;
  const sliding=P.slide>0, aiming=P.adsOn;
  const overrun = P.fireT>0 ? Math.max(0,dt-P.fireT) : 0;
  P.fireCarry = overrun;
  if (!P.climb && !P.shove && P.autoReloadAt && G.t>=P.autoReloadAt) {
    P.autoReloadAt=0;
    if (!P.down && !P.holster && !P.ammo[P.gun] && P.punch<0 && !P.grenade) startReload(P);
  }
  // ---- timers ----
  for (const k of ['fireT', 'slide', 'slideCd', 'dash', 'ult', 'boost', 'padCd', 'fireBuffer', 'jumpBuffer', 'slideInput', 'drawGrenade']) P[k] = Math.max(0, P[k] - dt);
  P.kick *= Math.exp(-14 * dt); P.punchCam *= Math.exp(-10 * dt); P.shake *= Math.exp(-11 * dt); P.hurt = Math.max(0, P.hurt - dt * 1.4); P.land *= Math.exp(-8 * dt);
  P.swap = Math.max(0,P.swap-dt*4.2);
  if(!P.swap)P.raising=false;
  if (P.inspect >= 0) { P.inspect += dt; if (P.inspect > 2) P.inspect = -1; }
  if (P.punch >= 0) { P.punch += dt / 0.53; if (P.punch >= 1) P.punch = -1; }
  if (P.throwT >= 0) { P.throwT += dt / 0.5; if (P.throwT >= 1) P.throwT = -1; }
  // ---- look ----
  const uiOpen = G.ui.map || G.ui.inv;
  let mdx = input.mouse.dx + input.touchLook.dx * 2.3, mdy = input.mouse.dy + input.touchLook.dy * 2.3;
  if(G.clinch){mdx*=.17;mdy*=.17}
  if (G.ui.wheel) { G.ui.wheel.x += mdx; G.ui.wheel.y += mdy; mdx = mdy = 0; }
  if (G.ui.map) { G.ui.cursor.x += mdx; G.ui.cursor.y += mdy; mdx = mdy = 0; }
  const k = 0.00228 * settings.sensitivity * (1 - 0.42 * P.ads);
  P.lookDX = -mdx * k; P.lookDY = -mdy * k;
  // Aim correction consumes only the recoil the player has not already countered.
  if (P.lookDY<0) P.pitchReturn=Math.max(0,P.pitchReturn+P.lookDY);
  if (P.lookDX*P.yawReturn<0) P.yawReturn-=Math.sign(P.yawReturn)*Math.min(Math.abs(P.lookDX),Math.abs(P.yawReturn));
  const elapsed=G.t-P.lastShot;
  if (elapsed>(P.gun ? .145 : .159)) {
    const r=1-Math.exp(-dt*equipped(P).recoil.recover*1.42);
    P.pitch-=r*P.pitchReturn; P.yaw-=r*P.yawReturn;
    P.pitchReturn*=1-r; P.yawReturn*=1-r;
  }
  P.yaw += P.lookDX;
  P.pitch = clamp(P.pitch + P.lookDY, -1.52, P.air ? -0.05 : 1.52);
  if (P.air) {
    if(G.ui.map)updatePing(P,dt,false);
    else if(hit('Mousemiddle'))placePing(P,0);
    return;
  }
  if (!P.alive) return;

  const f = (down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0) - input.stick.y;
  const s = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0) + input.stick.x;
  if(P.ride)P.cut=null;
  if(P.ride&&rideLift(P,dt,hit('Space')||hit('KeyE'),f,s)){
    updateCamera(P,dt);
    return;
  }
  if(P.shove){
    // Accept a tap only at the end of getting up. Do not fire in flight.
    const fall=P.shove,armed=carryReload(P,fall,playing&&!uiOpen);
    if(armed&&fall.rest>0&&fall.span-fall.rest<.098&&hit('Mouseleft'))P.fireBuffer=.187;
    airborne(P,dt);
    if(!P.shove&&armed)releaseGrip(P,fall);
    updateCamera(P,dt);
    if(P.down&&playing&&!uiOpen)updatePing(P,dt,true);
    return;
  }
  // ---- input states ----
  let mx = s, mz = f; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  if (settings.adsHold && P.adsHoldStart && !input.mouse.right) {P.adsOn=false;P.adsHoldStart=0;}
  const canAct = playing && !uiOpen && !P.down && !P.climb;
  if(!canAct)P.fireBuffer=0;
  if (canAct && hit('Space')) P.jumpBuffer=.105;
  if (canAct && hit('KeyC')) P.crouchT=!P.crouchT;
  if (canAct && (hit('ControlLeft') || (hit('KeyC') && P.crouchT))) P.slideInput=.14;
  if (P.slideInput && P.ground && P.speed>4 && P.slideCd<=0 && canAct && !P.slide) startSlide(P);
  if (hit('ShiftLeft') || hit('ShiftRight') || P.jumpBuffer) P.crouchT=false;
  if (P.down) {P.slide=0; P.crouchT=false; P.fireBuffer=P.jumpBuffer=P.slideInput=0;}
  // While sprint is held, the toggle key starts a slide without trapping the player crouched.
  const running = down('ShiftLeft') || down('ShiftRight') || input.touch;
  if (running && P.slide>0) P.crouchT=false;
  const crouch = (down('ControlLeft') || P.crouchT) && !P.down;
  const sprint = running && mz>.3 && !P.adsOn && !crouch && !P.down;
  if(P.ground)P.wallUsed=false;
  if(canAct&&!crouch&&(P.jumpBuffer||down('Space')))grab(P,mz,!!P.jumpBuffer);
  if(P.climb){
    const grip=P.climb,armed=carryReload(P,grip,playing&&!uiOpen);
    climbStep(P,dt,down('Space'),f<-.22||down('ControlLeft'));
    if(!P.climb&&armed)releaseGrip(P,grip);
    updateCamera(P,dt);
    return;
  }
  // ---- movement ----
  let target = crouch ? 3.1 : P.ads > 0.5 ? 4.15 : sprint ? 9.3 : 6.53;
  if (P.down) target = 1.6;
  if (G.buffs.speedUntil > G.t) target *= 1.46;
  if (P.holster&&!P.down) target *= 1.16;
  const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
  const tvx = (mx * cy - mz * sy) * target, tvz = (-mx * sy - mz * cy) * target;
  const xBefore=P.x, zBefore=P.z, yBefore=P.y;
  steer(P,dt,tvx,tvz,target);
  // jump / double jump
  if (P.ground) P.lastFloor=G.t;
  if (P.jumpBuffer>0 && canAct && P.jumps < 2) {
    P.jumpBuffer=0;
    if (P.ground || (!P.jumps && G.t-P.lastFloor<.09)) { P.vy = 9.4; P.jumps = 1; A?.jump(); }
    else { P.vy = 8.6; P.jumps = 2; A?.doubleJump(); G.FX?.dust(_v.set(P.x, P.y, P.z), 3, [0.7, 0.7, 0.75], 1.2); }
    P.slide = 0; P.ground = false;
  }
  P.vy -= GRAV * dt;
  const wasGround = P.ground;
  P.height = crouch || P.slide > 0 || P.down ? 1.15 : 1.8;
  P.blockedX=P.blockedZ=false;
  if(P.ground)skirtCasualties(P,dt);
  drive(P,dt);
  if (P.blockedX) P.vx=0;
  if (P.blockedZ) P.vz=0;
  if (P.ground && wasGround) {
    const dz=P.y-yBefore;
    if (Math.abs(dz)>.045) P.stepLift=clamp(P.stepLift-dz,-.42,.42);
    if (P.slide>0) {
      const speed=Math.hypot(P.vx,P.vz);
      if (speed<4.5) P.slide=0;
      else {
        const scale=Math.sqrt(clamp(speed*speed-2*GRAV*dz,0,16*16))/speed;
        P.vx*=scale;P.vz*=scale;
      }
    }
  }
  P.stepLift=damp(P.stepLift,0,17,dt);
  P.strafe=clamp((P.vx*cy-P.vz*sy)/8,-1,1);
  if (P.ground) {
    if (!wasGround) {
      const lv = -(P.landVy || 0);
      if(lv>3){
        noise(P,lv>8?19:8);
        if(lv>8){
          P.shake=Math.max(P.shake,.03);P.land=Math.min(1,lv/18);
          G.FX?.dust(_v.set(P.x,P.y,P.z),5);
        }else P.land=lv/30;
        const mat=footSurface(P,true);
        if(P.down){
          P.kneeContact=true;A?.contact(P,mat,'fall',.68+Math.min(lv*.022,.38));
        }else A?.land(lv>8?Math.min(1,lv/20):.25,mat,Math.hypot(P.vx,P.vz));
      }
    }
    P.jumps = 0;
  }
  P.speed = Math.hypot(P.vx, P.vz);
  if(P.slide){noise(P,13);A?.slidePressure?.(P.speed,footSurface(P))}
  else if(sliding || P.startedSlide) A?.slide(false);
  P.startedSlide=false;
  // jump pads
  for (const pad of G.MAP.pads) {
    if (P.ground && P.padCd <= 0 && Math.hypot(P.x - pad.x, P.z - pad.z) < 1.9 && Math.abs(P.y - pad.y) < 1.2) {
      P.vy = 19.8; P.padCd = 1.95; P.jumps = 1; P.ground = false; A?.jumpPad();
      for (let i = 0; i < 14; i++) G.FX?.glow(_v.set(pad.x + (Math.random() - 0.5) * 2.5, pad.y + 0.2, pad.z + (Math.random() - 0.5) * 2.5), [0.4, 2.4, 4], 0.35, 0.6, 6 + Math.random() * 6);
    }
  }
  const stride=Math.hypot(P.x-xBefore,P.z-zBefore);
  if(P.down){
    const age=G.t-P.downAt,prior=P.crawl;
    const moving=P.ground&&age>.238&&stride>.001;
    P.drag=damp(P.drag,moving?clamp(stride/Math.max(.001,dt*1.6),0,1):0,11,dt);
    if(moving)P.crawl+=Math.min(stride,dt*2.6)*Math.PI/.619;
    if(P.ground&&age>.238&&!P.kneeContact){
      P.kneeContact=true;A?.contact(P,footSurface(P,true),'fall',.731);
    }else if(moving){
      // The glove closes its arc at 96.8% of the arm cycle. Lead by one
      // output buffer so the short slap coincides with weight transfer.
      const plant=Math.floor(P.crawl/Math.PI+.102);
      if((!P.scraping||plant!==Math.floor(prior/Math.PI+.102))&&G.t-(P.lastScuff??-5)>.209){
        const v=palmSeat(_v,P,plant%2);
        const hand=Math.abs(v.y-P.y)<.32?footSurface(v,true):null;
        P.lastScuff=G.t;
        A?.contact(P,footSurface(P,true),'crawl',1.06,hand);
        noise(P,3.84);
      }
    }
    P.scraping=moving;
    const sink=Math.sin(2*P.crawl+.624)*P.drag;
    P.eye=damp(P.eye,.62-.038*sink-.088*Math.exp(-((age-.26)**2)/.006),15,dt);
  }else{
    const prev=P.step;
    if(P.ground&&P.slide<=0)P.step+=stride*(crouch?2.36:sprint?1.48:1.72);
    if(Math.floor(P.step/Math.PI)!==Math.floor(prev/Math.PI)&&P.speed>1){
      const surf=footSurface(P,true);
      noise(P,sprint?16:crouch?2.6:8.1);
      A?.footstep(surf,sprint?1:crouch?.3:.6);
    }
    P.eye=damp(P.eye,P.slide>0||crouch?.97:1.65,15,dt);
  }

  // ---- abilities ----
  if (canAct && hit('KeyQ')) useTactical(P);
  if (canAct && hit('KeyZ')) useUltimate(P);
  // All aim-dependent actions share this frame's exact camera transform.
  updateCamera(P,dt);
  if (P.down) { P.throwPending=P.throwQueued=P.grenade=false; P.throwT=-1; }
  if (P.throwPending && P.throwT>=.42) {
    throwGrenade(P,cam.position,camDir(_d));
    P.frags--; P.throwPending=false; P.keepFrag=down('KeyG');
  }
  if(P.throwT>=.47 && (!P.keepFrag||!P.frags))P.grenade=false;
  if(P.throwT>=.42 && canAct && (hit('Digit1')||hit('Digit2'))) {
    P.throwT=-1; P.grenade=false;
  }
  if(!P.frags && !P.throwPending && P.throwT<0) P.grenade=false;
  if(P.throwT>=.77 && !P.grenade && hit('Mouseleft')) P.fireBuffer=.256;
  // Near cover the weapon is pulled in close to the shoulder. Aim stays on the sight line.
  const wallDistance=raycast(cam.position,camDir(_d),1.15);
  P.nearWall=damp(P.nearWall||0,clamp((1.11-wallDistance)/.73,0,1),18,dt);
  if (P.punch>=.26 && P.pendingPunch && !P.down) {P.pendingPunch=false; resolveMelee(P);}
  // ---- weapons ----
  if (canAct && P.throwT<0 && !(down('KeyE')&&!P.actionLatch&&P.interact?.unit)&& !(P.reviving && down('KeyE')) && !(P.beacons && down('KeyH'))) weaponInput(P, dt);
  if(P.cut&&!drawn(P))P.cut=null;
  if (P.adsOn!==aiming) A?.aim(P.adsOn);
  // reload progress
  if (P.reload >= 0) {
    P.reload -= dt;
    // Seat a replacement magazine once. Cancelling after this point preserves it.
    if (!P.gun && P.reload<=P.reloadTotal*.345) P.ammo[0]=equipped(P,0).cap;
    if (P.gun===1 && P.reload>=0) {
      const n=P.ordnance?1:equipped(P,1).cap-P.reloadStartAmmo;
      const inserted=clamp(Math.floor((.9-P.reload/P.reloadTotal)*n/.7+.4),0,n);
      P.ammo[1]=P.ordnance&&inserted?equipped(P,1).cap:P.reloadStartAmmo+inserted;
    }
    if (P.reload <= 0) { P.reload = -1; P.ammo[P.gun] = equipped(P).cap; }
  }
  P.ads = damp(P.ads, P.adsOn && P.reload < 0 && P.swap < (P.raising?.835:.3) && !P.grenade && P.punch < 0 ? 1 : 0, 17, dt);
  // Variable choke: charging while ADSing SG-08 tightens pellet spread
  P.choke = P.gun === 1 && P.ads > 0.7 && P.fireT <= 0 ? Math.min(1, (P.choke || 0) + dt * 0.75) : Math.max(0, (P.choke || 0) - dt * 2.2);
  if (P.ads > 0.1 && P.inspect >= 0) P.inspect = -1;
  // interactions (loot, revive)
  if(!P.down)updateInteract(P,dt,canAct);
  const signal=P.down&&playing&&!uiOpen;
  if(signal&&hit('KeyE')&&!P.actionLatch&&G.t-P.downPing>.813){
    P.downPing=G.t;placePing(P,1);
  }
  updatePing(P,dt,canAct||signal);
  if (P.grenade && (P.fireT<=0||P.throwPending) && !P.down) {
    const delay=P.throwPending?Math.max(0,.21-P.throwT*.5):.21+P.drawGrenade;
    const origin=releaseAt(P,cam.position,delay,tvx,tvz,target);
    predictGrenade(P.arc,origin,camDir(_d));
  } else P.arc.length = 0;
}

function startSlide(P) {
  const sp = Math.hypot(P.vx, P.vz) || 1;
  const launch=clamp(sp*1.4,9.4,14.4);
  P.vx*=launch/sp; P.vz*=launch/sp;
  P.startedSlide=true; P.slide = 0.79; P.slideCd = 1.12; P.slideInput=0;
  G.A?.slide(true,footSurface(P));
}

function activate(P,ult) {
  const id=G.legend;
  const origin={x:P.x,y:P.y+1.21,z:P.z};
  P.cast={...origin,t:G.t,id,ult};
  if(ult)P.ultimateWave=P.cast;
  else P.tacticalWave=P.cast;
}
function useTactical(P) {
  const L = LEGENDS[G.legend];
  if (P.dash > 0) { toast(`${L.q.name}  冷却中  ${Math.ceil(P.dash)} s`, 0.9); return; }
  const A = G.A;
  if (G.legend === 0) {
    let mx = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0), mz = (down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0);
    mx+=input.stick.x; mz-=input.stick.y;
    if (!mx && !mz) mz = 1;
    const l = Math.hypot(mx, mz); mx /= l; mz /= l;
    const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
    P.vx = (mx * cy - mz * sy) * DASH_SPEED; P.vz = (-mx * sy - mz * cy) * DASH_SPEED;
    P.vy = Math.max(P.vy, 1.4); P.boost = DASH_TIME; P.slide = 0;
    P.dash = G.buffs.speedUntil > G.t ? 2 : L.q.cd;
    A?.dash();
  } else if (G.legend === 1) {
    G.reveal.scanUntil = G.t + 5;
    G.reveal.scanned = new Set(G.units.filter((u) => u.alive && u.team !== 0 && Math.hypot(u.x - P.x, u.z - P.z) < 55));
    P.dash = L.q.cd;
    toast(`声呐探测  ·  发现 ${G.reveal.scanned.size} 名敌人`, 1.8);

  } else {
    let total=0,n=0;
    for (const u of G.my) {
      if(!u.alive||u.down||Math.hypot(u.x-P.x,u.z-P.z)>=22)continue;
      const repair=Math.min(45,Math.max(0,u.shieldMax-u.shield));
      if(!repair)continue;
      u.shield+=repair;if(u.shield===u.shieldMax)u.armorCarry=0;total+=repair;n++;
      if(u!==P)for(let i=0;i<8;i++){
        const a=i*Math.PI*.25;
        G.FX?.glow(_v.set(u.x+.38*Math.cos(a),u.y+.17+Math.random()*.71,u.z+.38*Math.sin(a)),[.39,3.68,2.49],.162,.774,1.48);
      }
    }
    if(!n){toast('范围内没有需要修复的护盾',1.28);return}
    P.dash=L.q.cd;
    toast(`修复脉冲  ·  ${n} 人合计恢复 ${Math.round(total)} 点护盾`,1.7);
  }
  activate(P,false);
  A?.ability(G.legend, false);
}
function useUltimate(P) {
  const L = LEGENDS[G.legend];
  if (P.ult > 0) { toast(`${L.z.name}  充能中  ${Math.ceil(P.ult)} s`, 0.9); return; }
  if (G.legend === 0) { G.buffs.speedUntil = G.t + 12; P.dash = 0; }
  else if (G.legend === 1) G.reveal.ultUntil = G.t + 16;
  else { G.buffs.linkUntil = G.t + 10; for (const u of G.my) if (u.alive && u.down) revive(u); }
  P.ult = L.z.cd;
  P.ultActive = G.t;
  toast(`${L.z.name}  /  已启动`, 2.2, 'ult');
  activate(P,true);
  G.A?.ability(G.legend, true);
}


function weaponInput(P, dt) {
  const A = G.A;
  // ADS: RMB (tap to toggle or hold if adsHold enabled) + F key backup (avoids Edge right-drag mouse gestures)
  if (!drawn(P) && !P.grenade && (hit('Mouseright') || hit('KeyF'))) { if(P.holster) { A?.swap(false,P.gun);P.holster=false;P.swap=1;P.raising=true; } P.adsOn = settings.adsHold && hit('Mouseright') ? true : !P.adsOn; if (P.adsOn) P.inspect = -1; P.adsHoldStart = hit('Mouseright') ? G.rt : 0; }
  if (input.released.has('Mouseright') && settings.adsHold && P.adsHoldStart) P.adsOn = false;
  // swap
  const swapTo = (g) => {
    if (g === P.gun && !P.holster && !P.grenade) return;
    P.fireBuffer=0; P.autoReloadAt=0; P.throwQueued=false;
    P.fireT=Math.max(Math.min(P.fireT,.174),P.nextShot[g]-G.t);
    P.raising=P.holster;P.gun = g; P.swap = 1; P.reload = -1; P.adsOn = false; P.holster = false; P.grenade = false; P.inspect = -1; P.recoilIdx = 0;
    A?.swap(false,P.gun);
  };
  if (hit('Digit1')) swapTo(0);
  if (hit('Digit2')) swapTo(1);
  if (input.mouse.wheel && G.rt - (P.lastWheel || 0) > 0.175) { P.lastWheel = G.rt; swapTo(1 - P.gun); }
  if (hit('Digit3')) { P.throwQueued=false; P.fireBuffer=0; P.holster = !P.holster; P.adsOn = false; P.reload = -1; P.grenade = false; A?.swap(P.holster,P.gun); }
  if (hit('KeyB') && P.gun === 0) { P.semi = !P.semi; toast(`${equipped(P).name}  /  ${P.semi ? '单发' : '全自动'}`, 1); A?.uiClick(); }
  if (hit('KeyN') && !P.holster && P.reload < 0 && !P.grenade) { P.fireBuffer=0; P.inspect = P.inspect >= 0 ? -1 : 0; A?.inspect(); }
  if (hit('KeyG')) {
    if (P.frags > 0) {
      P.holster=false; P.grenade=!P.grenade;
      P.adsOn=P.throwQueued=false; P.reload=P.inspect=-1; P.fireBuffer=0;
      P.drawGrenade=P.grenade ? .27 : 0; A?.swap(false,P.grenade?2:P.gun);
    }
    else toast('没有剩余投掷物', 1.2);
  }
  if (hit('KeyR') && !P.holster) startReload(P);
  if (hit('KeyV')&&!drawn(P)) melee(P);
  // fire
  const press=hit('Mouseleft')||(!P.grenade&&drawn(P)&&(hit('KeyV')||hit('Mouseright')));
  const trigger=input.mouse.left||press;
  if (P.grenade) {
    if (press) P.throwQueued=true;
    if (P.throwQueued && P.fireT<=0 && !P.drawGrenade) {
      P.throwQueued=false; P.throwPending=true; P.fireT=.6; P.throwT=0;
    }
    return;
  }
  if (press) {
    // Buffer a short click through the actual draw window, including one low-FPS frame.
    P.fireBuffer=Math.max(P.fireBuffer,.108,(P.swap-.25)/4.2+.056);
    if (P.reload>=0 && P.gun===0 && P.ammo[0]>0 && 1-P.reload/P.reloadTotal<.235) {
      P.reload=-1; P.fireT=Math.max(P.fireT,.055);
    }
    if (P.holster) { A?.swap(false,P.gun);P.holster=false;P.raising=true;P.swap=1; P.fireBuffer=.23; return; }
  }
  if (trigger) { P.inspect=-1; }
  // A tap can straddle the first shell going home. Only leave the feed
  // when the player will get a shot, and keep that tap through recoil.
  if (P.fireBuffer && P.gun===1 && P.reload>=0 && P.ammo[1]>0 && P.fireT<=.36) {
    P.reload=-1;
    P.fireT=Math.max(P.fireT,.068);
    P.fireBuffer=P.fireT+.054;
  }
  if (P.fireBuffer || (equipped(P).auto && !(P.gun===0 && P.semi) && trigger)) fire(P);
  if (!trigger && G.rt - P.lastFire > 0.25) P.recoilIdx = 0;
}

// A missing magazine is a mechanical state, distinct from an empty one.
// Preserve the live count for cancellation, swap and shell loading.
export function betweenMags(P) {
  return P.gun===0 && P.reload>=0 && P.reload<=P.reloadTotal*.765 && P.reload>P.reloadTotal*.345;
}
export function startReload(P) {
  const W = equipped(P);
  if (P.punch >= 0 || P.reload >= 0 || P.ammo[P.gun] >= W.cap || P.swap > 0.3 || P.grenade) return;
  P.reloadStartAmmo=P.ammo[P.gun]; P.fireBuffer=0;
  const duration=P.gun===1&&!P.ordnance ? .62+(W.cap-P.reloadStartAmmo)*.195 : W.reload;
  P.reload = duration; P.reloadTotal = duration; P.inspect = -1; P.reloadEmpty = P.ammo[P.gun] === 0;
}
function melee(P) {
  P.fireBuffer=0;
  // By the time a shell can interrupt a reload, the lever has already
  // closed. A punch may replace the queued shot in the same window.
  if (P.punch >= 0 || P.fireT > (P.gun===1?.36:.2)) return;
  noise(P,9);G.A?.melee(false,P);
  P.pendingPunch=true; P.holster=false; P.punch = 0; P.fireT = 0.48; P.adsOn = false; P.reload = -1; P.inspect = -1; P.grenade = false;
}
function resolveMelee(P) {
  camDir(_d);
  let best = null, bd = 2.75;
  for (const u of G.units) {
    if (!u.alive || u.team === 0 || u.air) continue;
    const dx = u.x - P.x, dz = u.z - P.z, dist = Math.hypot(dx, dz, u.y - P.y);
    if (dist > bd) continue;
    if ((dx * _d.x + dz * _d.z) / Math.max(dist, 0.01) < 0.53) continue;
    if(!closeEnough(P,u,bd,.53))continue;
    best = u; bd = dist;
  }
  if(best)punchHit(P,best);
}

// Only the visual origin waits for this frame's weapon pose. The shot,
// hit test, sounds and recoil are resolved on the original input frame.
export function placeFlash(P){
  const muzzle=P.flashOrigin,cam=G.E.camera;
  P.flashOrigin=null;
  // muzzle position in world (from viewmodel screen position)
  if (G.VM && G.VM.getMuzzleNDC) { G.VM.getMuzzleNDC(_n); muzzle.set(_n.x, _n.y, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.9).add(cam.position); }
  else muzzle.set(0.2, -0.15, -1).applyQuaternion(cam.quaternion).add(cam.position);
  const toMuzzle=_o.subVectors(muzzle,cam.position);
  const reach=toMuzzle.length();
  if(reach>.05){
    toMuzzle.divideScalar(reach);
    const clear=raycast(cam.position,toMuzzle,reach);
    if(clear<reach)muzzle.copy(cam.position).addScaledVector(toMuzzle,Math.max(.044,clear-.069));
  }
  // muzzle flash light in world
  G.FX.light(muzzle,P.ordnance?(P.gun?P.kit===2?0xffad45:0x5fc8ff:0xff5622):0xffa860,P.gun?23:12,.047,8);
}

const pelletDir = new THREE.Vector3();
function fire(P) {
  const W = equipped(P), A = G.A, E = G.E;
  if (P.fireT > 0 || P.swap > 0.25 || P.reload >= 0 || P.punch >= 0) return;
  if(drawn(P)){
    P.fireBuffer=0; P.fireT=W.delay-P.fireCarry; P.nextShot[1]=G.t+P.fireT;
    P.lastFire=G.rt;P.lastShotT=G.t;P.adsOn=false;
    cleave(P);
    return;
  }
  if (P.ammo[P.gun] <= 0) { if (G.rt - (P.lastDry || 0) > 0.3) { A?.dryFire(); P.lastDry = G.rt; } startReload(P); return; }
  P.fireBuffer=0; if(!W.loose)P.ammo[P.gun]--; P.fireT = W.delay-P.fireCarry; P.lastFire = G.rt; P.lastShotT = G.t; P.fired = true;
  P.kick = P.gun ? 1.45 : 0.55; P.punchCam += P.gun ? 1 : 0.35; P.shake = Math.max(P.shake, P.gun ? 0.018 : 0.006);
  if(!W.loose)P.fireNo=(P.fireNo||0)+1;
  P.lastShot = G.t;noise(P,P.ordnance?81:65); P.nextShot[P.gun]=G.t+P.fireT;
  const cam = E.camera;
  const muzzle=P.flashOrigin=new THREE.Vector3();
  if(W.loose){
    // Launch from the aiming camera, then sweep every step, including
    // the first one at the muzzle. There is no hitscan damage or ammo cost.
    bombard(P,cam.position,camDir(pelletDir));
    P.kick=1.9;P.punchCam+=.282;P.shake=Math.max(.023,P.shake);
  }else{
    A?.gunshot(P.gun?'sg':'ar',null,footSurface(P),P.ammo[P.gun],P.ordnance);
    if(P.ordnance){
      A?.heavyShot(P.gun,P.ammo[P.gun]);
      if(P.gun){P.kick=1.68;P.punchCam+=.13;P.shake=Math.max(.022,P.shake)}
    }
  }
  const spread = lerp(W.spread * (1 + P.speed * 0.044) * (P.ground ? 1 : 1.6), W.ads * (P.gun === 1 ? 1 - 0.55 * (P.choke || 0) : 1), P.ads);
  P.choke = 0;
  const perTarget = new Map();
  for (let i = 0; i < W.pellets; i++) {
    const a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
    pelletDir.set(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(cam.quaternion);
    const h = hitscan(cam.position, pelletDir, W.range, P);
    if(P.ordnance){
      G.FX.tracer(muzzle,h.point,P.gun?0x87e6ff:0xff5524,P.gun?.042:.031,P.gun?.113:.067,P.gun?19:10,P.ads);
      if(P.gun){
        if(h.dist<W.range-.1)G.FX.glow(h.point,[.342,2.14,4.5],h.unit?.256:.59,.114,.9);
      }
    }else if (i < 3) G.FX.tracer(muzzle, h.point, P.gun ? 0xffc88a : 0xffe1a8, P.gun ? 0.018 : 0.022, 0.05, 7,P.ads);
    if (h.unit) {
      let dmg = W.dmg * (h.head ? W.head : 1);
      if (!P.ordnance&&P.gun === 1) dmg *= clamp(1 - (h.dist - 10) / 35, 0.32, 1);
      const e=perTarget.get(h.unit)||{d:0,head:false,p:h.point.clone(),count:0};
      e.p.lerp(h.point,1/(++e.count));
      e.d+=dmg;e.head||=h.head;
      perTarget.set(h.unit,e);
    } else if (h.dist < W.range - 0.5) {
      G.FX.impact(h.point,h.normal,h.surface||'sand',true,h.dist,i>1,h.box,pelletDir);
      if (i===0 || Math.random()<.12) A?.impact(h.point, h.surface || 'sand');
      const panel=h.box?.frame,catchHeld=panel?.releaseCase&&!panel.broken;
      G.fracture.strike(h.box,h.point,W.dmg,pelletDir,h.face);
      if(catchHeld&&panel.broken)A?.caseBreak();
    }
  }
  // Collapse overlapping pellet flares into one ring per body, keeping
  // the silhouette visible through a point-blank shield break.
  for(const [u,e] of perTarget) {
    damage(u,e.d,P,{impact:true,head:e.head,point:e.p,coverage:W.pellets>1?e.count/W.pellets:0});
  }
  // recoil
  const R = W.recoil;
  const pat = R.pattern[P.recoilIdx % R.pattern.length];
  const climb = R.v*(1-.46*P.ads)*(1+Math.min(P.recoilIdx,12)*.025);
  const drift = pat*R.h*(1-.3*P.ads)+(Math.random()-.5)*R.h*.4;
  const next = clamp(P.pitch+climb,-1.52,1.52);
  P.pitchReturn=Math.min(.081,P.pitchReturn+(next-P.pitch));
  P.yawReturn=clamp(P.yawReturn+drift,-.04,.04);
  P.pitch=next; P.yaw+=drift;
  P.recoilIdx++;
  if (P.ammo[P.gun] === 0) P.autoReloadAt=G.t+.18;
}

// Keep momentum around a low body. The displacement still goes through
// moveUnit, so the slide cannot carry the player through a wall or ledge.
function skirtCasualties(p,dt){
  const speed=Math.hypot(p.vx,p.vz);
  if(speed<.03||dt<=0)return;
  for(const u of G.units){
    if(!u.alive||u===p||u.air||(!u.down&&!p.down)||Math.abs(p.y-u.y)>.685)continue;
    const dx=p.x-u.x,dz=p.z-u.z,d=Math.hypot(dx,dz);
    if(d>1.01+speed*dt||d<.0001)continue;
    const nx=dx/d,nz=dz/d,along=p.vx*nx+p.vz*nz;
    if(along>=0)continue;
    const tangent=p.vz*nx-p.vx*nz;
    if(Math.abs(tangent)>.74*speed&&d>.84)continue;
    const limit=clamp((d-.658)/Math.max(.01,dt),0,speed);
    const into=Math.min(-along,limit)*clamp((d-.65)/.297,0,1);
    let dir=Math.sign(tangent)||1;
    if(Math.abs(tangent)<.18*speed){
      if(p.passTarget===u)dir=p.passSide;
      else if(!freeAt(p.x-nz*dir*.55,p.z+nx*dir*.55,.4,p.y))dir*=-1;
      p.passSide=dir;p.passTarget=u;
    }
    const turn=dir*Math.sqrt(Math.max(0,speed*speed-into*into));
    p.vx=-nx*into-nz*turn;p.vz=-nz*into+nx*turn;
  }
}

// ---- interactions ----
function updateInteract(P, dt, canAct) {
  const previous=P.intent;
  P.intent=P.interact=null;
  // revive teammates
  let target=null,nearest=2.9;
  for(const u of G.my){
    if(u===P||!u.alive||!u.down||u.action||!u.ground||Math.abs(u.y-P.y)>.85)continue;
    const dist=Math.hypot(u.x-P.x,u.z-P.z);
    if(dist>=nearest||!canHelp(P,u))continue;
    target=u;nearest=dist;
    if(u===P.reviving)break;
  }
  const victim=target||finishTarget(P);
  if(victim&&!P.down){
    const finish=!target;
    P.deploy=null;
    P.interact={kind:finish?'finish':'revive',unit:victim,
      text:(finish?'处决  ':'救援  ')+victim.name,
      sub:finish?'6 秒  ·  回满生命和护甲':'3 秒  ·  拉起队友'};
    if(canAct&&down('KeyE')&&!P.actionLatch&&!P.throwPending&&P.ground){
      // Confirm a hold before the camera or the player's feet move. The
      // confirmation counts toward the full action; tapping E keeps position.
      const since=previous?.unit===victim&&G.t-previous.at<.07?previous.since:G.t;
      const held=G.t-since+dt;
      P.intent={unit:victim,since,at:G.t};
      P.interact.progress=Math.min(1,held/.218);
      if(held>.218||!finish&&victim.downUntil-G.t<.29){
        if(beginPair(P,victim,finish)){P.action.start=since;P.intent=null;}
      }
    }
    return;
  }
  if(deployRelay(P,dt,canAct)){return}
  if(P.down||target)return;
  // Automatic pickup uses reach. Manual selection uses the bearing of the
  // reticle so two adjacent cases never swap just because of a sidestep.
  let best=null,score=Infinity,auto=null,nearestBox=2.4;
  const forwardX=-Math.sin(P.yaw),forwardZ=-Math.cos(P.yaw);
  for(const list of [G.lootBins,G.deathBoxes])for(const b of list){
    if(b.open||b.empty||b.age<.268||Math.abs(b.y-P.y)>=2)continue;
    const dx=b.x-P.x,dz=b.z-P.z,d2=dx*dx+dz*dz;
    if(d2>3.2*3.2)continue;
    if((b.death||b.destroyed)&&!lineOfSight(P.x,P.y+P.eye,P.z,b.x,b.y+.418,b.z,b))continue;
    const d=Math.sqrt(d2);
    if(d<nearestBox&&P.frags<4){nearestBox=d;auto=b;}
    const facing=(forwardX*dx+forwardZ*dz)/Math.max(.001,d);
    if(facing<(b.death?.81:.2))continue;
    const s=d+.4*Math.abs(P.pitch-Math.atan2(b.y+.42-P.y-P.eye,d))+7.4*(1-facing);
    if(s<score){score=s;best=b;}
  }
  if(claimPod(P,canAct,P.frags<4?best:null))return;
  // Aimed cases take priority over the hoist. Never cover the ammo
  // display with an idle interaction hint while the player is engaging.
  const lift=!P.throwPending&&P.throwT<0&&!best&&nearbyLift(P);
  if(lift){
    if(canAct&&hit('KeyE')&&hook(P,lift)){return}
    if(!P.adsOn&&P.ads<.15&&G.t-P.lastShot>.36&&P.reload<0&&P.punch<0){
      const x=lift.base.x-lift.nx*.45-P.x,z=lift.base.z-lift.nz*.45-P.z;
      const f=forwardX*x+forwardZ*z,side=forwardX*z-forwardZ*x;
      const bearing=f<-.29?'身后  ':Math.abs(side)>Math.max(.27,f*.76)?(side<0?'← 左侧  ':'右侧 →  '):'';
      P.interact={kind:'hoist',text:'[E] '+bearing+(P.y>lift.top.y-1?'沿升降索下行':'乘升降索上屋顶')};
    }
  }
  if(canAct&&hit('KeyE')&&best){G.openLoot?.(best,false);return;}
  if(canAct&&auto){G.openLoot?.(auto,true);return;}
  if(best){
    P.interact={kind:'loot',box:best,
      text:best.death?`[E] 回收   ${best.name} 的死亡箱`:best.destroyed?'散落物资  ·  靠近或按 [E] 拾取':'补给箱  ·  靠近或按 [E] 打开',
      sub:P.frags>=4?'破片手雷已满':'破片手雷 +1'};
  }
}

// ---- pings ----
function updatePing(P, dt, canAct) {
  const mmbPress = hit('Mousemiddle'), mmbRel = input.released.has('Mousemiddle');
  if (G.ui.map) {
    if (mmbPress) G.mapPing?.();
    return;
  }
  if (!canAct && !mmbRel) return;
  if (mmbPress) { P.mmbDown = G.rt; }
  if (P.mmbDown > 0 && input.mouse.middle && G.rt - P.mmbDown > 0.235 && !G.ui.wheel) G.ui.wheel = { x: 0, y: 0 };
  if (mmbRel && P.mmbDown > 0) {
    if (G.ui.wheel) {
      const w = G.ui.wheel; G.ui.wheel = null;
      if (Math.hypot(w.x, w.y) >= 11) {
        const a = Math.atan2(w.x, -w.y); const kind = ((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4;
        placePing(P, kind);
      }
    } else {
      const dbl = G.rt - P.pingClick < 0.38;
      P.pingClick = G.rt;
      placePing(P, dbl ? 1 : 0);
    }
    P.mmbDown = -1;
  }
}
export function placePing(P, kind, at = null) {
  const cam = G.E.camera;
  camDir(_d);
  let target = null, point = at;
  if (!point) {
    const h = hitscan(cam.position, _d, 250, P);
    point = h.point.clone();
    if (h.unit && !concealed(cam.position.x,cam.position.y,cam.position.z,h.unit.x,h.unit.y+(h.unit.down?.46:1.3),h.unit.z)) { target = h.unit; kind = 1; }
    else if (kind === 1) {
      // aim assist: enemy near the crosshair ray
      let bestA = 0.06;
      for (const u of G.units) {
        if (!u.alive || u.team === 0) continue;
        _v.set(u.x - cam.position.x, u.y + 1.2 - cam.position.y, u.z - cam.position.z);
        const dist = _v.length(); const ang = Math.acos(clamp(_v.dot(_d) / dist, -1, 1));
        if (ang < bestA && lineOfSight(cam.position.x, cam.position.y, cam.position.z, u.x, u.y + 1.2, u.z)&&
            !concealed(cam.position.x,cam.position.y,cam.position.z,u.x,u.y+(u.down?.46:1.3),u.z)) { bestA = ang; target = u; }
      }
    }
  }
  if(kind===2)point=new THREE.Vector3(P.x,P.y,P.z);
  if(target&&P.down)point.set(target.x,target.y+1.28,target.z);
  G.ping = { kind, x: point.x, y: point.y, z: point.z, target, until: G.t + (G.drop?.phase ? 42 : 21), start: G.t };
  G.A?.ping(kind);
  const mate = G.my.find((u) => u !== P && u.alive && !u.down);
  if (mate) {
    confirmPing(G.ping);
    G.ping.ack=G.t+1.55;
  }
}

// ---- camera ----
export function updateCamera(P, dt) {
  const cam = G.E.camera;
  const bob = P.ground && P.slide <= 0 ? 0.019 * Math.sin(2 * P.step) * Math.min(1, P.speed / 5) * (1 - P.ads * 0.8) : 0;
  const sh = P.shake;
  const sway = (P.ground && P.slide<=0 ? .012 : .003)*Math.sin(P.step)*Math.min(1,P.speed/6)*(1-P.ads);
  // Band-limit the camera shake. A higher display refresh rate should not increase its frequency.
  const phase=G.t*103;
  cam.position.set(P.x+sway*Math.cos(P.yaw)+Math.sin(phase)*sh*.4, P.y+P.eye+P.stepLift+bob-P.land*.12+Math.cos(phase*1.13)*sh*.44, P.z-sway*Math.sin(P.yaw));
  P.roll = damp(P.roll, -P.slide * 0.097 - clamp(P.lookDX/Math.max(.001,dt)*.004,-.042,.042) - P.strafe*.022*(1-P.ads), 10, dt);
  cam.rotation.set(clamp(P.pitch + (P.punchCam*.008 + P.kick*.004)*(1-.5*P.ads),-1.54,1.54), P.yaw, P.roll+Math.sin(phase*.84)*sh*.11+(P.ride?.w||0)*.052);
  if(P.down){
    const fall=Math.sin(Math.PI*clamp((G.t-P.downAt)/.483,0,1));
    cam.rotation.z+=(P.hitSide||1)*.108*fall+.027*P.drag*Math.cos(P.crawl);
    cam.rotation.x=clamp(cam.rotation.x-.103*fall-.012*P.drag*Math.sin(P.crawl*2),-1.54,1.54);
  }
  if(P.shove){
    const {w,hand,sign,side,age,back,rest,wall,power}=P.shove;
    if(hand){
      cam.rotation.z+=sign*w*.105+.116*side*w;
      cam.rotation.x=clamp(cam.rotation.x+w*(back*.164-.108*Math.sin(8*rest)),-1.54,1.54);
    }else{
      // The eye catches up to the horizon mid-flight. Wall and ground
      // contact each add a short, damped impulse without moving the body.
      const front=Math.exp(-4.96*Math.max(0,age-.174)),k=w*(.626+.374*power);
      const bump=t=>Math.sin(t*22)*Math.exp(-7*t);
      const land=bump(rest),hit=wall?bump(age-wall):0;
      cam.rotation.z+=k*(sign*(.044+.248*front+.113*land+.081*hit)+.043*side);
      cam.rotation.x=clamp(cam.rotation.x+k*(back*(.041+.164*front)-.079*land-.046*hit),-1.54,1.54);
    }
  }else if(G.t-P.fistAt<.18){
    const k=(G.t-P.fistAt)/.18;
    cam.rotation.z-=.043*Math.sin(k*Math.PI*1.5)*(1-k);
  }
  if(P.climb){
    const {w,step,curl,lift,h}=P.climb;
    cam.rotation.x=clamp(cam.rotation.x+w*(.169-(h<1.63?.318:.157)*curl-.372*lift),-1.54,1.54);
    cam.rotation.z+=(.029*Math.sin(step*Math.PI*2)*(1-lift)-.049*Math.sin(lift*Math.PI))*w;
  }
  const base = settings.fov || 74;
  const adsFov = base*(P.gun===0?.7:P.ordnance?P.kit===2?.766:.54:.86);
  const target = lerp(base, adsFov, P.ads)+6.14*(P.ride?.w||0) + 4.1*(P.cut?.surge||0) + 30 * P.boost + 7 * (P.slide > 0 ? 1 : 0) + clamp((P.speed - 6.6) * 1.2, 0, 5) + (G.buffs.speedUntil > G.t ? 4 : 0);
  P.fovK = damp(P.fovK || base, target, 12, dt);
  cam.fov = P.fovK;
  // Unwind the last paired pose relative to the player's moving feet.
  // Input, recoil and every ray use the same view throughout the release.
  const q=P.rejoin;
  if(q){
    const age=G.t-(q.at??=G.t)+dt;
    const w=1-THREE.MathUtils.smoothstep(age,0,q.span);
    if(w>0){
      const ray=_o.set(P.x,P.y,P.z).add(q.from).sub(cam.position);
      const reach=ray.length()*w;
      if(reach>.001){
        ray.normalize();
        cam.position.addScaledVector(ray,Math.max(0,raycast(cam.position,ray,reach+.057)-.057));
      }
      cam.rotation.x=clamp(cam.rotation.x+q.pitch*w,-1.54,1.54);
      cam.rotation.y+=q.yaw*w;
      cam.rotation.z+=q.roll*w;
      cam.fov=lerp(cam.fov,q.fov,w);
    }else P.rejoin=null;
  }
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}


