import {cancelPair} from './interaction.js';
// Units, damage model, knockdowns/revives/eliminations, hitscan and grenades.
import * as THREE from 'three';
import {underFire,downCall,cleared,thanks,fragCall,updateCrown,focusCall} from './comms.js';
import { recordExchange } from './opposition.js';
import {poseHit} from './hitbody.js';
import { G, toast, killfeed, banner } from './state.js';
import { TIERS, tierOf, EVO, SQUAD_COLORS } from './defs.js';
import { pavedAt } from '../world/terrain.js';
import { raycast, hitInfo, lineOfSight, ground } from '../world/collision.js';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _b = new THREE.Box3();

export function makeUnit(o) {
  return {
    id: G.units.length, name: '?', team: 0, legend: 0, isPlayer: false,
    alive: true, down: false, downUntil: 0, recover: 0, noRevive: false, eliminated: false,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: false, height: 1.8,
    hp: 100, shield: 50, shieldMax: 50, evo: 0, evoAt: -9, kills: 0, damage: 0, knocks: 0, assists: 0,
    air: true, landed: false, lastHit: -9, lastShot: -9, hitBy: null, knockedBy: null,
    fireTimer: 1, step: 0, speed: 0,
    ...o,
  };
}
export const alive = (u) => u && u.alive && !u.down;
export const enemies = (a, b) => a.team !== b.team;
export function squadAlive(team) { return G.squads[team].some((u) => u.alive && !u.down); }
export function squadsLeft() { return G.squads.filter((s) => s.some((u) => u.alive)).length; }
export function unitColor(u) { if (u.team === 0) return SQUAD_COLORS[G.my.indexOf(u)] || '#fff'; return '#ff5a3c'; }

// Loot and combat share the same capacity transition. Earning a tier adds
// exactly the new segment, so earlier damage is still present.
export function advanceArmor(u, points, drop = false) {
  const old = tierOf(u.shieldMax);
  if (drop) u.evo = EVO[4];
  else u.evo = Math.min(EVO[4], u.evo + points);
  let level = old;
  while (level < 4 && u.evo >= EVO[level + 1]) level++;
  if (level === old && !drop) return;
  const max = TIERS[level].max;
  u.shield = drop ? max : Math.min(max, u.shield + max - u.shieldMax);
  u.shieldMax = max;
  if (level === old) return;
  u.evoAt = G.t;
  if (u === G.player) {
    u.evoLoot = drop;
    G.A?.evolve(level);
  }
}

// --- damage ---
export function damage(t, amount, attacker, o = {}) {
  if (G.clinch || !t.alive || t.air || G.mode !== 'play') return 0;
  if (attacker && !enemies(attacker, t) && !o.self) return 0;
  // Storm ticks have no attacker. Damage still applies during both actions.
  // Only combat cancels a finish. Knock and elimination own hard stops.
  if(attacker&&t.action?.finish)cancelPair(t);
  amount = Math.max(1, Math.round(amount));
  const dealt=Math.min(amount,Math.max(0,t.hp)+(t.down?0:t.shield));
  recordExchange(G,t,dealt,attacker);
  if (attacker && enemies(attacker,t)) {
    attacker.damage += dealt;
    if (!t.down && alive(attacker)) advanceArmor(attacker,dealt);
  }
  let sh = 0;
  if (t.down) {
    // knocked: bleed health only
    t.hp -= amount;
  } else {
    sh = attacker ? Math.min(t.shield, amount) : 0;
    t.shield -= sh;
    t.hp -= amount - sh;
  }
  const crack=sh>0&&!t.shield;
  // A finishing round carries its full impulse even if only a sliver of
  // health remained. Score and the displayed damage always use "dealt".
  const power=Math.min(1.21,.307+Math.sqrt(o.impact?amount:dealt)*.07+(crack?.225:0)+(o.head?.194:0));
  // Drive the armour shader, debris and sound from the same rounded
  // damage, even on a mixed body/head shotgun burst at falloff range.
  if(o.impact){
    const tint=sh?TIERS[tierOf(t.shieldMax)].color:null;
    if(sh)G.FX.shieldHit(o.point,tint,crack,attacker===G.player?attacker:null,t,attacker);
    else G.FX.fleshHit(o.point,t,attacker,o.head,power);
    if(sh)t.char?.strike(o.point,tint,crack);
  }
  if(attacker?.team===0&&t.team!==0)focusCall(attacker,t,t.hp+amount-sh,sh>0&&!t.shield);
  t.lastHit = G.t; t.hitBy = attacker;
  const P = G.player;
  if (t === P) {
    P.hurt = Math.min(1, P.hurt + 0.35 + amount / 60);
    P.shake = Math.max(P.shake, 0.01);
    if (attacker) G.dirHits.push({ a: Math.atan2(attacker.x - P.x, attacker.z - P.z), t: G.t + 1.0, start: G.t });
    G.A?.playerHurt(sh > 0);
    if(o.head&&attacker&&!P.down){
      const right=(attacker.x-P.x)*Math.cos(P.yaw)-(attacker.z-P.z)*Math.sin(P.yaw);
      P.helmetAt=G.t;P.helmetSide=right<0?-1:1;
      G.A?.helmet(P.helmetSide);
    }
    if (sh > 0 && t.shield <= 0) {
      P.crackedAt=G.t;
      G.A?.shieldCrackSelf();
    }
  } else if (attacker === P) {
    const tierColor = t.down ? '#ff4a3a' : sh > 0 ? TIERS[tierOf(t.shieldMax)].color : o.head ? '#ffd04c' : '#ffffff';
    // Keep the strongest confirmation if a pellet fan hits several targets.
    const marker={t:G.t,color:o.head?'#ffd04c':tierColor,head:!!o.head,power,crack};
    if(G.hit.t!==G.t||(!G.hit.kill&&power>G.hit.power))G.hit=marker;
    // A single burst can break armor and hit flesh. Its running total only
    // counts effective damage, with a separate pool after a knock.
    let num=G.dmgNums.find(d=>d.target===t&&d.down===t.down&&G.t-d.t<1.05);
    if(!num){
      num={target:t,down:t.down,v:0,n:0,born:G.t,crack:-2};
      G.dmgNums.push(num);
    }
    num.v+=dealt;num.n++;num.head=!!o.head;num.t=G.t;
    num.color=o.head?'#ffd260':tierColor;
    if(sh>0&&!t.shield){num.crack=G.t;num.armor=tierColor;}
    num.x = t.x; num.y = t.y + (t.down ? 1 : 2.08); num.z = t.z;
    if (G.dmgNums.length > 24) G.dmgNums.shift();
    G.A?.hit(o.head?(sh?'headShield':'head'):sh?'shield':'body',o.coverage);
    if (sh > 0 && t.shield <= 0) {
      P.fracture={t:G.t,color:TIERS[tierOf(t.shieldMax)].color};
      G.A?.shieldBreak(); toast(`已击破 ${t.name} 的护盾`, 1.1, 'break'); }
  }
  if (t.team===0 && !t.down && t.hp>0) underFire(t,attacker,sh>0&&!t.shield);
  if(t.char&&attacker){
    t.char.takeHit(t,o.origin||attacker,o.point,power,o.head);
    t.flinch=1;
  }
  if (t.hp > 0) return amount;
  // ---- lethal ----
  if (!t.down) {
    // knock if any squadmate is still up
    const mates = G.squads[t.team].filter((u) => u !== t && u.alive && !u.down);
    if (mates.length && !t.noRevive) return knock(t, attacker), amount;
  }
  eliminate(t, attacker || t.knockedBy);
  return amount;
}

export function knock(t, attacker) {
  if(t.action)cancelPair(t);
  t.downAt=G.t;
  t.hitSide=(attacker?(t.x-attacker.x)*Math.cos(t.yaw)-(t.z-attacker.z)*Math.sin(t.yaw):Math.random()-.5)<0?-1:1;
  if(t.ai){
    t.ai.slideT=t.ai.healT=t.ai.reload=0;
    t.ai.reviving=t.ai.route=t.ai.throwing=null;
    t.ai.brain=0;
    t.height=1.05;
  }
  if(t.ride){G.A?.hoist(t,2);t.vy=Math.min(t.vy,1.5)}
  t.ride=t.reviver=null;t.down = true; t.hp = 100; t.shield = 0; t.downUntil = G.t + 30; t.recover = 0; t.knockedBy = attacker;
  if (attacker && attacker !== t) attacker.knocks = (attacker.knocks || 0) + 1;
  const P = G.player;
  killfeed(attacker ? attacker.name : '信号圈', t.name, attacker === P, 'knock', attacker ? unitColor(attacker) : '#ff8a3c', unitColor(t));
  if (t === P) {
    P.ads = 0; P.adsOn = false; P.reload = -1; P.heal = -1; P.inspect = -1;
    G.toast=null;G.A?.knock();
    banner('你已被击倒', '等待队友救援 · 可缓慢爬行', 3, '#e8452a');
  }
  downCall(t,attacker);
  if(attacker===P&&t!==P){
    if(!G.hit.dead||G.hit.t!==G.t)G.hit={t:G.t,kill:true,color:'#ffad57',power:1};
    G.A?.knock();toast(`击倒  ${t.name}`,1.6,'knock');
  }
  // whole squad down -> eliminate all
  if(!squadAlive(t.team))eliminate(t,attacker);
}

function retire(t,killer) {
  if (!t.alive) return;
  if(t.action)cancelPair(t);
  t.reviver=null;t.recover=0;t.hp=t.shield=0;
  if(t.ai)t.ai.reviving=null;
  if(t.ride)G.A?.hoist(t,2);
  t.ride=null;t.alive = false; t.down = false; t.eliminated = true; t.deathT = G.t;
  if(killer&&killer!==t&&killer.team!==t.team){
    killer.kills++;
    killer.scored=++G.scoreOrder;
  }
  updateCrown();
  const P = G.player;
  killfeed(killer && killer !== t ? killer.name : '信号圈', t.name, killer === P, 'kill', killer ? unitColor(killer) : '#ff8a3c', unitColor(t));
  if (killer === P && t !== P) {
    G.hit={t:G.t,color:'#ff4d39',kill:true,dead:true,power:1.15};
    const gain = Math.min(30, Math.max(0, P.shieldMax-P.shield));
    P.shield += gain;
    G.A?.kill(!squadAlive(t.team));
    toast(`淘汰  ${t.name}` + (gain >= 1 ? `    护盾 +${Math.floor(gain)}` : ''), 2.4, 'kill');
  }
  if (t.char) t.char.dead = true;
  G.spawnDeathBox?.(t);
}

export function eliminate(t,killer) {
  if(!t.alive||G.clinch)return;
  const team=t.team;
  retire(t,killer);
  // Finish the entire squad before the result reads placings. The last
  // member can be killed without passing through knock().
  if(!squadAlive(team)){
    for(const m of G.squads[team])if(m.alive)retire(m,m.knockedBy||killer);
  }
  if(!squadAlive(0)){G.endMatch?.(false,killer);return}
  if(t===G.player){
    G.personalKiller=killer&&killer!==t?killer.name:"信号圈";
    G.watch={unit:null,at:G.t,yaw:0,pitch:-.195,angle:0};
    G.ping=G.banner=G.radio=G.toast=G.focus=null;
    G.ui.inv=G.ui.map=false;G.ui.wheel=G.ui.healWheel=null;
    G.A?.endSpeech();G.comms.queue=[];G.comms.next=G.t;
    G.A?.aim(false);G.A?.slide(false);
    for(const u of G.my)if(u.ai){u.ai.brain=0;u.ai.route=null}
  }
  cleared(killer,team);
  if(squadsLeft()===1&&G.mode==='play'){
    G.clinch={at:G.t,age:0};
    G.ui.map=G.ui.inv=false;G.ui.wheel=G.ui.healWheel=null;
    G.A?.lastShot();
  }
}

export function updateRescues() {
  for(const u of G.units) {
    if(!u.alive||!u.down)continue;
    if(!squadAlive(u.team)){eliminate(u,u.knockedBy);continue}
    if(u.reviver && (!u.action||!alive(u.reviver))){u.reviver=null;u.recover=0}
    // Stabilisation pauses only the bleed timer. Direct hits can still kill.
    if(u.reviver)u.downUntil+=G.dt;
    else if(G.t>u.downUntil)eliminate(u,u.knockedBy);
  }
}

export function revive(t) {
  if(t.action)cancelPair(t,'release');
  if(t.ai){t.height=1.8;t.ai.brain=0;t.ai.goal=null;t.ai.route=null;}
  t.reviver=null;t.revivedAt=G.t;t.down = false; t.hp = 52; t.shield = 15; t.recover = 0; t.knockedBy = null;
  if (t === G.player) { G.A?.revive(); toast('你已被扶起', 2); }
  thanks(t);
}

// --- hit volumes ---
export function rayUnit(o, d, u, maxDist) {
  if (!u.alive || u.air) return null;
  if(u.isPlayer&&u.action?.time>0)return poseHit(o,d,u,maxDist,G.drop.pilot);
  if(u.char?.root.visible&&!u.isPlayer)return poseHit(o,d,u,maxDist);
  const lower = u.isPlayer ? Math.max(0, 1.65-u.eye) : .39 * (u.char?.s.crouch || 0);
  // head
  const hy0 = u.y + 1.52 - lower, hy1 = u.y + 1.91 - lower;
  _b.min.set(u.x - 0.24, hy0, u.z - 0.24); _b.max.set(u.x + 0.24, hy1, u.z + 0.24);
  const ray = new THREE.Ray(o, d);
  let best = null;
  if (!u.down && ray.intersectBox(_b, _p)) { const dd = _p.distanceTo(o); if (dd < maxDist) best = { d: dd, head: true }; }
  _b.min.set(u.x - 0.4, u.y + 0.03, u.z - 0.4); _b.max.set(u.x + 0.4, u.y + 1.52 - lower, u.z + 0.4);
  if (u.down) { _b.min.set(u.x - 0.6, u.y, u.z - 0.6); _b.max.set(u.x + 0.6, u.y + 0.85, u.z + 0.6); }
  if (ray.intersectBox(_b, _p)) { const dd = _p.distanceTo(o); if (dd < maxDist && (!best || dd < best.d)) best = { d: dd, head: false }; }
  return best;
}

// hitscan against world + units; returns {dist, unit, head, point, normal, surface}
export function hitscan(o, d, max, shooter) {
  const wd = raycast(o, d, max);
  const res = { box:hitInfo.box,dist: wd, unit: null, head: false, point: new THREE.Vector3(), normal: hitInfo.normal.clone(), surface: hitInfo.terrain ? 'sand' : hitInfo.box ? (hitInfo.box.kind === 'rock' ? 'rock' : hitInfo.box.frame?.mat==='steel'||['container','crate','loot','tower','metal','barrel','platform','bridge','tread','pole'].includes(hitInfo.box.kind) ? 'metal' : 'concrete') : null };
  for (const u of G.units) {
    if (u === shooter || !u.alive || u.air) continue;
    if (shooter && !enemies(shooter, u)) continue;
    const dx = u.x - o.x, dz = u.z - o.z;
    const along = dx * d.x + dz * d.z;
    if (along < -1 || along > res.dist + 1) continue;
    const perp = Math.abs(dx * d.z - dz * d.x);
    if (perp > 1.2) continue;
    const h = rayUnit(o, d, u, res.dist);
    if (h && h.d < res.dist) { res.dist = h.d; res.unit = u; res.head = h.head; res.surface = 'flesh'; }
  }
  res.point.copy(d).multiplyScalar(res.dist).add(o);
  if(res.surface==='sand'&&pavedAt(res.point.x,res.point.z))res.surface='concrete';
  return res;
}

// --- grenades ---
// Both preview and flight use the same fixed tick (117 ticks to detonation).
const TICK = 1/60, FUSE = 117;
function launch(origin, dir, a=G.player.yaw, speed=23) {
  // Both prediction and flight begin at the throwing hand. Sweep the
  // eye-to-hand segment so the initial offset never bypasses a corner.
  _p.set(Math.cos(a)*.146,-.095,-Math.sin(a)*.146).addScaledVector(dir,.358);
  const reach=_p.length();
  _p.divideScalar(reach);
  const length=Math.max(0,raycast(origin,_p,reach+.09)-.09);
  return {x:origin.x+length*_p.x,y:origin.y+length*_p.y,z:origin.z+length*_p.z,
    vx:dir.x*speed,vy:dir.y*speed+4,vz:dir.z*speed,ticks:FUSE,elapsed:0};
}
export function throwGrenade(u, origin, dir) {
  releaseFrag(u,launch(origin,dir,u.yaw));
}
// The launcher uses the same 60 Hz flight integrator and damage path as
// a hand-thrown frag. A contact fuse replaces the bounce timer.
const shellDir=new THREE.Vector3();
export function bombard(u,origin,dir,enemy=false){
  const v=41;
  const g={x:origin.x,y:origin.y,z:origin.z,vx:dir.x*v,vy:dir.y*v+.54,vz:dir.z*v,
    ticks:150,elapsed:0,cannon:true,owner:u};
  const end={...g,predict:true};
  while(end.ticks)advance(end);
  if(enemy){
    if(Math.hypot(u.x-end.x,u.z-end.z)<8.8)return false;
    for(const m of G.squads[u.team])if(m!==u&&m.alive&&Math.hypot(m.x-end.x,m.z-end.z)<6.45)return false;
  }
  releaseFrag(u,g,end);
  G.A?.mortar(u===G.player?null:u);
  return true;
}
function releaseFrag(u,g,forecast){
  const end=forecast||{...g};
  while(end.ticks)advance(end);
  g.end=end;
  g.owner = u; g.mesh = G.makeGrenadeMesh?.();
  if (g.mesh) G.E.scene.add(g.mesh);
  G.grenades.push(g);
  if(g.cannon)return;
  G.A?.grenadeThrow(u===G.player?null:u);
  fragCall(g);
}
function advance(g) {
  const dt = TICK;
  let impact = false;
  g.ticks--;
  g.vy -= 19 * dt;
  const sp = Math.hypot(g.vx, g.vy, g.vz);
  if (sp > 0.01) {
    _o.set(g.x, g.y, g.z); _d.set(g.vx, g.vy, g.vz).divideScalar(sp);
    const step = sp * dt;
    let h = raycast(_o, _d, step + 0.06);
    if(h<step+.06){
      const part=hitInfo.box?.frame;
      g.contact=part?.mat||null;g.site=part?.kind;
    }
    if(g.cannon){
      if(!g.predict)for(const unit of G.units){
        if(!unit.alive||unit.air||!enemies(unit,g.owner)||Math.abs(unit.x-g.x)>1.9||
             Math.abs(unit.z-g.z)>1.9||Math.abs(unit.y+.9-g.y)>2.36)continue;
        const contact=rayUnit(_o,_d,unit,h);
        if(contact)h=Math.min(h,contact.d);
      }
      if(h<step+.06){
        const k=Math.max(0,h-.082);
        g.x+=k*_d.x;g.y+=k*_d.y;g.z+=k*_d.z;g.ticks=0;
        return true;
      }
    }
    if (h < step + 0.06) {
      const n = hitInfo.normal;
      g.x += _d.x * Math.max(0, h - 0.06); g.y += _d.y * Math.max(0, h - 0.06); g.z += _d.z * Math.max(0, h - 0.06);
      const vn = g.vx * n.x + g.vy * n.y + g.vz * n.z;
      g.vx -= 1.6 * vn * n.x; g.vy -= 1.6 * vn * n.y; g.vz -= 1.6 * vn * n.z;
      g.vx *= 0.6; g.vy *= 0.5; g.vz *= 0.6;
      impact = Math.abs(vn) > 2;
    } else { g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; }
  }
  const gy = ground(g.x, g.z) + 0.08;
  if (g.y < gy) { if(g.cannon)g.ticks=0; impact ||= g.vy < -2; g.y = gy; g.vy = Math.abs(g.vy) * 0.35; g.vx *= 0.6; g.vz *= 0.6; }
  return impact;
}
export function predictGrenade(arc, origin, dir) {
  const g = launch(origin,dir);
  let count = 0;
  while (g.ticks) {
    const impact = advance(g);
    if (impact || g.ticks % 3 === 0) {
      const p = arc[count++] ??= {};
      p.x = g.x; p.y = g.y; p.z = g.z; p.bounce = impact;
    }
  }
  arc.length = count;
}
// The throw is validated with the live bouncing projectile solver. A
// blocked arc, a friend in the fall zone or losing sight cancels the windup.
const hand=new THREE.Vector3(),lob=new THREE.Vector3();
function lobAt(u,t,phase){
  const time=1.18+phase;
  const x=t.x+Math.max(-2,Math.min(2,t.vx*.479))-u.x;
  const z=t.z+Math.max(-2,Math.min(2,t.vz*.479))-u.z;
  hand.set(u.x,u.y+1.718,u.z);
  const flight=time+.518*(FUSE*TICK-time);
  lob.set(x/flight,(t.y+.12-hand.y)/time+9.5*time-4,z/flight);
  const speed=lob.length();if(speed>24.4)return;
  lob.normalize();
  const g=launch(hand,lob,Math.atan2(-x,-z),speed);
  const end={...g};
  while(end.ticks)advance(end);
  if(Math.hypot(end.x-u.x,end.z-u.z)<7||Math.hypot(end.x-t.x,end.y-t.y,end.z-t.z)>5.24)return;
  if(!lineOfSight(end.x,end.y+.22,end.z,t.x,t.y+.86,t.z))return;
  for(const m of G.squads[u.team])if(m!==u&&m.alive&&Math.hypot(m.x-end.x,m.z-end.z)<5.85)return;
  return g;
}
export function botGrenade(u,t){
  const ai=u.ai,squad=G.squads[u.team],now=G.t;
  if(u.team===0)return;
  if(ai.throwing){
    const q=ai.throwing,age=now-q.start;
    if(age>=.94||ai.reviving||ai.healT||!u.ground||u.down){ai.throwing=null;return;}
    if(age>=.531&&!q.sent){
      q.sent=true;
      if(!alive(q.target)||!lineOfSight(u.x,u.y+1.42,u.z,q.target.x,q.target.y+1.12,q.target.z))return;
      const g=lobAt(u,q.target,q.phase);
      if(!g)return;
      releaseFrag(u,g);ai.frags--;
      ai.fragAt=now+22;
      squad.fragAt=now+14;
      if(q.target.team===0)G.nextIncoming=now+8;
    }
    return;
  }
  if(!alive(t)||!ai.frags||now<ai.fragAt||now<squad.fragAt||ai.reload||ai.reviving||ai.healT||
     !u.ground||ai.slideT||now-u.lastHit<.34||u.shield<12||t.team===0&&now<G.nextIncoming)return;
  const range=Math.hypot(u.x-t.x,u.z-t.z);
  if(range<8.7||range>31.5||Math.abs(t.y-u.y)>5.8)return;
  ai.fragAt=now+1.64+Math.random()*1.83;
  const group=G.squads[t.team].some(m=>m!==t&&alive(m)&&Math.hypot(m.x-t.x,m.z-t.z)<5);
  if(Math.random()>(group?.69:t.speed>4?.24:.48))return;
  if(!lineOfSight(u.x,u.y+1.42,u.z,t.x,t.y+1.12,t.z))return;
  for(const phase of [.064,-.394,.412,-.614]){
    if(!lobAt(u,t,phase))continue;
    ai.throwing={target:t,start:now,phase};
    u.fireTimer=Math.max(u.fireTimer,1.16);
    squad.fragAt=now+2.9;
    if(t.team===0)G.nextIncoming=now+2;
    G.A?.pinPull(u);
    break;
  }
}
export function updateGrenades(dt) {
  for (let i = G.grenades.length - 1; i >= 0; i--) {
    const g = G.grenades[i];
    g.elapsed += dt;
    while (g.elapsed >= TICK && g.ticks) {
      if (advance(g)&&!g.cannon) G.A?.grenadeBounce(g);
      if(g.cannon){
        shellDir.set(g.x,g.y,g.z);
        G.FX.glow(shellDir,[5.47,1.97,.27],.184,.055);
        if(g.ticks%2===0)G.FX.trail(shellDir,[.537,.482,.401],.171,.341);
      }
      g.elapsed -= TICK;
    }
    if (g.mesh) { g.mesh.position.set(g.x, g.y, g.z); g.mesh.rotation.x += dt * 9; g.mesh.rotation.z += dt * 5; }
    if(g.ticks>0&&g.end&&g.owner.team!==0&&Math.hypot(g.end.x-G.player.x,g.end.z-G.player.z)<9.4){
      if(g.ticks<63&&!g.warn){g.warn=true;G.A?.fragWarning(g);}
      if(g.ticks<24&&!g.last){g.last=true;G.A?.fragWarning(g,true);}
    }
    if (!g.ticks) {
      explode(g);
      if (g.mesh) g.mesh.removeFromParent();
      G.grenades.splice(i, 1);
    }
  }
}
function explode(g) {
  G.FX?.explosion(_p.set(g.x, g.y, g.z));
  g.contact ||= pavedAt(g.x,g.z)?'cement':'sand';
  G.A?.explosion(g);
  const P = G.player;
  const dd = Math.hypot(P.x - g.x, P.y + 1 - g.y, P.z - g.z);
  if (dd < 20) P.shake = Math.max(P.shake, 0.05 * (1 - dd / 20));
  for (const u of G.units) {
    if (!u.alive || u.air) continue;
    const d = Math.hypot(u.x - g.x, u.y + 0.9 - g.y, u.z - g.z);
    if (d > 8) continue;
    if (!lineOfSight(g.x, g.y + 0.3, g.z, u.x, u.y + 1, u.z)) continue;
    if(u!==g.owner&&!enemies(u,g.owner))continue;
    const weight=(1-d/8)**.79,dx=u.x-g.x,dz=u.z-g.z;
    if(weight>.066){
      // A medic braces the patient. Keep concussion and health damage, but
      // don't split the pair with an impulse and lose an active rescue.
      if(!u.action||u.action.finish){
      const mag=Math.max(.36,Math.hypot(dx,dz));
      const brace=u===g.owner&&u.ground&&!u.down;
      const shove=(brace?(u.crouch?8.2:12.49):14.8)*weight;
      u.vx=u.vx*.47+dx/mag*shove;
      u.vz=u.vz*.47+dz/mag*shove;
      u.vy=Math.max(u.vy,(2.42+9.86*weight)*(brace?.874:1));
      u.ground=false;u.blastAt=G.t;u.impulse=weight;
      if(u.ai){u.ai.slideT=0;u.ai.throwing=null;u.ai.route=null;}
      }
      if(u===P){u.climb=null;u.slide=u.boost=0;u.adsOn=false;u.fovK+=3.6*weight;
        if(d<5.1){
          const deep=Math.min(1,(5.1-d)/3.8);
          u.concussionAt=G.t;u.concussion=deep;
          G.A?.concussion(deep);
        }}
    }
    if (u === g.owner) damage(u, Math.ceil((1 - d / 8) * 56), u, { self: true });
    else if (enemies(u, g.owner)) damage(u, Math.ceil((1 - d / 8) * 125),g.owner,{origin:g});
  }
  G.MAP.groundDamage.blast(g);
  G.fracture.blast(g);
}
