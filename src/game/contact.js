import * as THREE from 'three';

// An extra soft occlusion lobe beneath each sole, evaluated in the actor's
// local ground plane. Independent of shadow-map resolution and terrain tint.
const floor=new THREE.PlaneGeometry(2.25,2.25).rotateX(-Math.PI/2);
const inv=new THREE.Matrix4(),v=new THREE.Vector3(),toe=new THREE.Vector3();
export function contacts(){
  const mat=new THREE.ShaderMaterial({
    uniforms:{left:{value:new THREE.Vector4()},right:{value:new THREE.Vector4()},knee:{value:new THREE.Vector3()},body:{value:1}},
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.45,polygonOffsetUnits:-2,
    vertexShader:`varying vec2 q;
      void main(){q=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 q;
      uniform vec4 left,right;
      uniform vec3 knee;
      uniform float body;
      float foot(vec4 f){
        vec2 p=q-f.xy;
        vec2 z=vec2(sin(f.z),cos(f.z));
        vec2 st=vec2(dot(p,vec2(z.y,-z.x)),dot(p,z))*vec2(9.7,6.26);
        return exp(-dot(st,st))*f.w;
      }
      void main(){
        vec2 k=q-knee.xy;
        float a=.24*exp(-dot(q,q)*6.2)*body;
        a+=.74*(foot(left)+foot(right))+.65*exp(-dot(k,k)*64.)*knee.z;
        gl_FragColor=vec4(.008,.008,.014,min(a,.85));
      }`
  });
  const mesh=new THREE.Mesh(floor,mat);
  mesh.position.y=.014;
  mesh.visible=false;
  mesh.renderOrder=2;
  return mesh;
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
  const u=m.material.uniforms;
  inv.copy(o.root.matrixWorld).invert();
  sole(o.bones[16],u.left.value);sole(o.bones[19],u.right.value);
  v.setFromMatrixPosition(o.bones[15].matrixWorld).applyMatrix4(inv);
  u.knee.value.set(v.x,v.z,t*Math.exp(-14*Math.max(0,v.y-.123)));
  u.body.value=1+.42*t;
}
