// Original close-mic effects. Source takes were generated with Sound for BPEX,
// then cut, high-passed and gain matched. A single decoder pass produces
// one-shot buffers. Procedural layers also work alone on browsers lacking Opus.
import encoded from './field.ogg';
import talk from './squad.ogg';
import music from './score.ogg';
import {lines,releaseTime} from './lines.js';
import { clips } from './clips.js';

export const stepTake={sand:'dune',metal:'grate',asphalt:'road',concrete:'slab'};
// Original instrumental takes cut on their downbeats. Decode the banks in
// parallel. The 60ms handles feed the codec across each loop boundary.
export const decodeScore=(context,bank)=>decodeTape(context,bank,music,[
  ['sundown',.10,10],['freefall',10.26,6],['crown',16.42,6.45]
]);
export const decodeFoley=(context,bank)=>decodeTape(context,bank,encoded,clips);
export const decodeLines=(context,bank)=>decodeTape(context,bank,talk,
  lines.flatMap(([who,k,offset,duration,,short,joins])=>{
    const key='com'+who+'_'+k,clip=[key,offset,duration];
    return short?[clip,[key+'s',offset,short,joins]]:[clip];
  }));
// The announcer takes have longer pauses and stressed vowels than the
// team radio. Overlap matched cycles in the original 16 kHz time base.
// Apply from the end so every edit still points at the recorded take.
const airEdits=[
  [2842,849,6070,912,8810,1024,11046,266,13838,526,16678,718,20974,248,25422,560],
  [1182,942,6090,1219,9102,1257,12254,1476,17126,390,19434,595,22926,1110,26830,300],
  [1514,655,5202,834,9494,874,13598,505,14866,276,17590,550,20530,402,23926,320],
  [1890,573,5362,828,9118,600,12626,491,14778,208,17546,623,20858,487]
];
function onAir(raw,sr,list){
  const a=raw.slice(),k=sr/16000,n=Math.round(288*k);
  let length=a.length;
  for(let i=list.length-2;i>=0;i-=2){
    const start=Math.round((list[i]-144)*k),skip=Math.round(list[i+1]*k);
    for(let j=0;j<n;j++){
      const p=start+j;
      a[p]+=(a[p+skip]-a[p])*(.5-.5*Math.cos(Math.PI*j/(n-1)));
    }
    a.copyWithin(start+n,start+n+skip,length);
    length-=skip;
  }
  return a.subarray(0,length);
}

async function decodeTape(context, bank, encoded, clips){
  try{
    const bytes=typeof encoded==='string'?Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)):encoded;
    const tape=await context.decodeAudioData(bytes.buffer);
    const sr=tape.sampleRate,data=tape.getChannelData(0),buffers={};
    for(const [key,offset,duration,joins] of clips){
      const start=Math.round(offset*sr),length=Math.round(duration*sr);
      if(start+length>data.length)return false;
      const raw=data.subarray(start,start+length);
      const edit=key.startsWith('com3_')&&airEdits[Number(key.slice(5))-30];
      const spoken=edit?onAir(raw,sr,edit):raw;
      const n=joins?Math.round(releaseTime(duration,joins)*sr):spoken.length;
      const clip=context.createBuffer(1,n,sr);
      const wave=clip.getChannelData(0);
      wave.set(spoken);
      // The last road take has a hollow pop as the heel unloads. Use
      // the dry toe of the first take under the original rolling heel.
      if(key==='road'&&buffers.road?.length===5){
        const toe=buffers.road[0].getChannelData(0),ahead=Math.round(.016*sr);
        for(let j=Math.floor(.074*sr);j<.162*sr;j++){
          const t=j/sr,w=Math.min(1,(t-.074)*71,(.162-t)*49);
          wave[j]+=(.837*toe[j+ahead]-wave[j])*w;
        }
      }
      // Pair two readings of the same speaker's opening word. The
      // unvoiced lead-in and the gap before the next consonant hide the
      // crossfade. The full and clipped commands keep identical timing.
      if(key==='com1_43'||key==='com1_43s'){
        const source=buffers.com1_42[0].getChannelData(0),offset=Math.round(.023*sr);
        for(let j=0;j<.173*sr;j++){
          const t=j/sr,w=Math.min(1,t*124,(.173-t)*81);
          wave[j]+=(source[j+offset]*.826-wave[j])*w;
        }
      }
      // Retain the soft fricative before the much louder vowel in 手雷.
      if(key==='com2_34')for(let j=0;j<.098*sr;j++)
        wave[j]*=1+2.25*Math.min(1,j/sr*92,(.098-j/sr)*118);
      if(key==='com1_8')for(let j=Math.floor(.356*sr);j<.421*sr;j++){
        // Restore the unvoiced onset of 手 between two similar vowels.
        const t=j/sr;
        wave[j]*=1+2.41*Math.max(0,Math.min(1,(t-.356)*91,(.421-t)*104));
      }
      if(joins)closeVowel(wave,sr,length,joins);
      for(let i=0;i<30;i++){
        wave[i]*=i/30;wave[n-1-i]*=i/30;
      }
      (buffers[key]||=[]).push(clip);
    }
    Object.assign(bank,buffers);
    return true;
  }catch{return false}
}

// A clipped call would end on an upward, mid-sentence vowel. Hold the
// speaker's own waveform through the release without repitching the line.
function closeVowel(wave,sr,length,joins){
  const width=Math.round(.0095*sr);
  let offset=0;
  for(let i=0;i<joins.length;i+=2){
    const at=length+Math.round(sr*(offset/16000-joins[i]/1000));
    const back=Math.round(sr*joins[i+1]/16000);
    wave.copyWithin(at+width,at-back+width);
    for(let j=0;j<width;j++){
      const p=at+j,f=.5-.5*Math.cos(j/width*Math.PI);
      wave[p]+=(wave[p-back]-wave[p])*f;
    }
    offset+=joins[i+1];
  }
  const tail=Math.round(.129*sr);
  for(let i=0;i<tail;i++)wave[wave.length-1-i]*=Math.sin(i/tail*1.571);
}
