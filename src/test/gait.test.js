import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Object3D,Vector3} from 'three';
import {Character,makeTemplate} from '../game/character.js';

// Exercise the real skeleton and IK. No renderer, model textures or audio.
function rig(legend){
  const sockets=[new Object3D(),new Object3D()];
  const gear={sockets,issue:()=>({pieces:Array.from({length:7},()=>new Object3D()),
    mag:new Object3D(),bolt:new Object3D(),unfold(){},select(){},grip:sockets})};
  const c=new Character({...makeTemplate(legend),legend,gear,parts:[],far:[]});
  c.t=10;
  c.phase=.28;
  c.blink=20;
  return c;
}

function run(legend,hz,route){
  const c=rig(legend),r=c.root,dt=1/hz;
  const last=[new Vector3(),new Vector3()];
  const rows=[];
  for(let frame=-Math.round(hz*.7);frame<hz*6.2;frame++){
    const {v,angle,duck}=route(frame*dt);
    r.position.x-=Math.sin(angle)*v*dt;
    r.position.z-=Math.cos(angle)*v*dt;
    r.updateMatrixWorld(true);
    c.update(dt,{weapon:0,ground:true,pivot:true,lod:0,focus:true,speed:v,
      moveAngle:v>.3?angle:0,crouch:duck,floor:()=>0});
    r.updateMatrixWorld(true);
    const feet=[16,19].map((id,j)=>{
      const matrix=c.bones[id].matrixWorld;
      const ankle=new Vector3().setFromMatrixPosition(matrix);
      const m=matrix.elements;
      const floor=ankle.y-.085*m[5]+(m[9]>.001?-.177:.068)*m[9];
      const speed=last[j].distanceTo(ankle)*hz;
      last[j].copy(ankle);
      return {speed,floor,ankle,long:new Vector3(0,0,-1).transformDirection(matrix)};
    });
    if(frame>=0)rows.push({feet,v});
  }
  return rows;
}
test('quick reversal under aim keeps grounded ankles from snapping into the idle stance',()=>{
  for(const [i,hz] of [30,60,90].entries())for(const limit of [2.2,4.4]){
    const rows=run(i,hz,t=>{
      const v=limit*Math.sin(t*3.2+.78);
      return {v:Math.abs(v),angle:v<0?Math.PI:0};
    });
    const peak=Math.max(...rows.flatMap(x=>x.feet.map(f=>f.speed)));
    const low=Math.max(...rows.filter(x=>x.v<.58).flatMap(x=>x.feet.map(f=>f.speed)));
    const label=hz+' Hz reversal at '+limit+' m/s';
    assert.ok(peak<10.3,label+' peak '+peak);
    assert.ok(low<4.25,label+' near-standstill '+low);
  }
});

test('on-aim retreat uses low recovery and keeps a boot near the floor',()=>{
  for(const [i,hz] of [30,60,90].entries()){
    const rows=run(i,hz,()=>({v:4.4,angle:Math.PI}));
    const lifted=rows.filter(x=>x.feet.every(f=>f.floor>.037));
    assert.ok(lifted.length<rows.length*.08);
    const soles=rows.flatMap(x=>x.feet.map(f=>f.floor));
    assert.ok(Math.min(...soles)>-.008);
    assert.ok(Math.max(...soles)<.156);
    assert.ok(Math.max(...soles)>.073);
  }
});

test('passing boots stay apart while strafing and crouching',()=>{
  const fromToe=[0,.042,.086,.129,.171];
  for(const [i,yaw] of [-76,90,104].entries())for(const v of [2.2,4.4]){
    const rows=run(i,60,t=>({v,angle:yaw*Math.PI/180,duck:t>3}));
    for(const {feet} of rows){
      const [a,b]=feet;
      for(const x of fromToe)for(const y of fromToe){
        const left=a.ankle.clone().addScaledVector(a.long,x);
        const right=b.ankle.clone().addScaledVector(b.long,y);
        assert.ok(left.distanceTo(right)>.114);
      }
    }
  }
});

test('a low slide supports the upper body and gives the rifle back to both hands',()=>{
  for(const [i,hz] of [30,60,90].entries()){
    const c=rig(i),root=c.root,dt=1/hz;
    let low=2,hand=2,head=0,peak=0;
    for(let j=-hz/2;j<hz*.91;j++){
      const t=j*dt,slide=t>=0&&t<.391,v=10.51*Math.exp(-.9*Math.max(t,0));
      root.position.z-=v*dt;
      root.updateMatrixWorld(true);
      c.update(dt,{weapon:0,pivot:true,lod:0,focus:true,speed:v,slide,fold:1,
        dip:slide&&t<.351,moveAngle:0,crouch:t>=-.08&&t<.418,floor:()=>0});
      root.updateMatrixWorld(true);
      const wrist=c.bones[9].matrixWorld.elements[13];
      const y=c.bones[5].matrixWorld.elements[13];
      if(t>=0)peak=Math.max(peak,Math.abs(y-head)*hz);
      head=y;
      low=Math.min(low,y);
      hand=Math.min(hand,wrist);
      assert.ok(wrist>0&&Number.isFinite(y));
      if(t>.21&&t<.31)assert.ok(c.gear.pieces[6].visible);
    }
    assert.ok(low>.35&&low<.63);
    assert.ok(hand<.09);
    assert.ok(peak<9.3);
    assert.ok(head>1.24);
    assert.ok(c.gear.pieces[4].visible&&!c.gear.pieces[6].visible);
  }
});
