import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {instanceCover,poseSheet,raycast,hitInfo,removeBox,falling} from '../world/collision.js';

test('a tree instance transforms local bark faces into exact world shot distances',()=>{
  const geo=new T.BoxGeometry(1,1,1),m=new T.MeshStandardMaterial();
  const bark=instanceCover([new T.Mesh(geo,m)],'trunk');
  const tree={},frame={tree,boxes:[]},b=tree.wood=bark(frame);
  const o=new T.Vector3(12,5,11),d=new T.Vector3(0,0,-1);
  const shot=limit=>raycast(o,d,limit,{terrain:false});
  for(const scale of [.73,1,1.57]){
    b.scale=scale;
    b.pose.makeRotationY(.31).scale(new T.Vector3(scale,scale,scale)).setPosition(12,5,0);
    poseSheet(b);
    const expected=11-.5*scale/Math.cos(.31);
    assert.equal(shot(expected-.01),expected-.01);
    assert.equal(hitInfo.box,null);
    assert.ok(Math.abs(shot(expected+.01)-expected)<1e-6);
    assert.equal(hitInfo.box,b);
    assert.ok(hitInfo.normal.z>.94&&hitInfo.normal.x>.29);
    assert.ok(Number.isInteger(b.face));
    b.broken=true;
    assert.equal(shot(30),30);
    falling.add(b);
    assert.ok(Math.abs(shot(30)-expected)<1e-6);
    falling.delete(b);b.broken=false;
  }
  removeBox(b);
  assert.equal(shot(30),30);
  m.dispose();geo.dispose();
});
