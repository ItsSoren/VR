import {normalizeSculptReactions} from './sculpt-reactions.js';
import {normalizeSculptContacts} from './sculpt-contacts.js';
import {isSoundClip,normalizeSoundAssets} from './map-audio-format.js';
import {minKeyGap,maxKeyGap} from './sculpt-timeline.js';

import {sculptStates,sculptGroups,maxSculptVariants} from './sculpt-motion.js';
export {sculptStates} from './sculpt-motion.js';
export const sculptTextureZones={all:'Tout le corps',head:'Tête',body:'Torse',arms:'Bras',legs:'Jambes'};
export const maxPaintZones=4;
export function sculptTexturePlacement(raw){
  return {
    ...(raw?.projection==='wrap'?{projection:'wrap'}:{}),
    angle:bounded(raw?.angle,-360,360),
    u:bounded(raw?.u,-3,3),
    v:bounded(raw?.v,-3,3),
    ...(Number.isFinite(raw?.stretchU)&&raw.stretchU!==1?{stretchU:bounded(raw.stretchU,.01,16)}:{}),
    ...(Number.isFinite(raw?.stretchV)&&raw.stretchV!==1?{stretchV:bounded(raw.stretchV,.01,16)}:{}),
    ...(Array.isArray(raw?.pivot)&&raw.pivot.length===2&&raw.pivot.every(Number.isFinite)?
      {pivot:raw.pivot.map(value=>bounded(value,0,1))}:{}),
  };
}
export const sculptTextureScale=value=>Number.isFinite(value)?Math.min(16,Math.max(.01,value)):1;
export const maxSculptTextureLength=160000;
const isSculptTexture=value=>typeof value==='string'&&value.length<=maxSculptTextureLength&&
  /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value);
function normalizeSculptTextures(raw){
  return Object.fromEntries(Object.keys(sculptTextureZones).flatMap(key=>isSculptTexture(raw?.[key])?[[key,raw[key]]]:[]));
}
function normalizePaintZones(raw){
  if(!Array.isArray(raw))return [];
  return raw.slice(0,maxPaintZones).map((zone,i)=>({
    name:typeof zone?.name==='string'&&zone.name.trim()?zone.name.trim().slice(0,24):'Zone '+(i+1),
    ...(isSculptTexture(zone?.texture)?{texture:zone.texture}:{}),
    ...(sculptTextureScale(zone?.scale)!==1?{scale:sculptTextureScale(zone.scale)}:{}),
    stamps:normalizeStamps(zone?.stamps),

  }));
}
function normalizeStamps(raw,color=false){
  return (Array.isArray(raw)?raw:[]).filter(stamp=>
    Array.isArray(stamp)&&(color?stamp.length===13:[7,12].includes(stamp.length))&&
    stamp.every(Number.isFinite)&&Math.hypot(...stamp.slice(3,6))>.5
  ).map(stamp=>stamp.map((value,j)=>Math.round((j<3?bounded(value,-3,3):
    j<6?bounded(value,-1,1):j===6?Math.sign(value||1)*bounded(Math.abs(value),.015,.45):
    j===7?Math.round(bounded(value,0,3)):j===10?bounded(value,-180,180):
    j===12?Math.round(bounded(value,0,0xffffff)):bounded(value,0,1))*1000)/1000));
}

export const sculptFinishes={
  standard:{roughness:.86,metalness:0},
  matte:{roughness:1,metalness:0},
  satin:{roughness:.48,metalness:0},
  metal:{roughness:.3,metalness:.66},
  glow:{roughness:.65,metalness:0,emissive:'#777777',emissiveIntensity:.55},
};
export function sculptHitbox(raw){
  return {radius:bounded(raw?.radius,.1,4,.52),height:bounded(raw?.height,.15,6,2),
    base:bounded(raw?.base,-3,3)};
}
export const sculptStorage='gorilla-lab-entity-models-v1';
export const maxSculptVertices=12000;
export const maxSculptSubparts=32;
export const sculptSubpartShapes=['sphere','box','capsule','cone','cylinder','torus','ring'];
export const maxAvatarVrVertices=4000;
export const characterUsages=['entity','avatar','both'];
export const audioSlotKeys=['idle','alert','attack','step'];
export const sculptVertexCounts={sphere:2562,cube:1946};
export const sculptJoints=[
  ['Torse',-1,[0,.65,0]],['Tete',0,[0,1.18,0]],
];
for(const [side,sign] of [['G',-1],['D',1]]){
  const first=sculptJoints.length;
  sculptJoints.push(
    ['Epaule '+side,0,[sign*.23,.96,0]],
    ['Coude '+side,first,[sign*.36,.65,0]],
    ['Poignet '+side,first+1,[sign*.43,.38,0]],
    ['Doigt 1 '+side,first+2,[sign*.39,.28,-.04]],
    ['Doigt 2 '+side,first+2,[sign*.43,.27,0]],
    ['Doigt 3 '+side,first+2,[sign*.47,.28,.04]],
    ['Hanche '+side,0,[sign*.15,.46,0]],
    ['Genou '+side,first+6,[sign*.17,.23,0]],
    ['Pied '+side,first+7,[sign*.18,.07,-.03]],
  );
}
const bounded=(value,low,high,fallback=0)=>Number.isFinite(value)?Math.max(low,Math.min(high,value)):fallback;
export const maxExtraBones=12;
export function normalizeAvatarMeta(raw){
  if(!raw||typeof raw!=='object')return {
    hideHeadInFirstPerson:true,
    hideLegsInGorillaMode:true,
    handGripOffset:[0,0,0],
  };
  return {
    hideHeadInFirstPerson:raw.hideHeadInFirstPerson!==false,
    hideLegsInGorillaMode:raw.hideLegsInGorillaMode!==false,
    handGripOffset:[0,1,2].map(i=>bounded(raw.handGripOffset?.[i],-.5,.5,0)),
  };
}
export function normalizeAudioSlots(raw){
  if(!raw||typeof raw!=='object')return {};
  const out={};
  for(const key of audioSlotKeys){
    if(typeof raw[key]==='string'&&isSoundClip(raw[key]))out[key]=raw[key];
  }
  return out;
}
export function normalizeSculptSubparts(raw,jointCount=sculptJoints.length){
  if(!Array.isArray(raw))return [];
  const hexColor=/^#[0-9a-f]{6}$/i;
  return raw.slice(0,maxSculptSubparts).flatMap((part,i)=>{
    if(!part||typeof part!=='object')return [];
    const shape=sculptSubpartShapes.includes(part.shape)?part.shape:'sphere';
    const vec3=(arr,min,max,fb)=>[0,1,2].map(a=>bounded(arr?.[a],min,max,fb[a]));
    return [{
      name:typeof part.name==='string'&&part.name.trim()?part.name.trim().slice(0,28):'Pièce '+(i+1),
      shape,
      pos:vec3(part.pos,-4,4,[0,1.2,0]),
      rot:vec3(part.rot,-360,360,[0,0,0]),
      scale:vec3(part.scale,.01,4,[.25,.25,.25]),
      color:typeof part.color==='string'&&hexColor.test(part.color)?part.color.toLowerCase():'#d8dce2',
      roughness:bounded(part.roughness,0,1,.45),
      metalness:bounded(part.metalness,0,1,0),
      emissive:typeof part.emissive==='string'&&hexColor.test(part.emissive)?part.emissive.toLowerCase():'#000000',
      emissiveIntensity:bounded(part.emissiveIntensity,0,4,0),
      ...(isSculptTexture(part.texture)?{texture:part.texture}:{}),
      bone:Number.isInteger(part.bone)?Math.max(0,Math.min(jointCount-1,part.bone)):0,
      ...(part.mirror===true?{mirror:true}:{}),
    }];
  });
}
export const sculptRigJoints=data=>[...sculptJoints,...(data?.extraBones??[]).map(bone=>[bone.name,bone.parent,[0,0,0]])];
export const sculptPose=(data)=>sculptRigJoints(data).map(()=>[0,0,0]);
export function normalizeSculpt(raw){
  const baseCount=sculptVertexCounts[raw?.base],count=raw?.vertices?.length/3;
  if(!Number.isInteger(baseCount)||!Array.isArray(raw.vertices)||!Number.isInteger(count)||
    count<4||count>maxSculptVertices||!raw.vertices.every(Number.isFinite))return null;
  const indices=raw.indices;
  if(indices!==undefined){
    if(!Array.isArray(indices)||indices.length<12||indices.length%3!==0||indices.length>maxSculptVertices*7||
      !indices.every(index=>Number.isInteger(index)&&index>=0&&index<count))return null;
  }else if(count!==baseCount)return null;
  const textures=normalizeSculptTextures(raw.textures),paintZones=normalizePaintZones(raw.paintZones);
  const scales=Object.fromEntries(Object.keys(textures).flatMap(zone=>{
    const scale=sculptTextureScale(raw.textureScales?.[zone]);
    return scale===1?[]:[[zone,scale]];
  }));
  const placement=Object.fromEntries([
    ...Object.keys(textures),...paintZones.flatMap((zone,i)=>zone.texture?['zone-'+i]:[]),
  ].flatMap(zone=>{
    const value=sculptTexturePlacement(raw.texturePlacement?.[zone]);
    return Object.values(value).some(Boolean)?[[zone,value]]:[];
  }));
  const extraBones=(Array.isArray(raw.extraBones)?raw.extraBones:[]).slice(0,maxExtraBones).map((bone,i)=>({
    name:typeof bone?.name==='string'&&bone.name.trim()?bone.name.trim().slice(0,24):'Os '+(i+1),
    parent:Number.isInteger(bone?.parent)?bounded(bone.parent,0,sculptJoints.length+i-1):0,
  }));
  const joints=sculptRigJoints({extraBones});
  const contacts=normalizeSculptContacts(raw.contacts,joints.length);
  const scare=raw.screamer,surfaceStamps=normalizeStamps(raw.surfaceStamps,true);
  const vectors=(source,limit)=>joints.map((_,j)=>[0,1,2].map(axis=>bounded(source?.[j]?.[axis],-limit,limit)));
  function frames(source){
    return (Array.isArray(source)?source:[]).slice(0,12).map(frame=>{
      const duration=bounded(frame?.duration,minKeyGap,maxKeyGap,.35);
      const offsets=Array.isArray(frame?.offsets)?vectors(frame.offsets,3):null;
      return {duration,
        ...(Number.isFinite(frame?.hold)&&frame.hold>0?{hold:bounded(frame.hold,0,duration)}:{}),
        ...(['linear','step'].includes(frame?.curve)?{curve:frame.curve}:{}),
        pose:vectors(frame?.pose,180),
        ...(offsets?.some(vector=>vector.some(Boolean))?{offsets}:{}),
      };
    });
  }
  const variantClips={},clipOptions={},motionGroups={},namedVariants={};
  for(let i=0;i<sculptStates.length+maxSculptVariants;i++){
    if(i>=sculptStates.length){
      const variant=raw.namedVariants?.[i];
      if(!Number.isInteger(variant?.group)||!sculptGroups[variant.group]||
        typeof variant.name!=='string'||!variant.name.trim())continue;
      namedVariants[i]={group:variant.group,name:variant.name.trim().slice(0,40)};
    }
    if(i>=4&&Array.isArray(raw.variantClips?.[i])&&raw.variantClips[i].length)variantClips[i]=frames(raw.variantClips[i]);
    const value=raw.clipOptions?.[i],option={};
    if(typeof value?.loop==='boolean')option.loop=value.loop;
    if(Number.isFinite(value?.duration))option.duration=bounded(value.duration,minKeyGap,maxKeyGap);
    if(typeof value?.sound==='string'&&isSoundClip(value.sound)){
      option.sound=value.sound;
      if(Number.isFinite(value.soundVolume))option.soundVolume=bounded(value.soundVolume,0,1,.85);
    }
    if(Array.isArray(value?.soundTracks)){
      const tracks=value.soundTracks.slice(0,6).flatMap(t=>{
        if(!t||typeof t.clip!=='string'||!isSoundClip(t.clip))return [];
        const mode=['loop','once','animation'].includes(t.mode)?t.mode:'animation';
        return [{
          clip:t.clip,
          volume:bounded(t.volume,0,1,.85),
          mode,
          delay:bounded(t.delay,0,10,0),
          ...(Number.isFinite(t.pitch)&&t.pitch!==0?{pitch:bounded(t.pitch,-1200,1200,0)}:{}),
          ...(Number.isFinite(t.pitchVariation)&&t.pitchVariation>0?{pitchVariation:bounded(t.pitchVariation,0,600,0)}:{}),
          ...(Number.isFinite(t.rate)&&t.rate!==1?{rate:bounded(t.rate,.4,2.5,1)}:{}),
          ...(Number.isFinite(t.rateVariation)&&t.rateVariation>0?{rateVariation:bounded(t.rateVariation,0,.5,0)}:{}),
          ...(Number.isFinite(t.volumeVariation)&&t.volumeVariation>0?{volumeVariation:bounded(t.volumeVariation,0,.6,0)}:{}),
        }];
      });
      if(tracks.length)option.soundTracks=tracks;
    }
    if(Object.keys(option).length)clipOptions[i]=option;
  }
  const embeddedSounds=normalizeSoundAssets(raw.embeddedSounds).slice(0,6);
  for(let i=0;i<sculptGroups.length;i++){
    const value=raw.motionGroups?.[i];
    if(value?.shuffle===true||Number.isFinite(value?.repeats))motionGroups[i]={
      shuffle:value.shuffle===true,repeats:Math.round(bounded(value.repeats,1,16,3)),
    };
  }

  const usage=raw.usage==='avatar'||raw.usage==='both'?raw.usage:'entity';
  const avatarMeta=raw.avatarMeta||usage!=='entity'?normalizeAvatarMeta(raw.avatarMeta):null;
  const audioSlots=normalizeAudioSlots(raw.audioSlots);
  const subparts=normalizeSculptSubparts(raw.subparts,joints.length);

  return {
    base:raw.base,
    ...(usage!=='entity'?{usage}:{}),
    ...(avatarMeta?{avatarMeta}:{}),
    ...(Object.keys(audioSlots).length?{audioSlots}:{}),
    ...(embeddedSounds.length?{embeddedSounds}:{}),
    ...(subparts.length?{subparts}:{}),
    ...(Object.keys(namedVariants).length?{namedVariants}:{}),
    ...(Object.keys(textures).length?{textures}:{}),
    ...(Object.keys(placement).length?{texturePlacement:placement}:{}),
    ...(Object.keys(scales).length?{textureScales:scales}:{}),
    ...(paintZones.length?{paintZones}:{}),
    ...(surfaceStamps.length?{surfaceStamps}:{}),
    ...(Object.hasOwn(sculptFinishes,raw.finish)&&raw.finish!=='standard'?{finish:raw.finish}:{}),
    ...(raw.hitbox?{hitbox:sculptHitbox(raw.hitbox)}:{}),
    ...(contacts.length?{contacts}:{}),
    ...(raw.reactions?.length?{reactions:normalizeSculptReactions(raw.reactions,{contacts,namedVariants})}:{}),
    ...(indices?{indices}:{}),
    vertices:raw.vertices.map(value=>Math.round(bounded(value,-3000,3000))),
    ...(raw.skinTexture==='larry'?{skinTexture:'larry'}:{}),
    color:typeof raw.color==='string'&&/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color.toLowerCase():'#62566b',
    ...(extraBones.length?{extraBones}:{}),
    ...(scare?.enabled===true?{screamer:{enabled:true,duration:bounded(scare.duration,.15,2,.68),volume:bounded(scare.volume,0,1,.7)}}:{}),
    pivots:joints.map(([, ,point],i)=>point.map((v,a)=>bounded(raw.pivots?.[i]?.[a],-3,3,v))),
    clips:Array.from({length:4},(_,i)=>frames(raw.clips?.[i])),
    ...(Object.keys(variantClips).length?{variantClips}:{}),
    ...(Object.keys(clipOptions).length?{clipOptions}:{}),
    ...(Object.keys(motionGroups).length?{motionGroups}:{}),
    ...(Number.isFinite(raw.skinBlend)?{skinBlend:bounded(raw.skinBlend,0,1,.5)}:{}),
    contact:raw.contact==='animate'?'animate':'kill',
  };
}

export function readSculpts(storage){
  try{
    const data=JSON.parse(storage.getItem(sculptStorage)??'[]');
    return Array.isArray(data)?data.slice(0,20).flatMap(item=>{
      const sculpt=normalizeSculpt(item?.sculpt);
      return sculpt&&typeof item.id==='string'&&typeof item.name==='string'?
        [{id:item.id.slice(0,64),name:item.name.slice(0,36),sculpt}]:[];
    }):[];
  }catch{return [];}
}

export function sculptBounds(sculpt){
  const verts=sculpt?.vertices;
  if(!verts?.length||verts.length<3)return {min:[0,0,0],max:[0,0,0],size:[0,0,0]};
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(let i=0;i+2<verts.length;i+=3){
    const x=verts[i]/1000,y=verts[i+1]/1000,z=verts[i+2]/1000;
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(y<minY)minY=y;if(y>maxY)maxY=y;
    if(z<minZ)minZ=z;if(z>maxZ)maxZ=z;
  }
  return {min:[minX,minY,minZ],max:[maxX,maxY,maxZ],size:[maxX-minX,maxY-minY,maxZ-minZ]};
}

export function scaleSculpt(raw,factor){
  const f=Number(factor);
  if(!raw||!Number.isFinite(f)||f<=0)return {sculpt:raw,factor:1,clamped:false,warnings:[]};
  if(Math.abs(f-1)<1e-6)return {sculpt:raw,factor:1,clamped:false,warnings:[]};
  const warnings=new Set();
  const track=(value,low,high,label)=>{
    if(value<low||value>high)warnings.add(label);
    return Math.max(low,Math.min(high,value));
  };
  const round3=v=>Math.round(v*1000)/1000;
  const scaleStamps=stamps=>Array.isArray(stamps)?stamps.map(stamp=>{
    if(!Array.isArray(stamp))return stamp;
    const next=stamp.slice();
    for(let j=0;j<3;j++)if(Number.isFinite(next[j]))next[j]=round3(track(next[j]*f,-3,3,'stamps'));
    if(Number.isFinite(next[6])){
      const sign=Math.sign(next[6]||1);
      const rad=track(Math.abs(next[6])*f,.015,.45,'stampRadius');
      next[6]=round3(sign*rad);
    }
    return next;
  }):stamps;
  const scaleFrames=frames=>Array.isArray(frames)?frames.map(frame=>{
    if(!frame||typeof frame!=='object')return frame;
    const next={...frame};
    if(Array.isArray(frame.offsets)){
      next.offsets=frame.offsets.map(vec=>Array.isArray(vec)?vec.map(v=>track(v*f,-3,3,'offsets')):vec);
    }
    return next;
  }):frames;

  const out={...raw};
  if(Array.isArray(raw.vertices)){
    out.vertices=raw.vertices.map(v=>Math.round(track(v*f,-3000,3000,'vertices')));
  }
  if(Array.isArray(raw.pivots)){
    out.pivots=raw.pivots.map(vec=>Array.isArray(vec)?vec.map(v=>round3(track(v*f,-3,3,'pivots'))):vec);
  }
  if(Array.isArray(raw.subparts)){
    out.subparts=raw.subparts.map(part=>part?{
      ...part,
      pos:Array.isArray(part.pos)?part.pos.map(v=>round3(track(v*f,-4,4,'subparts'))):part.pos,
      scale:Array.isArray(part.scale)?part.scale.map(v=>round3(track(v*f,.01,4,'subpartScale'))):part.scale,
    }:part);
  }
  if(raw.hitbox){
    out.hitbox={
      radius:round3(track(raw.hitbox.radius*f,.1,4,'hitbox')),
      height:round3(track(raw.hitbox.height*f,.15,6,'hitbox')),
      base:round3(track((raw.hitbox.base??0)*f,-3,3,'hitbox')),
    };
  }
  if(Array.isArray(raw.contacts)){
    out.contacts=raw.contacts.map(vol=>vol?{
      ...vol,
      radius:round3(track(vol.radius*f,.03,3,'contacts')),
      length:round3(track((vol.length??0)*f,0,6,'contacts')),
      offset:Array.isArray(vol.offset)?vol.offset.map(v=>round3(track(v*f,-3,3,'contacts'))):vol.offset,
    }:vol);
  }
  if(Array.isArray(raw.reactions)){
    out.reactions=raw.reactions.map(rule=>rule?{
      ...rule,
      radius:round3(track(rule.radius*f,.05,30,'reactions')),
      height:round3(track(rule.height*f,.1,20,'reactions')),
      center:Array.isArray(rule.center)?rule.center.map(v=>round3(track(v*f,-20,20,'reactions'))):rule.center,
    }:rule);
  }
  if(Array.isArray(raw.clips)){
    out.clips=raw.clips.map(scaleFrames);
  }
  if(raw.variantClips&&typeof raw.variantClips==='object'){
    const next={};
    for(const [k,frames] of Object.entries(raw.variantClips))next[k]=scaleFrames(frames);
    out.variantClips=next;
  }
  if(Array.isArray(raw.paintZones)){
    out.paintZones=raw.paintZones.map(zone=>zone?{...zone,stamps:scaleStamps(zone.stamps)}:zone);
  }
  if(Array.isArray(raw.surfaceStamps)){
    out.surfaceStamps=scaleStamps(raw.surfaceStamps);
  }
  if(raw.avatarMeta&&typeof raw.avatarMeta==='object'){
    out.avatarMeta={
      ...raw.avatarMeta,
      handGripOffset:Array.isArray(raw.avatarMeta.handGripOffset)
        ?raw.avatarMeta.handGripOffset.map(v=>round3(track(v*f,-.5,.5,'avatarMeta')))
        :raw.avatarMeta.handGripOffset,
    };
  }
  return {sculpt:out,factor:f,clamped:warnings.size>0,warnings:[...warnings]};
}
