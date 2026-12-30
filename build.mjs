// Bundles src/ into a single self-contained index.html (no network needed at runtime).
import * as esbuild from 'esbuild';
import { zstdCompressSync, constants } from 'node:zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');
const dev = process.argv.includes('--dev');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const entry = arg('--entry', 'src/main.js');
const out = arg('--out', 'index.html');

// UTF-8 raw text. Rank the 4-byte strings of printable 1/2/3-byte
// characters. Spare ranks carry another bit. Avoid HTML '<', controls,
// newlines, surrogate code points and bidirectional formatting marks.
const ranges=[[1,32,60],[1,61,127],[2,0xb0,0x590],[3,0x900,0x2000],[3,0x2100,0xd800]];
const ways=[1];
for(let n=1;n<=4;n++)ways[n]=ranges.reduce((sum,[k,a,b])=>k<=n?sum+(b-a)*ways[n-k]:sum,0);
const cutoff=ways[4]-2**26;
function pack(bytes){
  let bits=0,acc=0,out='';
  function write(){
    const width=26+Number(acc%2**26<cutoff);
    let rank=acc%2**width;
    acc=Math.floor(acc/2**width);bits-=width;
    for(let n=4;n;){
      for(const [k,a,b] of ranges){
        if(k>n)break;
        const step=ways[n-k],size=(b-a)*step;
        if(rank>=size){rank-=size;continue}
        out+=String.fromCharCode(a+Math.floor(rank/step));
        rank%=step;n-=k;break;
      }
    }
  }
  for(const v of bytes){
    acc+=v*2**bits;bits+=8;
    if(bits>=27)write();
  }
  if(bits>0)write();
  return out;
}
function unpackCells(s,len,ranges,ways,cutoff){
  const bytes=new Uint8Array(len);
  let bits=0,acc=0,j=0,rank=0,n=4;
  for(let i=0;i<s.length;i++){
    const code=s.charCodeAt(i);
    for(const [k,a,b] of ranges){
      if(k>n)break;
      const step=ways[n-k];
      if(code>=b){rank+=(b-a)*step;continue}
      rank+=(code-a)*step;n-=k;break;
    }
    if(n)continue;
    acc+=rank*2**bits;
    bits+=26+Number(rank%2**26<cutoff);
    while(bits>=8&&j<len){
      bytes[j++]=acc%256;acc=Math.floor(acc/256);bits-=8;
    }
    n=4;rank=0;
  }
  return bytes;
}

// The decoder is bundled with the game. Neither native Zstd support nor
// a web server is needed on the machine that opens the HTML.
const decoder=dev?'':esbuild.buildSync({
  stdin:{contents:"import {decompress} from 'fzstd';export default decompress",resolveDir:root},
  write:false,format:'iife',globalName:'unpack',bundle:true,minify:true,
  legalComments:'none',target:'chrome110',
}).outputFiles[0].text;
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
    sourcemap: false,
    target: ['chrome110', 'firefox115', 'safari16'],
    write: false,
    legalComments: 'none',
    loader: { '.glsl': 'text', '.css': 'text', '.ogg':'base64' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const css=fs.readFileSync(path.join(root,'src/ui/style.css'),'utf8');
  const source=(dev?'':"document.querySelector('style').textContent="+JSON.stringify(css)+";\n")+res.outputFiles[0].text;
  // Ogg/Opus is already compressed. Store the tapes verbatim after the
  // code frame instead of expanding and recompressing Base64 strings.
  const code=dev?null:zstdCompressSync(Buffer.from(source),{
    params:{[constants.ZSTD_c_compressionLevel]:20}
  });
  const audio=dev?[]:tapes.map(name=>fs.readFileSync(path.join(root,'src/audio',name+'.ogg')));
  const compressed=dev?null:Buffer.concat([code,...audio]);
  const data=dev?'':pack(compressed);
  const js = dev ? source.replace(/<\/script/gi, '<\\/script') : `
(()=>{
  ${decoder}
  const raw=document.getElementById('bundle');
  const buf=(${unpackCells.toString()})(raw.textContent,${compressed?.length},${JSON.stringify(ranges)},${JSON.stringify(ways)},${cutoff});
  raw.remove();
  const offset=${code?.length};
  let pos=offset;
  window.__tapes=${JSON.stringify(audio.map(x=>x.length))}.map(n=>buf.slice(pos,pos+=n));
  const app=document.createElement('script');
  app.textContent=new TextDecoder().decode(unpack.default(buf.subarray(0,offset)));
  document.body.appendChild(app);
  delete window.__tapes;
})();`;
  const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
  const notice = '/* ' + ['three','fzstd'].map(pkg=>fs.readFileSync(path.join(root,'node_modules',pkg,'LICENSE'),'utf8')).join('\n') + ' */\n';
  const shell=dev?tpl:tpl.replace('<script>/*__SCRIPT__*/',()=>'<script id="bundle" type="application/octet-stream">'+data+'</script><script>/*__SCRIPT__*/');
  const html = shell.replace('/*__CSS__*/', () => dev?css:'body{background:#0b111c;color:#fff;margin:0}canvas{display:none}').replace('/*__SCRIPT__*/', () => notice + js);
  const bytes = Buffer.byteLength(html);
  if(!dev && /<(?:link|img|source|iframe|audio|video)\b[^>]*\s(?:href|src)=["'](?:https?:)?\/\//i.test(html))throw Error('External media in offline shell');
  if (!dev && bytes >= 1_000_000) throw new Error(`HTML exceeds 1 MB (${bytes} bytes)`);
  fs.writeFileSync(path.join(root, out), html);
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
