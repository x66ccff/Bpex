// Weapon slots 0–5, followed by frag, fist, finisher and ring.
// Every silhouette shares a 48 by 20 view box, front facing right.
const streak=new Path2D('M-7 4L20 -9L15 -4L-6 6Z');
const marks=[
  'M-23 -5H-14L-12 -3H-9V-6H-6V-9H1V-6H14V-4H22V-1H12V1H4L7 8H1L-2 2H-6L-9 8H-13L-11 1H-16L-23 5ZM5 -4H11V-2H5Z',
  'M-23 1L-13 -3H-10L-9 -5H18V-7H21V-2H8V0H18V3H4V0H-7L-11 3H-14L-21 7Z',
  'M-19 -2H-16V-5H-12V-9H1V-6H-8V-4H2V-6H6V-5H18V-7H22V6H18V5H6V7H2V4H-3L-5 9H-13V3H-16L-18 7H-22ZM6 -3V-1H18V-3ZM6 1V3H18V1Z',
  'M-24 -4H-16V-2H-13V-5H-9V-7H-13V-10H0V-7H-4V-5H1V-3H24V0H2L0 2H-3L-1 8H-7L-9 2H-12L-15 7H-19L-17 1H-20L-24 4ZM7 2H18L15 5H10Z',
  'M-19 -5H-12L-10 -7H-5V-10H2V-7H8V-5H14V-7H18V1H14V0H6A8 8 0 1 1 -10 0L-15 6H-19L-17 0H-19ZM-2 -2A3.6 3.6 0 1 0 -2 5A3.6 3.6 0 1 0 -2 -2Z',
  'M-13 -2L-10 1L10 -8L20 -9L15 -4L-6 5L-4 8L-7 9L-10 6L-18 10L-20 7L-13 3L-16 -1Z',
  'M-5 -10H4L10 -2L8 0L3 -7V-4Q10 0 5 7Q0 12 -6 8Q-12 2 -6 -4H-3V-7H-5ZM-6 1H3V3H-6Z',
  'M-9 -3V-7H-6V-4H-4V-9H-1V-5H1V-8H4V-4H6V-6H9V2L5 6V9H-5V6L-10 2V-1H0L-3 2H0L4 -2H-6Z',
  'M-12 -1L-10 -4L-6 -6H2L6 -2V2L-1 6L-4 10H-15L-10 4ZM-7 -3L-2 1L1 -1L-3 -1L-5 -4ZM7 -4L9 -10L12 -6L19 -8L16 -3L21 0L15 2L16 7L10 4L6 8L7 3L12 0Z',
  'M-10 0A10 10 0 1 1 10 0A10 10 0 1 1 -10 0M-7 0A7 7 0 1 1 7 0A7 7 0 1 1 -7 0M0 -6L-4 1H-1L-2 6L4 -1H1Z',
  'M-7 -7L0 -3L7 -7V-3L0 1L-7 -3ZM-7 0L0 4L7 0V4L0 8L-7 4Z',
  'M-7 3V-2A7 6 0 0 1 7 -2V3L4 4V7H-4V4ZM-5 -2H-1V1H-5ZM1 -2H5V1H1Z'
].map(d=>new Path2D(d));

export function kitMark(g,id,x,y,s,col,r=1){
  g.save();g.translate(x,y);g.scale(s,s*r);
  g.fillStyle=col;g.fill(marks[id],'evenodd');
  if(id===5){
    g.fillStyle='#ff3541';
    g.fill(streak);
  }
  g.restore();
}

export function feedMark(g,k,x,y,s){
  const down=k.kind==='knock';
  g.save();g.translate(x,y);g.scale(s,s);
  kitMark(g,k.item,0,0,1,k.mine?'#fff6d9':'#edfaff');
  g.translate(k.item===6||k.item===7||k.item===9?22:34,0);
  g.fillStyle=k.mine?'#ffefa9':down?'#ffbc60':'#ff7564';
  g.fill(marks[down?10:11],'evenodd');
  g.restore();
}
