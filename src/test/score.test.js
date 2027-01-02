// Run with node --test src/test/score.test.js from the project root.
import {test} from 'node:test';
import assert from 'node:assert/strict';

// The gameplay modules normally read viewport settings at load time.
Object.assign(globalThis, {
  innerWidth: 1280, innerHeight: 720, matchMedia: () => ({matches:false}),
  addEventListener(){}, document: {addEventListener(){}}
});
const {G} = await import('../game/state.js');
const {makeUnit,damage,revive,recoverVitals} = await import('../game/combat.js');
const {resetComms} = await import('../game/comms.js');
const {newOpposition} = await import('../game/opposition.js');
const {Plays} = await import('../game/reel.js');

function match(){
  Object.assign(G, {
    mode:'play', t:10, units:[], dmgNums:[], killfeed:[], dirHits:[],
    hit:{t:0}, clinch:null, scoreOrder:0, opposition:newOpposition(2),
    buffs:{speedUntil:-1,linkUntil:-1}
  });
  G.squads=[0,1,2].map(team => [0,1,2].map(legend => {
    const u=makeUnit({name:team+'-'+legend,team,legend,air:false,landed:true});
    G.units.push(u);
    return u;
  }));
  G.my=G.squads[0];
  G.player=G.my[0];
  G.player.isPlayer=true;
  resetComms();
  return [G.player,...G.squads[1]];
}

test('only effective standing damage contributes to the scoreboard and HUD',()=>{
  const [p,u]=match();
  Object.assign(u,{hp:40,shield:0});
  p.shield=0;
  damage(u,200,p);
  assert.equal(u.down,true);
  assert.deepEqual([p.damage,p.knocks,p.shield,p.bonusSum],[40,1,40,30]);
  damage(u,34,p);
  assert.equal(u.hp,66);
  damage(u,97,p);
  assert.deepEqual([p.damage,p.knocks,p.shield,p.kills],[40,1,40,1]);
  assert.deepEqual([u.personal,p.receipts[0].damage,G.opposition.dealt],[40,40,40]);
  assert.deepEqual(G.dmgNums.map(d=>d.v),[40]);
});

test('each new knock counts, and a wipe cannot pay again',()=>{
  const [p,a,b,c]=match();
  Object.assign(p,{shieldMax:125,shield:0,evo:1200});
  damage(a,300,p);
  damage(a,72,p);
  revive(a);
  damage(a,200,p);
  assert.deepEqual([p.damage,p.knocks,a.personal],[217,2,67]);
  assert.deepEqual(G.dmgNums.map(d=>d.v),[67]);
  damage(b,400,p);
  p.shield=0;
  damage(c,200,p);
  assert.deepEqual([p.damage,p.knocks,p.kills,p.shield],[517,3,3,37]);
});

test('the same armour rules apply to squadmates and opponents',()=>{
  for(const team of [0,2]){
    const [,a]=match();
    const u=G.squads[team][1];
    Object.assign(u,{shieldMax:125,shield:0,evo:1200});
    damage(a,171,u);
    damage(a,100,u);
    assert.deepEqual([u.damage,u.knocks,u.kills,u.shield],[150,1,1,67]);
    damage(u,5,u,{self:true});
    assert.equal(u.damage,150);
  }
});

test('the five-second recovery delay starts over on shield damage',()=>{
  for(const hz of [20,60,144]){
    const [p,a]=match();
    const advance = seconds => {
      for(let i=0;i<hz*seconds;i++){G.t+=1/hz;recoverVitals(1/hz)}
    };
    damage(p,10,null);
    advance(4);
    damage(p,5,a);
    advance(5);
    assert.deepEqual([p.hp,p.shield],[90,45]);
    advance(1);
    assert.deepEqual([p.hp,p.shield],[95,45]);
  }
});

test('5s includes both endpoints and gives each knock exactly 100 points',()=>{
  const r=new Plays();
  r.add(1,120,1);
  r.add(6,180,1);
  r.add(6.001,1,0);
  r.add(12,499,0);
  assert.deepEqual(r.best,{score:500,knocks:2,damage:300,start:1,end:6,peak:6});
  r.add(12,2,0);
  assert.equal(r.best.score,501);
});

test('rolling best agrees with all 5s windows across frame rates',()=>{
  for(const hz of [20,30,60,144]){
    const r=new Plays(), all=[];
    let best=0;
    for(let i=0;i<360;i++){
      const t=Math.floor((i+1)*hz*.127)/hz;
      const damage=1+i*91%83, knocks=i%19?0:i%3+1;
      all.push([t,damage+100*knocks]);
      r.add(t,damage,knocks);
      best=Math.max(best,all.reduce((s,[at,points])=>s+(at>=t-5-1e-6?points:0),0));
      assert.equal(r.best.score,best);
      assert.equal(r.best.end-r.best.start,5);
    }
  }
});

test('a wipe promotes only its own downs and keeps the weapon that did the damage',()=>{
  const [p,a,b,c]=match();
  Object.assign(p,{shieldMax:125,shield:0,evo:1200});
  damage(a,300,p,{item:0});
  G.t+=.33;
  damage(b,300,p,{item:5});
  const order=G.killfeed.slice();
  assert.deepEqual(order.map(k=>[k.b,k.kind,k.item]),[[b.name,'knock',5],[a.name,'knock',0]]);
  G.t+=.42;
  p.shield=0;
  damage(c,300,p,{item:2});
  assert.deepEqual(G.killfeed.map(k=>[k.b,k.kind,k.item]),
    [[c.name,'kill',2],[b.name,'kill',5],[a.name,'kill',0]]);
  assert.equal(G.killfeed[1],order[0]);
  assert.equal(G.killfeed[2],order[1]);
  assert.deepEqual([p.damage,p.knocks,p.kills,p.shield],[450,2,3,37]);
});
test('a revived victim and a teammate finishing a target keep distinct attributions',()=>{
  const [p,a,b]=match();
  damage(a,150,p,{item:0});
  G.t+=1;
  revive(a);
  G.t+=.65;
  damage(a,150,p,{item:3});
  const armour=p.shield,scored=p.damage;
  damage(a,120,p,{punch:true});
  assert.deepEqual([p.shield,p.damage],[armour,scored]);
  assert.deepEqual(G.killfeed.map(k=>[k.a,k.kind,k.item]),[[p.name,'kill',7],[p.name,'knock',0]]);
  damage(b,150,p,{item:5});
  damage(b,125,G.my[1],{item:6});
  assert.deepEqual(G.killfeed.slice(0,2).map(k=>[k.a,k.kind,k.item]),
    [[G.my[1].name,'kill',6],[p.name,'knock',5]]);
});
