import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {encode,decode} from '../../scripts/lzma.mjs';

test('embedded decoder handles literals, overlapping copies and long distances',()=>{
  const words=Buffer.from('风暴前沿 · BPEX 🛡️  '.repeat(79));
  const all=Buffer.from(Array.from({length:256},(_,i)=>i));
  const source=Buffer.concat([all,words,Buffer.alloc(67777,91),words,all]);
  assert.deepEqual(Buffer.from(decode(encode(source),source.length)),source);
});

test('the built HTML unpacks the game and all local audio without a network',()=>{
  const read=name=>readFileSync(new URL('../../'+name,import.meta.url));
  const page=read('index.html');
  assert.ok(page.length<1_000_000,`index.html is ${page.length} bytes`);
  const parts=page.toString('utf8').split(/<script[^>]*>|<\/script>/i);
  assert.equal(parts.length,5,'expected one data block and one loader');
  const raw={textContent:parts[1],remove(){this.removed=true}};
  let main='',audio;
  // Intercept insertion of the game so this test needs no WebGL or speakers.
  const window={};
  const document={
    getElementById:id=>id==='bundle'?raw:null,
    createElement:type=>{assert.equal(type,'script');return {}},
    body:{appendChild:app=>{main=app.textContent;audio=window.__tapes}}
  };
  runInNewContext(parts[3],{window,document,TextDecoder,Uint8Array,Float64Array,Uint32Array});
  assert.equal(raw.removed,true);
  assert.ok(main.startsWith("document.querySelector('style')"));
  assert.match(main,/BPEX/i);
  assert.ok(!main.includes('\ufffd'));
  assert.equal(window.__tapes,undefined);
  const names=['field','squad','score'];
  assert.equal(audio.length,names.length);
  names.forEach((name,i)=>{
    assert.ok(read('src/audio/'+name+'.ogg').equals(audio[i]),name);
  });
});
