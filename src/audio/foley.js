// Original close-mic effects. Source takes were generated with Sound for BPEX,
// then cut, high-passed and gain matched. A single decoder pass produces
// one-shot buffers. Procedural layers also work alone on browsers lacking Opus.
import encoded from './field.ogg';
import talk from './squad.ogg';
import music from './score.ogg';
import {lines} from './lines.js';
import { clips } from './clips.js';

export const stepTake={sand:'dune',metal:'grate',asphalt:'road',concrete:'slab'};
// Original instrumental takes cut on their downbeats. Decode the banks in
// parallel. The 60ms handles feed the codec across each loop boundary.
export const decodeScore=(context,bank)=>decodeTape(context,bank,music,[
  ['sundown',.10,10],['freefall',10.26,6],['crown',16.42,6.45]
]);
export const decodeFoley=(context,bank)=>decodeTape(context,bank,encoded,clips);
export const decodeLines=(context,bank)=>decodeTape(context,bank,talk,
  lines.map(([who,k,offset,duration])=>['com'+who+'_'+k,offset,duration]));
async function decodeTape(context, bank, encoded, clips){
  try{
    const bytes=typeof encoded==='string'?Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)):encoded;
    const tape=await context.decodeAudioData(bytes.buffer);
    const sr=tape.sampleRate,data=tape.getChannelData(0),buffers={};
    for(const [key,offset,duration] of clips){
      const start=Math.round(offset*sr),length=Math.round(duration*sr);
      if(start+length>data.length)return false;
      const clip=context.createBuffer(1,length,sr);
      const wave=clip.getChannelData(0);
      wave.set(data.subarray(start,start+length));
      for(let i=0;i<30;i++){
        wave[i]*=i/30;wave[length-1-i]*=i/30;
      }
      (buffers[key]||=[]).push(clip);
    }
    Object.assign(bank,buffers);
    return true;
  }catch{return false}
}
