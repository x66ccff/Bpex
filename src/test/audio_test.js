// Audio test bench: buttons for every sound + continuous-layer sliders + offline self-test.
// Build: node build.mjs --entry src/test/audio_test.js --out test_audio.html
import { Audio } from '../audio/audio.js';
import { WEAPONS } from '../game/defs.js';

const A = new Audio();
window.A = A;

const ui = document.getElementById('ui');
const css = document.createElement('style');
css.textContent = `
#view,#hud,#load{display:none}
#ui{pointer-events:auto;position:fixed;inset:0;overflow:auto;padding:14px 18px;color:#d8dde3;font:13px/1.4 system-ui,sans-serif;background:#0b0d10;z-index:10}
#ui h1{font-size:18px;margin:0 0 8px;color:#ff4a3d;letter-spacing:.05em}
#ui h2{font-size:12px;margin:14px 0 6px;color:#8a97a6;text-transform:uppercase;letter-spacing:.12em}
#ui button{background:#1a2027;color:#e6e9ec;border:1px solid #2c3540;border-radius:4px;padding:5px 9px;margin:2px;cursor:pointer;font:12px system-ui}
#ui button:hover{background:#26303a;border-color:#ff4a3d}
#ui .row{display:flex;flex-wrap:wrap;align-items:center}
#ui label{display:inline-flex;align-items:center;gap:6px;margin:3px 14px 3px 0;min-width:220px}
#ui input[type=range]{width:120px}
#ui pre{background:#11161b;border:1px solid #222a33;padding:8px;font:12px ui-monospace,monospace;white-space:pre-wrap;max-height:300px;overflow:auto}
#init{background:#ff4a3d!important;color:#000!important;font-weight:700}
`;
document.head.appendChild(css);

const el = (tag, props = {}, parent = ui) => { const e = Object.assign(document.createElement(tag), props); parent.appendChild(e); return e; };
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); out.textContent = s + '\n' + out.textContent; };

el('h1', { textContent: 'BPEX   /   射击与声音实验室' });
const top = el('div', { className: 'row' });
el('button', { id: 'init', textContent: '开启声音', onclick: () => { A.init().then(() => log('bank ready', A.stats())); log('init', A.ctx?.state); } }, top);
el('button', { id: 'selftest', textContent: '离线自测', onclick: async () => log('selfTest', await A.selfTest()) }, top);
el('button', { textContent: 'Stats', onclick: () => log(A.stats()) }, top);
const vol = el('label', { innerHTML: 'Volume <input type=range min=0 max=1 step=.01 value=.8>' }, top);
vol.querySelector('input').oninput = (e) => A.setVolume(+e.target.value);
const en = el('label', { innerHTML: '<input type=checkbox checked> enabled' }, top);
en.querySelector('input').onchange = (e) => A.setEnabled(e.target.checked);
const yawL = el('label', { innerHTML: 'Listener yaw <input type=range min=-3.14 max=3.14 step=.01 value=0> <span>0°</span>' }, top);
yawL.querySelector('input').oninput = (e) => { yaw = +e.target.value; yawL.querySelector('span').textContent = Math.round((yaw * 180) / Math.PI) + '°'; };
let yaw = 0;

// position helper: angle 0 = straight ahead (-Z), positive = to the left (like yaw)
const at = (dist, deg = 0) => { const a = (deg * Math.PI) / 180 + yaw; return { x: -Math.sin(a) * dist, y: 1.6, z: -Math.cos(a) * dist }; };

// Sequences use the same calls, weapon cadence and hit aggregation as play.
let serial=0;
const line=(events,ms,step)=>{
  const id=++serial;
  events.forEach((event,i)=>setTimeout(()=>{
    if(serial===id)step(event,i);
  },ms*i));
};
const rifle=pattern=>line([...pattern],1000*WEAPONS[0].delay,(event,i)=>{
  A.gunshot('ar',null,'concrete',29-i);
  if(event!=='-')A.hit(event==='s'||event==='x'?'shield':event==='h'?'head':'body');
  if(event==='x')A.shieldBreak();
  if(event==='k')A.knock();
});
function shotgun(type,coverage=1,crack=false,result=0){
  A.gunshot('sg',null,'metal',7);
  if(type)A.hit(type,coverage);
  if(crack)A.shieldBreak();
  if(result===1)A.knock();
  if(result>1)A.kill(result===3);
}
const labels=['仅命中','击倒','淘汰','灭队'];
const groups = {
  '实战听辨  /  六连发': [
    ['打空',()=>rifle('------')],['全中',()=>rifle('bbbbbb')],
    ['中间三发命中',()=>rifle('--bbb-')],['先甲后肉',()=>rifle('ssxb-b')],
    ['碎甲后击倒',()=>rifle('ssxbbk')],['末弹头部命中',()=>rifle('ssxbbh')],
    ['停止接下来的射击',()=>{serial++}],
  ],
  '霰弹枪  /  三次射击对照': [
    ['打空 → 两颗 → 九颗',()=>line([0,2,9],1250,n=>shotgun(n?'body':null,n/9))],
    ['身体 → 头部 → 护甲',()=>line(['body','head','shield'],1250,k=>shotgun(k,.88))],
    ['碎甲 → 碎甲击倒 → 碎甲淘汰',()=>line([0,1,2],1390,k=>shotgun('headShield',.89,true,k))],
    ['击倒 → 淘汰 → 灭队',()=>line([0,1,2],1400,n=>n?A.kill(n===2):A.knock())],
  ],
  '空投武器': [
    ['熔芯 · 连射',()=>line(Array.from({length:10},(_,i)=>41-i),68,count=>{
      A.gunshot('ar',null,'concrete',count,true);A.heavyShot(0,count);
    })],
    ['断层 · 单发',()=>{A.gunshot('sg',null,'metal',7,true);A.heavyShot(1,7)}],
  ],
  'Player weapons': [
    ['AR shot', () => A.gunshot('ar')], ['SG shot', () => A.gunshot('sg')], ['Dry fire', () => A.dryFire()],
    ['Swap', () => A.swap()], ['Inspect', () => A.inspect()], ['Melee miss', () => A.melee(false)], ['Melee hit', () => A.melee(true)],
    ['AR reload (out/in/bolt)', () => { A.reload('ar', 'out'); setTimeout(() => A.reload('ar', 'in'), 900); setTimeout(() => A.reload('ar', 'bolt'), 1500); }],
    ['SG shell x3 + pump', () => { [0, 450, 900].forEach((t) => setTimeout(() => A.reload('sg', 'shell'), t)); setTimeout(() => A.reload('sg', 'pump'), 1400); }],
  ],
  'Remote weapons (relative to listener)': [
    ['AR 10m right', () => A.gunshot('ar', at(10, -90))], ['AR 30m left', () => A.gunshot('ar', at(30, 90))],
    ['AR 120m front', () => A.gunshot('ar', at(120, 0))], ['AR 200m behind', () => A.gunshot('ar', at(200, 180))],
    ['SG 20m front-left', () => A.gunshot('sg', at(20, 45))], ['SG 150m right', () => A.gunshot('sg', at(150, -90))],
    ['Firefight (60 shots)', () => { for (let i = 0; i < 60; i++) setTimeout(() => A.gunshot(Math.random() < 0.3 ? 'sg' : 'ar', at(40 + Math.random() * 180, Math.random() * 360)), i * 70); }],
  ],
  'Combat feedback': [
    ['Hit body', () => A.hit('body')], ['Hit shield', () => A.hit('shield')], ['Hit head', () => A.hit('head')], ['Hit headShield', () => A.hit('headShield')],
    ['Shield break', () => A.shieldBreak()], ['Kill', () => A.kill()], ['Knock', () => A.knock()],
    ['Hurt (shield)', () => A.playerHurt(true)], ['Hurt (flesh)', () => A.playerHurt(false)], ['Own shield crack', () => A.shieldCrackSelf()],
    ['Whiz left', () => A.bulletWhiz(at(2, 90))], ['Whiz right', () => A.bulletWhiz(at(2, -90))],
    ['Impact sand', () => A.impact(at(4, 20), 'sand')], ['Impact metal', () => A.impact(at(4, -20), 'metal')],
    ['Impact concrete', () => A.impact(at(4, 0), 'concrete')], ['Impact rock', () => A.impact(at(4, 60), 'rock')],
  ],
  Movement: [
    ['Step sand', () => A.footstep('sand', 1)], ['Step metal', () => A.footstep('metal', 0.6)], ['Step concrete', () => A.footstep('concrete', 0.3)],
    ['Run sand x8', () => { for (let i = 0; i < 8; i++) setTimeout(() => A.footstep('sand', 1), i * 280); }],
    ['Remote steps 12m left', () => { for (let i = 0; i < 6; i++) setTimeout(() => A.footstep('concrete', 0.8, at(12, 90)), i * 300); }],
    ['Jump', () => A.jump()], ['Double jump', () => A.doubleJump()], ['Land soft', () => A.land(0.2)], ['Land hard', () => A.land(1)],
    ['Slide 1s', () => { A.slide(true); setTimeout(() => A.slide(false), 1000); }], ['Jump pad', () => A.jumpPad()], ['Dash', () => A.dash()],
    ['Drop jump', () => A.dropJump()], ['Landing', () => A.landing()],
  ],
  'Items / world': [
    ['Grenade throw', () => A.grenadeThrow()], ['Grenade bounce', () => A.grenadeBounce(at(6, 10))],
    ['Explosion 8m', () => A.explosion(at(8, 30))], ['Explosion 80m', () => A.explosion(at(80, -40))], ['Explosion 300m', () => A.explosion(at(300, 0))],
    ['Heal kit 4s', () => A.healStart(4, 0)], ['Shield cell 3s', () => A.healStart(3, 1)], ['Syringe 2s', () => A.healStart(2, 2)],
    ['Heal done', () => A.healDone()], ['Heal cancel', () => A.healCancel()], ['Pickup', () => A.pickup()], ['Loot open', () => A.lootOpen(at(3, 0))],
  ],
  Abilities: [
    ['Dash-assault', () => A.ability(0, false)], ['Dash ULT', () => A.ability(0, true)], ['Recon sonar', () => A.ability(1, false)],
    ['Recon ULT', () => A.ability(1, true)], ['Support', () => A.ability(2, false)], ['Support ULT', () => A.ability(2, true)],
  ],
  'Ring / comms / UI': [
    ['Ring closing', () => A.ringClosing()], ['Ring dmg tick', () => A.ringDamageTick()],
    ['Ping go', () => A.ping(0)], ['Ping enemy', () => A.ping(1)], ['Ping follow', () => A.ping(2)], ['Ping hold', () => A.ping(3)], ['Radio', () => A.radio()],
    ['UI hover', () => A.uiHover()], ['UI click', () => A.uiClick()], ['UI select', () => A.uiSelect()], ['Countdown tick', () => A.countdownTick()],
    ['Match start', () => A.matchStart()], ['Victory', () => A.victory()], ['Defeat', () => A.defeat()],
  ],
};
el('h2',{textContent:'盲听   /   碎甲之后发生了什么？'});
const quiz=el('div',{className:'row'});
let answer=-1,ready=false,points=0,count=0;
const ask=async()=>{
  const id=++serial;answer=Math.floor(4*Math.random());ready=false;
  result.textContent='准备声音…';
  await A.init();
  if(id!==serial)return;
  shotgun('headShield',.89,true,answer);
  ready=true;result.textContent='请选择听到的结果';
};
el('button',{textContent:'随机播放',onclick:ask},quiz);
labels.forEach((name,k)=>el('button',{textContent:name,onclick:()=>{
  if(!ready)return;
  ready=false;count++;if(k===answer)points++;
  result.textContent=(k===answer?'正确 · ':'答案是 ')+labels[answer]+'    '+points+' / '+count;
}},quiz));
const result=el('span',{textContent:'先播放，再选答案。建议从小音量开始。'},quiz);
for (const [g, items] of Object.entries(groups)) {
  el('h2', { textContent: g });
  const row = el('div', { className: 'row' });
  for (const [label, fn] of items) el('button', { textContent: label, onclick: async () => { ready=false;const id=++serial;await A.init();if(id===serial)fn(); } }, row);
}

// full-auto hold button
el('h2', { textContent: 'Full auto (hold)' });
const fa = el('div', { className: 'row' });
let auto = null;
const holdBtn = (label, fn, rate) => el('button', {
  textContent: label,
  onmousedown: () => { A.init(); fn(); auto = setInterval(fn, 1000 / rate); },
  onmouseup: () => clearInterval(auto), onmouseleave: () => clearInterval(auto),
}, fa);
holdBtn('AR 12 rps', () => A.gunshot('ar'), 12);
holdBtn('AR + hits', () => { A.gunshot('ar'); A.hit(Math.random()<.2?'head':Math.random()<.5?'shield':'body'); }, 12);
holdBtn('SG 1.2 rps', () => { A.gunshot('sg'); A.hit('shield',.75); }, 1.2);

// continuous layers
el('h2', { textContent: 'Continuous layers' });
const lv = { wind: 0.5, sky: 0, ship: 0, ring: 0, low: 0, music: 0 };
const lrow = el('div', { className: 'row' });
for (const k of Object.keys(lv)) {
  const l = el('label', { innerHTML: `${k} <input type=range min=0 max=1 step=.01 value=${lv[k]}> <span>${lv[k]}</span>` }, lrow);
  l.querySelector('input').oninput = (e) => { lv[k] = +e.target.value; l.querySelector('span').textContent = lv[k].toFixed(2); };
}

const out = el('pre', { id: 'out', textContent: '' });

let last = performance.now();
function frame(t) {
  const dt = (t - last) / 1000; last = t;
  A.setListener(0, 1.6, 0, yaw);
  A.setWind(lv.wind); A.setSkydive(lv.sky); A.setShipHum(lv.ship); A.setRingBuzz(lv.ring); A.setLowHealth(lv.low); A.setCombatMusic(lv.music);
  A.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- automated smoke test: call every API method with representative args ----
const P = { x: 20, y: 1, z: -30 };
const CALLS = [
  ['setVolume', 0.8], ['setEnabled', true], ['setListener', 0, 1.6, 0, 0.3], ['update', 0.016],
  ['gunshot','ar',null,'asphalt',33,true],['heavyShot',0,32],['gunshot','sg',null,'metal',6,true],['heavyShot',1,6],
  ['gunshot','sg'],['hit','headShield',.86],['kill',true],['concussion',.54],['helmet',1],
  ['gunshot', 'ar'], ['gunshot', 'sg'], ['gunshot', 'ar', P], ['gunshot', 'sg', { x: 100, y: 0, z: 150 }], ['gunshot', 'ar', { x: 1000, y: 0, z: 0 }],
  ['dryFire'], ['swap'], ['inspect'], ['melee', true], ['melee', false],
  ['reload', 'ar', 'out'], ['reload', 'ar', 'in'], ['reload', 'ar', 'bolt'], ['reload', 'sg', 'shell'], ['reload', 'sg', 'pump'], ['reload', 'sg', 'out'], ['reload', 'x', 'bogus'],
  ['hit', 'body'], ['hit', 'shield'], ['hit', 'head'], ['hit', 'headShield'], ['hit', 'weird'],
  ['shieldBreak'], ['kill'], ['knock'], ['playerHurt', true], ['playerHurt', false], ['shieldCrackSelf'],
  ['bulletWhiz', P], ['bulletWhiz', null], ['impact', P, 'sand'], ['impact', { x: 2, y: 1, z: 2 }, 'metal'], ['impact', { x: 2, y: 1, z: 2 }, 'concrete'], ['impact', { x: 2, y: 1, z: 2 }, 'rock'], ['impact', null, 'rock'],
  ['footstep', 'sand', 1], ['footstep', 'metal', 0.6], ['footstep', 'concrete', 0.3], ['footstep', 'sand', 0.8, { x: 5, y: 0, z: 5 }], ['footstep', 'lava', 0.5, { x: 500, y: 0, z: 5 }],
  ['jump'], ['doubleJump'], ['land', 0.3], ['land', 1], ['slide', true], ['slide', false], ['jumpPad'], ['dash'],
  ['grenadeThrow'], ['grenadeBounce', { x: 3, y: 0, z: 3 }], ['explosion', { x: 10, y: 0, z: 10 }], ['explosion', { x: 200, y: 0, z: 10 }], ['explosion', null],
  ['healStart', 3, 0], ['healCancel'], ['healStart', 2, 1], ['healDone'], ['healStart', 1, 2], ['healDone'],
  ['pickup'], ['lootOpen', { x: 3, y: 0, z: 0 }], ['lootOpen'],
  ['ability', 0, false], ['ability', 0, true], ['ability', 1, false], ['ability', 1, true], ['ability', 2, false], ['ability', 2, true],
  ['ringClosing'], ['ringDamageTick'], ['ping', 0], ['ping', 1], ['ping', 2], ['ping', 3], ['radio'],
  ['uiHover'], ['uiClick'], ['uiSelect'], ['matchStart'], ['victory'], ['defeat'], ['countdownTick'], ['dropJump'], ['landing'],
  ['setWind', 0.7], ['setSkydive', 0.8], ['setShipHum', 0.5], ['setRingBuzz', 0.6], ['setLowHealth', 0.7], ['setCombatMusic', 0.8], ['update', 0.05], ['update', 0.05],
  ['setSkydive', 0], ['setShipHum', 0], ['setRingBuzz', 0], ['setLowHealth', 0], ['setCombatMusic', 0], ['update', 0.05],
  ['setEnabled', false], ['gunshot', 'ar'], ['setEnabled', true], ['reset'], ['stats'],
];
window.__runAll = async (inst = A, gapMs = 25) => {
  const errors = [];
  for (const [m, ...args] of CALLS) {
    try {
      if (typeof inst[m] !== 'function') throw new Error('missing method');
      inst[m](...args);
    } catch (e) { errors.push(`${m}(${JSON.stringify(args)}): ${e.message}`); }
    if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
  }
  return { calls: CALLS.length, errors, stats: inst.stats() };
};
window.__runPreInit = () => window.__runAll(new Audio(), 0);
window.__stress = async () => { // 60 bots fighting: many remote shots per frame
  const t0 = performance.now();
  for (let f = 0; f < 60; f++) {
    for (let k = 0; k < 8; k++) A.gunshot(Math.random() < 0.3 ? 'sg' : 'ar', { x: (Math.random() - 0.5) * 400, y: 0, z: (Math.random() - 0.5) * 400 });
    for (let k = 0; k < 4; k++) A.footstep('sand', 1, { x: (Math.random() - 0.5) * 60, y: 0, z: (Math.random() - 0.5) * 60 });
    A.update(0.016);
    await new Promise((r) => setTimeout(r, 16));
  }
  return { ms: Math.round(performance.now() - t0), stats: A.stats() };
};
