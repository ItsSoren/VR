import {makePiece} from './map-format.js';
import {createBuiltinModelTemplates} from './model-assets.js';
import {sculptGeometry,sculptVertices} from './sculpt-rig.js';

export function miningCourse(){
  const templates=new Map(createBuiltinModelTemplates().map(model=>[model.assetId,model]));
  const object=(assetId,x,y,z,w,h,d)=>makePiece({
    name:templates.get(assetId).name,x,y,z,w,h,d,model:structuredClone(templates.get(assetId)),
  });
  const terminal=object('workshop-terminal',0,.86,-4,.79,.55,.31);
  terminal.yaw=180;
  Object.assign(terminal.model.parts[1].reaction,{
    signal:'veille',messageOn:'Ampli en ligne · sentinelle réveillée',messageOff:'Ampli arrêté',
  });
  const button=object('workshop-button',1.14,1.05,-4,.28,.28,.10);
  button.yaw=180;
  button.model.parts[1].reaction.signal='veille';
  const mesh=sculptGeometry('sphere');
  const vertices=sculptVertices(mesh);
  mesh.dispose();
  return {format:'gorilla-lab-map',version:1,name:'Carrière · test de la pioche',exercise:'mining',
    worldSize:28,spawn:{x:0,y:.05,z:3.3,yaw:0},
    pieces:[
      makePiece({name:'Carrière cuivre',x:0,y:0,z:0,w:8,h:.1,d:8,material:3,
        terrain:{detail:40,diggable:true,digResetSeconds:60,ore:'copper',oreYield:6}}),
      makePiece({name:'Plancher périphérique',x:0,y:-1.85,z:-1,w:20,h:.2,d:21,material:2}),
      makePiece({name:'Plateforme du labo',x:0,y:-.09,z:-5,w:8,h:.18,d:2,material:1}),
      makePiece({name:'Bassin d’essai',x:6.25,y:-.76,z:0,w:4.4,h:1.55,d:8,solid:false,
        water:{current:1.2,currentDirection:0,verticalCurrent:.25,affectProps:true,waves:.24,waveHeight:.05}}),
      object('spawn-pickaxe',-.75,.28,2.4,.31,.61,.09),
      object('vein-copper',-2,.35,.1,.97,.72,.84),
      object('vein-quartz',2,.36,.1,1.05,.72,.84),
      terminal,button,
    ],
    entities:[{x:2.1,y:.03,z:-4.8,fixed:true,name:'Sentinelle du labo',
      sculpt:{base:'sphere',vertices,reactions:[{type:'signal',channel:'veille',actions:[
        {type:'animation',slot:3,duration:.85},{type:'scream',at:.25,sound:'growl',volume:.35},
      ]}]}}],
  };
}
