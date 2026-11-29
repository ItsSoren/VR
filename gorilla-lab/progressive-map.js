import {encodeRoomMapLink,decodeRoomMapDocument,roomMapImportBytes} from './room-map-link.js';

export function splitMapImages(map){
  const core={...map,pieces:map.pieces.slice()},images=[];
  for(const [index,piece] of map.pieces.entries()){
    if(!piece.model&&piece.texture){
      core.pieces[index]={...piece,texture:null};
      images.push({index,source:piece.texture});
    }
  }
  if(map.environment?.sky==='image'&&map.environment.skyImage){
    core.environment={...map.environment,sky:'preset',skyImage:null};
    images.push({index:-1,source:map.environment.skyImage});
  }
  images.sort((a,b)=>a.source.length-b.source.length);
  return {core,images};
}
export function prepareProgressiveMap(map){
  const {core,images}=splitMapImages(map);
  if(!images.length)return null;
  const unique=[],bySource=new Map();
  for(const image of images){
    const existing=bySource.get(image.source);
    if(existing)existing.aliases.push(image.index);
    else{
      const entry={...image,aliases:[]};
      unique.push(entry);bySource.set(image.source,entry);
    }
  }
  const shared=unique.length<images.length;
  const legacy={core:encodeRoomMapLink({map:core,images:images.map(image=>image.index)},true,false),images};
  if(!shared)return legacy;
  return {...legacy,shared:{
    core:encodeRoomMapLink({map:core,images:unique.map(image=>image.index),
      aliases:unique.flatMap(image=>image.aliases.length?[[image.index,...image.aliases]]:[])},true),
    images:unique,
  }};
}
export async function decodeMapCore(source,maxBytes=roomMapImportBytes){
  const data=await decodeRoomMapDocument(source,maxBytes);
  const valid=i=>Number.isInteger(i)&&i>=-1&&i<(data.map?.pieces?.length??0);
  if(!Array.isArray(data.images)||!data.images.length||data.images.length>513||
      new Set(data.images).size!==data.images.length||!data.images.every(valid))throw Error('Liste des images invalide.');
  if(data.aliases!==undefined){
    const used=new Set(data.images),primary=new Set();
    if(!Array.isArray(data.aliases)||!data.aliases.every(group=>{
      if(!Array.isArray(group)||group.length<2||!data.images.includes(group[0])||primary.has(group[0]))return false;
      primary.add(group[0]);
      return group.slice(1).every(index=>{
        if(!valid(index)||used.has(index))return false;
        used.add(index);return true;
      });
    }))throw Error('Références des images invalides.');
  }
  return data;
}
export function putMapImage(map,index,source){
  const image=/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;
  if(typeof source!=='string'||source.length>(index===-1?6_666_700:1_000_000)||!image.test(source))return false;
  if(index===-1){
    if(!map.environment)return false;
    map.environment.sky='image';
    map.environment.skyImage=source;
  }else{
    if(!map.pieces[index]||map.pieces[index].model)return false;
    map.pieces[index].texture=source;
  }
  return true;
}
