// The overview uses the same one-metre survey as the terrain and actors.
// Shade from the north-west, add a faint three-metre contour and preserve
// the luminance of rooftops and roads. This pass runs once, never per HUD frame.
import {G} from '../game/state.js';
import {clamp} from '../core/math.js';
import {topAt} from '../world/collision.js';

export function relief(pixels,N,S){
  const above=new Float32Array(N),metres=S/N;
  for(let y=0,i=0;y<N;y++){
    const z=(y+.5)*metres-S/2;
    let left=0;
    for(let x=0;x<N;x++,i+=4){
      const h=G.groundAt((x+.5)*metres-S/2,z);
      const u=h-left,v=h-above[x];
      const span=Math.abs(u)+Math.abs(v);
      const contour=Math.abs(h+.81-3*Math.round((h+.81)/3));
      const iso=span>.024?clamp(1-contour/(span*1.52)):0;
      const relief=clamp(.843+(u+v)*.44,.625,1.084)-.256*iso;
      const low=clamp((2.26-h)*.139),high=clamp((h-2)*.136);
      pixels[i]=pixels[i]*(relief-.331*low)+15*high;
      pixels[i+1]=pixels[i+1]*(relief-.098*low)+10*high;
      pixels[i+2]=pixels[i+2]*relief+21*low+13*high;
      above[x]=left=h;
    }
  }
}
const amber='#ffca77',ice='#79e6eb',paper='#f1f3ef',panel='rgba(7,17,25,.89)',quiet='#b9c7cf';

export function tacticalKey(H,s,x,y,size,P,p){
  const g=H.g,height=topAt(p.x,p.z),base=G.groundAt(p.x,p.z);
  let zone='',near=Infinity;
  for(const site of G.MAP.names){
    const d=(p.x-site.x)**2+(p.z-site.z)**2;
    if(d<near){near=d;zone=site.name}
  }
  const dist=Math.round(Math.hypot(P.x-p.x,P.z-p.z));
  const rel=Math.round((height-P.y)*10)*.1;
  const altitude=(h,d=0)=>(h>0?'+':'')+h.toFixed(d)+' m';
  const z=G.drop?.phase==='ship'?'航线':P.air?'空降':'水平';
  const measure=z+'距离  '+dist+' m';
  const big=x>245*s;
  if(!big){
    H.text(measure+'    标高  '+altitude(height,1),H.w/2,y+size+17*s,13*s,paper,'center');
    return;
  }
  const w=219*s,l=x-w-17*s,r=x+size+17*s;
  const info=(x,y,label,text,col=paper)=>{
    H.text(label,x+14*s,y,13*s,quiet,'left',500);
    H.text(text,x+w-14*s,y,15*s,col,'right',700);
  };
  H.rect(l,y,w,210*s,panel);
  H.rect(l,y,w,3*s,amber);
  H.text('目标位置',l+14*s,y+26*s,14*s,amber,'left',800);
  H.text(near>1600?'荒漠地带':zone,l+14*s,y+60*s,23*s,paper,'left',800);
  H.rect(l+14*s,y+88*s,w-28*s,1,'#40515a');
  info(l,y+110*s,z+'距离',dist+' m');
  info(l,y+139*s,'地表标高',altitude(base,1));
  info(l,y+168*s,'目标标高',altitude(height,1),amber);
  info(l,y+195*s,'相对高差',altitude(rel,1),rel>0?amber:ice);
  H.rect(r,y,w,211*s,panel);H.rect(r,y,w,3*s,ice);
  H.text('地形  /  图例',r+14*s,y+26*s,15*s,ice,'left',800);
  const gradient=g.createLinearGradient(r+12*s,0,r+w-12*s,0);
  gradient.addColorStop(0,'#466478');gradient.addColorStop(.41,'#936f56');gradient.addColorStop(1,'#fae0b5');
  H.rect(r+14*s,y+50*s,w-28*s,8*s,gradient);
  H.text('低地',r+14*s,y+73*s,12*s,quiet);
  H.text('高地',r+w-14*s,y+73*s,12*s,quiet,'right');
  info(r,y+102*s,'等高距','3 m');
  for(let i=0;i<3;i++){
    const X=r+25*s,Y=y+(131+30*i)*s;
    if(!i){
      g.lineWidth=2*s;g.strokeStyle=amber;
      for(const d of [-2,4]){g.beginPath();g.moveTo(X-5*s,Y+d*s);g.lineTo(X,Y+(d-4)*s);g.lineTo(X+5*s,Y+d*s);g.stroke()}
    }else if(i===1)H.packageGlyph(X,Y,8*s);
    else{g.setLineDash([4*s,3*s]);g.strokeStyle=paper;g.beginPath();g.arc(X,Y,7*s,0,Math.PI*2);g.stroke();g.setLineDash([])}
    H.text(['屋顶升降索','空投补给舱','下一安全区'][i],r+49*s,Y,14*s,paper);
  }
  H.text('移动光标查看标高  ·  中键标记位置  ·  [M] 关闭',H.w/2,y+size+20*s,14*s,paper,'center');
}
