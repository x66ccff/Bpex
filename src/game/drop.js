// Drop sequence: dropship flight (3rd-person orbit cam), jump, skydive steering, landing,
// bot squad releases and teammate formation.
import * as THREE from 'three';
import { G, toast, banner } from './state.js';
import { settings } from '../core/settings.js';
import { down, hit, input } from '../core/input.js';
import { GeoBuilder } from '../world/geo.js';
import { topAt, query, raycast, moveUnit, floorAt, footSurface } from '../world/collision.js';
import { freeSpot } from './ai.js';
import { clamp, lerp, damp } from '../core/math.js';

const EXIT_Y=109, SHIP_Y=EXIT_Y+9, Z0 = 160, SPEED = 32, AUTO_JUMP = 9.6;
const _v = new THREE.Vector3();

export function buildShip(M) {
  // Kestrel tandem-thrust orbital freighter
  const B = new GeoBuilder(M);
  const hull = 0xd2cdc3, slate = 0x454d54, dark = 0x22272c, red = 0xc83a24, yellow = 0xd9a826;
  // main faceted armored fuselage (extruded side profile)
  const sideProf = [[-15.5, -1.0], [-12.0, -2.5], [10.5, -2.5], [14.0, -1.2], [14.0, 2.2], [8.0, 3.2], [-6.0, 3.0], [-11.5, 1.5], [-15.5, 0.2]];
  B.extrude(sideProf, 5.4, 0, 0, 0, hull, 'paint', { ry: -Math.PI / 2, bevel: 0.32 });
  // upper armored dorsal spine + dark trim
  B.box(3.4, 1.1, 17, 0, 3.1, 0.5, slate, 'paint', { bevel: 0.22 });
  B.box(5.8, 0.45, 5.2, 0, 1.8, 2.5, red, 'paint', { bevel: 0.08 });
  B.box(5.8, 0.28, 1.2, 0, 1.8, -4.5, yellow, 'paint', { bevel: 0.05 });
  // heavy ventral belly armor + landing skids
  B.box(4.8, 1.1, 19, 0, -2.7, -0.5, dark, 'metal', { bevel: 0.2 });
  for (const s of [-1, 1]) {
    B.box(0.55, 0.45, 12, s * 2.5, -3.55, -0.5, dark, 'metal', { bevel: 0.08 });
    B.box(1.1, 2.2, 13, s * 3.1, -0.4, -0.5, slate, 'paint', { bevel: 0.2 });
    B.box(0.14, 0.14, 16, s * 3.68, -1.1, -0.5, 0, 'glow:58d8ff:6');
  }
  // angular armored cockpit canopy + chin sensor turret
  B.box(3.2, 1.45, 4.4, 0, 1.05, -11.4, 0x0b1218, 'glass', { rx: 0.28, bevel: 0.18 });
  B.box(3.4, 0.22, 0.28, 0, 1.55, -10.8, dark, 'metal');
  B.box(0.24, 1.5, 0.24, 0, 1.05, -13.1, dark, 'metal');
  B.cyl(0.65, 0.55, 0.9, 0, -2.4, -12.6, dark, 'metal', { seg: 12 });
  B.cyl(0.14, 0.14, 2.4, 0, -2.55, -14.0, 0x1a1e22, 'metal', { rx: Math.PI / 2, seg: 8 });
  // forward swept heavy stub wings + twin tilt-rotor VTOL pods
  for (const s of [-1, 1]) {
    B.extrude([[0, 0], [8.5, 1.5], [10.8, 1.8], [10.8, 4.0], [0, 6.2]], 0.78, s * 2.8, 0.9, 0.6, hull, 'paint', { rx: Math.PI / 2, ry: s > 0 ? 0 : Math.PI, bevel: 0.14 });
    // main VTOL nacelle pod
    B.box(3.4, 2.6, 7.6, s * 9.8, 0.35, 2.6, dark, 'metal', { bevel: 0.28 });
    B.box(3.6, 0.65, 6.2, s * 9.8, 1.2, 2.4, red, 'paint', { bevel: 0.08 });
    B.box(2.5, 1.7, 0.4, s * 9.8, 0.35, -1.25, 0x0d1014, 'metal');
    B.box(2.4, 1.6, 0.22, s * 9.8, 0.35, 6.45, 0, 'glow:58d8ff:10');
    // ventral hover thruster ring
    B.cyl(1.15, 1.25, 0.6, s * 9.8, -1.1, 2.6, dark, 'metal', { seg: 14 });
    B.cyl(0.92, 0.92, 0.2, s * 9.8, -1.35, 2.6, 0, 'glow:58d8ff:8', { seg: 14 });
    // wingtip vertical stabilizer + nav light
    B.box(0.32, 3.0, 2.8, s * 11.7, 1.9, 4.2, slate, 'paint', { bevel: 0.08 });
    B.box(0.36, 0.55, 2.4, s * 11.7, 3.0, 4.2, red, 'paint');
    B.sphere(0.22, s * 11.9, 0.6, 2.8, 0, s > 0 ? 'glow:30ff60:10' : 'glow:ff3020:10');
    // canted twin tail fins
    B.extrude([[0, 0], [3.4, 0], [4.8, 4.6], [2.8, 4.6]], 0.38, s * 2.1, 2.6, 11.2, slate, 'paint', { ry: Math.PI / 2, rz: s * 0.28, bevel: 0.08 });
  }
  // open rear troop ramp + warm cabin bay lighting
  B.box(3.8, 0.28, 4.6, 0, -2.9, 15.2, dark, 'plate', { rx: 0.42 });
  B.box(3.2, 2.6, 0.25, 0, -0.6, 13.8, 0, 'glow:ffb068:4');
  // Reinforced aft pressure door, hazard banding, segmented spine.
  B.box(5.47,4.1,.34,0,.48,14.28,slate,'paint',{bevel:.15});
  B.box(4.8,3.5,.27,0,.36,14.52,dark,'metal',{bevel:.14});
  for(let i=0;i<9;i++) B.box(3.93,.3,.18,0,-.95+.34*i,14.68,slate,'plate');
  B.box(4.32,.14,.13,0,1.91,14.66,0,'glow:ff7326:5');
  for(let j=0;j<9;j++){
    const z=-6+j*1.72;
    B.box(2.82,.18,1.56,0,3.7,z,j<2||j===6?red:hull,'paint',{bevel:.07});
    for(let k=0;k<3;k++)B.box(1.3,.15,.15,0,3.75,z-.35+k*.35,slate,'metal');
  }
  for (const s of [-1,1]){
    B.box(.46,3.28,.25,s*2.24,.23,14.7,yellow,'paint');
    for(let k=0;k<6;k++)B.box(.5,.23,.11,s*2.24,-1+k*.49,14.83,dark,'metal',{rz:s*.41});
    B.box(1.1,1.2,10,s*2.34,2.6,4.1,red,'paint',{bevel:.24});
    for(let i=0;i<6;i++){
      B.box(.48,2.7,1.95,s*3.54,-.09,-6+i*2.54,i%3===0?red:hull,'paint',{bevel:.12});
      B.box(.32,.7,1.7,s*3.68,.15,-6+i*2.54,slate,'metal',{bevel:.12});
      B.box(.16,.13,1.29,s*3.82,.15,-6+i*2.54,0,'glow:83deff:4');
    }
    B.box(5.1,.35,3.68,s*5.72,1.43,4.22,slate,'paint',{bevel:.12});
    for(let j=0;j<3;j++)B.box(.47,.12,3.44,s*(4.35+j*.72),1.64,4.22,j===0?yellow:hull,'paint',{ry:s*.14});
    // Heat shields, cooling vanes and luminous exhaust nozzles.
    for(const [x,y,z,r] of [[s*9.8,.35,6.63,1.63],[s*3.6,-.2,9.72,1.17]]){
      B.push(x,y,z,0,Math.PI/2);
      B.cyl(r,r*.83,6.6,0,-3.3,0,slate,'metal',{seg:20});
      for(let j=0;j<3;j++)B.cyl(r*1.05,r,1.24,0,-4.8+j*1.57,0,j===1?hull:red,'paint',{seg:20});
      B.cyl(r*.79,r*1.07,.95,0,.4,0,dark,'metal',{seg:20});
      for(let j=0;j<16;j++){
        B.push(0,0,0,j*Math.PI/8);
        B.box(.22,1.45,.17,0,.32,.94*r,slate,'paint',{rx:-.26});
        B.pop();
      }
      B.torus(.75*r,.069,0,.93,0,0,'glow:28bfff:8',{rx:Math.PI/2});
      B.cyl(.56*r,.67*r,.34,0,.92,0,0,'glow:5dddff:12');
      B.pop();
    }
    B.extrude([[-2,0],[4,0],[6.1,5.1],[4.05,5.1]],.55,s*2.15,2.81,9.15,red,'paint',{ry:-Math.PI/2,rx:-s*.27,bevel:.09});
    B.box(.53,.18,1.76,s*3.49,7.72,14.13,0,'glow:ff6a19:5');
  }
  const g = B.build({ name: 'ship' });
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const plume = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    uniforms:{phase:{value:0}},
    vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v; uniform float phase; void main(){
      float a=pow(1.-v.y,2.)*(.76+.19*sin(phase*68.+v.y*25.)+.05*sin(v.x*125.66));
      gl_FragColor=vec4(mix(vec3(.38,2.3,4.),vec3(.035,.37,2.),v.y),a);
    }`
  });
  const cone=new THREE.CylinderGeometry(.06,1.,1,22,1,true);
  cone.translate(0,.5,0);
  for(const s of [-1,1])for(const [x,y,z,r] of [[s*9.8,.35,7.71,1.18],[s*3.6,-.2,10.8,.82]]){
    const jet=new THREE.Mesh(cone,plume);
    jet.rotation.x=Math.PI/2;
    jet.position.set(x,y,z);
    jet.scale.set(r,6*r,r);
    g.add(jet);
  }
  g.userData.plume=plume;
  return g;
}

// Test the swept width of the last part of the glide, not just the
// centre of the landing site. On a close pass turn earlier, then brake.
const obstacles=[];
function trackDrop(u,k,g){
  const a=u.routeAir,ss=THREE.MathUtils.smoothstep;
  const w=1-ss(k,.374,a.end);
  const e=1-(1-k)**1.72*w;
  const arc=211*k*k*(1-k)**2*w,flare=45*k**1.56*(1-k)**2.29*a.span;
  const f=k+(1-k)*.47*ss(k,.76,1);
  return _v.set(lerp(u.fx,u.goal.x,e)+arc*a.bx+flare*a.x,lerp(EXIT_Y-.06,g,f),lerp(u.fz,u.goal.z,e)+arc*a.bz+flare*a.z);
}
function planDrop(u){
  const a=u.routeAir;
  for(const q of [1,.73,.4,.14,0]){
    a.end=.657+.12*q;a.span=q;
    let v=trackDrop(u,.48,u.touch),clear=true;
    for(let i=25;i<=50&&clear;i++){
      const x=v.x,z=v.z;
      v=trackDrop(u,i*.02,u.touch);
      const l=Math.min(x,v.x)-.48,r=Math.max(x,v.x)+.48,b=Math.min(z,v.z)-.48,t=Math.max(z,v.z)+.48;
      for(const m of query(l,b,r,t,obstacles)){
        if(!m.ghost&&m.y1>Math.max(v.y-.48,u.touch+.48)&&r>m.minX&&l<m.maxX&&b<m.maxZ&&t>m.minZ){clear=false;break}
      }
    }
    if(clear)return;
  }
}

export function initDrop() {
  const ship = G.drop?.ship || buildShip(G.E.M);
  if (!ship.parent) G.E.scene.add(ship);
  ship.visible = true;
  let pilot=G.drop?.pilot;
  if (pilot && pilot.legend!==G.legend) {pilot.dispose();pilot=null;}
  if (!pilot) {
    pilot=G.CF.create({legend:G.legend,ally:true});
    G.E.scene.add(pilot.root);
  }
  pilot.setVisible(false);
  G.drop = { pilot, phase: 'ship', t: 0, ship, sx: 0, sz: Z0, camYaw: -.58, camPitch: -.40, landT: 0 };
  const P = G.player;
  P.air = true; P.x = 0; P.y = SHIP_Y; P.z = Z0; P.yaw = 0; P.pitch = -0.6;
  // The two side exits have separate queues. Send the leftmost
  // destination out of the left slot so the wingmen fan apart.
  const ports=[[],[]];
  for (const sq of G.squads) {
    if (sq === G.my) continue;
    const cz = sq.reduce((a, u) => a + u.goal.z, 0) / sq.length;
    const cx=sq.reduce((x,u)=>x+u.goal.x,0)/sq.length;
    // Some squads leave early and carry speed forward, others double
    // back from the far side of the crossing. One draw per team.
    const bias=Math.random()-.5;
    const rel=clamp((Z0-cz)/SPEED+bias*4.1,.31,AUTO_JUMP-.4);
    ports[+(cx>=0)].push({rel,sq,cx,cz,bias});
  }
  for(const [side,lane] of ports.entries()){
    let next=.31;
    lane.sort((a,b)=>a.rel-b.rel);
    for(const [order,{rel,sq,cx,cz,bias}] of lane.entries()){
      const release=Math.max(next,Math.min(rel,AUTO_JUMP-.13-(lane.length-order-1)*.315));
      next=release+.315;
      const angle=Math.atan2((side?6:-6)-cx,Z0-SPEED*release+4.3-cz);
      const bend=Math.sin(sq[0].team*2.4+bias*3.1);
      const axis=angle+bend*1.55;
      const wings=[...sq].sort((a,b)=>a.goal.x-b.goal.x);
      wings.forEach((u,i)=>{
        u.air=true;u.x=0;u.y=SHIP_Y;u.z=Z0;u.release=release;
        u.fx=(side?6.15:-6.15)+(i-1)*3.21;
        u.fz=Z0-SPEED*release+4.3+(i===1?0:1.84);
        u.touch=topAt(u.goal.x,u.goal.z);
        const x=u.goal.x-cx,z=u.goal.z-cz,w=.78/(3+Math.hypot(x,z));
        u.routeAir={bx:Math.cos(angle)*bend,bz:-Math.sin(angle)*bend,
          x:Math.sin(axis)+x*w,z:Math.cos(axis)+z*w,scan:(i-1)*.82,bank:0};
        planDrop(u);
        u.flyT=undefined;
        if(u.char)u.char.root.rotation.z=0;
        u.char?.setVisible(false);
      });
    }
  }
  for (const u of G.my) if (u !== P) { u.air = true; if (u.char) u.char.setVisible(false); }
}

// Look ahead along the dive before the feet cross a roof edge. The visual
// flare may lead the altimeter, but it never steers the collision capsule.
function approach(D,P,alt,vy,dt){
  let target=Math.min(15,alt);
  if(P.y<50){
    for(let t=.034;t*13<target;t+=.051){
      const h=floorAt(P.x+P.vx*t,P.z+P.vz*t,P.y-vy*t+.34);
      target=Math.min(target,Math.max(P.y-h,t*13));
    }
  }
  const prev=D.t-D.jumpT<dt*1.1?target:D.viewAlt??target;
  // Hold first person once the hands come up, even on a narrow ledge.
  const next=clamp(target,prev-Math.max(vy+3.6,16)*dt,prev+2.2*dt);
  return D.viewAlt=P.ground?0:Math.min(prev<6.31?prev:15,next);
}

export function updateDrop(dt) {
  const D = G.drop, P = G.player, cam = G.E.camera;
  if (!D) return;
  D.t += dt;
  D.sz = Z0 - SPEED * D.t;
  D.ship.position.set(0, SHIP_Y + 1.5 + Math.sin(D.t * 0.9) * 0.4, D.sz);
  D.ship.rotation.set(Math.sin(D.t * 0.7) * 0.01, 0, Math.sin(D.t * 0.5) * 0.02);
  D.ship.userData.plume.uniforms.phase.value=D.t;
  if (D.sz < -260) D.ship.visible = false;
  updateLateBots(dt);
  if (!D.phase) return;
  if (D.phase === 'ship') {
    P.x = 0; P.y = SHIP_Y; P.z = D.sz;
    // orbit camera
    D.camYaw += P.lookDX; D.camPitch = clamp(D.camPitch + P.lookDY, -0.9, 0.35);
    if (Math.abs(P.lookDX)+Math.abs(P.lookDY)>.0001) D.manual=true;
    if (!D.manual) {
      D.camYaw=-.58+.115*D.t;
      D.camPitch=-.4-.2*Math.sin(D.t*.28);
    }
    const dist = 35+Math.min(D.t,5)*1.3;
    _v.set(Math.sin(D.camYaw) * Math.cos(D.camPitch), -Math.sin(D.camPitch), Math.cos(D.camYaw) * Math.cos(D.camPitch)).multiplyScalar(dist);
    cam.position.set(0 + _v.x, SHIP_Y + 4 + _v.y, D.sz + _v.z);
    cam.lookAt(0, SHIP_Y + 1, D.sz - 4);
    cam.fov = 58 + Math.min(1,D.t/4)*7; cam.updateProjectionMatrix();
    P.yaw = cam.rotation.y; // keep heading for jump
    D.left = AUTO_JUMP - D.t;
    if ((hit('KeyE') && !G.ui.map) || D.t >= AUTO_JUMP) jump();
    else {G.A?.setShipHum(1);return}
  }
  G.A?.setShipHum(Math.max(0, 1 - (D.t - D.jumpT) * 0.5));
  if (D.phase === 'dive') {
    const e = (down('KeyD') ? 1 : 0) - (down('KeyA') ? 1 : 0) + input.stick.x;
    const fw = D.reentry?.12:clamp(1 + 0.45 * ((down('KeyW') ? 1 : 0) - (down('KeyS') ? 1 : 0) - input.stick.y), 0.3, 1.45);
    // Use the same swept capsule and step height on both sides of touchdown.
    // Sampling the surface at the old XZ used to pop the player through a roof.
    const before=P.y-floorAt(P.x,P.z,P.y);
    const iF=clamp(1.37+P.pitch,.34,1.22)*fw;
    const s=D.reentry?4.4:lerp(6.2,19,THREE.MathUtils.smoothstep(before,3,14));
    const cy=Math.cos(P.yaw),sy=Math.sin(P.yaw);
    const vy=lerp(4.8,10+Math.max(0,-P.pitch)*5.5,THREE.MathUtils.smoothstep(before,1.2,11));
    P.vx=(cy*e*.8-sy*iF)*s;P.vz=(-sy*e*.8-cy*iF)*s;
    P.vy=-vy;P.ground=false;P.blockedX=P.blockedZ=false;
    moveUnit(P,D.t===D.jumpT?0:dt,.4,168);
    const alt=Math.max(0,P.y-floorAt(P.x,P.z,P.y));
    D.alt=alt;
    P.diveSpeed=Math.hypot(P.vx,P.vz,vy);
    G.A?.setSkydive(clamp((P.diveSpeed - 6) / 16, 0, 1),e-P.lookDX*.35/Math.max(.01,dt));
    // camera
    // Chase the wing leader until the final flare. Keep the camera out of terrain.
    const view=approach(D,P,alt,vy,dt);
    const estimate=view<14.99?view:Math.max(view,P.y-G.groundAt(P.x,P.z));
    const prev=D.t-D.jumpT<dt*1.1?estimate:D.indicated??estimate;
    D.indicated=P.ground?0:clamp(estimate,prev-(1.83*vy+6)*dt,prev);
    const flight=THREE.MathUtils.smoothstep(view,3.5,13);
    const since=D.t-D.jumpT;
    const chase=(4.25+Math.min(1,since*.85)*.84)*flight;
    // Level the view gradually over the braking arc. Look input still
    // steers the raw dive vector. The last frame is also the first aim pose.
    const level=THREE.MathUtils.smoothstep(view,.08,5.65);
    const aim=lerp(Math.max(-.245,P.pitch*.147),P.pitch,level);
    cam.position.set(P.x,P.y+1.65-.03*level,P.z);
    _v.set(sy*Math.cos(P.pitch),-Math.sin(P.pitch)+.11,cy*Math.cos(P.pitch)).normalize();
    // Pass the right shoulder while braking. The pilot leaves frame on the
    // left and the hands come up from the corners of the same camera.
    const pass=(1-THREE.MathUtils.smoothstep(chase,.72,3.81))*THREE.MathUtils.smoothstep(chase,0,.97);
    _v.multiplyScalar(chase);
    _v.x+=cy*.738*pass;_v.y+=.145*pass;_v.z-=sy*.738*pass;
    const boom=_v.length();
    if(boom>0)_v.divideScalar(boom);
    const space=boom?Math.max(0,raycast(cam.position,_v,boom+.22)-.22):0;
    cam.position.addScaledVector(_v,space);
    const pilot=D.pilot;
    const seen=space>.718&&chase>.61;
    pilot.setVisible(seen);
    if(seen){
      pilot.root.position.set(P.x,P.y,P.z);
      pilot.root.rotation.set(0,P.yaw,-.13*e,'YXZ');
      pilot.s.sky=Math.min(pilot.s.sky,.095+1.61*flight);
      pilot.update(dt,{air:true,vy:-vy,skydive:flight,jet:flight>.38,lod:0});
      G.FX.jet(pilot,0,.828*THREE.MathUtils.smoothstep(flight,.25,.68));
    }
    cam.rotation.set(aim,P.yaw,(Math.sin(D.t*1.3)*.015-e*.05)*level);
    const aperture=lerp(settings.fov,84+clamp(vy-10,0,8),level);
    cam.fov=since<.24&&!D.reentry
      ? lerp(D.exitFov,aperture,THREE.MathUtils.smootherstep(since,0,.24))
      : damp(cam.fov,aperture,6,dt);
    cam.updateProjectionMatrix();cam.updateMatrixWorld();
    const hands=view<6.31&&!P.ground;
    if(hands&&!D.ready)G.A?.airBrake();
    D.ready=hands;
    // trail for formation mates + speed lines
    if (Math.random() < dt*16) G.FX.trail(_v.set(P.x + (Math.random() - 0.5) * 3, P.y - 2.5, P.z + (Math.random() - 0.5) * 3), [0.75, 0.8, 0.85], 0.4, 0.6);
    // teammates hold formation
    G.my.forEach((u, i) => {
      if (u === P || !u.air || D.reentry) return;
      const side = i === 1 ? 1 : -1;
      u.x = damp(u.x, P.x + cy * 4.3 * side - sy * 6.7, 9, dt);
      u.z = damp(u.z, P.z - sy * 4.3 * side - cy * 6.7, 9, dt);
      const local=topAt(u.x,u.z);
      // Flare separately over slopes, rooftops and any lower arrival deck.
      const lift=lerp(.276,-3.25,THREE.MathUtils.smoothstep(alt,2.5,13));
      u.y=Math.max(local+.33,damp(u.y,P.y+lift,9,dt));
      u.yaw = P.yaw;
      skyPose(u, dt, true);
    });
    if(P.ground)land();
  }
}

function jump() {
  const D = G.drop, P = G.player;
  D.phase = 'dive'; D.jumpT = D.t;
  G.banner=null;
  D.exitFov=G.E.camera.fov;
  P.x = 0 + (Math.random() - 0.5) * 2; P.z = D.sz + 12; P.y = EXIT_Y;
  P.pitch = clamp(G.E.camera.rotation.x, -1.24, -0.24);
  P.yaw = G.E.camera.rotation.y;
  G.A?.dropJump();
  D.passes=0;D.lastPass=-1;
  // Cut below the extended ramp with three clear silhouettes. The
  // release altitude stays independent of hull and chase-camera clearance.
  const cy=Math.cos(P.yaw),sy=Math.sin(P.yaw);
  G.my.forEach((u,i)=>{
    const rig=u===P?D.pilot:u.char;
    if(rig)Object.assign(rig.s,{sky:.67,jet:.63,air:0});
    if(u===P)return;
    const side=i===1?1:-1;
    u.x=P.x+cy*2.84*side-sy*3.7;
    u.z=P.z-sy*2.84*side-cy*3.7;
    u.y=P.y-1.61;
    rig?.setVisible(true);
  });
}

function land() {
  const D = G.drop, P = G.player;
  const cam=G.E.camera;
  P.air=false;P.landed=P.ground=true;P.vy=0;
  P.vx*=.58;P.vz*=.58;
  P.pitch=cam.rotation.x;P.roll=cam.rotation.z;P.fovK=cam.fov;
  P.eye=1.65;P.land=.41;P.shake=.008;P.arrival=G.t;
  cam.position.set(P.x,P.y+P.eye,P.z);
  cam.updateMatrixWorld();
  D.ready=false;
  D.pilot.setVisible(false); D.phase = '';
  G.banner = null;
  G.A?.landing(footSurface(P,true),Math.hypot(P.vx,P.vz)); G.A?.setSkydive(0);G.A?.setShipHum(0);
  G.FX.dust(_v.set(P.x, P.y, P.z), 10);
  if (G.ping) G.ping.until = Math.max(G.ping.until, G.t + 21);
  if(D.reentry){
    D.reentry=false;P.revivedAt=G.t;
    toast('已重返战场  ·  与小队会合',2.2,'ult');return;
  }
  toast('已着陆  ·  中键标点，按住中键下令', 2.4);
  // teammates drop on their goal near the player
  G.my.forEach((u, i) => {
    if (u === P) return;
    // Stay in the current formation instead of snapping to a new point.
    const f=freeSpot(u.x,u.z);
    u.goal=f;u.dropAfter=true;
  });
}

function skyPose(u, dt, jet) {
  if (!u.char) return;
  u.char.root.position.set(u.x, u.y, u.z);
  u.char.root.rotation.set(0,u.yaw,u.routeAir?.bank||0);
  const clearance=u.y-topAt(u.x,u.z);
  const distance=Math.hypot(u.x-G.player.x,u.z-G.player.z,u.y-G.player.y);
  const dive=.12+.88*THREE.MathUtils.smoothstep(clearance,2,17);
  u.char.update(dt, { speed: 0, moveAngle: 0, air: true, vy: -12, skydive:dive, jet, down: false, aimPitch: 0, firing: false, lod: distance < (u.char.far?24:29) ? 0 : distance<80?1:2 });
  G.FX.jet(u.char,distance,dive*(u.team?.88:.66));
  if (clearance>1.26&&Math.random() < dt*14) G.FX.trail(_v.set(u.x, u.y + 0.8, u.z), u.team === 0 ? [0.45, 0.75, 0.95] : [0.95, 0.55, 0.35], 0.5, 1.2);
}

// airborne bots (enemy squads after release, teammates after the player lands)
function updateLateBots(dt) {
  const D = G.drop, P = G.player;
  for (const u of G.units) {
    if (u === P || !u.air || !u.alive) continue;
    if (u.team === 0) {
      if (!u.dropAfter) continue;
      // descend fast to goal
      u.x = damp(u.x, u.goal.x, 3, dt); u.z = damp(u.z, u.goal.z, 3, dt);
      const g=topAt(u.x,u.z);
      u.y=Math.max(g,u.y-dt*Math.min(13,3.7+Math.max(0,u.y-g)*1.04));
      if(u.y<=g+.025){
        u.y=g;u.air=u.dropAfter=false;u.ground=true;u.fireTimer=.96;
        u.vx=u.vy=u.vz=0;u.arrival=G.t;
        u.char.root.position.set(u.x,u.y,u.z);
        G.A?.contact(u,footSurface(u,true),'fall');
      }else skyPose(u,dt,true);
      continue;
    }
    if (!D || D.t < u.release) continue;
    if(u.flyT===undefined){
      u.flyT=0;
      if(u.char)Object.assign(u.char.s,{sky:.65,jet:.72,air:0});
    }
    const ax=u.x,ay=u.y,az=u.z;
    u.flyT+=dt;
    const k=Math.min(1,u.flyT/8.8);
    const path=u.routeAir,ss=THREE.MathUtils.smoothstep;
    const gx=u.goal.x,gz=u.goal.z;
    const g=k>=.85?topAt(gx,gz):u.touch;
    const route=trackDrop(u,k,g);
    u.x=route.x;u.z=route.z;
    u.vx=(u.x-(u.flyT>dt?ax:u.fx))/dt;
    u.vz=(u.z-(u.flyT>dt?az:u.fz))/dt;
    // Reach clear air over the chosen landing site before the final flare.
    // A roof passing below a glider must never jerk the entire path upwards.
    let y=route.y;
    if(k<.85&&y<35)y=Math.max(y,topAt(u.x,u.z)+1);
    u.y=Math.max(y,u.flyT>dt?u.y-18.7*dt:y);
    // Bank with the velocity, then turn to cover separate flanks.
    const heading=k<.81&&u.vx*u.vx+u.vz*u.vz>.04?Math.atan2(-u.vx,-u.vz):Math.atan2(path.x,path.z)+ss(k,.823,.993)*path.scan;
    const gap=heading-u.yaw,turn=Math.atan2(Math.sin(gap),Math.cos(gap));
    u.yaw=u.flyT<=dt?heading:u.yaw+clamp(turn*(1-Math.exp(-9.6*dt)),-3.7*dt,3.7*dt);
    path.bank=u.flyT<=dt?0:damp(path.bank,clamp(turn*1.42,-.54,.54),7.8,dt)*(1-ss(k,.834,.995));
    const dP = Math.hypot(u.x - P.x, u.z - P.z);
    // Cue the nearest pass once per squad. Pan follows relative motion,
    // including the change in bearing when a diver crosses the pilot.
    if(D.phase==='dive'&&!D.reentry&&u.flyT>dt&&dP<21&&
        !(D.passes&(1<<u.team))&&D.t-D.lastPass>.57){
      const dx=u.x-P.x,dy=u.y-P.y,dz=u.z-P.z;
      const vx=u.vx-P.vx,vy=(u.y-ay)/dt-P.vy,vz=u.vz-P.vz;
      const v=Math.hypot(vx,vy,vz),dist=Math.hypot(dP,dy);
      const at=-(dx*vx+dy*vy+dz*vz)/(v*v+.001);
      if(v>7&&dist<19.5&&at>-.34&&at<.29){
        D.passes|=1<<u.team;D.lastPass=D.t;
        const pan=t=>clamp(1.51*((dx+vx*t)*Math.cos(P.yaw)-(dz+vz*t)*Math.sin(P.yaw))/
          Math.max(2,Math.hypot(dx+vx*t,dz+vz*t,dy+vy*t)),-.92,.92);
        G.A?.flyBy(dist,v,pan(0),pan(.52));
      }
    }
    u.char?.setVisible(true);skyPose(u,dt,true);
    if (k >= 1 && u.y<=g+.01) { if(u.char)u.char.root.rotation.z=0;u.routeAir=null;u.air = false; u.ground = true; u.y = g; u.vx = u.vy = u.vz = 0; u.fireTimer = 1 + Math.random(); }
  }
}
