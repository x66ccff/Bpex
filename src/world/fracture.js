import {branches,place} from './branches.js';
import {locate} from './foliage.js';
import {breaches,building} from './breach.js';
import {panels} from './panels.js';
import {wrecks} from './wreck.js';
import * as THREE from 'three';
import {frames,patch} from './assemblies.js';
import {fragments} from './fragments.js';
import {ground,falling,trimCover,poseSheet} from './collision.js';
import {refresh,buildNav} from '../game/navigation.js';

// Integrity for direct hits, fraction of a close blast required, and surface.
const resistance={
  cache:[122,.292,'steel'],crate:[114,.218,'steel'],drum:[54,.169,'steel'],tank:[385,.414,'steel'],
  container:[361,.492,'steel'],pole:[127,.38,'steel'],pad:[234,.34,'steel'],
  wire:[54,.46,'steel'],beam:[227,.41,'steel'],billboard:[171,.361,'steel'],
  concrete:[188,.585,'cement'],column:[372,.534,'cement'],
  house:[1310,.59,'cement'],hangar:[886,.592,'steel'],dock:[522,.52,'cement'],
  tower:[893,.69,'steel'],relay:[1850,.787,'steel'],facility:[711,.54,'steel'],
  bridge:[769,.654,'steel'],awning:[291,.463,'steel'],
  tree:[95,.261,'wood'],rock:[445,.608,'stone']
};
const temp=new THREE.Matrix4(),axis=new THREE.Vector3();
function plant(t,m){
  locate(t,m);
  t.wood.pose.copy(m);poseSheet(t.wood);
  place(t.rest||t,m);
}
function timber(f,time){
  const tree=f.p.tree;
  const {dx,dz,h,floor}=f;
  const q=Math.min(1,time/.854),bounce=Math.max(0,time-.854);
  // The broken base stays on its stump as the leader falls with the slope.
  const rise=ground(tree.point.x+dx*h,tree.point.z+dz*h)-floor;
  const target=1.571-Math.atan2(rise-.085,h);
  const r=(q*q*(1.14-.14*q))*target-Math.sin(bounce*21)*.071;
  temp.makeRotationAxis(axis.set(dz,0,-dx),r);
  temp.multiply(tree.base);
  const step=.244*Math.sin(r);
  temp.setPosition(tree.point.x-dx*step,tree.point.y+.244*(1-Math.cos(r)),tree.point.z-dz*step);
  plant(tree,temp);
  if(!f.p.free)return;
  // The static collider is released with the roots. Use the same local
  // mesh in the list of moving surfaces until its logs hit the ground.
  if(time>=1)falling.delete(tree.wood);
  else falling.add(tree.wood);
}
export function breakables(G){
  const limbs=branches(G),dust=fragments(G),cases=panels(G,dust),debris=wrecks(G),falls=[],touched=new Set(),pos=new THREE.Vector3();
  const detached=[],scars=[],local=breaches(G,dust,dirty);
  let changed=false;
  for(const f of frames){
    const [hp,blast,mat]=resistance[f.kind];
    f.hp=hp;f.blast=blast;f.mat=mat;
    if(f.shell||building(f)||['bridge','tower','relay','facility','awning','dock','billboard','tank','column'].includes(f.kind))trimCover(f);
    if(f.kind==='rock'&&f.size){
      const span=f.size.length();
      f.hp=Math.round(Math.min(3320,35+69*span));
      f.blast=Math.min(3.49,.19+.076*span);
    }
  }
  function dirty(p){
    local.invalidate(p);
    cases.invalidate(p.center,p.size.x+p.size.z+3);
    const {min,max}=p.bounds;
    refresh(min.x,min.z,max.x,max.z);
    changed=true;
    // A change in ground topology invalidates the crossing segment. It
    // does not synchronise perception clocks or cancel a distant flank.
    for(const actor of G.units){
      const a=actor.ai;
      if(!a)continue;
      if(a.cover?.source?.broken){
        a.cover=null;a.coverUntil=0;a.route=null;
      }
      const v=a.route?.at(-1)||a.routeGoal;
      if(!v||!a.route)continue;
      if(Math.min(actor.x,v.x)>max.x+1.1||Math.max(actor.x,v.x)<min.x-1.1||
         Math.min(actor.z,v.z)>max.z+1.1||Math.max(actor.z,v.z)<min.z-1.1)continue;
      a.route=null;
    }
  }
  function release(p){
    if(p.free)return;
    p.free=true;G.cacheCheck=true;p.burst?.();
    for(const b of p.boxes){
      b.broken=true;
    }
    for(const {list,obj} of p.bits){
      const i=list.indexOf(obj);
      if(i>=0){list.splice(i,1);detached.push({list,obj,i})}
      if(obj.base)for(const u of G.units)if(u.ride?.l===obj){
        u.ride=null;u.ground=false;u.vy=0;
      }
    }
    for(const obj of p.objects)obj.visible=false;
    if(p.boxes.some(b=>!b.ghost))dirty(p);
  }
  function remove(p){
    release(p);
    if(p.tree)plant(p.tree,temp.makeTranslation(0,-900,0));
    for(const s of p.ranges)if(s.hull){falling.delete(s.hull);s.hull=null}
    patch(p,'remove');
    p.gone=true;
  }
  function fail(p,point,blast=false){
    if(!p||p.broken||!p.center)return;
    p.broken=true;touched.add(p);
    if(p.start||p.supports)debris.sever(p,dirty);
    if(p.kind==='sheet')p.shot=point.clone();
    const large=!p.start&&p.kind!=='sheet'&&(!!p.tree||p.size.y>3.59||p.size.x+p.size.z>12);
    const chips=p.kind==='wreck'&&local.breakWreck(p,point,blast);
    if(p.wall||p.drum||p.shell||p.cache||p.releaseCase){
      release(p);cases.burst(p,point);p.gone=true;
    }else if(large&&p.kind!=='wire'){
      let dx=p.center.x-point.x,dz=p.center.z-point.z;
      if(dx*dx+dz*dz<.011){dx=.89;dz=.45}
      const length=Math.max(.1,Math.hypot(dx,dz));
      if(p.slabs)debris.prime(p);
      falls.push({p,age:0,spot:point.clone(),dx:dx/length,dz:dz/length,floor:ground(p.center.x,p.center.z),h:p.size.y});
    }else{
      remove(p);
      if(p.kind==='rock'&&p.size.length()>4.51)debris.natural({p});
    }
    G.FX.shed(p);
    if(chips){
      dust.spray({...p,rubble:true},point,false);
      const at=p.center.clone();at.y=p.bounds.min.y+.263;
      G.FX.dust(at,3,[.61,.546,.477],.827);
      G.A?.breach(blast?p.center:point,!blast,!!p.start);
    }else if(p.kind==='sheet'||p.kind==='shard'||(p.kind==='rock'&&p.size.length()<1.73)){
      if(Math.hypot(p.center.x-G.player.x,p.center.z-G.player.z)<71)
        G.FX.dust(p.center,4,[.68,.475,.343],1.34);
    }else if(p.kind!=='wire'){
      dust.spray(p,point,large);
      if(p.drum||p.cache||p.shell||p.releaseCase)G.A?.plate(p.center,p.kind==='pod'?1.68:(p.drum||p.cache||p.releaseCase)?.63:p.kind==='container'?1.52:1,false,p.releaseCase&&p.pickup);
      else if(p.wall){if(p.push)G.A?.breach(p.center);else if(p.wall.bay===1)G.A?.collapse(p.center,'cement',false)}
      else G.A?.collapse(p.center,p.mat,large);
    }
    for(const q of p.rests){
      if(q.releaseCase)q.push=p.push;
      fail(q,point);
    }
  }
  function weaken(p,value,pt,blast=false){
    if(!p||p.broken)return;
    touched.add(p);p.lost+=value;
    if(p.lost>=p.hp-.001)fail(p,pt,blast);
    else if(p.lost-value<p.hp*.62&&p.lost>=p.hp*.62){
      G.FX.dust(pt,6,p.mat==='steel'?[.287,.313,.391]:[.58,.483,.372],2.03);
      G.A?.impact(pt,p.mat==='steel'?'metal':'concrete');
    }
  }
  function strike(b,pt,amount,dir,face){
    if(b?.slab)return local.hit(b.slab,amount,dir);
    const p=b?.frame;
    if(!p)return;
    if(p.tree&&!p.broken&&limbs.strike(p.tree,face,amount,dir))return;
    if(p.wall&&!p.broken){
      p.push=dir?.clone();cases.spider(p,pt,amount);
    }
    if(p.releaseCase&&!p.broken)p.push=dir?.clone();
    if(!p.broken)p.jolt?.(pt,dir);
    if(p.drum&&!p.broken)cases.dentDrum(p,pt,dir);
    if(!p.broken&&(p.shell||p.cache||b.hatch))cases.indent(p,pt,amount,b.hatch,b);
    if(!p.broken&&p.kind==='wreck'&&!p.start&&amount+p.lost<p.hp)local.shot(p,b,pt,amount);
    if(!p.broken&&building(p)&&amount<p.hp){
      if(b.broken)return;
      local.shot(p,b,pt,amount);
      amount*=.55;
    }
    weaken(p,amount,pt);
  }
  function blast(g){
    G.cacheCheck=true;
    const pt=pos.set(g.x,g.y,g.z);
    refresh(g.x-5,g.z-5,g.x+5,g.z+5);changed=true;
    dust.scatter(pt);cases.invalidate(pt,9);local.wake(pt);
    for(let i=frames.length-1;i>=0;i--){
      const p=frames[i];
      if(!p.center||p.broken||Math.abs(p.center.x-pt.x)>7.4+p.size.x*.5||
        Math.abs(p.center.z-pt.z)>7.4+p.size.z*.5||p.bounds.distanceToPoint(pt)>7.4)continue;
      let d=p.boxes.length?Infinity:p.bounds.distanceToPoint(pt);
      for(const b of p.boxes)if(!b.broken)d=Math.min(d,b.bb.distanceToPoint(pt));
      if(d>=7.4)continue;
      if(p.wall||p.releaseCase)p.push=null;
      let value=p.hp/p.blast*(1-d/7.4)**1.52;
      if(building(p)){
        value*=.205;
        if(p.lost+value<p.hp)local.blast(p,pt);
      }
      weaken(p,value,pt,true);
    }
  }
  function tick(dt){
    limbs.tick(dt);dust.tick(dt);debris.tick(dt,dirty,fail);cases.tick(dt);local.tick(dt);
    for(let i=falls.length-1;i>=0;i--){
      const a=falls[i],{p,h,floor}=a;
      a.age+=dt;
      const t=a.age/Math.min(1.837,.614+Math.sqrt(h)*.239);
      if(t>.219&&!p.free){
        release(p);debris.drop(p,a.spot);
      }
      if(p.tree){
        timber(a,t);
        // Break forks in sequence. The falling crown sheds its real
        // geometry, with the same colour, visibility and collision.
        const dir=axis.set(a.dx,0,a.dz);
        for(let k=0;k<5;k++)if(t>.663+.035*k)limbs.sever(p.tree,k,dir,true);
        if(t>.849&&!a.impact){
          a.impact=true;
          const at=pos.set(p.center.x+a.dx*h*.88,floor,p.center.z+a.dz*h*.88);
          at.y=ground(at.x,at.z);
          debris.natural(a);
          for(let j=0;j<53;j++){
            const t=2.399*j,r=Math.random()*3.31;
            G.FX.alpha.spawn(G.FX.P({x:at.x+Math.sin(t)*r,y:floor+1.54+Math.random()*1.23,z:at.z+Math.cos(t)*r,
              vx:r*Math.sin(t)+a.dx*1.351,vy:.38+Math.random()*2.23,vz:r*Math.cos(t)+a.dz*1.37,
              life:1.11+r*.381,delay:Math.random()*.317,drag:1.24,g:3.38,ricochet:true,
              s0:.068+Math.random()*.171,s1:.088,r:.178,gg:j%2?.172:.347,b:.051,a:.87,type:6,spin:12}));
          }
          G.FX.dust(at,6,[.418,.306,.173],1.31);G.A?.twig(at,true,true);
        }
        if(t>=1){remove(p);falls.splice(i,1)}
        continue;
      }
      if(t>.52&&!a.impact){
        a.impact=true;dust.cloud(p,27,.373);
        if(p.kind==='rock')debris.natural(a);
        if(p.kind==='house'||p.kind==='hangar'){debris.collapse(p);scars.push(p);dirty(p)}
      }
      if(t>=1){
        remove(p);falls.splice(i,1);dust.cloud(p,13,.2);continue;
      }
      if(building(p))local.fall(p,t);
      // Shots transfer to moving geometry on the first visible frame.
      // Release floors and pathfinding later, once support actually drops.
      patch(p,r=>fold(r,a,t));
      p.folding=true;
    }
  }
  function reset(){
    falling.clear();limbs.reset();
    for(const p of touched){
      if(p.broken){
        if(p.tree)plant(p.tree,p.tree.base);
        if(!p.shell&&!p.drum&&!p.wall)patch(p,'reset');
        for(const b of p.boxes)b.broken=false;
        for(const obj of p.objects)obj.visible=true;
      }
      if(p.wall){p.wall.lines.length=0;p.wall.resting=null;p.push=null}
      p.lost=0;p.broken=p.gone=p.free=p.folding=false;
    }
    for(const {list,obj,i} of detached.reverse())list.splice(i,0,obj);
    scars.length=detached.length=falls.length=0;
    dust.reset();cases.reset();debris.reset();local.reset();
    if(changed)buildNav();
    touched.clear();changed=false;
  }
  return {scars,strike,blast,tick,reset};
}
// Keep each authored member rigid as it breaks away. The blast-side
// columns go first, followed by the far wall and the delayed roof slab.
function fold(r,fall,t){
  const {a,base,from,cuts}=r,{p,floor,spot}=fall;
  if(!r.motion){
    const list=r.motion=[];
    let start=0,i=r.first;
    const hull=r.index&&(r.hull={attr:a,index:r.index,frame:p,motion:true,chunks:[],
      kind:p.mat==='stone'?'rock':p.mat==='steel'?'metal':'wall',contact:new THREE.Vector3(),bb:new THREE.Box3()});
    for(const cut of cuts){
      const stop=cut-from;
      let l=1e5,b=1e5,f=1e5,h=-1e5,w=-1e5,d=-1e5;
      for(let j=start;j<stop;j+=3){
        const x=base[j],y=base[j+1],z=base[j+2];
        l=Math.min(l,x);w=Math.max(w,x);
        b=Math.min(b,y);h=Math.max(h,y);f=Math.min(f,z);d=Math.max(d,z);
      }
      const x=(l+w)*.5,y=(b+h)*.5,z=(f+d)*.5;
      const dx=x-spot.x,dz=z-spot.z,dist=Math.hypot(dx,dz);
      const side=Math.abs(dx)>Math.abs(dz);
      const mass=Math.max(h-b,w-l,d-f);
      const force=Math.max(.117,1-dist/10);
      const roof=mass>4&&(h-b)<1;
      const dir=dist<1?.64:Math.atan2(dx,dz);
      const kick=mass>5?.741:.84+Math.random()*.96;
      const delay=Math.min(.445,.07*Math.random()+.16*Math.min(dist/12,1)+
        Math.min(.14,(y-floor)*.021)+(roof?.09:0));
      const axis=roof?dir+.353:dir+(Math.random()-.5)*1.46;
      let bb;
      if(hull){
        const begin=i;
        while(i<r.after&&r.index[i]<cut/3)i+=3;
        if(i>begin&&mass>.31){
          bb=new THREE.Box3(new THREE.Vector3(l,b,f),new THREE.Vector3(w,h,d));
          hull.chunks.push({bb,begin,end:i});
        }
      }
      list.push({start,stop,x,y,z,delay,bb,
        nx:Math.sin(axis),nz:Math.cos(axis),
        a:(roof?.481:(.934+Math.random()*.984))*(Math.random()<.31?1:-1),
        throw:kick*(.54+force*1.13),drop:Math.max(.15,y-floor)+mass*.492+.45});
      start=stop;
    }
  }
  const out=a.array;
  for(const m of r.motion){
    if(t<m.delay)continue;
    const u=(t-m.delay)/(1-m.delay),v=u*u;
    const {x,y,z,nx,nz}=m;
    const sn=Math.sin(m.a*v),cs=Math.cos(m.a*v)-1;
    const k=m.throw*u*(1.1-.17*u);
    const fallY=Math.sin(u*3.142)*m.throw*.156-m.drop*v;
    m.bb?.makeEmpty();
    for(let j=m.start;j<m.stop;j+=3){
      const along=(base[j]-x)*nx+(base[j+2]-z)*nz;
      const dy=base[j+1]-y;
      const shift=along*cs+dy*sn+k;
      const xx=base[j]+nx*shift,yy=base[j+1]+fallY+dy*cs-along*sn,zz=base[j+2]+nz*shift;
      out[from+j]=xx;out[from+j+1]=yy;out[from+j+2]=zz;
      if(m.bb)m.bb.expandByPoint(axis.set(xx,yy,zz));
    }
  }
  if(r.hull){
    r.hull.bb.makeEmpty();
    for(const c of r.hull.chunks)r.hull.bb.union(c.bb);
    if(r.hull.chunks.length)falling.add(r.hull);
  }
}
