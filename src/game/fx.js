// World-space VFX: tracers, sparks, billboard particles (smoke, dust, flashes, shield hexes), lights.
import * as THREE from 'three';
import {floorAt} from '../world/collision.js';

const PVS = /* glsl */ `
attribute vec3 iVel; attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iData; // size, rotation, type, age
varying vec4 vCol; varying vec2 vUv; varying float vType; varying float vAge; varying vec2 vCorner;
void main(){
  vAge=iData.w;vCol = iCol; vUv = uv; vType = iData.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.);
  float c = cos(iData.y), s = sin(iData.y);
  vec2 p = mat2(c, -s, s, c) * (position.xy * iData.x);
  vCorner=p/max(iData.x,.0001)*2.;
  if(iData.z>11.5){
    // The nozzle and wake are projected in world space. Facing a jet
    // head on foreshortens the plume without turning it into a flat sprite.
    vec3 tail=(modelViewMatrix*vec4(iVel,0.)).xyz;
    vec2 d=tail.xy*(-mv.z)+mv.xy*tail.z;
    vec2 side=vec2(-d.y,d.x)/max(.0001,length(d));
    mv.xyz+=tail*uv.x;
    if(iData.z>12.5){
      float sideView=smoothstep(.045,.388,length(d)/max(.03,-mv.z*length(tail)));
      vCol.a*=.18+.82*sideView;
      vCol.a*=1.-(1.-sideView)*smoothstep(.07,.51,vAge);
    }
    p=side*position.y*iData.x*(iData.z>12.5?1.0:.38+uv.x);
    vCorner=vec2(iData.y,length(d)/max(.25,-mv.z));
  }else if(iData.z>10.5)p.y*=.31;
  else if(iData.z>5.5&&iData.z<6.5)
    p*=min(1.,.079*max(.01,-mv.z)/max(iData.x,.0001));
  if(iData.z>1.1&&iData.z<1.5){
    // Foreshortening of a gas jet: nearly round head-on, a short cone
    // with its root on the brake from an oblique view.
    vec2 d=(modelViewMatrix*vec4(iVel,0.)).xy;
    float side=min(1.,length(d));
    vec2 f=side<.0001?vec2(1.,0.):d/side;
    vec2 n=vec2(-f.y,f.x);
    p=iData.x*(f*(position.x*(.665+.416*side)+.281*side)+n*position.y*.706);
    vCorner=vec2(side,iData.y);
  }
  if(iData.z>1.1 && iData.z<1.5 || iData.z>.15 && iData.z<.25){
    // A brake pointed into the eye has a tiny bright core. Keep the
    // larger gas envelope and bloom for oblique angles in the periphery.
    float side=smoothstep(.032,.18,length(mv.xy)/max(.3,-mv.z));
    float broad=side+(1.-side)*.18*smoothstep(6.,28.,-mv.z);
    p*=mix(.686,1.,broad);
    vCol.rgb*=mix(iData.z<.5?.298:.543,1.,broad);
  }
  if(iData.z>4.5 && iData.z<5.5 || iData.z>9.5 && iData.z<10.5) {
    // Project actual spark velocity for a short, foreshortened streak.
    vec2 v=(modelViewMatrix*vec4(iVel,0.)).xy;
    vec2 dir=v/max(length(v),.0001);
    float thick=iData.x;
    float d=min(length(v)*(iData.z>9.5?.021:.012),.68);
    if(iData.z>9.5){
      d=min(d,.141*max(.01,-mv.z));
      thick=min(thick,.013*max(.01,-mv.z));
      vCol.rgb*=smoothstep(.041,.176,-mv.z);
    }
    p=dir*(position.x*(d+thick)-d*.25)+vec2(-dir.y,dir.x)*position.y*thick;
  }
  mv.xy += p;
  gl_Position = projectionMatrix * mv;
  // Shield debris uses the otherwise idle corner varying for its
  // projected offset from the reticle, in units of half screen height.
  if((iData.z>1.5&&iData.z<2.5)||(iData.z>8.5&&iData.z<9.5)||(iData.z>10.1&&iData.z<10.5))
    vCorner=mv.xy*projectionMatrix[1][1]/max(.01,-mv.z);
}`;
const PFS = /* glsl */ `
varying vec4 vCol; varying vec2 vUv; varying float vType; varying float vAge; varying vec2 vCorner;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f); return mix(mix(h12(i), h12(i + vec2(1,0)), u.x), mix(h12(i + vec2(0,1)), h12(i + vec2(1,1)), u.x), u.y); }
void main(){
  vec2 q = vUv * 2. - 1.; float r = length(q);
  float a = 0.;
  if(vType>12.5){
    // Continuous smoke filament from the nose back to its last position.
    float y=q.y+.47*(n2(vec2(vCorner.x+vUv.x,q.y+vAge))-.5)*vAge;
    float opacity=exp(-5.7*y*y)*(1.-smoothstep(.69,1.,abs(y)));
    float core=exp(-y*y*37.)*exp(-vAge*14.);
    float light=.69+.321*q.y+.31*n2(vec2(y*3.,vAge*2.+vUv.x));
    gl_FragColor=vec4(vCol.rgb*(opacity*light+core*.88),opacity*vCol.a)*smoothstep(.002,.087,vCorner.y);
    return;
  }
  if(vType>11.5){
    float t=vUv.x,b=vCorner.x;
    vec2 coord=vec2(t*5.79-b,q.y*2.44+.31*b);
    float noise=.72*n2(coord)+.28*n2(coord*2.91);
    float y=q.y+.47*(noise-.5)+.071*sin(17.6*t-2.61*b);
    float seam=1.-smoothstep(.30,.934,abs(y));
    float fuel=(.356+.91*noise)*seam*pow(1.-t,1.46);
    float hot=exp(-y*y*34.)*exp(-t*3.53);
    float spark=.74+.232*cos(51.*t-1.9*b)*exp(-t*5.);
    vec3 light=vCol.rgb*(fuel*.46+hot*spark)+vec3(.37,.57,.84)*hot*vCol.a;
    gl_FragColor=vec4(light*smoothstep(0.,.049,t)*smoothstep(.013,.28,vCorner.y),0.);
    return;
  }
  if (vType < .5) { a = exp(-r * r * 3.5) * (1. - smoothstep(.85, 1., r)); }                 // soft glow
  else if(vType>1.1&&vType<1.5){
    float side=vCorner.x,t=vAge;
    vec2 p=q+vec2(.52*side,0.);
    vec2 j=(p-vec2(.41*t,0.))*3.61+vCorner.y*7.3;
    float n=.61*n2(j)+.28*n2(j*2.81)+.11*n2(j*6.72);
    float field=length(p*vec2(1.-.46*side,1.57-.29*side));
    float fuel=1.-field*1.6+(n-.53)*1.5-t*.662;
    float port=abs(p.x-.076*side-.332*abs(p.y));
    float jet=(1.-smoothstep(.009,.104,port))*max(0.,.655-abs(p.y))*smoothstep(.29,.59,n);
    float core=exp(-dot(p,p)*(39.-15.*side));
    float e=(.107+.96*max(0.,fuel))*smoothstep(.017,.42,fuel)+.91*core+.7*jet;
    e*=1.-smoothstep(.768,.996,r);
    vec3 c=mix(vCol.rgb*vec3(1.09,.723,.49),vCol.rgb*vec3(1.,1.33,1.59),core);
    gl_FragColor=vec4(c*e,e*vCol.a);return;
  }else if (vType < 1.5) {                                                                   // spark at impact
    float hot=exp(-dot(q,q)*12.);
    a=hot*(1.66+.62*n2(q*8.));
  } else if (vType < 2.5) {                                                                   // shield hex burst
    vec2 grid = vec2(1.0, 1.73205);
    vec2 uv = q * 3.6;
    vec2 h0 = mod(uv+.5*grid, grid)-.5*grid, h1 = mod(uv,grid)-.5*grid;
    vec2 cell = abs(dot(h0,h0)<dot(h1,h1) ? h0 : h1);
    float hex = max(cell.x, dot(cell,vec2(.5,.866025)));
    float shatter=step(2.2,vType);
    float hole=.147+shatter*min(.391,.083+vAge*1.01);
    float ring=smoothstep(hole,hole+.257,r)*(1.-smoothstep(.55,1.,r));
    vec2 id=uv-(dot(h0,h0)<dot(h1,h1)?h0:h1);
    float flake=shatter*smoothstep(.021,.26,vAge);
    ring*=1.-flake*smoothstep(.14,.54,h12(id)+vAge*.51);
    a=(smoothstep(.414,.49,hex)*.94+.05)*ring*mix(.33,1.,smoothstep(.023,.109,length(vCorner)));
  } else if (vType < 3.5) {                                                                   // smoke / dust
    float n = n2(q * 2.5 + vCol.a * 7.) * .6 + n2(q * 5. + 3.) * .4;
    a=(1.-smoothstep(.16,1.,r+(n-.5)*.73))*(1.-smoothstep(.696,.989,r))*.9;
  } else if(vType>3.9&&vType<4.1){
    // A small piece of drawn metal, mostly visible by its rolling highlight.
    float w=abs(sin(18.67*vAge+vCol.g*7.));
    q.x/=1.-.548*w;
    float width=.256+.058*step(.44,q.x)-.048*step(q.x,-.57);
    float hull=(1.-smoothstep(.067,width,abs(q.y)))*(1.-smoothstep(.74,.95,abs(q.x)));
    float lit=1.23+.752*w-.573*q.y+.961*step(.67,q.x)-.883*step(q.x,-.77);
    gl_FragColor=vec4(vCol.rgb*hull*lit,hull*vCol.a);return;
  } else if(vType>10.5 || (vType>7.5&&vType<8.5)){
    // Rolling soot and a low layer of suspended dust, with a sunlit rim.
    float t=vAge, gust=n2(q*2.72+vec2(.53,.79)*t);
    vec2 p=q*3.23+.83*gust+vec2(.21,-.74)*t;
    float n=.58*n2(p)+.26*n2(p*2.43+.43*t)+.16*n2(p*5.71-t);
    float edge=r+.89*(n-.48);
    float plume=(1.-smoothstep(.28,.94,edge))*(1.-smoothstep(.76,1.,r));
    float billow=.37+1.12*n+.76*max(.0,vCorner.y-.39*vCorner.x)+.21*smoothstep(.5,.76,edge);
    vec3 rgb=vCol.rgb*billow;
    if(vType<8.16){
      rgb+=vCol.a*vec3(.407,.078,.011)*pow(max(0.,1.-t*3.6),2.)*(1.-n);
    }
    gl_FragColor=vec4(rgb*plume,vCol.a*plume);return;
  } else if(vType>9.5) {
    a=(1.-smoothstep(.02,1.,abs(q.y)))*(1.-smoothstep(.76,1.,r*.41+.66*abs(q.x)))*(.66+.44*q.x);
    if(vType>10.1)a*=mix(.282,1.,smoothstep(.031,.119,length(vCorner)));
  } else if(vType>8.5) {
    // A flaked sliver of ceramic armour. Its cut faces catch the light
    // independently, shrinking to an edge as the shard tumbles.
    float cut=vType>9.41?.144:vType-9.;
    q.x+=q.y*cut;
    float width=vType>9.41?1.21:.93+.67*cut;
    q.x/=max(.145,width*abs(cos(vAge*10.+vCol.g*.676)));
    float edge=max(max(q.x+(.62+cut)*q.y,-q.x+.32*q.y),-q.y-.34);
    if(vType<9.41)edge=max(edge, max(q.y-.186-cut*.82,-.48*q.x-.86*q.y-.08+cut));
    float tr=(1.-smoothstep(.49,.61,edge))*(1.-smoothstep(.88,.98,r));
    tr*=mix(.318,1.,smoothstep(.032,.112,length(vCorner*vec2(1.19,.81))));
    float bevel=smoothstep(.319,.51,edge);
    vec3 result=vCol.rgb*(.29+.28*step(q.x,-q.y)+bevel)+vec3(.721,.829,1.)*(bevel+.71*step(.398,q.x))*vCol.a;
    gl_FragColor=vec4(result*tr,tr*vCol.a);return;
  } else if(vType>6.5){
    // Luminous, turbulent gas rolls into soot. Cool outer folds first.
    vec2 p=q*2.89;
    float t=vAge;
    vec2 warp=vec2(n2(p+t),n2(p*1.13-t+3.6));
    p+=1.37*(warp-.5)+vec2(t,-t*.81);
    float n=.49*n2(p)+.292*n2(p*2.11+t*.94)+.146*n2(p*5.23-t*.56)+.072*n2(p*11.);
    float core=.951-r*.93+1.18*(n-.48)-.63*t;
    float bright=smoothstep(.016,.84,core);
    vec3 c=mix(vec3(.36,.028,.003),vec3(2.88,.51,.021),smoothstep(.13,.58,core));
    c=mix(c,vec3(4.12,1.71,.27),smoothstep(.60,.954,core));
    float hot=smoothstep(.01,.19,core)*(1.-smoothstep(.76,1.,r))*(.43+.61*bright);
    gl_FragColor=vec4(vCol.rgb*c*hot,vCol.a*hot);return;
  } else if(vType>5.5){
    float edge=max(abs(q.x+.27*q.y),abs(q.y-q.x*.19));
    a=(1.-smoothstep(.62,.86,edge))*(.46+.49*step(q.y,q.x*.5));
  } else {                                                                                    // hard spark dot
    a = 1.-smoothstep(.3, 1., r);
  }
  gl_FragColor = vec4(vCol.rgb * a, a * clamp(vCol.a, 0., 1.));
}`;

class Particles {
  constructor(scene, max, additive) {
    this.additive = additive; this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.data = new Float32Array(max * 4);
    this.vel=new Float32Array(max*3);
    this.aVel=new THREE.InstancedBufferAttribute(this.vel,3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iVel',this.aVel);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iData', this.aData);
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    if (additive) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; }
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 20 : 10;
    scene.add(this.mesh);
    this.list = [];this.socket=new THREE.Vector3();
    this.haze=[];this.exhaust=[];
  }
  // The same non-additive billboards that reach the GPU attenuate sight.
  // Test the segment, so dust beyond the target or below a ledge is harmless.
  obscures(ax,ay,az,bx,by,bz,tracking=false){
    if(!this.haze.length)return false;
    const x=bx-ax,y=by-ay,z=bz-az,len=x*x+y*y+z*z;
    if(len<.47)return false;
    let light=1;
    for(const i of this.haze){
      const p=this.list[i],u=p.x-ax,v=p.y-ay,w=p.z-az;
      const k=(u*x+v*y+w*z)/len;
      if(k<=0||k>=1)continue;
      const h=v-k*y,d=(u-k*x)**2+(w-k*z)**2+h*h*(p.type===11?10.4:1);
      const radius=this.data[i*4]*.5;
      if(d>=radius*radius)continue;
      const q=Math.min(1,(1-Math.sqrt(d)/radius)*1.19);
      light*=1-.91*this.col[i*4+3]*q*q*(3-2*q);
      if(light<(tracking?.125:.235))return true;
    }
    return false;
  }
  spawn(p) { if (this.list.length < this.max) this.list.push(p); else this.list[(Math.random() * this.max) | 0] = p; return p; }
  update(dt,eye) {
    let k = 0;
    const L = this.list;this.haze.length=0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      // Brief transients must survive their first render even at 20 FPS.
      if(p.delay>=dt&&p.delay>0){p.delay-=dt;this.data[k*4]=0;L[k++]=p;continue}
      const step=p.age===0?Math.min(dt-(p.delay||0),p.fresh??.012):dt;
      p.delay=0;
      p.age+=step;
      if (p.age >= p.life) continue;
      const t = p.age / p.life;
      if(p.barrel){
        const o=p.barrel.muzzleWorld(this.socket);
        p.x=o.x;p.y=o.y;p.z=o.z;
      }
      p.vy -= (p.g || 0) * step;
      const drag = p.drag ? Math.exp(-p.drag * step) : 1;
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      p.x+=p.vx*step;p.y+=p.vy*step;p.z+=p.vz*step;
      if(p.ricochet&&p.vy<0){
        const y=floorAt(p.x,p.z,p.y-p.vy*step-.21,.021)+.013;
        if(p.y<y){
          if(p.spent||p.vy>-.84)continue;
          p.y=y;p.vy*=-.31;p.vx*=.63;p.vz*=.63;p.spent=true;
        }
      }
      const size = p.s0 + (p.s1 - p.s0) * (p.grow ? 1 - (1 - t) * (1 - t) : t);
      let fade = p.fadeIn ? Math.min(1, t / p.fadeIn) * (1 - t) : (1 - t) * (1 - t * (p.ease ?? 0));
      // A sheet of grit close to the lens fills a huge solid angle.
      // Bound its density after the initial chip, on both the rendered
      // billboard and the AI sight test. Blast smoke has its own mass.
      if(p.powder&&eye){
        const d=(eye.x-p.x)**2+(eye.y-p.y)**2+(eye.z-p.z)**2;
        const film=1-THREE.MathUtils.smoothstep(d,0,7.53*size*size+.97);
        fade*=1-film*(.789+.097*THREE.MathUtils.smoothstep(p.age,0,.167));
      }
      if(p.axis){this.vel[k*3]=p.axis.x;this.vel[k*3+1]=p.axis.y;this.vel[k*3+2]=p.axis.z}
      if (p.type===5||p.type>9.5&&p.type<10.5) { this.vel[k*3]=p.vx; this.vel[k*3+1]=p.vy; this.vel[k*3+2]=p.vz; }
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      const energy = this.additive ? fade : fade * p.a;
      this.col[k * 4] = p.r * energy; this.col[k * 4 + 1] = p.gg * energy; this.col[k * 4 + 2] = p.b * energy; this.col[k * 4 + 3] = (p.a ?? 1) * fade;
      this.data[k * 4] = size; this.data[k * 4 + 1] = p.rot + (p.spin || 0) * p.age; this.data[k * 4 + 2] = p.type;this.data[k * 4 + 3]=t;
      if(!this.additive&&size>1.14&&energy>.079&&(p.type===3||p.type===8||p.type===11))this.haze.push(k);
      L[k] = p; k++;
    }
    L.length = k;
    // Two moving sockets per jet pack. Reuse particle buffers without
    // allocating particles on every simulation step or adding draw calls.
    for(const rig of this.exhaust){
      for(const b of rig.jets){
        if(k===this.max)break;
        const m=b.matrixWorld.elements,d=rig.plumeRange,a=rig.plumePower;
        const w=k*4,i=k*3,l=.94+.026*d;
        this.pos[i]=m[12]-.076*m[4];
        this.pos[i+1]=m[13]-.076*m[5];
        this.pos[i+2]=m[14]-.076*m[6];
        this.vel[i]=-m[4]*l;this.vel[i+1]=-m[5]*l;this.vel[i+2]=-m[6]*l;
        this.data[w]=.241+.011*d;this.data[w+1]=rig.t*6.11;
        this.data[w+2]=12;this.data[w+3]=0;
        this.col[w]=(rig._ally===false?3.9:.449)*a;
        this.col[w+1]=(rig._ally===false?.872:2.11)*a;
        this.col[w+2]=(rig._ally===false?.307:3.61)*a;
        this.col[w+3]=a;
        k++;
      }
    }
    this.exhaust.length=0;this.n = k;
    this.mesh.geometry.instanceCount = k;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aData.needsUpdate = true;
    if(k){this.aVel.needsUpdate=true;this.aVel.clearUpdateRanges();this.aVel.addUpdateRange(0,k*3);}
    this.aPos.clearUpdateRanges(); this.aPos.addUpdateRange(0, k * 3);
    this.aCol.clearUpdateRanges(); this.aCol.addUpdateRange(0, k * 4);
    this.aData.clearUpdateRanges(); this.aData.addUpdateRange(0, k * 4);
  }
}

// Darken contact areas and chip painted surfaces with two bounded instance pools.
function surfaceMarks(scene, count, contact) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const fill = g.createRadialGradient(32,32,0,32,32,32);
  if (contact) {
    fill.addColorStop(0,'#100900bc'); fill.addColorStop(.5,'#130b004c');
  } else {
    fill.addColorStop(0,'#060607ff');fill.addColorStop(.21,'#12120ff7');
    fill.addColorStop(.285,'#847865fa'); fill.addColorStop(.39,'#493525aa');fill.addColorStop(.62,'#19110d40');
  }
  fill.addColorStop(1,'#00000000');
  g.fillStyle = fill; g.fillRect(0,0,64,64);
  if (!contact) {
    g.strokeStyle='#20181189'; g.lineWidth=1.24;
    for(let j=0;j<9;j++) {
      const a=j*2.46;
      g.beginPath();g.moveTo(32+6*Math.cos(a),32+6*Math.sin(a));
      for(let k=1;k<4;k++){
        const q=a+.17*Math.sin(32.3*j+k*9.3),rr=6+k*(4+2*Math.sin(j*k));
        g.lineTo(32+rr*Math.cos(q),32+rr*Math.sin(q));
      }
      g.stroke();
    }
    g.fillStyle = '#201510a6';
    for (let i=0;i<40;i++) {
      const a=i*2.4, r=10+Math.sin(i*7.5)*6;
      g.fillRect(32+r*Math.cos(a),32+r*Math.sin(a),3,2);
    }
  }
  const mat = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mat, count);
  pool.count = 0; pool.frustumCulled = false; pool.renderOrder = 2;
  pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(pool);
  return pool;
}
const forward = new THREE.Vector3(0,0,1);

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Particles(scene, 3000, true);
    this.alpha = new Particles(scene, 1500, false);
    this.feet = surfaceMarks(scene,60,true);
    this.chips = surfaceMarks(scene,144,false);
    this.chipFrames=[];
    this.chip = 0; this.ventTimer = 0;
    // A luminous leading point and narrow fading tail. One draw for
    // every trail, including rounds crossing the camera at a shallow angle.
    const tg=new THREE.CylinderGeometry(.417,.084,1,5,2);
    tg.rotateX(Math.PI/2).translate(0,0,.5);
    const pos=tg.attributes.position;
    const colors=new Float32Array(3*pos.count);
    for(let i=0;i<pos.count;i++){
      const k=Math.max(0,pos.getZ(i));
      colors.fill(.026+1.026*k*k,3*i,3*i+3);
    }
    tg.setAttribute('color',new THREE.BufferAttribute(colors,3));
    this.tail=new THREE.Vector3();
    this.tracerMat = new THREE.MeshBasicMaterial({ vertexColors:true,color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.tracers = new THREE.InstancedMesh(tg, this.tracerMat, 256);
    this.tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracers.setColorAt(0, new THREE.Color());
    this.tracers.frustumCulled = false; this.tracers.count = 0;
    scene.add(this.tracers);
    this.tlist = [];
    this.lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa050, 0, 14, 2); l.castShadow = false; scene.add(l); return { l, t: 0, life: 0.1, i: 0 }; });
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3(); this._c = new THREE.Color();
  }
  P(o) {
    return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0.3, s0: 0.2, s1: 0.4, r: 1, gg: 1, b: 1, a: 1, rot: Math.random() * 6.28, type: 0, ...o };
  }
  tracer(a, b, color = 0xffd9a0, width = 0.025, life = 0.06, intensity = 6,ads=-1,incoming=false) {
    // A local volley shares the final muzzle point for this frame.
    const start=ads<0?a.clone():a;
    ads=Math.max(0,ads);
    this.tlist.push({ incoming,a:start, b: b.clone(), c: new THREE.Color(color).multiplyScalar(intensity*(1-.39*ads)), w: width*(1-.285*ads), life, age: 0 });
    if (this.tlist.length > 256) this.tlist.shift();
  }
  light(p, color = 0xffa050, intensity = 40, life = 0.08, range = 12) {
    const L = this.lights.reduce((a, b) => (a.t < b.t ? a : b));
    L.l.position.copy(p); L.l.color.set(color); L.l.distance = range; L.i = intensity; L.t = life; L.life = life;
  }
  muzzle(p,dir,color=[1,.62,.3],scale=1,barrel=null,distance=10){
    const {x,y,z}=p;
    const close=distance<29;
    const s=scale*(.926+Math.random()*.213)*(distance<6?.907:1);
    this.add.spawn(this.P({x,y,z,barrel,axis:dir.clone(),life:.052,s0:.674*s,s1:.831*s,
      r:color[0]*7.21,gg:color[1]*7.21,b:color[2]*7.21,type:1.18,ease:.38}));
    this.add.spawn(this.P({x,y,z,barrel,life:.062,s0:.34*s,s1:.588*s,
      r:2.31,gg:1.243,b:.611,type:.2,ease:.716}));
    if(close){
      if(barrel&&distance<16){
        const v=this.tail;
        const o=barrel.portWorld(this._v,v);
        this.alpha.spawn(this.P({x:o.x,y:o.y,z:o.z,vx:v.x,vy:v.y,vz:v.z,spin:29+Math.random()*28,
          life:.811,delay:.011,g:10.76,drag:.4,ricochet:true,s0:.058,s1:.041,
          r:.92,gg:.557,b:.199,type:4}));
        this.alpha.spawn(this.P({x:o.x,y:o.y,z:o.z,vx:.46*v.x,vy:.34,vz:.46*v.z,spin:.347,
          life:.352,fadeIn:.066,drag:4.8,s0:.051,s1:.216,grow:true,r:.419,gg:.394,b:.36,a:.317,type:3}));
      }
      if(distance<17&&this.lights.some(l=>l.t<=0))this.light(p,0xffa764,8.14*s,.052,4.21);
      this.alpha.spawn(this.P({x:x+dir.x*.18,y:y+dir.y*.18,z:z+dir.z*.18,
        vx:dir.x*1.56+.19,vy:dir.y*1.46+.37,vz:dir.z*1.56,
        g:-.48,drag:3.1,life:.466,fadeIn:.082,spin:.563,s0:.142,s1:.614,grow:true,
        r:.527,gg:.492,b:.443,a:.36,type:3}));
    }
  }
  shed(frame){
    const a=this.chips.instanceMatrix;
    for(let i=0;i<this.chips.count;i++){
      if(this.chipFrames[i]!==frame)continue;
      a.array[i*16+13]=-3000;a.needsUpdate=true;
    }
  }
  impact(p, n, kind = 'sand', local=false, distance=0, secondary=false, box=null,dir=null) {
    // Leave marks only on planar, supported faces and keep their margins inside the edge.
    if (box && box.frame?.kind!=='house'&&box.frame?.kind!=='hangar'&&!box.frame?.broken && !box.frame?.shell && !box.frame?.releaseCase && !box.frame?.cache && !box.frame?.supply && box.frame?.kind!=='sheet' && (kind==='metal'||kind==='concrete') && !['barrel','tower','pole','prop','trunk'].includes(box.kind)) {
      const dx=Math.min(p.x-box.minX,box.maxX-p.x);
      const dy=Math.min(p.y-box.y0,box.y1-p.y);
      const dz=Math.min(p.z-box.minZ,box.maxZ-p.z);
      const margin=Math.abs(n.x)>.95?Math.min(dy,dz):Math.abs(n.y)>.95?Math.min(dx,dz):Math.abs(n.z)>.95?Math.min(dx,dy):0;
      const r=Math.min(box.frame?.wall?.141+.129*box.frame.lost/box.frame.hp:.075+.039*Math.random(),margin*1.98);
      if(r>.022) {
        const inset=['crate','container'].includes(box.kind)?.047:0;
        this._q.setFromUnitVectors(forward,n);
        this._m.compose(this._v.copy(p).addScaledVector(n,(box.frame?.wall?.004:.002)-inset),this._q,this._s.set(r,r,1));
        this.chipFrames[this.chip%144]=box.frame;
        this.chips.setMatrixAt(this.chip++%144,this._m);
        this.chips.count=Math.min(this.chip,144);
        this.chips.instanceMatrix.needsUpdate=true;
      }
    }
    const metal=kind==='metal', loose=kind==='sand', rock=kind==='rock', wood=kind==='wood';
    const near=local?Math.min(1,.27+distance*.061):.77;
    const chipped=kind==='concrete'&&local&&(box?.frame?.kind==='wreck'||box?.slab);
    const scale=(secondary?.62:1)*(local?1+Math.min(.66,distance*.011):.78);
    const dust=wood?[.58,.304,.117]:metal?[.31,.30,.29]:loose?[.67,.41,.22]:rock?[.54,.28,.17]:[.49,.46,.42];
    const at={x:p.x+n.x*.038,y:p.y+n.y*.038,z:p.z+n.z*.038};
    // Steel flashes at the pit. Carry the longer highlights on chips
    // skating out of the mark, particularly along a grazing shot.
    const distant=local&&metal?Math.min(1,Math.max(0,(distance-7)*.145)):0;
    const oblique=metal&&dir?Math.min(0,dir.dot(n)):0;
    if(metal) {
      const core=Math.min(scale*(.087+near*.176+distant*.101),local?.018+distance*.069:2);
      this.add.spawn(this.P({...at,life:.055+distant*.021,s0:core,s1:.38*core,r:8,gg:3.57,b:1.1,type:1,ease:.43}));
      this.add.spawn(this.P({...at,life:.074,s0:core*2.27,s1:core*.91,r:.69,gg:.245,b:.061,type:0,ease:.42}));
    }
    const sparks=metal?(secondary?4:local?17:7):loose||wood?0:secondary?1:3;
    for(let i=0;i<sparks;i++){
      const v=this._v.set(n.x+(Math.random()-.5)*2.72,n.y+Math.random()*1.72-.36,n.z+(Math.random()-.5)*2.72).normalize().multiplyScalar(4+Math.random()*9.5);
      if(distant)v.multiplyScalar(1+.427*distant);
      if(oblique&&i%4)v.addScaledVector(dir,5.47).addScaledVector(n,-5.47*oblique);
      this.add.spawn(this.P({...at,vx:v.x,vy:v.y,vz:v.z,g:18,drag:3.1,life:.104+Math.random()*.255,
        s0:(.033+.013*distant)*scale*near,s1:.005,r:11,gg:3.7+Math.random()*3,b:1,type:10,ricochet:true}));
    }
    for(let i=0;i<(metal||secondary?2:local?8:4);i++){
      const v=this._v.set(n.x+(Math.random()-.5)*1.97,n.y*.81+Math.random()*1.3,n.z+(Math.random()-.5)*1.97).normalize().multiplyScalar(1.3+Math.random()*5);
      const k=Math.random()*.59+.12;
      this.alpha.spawn(this.P({...at,vx:v.x,vy:v.y,vz:v.z,g:17,drag:1.47,life:.26+Math.random()*.36,
        ricochet:true,spin:Math.random()*37-18,s0:(.036+.06*Math.random())*scale,s1:.008,r:dust[0]*k,gg:dust[1]*k,b:dust[2]*k,type:6}));
    }
    if(wood&&!secondary){
      for(let i=0;i<(local?9:4);i++){
        const v=2.1+Math.random()*5.78,k=.46+Math.random()*.52;
        this.alpha.spawn(this.P({...at,vx:n.x*v+Math.random()*4-2,vy:n.y*v+Math.random()*6.37-1.33,
          vz:n.z*v+Math.random()*4-2,g:18,drag:1.66,life:.38+Math.random()*.37,ricochet:true,
          spin:27* Math.random()-13,s0:(.047+Math.random()*.048)*scale,s1:.023,r:k,gg:.6*k,b:.22*k,type:6}));
      }
    }
    if (loose&&!secondary) {
      for(let i=0;i<(local?6:2);i++){
        const a=i*2.399, v=.57+Math.random()*1.56;
        this.alpha.spawn(this.P({...at,vx:Math.cos(a)*v,vy:.85+Math.random()*2.62,vz:Math.sin(a)*v,
          drag:2.65,g:1.44,life:.36+Math.random()*.53,s0:.197*scale,s1:.72*scale,grow:true,r:.602,gg:.37,b:.154,a:.89,type:8,powder:true}));
      }
    }
    if(!metal&&!wood&&local&&!secondary){
      const oblique=dir?Math.min(0,dir.dot(n)):0;
      const forward=this._v.copy(dir||n).addScaledVector(n,-oblique).normalize();
      for(let i=0;i<9;i++){
        const k=1.24+Math.random()*4.53;
        this.alpha.spawn(this.P({...at,vx:(forward.x+n.x)*k+Math.random()*3.4-1.7,vy:(n.y*.61+Math.random()*.74)*k,
          vz:(forward.z+n.z)*k+Math.random()*3.4-1.7,g:18,drag:1.41,life:.3+Math.random()*.31,spin:Math.random()*31,
          ricochet:true,s0:(.034+.069*Math.random())*scale,s1:.027,r:dust[0]*.61,gg:dust[1]*.62,b:dust[2]*.67,type:6}));
        if(loose||i<4)this.alpha.spawn(this.P({...at,vx:forward.x*k+n.x*1.91+Math.random()*2-1,vy:.38+Math.random()*.72,
          vz:forward.z*k+n.z*1.91+Math.random()*2-1,drag:3.87,life:(.27+Math.random()*.33)*(chipped?.586:1),grow:true,s0:.215,s1:chipped?.713:.966,
          r:dust[0]*1.04,gg:dust[1],b:dust[2],a:chipped?.363:.68,type:loose?11:8,powder:true}));
      }
    }
    const nDust=metal||secondary?1:local?5:2;
    for(let i=0;i<nDust;i++){
      const k=metal?.58:chipped?.609:1, fast=i===0;
      const v=(fast?2.4:1.12)*k;
      this.alpha.spawn(this.P({...at,vx:n.x*v+(Math.random()-.5)*1.5,vy:n.y*v+Math.random()*.75,vz:n.z*v+(Math.random()-.5)*1.5,
        drag:fast?4.2:2.95,life:(fast?.43:.64+Math.random()*.43)*k,s0:(fast?.38:.14)*scale,s1:(fast?.87:1.02+Math.random()*.53)*k*scale,grow:true,
        r:dust[0],gg:dust[1],b:dust[2],a:(fast?.84:.48)*(chipped?.538:1),type:8,powder:true}));
    }
  }
  shieldHit(p,color,broken=false,player=null,target=null,shooter=null) {
    const c=this._c.set(color),k=broken?1:.69;
    const sight=player?.ads||0;
    const yaw=shooter?Math.atan2(shooter.x-p.x,shooter.z-p.z):0;
    const dx=Math.cos(yaw),dz=-Math.sin(yaw);
    const bias=target?Math.max(-.69,Math.min(.69,((p.x-target.x)*dx+(p.z-target.z)*dz)*2.44)):0;
    const range=player?Math.hypot(p.x-player.x,p.z-player.z):9;
    const power=(1-sight*.54)*Math.min(1,.61+range*.081)*(player?.79+.19*sight:1);
    c.multiplyScalar(power);
    const base={x:p.x,y:p.y,z:p.z};
    this.add.spawn(this.P({...base,life:broken?.165:.108,s0:broken?.32:.18,s1:broken?1.04:.62,grow:true,
      r:c.r*3.43,gg:c.g*3.43,b:c.b*3.43,type:broken?2.33:2,ease:.46}));
    if(broken)this.light(p,color,3.86*power,.118,3.7);
    // Emit splinters around the torso, not a bright disc over the reticle.
    const n=broken?22:7, bank=Math.random()*.57-.285;
    for(let j=0;j<n;j++){
      const a=j*2.399+Math.random()*.69,v=(3.41+Math.random()*5.41)*k;
      const side=(Math.cos(a)+.715*bias)*v,vy=Math.sin(a)*v*.693+.91+side*bank;
      const z=(Math.random()-.5)*v*.92;
      const reach=broken?.227+sight*(.068+Math.max(0,Math.min(.246,(range-6)*.019))):.04;
      const v0={x:p.x+reach*dx*Math.cos(a),y:p.y+reach*Math.sin(a),z:p.z+reach*dz*Math.cos(a),
        vx:side*dx-dz*z,vy,vz:side*dz+dx*z,g:16.7,drag:3.61};
      if(broken||j<3){
        this.add.spawn(this.P({...v0,life:(.147+Math.random()*.244)*k,delay:j%4*.0025,s0:(.062+.107*Math.random())*k*(1-.24*sight)*Math.min(1,.656+range*.051)*(broken&&Math.abs(side)>4.1?1.33:1),s1:.014,
          type:j%4?8.7+.157*(j%5):9.43,ricochet:true,r:c.r*3.67,gg:c.g*3.67,b:c.b*3.67,spin:Math.random()*19-9.5}));
      }
      if(j%2===0)this.add.spawn(this.P({...v0,life:.119+Math.random()*.112,s0:.029*k,s1:.006,
          type:10.25,r:.41+c.r*6,gg:.52+c.g*6,b:.64+c.b*6}));
    }
  }
  fleshHit(p,target,shooter,head,power=.6) {
    // Keep the light, fast helmet spall separate from heavier cloth and
    // ochre dust. Launch from the entry point and fan towards the hit side.
    const yaw=shooter?Math.atan2(shooter.x-p.x,shooter.z-p.z):0;
    const dx=Math.cos(yaw),dz=-Math.sin(yaw),k=.61+.57*power;
    const bias=target?Math.max(-1,Math.min(1,((p.x-target.x)*dx+(p.z-target.z)*dz)*4.91)):0;
    const n=head?18:14,bank=Math.random()*.68-.34;
    this.alpha.spawn(this.P({x:p.x-dz*.023,y:p.y,z:p.z+dx*.023,
      life:.079,s0:.112,s1:.18,r:.49,gg:.026,b:.009,a:.916,type:3}));
    for(let j=0;j<n;j++){
      const side=(Math.random()*2-1+bias*.67)*k*6.72,z=(Math.random()-.716)*5.13;
      const u={x:p.x,y:p.y,z:p.z,vx:dx*side-dz*z,vy:Math.random()*5.46-1.62+bank*side,vz:dz*side+dx*z,
        fresh:.004,
        drag:4.93,g:16,life:.153+Math.random()*.192};
      const c=.49+Math.random()*.63;
      this.alpha.spawn(this.P({...u,s0:(.041+.062*Math.random())*k,s1:.012,r:.512*c,gg:.039*c,b:.017*c,spin:28,type:6}));
      if(j<6)this.alpha.spawn(this.P({...u,g:1.33,life:.21,s0:.166,s1:.341*k,grow:true,r:.367,gg:.033,b:.022,a:.691,type:8}));
      if(j<(head?8:3)){
        const v=head?1.87:1.23;
        this.add.spawn(this.P({...u,vx:u.vx*v,vy:(u.vy+1.36)*v,vz:u.vz*v,life:.065+.06*Math.random(),s0:head?.024:.016,s1:.004,
          type:10,r:head?5.42:2.73,gg:head?2.65:1.07,b:head?.86:.42}));
      }
    }
  }
  explosion(p) {
    const rnd=Math.random;
    this.light(p,0xff8e32,376,.189,22);
    this.add.spawn(this.P({x:p.x,y:p.y+.27,z:p.z,life:.073,s0:.46,s1:2.87,grow:true,r:4.91,gg:2.97,b:.667,type:0}));
    // A low, fast pressure skirt gives scale. On an airburst the dust
    // should stay on the terrain, rather than following the fireball up.
    const floor=floorAt(p.x,p.z,p.y-.11,.109),h=p.y-floor;
    if(h<2.16)for(let i=0;i<21;i++){
      const a=i*2.399,v=13+rnd()*12.7;
      this.alpha.spawn(this.P({x:p.x,y:floor+.165,z:p.z,vx:v*Math.sin(a),vy:.53+rnd()*1.08,vz:v*Math.cos(a),
        drag:4.24,life:.606+rnd()*.63,delay:.012,s0:.36,s1:2.53+rnd()*.97,grow:true,
        r:.538,gg:.367,b:.22,a:.622,type:11,spin:.362}));
    }
    for(let i=0;i<19;i++){
      const a=i*2.399,core=i<5;
      const v=core?rnd()*3.34:5.84+rnd()*9.43;
      const dy=core?7.81+rnd()*8.84:1.55+rnd()*7.89,life=.215+rnd()*.321;
      const speed={vx:Math.cos(a)*v,vy:dy,vz:Math.sin(a)*v};
      const dir={x:p.x,y:p.y+.245,z:p.z,...speed,rot:a,spin:(rnd()-.5)*2.17,grow:true};
      // Rising tongues of incandescent gas and their darker rolling caps.
      this.add.spawn(this.P({...dir,drag:5.22,life,delay:i%4*.023,s0:.493,s1:1.89+rnd()*1.41,
        r:core?1.19:.867,gg:core?.916:.585,b:core?.883:.712,type:7}));
      const shade=.062+rnd()*.064;
      this.alpha.spawn(this.P({...dir,delay:.021+rnd()*.073,life:1.677+rnd()*1.26,s0:.491,s1:3.38+rnd()*1.79,
        drag:4.19,vy:dy*1.26,g:-1.86,r:shade,gg:shade*.837,b:shade*.756,a:.944,type:8,fadeIn:.078}));
      if(!core){
        const velocity=1.36+rnd()*.63;
        for(let j=0;j<4;j++){
          const k=(j+1)/4;
          this.alpha.spawn(this.P({...dir,delay:.011*k,vx:speed.vx*velocity*k,vy:dy*velocity*k*1.46,vz:speed.vz*velocity*k,
            drag:4.63,life:.455+rnd()*.54,s0:.308,s1:1.731-.825*k,r:.116,gg:.096,b:.078,a:.978,fadeIn:.039,type:8}));
        }
      }
    }
    // Fragment jets outrun the fire. Velocity projection gives each spark
    // a tapered streak; one cheap bounce and fast cooling at ground contact.
    for(let i=0;i<86;i++){
      const v=this._v.set(rnd()-.5,rnd()**2*.65+.034,rnd()-.5).normalize().multiplyScalar(10+rnd()*26);
      const dir={x:p.x,y:p.y+.208,z:p.z,vx:v.x,vy:v.y,vz:v.z,g:22.6,drag:1.39,ricochet:true,delay:i%3?rnd()*.023:.068+rnd()*.15};
      if(i<51)this.add.spawn(this.P({...dir,life:.221+rnd()*.602,s0:.032+rnd()*.031,s1:.005,r:11.4,gg:3.78,b:.58,type:10}));
      else this.alpha.spawn(this.P({...dir,life:.722+rnd()*.667,s0:.061+rnd()*.145,s1:.038,r:.066,gg:.05,b:.037,a:.978,type:6,spin:17+rnd()*22}));
    }
  }
  dust(p, n = 6, color = [0.66, 0.5, 0.36], spread = 2.5, span=1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      this.alpha.spawn(this.P({ x: p.x, y: p.y + 0.15, z: p.z, vx: Math.cos(a) * spread, vy: Math.random() * 0.8, vz: Math.sin(a) * spread, drag: 2.2, life: (1 + Math.random() * 0.8)*span, s0: 0.4, s1: 2.2*span, grow: true, r: color[0], gg: color[1], b: color[2], a: 0.5, type: 3, powder:true }));
    }
  }
  jet(rig,range,power){
    if(range>125||power<.022)return;
    rig.plumeRange=Math.min(range,69);
    rig.plumePower=power*(1-THREE.MathUtils.smoothstep(range,82,125));
    this.add.exhaust.push(rig);
  }
  wake(g,x,y,z){
    const d=this._v.set(x-g.x,y-g.y,z-g.z),at=g.ticks;
    // Leave the sight line clean before the projectile clears the muzzle.
    if(at>147||d.lengthSq()<.001)return;
    const drift=.13*Math.sin(at*1.317);
    this.alpha.spawn(this.P({x:g.x,y:g.y,z:g.z,axis:d.clone(),grow:true,
      s0:.192,s1:.588,vy:.138,life:.685,r:1.574,gg:1.619,b:1.661,a:.593,type:13,rot:at}));
    this.alpha.spawn(this.P({x,y,z,life:.642+drift,drag:1.8,vx:.183+drift,
      vy:.363+drift,vz:-drift,s0:.296,s1:.922+drift,spin:-1.22,rot:1.7*at,
      grow:true,r:1.35,gg:1.39,b:1.46,a:.259,type:8.31}));
  }
  trail(p, color, size = 0.6, life = 1.4) {
    this.alpha.spawn(this.P({ x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 0.3, vy: 0.2, vz: (Math.random() - 0.5) * 0.3, drag: 1, life, s0: size * 0.6, s1: size * 2.2, grow: true, r: color[0], gg: color[1], b: color[2], a: 0.55, type: 3 }));
  }
  glow(p, color, size = 0.5, life = 0.3, vy = 0) {
    this.add.spawn(this.P({ x: p.x, y: p.y, z: p.z, vy, life, s0: size, s1: size * 0.3, r: color[0], gg: color[1], b: color[2], type: 0 }));
  }
  reset() {
    this.chip = this.chips.count = this.feet.count = this.tracers.count = 0;
    this.alpha.haze.length=this.add.exhaust.length=this.add.list.length = this.alpha.list.length = this.tlist.length = 0;
    for(const p of [this.add,this.alpha])p.mesh.geometry.instanceCount=p.n=0;
    for(const l of this.lights)l.t=l.l.intensity=0;
  }
  update(dt, bots, camera, vents) {
    this.ventTimer -= dt;
    if (this.ventTimer <= 0) {
      this.ventTimer += .19;
      for (const p of vents) this.alpha.spawn(this.P(p.cold?{
        ...p,type:3,life:1.32+Math.random()*.6,fadeIn:.052,s0:.35,s1:2.88,
        vx:.97+Math.random()*.57,vy:2.91+Math.random()*.59,vz:.47-Math.random()*.47,
        g:1.74,spin:.517,r:1.59,gg:1.78,b:1.84,a:.33
      }:{ ...p, type:3, life:5.5, fadeIn:.06,
        s0:1.45,s1:7.6,vx:1.2+Math.random()*.7,vy:2.65+Math.random()*.4,vz:.28,
        g:.39,spin:.18, r:1.22,gg:1.33,b:1.48,a:.24 }));
    }
    this.feet.count = 0;
    for (const u of bots) {
      if (!u.ground || u.air || !u.alive || this._v.set(u.x,u.y,u.z).distanceToSquared(camera)>1800) continue;
      this._m.makeRotationX(-Math.PI/2);
      this._m.scale(this._s.set(u.down ? 1.8 : 1.2,1.1,1));
      this._m.setPosition(u.x,u.y+.035,u.z);
      this.feet.setMatrixAt(this.feet.count++,this._m);
    }
    if (this.feet.count) this.feet.instanceMatrix.needsUpdate = true;
    this.add.update(dt); this.alpha.update(dt,camera);
    // tracers
    let k = 0;
    const m = this._m, q = this._q, s = this._s;
    const L = this.tlist;
    for (let i = 0; i < L.length; i++) {
      const t = L[i]; t.age+=t.age?dt:Math.min(dt,.015);
      if (t.age >= t.life) continue;
      const f = 1 - t.age / t.life;
      const d = this._v.subVectors(t.b, t.a); const len = d.length();
      // travel: segment slides from a to b over life
      let head=Math.min(1,t.age/t.life*1.6+.35);
      const tail=Math.max(0,head-.55);
      d.normalize();
      // End the visible streak before its end cap expands across the lens.
      // Only the mesh is shortened. Keep the original flight and hit point.
      let width=t.w;
      if(t.incoming){
        const eye=this.tail.subVectors(camera,t.a),along=eye.dot(d);
        const range=eye.lengthSq(),cross=range-along*along;
        // A nearby report still needs a short, thin travel cue.
        const radius=Math.min(.64,Math.max(.048,.127*range));
        if(along>0&&cross<radius){
          head=Math.min(head,(along-Math.sqrt(radius-cross))/len);
          width*=.41+.59*Math.sqrt(radius/.64);
          if((head-tail)*len<.045)continue;
        }
      }
      const p0 = this.tail.copy(t.a).addScaledVector(d, tail*len);
      q.setFromUnitVectors(forward,d);
      m.compose(p0, q, s.set(width,width,len*(head-tail)));
      this.tracers.setMatrixAt(k, m);
      this.tracers.setColorAt(k, this._c.copy(t.c).multiplyScalar(f));
      L[k] = t; k++;
    }
    L.length = k;
    this.tracers.count = k;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
    for (const L2 of this.lights) {
      if (L2.t > 0) { L2.t-=L2.t===L2.life?Math.min(dt,.015):dt; L2.l.intensity = Math.max(0, L2.t / L2.life) * L2.i; } else L2.l.intensity = 0;
    }
  }
}
