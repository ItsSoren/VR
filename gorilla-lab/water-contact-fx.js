import {BufferAttribute,BufferGeometry,Color,DataTexture,DynamicDrawUsage,LinearFilter,Points,PointsMaterial} from 'three';

const capacity=96;
const profiles={
  pool:{frequency:2200,duration:.22,rate:1.15,lift:1},
  stream:{frequency:3200,duration:.13,rate:1.5,lift:.76},
  heavy:{frequency:1300,duration:.34,rate:.8,lift:1.25},
};
const white=new Color('#e5faff');
const splashSampleRate=16000;

function makeSplashSamples(){
  const samples=new Float32Array(splashSampleRate/2);
  for(let i=0;i<samples.length;i++){
    const progress=i/samples.length;
    const modulation=.58+.42*Math.sin(progress*94+Math.sin(progress*63));
    samples[i]=(Math.random()*2-1)*modulation;
  }
  return samples;
}

const splashSamples=makeSplashSamples();

function dropletImage(){
  const size=16,rgba=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const distance=Math.hypot((x+.5)/size-.5,(y+.5)/size-.5);
    const offset=(y*size+x)*4;
    rgba[offset]=rgba[offset+1]=rgba[offset+2]=255;
    rgba[offset+3]=255*Math.max(0,Math.min(1,(.5-distance)*6));
  }
  const image=new DataTexture(rgba,size,size);
  image.magFilter=image.minFilter=LinearFilter;
  image.needsUpdate=true;
  return image;
}

export function createWaterContactFx(scene,getAudioContext){
  const positions=new Float32Array(capacity*3),colors=new Float32Array(capacity*3);
  const droplets=Array.from({length:capacity},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,life:0,r:0,g:0,b:0}));
  const geometry=new BufferGeometry();
  const positionAttribute=new BufferAttribute(positions,3).setUsage(DynamicDrawUsage);
  const colorAttribute=new BufferAttribute(colors,3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position',positionAttribute);
  geometry.setAttribute('color',colorAttribute);
  geometry.setDrawRange(0,0);
  const points=new Points(geometry,new PointsMaterial({
    map:dropletImage(),size:.043,vertexColors:true,transparent:true,opacity:.8,depthWrite:false,
  }));
  points.frustumCulled=false;
  points.visible=false;
  scene.add(points);

  const namedSources=new Map(),tint=new Color();
  let objectSources=new WeakMap(),active=0,lastSound=-Infinity,noiseContext,noise;

  function prepareAudio(){
    const context=getAudioContext();
    if(!context||context===noiseContext)return;
    const buffer=context.createBuffer(1,splashSamples.length,splashSampleRate);
    buffer.getChannelData(0).set(splashSamples);
    noise=buffer;
    noiseContext=context;
  }

  function splashSound(profile,volume,time,distanceSquared){
    const context=getAudioContext();
    if(context?.state!=='running'||time-lastSound<.065||volume<=0)return;
    lastSound=time;
    prepareAudio();
    const now=context.currentTime,source=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain();
    source.buffer=noise;
    source.playbackRate.value=profile.rate;
    filter.type='lowpass';filter.frequency.value=profile.frequency;
    filter.frequency.exponentialRampToValueAtTime(profile.frequency*.38,now+profile.duration);
    gain.gain.setValueAtTime(.001,now);
    gain.gain.linearRampToValueAtTime(.45*volume/(1+distanceSquared*.1),now+.016);
    gain.gain.exponentialRampToValueAtTime(.001,now+profile.duration);
    source.connect(filter).connect(gain).connect(context.destination);
    source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
    source.start(now);source.stop(now+profile.duration);
  }

  function contact(source,volume,x,surface,z,speed,time,listener){
    const sources=typeof source==='object'&&source!==null?objectSources:namedSources;
    let state=sources.get(source);
    if(!state){
      if(!volume)return false;
      state={volume:null,last:-Infinity};
      sources.set(source,state);
    }
    const entered=volume&&state.volume!==volume;
    state.volume=volume;
    if(!entered||time-state.last<.18||!Number.isFinite(surface)||!(speed>.17))return false;
    const distanceSquared=listener?(listener.x-x)**2+(listener.y-surface)**2+(listener.z-z)**2:0;
    if(distanceSquared>24**2)return false;
    const {contactSound='pool',contactVolume=.6,contactParticles=.8,color='#3693a8'}=volume.config;
    const profile=profiles[contactSound];
    if(!contactParticles&&(!profile||!contactVolume))return false;
    state.last=time;
    const impact=Math.min(1,Math.max(.15,speed/4));
    if(profile)splashSound(profile,impact*contactVolume,time,distanceSquared);
    const amount=Math.min(capacity-active,Math.round((4+12*impact)*contactParticles));
    if(amount){
      tint.set(color).lerp(white,.72);
      for(let i=0;i<amount;i++){
        const drop=droplets[active++],angle=Math.random()*Math.PI*2;
        const scatter=(.4+Math.random()*1.7)*(.5+impact);
        drop.x=x;drop.y=surface+.02;drop.z=z;
        drop.vx=Math.cos(angle)*scatter;drop.vz=Math.sin(angle)*scatter;
        drop.vy=(1.25+Math.random()*2.2)*(.54+impact)*(profile?.lift??1);
        drop.life=.23+Math.random()*.38;
        drop.r=tint.r;drop.g=tint.g;drop.b=tint.b;
      }
    }
    return true;
  }

  function update(dt){
    if(!active&&!points.visible)return;
    for(let i=0;i<active;){
      const drop=droplets[i];
      drop.life-=dt;
      if(drop.life<=0){
        droplets[i]=droplets[--active];
        droplets[active]=drop;
        continue;
      }
      drop.vy-=9.81*dt;
      drop.x+=drop.vx*dt;drop.y+=drop.vy*dt;drop.z+=drop.vz*dt;
      const offset=i*3;
      positions[offset]=drop.x;positions[offset+1]=drop.y;positions[offset+2]=drop.z;
      colors[offset]=drop.r;colors[offset+1]=drop.g;colors[offset+2]=drop.b;
      i++;
    }
    geometry.setDrawRange(0,active);
    points.visible=active>0;
    positionAttribute.needsUpdate=colorAttribute.needsUpdate=true;
  }

  function reset(){
    namedSources.clear();
    objectSources=new WeakMap();
    active=0;lastSound=-Infinity;
    geometry.setDrawRange(0,0);points.visible=false;
  }
  return {contact,update,reset,prepareAudio};
}
