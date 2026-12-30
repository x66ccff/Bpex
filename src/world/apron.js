// Relay navigation, painted touchdown box and recessed track hardware.
// The same ordinal and color lead from the apron to each loading bay.
const pi=Math.PI;
const dark=0x252b31,steel=0x555e61,light=0xb4b4a9,rust=0xa65a35,amber=0xeeb033;
function scuff(g,w,h){
  let seed=157;
  const r=()=>((seed=seed*16807%2147483647)/2147483647);
  g.save();g.globalCompositeOperation='destination-out';g.fillStyle='#000';
  for(let j=0;j<w*h/247;j++)g.fillRect(r()*w,r()*h,1+r()**3*21,1+r()*3);
  for(let j=0;j<88;j++) {
    const x=r()*w,y=r()*h;
    for(let i=0;i<16;i++)g.fillRect(x+r()*32,y+r()*8,1+r()*6,r()*4);
  }
  g.restore();
}
function center(D) {
  return D.region('touchdown',1024,1024,(g,w,h)=>{
    g.save();g.translate(512,512);
    g.lineCap='butt';
    const arc=(r,a,b,color,line)=>{
      g.strokeStyle=color;g.lineWidth=line;
      g.beginPath();g.arc(0,0,r,a,b);g.stroke();
    };
    for(let i=0;i<4;i++){
      const a=i*pi/2;
      arc(422,a+.133,a+pi/2-.133,'#e5dfc6',9);
      arc(473,a+.032,a+.755,'#de943f',27);
      arc(473,a+.777,a+1.532,'#de943f',27);
      arc(336,a+.119,a+1.47,'#cac9b6',5);
      for(let j=0;j<22;j++) {
        const t=a+.125+j*.061;
        arc(388,t,t+.014,'#ded8bb',j%5===0?30:14);
      }
      g.rotate(pi/2);
      g.fillStyle='#e3d4aa';g.fillRect(-72,-437,144,23);
      g.fillStyle='#444742';g.fillRect(-7,-436,14,25);
      for(const dir of [-1,1]){
        g.beginPath();g.moveTo(0,-266);g.lineTo(57*dir,-228);g.lineTo(57*dir,-197);g.lineTo(0,-229);g.fillStyle='#e6ae57';g.fill();
      }
    }
    g.textAlign='center';g.fillStyle='#e3dfd3';
    g.font='italic 900 237px Arial';g.fillText('07',0,58);
    g.font='bold 45px Arial';g.fillText('R E L A Y',0,136);
    g.restore();scuff(g,w,h);
  });
}
function threshold(D) {
  return D.region('drivehead',768,336,(g,w,h)=>{
    g.fillStyle='#f4daa1';
    for(let i=0;i<11;i++){
      const l=i*72-14;g.beginPath();g.moveTo(l,0);g.lineTo(l+40,0);
      g.lineTo(l+13,44);g.lineTo(l-27,44);g.fill();
    }
    g.fillRect(0,69,768,8);g.fillStyle='#d1cbb7';
    g.font='900 79px Arial';g.fillText('HOLD',34,175);
    g.font='bold 23px Consolas';g.fillText('LINE  07   /   20 M',39,209,243);
    g.fillStyle='#e1a545';g.fillRect(329,119,37,88);
    g.fillStyle='#e5dfca';g.fillRect(389,119,7,88);
    for(const k of [479,558,637]){
      g.beginPath();g.moveTo(k,117);g.lineTo(k+51,117);g.lineTo(k+100,163);g.lineTo(k+51,207);g.lineTo(k,207);g.lineTo(k+50,161);g.fill();
    }
    g.fillRect(21,240,723,7);
    for(let j=0;j<24;j++)g.fillRect(24+j*31,254,5,j%3?12:41);
    scuff(g,w,h);
  });
}
function sign(D,i){
  return D.region('dir'+i,512,168,(g,w,h)=>{
    g.fillStyle=['#ae4125','#d79037','#2c7094','#32878c'][i];
    g.fillRect(0,0,w,h);g.fillStyle='#fcf6e2';
    g.textAlign='center';g.font='italic 950 98px Arial';g.fillText(['RX','LG','OB','CR'][i],118,106);
    g.font='bold 32px Microsoft YaHei';g.fillText(['赤焰精炼厂','龙门吊场','天穹观测站','低温储库'][i],353,69);
    g.font='bold 25px Condensed,Arial';g.fillText(['REFINERY','FREIGHT','OBSERVATORY','COLD STORE'][i],352,113,204);
    g.fillRect(224,21,5,125);
    for(let j=0;j<15;j++)g.fillRect(37+j*11,128,5,j%3?7:14);
    scuff(g,w,h);
  });
}
export function relayDeck(W,y) {
  const {B,D}=W;
  B.push(0,y+.074,0);
  D.quad(B.top,0,.004,0,0,7.084,7.084,center(D),0xffffff,-pi/2);
  // Two continuous maintenance channels crossing the platform.
  for(const s of [-1,1]){
    for(const side of [-1,1]){
      const x=(3.47+.082*side)*s;
      B.box(.037,.017,29.711,x,.002,0,side>0?dark:steel,'metal');
    }
    for(let j=-7;j<8;j++){
      B.box(.138,.012,1.742,s*3.469,0,j*1.945,dark,'metal');
      for(let i=-4;i<=4;i++)B.box(.118,.014,.056,s*3.47,.004,j*1.945+i*.185,steel,'metal');
      if(j%2===0) B.box(.11,.023,.119,s*3.471,.002,j*1.945+.93,0,'glow:ffa651:4');
    }
  }
  for(let j=0;j<4;j++){
    B.push(0,0,0,j*pi/2);
    // Patched concrete, joint covers and gate identification.
    const x=j===0||j===2?1.69:2.23;
    D.quad(B.top,x,.008,7.55,0,2.866,1.86,threshold(D),0xe3dacc,-pi/2);
    for(const s of [-1,1]){
      B.box(2.72,.015,.13,1.71*s,.009,13.392,amber,'paint');
      B.box(.154,.017,1.31,s*3.06,.008,12.833,light,'paint');
      B.box(.134,.021,1.241,s*3.079,.008,5.886,amber,'paint');
      for(let i=0;i<4;i++)B.box(.174,.012,.658,s*4.528+i*s*.451,.005,12.992,light,'paint',{ry:s*.53});
    }
    B.pop();
  }
  // A pair of junctions on each existing plinth. Colour and heading stay
  // legible from either end of the road.
  for(const e of [-1,1])for(const t of [-1,1]){
    const i=(e>0?2:0)+(t>0?1:0);
    B.push(e*7,0,t*3,t>0?0:pi);
    B.box(5.66,.72,.034,0,.393,.018,steel,'metal');
    B.box(2.672,.647,.051,0,.408,.039,dark,'metal');
    D.quad(B.top,0,.398,.071,0,2.58,.589,sign(D,i));
    for(const u of [-1,1]){
      B.box(1.25,.086,.082,u*2.045,.694,.041,dark,'metal');
      B.box(.703,.041,.049,u*2.045,.694,.085,0,'glow:ffa651:4');
      for(let j=0;j<6;j++)B.box(.078,.326,.049,u*2.042+(j-2.5)*.187,.332,.054,j===0?rust:inkColor(j),'metal',{rz:-.42});
    }
    B.pop();
  }
  B.pop();
}
const inkColor=j=>j%2?dark:amber;
