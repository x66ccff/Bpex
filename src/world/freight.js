import {caseSkin} from './assemblies.js';
// Four silos use different transport equipment. All details remain inside
// the movement envelope of the standard cargo pallet.
const pi=Math.PI,ink=0x1d2530,fr=0x35404a,iron=0x71808a,ivory=0xe1daca,warn=0xf9b641;
const specs=[
 [0xb64927,0x773423,0xffac3d,'RX','HEAT EXCHANGER','赤焰精炼厂'],
 [0xe3a12a,0x784533,0xff6532,'LG','HOIST CONTROL','龙门吊场'],
 [0x386896,0x213e5c,0x64ddff,'OB','LASER ARRAY','天穹观测站'],
 [0xd3d9cd,0x215464,0x4fdec8,'CR','CRYO RESERVE','低温储库']
];
function placard(D,i){
  return D.region('pack'+i,416,198,(g,w,h)=>{
    const [,,,code,en,cn]=specs[i],hue=i<2?'#fcad38':'#72e2e1';
    g.fillStyle='#212a30';g.fillRect(0,0,w,h);
    g.strokeStyle='#75848a';g.lineWidth=3;g.strokeRect(5,5,w-10,h-10);
    g.fillStyle=hue;g.fillRect(12,12,129,129);
    g.fillStyle='#20272b';g.textAlign='center';g.textBaseline='middle';
    g.font='italic 900 77px Arial';g.fillText(code,74,74,118);
    g.textAlign='left';g.fillStyle='#eae1cb';g.font='bold 29px Arial';g.fillText(en,156,36,244);
    g.font='bold 27px Microsoft YaHei';g.fillText(cn,156,77,243);
    g.font='bold 18px Consolas';g.fillStyle=hue;g.fillText('SECTOR 0'+(1+i)+'   /   2160 KG',156,119,248);
    g.fillStyle='#eee2cf';
    for(let j=0;j<70;j++)g.fillRect(157+j*3.38,149,1+((j*5)%11>5),30);
    for(let j=0;j<3;j++){
      const x=14+j*43;g.strokeRect(x,150,36,30);
      g.beginPath();g.moveTo(x+8,164);g.lineTo(x+18,155);g.lineTo(x+28,164);g.lineTo(x+22,164);
      g.lineTo(x+22,175);g.lineTo(x+14,175);g.lineTo(x+14,164);g.fill();
    }
  });
}
function paintNumber(D,i,num){
  return D.region('logistics'+i+':'+num,240,124,(g,w,h)=>{
    g.scale(w/446,h/232);
    const [,,,key,en]=specs[i];
    g.font='italic 900 144px Arial';g.fillStyle='#f4ead2';g.textAlign='center';
    g.fillText(key+'-'+num,220,159,407);
    g.font='700 29px Arial';g.fillText(en,221,207,404);
    let r=131+i*23+num;
    const rand=()=>((r=(r*16807)%2147483647)/2147483647);
    for(let j=0;j<380;j++)g.clearRect(rand()*446,rand()*232,rand()*25,rand()*3);
  });
}
export function coreCargo(W,x,z,y,h,s,rotation){
  const {B,D}=W;
  const id=W.district,[paint,base,edge]=specs[id];
  const num=W.pallet=(W.pallet||13)+1;
  const stencil=paintNumber(D,id,num), faded=0xb9b7ae;
  const bx=(w,h,d,x,y,z,c,mat='metal',o={})=>B.box(w,h,d,x,y,z,c,mat,o);
  const plate=(w,h,d,x,y,z,c,o={})=>bx(w,h,d,x,y,z,c,'paint',o);
  const cold=id>=2,wide=s>2.4,tall=h>1.9;
  const dark=ink,b=s/2,a=h/2,y0=.158,h0=h-.316;
  B.push(x,y,z,rotation);
  // Shadowed structural shell and stamped edges.
  caseSkin(B,s-.132,h-.155,s-.132,0,a,0,base,'paint',{grad:.55});
  for (const sign of [-1,1]){
    bx(s-.013,.108,s-.013,0,a+sign*(a-.054),0,fr,'metal',{bevel:.028});
    for(const t of [-1,1]){
      const f=sign*(b-.084),q=t*(b-.084);
      bx(.17,h-.065,.17,f,a,q,dark,'metal',{bevel:.026});
      for (const v of [-1,1])plate(.193,.162,.193,f,a+v*(a-.148),q,paint);
    }
  }
  // Tread panels recessed into the walkable lid.
  for(let i=-2;i<3;i++)plate(s-.22,.03,s*.159,0,h-.006,i*s*.167,i===-2||i===2?base:paint);
  D.quad(B.top,0,h+.012,0,0,s*.41,s*.205,stencil,faded,-pi/2);
  const cylinder=(r,d,x,y,z,c,n=10,mat='metal')=>B.cyl(r,r,d,x,y,z,c,mat,{seg:n,rx:pi/2});
  const deep=wide||tall;
  for(let side=0;side<4;side++){
    B.push(0,0,0,side*pi/2);B.push(0,a,b);
    const edgeX=b-.199;
    plate(s-.21,h0,.058,0,0,-.051,paint,{grad:.39});
    for(const t of [-1,1]){
      bx(.093,h-.193,.059,t*edgeX,0,-.007,iron);
      bx(.031,h-.26,.061,t*(edgeX-.068),0,-.022,ink);
      for(const v of [-1,1]){
        const y=v*(a-.24);
        bx(.182,.127,.069,t*edgeX,y,-.004,fr);
        bx(.119,.068,.03,t*edgeX,y,.025,dark);
        if(deep)cylinder(.027,.021,t*edgeX,y,.042,iron,6);
      }
      plate(.19,.03,.036,t*edgeX,0,.015,edge);
    }
    const zh=.016;
    const inset=s-.68;
    if(cold){
      const sideA=side%2===0;
      bx(inset,h0-.128,.03,0,0,-.03,base);
      for (const t of [-1,1])plate(inset,.055,.043,0,t*(a-.209),-.013,paint);
      if(sideA){
        // Heat sink. Dark grille cavity and directional louvres sit below the fascia.
        const w=inset*.48,H=h0*.698;
        const xx=inset*.196;
        bx(w+.067,H+.07,.074,xx,0,-.012,fr);
        bx(w,H,.042,xx,0,.012,dark);
        const count=Math.max(5,Math.floor(H/.106));
        for(let j=0;j<count;j++)plate(w-.039,.039,.043,xx,(j-(count-1)*.5)*(H/count),.032,iron,{rx:.34});
        bx(w-.055,.042,.025,xx,-H*.44,.049,0,'glow:58f0ff:3');
        const X=-inset*.273;
        plate(inset*.405,H+.067,.056,X,0,.006,paint);
        D.quad(B.top,X,H*.101,.041,0,inset*.349,Math.min(H*.51,inset*.17),placard(D,id));
        for(let j=0;j<2;j++)bx(.114,.027,.017,X+(j?-.092:.092),-H*.297,.04,j?ink:edge);
        if(tall)D.quad(B.top,X,-H*.245,.044,0,inset*.32,.078,D.hazard());
      }else{
        for(let j=-1;j<=1;j++){
          const w=inset*.305;
          plate(w,h0-.244,.043,j*inset*.326,0,-.013,paint);
          for(let t of [-1,1])bx(.037,h0-.347,.03,j*inset*.326+t*w*.325,0,.014,base);
        }
        plate(inset*.62,.356,.074,0,0,.009,base);
        D.quad(B.top,0,0,.05,0,inset*.392,.228,stencil,faded);
      }
    }else{
      const ih=h0-.177,w=inset-.043;
      bx(inset,h0-.08,.012,0,0,-.014,base);
      for(let j=-1;j<=1;j++)plate(w*.314,ih,.037,j*w*.33,0,-.026,paint);
      for(const t of [-1,1]){
        bx(.074,Math.hypot(.505*w,ih),.049,t*w*.25,0,.001,fr,'metal',{rz:t*Math.atan2(w*.505,ih)});
        for(const v of [-1,1])bx(w*.446,.044,.039,t*w*.25,v*ih*.49,.012,iron);
      }
      if(side%2===0) {
        const ww=Math.min(.742,inset*.727);
        bx(ww+.047,.19+ww*.334,.068,0,.056,.03,ink);
        D.quad(B.top,0,.056,.066,0,ww,ww*.476,placard(D,id));
        for(const t of [-1,1])bx(.121,.021,.025,t*ww*.285,.299,.017,0,'glow:ffa651:4');
      }else{
        for(const t of [-1,1])plate(w*.19,.096,.052,t*w*.34,.019,.044,warn);
        if(tall)D.quad(B.top,0,.27,zh+.022,0,.698,.353,stencil,faded);
      }
      D.quad(B.top,0,-a+.237,.035,0,w-.09,.068,D.hazard());
    }
    B.pop();B.pop();
  }
  B.pop();
}

// Reinforced shipping shells. Painted ID and inspection tags use the same
// sign atlas as the building they belong to.
export function portColor(id){return [0x934735,0xc38739,0x355779,0x287277][id]}
export function registry(W,x,z,L,H,Wd) {
  const {B,D,district:i}=W;
  const [paint,base,edge,code,en]=specs[i],cool=i>=2;
  const serial=W.shipping=(W.shipping||41)+1;
  const stencil=paintNumber(D,i,serial),faded=0xc1bbb0;
  const type=(i+serial)%3;
  for(const sign of [-1,1]){
    B.push(0,0,0,sign===1?0:pi);
    const d=Wd/2;
    for(const end of [-1,1]){
      B.box(.371,2.58,.061,end*3.13,H/2,d-.035,base,'paint',{grad:.532});
      for(const sy of [-1,1])B.box(.373,.19,.081,end*3.13,H*.5+sy*1.058,d-.02,edge,'paint');
      for(let j=0;j<3;j++)B.box(.167,.042,.064,end*3.13,H*.5+(j-1)*.109,d-.001,ink,'metal');
    }
    for(let j=0;j<4;j++){
      const u=-2.78+j*1.831;
      B.box(.046,H-.33,.064,u,H/2,d-.02,base,'metal');
      B.box(.061,.253,.079,u,H-.41,d-.01,iron,'metal');
    }
    if(type===1){
      B.box(1.497,.917,.036,-1.841,1.253,d-.034,ink,'metal');
      for(let i=0;i<6;i++)B.box(1.441,.084,.045,-1.841,.928+.126*i,d-.003,fr,'metal',{rx:.28});
      D.quad(B.top,-1.841,2.148,d-.021,0,.994,.501,stencil,faded);
      D.quad(B.top,0,.897,d-.037,0,1.028,.23,D.hazard(),faded);
    }else{
      const h=type===2?1.274:1.981;
      B.box(1.759,.89,.054,-1.841,h,d-.035,base,'paint');
      D.quad(B.top,-1.841,h,d-.002,0,1.615,.764,stencil,faded);
      if(!type)for(let k=0;k<3;k++)B.box(.133,.598,.038,-2.325+k*.277,.872,d-.025,edge,'paint',{rz:-.412});
    }
    D.quad(B.top,1.984,1.56,d-.038,0,1.095,.518,placard(D,i));
    const label=D.region('serial'+i+serial,512,96,(g,w,h)=>{
      g.fillStyle='#f8f3e0';g.font='bold 61px Consolas';g.textAlign='left';g.fillText('BPX '+code+'  0'+(i+1)+'  '+serial,8,73,496);
    });
    D.quad(B.top,1.933,H-.473,d-.038,0,1.272,.254,label,faded);
    if(cool) {
      B.box(5.589,.066,.06,0,.351,d-.012,paint,'paint');
      B.box(5.589,.045,.06,0,.447,d-.012,edge,'paint');
    } else for(const x of [-1.93,1.93])D.quad(B.top,x,.339,d-.038,0,1.321,.136,D.hazard());
    B.pop();
  }
  for(let j=-6;j<=6;j++)B.box(.136,.047,Wd-.36,j*.507,H-.076,0,base,'metal');
  D.quad(B.top,L/2+.046,H-.639,.521,pi/2,.73,.332,placard(D,i));
  D.quad(B.top,-L/2+.093,H*.512,0,-pi/2,1.397,.686,stencil,faded);
}
