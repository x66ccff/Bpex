import {kitMark} from './feed.js';
import {ORDNANCE} from '../game/defs.js';

// Glyphs use a common 28×22 plate. The drop decides its payload before
// descent and the same manifest is used on the HUD, map and pickup prompt.
const shapes=[
  'M0 -10L10 -6L9 3L0 11L-9 3L-10 -6ZM-6 -4L-5 1L0 6L5 1L6 -4L0 -1Z',
  'M-10 10L-7 6H7L10 10ZM-2 4V0H-6V-4H-2V-8H2V-4H6V0H2V4ZM-8 -10Q-15 -4 -10 3L-8 1Q-12 -4 -6 -8ZM8 -10Q15 -4 10 3L8 1Q12 -4 6 -8Z'
].map(d=>new Path2D(d));
const colors=['#ff5c5d','#ff975a','#8fdfff','#ffcb5b','#ff4351','#54f3c2'];
export function manifest(h,c,x,y,s,wide=false){
  const g=h.g,i=c.kit||1,weapon=ORDNANCE[i],stride=wide?104:33;
  const types=c.salvaged?[1,1+i]:[0,1,1+i,5],w=stride*types.length;
  g.save();g.translate(x,y);g.scale(s,s);
  h.slant(-w*.5,-15,w,wide?56:30,'rgba(5,13,21,.923)',5);
  for(let j=0;j<types.length;j++){
    const id=types[j],col=colors[id],xx=(j-(types.length-1)*.5)*stride;
    g.save();g.translate(xx,0);
    if(j)h.rect(-stride*.5,-9,1,wide?43:18,'#405365');
    h.rect(-stride*.43,wide?38:13,stride*.86,2,col);
    if(wide){
      const label=c.salvaged?ORDNANCE[id-1].name+(ORDNANCE[id-1].loose?(i===2?' · 无限':' · 重剑'):' ×'+c.ammo[j]):['红甲','熔芯 ×100',weapon.name+(i===1?' ×100':i===2?' · 无限':' · 重剑'),'便携复活器'][j];
      h.text(label,0,24,13.5,'#f1f5ff','center',750);
      g.scale(1.22,1.22);
    }
    if(id&&id<5)kitMark(g,id+1,0,0,wide?1:.628,col,wide?1:1.36);
    else{g.fillStyle=col;g.fill(shapes[id?1:0],'evenodd')}
    g.restore();
  }
  g.restore();
}
