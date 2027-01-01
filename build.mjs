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

// Group the page tables and the first two bytes of each Ogg segment.
// These repeat at audio packet boundaries. The rest is already compressed.
// The same walk writes each page table before reading its segment lengths
// at startup. No samples are decoded or re-encoded by the packer.
function walkOgg(file, move) {
  let i=0;
  const take=(lane,n)=>{
    move(lane,file.subarray(i,i+n));
    i+=n;
  };
  while(i<file.length){
    take(0,27);
    const table=i, count=file[i-1];
    take(0,count);
    for(let j=0;j<count;j++){
      const n=file[table+j];
      if(n)take(1,1);
      if(n>1)take(2,1);
      if(n>2)take(3,n-2);
    }
  }
}
function splitTapes(files){
  const lanes=[[],[],[],[]];
  for(const file of files)walkOgg(file,(i,chunk)=>lanes[i].push(chunk));
  return lanes.map(chunks=>Buffer.concat(chunks));
}

// Build only the interactive renderer. BPEX never exports a three.js
// scene or opens XR sessions. Keep the stock library untouched on disk.

// The deployed materials never set these features. Discard a complete
// conditional only when the entire test is known. Leave compound tests,
// #elif and all runtime lighting, skinning and shadow choices to WebGL.
function shaders(src){
  const disabled=/^USE_(?:ALPHAHASH|ALPHAMAP|AOMAP|ANISOTROPY\w*|BATCHING\w*|BUMPMAP|CLEARCOAT_\w*MAP|CLEARCOATMAP|DIFFUSE_ROUGHNESS\w*|DISPERSION|DISPLACEMENTMAP|GRADIENTMAP|IRIDESCENCE\w*|LIGHTMAP|LOGARITHMIC_DEPTH_BUFFER|MORPH\w*|RETROREFLECTION\w*|SHEEN\w*|SPECULAR_\w*MAP|THICKNESSMAP|TRANSMISSION\w*)$/;
  const stack=[],out=[];
  for(const line of src.split('\n')){
    const start=line.match(/^#(?:ifdef|ifndef|if)\s+(.+)/);
    if(start){
      const key=start[1].trim().replace(/^defined\(\s*(\w+)\s*\)$/,'$1');
      const off=!line.startsWith('#ifndef')&&(disabled.test(key)||/^(?:NUM_RECT_AREA_LIGHTS|NUM_LIGHT_PROBE_GRIDS|NUM_SUN_LIGHTS|NUM_SUN_LIGHT_SHADOWS)\s*>\s*0$/.test(key));
      stack.push({off,at:out.length});
    }else if(line.startsWith('#elif')&&stack.length)stack.at(-1).off=false;
    else if(line.startsWith('#else')&&stack.length)stack.at(-1).alt=out.length+1;
    else if(line.startsWith('#endif')&&stack.length){
      const test=stack.pop();
      if(test.off){
        const alt=test.alt?out.slice(test.alt):[];
        out.length=test.at;
        out.push(...alt);
        continue;
      }
    }
    out.push(line);
  }
  return out.join('\n');
}
let used;
const gameRenderer={name:'game-renderer',setup(b){
  b.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.(?:core|module)\.js$/},({path:file})=>{
    let contents=fs.readFileSync(file,'utf8');
    if(file.endsWith('.core.js')){
      // Trim unreferenced public helpers from the built-in math and
      // geometry classes only. Any future direct use preserves the method.
      if(used)contents=contents.replace(/^class (Vector[234]|Matrix[34]|Euler|Quaternion|Color|CurvePath|Layers|Triangle|Box[23]|Object3D|Sphere|BufferAttribute|BufferGeometry|Texture|Plane|Ray|Line3|SkinnedMesh|InstancedMesh|PerspectiveCamera|OrthographicCamera)\b[\s\S]*?^\}\r?$/gm,block=>
        block.replace(/^\t(?:static )?(\w+)\(.*\) \{\r?\n[\s\S]*?^\t\}\r?$/gm,(s,key)=>used.has(key)?s:''));
      // All ray queries go through world/collision or game/hitbody.
      // Scene export is unused. Keep value/texture serialization because
      // materials copy their userData through JSON when cloned.
      contents=contents.replace(/^class (\w+)\b[\s\S]*?^\}\r?$/gm,(block,name)=>
        /^(Texture|TextureSource|Color|Quaternion)$/.test(name)?block:
        block.replace(/^(\t+)(?:static )?(?:toJSON|fromJSON|raycast|_computeIntersections)\(.*\) \{\r?\n[\s\S]*?^\1\}\r?$/gm,''));
    }else {
      // Keep the depth, shadow-casting, environment and main passes.
      // BPEX draws opaque geometry with basic, standard and physical
      // materials. All special effects use their own ShaderMaterial.
      const unused=new Set();
      for(const m of contents.matchAll(/^\s*(?:linedashed|meshlambert|meshmatcap|meshnormal|meshphong|meshtoon|points|sprite|shadow)_(?:vert|frag): (\w+(?:\$\w+)?),?$/gm))unused.add(m[1]);
      contents=contents.replace(/^(?:const|var) ([\w$]+) = (".*");\r?$/gm,(line,name,gl)=>
        unused.has(name)||/^(?:alphahash|alphamap|aomap|batching|iridescence|bumpmap|clipping_planes|displacementmap|gradientmap|logdepthbuf|map_particle|morphinstance|morphcolor|morphnormal|morphtarget|transmission)_/.test(name)?
        'var '+name+' = "";':gl.includes('#if')?line.replace(gl,()=>JSON.stringify(shaders(JSON.parse(gl)))):line);
      // Keep public renderer methods used by the game or Three itself.
      // Only match standalone methods of the WebGLRenderer constructor.
      if(used)contents=contents.replace(/^\t\tthis\.(\w+) = (?:async )?function \(.*\) \{\r?\n[\s\S]*?^\t\t\};\r?$/gm,
        (method,name)=>used.has(name)?method:'');
      // The shipped scene uses skeleton animation, ordinary ShaderMaterial
      // uniforms and procedurally painted 2D canvas/data textures. Keep the
      // full upstream feature set in --dev and fail loudly on new input types.
      contents=contents.replace('new WebGLMorphtargets( _gl, capabilities, textures )',
        '{update(){throw Error("morph targets disabled")}}')
        .replace('new WebGLUniformsGroups( _gl, info, capabilities, state )',
        '{dispose(){},update(){throw Error("uniform blocks disabled")}}')
        .replace(/^\t\t\/\/ S3TC\r?\n[\s\S]*?(?=^\t\tif \( p === UnsignedInt248Type \))/m,'')
        .replace(/^\t\t\t\} else if \( texture.isCompressedTexture \) \{[\s\S]*?(?=^\t\t\t\} else if \( texture.isFramebufferTexture \))/m,
          '\t\t\t} else if (texture.isCompressedTexture || texture.isDataArrayTexture || texture.isData3DTexture) {\n\t\t\t\tthrow Error("unsupported game texture");\n');
      contents=contents.replace('new WebXRManager( _this, _gl )',
        '{enabled:false,isPresenting:false,addEventListener(){},removeEventListener(){},setAnimationLoop(){},getEnvironmentBlendMode(){},dispose(){}}');
    }
    return {contents,loader:'js'};
  });
}};

async function build() {
  const t0 = Date.now();
  const config={
    entryPoints: [path.join(root, entry)],
    bundle: true,
    plugins: dev?[]:[localTape,gameRenderer],
    format: 'iife',
    minify: !dev,
    charset: 'utf8',
    sourcemap: false,
    target: ['chrome110', 'firefox115', 'safari16'],
    write: false,
    legalComments: 'none',
    loader: { '.glsl': 'text', '.css': 'text', '.ogg':'base64' },
    define: { 'process.env.NODE_ENV': '"production"' },
  };
  used=null;
  let res=await esbuild.build(config);
  if(!dev){
    for(let pass=0;pass<2;pass++){
      used=new Set(['constructor','toString','valueOf','toJSON','fromJSON','then']);
      for(const m of res.outputFiles[0].text.matchAll(/[.'"`](\w+)/g))used.add(m[1]);
      res=await esbuild.build(config);
    }
  }
  const styles=fs.readFileSync(path.join(root,'src/ui/style.css'),'utf8');
  const css=dev?styles:esbuild.transformSync(styles,{loader:'css',minify:true,charset:'utf8',target:'chrome110'}).code;
  const source=(dev?'':"document.querySelector('style').textContent="+JSON.stringify(css)+";\n")+res.outputFiles[0].text;
  const audio=dev?[]:tapes.map(name=>fs.readFileSync(path.join(root,'src/audio',name+'.ogg')));
  const [pages,toc,hints,payload]=splitTapes(audio);
  const script=Buffer.from(source);
  const code=dev?null:zstdCompressSync(Buffer.concat([script,pages,toc,hints]),{
    params:{[constants.ZSTD_c_compressionLevel]:22}
  });
  const compressed=dev?null:Buffer.concat([inflate,code,payload]);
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
  const unpacked=window.__decodeGame(buf.subarray(start,offset));
  const origin=${script.length},toc=origin+${pages.length};
  const pos=[origin,toc,toc+${toc.length},offset];
  const walk=${walkOgg.toString()};
  window.__tapes=${JSON.stringify(audio.map(x=>x.length))}.map(n=>{
    const tape=new Uint8Array(n);
    walk(tape,(lane,chunk)=>{
      const src=lane===3?buf:unpacked;
      const prev=pos[lane];
      pos[lane]+=chunk.length;
      chunk.set(src.subarray(prev,pos[lane]));
    });
    return tape;
  });
  const app=document.createElement('script');
  app.textContent=new TextDecoder().decode(unpacked.subarray(0,origin));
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
