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
  registry.set('spawn-pickaxe',{geometry:new T.CapsuleGeometry(.024,.68,4,12).scale(1,1,.76),
    material:new T.MeshStandardMaterial({color:'#a3794d',roughness:.88})});
  for(const id of Object.keys(ores)){
    for(const [key,radius] of [[oreDropAsset(id),.15],['vein-'+id,.48]]){
      const geometry=new T.IcosahedronGeometry(radius,1);
      const position=geometry.getAttribute('position');
      for(let i=0;i<position.count;i++){
        const x=position.getX(i)/radius,y=position.getY(i)/radius,z=position.getZ(i)/radius;
        const roughness=1+.13*Math.sin(x*11+y*7-z*5)+.07*Math.cos(z*17+y*9);
        position.setXYZ(i,x*radius*roughness,Math.max(-.49,y*.66)*radius*roughness,z*.87*radius*roughness);
      }
      geometry.computeVertexNormals();
      registry.set(key,{geometry,material:new T.MeshStandardMaterial({color:id==='quartz'?'#485057':'#463d38',roughness:.95,flatShading:true})});
    }
  }
  registry.set('quartz-prism',{geometry:new T.LatheGeometry([
    new T.Vector2(0,-.5),new T.Vector2(.47,-.5),new T.Vector2(.5,.20),new T.Vector2(.04,.50),new T.Vector2(0,.50),
  ],6),material:new T.MeshStandardMaterial({color:'#d6e6e5',roughness:.23,flatShading:true})});
  registry.set('workshop-button',{geometry:new T.BoxGeometry(.24,.24,.08),material:new T.MeshStandardMaterial({color:'#34434a'})});
  registry.set('workshop-terminal',{geometry:new T.BoxGeometry(.65,.48,.21),material:new T.MeshStandardMaterial({color:'#303840'})});
  registry.set('workshop-console',registry.get('workshop-terminal'));
  registry.set('workshop-console-r93',registry.get('workshop-terminal'));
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
function template(assetId,name,kind='prop',properties={},hitbox={mode:'auto',shape:'box',precision:12}){
  return {id:'custom-model-game-'+assetId,name,assetId,kind,inGame:false,
    properties:{grabbable:kind==='prop',frozen:false,collidable:true,supportWhileHeld:false,...properties},
    hitbox,parts:[part(name,assetId)]};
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
function serviceComputer(){
  const screen='service-computer-screen';
  const box=(name,position,scale,color,finish='matte')=>({name,shape:'box',position,scale,color,finish});
  const key=(value,x,z,width=.043,color='#41494d')=>{
    return {...box(value,[-x,-.207,z],[width,.021,.039],color,'satin'),zone:'pass',
      reaction:{phase:'use',mode:'key',terminal:screen,key:value,cooldown:.12,sound:'click'}};
  };
  return {...template('workshop-console-r93','Poste informatique de service','structure'),partCollisions:true,parts:[
    box('Plateau stratifié',[0,-.27,-.23],[1.14,.065,.75],'#303f43','satin'),
    box('Chant du plateau',[0,-.268,-.603],[1.14,.05,.016],'#b28751','satin'),
    ...[-.48,.48].flatMap(x=>[-.52,.045].map(z=>
      box('Pied métallique',[x,-.66,z],[.06,.72,.06],'#303f43','metal'))),
    box('Pied de moniteur',[.14,-.21,.012],[.34,.04,.235],'#263a3f','satin'),
    box('Colonne de moniteur',[.14,-.119,.041],[.10,.17,.10],'#263a3f','satin'),
    box('Cadre de moniteur',[.14,.109,.032],[.62,.35,.135],'#263a3f','satin'),
    {...box('Écran',[.14,.12,-.04],[.55,.278,.027],'#0e2426'),zone:'pass',actionId:screen,
      reaction:{phase:'use',mode:'terminal',messageOn:'Poste de service prêt',messageOff:'Poste éteint',
        options:[{label:'Qualité fluide',action:'quality',value:'Fluide'},
          {label:'Qualité vitrine',action:'quality',value:'Vitrine'},
          {label:'Appeler la Vigie',action:'signal',value:'terminal-valider'}]}},
    box('Unité centrale',[-.372,-.045,.032],[.194,.377,.241],'#3e4b46','satin'),
    box('Bandeau unité centrale',[-.372,-.122,-.096],[.167,.167,.022],'#202e30','satin'),
    ...[-.414,-.382,-.35,-.318].map(x=>box('Aération',[x,.073,-.095],[.013,.09,.014],'#172323')),
    {...box('Marche / Arrêt de l’unité centrale',[-.372,-.113,-.114],[.067,.057,.020],'#4c8075','satin'),zone:'pass',
      reaction:{phase:'use',mode:'power',terminal:screen,cooldown:.35,sound:'click'}},
    box('Clavier mécanique',[-.055,-.232,-.439],[.704,.032,.257],'#1b2428','satin'),
    ...['1234567890','AZERTYUIOP','QSDFGHJKLM','WXCVBN'].flatMap((row,line)=>
      Array.from(row,(value,index)=>key(value,-.258+.049*index+.009*line,-.347-line*.049))),
    key('Backspace',.260,-.347,.064,'#586365'),
    key('Enter',.263,-.445,.061,'#538274'),
    key('ArrowUp',.347,-.445,.041,'#586365'),
    key('ArrowDown',.347,-.494,.041,'#586365'),
    key('Space',-.024,-.544,.264,'#586365'),
    {name:'Molette',shape:'cylinder',position:[-.345,-.197,-.350],scale:[.059,.043,.059],
      zone:'pass',color:'#a28055',finish:'satin',
      reaction:{phase:'use',mode:'dial',terminal:screen,cooldown:.15,sound:'click'}},
  ]};
}
function oreParts(id,assetId,scale){
  const at=(x,y,z)=>[x*scale,y*scale,z*scale];
  const matrix={...part('Roche encaissante',assetId),surface:'speckle',finish:'matte'};
  if(id==='quartz'){
    const crystals=[
      [-.16,.19,-.12,.13,.31,12,-16],[.01,.22,-.11,.16,.41,18,14],
      [.15,.14,-.16,.105,.27,20,-28],[-.015,.15,.06,.12,.31,-8,17],
      [-.23,.09,.04,.10,.22,-17,-29],[.19,.13,.08,.105,.27,22,10],
    ].map(([x,y,z,w,h,rx,rz],index)=>({
      ...part('Prisme de quartz '+(index+1),'quartz-prism',at(x,y,z),at(w,h,w),[rx,0,rz]),
      color:index%2===0?'#adc4c9':'#e5e9d9',finish:'gloss',
    }));
    return [matrix,...crystals];
  }
  const veins=[
    [-.244,.129,-.16,.28,.055,.055,-25,'#bf7950'],
    [-.114,.176,-.229,.25,.043,.043,18,'#d39061'],
    [.04,.202,-.24,.24,.055,.057,-12,'#9b5638'],
    [.159,.156,-.238,.22,.043,.049,-23,'#d89462'],
    [.238,.116,-.155,.145,.05,.06,25,'#b66c45'],
    [-.07,.219,-.143,.19,.04,.05,-38,'#aa6348'],
    [.094,.217,.022,.28,.045,.045,12,'#c1865b'],
    [-.202,.149,-.185,.14,.026,.13,-13,'#548875'],
    [.227,.112,-.205,.11,.027,.09,-29,'#447763'],
  ].map(([x,y,z,w,h,d,angle,color],index)=>({
    name:'Filament '+(index+1),shape:'diamond',position:at(x,y,z),scale:at(w,h,d),rotation:[0,0,angle],
    color,finish:index<7?'metal':'matte',surface:index<7?'plain':'speckle',
  }));
  return [matrix,...veins];
}
export function createBuiltinModelTemplates(){
  const compactConvex={mode:'auto',shape:'convex',precision:10};
  const sphereHitbox={mode:'auto',shape:'sphere',precision:12};
  const boxHitbox={mode:'auto',shape:'box',precision:12};
  const templates=[
    ...[
      ['spawn-cube','Cube',boxHitbox],['spawn-ball','Boule',sphereHitbox],
      ['spawn-tetrahedron','Tétraèdre',{mode:'auto',shape:'convex',precision:8}],
      ['spawn-brick','Brique',boxHitbox],['spawn-large-rectangle','Grand rectangle',boxHitbox],
      ['spawn-large-sphere','Grande sphère',sphereHitbox],
      ['spawn-phone','Téléphone',boxHitbox],['spawn-bread','Baguette de pain',boxHitbox],
      ['spawn-wheel','Roue',compactConvex],['spawn-cup','Tasse',compactConvex],
      ['spawn-flashlight','Lampe torche',boxHitbox],
      ['spawn-soda','Canette de soda',compactConvex],
      ['spawn-cone','Cône de chantier',{mode:'auto',shape:'convex',precision:8}],
      ['spawn-radio','Talkie-walkie',boxHitbox],
    ].map(([id,name,hitbox])=>template(id,name,'prop',{},hitbox)),
    {...template('spawn-pickaxe','Pioche','prop',{},boxHitbox),parts:[
      {...part('Manche en bois','spawn-pickaxe'),surface:'wood',finish:'matte'},
      {name:'Tête en acier forgé',shape:'custom',position:[.052,.323,0],scale:[.46,.11,.14],
        profile:{mode:'extrude',symmetric:false,depth:.43,bevel:.018,points:[
          [-.49,-.07],[-.47,.18],[-.34,.26],[-.20,.34],[0,.37],[.18,.27],
          [.31,.13],[.43,-.07],[.50,-.35],[.38,-.24],[.24,-.10],[.095,.003],
          [-.05,.04],[-.20,-.021],[-.37,-.15],[-.48,-.17],
        ]},rotation:[0,0,0],color:'#9daab3',finish:'metal',surface:'plain'},
      {name:'Collier de fixation',shape:'cylinder',position:[0,.306,0],scale:[.065,.079,.053],
        rotation:[0,0,0],color:'#40515b',finish:'metal',surface:'plain'},
      {name:'Poignée gainée',shape:'cylinder',position:[0,-.276,0],scale:[.054,.155,.044],
        rotation:[0,0,0],color:'#54352b',finish:'matte',surface:'wood'},
    ]},
    ...Object.entries(ores).flatMap(([id,ore])=>[
      {...template(oreDropAsset(id),'Éclat de '+ore.name.toLowerCase(),'prop',{},boxHitbox),parts:oreParts(id,oreDropAsset(id),.32)},
      {...template('vein-'+id,'Filon · '+ore.name,'structure',{},boxHitbox),mining:{ore:id,reserve:6,strikesPerDrop:ore.strikes},parts:[
        ...oreParts(id,'vein-'+id,1),
      ]},
    ]),
    {...template('workshop-button','Bouton interactif','structure',{},boxHitbox),parts:[
      part('Socle','workshop-button'),
      {name:'Bouton',shape:'box',position:[0,0,-.057],scale:[.13,.13,.06],color:'#df8450',
        reaction:{phase:'use',mode:'button',sound:'click',cooldown:.35,messageOn:'Impulsion envoyée'}},
    ]},
    {...template('workshop-terminal','Ordinateur interactif','structure',{},boxHitbox),parts:[
      part('Boîtier','workshop-terminal'),
      {name:'Écran',shape:'box',position:[0,.035,-.12],scale:[.51,.31,.045],color:'#344c54',
        reaction:{phase:'use',mode:'terminal',sound:'click',cooldown:.35,messageOn:'Terminal en ligne',messageOff:'Terminal hors ligne'}},
      {name:'Clavier',shape:'box',position:[0,-.19,-.17],scale:[.47,.07,.17],color:'#47525b'},
    ]},
    deskTerminal(),
    serviceComputer(),
    template('chrome-sphere','Sphère chrome','prop',{frozen:true},sphereHitbox),
  ];
  return templates;
}

