// A small time-domain synthesiser for one-shot events, in ms. Waveforms are
// prepared once per variant. The graph only sees a buffer on the hot path.
const TAU=2*Math.PI;
export function bed(s,ms,stereo=false){
  const {c,r}=s, hz=c.sampleRate, k=hz*.001, n=Math.ceil(ms*k);
  const buffer=c.createBuffer(stereo?2:1,n,hz);
  const d=buffer.getChannelData(0);
  const rr=(a,b)=>a+(b-a)*r();
  const start=ms=>Math.max(0,Math.round(ms*k));
  // Asymmetric overpressure front, with its own rarefaction. No swept sine.
  function shock(at,amp,width){
    const u=start(at),f=1/(k*width),e=Math.exp(-f);
    let g=amp;
    for(let i=u;i<n&&i<u+10/f;i++,g*=e)d[i]+=g*(1-(i-u)*f)*Math.min(1,(i-u+1)*.43);
  }
  // Turbulent gas escaping the muzzle or a grain of debris. The excitation
  // rolls off at both ends of its band and varies within one pressure pulse.
  function spray(at,amp,decay,lo,hi,attack=.108){
    const u=start(at),end=Math.min(n,u+start(decay*7));
    const l=1-Math.exp(-TAU*hi/hz),h=1-Math.exp(-TAU*lo/hz);
    const e=Math.exp(-1/(k*decay)),rise=Math.exp(-1/(k*attack));
    let a=0,b=0,g=amp/Math.sqrt(l/(2-l))*1.731,f=1;
    for(let i=u;i<end;i++){
      a+=l*(2*r()-1-a);b+=h*(a-b);
      d[i]+=(a-b)*g*(1-f);f*=rise;g*=e;
    }
  }
  // Metallic and structural modes excited by a short irregular contact.
  function modes(at,amp,poles,scale=1,decay=1){
    const u=start(at);
    for(const [freq,level,ms] of poles){
      const w=TAU*freq*scale*rr(.971,1.027)/hz,R=Math.exp(-1/(k*ms*decay));
      const x=2*R*Math.cos(w),y=R*R,end=Math.min(n,u+start(ms*decay*6));
      let a=amp*level*Math.sin(w)*(r()<.22?-1:1),b=0;
      for(let i=u;i<end;i++){d[i]+=a;const t=x*a-y*b;b=a;a=t}
    }
  }
  // A reflection uses the same excitation. Scatter its energy over many
  // slightly different paths, reducing bandwidth with each additional path.
  function bounce(to,src,ms,gain,freq,span=src.length){
    const j=start(ms),len=Math.min(n-j,span,src.length);
    const l=1-Math.exp(-TAU*freq/hz);
    let a=0,b=0;
    for(let i=0;i<len;i++){
      a+=l*(src[i]-a);b+=l*(a-b);to[i+j]+=b*gain;
    }
  }
  function finish(drive=1,width=0,cut=34,thump=0,diffuse=false){
    if(stereo){
      const other=buffer.getChannelData(1);other.set(d);
      const src=d.slice(0,diffuse?n:start(142));
      for(const dst of [d,other]){
        for(let i=0;i<12;i++)
          bounce(dst,src,rr(.6,2.5)+i*i*width*.674,(diffuse?rr(.166,.381):rr(.046,.114))*(r()<.5?-1:1),rr(1300,6800)/(1+i*.054));
      }
    }
    for(let ch=0;ch<buffer.numberOfChannels;ch++){
      const a=buffer.getChannelData(ch),hp=1-Math.exp(-TAU*cut/hz);
      // Smooth the pressure envelope at two scales, modelling how a sharp
      // front excites the receiver and the air around the listener.
      const bass=1-Math.exp(-TAU*124/hz),box=1-Math.exp(-TAU*390/hz),roll=1-Math.exp(-TAU*9900/hz);
      let mean=0,v1=0,v2=0,w=0,lp=0;
      for(let i=0;i<n;i++){
        const raw=a[i];
        v1+=bass*(raw-v1);v2+=bass*(v1-v2);w+=box*(raw-w);
        const x=(raw+thump*(v2*1.89+w*.47))*drive;
        const v=x/(1+.56*Math.abs(x));
        mean+=hp*(v-mean);
        lp+=roll*(v-mean-lp);
        a[i]=thump?lp:v-mean;
      }
    }
    const src=c.createBufferSource();src.buffer=buffer;src.connect(s.out);src.start(s.t);
  }
  return {d,rr,start,shock,spray,modes,bounce,finish};
}

const steel=[[276,.38,6.8],[518,.21,4.3],[901,.23,8.8],[1561,.28,5.2],[2717,.24,3.5],[3983,.205,3.8],[6589,.084,5.9]];
export function mechanism(s){
  const {shock,spray,rr,modes,finish}=bed(s,186);
  const back=rr(10,15),returning=back+rr(27,34);
  spray(0,.28,8,1340,8700,.17);
  for(const [t,v,k] of [[back,.91,.8],[back+rr(1.4,3.8),.38,1.21],[returning,.62,.96],[returning+rr(4,9),1,1.12]]){
    shock(t,v,.236);modes(t,v,steel,k);
    spray(t,.48*v,1.32,940,8700);
    spray(t,.215*v,4.6,280,2200);
  }
  spray(back,.118,12,3110,8610,1.6);
  for(let i=0;i<12;i++)spray(back+i*2.32,rr(.033,.117),.92,1844,7500);
  finish(1.31,0,156);
}

export function report(s,kind){
  const scatter=kind===1,rotary=kind===2,rail=kind===3,large=scatter||rail;
  const {d,rr,start,shock,spray,modes,bounce,finish}=bed(s,large?773:472,true);
  const alpha=rr(.627,1.12);
  const scale=(scatter?1.48:rail?1.96:rotary?.81:1)*rr(.94,1.07);
  // Short shock train from the bore and ports. Each baffle changes the
  // shape and timing. All three stages lie within the initial pressure front.
  shock(.09,2.15,.067);
  shock(.31*scale,-1.37,.21);
  shock(.54,1.86,1.32*scale);
  shock(2.47*scale,-.76,2.93*scale);
  for(let i=0;i<4;i++){
    const t=scale*(.74+rr(.26,.56)+.71*i);
    shock(t,rr(-.77,.73),rr(.045,.28)*scale);
    spray(t,.401,rr(.36,.84),2300,14000);
  }
  spray(0,.79,2.39,3710,15800,.043);
  spray(.15,(scatter?.51:.626)*alpha,5.38*scale,1270,11300,.13);
  spray(.36,.556*alpha,10.33*scale,380,4240,.35);
  spray(.89,.46,16.2*scale,210,1520,.45);
  spray(1.03,.47,29*scale,65,493,1.8);
  spray(2.46,.388,28*scale,31,134,2.4);
  if(large){
    shock(3.6,1.217,2.89);
    shock(8.1,-.906,4.56);
    spray(7,.34,57,49,141,8);
    spray(12,.224,45,102,416,5);
  }
  const f=rotary?1.24:rail?.65:scatter?.81:1;
  modes(.67,.671,[[102,.47,13],[153,.366,12],[267,.325,7],[538,.212,4],[957,.21,5],[1290,.176,3]],f,scale);
  // An uneven column of expanding gas and the small reflections from the
  // receiver, visor and shoulder. Keep the centre coherent on mono speakers.
  for(let i=0;i<(large?12:7);i++){
    const t=(i*3.7+rr(1.5,4.6))*scale;
    const a=rr(.165,.48)/(1+i*.164);
    spray(t,a,rr(2.4,7),132,rr(570,3500));
    shock(t,a,rr(.17,.83)*scale);
  }
  const dry=d.slice(0,start(51));
  bounce(d,dry,rr(1.1,1.37),-.192,4220);
  bounce(d,dry,rr(4.14,5.11),.226,6780);
  bounce(d,dry,rr(7.1,8.41),.164,3650);
  spray(8*scale,.086,64*scale,183,2040,9);
  spray(12,.067,77*scale,61,430,15);
  if(rail){
    shock(4.8,2.87,.28);
    spray(13,.281,6.7,1622,9820);
    modes(4.8,1.14,steel,.51,2.73);
    // A short, uneven arc through the two rails, followed by air
    // moving back into the channel. Separate from the unlocking sound.
    for(let i=0;i<14;i++){
      const at=rr(5,45),v=rr(.116,.375)*(1-at/73);
      spray(at,v,rr(.251,1.4),2011,15370);
      shock(at,v,.13);
    }
    spray(23,.115,61,1122,6480,6.95);
    spray(63,.082,89,1111,3927,39);
    modes(8.6,.412,shell,.764,1.936);
    shock(17,-1.63,1.67);
  }
  if(rotary){
    modes(22,.67,steel,.66,1.45);
    spray(28,.256,3.6,745,6246);
  }
  finish(1.364,large?1.31:.94,large?29:38,large?1.52:1.02);
}

// Scattered reflection trains. The high end dies first as each path
// crosses more surfaces or a larger expanse of open air.
export function returnField(s,inside){
  const {d,rr,start,spray,modes,bounce,finish}=bed(s,inside?579:882,true);
  const t=inside?.71:1;
  spray(0,.65,6,916,inside?7900:4430,1.9);
  spray(.8,.82,14,247,1550,3);
  spray(3,.765,24,61,529,4.5);
  const pulse=d.slice(0,start(76));
  for(let i=1;i<=34;i++){
    const u=(3.4*i+.184*i*i)*t*rr(.84,1.18);
    bounce(d,pulse,u,rr(-1,1)*1.39/(1+u*.011), (inside?7400:4220)/(1+u*.016));
  }
  if(inside){
    modes(9,.515,steel,.584,10.36);
    modes(26,.374,steel,.414,12.19);
    spray(4,.51,76,773,4280,14);
  }
  spray(4,.941,111*t,220,1210,20);
  spray(17,.851,166*t,56,352,42);
  finish(.674,t,inside?74:48,.42,true);
}

// A clustered first reflection followed by the lower, diffuse return.
// The delay from the actual wall or ridge is chosen by the live scene.
export function wash(s,style){
  const far=style>0,heavy=style===2,inside=style<0;
  const {d,rr,start,shock,spray,modes,bounce,finish}=bed(s,far?1340:inside?640:397);
  const k=(heavy?1.49:1)*rr(.9,1.1);
  const length=far?35:inside?16:8;
  shock(.08,1.47,.47*k);
  shock(.6,-1,1.18*k);
  spray(.02,.64,2.82,1780,far?6070:9900);
  spray(.28,.73,length*.54,511,far?2700:4400,.45);
  spray(.21,.73,length*.94,135,814,.7);
  spray(1,.418,length*1.48,39,251,2.43);
  const dry=d.slice(0,start(length*2.11));
  for(let i=0;i<21;i++){
    const u=rr(.84,1.31)*(.32+i*.169+i*i*.049);
    bounce(d,dry,u*length*k,(i%3?-1:1)*rr(.19,.448)/(1+u*.41),5040/(1+u*.45));
  }
  if(inside)modes(6,.53,steel,.485,4.11);
  spray(3,.185,length*2.18,258,1737,7);
  spray(5,.163,length*3.65,66,529,13);
  if(far){
    spray(47,.144,153,90,592,40);
    spray(71,.142,181,40,218,61);
  }
  finish(1.73,0,far?43:70,far?.94:.48);
}

// Hit confirmation is split by material, not pitched up and down a scale.
// The ceramic pop, helmet buckle and soft webbing each leave a short gap
// before the next automatic round.
const shell=[[212,.37,11],[723,.43,8.7],[1353,.27,6.4],[2484,.24,6.7],[3816,.21,4.2],[5641,.26,8.5],[7328,.15,4.1]];
export function contact(s,armor,helmet,inside=false){
  const {rr,shock,spray,modes,finish}=bed(s,210);
  const f=rr(.873,1.137)*(inside?.686:1);
  shock(0,1.2,.44);
  shock(.69,-.93,1.59);
  spray(.16,.69,6.21,72,734);
  spray(.83,.51,11.21,42,251,.58);
  if(armor){
    // Sharp local spall, followed by the fasteners on the second plate.
    spray(.12,.762,2.1,2070,10300,.044);
    modes(0,.713,shell,f*1.23,inside?1.35:.653);
    spray(3.6,.426,9.7,2410,10000);
    for(let j=0;j<6;j++)spray(rr(4,23),rr(.12,.43),rr(.37,1.61),2400,11760);
    modes(rr(13,17),.405,shell,f*rr(1.32,1.86),.871);
  }else{
    spray(0,.48,3.43,430,3764,.11);
    spray(1.44,.65,12.61,84,560);
    spray(4,.281,11,611,1780,1.3);
    shock(5.5,.897,1.15);
    for(let j=0;j<10;j++){
      const t=rr(3,19);
      shock(t,rr(.314,.711),rr(.095,.38));
      spray(t,rr(.083,.28),rr(1.05,2.28),710,4613);
    }
    modes(3,.44,[[135,.5,5.9],[276,.52,9.2],[436,.53,7.2],[721,.36,4.6],[2087,.439,5.2]],f);
  }
  if(helmet){
    modes(9.13,.833,shell,1.14*f,2.137);
    spray(15,1.04,3.24,2021,8900);
    shock(18,1.1,.33);
    modes(23,.93,steel,.73,1.47);
  }
  finish(1.93,0,inside?49:armor?118:74,inside?.75:armor?.35:1.36);
}

export function fracture(s,own=false){
  const {rr,shock,spray,modes,finish}=bed(s,own?976:698,true);
  const k=own?.734:1.069;
  // The backing fails first. Brittle shards unload in three waves, the
  // last few taking longer to fall and getting smaller as they scatter.
  shock(0,2.075,1.2);shock(2.84,-1.85,2.43);
  spray(.1,.99,11.7,98,944);
  spray(1,.59,29,39,210,1.4);
  spray(0,1.01,3.81,2640,13240);
  for(const [t,v] of [[0,1],[9,.84],[22,.69],[47,.43]]){
    shock(t,1.04*v,.476);
    spray(t,v*.72,5.2,516,4100,.145);
    modes(t,v,shell,k*rr(.81,1.23),1.49);
  }
  const grains=[[1944,.28,12],[3468,.264,6.1],[5279,.187,10],[6728,.24,6.2]];
  for(let i=0;i<54;i++){
    const t=rr(4,14)+s.r()**2*(own?480:349),v=rr(.27,1.11)/(1+t*.013);
    const f=k*rr(.67,1.89);
    modes(t,v,grains,f,rr(.49,1.61));
    spray(t,v*.311,rr(1.71,4.68),2331,12274,.18);
    if(i%4===1)shock(t+.29,v*.44,.21);
  }
  spray(19,.183,86,2190,7800,8);
  spray(54,.119,92,720,2099,24);
  if(own){
    spray(44,.28,104,74,430,18);
    modes(58,1.062,steel,.419,3.11);
    spray(127,.27,29,186,1638,6);
  }
  finish(1.69,1.13,own?41:81,.435);
}
export function pass(s){
  const {rr,shock,spray,finish}=bed(s,251);
  const span=rr(.28,.57);
  shock(0,1.56,.043);shock(span,-1.31,.049);
  spray(.31,.59,2.48,1960,14000,.049);
  spray(1.54,.47,5.36,472,4385);
  spray(.62,.334,11.9,86,920);
  for(let i=0;i<5;i++)spray(i*6.29,.133/(1+i*.38),13,1700-i*279,8430-i*1490,3.4);
  finish(1.72,0,145);
}
export function blast(s){
  const {d,rr,shock,spray,modes,start,bounce,finish}=bed(s,2650,true);
  const weight=rr(.812,1.286);
  shock(.1,3.9,.29);shock(.71,2.67,1.76*weight);shock(4.8*weight,-2.6,4.91*weight);
  shock(rr(10,14),1.53,5.06);
  spray(0,1.41,7.37,2033,13942,.04);
  spray(1,.96,26,570,6416);
  spray(1.3,1.23,41*weight,122,1600/weight,.73);
  spray(3,1.25,77,55,319,4.36);
  spray(4.3,1.18,105*weight,27,130,8);
  modes(6,1.62,[[54,.6,37],[94,.36,19],[176,.254,18],[311,.213,13]],rr(.86,1.03));
  const dry=d.slice(0,start(111));
  for(let i=0;i<21;i++){
    const t=rr(18,43)+i**1.17*12.1;
    bounce(d,dry,t,rr(.082,.239)/(1+t*.005)*(i%3?1:-1),rr(1100,3600)/(1+t*.006));
  }
  spray(83,.24,205,42,532,37);
  spray(96,.176,317,25,241,85);
  spray(49,.172,228,303,2481,32);
  for(let j=0;j<84;j++){
    const t=42+s.r()**2*1260,amp=rr(.14,.46)/(1+t*.0023);
    shock(t,amp*.81,.092);
    spray(t,amp*.61,rr(1,5),1182,rr(2700,10800));
    if(j%6===0)spray(t,amp*.92,rr(6,11),253,1547);
  }
  finish(1.04,2.21,28,.73);
}
export function surface(s,kind){
  const {rr,shock,spray,modes,finish}=bed(s,451);
  const plate=kind===1,hard=kind>1;
  shock(.02,1.51,.216);
  spray(.15,.714,2.61,1019,plate?11784:4221);
  spray(.91,.583,7.11,141,1544);
  spray(1,.478,13.51,69,436);
  if(plate){
    modes(.51,1.12,steel,rr(.71,1.3),2.57);
    modes(7,.654,shell,rr(.57,1.21),1.68);
    modes(3,.78,[[133,.41,22],[327,.32,26],[765,.157,17]],rr(.72,1.17),1.71);
    spray(8,.152,23,1590,6810);
  }else if(hard){
    modes(3,.76,steel,kind===3?.38:.75,.93);
    spray(6,.415,11,264,2147);
  }else{
    spray(5,.29,37,902,4638,8);
    spray(13,.232,38,311,1829,5);
  }
  const n=plate?6:hard?24:80;
  for(let i=0;i<n;i++){
    const t=rr(4,11)+s.r()**2*rr(139,278),v=rr(.13,.64)/(1+t*.017);
    if(hard)shock(t,v,rr(.081,.41));
    spray(t,(plate||hard?v:v*.39),rr(.48,2.22),rr(352,1862),rr(2751,9821));
  }
  finish(1.54,0,86,.45);
}
// Brass is hollow, light and rapidly loses energy. Short irregular deflections
// track the rolling lip. A polymer shell settles more quickly.
export function caseDrop(s){
  const {rr,shock,spray,modes,finish}=bed(s,395);
  let t=0,g=1,gap=rr(67,128);
  const floor=rr(1.18,1.66);
  for(let j=0;j<6;j++){
    shock(t,g*.87,.196);
    spray(t,.426*g,2.64,1137,10616);
    modes(t,.95*g,steel,floor*1.16,.87);
    modes(t+1.94,.52*g,shell,floor*1.124,1.58);
    t+=gap;g*=rr(.49,.711);gap*=rr(.51,.74);
  }
  finish(1.43,0,390);
}
// A spent hull has a thin rim and a damped tube. A discarded power cell
// lands on an edge, then hits flat and slides a little. Contact spacing
// decreases with lost energy on the same floor.
export function spent(s,cell){
  const {shock,spray,modes,finish,rr}=bed(s,463);
  const k=rr(.86,1.23);
  let t=0,v=1,d=rr(88,127)*(cell?.75:1);
  for(let i=0;i<(cell?4:6);i++){
    let edge=cell?1:i%2?.44:1;
    modes(t,.544*edge*v,shell,(cell?1.28:1.93)*k,cell?1.5:1.17);
    modes(t,.547*v,steel,(cell?.61:.96)*k,cell?1.41:.63);
    shock(t,.65*v,cell?.384:.26);
    spray(t,.45*v,1.66,1820,11326);
    spray(t,.247*v,rr(2.8,7.33),cell?106:541,2347);
    if(cell){
      modes(t+rr(8,16),.46*v,shell,k*.82,1.33);
      spray(t+4,v*.098,38,401,7813,9);
    }
    v*=rr(.524,.734);t+=d;d*=rr(.52,.692);
  }
  finish(1.37,0,cell?137:285,.1);
}

// Fibre tearing at the surface, a quick compression, then an uneven
// release. Keep the upper clicks short to leave space for the next shot.
export function rip(s){
  const {rr,shock,spray,modes,finish}=bed(s,125);
  shock(0,1.17,.28);shock(.71,-.813,.96);
  spray(0,.836,4.4,680,6400,.067);
  spray(.39,.671,8.69,118,770,.137);
  modes(.72,1.17,[[168,.378,8.3],[294,.517,7],[493,.32,4.69],[843,.372,4.7]],rr(.9,1.11));
  const step=rr(5.61,8);
  for(let j=0;j<18;j++){
    const a=rr(0,.95),t=step+Math.pow(a,1.49)*17.7;
    const g=.84-.54*a;
    shock(t,g,rr(.04,.17));
    spray(t,g,rr(.62,2.06),1180,6990,.043);
  }
  spray(step,.64,11.2,540,3250,.39);
  shock(3.1,1.44,.91);shock(7,-.93,.74);
  finish(2.46,0,164,.42);
}

export function visor(s){
  const {rr,spray,modes,shock,finish}=bed(s,180);
  const k=rr(.946,1.047);
  for(const [t,w,f] of [[.1,.91,1.15],[6,.63,.74],[28,.74,1.46]]){
    shock(t,w,.36);spray(t,w*.78,4.71,1930,9660);
    modes(t,.968*w,shell,k*f,1.46);
  }
  for(let j=0;j<11;j++){
    const t=rr(12,68);
    shock(t,.45,rr(.08,.24));spray(t,.32,rr(.4,1.68),2640,9430);
  }
  modes(25,.57,[[698,.42,14.6],[1182,.548,31.1],[2471,.32,24],[4539,.24,15.3]],k);
  finish(1.973,0,206);
}

// A catch moving under spring tension, a magazine rubbing its guide and
// seating against the stop. Closely spaced contact events excite different
// parts of the receiver. Time in milliseconds, including scrape durations.
export function feed(s,id){
  const {shock,spray,modes,finish,rr}=bed(s,id>=5?493:id<3?347:221);
  const ring=[[694,.106,9.1],[937,.231,7.3],[1416,.118,7.7],[2364,.153,9.1],[3422,.159,7.7],[5089,.106,9.4],[8126,.105,4.5]];
  const wall=[[131,.197,11],[249,.102,10],[459,.24,7.1],[691,.201,4.7],[1023,.159,7.4],[2873,.118,6.6]];
  const k=rr(.927,1.11);
  function tap(t,v,p,hard=1){
    const mass=id===3?.46:id===5?.82:.666;
    shock(t,v*.259,.215/p);
    modes(t,v*mass,wall,p*k,1.034);
    modes(t+.34,v*hard*.803,ring,p*k,1.74);
    spray(t,.297*v*hard,rr(.511,1.116),2162,13720);
    spray(t+.13,.118*v,rr(1.6,3.21),594,2180,.235);
    const stop=t+rr(3.42,9.41);
    spray(stop,.168*v*hard,1.164,1662,11513);
    modes(stop,.345*v,steel,rr(1.06,1.42)*p,.93);
  }
  function slide(t,d,v,p){
    // Metal guides move under a changing load. The start and end of the
    // travel are quiet. A dry grip and sleeve move underneath.
    spray(t,.336*v,.45*d,274*p,1710*p,d*.188);
    spray(t,.163*v,.423*d,1650*p,7883*p,d*.234);
    const count=12+(d*.32|0);
    for(let j=0;j<count;j++){
      const a=rr(.05,.99),g=v*rr(.046,.133)*Math.sin(2.89*a);
      const t0=t+a*d;
      spray(t0,g,rr(.47,3.26),1034*p,8826*p,.231);
      if(j%2)modes(t0,g*.86,steel,(p+.23*a)*rr(.87,1.12),.567);
    }
  }
  if(id===0){
    // Release catch, short rattle against the lip and a softer palm catch.
    tap(0,.663,1.23);tap(rr(10,17),.57,.823);
    slide(4,139,1.23,.823);tap(rr(64,79),.29,1.47);
    tap(rr(109,143),.512,.718,.51);spray(81,.119,52,143,1587,14);
  }else if(id===1){
    slide(0,32,1.39,1.03);
    const hit=rr(19,29);
    tap(hit,1.41,.83,.77);tap(hit+rr(12,18),1,1.07);
    tap(hit+rr(35,51),.338,1.16);tap(hit+rr(62,83),.245,.682,.37);
    spray(hit+8,.178,33,171,987,1.13);
  }else if(id===2){
    const hit=rr(84,102);
    tap(0,.76,1.29);slide(3,hit,1.19,1.27);tap(14,.626,.917);
    tap(hit,1.412,.876);tap(hit+rr(12,24),.726,1.264);
    spray(hit,.136,34,1132,7104,1.31);
  }else if(id===3){
    // Ribbed polymer sleeve passes the gate, the lifter drops, then
    // the retaining finger resets against the rim.
    const seat=rr(37,65);
    tap(0,.194,rr(1.21,1.36),.59);slide(1,seat,1.08,1.027);
    // Ribs passing the loading gate, slightly accelerating near the seat.
    for(let t=0;t<seat;t+=rr(2.1,3.9)*(1-.38*t/seat)){
      modes(t,rr(.053,.096),ring,rr(.849,1.19),.38);
      spray(t,.068,.762,967,3467);
    }
    tap(seat,.651,rr(.86,1.16),.71);tap(seat+rr(14,21),.363,1.189);
    spray(seat+4,.124,28,224,1753,3);
    for(let j=0;j<4;j++)modes(seat+j*rr(3.4,5.71),.102,shell,1.34,.693);
    tap(seat+rr(43,71),.32,1.32,.71);
    spray(seat+13,.173,32,366,1485,8);
  }else if(id===4){
    tap(0,.323,1.095);slide(2,69,.741,1.1);
    tap(15,.442,1.36,.824);tap(62,1,.62);tap(71,.863,1.14);
    spray(46,.152,34,1556,8204,14);spray(56,.144,18,174,1149,8);
    modes(83,.486,shell,.924,2.62);
  }else if(id===5){
    // Pressure relief, rails unlock, the old cartridge clears the extractor,
    // then the two lugs seat independently.
    tap(0,.52,1.42);
    spray(4,.105,74,2644,13108,17);spray(29,.131,87,428,2408,21);
    slide(18,86,.917,1.46);tap(96,.86,.644);tap(113,.77,.967);
    slide(163,112,1.48,.89);
    tap(271,1.318,.674);tap(285,.775,1.128);
    modes(292,.419,shell,.709,2.13);
    spray(288,.227,34,278,928,2.54);
  }else{
    // Two distinct directions of travel, a moment of slack at the back,
    // and a short bolt engagement after the fore-end stops.
    const back=rr(69,92),go=back+rr(51,74),seat=go+rr(56,72);
    tap(0,.427,1.36,.657);tap(13,.41,.977);
    slide(0,back,1.27,.99);
    tap(back,.959,.693,.796);tap(back+rr(11,18),.67,1.022);
    slide(go-5,seat-go,1.15,1.285);
    tap(go,.38,.72);tap(seat,.89,.962);tap(seat+rr(11,18),.76,1.244);
    modes(seat+13,.323,shell,1.311,1.61);
    spray(seat+18,.138,27,172,1326,6);
  }
  finish(1.16,0,id===5?107:id===3?243:148,.082);
}

// Fibre failure, sheet metal and bulk aggregate have different contact
// spectra. A heavy slab excites a second, much longer bed of loose material.
export function crush(s,kind){
  const heavy=kind===3,wood=kind===0,metal=kind===1;
  const {rr,spray,shock,modes,finish}=bed(s,heavy?2250:842);
  const rock=[[92,.43,18],[163,.29,19],[271,.25,17],[701,.17,4],[1423,.21,8]];
  const poles=wood?[[167,.51,12],[381,.23,5],[982,.21,14],[1998,.23,3]]:metal?steel:rock;
  if(heavy){
    spray(3,.87,236,30,124,33);spray(14,.422,320,81,422,71);
    spray(33,.244,411,331,2327,144);
  }
  const count=heavy?15:wood?9:6;
  for(let i=0;i<count;i++){
    const u=i/count,t=i?rr(.46,1.02)*u**1.44*(heavy?1040:metal?451:wood?217:326):0;
    const g=i?(heavy?1.266:.989)*rr(.368,1.13)*(1-u*.64):1;
    const tone=rr(.61,1.43);
    shock(t,1.443*g,heavy?rr(1.1,3.74):wood?.32:.791);
    modes(t+.59,g,poles,tone*(heavy?.71:1),metal?4.22:heavy?2.316:.862);
    spray(t,g*.66,wood?1.31:4.3,731,wood?7283:metal?8980:4762);
    spray(t+.91,g*(heavy?1.55:.811),heavy?38:10,heavy?41:116,wood?1820:metal?1038:482);
    if(heavy)spray(t+6,g*.76,rr(47,124),26,128,12);
  }
  for(let j=0;j<(heavy?127:31);j++){
    const u=s.r(),t=16+u**1.65*(heavy?1940:649),g=rr(.083,.579)*(1-u*.734);
    spray(t,g,rr(.73,3.36),972,rr(3200,9854));
    spray(t+.42,g*.82,rr(1.6,8.3),wood?652:297,2574);
    if(j%4===0){
      shock(t+.07,g,.148);modes(t,g,poles,rr(.73,3.35),.94);
    }
  }
  finish(1.146,0,heavy?24:wood?87:52,heavy?.811:.433);
}

// A seam unzips under tension. The first contact with the ground has
// a separate transient, followed by two shorter, uneven edge bounces.
export function sheetSound(s,land){
  const {rr,spray,shock,modes,finish}=bed(s,land?704:467);
  const metal=[[87,.51,53],[134,.48,47],[209,.47,81],[337,.33,59],
    [491,.32,44],[730,.21,83],[1192,.24,61],[2182,.153,37],[3636,.117,19]];
  const pitch=rr(.884,1.11);
  if(land){
    shock(.2,2.41,2.08);
    spray(.37,1.42,23,38,221,.93);
    spray(1.5,.63,11,288,2210);
    modes(.87,1.12,metal,pitch,1.03);
    const hop=rr(107,167);
    for(const [time,energy] of [[7,.68],[24,.47],[hop,.461],[hop*1.72,.203],[hop*2.27,.09]]){
      const t=time*rr(.91,1.072);
      shock(t,1.72*energy,.58);
      spray(t,energy,rr(3,9),413,rr(3885,8341));
      spray(t+.34,.891*energy,rr(7,22),102,656);
      modes(t+.22,energy,metal,pitch*rr(.919,1.34),.72);
    }
    spray(20,.24,82,617,4652,12);
    for(let i=0;i<61;i++){
      const u=s.r(),t=24+u*u*377;
      spray(t,rr(.086,.287)*(1-u*.85),rr(.36,2.14),1698,8612);
    }
  }else{
    spray(1,1.5,17,72,351);
    shock(0,2.14,.614);
    modes(3,1.2,metal,pitch*.834,.71);
    const d=rr(117,208);
    for(let i=0;i<37;i++){
      const u=i/37,t=4+d*u**.78+rr(-2.7,3.49);
      const gain=rr(.49,1.18)*(1-u*.643);
      const peak=rr(2240,6210)*(1-.25*u);
      spray(t,gain*.934,rr(1.2,6.1),471,peak);
      spray(t+.86,gain*.46,rr(3,9),94,1305);
      shock(t,gain*.83,rr(.1,.478));
      if(i%7===0)modes(t,1.31*gain,metal,pitch*(1.54-u*.423),.47);
    }
    spray(7,.28,73,1974,7030,31);
  }
  finish(1.243,0,land?41:64,land?.69:.54);
}

// The contact patch spreads under a loaded forearm, then pressure trails
// off as the body catches up. Grit rolls on past the fabric. A steel panel
// has its own modes, with the resonance persisting between surface ridges.
export function scuff(s,kind){
  const {d,spray,modes,rr,finish}=bed(s,568);
  const sand=kind===0,steel=kind===3,tar=kind===1;
  const end=rr(343,418),step=steel?8.2:sand?2.53:tar?6.36:4.2;
  const tone=rr(.878,1.08),press=rr(82,159),span=rr(38,87);
  for(let t=0;t<end;t+=rr(.48,1.72)*step*(1+t/end)){
    const x=t/end,v=rr(.29,1.08),speed=1-.38*x;
    if(sand){
      spray(t,.121*v,rr(1.2,8),384,rr(770,2710)*speed,1.94);
      if(rr(0,1)<.139)spray(t+rr(0,71),.22*v,2.2,1800,6451,.62);
    }else if(steel){
      spray(t,.131*v,6,570,rr(1687,4182),2.9);
      if(rr(0,1)<.28)modes(t,v,[[346,.29,11],[764,.19,7],[1362,.122,14],[2315,.063,13]],tone);
    }else if(tar){
      spray(t,.293*v,9,108,942*speed,2.68);
      modes(t,v,[[rr(233,418),.202,12],[561,.102,6]],tone);
      if(rr(0,1)<.43)spray(t,.177*v,4,216,2188);
    }else{
      spray(t,.177*v,6.5,1132*speed,rr(2922,5450)*speed,1.33);
      modes(t,v,[[rr(784,1141),.14,7],[2318,.094,6]],tone);
    }
  }
  for(let i=0;i<6;i++){
    const t=i*end/6;
    spray(t,rr(.12,.364),39,84,578,18);
    spray(t+26,.081,31,334,tar?803:1722,8);
  }
  const k=1000/s.c.sampleRate;
  for(let i=0;i<d.length;i++){
    const t=i*k,p=(t-press)/span;
    d[i]*=Math.min(1,t/53)*(.43+.47*Math.exp(-p*p)+.36*Math.exp(-(((t-.77*end)/65)**2)))*
      Math.max(0,Math.min(1,(end+63-t)/149));
  }
  finish(1.34,0,92,.06);
}

// A buckle or wrist guard strikes a short span of ribbed deck. Separate
// the first rim strike from the wider, lower contact with the steel.
export function bracket(s){
  const {shock,spray,rr,modes,finish}=bed(s,220);
  const t=rr(12,24);
  shock(0,.762,.274);
  spray(.1,.439,5,1107,6174,.31);
  modes(0,.86,steel,1.212,1.21);
  spray(t,.31,9,417,3328,.51);
  modes(t,1,[[216,.266,19],[473,.337,31],[832,.17,23],[1538,.196,22],[2345,.114,14],[3096,.106,9]],rr(.91,1.12));
  modes(t+rr(14,39),.62,steel,.722);
  finish(1.62,0,129);
}
