import {test} from 'node:test';
import assert from 'node:assert/strict';

Object.assign(globalThis,{
  innerWidth:1280,innerHeight:720,matchMedia:()=>({matches:false}),
  addEventListener(){},document:{addEventListener(){}}
});
const {G}=await import('../game/state.js');
const {focusCall,updateComms,resetComms}=await import('../game/comms.js');

function keyUp(audio=true){
  const unit=(legend,team,z)=>({name:'A'+legend,team,legend,x:0,y:0,z,ads:1,eye:1.65,
    yaw:0,alive:true,hp:100,shield:0,lastShot:-5,lastHit:-5,ai:{}});
  const p=unit(0,0,32),mate=unit(2,0,31),target=unit(1,1,24);
  const cuts=[];
  Object.assign(G,{mode:'play',t:25,radio:null,player:p,my:[p,mate],units:[p,mate,target],
    ring:null,pair:null,watch:null,grenades:[],FX:{alpha:{obscures:()=>false}},
    A:audio?{speak(){},focusPing(){},comVoice:{},releaseCall(...args){cuts.push(args);return .32}}:null});
  resetComms();
  const roll=Math.random;
  try{Math.random=()=>.25;focusCall(mate,target,100,true)}
  finally{Math.random=roll}
  G.t+=.16;
  updateComms();
  assert.equal(G.radio?.text,'碎甲了，打他！');
  G.t+=.13;
  return {target,cuts};
}

test('a new ping cannot redirect the current sentence to a different opponent',()=>{
  for(const flag of ['down','eliminated']){
    const {target,cuts}=keyUp();
    const next={...G.focus,enemy:{...target,x:2,team:2},next:G.t+1,scan:G.t+1};
    G.focus=next;
    if(flag==='down')target.down=true;
    else target.alive=false;
    updateComms();
    updateComms();
    assert.equal(G.focus,next);
    assert.equal(cuts.length,1);
    assert.equal(cuts[0][0],'com2_40');
    assert.ok(cuts[0][2]>0&&cuts[0][2]<cuts[0][1]);
    assert.equal(G.radio.text,'碎甲了！');
    assert.equal(G.radio.voiceUntil,G.t+.32);
    assert.equal(G.radio.targetPing,null);
  }
});

test('muting voice preserves the shorter subtitle, late knocks keep spoken words',()=>{
  let {target}=keyUp(false);
  target.down=true;
  updateComms();
  assert.equal(G.radio.text,'碎甲了！');
  assert.equal(G.radio.voiceUntil,G.radio.start+G.radio.order.cut);
  const late=keyUp();
  G.A.releaseCall=()=>undefined;
  late.target.down=true;
  updateComms();
  assert.equal(G.radio.text,'碎甲了，打他！');
  assert.equal(G.radio.targetPing,null);
});

test('a knock on a different target cannot stop an order or a grenade warning',()=>{
  const {target,cuts}=keyUp();
  G.focus={...G.focus,enemy:{...target,down:true}};
  updateComms();
  assert.equal(G.radio.text,'碎甲了，打他！');
  G.radio={text:'手雷！',voiceUntil:G.t+1};
  G.comms.warning=G.t+1;
  target.down=true;
  updateComms();
  assert.equal(G.radio.text,'手雷！');
  assert.deepEqual(cuts,[]);
});
