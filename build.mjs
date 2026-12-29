// Bundles src/ into a single self-contained index.html (no network needed at runtime).
import * as esbuild from 'esbuild';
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
    loader: { '.glsl': 'text', '.css': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  let js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
  const notice = '/* Three.js — MIT License — Copyright © 2010-2025 three.js authors */\n';
  const html = tpl.replace('/*__CSS__*/', () => css).replace('/*__SCRIPT__*/', () => notice + js);
  fs.writeFileSync(path.join(root, out), html);
  console.log(`built ${out} ${(html.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms`);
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
