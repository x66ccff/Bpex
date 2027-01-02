import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(globalThis, {
  innerWidth:1280,innerHeight:720,matchMedia:()=>({matches:false}),
  addEventListener(){},document:{addEventListener(){}}
});
const {G}=await import('../game/state.js');
const {ground,addBoxC,removeBox}=await import('../world/collision.js');
const {initBot,updateBot,buildNav}=await import('../game/ai.js');
const {makeUnit}=await import('../game/combat.js');
const {resetComms}=await import('../game/comms.js');
const {newOpposition}=await import('../game/opposition.js');
buildNav();
function yard(){
  const team=[0,1,2].map(i=>{
    const unit=makeUnit({name:'runner'+i,id:i,team:0,legend:i,air:false,landed:true});
    if(i)initBot(unit);
    return Object.assign(unit,{isPlayer:i===0,ground:true,x:0,y:ground(0,32),z:32,yaw:0,
      speed:0,pitch:-.021,eye:.97,height:1.15,ads:1,lastHit:-40,fireTimer:20});
  });
  const [p,a,b]=team;
  Object.assign(G,{t:38,my:team,squads:[team],units:team,player:p,bots:team.slice(1),mode:'play',
    ring:{r:180,x:0,z:0},grenades:[],ping:null,opposition:newOpposition(2),
    buffs:{speedUntil:0,linkUntil:0},MAP:{pads:[],lifts:[]},killfeed:[],actions:[]});
  for(const u of [a,b])Object.assign(u.ai,{brain:0,slideCd:0,dodgeCd:10,fragAt:1e6,abilCd:1e6,frags:0});
  b.alive=false;
  resetComms();
  return {p,a,b};
}
function place(u,x,z){
  Object.assign(u,{x,y:ground(x,z),z});
}
function mark(a,x=1.54,d=2.21){
  place(a,x,32-d);
  G.ping={x:-8.2,z:a.z-1.4,kind:0,start:G.t,until:G.t+24};
}
function move(a,dt){
  G.t+=dt;
  updateBot(a,dt);
}

test('rally clears the optic even as the player strafes into the yielding side',t=>{
  t.mock.method(Math,'random',()=>.62);
  for(const fps of [30,60,90])for(const strafe of [0,3.1,-3.1,4.15,-4.15]){
    const {p,a}=yard();
    if(Math.abs(strafe)>3.1)Object.assign(p,{eye:1.65,height:1.8});
    mark(a);
    let near=Infinity,cross=false;
    for(let i=0;i<fps*2.7;i++){
      p.vx=i<fps*.66?strafe:0;
      p.x+=p.vx/fps;
      move(a,1/fps);
      near=Math.min(near,Math.hypot(a.x-p.x,a.z-p.z));
      if(Math.abs(a.x-p.x)<.24){
        cross=true;
        assert.ok(a.z>p.z+.47,'front crossing at '+fps+' Hz, strafe '+strafe);
      }
    }
    assert.ok(cross);
    assert.ok(near>.86,'clearance '+near);
    assert.ok(Math.hypot(a.x-a.ai.goal.x,a.z-a.ai.goal.z)<1.3);
  }
});
test('a blocked rear passage cannot become a rally waypoint',t=>{
  t.mock.method(Math,'random',()=>.62);
  const {a}=yard();
  const wall=addBoxC(0,33.18,4,.44,ground(0,33.18),2.4);
  try{
    mark(a);
    for(let i=0;i<120;i++){
      move(a,1/60);
      assert.ok(!a.ai.detour);
      assert.ok(a.z<32.64);
    }
    assert.ok(Math.hypot(a.x-a.ai.goal.x,a.z-a.ai.goal.z)<1.3);
  }finally{removeBox(wall)}
});
test('a new casualty immediately takes priority over the route around the leader',t=>{
  t.mock.method(Math,'random',()=>.62);
  const {a,b}=yard();
  mark(a);
  for(let i=0;i<12;i++)move(a,1/60);
  assert.ok(a.ai.detour);
  place(b,6.2,30);
  Object.assign(b,{alive:true,down:true,downUntil:G.t+26});
  a.ai.brain=0;
  for(let i=0;i<16;i++)move(a,1/60);
  assert.equal(a.ai.reviving===b,true);
  assert.ok(a.vx>1);
});
test('an order across a clear lane respects the slide cooldown',t=>{
  t.mock.method(Math,'random',()=>.62);
  for(const fps of [30,60,90])for(const ready of [true,false]){
    const {a}=yard();
    mark(a,2.66,6.91);
    if(!ready)a.ai.slideCd=4;
    let slide=0;
    for(let i=0;i<fps*2;i++){
      move(a,1/fps);
      if(a.ai.dipUntil>G.t&&a.ai.slideT)slide+=1/fps;
    }
    if(ready)assert.ok(slide>.15&&slide<.5,'slide time '+slide);
    else assert.equal(slide,0);
  }
});

test('a sliding leader gets the lane and a buffed teammate keeps up',t=>{
  t.mock.method(Math,'random',()=>.62);
  for(const boost of [true,false]){
    const {p,a}=yard();
    const dt=1/60;
    mark(a,1.24,2.21);
    if(boost)G.buffs.speedUntil=G.t+6;
    let gap=9;
    for(let i=0;i<125;i++){
      p.slide=boost?0:Math.max(0,.68-i*dt);
      p.vx=i>40?0:boost?6.059:9.65*Math.exp(-.715*i*dt);
      p.x+=p.vx*dt;
      move(a,dt);
      gap=Math.min(gap,Math.hypot(a.x-p.x,a.z-p.z));
    }
    assert.ok(gap>.8, 'clearance '+gap);
    assert.ok(Math.hypot(a.x-a.ai.goal.x,a.z-a.ai.goal.z)<1.3);
  }
});
