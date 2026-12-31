import {addModelStickerCoordinates,applyModelStickers,normalizeModelPaint,normalizeModelStickers} from './model-stickers.js';
import {applySurfaceMaterial,normalizeSurfaceMaterial} from './surface-materials.js';
import {normalizeInteractionChannel} from './interaction-channel.js';
import {normalizeDeposit} from './mining.js';
import {normalizeHinge} from './model-hinge.js';
import {avatarJoints,avatarReady,normalizeAvatarRig} from './avatar-rig.js';
import * as T from 'three';
import {detectImageAlpha,applyTextureAlpha} from './texture-alpha.js';
import {applyModelEffect,normalizeModelEffect} from './model-effect.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import {normalizeSketch,createSketchGeometry,createSweepCollisionGeometries} from './custom-shape.js';
import {combineSolidGeometries} from './solid-boolean.js';
import {solidCollisionGeometries} from './solid-collisions.js';
import {getBuiltinAsset,isBuiltinAsset,isRetiredArenaAsset,isRetiredArenaModel} from './model-assets.js';
import {rampGeometry,archGeometry,archBoxSpecs,stairsGeometry,vaultGeometry,vaultBoxSpecs} from './texture-geometry.js';

const actionIdPattern=/^[a-z0-9-]{1,40}$/i;
const terminalKeys=['Enter','Backspace','Clear','Space','ArrowUp','ArrowDown'];
export const actionSounds={chime:'Carillon',alert:'Alerte',click:'Déclic'};
const terminalQualityPresets=['Fluide','Équilibré','Vitrine','Benchmark'];

export function normalizeTerminalOptions(value){
  if(typeof value==='string')value=value.split(/\r?\n/).map(line=>{
    const [label,action,target]=line.split('|').map(field=>field.trim());
    return {label,action,value:target};
  });
  if(!Array.isArray(value))return [];
  return value.slice(0,8).flatMap(option=>{
    const label=typeof option?.label==='string'?option.label.trim().slice(0,38):'';
    const raw=typeof option?.value==='string'?option.value.trim():'';
    const action=option?.action;
    let target;
    if(action==='quality'){
      const fold=text=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
      target=terminalQualityPresets.find(preset=>fold(preset)===fold(raw));
    }
    if(action==='signal')target=normalizeInteractionChannel(raw);
    if(action==='portal')target=portalDestination(raw);
    return label&&target?[{label,action,value:target}]:[];
  });
}
export function normalizePartReaction(value,zone){
  if(!value)return null;
  const phase=zone==='trigger'?(value.phase==='exit'?'exit':'enter'):value.phase==='use'?'use':null;
  if(!phase)return null;
  const door=typeof value.door==='string'&&actionIdPattern.test(value.door)?value.door:null;
  const light=typeof value.light==='string'&&actionIdPattern.test(value.light)?value.light:null;
  const sound=Object.hasOwn(actionSounds,value.sound)?value.sound:null;
  const receiver=phase==='use'&&identifier.test(value.receiver??'')?value.receiver:null;
  const mode=phase==='use'&&['button','terminal','key','dial','power'].includes(value.mode)?value.mode:null;
  const signal=normalizeInteractionChannel(value.signal);
  const label=text=>typeof text==='string'?text.trim().slice(0,100):'';
  const terminal=typeof value.terminal==='string'&&actionIdPattern.test(value.terminal)?value.terminal:null;
  const rawKey=typeof value.key==='string'?value.key.trim():'';
  const key=terminalKeys.find(candidate=>candidate.toLowerCase()===rawKey.toLowerCase())??
    (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(rawKey)?rawKey:'');
  const pages=mode==='terminal'&&(Array.isArray(value.pages)?value.pages:
    typeof value.pages==='string'?value.pages.split(/\r?\n/):[]).slice(0,8).map(page=>label(page).slice(0,36)).filter(Boolean);
  const options=mode==='terminal'?normalizeTerminalOptions(value.options):[];
  if(!(door||light||sound||receiver||mode||signal))return null;
  return {phase,...(mode?{mode,cooldown:number(value.cooldown,.1,10,.35),
    messageOn:label(value.messageOn),messageOff:label(value.messageOff)}:{}),
    ...(['key','dial','power'].includes(mode)&&terminal?{terminal}:{}),
    ...(mode==='key'&&key?{key}:{}),...(pages?.length?{pages}:{}),
    ...(options.length?{options}:{}),
    ...(signal?{signal}:{}),...(receiver?{receiver}:{}),...(door?{door,doorState:['open','close','toggle'].includes(value.doorState)||zone==='trigger'&&value.doorState==='hold'?value.doorState:'open'}:{}),
    ...(door&&zone==='trigger'&&value.doorState==='hold'?{doorDelay:number(value.doorDelay,.25,10,1.25)}:{}),
    ...(light?{light,lightState:['on','off','toggle'].includes(value.lightState)?value.lightState:'on',
      lightColor:colorPattern.test(value.lightColor??'')?value.lightColor:'#ffbd54'}:{}),
    ...(sound?{sound,soundVolume:number(value.soundVolume,0,1,.6)}:{})};
}
export const modelStorageKey = 'gorilla-lab-models-v1';
export const modelLimits = Object.freeze({ models: 24, parts: 64, structureParts: 256, fileBytes: 2_500_000, textureBytes: 160_000 });
const texturePattern=/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\r\n]+$/i;
export const modelShapes = Object.freeze({
  box: 'Cube', sphere: 'Sphère', cylinder: 'Cylindre', cone: 'Cône',
  torus: 'Anneau', capsule: 'Capsule', tetrahedron:'Tétraèdre régulier', diamond: 'Diamant',
  ramp: 'Rampe', arch: 'Arche', stairs: 'Escalier', vault: 'Voûte',
  custom:'Forme libre',asset:'Asset du jeu',
});
export const modelSurfaces = Object.freeze({
  plain: 'Uni', grid: 'Grille', stripes: 'Rayures', wood: 'Bois', windows:'Façade éclairée', concrete:'Béton strié', ceramic:'Plaques céramiques', speckle: 'Minéral',
});
export const modelFinishes=Object.freeze({
  original:{label:'Standard',roughness:.68,metalness:0},
  matte:{label:'Mat',roughness:.95,metalness:0},
  satin:{label:'Satiné',roughness:.46,metalness:0},
  gloss:{label:'Brillant',roughness:.15,metalness:.05},
  metal:{label:'Métal',roughness:.28,metalness:.85},
});
export const modelPartZones=Object.freeze({solid:'Solide',pass:'Traversable',trigger:'Déclencheur'});
const number=(value,min,max,fallback)=>Number.isFinite(value)?T.MathUtils.clamp(value,min,max):fallback;
export function modelPhysics(model){
  return {gravity:number(model?.physics?.gravity,0,2.5,1),bounce:number(model?.physics?.bounce,0,1.65,1)};
}
export function modelPartUv(part){
  return {projection:part?.uv?.projection==='metric'?'metric':'native',repeat:number(part?.uv?.repeat,.01,100,1),
    angle:number(part?.uv?.angle,-360,360,0),offset:Array.from({length:2},(_,i)=>number(part?.uv?.offset?.[i],-100,100,0))};
}
export const defaultModelProperties = Object.freeze({ grabbable: true, frozen: false, collidable: true, supportWhileHeld: false });

const identifier = /^custom-model-[a-z0-9][a-z0-9-]{0,47}$/;
const colorPattern = /^#[a-f\d]{6}$/i;

function label(value, fallback, length=48) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0,length).trimEnd() || fallback : fallback;
}

function vector(value, fallback, min, max) {
  return [0, 1, 2].map(index => Number.isFinite(value?.[index]) ? T.MathUtils.clamp(value[index], min, max) : fallback);
}
function portalDestination(value){
  if(['arena','exercise:validation','exercise:lunar'].includes(value))return value;
  if(typeof value!=='string'||value.length>700)return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}
const hitboxShapes=new Set(['box','sphere','capsule','convex']);
function normalizeHitbox(raw){
  if(raw?.mode==='box')return {mode:'box',center:vector(raw.center,0,-6,6),size:vector(raw.size,.5,.025,12)};
  const precision=Math.round(T.MathUtils.clamp(Number.isFinite(raw?.precision)?raw.precision:48,8,96));
  if(raw?.mode==='custom')return {mode:'custom',shape:hitboxShapes.has(raw.shape)?raw.shape:'box',
    center:vector(raw.center,0,-6,6),size:vector(raw.size,.5,.025,12),rotation:vector(raw.rotation,0,-360,360),precision};
  if(raw?.mode==='auto'&&hitboxShapes.has(raw.shape))return {mode:'auto',shape:raw.shape,precision};
  return {mode:'auto'};
}
export const maxSolidOperations=8;
function booleanPose(part){
  return {
    position:vector(part?.position,0,-3,3),rotation:vector(part?.rotation,0,-360,360),
    scale:vector(part?.scale,.35,.02,4),
  };
}
function normalizeSolidOperations(part){
  if(!Array.isArray(part?.booleans))return [];
  return part.booleans.slice(0,maxSolidOperations).flatMap(entry=>{
    const operand=entry?.part;
    if(!operand||!['union','subtract'].includes(entry.operation)||operand.shape==='asset'||!Object.hasOwn(modelShapes,operand.shape))return [];
    const [tool]=normalizeModelPack({version:1,models:[{
      id:'custom-model-boolean-tool',kind:'structure',parts:[{...operand,booleans:undefined,hinge:undefined,reaction:undefined}],
    }]}).models[0].parts;
    return [{operation:entry.operation,anchor:booleanPose(entry.anchor??part),part:tool}];
  });
}
export function normalizeModelPack(input) {
  if (input?.version !== 1 || !Array.isArray(input.models) || input.models.length > modelLimits.models || JSON.stringify(input).length>modelLimits.fileBytes) {
    throw new Error('Ce fichier ne contient pas un atelier de modèles Gorilla Lab valide.');
  }
  const ids = new Set();
  const models = input.models.filter(raw=>!isRetiredArenaModel(raw)).map(raw => {
    const isStructure = raw?.kind === 'structure';
    const maxParts = isStructure ? modelLimits.structureParts : modelLimits.parts;
    if (typeof raw?.id !== 'string' || !identifier.test(raw.id) || ids.has(raw.id) ||
        !Array.isArray(raw.parts) || raw.parts.length > maxParts) {
      throw new Error('Un modèle comporte un identifiant ou une liste de pièces invalide.');
    }
    ids.add(raw.id);
    const actionIds=new Set();
    const mining=raw.kind==='structure'?normalizeDeposit(raw.mining):null;
    return {
      id: raw.id,
      name: label(raw.name, 'Modèle sans nom'),
      kind: raw.kind === 'avatar' ? 'avatar' : raw.kind === 'structure' ? 'structure' : 'prop',
      ...(raw.kind==='avatar'?{avatarRig:normalizeAvatarRig(raw.avatarRig)}:{}),
      ...(isBuiltinAsset(raw.assetId)?{assetId:raw.assetId}:{}),
      ...(mining?{mining}:{}),
      inGame: raw.kind!=='avatar'&&raw.inGame===true,
      properties: {...Object.fromEntries(Object.entries(defaultModelProperties).map(([key, fallback]) => [
        key, typeof raw.properties?.[key] === 'boolean' ? raw.properties[key] : fallback,
      ])),...(raw.kind!=='structure'&&raw.kind!=='avatar'&&raw.properties?.drivable===true?{drivable:true}:{})},
      hitbox:normalizeHitbox(raw?.hitbox),
      ...(raw.physics?{physics:modelPhysics(raw)}:{}),
      ...(raw.partCollisions===true?{partCollisions:true}:{}),
      parts: raw.parts.filter(part=>!isRetiredArenaAsset(part?.assetId)).map((part, index) => {
        const effect=normalizeModelEffect(part?.effect);
        const surfaceMaterial=normalizeSurfaceMaterial(part?.surfaceMaterial);
        const stickers=normalizeModelStickers(part?.stickers);
        const paint=normalizeModelPaint(part?.paint);
        const actionId=typeof part?.actionId==='string'&&actionIdPattern.test(part.actionId)&&!actionIds.has(part.actionId)?part.actionId:null;
        if(actionId)actionIds.add(actionId);
        const reaction=raw.kind==='structure'?normalizePartReaction(part?.reaction,part?.zone):null;
        const hinge=raw.kind==='structure'&&part?.zone!=='trigger'?normalizeHinge(part?.hinge):null;
        const booleans=raw.kind==='structure'&&!hinge&&!reaction&&part?.zone!=='trigger'&&part?.shape!=='asset'
          ?normalizeSolidOperations(part):[];
        return {
        name: label(part?.name, `Pièce ${index + 1}`),
        ...(hinge?{hinge}:{}),
        ...(effect?{effect}:{}),
        ...(surfaceMaterial?{surfaceMaterial}:{}),
        ...(stickers.length?{stickers}:{}),
        ...(paint?{paint}:{}),
        ...(booleans.length?{booleans}:{}),
        ...(actionId?{actionId}:{}),
        ...(reaction?{reaction}:{}),
        ...(Object.hasOwn(avatarJoints,part?.avatarJoint)?{avatarJoint:part.avatarJoint}:{}),
        ...(Number.isInteger(part?.group)&&part.group>0&&part.group<=maxParts?{group:part.group}:{}),
        shape: part?.shape==='asset'&&isBuiltinAsset(part?.assetId)?'asset':Object.hasOwn(modelShapes, part?.shape)&&part.shape!=='asset'?part.shape:'box',
        ...(part?.shape==='asset'&&isBuiltinAsset(part?.assetId)?{assetId:part.assetId}:{}),
        ...(part?.shape==='custom'?{profile:normalizeSketch(part?.profile)}:{}),
        position: vector(part?.position, 0, isStructure ? -512 : -3, isStructure ? 512 : 3),
        rotation: vector(part?.rotation, 0, -360, 360),
        scale: vector(part?.scale, .35, isStructure ? .01 : .02, isStructure ? 512 : 4),
        color: typeof part?.color === 'string' && colorPattern.test(part.color) ? part.color : '#51bdd2',
        ...(Object.hasOwn(modelPartZones,part?.zone)?{zone:part.zone}:{}),
        ...(part?.zone==='trigger'&&typeof part?.notice?.text==='string'&&part.notice.text.trim()
          ?{notice:{text:label(part.notice.text,'Message',120),phase:part.notice.phase==='exit'?'exit':'enter'}}:{}),
        ...(Object.hasOwn(modelFinishes,part?.finish)?{finish:part.finish}:{}),
        ...(part?.zone==='trigger'&&portalDestination(part.portal)?{portal:portalDestination(part.portal)}:{}),
        ...(part?.uv?{uv:modelPartUv(part)}:{}),
        surface: Object.hasOwn(modelSurfaces, part?.surface) ? part.surface : 'plain',
        texture:typeof part?.texture==='string'&&part.texture.length<=modelLimits.textureBytes&&texturePattern.test(part.texture)
          ?part.texture:null,
        ...(typeof part?.normalMap==='string'&&part.normalMap.length<=modelLimits.textureBytes&&texturePattern.test(part.normalMap)
          ?{normalMap:part.normalMap,normalStrength:Math.min(4,Math.max(0,Number.isFinite(part.normalStrength)?part.normalStrength:1))}:{}),
        };
      }),
    };
  });
  return { version: 1, models, avatarId: typeof input.avatarId==='string'&&avatarReady(models.find(model=>model.id===input.avatarId)) ? input.avatarId : null };
}

export function readModelPack(storage) {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(modelStorageKey);
    if (raw && raw.length <= modelLimits.fileBytes) return normalizeModelPack(JSON.parse(raw));
  } catch {
    // Storage can be blocked by the browser or contain an obsolete draft.
  }
  return { version: 1, models: [], avatarId: null };
}

function normalizeUnitUv(geometry) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (u < minU) minU = u; if (u > maxU) maxU = u;
    if (v < minV) minV = v; if (v > maxV) maxV = v;
  }
  const spanU = maxU - minU || 1, spanV = maxV - minV || 1;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - minU) / spanU, (uv.getY(i) - minV) / spanV);
  }
  return geometry;
}

function primitive(shape, scale) {
  switch (shape) {
    case 'tetrahedron':return new T.TetrahedronGeometry(Math.sqrt(3)/2);
    case 'sphere': return new T.SphereGeometry(.5, 20, 12);
    case 'cylinder': return new T.CylinderGeometry(.5, .5, 1, 20);
    case 'cone': return new T.ConeGeometry(.5, 1, 20);
    case 'torus': return new T.TorusGeometry(.365, .135, 8, 24);
    case 'capsule': return new T.CapsuleGeometry(.28, .44, 6, 16);
    case 'diamond': return new T.OctahedronGeometry(.5);
    case 'ramp': return normalizeUnitUv(rampGeometry(1, 1, 1));
    case 'arch': return normalizeUnitUv(archGeometry(1, 1, 1));
    case 'vault': return normalizeUnitUv(vaultGeometry(1, 1, 1));
    case 'stairs': {
      const w = Math.max(.05, scale?.[0] ?? 1), h = Math.max(.05, scale?.[1] ?? 1), d = Math.max(.05, scale?.[2] ?? 1);
      const geometry = stairsGeometry(w, h, d);
      geometry.scale(1 / w, 1 / h, 1 / d);
      return normalizeUnitUv(geometry);
    }
    default: return new T.BoxGeometry(1, 1, 1);
  }
}

const surfaceKeys = Object.keys(modelSurfaces);
const tileSize = 64;
const atlasColumns = 4;
const atlasRows = 2;
let atlas;

function textureTone(surface, x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  const grain = n - Math.floor(n);
  switch (surface) {
    case 'grid': return x % 16 < 2 || y % 16 < 2 ? 135 : 255;
    case 'stripes': return (x + y) % 16 < 6 ? 155 : 255;
    case 'wood': return 204 + 24 * Math.sin(y * .75 + Math.sin(x * .13)) + 27 * grain;
    case 'windows': {
      const seam=x%8<2||y%8<4||y%8===7;
      return seam?100+19*grain:158+32*grain;
    }
    case 'concrete': return 170+36*grain+(x%8===0?-16:9);
    case 'ceramic': return x%16===0||y%16===0?145:197+33*grain;
    case 'speckle': return grain > .88 ? 130 : 207 + 48 * grain;
    default: return 255;
  }
}

function surfaceAtlas() {
  if (atlas) return atlas;
  const width = tileSize * atlasColumns;
  const height = tileSize * atlasRows;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = Math.floor(y / tileSize) * atlasColumns + Math.floor(x / tileSize);
      const tone = textureTone(surfaceKeys[tile], x % tileSize, y % tileSize);
      const offset = (y * width + x) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = tone;
      pixels[offset + 3] = 255;
    }
  }
  atlas = new T.DataTexture(pixels, width, height);
  atlas.colorSpace = T.SRGBColorSpace;
  atlas.magFilter = T.LinearFilter;
  atlas.minFilter = T.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;
  return atlas;
}

const repeatTextures=new Map();
let windowLights;
function facadeLights(){
  if(windowLights)return windowLights;
  const data=new Uint8Array(tileSize**2*4);
  for(let y=0;y<tileSize;y++)for(let x=0;x<tileSize;x++){
    const cellX=x>>3,cellY=y>>3,code=(cellX*13+cellY*17+cellX*cellY*7)%37;
    const on=code>13&&x%8>=2&&x%8<=6&&y%8>=4&&y%8<=6;
    data.set(on?(code%5<3?[184,129,60,255]:[97,158,182,255]):[0,0,0,255],(y*tileSize+x)*4);
  }
  windowLights=new T.DataTexture(data,tileSize,tileSize);
  windowLights.colorSpace=T.SRGBColorSpace;
  windowLights.wrapS=windowLights.wrapT=T.RepeatWrapping;
  windowLights.magFilter=T.LinearFilter;windowLights.minFilter=T.LinearMipmapLinearFilter;
  windowLights.generateMipmaps=true;windowLights.needsUpdate=true;
  return windowLights;
}
function repeatedSurface(surface){
  if(repeatTextures.has(surface))return repeatTextures.get(surface);
  const data=new Uint8Array(tileSize*tileSize*4);
  for(let y=0;y<tileSize;y++)for(let x=0;x<tileSize;x++){
    const tone=textureTone(surface,x,y),offset=(y*tileSize+x)*4;
    data.set([tone,tone,tone,255],offset);
  }
  const texture=new T.DataTexture(data,tileSize,tileSize);
  texture.colorSpace=T.SRGBColorSpace;
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;
  texture.userData.sharedModelSurface=true;
  repeatTextures.set(surface,texture);
  return texture;
}
export function modelPartOwnMaterial(part){
  return Boolean(part?.paint||part?.stickers?.length||part?.surfaceMaterial||part?.effect||part?.texture||part?.normalMap||part?.uv||part?.surface==='windows'||part?.shape==='asset'||part?.finish&&part.finish!=='original');
}

function projectModelUv(geometry,part,metricScale,metricTransform){
  const {projection,repeat,angle,offset}=modelPartUv(part);
  const radians=T.MathUtils.degToRad(angle),cos=Math.cos(radians),sin=Math.sin(radians);
  const {position,normal,uv}=geometry.attributes;
  const local=new T.Vector3(),direction=new T.Vector3();
  const bases=metricTransform&&[[2,1],[0,2],[0,1]].map(([uAxis,vAxis])=>{
    const u=new T.Vector3().setComponent(uAxis,1).applyMatrix3(metricTransform).normalize();
    const v=new T.Vector3().setComponent(vAxis,1).applyMatrix3(metricTransform);
    v.addScaledVector(u,-v.dot(u)).normalize();
    return [u,v];
  });
  for(let i=0;i<position.count;i++){
    let u=uv.getX(i),v=uv.getY(i);
    if(projection==='metric'){
      local.fromBufferAttribute(position,i).multiply(metricScale);
      direction.fromBufferAttribute(normal,i);
      const ax=Math.abs(direction.x),ay=Math.abs(direction.y),az=Math.abs(direction.z);
      if(bases){
        const [uDirection,vDirection]=bases[ax>=ay&&ax>=az?0:ay>=az?1:2];
        local.fromBufferAttribute(position,i).applyMatrix3(metricTransform);
        u=local.dot(uDirection);v=local.dot(vDirection);
      }
      else if(ax>=ay&&ax>=az){u=local.z;v=local.y;}
      else if(ay>=az){u=local.x;v=local.z;}
      else{u=local.x;v=local.y;}
    }
    uv.setXY(i,(u*cos-v*sin)*repeat+offset[0],(u*sin+v*cos)*repeat+offset[1]);
  }
}

function partPoseMatrix(pose){
  return new T.Matrix4().compose(new T.Vector3(...pose.position),
    new T.Quaternion().setFromEuler(new T.Euler(...pose.rotation.map(T.MathUtils.degToRad),'ZYX')),
    new T.Vector3(...pose.scale));
}
export function createModelPartGeometry(part,metricScale=new T.Vector3(...(part.scale??[1,1,1])),metricTransform=null,strict=false,bakeAsset=false) {
  const partPos=part.position??[0,0,0],partRot=part.rotation??[0,0,0],partScale=part.scale??[1,1,1];
  const asset=part.shape==='asset'?getBuiltinAsset(part.assetId):null;
  const primitiveGeometry = part.shape==='custom'?createSketchGeometry(part.profile):asset?.geometry?.clone()??primitive(part.shape,partScale);
  let geometry = primitiveGeometry.index ? primitiveGeometry.toNonIndexed() : primitiveGeometry;
  if (geometry !== primitiveGeometry) primitiveGeometry.dispose();
  if(bakeAsset&&asset?.material?.flatShading)geometry.computeVertexNormals();
  if(!geometry.attributes.uv)geometry.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count*2),2));
  if(part.uv)projectModelUv(geometry,part,metricScale,metricTransform);
  for(const entry of part.booleans??[]){
    const tool=entry.part;
    if(!tool)continue;
    let operand;
    try{
      operand=tool.shape==='custom'?createSketchGeometry(tool.profile):primitive(tool.shape);
      operand.applyMatrix4(partPoseMatrix(entry.anchor??part).invert().multiply(partPoseMatrix(tool)));
      const result=combineSolidGeometries(geometry,operand,entry.operation);
      if(!result.attributes.position.count){
        result.dispose();
        throw Error('Cette opération retirerait tout le solide.');
      }
      geometry.dispose();
      geometry=result;
    }catch(error){
      if(strict){geometry.dispose();throw error;}
      // Preserve the last valid result when loading a hand-edited or older document.
      break;
    }finally{operand?.dispose();}
  }
  if(part.paint||part.stickers?.length)addModelStickerCoordinates(geometry);
  const angles = partRot.map(T.MathUtils.degToRad);
  geometry.scale(...partScale);
  geometry.rotateX(angles[0]);
  geometry.rotateY(angles[1]);
  geometry.rotateZ(angles[2]);
  geometry.translate(...partPos);
  const tint = new T.Color(part.surfaceMaterial?'#ffffff':part.color);
  if(bakeAsset&&asset?.material?.color&&!part.surfaceMaterial)tint.multiply(asset.material.color);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const uv = geometry.attributes.uv;
  const tile = surfaceKeys.indexOf(part.surface);
  const column = tile % atlasColumns;
  const row = Math.floor(tile / atlasColumns);
  const sourceColors=geometry.attributes.color;
  const remapAtlas=(bakeAsset||part.shape!=='asset')&&!part.texture&&!part.uv&&part.surface!=='windows';
  for (let index = 0; index < count; index++) {
    if(part.shape==='asset'&&sourceColors){
      colors[index*3]=sourceColors.getX(index)*tint.r;
      colors[index*3+1]=sourceColors.getY(index)*tint.g;
      colors[index*3+2]=sourceColors.getZ(index)*tint.b;
    }else tint.toArray(colors,index*3);
    if(remapAtlas){
      const u=bakeAsset&&part.shape==='asset'?T.MathUtils.clamp(uv.getX(index),0,1):uv.getX(index);
      const v=bakeAsset&&part.shape==='asset'?T.MathUtils.clamp(uv.getY(index),0,1):uv.getY(index);
      uv.setXY(index, (column + .05 + u * .90) / atlasColumns,
        (row + .05 + v * .90) / atlasRows);
    }
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  return geometry;
}

export function createModelPartMaterial(part,live){
  const material=createBasePartMaterial(part);
  if(part?.surfaceMaterial)applySurfaceMaterial(material,part.surfaceMaterial);
  applyModelEffect(material,part?.effect);
  return applyModelStickers(material,part?.stickers,part?.paint,live);
}
const partTextureCache=new Map();
function acquirePartTexture(source,material){
  let entry=partTextureCache.get(source);
  if(!entry){
    const texture=new T.Texture();
    texture.colorSpace=T.SRGBColorSpace;
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.userData.sharedModelSurface=true;
    entry={texture,alphaMode:null,ready:null};
    entry.ready=new Promise(resolve=>{
      new T.ImageLoader().load(source,image=>{
        texture.image=image;
        texture.needsUpdate=true;
        entry.alphaMode=detectImageAlpha(image);
        resolve(entry);
      },undefined,()=>resolve(entry));
    });
    if(partTextureCache.size>=64){
      const oldest=partTextureCache.keys().next().value;
      partTextureCache.delete(oldest);
    }
    partTextureCache.set(source,entry);
  }
  material.map=entry.texture;
  if(entry.alphaMode){
    if(entry.alphaMode!=='opaque')applyTextureAlpha(material,entry.alphaMode,T.DoubleSide);
  }else{
    material.userData.textureReady=entry.ready.then(loaded=>{
      if(loaded.alphaMode&&loaded.alphaMode!=='opaque')applyTextureAlpha(material,loaded.alphaMode,T.DoubleSide);
    });
  }
  return entry.texture;
}
const partNormalCache=new Map();
function acquirePartNormalMap(source,material,strength=1){
  let entry=partNormalCache.get(source);
  if(!entry){
    const texture=new T.Texture();
    texture.colorSpace=T.NoColorSpace;
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.userData.sharedModelSurface=true;
    entry={texture,ready:null};
    entry.ready=new Promise(resolve=>{
      new T.ImageLoader().load(source,image=>{
        texture.image=image;
        texture.needsUpdate=true;
        resolve(entry);
      },undefined,()=>resolve(entry));
    });
    if(partNormalCache.size>=64){
      partNormalCache.delete(partNormalCache.keys().next().value);
    }
    partNormalCache.set(source,entry);
  }
  material.normalMap=entry.texture;
  if(material.normalScale)material.normalScale.setScalar(strength);
  if(!entry.texture.image){
    const prev=material.userData.textureReady;
    material.userData.textureReady=prev?Promise.all([prev,entry.ready]):entry.ready;
  }
  return entry.texture;
}
function createBasePartMaterial(part){
  const asset=part?.shape==='asset'?getBuiltinAsset(part.assetId):null;
  const finish=modelFinishes[part?.finish];
  const Material=part?.surfaceMaterial?T.MeshPhysicalMaterial:T.MeshStandardMaterial;
  if(asset?.material){
    const material=part.surfaceMaterial?new Material({
      map:asset.material.map,vertexColors:asset.material.vertexColors,side:asset.material.side,
      emissive:asset.material.emissive,emissiveMap:asset.material.emissiveMap,emissiveIntensity:asset.material.emissiveIntensity,
    }):asset.material.clone();
    if(finish&&part.finish!=='original'){material.roughness=finish.roughness;material.metalness=finish.metalness;}
    if(material.map){material.map=material.map.clone();material.map.needsUpdate=true;}
    if(part.texture){
      material.map?.dispose();
      acquirePartTexture(part.texture,material);
    }
    if(part.normalMap)acquirePartNormalMap(part.normalMap,material,part.normalStrength??1);
    if(part.uv&&material.map){material.map.wrapS=material.map.wrapT=T.RepeatWrapping;}
    if(part.color&&part.color!=='#ffffff')material.color?.multiply(new T.Color(part.color));
    material.needsUpdate=true;
    return material;
  }
  const {roughness,metalness}=finish??modelFinishes.original;
  if(part?.surface==='windows'&&!part.texture){
    const mat=new T.MeshStandardMaterial({vertexColors:true,map:repeatedSurface('windows'),
      emissive:'#ffffff',emissiveMap:facadeLights(),emissiveIntensity:1.3,roughness,metalness});
    if(part.normalMap)acquirePartNormalMap(part.normalMap,mat,part.normalStrength??1);
    return mat;
  }
  if(!part?.texture){
    const map=part?.surfaceMaterial&&part.surface==='plain'?null:part?.uv?repeatedSurface(part.surface):surfaceAtlas();
    const mat=new Material({vertexColors:true,map,roughness,metalness});
    if(part.normalMap)acquirePartNormalMap(part.normalMap,mat,part.normalStrength??1);
    return mat;
  }
  const material=new Material({vertexColors:true,map:null,roughness,metalness});
  acquirePartTexture(part.texture,material);
  if(part.normalMap)acquirePartNormalMap(part.normalMap,material,part.normalStrength??1);
  return material;
}
export function modelPartForTextureScale(part,mode){
  return mode==='metric'&&part.uv?.projection!=='metric'
    ?{...part,uv:{...modelPartUv(part),projection:'metric'}}
    :part;
}
function canBatchPart(part){
  if(!part||part.paint||part.stickers?.length||part.surfaceMaterial||part.effect||part.texture||part.normalMap||part.uv||part.surface==='windows')return false;
  if(part.shape==='asset'){
    const asset=getBuiltinAsset(part.assetId);
    const mat=asset?.material;
    if(!mat||Array.isArray(mat)||mat.side!==T.FrontSide||mat.map||mat.normalMap||mat.emissiveMap||mat.transparent||mat.alphaTest>0||mat.emissive?.getHex()>0)return false;
  }
  return true;
}
function partBatchInfo(part){
  if(!canBatchPart(part))return null;
  const finish=modelFinishes[part.finish];
  const asset=part.shape==='asset'?getBuiltinAsset(part.assetId):null;
  const roughness=finish&&part.finish!=='original'?finish.roughness:(asset?.material?.roughness??modelFinishes.original.roughness);
  const metalness=finish&&part.finish!=='original'?finish.metalness:(asset?.material?.metalness??modelFinishes.original.metalness);
  return {key:`std:${roughness}:${metalness}`,roughness,metalness};
}
function groupPartsForBatching(parts,mode){
  if(mode==='metric'||!parts?.some(modelPartOwnMaterial))return null;
  const groups=[];
  const byKey=new Map();
  let mergedAny=false;
  for(let i=0;i<parts.length;i++){
    const part=parts[i];
    const info=partBatchInfo(part);
    if(info){
      let group=byKey.get(info.key);
      if(!group){
        group={indices:[],info};
        byKey.set(info.key,group);
        groups.push(group);
      }else mergedAny=true;
      group.indices.push(i);
    }else{
      groups.push({indices:[i],info:null});
    }
  }
  return mergedAny?groups:null;
}
export function createModelMaterial(model,mode){
  const parts=model?.parts?.map(part=>modelPartForTextureScale(part,mode));
  if(parts?.some(modelPartOwnMaterial)){
    const batched=groupPartsForBatching(parts,mode);
    if(batched){
      return batched.map(group=>group.info
        ?new T.MeshStandardMaterial({vertexColors:true,map:surfaceAtlas(),roughness:group.info.roughness,metalness:group.info.metalness})
        :createModelPartMaterial(parts[group.indices[0]]));
    }
    return parts.map(part=>createModelPartMaterial(part));
  }
  return new T.MeshStandardMaterial({vertexColors:true,map:surfaceAtlas(),roughness:.68});
}
export function disposeModelMaterial(material){
  for(const mat of Array.isArray(material)?material:[material]){
    if(!mat)return;
    if(mat.map&&mat.map!==atlas&&!mat.map.userData.sharedModelSurface)mat.map.dispose();
    mat.dispose();
  }
}
export function validateModelSolid(part){
  try{createModelPartGeometry(part,undefined,null,true).dispose();return null;}
  catch(error){return error.message||'Cette opération ne forme pas un solide valide.';}
}
export function createMapModelPartGeometry(part,scale,mode,bakeAsset=false){
  const mappedPart=modelPartForTextureScale(part,mode);
  if(!scale||mode==='stretch'||mappedPart.uv?.projection!=='metric')return createModelPartGeometry(mappedPart,undefined,null,false,bakeAsset);
  const rotation=new T.Euler(...part.rotation.map(T.MathUtils.degToRad),'ZYX');
  if(mode==='metric'){
    const transform=new T.Matrix4().makeScale(scale.x,scale.y,scale.z)
      .multiply(new T.Matrix4().makeRotationFromEuler(rotation))
      .multiply(new T.Matrix4().makeScale(...part.scale));
    return createModelPartGeometry(mappedPart,undefined,new T.Matrix3().setFromMatrix4(transform),false,bakeAsset);
  }
  const metricScale=new T.Vector3(...part.scale).multiply(new T.Vector3(...[0,1,2].map(axis=>
    new T.Vector3().setComponent(axis,1).applyEuler(rotation).multiply(scale).length()
  )));
  return createModelPartGeometry(part,metricScale,null,false,bakeAsset);
}
function centeredGeometry(parts,scale=null,mode) {
  const needsStickers=parts.some(part=>part.paint||part.stickers?.length);
  const batched=groupPartsForBatching(parts,mode);
  if(batched){
    const merged=[];
    for(const group of batched){
      const bake=Boolean(group.info);
      const pieces=group.indices.map(i=>createMapModelPartGeometry(parts[i],scale,mode,bake));
      if(needsStickers)for(const piece of pieces)if(!piece.hasAttribute('stickerPoint'))addModelStickerCoordinates(piece);
      if(pieces.length===1)merged.push(pieces[0]);
      else{
        merged.push(mergeGeometries(pieces,false));
        pieces.forEach(piece=>piece.dispose());
      }
    }
    const geometry=mergeGeometries(merged,true);
    merged.forEach(piece=>piece.dispose());
    geometry.center();
    geometry.computeBoundingBox();
    return geometry;
  }
  const pieces=parts.map(part=>createMapModelPartGeometry(part,scale,mode));
  if(needsStickers){
    for(const piece of pieces)if(!piece.hasAttribute('stickerPoint'))addModelStickerCoordinates(piece);
  }
  const geometry = mergeGeometries(pieces,mode==='metric'||parts.some(modelPartOwnMaterial));
  pieces.forEach(piece => piece.dispose());
  geometry.center();
  geometry.computeBoundingBox();
  return geometry;
}

// Unit-sized, centred mesh for model placement. A map piece supplies its world dimensions.
export function createModelUnitGeometry(model,mapDimensions=null,mode) {
  let geometry=centeredGeometry(model.parts,null,mode);
  const size=geometry.boundingBox.getSize(new T.Vector3()).max(new T.Vector3(1e-5,1e-5,1e-5));
  if(mapDimensions&&(mode==='metric'||mode!=='stretch'&&model.parts.some(part=>part.uv?.projection==='metric'))){
    geometry.dispose();
    geometry=centeredGeometry(model.parts,mapDimensions.clone().divide(size),mode);
  }
  geometry.scale(1/size.x,1/size.y,1/size.z);
  geometry.computeBoundingBox();
  return geometry;
}

export function modelBounds(model){
  const bounds=new T.Box3();
  for(const part of model.parts??[]){
    const geometry=createModelPartGeometry(part);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox);
    geometry.dispose();
  }
  if(bounds.isEmpty())bounds.setFromCenterAndSize(new T.Vector3(),new T.Vector3(1,1,1));
  return bounds;
}
export function modelDimensions(model) {
  return modelBounds(model).getSize(new T.Vector3());
}
// Local units in the workshop; runtime models are recentered and scaled.
export function modelHitbox(model){
  const bounds=modelBounds(model),center=bounds.getCenter(new T.Vector3()),
    size=bounds.getSize(new T.Vector3()),raw=model.hitbox??{};
  const custom=raw.mode==='box'||raw.mode==='custom';
  return {mode:custom?'custom':'auto',shape:raw.mode==='box'?'box':hitboxShapes.has(raw.shape)?raw.shape:'box',
    precision:Number.isFinite(raw.precision)?T.MathUtils.clamp(raw.precision,8,96):48,
    center:custom?new T.Vector3(...raw.center):center,size:custom?new T.Vector3(...raw.size):size,
    rotation:custom?new T.Vector3(...(raw.rotation??[0,0,0])):new T.Vector3(),
    boundsCenter:center,boundsSize:size};
}
function sampleHullPoints(geometry,budget){
  const position=geometry.attributes.position,unique=[],seen=new Set();
  for(let i=0;i<position.count;i++){
    const point=new T.Vector3().fromBufferAttribute(position,i),key=point.toArray().map(v=>v.toFixed(4)).join(',');
    if(!seen.has(key)){seen.add(key);unique.push(point);}
  }
  if(unique.length<=budget)return unique;
  const selected=[unique[0]],used=new Set([0]),distances=unique.map(p=>p.distanceToSquared(selected[0]));
  while(selected.length<budget){
    let best=-1,bestDistance=-1;
    for(let i=0;i<unique.length;i++)if(!used.has(i)&&distances[i]>bestDistance){best=i;bestDistance=distances[i];}
    if(best<0)break;used.add(best);selected.push(unique[best]);
    for(let i=0;i<unique.length;i++)distances[i]=Math.min(distances[i],unique[i].distanceToSquared(unique[best]));
  }
  return selected;
}
export function modelHitboxGeometry(model,dimensions=null){
  const hitbox=modelHitbox(model),radial=Math.max(8,Math.min(24,Math.round(Math.sqrt(hitbox.precision)*2)));
  if(hitbox.shape==='sphere'||hitbox.shape==='capsule'){
    const size=(dimensions??hitbox.size).clone().max(new T.Vector3(.00001,.00001,.00001));
    const lengths=size.toArray(),longest=Math.max(...lengths),axis=lengths.indexOf(longest);
    const radius=(hitbox.shape==='sphere'?longest:Math.max(...lengths.filter((_,i)=>i!==axis)))/2;
    const barrel=Math.max(0,longest-2*radius);
    const geometry=hitbox.shape==='capsule'&&barrel>1e-5
      ?new T.CapsuleGeometry(radius,barrel,Math.max(2,Math.round(radial/8)),radial)
      :new T.SphereGeometry(radius,radial,Math.max(6,Math.floor(radial/2)));
    if(hitbox.shape==='capsule'&&barrel>1e-5){
      if(axis===0)geometry.rotateZ(-Math.PI/2);
      if(axis===2)geometry.rotateX(Math.PI/2);
    }
    geometry.scale(1/size.x,1/size.y,1/size.z);
    return geometry;
  }
  if(hitbox.shape==='convex'&&model.parts?.length){
    const source=centeredGeometry(model.parts),points=sampleHullPoints(source,hitbox.precision);source.dispose();
    if(points.length>=4)try{
      const hull=new ConvexGeometry(points),dimensions=hitbox.boundsSize.clone().max(new T.Vector3(.00001,.00001,.00001));
      hull.scale(1/dimensions.x,1/dimensions.y,1/dimensions.z);hull.computeVertexNormals();return hull;
    }catch{/* Flat models fall back to a box. */}
  }
  return new T.BoxGeometry(1,1,1);
}
export function modelCollisionGeometry(model,mapDimensions=null){
  const hitbox=modelHitbox(model);
  const dimensions=hitbox.boundsSize.clone().max(new T.Vector3(.00001,.00001,.00001));
  const worldDimensions=mapDimensions?new T.Vector3(mapDimensions.x,mapDimensions.y,mapDimensions.z):dimensions.clone();
  const scale=hitbox.size.clone().multiply(worldDimensions).divide(dimensions);
  const offset=hitbox.center.clone().sub(hitbox.boundsCenter).multiply(worldDimensions).divide(dimensions);
  const geometry=modelHitboxGeometry(model,scale);
  geometry.scale(scale.x,scale.y,scale.z);
  geometry.rotateX(T.MathUtils.degToRad(hitbox.rotation.x));
  geometry.rotateY(T.MathUtils.degToRad(hitbox.rotation.y));
  geometry.rotateZ(T.MathUtils.degToRad(hitbox.rotation.z));
  geometry.translate(offset.x,offset.y,offset.z);geometry.computeBoundingBox();return geometry;
}

// Preserve openings and bends in automatic collisions for complex static structures.
const archPrimitiveShapes=new Set(['ramp','arch','stairs','vault']);
function isNonQuarterRotation(rotation){
  return (rotation??[]).some(angle=>{
    const mod=((angle%90)+90)%90;
    return mod>1e-3&&90-mod>1e-3;
  });
}
export function modelStaticCollisionGeometries(model,dimensions){
  if(model.kind!=='structure'||model.hitbox?.mode==='custom'||model.hitbox?.mode==='box'||
      model.parts.some(part=>part.zone==='trigger')||
      !(model.parts.some(part=>part.shape==='custom'&&['sweep','mesh'].includes(part.profile?.mode)||part.booleans?.length||archPrimitiveShapes.has(part.shape))
        ||(model.partCollisions===true&&model.parts.some(part=>part.zone!=='pass'&&isNonQuarterRotation(part.rotation)))))return null;
  const bounds=modelBounds(model),center=bounds.getCenter(new T.Vector3());
  const ratio=dimensions.clone().divide(bounds.getSize(new T.Vector3()).max(new T.Vector3(1e-5,1e-5,1e-5)));
  return model.parts.filter(part=>part.zone!=='pass').flatMap(part=>{
    const angles=(part.rotation??[0,0,0]).map(T.MathUtils.degToRad);
    const transform=geo=>geo.scale(...part.scale)
      .rotateX(angles[0]).rotateY(angles[1]).rotateZ(angles[2])
      .translate(part.position[0]-center.x,part.position[1]-center.y,part.position[2]-center.z)
      .scale(ratio.x,ratio.y,ratio.z);
    if(part.booleans?.length||part.shape==='custom'&&part.profile?.mode==='mesh'){
      const shape=createModelPartGeometry(part);
      shape.translate(-center.x,-center.y,-center.z).scale(ratio.x,ratio.y,ratio.z);
      const hulls=solidCollisionGeometries(shape);
      shape.dispose();
      return hulls;
    }
    if(part.shape==='arch'||part.shape==='vault'){
      const specs=part.shape==='vault'?vaultBoxSpecs(1,1,1):archBoxSpecs(1,1,1);
      return specs.map(spec=>transform(new T.BoxGeometry(spec.w,spec.h,spec.d).translate(spec.x,spec.y,spec.z)));
    }
    if(part.shape==='ramp'||part.shape==='stairs'){
      return [transform(rampGeometry(1,1,1))];
    }
    if(part.shape==='box'){
      return [transform(new T.BoxGeometry(1,1,1))];
    }
    if(part.shape!=='custom'||part.profile?.mode!=='sweep'){
      const source=createModelPartGeometry(part);
      const points=sampleHullPoints(source,16);
      source.dispose();
      if(points.length<4)return [];
      return [new ConvexGeometry(points).translate(-center.x,-center.y,-center.z).scale(ratio.x,ratio.y,ratio.z)];
    }
    return createSweepCollisionGeometries(part.profile).map(geometry=>transform(geometry));
  });
}
export function modelCollisionZones(model,mapDimensions=null){
  if(!model.partCollisions||model.kind!=='structure')return null;
  if(model.properties?.collidable===false)return [];
  const bounds=modelBounds(model),center=bounds.getCenter(new T.Vector3());
  const size=bounds.getSize(new T.Vector3()).max(new T.Vector3(1e-5,1e-5,1e-5));
  const ratio=mapDimensions?mapDimensions.clone().divide(size):new T.Vector3(1,1,1);
  return model.parts.flatMap(part=>{
    if(part.zone==='pass')return [];
    if((part.shape==='arch'||part.shape==='vault')&&part.zone!=='trigger'&&!part.booleans?.length){
      const specs=part.shape==='vault'?vaultBoxSpecs(1,1,1):archBoxSpecs(1,1,1);
      const angles=(part.rotation??[0,0,0]).map(T.MathUtils.degToRad);
      return specs.map(spec=>{
        const geometry=new T.BoxGeometry(spec.w,spec.h,spec.d).translate(spec.x,spec.y,spec.z)
          .scale(...part.scale).rotateX(angles[0]).rotateY(angles[1]).rotateZ(angles[2]).translate(...part.position);
        geometry.computeBoundingBox();
        const box=geometry.boundingBox;
        const zone={mode:'solid',name:part.name,notice:part.notice,portal:part.portal,
          center:box.getCenter(new T.Vector3()).sub(center).multiply(ratio),
          size:box.getSize(new T.Vector3()).multiply(ratio).max(new T.Vector3(.01,.01,.01))};
        geometry.dispose();
        return zone;
      });
    }
    const geometry=createModelPartGeometry(part);
    geometry.computeBoundingBox();
    const box=geometry.boundingBox;
    const zone={mode:part.zone==='trigger'?'trigger':'solid',name:part.name,notice:part.notice,portal:part.portal,
      center:box.getCenter(new T.Vector3()).sub(center).multiply(ratio),
      size:box.getSize(new T.Vector3()).multiply(ratio).max(new T.Vector3(.01,.01,.01))};
    geometry.dispose();
    return [zone];
  });
}

export function createModelPropDefinitions(pack) {
  return pack.models.filter(model => model.kind!=='avatar'&&model.inGame&&model.parts.length).map(model => {
    const geo = centeredGeometry(model.parts);
    const size = geo.boundingBox.getSize(new T.Vector3());
    const maxAxis=Math.max(size.x,size.y,size.z),minAxis=Math.min(size.x,size.y,size.z);
    const sphere = model.hitbox?.mode==='auto'&&model.hitbox?.shape==='sphere'&&maxAxis>0&&maxAxis-minAxis<=maxAxis*.05?maxAxis/2:0;
    return {
      id: model.id, assetId:model.assetId, name: model.name, properties: model.properties, physics:modelPhysics(model), geo,
      material: createModelMaterial(model),
      collisionGeo:modelCollisionGeometry(model),
      ...(sphere>0?{sphere}:{}),
      mass: T.MathUtils.clamp(size.x * size.y * size.z * 9, .18, 12),
    };
  });
}

export function createModelAvatarHead(pack) {
  const model = pack.models.find(candidate => candidate.id === pack.avatarId);
  if (!model?.parts.length||model.kind==='avatar') return null;
  const geometry = centeredGeometry(model.parts);
  const size = geometry.boundingBox.getSize(new T.Vector3());
  const scale = .36 / Math.max(size.x, size.y, size.z);
  geometry.scale(scale, scale, scale);
  const mesh = new T.Mesh(geometry, createModelMaterial(model));
  mesh.castShadow = true;
  const head = new T.Group();
  head.add(mesh);
  return head;
}
