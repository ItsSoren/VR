import {minKeyGap,maxKeyGap} from './sculpt-timeline.js';

export const sculptStates=['Repos','Patrouille','Poursuite','Contact'];
export const sculptTextureZones={all:'Tout le corps',head:'Tête',body:'Torse',arms:'Bras',legs:'Jambes'};
function normalizeSculptTextures(raw){
  return Object.fromEntries(Object.keys(sculptTextureZones).flatMap(key=>{
    const value=raw?.[key];
    return typeof value==='string'&&value.length<=160000&&/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)?[[key,value]]:[];
  }));
}
export const sculptStorage='gorilla-lab-entity-models-v1';
export const maxSculptVertices=12000;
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
  const textures=normalizeSculptTextures(raw.textures);
  const extraBones=(Array.isArray(raw.extraBones)?raw.extraBones:[]).slice(0,maxExtraBones).map((bone,i)=>({
    name:typeof bone?.name==='string'&&bone.name.trim()?bone.name.trim().slice(0,24):'Os '+(i+1),
    parent:Number.isInteger(bone?.parent)?bounded(bone.parent,0,sculptJoints.length+i-1):0,
  }));
  const joints=sculptRigJoints({extraBones});
  const scare=raw.screamer;

  return {
    base:raw.base,
    ...(Object.keys(textures).length?{textures}:{}),
    ...(indices?{indices}:{}),
    vertices:raw.vertices.map(value=>Math.round(bounded(value,-3000,3000))),
    ...(raw.skinTexture==='larry'?{skinTexture:'larry'}:{}),
    color:typeof raw.color==='string'&&/^#[0-9a-f]{6}$/i.test(raw.color)?raw.color.toLowerCase():'#62566b',
    ...(extraBones.length?{extraBones}:{}),
    ...(scare?.enabled===true?{screamer:{enabled:true,duration:bounded(scare.duration,.15,2,.68),volume:bounded(scare.volume,0,1,.7)}}:{}),
    pivots:joints.map(([, ,point],i)=>point.map((v,a)=>bounded(raw.pivots?.[i]?.[a],-3,3,v))),
    clips:sculptStates.map((_,i)=>(Array.isArray(raw.clips?.[i])?raw.clips[i]:[]).slice(0,12).map(frame=>({
      duration:bounded(frame?.duration,minKeyGap,maxKeyGap,.35),
      ...(Number.isFinite(frame?.hold)&&frame.hold>0?{hold:bounded(frame.hold,0,bounded(frame?.duration,minKeyGap,maxKeyGap,.35),0)}:{}),
      ...(['linear','step'].includes(frame?.curve)?{curve:frame.curve}:{}),
      pose:joints.map((_,j)=>[0,1,2].map(axis=>bounded(frame?.pose?.[j]?.[axis],-180,180))),
    }))),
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
