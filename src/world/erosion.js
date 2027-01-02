// A small solid crater with a chipped rim, and cracks that grow from
// the same origin. Cast against the facing trim as well as the wall core.
import * as T from 'three';

// Project a crack on the ragged profile. The same intact patch receives
// hundreds of perpendicular samples. Cache its projected triangles by row.
function faceSampler(b,n,sign){
  const u=n==='x'?'z':'x',low=b.y0;
  if(!b.profile){
    const rows=b.profile=[];
    const a=new T.Vector3(),x=a.clone(),y=a.clone();
    for(const {attr,index,begin,end} of b.chunks)if(attr)
      for(let j=begin;j<end;j+=3){
        a.fromBufferAttribute(attr,index[j]);
        x.fromBufferAttribute(attr,index[j+1]).sub(a);
        y.fromBufferAttribute(attr,index[j+2]).sub(a);
        const det=x[u]*y.y-y[u]*x.y;
        if(Math.abs(det)<1e-9)continue;
        const t={u:a[u],v:a.y,z:a[n],i:y.y/det,j:-y[u]/det,k:-x.y/det,l:x[u]/det,dx:x[n],dy:y[n]};
        const first=Math.floor((a.y+Math.min(0,x.y,y.y)-low)*16);
        const last=Math.floor((a.y+Math.max(0,x.y,y.y)-low)*16);
        for(let i=first;i<=last;i++)(rows[i]??=[]).push(t);
      }
  }
  return p=>{
    const row=b.profile[Math.floor((p.y-low)*16)];
    if(!row)return;
    let z=-Infinity;
    for(const t of row){
      const x=p[u]-t.u,y=p.y-t.v,a=t.i*x+t.j*y;
      if(a<0||a>1)continue;
      const d=t.k*x+t.l*y;
      if(d>=0&&a+d<=1)z=Math.max(z,sign*(t.z+t.dx*a+t.dy*d));
    }
    if(z>-Infinity)return z*sign;
  };
}

const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
export function erase(q){
  if(!q?.mark)return;
  q.mark.removeFromParent();
  q.mark.geometry.dispose();q.mark=null;
}
export function etch(G,p,c,b,q,u,v,amount){
  const {at,n,sign}=q;
  if(at.distanceToSquared(G.E.camera.position)>83**2)return;
  erase(q);
  const metal=p.kind==='hangar',outer=sign>0?'max':'min',face=b.bb[outer][n];
  const target=b.bb.clone();
  const sample=p.kind==='wreck'&&faceSampler(b,n,sign);
  const skins=c.parts.filter(({bb})=>Math.abs(face-bb[outer][n])<.165&&bb.distanceToPoint(at)<1.12);
  const pos=[],colors=[],tint=new T.Color();
  let seed=q.seed;
  const random=()=>((seed=seed*48271%2147483647)/2147483647);
  function point(x,y,h=0){
    const a=at.clone();a[u]+=x;a[v]+=y;
    if(a[u]<target.min[u]||a[u]>target.max[u]||a[v]<target.min[v]||a[v]>target.max[v])return;
    let z=sample?sample(a):face;
    if(z==null||sample&&Math.abs(z-at[n])>.093)return;
    for(const {bb} of skins){
      if(a[u]>=bb.min[u]&&a[u]<=bb.max[u]&&a[v]>=bb.min[v]&&a[v]<=bb.max[v]&&(bb[outer][n]-z)*sign>0)z=bb[outer][n];
    }
    a[n]=z+sign*(.003+h);
    return a;
  }
  function tri(a,b,c,col,k=1){
    if(!a||!b||!c)return;
    tint.setHex(col).multiplyScalar(k);
    for(const p of [a,b,c]){
      pos.push(...p);colors.push(tint.r,tint.g,tint.b);
    }
  }
  const r=metal?.046+.156*amount:.028+.134*amount;
  const arc=(i,w=1,h=0)=>{
    const a=2*Math.PI*i/16;
    const d=w*r*(.98+.13*Math.sin(7*a)+.17*Math.cos(5*a+q.seed*.012));
    return point(Math.cos(a)*d*(metal?.831:1),Math.sin(a)*d*(metal?1.38:1),h);
  };
  const bright=metal?0xe1dece:0xcbb899,dark=metal?0x343943:0x3b3028;
  for(let j=0;j<16;j++){
    const A=arc(j),B=arc(j+1);
    const z=metal?.017+amount*.056*(.39+Math.sin(j*3)*.335):.019;
    const edge=arc(j,1.31,z),tip=arc(j+1,1.31,z);
    const high=(.52-.39*Math.sin(j*.393))*(.67+random()*.41);
    tri(point(0,0),A,B,metal?0x0c1013:0x342d28,.39+random()*.671);
    tri(A,edge,B,bright,high);
    tri(B,edge,tip,bright,high*(.51+random()*.61));
    tri(edge,arc(j,1.48+random()*.49),tip,random()<.7?dark:bright,.36+random()*.62);
    if(metal){
      if(j%3===2){
        const y=j<8?1:-1,d=(.09+random()*.332)*amount;
        tri(edge,A,point((random()-.52)*d,.96*r*y+y*d,.003),bright,high+.136);
      }
      continue;
    }
    let x=0,y=0;
    const a=j*Math.PI/8+random()*.197;
    const len=r*4.731*(.29+random()*.71);
    let on=true;
    for(let i=0;i<7;i++){
      const rot=a+(random()-.5)*1.19;
      const nx=Math.cos(rot),ny=Math.sin(rot),w=.011*(.32+amount)*(1-i/9);
      const dx=nx*len/7,dy=ny*len/7;
      if(!i){x=nx*r*1.24;y=ny*r*1.24}
      const s=point(x,y,.006),e=point(x+dx,y+dy,.006),l=point(x-ny*w,y+nx*w,.008);
      const fork=random();
      if(!s||!e||Math.abs(s[n]-e[n])>.061)on=false;
      if(on){
        tri(s,e,l,0x19171a);
        tri(l,e,point(x+dx-ny*w*.85,y+dy+nx*w*.85,.007),0x211b18);
        tri(s,e,point(x+ny*w,y-nx*w,.006),bright,.44);
        if(fork>.72){
          const A=point(x+dx*.87-dy*.74,y+dy*.87+dx*.74,.006);
          const B=point(x+dx*.87-dy*.74+nx*w*.409,y+dy*.87+dx*.74+ny*w*.409,.006);
          tri(s,A,l,dark,.45);tri(l,B,A,dark,.54);
          tri(A,B,point(x+dx*1.967-dy,y+dy*1.967+dx,.006),dark,.51);
        }
      }
      x+=dx;y+=dy;
    }
  }
  if(!pos.length)return;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  q.mark=new T.Mesh(geo,mat);G.E.scene.add(q.mark);
}
