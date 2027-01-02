// A rolling history of world state and mixer events, evaluated at the
// current display resolution. All boundaries use the same real-time clock.
import {weaponSlot} from './defs.js';
import {floorAt} from '../world/collision.js';
import {Stage} from './stage.js';
import {watchEdits} from '../world/assemblies.js';

const span=5,rate=36;
const prune=(q,t)=>{while(q.length&&q[0].t<t-1e-6)q.shift()};

// Positive scores only change at the instants of the hits. A rolling sum at
// those instants finds the optimum even if it falls across a clock boundary.
export class Plays {
  hits=[];damage=0;knocks=0;
  add(t,damage,knocks){
    const q=this.hits;
    while(q.length&&q[0].t<t-span-1e-6){
      const old=q.shift();this.damage-=old.damage;this.knocks-=old.knocks;
    }
    q.push({t,damage,knocks});this.damage+=damage;this.knocks+=knocks;
    const score=this.damage+100*this.knocks;
    if(this.best&&score<this.best.score)return;
    // Leave a short tail for the hit reaction whenever it doesn't cost a hit.
    const end=Math.max(span,Math.min(q[0].t+span,t+.71));
    return this.best={score,damage:this.damage,knocks:this.knocks,start:end-span,end,peak:t};
  }
}

export class Reel {
  t=0;last=-1;damage=0;knocks=0;plays=new Plays();ring=[];events=[];voices=[];
  constructor(G){
    this.G=G;
    this.world=new Stage(G);
    if(G.A){
      const add=e=>{
        if(G.mode!=='play'||!G.player?.landed)return;
        this.events.push(e);
        return e;
      };
      G.A.onSound=(name,o,take,rate,delay)=>add({name,delay,opts:{...o,take,rate,vr:0,prop:false}});
      G.A.onMix=(cue,...args)=>add({cue,args,delay:0});
    }
  }
  sample(dt){
    const {G}=this,p=G.player;
    if(!p.landed||G.E.time===this.drawn)return;
    this.drawn=G.E.time;
    const t=this.t+=Math.min(.25,dt);
    // A knock is credited on the frame it happens, even if revived.
    // Bleed-outs, finishes and direct eliminations add no second event.
    const damage=Math.max(0,p.damage-this.damage),knocks=Math.max(0,p.knocks-this.knocks);
    this.damage=p.damage;this.knocks=p.knocks;
    const best=(damage||knocks)&&this.plays.add(t,damage,knocks);
    if(best){this.best=best;best.shots=this.ring.slice()}
    for(const ev of this.events)ev.at??=t+ev.delay;
    if(!best&&!p.fired&&t+1e-6<this.next)return;
    this.next=(this.next||0)+1/rate;
    if(this.next<t||this.next>t+1/rate)this.next=t+1/rate;
    const actor=p.alive?p:G.watch?.unit||p;
    // Keep a full skeleton at gameplay time even in first person. The
    // presentation camera may orbit it later but never re-animates it.
    const own=actor===p,{VM}=G;
    const weapon=own?G.E.drawVM&&VM.rig.visible?weaponSlot(p,VM.cur):6:actor.char?.weapon??weaponSlot(actor);
    let body=actor.char;
    if(own){
      if(!this.world.body){
        body=this.world.body=G.CF.create({legend:p.legend,ally:true,muzzleFlash:false});
        G.E.scene.add(body.root);body.setVisible(false);
      }else body=this.world.body;
      body.root.position.set(p.x,p.y,p.z);
      body.root.rotation.y=p.yaw;
      const cut=weapon===5&&p.cut;
      if(cut)cut.load=Math.min(1,cut.age/.13,Math.max(0,(.635-cut.age)/.31));
      body.update(Math.min(.09,this.last<0?dt:t-this.last),{weapon,cut,handle:p.swap>0?Math.sin(Math.PI*p.swap):0,ground:p.ground,air:!p.ground,
        speed:p.speed,moveAngle:p.speed>.3?Math.atan2(-p.vx,-p.vz)-p.yaw:0,
        aimPitch:p.pitch,focus:p.ads>.12||p.speed<6.7,crouch:p.eye<1.46,slide:p.slide>0,
        reloading:p.reload>=0,firing:p.fired,flinch:p.flinch,down:p.down,shove:p.shove,
        helping:p.reviving,dead:!p.alive,floor:floorAt,vy:p.vy});
    }
    const hidden=!body.root.visible;
    body.setVisible(true);
    const q=this.world.save({t,body,hidden,weapon,own,unit:actor});
    if(hidden)body.setVisible(false);
    q.events=this.events;this.events=[];
    prune(this.ring,t-5.9);this.ring.push(q);
    if(this.best&&this.best.end+.074>=t)this.best.shots.push(q);
    this.last=t;
  }
  stop(){
    watchEdits(null);
    if(this.G.A)this.G.A.onSound=this.G.A.onMix=null;
  }
  finish(){
    this.stop();
    const best=this.best||{end:this.last,shots:this.ring};
    this.end=Math.min(this.last,best.end);
    this.start=Math.max(0,this.end-span);
    this.speed=(this.end-this.start)/span;
    if(!(this.speed>0))return false;
    const a=this.shots=best.shots.filter(s=>s.t<=this.end+.074&&s.t>=this.start-.22);
    if(!a.length)return false;
    this.sounds=best.shots.flatMap(q=>q.events).filter(e=>e.at>=this.start-.011&&e.at<this.end)
      .sort((a,b)=>a.at-b.at);
    this.cursor=this.nextSound=0;
    this.ring=[];return true;
  }
  seek(now,orbit){
    const a=this.shots;
    while(this.cursor&&a[this.cursor].t>now)this.cursor--;
    while(this.cursor+1<a.length&&a[this.cursor+1].t<=now)this.cursor++;
    const l=a[this.cursor],r=a[this.cursor+1]||l;
    const t=Math.max(0,Math.min(1,(now-l.t)/Math.max(.001,r.t-l.t)));
    this.world.place(l,r,t);
    const q=t<.5?l:r;
    if(!orbit&&q.hidden)q.body.setVisible(false);
    return q;
  }
  play(time){
    const now=this.start+time*this.speed,{A}=this.G;
    this.seek(now,false);
    const eye=this.G.E.camera;
    A?.setListener(eye.position.x,eye.position.y,eye.position.z,eye.rotation.y);
    // Schedule the original variation, direction, delay and pitch through
    // the same mixer. There is no captured output or encoded media.
    while(this.nextSound<this.sounds.length){
      const h=this.sounds[this.nextSound],delay=(h.at-now)/this.speed;
      if(delay>.035)break;
      this.nextSound++;
      if(delay<-.12||h.skip)continue;
      if(h.cue){
        if(h.cue==='cut')A?.endSpeech(...h.args);
        else A?.accent(...h.args);
        continue;
      }
      // Speech retains its native pitch in short, stretched highlights.
      const speech=h.opts.cat==='call'||h.opts.cat==='callRoom';
      const speed=speech?1:Math.max(.61,this.speed);
      const v=A?._play(h.name,{...h.opts,rate:h.opts.rate*speed,when:Math.max(0,delay),
        shape:h.shape,stretch:1/speed});
      if(v)this.voices.push(v);
    }
  }
  close(hold){
    this.stop();
    if(!hold)this.world.dispose();
    const now=this.G.A?.ctx?.currentTime;
    if(this.voices.includes(this.G.A?.comVoice))this.G.A.endSpeech();
    for(const v of this.voices)if(v.end>now){
      v.g.gain.cancelScheduledValues(now);
      v.g.gain.setTargetAtTime(0,now,.019);
      v.src?.stop(now+.12);
    }
    this.voices.length=0;
    this.ring=this.shots=this.sounds=this.best=this.plays=null;
  }
}