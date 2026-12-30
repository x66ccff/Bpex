// Victory portrait. Reuse the lobby's lit character rigs and camera.
// A single continuous camera path opens into the final three-person tableau.
import * as THREE from 'three';

const smooth=THREE.MathUtils.smoothstep;
const wrist=new THREE.Vector3(),visor=new THREE.Vector3();
export function podium(stage,result,t,dt){
  const actors=stage.actors,cam=stage.camera;
  const drift=Math.min(7.12,t);
  const group=smooth(drift,.66,3.84);
  const finish=smooth(drift,3.95,6.36);
  const open=1-smooth(t,.36,1.38);
  const who=result.squad;
  stage.u.ratio.value=cam.aspect;
  stage.u.win.value=1;
  stage.u.ink.value.setHex(0xb75416);
  stage.u.t.value=t;
  stage.rim.color.setHex(0xffad4e);
  stage.rim.intensity=10.2+6.1*open+3.15*Math.sin(Math.PI*finish);
  const narrow=Math.max(0,1.58-cam.aspect);
  const pad=Math.max(1.32,cam.aspect);
  const radius=1.836+1.57*group-.193*finish+narrow*1.68;
  const angle=-.43*(1-group)+.057*Math.sin(1.66*drift)*(1-finish);
  cam.position.set(Math.sin(angle)*radius,1.363-.62*group+.16*finish,Math.cos(angle)*radius);
  cam.fov=24+10.3*group+3.31*narrow;
  cam.lookAt(.03*(1-group),1.544-.291*group+.077*finish,0);
  cam.rotateZ(.044*(1-group));
  cam.updateProjectionMatrix();
  for(let i=0;i<3;i++){
    const unit=who[i];
    if(!unit)continue;
    const x=i===1?-1:i===2?1:0, a=actors[unit.legend],root=a.root;
    const step=smooth(t,.78+i*.254,1.94+i*.251);
    const idle=Math.sin(t*2.17+i*1.636);
    const ack=smooth(t,2.27+i*.29,2.77+i*.29)*(1-smooth(t,3+i*.29,3.59+i*.29));
    const lift=smooth(t,.944,1.491)*(1-smooth(t,1.982,2.506));
    const pledge=smooth(t,2.397,2.796)*(1-smooth(t,3.39,3.879));
    const carry=i===2?smooth(t,2.417,3.368)-.261*smooth(t,3.38,4.26):i===1?.236*ack:.335*(lift+pledge);
    a.setVisible(true);
    const depth=i?-.278:0;
    root.position.set(x*(Math.min(1.142,.645*pad)+.162*(1-step)+1.064*(1-smooth(t,1.815,2.893))),
      -.025*open+.006*idle,depth-(1-step)*(i?.297:.139));
    root.rotation.set(0,Math.PI-.086+x*.249+(1-step)*.312+.041*idle-.188*ack,.023*idle+.044*ack,'YXZ');
    a.update(dt,{
      portrait:true,lod:0,entry:0,carry,lookX:.23*idle-.56*x*(1-ack),
      aimPitch:-.123+.027*idle+.036*ack,ground:true,
      reloading:i===2&&t>.724&&t<2.51,
    });
    const hand=(left,X,Y,Z,k,roll,open,hi)=>{
      wrist.set(X,Y,Z).applyMatrix4(root.matrixWorld);
      a.reach(left,wrist,k,roll,open,hi);
    };
    if(!i){
      // Raise an open hand to the visor, sweep it away and bring a fist to the heart.
      const sweep=Math.sin(lift*Math.PI);
      visor.set(-.244-.119*sweep,.167+.044*sweep,-.127-.127*sweep).applyMatrix4(a.bones[5].matrixWorld);
      a.reach(true,visor,lift,0,true,.497,true);
      hand(true,.044,1.357,-.24,pledge,.428,false,.129);
    }else if(i===1){
      const glance=smooth(t,1.41,1.885)*(1-smooth(t,2.544,3.16));
      hand(true,-.203,1.505,-.192,glance,.241,true,.173);
    }
  }
}
