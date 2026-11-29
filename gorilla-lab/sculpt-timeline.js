import {MathUtils} from 'three';

export const minKeyGap=.08;
export const maxKeyGap=30;

export function clipDuration(frames){return frames.reduce((time,frame)=>time+frame.duration,0);}

export function keyTimes(frames){
  let time=0;
  return frames.map(frame=>{const at=time;time+=frame.duration;return at;});
}

export function sampleSculptClip(frames,time,loop=true){
  if(!frames.length)return null;
  const duration=clipDuration(frames);
  let elapsed=loop?Math.max(0,time)%duration:MathUtils.clamp(time,0,duration);
  for(const [i,frame] of frames.entries()){
    if(elapsed>=frame.duration&&i<frames.length-1){elapsed-=frame.duration;continue;}
    const next=frames[loop?(i+1)%frames.length:Math.min(i+1,frames.length-1)];
    const hold=Math.min(frame.hold??0,frame.duration);
    const progress=hold===frame.duration?0:MathUtils.clamp((elapsed-hold)/(frame.duration-hold),0,1);
    const t=frame.curve==='step'?0:frame.curve==='linear'?progress:MathUtils.smoothstep(progress,0,1);
    return frame.pose.map((angles,j)=>angles.map((a,axis)=>MathUtils.lerp(a,next.pose[j]?.[axis]??0,t)));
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
  if(!key||frames.length<2||!Number.isFinite(time))return {frames,index};
  const end=clipDuration(frames);
  const timed=frames.map((key,i)=>({key,time:i===index?MathUtils.clamp(time,0,end-minKeyGap):times[i]}));
  const next=retime(timed,end);
  return {frames:next,index:timed.findIndex(entry=>entry.key===key)};
}

export function insertSculptKey(frames,time,key){
  if(!frames.length)return {frames:[key],index:0};
  const times=keyTimes(frames),end=clipDuration(frames);
  const existing=times.findIndex(t=>Math.abs(t-time)<.04);
  if(existing>=0){
    return {frames:frames.map((entry,i)=>i===existing?{...entry,pose:key.pose}:entry),index:existing};
  }
  const timed=frames.map((key,i)=>({key,time:times[i]}));
  timed.push({key,time:MathUtils.clamp(time,minKeyGap,end)});
  const next=retime(timed,time>=end?end+key.duration:end);
  return {frames:next,index:timed.findIndex(entry=>entry.key===key)};
}
