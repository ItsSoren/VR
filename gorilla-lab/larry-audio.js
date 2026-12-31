export const larryClips={
  'larry-step':[.46,53],
  'larry-breath':[1.65,62],
  'larry-hunt':[.92,109],
  'larry-scream':[.83,235],
};
export function larryBuffer(context,clip){
  const [duration,pitch]=larryClips[clip],rate=22050;
  const buffer=context.createBuffer(1,Math.floor(rate*duration),rate);
  const data=buffer.getChannelData(0);
  let seed=91781,noise=0,phase=0;
  const step=clip==='larry-step',scream=clip==='larry-scream';
  for(let i=0;i<data.length;i++){
    const t=i/rate,p=t/duration;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const white=seed/2147483648-1;
    noise+=(white-noise)*(scream?.22:.048);
    phase+=2*Math.PI*pitch*(1-.42*p+.085*Math.sin(t*29))/rate;
    const envelope=Math.min(1,t/(scream?.025:.065),(1-p)*8);
    const voice=Math.sin(phase)*.47+Math.sin(phase*2)*.22+Math.sin(phase*3.01)*.13;
    const heel=Math.exp(-t*25)*Math.sin(t*292)*.8;
    const chain=t>.14?Math.exp(-(t-.14)*11)*(noise*.58+Math.sin(t*1470)*.33):0;
    data[i]=Math.max(-1,Math.min(1,step?(heel+chain)*Math.min(1,t*330):
      (voice*(scream?.62:.25)+noise*(scream?1.25:.58))*envelope*(.67+.28*Math.sin(t*(scream?58:16)))));
  }
  return [buffer];
}
export function createLarryAudio(audio){
  const voices=new Map();
  const profile=(clip,volume,range)=>({clip,volume,range,volumeVariation:.07,rate:1,rateVariation:.04,pitch:0,pitchVariation:55});
  const step=profile('larry-step',.78,17),breath=profile('larry-breath',.28,19);
  const hunt=profile('larry-hunt',.58,23),scream=profile('larry-scream',.75,15);
  const slotsFor=def=>({
    ...def?.sculpt?.audioSlots,
    ...def?.audioSlots,
  });
  // Map entityState (0=patrol, 1=chase, 2=search, 3=caught) -> sculptStates clip index
  // (0=Repos, 1=Patrouille, 2=Poursuite, 3=Contact, 12=Recherche, 14=Alerte sonore).
  const sculptSlotForPose=(pose,isMoving)=>{
    if(Number.isInteger(pose.slot))return pose.slot;
    if(pose.state===3)return 3;
    if(pose.state===1)return 2;
    if(pose.state===2)return 12;
    return isMoving?1:0;
  };
  return {
    reset(){voices.clear();},
    scream(position,volume,definition){
      const clip=slotsFor(definition).attack;
      const base=clip?profile(clip,.82,22):scream;
      audio.playSurface(volume===undefined?base:{...base,volume},position);
    },
    reaction(position,{sound,volume,duration},definition){
      const slots=slotsFor(definition);
      const clip=sound==='growl'?slots.alert:slots.attack;
      const preset=clip?profile(clip,.8,22):(sound==='growl'?hunt:scream);
      audio.playSurface({...preset,volume,duration},position);
    },
    update(poses,definitions,time){
      for(const pose of poses){
        const def=definitions?.find(d=>d.id===pose.id);
        if(!def)continue;
        const slots=slotsFor(def);
        const isLarry=def.look==='larry';
        let state=voices.get(pose.id);
        if(!state){
          state={x:pose.x,z:pose.z,travel:0,nextBreath:time+900,state:-1,clipSlot:-1,nextLoop:0,nextAnim:0,animDuration:1200,firedOnce:false,pending:[]};
          voices.set(pose.id,state);
        }
        const moved=Math.hypot(pose.x-state.x,pose.z-state.z);
        state.x=pose.x;state.z=pose.z;
        if(moved<1)state.travel+=moved;
        const clipSlot=sculptSlotForPose(pose,moved>0.002);
        const clipOpt=def.sculpt?.clipOptions?.[clipSlot]??(pose.state===1?def.sculpt?.clipOptions?.[2]:undefined);
        const tracks=Array.isArray(clipOpt?.soundTracks)&&clipOpt.soundTracks.length
          ?clipOpt.soundTracks
          :(clipOpt?.sound?[{clip:clipOpt.sound,volume:clipOpt.soundVolume??.85,mode:'animation',delay:0}]:[]);
        if(!isLarry&&!slots.idle&&!slots.alert&&!slots.step&&!tracks.length){
          state.state=pose.state;state.clipSlot=clipSlot;continue;
        }
        const trackProfile=t=>({
          ...profile(t.clip,t.volume??.85,28),
          rate:t.rate??1,
          rateVariation:t.rateVariation??.04,
          pitch:t.pitch??0,
          pitchVariation:t.pitchVariation??55,
          volumeVariation:t.volumeVariation??.07,
        });
        // Flush any delayed track cues whose time has arrived.
        if(state.pending.length){
          const remaining=[];
          for(const cue of state.pending){
            if(time>=cue.at)audio.playSurface(trackProfile(cue.track),pose);
            else remaining.push(cue);
          }
          state.pending=remaining;
        }
        const schedule=(track,baseTime)=>{
          const delayMs=Math.max(0,(track.delay??0)*1000);
          if(delayMs<10)audio.playSurface(trackProfile(track),pose);
          else state.pending.push({at:baseTime+delayMs,track});
        };
        const animDurationMs=Math.max(250,((clipOpt?.duration??0)>0?clipOpt.duration:1.2)*1000);
        if(pose.state!==state.state||clipSlot!==state.clipSlot){
          state.pending=[];
          state.firedOnce=false;
          state.animDuration=animDurationMs;
          state.nextAnim=time+animDurationMs;
          state.nextLoop=time+Math.max(1200,animDurationMs);
          if(tracks.length){
            for(const t of tracks){
              if(t.mode==='once'){schedule(t,time);state.firedOnce=true;}
              else if(t.mode==='animation')schedule(t,time);
              else if(t.mode==='loop')audio.playSurface(trackProfile(t),pose);
            }
          }else if(pose.state===1){
            if(slots.alert)audio.playSurface(profile(slots.alert,.78,24),pose);
            else if(isLarry)audio.playSurface(hunt,pose);
          }
        }else if(tracks.length){
          // Retrigger 'animation' tracks every animation cycle!
          if(time>=state.nextAnim){
            state.nextAnim=time+animDurationMs;
            for(const t of tracks)if(t.mode==='animation')schedule(t,time);
          }
          // Retrigger 'loop' tracks continuously without waiting for a state change!
          if(time>=state.nextLoop){
            state.nextLoop=time+Math.max(1200,animDurationMs);
            for(const t of tracks)if(t.mode==='loop')audio.playSurface(trackProfile(t),pose);
          }
        }
        state.state=pose.state;
        state.clipSlot=clipSlot;
        if(pose.state===3)continue;
        const spacing=pose.state===1?.78:1.15;
        if(state.travel>=spacing){
          state.travel%=spacing;
          if(slots.step)audio.playSurface(profile(slots.step,.72,18),pose);
          else if(isLarry)audio.playSurface(step,pose);
        }
        if(time>=state.nextBreath){
          state.nextBreath=time+(pose.state===1?1550:3950);
          if(slots.idle)audio.playSurface(profile(slots.idle,.45,20),pose);
          else if(isLarry)audio.playSurface(breath,pose);
        }
      }
    },
  };
}
