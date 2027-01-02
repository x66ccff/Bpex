import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {visibility,stones} from '../render/visibility.js';

const pose=new T.Matrix4(),tint=new T.Color();
function instances(points){
  const o=new T.InstancedMesh(new T.BoxGeometry(.3,.4,.3),new T.MeshStandardMaterial(),points.length);
  points.forEach(([x,y,z],i)=>{
    o.setMatrixAt(i,pose.makeTranslation(x,y,z));
    o.setColorAt(i,tint.setRGB((i+1)/10,.3,.4));
  });
  return o;
}

function sample(meshes){
  const sun=new T.DirectionalLight(),cam=new T.PerspectiveCamera(63,1,.05,180);
  sun.position.set(0,10,.01);sun.target.updateMatrixWorld();
  const view=visibility();view.register(meshes);
  return angle=>{
    cam.rotation.y=angle;cam.updateMatrixWorld();
    try{
      view.select(cam,sun);
      return meshes.map(m=>Array.from({length:m.count},(_,i)=>{
        m.getMatrixAt(i,pose);m.getColorAt(i,tint);
        return [pose.elements[12],pose.elements[13],pose.elements[14],Math.round(tint.r*10)];
      }));
    }finally{view.restore()}
  };
}

test('a turn, a shadow-only caster and an edited tree keep stable instance identities',()=>{
  const points=[[0,0,71],[0,0,-55],[2,0,2],[0,-900,-55],[88,0,0]];
  const a=instances(points),b=instances(points);
  const original=a.instanceMatrix;
  const paint=sample([a,b]);
  const forward=[[0,0,-55,2],[2,0,2,3]];
  assert.deepEqual(paint(0),[forward,forward]);
  const back=[[0,0,71,1],[2,0,2,3]];
  assert.deepEqual(paint(Math.PI),[back,back]);
  b.setColorAt(0,tint.setRGB(.8,.2,.1));b.instanceColor.needsUpdate=true;
  assert.equal(paint(Math.PI)[1][0][3],8);
  for(const m of [a,b]){
    m.setMatrixAt(0,pose.makeTranslation(0,-900,71));m.instanceMatrix.needsUpdate=true;
  }
  assert.deepEqual(paint(Math.PI)[0],[[2,0,2,3]]);
  assert.equal(a.instanceMatrix,original);
  assert.equal(a.count,points.length);
});

test('stone cells keep colours attached and the camera can see a displaced stone after a crater',()=>{
  const m=instances([[0,0,71],[0,2,-55],[98,3,12],[.875,3,-54]]);
  const tiles=stones(m);
  assert.equal(tiles.length,3);
  assert.equal(tiles.reduce((n,t)=>n+t.count,0),m.count);
  const two=tiles.find(t=>t.count===2);
  for(let i=0;i<two.count;i++){
    two.getMatrixAt(i,pose);two.getColorAt(i,tint);
    assert.equal(pose.elements[14],i-55);
    assert.equal(Math.round(tint.r*10),i*2+2);
    pose.elements[13]-=1.25;
    two.setMatrixAt(i,pose);
    assert.ok(two.boundingSphere.containsPoint(new T.Vector3().setFromMatrixPosition(pose)));
  }
});
