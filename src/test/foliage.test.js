import test from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,PlaneGeometry} from 'three';
import {foliage,species,locate,concealed} from '../world/foliage.js';

function patch(alpha=255){
  const data=new Uint8Array(32*32*4);
  for(let i=3;i<data.length;i+=4)data[i]=alpha;
  const image={width:32,getContext:()=>({getImageData:()=>({data})})};
  const map=foliage({image});
  const plane=new PlaneGeometry(4,4);
  plane.computeBoundingSphere();
  return {crown:species(plane,map)};
}
const sight=tracking=>concealed(0,0,0,0,0,-24,tracking);
const pose=(x,z)=>new Matrix4().makeTranslation(x,0,z);

test('foliage follows a moving crown and a new round clears the old sightline',()=>{
  const tree=patch();locate(tree,pose(0,-11));
  assert.equal(sight(),true);
  locate(tree,pose(1.8,-11).makeRotationY(Math.PI/2).setPosition(1.8,0,-11));
  assert.equal(sight(),false);
  locate(tree,pose(0,-900));
  assert.equal(sight(),false);
  locate(tree,pose(0,-11));
  assert.equal(sight(),true);
  patch();
  assert.equal(sight(),false);
});

test('leaves outside the segment, beside the eye and transparent gaps do not mask a target',()=>{
  const tree=patch();
  for(const z of [10,-30,-1]){locate(tree,pose(0,z));assert.equal(sight(),false)}
  locate(patch(0),pose(0,-9));
  assert.equal(sight(),false);
});

test('a weak glimpse can maintain contact but stacked crowns break tracking',()=>{
  const tree=patch(180);locate(tree,pose(0,-7));
  assert.equal(sight(),true);
  assert.equal(sight(true),false);
  locate({crown:tree.crown},pose(0,-12));
  assert.equal(sight(true),true);
});
