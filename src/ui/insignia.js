// Each wrist device and its two HUD commands share a family of symbols.
export function insignia(c,hero,ult,x,y,r,color='#fff'){
  c.save();c.translate(x,y);c.scale(r/24,r/24);c.fillStyle=c.strokeStyle=color;
  c.lineWidth=3.65;c.lineCap='round';c.lineJoin='round';
  const line=(...p)=>{
    c.beginPath();
    for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
    c.stroke();
  };
  const poly=(...p)=>{
    c.beginPath();for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.closePath();c.fill();
  };
  const arc=(r,start,end)=>{c.beginPath();c.arc(0,0,r,start,end);c.stroke()};
  if(!hero){
    if(!ult){
      for(const i of [-1,1]){const u=7*i;poly(-13+u,-17,-4+u,-17,8+u,0,-7+u,17,-17+u,17,-2+u,0)}
      c.fillRect(-24,-1,9,3);
    }else{
      poly(5,-23,-12,2,-2,2,-8,22,14,-4,4,-4,11,-23);
      line(-9,-17,-22,4,-16,4);line(11,14,22,0,16,0);
      c.lineWidth=2.8;line(-19,11,-14,11);line(-18,-11,-15,-11);
    }
  }else if(hero===1){
    if(!ult){
      for(let j=0;j<2;j++){
        arc(13,-.88,.88);arc(22,-.69,.69);c.rotate(Math.PI);
      }
      poly(-6,0,0,-10,6,0,0,10);
    }else{
      line(-22,0,-10,-11,0,-14,10,-11,22,0,10,11,0,14,-10,11,-22,0);
      arc(6,0,Math.PI*2);c.lineWidth=2.65;
      for(let i=0;i<2;i++){line(0,-22,0,-17);line(-21,-10,-18,-13);line(21,-10,18,-13);c.rotate(Math.PI)}
    }
  }else if(!ult){
    line(0,22,-14,13,-18,4,-18,-13,0,-20,18,-13,18,4,14,13,0,22);
    c.fillRect(-3,-11,6,20);c.fillRect(-10,-4,20,6);
  }else{
    line(-23,1,-12,1,-7,-11,0,13,7,-7,12,1,23,1);
    c.lineWidth=3.1;
    line(-19,-6,-18,-13,-15,-17,-7,-18,0,-14,7,-18,15,-17,18,-13,19,-6);
    line(-15,8,0,21,15,8);
  }
  c.restore();
}