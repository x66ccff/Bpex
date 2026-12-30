// At roughly 30 pixels per standing player the body still needs readable gear,
// correct silhouettes and exactly the same contacts, weapon and signal timing.
import {GeoBuilder} from '../world/geo.js';

export function distantBody(M,L,P,team,mats,T) {
  const b=new GeoBuilder(M,{skinned:true}), a=mats.range,g=mats.glow;
  const at=i=>{b.bone=i;b.stack.length=1;b.push(...T.defs[i].wpos.toArray())};
  const hull=(w,h,d,x,y,z,c,o={},mat=a)=>b.box(w,h,d,x,y,z,c,mat,o);
  const shell=(w,h,d,x,y,z,c,o={},mat=a)=>b.sphere(1,x,y,z,c,mat,{sx:w,sy:h,sz:d,seg:7,...o});
  const band=(top,base,h,y,c,o={},mat=a)=>b.cyl(top,base,h,0,y,0,c,mat,{seg:8,...o});
  const {armor,armor2,cloth,cloth2,accent,boot,metal}=P;
  at(1);
  shell(.195,.133,.137,0,-.046,0,cloth);
  hull(.367,.074,.248,0,.03,0,armor2);
  at(2);
  band(.171,.152,.24,.044,cloth,{sz:.73});
  at(3);
  shell(.222,.196,.143,0,.103,0,cloth2);
  band(.189,.146,.149,.096,L===1?cloth:armor,{sz:.79});
  hull(.286,.038,.06,0,.14,-.113,accent);
  hull(.068,.021,.01,0,.16,-.152,team,{},g);
  hull(.232,.304,L===2?.201:.115,0,.066,L===2?.174:.142,armor2);
  hull(.182,.037,.013,0,.14,L===2?.279:.201,team,{},g);
  if(L===1) {
    hull(.26,.33,.07,.1,.085,.17,armor,{rz:-.26,rx:-.24});
    band(.164,.177,.1,.208,0x534637,{sz:.92});
  }
  for (const s of [-1,1]){
    if(!L)hull(.106,.342,.107,s*.152,.15,.172,armor,{rz:-s*.24,rx:.26});
    if(L===2)hull(.082,.23,.102,s*.114,.05,.221,armor);
    hull(.026,.212,.041,s*.119,.13,-.096,L===2?accent:armor2,{rz:s*.19});
  }
  at(4);band(.074,.088,.142,.04,cloth2);
  at(5);
  shell(.126,.136,.138,0,.118,.008,L===2?0x332322:L===1?cloth:armor);
  shell(.101,.081,.094,0,.067,-.051,L===2?0x965240:armor2);
  if(L===1){
    band(.126,.146,.134,.056,cloth,{sz:.92});
    hull(.179,.126,.073,0,.127,-.09,armor2);
    hull(.048,.041,.011,-.035,.133,-.131,team,{},g);
    at(24);hull(.01,.156,.01,0,.056,0,metal);
  } else if(!L) {
    shell(.126,.064,.078,0,.125,-.078,0x8e4026);
    hull(.035,.058,.121,0,.223,-.057,accent,{rx:-.68});
  } else {
    shell(.068,.06,.069,0,.227,.082,cloth2);
    hull(.17,.061,.071,0,.193,-.087,armor);
    hull(.142,.072,.074,0,.048,-.107,cloth2);
  }
  for(const s of [-1,1]){
    const arm=s<0?7:11,leg=s<0?14:17;
    at(arm);
    band(.073,.051,.308,-.137,cloth);
    shell(.091,.092,.096,s*.012,-.007,0,armor);
    band(.083,.079,.032,-.063,accent);
    hull(.023,.034,.126,s*.091,-.018,0,team,{},g);
    for(const sign of [-1,1])hull(.096,.023,.021,s*.018,.013,.087*sign,team,{},g);
    at(arm+1);
    band(.059,.039,.28,-.119,cloth2);
    band(.057,.047,.15,-.14,armor);
    at(arm+2);
    shell(.052,.078,.056,0,-.045,0,cloth2);
    at(leg);
    band(.105,.069,.432,-.197,cloth);
    hull(.067,.183,.094,.076*s,-.135,-.041,armor,{ry:-s*.25});
    band(.091,.086,.047,-.263,cloth2);
    at(leg+1);
    band(.076,.055,.408,-.191,cloth);
    shell(.076,.088,.083,0,0,-.022,armor2);
    hull(.088,.213,.054,0,-.133,-.059,armor);
    band(.07,.064,.131,-.338,boot);
    at(leg+2);hull(.136,.12,.259,0,-.022,-.055,boot);
    at(s<0?21:22);
    const len=L?.49:.62;
    band(.049,0,len,-len/2,team,{open:true,q:T.defs[b.bone].wq},g);
  }
  at(20);
  hull(.054,.074,.689,0,.037,-.037,0x292b30);
  hull(.035,.129,.063,0,-.075,-.074,0x24262a,{rx:.24});
  hull(.032,.034,.196,0,.038,-.461,0x1c1c22);
  hull(.044,.044,.109,0,.095,-.053,armor2);
  hull(.058,.024,.197,0,.047,-.274,accent);
  at(23);
  shell(.067,.067,.149,0,0,-.088,0xffcf6a,{seg:5},g);
  const group=b.buildSkinned(T.skeleton,T.bones[0]);
  group.remove(T.bones[0]);
  return {far:group.children.map(m=>({geometry:m.geometry,material:m.material,shadow:m.castShadow})),farTris:b.tris};
}
