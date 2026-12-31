import {boulderGeometry} from './nature.js';
import * as THREE from 'three';
import {GeoBuilder} from './geo.js';
import {frames,assemble,patch} from './assemblies.js';
import {ground,addBox,removeBox,traceSurface} from './collision.js';
const profiles=[
  [[0,0],[1,0],[1,.19],[.87,.24],[.91,.36],[.78,.385],[.73,.566],[.68,.52],[.59,.56],[.49,.86],[.41,.84],[.34,.966],[.13,.902],[0,1]],
  [[0,0],[1,0],[1,.32],[.87,.26],[.81,.38],[.67,.377],[.58,.31],[.55,.49],[.47,.48],[.5,.72],[.36,.665],[.26,.894],[.116,.828],[0,1]]
];
const v=(x,y,z)=>new THREE.Vector3(x,y,z);
export function wrecks(G){
  const sites=[],keep=frames.length;
  const iron=0x454043,wall=0x958776,beam=0x534f50;
  const motion=[],chips=[3,5,8].map(n=>boulderGeometry(1,n,1));
  function tune(r){
    r.center=r.bounds.getCenter(v(0,0,0));r.size=r.bounds.getSize(v(0,0,0));
    r.hp=152;r.mat='cement';r.blast=.31;
  }
  const roofs=[];
  function drop(building,spot){
    const corners=building.slabs||[];
    for(const c of corners)c.d=Math.hypot(c[0].start.x-c[0].offset-spot.x,c[0].start.z-spot.z);
    const first=Math.min(...corners.map(c=>c.d));
    for(const c of corners){
      const hit=c.d<first+.73;
      const {i,j}=c[0],rnd=Math.random;
      const split=hit||rnd()<.314;
      const slope=(rnd()<.22?-i:i)*(.297+rnd()*.238),phase=rnd()*.083+c.d*.009;
      const dx=i*(.061+rnd()*.52),dz=j*(.155+rnd()*.57);
      for(const p of c){
        p.lost=0;p.free=p.gone=p.broken=false;p.bounds.makeEmpty();p.boxes.length=0;
        const {start,l,b}=p;
        const tilt=split?(rnd()-.54)*(hit?.764:1.12):slope;
        const off=split?0:p.offset,hinge=start.x-off;
        const sx=split?dx+p.offset*rnd()*.803:dx,sz=split?dz+j*(.2+rnd()*1.523):dz;
        const x=hinge+sx+off*Math.cos(tilt),z=start.z+sz;
        const pivot=ground(hinge+sx,z)+.131+Math.abs(Math.sin(tilt)*l*(split?.46:.963));
        const mid=pivot+off*Math.sin(tilt);
        const span=.5*l*Math.cos(tilt),half=b*.494;
        const time=-phase-(split?rnd()*.156:0),travel=Math.sqrt(Math.max(1,start.y-pivot)*.101);
        roofs.push(p);
        motion.push({p,x,z,sx,sz,tilt,mid,time,travel,span,half,hinge,pivot,split});
      }
    }
  }
  function tick(dt,dirty){
    for(let i=motion.length-1;i>=0;i--){
      const m=motion[i],{p,x,z,sx,sz,tilt,mid,travel,span,half}=m;
      if(p.broken){motion.splice(i,1);continue}
      m.time+=dt;
      if(m.time<0)continue;
      const q=Math.min(1,m.time/travel),land=Math.min(.54,Math.max(0,m.time-travel));
      const bounce=Math.abs(Math.sin(land*14))*Math.max(0,1-land/.54)**1.72;
      const start=p.start;
      const slide=q*.7+.3*(1-(1-land/.54)**3);
      const a=tilt*(q*1.16-q*q*.16-.639*bounce)+(m.split?p.i*.369*Math.sin(q*3.14159):0);
      const s=Math.sin(a),c=Math.cos(a)-1;
      const Y=(m.pivot-start.y)*q*q+.486*bounce;
      patch(p,r=>{
        const {a,from,end,base,normal}=r;
        const n=r.normals??=normal.array.slice(from,end);
        for(let j=0;j<base.length;j+=3){
          const dx=base[j]-m.hinge,dy=base[j+1]-start.y,k=j+from;
          a.array[k]=base[j]+dx*c-dy*s+sx*slide;
          a.array[k+1]=base[j+1]+dx*s+dy*c+Y;
          a.array[k+2]=base[j+2]+sz*slide;
          normal.array[k]=n[j]*(c+1)-s*n[j+1];
          normal.array[k+1]=s*n[j]+n[j+1]*(c+1);
        }
        normal.addUpdateRange(from,end-from);normal.needsUpdate=true;
      });
      if(q===1&&!m.hit){
        m.hit=true;
        G.FX.dust(v(x,mid,z),11,[.491,.464,.39],2.04);
        if(m.split||p.offset<0)G.A?.slab(v(x,mid,z));
        const inside=(u,r)=>Math.abs(u.x-x)<span+r&&Math.abs(u.z-z)<half+r;
        if(G.units.some(u=>u.alive&&!u.air&&inside(u,.52))||G.lootBins.some(b=>inside(b,.466)&&!b.destroyed)){
          patch(p,'remove');motion.splice(i,1);continue;
        }
        assemble(p,()=>{
          const plane=new THREE.BoxGeometry(p.l,.416,p.b).rotateZ(tilt).translate(x,mid+.023,z);
          traceSurface(plane,'barrier');
          for(let k=-2;k<=2;k++){
            const a=x+span*k*.4;
            addBox(a-span*.2,z-half,a+span*.2,z+half,ground(a,z)-.207,
              mid+Math.sin(tilt)*p.l*k*.2+.212,{kind:'barrier',noShot:true});
          }
        });
        tune(p);frames.push(p);dirty(p);
      }
      if(land>=.54)motion.splice(i,1);
    }
  }
  // Remnants belong to the same batch per site. Low stumps and shards
  // have precise ballistic contact but stay below the gait step height.
  function natural(f){
    const {p,h,dx,dz}=f,wood=!!p.tree;
    const rnd=Math.random,B=new GeoBuilder(G.E.M),x=p.center.x,z=p.center.z;
    const surface=g=>traceSurface(g,wood?'trunk':'rock');
    const part=fn=>{
      assemble('shard',fn);
      const q=frames.at(-1);tune(q);
      q.mat=wood?'wood':'stone';q.hp=wood?47:88;q.blast=.224;
    };
    if(wood){
      const r=p.size.x*.48,y=ground(x,z);
      part(()=>{
        surface(B.cyl(r*.81,r,.51,x,y+.112,z,0x49311e,'paint',{seg:9}));
        B.cyl(.78*r,.76*r,.032,x,y+.367,z,0xe1a268,'paint',{seg:8});
        for(let j=0;j<11;j++){
          const a=j*2.4;
          B.cyl(.004,.156*r,.19+rnd()*.244,x+r*Math.sin(a)*.78,y+.332,z+r*Math.cos(a)*.78,j%3?0x7c4b2c:0xeba65c,'paint',{seg:4,rx:.34});
        }
      });
      for(let k=0;k<3;k++)part(()=>{
        const away=.47+k*h*.269,reach=away+.254*h;
        const xx=x+dx*away,zz=z+dz*away,X=x+dx*reach+rnd()*.219,Z=z+dz*reach+rnd()*.213;
        const a=v(xx,ground(xx,zz)+.096,zz),b=v(X,ground(X,Z)+.094,Z);
        const g=a.clone().lerp(b,.7);
        surface(B.rod(a,b,r*(.72-.116*k),0x573e29,'paint',7));
        B.rod(b,b.clone().lerp(a,.036),r*(.66-.12*k),0xc88752,'paint',7);
        B.rod(g,v(X+dz*.58,g.y+.21,Z-dx*.58),.052,0x5c3c25,'paint',6);
      });
    }else{
      const radius=Math.min(5,p.size.x*.36);
      for(let i=0;i<14;i++)part(()=>{
        const a=2.399*i,w=.245+rnd()*.751,dist=radius*(.36+rnd());
        const px=x+Math.sin(a)*dist,pz=z+Math.cos(a)*dist;
        surface(B.geo(chips[i%3],px,ground(px,pz)+.016,pz,0xe8c29f,'rock',
          {keepColor:true,sx:w*1.48,sy:.25+w*.321,sz:w*1.173,ry:a}));
      });
    }
    const mesh=B.build({name:'remains'});sites.push(mesh);G.E.scene.add(mesh);
  }
  function collapse(p){
    const site=new GeoBuilder(G.E.M),a=p.boxes.find(b=>b.kind==='floor')||p.bounds;
    const w=Math.min(10,(a===p.bounds?p.size.x:a.maxX-a.minX)*.5-.582);
    const d=Math.min(10,(a===p.bounds?p.size.z:a.maxZ-a.minZ)*.5-.582);
    const cx=a===p.bounds?p.center.x:(a.maxX+a.minX)*.5;
    const cz=a===p.bounds?p.center.z:(a.maxZ+a.minZ)*.5;
    const rand=Math.random;
    const section=(x,z,ax,az,len,h,idx)=>{
      const y=ground(x,z)-.261;
      const tx=x+ax*len,tz=z+az*len;
      const x0=Math.min(x,tx)-.169,x1=Math.max(x,tx)+.169,z0=Math.min(z,tz)-.169,z1=Math.max(z,tz)+.169;
      if(G.units.some(u=>u.alive&&!u.air&&u.x>x0-.53&&u.x<x1+.53&&u.z>z0-.53&&u.z<z1+.53))return;
      if(G.lootBins.some(c=>c.x>x0-.79&&c.x<x1+.79&&c.z>z0-.79&&c.z<z1+.79))return;
      assemble('wreck',()=>{
        const B=site;
        B.push(x,y,z,Math.atan2(-az,ax));
        const prof=profiles[idx%2];
        B.extrude(prof,.326,0,0,0,wall,'concrete',{sx:len,sy:h,bevel:0,grad:.51});
        // Exposed aggregate, snapped cage and peeled enamel outside the fracture.
        for(const side of [-1,1]){
          const color=p.accent||0x85512f;
          B.extrude(profiles[(idx+1)%2],.031,.036,.054,.164*side,idx%3?0xb2aa9b:color,'paint',{sx:len*.81,sy:h*.78,bevel:0,grad:.66});
          B.box(.137,.69*h,.061,.16*len,.352*h,.184*side,color,'metal');
          for(let i=0;i<5;i++){
            B.box(.044,.051,.023,len*(.05+.112*i),h*.172,.191*side,iron,'metal');
          }
        }
        for(let j=3;j<prof.length-1;j+=2){
          const X=prof[j][0]*len,Y=prof[j][1]*h;
          B.box(.113+.081*rand(),.151,.314,X,Y-.079,0,0x564f4a,'concrete',{rz:rand()*.88,rx:.17});
          const elbow=v(X+.067,Y+.167,.076);
          B.rod(v(X,Y-.172,.043),elbow,.018,0x673e28,'metal',5);
          B.rod(elbow,v(X-.17+rand()*.48,Y+.15+rand()*.32,.08+rand()*.204),.016,0x51301f,'metal',5);
        }
        B.box(.166,h*.802,.398,.066,h*.433,0,beam,'metal',{rz:-.055});
        B.pop();
        for(let i=0;i<3;i++){
          const px=x+ax*len*(i+.5)/3,pz=z+az*len*(i+.5)/3;
          const rx=ax?len/6:.184,rz=az?len/6:.184;
          addBox(px-rx,pz-rz,px+rx,pz+rz,y,y+h*[.903,.558,.312][i],{kind:'barrier'});
        }
      });
      tune(frames.at(-1));
    };
    let i=0;
    for(const sx of [-1,1])for(const sz of [-1,1]){
      const x=cx+sx*w,z=cz+sz*d;
      const length=Math.min(w*.71,1.87+rand()*2.28);
      const high=1.44+rand()*1.374;
      if(i!==1)section(x,z,-sx,0,length,high,i);
      if(i!==2)section(x,z,0,-sz,Math.min(d*.72,2.17+rand()*1.69),high*(.513+.422*rand()),i+1);
      for(let j=0;j<13;j++){
        const ox=x-sx*rand()*w*.82,oz=z-sz*rand()*d*.74;
        const y=ground(ox,oz),a=rand()*.244;
        if(j%4===0){
          site.box(.287+rand()*1.8,.167,.43+rand()*.832,ox,y+.064,oz,wall,'concrete',
            {ry:rand()*6.28,rx:a,rz:a-.12,grad:.47});
        }else if(j%6===0){
          site.box(2.38,.12,.149,ox,y+.137,oz,p.accent||iron,'paint',{ry:rand()*4,rz:-.077});
        }else{
          site.box(.463+rand()*.57,.261,.43,ox,y+.081,oz,j%3?0x635b56:0x917a64,'concrete',
            {ry:rand()*6.282,rx:.28,rz:rand()*.537,grad:.624});
        }
      }
      i++;
    }
    const mesh=site.build({name:'collapsed'});sites.push(mesh);G.E.scene.add(mesh);
  }
  return {drop,collapse,natural,tick,reset(){
    for(const p of roofs)patch(p,'reset');
    roofs.length=0;
    motion.length=0;
    for(const m of sites){m.removeFromParent();m.traverse(v=>v.geometry?.dispose())}
    for(const f of frames.splice(keep))for(const b of f.boxes)removeBox(b);
    sites.length=0;
  }};
}