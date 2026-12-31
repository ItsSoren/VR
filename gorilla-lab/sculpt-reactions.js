import {normalizeInteractionChannel} from './interaction-channel.js';
import {sculptSlotName,sculptStates} from './sculpt-motion.js';

const bounded=(value,min,max,fallback=0)=>Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;
export const maxReactions=8,maxReactionActions=8;
export const reactionDirections={
  any:'Tous',front:'Avant',back:'Arrière',left:'Gauche',right:'Droite',
};
export const reactionTypes={proximity:'Proximité',contact:'Contact',enter:'Entrée dans une zone',signal:'Signal d’un bouton / terminal',use:'Interaction directe (E / VR)'};
export const reactionActions={animation:'Animation',scream:'Cri',camera:'Caméra',push:'Impulsion',message:'Message'};

export function normalizeSculptReactions(raw,data){
  if(!Array.isArray(raw))return [];
  return raw.slice(0,maxReactions).filter(rule=>Object.hasOwn(reactionTypes,rule?.type)).map((rule,i)=>({
    name:typeof rule.name==='string'&&rule.name.trim()?rule.name.trim().slice(0,40):'Réaction '+(i+1),
    type:rule.type,...(rule.type==='signal'?{channel:normalizeInteractionChannel(rule.channel)}:{}),direction:Object.hasOwn(reactionDirections,rule.direction)?rule.direction:'any',
    radius:bounded(rule.radius,.05,30,1.5),height:bounded(rule.height,.1,20,2.4),
    center:[0,1,2].map(axis=>bounded(rule.center?.[axis],-20,20,axis===1?1.1:0)),
    contact:Number.isInteger(rule.contact)&&data.contacts?.[rule.contact]?rule.contact:-1,
    cooldown:bounded(rule.cooldown,.05,60,1.5),
    actions:(Array.isArray(rule.actions)?rule.actions:[]).slice(0,maxReactionActions)
      .filter(action=>Object.hasOwn(reactionActions,action?.type)).map(action=>{
        const base={type:action.type,at:bounded(action.at,0,20),
          duration:bounded(action.duration,.05,20,action.type==='animation'?1:.65)};
        switch(action.type){
          case 'animation':return {...base,slot:Number.isInteger(action.slot)&&sculptSlotName(data,action.slot)?action.slot:3};
          case 'scream':return {...base,volume:bounded(action.volume,0,1,.75),sound:action.sound==='growl'?'growl':'scream'};
          case 'camera':return {...base,shake:bounded(action.shake,0,1,.35),vr:bounded(action.vr,0,1)};
          case 'message':return {...base,duration:bounded(action.duration,.05,20,3),
            text:typeof action.text==='string'?action.text.trim().slice(0,120):''};
          case 'push':return {...base,speed:bounded(action.speed,0,14,4),lift:bounded(action.lift,0,8,1)};
        }
      }).sort((a,b)=>a.at-b.at),
  }));
}

export function reactionDirection(entity,point){
  const dx=point.x-entity.x,dz=point.z-entity.z,c=Math.cos(entity.yaw),s=Math.sin(entity.yaw);
  const x=dx*c-dz*s,z=dx*s+dz*c;
  return {x,z,side:Math.abs(z)>=Math.abs(x)?z<=0?'front':'back':x<0?'left':'right'};
}

export function reactionInZone(rule,entity,point){
  const {x,z,side}=reactionDirection(entity,point);
  const scale=Number.isFinite(entity?.scale)?Math.max(.1,Math.min(10,entity.scale)):1;
  const [cx,cy,cz]=rule.center,dy=point.y-entity.y-cy*scale;
  return (rule.direction==='any'||rule.direction===side)&&Math.abs(dy)<=rule.height*scale*.5&&
    (x-cx*scale)**2+(z-cz*scale)**2<=(rule.radius*scale)**2;
}

export function reactionEnd(rule){
  return rule.actions.reduce((end,action)=>Math.max(end,action.at+action.duration),0);
}

export function reactionSlotOptions(data){
  return [...sculptStates.keys(),...Object.keys(data.namedVariants??{}).map(Number)]
    .map(slot=>[slot,sculptSlotName(data,slot)]);
}
