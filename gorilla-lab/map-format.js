import {normalizeStage} from './stage.js';
import {normalizeArrivals,normalizeRoomArrival,normalizeWorldLink} from './world-project.js';
import {normalizeMapGenerators} from './decor-generator.js';
import {normalizeSurfaceMaterial} from './surface-materials.js';
import {normalizeWater} from './water.js';
import {normalizeExcavation} from './excavation.js';
import {normalizeSoundAssets,normalizeSoundZones,normalizeSurfaceSound} from './map-audio-format.js';
import {roomMapImportBytes} from './room-map-link.js';
import {normalizeTraffic} from './traffic-format.js';
import {normalizeEntities} from './entity-format.js';
import {Euler,Vector3} from 'three';
import {normalizeEnvironment} from './map-environment.js';
import {labSpawn} from './lab-layout.js';
import {normalizeModelPack} from './model-pack.js';
import {isRetiredArenaAsset,isRetiredArenaModel} from './model-assets.js';
import {normalizeTerrain,terrainQuarterYaw} from './terrain-edit.js';
import {normalizeFreeMesh} from './free-mesh.js';


export const mapMaterials=['Ardoise','Nacre','Brique','Sable','Marbre','Bois','Cuivre','Chrome','Carreaux','Béton','Verre bleu','Verre ambre','Glace','Caoutchouc','Émail','Mosaïque','Benchmark'];
export const materialColors=['#555e6a','#537586','#855443','#a28e61','#bbb8b0','#664527','#794a36','#758291','#293e4b','#626664','#94cfdd','#d1a053','#7cb0cf','#45404b','#40468c','#455d62','#141414'];
export const surfacePresets={normal:{grip:.8,gravity:1,bounce:1},ice:{grip:.035,gravity:1,bounce:1},rubber:{grip:1.15,gravity:1,bounce:1.52},moon:{grip:.8,gravity:.28,bounce:1}};
export const maxMapBytes=roomMapImportBytes;
export const maxPieces=512;
export const maxWorldReach=1024;
export const maxWorldHeight=20_000;
export const maxObjectSize=512;
export const maxTerrainSize=1024;
const number=(value,min,max,fallback)=>typeof value==='number'&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
const text=(value,length,fallback)=>typeof value==='string'&&value.trim()?value.trim().slice(0,length):fallback;
function normalizeLamp(piece){
  const legacy=piece.solid===false&&piece.name==='Tube de sécurité';
  if(!piece.lamp&&!legacy)return null;
  const color=piece.lamp?.color??piece.color;
  const hasDecay=typeof piece.lamp?.decay==='number'&&Number.isFinite(piece.lamp.decay);
  const decay=hasDecay?number(piece.lamp.decay,0,4,2):2;
  return {color:typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)?color:'#d9fff1',
    power:number(piece.lamp?.power,0,Infinity,62),range:number(piece.lamp?.range,0,Infinity,10),
    ...(decay!==2?{decay}:{}),
    ...(piece.lamp?.enabled===false?{enabled:false}:{}),
    ...(piece.lamp?.kind==='spot'?{kind:'spot',angle:number(piece.lamp.angle,0,Infinity,36),dispersion:number(piece.lamp.dispersion,0,100,35)}:{}),...(piece.lamp?.permanent===true?{permanent:true}:{}),...(piece.lamp?.hidden===true?{hidden:true}:{})};
}
function normalizeFlight(value){
  if(!value||!Number.isFinite(value.seconds)||!(value.x>0||value.z>0))return null;
  return {x:number(value.x,0,640,0),z:number(value.z,0,640,0),
    seconds:number(value.seconds,10,900,90),phase:number(value.phase,-360,360,0),rise:number(value.rise,0,100,0)};
}
function normalizeItemDispenser(value){
  return value==='flashlight'||value==='radio'?value:null;
}
function normalizeTeleportTo(value){
  if(!value||typeof value!=='object')return null;
  if(!Number.isFinite(value.x)||!Number.isFinite(value.y)||!Number.isFinite(value.z))return null;
  const style=value.style==='darkFog'||value.style==='black'||value.style==='hidden'?value.style:null;
  return {
    x:number(value.x,-maxWorldReach,maxWorldReach,0),
    y:number(value.y,-maxWorldHeight,maxWorldHeight,0),
    z:number(value.z,-maxWorldReach,maxWorldReach,0),
    ...(Number.isFinite(value.yaw)?{yaw:number(value.yaw,-360,360,0)}:{}),
    ...(typeof value.message==='string'&&value.message.trim()?{message:value.message.trim().slice(0,120)}:{}),
    ...(style?{style}:{}),
  };
}
const hexColorRe=/^#[0-9a-f]{6}$/i;
export function normalizeSkyZone(value){
  if(!value||typeof value!=='object')return null;
  const skyColor=typeof value.skyColor==='string'&&hexColorRe.test(value.skyColor.trim())?value.skyColor.trim().toLowerCase():null;
  const fogColor=typeof value.fogColor==='string'&&hexColorRe.test(value.fogColor.trim())?value.fogColor.trim().toLowerCase():null;
  if(!skyColor&&!fogColor)return null;
  const out={};
  if(typeof value.label==='string'&&value.label.trim())out.label=value.label.trim().slice(0,48);
  if(skyColor)out.skyColor=skyColor;
  if(fogColor)out.fogColor=fogColor;
  if(Number.isFinite(value.fogNear))out.fogNear=number(value.fogNear,0,500,0);
  if(Number.isFinite(value.fogFar))out.fogFar=number(value.fogFar,1,1000,60);
  if(Number.isFinite(value.sunPower))out.sunPower=number(value.sunPower,0,10,1);
  if(Number.isFinite(value.ambientPower))out.ambientPower=number(value.ambientPower,0,10,1);
  out.fadeSeconds=number(value.fadeSeconds,0.1,10,1.2);
  return out;
}

export function parseMap(input){
  if(typeof input==='string'){
    if(new TextEncoder().encode(input).length>maxMapBytes)throw Error('Cette map dépasse 16 Mo.');
    input=JSON.parse(input);
  }
  if(input?.format!=='gorilla-lab-map'||input.version!==1||!Array.isArray(input.pieces)||input.pieces.length>maxPieces) {
    throw Error('Choisis une map Gorilla Lab v1 avec 0 à '+maxPieces+' pièces.');
  }
  const s=input.spawn??{},boundary=input.boundary,environment=normalizeEnvironment(input.environment);
  const soundZones=normalizeSoundZones(input.soundZones),soundAssets=normalizeSoundAssets(input.soundAssets);
  const traffic=normalizeTraffic(input.traffic),entities=normalizeEntities(input.entities);
  const generators=normalizeMapGenerators(input.generators),generatorIds=new Set(generators.map(entry=>entry.id));
  const arrivals=normalizeArrivals(input.arrivals),roomArrival=normalizeRoomArrival(input.roomArrival);
  const pieces=input.pieces.filter(piece=>
    !isRetiredArenaAsset(piece?.sceneryId)&&!isRetiredArenaModel(piece?.model));
  return {
    format:'gorilla-lab-map',version:1,...(input.arenaBase===true?{arenaBase:true}:{}),...(input.assetLayer===true?{assetLayer:true}:{}),...(input.editableArena===true?{editableArena:true}:{}),name:text(input.name,56,'Ma map'),
    worldSize:number(input.worldSize,24,2048,240),
    ...(['boules','mining','validation','lunar'].includes(input.exercise)?{exercise:input.exercise}:{}),
    ...(environment?{environment}:{}),
    ...(traffic.length?{traffic}:{}),
    ...(generators.length?{generators}:{}),
    ...(arrivals.length?{arrivals}:{}),
    ...(roomArrival?{roomArrival}:{}),...(entities.length?{entities}:{}),
    ...(soundZones.length?{soundZones}:{}),...(soundAssets.length?{soundAssets}:{}),
    ...(boundary?.diameter>0?{boundary:{diameter:number(boundary.diameter,12,2048,650),ceiling:number(boundary.ceiling,3,256,128)}}:{}),
    spawn:{x:number(s.x,-maxWorldReach,maxWorldReach,0),y:number(s.y,-maxWorldHeight,maxWorldHeight,.06),z:number(s.z,-maxWorldReach,maxWorldReach,3),yaw:number(s.yaw,-360,360,0)},
    pieces:pieces.map((p,i)=>{
      if(!p||typeof p!=='object')throw Error('Pièce invalide : '+(i+1));
      const water=normalizeWater(p.water);
      const worldLink=!water&&!p.terrain&&!p.flight?normalizeWorldLink(p.worldLink):null;
      const limit=p.terrain&&!water?maxTerrainSize:maxObjectSize;
      const w=number(p.w,.01,limit,3),d=number(p.d,.01,limit,3);
      const flight=!water&&p.solid===false?normalizeFlight(p.flight):null;
      const surfaceSound=normalizeSurfaceSound(p.surfaceSound),lamp=water?null:normalizeLamp(p);
      const terrain=!water&&p.terrain&&typeof p.terrain==='object'?normalizeTerrain(p.terrain,w*d):null;
      const freeMesh=!water&&!terrain&&p.freeMesh&&typeof p.freeMesh==='object'?normalizeFreeMesh(p.freeMesh):null;
      const model=!water&&!freeMesh&&p.model ? normalizeModelPack({version:1,models:[p.model]}).models[0] : null;
      const surfaceMaterial=!water&&!model&&!lamp?normalizeSurfaceMaterial(p.surfaceMaterial):null;
      const excavation=!water&&!terrain&&!freeMesh&&!model&&!lamp&&!flight&&p.solid!==false&&(!p.primitive||p.primitive==='box')
        ?normalizeExcavation(p.excavation):null;
      const itemDispenser=normalizeItemDispenser(p.itemDispenser);
      const teleportTo=normalizeTeleportTo(p.teleportTo);
      const skyZone=normalizeSkyZone(p.skyZone);
      if(model && !model.parts.length)throw Error('Le modèle doit contenir au moins une forme.');
      return {
        ...normalizeStage(p),name:text(p.name,36,'Pièce '+(i+1)),
        ...(generatorIds.has(p.generatorId)?{generatorId:p.generatorId}:{}),
        ...(worldLink?{worldLink}:{}),
        ...(itemDispenser?{itemDispenser}:{}),
        ...(teleportTo?{teleportTo}:{}),
        ...(skyZone?{skyZone}:{}),
        ...(typeof p.sceneryId==='string'&&/^[a-z0-9-]{1,48}$/i.test(p.sceneryId)?{sceneryId:p.sceneryId}:{}),
        x:number(p.x,-maxWorldReach,maxWorldReach,0),y:number(p.y,-maxWorldHeight,maxWorldHeight,0),z:number(p.z,-maxWorldReach,maxWorldReach,0),
        w,h:number(p.h,.01,256,.5),d,
        pitch:terrain||water||excavation?0:number(p.pitch,-180,180,0),yaw:terrain?terrainQuarterYaw(number(p.yaw,-360,360,0)):number(p.yaw,-360,360,0),roll:terrain||water||excavation?0:number(p.roll,-180,180,0),
        ...(terrain?{terrain}:{}),
        ...(freeMesh?{freeMesh}:{}),
        ...(excavation?{excavation}:{}),
        ...(water?{water}:{}),
        ...(surfaceMaterial?{surfaceMaterial}:{}),
        ...(!water&&!lamp&&typeof p.normalMap==='string'&&p.normalMap.length<=1_000_000&&
          /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\r\n]+$/i.test(p.normalMap)?
          {normalMap:p.normalMap,normalStrength:number(p.normalStrength,0,12,1)}:{}),
        ...(flight?{flight}:{}),...(lamp?{lamp}:{}),
        ...(surfaceSound?{surfaceSound}:{}),
        ...(model?{model}:{}),
        ...(model&&['stretch','metric'].includes(p.modelTextureScale)?{modelTextureScale:p.modelTextureScale}:{}),
        primitive:['sphere','cylinder','cone','torus','capsule','ramp','arch','stairs','vault','shaft','pit','tunnel'].includes(p.primitive)?p.primitive:'box',
        uvScale:number(p.uvScale,.05,100,1),uvOffsetX:number(p.uvOffsetX,-100,100,0),
        uvOffsetY:number(p.uvOffsetY,-100,100,0),uvRotation:number(p.uvRotation,-360,360,0),
        ...(p.worldUv===true?{worldUv:true}:{}),
        material:Math.round(number(p.material,0,16,0)),
        color:typeof p.color==='string'&&/^#[a-f0-9]{6}$/i.test(p.color)?p.color:'#ffffff',
        grip:number(p.grip,0,1.5,.8),gravity:number(p.gravity,.05,2.5,1),bounce:number(p.bounce,0,1.65,1),
        solid:!water&&p.solid!==false,
        texture:typeof p.texture==='string'&&p.texture.length<=1_000_000&&/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\r\n]+$/i.test(p.texture)?p.texture:null,
      };
    }),
  };
}
// arena.js builds all actual surfaces. The editor serializes its boxes in metres
// and degrees, while arenaBase preserves the built-in hills, fixtures and props.
export function arenaMap(boxes){
  return parseMap({
    format:'gorilla-lab-map',version:1,name:'Gorilla Lab — arène de départ',arenaBase:true,
    spawn:{...labSpawn,yaw:0},
    pieces:boxes.filter(box=>box.half&&box.mesh?.isObject3D).map(box=>{
      const angles=new Euler().setFromQuaternion(box.quaternion??box.mesh.quaternion,'YXZ');
      return {name:box.name,x:box.position.x,y:box.position.y,z:box.position.z,
        w:box.half.x*2,h:box.half.y*2,d:box.half.z*2,pitch:angles.x*180/Math.PI,
        yaw:angles.y*180/Math.PI,roll:angles.z*180/Math.PI,material:box.type,
        grip:box.friction,gravity:box.gravity,bounce:box.bounce};
    }),
  });
}
export function exampleMap(){
  const p=(name,x,y,z,w,h,d,material,extra={})=>({name,x,y,z,w,h,d,material,...extra});
  return parseMap({
    format:'gorilla-lab-map',version:1,name:'Parcours exemple',spawn:{x:0,y:.025,z:4,yaw:0},
    pieces:[
      p('Placette',0,-.24,1,13,.48,12,0),
      p('Piste de glace',-5,-.24,-10,5,.48,11,12,surfacePresets.ice),
      p('Piste gravité basse',5,-.24,-10,5,.48,11,3,surfacePresets.moon),
      p('Couloir central',0,-.24,-12,5,.48,14,9),
      p('Rampe',0,.60,-8,3,.32,5,5,{pitch:16}),
      p('Mur gauche',-1.8,1.65,-15, .42,3.3,4.4,2),
      p('Mur droit',1.8,1.65,-16.1,.42,3.3,4.4,2),
      p('Palier caoutchouc',0,1.16,-18,3.6,.35,2,13,surfacePresets.rubber),
    ],
  });
}


export function sphereTestCourse(){
  return {
    format:'gorilla-lab-map',version:1,exercise:'boules',name:'Banc d’essai des boules',worldSize:24,
    spawn:{x:0,y:.04,z:2.3,yaw:0},
    pieces:[
      makePiece({name:'Sol du banc',x:0,y:-.25,z:-2,w:12,h:.5,d:12,material:9}),
      makePiece({name:'Repère de départ',x:0,y:.002,z:2.3,w:1.35,h:.01,d:.58,material:13,color:'#73c8ff',solid:false}),
      makePiece({name:'Zone d’empilement',x:-.84,y:.002,z:0,w:1.56,h:.01,d:1.56,material:13,color:'#ffcd69',solid:false}),
    ],
  };
}

export function thinSurfaceCourse(){
  return {
    format:'gorilla-lab-map',version:1,name:'Parcours appuis fins',worldSize:36,
    spawn:{x:0,y:.06,z:4,yaw:0},
    pieces:[
      makePiece({name:'Sol de récupération',x:0,y:-.25,z:-5,w:13,h:.5,d:26,material:9}),
      makePiece({name:'Contrôle · dalle 20 cm',x:0,y:.32,z:0,w:2.8,h:.20,d:2.4,material:13,color:'#7effa2'}),
      makePiece({name:'Dalle horizontale · 1 cm',x:0,y:.49,z:-3.2,w:2.8,h:.01,d:2.4,material:13,color:'#ffcd61'}),
      makePiece({name:'Dalle inclinée · 1 cm',x:0,y:.55,z:-6.4,w:2.8,h:.01,d:2.4,pitch:-16,material:13,color:'#ff9d61'}),
      makePiece({name:'Mur · 1 cm',x:0,y:1,z:-10,w:3.6,h:2,d:.01,material:13,color:'#62cad5'}),
    ],
  };
}

export function makePiece(fields={}){
  return {name:'Bloc',x:0,y:.25,z:0,w:2,h:.5,d:2,pitch:0,yaw:0,roll:0,material:0,color:'#ffffff',
    grip:.8,gravity:1,bounce:1,solid:true,texture:null,...fields};
}
export function snapPlacement(hit,normal,shape,step=.25){
  if(!hit||!normal||!Number.isFinite(step)||step<=0)return null;
  const n=normal;
  const inverse=new Euler(-shape.pitch*Math.PI/180,-shape.yaw*Math.PI/180,-(shape.roll??0)*Math.PI/180,'ZXY');
  const local=new Vector3(n.x,n.y,n.z).applyEuler(inverse);
  const extent=(Math.abs(local.x)*shape.w+Math.abs(local.y)*shape.h+Math.abs(local.z)*shape.d)*.5;
  const snap=v=>Math.round(v/step)*step;
  let x=snap(hit.x+n.x*extent), y=snap(hit.y+n.y*extent), z=snap(hit.z+n.z*extent);
  // Snap along the surface and preserve the exact face-to-face separation.
  const correction=extent-(x-hit.x)*n.x-(y-hit.y)*n.y-(z-hit.z)*n.z;
  x+=n.x*correction;y+=n.y*correction;z+=n.z*correction;
  if(![x,y,z].every(Number.isFinite)||Math.abs(x)>maxWorldReach||Math.abs(z)>maxWorldReach||Math.abs(y)>maxWorldHeight)return null;
  return {...shape,x,y,z};
}
export const storageKey='gorilla-lab-custom-map-v1';
export function downloadMap(map){
  const blob=new Blob([JSON.stringify(parseMap(map))],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=map.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.gorilla.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}


