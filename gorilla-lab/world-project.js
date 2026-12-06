export const projectDraftKey='gorilla-world-project-r102';
export const projectPlayKey='gorilla-world-play-r102';
export const maxProjectMaps=12;
export const maxProjectBytes=48_000_000;
export const maxArrivalPoints=64;
const validId=/^[a-z0-9][a-z0-9-]{0,47}$/;
const title=(value,fallback)=>typeof value==='string'&&value.trim()?value.trim().slice(0,56):fallback;
const bound=(n,min,max,fallback=0)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
export const projectId=()=>crypto.randomUUID();

export function normalizeArrivals(value){
  if(!Array.isArray(value))return [];
  const seen=new Set(['spawn']);
  return value.slice(0,maxArrivalPoints).flatMap(point=>{
    if(typeof point?.id!=='string'||!validId.test(point.id)||seen.has(point.id))return [];
    seen.add(point.id);
    return [{id:point.id,name:title(point.name,'Arrivée'),
      x:bound(point.x,-1024,1024),y:bound(point.y,-19990,19990),z:bound(point.z,-1024,1024),
      yaw:bound(point.yaw,-360,360)}];
  });
}
export function normalizeWorldLink(value){
  if(typeof value?.map!=='string'||!validId.test(value.map)
    ||typeof value.anchor!=='string'||!validId.test(value.anchor))return null;
  const mode=['portal','discrete','use'].includes(value.mode)?value.mode:'portal';
  return {map:value.map,anchor:value.anchor,mode,transition:value.transition==='fade'?'fade':'instant',...(value.carry===true?{carry:true}:{})};
}

export function parseWorldProject(input,parseMap,maxMapBytes){
  const encoder=new TextEncoder();
  if(typeof input==='string'){
    if(encoder.encode(input).length>maxProjectBytes)throw Error('Le projet dépasse 48 Mo.');
    input=JSON.parse(input);
  }
  if(input?.format!=='gorilla-lab-world'||input.version!==1||!Array.isArray(input.maps)
    ||input.maps.length<1||input.maps.length>maxProjectMaps)throw Error('Choisis un projet Gorilla Lab de 1 à 12 cartes.');
  const ids=new Set(['local']);
  const maps=input.maps.map(card=>{
    if(typeof card?.id!=='string'||!validId.test(card.id)||ids.has(card.id))throw Error('Une carte du projet a un identifiant invalide.');
    ids.add(card.id);
    const raw=JSON.stringify(card.map);
    if(!raw||encoder.encode(raw).length>maxMapBytes)throw Error('Une carte du projet dépasse 16 Mo.');
    const map=parseMap(card.map);
    delete map.roomArrival;
    return {id:card.id,map};
  });
  const result={format:'gorilla-lab-world',version:1,name:title(input.name,'Mon projet'),
    entry:ids.has(input.entry)&&input.entry!=='local'?input.entry:maps[0].id,maps};
  if(encoder.encode(JSON.stringify(result)).length>maxProjectBytes)throw Error('Le projet dépasse 48 Mo.');
  return result;
}
export function resolveWorldLink(project,id,map,link){
  const same=link.map==='local'||link.map===id;
  const card=same?{id,map}:project?.maps.find(card=>card.id===link.map);
  if(!card?.map)throw Error('La carte de destination manque dans ce projet.');
  const arrival=link.anchor==='spawn'?card.map.spawn:card.map.arrivals?.find(point=>point.id===link.anchor);
  if(!arrival)throw Error('Le repère d’arrivée a été supprimé ou déplacé vers une autre carte.');
  return {...card,arrival,same};
}

export function createArrivalGate(){
  let unarmed=false;
  return {
    lock(){unarmed=true;},
    allows(inside){
      if(!unarmed)return true;
      if(inside===0)unarmed=false;
      return false;
    },
  };
}

export function normalizeRoomArrival(value){
  if(typeof value?.visit!=='string'||!validId.test(value.visit)
    ||!['x','y','z','yaw'].every(key=>Number.isFinite(value[key])))return null;
  return {visit:value.visit,x:bound(value.x,-1024,1024),y:bound(value.y,-19990,19990),
    z:bound(value.z,-1024,1024),yaw:bound(value.yaw,-360,360),
    ...(value.transition==='fade'?{transition:'fade'}:{})};
}
