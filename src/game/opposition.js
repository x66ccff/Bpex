// One shared, monotone adjustment for this match. The selected difficulty
// is the baseline and is never edited, even in the post-match menu.
const clamp01=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{const t=clamp01(x);return t*t*(3-2*t)};
const CAP=2;

export function newOpposition(base) {
  return {base,multiplier:1,landedAt:null,dealt:0,taken:0,downs:0,falls:0,
    safeAfter:0,targets:new Set()};
}

// Count effective damage to active opponents exactly once, before applying
// the hit. Finishing a downed enemy and fights between bots add no credit.
export function recordExchange(match,t,amount,from){
  const a=match.opposition,p=match.player;
  if(!a||!t.alive||t.down||t.air||!(amount>0))return;
  const effective=Math.min(amount,t.hp+(from?t.shield:0));
  const out=from===p&&p.alive&&!p.down&&p.team!==t.team;
  if(out){
    a.targets.add(t.id);
    a.dealt+=effective;
    if(effective>=t.hp+t.shield)a.downs++;
  }else if(t===p){
    if(from&&from.team!==p.team)a.taken+=effective;
    const fall=effective>=p.hp+(from?p.shield:0);
    if(fall)a.falls++;
    a.safeAfter=Math.max(a.safeAfter,match.t+(fall?28:4.25));
  }
}

export function updateOpposition(match,dt){
  const p=match.player,a=match.opposition,t=match.t;
  if(!a||!p||p.air||!p.alive||match.mode!=='play'||dt<=0)return;
  if(a.landedAt==null)a.landedAt=t;
  if(a.multiplier>=CAP||p.down||p.hp<58||p.reviving||p.heal>=0||
     t<a.safeAfter||t-p.lastShot<1.75||t-(p.revivedAt??-99)<15||
     a.targets.size<2)return;
  // Elapsed time only limits how quickly earned strength can arrive. A team
  // that hides or gets a high-tier drop gets no increase for either.
  const lead=a.dealt+54*a.downs-1.37*a.taken-196*a.falls-151;
  const earned=clamp01(lead/1250);
  const allowed=smooth((t-a.landedAt-14)/174);
  const goal=1+(CAP-1)*Math.min(allowed,earned);
  // Never lower the scalar or compact a backlog into the next few seconds.
  // The limit is 0.74 percentage points per second, independent of FPS.
  const delta=Math.min(Math.max(0,goal-a.multiplier),.0074*Math.min(dt,.1));
  a.multiplier=Math.min(CAP,a.multiplier+delta);
}

// Draw the personal component once, not per target or on revive. Rejection
// leaves a true truncated Gaussian with no clump at either endpoint.
export function drawSkill(rnd=Math.random) {
  for(;;) {
    const z=Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(Math.PI*2*rnd());
    const k=1+.30*z;
    if(k>=.60&&k<=2)return k;
  }
}

// The two allowances add above the same baseline. 200% + 200% - 100% = 300%.
// Individual differences also matter off-screen. The adaptive component is
// only applied against the human squad, so simulated fights stay comparable.
export function opponentStrength(match,u,target) {
  if(!u.team||!target||target.team===u.team)return 1;
  const bonus=target.team===0?(match.opposition?.multiplier??1)-1:0;
  return Math.min(3,(u.ai?.skill??1)+bonus);
}

// Split between decision speed and aim. No damage, HP or fire-rate bonus.
export function opponentRate(match,u,target){
  return Math.sqrt(opponentStrength(match,u,target));
}
