import * as T from 'three';
import {ores,oreDropAsset} from './mining.js';
import {createArenaObjectSpecs} from './arena-objects.js';

export const spawnAssetIds=[
  'spawn-cube','spawn-ball','spawn-tetrahedron','spawn-brick','spawn-large-rectangle',
  'spawn-large-sphere',null,'spawn-phone','spawn-bread','spawn-wheel',
  'spawn-cup','spawn-flashlight','spawn-soda','spawn-cone','spawn-radio',
];

let registry=null;
const retiredAssets=new Set(['spawn-coconut','palm-tree','palm-trunk','palm-fronds','range-target','target-ring-outer','target-ring-middle','target-ring-inner','target-post','target-score']);
export function isRetiredArenaAsset(id){
  return typeof id==='string'&&retiredAssets.has(id.replace(/^custom-model-game-/,''));
}
export function isRetiredArenaModel(model){
  const parts=model?.parts;
  return isRetiredArenaAsset(model?.id)||isRetiredArenaAsset(model?.assetId)||
    (Array.isArray(parts)&&parts.length>0&&parts.every(part=>isRetiredArenaAsset(part?.assetId)));
}
function ensureRegistry(){
  if(registry)return registry;
  const specs=createArenaObjectSpecs();
  const ids=spawnAssetIds;
  registry=new Map(specs.flatMap((spec,index)=>[[ids[index],{geometry:spec.geo,material:spec.material,mass:spec.mass,properties:spec.properties??{}}]]));
  registry.set('spawn-pickaxe',{geometry:new T.BoxGeometry(.045,.65,.045),material:new T.MeshStandardMaterial({color:'#94663f'})});
  for(const [id,ore] of Object.entries(ores)){
    for(const [key,radius] of [[oreDropAsset(id),.15],['vein-'+id,.48]]){
      const geometry=new T.IcosahedronGeometry(radius,0).scale(1,.7,.84);
      registry.set(key,{geometry,material:new T.MeshStandardMaterial({color:ore.color,roughness:.72})});
    }
  }
  registry.set('workshop-button',{geometry:new T.BoxGeometry(.24,.24,.08),material:new T.MeshStandardMaterial({color:'#34434a'})});
  registry.set('workshop-terminal',{geometry:new T.BoxGeometry(.65,.48,.21),material:new T.MeshStandardMaterial({color:'#303840'})});
  registry.set('workshop-console',registry.get('workshop-terminal'));
  registry.set('chrome-sphere',{
    geometry:new T.IcosahedronGeometry(.54,2),
    material:new T.MeshStandardMaterial({color:'#c8e6ed',metalness:1,roughness:.16}),
  });
  return registry;
}
export function isBuiltinAsset(id){return typeof id==='string'&&ensureRegistry().has(id);}
export function getBuiltinAsset(id){return ensureRegistry().get(id)??null;}

function part(name,assetId,position=[0,0,0],scale=[1,1,1],rotation=[0,0,0]){
  return {name,shape:'asset',assetId,position,scale,rotation,color:'#ffffff',surface:'plain'};
}
function template(assetId,name,kind='prop',properties={}){
  return {id:'custom-model-game-'+assetId,name,assetId,kind,inGame:false,
    properties:{grabbable:kind==='prop',frozen:false,collidable:true,supportWhileHeld:false,...properties},
    hitbox:{mode:'auto',shape:'convex',precision:48},parts:[part(name,assetId)]};
}
function deskTerminal(){
  const screen='desk-terminal-screen';
  const box=(name,position,scale,color)=>({name,shape:'box',position,scale,color,surface:'plain'});
  const key=(value,x,z,width=.041)=>{
    const names={Space:'Espace',Enter:'Entrée',Backspace:'Effacer',ArrowUp:'↑',ArrowDown:'↓'};
    return {...box(names[value]??value,[x,-.212,z],[width,.026,.041],names[value]?'#668393':'#405460'),
      zone:'pass',reaction:{phase:'use',mode:'key',terminal:screen,key:value,cooldown:.12,sound:'click',
        ...(value==='Enter'?{signal:'terminal-valider'}:{})}};
  };
  const rows=['1234567890','AZERTYUIOP','QSDFGHJKLM','WXCVBN'];
  return {...template('workshop-console','Bureau avec ordinateur','structure'),partCollisions:true,parts:[
    {...box('Plateau',[0,-.28,-.225],[.98,.06,.77],'#52636d'),surface:'ceramic'},
    ...[-.438,.438].flatMap(x=>[-.55,.10].map(z=>
      box('Pied',[x,-.68,z],[.06,.74,.06],'#35434b'))),
    box('Pied de l’écran',[0,-.22,.015],[.31,.06,.23],'#38464e'),
    part('Boîtier','workshop-terminal'),
    {...box('Écran',[0,.035,-.12],[.51,.31,.045],'#344c54'),zone:'pass',actionId:screen,
      reaction:{phase:'use',mode:'terminal',sound:'click',cooldown:.35,messageOn:'Terminal en ligne',
        messageOff:'Terminal hors ligne',pages:['Accueil','Diagnostic','Journal']}},
    box('Clavier',[0,-.238,-.405],[.66,.026,.29],'#36454e'),
    ...rows.flatMap((row,line)=>Array.from(row,(value,index)=>key(value,-.298+index*.047,-.304-line*.048))),
    key('Backspace',.188,-.304,.063),
    key('Enter',.188,-.4,.067),
    key('ArrowUp',.132,-.448),
    key('ArrowDown',.132,-.496),
    key('Space',-.105,-.496,.29),
    {name:'Molette',shape:'cylinder',position:[.253,-.193,-.36],scale:[.094,.064,.094],
      zone:'pass',color:'#b57945',finish:'satin',
      reaction:{phase:'use',mode:'dial',terminal:screen,cooldown:.15,sound:'click'}},
  ]};
}
export function createBuiltinModelTemplates(){
  const templates=[
    ...[
      ['spawn-cube','Cube'],['spawn-ball','Boule'],['spawn-tetrahedron','Tétraèdre'],
      ['spawn-brick','Brique'],['spawn-large-rectangle','Grand rectangle'],
      ['spawn-large-sphere','Grande sphère'],
      ['spawn-phone','Téléphone'],['spawn-bread','Baguette de pain'],
      ['spawn-wheel','Roue'],['spawn-cup','Tasse'],['spawn-flashlight','Lampe torche'],
      ['spawn-soda','Canette de soda'],['spawn-cone','Cône de chantier'],['spawn-radio','Talkie-walkie'],
    ].map(([id,name])=>template(id,name)),
    {...template('spawn-pickaxe','Pioche'),parts:[
      part('Manche','spawn-pickaxe'),
      {name:'Tête',shape:'box',position:[0,.31,0],scale:[.33,.06,.055],rotation:[0,0,0],color:'#75858e',surface:'plain'},
      {name:'Pointe',shape:'box',position:[.17,.29,0],scale:[.12,.035,.044],rotation:[0,0,-.35],color:'#a7b3b9',surface:'plain'},
    ]},
    ...Object.entries(ores).flatMap(([id,ore])=>[
      template(oreDropAsset(id),'Éclat de '+ore.name.toLowerCase()),
      {...template('vein-'+id,'Filon · '+ore.name,'structure'),mining:{ore:id,reserve:6,strikesPerDrop:ore.strikes},parts:[
        part('Roche','vein-'+id),
        {name:'Cristal principal',shape:'diamond',position:[-.10,.22,-.03],scale:[.19,.33,.15],
          rotation:[0,0,-.32],color:ore.highlight,finish:'satin'},
        {name:'Cristal secondaire',shape:'diamond',position:[.17,.16,.13],scale:[.135,.24,.13],
          rotation:[0,0,.4],color:ore.highlight,finish:'satin'},
      ]},
    ]),
    {...template('workshop-button','Bouton interactif','structure'),parts:[
      part('Socle','workshop-button'),
      {name:'Bouton',shape:'box',position:[0,0,-.057],scale:[.13,.13,.06],color:'#df8450',
        reaction:{phase:'use',mode:'button',sound:'click',cooldown:.35,messageOn:'Impulsion envoyée'}},
    ]},
    {...template('workshop-terminal','Ordinateur interactif','structure'),parts:[
      part('Boîtier','workshop-terminal'),
      {name:'Écran',shape:'box',position:[0,.035,-.12],scale:[.51,.31,.045],color:'#344c54',
        reaction:{phase:'use',mode:'terminal',sound:'click',cooldown:.35,messageOn:'Terminal en ligne',messageOff:'Terminal hors ligne'}},
      {name:'Clavier',shape:'box',position:[0,-.19,-.17],scale:[.47,.07,.17],color:'#47525b'},
    ]},
    deskTerminal(),
    template('chrome-sphere','Sphère chrome','prop',{frozen:true}),
  ];
  return templates;
}

