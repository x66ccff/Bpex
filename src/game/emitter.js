import * as THREE from 'three';
import {insignia} from '../ui/insignia.js';
import {LEGENDS} from './defs.js';

const tau=Math.PI*2;
function disc(id,ult){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const c=canvas.getContext('2d');
  c.translate(128,128);
  const bloom=c.createRadialGradient(0,0,20,0,0,125);
  bloom.addColorStop(0,'rgba(255,255,255,.17)');bloom.addColorStop(.71,'rgba(224,248,255,.246)');bloom.addColorStop(1,'rgba(198,238,255,0)');
  c.fillStyle=bloom;c.fillRect(-128,-128,256,256);
  const loop=(r,l,w,start=0)=>{
    c.beginPath();c.arc(0,0,r,start,start+tau*l);c.lineWidth=w;c.stroke();
  };
  c.strokeStyle='rgba(240,255,255,.663)';
  loop(91,1,1.6);loop(78,1,1.2);
  for(let j=0;j<4;j++){
    c.save();c.rotate(j*Math.PI/2);
    loop(96,.139,4,.446);
    for(let i=0;i<15;i++){
      c.fillStyle=i%5?'#b0c4ce':'#fff';
      c.fillRect(-1.1,101,2.2,i%5?4:11);c.rotate(tau/60);
    }
    c.restore();
  }
  c.fillStyle='#ecffff';c.font='900 18px Consolas,monospace';c.textAlign='center';
  c.fillText(ult?'LINK  /  Z':'ACT  /  Q',0,65);
  insignia(c,id,ult,0,-8,50);
  const map=new THREE.CanvasTexture(canvas);map.anisotropy=4;
  return map;
}
const rayVert=`
varying vec2 vUv;
uniform vec3 uTop;
uniform float uRadius;
void main(){
  vUv=uv;
  vec3 p=mix(vec3(0.),uTop,uv.y);
  p.x+=(uv.x-.5)*mix(.013,uRadius,uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const rayFrag=`
varying vec2 vUv;
uniform float uAmp;
uniform vec3 uColor;
uniform float uPhase;
void main(){
  float x=abs(vUv.x-.5);
  float mass=.1+.48*exp(-340.*abs(x-.413))+.046*sin(116.*vUv.x+uPhase*3.);
  float a=mass*pow(1.-vUv.y,1.7)+1.13*exp(-8.7*vUv.y);
  gl_FragColor=vec4(uColor,a*uAmp);
}`;
// The emitter origin follows the hard point on the animated left forearm.
// The projected dial stays oriented towards the wearer as the arm twists.
export class Emitter {
  constructor(root){
    const g=this.node=new THREE.Group();root.add(g);g.visible=false;
    const transparent={transparent:true,depthTest:true,depthWrite:false,toneMapped:false,
      blending:THREE.AdditiveBlending,side:THREE.DoubleSide};
    this.maps=[];
    const mat=new THREE.MeshBasicMaterial({...transparent,map:this.get(1,false)});
    this.screen=new THREE.Mesh(new THREE.PlaneGeometry(1,1),mat);this.screen.renderOrder=6;
    const uniforms={uAmp:{value:0},uPhase:{value:0},uTop:{value:this.screen.position},
       uColor:{value:mat.color},uRadius:{value:0}};
    const beam=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.ShaderMaterial({
      ...transparent,vertexShader:rayVert,fragmentShader:rayFrag,uniforms}));
    beam.frustumCulled=false;beam.renderOrder=5;this.u=uniforms;
    g.add(this.screen,beam);
  }
  get(id,ult){
    const i=id*2+Number(ult);
    return this.maps[i]||(this.maps[i]=disc(id,ult));
  }
  update(hand,cast,phase,power){
    const g=this.node,t=this.screen;
    g.visible=!!cast&&power>.075;
    if(!g.visible)return;
    const {id,ult}=cast;
    g.position.set(.01,.041,.075).applyMatrix4(hand.fore.matrixWorld);
    t.position.set(-.017-.033*power,.038+.079*power,-.017);
    t.rotation.set(-.24,.35,.08+.106*Math.cos(phase*6.28));
    t.scale.setScalar((ult?.092:.076)*(.41+.59*power));
    t.material.map=this.get(id,ult);
    t.material.color.set(LEGENDS[id].hex).multiplyScalar(1.68);
    t.material.opacity=power*.936;
    this.u.uRadius.value=.07*power;
    this.u.uAmp.value=power;
    this.u.uPhase.value=phase;
  }
}