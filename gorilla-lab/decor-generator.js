import * as T from 'three';
import {modelBounds,modelLimits,modelShapes,normalizeModelPack} from './model-pack.js';

const roles=['module','wall','floor','light'];
export const generatorLayouts=Object.freeze(['grid','rows','maze','jigsaw','curve']);
export const generatorOutputModes=Object.freeze(['separate','merged-1','merged-3','merged-6']);
export const generatorSockets=Object.freeze(['N','E','S','W']);
const outputChunkCounts={'merged-1':1,'merged-3':3,'merged-6':6};

const numeric=(v,min,max,fallback)=>Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
const name=(v,fallback)=>typeof v==='string'&&v.trim()?v.trim().slice(0,40):fallback;
const round4=v=>Math.round(v*10000)/10000;
const roundDeg=v=>Math.round(v*1000)/1000;
const wrapDeg360=deg=>{const m=((deg%360)+360)%360;return m===360?0:roundDeg(m);};
const wrapDeg180=deg=>{let m=((deg+180)%360+360)%360-180;if(m===-180)m=180;return roundDeg(m);};

export const generatorIdPattern=/^gen-[a-z0-9-]{1,45}$/;
export const generatorRuleLimit=24;
export const generatorGroupLimit=24;

const mapMaterialColors=['#555e6a','#537586','#855443','#a28e61','#bbb8b0','#664527','#794a36','#758291',
  '#293e4b','#626664','#94cfdd','#d1a053','#7cb0cf','#45404b','#40468c','#455d62','#141414'];
const mapMaterialSurfaces=['concrete','plain','concrete','speckle','speckle','wood','plain','plain',
  'ceramic','concrete','plain','plain','plain','plain','plain','ceramic','grid'];

function normalizeAsset(asset){
  if(!asset||typeof asset!=='object'||Array.isArray(asset))return null;
  const keys=['name','w','h','d','yaw','pitch','roll','primitive','material','color','grip','gravity','bounce','solid',
    'texture','normalMap','normalStrength','uvScale','uvRotation','uvOffsetX','uvOffsetY','worldUv','water',
    'model','modelTextureScale','lamp','surfaceMaterial','surfaceSound'];
  const piece=Object.fromEntries(keys.filter(key=>Object.hasOwn(asset,key)).map(key=>[key,asset[key]]));
  piece.name=name(piece.name,'Module');
  for(const key of ['w','h','d'])piece[key]=numeric(piece[key],.05,64,1);
  if(JSON.stringify(piece).length>2_500_000)return null;
  return piece;
}
export function normalizeGeneratorRecipe(raw){
  if(!raw||!Array.isArray(raw.rules)||raw.rules.length>generatorRuleLimit)throw Error('Recette de générateur invalide.');
  const rules=raw.rules.map(rule=>{
    const asset=normalizeAsset(rule?.asset);
    if(!asset)throw Error('Module de générateur invalide ou trop volumineux.');
    const yaws=Array.isArray(rule.yaws)?[...new Set(rule.yaws.filter(yaw=>[0,90,180,270].includes(yaw)))]:[];
    const role=roles.includes(rule.role)?rule.role:'module';
    const hasSockets=Array.isArray(rule.sockets);
    const socketSet=hasSockets?new Set(rule.sockets.map(s=>String(s).toUpperCase()).filter(s=>generatorSockets.includes(s))):null;
    const sockets=hasSockets?generatorSockets.filter(dir=>socketSet.has(dir)):null;
    return {role,asset,weight:numeric(rule.weight,0,100,1),required:role==='module'&&rule.required===true,
      yaws:yaws.length?yaws:[0],...(hasSockets?{sockets}:{})};
  });
  return {
    name:name(raw.name,'Mon générateur'),
    layout:generatorLayouts.includes(raw.layout)?raw.layout:'grid',
    spacing:numeric(raw.spacing,2,64,5),
    gap:numeric(raw.gap,0,32,1),
    density:numeric(raw.density,0,1,.65),
    lights:Math.round(numeric(raw.lights,0,12,3)),
    complexity:Math.round(numeric(raw.complexity,1,10,5)),
    levels:Math.round(numeric(raw.levels,1,4,1)),
    ...(Number.isFinite(raw.levelHeight)?{levelHeight:numeric(raw.levelHeight,1.5,24,4)}:{}),
    bend:numeric(raw.bend,-360,360,0),
    elevation:numeric(raw.elevation,-8,8,0),
    twist:numeric(raw.twist,-90,90,0),
    scaleJitter:numeric(raw.scaleJitter,0,.5,0),
    posJitter:numeric(raw.posJitter,0,2,0),
    outputMode:generatorOutputModes.includes(raw.outputMode)?raw.outputMode:'separate',
    rules,
  };
}
export function normalizeGeneratorZone(raw={}){
  raw=raw??{};
  const w=numeric(raw.w,2,512,24),d=numeric(raw.d,2,512,24);
  const x=numeric(raw.x,-1023+w/2,1023-w/2,0),z=numeric(raw.z,-1023+d/2,1023-d/2,0);
  const reserves=(Array.isArray(raw.reserves)?raw.reserves:[]).slice(0,12).flatMap(rect=>{
    if(!rect||!['x','z','w','d'].every(key=>Number.isFinite(rect[key])))return [];
    const width=numeric(rect.w,.1,w,1),depth=numeric(rect.d,.1,d,1);
    return [{x:numeric(rect.x,x-(w-width)/2,x+(w-width)/2,x),
      z:numeric(rect.z,z-(d-depth)/2,z+(d-depth)/2,z),w:width,d:depth}];
  });
  return {x,z,w,d,y:numeric(raw.y,-19000,19000,0),reserves};
}
export function normalizeMapGenerators(raw){
  if(!Array.isArray(raw))return [];
  const ids=new Set();
  return raw.slice(0,generatorGroupLimit).flatMap(entry=>{
    if(typeof entry?.id!=='string'||!generatorIdPattern.test(entry.id)||ids.has(entry.id))return [];
    try{
      const normalized={id:entry.id,recipe:normalizeGeneratorRecipe(entry.recipe),
        zone:normalizeGeneratorZone(entry.zone),seed:String(entry.seed??'').slice(0,64)};
      ids.add(entry.id);
      return [normalized];
    }catch{return [];}
  });
}

function seededRandom(seed){
  let state=2166136261;
  for(const char of String(seed))state=Math.imul(state^char.codePointAt(0),16777619)>>>0;
  return ()=>{
    state=(state+0x6d2b79f5)>>>0;
    let value=Math.imul(state^(state>>>15),state|1);
    value^=value+Math.imul(value^(value>>>7),value|61);
    return ((value^(value>>>14))>>>0)/4294967296;
  };
}
function hashSlug(text){
  let h=2166136261;
  for(const ch of String(text))h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;
  return h.toString(36).slice(0,8);
}
function makeStructureModelId(baseName,suffix){
  const clean=String(baseName||'gen').normalize('NFD').replace(/\p{Diacritic}/gu,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,22)||'gen';
  const tail=String(suffix||'0').toLowerCase().replace(/[^a-z0-9-]+/g,'').slice(0,18)||'0';
  return (`custom-model-gen-${clean}-${tail}`).slice(0,60).replace(/-+$/,'');
}
function weighted(rules,random){
  const total=rules.reduce((sum,rule)=>sum+rule.weight,0);
  if(total<=0)return rules[0];
  let rest=random()*total;
  return rules.find(rule=>(rest-=rule.weight)<0)??rules.at(-1);
}
function overlaps(a,b,gap=0){return Math.abs(a.x-b.x)*2<a.w+b.w+gap&&Math.abs(a.z-b.z)*2<a.d+b.d+gap;}

const ccwRing=['N','W','S','E'];
const dirOffsets={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]};
const oppositeDir={N:'S',S:'N',E:'W',W:'E'};
function rotateSockets(sockets,yaw){
  const step=(((Math.round((yaw||0)/90))%4)+4)%4;
  return sockets.map(dir=>ccwRing[(ccwRing.indexOf(dir)+step)%4]);
}

function resolvePieceColor(piece){
  if(piece.surfaceMaterial)return '#ffffff';
  if(typeof piece.color==='string'&&/^#[a-f0-9]{6}$/i.test(piece.color)){
    if(piece.color.toLowerCase()!=='#ffffff'||piece.texture)return piece.color;
  }
  const idx=Number.isInteger(piece.material)?piece.material:0;
  return mapMaterialColors[idx]??'#a8b0b8';
}
function pieceToModelParts(piece){
  const pieceQuat=new T.Quaternion().setFromEuler(new T.Euler(
    T.MathUtils.degToRad(piece.pitch||0),
    T.MathUtils.degToRad(piece.yaw||0),
    T.MathUtils.degToRad(piece.roll||0),'YXZ'));
  const piecePos=new T.Vector3(piece.x||0,piece.y||0,piece.z||0);
  if(piece.model?.parts?.length){
    const subBounds=modelBounds(piece.model);
    const subCenter=subBounds.getCenter(new T.Vector3());
    const subSize=subBounds.getSize(new T.Vector3()).max(new T.Vector3(1e-5,1e-5,1e-5));
    const ratio=new T.Vector3((piece.w||1)/subSize.x,(piece.h||1)/subSize.y,(piece.d||1)/subSize.z);
    const xAxis=new T.Vector3(1,0,0),yAxis=new T.Vector3(0,1,0),zAxis=new T.Vector3(0,0,1);
    return piece.model.parts.map(sub=>{
      const subQuat=new T.Quaternion().setFromEuler(new T.Euler(
        ...(sub.rotation??[0,0,0]).map(T.MathUtils.degToRad),'ZYX'));
      const worldPos=new T.Vector3(...(sub.position??[0,0,0])).sub(subCenter).multiply(ratio)
        .applyQuaternion(pieceQuat).add(piecePos);
      const worldQuat=pieceQuat.clone().multiply(subQuat);
      const worldEuler=new T.Euler().setFromQuaternion(worldQuat,'ZYX');
      const sx=xAxis.clone().applyQuaternion(subQuat).multiply(ratio).length()*(sub.scale?.[0]??1);
      const sy=yAxis.clone().applyQuaternion(subQuat).multiply(ratio).length()*(sub.scale?.[1]??1);
      const sz=zAxis.clone().applyQuaternion(subQuat).multiply(ratio).length()*(sub.scale?.[2]??1);
      const zone=piece.solid===false?'pass':sub.zone;
      return {
        name:sub.name||piece.name||'Pièce',
        shape:sub.shape&&Object.hasOwn(modelShapes,sub.shape)?sub.shape:'box',
        ...(sub.assetId?{assetId:sub.assetId}:{}),
        ...(sub.profile?{profile:structuredClone(sub.profile)}:{}),
        position:[round4(worldPos.x),round4(worldPos.y),round4(worldPos.z)],
        rotation:[roundDeg(T.MathUtils.radToDeg(worldEuler.x)),roundDeg(T.MathUtils.radToDeg(worldEuler.y)),roundDeg(T.MathUtils.radToDeg(worldEuler.z))],
        scale:[round4(Math.max(.01,sx)),round4(Math.max(.01,sy)),round4(Math.max(.01,sz))],
        color:sub.color||'#ffffff',
        surface:sub.surface||'plain',
        ...(zone?{zone}:{}),
        ...(sub.finish?{finish:sub.finish}:{}),
        ...(sub.surfaceMaterial?{surfaceMaterial:structuredClone(sub.surfaceMaterial)}:{}),
        ...(sub.texture?{texture:sub.texture}:{}),
        ...(sub.uv?{uv:structuredClone(sub.uv)}:{}),
      };
    });
  }
  const shape=piece.primitive&&Object.hasOwn(modelShapes,piece.primitive)&&piece.primitive!=='asset'&&piece.primitive!=='custom'
    ?piece.primitive:'box';
  const euler=new T.Euler().setFromQuaternion(pieceQuat,'ZYX');
  const matIndex=Number.isInteger(piece.material)?piece.material:0;
  return [{
    name:piece.name||'Pièce',
    shape,
    position:[round4(piecePos.x),round4(piecePos.y),round4(piecePos.z)],
    rotation:[roundDeg(T.MathUtils.radToDeg(euler.x)),roundDeg(T.MathUtils.radToDeg(euler.y)),roundDeg(T.MathUtils.radToDeg(euler.z))],
    scale:[round4(Math.max(.01,piece.w||1)),round4(Math.max(.01,piece.h||1)),round4(Math.max(.01,piece.d||1))],
    color:resolvePieceColor(piece),
    surface:mapMaterialSurfaces[matIndex]??'plain',
    ...(piece.solid===false?{zone:'pass'}:{}),
    ...(piece.surfaceMaterial?{surfaceMaterial:structuredClone(piece.surfaceMaterial)}:{}),
    ...(typeof piece.texture==='string'&&piece.texture.length<=modelLimits.textureBytes?{texture:piece.texture}:{}),
  }];
}

function packPartsIntoPiece(parts,baseName,chunkIndex,totalChunks,samplePiece){
  const bounds=modelBounds({parts});
  const center=bounds.getCenter(new T.Vector3());
  const size=bounds.getSize(new T.Vector3()).max(new T.Vector3(.05,.05,.05));
  const centeredParts=parts.map(part=>({
    ...part,
    position:[round4(part.position[0]-center.x),round4(part.position[1]-center.y),round4(part.position[2]-center.z)],
  }));
  const title=name(totalChunks>1?`${baseName} (${chunkIndex+1}/${totalChunks})`:baseName,'Structure');
  const sig=hashSlug(`${baseName}:${chunkIndex}:${centeredParts.length}:${round4(center.x)}:${round4(center.y)}:${round4(center.z)}`);
  const modelId=makeStructureModelId(baseName,`${chunkIndex}-${sig}`);
  const model=normalizeModelPack({version:1,models:[{
    id:modelId,name:title,kind:'structure',inGame:false,partCollisions:true,
    properties:{grabbable:false,frozen:true,collidable:true,supportWhileHeld:false},
    parts:centeredParts,
  }]}).models[0];
  return {
    name:title,
    x:round4(center.x),y:round4(center.y),z:round4(center.z),
    w:round4(size.x),h:round4(size.y),d:round4(size.z),
    pitch:0,yaw:0,roll:0,
    material:samplePiece?.material??0,
    color:'#ffffff',
    grip:samplePiece?.grip??.8,
    gravity:samplePiece?.gravity??1,
    bounce:samplePiece?.bounce??1,
    solid:centeredParts.some(part=>part.zone!=='pass'),
    model,
  };
}

export function mergeGeneratedPieces(pieces,chunkCount=1,baseName='Structure'){
  if(!Array.isArray(pieces)||!pieces.length)return [];
  const separate=[],items=[];
  const maxParts=modelLimits.structureParts;
  const maxChunkBytes=1_800_000;
  pieces.forEach((piece,index)=>{
    if(!piece||typeof piece!=='object')return;
    if(piece.lamp||piece.water||piece.terrain){separate.push(piece);return;}
    const parts=pieceToModelParts(piece);
    if(!parts.length)return;
    const bytes=parts.reduce((sum,p)=>sum+180+(p.texture?.length??0),0);
    items.push({piece,parts,bytes,x:piece.x||0,y:piece.y||0,z:piece.z||0,index});
  });
  if(!items.length)return separate;
  const target=Math.max(1,Math.min(64,Math.round(chunkCount)||1));

  function splitCluster(list,k){
    const totalParts=list.reduce((sum,item)=>sum+item.parts.length,0);
    const totalBytes=list.reduce((sum,item)=>sum+item.bytes,0);
    const minK=Math.max(1,Math.ceil(totalParts/maxParts),Math.ceil(totalBytes/maxChunkBytes));
    const count=Math.min(list.length,Math.max(k,minK));
    if(count<=1||list.length<=1)return [list];
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const item of list){
      if(item.x<minX)minX=item.x;if(item.x>maxX)maxX=item.x;
      if(item.y<minY)minY=item.y;if(item.y>maxY)maxY=item.y;
      if(item.z<minZ)minZ=item.z;if(item.z>maxZ)maxZ=item.z;
    }
    const dx=maxX-minX,dy=maxY-minY,dz=maxZ-minZ;
    const axis=dx>=dz&&dx>=dy?'x':dz>=dy?'z':'y';
    const sorted=list.slice().sort((a,b)=>a[axis]-b[axis]||a.index-b.index);
    const leftK=Math.floor(count/2),rightK=count-leftK;
    const targetLeftParts=totalParts*(leftK/count);
    let acc=0,cut=1;
    for(let i=0;i<sorted.length-1;i++){
      acc+=sorted[i].parts.length;
      cut=i+1;
      if(acc>=targetLeftParts)break;
    }
    return [...splitCluster(sorted.slice(0,cut),leftK),...splitCluster(sorted.slice(cut),rightK)];
  }

  const rawClusters=splitCluster(items,target);
  const finalChunks=[];
  for(const cluster of rawClusters){
    const flatParts=cluster.flatMap(item=>item.parts);
    const sample=cluster[0].piece;
    let bucket=[],bucketBytes=0;
    for(const part of flatParts){
      const partBytes=180+(part.texture?.length??0);
      if(bucket.length&&(bucket.length>=maxParts||bucketBytes+partBytes>maxChunkBytes)){
        finalChunks.push({parts:bucket,sample});
        bucket=[];bucketBytes=0;
      }
      bucket.push(part);bucketBytes+=partBytes;
    }
    if(bucket.length)finalChunks.push({parts:bucket,sample});
  }
  const merged=finalChunks.map((chunk,idx)=>packPartsIntoPiece(chunk.parts,baseName,idx,finalChunks.length,chunk.sample));
  return [...merged,...separate];
}

export function buildStructureAssetFromPieces(pieces,title='Module personnalisé'){
  if(!Array.isArray(pieces)||!pieces.length)return null;
  const valid=pieces.filter(piece=>piece&&typeof piece==='object'&&!piece.lamp&&!piece.water&&!piece.terrain);
  const source=valid.length?valid:pieces.filter(piece=>piece&&typeof piece==='object');
  if(!source.length)return null;
  const parts=source.flatMap(piece=>pieceToModelParts(piece));
  if(!parts.length)return null;
  if(parts.length>modelLimits.structureParts){
    throw Error(`Un module personnalisé accepte au maximum ${modelLimits.structureParts} éléments.`);
  }
  const packed=packPartsIntoPiece(parts,name(title,'Module personnalisé'),0,1,source[0]);
  return normalizeAsset({
    name:packed.name,w:packed.w,h:packed.h,d:packed.d,
    material:packed.material,color:packed.color,grip:packed.grip,gravity:packed.gravity,bounce:packed.bounce,
    solid:packed.solid,model:packed.model,
  });
}

const floor={name:'Dalle du secteur',primitive:'box',w:1,h:.2,d:1,material:9,color:'#aaa291',solid:true};
const wall={name:'Cloison du secteur',primitive:'box',w:1,h:2.65,d:.2,material:9,color:'#ded099',solid:true};
const light={name:'Néon du secteur',primitive:'box',w:1.55,h:.1,d:.28,material:14,color:'#fff1c8',
  solid:false,lamp:{color:'#fff1c8',power:35,range:6}};
const moduleRule=(asset,weight=1,yaws=[0],sockets=undefined)=>({role:'module',asset,weight,yaws,...(sockets?{sockets}:{})});

function facade(id,title,height,surface,tint){
  const element=(label,position,scale,color,material='plain')=>
    ({name:label,shape:'box',position,rotation:[0,0,0],scale,color,surface:material});
  return {
    name:title,w:4.2,h:height,d:1.15,
    model:{id:'custom-model-gen-'+id,name:title,kind:'structure',parts:[
      element('Maçonnerie',[0,0,0],[4.2,height,1.05],tint,surface),
      element('Corniche',[0,height/2-.085,.045],[4.2,.17,1.1],'#a69480'),
      element('Porte',[0,-height/2+.92,.54],[.93,1.84,.12],'#354952'),
      ...[-1.28,1.28].flatMap(x=>[
        element('Cadre',[x,.16,.54],[1.02,1.07,.12],'#ded4be'),
        element('Vitre',[x,.16,.61],[.83,.9,.03],'#759eae'),
        element('Traverse',[x,.16,.64],[.83,.04,.04],'#ded4be'),
      ]),
    ]},
  };
}

function dungeonTile(id,title,openDirs,extra=[]){
  const w=6,h=3.8,d=6,t=.36,open=new Set(openDirs);
  const parts=[
    {name:'Dalle',shape:'box',position:[0,-h/2+.14,0],rotation:[0,0,0],scale:[w,.28,d],color:'#6d7176',surface:'concrete'},
  ];
  if(!open.has('N'))parts.push({name:'Mur N',shape:'box',position:[0,.14,-d/2+t/2],rotation:[0,0,0],scale:[w,h-.28,t],color:'#8d8476',surface:'concrete'});
  if(!open.has('S'))parts.push({name:'Mur S',shape:'box',position:[0,.14,d/2-t/2],rotation:[0,0,0],scale:[w,h-.28,t],color:'#8d8476',surface:'concrete'});
  if(!open.has('E'))parts.push({name:'Mur E',shape:'box',position:[w/2-t/2,.14,0],rotation:[0,0,0],scale:[t,h-.28,d],color:'#837a6d',surface:'concrete'});
  if(!open.has('W'))parts.push({name:'Mur O',shape:'box',position:[-w/2+t/2,.14,0],rotation:[0,0,0],scale:[t,h-.28,d],color:'#837a6d',surface:'concrete'});
  for(const part of extra)parts.push(part);
  return {
    name:title,w,h,d,solid:true,
    model:{id:'custom-model-gen-jigsaw-'+id,name:title,kind:'structure',partCollisions:true,parts},
  };
}

export const generatorPresets=[
  normalizeGeneratorRecipe({name:'Rue des façades',layout:'rows',spacing:6,gap:1.2,density:1,rules:[
    moduleRule(facade('brick','Façade brique',3.2,'concrete','#b87561')),
    moduleRule(facade('stone','Façade pierre',3.8,'ceramic','#d5c3a5'),.8),
    moduleRule(facade('slate','Façade ardoise',2.8,'grid','#8299a1'),.5),
    {role:'floor',asset:{...floor,name:'Chaussée',material:0,color:'#b6b9b8'},weight:1},
  ]}),
  normalizeGeneratorRecipe({name:'Labyrinthe de bureaux',layout:'maze',spacing:4,gap:.8,density:.24,lights:3,rules:[
    {role:'wall',asset:wall,weight:1},{role:'floor',asset:floor,weight:1},{role:'light',asset:light,weight:1},
    moduleRule({name:'Caisse',w:.65,h:.65,d:.65,material:5,color:'#a88860'},2,[0,90]),
    moduleRule({name:'Colonne',w:.4,h:2,d:.4,material:9,color:'#d2b88e'}),
  ]}),
  normalizeGeneratorRecipe({name:'Poolrooms — Labyrinthe d’arches',layout:'maze',spacing:9,gap:1.6,density:.38,lights:2,rules:[
    {role:'wall',asset:{name:'Cloison carrelée',primitive:'arch',w:1,h:5.4,d:.9,material:8,color:'#e6efef',solid:true,uvScale:.35,worldUv:true},weight:3},
    {role:'wall',asset:{name:'Mur carrelé',primitive:'box',w:1,h:5.4,d:.9,material:8,color:'#e9f1f1',solid:true,uvScale:.35,worldUv:true},weight:1},
    {role:'floor',asset:{name:'Fond carrelé',primitive:'box',w:1,h:.45,d:1,material:8,color:'#b7d5d6',solid:true,uvScale:.35,worldUv:true},weight:1},
    {role:'light',asset:{name:'Dalle froide',primitive:'box',w:1.3,h:.08,d:1.6,material:8,color:'#eef9ff',solid:false,lamp:{color:'#eef9ff',power:12,range:14}},weight:1},
    moduleRule({name:'Colonne carrelée',primitive:'cylinder',w:1.0,h:5.4,d:1.0,material:8,color:'#eaf2f1',uvScale:.35,worldUv:true},2,[0]),
    moduleRule({name:'Îlot carrelé',primitive:'box',w:2.7,h:1.8,d:2.7,material:8,color:'#f0f5f4',uvScale:.35,worldUv:true},1,[0,90]),
  ]}),
  normalizeGeneratorRecipe({
    name:'Jigsaw — Donjon & Couloirs (N/S/E/O)',layout:'jigsaw',spacing:6,gap:0,density:.85,complexity:6,levels:1,lights:4,outputMode:'merged-3',
    rules:[
      moduleRule(dungeonTile('straight','Couloir droit',['N','S']),3,[0,90],['N','S']),
      moduleRule(dungeonTile('arch','Couloir à arche',['N','S'],[
        {name:'Arche',shape:'arch',position:[0,.14,0],rotation:[0,0,0],scale:[5.28,3.52,.72],color:'#a59c8b',surface:'speckle'},
      ]),2,[0,90],['N','S']),
      moduleRule(dungeonTile('corner','Virage',['N','E'],[
        {name:'Pilier angle',shape:'cylinder',position:[2.4,.14,-2.4],rotation:[0,0,0],scale:[.55,3.52,.55],color:'#a39988',surface:'concrete'},
      ]),2.5,[0,90,180,270],['N','E']),
      moduleRule(dungeonTile('tee','Carrefour en T',['N','E','W'],[
        {name:'Pilier NE',shape:'cylinder',position:[2.45,.14,-2.45],rotation:[0,0,0],scale:[.5,3.52,.5],color:'#a39988',surface:'concrete'},
        {name:'Pilier NO',shape:'cylinder',position:[-2.45,.14,-2.45],rotation:[0,0,0],scale:[.5,3.52,.5],color:'#a39988',surface:'concrete'},
      ]),2,[0,90,180,270],['N','E','W']),
      moduleRule(dungeonTile('cross','Salle croisée',['N','E','S','W'],[
        {name:'Pilier NE',shape:'cylinder',position:[2.45,.14,-2.45],rotation:[0,0,0],scale:[.55,3.52,.55],color:'#b1a692',surface:'speckle'},
        {name:'Pilier NO',shape:'cylinder',position:[-2.45,.14,-2.45],rotation:[0,0,0],scale:[.55,3.52,.55],color:'#b1a692',surface:'speckle'},
        {name:'Pilier SE',shape:'cylinder',position:[2.45,.14,2.45],rotation:[0,0,0],scale:[.55,3.52,.55],color:'#b1a692',surface:'speckle'},
        {name:'Pilier SO',shape:'cylinder',position:[-2.45,.14,2.45],rotation:[0,0,0],scale:[.55,3.52,.55],color:'#b1a692',surface:'speckle'},
      ]),1.5,[0],['N','E','S','W']),
      moduleRule(dungeonTile('cap','Alcôve / Impasse',['N']),1,[0,90,180,270],['N']),
      {role:'light',asset:{name:'Torche de voûte',primitive:'box',w:.55,h:.18,d:.55,material:14,color:'#ffcf86',solid:false,lamp:{color:'#ffcf86',power:26,range:11}},weight:1},
    ],
  }),
  normalizeGeneratorRecipe({
    name:'Courbe — Colonnade en spirale',layout:'curve',spacing:4,gap:.4,density:1,complexity:6,levels:1,lights:0,
    bend:240,elevation:.4,twist:0,scaleJitter:0,posJitter:0,outputMode:'merged-1',
    rules:[
      moduleRule({name:'Arche classique',primitive:'arch',w:3.6,h:4.2,d:.85,material:4,color:'#dfd8c8',solid:true},3,[90]),
      moduleRule({name:'Colonne dorique',primitive:'cylinder',w:.75,h:4.2,d:.75,material:4,color:'#e6dfd1',solid:true},2,[0]),
      moduleRule({name:'Escalier en pierre',primitive:'stairs',w:3.2,h:1.2,d:2.4,material:9,color:'#cbc6ba',solid:true},1.5,[270]),
    ],
  }),
];

function computeLevelHeight(recipe){
  if(Number.isFinite(recipe.levelHeight))return recipe.levelHeight;
  const heights=recipe.rules.filter(r=>r.role==='wall'||r.role==='module').map(r=>r.asset.h||0);
  return Math.min(24,Math.max(3,...heights,4));
}

function hasActiveDeformers(recipe){
  return Boolean(recipe.bend||recipe.elevation||recipe.twist||recipe.scaleJitter||recipe.posJitter);
}

function applyBlenderDeformers(pieces,recipe,zone,random){
  const bendRad=(recipe.bend||0)*Math.PI/180;
  const hasBend=Math.abs(bendRad)>1e-5;
  const bendRadius=hasBend?Math.max(zone.w,recipe.spacing*2)/bendRad:0;
  for(const piece of pieces){
    const isBaseSlab=piece.w>=zone.w*.95&&piece.d>=zone.d*.95&&!piece.lamp;
    const lx=piece.x-zone.x,lz=piece.z-zone.z;
    const step=(lx+zone.w/2)/Math.max(1,recipe.spacing);
    if(recipe.scaleJitter>0&&!isBaseSlab){
      const s=Math.max(.15,1+(random()*2-1)*recipe.scaleJitter);
      const oldH=piece.h;
      piece.w=round4(piece.w*s);piece.h=round4(piece.h*s);piece.d=round4(piece.d*s);
      piece.y=round4(piece.y+(piece.h-oldH)/2);
    }
    if(recipe.posJitter>0&&!isBaseSlab){
      piece.x=round4(piece.x+(random()*2-1)*recipe.posJitter);
      piece.z=round4(piece.z+(random()*2-1)*recipe.posJitter);
    }
    if(recipe.elevation&&!isBaseSlab){
      piece.y=round4(piece.y+step*recipe.elevation);
    }
    if(recipe.twist&&!isBaseSlab){
      const twistStep=(piece.x-zone.x)/Math.max(1,recipe.spacing);
      piece.roll=wrapDeg180((piece.roll||0)+twistStep*recipe.twist);
    }
    if(hasBend&&!isBaseSlab){
      const curLx=piece.x-zone.x,curLz=piece.z-zone.z;
      const theta=curLx/bendRadius;
      const r=bendRadius-curLz;
      piece.x=round4(zone.x+Math.sin(theta)*r);
      piece.z=round4(zone.z+bendRadius-Math.cos(theta)*r);
      piece.yaw=wrapDeg360((piece.yaw||0)-theta*180/Math.PI);
    }
  }
}

function generateJigsaw(recipe,zone,random,emit,choose){
  const columns=Math.max(1,Math.floor(zone.w/recipe.spacing));
  const rows=Math.max(1,Math.floor(zone.d/recipe.spacing));
  if(columns*rows>2048)throw Error('Zone trop grande pour ce pas. Augmente l’espacement.');
  const width=zone.w/columns,depth=zone.d/rows;
  const left=zone.x-zone.w/2,front=zone.z-zone.d/2;
  const cells=Array.from({length:columns*rows},(_,index)=>{
    const col=index%columns,row=Math.floor(index/columns);
    return {col,row,x:left+(col+.5)*width,z:front+(row+.5)*depth,index,w:width,d:depth};
  });
  const modules=recipe.rules.filter(rule=>rule.role==='module');
  const levelHeight=computeLevelHeight(recipe);
  const variants=modules.flatMap((rule,ruleIndex)=>{
    const baseSockets=Array.isArray(rule.sockets)?rule.sockets
      :(['arch','vault'].includes(rule.asset.primitive)?['N','S']:['N','E','S','W']);
    return rule.yaws.map(yaw=>{
      const sockets=rotateSockets(baseSockets,yaw);
      return {rule,ruleIndex,yaw,sockets,socketSet:new Set(sockets)};
    });
  });
  const baseFloor=choose('floor');
  if(baseFloor)emit(baseFloor,{x:zone.x,z:zone.z,y:zone.y-baseFloor.h/2,w:zone.w,d:zone.d});
  if(!variants.length)return;

  const totalCells=columns*rows;
  const fillFactor=Math.min(1,Math.max(.18,recipe.density*(.45+recipe.complexity*.075)));
  const maxCells=Math.max(1,Math.round(totalCells*fillFactor));
  const blocked=new Set(cells.filter(c=>zone.reserves.some(rect=>overlaps(c,rect))).map(c=>c.index));

  for(let lvl=0;lvl<recipe.levels;lvl++){
    const floorY=zone.y+lvl*levelHeight;
    const placed=new Map();
    const placedRuleIndices=new Set();

    const cellAt=(col,row)=>col>=0&&col<columns&&row>=0&&row<rows?cells[row*columns+col]:null;
    const strictMatches=(cell,variant)=>{
      for(const dir of generatorSockets){
        const [dc,dr]=dirOffsets[dir];
        const nb=cellAt(cell.col+dc,cell.row+dr);
        if(!nb)continue;
        const nbEntry=placed.get(nb.index);
        if(nbEntry&&variant.socketSet.has(dir)!==nbEntry.variant.socketSet.has(oppositeDir[dir]))return false;
      }
      return true;
    };
    const exteriorLeaks=(cell,variant)=>{
      let leaks=0;
      for(const dir of variant.sockets){
        const [dc,dr]=dirOffsets[dir];
        const nb=cellAt(cell.col+dc,cell.row+dr);
        if(!nb||blocked.has(nb.index))leaks++;
      }
      return leaks;
    };
    const newOpenings=(cell,variant)=>{
      let open=0;
      for(const dir of variant.sockets){
        const [dc,dr]=dirOffsets[dir];
        const nb=cellAt(cell.col+dc,cell.row+dr);
        if(nb&&!blocked.has(nb.index)&&!placed.has(nb.index))open++;
      }
      return open;
    };
    const pickVariant=(cell,closing)=>{
      const matching=variants.filter(v=>strictMatches(cell,v));
      if(!matching.length)return null;
      const clean=matching.filter(v=>exteriorLeaks(cell,v)===0);
      let pool=clean.length?clean:matching;
      if(closing){
        const minNew=Math.min(...pool.map(v=>newOpenings(cell,v)));
        pool=pool.filter(v=>newOpenings(cell,v)===minNew);
      }else if(placed.size<maxCells*.5){
        const growers=pool.filter(v=>newOpenings(cell,v)>0);
        if(growers.length)pool=growers;
      }
      const scored=pool.map(variant=>{
        const deg=variant.sockets.length;
        let w=Math.max(.05,variant.rule.weight);
        if(variant.rule.required&&!placedRuleIndices.has(variant.ruleIndex))w*=6;
        if(!closing){
          if(recipe.complexity<=3){
            w*=deg===2?1.8:deg===1?.7:.75;
          }else{
            w*=1+(deg-1)*(recipe.complexity/6);
          }
        }
        return {variant,weight:w};
      });
      const total=scored.reduce((s,e)=>s+e.weight,0);
      let rest=random()*total;
      return (scored.find(e=>(rest-=e.weight)<0)??scored.at(-1)).variant;
    };

    const frontier=[];
    const inFrontier=new Set();
    const enqueueNeighbors=(cell,variant)=>{
      for(const dir of variant.sockets){
        const [dc,dr]=dirOffsets[dir];
        const nb=cellAt(cell.col+dc,cell.row+dr);
        if(!nb||blocked.has(nb.index)||placed.has(nb.index)||inFrontier.has(nb.index))continue;
        inFrontier.add(nb.index);
        frontier.push(nb);
      }
    };

    const available=cells.filter(c=>!blocked.has(c.index));
    if(!available.length){
      const missing=modules.find(r=>r.required);
      if(missing)throw Error('Aucun emplacement libre pour « '+missing.asset.name+' ».');
      continue;
    }

    const centerCol=(columns-1)/2,centerRow=(rows-1)/2;
    const seedCandidates=available.slice().sort((a,b)=>
      (Math.hypot(a.col-centerCol,a.row-centerRow)-Math.hypot(b.col-centerCol,b.row-centerRow)));
    const seedBand=seedCandidates.slice(0,Math.max(1,Math.min(seedCandidates.length,4)));
    const seedCell=seedBand[Math.floor(random()*seedBand.length)];
    const seedVariant=pickVariant(seedCell,false);
    if(seedVariant){
      placed.set(seedCell.index,{cell:seedCell,variant:seedVariant});
      placedRuleIndices.add(seedVariant.ruleIndex);
      enqueueNeighbors(seedCell,seedVariant);
    }

    while(frontier.length){
      const useStack=recipe.complexity<=4&&random()<.55;
      const cell=useStack?frontier.pop():frontier.shift();
      if(placed.has(cell.index)||blocked.has(cell.index))continue;
      const closing=placed.size>=maxCells;
      const variant=pickVariant(cell,closing);
      if(!variant)continue;
      placed.set(cell.index,{cell,variant});
      placedRuleIndices.add(variant.ruleIndex);
      enqueueNeighbors(cell,variant);
    }

    // Ensure any required module is placed if still missing on floor 0.
    if(lvl===0){
      for(let ri=0;ri<modules.length;ri++){
        const rule=modules[ri];
        if(!rule.required||placedRuleIndices.has(ri))continue;
        const ruleVariants=variants.filter(v=>v.ruleIndex===ri);
        const freeCells=available.filter(c=>!placed.has(c.index));
        let done=false;
        for(const c of freeCells){
          const match=ruleVariants.find(v=>strictMatches(c,v));
          if(match){placed.set(c.index,{cell:c,variant:match});placedRuleIndices.add(ri);done=true;break;}
        }
        if(!done)throw Error('Aucun emplacement libre pour « '+rule.asset.name+' ».');
      }
    }

    let placedCount=0;
    for(const {cell,variant} of placed.values()){
      const asset=variant.rule.asset;
      const hasSocket=variant.sockets.length>0;
      let w=asset.w,d=asset.d;
      if(hasSocket&&Math.abs(asset.w-asset.d)<.05){
        w=width;d=depth;
      }else if(hasSocket){
        const turned=variant.yaw%180!==0;
        const span=turned?depth:width;
        if(asset.w>=recipe.spacing*.5)w=span;
      }
      if(lvl>0&&baseFloor){
        emit(baseFloor,{x:cell.x,z:cell.z,y:floorY-baseFloor.h/2,w:width,d:depth});
      }
      emit(asset,{x:cell.x,z:cell.z,y:floorY+asset.h/2,w,h:asset.h,d,yaw:variant.yaw%360,solid:asset.solid!==false});
      placedCount++;
      if(recipe.lights&&placedCount%recipe.lights===0){
        const lamp=choose('light');
        if(lamp)emit(lamp,{x:cell.x,z:cell.z,y:floorY+Math.max(2.2,asset.h-.35),solid:false});
      }
    }
  }
}

function generateCurve(recipe,zone,random,emit,choose){
  const modules=recipe.rules.filter(rule=>rule.role==='module');
  const baseFloor=choose('floor');
  if(baseFloor)emit(baseFloor,{x:zone.x,z:zone.z,y:zone.y-baseFloor.h/2,w:zone.w,d:zone.d});
  if(!modules.length)return;

  const bendDeg=recipe.bend||0;
  const hasBend=Math.abs(bendDeg)>=1e-4;
  const radius=Math.max(recipe.spacing*.75,Math.min(zone.w,zone.d)*.42);
  const rawSteps=hasBend
    ?Math.max(2,Math.round((radius*Math.abs(bendDeg)*Math.PI/180)/recipe.spacing)+1)
    :Math.max(1,Math.floor(zone.w/recipe.spacing));
  const densityFactor=Math.max(.1,recipe.density);
  const complexityFactor=.7+recipe.complexity*.06;
  const requiredRules=modules.filter(rule=>rule.required);
  const count=Math.max(requiredRules.length||1,Math.min(256,Math.round(rawSteps*densityFactor*complexityFactor)));
  const isFullFlatCircle=hasBend&&Math.abs(Math.abs(bendDeg)-360)<1e-3&&Math.abs(recipe.elevation)<1e-3;
  const levelHeight=computeLevelHeight(recipe);

  for(let lvl=0;lvl<recipe.levels;lvl++){
    const floorY=zone.y+lvl*levelHeight;
    const plan=new Array(count).fill(null);
    if(lvl===0){
      const indices=Array.from({length:count},(_,i)=>i);
      for(const rule of requiredRules){
        if(!indices.length)throw Error('Aucun emplacement libre pour « '+rule.asset.name+' ».');
        const pick=indices.splice(Math.floor(random()*indices.length),1)[0];
        plan[pick]=rule;
      }
    }
    for(let i=0;i<count;i++){
      if(!plan[i])plan[i]=weighted(modules,random);
    }
    let placedRequired=new Set();
    for(let i=0;i<count;i++){
      const rule=plan[i];
      if(!rule)continue;
      const t=isFullFlatCircle?i/count:(count>1?i/(count-1):.5);
      let x,z,pathYaw;
      if(!hasBend){
        x=zone.x+(i-(count-1)/2)*recipe.spacing;
        z=zone.z;
        pathYaw=0;
      }else{
        const totalRad=bendDeg*Math.PI/180;
        const theta=-totalRad/2+t*totalRad;
        x=zone.x+Math.sin(theta)*radius;
        z=zone.z-Math.cos(theta)*radius;
        pathYaw=-theta*180/Math.PI;
      }
      const baseYaw=rule.yaws[Math.floor(random()*rule.yaws.length)];
      const scaleFactor=recipe.scaleJitter>0?Math.max(.15,1+(random()*2-1)*recipe.scaleJitter):1;
      const jx=recipe.posJitter>0?(random()*2-1)*recipe.posJitter:0;
      const jz=recipe.posJitter>0?(random()*2-1)*recipe.posJitter:0;
      const w=round4(rule.asset.w*scaleFactor),h=round4(rule.asset.h*scaleFactor),d=round4(rule.asset.d*scaleFactor);
      const px=round4(x+jx),pz=round4(z+jz);
      const py=round4(floorY+h/2+i*recipe.elevation);
      const yaw=wrapDeg360(pathYaw+baseYaw);
      const roll=wrapDeg180((rule.asset.roll||0)+i*recipe.twist);
      const footprint={x:px,z:pz,w,d};
      if(zone.reserves.some(rect=>overlaps(footprint,rect)))continue;
      emit(rule.asset,{x:px,y:py,z:pz,w,h,d,yaw,roll,solid:rule.asset.solid!==false});
      if(rule.required)placedRequired.add(rule);
      if(recipe.lights&&(i+1)%recipe.lights===0){
        const lamp=choose('light');
        if(lamp)emit(lamp,{x:px,y:round4(py+h/2+.3),z:pz,solid:false});
      }
    }
    if(lvl===0){
      for(const rule of requiredRules){
        if(!placedRequired.has(rule))throw Error('Aucun emplacement libre pour « '+rule.asset.name+' ».');
      }
    }
  }
}

export function generateDecor({recipe:rawRecipe,zone,seed},limit=512){
  const recipe=rawRecipe?.outputMode&&Number.isFinite(rawRecipe.complexity)?rawRecipe:normalizeGeneratorRecipe(rawRecipe);
  const random=seededRandom(seed),pieces=[];
  const chunkCount=outputChunkCounts[recipe.outputMode]??0;
  const rawLimit=chunkCount?Math.max(limit,1024):limit;
  const choose=role=>weighted(recipe.rules.filter(rule=>rule.role===role),random)?.asset;
  const add=piece=>{
    if(pieces.length>=rawLimit)throw Error('La génération dépasse le nombre de pièces disponibles. Réduis la zone ou augmente le pas.');
    pieces.push(piece);
  };
  const emit=(asset,placement)=>add({...asset,pitch:0,yaw:0,roll:0,solid:true,...placement});

  if(recipe.layout==='jigsaw'){
    generateJigsaw(recipe,zone,random,emit,choose);
  }else if(recipe.layout==='curve'){
    generateCurve(recipe,zone,random,emit,choose);
  }else{
    const isMaze=recipe.layout==='maze',isRows=recipe.layout==='rows';
    const columns=Math.max(1,Math.floor(zone.w/recipe.spacing));
    const rows=Math.max(1,Math.floor(zone.d/(recipe.spacing*(isRows?1.5:1))));
    if(columns*rows>2048)throw Error('Zone trop grande pour ce pas. Augmente l’espacement.');
    const width=zone.w/columns,depth=zone.d/rows;
    const left=zone.x-zone.w/2,front=zone.z-zone.d/2;
    const cells=Array.from({length:columns*rows},(_,index)=>{
      const col=index%columns,row=Math.floor(index/columns);
      return {col,row,x:left+(col+.5)*width,z:front+(row+.5)*depth,index,w:width,d:depth};
    });
    const levelHeight=computeLevelHeight(recipe);
    const totalLevels=Math.max(1,recipe.levels||1);
    for(let lvl=0;lvl<totalLevels;lvl++){
      const floorY=zone.y+lvl*levelHeight;
      const base=choose('floor')??(isMaze?floor:null);
      if(base)emit(base,{x:zone.x,z:zone.z,y:floorY-base.h/2,w:zone.w,d:zone.d});
      if(isMaze){
        // A shuffled depth-first traversal cuts a route to every cell.
        const visited=new Set([0]),opened=new Set(),stack=[cells[0]];
        const edge=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
        while(stack.length){
          const cell=stack.at(-1),options=[];
          if(cell.col>0)options.push(cell.index-1);
          if(cell.col<columns-1)options.push(cell.index+1);
          if(cell.row>0)options.push(cell.index-columns);
          if(cell.row<rows-1)options.push(cell.index+columns);
          const unseen=options.filter(index=>!visited.has(index));
          if(!unseen.length){stack.pop();continue;}
          const next=unseen[Math.floor(random()*unseen.length)];
          visited.add(next);opened.add(edge(cell.index,next));stack.push(cells[next]);
        }
        const addWall=(x,z,length,yaw,inside=false)=>{
          const asset=choose('wall')??wall;
          const thickness=Math.min(asset.d,width*.16,depth*.16);
          const footprint={x,z,w:yaw?thickness:length,d:yaw?length:thickness};
          if(inside&&zone.reserves.some(rect=>overlaps(footprint,rect)))return;
          emit(asset,{x,z,y:floorY+asset.h/2,w:length+thickness,d:thickness,yaw,solid:true});
        };
        for(const cell of cells){
          if(cell.row===0&&cell.col!==0)addWall(cell.x,front,width,0);
          if(cell.col===0)addWall(left,cell.z,depth,90);
          if(cell.col===columns-1)addWall(left+zone.w,cell.z,depth,90);
          else if(!opened.has(edge(cell.index,cell.index+1)))addWall(cell.x+width/2,cell.z,depth,90,true);
          if(cell.row===rows-1){
            if(cell.col!==columns-1)addWall(cell.x,front+zone.d,width,0);
          }else if(!opened.has(edge(cell.index,cell.index+columns)))addWall(cell.x,cell.z+depth/2,width,0,true);
          if(recipe.lights&&(cell.index+1)%recipe.lights===0){
            const asset=choose('light')??light;
            emit(asset,{x:cell.x,z:cell.z,y:floorY+2.55,solid:false});
          }
        }
      }

      const candidates=cells.slice();
      for(let i=candidates.length-1;i>0;i--){
        const j=Math.floor(random()*(i+1));
        [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
      }
      const modules=recipe.rules.filter(rule=>rule.role==='module');
      const occupied=new Set();
      const placement=(rule,cell)=>{
        const directions=rule.yaws.slice();
        while(directions.length){
          const yaw=directions.splice(Math.floor(random()*directions.length),1)[0]+(isRows&&cell.row%2?180:0);
          const turned=yaw%180!==0,w=turned?rule.asset.d:rule.asset.w,d=turned?rule.asset.w:rule.asset.d;
          const z=cell.z+(isRows?(cell.row%2?1:-1)*depth*.22:0);
          const footprint={x:cell.x,z,w,d};
          const aisle=isMaze?Math.max(1.15,recipe.gap):recipe.gap;
          if(w+aisle>width||Math.abs(z-cell.z)*2+d+aisle>depth||zone.reserves.some(rect=>overlaps(footprint,rect)))continue;
          // Keep at least one full side of each corridor clear in maze cells.
          if(isMaze&&Math.min(w,d)>Math.min(width,depth)*.24)continue;
          return {x:cell.x,z,y:floorY+rule.asset.h/2,yaw:yaw%360,solid:rule.asset.solid!==false};
        }
        return null;
      };
      for(const rule of modules.filter(rule=>rule.required)){
        let placed=false;
        for(const cell of candidates){
          if(occupied.has(cell.index))continue;
          const pose=placement(rule,cell);
          if(pose){emit(rule.asset,pose);occupied.add(cell.index);placed=true;break;}
        }
        if(!placed)throw Error('Aucun emplacement libre pour « '+rule.asset.name+' ».');
      }
      for(const cell of candidates){
        if(occupied.has(cell.index)||random()>=recipe.density)continue;
        const pool=modules.slice();
        while(pool.length){
          const rule=weighted(pool,random);
          if(!rule)break;
          const pose=placement(rule,cell);
          if(pose){emit(rule.asset,pose);break;}
          pool.splice(pool.indexOf(rule),1);
        }
      }
    }
  }

  if(recipe.layout!=='curve'&&hasActiveDeformers(recipe)){
    applyBlenderDeformers(pieces,recipe,zone,random);
  }
  if(chunkCount){
    const merged=mergeGeneratedPieces(pieces,chunkCount,recipe.name);
    if(merged.length>limit)throw Error('La génération dépasse le nombre de pièces disponibles. Réduis la zone ou augmente le pas.');
    return merged;
  }
  return pieces;
}
