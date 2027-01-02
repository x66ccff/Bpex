import {airborne,startPunch,swing,fistPose} from './impact.js';
import {noise,listen,observe,search,visible,track} from './perception.js';
import {cleave,drive} from './sabre.js';
import {finishTarget,beginPair,canHelp} from './interaction.js';
// Bot AI: navigation grid + A*, target selection, movement, combat, revives, squad behaviour.
import * as THREE from 'three';
import { opponentRate,drawSkill } from './opposition.js';
import { G } from './state.js';
import {contact,heard,rescueCall,reloading} from './comms.js';
import { DIFF, LEGENDS, WEAPONS, ORDNANCE, weaponSlot, equipped, RING_DPS } from './defs.js';
import { boxes, ground, floorAt, treadAt, footSurface, moveUnit, lineOfSight, freeAt, raycast, hitInfo } from '../world/collision.js';
import { damage, punchHit, bombard, alive, enemies, revive,botGrenade } from './combat.js';
import { clamp, angDiff } from '../core/math.js';

import {hook,rideLift,rescueLine} from './hoist.js';
import {itinerary,deck,lane} from './navigation.js';
export {findPath,buildNav,freeSpot} from './navigation.js';

// ---------------- bot behaviour ----------------
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
export function initBot(u) {
  u.ai = { brain: Math.random() * 0.25, target: null, goal: null, route: null, routeT: 0, routeGoal: null, burst: 4, mag: WEAPONS[0].cap, reload: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0.5, slideT: 0, slideCd: 1.5, crouchT: 0, dodgeCd: 2, cover: null, coverUntil: 0, lastSeen: 0, padT: 0, stuckT: 0, px: 0, pz: 0, abilCd: 6 + Math.random() * 6, reviving: null };
  u.fireTimer = 0.7 + Math.random();
  u.ai.skill=u.team?drawSkill():1;
  u.ai.frags=u.team?2:0;
  u.ai.fragAt=13+(u.id*11%13);
}
function ringOf() { return G.ring; }
function inRing(x, z, m = 0) { const r = ringOf(); return Math.hypot(x - r.x, z - r.z) < r.r - m; }

// Evaluate before committing. A bot cannot see a threat through a wall.
// An exposed lane is acceptable with covering fire or a short bleed timer.
function aidWindow(u,d,squad,range) {
  const ai=u.ai,t=G.t,run=Math.max(0,range-1.25)/6.3;
  const remaining=d.downUntil-t-run;
  if(remaining<0)return false;
  if(!inRing(d.x,d.z)&&u.hp<=RING_DPS[Math.min(5,G.ring.index)]*(3.15+run))return false;
  for(const g of G.grenades)if(g.end&&(g.owner===u||g.owner.team!==u.team)&&
      Math.hypot(g.end.x-d.x,g.end.z-d.z)<6.5&&lineOfSight(g.end.x,g.end.y+.28,g.end.z,d.x,d.y+.8,d.z)){
    ai.waitAid=t+.51;return false;
  }
  if(ai.waitAid>t&&remaining>1.35)return false;
  const cover=squad.some(m=>m!==u&&alive(m)&&!m.air&&!m.action&&Math.hypot(m.x-d.x,m.z-d.z)<18);
  let risk=0;
  for(const e of G.units){
    if(!alive(e)||e.team===u.team||e.air||e.action)continue;
    const dist=Math.hypot(e.x-d.x,e.z-d.z);
    if(dist>42||!lineOfSight(u.x,u.y+1.42,u.z,e.x,e.y+1.3,e.z))continue;
    if(!lineOfSight(d.x,d.y+.79,d.z,e.x,e.y+1.4,e.z))continue;
    const recent=t-e.lastShot<1.29;
    risk+=dist<7?1.88:dist<14?1.11:dist<26?.49:.16;
    if(recent)risk+=dist<25?.91:.38;
  }
  if(risk&&u.hitBy&&t-u.lastHit<1.39)risk+=.83;
  const tolerance=1.01+(cover?.48:0)+(ai.reviving===d?.28:0)+
    Math.min(1.21,Math.max(0,7-remaining)*.24)+clamp((u.hp+u.shield-110)/161,-.54,.43);
  if(risk<=tolerance)return true;
  ai.waitAid=t+.72;
  return false;
}

// A formation slot belongs on the leader's side of a wall. Try rotations
// before shortening the spacing, so a wing can still cover the doorway.
function station(lead,dx,dz){
  let edge;
  const level=deck(lead),elevated=lead.y!=null&&lead.y-ground(lead.x,lead.z)>.66;
  const y=elevated||level?lead.y:null,side=Math.sign(lead===G.player?dx*Math.cos(lead.yaw)-dz*Math.sin(lead.yaw):dx)||1;
  for(const k of [1,.696])for(const f of [0,.52,-.52,1.09,-1.09,1.663,-1.663,2.22,-2.22,Math.PI]){
    const a=side*f,c=k*Math.cos(a),s=k*Math.sin(a);
    const x=lead.x+c*dx+s*dz,z=lead.z+c*dz-s*dx;
    if(x*x+z*z>175.43**2)continue;
    if(level){
      if(deck({x,z,y})!==level||!freeAt(x,z,.47,y)||Math.abs(floorAt(x,z,y,.141)-y)>.31)continue;
    }else if(!freeAt(x,z,.49))continue;
    // A wall mark can be located on the collider itself. Keep a visible
    // shoulder of the mark as the fallback, not a slot inside the wall.
    if(lead===G.ping&&Math.hypot(x-G.player.x,z-G.player.z)<1.71)continue;
    if(!lane(lead.x,lead.z,x,z,.392,y)){
      if(lead===G.ping&&!edge&&lane(x,z,x+(lead.x-x)*.59,z+(lead.z-z)*.59,.391,y)){
        edge=level?{x,z,y}:{x,z};
      }
      continue;
    }
    if(lead===G.player&&!lead.down&&f&&Math.abs((x-lead.x)*Math.cos(lead.yaw)-(z-lead.z)*Math.sin(lead.yaw))<1.46&&
       (x-lead.x)*Math.sin(lead.yaw)+(z-lead.z)*Math.cos(lead.yaw)<0)continue;
    return level?{x,z,y}:{x,z};
  }
  return edge||{x:lead.x,z:lead.z,y:lead.y};
}

// On a regroup there is no assigned left or right flank. Keep the two
// runners in lateral order, especially if the leader has turned to aim.
// The dead band prevents repeated slot exchanges around the centre.
function wing(u,P,side,cy,sy){
  const mate=G.my[side>0?2:1];
  const paired=mate&&alive(mate)&&!mate.air&&!mate.ai?.reviving;
  const anchor=paired?mate:P;
  const offset=(u.x-anchor.x)*cy-(u.z-anchor.z)*sy;
  const was=u.ai.wing??side;
  const slot=Math.abs(offset)>(paired?.68:.306)?Math.sign(offset):was;
  if(paired&&mate.ai?.regroup&&mate.ai.wing===slot){
    mate.ai.wing=-slot;mate.ai.brain=0;
  }
  return u.ai.wing=slot;
}

function pickGoal(u) {
  const P = G.player, ai = u.ai, ring = ringOf();
  ai.hold = ai.regroup = false;
  // Commit one rescuer. A second teammate covers the approach from an offset.
  const squad=G.squads[u.team];
  const downed=ai.reviving?.alive&&ai.reviving.down&&!ai.reviving.action?ai.reviving:
    squad.find(m=>m.alive&&m.down&&!m.action)||squad.find(m=>m.alive&&m.down);
  ai.guarding=null;
  if(downed?.action?.finish){
    const rival=downed.action.a;
    ai.guarding=downed;ai.reviving=null;
    return {x:rival.x,z:rival.z,kind:'guard'};
  }
  if(downed){
    const helpers=squad.filter(m=>m.alive&&!m.down&&!m.isPlayer&&!m.air&&!m.action);
    const dist=m=>Math.hypot(m.x-downed.x,m.z-downed.z,m.y-downed.y);
    const locked=downed.reviver;
    const rescuer=alive(locked)&&dist(locked)<3.55&&downed.recover>0?locked:
      helpers.find(m=>m.ai.reviving===downed)||helpers.sort((a,b)=>dist(a)-dist(b))[0];
    if(rescuer===u&&(!u.team||aidWindow(u,downed,squad,dist(u)))) {
      if(ai.reviving!==downed){
        ai.route=ai.cover=ai.flank=ai.throwing=null;ai.slideT=0;
      }
      if(ai.reviving!==downed&&u.team===0)rescueCall(u,downed);
      ai.reviving=downed;
      const danger=downed.hitBy?.team!==u.team&&alive(downed.hitBy)?downed.hitBy:downed.knockedBy;
      let x=downed.x,z=downed.z;
      if(alive(danger)&&dist(u)<13) {
        const r=.91/Math.max(.1,dist(danger));
        // Approach beside the victim, on the side away from the muzzle.
        const sx=x+(x-danger.x)*r,sz=z+(z-danger.z)*r;
        if(freeAt(sx,sz,.5)&&Math.abs(ground(sx,sz)-downed.y)<1.6){x=sx;z=sz}
      }
      return {x,y:downed.y,z,kind:'revive'};
    }
    if(!u.team||rescuer!==u||inRing(downed.x,downed.z,1))ai.guarding=downed;
  }
  ai.reviving=null;
  if(ai.guarding) {
    const d=ai.guarding,threat=alive(d.hitBy)?d.hitBy:d.knockedBy;
    if(alive(threat)){
      const x=threat.x-d.x,z=threat.z-d.z,h=Math.max(.2,Math.hypot(x,z));
      for(const side of [ai.strafe,-ai.strafe]){
        const xx=d.x+(3*x+4*z*side)/h,zz=d.z+(3*z-4*x*side)/h;
        if(freeAt(xx,zz,.56)&&inRing(xx,zz,2))return {x:xx,z:zz,kind:'guard'};
      }
    }
    const s=squad.indexOf(u)===1?1:-1;
    return {...station(d,3.62*s,-2.17*s),kind:'guard'};
  }
  let goal = null;
  if(!u.team&&!P.alive&&u.ai.mission){
    ai.hold=true;
    return ai.mission;
  }
  if(ai.dropGoal&&!ai.dropGoal.pod.open&&inRing(ai.dropGoal.x,ai.dropGoal.z,2)){
    ai.hold=true;goal=ai.dropGoal;
  }else if (u.team === 0) {
    const side = G.my.indexOf(u) === 1 ? 1 : -1;
    const ping = G.ping && G.ping.until > G.t ? G.ping : null;
    if (ping && ping.kind !== 2 && G.t-P.lastHit>2.4) {
      if (ping.target && ping.target.alive) goal = { x: ping.target.x + side * 4.7, z: ping.target.z + 1.4 * side };
      else goal = { x: ping.x + side * 2.4, z: ping.z + side * 1.4 };
      const distance=Math.hypot(goal.x-P.x,goal.z-P.z);
      const leash=ping.kind===1?21:37;
      if(distance>leash){
        goal.x=P.x+(goal.x-P.x)*leash/distance;
        goal.z=P.z+(goal.z-P.z)*leash/distance;
      }
      ai.hold = ping.kind === 0 || ping.kind === 3;
      if(deck(ping)&&ai.hold&&distance<=leash)goal={x:ping.x,y:ping.y,z:ping.z};
      else if(distance<=leash){
        const anchor=ping.target?.alive?ping.target:ping;
        goal=station(anchor,goal.x-anchor.x,goal.z-anchor.z);
      }
    } else {
      const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
      ai.regroup=true;
      const flank=wing(u,P,side,cy,sy);
      goal=station(P,cy*3.6*flank+sy*2,-sy*3.6*flank+cy*2);
    }
  } else if(u.objective&&!u.objective.open&&G.t-u.objective.eta<20&&inRing(u.objective.x,u.objective.z,7)){
    const a=2.094*G.squads[u.team].indexOf(u);
    goal={x:u.objective.x+Math.sin(a)*6.4,z:u.objective.z+Math.cos(a)*6.4,kind:'supply'};
  } else {
    const lead = G.squads[u.team].find((m) => m.alive && !m.down);
    if (lead && lead !== u) { const side = G.squads[u.team].indexOf(u) === 1 ? 1 : -1; goal=station(lead,side*5,side*4); }
  }
  // ring edge: head to the next centre
  if (Math.hypot(u.x - ring.x, u.z - ring.z) > ring.r - 5) goal = { x: ring.tx ?? ring.x, z: ring.tz ?? ring.z, kind: 'ring' };
  if(!goal)goal=search(u,ring);
  return goal;
}

// Split sightlines when another member can hold the first angle. A flank
// requires actual visual contact, room to move and a clear lane at the end.
function crossfire(u,e,tempo){
  const ai=u.ai,now=G.t;
  if(tempo<=1||!alive(e)||ai.reviving||ai.goal?.kind==='ring'||
    ai.coverUntil>now||u.hp<57||u.shield<18||G.ring.r<10){
    ai.flank=null;return;
  }
  if(ai.flank&&ai.flank.target===e&&ai.flank.until>now&&
    inRing(ai.flank.x,ai.flank.z,2)&&Math.hypot(ai.flank.x-u.x,ai.flank.z-u.z)>1.03)return;
  ai.flank=null;
  if(now<(ai.checkAt||0))return;
  ai.checkAt=now+1.47+Math.random()*1.15;
  const squad=G.squads[u.team],lead=squad.find(m=>alive(m)&&!m.air&&m.ai?.target===e&&!m.ai.flank);
  if(!lead||lead===u||squad.some(m=>m!==u&&m.ai?.flank?.until>now))return;
  const close=Math.hypot(u.x-lead.x,u.z-lead.z);
  const ex=u.x-e.x,ez=u.z-e.z,d=Math.hypot(ex,ez);
  if(d<5.4||d>39||close>18)return;
  const skill=(tempo-1)/(Math.sqrt(3)-1);
  if(Math.random()>.71*skill)return;
  const side=(lead.x-u.x)*ez-(lead.z-u.z)*ex>0?-1:1;
  const view=t=>Math.atan2(t.x-e.x,t.z-e.z);
  const anchor=view(lead),angle=view(u);
  let score=Math.abs(angDiff(anchor,angle))+.1;
  if(score>1.24)return;
  for(const k of [1,.65,-.85]){
    const a=angle+side*k*Math.min(.94,(4.3+4.69*skill)/d);
    const r=d+(d<11?1.65:d>20?-3.4:-1.2);
    const x=e.x+Math.sin(a)*r,z=e.z+Math.cos(a)*r,y=ground(x,z);
    if(!inRing(x,z,2)||Math.abs(y-u.y)>2.4||!freeAt(x,z,.61,y)||
       !lineOfSight(u.x,u.y+.78,u.z,x,y+.78,z)||
       !lineOfSight(x,y+1.4,z,e.x,e.y+1.14,e.z))continue;
    const value=Math.abs(angDiff(anchor,a))+.093*(y-u.y);
    if(value<=score)continue;
    score=value;
    ai.flank={x,z,until:now+Math.min(2.57,.43+Math.hypot(x-u.x,z-u.z)/4.6),target:e};
  }
  if(ai.flank){ai.checkAt=ai.flank.until+2.15;ai.route=null;}
}

// A player lining up a shot needs a clear corridor, even when a rally
// assigned a squad member the exact centre of the doorway.
function inSights(P,x,y,z,margin=0){
  x-=P.x;z-=P.z;
  const s=Math.sin(P.yaw),c=Math.cos(P.yaw),d=-x*s-z*c;
  if(d<.08||d>10.28)return false;
  const height=P.y+P.eye+d*Math.tan(P.pitch)-y;
  return height>-.16&&height<2.08&&Math.abs(x*c-z*s)<.568+d*.046+margin;
}
// A step can start and end safely yet run across the middle of the optic.
function crosses(P,u,x,y,z,pad){
  const c=Math.cos(P.yaw),s=Math.sin(P.yaw);
  const from=(u.x-P.x)*c-(u.z-P.z)*s,to=(x-P.x)*c-(z-P.z)*s;
  if(from*to>=0)return false;
  const k=from/(from-to);
  return inSights(P,u.x+k*(x-u.x),u.y+k*(y-u.y),u.z+k*(z-u.z),pad);
}

// When following orders, keep the route and dip before passing in front.
// The player can also walk the sight towards a moving squad member.
function passLow(u,P){
  if(G.t-P.lastShot>.45&&P.ads<.28)return;
  const dt=.207;
  const x=u.x+(u.vx-P.vx)*dt,z=u.z+(u.vz-P.vz)*dt;
  if(!inSights(P,u.x,u.y,u.z,-.075)&&!inSights(P,x,u.y,z,.032)&&!crosses(P,u,x,u.y,z,0))return;
  if(!lineOfSight(P.x,P.y+P.eye,P.z,u.x,u.y+1.3,u.z))return;
  u.ai.crouchT=Math.max(.244,u.ai.crouchT);
}
// A regroup can follow the same arc as a panning sight. Let the
// returning wing open its approach, if the ground on that flank is clear.
function fanOut(u,P,speed,dx,dz){
  const c=Math.cos(P.yaw),s=Math.sin(P.yaw);
  const x=u.x-P.x,z=u.z-P.z,across=x*c-z*s,d=-s*x-c*z;
  const pan=u.ai.pan*d,go=dx*c-dz*s;
  if(d<1.4||d>8||Math.abs(across)>1.24||dx*s+dz*c<.19*speed)return;
  // If the sight is already centred on the runner, leave on the
  // assigned side in one diagonal step before closing the distance.
  const blocked=Math.abs(across)<.452&&Math.abs(go)>.37&&Math.abs(go)<speed*.781&&
    go*across>-.113&&inSights(P,u.x,u.y,u.z);
  if(!blocked&&(Math.abs(across)<.179||pan*across>=0||Math.abs(pan)<1.18||go*across<0))return;
  if(!lineOfSight(P.x,P.y+P.eye,P.z,u.x,u.y+1.29,u.z))return;
  const lateral=blocked?speed*(.893-.326*Math.abs(across)):Math.min(speed*.939,Math.abs(pan)+2.38*(1.25-Math.abs(across)));
  if(lateral<Math.abs(go)+.16)return;
  const l=Math.sign(blocked?go:across)*lateral,f=Math.sqrt(speed*speed-l*l);
  const vx=c*l+s*f,vz=c*f-s*l,X=u.x+.178*vx,Z=u.z+.178*vz;
  if(!lane(u.x,u.z,X,Z,.425,u.y)||Math.abs(floorAt(X,Z,u.y,.18)-u.y)>.274||
     G.my.some(b=>b!==u&&b.alive&&Math.hypot(b.x-X,b.z-Z)<1.24))return;
  return {vx,vz};
}
// Cross a short rally line behind the leader if there is a safe
// passage. Keep a world-space heading while the leader aims.
function shoulderPass(u,P,a,goal){
  const mark=G.ping;
  if(!a.hold||!mark||mark.kind!==0||mark.until<G.t||P.ads<.27||!P.alive||P.air||P.down||
     Math.abs(u.y-P.y)>.54||!u.ground||G.t-u.lastHit<1.4||a.reviving||a.throwing||a.pursue){
    a.detour=null;return;
  }
  let q=a.detour;
  if(q&&(q.mark!==mark||G.t>q.end||Math.hypot(q.px-P.x,q.pz-P.z)>4.83))q=a.detour=null;
  if(!q){
    if(a.checked===mark)return;
    const x=u.x-P.x,z=u.z-P.z,s=Math.sin(P.yaw),c=Math.cos(P.yaw);
    const side=c*x-s*z,d=-s*x-c*z;
    if(d<.1||d>3.62||Math.abs(side)<.94||Math.abs(side)>4.93||
       !crosses(P,u,goal.x,goal.y??u.y,goal.z,.19))return;
    a.checked=mark;
    const dir=Math.sign(side),r=1.44*dir;
    const p={x:P.x+c*r+1.07*s,z:P.z-s*r+1.07*c};
    const b={x:P.x-c*r+1.07*s,z:P.z+s*r+1.07*c};
    const len=(v,w)=>Math.hypot(v.x-w.x,v.z-w.z);
    const clear=(v,w)=>lane(v.x,v.z,w.x,w.z,.452,u.y)&&
      Math.abs(floorAt(w.x,w.z,u.y,.174)-u.y)<.353&&
      Math.abs(floorAt((v.x+w.x)/2,(v.z+w.z)/2,u.y,.161)-u.y)<.311;
    const cost=len(u,p)+len(p,b)+len(b,goal)-len(u,goal);
    if(cost>4.91||!inRing(p.x,p.z,.68)||!inRing(b.x,b.z,.68)||
       !clear(u,p)||!clear(p,b)||!clear(b,goal))return;
    q=a.detour={p,b,c,s,dir,px:P.x,pz:P.z,mark,end:G.t+1.54};
  }
  // Reach around a moving shoulder instead of abandoning the pass as
  // the player strafes into it. Keep the exit beyond the far shoulder.
  const dx=P.x-q.px,dz=P.z-q.pz;
  const lateral=(dx*q.c-dz*q.s)*q.dir,back=clamp(dx*q.s+dz*q.c,-.38,1.3);
  const closing=(P.vx*q.c-P.vz*q.s)*q.dir;
  const fast=closing>5.34;
  for(const point of [q.p,q.b]){
    if(!point)continue;
    // Lead by the time to draw level. A faster standing strafe
    // otherwise runs into the inside of the turn before we round it.
    const depth=(P.x-u.x)*q.s+(P.z-u.z)*q.c;
    const horizon=point===q.p?clamp(.087+depth/7.7,.081,.338)+(fast?.073:0):.108;
    const estimate=lateral+horizon*closing;
    // With a player sliding towards this wing, open out first,
    // then take the full turn once the runner draws level.
    const sweep=point===q.p&&fast?clamp((closing-5.41)*.61,0,1)*clamp((depth-.13)*1.05,0,1):0;
    const bend=q.turn?clamp(1-(G.t-q.turn)/.19,0,1):0;
    const retreat=back-.926*sweep+.41*bend;
    const lead=(point===q.p?clamp(estimate,0,fast?3.91:2.92):clamp(estimate,-3.46,0))*q.dir;
    let arrived=false;
    // When a moving exit reaches a wall, walk the open part of the
    // passage before turning out. Don't cut back across the leader.
    for(let i=0;i<=(lead&&(point===q.b||fast)?5:0);i++){
      const step=lead*(1-i*.2);
      const x=point.x+step*q.c+retreat*q.s,z=point.z-step*q.s+retreat*q.c;
      if(Math.hypot(x-u.x,z-u.z)<(point===q.p&&fast?.378:.47)){arrived=true;break}
      if(lane(u.x,u.z,x,z,.421,u.y)&&Math.abs(floorAt(x,z,u.y,.165)-u.y)<.295&&
         Math.abs(floorAt((x+u.x)/2,(z+u.z)/2,u.y,.143)-u.y)<.32&&inRing(x,z,.43))return {x,z,fast:fast&&point===q.p,bend};
    }
    if(arrived){if(fast&&q.p)q.turn=G.t;q.p=null;continue}
    break;
  }
  a.detour=a.route=null;
}

// A distant order can still require crossing the player's aim. Keep
// momentum through a short knee slide, only on clear, level ground.
function slidePast(u,P,a,dx,dz,len){
  if(P.ads<.33||!a.hold||G.ping?.kind!==0||G.ping.until<G.t||!P.alive||P.air||P.down||
     len<4.52||u.speed<6.18||!u.ground||u.vy>0||a.slideCd>0||a.reviving||a.throwing||a.pursue||
     a.transmit||a.reload||u.cut||G.t-u.lastHit<1.47||Math.abs(u.y-P.y)>.57)return;
  const c=Math.cos(P.yaw),s=Math.sin(P.yaw);
  const vx=dx/len,vz=dz/len,pace=Math.min(11.42,u.speed+3.47);
  if(u.vx*vx+u.vz*vz<.94*u.speed)return;
  const x=u.x-P.x,z=u.z-P.z,lateral=(vx*c-vz*s)*pace-(P.vx*c-P.vz*s);
  if(Math.abs(lateral)<4.76)return;
  const eta=-(x*c-z*s)/lateral;
  if(eta<.079||eta>.273)return;
  const d=-(x+(vx*pace-P.vx)*eta)*s-(z+(vz*pace-P.vz)*eta)*c;
  const height=P.y+(P.height<1.3?.97:P.eye)+d*Math.tan(P.pitch)-u.y;
  if(d<2.22||d>10.61||height<.491||height>1.36||
     !lineOfSight(P.x,P.y+P.eye,P.z,u.x,u.y+1.18,u.z))return;
  const duration=eta+.197,run=pace*duration;
  const X=u.x+vx*run,Z=u.z+vz*run;
  if(run>len-.63||!inRing(X,Z,1.2)||!lane(u.x,u.z,X,Z,.461,u.y)||
     G.my.some(b=>b!==u&&b.alive&&Math.hypot(b.x-X,b.z-Z)<1.37))return;
  for(let i=1;i<=5;i++)
    if(Math.abs(floorAt(u.x+vx*run*i/5,u.z+vz*run*i/5,u.y,.19)-u.y)>.145)return;
  a.slideT=duration;a.slideCd=3.22;a.dipUntil=G.t+duration-.042;
  a.fold=clamp((1.186-height)*2.91,0,1);
  u.vx=vx*pace;u.vz=vz*pace;
}

function clearLane(u,P,goal,dx,dz){
  const a=u.ai,t=G.t;
  // Finish a single sidestep. A panning player must not tow the squad.
  const q=a.yieldTo;
  if(q&&q.end>t&&Math.hypot(q.x-u.x,q.z-u.z)>.077)return q;
  a.yieldTo=null;
  const hot=P.ads>.27||t-P.lastShot<.47;
  // Let a crossing finish. When running along the optic, cut past the
  // shoulder without coming to a stop in the middle of the sight.
  const s=Math.sin(P.yaw),c=Math.cos(P.yaw);
  const step=Math.hypot(dx,dz),run=step>.22;
  if((run?Math.abs(c*dx-s*dz)>.486*step||Math.abs(c*u.vx-s*u.vz)>2.09:u.speed>.56)||
     !inSights(P,u.x,u.y,u.z,hot?.091:run?-.148:0)){
    a.waitAim=0;
    return;
  }
  if(!a.waitAim)a.waitAim=t+(hot?.054:.236);
  if(a.waitAim>t||a.trySide>t)return;
  a.trySide=t+.56;
  if(!lineOfSight(P.x,P.y+P.eye,P.z,u.x,u.y+1.36,u.z))return;
  const x=u.x-P.x,z=u.z-P.z,across=x*c-z*s;
  const forward=run?Math.sign(dx*s+dz*c)*Math.min(1.26,step):0;
  const reachGoal=run?Math.hypot(goal.x-u.x,goal.z-u.z)+.32:a.hold?1.24:2.14;
  const sign=Math.abs(across)>.111?Math.sign(across):u===G.my[1]?1:-1;
  const gap=1.07-.042*(x*s+z*c);
  for(const reach of [gap,.842,.726])for(const side of [sign,-sign])for(const f of run?[forward,.54*forward,0]:[0,.62,-.51]){
    const k=reach*side-across;
    const X=u.x+c*k+s*f,Z=u.z-s*k+c*f;
    if(X*X+Z*Z>175.8**2||Math.hypot(X-goal.x,Z-goal.z)>reachGoal||
      !lane(u.x,u.z,X,Z,.393,u.y)||Math.abs(floorAt(X,Z,u.y,.16)-u.y)>.573||
      Math.abs(floorAt((X+u.x)/2,(Z+u.z)/2,u.y,.14)-u.y)>.303||
      G.my.some(m=>m!==u&&m.alive&&Math.hypot(m.x-X,m.z-Z)<1.29))continue;
    return a.yieldTo={x:X,z:Z,run,end:t+(run?.539:.748)};
  }
  // A narrow doorway leaves no room. Get the helmet below the optic.
  if(hot)a.crouchT=.69;
}

// Judge a sidestep before committing the hips. Test the whole corridor
// and the landing foot so a dodge can't send a rifleman off a roof.
function footwork(u,tgt,goal,leash){
  const a=u.ai,now=G.t;
  const p=a.stepPlan??={x:0,z:0};
  const same=p.enemy===tgt,pause=now-p.last;
  p.last=now;
  if(same&&pause>.071&&pause<.62&&u.ground&&now-u.lastHit>.51){
    // A re-peek is a chance to fire, not an instruction to backpedal
    // behind the very same corner. Only use a fresh visual contact.
    p.until=now+.323;
    p.x=p.z=0;
  }
  if(same&&p.until>now&&a.stuckT<.056)return p;
  const dx=tgt.x-u.x,dz=tgt.z-u.z,d=Math.hypot(dx,dz)||1;
  const fx=dx/d,fz=dz/d;
  const player=G.player;
  const watchLine=!u.team&&player.alive&&!player.down&&!player.air&&
    (player.ads>.29||now-player.lastShot<.43)&&Math.hypot(u.x-player.x,u.z-player.z)<9;
  const radial=d>19?.846:d<6?-.898:.077,side=a.strafe;
  // Curve the chosen step BEFORE checking the landing. Retargeting a
  // safe step afterwards used to put the outer foot over a sill.
  const gx=goal.x-u.x,gz=goal.z-u.z,h=Math.hypot(gx,gz);
  let band=leash&&h>leash*.655?
    clamp((h/leash-.839-.064*Math.sin(now*1.19+u.id*3.137))*4.93,-1,.61):-1;
  function test(walk,across,reach=1.32){
    const n=1/Math.hypot(walk,across);
    let vx=(walk*fx+across*fz)*n,vz=(walk*fz-across*fx)*n;
    if(band>-1&&vx*gx+vz*gz<band*h){
      const turn=vx*gz-vz*gx;
      const k=Math.sqrt(1-band*band)*(Math.abs(turn)>h*.137?Math.sign(turn):Math.sign(across)||side);
      vx=(gx*band+gz*k)/h;vz=(gz*band-gx*k)/h;
    }
    const reverse=same&&vx*p.dx+vz*p.dz<-.396;
    if(reverse&&p.plant>now)return false;
    const x=u.x+vx*reach+u.vx*.067,z=u.z+vz*reach+u.vz*.067;
    if(!lane(u.x,u.z,x,z,.388,u.y))return false;
    const y=floorAt(x,z,u.y,.142);
    if(y<u.y-.634){
      // Follow a continuous slope. Never treat a roof edge as a slope.
      if(y<u.y-1.17||Math.abs(floorAt((x+u.x)*.5,(z+u.z)*.5,u.y,.18)-(y+u.y)*.5)>.205)return false;
    }
    if(watchLine&&(inSights(player,x,y,z,.158)||crosses(player,u,x,y,z,0)))return false;
    if(d<20&&!lineOfSight(x,y+1.394,z,tgt.x,tgt.y+(tgt.down?.47:1.13),tgt.z))return false;
    if(reverse||!p.plant)p.plant=now+.473;
    p.post=0;p.dx=vx;p.dz=vz;p.x=vx*4;p.z=vz*4;
    return true;
  }
  const recent=p.enemy===tgt&&now<p.reverseAt;
  p.enemy=tgt;p.until=now+(band>-.987?.18:.123);
  if(test(radial,side)||d<6&&test(.019,side))return p;
  // In a corridor, choose its long axis over a string of short reversals.
  // Commit to the exit long enough to clear the last corner with both feet.
  if(!recent&&(test(radial,-side,1.79)||d<6&&test(.067,-side,1.75))){
    p.reverseAt=now+.534;
    a.strafe=-side;a.strafeT=Math.max(.54,a.strafeT);
    p.until=now+.213;
  }else if(d>1.73&&test(1,0,1.64)){
    p.until=now+Math.min(.293,(d-1.56)*.209);
    p.reverseAt=now+.314;
  }else if(test(.23,side,1)||test(.287,-side,1)){
    p.until=now+.152;
  }else if(d>2.7&&test(-1,0,1.72)){
    p.until=now+.285;
  }else if(test(.87,side)||test(-.87,side)||test(.87,-side)||test(-.87,-side)){
    p.until=now+.183;
  }else{
    // A boulder can block the whole arc toward a rally. Take a moment
    // to fire from cover, then allow one step away to clear the corner.
    if(!same||pause>.62||!p.post)p.post=now;
    if(band>-.99&&h<leash-.836&&now-p.post>(now-u.lastHit<.4?.192:.57)){
      band=-1;
      if(test(.37,side)||test(.37,-side)||d>2.7&&test(1,0)||test(-.61,side)||test(-.61,-side)){
        p.until=now+.237;
        p.post=0;
        return p;
      }
    }
    p.x=p.z=0;p.until=now+.233;
    if(u.ground&&lineOfSight(u.x,u.y+1.23,u.z,tgt.x,tgt.y+1.06,tgt.z))a.crouchT=Math.max(.324,a.crouchT);
  }
  return p;
}

function brain(u) {
  const ai = u.ai, P = G.player;
  ai.goal = pickGoal(u);
  // A heard movement turns the head, but acquisition requires a target
  // inside the current view. Retain a wider cone during a close strafe.
  const facing=u.yaw+(u.char?.s.glance||0)*.787;
  const fx=-Math.sin(facing),fz=-Math.cos(facing);
  let best = null, bs = u.team === 0 ? 62 : 51;
  const ping = G.ping && G.ping.until > G.t ? G.ping : null;
  for (const e of G.units) {
    if (!e.alive || e.air || !enemies(e, u)||e.down&&e.action) continue;
    if(e.noise)listen(u,e);
    const dx = e.x - u.x, dz = e.z - u.z, d2 = dx * dx + dz * dz;
    if (d2 > 4356) continue;
    let s = Math.sqrt(d2);
    const cone=e===ai.target?-.51:Math.min(.206,-.371+.04*s);
    if(s>1.55&&fx*dx+fz*dz<s*cone)continue;
    if (e.down) s = s * 1.8 + 12; // finish knocked enemies only when nothing better
    if(e.action?.finish&&e.action.b.team===u.team)s*=.079;
    if (e === ai.target) s *= 0.81;
    if(!u.team&&G.focus?.enemy===e&&G.t-G.focus.seen<.67&&(!ping||ping.kind!==1)&&!e.down)s*=.235;
    if (u.team === 0 && ping && ping.kind === 1 && (ping.target === e || Math.hypot(e.x - ping.x, e.z - ping.z) < 12)) s *= 0.15;
    if (u.team === 0 && (e.ai?.target === P || e === P.hitBy || (G.t - e.lastHit < 3 && e.hitBy === P))) s *= 0.52;
    if (ai.guarding && (ai.guarding.hitBy===e||ai.guarding.knockedBy===e||e.ai?.target===ai.guarding.reviver)) s*=.29;
    // Assess a visible squad by the immediate threat, not its controller.
    if(u.team){
      if(!e.team)s*=.92;
      if(e===u.hitBy&&G.t-u.lastHit<1.47)s*=.73;
    }
    if (s >= bs) continue;
    if (!visible(u,e)) continue;
    bs = s; best = e;
  }
  observe(u,best);
  if(!u.team&&!best&&ai.sound?.t===G.t)heard(u);
  if(!best&&u.team&&(ai.goal===ai.patrol||ai.goal.kind==='search')&&
     (ai.sound?.t===G.t||ai.target))ai.goal=search(u,G.ring);
  ai.pursue=null;
  if(ai.prefersFinish&&!ai.reviving&&!ai.throwing&&!ai.guarding&&!ai.transmit&&
    G.t-u.lastHit>.89&&u.hp>36&&inRing(u.x,u.z,.6)&&
    (!best||best.down||Math.hypot(best.x-u.x,best.z-u.z)>14.5)){
    const victim=finishTarget(u,10.8);
    if(victim&&victim.downUntil-G.t>6.14){
      ai.pursue=victim;best=null;ai.cover=null;ai.flank=null;ai.hold=true;
      ai.goal={x:victim.x,y:victim.y,z:victim.z,kind:'finish'};
    }
  }
  if (best && best !== ai.target) { if(u.team===0)contact(u,best); u.fireTimer = Math.max(u.fireTimer, (.24+Math.random()*.37)/opponentRate(G,u,best)); ai.lastSeen = G.t; }
  if (best) ai.lastSeen = G.t;
  ai.target = best;
  if(!best&&Math.random()<.22)ai.strafe*=-1;
  // tactical cover for BOTH teammates & enemies when cracked or low HP
  const tempo=opponentRate(G,u,best);
  const lowArmor=u.shield<Math.min(u.shieldMax*.89,35*tempo)||u.hp<Math.min(84,60*tempo);
  crossfire(u,best,tempo);
  if (best && !ai.reviving && (!ai.guarding || u.hp<34) && lowArmor && (u.team !== 0 || !ping || ping.kind === 3) && G.t > ai.coverUntil) {
    let cbest = null, cd = 18*tempo;
    for (const b of boxes) {
      if (b.broken||b.ghost || b.y1 - b.y0 < 1.35 || b.kind === 'floor') continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      if (Math.hypot(cx - u.x, cz - u.z) > 14*tempo) continue;
      const ex = cx - best.x, ez = cz - best.z, el = Math.hypot(ex, ez) || 1;
      const hw = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 0.95;
      const px = cx + (ex / el) * hw, pz = cz + (ez / el) * hw;
      if (!freeAt(px,pz,.5)||!inRing(px,pz,.6))continue;
      const d = Math.hypot(px - u.x, pz - u.z);
      if(d>=cd)continue;
      const floor=ground(px,pz);
      if(!lineOfSight(best.x,best.y+1.5,best.z,px,floor+1.2,pz)){
        let score=d;
        if(tempo>1){
          // Prefer a covered approach, avoid stacking behind one corner.
          if(!lineOfSight(u.x,u.y+.85,u.z,px,floor+.81,pz))score+=17*(tempo-1);
          for(const mate of G.squads[u.team])if(mate!==u&&alive(mate)&&Math.hypot(mate.x-px,mate.z-pz)<2.6)score+=15*(tempo-1);
        }
        if(score<cd){cd=score;cbest={x:px,z:pz,source:b};}
      }
    }
    if (cbest) { ai.cover = cbest; ai.coverUntil = G.t + 3.4; }
  }
  // teammates proactively use their legend tacticals!
  if (u.team === 0 && G.t > ai.abilCd && !u.down) {
    if (u.legend === 2 && G.my.some((m) => m.alive && !m.down && m.shield < m.shieldMax - 25 && Math.hypot(m.x - u.x, m.z - u.z) < 20)) {
      let total=0,local=0;
      for(const m of G.my){
        if(!m.alive||m.down||Math.hypot(m.x-u.x,m.z-u.z)>=22)continue;
        const gain=Math.min(35,m.shieldMax-m.shield);
        if(gain<=0)continue;
        m.shield+=gain;if(m.shield===m.shieldMax)m.armorCarry=0;total+=gain;
        if(m===P)local=gain;
      }
      ai.abilCd=G.t+20;
      ai.assist={at:G.t,life:2.41,repair:local||total,personal:!!local};
      G.A?.assist(false,local);
    } else if (u.legend === 1 && best && Math.hypot(best.x - u.x, best.z - u.z) < 48 && G.reveal.scanUntil < G.t) {
      G.reveal.scanUntil = G.t + 4;
      G.reveal.scanned = new Set(G.units.filter((e) => e.alive && !e.air && e.team !== 0 && Math.hypot(e.x - u.x, e.z - u.z) < 50));
      ai.abilCd = G.t + 22;
      ai.assist={at:G.t,life:4,contacts:G.reveal.scanned.size};
      G.A?.assist(true);
    }
  }
}

export function updateBot(u, dt) {
  const ai = u.ai, P = G.player;
  // updateLoot owns the short fall and handoff to a recovery case.
  if(u.cut&&(!u.alive||u.air||u.action||u.down||u.ride))u.cut=null;
  if(!u.alive)return;
  if (u.air||u.action) return; // drop or paired interaction positions these units
  const eye=G.watch?.unit||P,distP=Math.hypot(u.x-eye.x,u.z-eye.z);
  const far = distP > 80;
  if(!u.team){
    ai.pan=clamp(angDiff(ai.look??P.yaw,P.yaw)/Math.max(dt,.004),-4,4);ai.look=P.yaw;
  }
  if(u.ride&&rideLift(u,dt)){animate(u,dt,distP,false);return}
  if(u.shove){
    airborne(u,dt);animate(u,dt,distP,false);return;
  }
  if(u.brawl){
    swing(u,dt,punchHit);animate(u,dt,distP,false);return;
  }
  if(!u.ground&&G.t-u.blastAt<.81){
    u.vy-=23*dt;
    u.vx*=Math.exp(-dt*.68);u.vz*=Math.exp(-dt*.68);
    moveUnit(u,dt,.4,176);u.speed=Math.hypot(u.vx,u.vz);
    if(u.ground)G.A?.contact(u,footSurface(u,true),'fall');
    animate(u,dt,distP,false);
    return;
  }
  // A real hit tears a finisher out of the grip. Catch the weight on
  // the far boot before resuming the next aim. Blast flight wins above.
  if(ai.reel){
    const q=ai.reel,t=(G.t-q.at)/.293;
    if(t<1&&u.ground&&!u.down){
      const step=2.595*Math.sin(Math.PI*t),x=u.x,z=u.z;
      const clear=Math.abs(floorAt(x+q.x*step*dt,z+q.z*step*dt,u.y,.145)-u.y)<.28;
      u.vx=clear?q.x*step:0;u.vz=clear?q.z*step:0;u.vy-=23*dt;
      moveUnit(u,dt,.4,176);
      u.speed=Math.hypot(u.x-x,u.z-z)/Math.max(dt,.001);
      u.travelYaw=Math.atan2(-q.x,-q.z);
      ai.crouchT=.093;u.fireTimer-=dt;
      animate(u,dt,distP,false);return;
    }
    ai.reel=null;
  }
  if (u.down) {
    // Preserve momentum through the first knee strike, then pull with the
    // leading hand. Stop when help arrives and avoid snapping to a new yaw.
    const elapsed=G.t-(u.downAt??G.t);
    let mate=null,near=Infinity;
    for(const m of G.squads[u.team])if(alive(m)&&!m.air){
      const d=Math.hypot(m.x-u.x,m.z-u.z);
      if(d<near){near=d;mate=m;}
    }
    let pace=0;
    if(mate&&!u.reviver&&elapsed>.64&&near>1.55){
      const angle=angDiff(u.yaw,Math.atan2(u.x-mate.x,u.z-mate.z));
      u.yaw+=clamp(angle*5.4,-2.62,2.62)*dt;
      pace=(1.064-.218*Math.cos((u.char?.phase||0)*Math.PI*4))*
        clamp((near-1.55)*1.5,0,1)*clamp(Math.cos(angle),.08,1);
    }
    const k=1-Math.exp(-(u.reviver?26:elapsed<.52?9:6.3)*dt);
    u.vx+=(-pace*Math.sin(u.yaw)-u.vx)*k;
    u.vz+=(-pace*Math.cos(u.yaw)-u.vz)*k;
    const px=u.x,pz=u.z;
    u.vy-=23*dt;moveUnit(u,dt,.4,176);
    u.speed=Math.min(13,Math.hypot(u.x-px,u.z-pz)/Math.max(dt,.001));
    animate(u,dt,distP,false);
    return;
  }
  ai.brain -= dt;
  if (ai.brain <= 0) { ai.brain = far ? 0.51 + Math.random() * 0.3 : 0.16 + Math.random() * 0.13; brain(u); }
  else track(u);
  if(ai.pursue){
    const e=ai.pursue;
    if(!e.alive||!e.down||e.action||G.t-u.lastHit<.89){ai.pursue=null;ai.brain=0}
    else if(Math.hypot(e.x-u.x,e.z-u.z)<1.59&&beginPair(u,e,true))return;
  }
  const tgt = ai.target && !(ai.target.down&&ai.target.action) && ai.target.alive && !ai.target.air ? ai.target : null;
  selectArm(u,tgt);
  if(ai.charge&&(ai.charge!==tgt||u.kit!==1||u.gun!==1||ai.reviving||G.t>ai.untilCharge))ai.charge=null;
  if(!u.ordnance&&startPunch(u,tgt)){
    swing(u,dt,punchHit);animate(u,dt,distP,false);return;
  }
  let goal = ai.goal || { x: u.x, z: u.z };
  const takingCover = !ai.reviving && ai.cover && G.t < ai.coverUntil && inRing(ai.cover.x,ai.cover.z);
  const angling=!ai.reviving&&!ai.dropGoal&&!takingCover&&ai.flank&&ai.flank.until>G.t&&ai.flank.target===tgt&&alive(tgt);
  if(takingCover)goal=ai.cover;
  else if(angling)goal=ai.flank;
  const gd=Math.hypot(goal.x-u.x,goal.z-u.z,(goal.y??u.y)-u.y);
  const outside = !inRing(u.x, u.z);
  // An opponent at the edge of a rally can step across it on each strafe.
  // Commit to several metres of travel before handing back to footwork.
  // A fresh attack mark takes priority over circling at the boundary.
  // Establish a firing position first. Keep watching the live opponent
  // during the approach, even if they are not the marked target.
  const order=!u.team&&G.ping?.kind===1&&G.ping.until>G.t&&
    G.t-P.lastHit>2.4&&!takingCover&&!angling&&!ai.pursue&&!ai.reviving&&
    !ai.guarding&&!outside&&P.alive&&!P.down&&G.ping;
  if(order){
    if(ai.mark!==order||gd>4.3){
      ai.mark=order;ai.advance=true;ai.established=0;
    }
    if(ai.advance&&gd<1.7){
      ai.advance=false;ai.established=G.t;
    }
  }else ai.mark=null;
  const leash=goal.kind==='supply'?18:!u.team?G.ping?.until>G.t?4:9:G.squads[u.team][0]!==u?20:0;
  ai.closing=leash&&gd>(ai.closing===leash ? .744*leash : leash)?leash:0;
  const mustMove=ai.pursue||outside||angling||goal.kind==='relay'||goal.kind==='ring'||
    takingCover&&gd>1.5||ai.reviving||ai.closing||order&&ai.advance;
  let dx = 0, dz = 0, turning=false;
  const helping=ai.reviving?.alive&&!ai.reviving.action&&ai.reviving.down&&Math.hypot(u.x-ai.reviving.x,u.z-ai.reviving.z)<(ai.reviving.reviver===u?1.9:1.32)&&Math.abs(u.y-ai.reviving.y)<.86&&canHelp(u,ai.reviving);
  const stopDist=ai.pursue?.8:goal.kind==='relay'?.42:angling ? .92 : takingCover ? 1.25 : ai.reviving ? .14 : ai.hold ? 1.25 : order&&ai.advance?1.56:2.15;
  let precise=false;
  if ((!tgt || mustMove || ai.hold) && (gd>stopDist||ai.route?.at(-1)?.stair)) {
    // follow route
    const old=ai.routeGoal;
    // A casualty can crawl off the perch, or lose the floor to a blast.
    if(old?.mount&&(goal.kind!==old.kind||Math.abs(goal.y-old.y)>.42||
       Math.hypot(old.x-goal.x,old.z-goal.z)>1.31||G.t>old.expires&&u.ground))ai.route=null;
    if(!ai.route||!old||!ai.route.at(-1)?.stair&&(G.t>ai.routeT||Math.hypot(old.x-goal.x,old.z-goal.z)>4||Math.abs((old.y??0)-(goal.y??0))>1.7)){
      ai.route=itinerary(u,goal,far?2500:6000);
      ai.routeGoal={x:goal.x,z:goal.z,y:goal.y,kind:goal.kind,mount:ai.route?.[0]?.mount,
        expires:G.t+2.47+gd/4};
      ai.routeT = G.t + (u.team === 0 ? 0.69 : 1.6 + Math.random() * 1.6);
    }
    let wp = ai.route?.at(-1);
    while(wp){
      const gap=Math.hypot(wp.x-u.x,wp.z-u.z);
      const next=ai.route.at(-2)||goal;
      if(wp.rail&&gap<.39&&Math.abs(u.y-wp.y)<.59&&hook(u,wp.rail))return;
      if(wp.stair){
        if(wp.vault&&u.ground&&gap<(wp.mount?3.58:1.73)&&wp.y>u.y+.45){
          u.vy=Math.sqrt(46*(wp.y-u.y+.34));u.ground=false;
        }
        if(wp.rail||gap>.137||Math.abs(u.y-wp.y)>.54){turning=precise=true;break}
      }else if(gap>1.26||gap>.071&&!lane(u.x,u.z,next.x,next.z,.422)){
        // Ease around tight corners until the whole body clears the exit.
        turning=gap<2.34;precise=gap<.49;break;
      }
      ai.route.pop();wp=ai.route.at(-1);
    }
    if(turning)ai.slideT=0;
    wp = wp || goal;
    dx = wp.x - u.x; dz = wp.z - u.z;
  } else if (tgt && !ai.reviving && !ai.hold && !takingCover) {
    if(order&&G.t-ai.established<.473&&G.t-u.lastHit>.32&&gd<2.53){
      ai.slideT=0;
      if(lineOfSight(u.x,u.y+1.19,u.z,tgt.x,tgt.y+1.12,tgt.z))ai.crouchT=.228;
    }else{
      const step=footwork(u,tgt,goal,leash);
      dx=step.x;dz=step.z;
    }
  }
  // A heavy blade has to remain in the pocket through its wind-up.
  // Once the downswing starts, keep the committed line; a dodge can beat it.
  const fence=tgt&&u.ordnance&&u.gun&&u.kit===3&&!ai.reviving&&!ai.throwing&&!ai.transmit&&
    !ai.reload&&!u.ride&&!outside&&Math.abs(u.y-tgt.y)<1.2&&
    (u.cut||Math.hypot(u.x-tgt.x,u.z-tgt.z)<16.74)&&
    lineOfSight(u.x,u.y+1.18,u.z,tgt.x,tgt.y+(tgt.down?.6:1.11),tgt.z);
  if(fence){
    const a=tgt.x-u.x,b=tgt.z-u.z,h=Math.hypot(a,b);
    const reach=Math.max(0,h-1.49)/Math.max(.001,h);
    dx=a*reach;dz=b*reach;ai.slideT=0;
    if(u.cut&&G.t-u.cut.at>.096)dx=dz=0;
  }
  // A route to the far shoulder can run through the opponent. Bend
  // around them before the stock catches, then keep the chosen side.
  if(tgt&&u.ground&&!tgt.down&&!fence&&!precise&&!ai.pursue&&!ai.reviving&&
     !ai.throwing&&!ai.transmit&&Math.abs(tgt.y-u.y)<2.3){
    const x=u.x-tgt.x,z=u.z-tgt.z,d=Math.hypot(x,z)||.001;
    const l=Math.hypot(dx,dz)||.01,nx=x/d,nz=z/d;
    const inward=-(dx*nx+dz*nz)/l,cross=(dx*nz-dz*nx)/l;
    const along=ai.pass===tgt&&ai.roundUntil>G.t;
    if(d<1.734||d<3.48&&inward>.014&&Math.abs(cross)*d<2.06||along&&d<2.47&&inward>-.41){
      const sign=along?ai.hand:Math.abs(cross)>.15?Math.sign(cross):ai.strafe;
      const k=clamp((2.316-d)*.72,-.65,.926);
      let ok=false;
      ai.slideT=0;
      arc:for(const side of [sign,-sign])for(const push of [k,.543,.969,-.17]){
        if(d<1.68&&push<.36)continue;
        const angle=side*Math.sqrt(1-push*push);
        const vx=nx*push+nz*angle,vz=nz*push-nx*angle;
        const X=u.x+vx*1.28+u.vx*.06,Z=u.z+vz*1.28+u.vz*.06;
        if(!lane(u.x,u.z,X,Z,.39,u.y)||Math.abs(floorAt(X,Z,u.y,.15)-u.y)>.59)continue;
        if(!along||side!==ai.hand)ai.roundUntil=G.t+.574;
        ai.pass=tgt;ai.hand=side;
        dx=vx*3.4;dz=vz*3.4;turning=true;
        if(ai.stepPlan){ai.stepPlan.until=0;ai.stepPlan.reverseAt=G.t+.32}
        ok=true;break arc;
      }
      if(!ok){dx=dz=0;ai.crouchT=.22}
    }
  }
  if(helping){
    dx=dz=0;ai.crouchT=.3;ai.slideT=0;
  }
  if(ai.throwing||!fence&&!(u.ordnance&&u.gun))botGrenade(u,tgt);
  if(ai.throwing){dx=dz=0;ai.slideT=0;}
  // A squad should spread across the firing line without sprinting through
  // partners. Pass steering through moveUnit, including when dodging a grenade.
  let evading=false;
  if(!precise&&!helping&&!ai.throwing&&!ai.reviving&&u.ground){
    for(const member of G.squads[u.team]){
      if(member===u||!member.alive||Math.abs(member.y-u.y)>1.4)continue;
      const x=u.x-member.x,z=u.z-member.z,d=Math.hypot(x,z);
      const direct=Math.hypot(dx,dz),radius=member===P?1.67:1.395;
      if(d<.02||d>=radius||Math.abs(u.y-member.y)>1.15)continue;
      const nx=x/d,nz=z/d,weight=radius-d;
      if(direct<.064){
        // Ease to a stop beside a squadmate. A full-speed push in front
        // of a staircase otherwise fights the last navigation step.
        const px=u.x+nx*weight,pz=u.z+nz*weight;
        if(weight>.043&&lane(u.x,u.z,px,pz,.389,u.y)&&Math.abs(floorAt(px,pz,u.y,.16)-u.y)<.382){
          dx=nx*weight;dz=nz*weight;
        }
      }else{
        const ahead=-(dx*nx+dz*nz)/direct;
        if(ahead>.19){
          // Pass the shoulder on the side of the current heading. Avoid
          // oscillating backwards when two units meet in a narrow aisle.
          const turn=dx*nz-dz*nx;
          const side=Math.abs(turn)>.035?Math.sign(turn):u.id<member.id?1:-1;
          const shift=Math.min(.907,weight*1.56)*side;
          const away=Math.min(1.08,Math.max(0,1.39-d)*1.74)*ahead;
          dx+=direct*(shift*nz+away*nx);
          dz+=direct*(away*nz-shift*nx);
        }
      }
    }
    for(const g of G.grenades){
      if(!g.end||g.owner!==u&&g.owner.team===u.team||g.ticks>74+u.id%18)continue;
      const x=u.x-g.end.x,z=u.z-g.end.z,d=Math.hypot(x,z);
      if(d>6.42||Math.abs(g.end.y-u.y)>5)continue;
      const a=Math.atan2(x,z);
      for(const dir of [a,a+1.13*ai.strafe,a-1.13*ai.strafe]){
        const vx=Math.sin(dir),vz=Math.cos(dir);
        if(freeAt(u.x+vx*1.37,u.z+vz*1.37,.48,u.y)){
          dx=vx*3.8;dz=vz*3.8;evading=true;break;
        }
      }
    }
  }
  // Bpex movement tech: slide bursts, A/D strafe mix-ups, crouch-spam & evasive jumps
  ai.slideT = Math.max(0, ai.slideT - dt);
  ai.slideCd = Math.max(0, ai.slideCd - dt);
  ai.crouchT = Math.max(0, ai.crouchT - dt);
  ai.dodgeCd = Math.max(0, ai.dodgeCd - dt);
  ai.strafeT -= dt;
  const recentlyHit = G.t - u.lastHit < 0.65;
  if (tgt && ai.strafeT <= 0) {
    ai.strafe *= -1;
    // Long pushes punctuated by a short correction or a planted burst.
    const stride=Math.random();
    ai.strafeT=recentlyHit?.371+stride*.311:.46+.977*stride*stride;
    // crouch-strafe mixup mid-duel
    if (u.ground && Math.random() < 0.42) ai.crouchT = 0.28 + Math.random() * 0.28;
  }
  if(ai.transmit&&!ai.reviving){dx=dz=0;ai.slideT=0;ai.crouchT=.3;}
  // Give the returning player a clear lane for their first burst.
  // Respect the lip of the roof, active rescues and grenade avoidance.
  const room=ai.makeRoom>G.t&&distP<3.11&&u.ground&&!fence&&!outside&&!ai.reviving&&
    !ai.pursue&&!ai.throwing&&!evading&&P.alive&&!P.down&&!P.air;
  if(room){
    const c=Math.cos(P.yaw),s=Math.sin(P.yaw);
    const side=(u.x-P.x)*c-(u.z-P.z)*s,sign=side>0?1:-1;
    const shift=Math.min(.64,(sign>0?1.44:1.145)-Math.abs(side));
    ai.slideT=0;precise=true;dx=dz=0;
    if(shift>.07)for(const f of [0,-.38,.38]){
      const x=(c*sign+s*f)*shift,z=(c*f-s*sign)*shift;
      if(!freeAt(u.x+x,u.z+z,.43,u.y)||Math.abs(floorAt(u.x+x,u.z+z,u.y,.118)-u.y)>.256||
         Math.abs(floorAt(u.x+x*.5,u.z+z*.5,u.y,.142)-u.y)>.26)continue;
      dx=x;dz=z;break;
    }
    if(!dx&&!dz&&Math.abs(side)<.72)ai.crouchT=.28;
  }
  const skirt=!u.team&&!room&&!outside&&!ai.transmit&&!evading&&!fence&&
    !ai.slideT&&!precise&&!turning&&!takingCover&&shoulderPass(u,P,ai,goal);
  if(skirt){dx=skirt.x-u.x;dz=skirt.z-u.z;precise=true;}
  let spare;
  if(!room&&!u.team&&distP<7.74&&P.alive&&!P.air&&!P.down&&!ai.transmit&&u.ground&&
     !mustMove&&!ai.reviving&&!ai.throwing&&!ai.slideT&&!evading&&!fence&&!precise&&
     (ai.yieldTo||Math.hypot(dx,dz)<.22||distP<5.72&&!turning&&!ai.hold)){
    spare=clearLane(u,P,goal,dx,dz);
    if(spare){dx=spare.x-u.x;dz=spare.z-u.z;precise=true}
  }
  const l = Math.hypot(dx, dz);
  const boost = u.team === 0 && G.buffs.speedUntil > G.t ? 1.4 : 1;
  if(!u.team&&!turning&&!outside&&!precise&&!evading&&!takingCover&&!fence&&distP<10.8)
    slidePast(u,P,ai,dx,dz,l);
  // Trigger slide when sprinting to cover/goal or dodging fire
  if (!skirt&&!ai.reviving && u.ground && ai.slideCd <= 0 && !turning && l > 4.68 && ((mustMove && u.speed > 5.8 && Math.random() < dt * 0.9) || (recentlyHit && tgt && Math.random() < dt * 3.5))) {
    ai.slideT = 0.68; ai.slideCd = 2.8 + Math.random() * 2.4;
    u.vx = (dx / l) * 12.2; u.vz = (dz / l) * 12.2;
    if (distP < 50) G.FX?.dust(_v.set(u.x, u.y, u.z), 3, [0.66, 0.5, 0.36], 1.6);
  }
  // Evasive jump when cracked or dodging in close duel
  if (!fence&&!ai.reviving && !ai.throwing && u.ground && tgt && recentlyHit && ai.dodgeCd <= 0 && ai.slideT <= 0 && Math.random() < dt * 2.8) {
    // Jump across a distant sight. If the other player is rushing in,
    // load the outside leg and make a lower, quicker lateral bound.
    const x=u.x-tgt.x,z=u.z-tgt.z,d=Math.hypot(x,z)||.001;
    const closing=((tgt.vx-u.vx)*x+(tgt.vz-u.vz)*z)/d;
    const space=d-clamp(closing*.278,0,3.34);
    const low=1-THREE.MathUtils.smoothstep(space,1.95,7.62);
    const vy=8.4-low*(4.23+Math.sin(u.id+G.t*1.73)*.324-dt*9.6);
    if(low>.02&&!mustMove&&!evading&&!precise&&l>.08){
      const tx=dx/l,tz=dz/l;
      const push=Math.max(0,5.21-u.vx*tx-u.vz*tz)*low*.63;
      const vx=u.vx+tx*push,vz=u.vz+tz*push;
      const sx=u.x+vx*.293,sz=u.z+vz*.293;
      if(lane(u.x,u.z,sx,sz,.401,u.y)&&Math.abs(floorAt(sx,sz,u.y,.14)-u.y)<.57){
        u.vx=vx;u.vz=vz;
      }
    }
    if(distP<18)G.A?.contact(u,footSurface(u,true),'takeoff',.598-.157*low);
    u.vy=vy;u.ground=false;ai.dodgeCd=2.4+Math.random()*2;ai.strafe*=-1;
    ai.skip=low;ai.skipUntil=G.t+vy*.091+.117;
  }
  let speed = l < 0.05 || !room&&G.t-(u.revivedAt??-2)<.38 ? 0 : ai.reviving && gd<3 ? Math.max(.8,(gd-.71)*2.82) : u.team === 0 ? (mustMove ? 9.5 : 5.8) * boost : outside ? 7.8 : tgt ? 4.8 : 5.4;
  if(room){
    const start=THREE.MathUtils.smoothstep(G.t+.96-ai.makeRoom,0,.156);
    speed=Math.min(2.81*start,l*8.14);
  }
  else if(skirt)speed=Math.min((skirt.fast?9.5:8.16-2.38*skirt.bend)*boost,l*9+3.14);
  else if(spare)speed=spare.run?Math.min(5.73,l*11+2.97):Math.min(3.44,l*9);
  else if(fence)speed=Math.min(7.19,l*6.63);
  else if(precise)speed=Math.min(speed,4.57,.66+l*6.4);
  else if(turning)speed=Math.min(speed,ai.roundUntil>G.t?4.51:2.41+l*3.1);
  if(!precise&&!fence&&!room&&!ai.reviving&&!evading){
    if(!tgt&&!mustMove&&!ai.route?.length&&gd>stopDist)
      speed=Math.min(speed,.58+Math.sqrt((gd-stopDist)*21));
    if(l<1.13)speed=Math.min(speed,4.13*l);
  }
  if(order&&ai.advance&&gd<4.31&&!fence&&!evading&&!precise){
    ai.slideT=0;
    speed=Math.min(speed,1.63+Math.sqrt(Math.max(0,gd-1.67)*17));
  }
  if (ai.slideT > 0) {
    const dec = Math.exp(-0.9 * dt); u.vx *= dec; u.vz *= dec;
    if (distP < 45 && Math.random() < dt * 18) G.FX?.dust(_v.set(u.x, u.y, u.z), 1, [0.66, 0.5, 0.36], 0.9);
  } else {
    let tvx = l > 0 ? (dx / l) * speed : 0, tvz = l > 0 ? (dz / l) * speed : 0;
    const arc=ai.regroup&&P.ads>.26&&distP<8.3&&P.alive&&!P.air&&!P.down&&
      u.ground&&speed>2.76&&!outside&&!takingCover&&!precise&&!turning&&!evading&&!fence&&
      !ai.reviving&&!ai.pursue&&!ai.throwing&&fanOut(u,P,speed,tvx,tvz);
    if(arc){tvx=arc.vx;tvz=arc.vz;}
    const kk = u.ground ? arc?16:room?19:skirt?.fast?25:skirt?17-6.71*skirt.bend:precise?27:turning?17:11 : 2.6;
    u.vx += (tvx - u.vx) * (1 - Math.exp(-kk * dt)); u.vz += (tvz - u.vz) * (1 - Math.exp(-kk * dt));
  }
  if(!u.team&&distP<10.6&&P.alive&&!P.air&&!P.down&&!ai.transmit&&u.ground&&
     !ai.reviving&&!ai.throwing&&!ai.slideT&&!evading&&!fence&&Math.hypot(u.vx,u.vz)>.64)passLow(u,P);
  // Mount small free-standing props without treating a slope like a launch pad.
  if(!precise&&!ai.reviving&&!u.team&&u.ground&&ai.padT<G.t&&P.alive&&!P.air&&distP<4.14&&
     !deck(P)&&!deck(u)&&P.ground&&P.y-ground(P.x,P.z)>.85&&!(G.ping&&G.ping.until>G.t)){
    const rise=P.y-u.y;
    if(rise>.85&&rise<3.22&&lineOfSight(u.x,u.y+rise+.55,u.z,P.x,P.y+.55,P.z)){
      u.vy=Math.sqrt(46*(rise+.32));ai.padT=G.t+2;
    }
  }
  u.vy -= 23 * dt;
  const px = u.x, pz = u.z;
  const airborneStep=!u.ground;
  drive(u,dt);
  if(airborneStep&&u.ground&&u.landVy< -4&&distP<23){
    const hop=ai.ledgeUntil>G.t;
    G.A?.contact(u,footSurface(u,true),hop?'vault':'fall',Math.min(hop?.89:.736,-u.landVy*(hop?.104:.055)));
  }
  // stuck detection
  if (speed > 0 && u.ground && Math.hypot(u.x - px, u.z - pz) < speed * dt * 0.2) {
    ai.stuckT += dt;
    if (ai.stuckT > 0.6) { ai.stuckT = 0; ai.route = null; if (u.team === 0 || Math.random() < 0.5) { u.vy = 9.5; } ai.strafe *= -1; }
  } else ai.stuckT = 0;
  u.speed=Math.min(Math.hypot(u.vx,u.vz)+.06,Math.hypot(u.x-px,u.z-pz)/Math.max(.001,dt));
  u.travelYaw=u.speed>.04?Math.atan2(px-u.x,pz-u.z):u.yaw;
  // jump pads
  for (const pad of G.MAP.pads) if (u.ground && Math.hypot(u.x - pad.x, u.z - pad.z) < 1.9 && ai.padT < G.t && !precise&&Math.abs(pad.y-u.y)<1.2&&((goal.y??-Infinity)-u.y>3&&!deck(goal)||tgt&&recentlyHit&&!ai.reviving&&Math.random()<dt*1.2)) { u.vy = 19.8; ai.padT = G.t + 2; }
  // facing
  const listenTo=ai.sound?.faceUntil>G.t?ai.sound:ai.spot?.faceUntil>G.t?ai.spot:null;
  const watch=sentry(u,tgt||listenTo||room||spare||helping||distP>42||ai.transmit);
  const look=helping?ai.reviving:tgt||(!ai.reviving&&!ai.pursue&&(!precise||room)&&listenTo)||watch;
  const faceX = look ? look.x - u.x : u.vx, faceZ = look ? look.z - u.z : u.vz;
  if ((!(room||spare)||look) && Math.hypot(faceX, faceZ) > 0.05) { const want = Math.atan2(-faceX, -faceZ); const limit=u.cut&&u.cut.age>.068?1.49:tgt?8.8:watch?4.16:5.75;u.yaw+=clamp(angDiff(u.yaw,want)*(1-Math.exp(-11*dt)),-limit*dt,limit*dt); }
  // Prefer a tactical reload in cover.
  const inCover = ai.cover && G.t < ai.coverUntil && Math.hypot(u.x - ai.cover.x, u.z - ai.cover.z) < 2.4;
  const safe = (!tgt && G.t - u.lastHit > 2.8) || inCover;
  // revive
  if (ai.reviving) {
    const d = ai.reviving;
    if(helping&&!d.reviver&&(!u.team||aidWindow(u,d,G.squads[u.team],0))&&beginPair(u,d,false))return;
    if(!d.down||!d.alive||d.action)ai.reviving=null;
  }
  // shooting
  let fired = false;
  u.fireTimer -= dt;
  // An empty magazine opens a real window to advance. Align foley with the left hand.
  const weapon=equipped(u);
  if (ai.reload > 0) {
    const prev = ai.reload;
    ai.reload = Math.max(0, prev-dt);
    if (prev > .66 && ai.reload <= .66) G.A?.botReload(u,'in');
    if (prev > .25 && ai.reload <= .25) G.A?.botReload(u,'bolt');
    if (!ai.reload){
      ai.mag=weapon.cap;
      if(u.ordnance&&u.ammo)u.ammo[u.gun]=ai.mag;
    }
  } else if (!weapon.loose && !ai.reviving && (ai.mag<=0 || (safe && !tgt && ai.mag<12 && G.t-u.lastShot>1.4))) {
    ai.reload=u.ordnance?weapon.reload:1.7;
    if(u.team===0)reloading(u);
    G.A?.botReload(u,'out');
  }
  if (tgt && !ai.transmit && !ai.throwing && ai.mag>0 && !ai.reload && u.fireTimer <= 0 && G.t >= 9 && !(ai.reviving && Math.hypot(ai.reviving.x - u.x, ai.reviving.z - u.z) < 3.4)) {
    const ty = tgt.y + (tgt === P ? P.eye * 0.76 : tgt.down ? 0.4 : 1.2);
    if (onTarget(u,tgt,ty,distP)&&lineOfSight(u.x, u.y + 1.42, u.z, tgt.x, ty, tgt.z)) { shoot(u,tgt,ty,distP);fired=u.firedT===G.t; }
  }
  animate(u, dt, distP, fired, helping?null:tgt);
}

// Both slots are supply weapons. Keep the secondary ready when it has
// a viable attack, and remember the rotary's rounds when slinging it.
function draw(u,slot){
  const a=u.ai;
  if(u.gun===slot)return;
  const clips=u.ammo??=[ORDNANCE[0].cap,ORDNANCE[u.kit].cap];
  clips[u.gun||0]=a.mag;
  a.prevArm=u.char?.weapon??weaponSlot(u);
  a.drawAt=G.t;a.charge=null;
  u.gun=slot;a.mag=clips[slot];a.burst=7;
  u.fireTimer=Math.max(u.fireTimer,.35);a.shift=G.t+.458;
}
function selectArm(u,t){
  const a=u.ai;
  if(!u.ordnance||a.reload||u.cut||a.throwing||a.shift>G.t)return;
  let use=true;
  if(t){
    const x=t.x-u.x,z=t.z-u.z,d=Math.hypot(x,z);
    if(u.kit===3){
      use=d<(u.gun?16.5:14.2)&&Math.abs(t.y-u.y)<1.24&&inRing(u.x,u.z)&&
        (d<2.9||lane(u.x,u.z,t.x,t.z,.397,u.y));
    }else if(u.kit===2){
      use=d>(u.gun?10.26:11.72)&&d<(u.gun?57:52)&&!(a.blockedTube>G.t)&&
        !G.squads[u.team].some(m=>m!==u&&m.alive&&Math.hypot(m.x-t.x,m.z-t.z)<7.1);
    }else use=d>(u.gun?4.18:5.51);
  }
  draw(u,+use);
}
function loft(d){const t=d/41;return (9.5*t-.382)*t-1.04}

// Reaction time can expire mid-turn. Require both the new facing and
// the last visible barrel pose to clear the target before committing.
function onTarget(u,tgt,ty,distP){
  const x=u.x-tgt.x,z=u.z-tgt.z,d=Math.hypot(x,z);
  const turn=Math.abs(angDiff(u.yaw,Math.atan2(x,z)));
  if(u.ordnance&&u.gun){
    if(u.kit===3)return d<2.928&&turn<.542&&!u.cut;
    if(u.kit===2)ty+=loft(d);
  }
  if(turn>.134+Math.atan2(.226,d))return false;
  if(Math.hypot(d,ty-u.y-1.4)<1.08)return false;
  if(!u.char||distP>=80)return true;
  const m=u.char.muzzleWorld(_a);
  const aim=_v.set(tgt.x,ty,tgt.z).sub(m).normalize();
  // The torso can peek beneath a canopy while the player's entire view
  // is on the other side. Require a real view of the shooter at the eye.
  return aim.dot(u.char.barrelWorld(_b))>=Math.cos(.175+Math.atan2(.31,d))&&
    (tgt!==G.player||lineOfSight(tgt.x,tgt.y+tgt.eye,tgt.z,u.x,u.y+1.42,u.z)||
     lineOfSight(tgt.x,tgt.y+tgt.eye,tgt.z,m.x,m.y,m.z))&&
    lineOfSight(u.x,u.y+1.34,u.z,m.x,m.y,m.z);
}
function shoot(u, tgt, ty, distP) {
  const P=G.player,ai=u.ai,diff=G.opposition?.base??G.difficulty;
  const d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
  const vsPlayer = tgt === P;
  const base = vsPlayer ? DIFF.hitVsPlayer[diff] : u.team === 0 ? (ai.guarding?.56:.42) : .32;
  const evasive = vsPlayer && (P.slide > 0 || P.boost > 0 || !P.ground) ? 0.4 : 1;
  const hitP=base*opponentRate(G,u,tgt)*clamp(1.12-d/68,.24,1)*evasive*(tgt.down?1.3:1);
  const rail=u.ordnance&&u.gun&&u.kit===1;
  if(rail&&!ai.charge){
    ai.charge=tgt;ai.untilCharge=G.t+.461;
    u.fireTimer=.247;G.A?.prime(u);return;
  }
  ai.charge=null;
  const hitRoll = Math.random() < Math.min(.948,hitP*(rail?1.157:1));
  const muzzle = _a.set(u.x, u.y + 1.42, u.z);
  if (u.char && distP < 80) u.char.muzzleWorld(muzzle);
  if(u.ordnance&&u.gun&&u.kit===3){
    cleave(u);u.fireTimer=1.13;return;
  }
  if(u.ordnance&&u.gun&&u.kit===2){
    const fly=d/41;
    // Lead the feet. The forecast uses the same collision and gravity
    // steps as live shells. A blocked shot doesn't spend a round.
    const aim=_b.set(tgt.x+tgt.vx*fly*.68,tgt.y+.137,tgt.z+tgt.vz*fly*.68);
    aim.x+=(Math.random()-.5)*2.71;aim.z+=(Math.random()-.5)*2.71;
    aim.y+=loft(Math.hypot(aim.x-muzzle.x,aim.z-muzzle.z))+1.04;
    if(!bombard(u,muzzle,_v.subVectors(aim,muzzle).normalize(),tgt)){
      ai.blockedTube=G.t+1.22;
      draw(u,0);return;
    }
    noise(u,87);u.fireTimer=ORDNANCE[2].delay+.226*Math.random();
    u.firedT=u.lastShot=G.t;
    if(distP<80){u.reportEnd=aim.clone();u.cannonFlash=true}
    return;
  }
  const head=hitRoll&&vsPlayer&&!P.down&&d<43&&Math.random()<(P.slide>0?.053:.136);
  const aim = _b.set(tgt.x,head?tgt.y+tgt.eye+.027:ty,tgt.z);
  if (!hitRoll) aim.add(_v.set((Math.random() - 0.5) * 4, Math.random() * 2.6 - 1, (Math.random() - 0.5) * 4));
  const dir = _v.subVectors(aim, muzzle); const len = dir.length(); dir.divideScalar(len);
  const wd = raycast(muzzle, dir, len + 30),blocker=hitInfo.box,face=blocker?.face;
  const end = muzzle.clone().addScaledVector(dir, Math.min(wd, hitRoll ? len : len + 30));
  if (distP < 80) {
    // Hits use the pose at trigger time. Draw only after the moving
    // shooter's recoil, stride and current world transform have resolved.
    u.reportEnd=end;
    const threat=tgt===(G.watch?.unit||P)&&G.t-(u.lastShot??-9)>.283;
    G.A?.gunshot(rail?'sg':'ar',{x:u.x,y:u.y+1.4,z:u.z,threat},'sand',ai.mag,!!u.ordnance);
    if (!hitRoll && wd > len - 1) {
      // near miss whiz past the player
      if (vsPlayer) {
        const near=_b.set(P.x,P.y+P.eye,P.z).sub(muzzle);
        const t=clamp(near.dot(dir),0,wd);
        near.addScaledVector(dir,-t);
        if(near.length()<1.72) G.A?.bulletWhiz(near.multiplyScalar(-4).add(P));
      }
    }
    if (!hitRoll && wd < len + 29) G.FX.impact(end,hitInfo.normal,hitInfo.terrain?'sand':hitInfo.box?.kind==='trunk'?'wood':['container','crate','metal','tower'].includes(hitInfo.box?.kind)?'metal':'concrete',false,wd,false,hitInfo.box);
  } else if (distP < 250) G.A?.gunshot(rail?'sg':'ar',{x:u.x,y:u.y+1.4,z:u.z},'sand',ai.mag,!!u.ordnance);
  if(blocker&&wd<(hitRoll?len-.05:len+29))G.fracture.strike(blocker,end,u.ordnance?equipped(u).dmg:11,dir,face);
  u.lastShot = G.t;noise(u,u.ordnance?79:65);
  if (hitRoll && wd >= len - 0.05) {
    const dmg=u.ordnance?equipped(u).dmg:vsPlayer?DIFF.dmgVsPlayer[diff]:11;
    damage(tgt,dmg,u,{head,point:end,impact:!vsPlayer&&distP<80});
  }
  ai.mag--;
  if(u.ordnance){
    if(u.ammo)u.ammo[u.gun]=ai.mag;
    u.fireTimer=equipped(u).delay;
    if(rail)u.fireTimer+=.162*Math.random()-.247;
    else if(--ai.burst<=0){
      u.fireTimer=.39+Math.random()*.417;
      ai.burst=5+Math.floor(Math.random()*6);
    }
  }else if (--ai.burst <= 0) { ai.burst = Math.floor(3 + Math.random() * 4); u.fireTimer = ai.guarding ? .32+Math.random()*.33 : .68+Math.random()*.63; }
  else u.fireTimer=.164;
  u.firedT = G.t;
}

// A patrol that comes to rest against a wall covers a real opening.
// Sample the geometry once after stopping. Never use unseen units to aim.
function sentry(u,unavailable){
  const a=u.ai,t=G.t;
  if(unavailable||u.speed>.45||!u.ground||a.throwing||a.reload||a.reviving||a.pursue){
    a.sector=null;a.restAt=0;return;
  }
  if(!a.restAt)a.restAt=t+.164+.045*(u.id%4);
  if(!a.sector&&t<a.restAt)return;
  if(!a.sector){
    const o=_a.set(u.x,u.y+1.4,u.z);
    const sight=y=>raycast(o,_b.set(-Math.sin(y),0,-Math.cos(y)),14);
    a.restAt=t+1.21;
    if(sight(u.yaw)>3.65)return;
    let best=0,yaw;
    for(let j=1;j<16;j++){
      const y=u.yaw+j*Math.PI/8;
      const span=sight(y);
      if(span<3.69)continue;
      const score=span+.218*Math.min(sight(y-.2),sight(y+.2))+2.16*Math.cos(y-u.yaw);
      if(score>best){best=score;yaw=y}
    }
    if(yaw==null)return;
    a.sector={x:u.x-10*Math.sin(yaw),z:u.z-10*Math.cos(yaw),at:t,yaw};
  }
  if(t-a.sector.at>.129)return a.sector;
}

// Look into a break in nearby cover before our feet pass it. Only sample
// a runner inside the detail range. Never give the AI a hidden target.
function watchOpening(u,range,busy){
  const a=u.ai,t=G.t;
  if(!busy&&a.sector&&!u.down)return clamp(angDiff(u.yaw,a.sector.yaw),-.81,.81);
  if(!busy&&u.ground&&!u.down&&u.speed<1.6&&!a.reviving&&a.sound?.faceUntil>t){
    const q=a.sound;
    return clamp(angDiff(u.yaw,Math.atan2(u.x-q.x,u.z-q.z)),-.72,.72);
  }
  if(busy||range>39||u.down||!u.ground||u.speed<2.88||a.slideT||a.reload||a.reviving||
     a.throwing||u.cut||u.ride||t-u.lastShot<.64){
    a.watchSide=null;
    return 0;
  }
  if(!a.watchSide&&!(a.watchAt>t)){
    a.watchAt=t+.128;
    const yaw=u.travelYaw,fx=-Math.sin(yaw),fz=-Math.cos(yaw),y=u.y+1.43;
    const ahead=clamp(u.speed*.393,1.52,2.87);
    const x=u.x+fx*ahead,z=u.z+fz*ahead;
    for(const side of [a.strafe,-a.strafe]){
      const sx=-fz*side,sz=fx*side;
      if(lineOfSight(u.x,y,u.z,u.x+sx*2.47,y,u.z+sz*2.47))continue;
      if(!lineOfSight(x,y,z,x+sx*5.14,y,z+sz*5.14)||
         !lineOfSight(u.x,y,u.z,x,y,z))continue;
      a.watchSide={x:x+sx*3.74,z:z+sz*3.74,end:t+.57};
      a.watchAt=t+1.73;
      break;
    }
  }
  const q=a.watchSide;
  if(!q)return 0;
  const gap=angDiff(u.yaw,Math.atan2(u.x-q.x,u.z-q.z));
  if(t>q.end||Math.abs(gap)>1.87){a.watchSide=null;return 0}
  return clamp(gap,-1.1,1.1)*clamp((q.end-t)*9,0,1);
}
export function animate(u, dt, distP, fired, tgt) {
  const c = u.char;
  if (!c) return;
  // Keep a posed target throughout the playable map. Beyond 80 m
  // the rig already uses a staggered cheap mesh with no shadow pass.
  c.setVisible(true);
  c.root.position.set(u.x, u.y, u.z);
  c.root.rotation.y = u.yaw;
  const moveAng = u.speed > 0.3 ? angDiff(u.yaw, u.down?u.yaw:(u.travelYaw??Math.atan2(-u.vx,-u.vz))) : 0;
  let aimPitch = 0;
  if (tgt) { const dy = tgt.y+(tgt===G.player?tgt.eye*.76:tgt.down?.4:1.2)-(u.y+1.4), dd = Math.hypot(tgt.x - u.x, tgt.z - u.z); aimPitch = Math.atan2(dy+(u.ordnance&&u.gun&&u.kit===2?loft(dd):0), dd); }
  if(u.ai?.reviving?.reviver===u)aimPitch=-.68;
  if(u.ride)aimPitch=(u.ride.down?-.32:.54)*u.ride.w;
  const onLeft=c.feet[0].on,onRight=c.feet[1].on;
  const phase=c.phase,lastDrop=c.s.fall||0,sliding=c.s.slide||0,standing=c.s.stand;
  const toss=u.ai.throwing?G.t-u.ai.throwing.start:-1;
  if(toss>=0&&distP<30&&!c.frag){
    c.frag=G.makeGrenadeMesh();
    c.bones[13].add(c.frag);c.frag.position.set(0,-.042,-.077);
  }
  if(c.frag)c.frag.visible=distP<30&&toss>.104&&toss<.531;
  const cut=u.cut&&!u.down&&!u.ride&&!u.action?u.cut:null;
  if(cut)cut.load=Math.min(1,(G.t-cut.at)/.13,Math.max(0,(.635-cut.age)/.31));
  const tuck=tgt&&!cut&&!u.down?clamp((1.92-Math.hypot(tgt.x-u.x,tgt.z-u.z))/.776,0,1):0;
  const phaseArm=(G.t-(u.ai.drawAt??-8))/.38;
  const exchange=phaseArm>=0&&phaseArm<1&&!u.cut&&!u.down&&!u.shove&&u.alive;
  const weapon=exchange&&phaseArm<.427?u.ai.prevArm:weaponSlot(u);
  const handle=exchange?Math.sin(Math.PI*phaseArm)**2:0;
  c.update(dt, {weapon,handle,bound:u.ai.skipUntil>G.t?u.ai.skip:0,hurdle:u.ai.ledgeUntil>G.t,slashAge:G.t-(u.sliced??-8),shove:u.shove,floor:distP<31?treadAt:null,pivot:distP<41&&!u.shove&&!u.ride&&!u.down&&!u.action,tuck,glance:watchOpening(u,distP,fired||tgt),cut,toss,winch:u.ride?.w,blast:u.ground?0:Math.max(0,1-(G.t-(u.blastAt??-8))/.86)*(u.impulse||0),focus:!!tgt&&!u.ai.throwing, hitSide:u.hitSide, aided:!!u.reviver, helping:u.ai.reviving?.reviver===u, slide:u.ai.slideT>0, dip:u.ai.dipUntil>G.t,fold:u.ai.fold, speed: u.shove?0:u.speed, moveAngle: moveAng, crouch: u.ai?.slideT > 0 || u.ai?.crouchT > 0, air: !u.ground, vy: u.vy, skydive: 0, jet: false, down: u.down, aimPitch, firing: fired, reloading: !u.down && u.ai.reload > 0, flinch: u.flinch || 0, dead: !u.alive, lod: distP < (u.ordnance?68:c.far?24:29) ? 0 : distP < 80 ? 1 : 2 });
  if(u.brawl)fistPose(c,u.brawl.age);
  if(u.ride?.grab&&distP<39){
    const a=u.ride,l=a.l;
    _v.set(l.base.x-l.nx*.369-l.nz*.084,a.holdY,l.base.z-l.nz*.369+l.nx*.084);
    c.reach(true,_v,a.grab,.48,false,.129);
  }
  if(c.cord||u.ride?.l.anchor)rescueLine(u);
  if(u.ai.charge&&u.alive&&!u.down&&distP<68){
    const warm=clamp(1-u.fireTimer/.246,0,1);
    c.muzzleWorld(_a);
    G.FX.glow(_a,[.29+warm,2.41,4.71],.054+.181*warm,.049);
  }
  if(fired&&u.reportEnd){
    const end=u.reportEnd,friend=u.team===0;
    c.muzzleWorld(_a);
    if(u.ordnance&&u.gun&&u.kit===1)G.FX.tracer(_a,end,0x87e6ff,.055,.123,21,-1,true);
    else if(!u.cannonFlash)G.FX.tracer(_a,end,friend?0x9ff0ff:0xff7a3a,.027,.074,5.42,-1,true);
    G.FX.muzzle(_a,_b.subVectors(end,_a).normalize(),friend?[.76,.877,1]:[1,.61,.29],u.cannonFlash?1.26:u.ordnance?.95:.78,c,distP);
    u.cannonFlash=false;u.reportEnd=null;
  }
  if(u.ground&&!u.shove&&!u.down&&u.speed>1&&(!u.nextFoot||G.t>u.nextFoot)){
    u.nextFoot=G.t+clamp(1.72/u.speed,.22,.54);
    noise(u,u.ai.slideT>0?13:u.speed>7?16:u.ai.crouchT>0?3.1:7.7);
  }
  if(distP<35&&u.ground&&!u.shove){
    const plant=(phase<.5)!==(c.phase<.5);
    if(c.stepRise&&distP<16&&c.s.slide<.16&&G.t>(u.gripAt??0)){
      u.gripAt=G.t+.243;
      G.A?.footstep(footSurface(u,true),Math.min(1,c.stepRise*2.34),{
        x:u.x,y:u.y,z:u.z,team:u.team,grip:true
      });
    }
    if(u.down){
      if(lastDrop<.32&&c.s.fall>=.32)G.A?.contact(u,footSurface(u,true),'fall');
      else if(plant&&u.speed>.31&&c.s.fall>.61)G.A?.contact(u,footSurface(u,true),'crawl');
    }else if(c.plant){
      const m=c.bones[c.plant===1?16:19].matrixWorld.elements;
      G.A?.footstep(footSurface(u),.391,{x:m[12],y:m[13],z:m[14],team:u.team,left:c.plant===1});
    }else if(standing<.178&&c.s.stand>=.178)G.A?.contact(u,footSurface(u),'stand');
    else if(sliding<.32&&c.s.slide>=.32)G.A?.contact(u,footSurface(u),'slide');
    else if(c.s.slide<.16&&c.s.down<.3&&c.s.air<.2){
      // A change of lead mirrors phase. Only a new load should sound.
      const close=distP<29&&!c.far&&!u.ride&&!u.action;
      const left=close?c.feet[0].on&&!onLeft:c.phase<.5;
      const step=close?left||c.feet[1].on&&!onRight:plant;
      const pace=close?Math.max(u.speed,c.s.speed*.83):u.speed;
      if(step&&pace>(close?.475:.6)&&G.t>(u.ai.struckAt??-1)+.108){
        u.ai.struckAt=G.t;
        const m=c.bones[left?16:19].matrixWorld.elements;
        const surface=close?_a.set(m[12],u.y+(c.feet[left?0:1].h||0),m[14]):u;
        G.A?.footstep(footSurface(surface,close),Math.min(1,pace/7),{
          x:m[12],y:m[13],z:m[14],team:u.team,left,side:-Math.sin(c.s.ma),
          rear:c.s.backing,brake:Math.max(0,-c.s.load),duck:c.s.crouch
        });
      }
    }
  }
  u.flinch = Math.max(0, (u.flinch || 0) - dt * 4);
}
export { animate as animateBot };
