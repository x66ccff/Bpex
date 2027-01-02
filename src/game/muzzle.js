// Short gas jets in barrel space. A shot keeps its own turbulence field
// throughout the flash. Side vents stay attached to the brake as it recoils.
import * as THREE from 'three';

const turbulence=`
      float rand(vec2 p){
        vec3 k=fract(p.xyx*vec3(.1733,.1971,.1031));
        k+=dot(k,k.zxy+26.24);
        return fract((k.y+k.z)*k.x);
      }
      float noise2d(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(rand(i),rand(i+vec2(1.,0.)),f.x),
                   mix(rand(i+vec2(0.,1.)),rand(i+1.),f.x),f.y);
      }
`;

export function muzzleJets(){
  const xyz=[],tex=[],part=[],idx=[];
  function strip(n,x,y,z,w,h){
    const start=xyz.length/3;
    for(const i of [0,1])for(const s of [-1,1]){
      xyz.push(x*i+w*s,y*i+h*s,z*i-.004);
      tex.push(i,s);part.push(n);
    }
    idx.push(start,start+2,start+1,start+2,start+3,start+1);
  }
  strip(0,.004,.011,-.333,.071,0);
  strip(1,.006,-.008,-.292,0,.065);
  for(const s of [-1,1]){
    strip(2+s*.1,.106*s,-.009,-.077,.003*s,.031);
    strip(3+s*.1,.063*s,.014,-.116,-.004*s,.022);
    strip(4+s*.1,.042*s,-.04,-.14,.014*s,.014);
    strip(5+s*.1,.132*s,.016,-.141,.0003*s,.003);
  }
  const geo=new THREE.BufferGeometry();
  geo.setIndex(idx);
  for(const [n,a,k] of [['position',xyz,3],['uv',tex,2],['vent',part,1]])
    geo.setAttribute(n,new THREE.Float32BufferAttribute(a,k));
  const head=`
    uniform vec4 shot;
    varying vec3 v;
    varying vec3 clipXYW;
  `;
  const mat=new THREE.ShaderMaterial({
    uniforms:{shot:{value:new THREE.Vector4()}},
    side:THREE.DoubleSide,transparent:true,forceSinglePass:true,
    depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,
    vertexShader:head+`
      attribute float vent;
      void main(){
        float seed=shot.x+vent*176.03,t=shot.y;
        bool gas=vent>1.1;
        float r=fract(sin(seed)*2352.01);
        vec3 p=position;
        p.y+=uv.x*(r-.5)*(vent>4.5?.091:.031);
        p*=vec3(.67+.55*r,.96+.31*r,1.)*(.91+.26*t);
        if(shot.w>1.5&&shot.w<2.5){
          float a=.39*sin(shot.x*3.)+.12;
          p.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*p.xy;
        }
        if(shot.w>2.5) p*=vec3(1.29,.62,1.1);
        if(!gas)p.xy*=1.-shot.z*.344;
        if(shot.w==0. || shot.w==2.){
          // Hot gas escapes above the shoulder of the brake. Show the
          // light in the bottom of the sight window, below the red dot.
          p.y+=shot.z*uv.x*(gas?.021:.012);
          p.x*=1.-shot.z*.09;
        }
        v=vec3(uv,vent);
        vec4 q=projectionMatrix*modelViewMatrix*vec4(p,1.);
        clipXYW=vec3(q.x*projectionMatrix[1][1]/projectionMatrix[0][0],q.y,q.w);
        gl_Position=q;
      }`,
    fragmentShader:head+`
      ${turbulence}
      void main(){
        float t=shot.y,x=v.x,a=abs(v.y),jet=v.z;
        vec2 s=clipXYW.xy/clipXYW.z;
        // Protect the target and reticle while preserving the side lobes.
        float aim=smoothstep(.081+.015*shot.z,.181+.014*shot.z,length(s*vec2(1.,1.-.16*shot.z)));
        float mask=mix(.022,1.,aim)*(1.-.78*shot.z*smoothstep(.0,.136,s.y));
        vec2 uv=vec2(6.*x-t*2.42,v.y*3.)+vec2(shot.x+jet*13.2,shot.x*.56);
        float n=noise2d(uv)*.644+noise2d(uv*2.63+13.)*.241+noise2d(uv*6.91)*.115;
        float d=abs(v.y+(n-.5)*(.35+.76*x));
        float cone=(.48+.45*sin(x*2.94))*(1.-.63*x);
        float f=clamp(1.-x*.98-d/cone*.74+(n-.48)*1.18-t*.47,0.,1.);
        float core=exp(-d*d*35.)*(1.-x)*(.73+.76*n);
        float e=smoothstep(.04,.44,f)*(.2+f*f*2.46)+core*.91;
        e*=1.-smoothstep(.77,1.,x);
        e*=1.-smoothstep(.76,1.,a);
        if(jet>4.5)e*=smoothstep(.36,.769,n)*smoothstep(.23,.58,x)*2.*(.56+.44*sin(shot.x+jet*13.));
        else if(jet>2.5)e*=.57;
        else if(jet<1.1)e*=1.-shot.z*.51;
        float hot=clamp(f*f+.24*core-.36*t,0.,1.);
        vec3 flame=mix(vec3(2.73,.394,.061),vec3(3.97,2.64,1.03),hot);
        if(shot.w>2.5)flame=mix(vec3(.021,.721,3.3),vec3(1.87,3.33,4.11),hot);
        else if(shot.w>1.5)flame*=vec3(1.28,.57,.38);
        gl_FragColor=vec4(flame*(e*mask*(1.-t)*(1.-t)),1.);
      }`
  });
  const mesh=new THREE.Mesh(geo,mat);
  mesh.renderOrder=6;mesh.visible=false;
  return mesh;
}

// In view space the weapon springs towards the eye. Smoke keeps the
// muzzle or port position it had on release, then drifts with the world.
// One instanced draw for hot jets, ejection gas and cooling wisps.
export class Fumes{
  constructor(){
    const N=36,g=new THREE.InstancedBufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    g.setIndex([0,1,2,0,2,3]);
    for(const key of ['puff','data']){
      const a=new THREE.InstancedBufferAttribute(new Float32Array(4*N),4);
      this[key]=a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(key,a);
    }
    const vars=`
      uniform vec3 scene;
      varying vec2 q;
      varying vec4 params;
      varying vec3 clip;
    `;
    this.scene=new THREE.Vector3();
    const material=new THREE.ShaderMaterial({
      uniforms:{scene:{value:this.scene}},
      transparent:true,depthWrite:false,toneMapped:false,
      vertexShader:vars+`
        attribute vec4 puff,data;
        void main(){
          params=data;
          q=position.xy;
          float a=data.z*2.37+(fract(data.z)-.5)*data.x*1.73;
          vec2 u=q*vec2(1.,1.+.6*data.x);
          u.x+=.21*data.x*q.y;
          vec4 p=modelViewMatrix*vec4(puff.xyz,1.);
          p.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*u*puff.w;
          gl_Position=projectionMatrix*p;
          clip=vec3(gl_Position.x*projectionMatrix[1][1]/projectionMatrix[0][0],gl_Position.yw);
        }`,
      fragmentShader:vars+`
        ${turbulence}
        void main(){
          float t=params.x,r=dot(q,q);
          if(r>.996)discard;
          float y=params.z,ion=params.w;
          vec2 p=q*2.49+vec2(y,7.1*y-.94*t);
          float curl=noise2d(p*.86+vec2(t,.21*t));
          p+=vec2(curl,1.-curl)*1.28+.43*t;
          float n=.54*noise2d(p)+.28*noise2d(p*2.7+1.4*t)+.18*noise2d(p*5.71-.94*t);
          float k=n-.47-.39*r-.155*t;
          float edge=(1.-smoothstep(.39,.977,r))*(.07+.93*smoothstep(-.193,.152,k));
          // Keep the line of sight clear on the ridge and when the camera
          // moves through an old plume. Feather the peripheral transition.
          float d=length((clip.xy/clip.z)*vec2(1.,.891));
          float aim=smoothstep(.097+.035*scene.x,.235+.060*scene.x,d);
          float opacity=params.y*edge*mix(.005,1.,aim)*(1.-scene.x*.427);
          vec3 base=mix(vec3(.51,.445,.381),vec3(.38,.615,.734),ion);
          vec3 tint=mix(vec3(1.9,.66,.136),vec3(.17,1.29,2.23),scene.z);
          vec3 c=base*(.63+.53*n+.34*curl+.12*q.y)+tint*scene.y*(.37+.7*n)*(1.-t);
          gl_FragColor=vec4(c,opacity);
        }`
    });
    const mesh=this.mesh=new THREE.Mesh(g,material);
    mesh.renderOrder=5;
    mesh.frustumCulled=false;
    this.slots=Array.from({length:N},()=>({p:new THREE.Vector3(),v:new THREE.Vector3()}));
    this.seed=.293;
    this.heat=[0,0];
    this.reset();
  }
  reset(){
    this.next=this.wait=0;
    this.heat.fill(0);
    for(const e of this.slots)e.life=0;
    this.mesh.visible=false;
  }
  rand(){return this.seed=(this.seed*37.173+.433)%1}
  plume(p,x,y,z,life,radius,opacity,ion=0){
    const item=this.slots[this.next];
    this.next=(this.next+1)%this.slots.length;
    item.p.copy(p);
    item.v.set(x,y,z);
    item.life=life*(.89+this.rand()*.21);
    item.t=0;
    item.radius=radius*(.88+this.rand()*.24);
    item.opacity=opacity;
    item.ion=ion;
    item.seed=this.rand()*54;
  }
  step(dt,look,origin,port,gun,heavy,ads,time,speed){
    const rail=gun&&heavy?1:0,large=gun===1;
    this.scene.set(ads,Math.exp(-time*37),rail);
    this.wait-=dt;
    const damping=Math.exp(-dt*3.87);
    for(let i=0;i<2;i++)this.heat[i]=Math.max(0,this.heat[i]-dt*.58);
    if(time===0)this.heat[gun]=Math.min(1,this.heat[gun]+(large?.468:heavy?.129:.158));
    const heat=this.heat[gun];
    let fill=0;
    for(const s of this.slots){
      if(!s.life)continue;
      s.t+=dt;
      if(s.t>=s.life){s.life=0;continue}
      const p=s.p,v=s.v,t=s.t/s.life;
      if(look){p.applyQuaternion(look);v.applyQuaternion(look)}
      v.multiplyScalar(damping);
      v.y+=dt*.405;
      v.x+=dt*(.147+.084*Math.cos(s.seed+t*4.9));
      p.addScaledVector(v,dt);
      // A runner leaves old plumes behind the near plane.
      p.z+=speed*dt*.135;
      if(p.z>-.125){s.life=0;continue}
      const opacity=s.opacity*Math.min(1,s.t*32)*(1-t)*(1-t);
      this.puff.setXYZW(fill,p.x,p.y,p.z,s.radius*(.198+Math.sqrt(t)));
      this.data.setXYZW(fill++,t,opacity,s.seed,s.ion);
    }
    this.mesh.geometry.instanceCount=fill;
    this.mesh.visible=fill>0;
    if(fill)this.data.needsUpdate=this.puff.needsUpdate=true;
    if(time===0){
      const pressure=large?1.36:1;
      for(const side of [-1,1]){
        const x=side*(.245+.181*this.rand())*pressure*(1+.526*ads);
        this.plume(origin,x,.07+.176*this.rand(),-.277,.542-.076*ads,.123*pressure,.362+(.178-.055*ads)*heat,rail);
      }
      if(large||heat>.41)this.plume(origin,.155+.08*ads,.247,-.61,.709,.164,large?.426:.44-.12*ads,rail);
    }else if(heat>.304&&time>.113&&this.wait<=0){
      this.wait=.048+.027*this.rand();
      this.plume(origin,.086+.079*this.rand(),.197+.068*this.rand(),-.102,.75,.068,.336*heat,rail);
    }
    if(port)this.plume(port,.287+.284*this.rand(),.201,.018,.422,.066,.265+.066*heat,rail);
  }
}
