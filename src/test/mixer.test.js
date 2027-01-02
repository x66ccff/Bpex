import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

// Exercise the actual scheduler without loading binary takes or starting
// an audio device. Only Web Audio's event targets and clock are replaced.
const {outputFiles:[module]}=await build({
  entryPoints:[fileURLToPath(new URL('../audio/audio.js',import.meta.url))],
  bundle:true,platform:'node',format:'esm',write:false,loader:{'.ogg':'empty'}
});
const {Audio}=await import('data:text/javascript;base64,'+Buffer.from(module.contents).toString('base64'));
function mixer(){
  const param=()=>({value:0,targets:[],cancelScheduledValues(){},
    setValueAtTime(v){this.value=v},linearRampToValueAtTime(){},
    setTargetAtTime(v,t,k){this.targets.push([v,t,k]);this.value=v}});
  const node=()=>({gain:param(),Q:param(),frequency:param(),pan:param(),
    playbackRate:param(),connect(next){return next},disconnect(){},
    start(time,offset=0){this.startTime=time;this.offset=offset},stop(time){this.stopTime=time}
  });
  const a=new Audio();
  a.ctx={currentTime:0,createGain:node,createStereoPanner:node,createBufferSource:node,createBiquadFilter:node,createWaveShaper:node};
  a.buses={weapons:node(),sfx:node(),ui:node(),voice:node()};
  a.speechEQ=param();a.roomEQ=param();a.impactEQ=param();
  a.revIn=node();
  for(const key of ['ar','ar_far','rotary','sg','sg_far','railgun','range','bore','breech','casing',
    'hit_body','hit_shield','hit_headShield','hit_head','visor']){
    a.bank[key]=[{duration:key.endsWith('_far')?1.36:.48}];
  }
  return a;
}

test('a distant shot tracks a turn between muzzle flash and arrival',()=>{
  const a=mixer();
  a.gunshot('ar',{x:60,y:0,z:-80});
  const [v]=a.voices.gunR;
  assert.ok(Math.abs(v.start-100/340)<1e-6);
  assert.ok(v.steer.value>0);
  a.ctx.currentTime=v.start-.03;
  a.setListener(0,0,0,-Math.PI/2);
  assert.ok(v.steer.value<0);
  a.setListener(0,0,0,Math.PI);
  assert.ok(v.filter.frequency.value<v.origin.lp);
});

test('a shot straight ahead can move off centre, keeping a wall between shooter and listener',()=>{
  const a=mixer();
  a.blocked=()=>true;
  a.gunshot('ar',{x:0,z:-14});
  const [v]=a.voices.gunR;
  assert.equal(Math.abs(v.steer.value),0);
  a.setListener(0,0,0,Math.PI/2);
  assert.ok(v.steer.value>.8);
  assert.ok(v.filter.frequency.value<2400);
});

test('a dense burst does not silence a fourth close attacker',()=>{
  const a=mixer();
  const events=[],played=[];
  for(const [start,count,gap,d,angle,rotary] of [
    [0,17,.081,5,125,false],[.021,19,.088,12,-63,false],
    [.567,11,.074,14,35,true],[.9,11,.084,11,-111,false]
  ]){
    const x=d*Math.sin(angle*Math.PI/180),z=-d*Math.cos(angle*Math.PI/180);
    for(let i=0;i<count;i++)events.push([start+i*gap,x,z,rotary]);
  }
  for(const [t,x,z,heavy] of events.sort((a,b)=>a[0]-b[0])){
    a.ctx.currentTime=t;
    a.gunshot('ar',{x,z},'sand',30,heavy);
    const v=a.voices.gunR.at(-1);
    assert.equal(v.origin.x,x);
    assert.ok(Math.abs(v.start-t-Math.hypot(x,z)/340)<1e-6);
    assert.ok(a.voices.gunR.length<=12);
    played.push(v);
  }
  for(const v of played)assert.ok(v.src.stopTime==null||v.src.stopTime>=v.start+.062);
});

test('the fifth helmet impact can replace a fading contact without losing its attack',()=>{
  const a=mixer(),events=[];
  a.onSound=name=>{events.push(name)};
  for(let j=0;j<12;j++){
    a.ctx.currentTime=j*.067;
    a.hit(j%2?'headShield':'head');
    a.hit('body');
    assert.ok(a.voices.hit.length<=4);
  }
  assert.equal(events.filter(k=>k.startsWith('hit_')).length,12);
  assert.equal(events.filter(k=>k==='visor').length,12);
});

test('replay preserves hit, muzzle and spent case gain changes with their timing',()=>{
  const a=mixer(),events=[];
  a.onSound=(name,opts,take,rate)=>{
    const e={name,opts:{...opts,take,rate,vr:0}};
    events.push(e);
    return e;
  };
  a.gunshot('ar',null,'metal');
  a.hit('shield');
  const report=a.reportTail;
  a.ctx.currentTime=.081;
  a.gunshot('ar',null,'metal');
  a.hit('shield');
  const cascade=a.voices.hit.at(-1);
  const b=mixer();
  const replay=(e,stretch=1)=>b._play(e.name,{...e.opts,shape:e.shape,when:0,stretch});
  assert.ok(report.event.shape.length>=9);
  assert.deepEqual(replay(report.event).g.gain.targets,report.g.gain.targets);
  const [value,at,k]=cascade.g.gain.targets[0];
  const slowed=replay(cascade.event,1.5).g.gain.targets[0];
  assert.equal(slowed[0],value);
  assert.ok(Math.abs(slowed[1]-(at-cascade.start)*1.5)<1e-6);
  assert.equal(slowed[2],k*1.5);
  const spent=events.find(e=>e.name==='casing');
  assert.ok(spent.shape[0]<0);
  assert.equal(replay(spent).g.gain.targets[0][1],0);
});

test('planted heel, material and lace sounds follow head turns without brightening a wall',()=>{
  for(const blocked of [false,true]){
    const a=mixer();
    a.foleyLoaded=true;
    for(const k of ['road','sole_lift','fs_asphalt'])a.bank[k]=[{duration:.31}];
    a.blocked=()=>blocked;
    const pos={x:0,y:.085,z:-3.4,left:true,team:1,side:.14};
    a.setListener(0,1.6,0,0);
    a.footstep('asphalt',.81,pos);
    const voices=['boots','step','laces'].map(key=>a.voices[key][0]);
    for(const v of voices){
      assert.equal(v.balance,0);
      assert.ok(v.filter.frequency.value<=v.origin.lp);
    }
    // Moving the runner after the stride must not move the contact.
    pos.x=4;pos.z=10;
    a.ctx.currentTime=.066;
    a.setListener(0,1.6,0,Math.PI/2);
    for(const v of voices)assert.ok(v.steer.value>.7);
    a.ctx.currentTime=.09;
    a.setListener(0,1.6,0,-Math.PI/2);
    for(const v of voices)assert.ok(v.steer.value<-.7);
    const open=voices[1].tone;
    a.ctx.currentTime=.116;
    a.setListener(0,1.6,0,Math.PI);
    if(!blocked)assert.ok(voices[1].tone<open*.5);
    for(const v of voices)assert.ok(v.tone<=v.origin.lp);
    a.ctx.currentTime=.131;
    a.setListener(0,1.6,0,0);
    for(const v of voices){
      assert.ok(v.tone<=v.origin.lp);
      assert.ok(Math.abs(v.balance)<.012);
    }
  }
});

function radio(){
  const a=mixer(),events=[];
  a.bank.radio=[{duration:.23}];
  for(const key of ['com1_40','com2_40']){
    a.bank[key]=[{duration:1.06,sampleRate:16000,getChannelData:()=>new Float32Array(16960)}];
  }
  a.onSound=(name,o,take,rate,delay)=>{
    const event={name,opts:{...o,take,rate,vr:0},delay};
    events.push(event);
    return event;
  };
  a.speak('com2_40',1,.16,1.06);
  return {a,events};
}

test('a burst starting mid-call opens the receiver and releases it after the report',()=>{
  const {a}=radio(),voice=a.buses.voice.gain;
  assert.equal(voice.targets.length,0);
  a.ctx.currentTime=.178;
  a.gunshot('ar');
  assert.equal(voice.targets.length,2);
  const [up,down]=voice.targets;
  assert.ok(up[0]>down[0]&&up[1]<down[1]);
  assert.ok(down[1]-.178<.33);
  a.ctx.currentTime=1.3;
  a.gunshot('ar');
  assert.equal(voice.targets.length,2);
});

test('the end of an order stays in sync with the receiver click and replay',()=>{
  const {a,events}=radio();
  const old=a.comEnd,call=a.comVoice;
  a.ctx.currentTime=.344;
  assert.equal(a.releaseCall('com1_40',.46),undefined);
  const wait=a.releaseCall('com2_40',.613);
  assert.ok(Math.abs(wait-.307)<.001);
  assert.equal(call.src.stopTime,call.end);
  assert.equal(a.speechUntil,call.end);
  assert.equal(old.click.skip,true);
  assert.ok(a.comEnd.start>call.end&&a.comEnd.start-call.end<.1);
  const saved=events.find(e=>e.name==='com2_40');
  assert.equal(saved.opts.release,.613);
  const copy=mixer();
  copy.bank.com2_40=a.bank.com2_40;
  copy.ctx.currentTime=4.01;
  const voice=copy._play(saved.name,saved.opts);
  assert.ok(Math.abs(voice.end-voice.start-.613)<.001);
  assert.equal(voice.src.stopTime,voice.end);
  assert.equal(copy.comEnd,null);
});

test('a late knock lets the word already spoken finish naturally',()=>{
  const {a}=radio(),voice=a.comVoice,release=a.comEnd;
  a.ctx.currentTime=.796;
  assert.equal(a.releaseCall('com2_40',.613),undefined);
  assert.equal(voice.src.stopTime,undefined);
  assert.equal(a.comEnd,release);
  assert.equal(a.speechUntil,voice.end);
});

test('a shortened command hands off at the same audio sample in play and replay',()=>{
  const {a,events}=radio();
  const close={duration:.672};
  a.bank.com2_40s=[close];
  const v=a.comVoice,first=v.src,click=a.comEnd;
  a.ctx.currentTime=.219;
  const remaining=a.releaseCall('com2_40',.613,.462);
  assert.equal(v.src.buffer,close);
  assert.equal(first.stopTime,v.src.startTime);
  assert.equal(first.onended,null);
  assert.ok(Math.abs(v.src.offset-(first.stopTime-v.start))<1e-6);
  assert.ok(Math.abs(remaining-(.672+v.start-.219))<1e-6);
  assert.equal(click.click.skip,true);
  assert.equal(a.releaseCall('com2_40',.613,.462),undefined);
  const saved=events.find(e=>e.name==='com2_40');
  assert.deepEqual([saved.opts.release,saved.opts.join],[.613,.462]);
  const copy=mixer();
  copy.bank=a.bank;
  copy.ctx.currentTime=3.731;
  const echo=copy._play(saved.name,{...saved.opts,when:0});
  assert.equal(echo.src.buffer,close);
  assert.equal(echo.src.offset,v.src.offset);
  assert.ok(Math.abs(echo.end-echo.start-.672)<1e-6);
  assert.equal(copy.comEnd,null);
});

test('if a call has reached the closing vowel it never rewinds the take',()=>{
  const {a,events}=radio();
  const v=a.comVoice,first=v.src;
  a.bank.com2_40s=[{duration:.672}];
  a.ctx.currentTime=.491;
  a.releaseCall('com2_40',.613,.462);
  assert.equal(v.src,first);
  assert.equal(first.stopTime,v.end);
  assert.equal(events.find(e=>e.name==='com2_40').opts.join,0);
});

test('one area hit uses one fracture, the next attack only damps its falling glass',()=>{
  const a=mixer(),events=[];
  for(const k of ['shield_break','splinter','plateFracture'])a.bank[k]=[{duration:.69}];
  a.onSound=(name,o,take,rate)=>{
    const event={name,opts:{...o,take,rate,vr:0}};
    events.push(event);return event;
  };
  a.shieldBreak();a.shieldBreak();
  a.ctx.currentTime=.02;
  a.shieldBreak();
  assert.equal(events.length,3);
  assert.deepEqual(events.map(e=>e.name),['shield_break','splinter','plateFracture']);
  a.ctx.currentTime=.108;
  a.shieldBreak();
  assert.equal(events.length,6);
  for(const e of events.slice(0,3)){
    const [at,gain,tau]=e.shape;
    assert.ok(Math.abs(at+e.opts.when-.108)<1e-6);
    assert.ok(gain>0&&gain<.4&&tau>0);
  }
  for(const e of events.slice(3))assert.equal(e.shape,undefined);
});

test('sustained close fire softens, a fresh attacker and the next tap retain their attack',()=>{
  const a=mixer(),shots=[];
  a.onSound=(name,o)=>{if(name==='ar')shots.push(o.shelf||0)};
  a.gunshot('ar');
  for(let j=1;j<=7;j++){
    a.ctx.currentTime=.081*j;
    a.gunshot('ar');
    assert.ok(shots[j]<shots[j-1]);
  }
  a.gunshot('ar',{x:8,y:0,z:-5});
  a.ctx.currentTime=1;
  a.gunshot('ar');
  assert.deepEqual(shots.slice(-2),[0,0]);
});
