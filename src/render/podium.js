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
  const orbit=smooth(t,2.05,3.78)-smooth(t,3.82,6.72);
  const angle=-.57*(1-group)+.101*Math.sin(1.8*drift)*(1-group)+.083*orbit;
  cam.position.set(Math.sin(angle)*radius,1.347-.642*group+.221*finish,Math.cos(angle)*radius);
  cam.fov=24+10.3*group+3.31*narrow;
  cam.lookAt(.03*(1-group),1.544-.291*group+.077*finish,0);
  cam.rotateZ(.058*(1-group)-.012*orbit);
  cam.updateProjectionMatrix();
  for(let i=0;i<3;i++){
    const unit=who[i];
    if(!unit)continue;
    const x=i===1?-1:i===2?1:0, a=actors[unit.legend],root=a.root;
    const step=smooth(t,.78+i*.254,1.94+i*.251);
    const idle=Math.sin(t*2.17+i*1.636);
    // Turn into the squad in sequence. Each teammate answers the lead's gesture.
    const ack=smooth(t,2.29+.45*i,2.69+.45*i)*(1-smooth(t,3.24+.51*i,3.79+.51*i));
    const nod=Math.sin(Math.PI*smooth(t,2.49+.522*i,3.09+.541*i));
    const exchange=smooth(t,3.64,4.21)-smooth(t,4.81,5.53);
    const hero=unit.legend;
    const lift=smooth(t,.944,1.491)*(1-smooth(t,1.982,2.506));
    const pledge=smooth(t,2.397,2.796)*(1-smooth(t,3.39,3.879));
    const carry=i===2?.725*smooth(t,2.4,3.37)-.654*smooth(t,3.73,4.86):
      i===1?.294*ack+.19*exchange:.251*lift+.452*pledge;
    a.setVisible(true);
    const depth=i?-.278:0;
    root.position.set(x*(Math.min(1.142,.645*pad)+.162*(1-step)+1.064*(1-smooth(t,1.815,2.893))),
      -.025*open+.006*idle,depth-(1-step)*(i?.297:.139));
    root.rotation.set(0,Math.PI+.062-x*(.265+.122*ack)+(1-step)*.208+.033*idle+
      (i?-.055*x*exchange:-.113*ack+.081*exchange),.014*idle-.031*x*ack,'YXZ');
    a.update(dt,{
      portrait:true,lod:0,entry:0,carry,lookX:.24*idle+(i?-x*(.692+1.43*ack):1.39*exchange-.554*ack-.81*open),
      aimPitch:-.125+.022*idle-.157*nod+.07*ack+.04*lift,ground:true,
      reloading:i===2&&t>.724&&t<2.343,
    });
    const hand=(left,X,Y,Z,k,roll,open,hi)=>{
      wrist.set(X,Y,Z).applyMatrix4(root.matrixWorld);
      a.reach(left,wrist,k,roll,open,hi);
    };
    const squeeze=i?ack>.29:(hero!==0&&lift>.32)||(hero!==2&&pledge>.27);
    a.gear.clench(squeeze?3:0);
    if(!i){
      // Raise an open hand to the visor, sweep it away and bring a fist to the heart.
      const sweep=Math.sin(lift*Math.PI);
      if(hero===2){
        // Check in over the headset, then offer an open palm to the squad.
        visor.set(-.143-.142*sweep,.084+.037*sweep,.008-.14*sweep).applyMatrix4(a.bones[5].matrixWorld);
        a.reach(true,visor,lift,1.15,false,.17);
        hand(true,-.526-.052*Math.sin(t*15),1.552,-.274,pledge,1.506,true,.293);
      }else if(hero===1){
        hand(true,-.441-.086*sweep,1.856,-.189-.115*sweep,lift,1.799,false,.342);
        hand(true,-.055,1.412,-.257,pledge,1.209,false,.139);
      }else{
        visor.set(-.203-.13*sweep,.143+.05*sweep,-.114-.158*sweep).applyMatrix4(a.bones[5].matrixWorld);
        a.reach(true,visor,lift,0,true,.49,true);
        hand(true,.026,1.394,-.248,pledge,1.05,false,.127);
      }
    }else if(i===1){
      hand(true,-.055,1.446,-.269,ack,1.225,false,.163);
    }else{
      hand(true,-.346,1.732,-.295,ack,1.65,false,.354);
    }
  }
}
