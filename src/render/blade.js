// Blade lights are attached to the bevel. A camera-facing glow remains
// visible edge-on. The stroke connects the actual edge across time.
import * as T from 'three';
const {smoothstep:s}=T.MathUtils;
const options={depthWrite:false,side:T.DoubleSide,transparent:true,
  blending:T.AdditiveBlending,toneMapped:false,forceSinglePass:true};

export function ignite(blade){
  const veil=new T.ShaderMaterial({...options,
    vertexShader:`varying vec2 q;
    void main(){
      float y=.082+uv.y*1.463;
      vec4 p=modelViewMatrix*vec4(-.047+.078*smoothstep(1.277,1.464,y),y,0.,1.);
      vec3 d=modelViewMatrix[1].xyz;
      vec2 v=d.xy*(-p.z)+p.xy*d.z;
      p.xy+=vec2(-v.y,v.x)/max(.00001,length(v))*position.x*.271;
      q=vec2(position.x,uv.y);
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`varying vec2 q;
    void main(){
      float d=abs(q.x),f=smoothstep(.004,.13,q.y)*(1.-smoothstep(.866,.982,q.y));
      float a=exp(-d*4.97)*f*(1.-smoothstep(.65,1.,d));
      gl_FragColor=vec4(vec3(1.56,.003,.038)*a+vec3(1.57,.071,.123)*a*a*a,1.);
    }`});
  const rim=new T.Mesh(new T.PlaneGeometry(2,1,1,17),veil);
  rim.frustumCulled=false;rim.renderOrder=5;blade.add(rim);
}

const steps=16;
const stops=[.164,.255,.391,.396,.404,.618,.625,.641,.793,1.18,1.208,1.224,1.399,1.417,1.433,1.453];
const heat=[0,.023,.057,1.45,.09,.12,1.65,.119,.172,.26,1.53,.31,.52,3.989,1.141,0];
const count=stops.length;
export function ribbon(parent){
  const g=new T.BufferGeometry(),c=[],idx=[];
  for(let j=0;j<=steps;j++){
    for(let i=0;i<count;i++){
      const k=j*count+i,core=heat[i],a=(1-j/steps)**1.77*core;
      c.push(a,a*(core>1?.037:.0003),a*.051);
      if(j&&i)idx.push(k-count-1,k-count,k-1,k-1,k-count,k);
    }
  }
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(c.length),3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.setIndex(idx);
  const m=new T.Mesh(g,new T.MeshBasicMaterial({...options,vertexColors:true}));
  m.frustumCulled=false;m.visible=false;m.renderOrder=4;m.arc=[];
  parent.add(m);return m;
}

const root=new T.Matrix4(),p=new T.Vector3(),v=new T.Vector3();
export function slash(o,blade,cut,t){
  const h=o.arc;
  if(!cut||cut.age<.057||cut.age>.443){
    o.visible=false;h.length=0;return;
  }
  if(o.path!==cut){o.path=cut;h.length=0}
  const e=blade.matrixWorld.elements;
  h.unshift({t,p:new T.Vector3(e[12]-.049*e[0],e[13]-.049*e[1],e[14]-.049*e[2]),
    d:new T.Vector3(e[4],e[5],e[6])});
  while(h.length>2&&t-h.at(-2).t>.161||h.length>36)h.pop();
  if(h.length<2)return;
  root.copy(o.parent.matrixWorld).invert();
  const pos=o.geometry.attributes.position;
  let i=1;
  // Resample in seconds, keeping curvature and fade independent of FPS.
  for(let j=0;j<=steps;j++){
    const stamp=t-.157*j/steps;
    while(i+1<h.length&&h[i].t>stamp)i++;
    const a=h[i-1],b=h[i],f=T.MathUtils.clamp((a.t-stamp)/Math.max(.00001,a.t-b.t),0,1);
    p.lerpVectors(a.p,b.p,f).applyMatrix4(root);
    v.lerpVectors(a.d,b.d,f).transformDirection(root);
    for(let k=0;k<count;k++){
      const l=stops[k];
      pos.setXYZ(j*count+k,p.x+l*v.x,p.y+l*v.y,p.z+l*v.z);
    }
  }
  pos.needsUpdate=true;
  o.visible=true;o.material.opacity=1.32*(1-s(cut.age,.248,.439));
}