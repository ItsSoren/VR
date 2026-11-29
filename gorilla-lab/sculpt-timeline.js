import {MathUtils} from 'three';

export const minKeyGap=.08;
export const maxKeyGap=120;

export function clipDuration(frames){return frames.reduce((time,frame)=>time+frame.duration,0);}

export function keyTimes(frames){
  let time=0;
  return frames.map(frame=>{const at=time;time+=frame.duration;return at;});
}

export function sampleSculptClip(frames,time,loop=true,channel='pose'){
  if(!frames.length)return null;
  const duration=clipDuration(frames);
  let elapsed=loop?Math.max(0,time)%duration:MathUtils.clamp(time,0,duration);
  for(const [i,frame] of frames.entries()){
    if(elapsed>=frame.duration&&i<frames.length-1){elapsed-=frame.duration;continue;}
    const next=frames[loop?(i+1)%frames.length:Math.min(i+1,frames.length-1)];
    const closing=loop&&i===frames.length-1;
    const hold=Math.min(frame.hold??0,closing?Math.max(0,frame.duration-minKeyGap):frame.duration);
    const progress=hold===frame.duration?0:MathUtils.clamp((elapsed-hold)/(frame.duration-hold),0,1);
    const t=frame.curve==='step'&&!closing?0:frame.curve==='linear'?progress:MathUtils.smoothstep(progress,0,1);
    if(channel==='offsets'&&!frame.offsets&&!next.offsets)return null;
    return frame.pose.map((angles,j)=>angles.map((_,axis)=>
      MathUtils.lerp(frame[channel]?.[j]?.[axis]??0,next[channel]?.[j]?.[axis]??0,t)));
  }
  return null;
}

function retime(timed,end){
  timed.sort((a,b)=>a.time-b.time);
  // A clip always starts on its first key.
  timed[0].time=0;
  for(let i=1;i<timed.length;i++)timed[i].time=Math.max(timed[i].time,timed[i-1].time+minKeyGap);
  return timed.map(({key,time},i)=>{
    const duration=MathUtils.clamp((timed[i+1]?.time??end)-time,minKeyGap,maxKeyGap);
    return {...key,duration,...(key.hold?{hold:Math.min(key.hold,duration)}:{})};
  });
}

export function moveSculptKey(frames,index,time){
  const times=keyTimes(frames),key=frames[index];
  if(!key||index===0||frames.length<2||!Number.isFinite(time))return {frames,index};
  const end=clipDuration(frames);
  const otherTimes=times.filter((_,i)=>i!==index);
  const at=availableKeyTime(otherTimes,end,time);
  if(at===undefined)return {frames,index};
  const timed=frames.map((key,i)=>({key,time:i===index?at:times[i]}));
  const next=retime(timed,end);
  return {frames:next,index:timed.findIndex(entry=>entry.key===key)};
}

function availableKeyTime(times,end,time){
  let best,distance=Infinity;
  times.forEach((previous,i)=>{
    const low=previous+minKeyGap,high=(times[i+1]??end)-minKeyGap;
    if(low-high>1e-8)return;
    const at=MathUtils.clamp(time,low,Math.max(low,high));
    if(Math.abs(time-at)<distance){best=at;distance=Math.abs(time-at);}
  });
  return best;
}

export function resizeSculptClip(frames,duration){
  if(!frames.length||!Number.isFinite(duration))return frames;
  const times=keyTimes(frames);
  return retime(frames.map((key,i)=>({key,time:times[i]})),
    MathUtils.clamp(duration,times.at(-1)+minKeyGap,maxKeyGap));
}

export function fitSculptPreset(frames,duration){
  const kept=frames.slice(0,Math.max(1,Math.floor((duration+1e-8)/minKeyGap)));
  const extra=duration-kept.length*minKeyGap,total=clipDuration(kept);
  return kept.map(frame=>({...frame,duration:minKeyGap+extra*frame.duration/total}));
}

export function removeSculptKey(frames,index){
  const times=keyTimes(frames);
  const timed=frames.map((key,i)=>({key,time:times[i]})).filter((_,i)=>i!==index);
  if(!timed.length)return [];
  if(index===0)timed[0].time=0;
  return retime(timed,clipDuration(frames));
}

export function insertSculptKey(frames,time,key,duration=key.duration){
  if(!frames.length)return {frames:[{...key,duration}],index:0};
  const times=keyTimes(frames),end=clipDuration(frames);
  const existing=times.findIndex(t=>Math.abs(t-time)<.04);
  if(existing>=0){
    return {frames:frames.map((entry,i)=>i===existing?{...entry,pose:key.pose,offsets:key.offsets}:entry),index:existing};
  }
  const at=availableKeyTime(times,end,time);
  if(at===undefined)return {frames,index:-1};
  const timed=frames.map((key,i)=>({key,time:times[i]}));
  timed.push({key,time:at});
  const next=retime(timed,end);
  return {frames:next,index:timed.findIndex(entry=>entry.key===key)};
}
