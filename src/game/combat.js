import {dropArms} from './supplies.js';
import {throwBody} from './impact.js';
import {cancelPair} from './interaction.js';
// Units, damage model, knockdowns/revives/eliminations, hitscan and grenades.
import * as THREE from 'three';
import {underFire,downCall,cleared,thanks,fragCall,updateCrown,focusCall} from './comms.js';
import { recordExchange } from './opposition.js';
import {poseHit} from './hitbody.js';
import {suitUp} from './ending.js';
import { G, toast, killfeed, banner } from './state.js';
import { weaponSlot, TIERS, tierOf, EVO, SQUAD_COLORS } from './defs.js';
import { pavedAt } from '../world/terrain.js';
import { raycast, hitInfo, lineOfSight, ground } from '../world/collision.js';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _b = new THREE.Box3();

export function makeUnit(o) {
  return {
    id: G.units.length, name: '?', team: 0, legend: 0, isPlayer: false,
    alive: true, down: false, downUntil: 0, recover: 0, noRevive: false, eliminated: false,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: false, height: 1.8,
    hp: 100, damagedAt: -10, armorCarry: 0, regenCarry: 0, returnAt: -9, returned: 0, personal: 0, verdict: null, shield: 50, shieldMax: 50, evo: 0, evoAt: -9, kills: 0, damage: 0, knocks: 0, assists: 0,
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

// Use the shared game clock. Storm damage delays regeneration without
// changing an AI's combat target or the player credited for a knock.
export function recoverVitals(dt) {
  for (const u of G.units) {
    if (!alive(u) || u.air || u.hp >= 100) continue;
    const span = Math.min(dt, G.t - u.damagedAt - 5);
    if (!(span > 0)) continue;
    const accrued = (u.regenCarry || 0) + span * (u.team === 0 && G.buffs.linkUntil > G.t ? 10 : 5);
    const hp = Math.floor(accrued + 1e-7);
    u.hp = Math.min(100, u.hp + hp);
    u.regenCarry = accrued - hp;
  }
}

function supplyArmor(u, credit, knock=false) {
  // Carry the fraction between pellets. Health, armour, and damage facts
  // stay integral. A full suit cannot bank charge for the next firefight.
  const available = u.shieldMax - u.shield;
  if (available <= 0) { u.armorCarry = 0; return 0; }
  credit += u.armorCarry || 0;
  const gain = Math.min(available, Math.floor(credit));
  u.armorCarry = gain === available ? 0 : credit - gain;
  if (!gain) return 0;
  u.shield += gain;
  u.bonusSum = (knock ? gain : 0) + (G.t - u.returnAt < .81 ? u.bonusSum||0 : 0);
  u.returned = gain + (G.t - u.returnAt < .81 ? u.returned : 0);
  u.returnAt = G.t;
  return gain;
}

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
  if (drop) u.armorCarry = 0;
  if (level === old) return;
  u.evoAt = G.t;
  if (u === G.player) {
    u.evoLoot = drop;
    G.A?.evolve(level);
  }
}

// A shove must be applied before a lethal hit copies motion to the body.
export function punchHit(u,t){
  const x=t.x-u.x,z=t.z-u.z,d=Math.hypot(x,z)||1;
  const point=new THREE.Vector3(t.x-x*.244/d,t.y+(t.down?.416:t.isPlayer?t.eye*.729:1.223),t.z-z*.244/d);
  const plate=t.shield>0;
  if(!damage(t,36,u,{point,impact:!t.isPlayer,punch:true}))return;
  G.A?.melee(true,u,plate);
  if(u.isPlayer){u.shake=.027;u.punchCam=.97;u.fistAt=G.t}
}

// --- damage ---
export function damage(t, amount, attacker, o = {}) {
  if (G.clinch || !t.alive || t.air || G.mode !== 'play') return 0;
  if (attacker && !enemies(attacker, t) && !o.self) return 0;
  // Storm ticks have no attacker. Damage still applies during both actions.
  // Only combat cancels a finish. Knock and elimination own hard stops.
  if(attacker&&t.action?.finish){
    const r=t.action;
    if(t===r.a&&attacker!==t){
      r.breaker=attacker;
      if(r.b===G.player&&!attacker.team&&o.impact)G.A?.coverShot(attacker);
    }
    cancelPair(t);
  }
  if(o.punch)throwBody(t,t.x-attacker.x,t.z-attacker.z,10.64,5.71,.667,true);
  amount = Math.max(1, Math.round(amount));
  const dealt=Math.min(amount,Math.max(0,t.hp)+(t.down?0:t.shield));
  if (!(dealt > 0)) return 0;
  t.damagedAt = G.t;
  t.regenCarry = 0;
  recordExchange(G,t,dealt,attacker);
  // Score from the target's state at impact. The hit that knocks still
  // counts, later hits on the bleed pool change neither totals nor replay.
  if (!t.down && attacker && enemies(attacker,t)) {
    attacker.damage += dealt;
    if (attacker === G.player) t.personal = (t.personal || 0) + dealt;
    if (alive(attacker)) {
      advanceArmor(attacker,dealt);
      if (!attacker.air) supplyArmor(attacker, dealt * (attacker.team === 0 && G.buffs.linkUntil > G.t ? .5 : .25));
    }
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
  // health remained. No excess overkill enters the floating hit readout.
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
  // Storm exposure must not erase the last attacker or trigger a dodge.
  if(attacker){t.lastHit=G.t;t.hitBy=attacker}
  const P = G.player;
  if (t === P && attacker) {
    P.guardHit = sh === amount;
    P.hurt = Math.min(1, P.hurt + 0.35 + amount / 60);
    P.shake = Math.max(P.shake, 0.01);
    G.dirHits.push({ a: Math.atan2(attacker.x - P.x, attacker.z - P.z), t: G.t + 1.0, start: G.t });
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
    // Downed hits keep the crosshair, audio and bleed bar. Only scored hits make numbers.
    const tierColor = t.down ? '#ff4a3a' : sh > 0 ? TIERS[tierOf(t.shieldMax)].color : o.head ? '#ffd04c' : '#ffffff';
    // Keep the strongest confirmation if a pellet fan hits several targets.
    const marker={t:G.t,color:o.head?'#ffd04c':tierColor,head:!!o.head,power,crack,range:Math.hypot(P.x-t.x,P.z-t.z,P.y-t.y)};
    if(G.hit.t!==G.t||(!G.hit.kill&&power>G.hit.power))G.hit=marker;
    if(!t.down){
      let num=G.dmgNums.find(d=>d.target===t&&G.t-d.t<1.05);
      if(!num){
        num={target:t,v:0,n:0,born:G.t,crack:-2};
        G.dmgNums.push(num);
      }
      num.v+=dealt;num.n++;num.head=!!o.head;num.t=G.t;
      num.fireNo=P.fireNo||0;num.faded=null;
      num.color=o.head?'#ffd260':tierColor;
      if(sh>0&&!t.shield){num.crack=G.t;num.armor=tierColor;}
      num.x = t.x; num.y = t.y + 2.08; num.z = t.z;
      if (G.dmgNums.length > 24) G.dmgNums.shift();
    }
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
  const item=!attacker?undefined:o.blade?5:o.punch?7:o.item??weaponSlot(attacker);
  if (!t.down) {
    // knock if any squadmate is still up
    const mates = G.squads[t.team].filter((u) => u !== t && u.alive && !u.down);
    if (mates.length && !t.noRevive) return knock(t, attacker, item), amount;
  }
  eliminate(t, attacker || t.knockedBy, false, item);
  return amount;
}

// A squad wipe promotes existing knocks. A target only advances the
// streak once per life, even if they bleed out after the next engagement.
function notify(t,kill,finish=false,bonus=0){
  const p=G.player,now=G.t,first=!t.verdict;
  if(first){
    p.chain=now-p.chainAt<4.5?p.chain+1:1;
    p.chainAt=now;t.verdict={n:p.chain,id:t.id,born:now};
  }
  const row=t.verdict;
  if(bonus)row.paid=p.bonusSum;
  const cue=first?Math.max(now,p.nextCue||0):Math.max(now,row.at);
  if(first)p.nextCue=Math.min(now+.22,cue+.084);
  Object.assign(row,{name:t.name,damage:Math.round(t.personal||0),at:cue,kill,finish,bonus,wipe:kill&&first&&!squadAlive(t.team)});
  p.receipts=[row,...(p.receipts||[]).filter(a=>a.id!==t.id&&now-a.at<2.65)]
    .sort((a,b)=>b.at-a.at||b.born-a.born||b.n-a.n).slice(0,3);
  p.summaryUntil=p.receipts[0].at+2.65;
  if(G.toast?.kind==='break'&&G.toast.text.includes(t.name))G.toast=null;
  if(first&&p.chain>1)G.A?.streak(p.chain,cue-now);
  if(kill)G.A?.kill(!squadAlive(t.team));
  else G.A?.knock(0,cue-now,bonus);
}

// Capture the lethal object at impact. Bleed-out and squad wipes may
// arrive after the attacker changed weapons or even respawned.
function feed(a,t,kind,item){
  t.knockRow=killfeed(a?a.name:'信号圈',t.name,a===G.player,kind,
    a?unitColor(a):'#ff8a3c',unitColor(t),item,kind==='kill'&&a===t.knockedBy?t.knockRow:null);
}
export function knock(t, attacker, item=attacker?weaponSlot(attacker):9) {
  if (!alive(t)) return;
  // Pay once on the standing-to-downed transition. Bleed-out, squad
  // cleanup and a direct elimination cannot enter this path again.
  const rival=attacker&&enemies(attacker,t);
  const bonus=rival&&alive(attacker)&&!attacker.air?supplyArmor(attacker,30,true):0;
  t.downItem=item;
  if(t.action)cancelPair(t);
  t.brawl=null;t.downAt=G.t;
  t.hitSide=(attacker?(t.x-attacker.x)*Math.cos(t.yaw)-(t.z-attacker.z)*Math.sin(t.yaw):Math.random()-.5)<0?-1:1;
  if(t.ai){
    t.ai.slideT=t.ai.reload=0;
    t.ai.reviving=t.ai.route=t.ai.throwing=null;
    t.ai.brain=0;
    t.height=1.05;
  }
  if(t.ride){G.A?.hoist(t,2);t.vy=Math.min(t.vy,1.5)}
  t.ride=t.reviver=null;t.down = true; t.hp = 100; t.shield = 0; t.downUntil = G.t + 30; t.recover = 0; t.knockedBy = attacker;
  if (rival) attacker.knocks = (attacker.knocks || 0) + 1;
  const P = G.player;
  feed(attacker,t,'knock',item);
  if (t === P) {
    P.ads = 0; P.adsOn = false; P.reload = -1; P.inspect = -1;
    P.crawl=P.drag=P.boost=0;P.downPing=-10;P.kneeContact=false;
    P.fireBuffer=P.jumpBuffer=P.slideInput=0;
    P.throwT=P.inspect=P.punch=-1;P.arc.length=0;
    P.grenade=P.throwPending=P.throwQueued=P.pendingPunch=false;
    P.intent=P.interact=P.deploy=P.climb=null;
    G.ui.wheel=null;
    G.toast=null;G.A?.knock(P.hitSide);
    banner('你已被击倒','爬到掩体后等待救援',1.42,'#e8452a');
  }
  downCall(t,attacker);
  if(attacker===P&&t!==P){
    if(!G.hit.dead||G.hit.t!==G.t)G.hit={t:G.t,kill:true,color:'#ffad57',power:1,range:Math.hypot(t.x-P.x,t.z-P.z)};
    notify(t,false,false,bonus);
  }
  // whole squad down -> eliminate all
  if(!squadAlive(t.team))eliminate(t,attacker);
}

function retire(t,killer,finish,item=t.down?t.downItem:killer?weaponSlot(killer):9) {
  if (!t.alive) return;
  if(t.action)cancelPair(t);
  t.reviver=null;t.recover=0;t.hp=t.shield=0;
  if(t.ai)t.ai.reviving=null;
  if(t.ride)G.A?.hoist(t,2);
  if(t===G.player&&!t.char&&!G.squads[0].some(u=>u!==t&&u.alive&&!u.down))t.char=suitUp(t);
  t.ride=null;t.alive = false; t.down = false; t.eliminated = true; t.deathT = G.t;
  if(killer&&killer!==t&&killer.team!==t.team){
    killer.kills++;
    killer.scored=++G.scoreOrder;
  }
  updateCrown();
  const P = G.player;
  feed(killer,t,'kill',item);
  if (killer === P && t !== P) {
    G.hit={t:G.t,color:'#ff4d39',kill:true,dead:true,power:1.15,
      range:G.hit.t===G.t?G.hit.range:Math.hypot(t.x-P.x,t.z-P.z)};
    notify(t,true,finish);
  }
  if (t.char) t.char.dead = true;
  G.spawnDeathBox?.(t);
  dropArms(t);
  t.shove=t.brawl=null;
}

export function eliminate(t,killer,finish=false,item) {
  if(!t.alive||G.clinch)return;
  const team=t.team;
  retire(t,killer,finish,finish?8:item);
  // Finish the entire squad before the result reads placings. The last
  // member can be killed without passing through knock().
  if(!squadAlive(team)){
    for(const m of G.squads[team])if(m.alive)retire(m,m.down?m.knockedBy:killer);
  }
  if(!squadAlive(0)){G.endMatch?.(false,killer,t);return}
  if(t===G.player){
    G.personalKiller=killer&&killer!==t?killer.name:"信号圈";
    G.watch={unit:null,at:G.t,yaw:0,pitch:-.195,angle:0};
    G.ping=G.banner=G.radio=G.toast=G.focus=null;
    G.ui.inv=G.ui.map=false;G.ui.wheel=null;
    G.A?.endSpeech();G.comms.queue=[];G.comms.next=G.t;
    G.A?.aim(false);G.A?.slide(false);
    for(const u of G.my)if(u.ai){u.ai.brain=0;u.ai.route=null}
  }
  cleared(killer,team);
  if(squadsLeft()===1&&G.mode==='play'){
    G.clinch={at:G.t,age:0};
    G.ui.map=G.ui.inv=false;G.ui.wheel=null;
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
  t.verdict=t.knockRow=null;t.personal=0;
  G.dmgNums=G.dmgNums.filter(d=>d.target!==t);
  t.damagedAt=G.t;t.regenCarry=t.armorCarry=0;t.returnAt=-9;
  t.reviver=null;t.revivedAt=G.t;t.down = false; t.hp = 52; t.shield = 15; t.recover = 0; t.knockedBy = null;t.downItem=null;
  if (t === G.player) { G.A?.revive(); toast('你已被扶起', 2); }
  thanks(t);
}

// --- hit volumes ---
export function rayUnit(o, d, u, maxDist) {
  if (!u.alive || u.air) return null;
  if(u.isPlayer&&u.action?.time>0)return poseHit(o,d,u,maxDist,G.drop.pilot);
  if(u.char&&!u.isPlayer)return poseHit(o,d,u,maxDist);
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
  const res = { box:hitInfo.box,face:hitInfo.box?.face,dist: wd, unit: null, head: false, point: new THREE.Vector3(), normal: hitInfo.normal.clone(), surface: hitInfo.terrain ? 'sand' : hitInfo.box ? (hitInfo.box.kind==='trunk'?'wood':hitInfo.box.kind === 'rock' ? 'rock' : hitInfo.box.frame?.mat==='steel'||['container','crate','loot','tower','metal','barrel','platform','bridge','tread','pole'].includes(hitInfo.box.kind) ? 'metal' : 'concrete') : null };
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
  const end=forecastShell(g,true);
  if(enemy){
    if(Math.hypot(u.x-end.x,u.z-end.z)<8.8)return false;
    const fly=g.eta*TICK;
    for(const m of G.squads[u.team])if(m!==u&&m.alive&&(
      Math.hypot(m.x-end.x,m.z-end.z)<7.76||
      Math.hypot(m.x+m.vx*fly-end.x,m.z+m.vz*fly-end.z)<7.76))return false;
    if(enemy!==true&&Math.hypot(end.x-enemy.x,end.z-enemy.z)>6.28)return false;
  }
  releaseFrag(u,g,end);
  G.A?.mortar(u===G.player?null:u);
  return true;
}
// A launcher's safety timeout is not its time to impact. Project from the
// current shell and recheck during flight as people and cover move.
function forecastShell(g,predict=false){
  const end={x:g.x,y:g.y,z:g.z,vx:g.vx,vy:g.vy,vz:g.vz,ticks:g.ticks,cannon:true,owner:g.owner,predict};
  let eta=0;
  while(end.ticks){advance(end);eta++}
  g.eta=eta;
  return end;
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
    if(age>=.94||ai.reviving||!u.ground||u.down){ai.throwing=null;return;}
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
  if(!alive(t)||!ai.frags||now<ai.fragAt||now<squad.fragAt||ai.reload||ai.reviving||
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
// Audio, HUD and damage look through exactly the same opening.
export function blastDistance(site,u){
  const d=Math.hypot(u.x-site.x,u.y+.9-site.y,u.z-site.z);
  return d<=11.1&&lineOfSight(site.x,site.y+.3,site.z,u.x,u.y+1,u.z)?d:Infinity;
}
export function updateGrenades(dt) {
  for (let i = G.grenades.length - 1; i >= 0; i--) {
    const g = G.grenades[i];
    g.elapsed += dt;
    while (g.elapsed >= TICK && g.ticks) {
      const px=g.x,py=g.y,pz=g.z;
      if (advance(g)&&!g.cannon) G.A?.grenadeBounce(g);
      if(g.cannon){
        if(g.ticks&&(--g.eta<=13||g.ticks%(g.eta<32?3:9)===0||g.ticks===149))g.end=forecastShell(g);
        shellDir.set(g.x,g.y,g.z);
        G.FX.glow(shellDir,[5.47,1.97,.27],.184,.055);
        G.FX.wake(g,px,py,pz);
      }
      g.elapsed -= TICK;
    }
    if (g.mesh) { g.mesh.position.set(g.x, g.y, g.z); g.mesh.rotation.x += dt * 9; g.mesh.rotation.z += dt * 5; }
    if(g.ticks>0&&!g.last&&g.end&&g.owner.team!==0&&G.player.alive){
      const ticks=g.eta??g.ticks;
      const late=ticks<(g.cannon?28:24);
      if((late||!g.cannon&&!g.warn&&ticks<63)&&blastDistance(g.end,G.player)<9.4){
        g.warn=true;g.last=late;G.A?.fragWarning(g,late);
      }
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
    const d=blastDistance(g,u);
    if(d>8)continue;
    if(u!==g.owner&&!enemies(u,g.owner))continue;
    const weight=(1-d/8)**.79,dx=u.x-g.x,dz=u.z-g.z;
    if(weight>.066){
      // A medic braces the patient. Keep concussion and health damage, but
      // don't split the pair with an impulse and lose an active rescue.
      if(!u.action||u.action.finish){
        const brace=u===g.owner&&u.ground&&!u.down;
        const shove=(brace?(u.crouch?8.2:12.49):14.8)*weight;
        throwBody(u,dx,dz,shove,(2.42+9.86*weight)*(brace?.874:1),weight);
        if(u===P&&u.shove&&weight>=.204)G.A?.ringEars(weight);
      }
      if(u===P){u.climb=null;u.slide=u.boost=0;u.adsOn=false;u.fovK+=3.6*weight;
        if(d<5.1){
          const deep=Math.min(1,(5.1-d)/3.8);
          u.concussionAt=G.t;u.concussion=deep;
          G.A?.concussion(deep);
        }}
    }
    if (u === g.owner) damage(u, Math.ceil((1 - d / 8) * 56), u, { self: true,item:g.cannon?4:6 });
    else if (enemies(u, g.owner)) damage(u, Math.ceil((1 - d / 8) * 125),g.owner,{origin:g,item:g.cannon?4:6});
  }
  G.MAP.groundDamage.blast(g);
  G.fracture.blast(g);
}
