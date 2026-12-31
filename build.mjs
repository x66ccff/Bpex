// Bundles src/ into a single self-contained index.html (no network needed at runtime).
import * as esbuild from 'esbuild';
import { deflateSync,zstdCompressSync,constants } from 'node:zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');
const dev = process.argv.includes('--dev');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const entry = arg('--entry', 'src/main.js');
const out = arg('--out', 'index.html');

// Store arbitrary bytes in UTF-8 script data. Symbols are weighted by
// their byte cost. The range excludes '<', newlines, bidi controls,
// surrogates, byte order marks and noncharacters. Avoid line normalization
// in both HTML parsers and Git. Decoding writes from the end of the array.
const symbols=[[9,10],[32,60],[61,127],[161,173],[174,0x590],
  [0x900,0x2000],[0x2100,0xd800],[0xe000,0xfdd0],[0xfdf0,0xfe00],[0xff01,0xffef]];
function textModel(){
  let radix=110;
  const cost=lo=>lo<128?1:lo<2048?2:3;
  for(let n=0;n<20;n++){
    radix=symbols.reduce((sum,[lo,hi])=>sum+(hi-lo)/radix**(cost(lo)-1),0);
  }
  // Lower bound is 256 times total. Even immediately after a byte
  // refill the integer state stays well below Number.MAX_SAFE_INTEGER.
  let total=0;
  const rows=symbols.map(([lo,hi])=>{
    const freq=Math.round(2**33/radix**cost(lo));
    const base=total;
    total+=(hi-lo)*freq;
    return [lo,hi,base,freq];
  });
  return {total,rows};
}
const {total,rows}=textModel();
function pack(bytes){
  const floor=total*256;
  let x=floor,i=0;
  const out=[];
  while(i<bytes.length){
    const slot=x%total;
    for(const [lo,hi,base,freq] of rows){
      const v=slot-base;
      if(v>=(hi-lo)*freq)continue;
      out.push(String.fromCharCode(lo+Math.floor(v/freq)));
      x=Math.floor(x/total)*freq+v%freq;
      while(x<floor&&i<bytes.length)x=x*256+bytes[i++];
      break;
    }
  }
  return {data:out.reverse().join(''),state:x};
}
function unpackCells(s,n,ranges,total,x){
  const bytes=new Uint8Array(n);
  for(let i=0;i<s.length;i++){
    const code=s.charCodeAt(i);
    for(const [lo,hi,base,freq] of ranges){
      if(code>=hi)continue;
      while(x>=freq*65536){
        bytes[--n]=x%256;
        x=Math.floor(x/256);
      }
      x=Math.floor(x/freq)*total+base+(code-lo)*freq+x%freq;
      break;
    }
  }
  return bytes;
}
// The decoder is bundled with the game. Neither native Zstd support nor
// a web server is needed on the machine that opens the HTML.
const decoder=dev?'':esbuild.buildSync({
  stdin:{contents:"import {decompress} from 'fzstd';window.__decodeGame=decompress",resolveDir:root},
  write:false,format:'iife',bundle:true,minify:true,
  legalComments:'none',target:'chrome110',
}).outputFiles[0].text;
const inflate=dev?null:deflateSync(decoder,{level:9});
const tapes=['field','squad','score'];
const localTape={name:'offline-tapes',setup(b){
  b.onLoad({filter:/\.ogg$/},({path:filename})=>{
    const id=tapes.indexOf(path.basename(filename,'.ogg'));
    if(id<0)throw Error('Unknown audio tape '+filename);
    return {contents:'export default window.__tapes['+id+']',loader:'js'};
  });
}};

async function build() {
  const t0 = Date.now();
  const res = await esbuild.build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    plugins: dev?[]:[localTape],
    format: 'iife',
    minify: !dev,
    charset: 'utf8',
    sourcemap: false,
    target: ['chrome110', 'firefox115', 'safari16'],
    write: false,
    legalComments: 'none',
    loader: { '.glsl': 'text', '.css': 'text', '.ogg':'base64' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const styles=fs.readFileSync(path.join(root,'src/ui/style.css'),'utf8');
  const css=dev?styles:esbuild.transformSync(styles,{loader:'css',minify:true,charset:'utf8',target:'chrome110'}).code;
  const source=(dev?'':"document.querySelector('style').textContent="+JSON.stringify(css)+";\n")+res.outputFiles[0].text;
  // Ogg/Opus is already compressed. Store the tapes verbatim after the
  // code frame instead of expanding and recompressing Base64 strings.
  const code=dev?null:zstdCompressSync(Buffer.from(source),{
    params:{[constants.ZSTD_c_compressionLevel]:22}
  });
  const audio=dev?[]:tapes.map(name=>fs.readFileSync(path.join(root,'src/audio',name+'.ogg')));
  const compressed=dev?null:Buffer.concat([inflate,code,...audio]);
  const {data,state}=dev?{}:pack(compressed);
  const js = dev ? source.replace(/<\/script/gi, '<\\/script') : `
(async()=>{

  const raw=document.getElementById('bundle');
  const buf=(${unpackCells.toString()})(raw.textContent,${compressed?.length},${JSON.stringify(rows)},${total},${state});
  raw.remove();
  const start=${inflate?.length},offset=start+${code?.length};
  const stream=new Blob([buf.subarray(0,start)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const lib=document.createElement('script');
  lib.textContent=await new Response(stream).text();
  document.body.appendChild(lib);lib.remove();
  let pos=offset;
  window.__tapes=${JSON.stringify(audio.map(x=>x.length))}.map(n=>buf.slice(pos,pos+=n));
  const app=document.createElement('script');
  app.textContent=new TextDecoder().decode(window.__decodeGame(buf.subarray(start,offset)));
  document.body.appendChild(app);
  delete window.__decodeGame;delete window.__tapes;
})();`;
  const loader=dev?js:esbuild.transformSync(js,{minify:true,target:'chrome110'}).code;
  const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
  const notice = '/* ' + ['three','fzstd'].map(pkg=>fs.readFileSync(path.join(root,'node_modules',pkg,'LICENSE'),'utf8')).join('\n') + ' */\n';
  const shell=dev?tpl:tpl.replace('<script>/*__SCRIPT__*/',()=>'<script id="bundle" type="application/octet-stream">'+data+'</script><script>/*__SCRIPT__*/');
  const html = shell.replace('/*__CSS__*/', () => dev?css:'body{background:#0b111c;color:#fff;margin:0}canvas{display:none}').replace('/*__SCRIPT__*/', () => notice + loader);
  const bytes = Buffer.byteLength(html);
  if(!dev && /<(?:link|img|source|iframe|audio|video)\b[^>]*\s(?:href|src)=["'](?:https?:)?\/\//i.test(html))throw Error('External media in offline shell');
  if (!dev && bytes >= 1_000_000) throw new Error(`HTML exceeds 1 MB (${bytes} bytes)`);
  fs.writeFileSync(path.resolve(root, out), html);
  console.log(`built ${out} ${bytes} bytes in ${Date.now() - t0} ms`);
}

await build().catch((e) => { console.error(e.message); if (!watch) process.exit(1); });
if (watch) {
  let timer;
  fs.watch(path.join(root, 'src'), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 120);
  });
  console.log('watching src/ ...');
}
