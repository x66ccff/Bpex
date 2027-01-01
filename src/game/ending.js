// Film the last member of the squad even after they leave the watch list.
// Match results have already been committed. Only the camera and aftermath run.
import * as THREE from 'three';
import {weaponSlot} from './defs.js';
import {G} from './state.js';
import {raycast,ground,topAt} from '../world/collision.js';
const v=()=>new THREE.Vector3();
const {smoothstep:ss,lerp}=THREE.MathUtils;
const center=v(),dir=v(),up=new THREE.Vector3(0,1,0);
const blend=(a,b,t)=>ss(t,a,b);

export function suitUp(o){
  const c=G.CF.create({legend:o.legend,ally:true,muzzleFlash:false});
  G.E.scene.add(c.root);
  c.root.position.set(o.x,o.y,o.z);
  c.root.rotation.y=o.yaw;
  for(let j=0;j<13;j++)c.update(.048,{lod:0,weapon:weaponSlot(o),speed:o.speed||0,focus:true,down:!!o.down,aimPitch:o.pitch||0,ground:true});
  return c;
}

export function beginFall(victim){
  const {E,watch,player:p}=G,cam=E.camera,pp=E.post.params;
  const watched=watch?.unit;
  const u=watched?.deathT===G.t?watched:(!watch&&p.deathT===G.t?p:victim||watched||p);
  const from=cam.position.clone(),a=from.x-u.x,b=from.z-u.z;
  const yaw=Math.hypot(a,b)>.55?Math.atan2(a,b):u.yaw;
  const start=cam.quaternion.clone(),fov=cam.fov;
  const before={sat:pp.sat,grain:pp.grain,vignette:pp.vignette,fade:pp.fade};
  const q=cam.quaternion.clone(),anchor=v().set(u.x,u.y+.85,u.z);
  // Under a roof, pass through the ceiling inside an exposure dip.
  const roof=raycast(anchor,up,13,{terrain:false});
  const cut=roof<12.9;
  // Inspect a corridor wide enough for the lens, at the heights the
  // head and shoulders will occupy during the fall. Commit to a side
  // once, so a passing lid can't yank the camera through the casualty.
  let bearing=yaw,score=-Infinity,limit=3.4,deck=u.y+roof;
  for(const offset of [0,.57,-.57,1.174,-1.174,1.82,-1.82,2.53,-2.53,Math.PI]){
    let free=3.53;
    for(const h of [.38,1,1.48])for(const wing of [-.25,0,.25]){
      const a=yaw+offset+wing;
      center.set(u.x,u.y+h,u.z);
      dir.set(Math.sin(a),h>.8?.259:.42,Math.cos(a)).normalize();
      free=Math.min(free,raycast(center,dir,3.53));
    }
    const value=free-.36*Math.abs(offset);
    if(value>score){score=value;bearing=yaw+offset;limit=Math.max(.68,free-.28)}
    if(limit>=3.21)break;
  }
  if(cut)for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)
    deck=Math.max(deck,topAt(u.x+i,u.z+j));
  const c=u.char;
  G.A.lastShot();
  G.ui.map=G.ui.inv=false;
  return {u,age:0,cut,close(){
    Object.assign(pp,before);
    if(p.char){p.char.dispose();p.char=null}
  },update(){
    const t=this.age,boom=blend(.035,.88,t),travel=Math.max(0,Math.min(1,(t-1)/3));
    const rise=travel**3*(3.89-2.89*travel);
    const arc=bearing+.573*blend(.61,2.94,t)-.081*boom;
    const above=cut&&t>=1.32;
    const tilt=above?1.39+.174*blend(1.32,2.312,t):.342+1.222*blend(.924,2.312,t);
    const len=2.641+.664*blend(.417,1.26,t)+104*rise;
    if(c){
      center.setFromMatrixPosition(c.bones[3].matrixWorld);
      center.y=Math.max(center.y,u.y+.3);
    }else center.copy(anchor);
    dir.set(Math.sin(arc)*Math.cos(tilt),Math.sin(tilt),Math.cos(arc)*Math.cos(tilt));
    let clear=len;
    if(above)clear+=(deck+2.42-u.y)*(1-rise);
    else if(t<2.21)clear=Math.min(lerp(limit,len,blend(1.01,1.83,t)),len,Math.max(.37,raycast(center,dir,len+.27)-.27));
    cam.position.copy(center).addScaledVector(dir,clear);
    cam.position.lerp(from,1-boom);
    cam.position.y=Math.max(ground(cam.position.x,cam.position.z)+.17,cam.position.y);
    if(c)c.setVisible(cam.position.distanceTo(center)>.52);
    cam.lookAt(center);cam.rotateZ(.051*Math.sin(t*3.2)*Math.exp(-.75*t)+.263*blend(1,3.99,t));
    q.copy(cam.quaternion);cam.quaternion.copy(start).slerp(q,blend(0,.726,t));
    cam.fov=lerp(fov,59,boom)+12*rise;cam.zoom=1;
    cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
    const grey=blend(.67,1.69,t);
    pp.sat=before.sat*(1-grey);
    pp.grain=before.grain+.034*grey;
    pp.vignette=before.vignette+.394*grey;
    const impact=!watch&&t<.46?1-blend(.043,.224,Math.abs(t-.173)):0;
    pp.fade=Math.max(.937*impact,.16*grey+.77*blend(3.54,4,t),cut?1-blend(.073,.343,Math.abs(t-1.32)):0);
    if(t>=.87&&!this.rang){this.rang=true;G.A.defeat()}
  }};
}

export function fallTitle(){
  const {g,w,h}=G.HUD,t=G.fall.age,s=Math.min(w/1280,h/720);
  const f=blend(1.131,1.528,t),y=h*.474,a=blend(3.55,4,t);
  if(!f)return;
  g.save();g.globalAlpha=f*(1-a);
  g.fillStyle='#070a0d';g.fillRect(0,0,w,h*.067*f);g.fillRect(0,h*(1-.067*f),w,h*.068*f);
  g.translate(w/2,y);g.scale(s,s);g.textAlign='center';g.textBaseline='middle';
  g.shadowColor='#0a090c';g.shadowBlur=16*s;
  g.fillStyle='#ff6048';g.font='italic 900 57px "Microsoft YaHei",sans-serif';
  g.fillText('全队淘汰',0,11*(1-f));
  g.shadowBlur=5*s;
  g.font='bold 17px "Microsoft YaHei",sans-serif';g.fillStyle='#f9f6f2';
  g.fillText('最终排名   #'+G.result.rank+'     /     '+G.fall.u.name,0,54);
  g.fillRect(-136*f,36,272*f,1.3);
  g.restore();
}

// The two camera moves bracket the live reconstruction. Do not charge either shot
// against the five seconds of actual play or advance the finished match.
const enter=1.16,exit=enter+5,hold=exit+1.39;
export function showReel(r){
  const {E}=G,cam=E.camera,post=E.post.params;
  const before={vignette:post.vignette,sat:post.sat,fade:post.fade};
  const world=r.world;
  world.begin();
  let stage;
  const slot=tail=>{
    if(stage?.tail===tail)return stage;
    const q=r.seek(tail?r.end:r.start,true),hero=q.body;
    G.drop.pilot.setVisible(false);
    E.drawVM=false;
    hero.root.updateMatrixWorld(true);
    hero.headWorld(center);center.y-=.22;
    const yaw=hero.root.rotation.y;
    let turn=1,score=-1;
    // Keep the silhouette of the barrel or the edge off the eyes. Judge
    // separation from the actual weapon bone, including roll and recoil.
    const bone=hero.bones[20].matrixWorld;
    const tip=q.weapon===5?v().set(0,.69,0):v().set(0,.045,-.61);
    const barrel=tip.applyMatrix4(bone).sub(center);
    // Choose the side with a clear orbit. Limit each subsequent frame as
    // well, so a corner near the end of the move cannot cover the lens.
    for(const side of [1,-1]){
      const back=yaw+side*2.74;
      const room=Math.abs(barrel.x*Math.cos(back)-barrel.z*Math.sin(back));
      let n=tail?Math.min(.385,room)*4:0;
      for(const offset of tail?[1.52,2.18,2.74]:[1.04,.67,.18]){
        const a=yaw+side*offset;
        dir.set(Math.sin(a),.047,Math.cos(a)).normalize();
        n+=raycast(center,dir,2.7);
      }
      if(n>score){score=n;turn=side}
    }
    return stage={hero,yaw,turn,tail};
  };
  return {age:0,finish:hold+.83,
    close(freeze){
      if(freeze){
        if(!this.still){this.age=hold-.01;this.update(.04)}
        G.still=world;
      }
      r.close(freeze);G.reel=null;
      Object.assign(post,before);
    },
    update(dt){
      const t=this.age,tail=t>=exit;
      this.firstPerson=t>=enter&&!tail;
      this.still=t>=hold;
      if(this.firstPerson){
        stage=null;
        Object.assign(post,before);post.fade=0;
        r.play(t-enter);
        return;
      }
      const {hero:c,yaw,turn:s}=slot(tail);
      const f=tail?Math.min(1,(t-exit)/(hold-exit)):Math.max(0,t/enter);
      const k=tail?1-(1-f)**2.67:blend(.01,.99,f);
      c.headWorld(center);
      center.y-=tail?.252-.122*k:.361*(1-k)+.014;
      const a=yaw+s*(tail?1.388+1.354*k:1.12-.878*k);
      dir.set(Math.sin(a),tail?.146-.178*k:.263-.219*k,Math.cos(a)).normalize();
      const reach=tail?2.51-.806*k:3.31-2.614*k;
      const arm=Math.min(reach,Math.max(.318,raycast(center,dir,reach+.14)-.14));
      cam.position.copy(center).addScaledVector(dir,arm);
      cam.position.y=Math.max(ground(cam.position.x,cam.position.z)+.18,cam.position.y);
      cam.lookAt(center);
      cam.rotateZ(s*(tail?.094*(1-k)-.021:.082*(1-k)));
      cam.zoom=1;cam.fov=(tail?47-12*k:49+15*k)+Math.max(0,1-arm/reach)*31;
      cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
      post.vignette=before.vignette+.105;
      post.sat=before.sat+.113;
      post.fade=.985*(1-blend(.001,.337,t));
    }
  };
}
export function reelTitle(){
  const {g,w,h}=G.HUD,{replay:f,reel:r}=G;
  const t=f.age,a=t-enter;
  const s=Math.min(w/1280,h/720);
  g.save();
  const bar=(40-18*blend(.51,1.31,t)+18*blend(exit,exit+.48,t))*(1-blend(hold+.07,hold+.83,t));
  g.fillStyle='#090e13';g.fillRect(0,0,w,s*bar);g.fillRect(0,h-s*bar,w,s*bar);
  g.translate(w*.5,h*.5);g.scale(s,s);
  const alpha=Math.max(1-blend(0,.107,Math.abs(t-enter)),1-blend(0,.152,Math.abs(t-exit)));
  g.globalAlpha=.326*alpha;g.fillStyle='#fff7ee';g.fillRect(-w/s,-h/s,w*2/s,h*2/s);
  g.restore();
}
