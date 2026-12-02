export const sculptStates=[
  'Repos','Patrouille','Poursuite','Contact',
  'Repos : respiration','Repos : sur le qui-vive',
  'Patrouille : furtive','Patrouille : lourde',
  'Poursuite : penchée','Poursuite : désarticulée',
  'Contact : charge','Contact : recul et bond',
  'Recherche','Recherche : inspection','Alerte sonore',
];
export const sculptGroups=[[0,4,5],[1,6,7],[2,8,9],[3,10,11],[12,13],[14]];
export const maxSculptVariants=24;
export const sculptGroup=(slot,data)=>data?.namedVariants?.[slot]?.group??sculptGroups.findIndex(slots=>slots.includes(slot));
export const sculptSlotName=(data,slot)=>data.namedVariants?.[slot]?.name??sculptStates[slot];
export const sculptGroupSlots=(data,group)=>[...sculptGroups[group],
  ...Object.keys(data.namedVariants??{}).map(Number).filter(slot=>sculptGroup(slot,data)===group)];
export const sculptFrames=(data,slot)=>slot<4?data.clips[slot]:data.variantClips?.[slot]??[];
export const sculptLoop=(data,slot)=>data.clipOptions?.[slot]?.loop??(![3,5].includes(sculptGroup(slot,data)));

export function sculptChoices(data,group){
  const slots=sculptGroupSlots(data,group),saved=slots.filter(slot=>sculptFrames(data,slot).length);
  return saved.length?saved:[slots[0]];
}

export function pickSculptVariant(data,group,previous,random=Math.random){
  const slots=sculptChoices(data,group);
  if(!data.motionGroups?.[group]?.shuffle||slots.length===1)return slots[0];
  const choices=slots.filter(slot=>slot!==previous);
  return choices[Math.floor(random()*choices.length)];
}

export function defaultSculptClips(){
  const frame=(duration,arm=0,leg=0,lean=0,head=0)=>({
    duration,pose:Array.from({length:20},(_,i)=>[
      i===0?lean:i===1?head:i===2?arm:i===11?-arm:i===8?leg:i===17?-leg:0,0,0,
    ]),
  });
  return [
    [frame(1,0,0,1,-3),frame(1,0,0,-1,3)],
    [frame(.34,24,-19),frame(.34,-24,19)],
    [frame(.21,36,-30,-9),frame(.21,-36,30,-9)],
    [frame(.14,0,0,-11,12),frame(.32,22,-13,20,-12),frame(.60)],
    [frame(1.15,-4,0,4,-6),frame(1.15,3,0,-3,1)],
    [frame(.9,1,0,-6,-13),frame(.65,-7,2,2,12),frame(1,2,0,-1,3)],
    [frame(.48,12,-11,-11,3),frame(.42,-14,10,-9,-5)],
    [frame(.27,32,-17,7,-3),frame(.14,5,-2,-3),frame(.36,-27,21,5,3)],
    [frame(.19,21,-28,-26,9),frame(.19,-21,28,-23,11)],
    [frame(.12,45,-26,-11,-8),frame(.23,-32,29,-14,10)],
    [frame(.15,5,0,-18,5),frame(.22,-37,21,22,-13),frame(.46,0,0,4,2)],
    [frame(.28,12,6,-27,10),frame(.17,-32,-10,28,-24),frame(.55,8,0,7,3)],
    [frame(.85,2,0,-5,-16),frame(.85,-2,0,-5,14)],
    [frame(.5,10,-3,-13,8),frame(.65,2,0,-4,-12),frame(.55,-6,3,0,3)],
    [frame(.10,2,0,5,-18),frame(.19,10,0,-5,9),frame(.19,1,0,-2,0)],
  ];
}
