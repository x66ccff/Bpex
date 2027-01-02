import {breakables} from './world/fracture.js';
import {recoveryCase} from './game/recovery.js';
import {podium} from './render/podium.js';
import { Portrait } from './render/portrait.js';
// Bpex — main bootstrap, lobby showcase, match lifecycle & frame loop.
import * as THREE from 'three';
import { Engine } from './render/engine.js';
import { SUN_DIR } from './render/config.js';
import { Audio } from './audio/audio.js';
import { buildMap } from './world/map.js';
import {Reel} from './game/reel.js';
import {beginFall,fallTitle,showReel,reelTitle} from './game/ending.js';
import {spectate} from './game/watch.js';
import {updatePairs,clearPairs} from './game/interaction.js';
import { revive,eliminate,updateRescues,recoverVitals } from './game/combat.js';
import { resetSupplies,updateSupplies } from './game/supplies.js';
import { resetComms, updateComms } from './game/comms.js';
import { newOpposition,updateOpposition } from './game/opposition.js';
import { buildNav, initBot, updateBot, freeSpot } from './game/ai.js';
import { ground, topAt, raycast, hitInfo, acousticWall } from './world/collision.js';

import { ViewModel } from './game/viewmodel.js';
import { CharacterFactory } from './game/character.js';
import { FX } from './game/fx.js';
import { G, toast, banner } from './game/state.js';
import { LEGENDS, equipped, ENEMY_NAMES } from './game/defs.js';
import { makeUnit, squadsLeft, updateGrenades } from './game/combat.js';
import { initPlayer,placeFlash,updateCamera,updatePlayer,placePing,betweenMags } from './game/player.js';
import { initDrop, updateDrop } from './game/drop.js';
import { initRing, updateRing } from './game/ring.js';
import { buildLoot, resetLoot, openLoot, spawnDeathBox, updateLoot, transfer } from './game/loot.js';
import { HUD } from './ui/hud.js';
import { UI } from './ui/menu.js';
import { settings, saveSettings } from './core/settings.js';
import { input, down, requestLock, exitLock, endFrame } from './core/input.js';

const viewCanvas = document.getElementById('view');
const hudCanvas = document.getElementById('hud');
const uiRoot = document.getElementById('ui');

let ui, portrait, grenProto = null, botPool = [];

function makeGrenadeMesh() {
  if (!grenProto) {
    // The same geometry leaves the glove and is visible in flight.
    grenProto=G.VM.gren.body.clone(true);
    grenProto.visible=true;
    grenProto.scale.setScalar(1.16);
  }
  return grenProto.clone();
}

function setMode(m) {
  if(G.mode==='fall'&&G.fall){G.fall.close();G.fall=null}
  if(G.mode==='reel'&&G.replay){
    G.replay.close(m==='end');G.replay=null;
  }
  if(m!=='end'&&G.still){G.still.dispose();G.still=null}
  if(m==='end'&&G.reel){G.reel.close();G.reel=null}
  if(G.mode==='victory')G.E.post.params.fade=0;
  G.mode = m;
  ui.setMode(m);
  if (m === 'menu') {
    G.reel?.close();G.reel=null;
    exitLock();
    G.E.drawVM = false;
    G.clinch=null;G.E.camera.zoom=1;G.E.camera.updateProjectionMatrix();
    resetSupplies();
    G.E.inLobby = true;
    if (G.ringMesh) G.ringMesh.visible = false;
    if (G.drop?.ship) G.drop.ship.visible = false;
    G.drop?.pilot?.setVisible(false);
    for (const u of G.units) if (u.char) u.char.setVisible(false);
    portrait.select(settings.hero | 0);
    G.A?.reset();
  } else if (m === 'play') {
    G.E.inLobby = false;
    G.ui.map = G.ui.inv = false;
    G.ui.wheel = null;
    if (!input.touch) requestLock(viewCanvas);
  } else if (m==='fall'||m==='reel'){
    G.E.inLobby=false;G.E.drawVM=false;
    exitLock();
  } else if (m==='victory'){
    G.E.inLobby=true;G.E.drawVM=false;
    exitLock();
  } else if (m === 'paused' || m === 'end') {
    G.A?.endSpeech();
    if(m==='end'){
      if(G.result?.win)G.A?.medal();
      ui.el('end').animate([{opacity:0},{opacity:1}],{duration:G.result?.win?796:468,easing:'ease-in-out'});
    }
    exitLock();
  }
}

// compile() does not issue the shadow pass. Draw the squad with both
// skeleton LODs into the existing HDR target while the loading card is up.
function primeSquad(E){
  const preview=E.camera.clone();
  E.updateSun();
  const at=E.sun.target.position;
  preview.position.copy(at).add(new THREE.Vector3(0,1.144,3.52));
  preview.rotation.set(0,0,0);
  const trio=[G.drop.pilot,G.my[1].char,G.my[2].char];
  const saved=trio.map((c,i)=>{
    const state=[c.root.position.clone(),c.root.visible,c.low.map(m=>[m.visible,m.castShadow])];
    c.root.position.copy(at);c.root.position.x+=(i-1)*1.05;
    c.setVisible(true);
    for(const m of c.low){m.visible=true;m.castShadow=!m.material.isMeshBasicMaterial}
    return state;
  });
  // Exercise both opaque and blended armor while the loading card
  // is up. A late program change would stall the first close elimination.
  const fade={ink:.53};
  transfer(fade,trio[1].root);
  E.renderer.clear(true,true,false);
  E.renderer.render(E.scene,preview);
  fade.restore();
  trio.forEach((c,i)=>{
    const [pos,visible,parts]=saved[i];
    c.root.position.copy(pos);c.setVisible(visible);
    c.low.forEach((m,j)=>{[m.visible,m.castShadow]=parts[j]});
  });
}

function startMatch() {
  if(G.mode==='loading'||G.mode==='play')return;
  G.E.inLobby=false;
  G.A.init();
  G.A.reset();
  G.A.board();
  setMode('loading');
  ui.setProgress(0.4, '正在集结 20 支小队 · 准备登机...');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setupMatch();
    // Load the skinned character material under world lighting before the first drop.
    const E = G.E;
    E.renderer.setRenderTarget(E.post.scene);
    E.renderer.compile(G.drop.pilot.root, E.camera, E.scene);
    if(!E.packed){
      E.renderer.compile(recoveryCase(E.M,1).mesh,E.camera,E.scene);
      primeSquad(E);
      E.packed=true;
    }
    G.VM.visible=true;
    G.VM.update(.016,{gun:0,ammo:30,cap:30,grounded:true,lookDX:0,lookDY:0,strafe:0,nearWall:0,time:0});
    E.renderer.render(E.vmScene,E.vmCamera);
    G.VM.visible=false;
    E.renderer.setRenderTarget(null);
    ui.setProgress(1, '进入赤砂峡谷');
    setMode('play');
    G.A.matchStart();
    banner('赤砂峡谷', '20 支小队 · 60 人 · 跳伞指挥官', 2.8, '#e8452a');
  }));
}

function setupMatch() {
  G.t=0;G.clinch=null;G.personalKiller=G.watch=G.pair=null;G.actions=[];G.restoreView=false; resetComms();
  G.legend = settings.hero | 0;
  G.difficulty = settings.difficulty | 0;
  G.opposition=newOpposition(G.difficulty);
  G.units = []; G.bots = []; G.squads = []; G.my = [];
  G.ping = null; G.toast = null; G.radio = null; G.banner = null;
  G.killfeed = []; G.dmgNums = []; G.dirHits = [];
  G.hit = { t: -9, color: '#fff', kill: false, head: false };
  G.reveal = { scanUntil: -1, ultUntil: -1, scanned: new Set() };
  G.buffs = { speedUntil: -1, linkUntil: -1 };
  G.ui = { map: false, inv: false, wheel: null, cursor: { x: 0, y: 0 } };
  G.reel?.close();G.reel=new Reel(G);
  G.result = null;
  for (const g of G.grenades) g.mesh?.removeFromParent();
  G.grenades = [];G.nextIncoming=12;
  resetLoot();resetSupplies();
  G.MAP.groundDamage.reset();
  G.fracture.reset();
  G.FX.reset();
  G.A.indoors = false; G.A.reflectors = null; G.A.roomMix=0; G.A.front=G.A.headroom=12;

  G.VM.setLegend(G.legend);

  // Player + 2 AI teammates (Squad 0)
  const P = makeUnit({ name: LEGENDS[G.legend].name, team: 0, legend: G.legend, isPlayer: true });
  initPlayer(P);
  G.player = P;
  G.units.push(P);

  const sq0 = [P];
  let poolIdx = 0;
  const takeChar = (legend, palette, ally) => {
    let c = botPool[poolIdx];
    if (c && (c._legend !== legend || c._palette !== palette || c._ally !== ally)) {
      c.root.removeFromParent();
      c.dispose?.();
      c = null;
    }
    if (!c) {
      c = G.CF.create({legend,palette,ally,muzzleFlash:false});
      c._legend = legend; c._palette = palette; c._ally = ally;
      G.E.scene.add(c.root);
      botPool[poolIdx] = c;
    }
    poolIdx++;
    c.dead = false; c.deadT = -1;
    return c;
  };

  for (let k = 1; k <= 2; k++) {
    const leg = (G.legend + k) % 3;
    const u = makeUnit({ name: LEGENDS[leg].name, team: 0, legend: leg });
    initBot(u);
    u.char = takeChar(leg, leg, true);
    G.units.push(u); G.bots.push(u); sq0.push(u);
  }
  G.squads.push(sq0); G.my = sq0;

  // Keep adjacent jumpers from reserving the same landing spot.
  const reserved=[];
  for (let s = 1; s < 20; s++) {
    let cx, cz;
    if (s <= 12) {
      const landing=G.MAP.spawnSquads[s-1];
      cx=landing.x;cz=landing.z;
    } else {
      const a = ((s - 13) * Math.PI * 2) / 7 + Math.random() * 0.45;
      const r = 32 + Math.random() * 38;
      cx = Math.sin(a) * r; cz = Math.cos(a) * r;
    }
    const sq = [];
    const pal = (s - 1) % 8;
    for (let m = 0; m < 3; m++) {
      const leg = (s + m) % 3;
      const nm = `${ENEMY_NAMES[(s * 3 + m) % ENEMY_NAMES.length]}·${String(s).padStart(2, '0')}`;
      const u = makeUnit({ name: nm, team: s, legend: leg });
      initBot(u);
      u.goal = freeSpot(cx + (Math.random() - 0.5) * 14, cz + (Math.random() - 0.5) * 14,reserved);
      reserved.push(u.goal);
      u.char = takeChar(leg, pal, false);
      G.units.push(u); G.bots.push(u); sq.push(u);
    }
    // A different role in each trio. Kept for the whole match.
    sq[Math.floor(Math.random()*sq.length)].ai.prefersFinish=true;
    G.squads.push(sq);
  }

  initRing();
  initDrop();
  settings.matches = (settings.matches || 0) + 1;
  saveSettings();
}

function endMatch(win, killer, victim) {
  if(G.mode!=='play'||G.clinch&&!win)return;
  G.E.camera.zoom=1;G.E.camera.updateProjectionMatrix();
  const decided=G.clinch?.at??G.t;
  G.clinch=null;
  clearPairs();
  const P = G.player;
  const rank = win ? 1 : Math.min(20, squadsLeft() + (G.my.some((u) => u.alive) ? 0 : 1));
  if (win) settings.wins = (settings.wins || 0) + 1;
  settings.best = Math.max(settings.best || 0, P.kills);
  saveSettings();
  G.result = { win, rank, killer: G.personalKiller||(killer && killer !== P ? killer.name : null), squadKiller:killer?.name, kills: P.kills, knocks: P.knocks || 0, damage: P.damage, time: decided, squad: G.my };
  G.A?.reset();G.E.drawVM=false;
  ui.showEnd(G.result);
  if(win){
    if(!G.reel?.finish()){G.reel?.close();G.reel=null}
    celebrate();
  }else{
    G.reel?.close();G.reel=null;
    G.fall=beginFall(victim);setMode('fall');
  }
}
function highlight(){
  G.E.post.params.fade=0;
  if(!G.reel)return setMode('end');
  G.replay=showReel(G.reel);
  setMode('reel');
}
function celebrate(){
  G.celebrate=0;setMode('victory');G.A?.victory();
}

function handleVMEvents(events) {
  const P = G.player, A = G.A;
  if (!A || !events || !events.length) return;
  const kind = P.gun===0?'ar':P.ordnance?'rail':'sg';
  for (const ev of events) {
    if (ev === 'magOut') A.reload(kind, 'out');
    else if (ev === 'magIn') A.reload(kind, 'in');
    else if (ev === 'bolt') A.reload(kind, 'bolt');
    else if (ev === 'shell') A.reload(kind, 'shell');
    else if(ev==='chamber')A.reload(kind,'pump');
  }
}

function updatePost(dt) {
  const P = G.player, pp = G.E.post.params;
  if (G.mode !== 'play' || !P) {
    pp.tactical=pp.ultimate=null;pp.surge=0;
    pp.shock=0; pp.damage = pp.lowHealth = pp.ads = pp.flash = pp.outside = pp.boost = pp.scan = pp.down = 0;
    return;
  }
  if(G.watch){pp.tactical=pp.ultimate=null;pp.shock=pp.damage=pp.lowHealth=pp.ads=pp.flash=pp.outside=pp.boost=pp.down=pp.scan=pp.surge=0;return}
  const age=G.t-(P.concussionAt??-10);
  pp.shock=age<2.42?(P.concussion||0)*Math.min(1,age*18)*Math.max(0,1-age/2.42)**1.62:0;
  pp.damage = Math.min(1, P.hurt || 0);
  pp.guard = P.guardHit?1:0;
  pp.lowHealth = P.alive && !P.down && P.hp < 35 ? (35 - P.hp) / 35 : 0;
  pp.ads = P.ads || 0;
  pp.flash = P.fired ? (P.gun?.056:.035) : Math.max(0, pp.flash - dt * 1.16);
  if(G.clinch)pp.flash=Math.max(pp.flash,.173*THREE.MathUtils.smoothstep(G.clinch.age,.895,1));
  pp.outside = P.outside ? 1 : 0;
  pp.boost = Math.min(1,(P.boost||0)*4.5+.47*(P.cut?.surge||0));
  pp.scan = G.reveal.scanUntil > G.t || G.reveal.ultUntil > G.t ? 1 : 0;
  pp.down = P.down ? 1 : 0;
  pp.matchTime=G.t;pp.legend=G.legend;
  pp.surge=G.buffs.speedUntil>G.t?Math.min(1,Math.max(0,P.speed-7)*.17):0;
  pp.tactical=P.tacticalWave;pp.ultimate=P.ultimateWave;
}

const up=new THREE.Vector3(0,1,0), right=new THREE.Vector3();
function updateAudio(dt) {
  const A = G.A, P = G.player;
  if (!A) return;
  const dive=(G.mode==='play'||G.mode==='paused')&&G.drop?.phase==='dive';
  const key=(G.mode==='menu'||G.mode==='loading')?'sundown':G.mode==='victory'?'crown':dive?'freefall':null;
  A.soundtrack(key,settings.music,G.mode==='loading'?.54:G.mode==='paused'?.12:G.mode==='menu'&&ui.isDialogOpen()?.43:
    dive&&(G.drop?.ready||G.radio?.voiceUntil>G.t)?.41:1);
  if (G.mode === 'play' && P) {
    const ear=G.E.camera;A.setListener(ear.position.x,ear.position.y,ear.position.z,ear.rotation.y);
    if (!P.air && G.t >= (P.probeAt || 0)) {
      P.probeAt=G.t+.092;
      const pos=G.E.camera.position;
      A.headroom=raycast(pos,up,12,{terrain:false});
      const ceiling=A.headroom<12;
      right.set(-Math.sin(P.yaw),.016,-Math.cos(P.yaw)).normalize();
      A.front=raycast(pos,right,12,{terrain:false});
      let walls=0;
      const lanes=A.reflectors||(A.reflectors=[{},{}]);
      const reach=ceiling?15:48;
      for(let i=0;i<2;i++) {
        const lane=lanes[i],side=i?1:-1;
        let closest=reach;
        lane.hard=false;
        for(const angle of [.28,1.07,1.72,2.31]) {
          const phi=P.yaw-angle*side;
          right.set(-Math.sin(phi),.022,-Math.cos(phi)).normalize();
          const dist=raycast(pos,right,reach,{terrain:false});
          if(dist<11)walls++;
          if(dist<closest){
            closest=dist;
            lane.pan=side*Math.sin(angle)*.93;
            lane.hard=['container','tower','crate','roof','wall'].includes(hitInfo.box?.kind);
          }
        }
        lane.dist=closest;
        lane.hit=closest<reach;
      }
      A.roomMix=ceiling?Math.min(.986,.394+.079*walls):.014*walls;
      A.indoors=ceiling&&walls>=3;
    }
    A.setWind(P.air ? .2 : A.indoors ? .11 : .42);
    A.setLowHealth(!G.watch&&P.alive?P.down?.227+.49*Math.max(1-P.hp*.01,1-(P.downUntil-G.t)/30):Math.max(0,1-P.hp/35):0);
    const inCombat = P.outside || G.t - (P.lastHit || -9) < 6 || G.t - (P.lastShotT || -9) < 6;
    A.setCombatMusic(P.air ? 0 : inCombat ? 0.7 : 0.15);
  } else {
    A.setWind(G.mode==='menu'?.119:0);
    A.setCombatMusic(0);
    A.setRingBuzz(0);A.setLowHealth(0);
  }
  A.update(dt);
}

async function boot() {
  ui = new UI(uiRoot, {
    onLegend: (i) => { if (G.mode === 'menu') portrait.select(i); G.VM?.setLegend(i); },
    onQuality: () => { G.E?.resize(); },
    onAudio: () => { G.A?.setVolume(settings.volume); G.A?.setEnabled(settings.sound); },
    onStart: () => startMatch(),
    onSkip: () => {if(G.mode==='victory')setMode('end')},
    onResume: () => setMode('play'),
    onHome: () => setMode('menu'),
  });
  ui.setMode('boot');
  ui.setProgress(0.08, '初始化渲染引擎与 HDR 光照管线...');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const E = (G.E = new Engine(viewCanvas, settings));
  G.A = new Audio();
  G.A.blocked = acousticWall;
  G.A.setVolume(settings.volume);
  G.A.setEnabled(settings.sound);
  G.FX = new FX(E.scene);
  G.HUD = new HUD(hudCanvas);

  ui.setProgress(0.2, '程序化生成赤砂峡谷地形、建筑与自然地貌...');
  await new Promise((r) => setTimeout(r, 16));
  G.MAP = buildMap(E, (p) => ui.setProgress(0.2 + p * 0.45));

  E.sunOccluded = (pos) => raycast(pos, SUN_DIR, 260) < 258;
  G.groundAt = ground;
  G.spawnDeathBox = spawnDeathBox;
  G.openLoot = openLoot;
  G.endMatch = endMatch;
  G.makeGrenadeMesh = makeGrenadeMesh;
  G.mapPing = () => {
    const w = G.ui.mapCursorWorld;
    if (!w) return;
    const r = Math.hypot(w.x, w.z);
    const k = r > 167 ? 167 / r : 1;
    placePing(G.player, 0, new THREE.Vector3(w.x * k, topAt(w.x * k, w.z * k), w.z * k));
  };

  ui.setProgress(0.7, '烘焙导航网格与战术地图...');
  await new Promise((r) => setTimeout(r, 16));
  buildLoot(G.MAP.loot);
  buildNav();
  G.fracture=breakables(G);
  G.HUD.captureMap(E);

  ui.setProgress(0.84, '装配第一人称武器与传奇角色骨骼...');
  await new Promise((r) => setTimeout(r, 16));
  G.VM = new ViewModel(E);
  G.VM.forge();
  G.VM.launcher(G.VM.guns[1]);
  for(const gun of G.VM.guns)G.VM.fitOrdnance(gun);
  G.CF = new CharacterFactory(E,G.VM);
  // Prime weapon shaders in the same HDR target as the first frame after landing.
  E.renderer.setRenderTarget(E.post.scene);
  G.VM.blade.visible=true;
  E.renderer.compile(E.vmScene,E.vmCamera);
  G.VM.blade.visible=false;
  E.renderer.render(E.vmScene,E.vmCamera);
  E.renderer.setRenderTarget(null);
  portrait = new Portrait(E, G.CF);
  G.HUD.faces=portrait.thumbnails(E);

  // Input hooks
  input.onKey = (code, pressed) => {
    if (!pressed) return;
    if(G.mode==='reel'){
      if(G.replay.age>.44&&['Enter','Space','Escape'].includes(code))setMode('end');
      return;
    }
    if(G.mode==='fall'){
      if(G.fall.age>.88&&['Enter','Space','Escape'].includes(code))setMode('end');
      return;
    }
    if(G.mode==='victory'){
      if(G.celebrate>.41&&['Enter','Space','Escape'].includes(code))code==='Space'?highlight():setMode('end');
      return;
    }
    if (code === 'Escape') {
      if (ui.isDialogOpen()) { ui.closeDialog(); return; }
      if (G.mode === 'play') {
        if (G.ui.map || G.ui.inv) { G.ui.map = G.ui.inv = false; return; }
        setMode('paused');
      } else if (G.mode === 'paused') setMode('play');
    } else if (code === 'Enter') {
      if (G.mode === 'paused' && !ui.isDialogOpen()) setMode('play');
    } else if (code === 'KeyM' && G.mode === 'play') {
      G.ui.map = !G.ui.map; if (G.ui.map) { G.ui.inv = false; G.ui.cursor.x = G.ui.cursor.y = 0; }
    } else if (code === 'Tab' && G.mode === 'play' && !G.watch && !G.drop?.phase) {
      G.ui.inv = !G.ui.inv; if (G.ui.inv) G.ui.map = false;
    }
  };
  input.onLock = (locked) => {
    if (!locked && G.mode === 'play' && !input.touch && !window.__noAutoPause) setMode('paused');
  };
  viewCanvas.addEventListener('mousedown', () => {
    G.A?.init();
    if (G.mode === 'play' && !input.locked && !input.touch) requestLock(viewCanvas);
  });

  ui.setProgress(1, '就绪');
  setMode('menu');
  if(settings.sound)G.A.init();
  const wake=e=>{
    if(G.mode==='menu'&&settings.sound&&!e.target?.closest?.('#track'))G.A.init();
  };
  document.addEventListener('pointerdown',wake,{passive:true});
  document.addEventListener('keydown',wake,{passive:true});
  if(G.A.ctx)G.A.ctx.addEventListener('statechange',()=>ui.trackInfo());
  ui.trackInfo();

  // Debug / test hooks
  window.__G = G;
  window.__start = startMatch;
  window.__forceLand = () => {
    if (!G.drop || !G.player) return;
    const P = G.player;
    G.drop.pilot?.setVisible(false);
    P.air = false; P.landed = true; P.ground = true;
    P.x = 0; P.z = 24; P.y = topAt(0, 24); P.yaw = 0; P.pitch = -0.02;
    G.drop.phase = ''; G.banner = null;
    G.my.forEach((u, i) => { if (u !== P) { u.air = false; u.x = (i === 1 ? 3 : -3); u.z = 20; u.y = topAt(u.x, u.z); u.char?.setVisible(true); } });
    for (const u of G.bots) if (u.team !== 0 && u.goal) { u.air = false; u.x = u.goal.x; u.z = u.goal.z; u.y = topAt(u.x, u.z); }
  };

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed=Math.max(.0001,(now-last)/1000);
    let dt=Math.min(.05,elapsed);
    last=now;
    // One second of unscaled foreground time. The actual shot, death,
    // debris, chamber and camera all keep running on the same slow clock.
    const final=G.mode==='play'&&G.clinch;
    if(final){
      final.age+=elapsed;
      if(final.age>=1-1e-6){
        endMatch(true);
        dt=0;
      }else dt*=.115+.622*THREE.MathUtils.smoothstep(final.age,.085,.916);
    }
    if(G.mode==='fall'){
      const f=G.fall;
      f.age+=elapsed;
      if(f.age>=4-1e-6)setMode('end');
      else dt*=.018+.407*(1-THREE.MathUtils.smoothstep(f.age,1,1.556));
    }
    if(G.mode==='reel'){
      const f=G.replay;
      if(!final)f.age+=elapsed;
      if(f.age>=f.finish-1e-6){setMode('end');dt=0}
      else if(f.still)dt=0;
    }
    if(G.still)dt=0;
    G.rt += dt; G.dt = dt;

    // world ambience animations
    for (const r of G.MAP.rotors) r.rotation.z += dt * 0.32;
    for (const m of G.MAP.windMats) m.userData.wind.uTime.value = G.rt;

    if (G.mode === 'menu') {
      portrait.update(dt, G.rt);
    } else if(G.mode==='fall'){
      G.t+=dt;
      // The last shot, moving rubble and the fallen squad stay in sync.
      // No damage, scoring, navigation or respawns after the result.
      G.fracture.tick(dt);
      updateLoot(dt);
      G.FX.update(dt,G.bots,E.camera.position,G.MAP.vents);
    } else if(G.mode==='victory'){
      // Keep the rigs on the same clock as the CSS title and fanfare.
      const from=G.celebrate;
      if(!final)G.celebrate+=elapsed;
      G.A?.ceremony(from,G.celebrate);
      podium(portrait,G.result,G.celebrate,dt);
      E.post.params.fade=THREE.MathUtils.smoothstep(G.celebrate,6.47,6.87);
      if(G.celebrate>=6.87-1e-6)highlight();
    } else if (G.mode === 'play') {
      G.t += dt;
      const P = G.player;
      // During a forced turn the visible ear can face away from input yaw.
      if(P.action||P.rejoin||G.watch){
        const ear=E.camera;
        G.A.setListener(ear.position.x,ear.position.y,ear.position.z,ear.rotation.y);
      }else G.A.setListener(P.x,P.y+P.eye,P.z,P.yaw);
      P.fired = false;
      if(!G.clinch)recoverVitals(dt);
      updatePlayer(dt);
      updateDrop(dt);
      E.updateInterior(G.MAP.rooms,dt);
      updateOpposition(G,dt);
      for (const b of G.bots) updateBot(b, dt);
      updateGrenades(dt);
      G.fracture.tick(dt);
      updateLoot(dt);
      if(!G.clinch){
        updateSupplies(dt);
        updateRing(dt);
        updateRescues();
      }
      if(G.actions.length)updatePairs(dt,revive,eliminate);
      if(G.restoreView){
        G.restoreView=false;
        if(P.alive&&!P.air&&!P.action){P.eye=P.down?.62:1.65;updateCamera(P,dt)}
      }
      spectate(dt);
      if(!G.clinch)updateComms();

      // ViewModel
      // Bring the actual equipped weapon back as the hand lets go.
      // A shot on the first free frame already has a seated stock.
      const ready=P.action&&(!P.action.finish||P.action.a===P)&&P.action.time>P.action.span-.268;
      const showVM=G.mode==='play'&&P.alive&&(ready||!P.action&&!P.down&&(!P.air||G.drop?.ready));
      if(ready){
        if(!P.action.handOff&&!P.holster){
          G.VM.letGo(G.drop.pilot,E.camera);
          P.action.handOff=true;
        }
        G.drop.pilot.setVisible(false);
      }
      const crawling=G.mode==='play'&&P.alive&&P.down&&!P.action&&!P.air;
      E.drawVM=showVM||crawling;
      G.VM.visible=showVM;
      G.VM.crawl(crawling?P:null,dt,G.t);
      if (showVM) {
        const W = equipped(P);
        const crouch = down('ControlLeft') || P.crouchT;
        const sprint = P.slide<=0 && !P.fired && G.rt-P.lastFire>.25 && (down('ShiftLeft') || down('ShiftRight') || input.touch) && P.speed > 7 && !P.adsOn && !crouch;
        const ev = G.VM.update(dt, {
          gun:P.gun, brace:P.air?G.drop.viewAlt:0,flare:P.air?THREE.MathUtils.smoothstep(G.drop.viewAlt,0,3.72):0,ordnance:P.ordnance, kit:P.kit,cut:P.cut,cast:P.cast, ads:P.ads, speed: P.speed, vertical:P.vy, sprint, grounded: P.ground, crouch,
          slide: P.slide > 0 ? Math.min(1, P.slide / 0.79) : 0, step: P.step,
          strafe:P.strafe, nearWall:P.nearWall, cable:P.ride, mantle:P.climb?.w||0,climb:P.climb,shove:P.shove,
          lookDX: P.lookDX, lookDY: P.lookDY, fired: P.fired, contact:G.t-G.hit.t, kick: P.kick, returnAngle:P.pitchReturn,
          mode: P.semi ? 'semi' : 'auto',
          reload: P.reload >= 0 ? 1 - P.reload / P.reloadTotal : -1,
          swap: P.swap,
          inspect: P.inspect, punch: P.punch,
          reseat:ready&&!P.holster?(P.action.span-P.action.time)/.268:null,
          assist:P.interact?.kind==='revive'&&!P.reviving&&P.pitch<-.21&&P.fireT<=0,
          grenade: P.grenade, frags:P.frags, throwT: P.throwT,
          ammo: P.ammo[P.gun], magOut:betweenMags(P), cap: W.cap, land: P.land, holster: P.holster, time: G.t, choke: P.choke || 0,
        });
        handleVMEvents(ev);
      }
    }

    // Cosmetic kick comes after the weapon, grenade arc and hit ray have
    // used the aim camera. Input yaw/pitch and recoil recovery are untouched.
    if(G.mode==='play'&&G.player){
      const p=G.player,t=G.t-(p.helmetAt??-9);
      if(!G.watch&&p.cut){
        const c=p.cut,u=c.age,h=c.side;
        const press=Math.sin(Math.min(1,u/.289)*Math.PI);
        const j=G.t-(c.strike??c.solid??-4),v=Math.exp(-15*j);
        const kick=(Math.sin(j*75+.89)+.29*Math.sin(j*158))*v;
        E.camera.rotateX(.031*kick-.009*press);
        E.camera.rotateZ(h*(.047*kick+.042*press*Math.cos(u*12.5)));
        E.camera.rotateY(h*(.018*kick+.021*press*Math.cos(u*12.5)));
        E.camera.updateMatrixWorld();
      }
      if(!G.watch&&t<.42){
        const kick=Math.exp(-10.6*t)*(Math.sin(33*t)+.236*Math.cos(71*t));
        E.camera.rotateX(.047*kick);
        E.camera.rotateY(.021*kick*p.helmetSide);
        E.camera.rotateZ(.073*p.helmetSide*Math.exp(-11.2*t)*Math.sin(25*t+.33));
        E.camera.updateMatrixWorld();
      }
      if(G.clinch){
        const cam=E.camera;
        cam.zoom=1+.077*THREE.MathUtils.smoothstep(G.clinch.age,.049,1);
        cam.updateProjectionMatrix();
      }
      if(p.flashOrigin)placeFlash(p);
      G.FX.update(dt, G.bots, E.camera.position, G.MAP.vents);
      if(E.drawVM&&G.VM.visible&&G.VM.blade.visible&&G.VM.rig.visible){
        const slot=G.FX.lights.find(o=>o.t<=0);
        if(slot){
          const l=slot.l;l.color.setHex(0xff0919);l.distance=2.36;
          l.position.set(0,.486,0).applyMatrix4(G.VM.blade.matrixWorld).applyMatrix4(E.camera.matrixWorld);
          l.intensity=1.067+.941*(p.cut?.surge||0);
        }
      }
    }

    updatePost(dt);
    if(G.mode==='fall')G.fall.update();
    if(G.mode==='reel')G.replay.update(dt);
    updateAudio(dt);
    E.render(dt);
    G.HUD.draw();
    if(G.mode==='fall')fallTitle();
    if(G.mode==='reel')reelTitle();
    if(G.mode==='play'&&!document.hidden)G.reel?.sample(elapsed);
    endFrame();
  }
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('ltip');
  if (el) el.textContent = '启动失败：' + e.message;
});
