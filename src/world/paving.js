import {CanvasTexture,RepeatWrapping} from 'three';

// One linear macro tile. R = asphalt damage, G = tyre imprints, B = tar.
export function paving(){
  const N=1024,cv=document.createElement('canvas');
  cv.width=cv.height=N;
  const g=cv.getContext('2d');
  let seed=92138;
  const r=()=>((seed=seed*16807%2147483647)/2147483647);
  g.fillStyle='#000';g.fillRect(0,0,N,N);g.globalCompositeOperation='lighter';
  g.lineJoin='round';g.lineCap='round';
  function across(x0,y0,w,h,dr){
    const xs=x0<0?[0,N]:x0+w>N?[0,-N]:[0];
    const ys=y0<0?[0,N]:y0+h>N?[0,-N]:[0];
    for(const x of xs)for(const y of ys){g.save();g.translate(x,y);dr();g.restore()}
  }
  function fissure(x,y,angle,n,width,branch=0){
    const path=new Path2D();
    let a=angle,x0=x,y0=y,x1=x,y1=y;
    const pt=(u,v)=>{
      x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);path.lineTo(u,v);
    };
    path.moveTo(x,y);
    for(let j=0;j<n;j++){
      const k=.31+.54*r(),d=3+r()*14;
      a+=(r()-.5)*1.45+(angle-a)*.36;
      const u=x+d*Math.cos(a),v=y+d*Math.sin(a);
      pt(x+(u-x)*k+3*r()-1.5,y+(v-y)*k+3*r()-1.5);pt(u,v);
      if(!branch&&r()<.092)fissure(x,y,a+(r()<.5?-1:1)*(.55+r()*.94),8+r()*16,width*.53,1);
      x=u;y=v;
    }
    across(x0-20,y0-20,x1-x0+40,y1-y0+40,()=>{
      for(const [wide,c] of [[6.8,'#170000'],[2.9,'#320000'],[1,'#bc0000']]){
        g.lineWidth=wide*width;g.strokeStyle=c;g.stroke(path);
      }
    });
  }
  for(let i=0;i<18;i++)fissure(r()*N,r()*N,r()*6.284,8+r()*65,.75+r()*2.2);
  // Road repairs and staggered hot-pour seams.
  for(let j=0;j<5;j++){
    const x=r()*N,y=r()*N,w=45+165*r(),h=40+r()*230;
    across(x-10,y-10,w+20,h+20,()=>{
      g.fillStyle='#000040';g.fillRect(x,y,w,h);g.strokeStyle='#20009a';g.lineWidth=3.7;g.strokeRect(x,y,w,h);
      g.lineWidth=9;g.strokeStyle='#150024';g.strokeRect(x,y,w,h);
    });
  }
  for(let j=0;j<144;j++){
    const x=r()*N,y=r()*N,sz=2+32*r()**3;
    across(x-sz,y-sz,sz*2,sz*2,()=>{
      const c=g.createRadialGradient(x,y,sz*.14,x,y,sz);
      c.addColorStop(0,'#000078');c.addColorStop(1,'#000000');g.fillStyle=c;
      g.fillRect(x-sz,y-sz,sz*2,sz*2);
    });
  }
  for(let j=0;j<5600;j++){
    g.fillStyle=j%11?'#3b0000':'#6e0011';g.fillRect(r()*N,r()*N,.6+r()*2.4,.6+r()*2.4);
  }
  // Interleaved tyre treads with dropout at individual contact patches.
  for(let j=0;j<4;j++){
    const x=128+j*256;
    g.fillStyle='#002500';g.fillRect(x-18,0,36,N);
    for(let k=0;k<4;k++){
      const w=6+2*r();
      g.fillStyle='#002d00';g.fillRect(x+k*9-16,0,w,N);
      for(let t=0;t<64;t++){
        if(r()<.082)continue;
        g.save();g.translate(x+k*9-13,t*16+(k%2)*5);g.rotate(k<2?-.405:.405);
        g.fillStyle=r()>.28?'#00b500':'#006800';g.fillRect(-4.5,0,9.05,8.7+r()*3);
        g.restore();
      }
    }
    for(let k=0;k<5;k++){
      g.fillStyle='#002b00';g.fillRect(x-18+r()*36,0,1+r()*2,N);
    }
  }
  const map=new CanvasTexture(cv);
  map.wrapS=map.wrapT=RepeatWrapping;map.anisotropy=6;
  return map;
}
