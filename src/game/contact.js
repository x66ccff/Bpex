import * as THREE from 'three';

// An extra soft occlusion lobe beneath each sole, evaluated in the actor's
// local ground plane. Independent of shadow-map resolution and terrain tint.
const floor=new THREE.PlaneGeometry(2.25,2.25).rotateX(-Math.PI/2);
const inv=new THREE.Matrix4(),v=new THREE.Vector3(),toe=new THREE.Vector3();
export function contacts(){
  const mat=new THREE.ShaderMaterial({
    uniforms:{left:{value:new THREE.Vector4()},right:{value:new THREE.Vector4()},knee:{value:new THREE.Vector3()},kneeR:{value:new THREE.Vector3()},palmL:{value:new THREE.Vector3()},palmR:{value:new THREE.Vector3()},body:{value:1}},
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.45,polygonOffsetUnits:-2,
    vertexShader:`varying vec2 q;uniform float body;
      void main(){q=body<0.?uv:position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 q;
      uniform vec4 left,right;
      uniform vec3 knee,kneeR,palmL,palmR;
      float contact(vec3 c,float k){
        vec2 v=q-c.xy;
        return exp(-dot(v,v)*k)*c.z;
      }
      uniform float body;
      float foot(vec4 f){
        vec2 p=q-f.xy;
        vec2 z=vec2(sin(f.z),cos(f.z));
        vec2 st=vec2(dot(p,vec2(z.y,-z.x)),dot(p,z))*vec2(9.7,6.26);
        return exp(-dot(st,st))*f.w;
      }
      void main(){

        if(body<0.){gl_FragColor=vec4(.008,.008,.014,q.x*q.y*(.38+.62*q.y));return;}
        float a=.24*exp(-dot(q,q)*6.2)*body;
        a+=.74*(foot(left)+foot(right))+.66*(contact(knee,69.)+contact(kneeR,69.));
        if(body>1.01)a+=.71*(contact(palmL,111.)+contact(palmR,111.));
        gl_FragColor=vec4(.008,.008,.014,min(a,.85));
      }`
  });
  const mesh=new THREE.Mesh(floor,mat);
  mesh.position.y=.014;
  mesh.visible=false;
  mesh.renderOrder=2;
  return mesh;
}

function joint(bone,out,t,h,z){
  if(t<.001){out.z=0;return;}
  v.set(0,0,z).applyMatrix4(bone.matrixWorld).applyMatrix4(inv);
  out.set(v.x,v.z,t*Math.exp(-16*Math.max(0,v.y-h)));
}
function sole(bone,out){
  v.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv);
  toe.set(0,-.071,-.141).applyMatrix4(bone.matrixWorld).applyMatrix4(inv);
  const yaw=Math.atan2(v.x-toe.x,v.z-toe.z);
  const height=Math.max(0,Math.min(v.y-.085,toe.y-.019));
  out.set(.483*v.x+.517*toe.x,.483*v.z+.517*toe.z,yaw,Math.exp(-12*height));
}
export function footShade(o,vis,t){
  const m=o.contact;m.visible=vis;if(!vis)return;
  m.geometry=floor;
  const u=m.material.uniforms;
  inv.copy(o.root.matrixWorld).invert();
  sole(o.bones[16],u.left.value);sole(o.bones[19],u.right.value);
  joint(o.bones[15],u.knee.value,t,.119,0);joint(o.bones[18],u.kneeR.value,t,.119,0);
  if(t>.001){
    joint(o.bones[9],u.palmL.value,t,.059,-.068);
    joint(o.bones[13],u.palmR.value,t,.059,-.068);
  }
  u.body.value=1+.42*t;
}

// A single contact patch for each load-bearing joint, with a separate
// height at its rim. Cut the mesh at a ledge instead of shading empty air.
const pads=[[1,.417,.208],[2,.354,.22],[3,.433,.258],[5,.266,.201],
  [8,.167,.097],[12,.167,.097],[9,.14,.072],[13,.14,.072],
  [15,.207,.116],[18,.207,.116],[16,.212,.132],[19,.212,.132],[20,.19,.053]];
const ring=Array.from({length:9},(_,i)=>[Math.sin(i*Math.PI/4),Math.cos(i*Math.PI/4)]);
function sheet(){
  const g=new THREE.BufferGeometry(),tri=[];
  for(let j=0;j<pads.length;j++)for(let k=0;k<8;k++)tri.push(j*10,j*10+k+1,j*10+k+2);
  g.setIndex(tri);
  for(const [key,n] of [['position',3],['uv',2]]){
    g.setAttribute(key,new THREE.BufferAttribute(new Float32Array(pads.length*10*n),n).setUsage(THREE.DynamicDrawUsage));
  }
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),2.29);
  return g;
}
export function fallShade(o,support){
  const m=o.contact,p=o.root.position;
  m.geometry=m.pad??=sheet();m.visible=true;
  m.material.uniforms.body.value=-1;
  const {position,uv}=m.geometry.attributes;
  inv.copy(o.root.matrixWorld).invert();
  for(let i=0;i<pads.length;i++){
    const [j,r,h]=pads[i],a=o.bones[j].matrixWorld.elements;
    const x=a[12],z=a[14],y=support(x,z,p.y);
    const alpha=.812*Math.exp(-7.41*Math.max(0,a[13]-y-h));
    const start=i*10;
    for(let k=0;k<10;k++){
      const xx=k?x+ring[k-1][0]*r:x,zz=k?z+ring[k-1][1]*r:z;
      let fy=k&&alpha>.016?support(xx,zz,p.y):y;
      if(Math.abs(fy-y)>Math.min(.145,r*.507))fy=y;
      v.set(xx,fy,zz).applyMatrix4(inv);
      position.setXYZ(start+k,v.x,v.y,v.z);
      uv.setXY(start+k,alpha,k?0:1);
    }
  }
  position.needsUpdate=uv.needsUpdate=true;
}
