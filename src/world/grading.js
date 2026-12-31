// Survey the aprons before baking the terrain mesh. An anchor fixes every
// metre sample under one prop. Free samples relax around them into drivable
// ramps. This is also the collision surface, including the loading bays.
export function gradeCore(h,N,H,flats){
  const at=(x,z)=>(H+z)*N+H+x, fixed=new Uint8Array(h.length);
  const fall=(x,a,b)=>{
    const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
    return t*t*(3-2*t);
  };
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const d=sz<0?(sx<0?3.29:4.08):(sx<0?-2.38:-1.41);
    for(let z=5;z<=68;z++)for(let x=6;x<=72;x++){
      const rise=fall(x,9,22)*fall(z,6+fall(x,34,44)*8,20+fall(x,34,44)*7);
      const tail=(1-fall(x,42,72))*(1-fall(z,31,49+14*fall(x,18,35)));
      const k=at(sx*x,sz*z);
      h[k]+=d*rise*tail;
    }
    const pad=(x,z,w,l,k)=>{
      for(let i=x-w;i<=x+w;i++)for(let j=z-l;j<=z+l;j++){
        const b=at(sx*i,sz*j);
        h[b]=k*d;fixed[b]=1;
      }
    };
    pad(28,24,8,6,.911);
    pad(28,24,7,5,1);
    pad(28,18,2,0,1);
    pad(28,30,2,0,1);
    pad(46,8,6,7,0);
    pad(39,8,2,0,0);
    pad(54,8,3,1,0);
    pad(12,48,7,6,0);
    // The central bay and skywalk do not move with the four hills.
    pad(14,15,2,4,0);
    pad(20,12,2,1,.31);
    pad(28,8,2,4,.172);
    pad(35,13,2,2,.447);
    pad(sz<0?32:31,18,1,1,.909);
    pad(40,26,1,2,.838);
    pad(52,20,2,2,.239);
    pad(49,30,4,2,.773);
    pad(35,41,2,4,.54);
    pad(43,39,2,2,.493);
    pad(18,30,2,3,.799);
    pad(26,33,2,2,.854);
    pad(22,36,2,2,.718);
    pad(16,40,1,1,.24);
    pad(17,23,1,1,sz<0?.6:.492);
    if(sz>0)pad(27,15,1,1,.589);
    pad(31,36,1,1,.793);
    pad(45,19,1,1,.185);
    pad(10,40,1,1,0);
    pad(36,6,1,1,.078);
    pad(58,17,2,2,.05);
    if(sz>0)pad(19,15,2,2,sx>0?.459:.452);
    // Broaden the shoulder at the inside corner of each high bay.
    if(sz<0){
      pad(18,16,0,3,.384);
      pad(19,17,0,2,.576);
      pad(20,18,0,1,.79);
      pad(21,19,0,1,.959);
      pad(20,20,0,0,.898);
      // Recess the treads while preserving the adjacent loot landing.
      pad(28,15,2,1,.589);
      pad(28,17,2,0,.704);
      pad(28,18,2,0,.893);
      pad(22,16,3,0,.541);
      pad(22,17,3,0,.684);
      pad(23,15,1,1,.541);
    }
  }
  for(let z=-69;z<=69;z++)for(let x=-72;x<=72;x++){
    const k=at(x,z);
    if(Math.max(Math.abs(x),Math.abs(z))<=15){
      fixed[k]=1;h[k]=-.055;
    }
    if(Math.abs(x)<=10&&Math.abs(z)<=61||Math.abs(z)<=3&&Math.abs(x)<=53)fixed[k]=1;
  }
  // Alternate sweep order to keep the crown of each slope centred.
  for(let n=0;n<16;n++){
    const dir=n%2?-1:1;
    for(let z=-68;z<=68;z++)for(let i=at(-71*dir,z*dir),x=0;x<143;x++,i+=dir){
      if(fixed[i])continue;
      h[i]=h[i]*.16+.21*(h[i-1]+h[i+1]+h[i-N]+h[i+N]);
    }
  }
  // Ease the steepest lips back into the neighbouring dunes. Building
  // slabs stay fixed. Neither the rim outside the match nor a level road
  // needs the extra smoothing.
  for(const pad of flats){
    const d=Math.ceil(pad.r);
    for(let z=-d;z<=d;z++)for(let x=-d;x<=d;x++)if(z*z+x*x<=pad.r*pad.r)
      fixed[at(Math.round(pad.x+x),Math.round(pad.z+z))]=1;
  }
  const ease=(i,j)=>{
    const d=h[i]-h[j];
    if(Math.abs(d)<.603||fixed[i]&&fixed[j])return;
    const cut=d-Math.sign(d)*.601;
    if(!fixed[i])h[i]-=cut*(fixed[j]?.91:.47);
    if(!fixed[j])h[j]+=cut*(fixed[i]?.91:.47);
  };
  for(let pass=0;pass<8;pass++){
    const s=pass%2?-1:1;
    for(let z=-175;z<=175;z++)for(let i=at(-175*s,z*s),x=-175;x<=175;x++,i+=s){
      ease(i,i+s);ease(i,i+N*s);
    }
  }
}
