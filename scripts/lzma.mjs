import lzma from 'lzma-purejs';

// Build-only encoder. The .lzma container header is unnecessary here.
// The known output length is part of the loader and the model is fixed.
export function encode(source){
  const file=lzma.compressFile(source,null,{lc:4,lp:0,pb:0,d:21,fb:92});
  return Buffer.from(file).subarray(13);
}

// Raw LZMA1. A fixed model (lp=0, pb=0, lc=4) and known length
// let the browser decode straight into the final typed array.
export function decode(src,size){
  const out=new Uint8Array(size);
  const model=n=>new Uint16Array(n).fill(1024);
  const isMatch=model(12),repeat=model(12),g0=model(12),g1=model(12),g2=model(12),single=model(12);
  const literals=model(16*768),lengths=model(274),copies=model(274);
  const slots=model(256),dist=model(114),align=model(16);
  let range=4294967295,code=0,i=0;
  while(i<5)code=code*256+src[i++];
  function bit(m,k){
    const p=m?m[k]:1024;
    const split=m?(range>>>11)*p:range>>>1;
    const b=+(code>=split);
    if(b){code-=split;range=m?range-split:split}
    else range=split;
    if(m)m[k]=b?p-(p>>>5):p+((2048-p)>>>5);
    if(range<16777216){range*=256;code=code*256+src[i++]}
    return b;
  }
  function tree(m,base,n){
    let v=1;
    for(let j=0;j<n;j++)v=v*2+bit(m,base+v);
    return v-(1<<n);
  }
  function reverse(m,base,n){
    let v=1,r=0;
    for(let j=0;j<n;j++){
      const b=bit(m,base+v);v=v*2+b;r+=b<<j;
    }
    return r;
  }
  const length=m=>bit(m,0)?bit(m,1)?18+tree(m,18,8):10+tree(m,10,3):2+tree(m,2,3);
  let a=0,b=0,c=0,d=0,s=0,pos=0;
  while(pos<size){
    if(!bit(isMatch,s)){
      const base=(out[pos-1]>>4)*768;
      let v=1;
      if(s>=7){
        let match=out[pos-a-1];
        do{
          const j=(match>>7)&1;
          match*=2;
          const k=bit(literals,base+256+(j<<8)+v);
          v=v*2+k;
          if(j!==k)break;
        }while(v<256)
      }
      while(v<256)v=v*2+bit(literals,base+v);
      out[pos++]=v;
      s=s<4?0:s<10?s-3:s-6;
      continue;
    }
    let n=1;
    if(bit(repeat,s)){
      if(!bit(g0,s)){
        if(!bit(single,s)){
          s=s<7?9:11;out[pos]=out[pos-a-1];pos++;continue;
        }
      }else{
        let h;
        if(!bit(g1,s))h=b;
        else{
          if(!bit(g2,s))h=c;
          else{h=d;d=c}
          c=b;
        }
        b=a;a=h;
      }
      n=length(copies);s=s<7?8:11;
    }else{
      d=c;c=b;b=a;
      n=length(lengths);s=s<7?7:10;
      const slot=tree(slots,Math.min(3,n-2)*64,6);
      a=slot;
      if(slot>=4){
        const j=(slot>>1)-1;
        a=(2+(slot&1))*(2**j);
        if(slot<14)a+=reverse(dist,a-slot-1,j);
        else a+=tree(null,0,j-4)*16+reverse(align,0,4);
      }
    }
    if(a>=pos||pos+n>size)throw Error('Invalid LZMA distance or length');
    while(n-->0){out[pos]=out[pos-a-1];pos++}
  }
  return out;
}
