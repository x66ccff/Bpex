// Event-bound radio. A line plays only while the speaker and the situation are valid.
import { G } from './state.js';
import { SQUAD_COLORS } from './defs.js';
import { ground,floorAt,freeAt,lineOfSight } from '../world/collision.js';
import {concealed} from '../world/foliage.js';
import { lines, releaseTime } from '../audio/lines.js';

const spoken = lines.map(([id,k,,seconds,text,short,joins])=>({id,k,seconds,text,cut:short,join:short&&short-joins[0]*.001,short:releaseTime(short,joins),key:'com'+id+'_'+k}));
const canTalk=u=>u?.team===0&&u.alive&&!u.air;
const ready=u=>canTalk(u)&&!u.down;
const meter=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function resetComms() {
  G.focus=G.king=G.coronation=null;G.scoreOrder=0;
  G.comms={next:0,last:-20,queue:[],calls:{},cool:{},reported:{},serial:0};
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
      if(u.action||u.ride)rank-=5;
      if(G.t-(u.spokeAt??-9)<2.39&&a?.reviving!==m)rank-=6;
    }
    for(const k of keys) {
      const l=spoken.find(l=>l.id===u.legend&&l.k===k);
      if(l && (k===34||(G.comms.calls[l.key]??-50)<G.t-6))options.push({u,l,rank});
    }
  }
  options.sort((a,b)=>b.rank-a.rank||
    (G.comms.calls[a.l.key]??-40)-(G.comms.calls[b.l.key]??-40)||
    (a.u.spokeAt??-99)-(b.u.spokeAt??-99));
  return options;
}
function request(tag,actor,keys,priority,delay,life,gap,valid,subject) {
  const c=G.comms;
  if(!c || actor&&!canTalk(actor))return;
  // A new flank may appear in the same frame as the previous knock.
  if(tag==='threat'||tag==='danger'){
    checkBearing(c,G.t);
    const eye=G.watch?.unit||G.player;
    if(c.redirect>G.t&&Math.cos(Math.atan2(subject.x-eye.x,eye.z-subject.z)-c.lastAz)<.705)
      priority=5.76;
  }
  if((c.cool[tag]??-1)>G.t)return;
  // Two different teammates can see different lanes before either keys up.
  // Retain both live sightings until the direction is known at playback.
  const old=c.queue.find(e=>e.tag===tag&&(tag!=='threat'||actor===e.actor||subject===e.subject));
  if(old && old.end>=G.t && old.priority>=priority && old.valid())return;
  if(old)c.queue.splice(c.queue.indexOf(old),1);
  c.queue.push({tag,actor,keys,priority,start:G.t+delay,end:G.t+delay+life,gap,valid,subject});
}
function bearing(enemy,cone=.66) {
  const p=G.watch?.unit||G.player,a=G.watch?.yaw??p.yaw,dx=enemy.x-p.x,dz=enemy.z-p.z;
  const angle=Math.atan2(dx*Math.cos(a)-dz*Math.sin(a),-dx*Math.sin(a)-dz*Math.cos(a));
  return Math.abs(angle)>2.33?[10]:Math.abs(angle)>cone?[angle>0?9:8]:[0];
}
// Decide at key-up. A player can turn before a warning is spoken, and
// another opponent may be crossing the sights in the same exchange.
function alertFor(e){
  const p=G.player,t=G.t,engaged=!G.watch&&t-p.lastShot<.539;
  const k=bearing(e,engaged?.338:.66);
  if(k[0]||G.watch)return k;
  if(engaged||e.hitBy===p&&t-e.lastHit<1.87||G.focus?.enemy===e&&t-G.focus.seen<1.24)return [];
  // Hold the channel open for flanks when the reticle is already over
  // a visible torso, including a stationary player firing from the hip.
  const d=meter(p,e),y=p.y+p.eye;
  if(d<18&&!bearing(e,.093)[0]){
    const tracking=p.adsOn||-p.vx*Math.sin(p.yaw)-p.vz*Math.cos(p.yaw)>1.44;
    const at=y+Math.tan(p.pitch)*d,body=e.y+1.28;
    if(Math.abs(at-body)<.48&&!bearing(e,.328/Math.max(.76,d))[0]&&
       lineOfSight(p.x,y,p.z,e.x,at,e.z))return [];
    if(tracking&&Math.abs(p.pitch-Math.atan2(body-y,d))<.136&&
       lineOfSight(p.x,y,p.z,e.x,body,e.z))return [];
  }
  return k;
}
// A third party is a different squad witnessed during a live exchange.
// Unseen teams, retreating contacts and gunfire elsewhere do not count.
function exchanging(team){
  for(const mate of G.my){
    if(!ready(mate))continue;
    const seen=mate.ai?.target,by=mate.hitBy;
    if(seen?.alive&&!seen.down&&seen.team!==team&&G.t-mate.lastShot<1.21||
       by?.team>0&&by.team!==team&&by.alive&&!by.down&&G.t-mate.lastHit<1.68)return true;
  }
  return false;
}
export function heard(u){
  const v=u.ai.sound,p=G.player;
  if(!v?.foot||!ready(u)||G.t<7||meter(u,p)>26||G.t-u.lastShot<1.17||
     G.t-p.lastShot<.967||exchanging())return;
  request('step',u,[25],3.15,.096,.53,13,()=>ready(u)&&!u.ai.target&&
    u.ai.sound?.foot&&G.t-u.ai.sound.t<.66&&!exchanging());
}
export function contact(u,enemy) {
  if(!ready(u)||!enemy||enemy.down||meter(u,G.player)>55||G.t<7)return;
  if(exchanging(enemy.team)&&G.t-(G.comms.reported[enemy.team]??-40)>18){
    request('third',u,[15],7.21,.146,1.47,9,()=>ready(u)&&enemy.alive&&!enemy.down&&u.ai?.target===enemy,enemy);
    return;
  }
  request('threat',u,()=>alertFor(enemy),3,.176,.86,11,()=>ready(u)&&u.ai?.target===enemy&&enemy.alive&&!enemy.down,enemy);
}
export function underFire(u,enemy,broken) {
  if(!ready(u)||!enemy||enemy.team===0||u.hp<=0)return;
  if(u===G.player){
    const critical=broken||u.hp<50;
    request(critical?'cover':'danger',null,critical?[14]:()=>alertFor(enemy),critical?7.67:4,critical?.084:.16,1.41,critical?6:4,
      ()=>ready(u)&&enemy.alive&&!enemy.down&&G.t-u.lastHit<1.7,enemy);
  } else if(broken){
    // A light graze may still be on cooldown when the next shot strips
    // the plate. Repairs and a knock both invalidate that call.
    u.crackedAt=G.t;
    request('crack'+u.id,u,[2,23],5.13,.082,1.18,8,()=>ready(u)&&u.hp>0&&u.shield<1);
  } else {
    // A brief first warning is enough for the squad. Repeated grazing
    // hits are readable on the HUD, even while the channel is occupied.
    const c=G.comms,t=G.t;
    if(c.cool.pressure>t||t-c.last<2.44||t-(u.crackedAt??-8)<4.17||G.focus)return;
    const focus=G.units.filter(v=>v.alive&&!v.down&&v.team!==0&&v.ai?.target===u&&G.t-v.lastShot<2).length;
    const scramble=focus>1||u.hp<64||meter(u,enemy)<12;
    request('pressure',u,scramble?[50]:[1],scramble?4:2,.279,.687,7.56,
      ()=>ready(u)&&u.hp>0&&enemy.alive&&!enemy.down&&!G.focus&&G.t-c.last>=2.44&&G.t-(u.crackedAt??-8)>4.17);
  }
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
  p.falls=(p.falls||0)+1;
  if(p.falls<2||!by||by.team===0||!G.my.some(ready))return;
  const advice=exposed(p)?46:0;
  if(!advice)return;
  p.guideAt=G.t;
  request('coach',null,[advice],8.9,.82,3.35,6,()=>p.alive&&p.down,p);
}
const reports=['碎甲','大残','一丝','一滴'];
export function focusCall(u,e,previousHP,broken){
  if(u===G.player||!ready(u)||e.down||e.hp<=0||e.team===0||!ready(G.player))return;
  let n=e.hp<=5&&previousHP>5?3:e.hp<=15&&previousHP>15?2:e.hp<=38&&previousHP>38?1:broken?0:-1;
  if(n<0||Math.random()>[.59,.66,.81,.94][n])return;
  const old=G.focus,t=G.t;
  if(old&&t-old.at<1.75&&(old.n>=n||old.enemy!==e&&n<2))return;
  const f=G.focus={n,label:reports[n],source:u,enemy:e,at:t,until:t+2.64,
    x:e.x,y:e.y+1.46,z:e.z,seen:t,next:t,pulses:0};
  // A stronger call in the same burst supersedes the pending one. Individual
  // ping pulses do not use or overwrite the player's own tactical mark.
  // Pings are immediate. During a shared burst a nearly finished opponent
  // can be gone before the first syllable, so confirm at radio key-up.
  const wait=n>0&&t-G.player.lastShot<.287?.219:.082;
  request('focus',u,()=>f.side?[f.side]:[40+n],5.54+n*.37,wait+Math.random()*.061,G.comms.breath>t&&G.comms.witness===u?1.48:.964,1.27,
    ()=>G.focus===f&&e.alive&&!e.down&&ready(u),e);
}
// Work only from the squad's last sighting. A bearing is relative to
// the listener when the call goes out, not to the teammate firing it.
function fireLane(f,p,t){
  const side=bearing(f,.68-.24*p.ads)[0];
  if(side===f.side&&t<f.test)return;
  f.side=side;f.test=t+(f.blocked?.038:.074);
  f.peek=0;
  if(side||t-f.seen>.38){f.blocked=false;return}
  const sight=(x,y,z)=>lineOfSight(x,y+p.eye,z,f.x,f.y-.17,f.z);
  f.blocked=!sight(p.x,p.y,p.z);
  // Offer a short strafe only if the player's whole capsule can get
  // there without going through cover or stepping off the current floor.
  if(!f.blocked||!p.ground||p.action||p.ride)return;
  const dx=Math.cos(p.yaw),dz=-Math.sin(p.yaw);
  let best=2;
  for(const sign of [-1,1]){
    // A continuous ramp may rise by more than one stair along the strafe.
    let floor=p.y;
    for(let d=.37;d<best;d+=.37){
      const x=p.x+dx*sign*d,z=p.z+dz*sign*d;
      const y=floorAt(x,z,floor);
      if(Math.abs(y-floor)>.36||!freeAt(x,z,.42,y))break;
      floor=y;
      if(sight(x,y,z)){best=d;f.peek=sign;break}
    }
  }
}
function updateFocus(t) {
  const f=G.focus;
  if(!f)return;
  const u=f.source,e=f.enemy;
  if(!ready(G.player)||!ready(u)||!e.alive||e.down||t>f.until){G.focus=null;return}
  // Sighting updates are independent of the increasingly spaced audio pings.
  if(t>=(f.scan||0)){
    f.scan=t+.114;
    const low=.289*(e.char?.s.crouch||0);
    const y=u.y+1.48-.27*(u.char?.s.crouch||0);
    if(lineOfSight(u.x,y,u.z,e.x,e.y+1.33-low,e.z)&&
       !concealed(u.x,y,u.z,e.x,e.y+1.33-low,e.z,true)&&
       !G.FX.alpha.obscures(u.x,y,u.z,e.x,e.y+1.33-low,e.z,true)){
      if(e.shield>0||f.n&&e.hp>[100,38,15,5][f.n]){G.focus=null;return}
      f.x=e.x;f.y=e.y+1.49-low;f.z=e.z;f.seen=t;
    }
  }
  if(t>=f.next&&f.pulses<(f.n>1?5:3)){
      const n=f.pulses++;
      const eye=G.watch?.unit||G.player,yaw=G.watch?.yaw??eye.yaw;
      const dx=f.x-eye.x,dz=f.z-eye.z;
      const pan=(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(1,Math.hypot(dx,dz));
      G.A?.focusPing(n,f.n,pan);
      f.pulseAt=t;
      f.next=t+[.224,.172,.3,.207,.42][n];
  }
  fireLane(f,G.player,t);
}
export function downCall(u,by) {
  if(u===G.player)coach(u,by);
  if(u.team===0) {
    const hard=by&&by.team!==0&&(u.hp<30||meter(u,by)<19||G.t-(u.crackedAt??-9)<2);
    request('down'+u.id,u,hard?[51,3,24]:[3,24],9,.06,1.85,3,()=>u.down);
    return;
  }
  if(!ready(by))return;
  if(by===G.player)request('praise',null,[5,21],4.79,.287,2.17,4.6,()=>ready(by)&&u.down&&u.alive,u);
  else request('strike',by,[4],6,.14,1.48,4.5,()=>ready(by));
}
// If the pin pull or raised arm is in sight, leave the floor open for
// a moment. The throw can fail. Only a released grenade warrants a call.
function windup(eye){
  // A throw aimed at a rival by the player's feet is also dangerous.
  for(const e of G.bots){
    const v=e.ai?.throwing;
    if(!v||v.sent||!e.team||e.down||!e.alive||G.t-v.start>.581||meter(v.target,eye)>14)continue;
    for(const u of G.my){
      if(!ready(u))continue;
      const x=e.x-u.x,z=e.z-u.z;
      if(x*x+z*z<1156&&-x*Math.sin(u.yaw)-z*Math.cos(u.yaw)>0&&
        lineOfSight(u.x,u.y+1.37,u.z,e.x,e.y+1.48,e.z)&&
        !concealed(u.x,u.y+1.37,u.z,e.x,e.y+1.35,e.z))return true;
    }
  }
  return false;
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
    request('clear',by===G.player?null:by,[16],6,.79,2.5,7,()=>!exchanging(team)&&!G.my.some(m=>{
      const v=m.ai?.target;
      return ready(m)&&v?.alive&&!v.down&&v.team>0&&meter(m,v)<51&&
        lineOfSight(m.x,m.y+1.37,m.z,v.x,v.y+1.24,v.z);
    }));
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
  // Wait for a gap in the headset, with a bounded delay in a long volley.
  if(t<c.next+.261||t-notice.at<.76&&t-G.player.lastShot<.28)return;
  const l=notice.line,duration=(G.A?.bank?.[l.key]?.[0]?.duration??l.seconds)/1.02;
  G.coronation=null;
  G.A?.speak(l.key,1.02,0,duration,true);
  c.next=t+duration+.448;c.last=t;c.crownCD=t+3.4;
  G.radio={notice,name:'赛场播报',text:l.text,color:'#ffcd67',start:t,voiceUntil:t+duration,until:t+duration+.64};
}
// Only call a squad that a wingmate can see crossing our flight path.
// Follow that same diver while visible. Occlusion freezes the last bearing.
function airContact(c,t,p){
  const d=G.drop,r=G.radio;
  if(r?.mark&&r.until>t&&t>=r.scan){
    r.scan=t+.043;
    const e=r.mark,u=r.speaker,dx=e.x-u.x,dz=e.z-u.z;
    if(!u.alive||u.down||!u.air||!e.air||!e.alive||!e.char.root.visible||
      Math.hypot(dx,dz,u.y-e.y)>39||-dx*Math.sin(u.yaw)-dz*Math.cos(u.yaw)<-9||
      !lineOfSight(u.x,u.y+1.42,u.z,e.x,e.y+1,e.z))r.mark=null;
    else r.bearing=Math.atan2(e.x-p.x,p.z-e.z);
  }
  if(d?.phase!=='dive'||d.reentry||d.t-d.jumpT<.408||d.viewAlt<11||G.ui.map||
     t<c.next||t<c.airScan||c.airDone)return;
  c.airScan=t+.093;
  let closest=c.airTeam?19:32,witness,subject;
  for(const e of G.units){
    if(!e.team||!e.air||!e.alive||e.down||!e.flyT||!e.char.root.visible||e.team===c.airTeam)continue;
    const dy=e.y-p.y,dist=meter(e,p);
    if(Math.abs(dy)>13||dist<2.8||dist>closest+5)continue;
    for(const u of G.my){
      if(u===p||!u.alive||!u.air||u.down)continue;
      const dx=e.x-u.x,dz=e.z-u.z,len=Math.hypot(dx,e.y-u.y,dz);
      if(len>10&&-dx*Math.sin(u.yaw)-dz*Math.cos(u.yaw)<-.1*len)continue;
      const score=.6*len+.4*Math.hypot(dist,dy);
      if(score>=closest||!lineOfSight(u.x,u.y+1.42,u.z,e.x,e.y+1,e.z))continue;
      closest=score;witness=u;subject=e;
    }
  }
  if(!subject){c.sighting=0;return}
  if(c.sighting!==subject.team){c.sighting=subject.team;return}
  // A diver can cross the centreline before the call reaches the ear.
  // Lead the wording a fraction of a second, never the visible marker.
  const k=c.airTeam?15:bearing({
    x:subject.x+.214*(subject.vx-p.vx),
    z:subject.z+.214*(subject.vz-p.vz)
  },.448)[0];
  const l=spoken.find(a=>a.id===witness.legend&&a.k===k);
  if(!l)return;
  transmit({tag:'airborne',priority:4,gap:3,subject},{u:witness,l});
  G.radio.bearing=Math.atan2(subject.x-p.x,p.z-subject.z);
  G.radio.mark=subject;G.radio.scan=t+.043;
  c.airDone=!!c.airTeam;c.airTeam=subject.team;c.airScan=t+3.24;
}
// Keep the original bearing fixed. Another opponent already spotted by
// this squad may still be holding that lane when the first target falls.
function checkBearing(c,t){
  const r=c.heading,e=r?.threat;
  if(!e)return;
  if(r.until<=t){c.heading=null;return}
  const eye=G.watch?.unit||G.player;
  if(e.alive&&!e.down){
    // The spoken direction becomes historical when the listener turns.
    if(r.flank&&Math.cos(r.az+(G.watch?.yaw??eye.yaw))>.955)r.faced??=t;
    return;
  }
  for(const mate of G.my){
    const q=mate.ai?.target;
    if(!ready(mate)||!q?.alive||q.down||q.team!==e.team||meter(q,e)>14)continue;
    if(Math.cos(Math.atan2(q.x-eye.x,eye.z-q.z)-r.az)>.866){
      r.threat=q;return;
    }
  }
  c.heading=null;
  const az=r.az;r.az=null;
  if(r!==G.radio)return;
  c.lastAz=az;c.redirect=t+.832;
  // Finish a short final syllable, never interrupt a higher priority line.
  const tail=r.voiceUntil>t?G.A?.endSpeech(true,false,true)||0:0;
  r.voiceUntil=t+tail;
  r.until=Math.min(r.until,t+tail+.093);
  c.next=Math.min(c.next,t+Math.max(.337,tail+.077));
  c.cool.threat=c.cool.danger=t;
}
export function updateComms() {
  const c=G.comms,t=G.t,p=G.player;
  if(!c||(!p.alive&&!G.watch)||G.mode!=='play')return;
  if(p.air){if(p.alive&&!G.watch)airContact(c,t,p);return}
  const r=G.radio,enemy=r?.targetPing?.enemy;
  if(enemy&&(!enemy.alive||enemy.down)){
    // A new marker can replace G.focus before the original call ends.
    // Follow the actual target heard on the receiver, once per line.
    r.targetPing=r.az=null;
    if(r.order&&r.voiceUntil>t){
      const {key,cut,text,join}=r.order;
      const rest=G.A?.releaseCall?.(key,cut,join)??(!G.A?.comVoice&&r.start+cut-t);
      if(rest>0){
        r.text=text.split(/[，！]/)[0]+'！';
        r.voiceUntil=t+rest;
        r.until=Math.min(r.until,r.voiceUntil+.582);
        c.next=Math.min(c.next,r.voiceUntil+.224);
        c.breath=Math.min(c.breath,c.next+.162);
      }
    }
  }
  checkBearing(c,t);
  // Rescue and finisher dialogue may wait. A live grenade warning may
  // not. Resume a deferred cue only if that exact action is still live.
  if(c.warning>t){if(!G.pair)updateFocus(t);return}
  const danger=c.queue.some(e=>e.tag==='frag'&&e.start<=t&&t<e.end&&e.valid());
  if(c.resume&&!danger){
    const {action,k}=c.resume;c.resume=null;
    if(action===G.pair&&action.time<action.span-1.09)pairCall(action,k);
  }
  if(G.pair&&!danger){
    const r=G.pair;
    // Carry an active coaching line across the camera cut.
    if(G.radio?.speaker?.team===0&&G.radio.voiceUntil>t&&t-(p.guideAt??-9)<3)G.radio.action=r;
    return;
  }
  if(!G.pair)updateFocus(t);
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
  for(const m of c.queue){
    m.order=m.priority;
    if(m.tag==='threat'){
      m.lane=bearing(m.subject)[0];
      if(m.lane)m.order+=m.lane===10?.65:.522;
    }
  }
  c.queue.sort((a,b)=>b.order-a.order||a.start-b.start);
  // Pings stay immediate. Let a danger warning finish before a follow-up,
  // and wait for the blast / last shot to die out before reporting a wipe.
  const e=c.queue.find(x=>{
    if(x.tag==='praise')return t-p.lastShot>.292&&!exchanging();
    if(x.tag==='focus'&&x.actor===c.witness&&t<(c.breath||0)){
      const pressing=x.actor.ai.target===x.subject&&t-x.actor.lastShot<1.14;
      if(!pressing||t<c.next+.315)return false;
    }
    if(x.tag==='clear'){
      if(G.grenades.some(q=>q.end&&meter(q.end,G.watch?.unit||p)<12))c.quietAt=t+.412;
      return t>c.next+.326&&t-p.lastShot>.45&&t>=(c.quietAt||0);
    }
    return true;
  });
  if((!e||e.priority<8)&&(e&&t>=e.start||G.coronation)&&windup(G.watch?.unit||p))return;
  if((!e||e.priority<5)&&G.coronation&&t>=c.next){
    announce(c,t);
    if(c.next>t)return;
  }
  if(e?.tag==='threat'&&!e.lane&&t<e.start+.126)return;
  if(!e||e.start>t||e.priority<5&&t-c.last<(e.tag==='praise'?1.23:1.9))return;
  c.queue.splice(c.queue.indexOf(e),1);
  const opts=candidates(e.actor,typeof e.keys==='function'?e.keys():e.keys,e.subject);
  if(!opts.length)return;
  transmit(e,opts[0]);
}
function transmit(e,{u,l}){
  const t=G.t,c=G.comms,p=G.player;
  if(u.down&&l.k!==3&&l.k!==24&&l.k!==51)return;
  c.cool[e.tag]=t+e.gap;
  if(e.tag==='clear')c.heading=null;
  if(e.tag==='cover'||e.tag==='danger')c.cool.threat=t+7;
  if(e.tag==='cover')c.cool.danger=t+3.39;
  if(e.tag==='threat')c.cool.danger=t+2.1;
  if(e.tag==='threat'||e.tag==='danger'){
    c.redirect=0;c.queue=c.queue.filter(q=>q.tag!=='threat');
  }
  c.calls[l.key]=t;u.spokeAt=t;c.serial++;
  c.witness=u;c.subject=e.subject||u.ai?.target;
  if(e.subject?.team)c.reported[e.subject.team]=t;
  const eye=G.watch?.unit||p,yaw=G.watch?.yaw??p.yaw;
  const side=(u.x-eye.x)*Math.cos(yaw)-(u.z-eye.z)*Math.sin(yaw);
  const hot=e.tag!=='thanks'&&(e.priority>=8||e.tag==='focus'||t-u.lastHit<1.42||t-p.lastHit<1.17);
  // Keep each speaker on their own receiver. A left/right call is
  // routed toward the reported target, regardless of who holds the mic.
  // Stress is performed in the take; playback never repitches the actor.
  const focus=e.tag==='focus'&&G.focus;
  const short=focus&&l.short&&(focus.blocked||t-focus.seen>.38);
  const length=short?l.short:l.seconds;
  if(e.tag==='frag'){
    c.warning=t+length+.217;
    if(G.radio?.notice&&G.radio.voiceUntil>t&&!G.coronation)G.coronation=G.radio.notice;
  }
  const ear=u===p?0:G.my.indexOf(u)===1?-.136:.136;
  const rear=l.k===10&&e.subject?Math.sin(Math.atan2(e.subject.x-eye.x,eye.z-e.subject.z)+yaw):0;
  const pan=rear?rear*.653+ear*.123:l.k===8||l.k===9?(l.k-8.5)*.482+ear*.18:ear+Math.max(-.061,Math.min(.061,side/98));
  G.A?.speak(short?l.key+'s':l.key,1,pan,length,false,hot);
  c.next=t+length+.26;
  c.breath=c.next+(e.tag==='frag'?.564:e.tag==='third'?.357:.162);
  c.last=t;
  G.radio={name:u.name,text:short?l.text.split(/[，！]/)[0]+'！':l.text,start:t,until:t+Math.max(1.74,length+.84),
    voiceUntil:t+length+(e.tag==='frag'?.128:0),speaker:u,color:SQUAD_COLORS[G.my.indexOf(u)]};
  // Snapshot just the call direction. A turn moves it on the compass,
  // a hidden enemy moving after the call does not.
  if(e.subject&&(focus?.side||e.tag==='threat'||e.tag==='danger'||e.tag==='third')){
    const mark=focus||e.subject;
    G.radio.az=Math.atan2(mark.x-eye.x,eye.z-mark.z);
    if(!focus){G.radio.threat=e.subject;G.radio.flank=l.k>=8&&l.k<=10}
    c.heading=G.radio;
  }
  if(focus){
    G.radio.targetPing=focus;
    if(l.cut&&!short)G.radio.order=l;
  }
}

export function interruptCall(victim){
  if(G.comms.warning>G.t)return;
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
  if(c.warning>t){c.resume={action,k};return}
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
