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

// basE91 inside a single-quoted raw script. Excluding the quote, backslash
// and '<' prevents escapes and HTML parser end tags, even across byte pairs.
const alphabet=Array.from({length:94},(_,i)=>String.fromCharCode(33+i))
  .filter(ch=>![39,60,92].includes(ch.charCodeAt(0))).join('');
function pack(bytes) {
  let acc=0,bits=0,out='';
  for(const byte of bytes){
    acc|=byte<<bits; bits+=8;
    if(bits>13){
      let value=acc&8191, width=13;
      if(value<=88){value=acc&16383;width=14}
      acc>>>=width;bits-=width;
      out+=alphabet[value%91]+alphabet[Math.floor(value/91)];
    }
  }
  if(bits){
    out+=alphabet[acc%91];
    if(bits>7||acc>90)out+=alphabet[Math.floor(acc/91)];
  }
  return out;
}

// The decoder is bundled with the game. Neither native Zstd support nor
// a web server is needed on the machine that opens the HTML.
const decoder=dev?'':esbuild.buildSync({
  stdin:{contents:"import {decompress} from 'fzstd';export default decompress",resolveDir:root},
  write:false,format:'iife',globalName:'unpack',bundle:true,minify:true,
  legalComments:'none',target:'chrome110',
}).outputFiles[0].text;
const tapes=['field','squad'];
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
  const a='${alphabet}',s='${data}',tab=new Uint8Array(128),buf=new Uint8Array(${compressed?.length});
  for(let i=0;i<91;i++)tab[a.charCodeAt(i)]=i;
  let b=0,n=0,j=0;
  for(let i=0;i<s.length;i+=2){
    const v=tab[s.charCodeAt(i)]+(i+1<s.length?91*tab[s.charCodeAt(i+1)]:0);
    b|=v<<n;n+=(v&8191)>88?13:14;
    while(n>=8&&j<buf.length){buf[j++]=b&255;b>>>=8;n-=8}
  }
  const offset=${code?.length};
  window.__tapes=[buf.slice(offset,offset+${audio[0]?.length}),buf.slice(offset+${audio[0]?.length})];
  const app=document.createElement('script');
  app.textContent=new TextDecoder().decode(unpack.default(buf.subarray(0,offset)));
  document.body.appendChild(app);
  delete window.__tapes;
})();`;
  const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
  const notice = '/* ' + ['three','fzstd'].map(pkg=>fs.readFileSync(path.join(root,'node_modules',pkg,'LICENSE'),'utf8')).join('\n') + ' */\n';
  const html = tpl.replace('/*__CSS__*/', () => dev?css:'body{background:#0b111c;color:#fff;margin:0}canvas{display:none}').replace('/*__SCRIPT__*/', () => notice + js);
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
