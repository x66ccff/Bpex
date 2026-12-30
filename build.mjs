// Bundles src/ into a single self-contained index.html (no network needed at runtime).
import * as esbuild from 'esbuild';
import { gzipSync } from 'node:zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');
const dev = process.argv.includes('--dev');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const entry = arg('--entry', 'src/main.js');
const out = arg('--out', 'index.html');

async function build() {
  const t0 = Date.now();
  const res = await esbuild.build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: 'iife',
    minify: !dev,
    sourcemap: false,
    target: ['chrome110', 'firefox115', 'safari16'],
    write: false,
    legalComments: 'none',
    loader: { '.glsl': 'text', '.css': 'text', '.ogg':'base64' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const source = res.outputFiles[0].text;
  // Keep --dev readable. Production uses the browser's native offline inflater.
  const data = dev ? '' : gzipSync(source, {level:9}).toString('base64');
  const js = dev ? source.replace(/<\/script/gi, '<\\/script') : `
(async()=>{
  const stream=new Blob([Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0))])
    .stream().pipeThrough(new DecompressionStream('gzip'));
  const app=document.createElement('script');
  app.textContent=await new Response(stream).text();
  document.body.appendChild(app);
})().catch(err=>{
  document.getElementById('ui').textContent='启动失败，请使用支持 DecompressionStream 的新版浏览器。';
  console.error(err);
});`;
  const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  const notice = '/* ' + fs.readFileSync(path.join(root, 'node_modules/three/LICENSE'), 'utf8') + ' */\n';
  const html = tpl.replace('/*__CSS__*/', () => css).replace('/*__SCRIPT__*/', () => notice + js);
  const bytes = Buffer.byteLength(html);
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
