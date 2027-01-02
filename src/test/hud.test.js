import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera} from 'three';

Object.assign(globalThis,{
  localStorage:{getItem(){return null}},Path2D:class {},innerWidth:1280,innerHeight:720,matchMedia:()=>({matches:false}),
  addEventListener(){},document:{addEventListener(){}}
});
const {G}=await import('../game/state.js');
const {HUD}=await import('../ui/hud.js');

function view(w,h){
  const camera=new PerspectiveCamera(62,w/h,.035,400);
  camera.position.y=1.65;camera.updateMatrixWorld();
  const s=Math.max(.62,Math.min(1.5,w/1600,h/900));
  const unit=name=>({name,team:0,alive:true,hp:100,shield:50,shieldMax:50,x:0,y:0,z:0,eye:1.65,yaw:0});
  const p=unit('岚锋'),a=unit('夜枭'),b=unit('白鹭');
  b.down=true;b.downUntil=37;
  Object.assign(p,{ads:1,receipts:[1,2,3].map(()=>({at:12})),summaryUntil:14,interact:{unit:b}});
  Object.assign(G,{t:13,player:p,my:[p,a,b],units:[p,a,b],E:{camera},ring:{closing:false},
    king:p,killfeed:Array(5).fill({}),supplies:[],salvage:[],radio:{until:14}});
  const boxes=[],g=new Proxy({},{get:(target,key)=>target[key]||(()=>{})});
  const hud=Object.assign(Object.create(HUD.prototype),{
    w,h,s,g,occupied:[],text(){},measure:t=>t.length*9*s,
    slant(x,y,width,height){
      if(height>12*s)boxes.push({x,y,w:width,h:height});
    }
  });
  return (angle,apart=.16)=>{
    for(const [v,d,t] of [[a,5.4,angle],[b,7.4,angle+apart]]){
      v.x=Math.sin(t)*d;v.z=-Math.cos(t)*d;
    }
    boxes.length=hud.occupied.length=0;
    hud.drawWorldMarkers(s);
    assert.equal(boxes.length,2);
    return boxes.slice();
  };
}

test('two offscreen squadmates still have separate readable tags during a wipe',()=>{
  for(const [w,h] of [[640,360],[800,600],[1152,648],[1280,720],[1920,1080]]){
    const turn=view(w,h);
    const s=Math.max(.62,Math.min(1.5,w/1600,h/900));
    for(const dir of [-1,1])for(let i=0;i<95;i++){
      const phi=dir*(1.21+i*.018),[a,b]=turn(phi,dir*.11);
      const overlap=(a,b)=>Math.min(a.x+a.w,b.x+b.w)>Math.max(a.x,b.x)&&
        Math.min(a.y+a.h,b.y+b.h)>Math.max(a.y,b.y);
      assert.ok(!overlap(a,b),JSON.stringify({w,h,phi,a,b}));
      for(const box of [a,b]){
        assert.ok(box.x>=0&&box.x+box.w<w);
        if(box.x>w*.6){
          assert.ok(box.y+box.h<=h-146*s);
          assert.ok(!overlap(box,{x:w-225,y:h*.609-12,w:225,h:24}));
        }
      }
    }
  }
});

test('a small correction behind the listener never jumps between margins',()=>{
  for(const [w,h] of [[640,360],[800,600],[1152,648],[1920,1080]]){
    const turn=view(w,h);
    let prev=turn(Math.PI-.53)[0];
    for(let i=-52;i<=52;i++){
      const label=turn(Math.PI+i*.01)[0];
      assert.ok(Math.abs(label.x-prev.x)<w*.04,JSON.stringify({w,i,prev,label}));
      const center=label.x+label.w*.5;
      if(i===0&&w>=1152)assert.ok(Math.abs(center-w*.5)<3);
      if(w<900&&i<32)assert.ok(center>w*.8);
      if(w<900&&i>=32)break;
      prev=label;
    }
  }
});

test('two contacts stay in order while turning past the interaction prompt',()=>{
  for(const [w,h] of [[640,360],[800,600],[1152,648],[1920,1080]]){
    const turn=view(w,h);
    for(let i=0;i<=160;i++){
      const phi=1.29+(1-Math.abs(1-i/80))*1.72;
      const [a,b]=turn(phi,.106);
      assert.ok(a.y+a.h<b.y,JSON.stringify({w,h,phi,a,b}));
    }
  }
});
