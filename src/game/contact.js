import * as THREE from 'three';

// An extra soft occlusion lobe beneath each sole, evaluated in the actor's
// local ground plane. Independent of shadow-map resolution and terrain tint.
const floor=new THREE.PlaneGeometry(2.25,2.25).rotateX(-Math.PI/2);
const inv=new THREE.Matrix4(),v=new THREE.Vector3(),toe=new THREE.Vector3();
export function contacts(){
  const mat=new THREE.ShaderMaterial({
    uniforms:{left:{value:new THREE.Vector4()},right:{value:new THREE.Vector4()},knee:{value:new THREE.Vector3()},kneeR:{value:new THREE.Vector3()},palmL:{value:new THREE.Vector3()},palmR:{value:new THREE.Vector3()},body:{value:1}},
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.45,polygonOffsetUnits:-2,
    vertexShader:`varying vec2 q;
      void main(){q=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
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
