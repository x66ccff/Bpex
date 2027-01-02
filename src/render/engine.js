// Renderer, scenes, cameras, sun + shadows, environment and the frame render.
import * as THREE from 'three';
import {visibility} from './visibility.js';
import { Post } from './post.js';
import { Sky } from './sky.js';
import { TextureFactory } from './textures.js';
import { Materials, patchFog } from './materials.js';
import { SUN_DIR, SUN_COLOR, SUN_INTENSITY, FOG, SKY } from './config.js';

export class Engine {
  constructor(canvas, settings) {
    patchFog();
    this.visibility=visibility();
    this.settings = settings;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.autoClear = false;
    r.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(FOG.color, FOG.density);
    this.camera = new THREE.PerspectiveCamera(76, 1, 0.05, 1400);
    this.camera.rotation.order = 'YXZ';
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(54, 1, 0.01, 10);

    this.tex = new TextureFactory(r);
    this.M = new Materials(this.tex, settings.quality);
    this.sky = new Sky();
    this.scene.add(this.sky.mesh);
    // The sky draws first, after shadow maps. Reserve a disjoint depth
    // interval for first-person geometry only in the main colour pass.
    this.sky.mesh.onAfterRender=(r,scene,cam)=>{
      if(this.front&&cam===this.camera)r.getContext().depthRange(this.front,1);
    };

    // sun
    const sun = (this.sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY));
    sun.castShadow = true;
    const S = settings.quality >= 1.3 ? 4096 : settings.quality >= 0.9 ? 3072 : 2048;
    sun.shadow.mapSize.set(S, S);
    this.shadowExtent = 56;
    Object.assign(sun.shadow.camera, { left: -this.shadowExtent, right: this.shadowExtent, top: this.shadowExtent, bottom: -this.shadowExtent, near: 1, far: 600 });
    sun.shadow.bias = -0.00025;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 1.35;
    this.roomLamp = new THREE.SpotLight(0xffdeb5,0,7.2,1.43,.76,2);
    this.scene.add(this.roomLamp.target);
    this.scene.add(sun, sun.target, this.roomLamp);
    this.hemi = new THREE.HemisphereLight(SKY.zenith.clone().lerp(new THREE.Color(1, 1, 1), 0.5), SKY.ground, 0.22);
    this.scene.add(this.hemi);
    const env = this.sky.makeEnvironment(r);
    this.scene.environment = env;
    this.scene.environmentIntensity = .94;

    // viewmodel lighting: crisp key + cool rim + bounce
    const vsun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY * 1.05);
    vsun.position.copy(SUN_DIR).multiplyScalar(10);
    const vrim = new THREE.DirectionalLight(0x88ccff, 1.8);
    vrim.position.set(4, 3, 5);
    this.vmSun = vsun;
    this.vmScene.add(vsun, vrim, new THREE.HemisphereLight(0xd8e8ff, 0x7c5c42, 0.45));
    this.vmScene.environment = env;
    this.vmScene.environmentIntensity = 1.25;

    this.lobby = new THREE.Scene();
    this.lobby.environment = env;
    this.lobby.environmentIntensity = .82;
    this.inLobby = false;
    this.post = new Post(r);
    this.time = 0;
    this.drawVM = true;
    this._v = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.lightBasis=new THREE.Matrix4().lookAt(new THREE.Vector3(), SUN_DIR.clone().negate(), new THREE.Vector3(0,1,0));
    this.toLight=this.lightBasis.clone().invert();
    this.snap=new THREE.Vector3();
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight, q = this.settings.quality;
    const pr = Math.min(devicePixelRatio * q, 2, (2560 / w) * q);
    this.pr = pr;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.floor(w * pr), Math.floor(h * pr), false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = this.vmCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.updateProjectionMatrix();
    this.post.setSize(w * pr, h * pr);
  }
  updateInterior(rooms, dt) {
    const p=this.camera.position, lamp=this.roomLamp;
    let light=0;
    for (const r of rooms) {
      if (p.y<r.y0 || p.y>r.y1) continue;
      const inward=Math.min(r.w-Math.abs(p.x-r.x), r.d-Math.abs(p.z-r.z));
      if(inward<0) continue;
      lamp.position.set(r.x,r.lightY,r.z);
      lamp.target.position.set(r.x,r.y0,r.z);
      lamp.color.setHex(r.tint);
      lamp.distance=Math.max(6.3,r.y1-r.y0+3);
      light=(12+3*(r.y1-r.y0))*THREE.MathUtils.smoothstep(inward,0,1.4);
      break;
    }
    lamp.intensity=THREE.MathUtils.damp(lamp.intensity,light,17,dt);
  }
  updateSun() {
    // shadow frustum follows the camera, snapped to texels to avoid shimmering
    const c = this.camera.position, s = this.sun, ext = c.y > 38 ? 164 : this.shadowExtent;
    const shadow = s.shadow.camera;
    if (shadow.right !== ext) {
      Object.assign(shadow, {left:-ext, right:ext, top:ext, bottom:-ext});
      shadow.updateProjectionMatrix();
    }
    const texel = (ext * 2) / s.shadow.mapSize.x;
    // Scale the bias in world units. A fixed amount can lift shadows clear of shoes.
    s.shadow.bias=-texel*1.03/(shadow.far-shadow.near);
    s.shadow.normalBias=texel*.7;
    const fwd = this._v.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    fwd.y = 0; fwd.normalize().multiplyScalar(ext * 0.45);
    const cx = c.x + fwd.x, cz = c.z + fwd.z;
    // snap in light space
    const p=this.snap.set(cx,0,cz).applyMatrix4(this.toLight);
    p.x = Math.round(p.x / texel) * texel; p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(this.lightBasis);
    s.target.position.copy(p);
    s.position.copy(p).addScaledVector(SUN_DIR, 300);
    s.target.updateMatrixWorld();
  }
  sunScreen() {
    // sun screen position + visibility for lens flare
    const P = this.post.params;
    const v = this._v.copy(SUN_DIR).multiplyScalar(1000).add(this.camera.position).project(this.camera);
    const fwd = this.forward.set(0,0,-1).applyQuaternion(this.camera.quaternion);
    const facing = fwd.dot(SUN_DIR);
    P.sunUv.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    let vis = facing > 0 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(v.x), Math.abs(v.y)), .84, 1.2) : 0;
    if (this.sunOccluded && (vis > 0 || this.drawVM)) {
      this.inShade = this.sunOccluded(this.camera.position);
      if (this.inShade) vis = 0;
    }
    P.sunVisT = vis;
    P.sunVis += ((P.sunVisT ?? 0) - P.sunVis) * 0.25;
    P.sunCol.copy(SUN_COLOR);
  }
  render(dt) {
    this.time += dt;
    const r = this.renderer;
    this.sky.uniforms.uTime.value = this.time;
    if (this.inLobby) this.post.params.sunVis = 0;
    else {
      this.camera.updateMatrixWorld();
      this.updateSun();
      this.sunScreen();
    }
    r.info.reset();
    r.setRenderTarget(this.post.scene);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    const front=this.front=this.drawVM&&!this.inLobby?1/16:0;
    if(this.inLobby)r.render(this.lobby,this.camera);
    else{
      try{
        this.visibility.select(this.camera,this.sun);
        r.render(this.scene,this.camera);
      }finally{this.visibility.restore()}
    }
    if (front) {
      const blend = 1 - Math.exp(-dt * 12);
      this.vmSun.position.copy(SUN_DIR).transformDirection(this.camera.matrixWorldInverse).multiplyScalar(10);
      this.vmSun.intensity += (SUN_INTENSITY * (this.inShade ? .12 : 1.05) - this.vmSun.intensity) * blend;
      this.vmScene.environmentIntensity += ((this.inShade ? .78 : 1.25) - this.vmScene.environmentIntensity) * blend;
      const gl=r.getContext();
      gl.depthRange(0,front);
      try{r.render(this.vmScene, this.vmCamera)}
      finally{gl.depthRange(0,1);this.front=0}
    }
    this.post.render(this.time, this.camera,front);
  }
}
