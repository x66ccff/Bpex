import {ORDNANCE} from '../game/defs.js';

// Glyphs use a common 28×22 plate. The drop decides its payload before
// descent and the same manifest is used on the HUD, map and pickup prompt.
const shapes=[
  'M0 -10L10 -6L9 3L0 11L-9 3L-10 -6ZM-6 -4L-5 1L0 6L5 1L6 -4L0 -1Z',
  'M-13 -4H-7L-5 -7H0L2 -4H12V2H2L0 8H-5L-6 2H-9L-11 6H-14L-12 0ZM3 -2V0H10V-2Z',
  'M-14 -3H-5V-6H2V-3H14V0H3L0 3H-5L-7 7H-10L-9 1H-12L-14 4ZM-2 4H1L3 7H0Z',
  'M-14 -5H-9L-7 -7H4V-5H10V-7H14V1H10V0H4A6.5 6.5 0 1 1 -8 -1L-11 6H-14L-12 0H-14ZM-2 -2A3 3 0 1 0 -2 4A3 3 0 1 0 -2 -2Z',
  'M-9 1L-6 3L7 -9L13 -10L10 -5L-3 6L0 9L-3 10L-6 7L-11 11L-13 9L-9 5L-12 3Z',
  'M-10 10L-7 6H7L10 10ZM-2 4V0H-6V-4H-2V-8H2V-4H6V0H2V4ZM-8 -10Q-15 -4 -10 3L-8 1Q-12 -4 -6 -8ZM8 -10Q15 -4 10 3L8 1Q12 -4 6 -8Z'
].map(d=>new Path2D(d));
const colors=['#ff5c5d','#ff975a','#8fdfff','#ffcb5b','#ff4351','#54f3c2'];
export function manifest(h,c,x,y,s,wide=false){
  const g=h.g,i=c.kit||1,weapon=ORDNANCE[i],stride=wide?104:33;
  const types=[0,1,1+i,5],w=stride*4;
  g.save();g.translate(x,y);g.scale(s,s);
  h.slant(-w*.5,-15,w,wide?56:30,'rgba(5,13,21,.923)',5);
  for(let j=0;j<4;j++){
    const id=types[j],col=colors[id],xx=(j-1.5)*stride;
    g.save();g.translate(xx,0);
    if(j)h.rect(-stride*.5,-9,1,wide?43:18,'#405365');
    h.rect(-stride*.43,wide?38:13,stride*.86,2,col);
    if(wide){
      const label=['红甲','熔芯 ×100',weapon.name+(i===1?' ×100':i===2?' · 无限':' · 重剑'),'便携复活器'][j];
      h.text(label,0,24,13.5,'#f1f5ff','center',750);
      g.scale(1.22,1.22);
    }
    g.fillStyle=col;g.fill(shapes[id],'evenodd');
    g.restore();
  }
  g.restore();
}
