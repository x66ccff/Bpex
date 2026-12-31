// Ground navigation. Static geometry and landed pods use the same rasterizer.
// Count blockers so removing a pod can never clear a building's cells.
import {boxes,ground,freeAt,floorAt,STEP,query,topAt} from '../world/collision.js';
// A rock on a slope can be climbable at the centre of a nav cell but
// too tall on its approach edge. Reserve a little extra toe clearance.
const step=b=>b.kind==='rock'?.159:STEP;
const NO=-176,NN=353,N=NN*NN;
const nav=new Uint16Array(N),near=new Uint16Array(N),grade=new Float32Array(N);
export function obstacle(b,delta=1,left=0,top=0,right=NN-1,bottom=NN-1){
  if(b.ghost||b.apron)return;
  const i0=Math.max(left,Math.ceil(b.minX-1.21-NO)), i1=Math.min(right,Math.floor(b.maxX+1.21-NO));
  const j0=Math.max(top,Math.ceil(b.minZ-1.21-NO)), j1=Math.min(bottom,Math.floor(b.maxZ+1.21-NO));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const k=j*NN+i,y=grade[k],x=i+NO,z=j+NO;
    if(!b.ledge&&(b.y0>=y+1.82||b.y1<=y+step(b)))continue;
    near[k]+=delta;
    if(x+.478>b.minX&&z+.478>b.minZ&&x-.478<b.maxX&&z-.478<b.maxZ)nav[k]+=delta;
  }
}
// Re-sample only the terrain and cover near a fresh blast. Clearing and
// counting live colliders together avoids double subtraction in chain reactions.
const local=[];
export function refresh(x0,z0,x1,z1){
  const l=Math.max(0,Math.floor(x0-1.39-NO)),r=Math.min(NN-1,Math.ceil(x1+1.39-NO));
  const a=Math.max(0,Math.floor(z0-1.39-NO)),b=Math.min(NN-1,Math.ceil(z1+1.39-NO));
  for(let j=a;j<=b;j++)for(let i=l;i<=r;i++){
    const k=j*NN+i,x=NO+i,z=NO+j;
    grade[k]=ground(x,z);near[k]=0;nav[k]=x*x+z*z>172**2?1:0;
  }
  for(const box of query(l+NO-1.22,a+NO-1.22,r+NO+1.22,b+NO+1.22,local))obstacle(box,1,l,a,r,b);
}
export function buildNav(){
  nav.fill(0);near.fill(0);
  for(let j=0;j<NN;j++)for(let i=0;i<NN;i++){
    const k=j*NN+i,x=NO+i,z=NO+j;
    grade[k]=ground(x,z);
    if(x*x+z*z>172*172)nav[k]=1;
  }
  for(const b of boxes)if(!b.broken)obstacle(b);
  // Keep only the largest connected surface. Holes in a talus field can
  // fit an actor, but the grid on either side can be impassable. Reuse the
  // A* scratch space for a single four-connected flood per component.
  stamp++;
  let begin=0,end=0,n=0;
  const visit=i=>{
    if(!nav[i]&&stampArr[i]!==stamp){stampArr[i]=stamp;came[n++]=i}
  };
  for(let i=0;i<N;i++)if(!nav[i]&&stampArr[i]!==stamp){
    const a=n;
    visit(i);
    for(let j=a;j<n;j++){
      const k=came[j];
      visit(k+1);visit(k-1);visit(k-NN);visit(k+NN);
    }
    if(n-a>end-begin){begin=a;end=n}
  }
  for(let j=0;j<n;j++)if(j<begin||j>=end)nav[came[j]]=1;
}
const cellFree=(i,j)=>i>=0&&j>=0&&i<NN&&j<NN&&!nav[j*NN+i];
const probe=[];
// Clip the swept hull against whole obstacles. Rounding a diagonal to cell
// centres can miss a projecting corner or a thin tree between two cells.
export function lane(x,z,X,Z,r=.452,y=null){
  const dx=X-x,dz=Z-z,sx=dx?1/dx:0,sz=dz?1/dz:0;
  const a=Math.min(x,X)-r,c=Math.max(x,X)+r,d=Math.min(z,Z)-r,f=Math.max(z,Z)+r;
  for(const b of query(a,d,c,f,probe)){
    if(b.ghost||b.apron||a>=b.maxX||c<=b.minX||d>=b.maxZ||f<=b.minZ)continue;
    const m=dx>=0?b.minX-r:b.maxX+r, n=dz>=0?b.minZ-r:b.maxZ+r;
    const t=Math.max(0,(m-x)*sx,(n-z)*sz);
    const u=Math.min(1,dx?((dx>0?b.maxX+r:b.minX-r)-x)*sx:1,dz?((dz>0?b.maxZ+r:b.minZ-r)-z)*sz:1);
    if(t>=u)continue;
    if(b.ledge&&y==null)return false;
    const at=(t+u)*.5,h=y??ground(x+dx*at,z+dz*at);
    if(b.y0<h+1.82&&b.y1>h+step(b))return false;
  }
  return true;
}
function nearestFree(x,z){
  const u=Math.round(x-NO),v=Math.round(z-NO);
  let best,score=Infinity;
  for(let r=0;r<9;r++){
    for(let i=u-r;i<=u+r;i++)for(let j=v-r;j<=v+r;j++){
      if(Math.max(Math.abs(i-u),Math.abs(j-v))!==r||!cellFree(i,j))continue;
      const d=(i+NO-x)**2+(j+NO-z)**2;
      if(d>=score)continue;
      const cost=d+(lane(x,z,i+NO,j+NO,.395)?0:3);
      if(cost<score){score=cost;best=[i,j]}
    }
    if(score<(r+.5)**2)return best;
  }
  return best;
}
// binary heap A*
const gScore = new Float32Array(NN * NN), came = new Int32Array(NN * NN), stampArr = new Uint32Array(NN * NN), closed = new Uint32Array(NN * NN);
let stamp = 1;
const heapI = new Int32Array(40000), heapF = new Float32Array(40000);
let hn = 0;
function hpush(i, f) { let k = hn++; heapI[k] = i; heapF[k] = f; while (k > 0) { const p = (k - 1) >> 1; if (heapF[p] <= heapF[k]) break; [heapI[p], heapI[k]] = [heapI[k], heapI[p]]; [heapF[p], heapF[k]] = [heapF[k], heapF[p]]; k = p; } }
function hpop() { const r = heapI[0]; hn--; heapI[0] = heapI[hn]; heapF[0] = heapF[hn]; let k = 0; for (;;) { const l = 2 * k + 1, rr = l + 1; let m = k; if (l < hn && heapF[l] < heapF[m]) m = l; if (rr < hn && heapF[rr] < heapF[m]) m = rr; if (m === k) break; [heapI[m], heapI[k]] = [heapI[k], heapI[m]]; [heapF[m], heapF[k]] = [heapF[k], heapF[m]]; k = m; } return r; }
export function findPath(x0,z0,x1,z1,maxExp=6000){
  if(Math.abs(x0-x1)+Math.abs(z0-z1)<24&&lane(x0,z0,x1,z1,.439))return [];
  const s=nearestFree(x0,z0),e=nearestFree(x1,z1);
  if (!s || !e) return null;
  stamp++; hn = 0;
  const si = s[1] * NN + s[0], ei = e[1] * NN + e[0];
  gScore[si] = 0; stampArr[si] = stamp; came[si] = -1;
  const H = (i, j) => { const dx = Math.abs(i - e[0]), dy = Math.abs(j - e[1]); return dx + dy - 0.586 * Math.min(dx, dy); };
  hpush(si, H(s[0], s[1]));
  let best = si, bestH = Infinity, exp = 0;
  while (hn > 0 && exp < maxExp) {
    const cur = hpop();
    if (closed[cur] === stamp) continue;
    closed[cur] = stamp; exp++;
    const ci = cur % NN, cj = (cur / NN) | 0;
    const h = H(ci, cj);
    if (h < bestH) { bestH = h; best = cur; }
    if (cur === ei) { best = cur; break; }
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (!cellFree(ni, nj)) continue;
      if (di && dj && (!cellFree(ci + di, cj) || !cellFree(ci, cj + dj))) continue;
      const nidx = nj * NN + ni;
      if (closed[nidx] === stamp) continue;
      const rise=Math.abs(grade[nidx]-grade[cur]);
      const g=gScore[cur]+(di&&dj?1.414:1)+(near[nidx]?.24:0)+Math.max(0,rise-.48)*1.21;
      if (stampArr[nidx] !== stamp || g < gScore[nidx]) {
        stampArr[nidx] = stamp; gScore[nidx] = g; came[nidx] = cur;
        if (hn < 39990) hpush(nidx, g + H(ni, nj) * 1.15);
      }
    }
  }
  // The stack is already in reverse order. Pull only through full-width lanes.
  const raw=[];
  for(let c=best;c!==-1&&raw.length<2000;c=came[c])raw.push({x:c%NN+NO,z:((c/NN)|0)+NO});
  const path=[];
  let a={x:x0,z:z0}, i=raw.length-1;
  while(i>=0){
    let k=i;
    // Probe farther ahead in strides. Tighten the chord near a bend.
    while(k>0){
      const next=Math.max(0,k-6),b=raw[next];
      if(!lane(a.x,a.z,b.x,b.z))break;
      k=next;
    }
    while(k>0&&lane(a.x,a.z,raw[k-1].x,raw[k-1].z))k--;
    a=raw[k];i=k-1;
    if(!k&&Math.hypot(a.x-x1,a.z-z1)<.65)break;
    path.push(a);
  }
  return path.reverse();
}
export function freeSpot(x, z) {
  for (let i = 0; i < 320; i++) {
    const a = i * 2.4, r = 0.77 * Math.sqrt(i);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (Math.hypot(px, pz) < 168 && cellFree(Math.round(px - NO), Math.round(pz - NO))&&freeAt(px,pz,.6)&&topAt(px,pz)<ground(px,pz)+.46) return { x: px, z: pz };
  }
  return { x, z };
}


import {decks} from '../world/access.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function deck(p){
  if(p.y==null)return null;
  const tall=p.y-ground(p.x,p.z)>=.77;
  return decks.find(s=>{
    const pad=s.apron?.39:.11;
    return (tall||s.apron)&&Math.abs(s.y-p.y)<(s.apron?.36:1.07)&&Math.abs(s.x-p.x)<s.w+pad&&Math.abs(s.z-p.z)<s.d+pad;
  });
}
function steps(s,a,b,leaving=false){
  if(!s)return [];
  let best,cost=Infinity;
  for(const path of s.turns){
    const foot=path[0],top=path.at(-1);
    let d=distance(foot,a)+distance(top,b);
    if(top.vault){
      if(!leaving&&top.y-foot.y>1.72||!freeAt(foot.x,foot.z,.55,foot.y)||
         !lane(foot.x,foot.z,top.x,top.z,.44,top.y))continue;
      d+=leaving?.24:2.33;
      if(!lane(foot.x,foot.z,a.x,a.z))d+=3.26;
    }
    if(d<cost){best=path;cost=d}
  }
  return best.map(p=>({x:p.x,z:p.z,y:p.y,stair:true,vault:!leaving&&p.vault}));
}
// Upper rooms have few large obstacles. Connect the visible outside corners
// once, then attach the two live endpoints. The terrain grid underneath is
// never consulted when walking around a roof tank or an upper-floor cache.
function corners(s){
  const out=[];
  for(const b of query(s.x-s.w,s.z-s.d,s.x+s.w,s.z+s.d)){
    if(b.ghost||b.y0>s.y+1.8||b.y1<=s.y+STEP)continue;
    for(const x of [b.minX-.572,b.maxX+.572])for(const z of [b.minZ-.572,b.maxZ+.572]){
      if(Math.abs(x-s.x)>s.w-.39||Math.abs(z-s.z)>s.d-.39||!freeAt(x,z,.472,s.y)||
         Math.abs(floorAt(x,z,s.y,.22)-s.y)>.24)continue;
      const v={x,z,y:s.y,links:[],stair:true};
      for(const u of out)if(lane(x,z,u.x,u.z,.432,s.y)){v.links.push(u);u.links.push(v)}
      out.push(v);
    }
  }
  return out;
}
function across(s,a,b){
  const clear=(p,q)=>lane(p.x,p.z,q.x,q.z,.407,s.y);
  if(clear(a,b))return [];
  const list=s.nodes||(s.nodes=corners(s));
  for(const q of list){
    q.d=clear(a,q)?distance(q,a):Infinity;q.from=null;q.done=false;
  }
  let cost=Infinity,end=null;
  for(;;){
    let p=null;
    for(const q of list)if(!q.done&&q.d<(p?.d??cost))p=q;
    if(!p)break;
    p.done=true;
    const d=p.d+distance(p,b);
    if(d<cost&&clear(p,b)){cost=d;end=p}
    for(const q of p.links){
      const extra=p.d+distance(p,q);
      if(!q.done&&extra<q.d){q.d=extra;q.from=p}
    }
  }
  const path=[];
  for(let i=end;i;i=i.from)path.push({x:i.x,z:i.z,y:i.y,stair:true});
  return path;
}
export function itinerary(u,goal,maxExp){
  const a=deck(u),b=deck(goal);
  if(a&&a===b)return across(a,u,goal);
  if(!a&&!b)return findPath(u.x,u.z,goal.x,goal.z,maxExp);
  const leave=steps(a,goal,u,true),reach=steps(b,u,goal);
  const start=leave[0]||u,end=reach[0]||goal;
  const mid=findPath(start.x,start.z,end.x,end.z,maxExp)||[];
  if(a?.rail)return [{...a.rail.top,stair:true,rail:a.rail},...across(a,u,a.rail.top)];
  if(a)leave.push(...across(a,u,leave.at(-1)));
  if(b?.rail)return [{...b.rail.base,stair:true,rail:b.rail},...mid,...leave];
  return [...reach.reverse(),...mid,...leave];
}
