// Event-bound radio. A line plays only while the speaker and the situation are valid.
import { G } from './state.js';
import { SQUAD_COLORS } from './defs.js';
import { ground,lineOfSight } from '../world/collision.js';
import { lines } from '../audio/lines.js';

const spoken = lines.map(([id,k,,seconds,text])=>({id,k,seconds,text,key:'com'+id+'_'+k}));
const canTalk=u=>u?.team===0&&u.alive&&!u.air;
const ready=u=>canTalk(u)&&!u.down;
const meter=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function resetComms() {
  G.focus=G.king=G.coronation=null;G.scoreOrder=0;
  G.comms={next:0,last:-20,queue:[],calls:{},cool:{},serial:0};
}
// An unassigned call belongs to the person dealing with that situation.
// Resolve at playback so a medic who has just taken over can answer.
function candidates(actor,keys,subject) {
  const people=actor?[actor]:G.my.filter(u=>u!==G.player&&ready(u));
  const options=[];
  for(const u of people){
    if(!canTalk(u))continue;
    const a=u.ai,m=subject||G.player;
    let rank=0;
    if(!actor&&subject){
      rank=-Math.min(meter(u,m),70)*.08;
      if(a?.reviving===m||m.reviver===u)rank+=12;
      if(a?.guarding===m||a?.target===m)rank+=7;
      if(G.focus?.source===u&&G.focus.enemy===m)rank+=9;
      if(G.comms.subject===m&&G.comms.witness===u&&G.t-G.comms.last<4)rank+=4;
      if(lineOfSight(u.x,u.y+1.42,u.z,m.x,m.y+(m.ticks?.23:m.down?.49:1.27),m.z))rank+=2.6;
      if(u.action||u.ride||a?.healT>0)rank-=5;
    }
    for(const k of keys) {
      const l=spoken.find(l=>l.id===u.legend&&l.k===k);
      if(l && (G.comms.calls[l.key]??-50)<G.t-6)options.push({u,l,rank});
    }
  }
  options.sort((a,b)=>b.rank-a.rank||
    (G.comms.calls[a.l.key]??-40)-(G.comms.calls[b.l.key]??-40)||
    (a.u.spokeAt??-99)-(b.u.spokeAt??-99));
  return options;
}
function request(tag,actor,keys,priority,delay,life,gap,valid,subject) {
  const c=G.comms;
  if(!c || (c.cool[tag]??-1)>G.t || (actor&&!canTalk(actor)))return;
  const old=c.queue.find(e=>e.tag===tag);
  if(old && old.end>=G.t && old.priority>=priority)return;
  if(old)c.queue.splice(c.queue.indexOf(old),1);
  c.queue.push({tag,actor,keys,priority,start:G.t+delay,end:G.t+delay+life,gap,valid,subject});
}
function bearing(enemy) {
  const p=G.player,a=p.yaw,dx=enemy.x-p.x,dz=enemy.z-p.z;
  const angle=Math.atan2(dx*Math.cos(a)-dz*Math.sin(a),-dx*Math.sin(a)-dz*Math.cos(a));
  return Math.abs(angle)>2.33?[10]:Math.abs(angle)>.66?[angle>0?9:8]:[0,25];
}
export function contact(u,enemy) {
  if(!ready(u)||!enemy||enemy.down||meter(u,G.player)>55||G.t<7)return;
  request('threat',u,()=>bearing(enemy),3,.13,.86,11,()=>u.ai?.target===enemy&&enemy.alive&&!enemy.down);
}
export function underFire(u,enemy,broken) {
  if(!ready(u)||!enemy||enemy.team===0||u.hp<=0)return;
  if(u===G.player){
    const critical=broken||u.hp<50;
    request('danger',null,critical?[14]:()=>bearing(enemy),critical?6:4,.16,1.22,critical?6:4,
      ()=>ready(u)&&enemy.alive&&!enemy.down&&G.t-u.lastHit<1.7,enemy);
  } else {
    const focus=G.units.filter(v=>v.alive&&!v.down&&v.team!==0&&v.ai?.target===u&&G.t-v.lastShot<2).length;
    const scramble=focus>1||u.hp<64||meter(u,enemy)<12;
    request('fire'+u.id,u,broken?[2,23]:scramble?[50]:[1],broken?5:scramble?4:2,broken?.08:.211,1.33,broken?8:11,()=>!u.down&&u.hp>0);
  }
}
// Player health at the time the team still had options. Only count quiet
// seconds with stock available. A single lethal burst never demands healing.
function windowForMeds(p,t) {
  if(p.down||p.air||p.heal>=0||p.reviving||!p.ground){p.shortage=null;return}
  const a=p.items,cell=p.shieldMax-p.shield>=25&&(a.cells||a.batteries||a.phoenix);
  const kit=p.hp<=65&&(a.syringes||a.medkits||a.phoenix);
  const key=kit&&(!cell||p.hp<40)?48:cell?47:0;
  if(!key){p.shortage=null;return}
  if(p.shortage?.key!==key)p.shortage={key,since:t,quiet:0};
  if(t-p.lastHit>2.6&&t-p.lastShot>1.3&&t-(p.revivedAt??-10)>2)
    p.shortage.quiet+=G.dt;
}
function exposed(p){
  // Probe low solid cover in all directions, including uneven ground.
  let open=0;
  for(let i=0;i<16;i++){
    const a=Math.PI*i/8,x=p.x+Math.cos(a)*6.4,z=p.z+Math.sin(a)*6.4;
    if(Math.abs(ground(x,z)-p.y)<1.07&&lineOfSight(p.x,p.y+.82,p.z,x,p.y+.82,z))open++;
  }
  return open>=15;
}
function coach(p,by) {
  const missed=p.shortage;p.shortage=null;
  p.falls=(p.falls||0)+1;
  if(p.falls<2||!by||by.team===0||!G.my.some(ready))return;
  const advice=missed&&missed.quiet>=5.75&&G.t-missed.since>11?missed.key:exposed(p)?46:0;
  if(!advice)return;
  p.guideAt=G.t;
  request('coach',null,[advice],8.9,.82,3.35,6,()=>p.alive&&p.down,p);
}
const reports=['碎甲','大残','一丝','一滴'];
export function focusCall(u,e,previousHP,broken){
  if(u===G.player||!ready(u)||e.down||e.hp<=0||e.team===0||!G.player.alive)return;
  let n=e.hp<=5&&previousHP>5?3:e.hp<=15&&previousHP>15?2:e.hp<=38&&previousHP>38?1:broken?0:-1;
  if(n<0||Math.random()>[.59,.66,.81,.94][n])return;
  const old=G.focus,t=G.t;
  if(old&&t-old.at<1.75&&(old.n>=n||old.enemy!==e&&n<2))return;
  const f=G.focus={n,label:reports[n],source:u,enemy:e,at:t,until:t+2.64,
    x:e.x,y:e.y+1.46,z:e.z,seen:t,next:t,pulses:0};
  // A stronger call in the same burst supersedes the pending one. Individual
  // ping pulses do not use or overwrite the player's own tactical mark.
  if(n!==3||!old||old.n!==2||t-old.at>1.78)request('focus',u,[40+n],5.1+n*.35,.063+Math.random()*.126,1.25,1.27,()=>G.focus===f&&e.alive&&!e.down&&ready(u));
}
function updateFocus(t) {
  const f=G.focus;
  if(!f)return;
  const u=f.source,e=f.enemy;
  if(!ready(u)||!e.alive||e.down||t>f.until){G.focus=null;return}
  if(t<f.next)return;
  const sight=lineOfSight(u.x,u.y+1.48,u.z,e.x,e.y+1.33,e.z);
  if(sight){f.x=e.x;f.y=e.y+1.49;f.z=e.z;f.seen=t}
  if(f.pulses<(f.n>1?5:3)){
    const n=f.pulses++;
    G.A?.focusPing(n,f.n);
    f.pulseAt=t;
    f.next=t+[.224,.172,.3,.207,.42][n];
  }else f.next=t+.16;
}
export function downCall(u,by) {
  if(u===G.player)coach(u,by);
  if(u.team===0) {
    const hard=by&&by.team!==0&&(u.hp<30||meter(u,by)<19||G.t-(u.crackedAt??-9)<2);
    request('down'+u.id,u,hard?[51,3,24]:[3,24],9,.06,1.85,3,()=>u.down);
    return;
  }
  if(!ready(by))return;
  if(by===G.player)request('praise',null,[5,21],7,.34,1.5,4.6,()=>ready(by),u);
  else request('strike',by,[4],6,.14,1.48,4.5,()=>ready(by));
}
export function fragCall(g){
  if(g.owner===G.player){
    request('toss',G.player,[35],3,0,.43,11,()=>!G.player.down);
    return;
  }
  if(g.owner.team===0||meter(g.end,G.watch?.unit||G.player)>12)return;
  const eye=G.watch?.unit||G.player;
  if(!eye.alive)return;
  const self=G.my.some(u=>u!==G.player&&ready(u))?null:G.player;
  request('frag',self,[34],11,.027,1.04,4,()=>g.ticks>24&&meter(g.end,eye)<12,g.end);
}
const aliveThreat=d=>d.knockedBy?.alive&&!d.knockedBy.down&&meter(d,d.knockedBy)<21;
export function rescueCall(u,victim) {
  if(!ready(u))return;
  if(G.t-(victim.guideAt??-10)<3)return;
  const cover=G.my.some(m=>m!==victim&&m!==u&&ready(m));
  const close=aliveThreat(victim)&&meter(u,victim)<16;
  const cues=close&&cover?[55]:cover?(u.legend===1?[6,19,45]:[6,19,44]):[6,19];
  request('aid'+victim.id,u,cues,8,.2,2.5,6,()=>victim.alive&&victim.down&&u.ai?.reviving===victim);
}
export function thanks(u) {
  if(ready(u)){
    const relief=u.hardAid&&G.t-u.lastHit<3.25;
    request('thanks',u,relief?[56,7]:[7],6,.397,1.55,8,()=>!u.down);
  }
}
export function cleared(by,team) {
  if(ready(by)&&team!==0&&!G.squads[team].some(u=>u.alive&&!u.down)){
    request('clear',by===G.player?null:by,[16],6,.47,1.92,7,()=>true);
  }
}
export function reloading(u) {
  if(ready(u)&&u.ai.target&&meter(u,G.player)<22)
    request('reload',u,[13],1,.03,.43,17,()=>u.ai.reload>.84&&!u.down);
}
export function confirmPing(pg) {
  request('copy',null,pg.kind===1?[20,11]:[11],2,.29,1.44,5,()=>G.ping===pg);
}
export function dropCall() {
  request('supply',null,[12],4,.52,3.4,15,()=>true);
}
// Count confirmed eliminations only. A tied challenger must overtake. A
// downed leader keeps the title until the squad revives them or they die.
export function updateCrown() {
  const old=G.king;
  let winner=old?.alive?old:null;
  for(const u of G.units){
    if(!u.alive||u.kills<3)continue;
    if(!winner||u.kills>winner.kills||
      (u.kills===winner.kills&&u.scored<winner.scored))winner=u;
  }
  if(old===winner)return;
  G.king=winner;G.crownAt=G.t;
  const k=winner===G.player?31:old&&!old.alive?32:old?33:30;
  G.coronation={at:G.t+.36,line:spoken.find(l=>l.id===3&&l.k===k)};
}
function announce(c,t) {
  const notice=G.coronation;
  if(!notice||t<notice.at||t<(c.crownCD??0)||G.player.down||G.pair)return;
  const l=notice.line,duration=l.seconds/1.02;
  G.coronation=null;
  G.A?.speak(l.key,1.02,0,duration,true);
  c.next=t+duration+.2;c.last=t;c.crownCD=t+3.4;
  G.radio={name:'赛场播报',text:l.text,color:'#ffcd67',start:t,voiceUntil:t+duration,until:t+duration+.64};
}
export function updateComms() {
  const c=G.comms,t=G.t,p=G.player;
  if(!c||p.air||(!p.alive&&!G.watch)||G.mode!=='play')return;
  if(G.pair){
    const r=G.pair;
    // Carry an active coaching line across the camera cut.
    if(G.radio?.speaker?.team===0&&G.radio.voiceUntil>t&&t-(p.guideAt??-9)<3)G.radio.action=r;
    return;
  }
  updateFocus(t);if(p.alive)windowForMeds(p,t);
  if(c.queue.length>16)c.queue=c.queue.filter(e=>e.end>t);
  if(G.ring?.closing && Math.hypot(p.x-G.ring.tx,p.z-G.ring.tz)>G.ring.tr+3&&!p.down){
    if(c.ring!==G.ring.index) {
      c.ring=G.ring.index;
      request('ring',null,[17],2,.41,2.4,22,()=>G.ring.closing);
    }
  }
  // Grenade and down calls can interrupt a PA line. A stale announcement
  // is superseded by the current title rather than queued out of order.
  if(c.next>t){
    // A live grenade warning can cut routine chatter. Stale queued calls
    // must never cut a sentence that is still useful.
    const limit=G.radio?.name==='赛场播报'?9:11;
    if(!c.queue.some(e=>e.priority>=limit&&e.start<=t&&t<e.end&&(!e.actor||canTalk(e.actor))&&e.valid()))return;
  }
  if(!c.queue.length&&!G.coronation)return;
  c.queue=c.queue.filter(e=>e.end>t&&(!e.actor||canTalk(e.actor))&&e.valid());
  c.queue.sort((a,b)=>b.priority-a.priority||a.start-b.start);
  const e=c.queue[0];
  if((!e||e.priority<5)&&G.coronation&&t>=c.next){
    announce(c,t);
    if(c.next>t)return;
  }
  if(!e||e.start>t||e.priority<5&&t-c.last<1.9)return;
  c.queue.shift();
  const opts=candidates(e.actor,typeof e.keys==='function'?e.keys():e.keys,e.subject);
  if(!opts.length)return;
  transmit(e,opts[0]);
}
function transmit(e,{u,l}){
  const t=G.t,c=G.comms,p=G.player;
  if(u.down&&l.k!==3&&l.k!==24&&l.k!==51)return;
  c.cool[e.tag]=t+e.gap;
  if(e.tag==='danger')c.cool.threat=t+7;
  if(e.tag==='threat')c.cool.danger=t+2.1;
  c.calls[l.key]=t;u.spokeAt=t;c.serial++;
  c.witness=u;c.subject=e.subject||u.ai?.target;
  const eye=G.watch?.unit||p,yaw=G.watch?.yaw??p.yaw;
  const side=(u.x-eye.x)*Math.cos(yaw)-(u.z-eye.z)*Math.sin(yaw);
  const hot=e.tag!=='thanks'&&(e.priority>=8||e.tag==='focus'||t-u.lastHit<1.42||t-p.lastHit<1.17);
  // A squad member always uses the same receiver in the stereo field.
  // Stress is performed in the take; playback never repitches the actor.
  const length=l.seconds;
  const ear=u===p?0:G.my.indexOf(u)===1?-.136:.136;
  G.A?.speak(l.key,1,ear+Math.max(-.061,Math.min(.061,side/98)),length,false,hot);
  c.next=t+length+.26;
  c.last=t;
  G.radio={name:u.name,text:l.text,start:t,until:t+Math.max(1.74,length+.84),
    voiceUntil:t+length,speaker:u,color:SQUAD_COLORS[G.my.indexOf(u)]};
}

export function interruptCall(victim){
  if(victim===G.player){
    // Local finishers take over the camera and suspend normal callouts.
    // Give the cover unit time to shout before the opponent answers.
    const opt=candidates(null,[37],victim)[0];
    if(opt&&G.t>=(G.comms.cool.interrupt||0)){
      transmit({tag:'interrupt',priority:10,gap:3,subject:victim},opt);
      G.radio.action=victim.action;
      victim.action.reply=opt.l.seconds+.465;
    }
  }else request('interrupt',null,[37,20],10,.04,1.35,3,()=>victim.action?.finish,victim);
}
export function pairCall(action,k){
  const u=action.a,c=G.comms,t=G.t,d=action.b;
  if(!action.finish){
    const pressure=t-u.lastHit<3.2||t-d.lastHit<4.5||t-d.downAt<4.2||d.downUntil-t<7||aliveThreat(d);
    d.hardAid=!!pressure;
    const key=pressure?52:33;
    k=t-(c.calls['com'+u.legend+'_'+key]??-31)<15?(pressure?53:52):key;
  }
  if(!action.finish&&action.b===G.player){
    const advice=c.queue.find(e=>e.tag==='coach'&&e.end>=t&&e.valid());
    if(advice){
      k=advice.keys[0];c.cool.coach=t+advice.gap;c.queue.splice(c.queue.indexOf(advice),1);
    }else if(G.radio?.voiceUntil>t&&G.radio?.speaker?.team===0){
      G.radio.action=action;return;
    }
  }
  const l=spoken.find(s=>s.id===u.legend&&s.k===k);
  if(!l)return;
  const duration=l.seconds;
  const ear=u.team?.05:u===G.player?0:G.my.indexOf(u)===1?-.136:.136;
  G.A?.speak(l.key,1,ear,duration,false,!action.finish||k>=50,u.team?u:null);
  G.radio={name:u.name,text:l.text,speaker:u,action,start:t,voiceUntil:t+duration,
    until:t+duration+.52,color:u.team?'#ff836c':SQUAD_COLORS[G.my.indexOf(u)]};
  c.last=t;c.next=t+duration+.13;c.calls[l.key]=t;u.spokeAt=t;
}
