import {normalizeAudioSlots,normalizeSculpt} from './sculpt-format.js';

export const maxMapEntities=16, maxPatrolPoints=12;
export const creatureLooks=['sentinelle','vigie','larry'];
const palettes={
  sentinelle:{fur:'#302c42',face:'#aaa398'},
  larry:{fur:'#262727',face:'#766d60'},
  vigie:{fur:'#333d34',face:'#888974'},
};
const hex=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
export function creaturePalette(entity){
  const base=palettes[creatureLooks.includes(entity?.look)?entity.look:'sentinelle'];
  return {fur:entity?.fur??base.fur,face:entity?.face??base.face};
}
const finite=(n,min,max,fallback)=>Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
const coordinates=value=>value&&[value.x,value.y,value.z].every(Number.isFinite);
function point(p){
  return {x:finite(p.x,-1024,1024,0),y:finite(p.y,-2999,2999,0),z:finite(p.z,-1024,1024,0)};
}

export function normalizeEntities(input){
  if(!Array.isArray(input))return [];
  const entities=[];
  for(const entry of input){
    if(!coordinates(entry))continue;
    const sculpt=normalizeSculpt(entry.sculpt);
    const audioSlots=normalizeAudioSlots(entry.audioSlots);
    entities.push({
      id:entities.length+1,name:typeof entry.name==='string'&&entry.name.trim()?entry.name.trim().slice(0,36):'Sentinelle',
      look:creatureLooks.includes(entry.look)?entry.look:creatureLooks[0],...point(entry),
      ...(hex(entry.fur)?{fur:entry.fur.toLowerCase()}:{}),
      ...(hex(entry.face)?{face:entry.face.toLowerCase()}:{}),
      ...(sculpt?{sculpt,...(typeof entry.sculptId==='string'?{sculptId:entry.sculptId.slice(0,64)}:{})}:{}),
      ...(Object.keys(audioSlots).length?{audioSlots}:{}),
      ...(entry.flying===true?{flying:true}:{}),
      ...(entry.entityCollision===true?{entityCollision:true}:{}),
      ...(entry.freezeGaze===true?{freezeGaze:true}:{}),
      ...(entry.hostKiller===true&&!entities.some(d=>d.hostKiller)?{hostKiller:true}:{}),
      ...(entry.fixed===true?{fixed:true}:{}),
      ...(entry.passive===true?{passive:true}:{}),
      ...(Number.isFinite(entry.leash)&&entry.leash>0?{leash:finite(entry.leash,1,512,14)}:{}),
      ...(Number.isFinite(entry.chaseSpeed)?{chaseSpeed:finite(entry.chaseSpeed,.5,4,1.65)}:{}),
      ...(Number.isFinite(entry.hearing)?{hearing:finite(entry.hearing,0,120,4)}:{}),
      ...(Number.isFinite(entry.wanderRadius)&&entry.wanderRadius>0?{wanderRadius:finite(entry.wanderRadius,.5,512,5)}:{}),
      yaw:finite(entry.yaw,-360,360,0),
      ...(Number.isFinite(entry.scale)&&finite(entry.scale,.1,10,1)!==1?{scale:Math.round(finite(entry.scale,.1,10,1)*1000)/1000}:{}),
      speed:finite(entry.speed,.5,4,1.65), sight:finite(entry.sight,2,120,10),
      ...(Number.isFinite(entry.sightVertical)?{sightVertical:finite(entry.sightVertical,.2,28,1.2)}:{}),
      ...(entry.blockedPolicy==='abandon'?{blockedPolicy:'abandon'}:{}),
      route:(Array.isArray(entry.route)?entry.route:[]).slice(0,entry.look==='larry'?24:maxPatrolPoints).filter(coordinates).map(point),
    });
    if(entities.length===maxMapEntities)break;
  }
  return entities;
}

export function entityExercise(){
  const block=(name,x,y,z,w,h,d,material=9)=>({name,x,y,z,w,h,d,material,solid:true});
  return {format:'gorilla-lab-map',version:1,name:'Sentinelle · parcours de test',worldSize:32,spawn:{x:0,y:.03,z:7,yaw:0},
    pieces:[
      block('Sol',0,-.2,0,19,.4,20),block('Mur gauche',-9.5,1,0,.5,2.5,20),
      block('Mur droit',9.5,1,0,.5,2.5,20),block('Mur nord',0,1,-10,19,2.5,.5),
      block('Mur sud',0,1,10,19,2.5,.5),block('Paravent central',0,1,1,4.8,2.5,.30,6),
      block('Abri ouest',-6,1,-2,.34,2.5,3.5,6),block('Abri est',6,1,3,.34,2.5,3.5,6),
      block('Blocs de franchissement',2.5,.28,-2,1.5,.56,1.5,3),
    ],
    entities:[{name:'Sentinelle',look:'sentinelle',x:0,y:0,z:-6,yaw:90,speed:1.55,sight:11,
      route:[{x:4,y:0,z:-6},{x:4,y:0,z:-2},{x:-4,y:0,z:-2},{x:-4,y:0,z:-6}]}]};
}
