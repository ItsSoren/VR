import {signalCourse,carry,createCaption} from './stage.js';
import {parseWorldProject,projectPlayKey,resolveWorldLink} from './world-project.js';
import {oreDropAsset} from './mining.js';
import {miningCourse} from './mining-course.js';
import {createValidationCourse} from './validation-course.js';
import {createLunarCourse} from './lunar-course.js';
import {createPlayerStep} from './player-step.js';
import {createWaterReflection} from './water-reflection.js';
import {createWaterContactFx} from './water-contact-fx.js';
import {applyWaterMotion,applyPropWater,createWaterVision} from './water.js';
import {applySwimStroke,swimStickDirection} from './swim-stroke.js';
import {poolRoom} from './pool-room.js';
import {blackwaterLab} from './blackwater-lab.js';
import {createLarryAudio} from './larry-audio.js';
import {createHorrorAtmosphere} from './horror-atmosphere.js';
import {createEntitySimulation} from './creature-runtime.js';
import {createEntityVisuals} from './creature-visuals.js';
import {entityExercise} from './entity-format.js';
import {createPhoneUI} from './phone-ui.js';
import {createHeldItems,itemScale,itemShape} from './held-items.js';
import {createMapAudio} from './map-audio.js';
import {createScreenBloom} from './hdr-bloom.js';
import {readTurnAxis,consumeSnap} from './snap-turn.js';
import {createTeleportGuide,createTeleportTrace,readMoveStick,teleportGesture,travelHelp,travelModes,travelSpeed,walkWithStick} from './vr-travel.js';
import {drawQuickSettings,panelButtonAt} from './vr-settings-panel.js';
import {createDiagnostics} from './diagnostics.js';
import {createSphereBenchmark} from './sphere-benchmark.js';
import {restoreObject,outsideObjectWorld} from './object-lifecycle.js';
import {calibratedHeight,createBodyCalibration,resetBodyCalibration,updateHeightCalibration,updateArmReachCalibration,computeBodyProportions,updateCeilingCrouch,torsoBend,bodyProxyOffset,standingEyeHeight,avatarWidth,vrTorsoStretch,bodyProxyRadius,bodyProxyHeight,computeFrameStep,vrHeadDrop,sweepHeadSlide} from './player-pose.js';
import {createAutoQuality,resetAutoQuality,stepAutoQuality,targetMinFps,autoQualitySummary} from './auto-quality.js';

import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { addSpectator } from './cloud-view.js';
import {normalizeTerrain} from './terrain-edit.js';
import {triMeshContact,triMeshSweep} from './free-mesh.js';
import {texturePresets,seamlessTexture} from './seamless-texture.js';
import {createFlatControls,createKeyboardState} from './flat-controls.js';
import {createMobileGame} from './mobile-game.js';
import {screenPixelRatio} from './screen-render.js';
import { GorillaLocomotion, TRACKING_GAP_SECONDS, updateUnderSurfaceCrouch } from './locomotion.js';
import { updateGroundHaptics,pulseHand } from './ground-haptics.js';
import { createToolVisual } from './tool-visual.js';
import {createBlasterSystem,bindBlasterTrigger} from './blaster-system.js';
import {createSettings,toolModes,shaderNames,visualPresets, readScreenRenderSettings, saveScreenRenderSettings } from './game-settings.js';
import {avatarReady,createAvatarRig} from './avatar-rig.js';
import {readSculpts} from './sculpt-format.js';
import {createSculptedAvatarInstance,equippedSculptAvatarKey} from './character-rig.js';
import { avatarPalettes,createAvatarStyle } from './avatar-style.js';
import {createArenaObjectSpecs,forEachStartupObject} from './arena-objects.js';
import {spawnAssetIds,createBuiltinModelTemplates} from './model-assets.js';
import { makeAnimatedProps,clonePropMaterial } from './animated-props.js';
import {setModelEffectTime} from './model-effect.js';
import {readModelPack,createModelPropDefinitions,createModelAvatarHead,createModelUnitGeometry,createModelMaterial,createModelPartGeometry,createModelPartMaterial,disposeModelMaterial,modelPhysics,modelCollisionGeometry,modelBounds,normalizeModelPack,modelLimits,modelStorageKey} from './model-pack.js';
import {mapCode,publicRooms,roomCode} from './cloud-link.js';
import { createHandSkin,palmCenter } from './hand-skin.js';
import {placeTrackedPalm} from './xr-palm.js';
import {createStepSound} from './step-sound.js';
import {createDebugView} from './debug-view.js';
import { createBodySkin } from './body-skin.js';
import { labMirror,labSpawn } from './lab-layout.js';
import { clearLocalMap, readLocalMap, writeLocalMap } from './map-storage.js';
import { connectMaps } from './custom-maps.js';
import { arenaMap, thinSurfaceCourse, sphereTestCourse, makePiece, mapMaterials, surfacePresets, storageKey, materialColors,parseMap,maxMapBytes } from './map-format.js';
import { addRayProbe } from './vr-effects.js';
import { createVrFovMask } from './vr-fov.js';
import { addLabFixtures } from './fixtures.js';
import { buildArena } from './arena.js';
import { objectPhysicsStats,solve,palmContact,handContact,penetration,solveObjects,moveKinematic,colliderFor,distanceToObject,placeObject,boxCollider,playerObjectContact } from './physics.js';

// scripts/build.mjs injects the release used in the HTML titles and JSON report.
const labRelease=__LAB_RELEASE__;
let gameCanvas=document.getElementById('game');
if(!(gameCanvas instanceof HTMLCanvasElement)) {
  gameCanvas=document.createElement('canvas');
  gameCanvas.id='game';
  gameCanvas.setAttribute('aria-label','Arène Gorilla Lab');
  document.body.prepend(gameCanvas);
}
const mobileScreen=(navigator.userAgentData?.mobile===true||globalThis.matchMedia?.('(pointer: coarse)').matches===true)
  && !/OculusBrowser|Meta Quest/i.test(navigator.userAgent??'');
let renderer;
try {
  renderer=new T.WebGLRenderer({canvas:gameCanvas,antialias:!mobileScreen,powerPreference:'high-performance'});
} catch (error) {
  document.getElementById('status').textContent='WebGL 2 indisponible : '+error.message;
  throw error;
}
renderer.xr.enabled=true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.shadowMap.type=T.PCFShadowMap;
renderer.shadowMap.autoUpdate=false;
let lastShadowRender=-Infinity;
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.15;
const scene=new T.Scene();
const tryPlayerStep=createPlayerStep();
const teleportGuide=createTeleportGuide(scene),traceTeleport=createTeleportTrace();
const teleportState={ready:false,aiming:false};
const moveStick=new T.Vector2(),stickTarget=new T.Vector3(),teleportOrigin=new T.Vector3(),
  teleportDirection=new T.Vector3(),teleportRotation=new T.Quaternion(),teleportFeet=new T.Vector3(),
  trackedHeadOffset=new T.Vector3(),teleportShift=new T.Vector3(),teleportObstacles=[];
const rig=new T.Group(), eye=new T.Group();
const camera=new T.PerspectiveCamera(70,1,.035,210);
rig.add(eye);eye.add(camera);scene.add(rig);
const arena=buildArena(scene,renderer);
const screenBloom=createScreenBloom(renderer);
const vrFovMask=createVrFovMask();
scene.add(vrFovMask);
const updateRayProbe=addRayProbe(arena.probe);
const settings=createSettings(mobileScreen);
try {
  const saved=JSON.parse(localStorage.getItem('gorilla-lab-vr-travel'));
  if(Number.isInteger(saved?.mode)&&travelModes[saved.mode-1])settings.vrTravel=saved.mode;
  if(Number.isInteger(saved?.speed)&&travelSpeed(saved.speed))settings.vrTravelSpeed=saved.speed;
} catch {}
const defaults={...settings};
try{Object.assign(settings,readScreenRenderSettings(localStorage,mobileScreen));}catch{}
try{
  const saved=Number(localStorage.getItem('gorilla-lab-step-volume'));
  if(Number.isInteger(saved)&&saved>=1&&saved<=10)settings.stepVolume=saved;
}catch{}
const steps=createStepSound(),mapAudio=createMapAudio(()=>steps.context),larryAudio=createLarryAudio(mapAudio);
const waterFx=createWaterContactFx(scene,()=>steps.context);
const waterHandPoints=new WeakMap();
const heldItems=createHeldItems(scene,()=>steps.context,showGameHint,renderer);
const desktopLamp=new T.Group(),desktopLampAim=new T.Vector3(),desktopLampTargetPos=new T.Vector3(),desktopLampTargetQuat=new T.Quaternion(),lampAxis=new T.Vector3(0,1,0);
let desktopLampOn=false,desktopLampWasVisible=false;
desktopLamp.visible=false;scene.add(desktopLamp);
const phoneUI=createPhoneUI(scene,renderer,showGameHint,hand=>pulseHand(hand,.19,24),sendPhonePhoto,togglePhonePower,()=>avatarHead);
const micOption=document.querySelector('#radio-monitor');
micOption?.addEventListener('change',()=>heldItems.setMicEnabled(micOption.checked));
document.addEventListener('visibilitychange',()=>{if(document.hidden)heldItems.stop();});
for(const event of ['pointerdown','keydown'])addEventListener(event,steps.unlock,{passive:true});
const debugView=createDebugView(scene);
const diagnostics=createDiagnostics();
const sphereBenchmark=createSphereBenchmark();
let sphereBenchPair=[];
let physicsCpuMs=0,debugCpuMs=0,renderSubmissionCpuMs=0;
addEventListener('error',event=>diagnostics.record('error',{message:String(event.message).slice(0,500)}));
addEventListener('unhandledrejection',event=>diagnostics.record('rejection',{message:String(event.reason?.message??event.reason).slice(0,500)}));
// The preceding frame's foot contact guides keyboard/joystick movement.
const walkingSupport={normal:new T.Vector3(),surface:null};
const bodyProxies=[.18,.17,.105].map(radius=>({radius,position:new T.Vector3()}));
const boot=new T.Vector3(labSpawn.x,labSpawn.y,labSpawn.z);
rig.position.copy(boot);
const velocity=new T.Vector3();
const swimSamples=[{point:new T.Vector3(),volume:null},{point:new T.Vector3(),volume:null}];
const swimPoint=new T.Vector3(),swimStroke=new T.Vector3(),waterVision=createWaterVision();
let swimmingLast=false,swimAscendHeld=false;
const delta=new T.Vector3(), worldHead=new T.Vector3(), rotated=new T.Vector3(), head=new T.Vector3();
const point=new T.Vector3(), prior=new T.Vector3(), candidate=new T.Vector3(), scratch=new T.Vector3();
const priorPlayer=new T.Vector3(),appliedMove=new T.Vector3(),previousHead=new T.Vector3(),triggerPrevHead=new T.Vector3(),playerNormal=new T.Vector3();
const HEAD_RADIUS=.105,bodyCollisionBack=new T.Vector3();
const frameStep={simDt:.014,inputDt:.014,dt:.014,strokeDt:.014,gap:false};
const headSweepScratch={start:new T.Vector3(),end:new T.Vector3(),hit:new T.Vector3(),normal:new T.Vector3(),rem:new T.Vector3(),firstNormal:new T.Vector3(),crease:new T.Vector3(),segStart:new T.Vector3(),segEnd:new T.Vector3()};
let hasPreviousHead=false,hasTriggerPrevHead=false,grounded=false,jumpBuffer=0;

let launchCount=0,lastLaunch=null;
let refreshOptions=[],fpsGoal=100;
const up=new T.Vector3(0,1,0), spin=new T.Quaternion();
let yaw=0,bodyYaw=0,pitch=0, drop=0, underSurfaceCrouch=0, standingHeight=NaN, snapState={armed:true}, frameTime=0,fps=0,windowFrames=0,windowElapsed=0,qualityTimer=0,lowCount=0,highCount=0,liveLevel=settings.quality,refreshRate=72;
const autoQuality=createAutoQuality(settings.quality);
let vrRowsPage=0;
let menu=false,panelHand='left',page=new URLSearchParams(location.search).has('room')?5:0,renderPage=0,spawnPage=0,mapPage=0,hudDirty=true,lastDraw=0;
const blocked=[],handBoxes=[],beamObjectBoxes=[];
let activeBoxes=arena.boxes;
const geometry=new T.IcosahedronGeometry(1,0);
const avatarColor=1+Math.floor(Math.random()*(avatarPalettes.length-1));
const avatarStyle=createAvatarStyle(avatarColor);
const {hand:white,fur}=avatarStyle;
function shape(parent,material,x,y,z,sx,sy,sz) {
  const m=new T.Mesh(geometry,material);
  m.position.set(x,y,z);m.scale.set(sx,sy,sz);
  parent.add(m);m.castShadow=true;return m;
}
const modelPack=readModelPack(localStorage);
const synchronizedModels=modelPack.models.filter(model=>model.kind!=='avatar'&&model.inGame&&model.parts.length).slice(0,36);
const equippedSculptId=(()=>{try{return localStorage.getItem(equippedSculptAvatarKey);}catch{return null;}})();
const equippedSculptEntry=equippedSculptId?readSculpts(localStorage).find(entry=>entry.id===equippedSculptId&&['avatar','both'].includes(entry.sculpt?.usage)):null;
const sculptedAvatar=equippedSculptEntry?createSculptedAvatarInstance(equippedSculptEntry.sculpt):null;
const sculptHeadQuat=new T.Quaternion(),sculptHeadEuler=new T.Euler(0,0,0,'YXZ');
if(sculptedAvatar){sculptedAvatar.root.visible=false;scene.add(sculptedAvatar.root);}
const equippedRig=modelPack.models.find(model=>model.id===modelPack.avatarId&&model.kind==='avatar'&&avatarReady(model));
const pcAvatar=!sculptedAvatar&&equippedRig?createAvatarRig(equippedRig,part=>{
  const mesh=new T.Mesh(createModelPartGeometry(part),createModelPartMaterial(part));
  mesh.castShadow=true;mesh.receiveShadow=true;
  return mesh;
},mesh=>{mesh.geometry.dispose();disposeModelMaterial(mesh.material);}):null;
if(pcAvatar){pcAvatar.root.visible=false;scene.add(pcAvatar.root);}
const avatarHead=createModelAvatarHead(modelPack)??avatarStyle.createHead();
avatarHead.visible=false;scene.add(avatarHead);
const headForward=new T.Vector3(),headRotation=new T.Quaternion(),panelFacing=new T.Vector3();
const bodyBack=new T.Vector3(),bodyEuler=new T.Euler(0,0,0,'YXZ');
const neck=new T.Vector3(), wristReach=new T.Vector3(), torsoTilt=new T.Vector2();
const inverseYaw=new T.Quaternion();
let currentGravity=9.81,lastPlayerDiagnostics=null;
const bodyCalibration=createBodyCalibration();
const bodyProportions=computeBodyProportions(bodyCalibration,settings.size,settings.arms,false,{});
const bodyInverse=new T.Quaternion(),bodyHands=[null,null];
function armSegmentLength(){return renderer.xr.isPresenting&&bodyCalibration.calibrated?bodyProportions.armSegment:.24+settings.arms*.036;}
function animateFingers(hand,buttons,dt){
  const thumbDown=Math.max(...[3,4,5].map(i=>buttons[i]?.pressed?1:buttons[i]?.touched?.48:0));
  const blend=1-Math.exp(-dt*22);
  const pressure=hand.pressure;
  pressure[0]=T.MathUtils.lerp(pressure[0],buttons[0]?.value??Number(Boolean(buttons[0]?.pressed)),blend);
  pressure[1]=T.MathUtils.lerp(pressure[1],buttons[1]?.value??Number(Boolean(buttons[1]?.pressed)),blend);
  pressure[2]=T.MathUtils.lerp(pressure[2],thumbDown,blend);
  hand.skin.pose(pressure,!settings.body);
}
const hands=['left','right'].map(side=>{
  const skin=createHandSkin(side,white,{openWrist:true});
  const {mesh}=skin;
  mesh.castShadow=true;mesh.visible=false;scene.add(mesh);
  return {side,mesh,skin,pressure:[0,0,0],bodyPose:{position:new T.Vector3(),quaternion:new T.Quaternion()},
    target:new T.Vector3(),gripPosition:new T.Vector3(),
    valid:false,surface:null,held:null,grip:false,trigger:false,menu:false,controllerRotation:new T.Quaternion(),aimDirection:new T.Vector3(),supportOffset:new T.Vector3(),supportRotation:new T.Quaternion(),supportShape:null,hasSupport:false};
});
const locomotion=new GorillaLocomotion(T.Vector3,hands,palmContact);
const bodySkin=createBodySkin(fur,hands.map(h=>({geometry:h.mesh.geometry,wristIndices:h.skin.wristIndices})));
for(const h of hands){
  const geometry=h.mesh.geometry;
  const index=[...geometry.index.array];
  const rim=h.skin.wristIndices;
  for(let i=1;i<rim.length-1;i++)index.push(rim[0],rim[i+1],rim[i]);
  geometry.setIndex(index);geometry.computeVertexNormals();
}
const monkey=bodySkin.mesh;scene.add(monkey);
// Les poses WebXR sont dans le monde. Le maillage du corps se déforme dans son repère local.
function poseBody(width,stretch){
  if(!settings.body)return;
  bodyInverse.copy(monkey.quaternion).invert();
  for(let i=0;i<hands.length;i++){
    const h=hands[i];
    bodyHands[i]=h.valid?h.bodyPose:null;
    if(!h.valid)continue;
    h.bodyPose.position.copy(h.mesh.position).sub(monkey.position).applyQuaternion(bodyInverse);
    h.bodyPose.quaternion.copy(h.mesh.quaternion).premultiply(bodyInverse);
  }
  bodySkin.pose(bodyHands,armSegmentLength(),width,stretch,settings.hands);
}

const objectSpecs=createArenaObjectSpecs();
const basicTypes=[0,1,2,3,4,5],detailTypes=[7,8,9,10,11,12,13,14];
const CAMERA_TYPE=15;
const cameraHull=boxCollider(new T.Vector3(.13,.088,.115));
const cameraGeometry=new T.BoxGeometry(.26,.176,.23);
const cameraAtlas=new T.MeshStandardMaterial({color:'#536771',roughness:.36,metalness:.28});
objectSpecs[CAMERA_TYPE]={name:'Caméra du spectateur',geo:cameraGeometry,material:cameraAtlas,shape:cameraHull,lowShape:cameraHull,mass:1.2};
const {props:animatedProps,animate:animateProps}=makeAnimatedProps();
const resourceTemplates=createBuiltinModelTemplates().filter(model=>model.assetId==='spawn-pickaxe'||model.assetId.startsWith('ore-'));
const workshopModels=new Map(resourceTemplates.map(model=>[model.id,{...model,inGame:true}]));
for(const model of synchronizedModels)workshopModels.set(model.id,model);
const workshopProps=createModelPropDefinitions({models:[...workshopModels.values()]});
const animatedTypes=[],workshopTypes=[];
// L’index du catalogue sert aussi d’identifiant de type dans les paquets réseau.
function registerProps(specs,types,first=objectSpecs.length){
  for(const {collisionGeo,sphere=0,...spec} of specs){
    const shape=colliderFor(collisionGeo??spec.geo,sphere);
    let lowShape=shape;
    if(!sphere&&shape.edges.length>6){
      const source=collisionGeo??spec.geo;
      source.computeBoundingBox();
      const box=source.boundingBox;
      if(box&&box.getCenter(new T.Vector3()).lengthSq()<1e-4){
        lowShape=boxCollider(box.getSize(new T.Vector3()).multiplyScalar(.5));
      }
    }
    const index=first+types.length;
    types.push(index);
    objectSpecs[index]={...spec,shape,lowShape};
  }
}
registerProps(animatedProps,animatedTypes);
const firstPlacedModelType=objectSpecs.length;
const workshopTypeBase=1024;
registerProps(workshopProps,workshopTypes,workshopTypeBase);
const resourceTypes=new Map(workshopTypes.map(type=>[objectSpecs[type].assetId,type]));
function spawnMinedOre(ore,point,remaining){
  const type=resourceTypes.get(oreDropAsset(ore));
  if(type===undefined)return;
  // Released pieces are ordinary props, with a cap to keep crowded mines playable.
  const drops=objects.filter(body=>body.minedOre);
  if(drops.length>=32){
    const stale=drops.find(body=>!body.owner);
    if(!stale)return;
    objects.splice(objects.indexOf(stale),1);
    scene.remove(stale.mesh,stale.shadow);
    if(stale.customMaterial)disposeModelMaterial(stale.mesh.material);
  }
  const body=spawnObject(type,new T.Vector3(point.x,point.y+.23,point.z),null,true);
  if(body){body.minedOre=true;body.velocity.y=1.6;}
  if(remaining===0)showGameHint('Réserve de minerai épuisée.');
}
const spawnTypes=[...basicTypes,...detailTypes,...animatedTypes,...workshopTypes];
objectSpecs[8].properties={supportWhileHeld:true};
objectSpecs[11].properties={supportWhileHeld:true};
function supportAxisFor(spec){
  spec.geo.computeBoundingBox();
  const axisSize=spec.geo.boundingBox.getSize(new T.Vector3());
  const k=axisSize.x>=axisSize.y&&axisSize.x>=axisSize.z?0:axisSize.y>=axisSize.z?1:2;
  const length=axisSize.getComponent(k);
  const cross=Math.max(axisSize.getComponent((k+1)%3),axisSize.getComponent((k+2)%3));
  if(spec.properties?.supportWhileHeld===false||!spec.properties?.supportWhileHeld&&(length<.6||length<cross*2))return null;
  return new T.Vector3().setComponent(k,length*.49);
}
for(const spec of objectSpecs)if(spec)spec.supportAxis=supportAxisFor(spec);
function cameraDetails(mesh){
  const lens=new T.Mesh(new T.CylinderGeometry(.058,.074,.10,12).rotateX(Math.PI/2),
    new T.MeshStandardMaterial({color:'#28313a',roughness:.30,metalness:.5}));
  lens.position.z=-.15;mesh.add(lens);
  const glass=new T.Mesh(new T.CircleGeometry(.048,12),new T.MeshBasicMaterial({color:'#7bd7ed',side:T.DoubleSide}));
  glass.position.z=-.203;mesh.add(glass);
  const status=new T.Mesh(new T.BoxGeometry(.045,.013,.012),new T.MeshBasicMaterial({color:'#f46669'}));
  status.position.set(.083,.075,-.122);mesh.add(status);
}
function makePropMesh(type,ownMaterial=false){
  const spec=objectSpecs[type];
  if(!spec)return null;
  const mesh=new T.Mesh(spec.geo,ownMaterial?clonePropMaterial(spec.material):spec.material);
  mesh.castShadow=mesh.receiveShadow=true;
  if(type===CAMERA_TYPE)cameraDetails(mesh);
  if(spec.id==='flashlight')heldItems.prepareLight(mesh);
  return mesh;
}
let maps=null;
const objects=[],noBodies=[];
const desktopActor={held:null},remoteActors=new Map();
let riddenVehicle=null,driveSpeed=0,driveHeading=0;
let nextNetId=1;
const gripRotation=new T.Quaternion(), inverseGrip=new T.Quaternion();
const spawnPoint=new T.Vector3(),spawnDirection=new T.Vector3(),spawnOrigin=new T.Vector3(),spawnHit=new T.Vector3(),spawnNormal=new T.Vector3();
// Le point de spawn est dégagé à la fois vers le joueur et autour de l’objet.
function findSpawn(origin,yawAngle,radius){
  for(const angle of [0,.63,-.63,1.24,-1.24,2.45,-2.45,Math.PI]){
    spawnDirection.set(0,0,-1).applyAxisAngle(up,yawAngle+angle);
    for(const extra of [0,.52,1.04]){
      const distance=Math.max(1.48,radius+.68)+extra;
      spawnPoint.copy(origin).addScaledVector(spawnDirection,distance);
      spawnPoint.y+=.15;
      if(handContact(origin,spawnPoint,Math.min(.2,radius*.5),activeBoxes,spawnHit,spawnNormal))continue;
      if(objects.some(o=>o.mesh.position.distanceToSquared(spawnPoint)<(radius+o.radius+.07)**2))continue;
      return spawnPoint;
    }
  }
  return null;
}
function spawnObject(index,origin,actor,quiet=false){
  const spec=objectSpecs[index];
  if(!spec)return null;
  if(!origin){
    if(actor)spawnOrigin.set(actor.x,actor.y,actor.z);
    else if(renderer.xr.isPresenting)spawnOrigin.copy(worldHead);
    else camera.getWorldPosition(spawnOrigin);
    origin=findSpawn(spawnOrigin,actor?.yaw??bodyYaw,spec.shape.radius);
    if(!origin){if(!quiet)showGameHint('Aucun espace libre pour cet objet.');return null;}
  }
  const mesh=makePropMesh(index);
  mesh.position.copy(origin);scene.add(mesh);
  const selectedShape=settings.preciseHitboxes?spec.shape:(spec.lowShape??spec.shape);
  const body={mesh,spec,netId:nextNetId++,netType:index,blocksPlayer:spec.properties?.collidable!==false,precise:settings.preciseHitboxes,type:spec.name,shape:selectedShape,radius:selectedShape.radius,mass:spec.mass,start:mesh.position.clone(),startRotation:mesh.quaternion.clone(),
    owner:null,velocity:new T.Vector3(),angular:new T.Vector3(),offset:new T.Vector3(),
    relativeRotation:new T.Quaternion(),shadow:arena.shadow(spec.shape.radius)};
  body.frozen=Boolean(spec.properties?.frozen);body.collidable=spec.properties?.collidable!==false;body.grabbable=spec.properties?.grabbable!==false;body.toolHold=false;body.protected=index===CAMERA_TYPE;body.paint=0;body.materialStyle=-1;
  if(body.blocksPlayer)body.handCollider={objectBody:body,friction:.96,gravity:1};
  objects.push(body);placeObject(body,arena.boxes);
  diagnostics.record('object-spawn',{model:spec.name,typeId:index,count:objects.length});
  return body;
}
function releaseAll(){
  riddenVehicle=null;driveSpeed=0;
  for(const hand of hands)release(hand,false);
  release(desktopActor,false);
  for(const actor of remoteActors.values())release(actor,false);
}
function clearObjects(){
  releaseAll();
  for(const body of objects){phoneUI.remove(body.mesh);scene.remove(body.mesh,body.shadow);if(body.customMaterial)for(const mat of Array.isArray(body.mesh.material)?body.mesh.material:[body.mesh.material])mat.dispose();}
  objects.length=0;
  remoteActors.clear();
}
function spawnSamples(){
  if(maps?.assetLayer)return;
  const represented=new Set(maps?.placedModels?.().map(piece=>piece.model.assetId).filter(Boolean)??[]);
  forEachStartupObject((type,position)=>{
    if(!represented.has(spawnAssetIds[type]))spawnObject(type,position);
  });
}
spawnSamples();
function release(hand,launch=true) {
  const object=hand.held;
  if(!object) return;
  if(object.spec.id==='phone'&&hand.peerId&&hand.hand&&!object.toolHold){
    object.releasedBy=hand.peerId;object.releasedAt=performance.now();
  }
  object.owner=null;hand.held=null;object.toolHold=false;
  object.velocity.multiplyScalar(launch? .55+settings.throw*.12:0).clampLength(0,23);
  if(launch) object.angular.clampLength(0,24); else object.angular.set(0,0,0);
}
function resetObjects(){
  cancelSphereBenchmark('objets réinitialisés');
  if(maps?.exercise==='boules')diagnostics.record('sphere-test-reset',{objects:objects.length});
  releaseAll();
  for(const object of objects){
    restoreObject(object);setItemState(object,0);object.frozen=Boolean(object.spec.properties?.frozen);
  }
}
function resetPlayer(){
  borderDeathTimer=0;
  swimmingLast=false;for(const sample of swimSamples)sample.volume=null;
  cancelTeleport();
  waterFx.reset();
  standingHeight=NaN;drop=0;underSurfaceCrouch=0;resetBodyCalibration(bodyCalibration);
  blaster.reset();
  rig.position.copy(boot);yaw=T.MathUtils.degToRad(maps.yaw);pitch=0;rig.rotation.y=yaw;
  velocity.set(0,0,0);snapState.armed=true;grounded=false;jumpBuffer=0;walkingSupport.normal.set(0,0,0);walkingSupport.surface=null;hasPreviousHead=false;hasTriggerPrevHead=false;locomotion.reset();steps.reset();torsoTilt.set(0,0);
  for(const hand of hands){waterHandPoints.delete(hand);hand.valid=false;hand.hapticGrounded=false;hand.hapticPending=false;hand.hapticCooldown=0;hand.gamepad=null;release(hand,false);}

}
resetObjects();
function useQualityBudget(){return settings.auto||mobileScreen&&!renderer.xr.isPresenting;}
function qualityCaps(){return {detail:settings.quality,shadows:settings.shadowQuality,lights:settings.lightQuality,reflections:10,resolution:settings.resolution};}
function shadowLevel(){return useQualityBudget()?Math.min(settings.shadowQuality,autoQuality.shadows):settings.shadowQuality;}
function lightLevel(){return useQualityBudget()?Math.min(settings.lightQuality,autoQuality.lights):settings.lightQuality;}
function reflectionLevel(){return useQualityBudget()?autoQuality.reflections:liveLevel;}
function resolutionLevel(){return useQualityBudget()?Math.min(settings.resolution,autoQuality.resolution):liveLevel;}
// La qualité automatique borne les niveaux numériques. Les interrupteurs restent indépendants.
function applyVisual(){
  const effectiveTexture=settings.texturePower;
  arena.visual(liveLevel,settings.shadows?shadowLevel():0,lightLevel(),settings.reflections,settings.textures,2**(effectiveTexture-1),settings.lightmap);
  // Flashlight occlusion remains active at every quality level. The arena
  // still controls whether the sun casts shadows.
  renderer.shadowMap.enabled=true;
  maps.refreshMaterials?.();
  renderer.shadowMap.needsUpdate=true;
  arena.setTimeOfDay(spectator.remoteLight??settings.timeOfDay-1);
  activeLights=lightSlots.slice(0,lightLevel()>=8?3:lightLevel()>=4?2:1);
  shaderMode.value=settings.shaderMode-1;
  arena.setRetroSky(shaderMode.value===3);
  const hardwareFocus=renderer.xr.isPresenting&&renderer.xr.getBaseLayer?.()?.fixedFoveation!=null;
  arena.focus(settings.focus&&!hardwareFocus,settings.focusStrength,settings.focusSize);
  renderer.toneMappingExposure=.58+settings.exposure*.114;
  photoContrast.value=.55+settings.contrast*.09;
  photoSaturation.value=settings.saturation*.20;
  photoWarmth.value=(settings.warmth-5)*.022;
  renderer.xr.setFoveation(settings.focus?T.MathUtils.clamp((settings.focusStrength+1)*.105+(5-settings.focusSize)*.028+(settings.auto?autoQuality.foveation*.045:0),0,1):(settings.auto?T.MathUtils.clamp(autoQuality.foveation*.055,0,.6):0));
  if(!renderer.xr.isPresenting) resize();
  hudDirty=true;
  fixtures.redraw();
}
let renderWidth=0,renderHeight=0,renderScale=0,screenSizeDirty=true;
function invalidateScreenSize(){screenSizeDirty=true;}
function resize(){
  if(renderer.xr.isPresenting)return;
  const {clientWidth:width,clientHeight:height}=gameCanvas;
  if(!width||!height)return;
  screenSizeDirty=false;
  const scale=screenPixelRatio(resolutionLevel(),devicePixelRatio,mobileScreen,width,height);
  if(width!==renderWidth||height!==renderHeight||scale!==renderScale){
    renderer.setDrawingBufferSize(width,height,scale);
    renderWidth=width;renderHeight=height;renderScale=scale;
  }
  camera.aspect=width/height;camera.fov=settings.viewFov;camera.updateProjectionMatrix();
}
addEventListener('resize',invalidateScreenSize);
addEventListener('orientationchange',invalidateScreenSize);
globalThis.visualViewport?.addEventListener('resize',invalidateScreenSize);
if(typeof ResizeObserver==='function')new ResizeObserver(invalidateScreenSize).observe(gameCanvas);

function usePreset(name){
  Object.assign(settings,{textures:true,contrast:5,saturation:5,exposure:5,warmth:5},visualPresets[name]);
  liveLevel=settings.quality;
  lowCount=highCount=qualityTimer=0;
  applyVisual();
}

const sections=[
  ['Locomotion',[
    ['Mode VR','vrTravel'],['Vitesse joystick','vrTravelSpeed'],['Appuis Gorilla','movement'],
    ['Collisions','collisions'],['Grip','grip'],['Glissement','slide'],
    ['Gravité','gravity'],['Impulsion','jump'],['Poids','weight'],['Taille du joueur','size'],['Longueur des bras','arms'],
    ['Vibration des appuis','stepHaptics'],['Intensité vibrations','stepHapticStrength'],['Rotation avec menu','snapWithMenu'],['Retour au départ',resetPlayer],
  ]],
  ['Objets',[
    ['Objets actifs','objects'],['Hitboxes objets','preciseHitboxes'],['Rebond','bounce'],['Force du lancer','throw'],['Réinitialiser les objets',requestResetObjects],
  ]],
  ['Rendu',[]],
];
const renderGroups=[
  ['Image',[['Shader','shaderMode'],['Ambiance','timeOfDay'],['FOV PC / mobile','viewFov'],['FOV VR','vrFov'],['Exposition','exposure'],['Contraste','contrast'],
    ['Saturation','saturation'],['Chaleur','warmth'],['Corps du singe','body'],['Mains','hands']]],
  ['Lumière',[['Ombres','shadows'],['Qualité des ombres','shadowQuality'],['Qualité des lumières','lightQuality'],
    ['Carte de lumière','lightmap'],['Reflets','reflections'],['Qualité miroir','mirrorQuality']]],
  ['Performance',[['Préréglage','preset'],['Qualité automatique','auto'],['Qualité manuelle','quality'],
    ['Résolution XR','resolution'],['Textures','textures'],['Max. textures','texturePower'],
    ['Décors optionnels (herbe)','optionalProps'],['Densité herbe (LOD)','grassLod']]],
  ['Effets',[['Bloom HDR (PC)','bloom'],['Ray tracing VR','rayTrace'],['Activer le focus','focus'],
    ['Intensité du focus','focusStrength'],['Zone nette du focus','focusSize']]],
];
function currentRows(){return page===2?renderGroups[renderPage][1]:page===3?spawnGroups[spawnPage][1]:page===4?mapGroups[mapPage][1]:sections[page][1];}
let vrRoomDraft=null;
function selectPage(index){page=index;vrRowsPage=0;vrRoomDraft=null;hudDirty=true;}
let reportSnapshot=null, capturedVRThisSession=false, rawFrameMs=[], frameSampleIndex=0, diagAt=0, lastVR=null, reportHadVR=false, contactFrames=0, trackedFrames=0, renderStats={};
const lightSlots=Array.from({length:3},()=>{
  const light=new T.PointLight('#ffffff',0,22,1.60);
  scene.add(light);
  return {light,mesh:null,distance:Infinity};
});
let activeLights=lightSlots;
const lightView=new T.Vector3(),lightGaze=new T.Vector3();
function addPropLight(mesh){
  const mat=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
  if(!mesh.visible||!mat||mat.emissiveIntensity<1||mat.emissive.getHex()===0)return;
  const distance=mesh.position.distanceToSquared(lightView);
  if(distance>34**2)return;
  let farthest=activeLights[0];
  for(const slot of activeLights)if(slot.distance>farthest.distance)farthest=slot;
  if(distance<farthest.distance){farthest.mesh=mesh;farthest.distance=distance;}
}
function updatePropLights(spectating){
  if(spectating)camera.getWorldPosition(lightView);else lightView.copy(worldHead);
  for(const slot of lightSlots){slot.mesh=null;slot.distance=Infinity;}
  if(spectating)spectator.forEachReplica(addPropLight);
  else if(settings.objects)for(const body of objects)if(body.materialStyle===3)addPropLight(body.mesh);
  const range=20+lightLevel()*.75;
  for(const {light,mesh} of lightSlots){
    light.distance=range;
    light.intensity=mesh?132:0;
    if(mesh){light.position.copy(mesh.position);light.color.copy((Array.isArray(mesh.material)?mesh.material[0]:mesh.material).emissive);}
  }
}
// Une capture garde les dernières mesures VR pour un téléchargement après la session.
function captureReport(){
  saveReport(renderer.xr.isPresenting?'VR':'PC');
}
function saveReport(mode, automatic=false){
  diagnostics.record('capture',{mode,automatic});
  const captured=diagnostics.snapshot(mode);
  if(mode==='VR')capturedVRThisSession=true;
  reportSnapshot={
    game:'Gorilla Lab',version:labRelease.toLowerCase(),reportSchema:2,revision:'vr-session-report',time:new Date().toISOString(),
    mode,automatic,sessionHadVR:reportHadVR,settings:{...settings},qualityActive:liveLevel,
    diagnostics:captured,debugGeometry:{...debugView.stats},
    sphereBenchmark:sphereBenchmark.snapshot(mode),
    scenario:document.querySelector('#report-note')?.value?.slice(0,500)??'',
    device:{userAgent:navigator.userAgent,cores:navigator.hardwareConcurrency??null,memoryGiB:navigator.deviceMemory??null,viewport:[innerWidth,innerHeight],pixelRatio:renderer.getPixelRatio()},
    haptics:hands.map(h=>({side:h.side,tracked:Boolean(h.valid),...h.hapticStats})),
    debug:lastPlayerDiagnostics,audio:{volume:settings.stepVolume,enabled:settings.stepAudio,clipsPlayed:steps.count,state:steps.state,...mapAudio.diagnostics},
    performance:{fps,frames:captured.frames.length,frameMs:captured.metrics.frameMs},
    xr:mode==='VR'?lastVR:null,previousVR:lastVR,renderer:renderStats,terrainSeed:arena.hillSeed,
    map:maps.active?{name:maps.name,pieces:maps.nodes,load:maps.loadMetrics,...(maps.exercise?{exercise:maps.exercise}:{})}:null,
    objects:{physics:{...objectPhysicsStats},total:objects.length,held:objects.filter(o=>o.owner).length,frozen:objects.filter(o=>o.frozen).length},cloud:{role:spectator.role,connected:spectator.connected,replicas:spectator.replicaCount,...spectator.stats},locomotion:{trackedFrames,contactFrames,launchCount,lastLaunch,standingHeight:Number.isFinite(standingHeight)?standingHeight:null,viewOffset:drop,underSurfaceCrouch,calibration:bodyCalibration.calibrated?{standingHeight:bodyCalibration.standingHeight,observedReach:Number.isFinite(bodyCalibration.observedReach)?bodyCalibration.observedReach:null,bodyScale:bodyProportions.bodyScale,armSegment:bodyProportions.armSegment}:null},
  };
  document.querySelector('#download-report').disabled=false;
  hudDirty=true;
}
function downloadReport(){
  if(!reportSnapshot) captureReport();
  const url=URL.createObjectURL(new Blob([JSON.stringify(reportSnapshot,null,2)],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url;a.download='gorilla-lab-rapport-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.querySelector('#download-report').onclick=downloadReport;
document.querySelector('#capture-report').onclick=captureReport;
const reportNote=document.createElement('input');
reportNote.id='report-note';reportNote.maxLength=500;reportNote.placeholder='Scénario : ex. 30 objets lancés, debug coupé';
reportNote.setAttribute('aria-label','Scénario du rapport');reportNote.style.cssText='width:100%;padding:.5rem;margin:.5rem 0';
document.querySelector('#capture-report').parentElement.after(reportNote);
const debugReadout=document.createElement('p');
debugReadout.setAttribute('aria-live','off');document.querySelector('#settings').after(debugReadout);
sections[1][1].push(['Tool Gun','toolActive'],['Action Tool Gun','toolMode'],['Pistolet de tir','blasterActive'],['Capturer un rapport',captureReport]);
const workshopGroups=Array.from({length:Math.ceil(workshopTypes.length/8)},(_,i)=>['Atelier'+(workshopTypes.length>8?' '+(i+1):''),workshopTypes.slice(i*8,i*8+8)]);
const spawnGroups=[['Basiques',basicTypes],['Détaillés',detailTypes],['Animés',animatedTypes],...workshopGroups].map(([label,types])=>[
  label,[...types.map(i=>[objectSpecs[i].name,()=>requestSpawn(i)]),['Tout retirer',clearSpawnBank]],
]);
sections.push(['Spawn',[]]);
const mapGroups=[['Construction',[
  ['Éditeur VR','mapEdit'],['Action','mapMode'],['Pièce','mapShape'],['Matériau','mapMaterial'],['Surface','mapSurface'],['Rotation','mapTurn'],['Texture raccordable','mapTexture'],
  ['Créer atelier vide',()=>{maps.blank();settings.mapEdit=true;}],['Annuler placement',()=>maps.undo()],
]],['Essais',[
  ['Parcours appuis fins',()=>{maps.load(thinSurfaceCourse());settings.mapEdit=false;}],
  ['Banc d’essai des boules',()=>{maps.load(sphereTestCourse());settings.mapEdit=false;}],
  ['Mesurer les collisions',startSphereBenchmark],
  ['Arrêter la mesure',()=>cancelSphereBenchmark('arrêt demandé',true)],
]],['Terrain',[
  ['Détail du maillage','terrainResolution'],['Amplitude du bruit','terrainAmplitude'],['Fréquence du bruit','terrainFrequency'],
  ['Graine','terrainSeed'],['Herbe','terrainGrass'],['Buissons','terrainShrub'],['Rayon de la brosse','brushRadius'],['Force de la brosse','brushStrength'],
  ['Enregistrer départ',()=>maps.recenter(worldHead.x,rig.position.y,worldHead.z,bodyYaw)],
  ['Revenir à l’arène',()=>{maps.reset();settings.mapEdit=false;}],
]],['Modèle',[
  ['Saisissable','modelGrab'],['Figé au départ','modelFrozen'],['Collisions du modèle','modelCollidable'],
  ['Appui pendant la prise','modelSupport'],['Sauver comme objet',()=>saveVRModel(false)],['Utiliser comme tête',()=>saveVRModel(true)],
]]];
sections.push(['Carte',[]],['En ligne',[]],['Debug',[
  ['Prises et paumes','debugPalm'],['Hitboxes visibles','debugHitboxes'],
  ['Collisions sans maillage','debugInvisible'],['Forces et vitesse','debugForces'],
  ['Corps et tête','debugBody'],['Décor en debug','debugScene'],['Objets en debug','debugObjects'],
  ['Maillage visuel','debugMesh'],['Portée debug','debugRange'],['Budget debug','debugBudget'],['Vitesse simulation','debugSpeed'],
  ['Son des appuis','stepAudio'],['Volume des appuis','stepVolume'],
  ['Ambiances de la carte','ambienceAudio'],['Volume des ambiances','ambienceVolume'],
  ['Tester vibration gauche',previewLeftHaptic],['Tester vibration droite',previewRightHaptic],
  ['Écouter un pas',previewStep],['Capturer un rapport',captureReport],
]]);
function previewHaptic(side){
  const hand=hands.find(h=>h.side===side);
  const supported=hand?.valid&&pulseHand(hand,.45,65);
  diagnostics.record('haptic-test',{side,supported:Boolean(supported)});
  showGameHint(supported?'Test envoyé : '+side+' (résultat dans le rapport).':'Manette absente ou vibration indisponible : '+side);
}
function previewLeftHaptic(){previewHaptic('left');}
function previewRightHaptic(){previewHaptic('right');}
function previewStep(){steps.unlock().then(()=>steps.play(settings.stepVolume));}
function saveStepVolume(){try{localStorage.setItem('gorilla-lab-step-volume',String(settings.stepVolume));}catch{}}
const title=document.querySelector('#section'), desktop=document.querySelector('#settings');
const readings=document.querySelector('#readings');
const debugSpeeds=[1,.75,.5,.25];
function persistScreenRendering(){
  if(renderer.xr.isPresenting)return;
  try{saveScreenRenderSettings(localStorage,mobileScreen,settings);}catch{}
}
function change(key,step){
  diagnostics.record('setting',{key,step,previous:settings[key]});
  if(key==='vrTravel'||key==='vrTravelSpeed'){
    if(key==='vrTravel'){
      settings.vrTravel=(settings.vrTravel-1+step+travelModes.length)%travelModes.length+1;
      cancelTeleport();locomotion.reset();hasPreviousHead=false;velocity.set(0,0,0);
      showGameHint(travelHelp[settings.vrTravel-1]);
    }else settings.vrTravelSpeed=T.MathUtils.clamp(settings.vrTravelSpeed+step,1,5);
    saveVrTravel();hudDirty=true;return;
  }
  if(key==='mirrorQuality'){
    settings.mirrorQuality=T.MathUtils.clamp(settings.mirrorQuality+step,1,3);
    if(settings.mirrorQuality>1&&!settings.reflections){settings.reflections=true;applyVisual();}
    persistScreenRendering();
    hudDirty=true;return;
  }
  if(key==='debugSpeed'){
    settings.debugSpeed=T.MathUtils.clamp(settings.debugSpeed+step,1,debugSpeeds.length);
    locomotion.reset();hudDirty=true;return;
  }
  if(key==='ambienceVolume'){settings.ambienceVolume=T.MathUtils.clamp(settings.ambienceVolume+step,0,10);hudDirty=true;return;}
  if(key==='stepVolume'){
    settings.stepVolume=T.MathUtils.clamp(settings.stepVolume+step,1,10);
    saveStepVolume();hudDirty=true;return;
  }
  if(key==='viewFov'){
    settings.viewFov=T.MathUtils.clamp(settings.viewFov+5*step,50,105);
    resize();persistScreenRendering();hudDirty=true;return;
  }
  if(key==='vrFov'){
    settings.vrFov=T.MathUtils.clamp(settings.vrFov+5*step,55,100);
    hudDirty=true;return;
  }
  if(key==='shaderMode'){
    settings.shaderMode=(settings.shaderMode-1+step+shaderNames.length)%shaderNames.length+1;
    shaderMode.value=settings.shaderMode-1;arena.setRetroSky(shaderMode.value===3);persistScreenRendering();hudDirty=true;return;
  }
  if(key==='timeOfDay'){
    if(spectator.guestActive){
      const next=((spectator.remoteLight??settings.timeOfDay-1)+step+3)%3;
      spectator.sendAction({type:'world',mode:1,typeId:next});
    }else settings.timeOfDay=(settings.timeOfDay-1+step+3)%3+1;
    applyVisual();return;
  }
  const mapValues={mapMode:9,mapShape:5,mapMaterial:mapMaterials.length,mapSurface:4,mapTurn:8,mapTexture:texturePresets.length+1,terrainResolution:4};
  if(Object.hasOwn(mapValues,key)){
    const max=mapValues[key];
    settings[key]=(settings[key]-1+step+max)%max+1;hudDirty=true;return;
  }
  if(key==='mapEdit'&&!settings.mapEdit&&!maps.active)maps.load(arenaMap(arena.boxes));
  if(key==='toolMode'){
    settings.toolMode=(settings.toolMode-1+step+toolModes.length)%toolModes.length+1;
    if(!renderer.xr.isPresenting)showGameHint('Outil · '+toolModes[settings.toolMode-1]);
    hudDirty=true;return;
  }
  if(key==='preset'){ 
    const names=Object.keys(visualPresets);
    settings.preset=(settings.preset-1+step+names.length)%names.length+1;
    usePreset(names[settings.preset-1]);
    persistScreenRendering();
    return;
  }
  if(typeof settings[key]==='boolean') settings[key]=!settings[key];
  else settings[key]=T.MathUtils.clamp(settings[key]+step,1,key==='texturePower'?12:key==='toolMode'?7:10);
  if(key==='size'||key==='arms'){
    locomotion.reset();hasPreviousHead=false;
    for(const sample of swimSamples)sample.volume=null;
    for(const hand of hands)hand.valid=false;
  }
  if(key==='quality'){settings.auto=false;liveLevel=settings.quality;}
  if(key==='auto'&&!settings.auto) liveLevel=settings.quality;
  if(key==='movement'||key==='collisions') for(const h of hands) h.surface=null;
  if(key==='objects'&&!settings.objects) resetObjects();
  if(key==='blasterActive'&&settings.blasterActive)settings.toolActive=false;
  if(key==='toolActive'&&settings.toolActive)settings.blasterActive=false;
  if(!settings.toolActive&&(key==='toolActive'||key==='blasterActive')){
    for(const h of hands)if(h.held?.toolHold)release(h,false);
    releaseFlat(false);
  }
  if(key==='preciseHitboxes')syncHitboxes();
  if(renderGroups.slice(0,3).some(([,rows])=>rows.some(([,setting])=>setting===key)))persistScreenRendering();
  applyVisual();
}
function syncHitboxes(){
  for(const object of objects){
    object.precise=settings.preciseHitboxes;
    object.shape=itemShape(object.spec,object.precise,object.itemState);
    object.radius=object.shape.radius;
    if(!object.owner)placeObject(object,arena.boxes);
  }
}
function restore(){
  const rows=(page===2?renderGroups:page===4?mapGroups:null)?.flatMap(group=>group[1])??currentRows();
  for(const [,key] of rows) if(typeof key==='string') settings[key]=defaults[key];
  if(page===6){saveStepVolume();locomotion.reset();}
  if(page===0){saveVrTravel();resetPlayer();}
  if(page===1){syncHitboxes();resetObjects();}
  if(page===3)clearSpawnBank();
  if(page===2){liveLevel=settings.quality;persistScreenRendering();}
  applyVisual();
}
function button(text,action){
  const b=document.createElement('button');b.textContent=text;
  b.onclick=()=>{action();desktopMenu();hudDirty=true;};return b;
}
function toggleLabel(key){return key==='preciseHitboxes'?(settings[key]?'High':'Low'):(settings[key]?'Actif':'Coupé');}
function settingValue(key){
  if(key==='vrTravel')return travelModes[settings.vrTravel-1];
  if(key==='vrTravelSpeed')return travelSpeed(settings.vrTravelSpeed).toLocaleString('fr-FR')+' m/s';
  if(key==='mirrorQuality')return ['Coupé','Éco','Fin'][settings[key]-1];
  if(key==='debugRange')return (settings[key]*5)+' m';
  if(key==='debugBudget')return (settings[key]*1000)+' segments';
  if(key==='debugSpeed')return spectator.role?'×1 en ligne':'×'+debugSpeeds[settings.debugSpeed-1];
  if(key==='stepVolume'||key==='ambienceVolume')return settings[key]+'/10';
  if(key==='viewFov')return settings.viewFov+'°';
  if(key==='vrFov')return settings.vrFov===100?'Natif':settings.vrFov+' %';
  if(key==='mapTexture')return settings[key]===1?'Aucune':texturePresets[settings[key]-2];
  if(key==='terrainResolution')return [8,16,32,48][settings[key]-1]+'²';
  if(key==='shaderMode')return shaderNames[settings.shaderMode-1];
  if(key==='shadowQuality'||key==='lightQuality'){
    const chosen=settings[key],active=key==='shadowQuality'?shadowLevel():lightLevel();
    return active===chosen?chosen+'/10':chosen+'/10 · '+active+(settings.auto?' auto':' mobile');
  }
  if(key==='timeOfDay')return ['Jour','Coucher de soleil','Nuit'][spectator.remoteLight??settings.timeOfDay-1]; if(key==='mapMode')return mapToolNames[settings.mapMode-1]; if(key==='mapShape')return mapShapeNames[settings.mapShape-1]; if(key==='mapSurface')return mapSurfaceNames[settings.mapSurface-1]; if(key==='mapMaterial')return mapMaterials[settings.mapMaterial-1]; if(key==='mapTurn')return (settings.mapTurn-1)*45+'°'; if(key==='toolMode')return toolModes[settings.toolMode-1]; if(key==='preset')return Object.keys(visualPresets)[settings.preset-1]; return key==="texturePower"?[2**(settings[key]-1),2**(settings[key]-1)].join("×"):settings[key];}
function menuGroups(){return page===2?renderGroups:page===3?spawnGroups:mapGroups;}
function currentGroup(){return page===2?renderPage:page===3?spawnPage:mapPage;}
function selectGroup(index){
  if(page===2)renderPage=index;
  else if(page===3)spawnPage=index;
  else mapPage=index;
  vrRowsPage=0;
  hudDirty=true;
}
function actionLabel(key){
  if(key===previewLeftHaptic||key===previewRightHaptic)return 'Tester';
  if(key===captureReport)return 'Capturer';
  if(key===previewStep)return 'Écouter';
  if(key===clearObjects||key===clearSpawnBank)return 'Vider';
  if(key===resetPlayer||key===requestResetObjects)return 'Réinitialiser';
  return page===3?'Créer':'Appliquer';
}
// Le navigateur et le panneau VR drawPanel() lisent les mêmes sections et réglages.
function desktopMenu(){
  title.textContent=sections[page][0];
  desktopTabs.forEach((tab,index)=>tab.setAttribute('aria-pressed',String(index===page)));
  desktop.replaceChildren();
  onlinePanel.hidden=page!==5;
  document.querySelector('#restore').hidden=page===5;
  if(page===5)return;
  if(page>=2&&page<=4){
    const groups=document.createElement('nav');
    groups.setAttribute('aria-label','Catégories');
    menuGroups().forEach(([label],index)=>{
      const tab=button(label,()=>selectGroup(index));
      tab.setAttribute('aria-pressed',String(currentGroup()===index));groups.append(tab);
    });
    desktop.append(groups);
  }
  if(page===6){
    const legend=document.createElement('small');
    legend.textContent='Cyan : prise · Vert : paume · Jaune : hitboxes · Rose : collisions invisibles · Orange : normales · Bleu : vitesse · Rouge : gravité · Crème : déplacement';
    desktop.append(legend);
  }
  if(page===0){
    const help=document.createElement('small');
    help.textContent=travelHelp[settings.vrTravel-1];
    desktop.append(help);
  }
  for(const [name,key] of currentRows()){
    const row=document.createElement('div');row.className='setting';row.append(name);
    if(key==='vrTravel'||key==='vrTravelSpeed')row.dataset.setting=key;
    const controls=document.createElement('span');
    if(typeof key==='function') controls.append(button(actionLabel(key),key));
    else if(typeof settings[key]==='boolean') controls.append(button(toggleLabel(key),()=>change(key,1)));
    else controls.append(button('−',()=>change(key,-1)),document.createTextNode(' '+settingValue(key)+' '),button('+',()=>change(key,1)));
    row.append(controls);desktop.append(row);
  }
}
const desktopTabs=document.querySelectorAll('[data-page]');
const onlinePanel=document.querySelector('#cloud-access');
desktopTabs.forEach((b,i)=>b.onclick=()=>{selectPage(i);desktopMenu();});
document.querySelector('#restore').onclick=()=>{restore();desktopMenu();};
desktopMenu();
function display(w,h,width,height,parent){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  const mesh=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,toneMapped:false}));
  parent.add(mesh);mesh.renderOrder=5;return {ctx,texture,mesh,w,h};
}
const panel=display(640,652,.98,.98*652/640,scene);
panel.mesh.visible=false;
panel.mesh.material.depthTest=true;
panel.mesh.renderOrder=12;
const panelHover=new T.Mesh(new T.PlaneGeometry(1,1),
  new T.MeshBasicMaterial({color:'#c6ffed',transparent:true,opacity:.22,depthTest:true,depthWrite:false,toneMapped:false}));
panelHover.position.z=.002;panelHover.renderOrder=13;panelHover.visible=false;
panel.mesh.add(panelHover);
const wrist=display(416,84,.32,.065,scene);
wrist.mesh.visible=false;
const reflectionView=new T.PerspectiveCamera(75,1,.07,20);
const mirrorFace=new Reflector(new T.PlaneGeometry(1.7,1.95),{
  color:0xf4f6ff,textureWidth:mobileScreen?128:256,textureHeight:mobileScreen?128:256,clipBias:.004,multisample:0,
});
const mirrorNormal=new T.Vector3(),toMirror=new T.Vector3(),mirrorForward=new T.Vector3();
const mirrorPosition=new T.Vector3(),mirrorRotation=new T.Quaternion(),mirrorOffset=new T.Vector3();
const defaultMirrorRotation=new T.Quaternion().setFromAxisAngle(up,Math.PI);
const defaultMirrorPosition=new T.Vector3(labMirror.x,labMirror.y,labMirror.z);
mirrorFace.position.set(labMirror.x,labMirror.y,labMirror.z);
mirrorFace.rotation.y=Math.PI;
scene.add(mirrorFace);
const mirrorBacking=new T.Mesh(new T.BoxGeometry(1.8,2.03,.10),new T.MeshLambertMaterial({color:'#344650'}));
mirrorBacking.userData.editorAssetId='lab-mirror';
mirrorBacking.position.copy(mirrorFace.position).z+=.064;
scene.add(mirrorBacking);
const renderReflection=mirrorFace.onBeforeRender.bind(mirrorFace);
mirrorFace.onBeforeRender=()=>{};
mirrorFace.visible=false;
const renderWaterReflection=createWaterReflection(renderer,scene,mirrorFace);
let lastMirrorRender=-Infinity;
let mirrorSource=null,mirrorResolution=0,mirrorCpuMs=0;
// Le miroir ne redessine la scène que s’il est proche, visible et hors de son délai de mise à jour.
function updateMirror(now,pose){
  mirrorCpuMs=0;
  mirrorFace.visible=false;
  if(!settings.reflections||settings.mirrorQuality===1||renderer.xr.isPresenting&&settings.auto&&liveLevel<=3){lastMirrorRender=-Infinity;return;}
  reflectionView.position.copy(worldHead);
  if(pose){
    const q=pose.transform.orientation;
    reflectionView.quaternion.set(q.x,q.y,q.z,q.w).premultiply(headRotation.setFromAxisAngle(up,yaw));
  }else camera.getWorldQuaternion(reflectionView.quaternion);
  mirrorForward.set(0,0,-1).applyQuaternion(reflectionView.quaternion);
  let source=null,bestDistance=3;
  function consider(candidate,position,rotation){
    toMirror.subVectors(position,worldHead);
    const distance=toMirror.length();
    mirrorNormal.set(0,0,1).applyQuaternion(rotation);
    if(distance>=bestDistance||toMirror.dot(mirrorNormal)>=-.15||toMirror.dot(mirrorForward)<=.66*distance)return;
    source=candidate;bestDistance=distance;
    mirrorFace.position.copy(position);mirrorFace.quaternion.copy(rotation);
  }
  if(maps.usesBuiltInMirror)consider(mirrorBacking,defaultMirrorPosition,defaultMirrorRotation);
  for(const {mesh} of maps.mirrors()){
    const {mirrorSize}=mesh.userData;
    mirrorRotation.copy(mesh.quaternion);
    mirrorPosition.copy(mesh.position).add(mirrorOffset.set(0,0,mirrorSize.d/2+.002).applyQuaternion(mirrorRotation));
    consider(mesh,mirrorPosition,mirrorRotation);
  }
  if(!source){lastMirrorRender=-Infinity;return;}
  const {w,h}=source.userData.mirrorSize??{w:1.7,h:1.95};
  mirrorFace.scale.set(w/1.7,h/1.95,1);
  mirrorFace.visible=true;
  if(mirrorSource!==source){mirrorSource=source;lastMirrorRender=-Infinity;}
  const quality=settings.mirrorQuality;
  const resolution=quality===3?(mobileScreen||renderer.xr.isPresenting?256:768):128;
  if(mirrorResolution!==resolution){mirrorFace.getRenderTarget().setSize(resolution,resolution);mirrorResolution=resolution;lastMirrorRender=-Infinity;}
  if(now-lastMirrorRender<(quality===3?45:110))return;
  lastMirrorRender=now;
  reflectionView.updateMatrixWorld(true);mirrorFace.updateMatrixWorld(true);
  avatarHead.visible=settings.body&&!pcAvatar?.root.visible&&!sculptedAvatar?.root.visible;
  const prevFp=sculptedAvatar?.root.visible;
  if(sculptedAvatar&&settings.body)sculptedAvatar.setFirstPerson(false);
  const started=performance.now();
  try{renderReflection(renderer,scene,reflectionView);}finally{
    avatarHead.visible=false;
    if(sculptedAvatar&&prevFp&&renderer.xr.isPresenting)sculptedAvatar.setFirstPerson(true);
  }
  mirrorCpuMs=performance.now()-started;
}
const ray=new T.Raycaster(), raySource=new T.Vector3(), forward=new T.Vector3();
const fixtureTouchPoint=new T.Vector3(), fixtureKeyPoint=new T.Vector3();
let fixtureAim=null, toolLook=null, mapLook=null;
const beforeFixtures=new Set(scene.children);
const fixtures=addLabFixtures(scene,arena.boxes,{
  spawn:requestSpawn,clear:clearSpawnBank,resetPlayer,resetObjects:requestResetObjects,
  quality:()=>liveLevel+'/10',
  resolution:()=>settings.resolution+'/10 · relancer VR',
  textureSize:()=>settingValue('texturePower'),
  qualityNext:()=>{if(settings.quality>=10)settings.quality=0;change('quality',1);},
  resolutionNext:()=>{if(settings.resolution>=10)settings.resolution=0;change('resolution',1);},
  textureNext:()=>{if(settings.texturePower>=12)settings.texturePower=0;change('texturePower',1);},
  hitbox:()=>change('preciseHitboxes',1), movement:()=>change('movement',1),
});
const mapToolNames=['Poser','Déplacer','Supprimer','Peindre','Monter','Creuser','Lisser','Aplanir','Appliquer le bruit'];
const mapShapeNames=['Bloc','Rampe','Mur','Dalle','Terrain'];
const mapSurfaceNames=['Normale','Glace','Caoutchouc','Lune'];
// Map-created objects use the same object physics as props spawned from the menu.
const placedModelTypes=new Map();
function spawnPlacedModels(){
  for(const piece of maps.placedModels()){
    const key=JSON.stringify([piece.model,piece.w,piece.h,piece.d,piece.gravity,piece.bounce,piece.modelTextureScale]);
    const builtin=piece.sceneryId==='blackwater-pickup'&&!piece.modelTextureScale?spawnAssetIds.indexOf(piece.model.assetId):-1;
    let type=builtin>=0?builtin:placedModelTypes.get(key);
    if(type===undefined){
      const dimensions=new T.Vector3(piece.w,piece.h,piece.d);
      const geo=createModelUnitGeometry(piece.model,dimensions,piece.modelTextureScale);
      geo.scale(piece.w,piece.h,piece.d);
      const collisionGeo=modelCollisionGeometry(piece.model,dimensions);
      const maxAxis=Math.max(piece.w,piece.h,piece.d),minAxis=Math.min(piece.w,piece.h,piece.d);
      const sphere=piece.model.hitbox?.mode==='auto'&&piece.model.hitbox?.shape==='sphere'&&maxAxis>0&&maxAxis-minAxis<=maxAxis*.05?maxAxis/2:0;
      const shape=colliderFor(collisionGeo,sphere);
      let lowShape=shape;
      if(!sphere&&shape.edges.length>6){
        collisionGeo.computeBoundingBox();
        const box=collisionGeo.boundingBox;
        if(box&&box.getCenter(new T.Vector3()).lengthSq()<1e-4){
          lowShape=boxCollider(box.getSize(new T.Vector3()).multiplyScalar(.5));
        }
      }
      collisionGeo.dispose();
      type=firstPlacedModelType+placedModelTypes.size;
      objectSpecs[type]={
        id:piece.model.id,name:piece.model.name,geo,material:createModelMaterial(piece.model,piece.modelTextureScale),
        shape,lowShape,
        assetId:piece.model.assetId??null,
        physics:modelPhysics({physics:{gravity:piece.gravity,bounce:piece.bounce}}),
        properties:{...piece.model.properties,grabbable:piece.model.properties.grabbable!==false},
        mass:T.MathUtils.clamp(piece.w*piece.h*piece.d*9,.18,12)
      };
      placedModelTypes.set(key,type);
    }
    const body=spawnObject(type,new T.Vector3(piece.x,piece.y,piece.z),null,true);
    if(body){
      body.mesh.rotation.set(T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ');
      body.mesh.updateMatrixWorld(true);
      body.start.copy(body.mesh.position);body.startRotation.copy(body.mesh.quaternion);
    }
  }
}
const entityVisuals=createEntityVisuals(scene);
let activeEntityDefinitions,entityAuthority,pendingCreatureCapture=null,larryResetAt=0,lastCaptureEntityId=null,borderDeathTimer=0,creatureCameraEffect=null;
let horrorCtrl=null,horrorEnvRef=null,horrorCfgRef=null,horrorSigRef=null,horrorBaseBg=null,horrorBaseEnvIntensity=null,horrorBaseDiskVisible=null;
const horrorBgColor=new T.Color();
const horrorVignette=document.createElement('div');
horrorVignette.setAttribute('aria-hidden','true');
horrorVignette.style.position='fixed';
horrorVignette.style.inset='0';
horrorVignette.style.pointerEvents='none';
horrorVignette.style.zIndex='1';
horrorVignette.style.opacity='0';
horrorVignette.style.display='none';
horrorVignette.style.background='radial-gradient(circle at center, rgba(120,0,8,0) 42%, rgba(110,4,10,0.82) 100%)';
document.body.appendChild(horrorVignette);
const teleportFade=document.createElement('div');
teleportFade.setAttribute('aria-hidden','true');
teleportFade.style.position='fixed';
teleportFade.style.inset='0';
teleportFade.style.pointerEvents='none';
teleportFade.style.zIndex='40';
teleportFade.style.background='#000';
teleportFade.style.opacity='0';
teleportFade.style.display='none';
document.body.appendChild(teleportFade);
let pendingSnapSkyZone=false;
let zoneOnlyState=null;
const zoneBgColor=new T.Color(),zoneFogTarget=new T.Color(),zoneBaseBgColor=new T.Color();
const horrorVhs=document.createElement('div');
horrorVhs.setAttribute('aria-hidden','true');
horrorVhs.style.position='fixed';
horrorVhs.style.inset='0';
horrorVhs.style.pointerEvents='none';
horrorVhs.style.zIndex='1';
horrorVhs.style.opacity='0';
horrorVhs.style.display='none';
horrorVhs.style.backgroundImage='repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 1px, rgba(255,255,255,0.03) 2px, rgba(0,0,0,0) 3px)';
document.body.appendChild(horrorVhs);
const horrorGrainOverlay=document.createElement('div');
horrorGrainOverlay.setAttribute('aria-hidden','true');
horrorGrainOverlay.style.position='fixed';
horrorGrainOverlay.style.inset='-32px';
horrorGrainOverlay.style.pointerEvents='none';
horrorGrainOverlay.style.zIndex='1';
horrorGrainOverlay.style.opacity='0';
horrorGrainOverlay.style.display='none';
horrorGrainOverlay.style.mixBlendMode='overlay';
horrorGrainOverlay.style.backgroundRepeat='repeat';
horrorGrainOverlay.style.backgroundSize='128px 128px';
horrorGrainOverlay.style.willChange='transform, opacity';
horrorGrainOverlay.style.transform='translate3d(0,0,0)';
(()=>{
  const c=document.createElement('canvas');
  c.width=128;c.height=128;
  const ctx=c.getContext?.('2d');
  if(!ctx)return;
  const img=ctx.createImageData(128,128);
  const d=img.data;
  for(let i=0;i<d.length;i+=4){
    const r=Math.random();
    if(r>0.88){
      d[i]=220+Math.floor(Math.random()*36);
      d[i+1]=120+Math.floor(Math.random()*65);
      d[i+2]=120+Math.floor(Math.random()*65);
      d[i+3]=210+Math.floor(Math.random()*46);
    }else{
      const v=Math.floor(Math.random()*256);
      const tint=v>136?18:0;
      d[i]=Math.min(255,v+tint);
      d[i+1]=Math.max(0,v-6);
      d[i+2]=Math.max(0,v-10);
      d[i+3]=180+Math.floor(Math.random()*76);
    }
  }
  ctx.putImageData(img,0,0);
  horrorGrainOverlay.style.backgroundImage=`url("${c.toDataURL('image/png')}")`;
})();
document.body.appendChild(horrorGrainOverlay);
let lastHorrorGrainAt=0;
let lastHorrorFilter='';
function resetHorrorAtmosphere(){
  const [atmoAmbient,atmoSun,,atmoDisk]=arena.lighting;
  if(horrorBaseBg!==null)scene.background=horrorBaseBg;
  if(horrorBaseEnvIntensity!==null)scene.environmentIntensity=horrorBaseEnvIntensity;
  if(horrorBaseDiskVisible!==null&&atmoDisk){
    atmoDisk.visible=horrorBaseDiskVisible;
    if(atmoDisk.material)atmoDisk.material.opacity=1;
  }
  if(horrorEnvRef){
    if(atmoAmbient)atmoAmbient.intensity=horrorEnvRef.ambientPower;
    if(atmoSun)atmoSun.intensity=horrorEnvRef.sunPower;
    if(scene.fog&&horrorEnvRef.fog){
      scene.fog.color.set(horrorEnvRef.fogColor);
      scene.fog.near=horrorEnvRef.fogNear;
      scene.fog.far=horrorEnvRef.fogFar;
    }
  }
  horrorCtrl=null;horrorEnvRef=null;horrorCfgRef=null;horrorSigRef=null;
  horrorBaseBg=null;horrorBaseEnvIntensity=null;horrorBaseDiskVisible=null;
  horrorVignette.style.opacity='0';
  horrorVignette.style.display='none';
  horrorVhs.style.opacity='0';
  horrorVhs.style.display='none';
  horrorGrainOverlay.style.opacity='0';
  horrorGrainOverlay.style.display='none';
  horrorGrainOverlay.style.transform='translate3d(0,0,0)';
  horrorGrainOverlay.style.backgroundPosition='0 0';
  lastHorrorGrainAt=0;
  if(lastHorrorFilter){renderer.domElement.style.filter='';lastHorrorFilter='';}
  heldItems.setLightScale?.(1);
}
const queuedEntityEffects=[],reactionPush=new T.Vector3(),reactionCamera=new T.Quaternion();
const creatureSimulation=createEntitySimulation((player,entity)=>{if(player.id!==0&&entity.definition.hostKiller)showGameHint('Joueur attrapé');if(player.id===0)pendingCreatureCapture={
  id:entity.id,x:entity.x,y:entity.y,z:entity.z,yaw:entity.yaw,reactionRule:entity.reactionRule,
};});
const localCreaturePlayer={id:0,x:0,y:0,z:0};
  maps=connectMaps({scene,arena,boot,isImmersive:()=>renderer.xr.isPresenting,
    textureAnisotropy:()=>Math.min(renderer.capabilities.getMaxAnisotropy(),
      renderer.xr.isPresenting||mobileScreen?liveLevel>=7?4:2:liveLevel>=8?16:liveLevel>=4?8:4),
    onReset:(angle,roomArrival)=>{
  const trackingYaw=bodyYaw-yaw;
  cancelSphereBenchmark('carte changée');
  sphereBenchPair=[];
  clearObjects();spectator.clearMapReplicas();
  for(const index of placedModelTypes.values()){
    const spec=objectSpecs[index];
    spec.geo.dispose();disposeModelMaterial(spec.material);
    delete objectSpecs[index];
  }
  placedModelTypes.clear();
  resetPlayer();yaw=T.MathUtils.degToRad(angle);
  if(maps.builtIn)spawnSamples();
  if(maps.exercise==='boules'){
    settings.objects=true;
    for(const [type,x] of [[5,-.84],[1,.72]]){
      const centerY=objectSpecs[type].shape.radius+.003;
      const ball=spawnObject(type,new T.Vector3(x,centerY,0),null,true);
      if(ball)sphereBenchPair.push(ball);
    }
    diagnostics.record('sphere-test-ready',{objects:2});
  }
  spawnPlacedModels();
  if(roomArrival){
    positionAtArrival(roomArrival,trackingYaw);
    if(roomArrival.transition==='fade')animateWorldFade(1,0,220);
  }
  syncActiveMapLinks();
},onVisual:applyVisual,
  getLevel:()=>liveLevel,lowTerrainDetail:()=>renderer.xr.isPresenting&&liveLevel<=3&&!settings.mapEdit,defaultObjects:[...arena.builtObjects,...scene.children.filter(n=>!beforeFixtures.has(n)),mirrorBacking],
});
const spectator=addSpectator({scene,localColor:avatarColor,currentMap:()=>maps.signature||'arena-r25-'+arena.hillSeed,
  seedArena:seed=>arena.setHillSeed(seed),
  acceptPhoto:receivePhonePhoto,onReplicaRemove:mesh=>phoneUI.remove(mesh),
  onEntityCapture:entity=>{pendingCreatureCapture=entity;},
  onRoomMap:(value,expected,active,progress,signal)=>maps.loadRoomMap(value,(candidate,preparedSignature)=>{
    const signature=candidate?preparedSignature:'arena-r25-'+arena.hillSeed;
    return active()&&mapCode(signature)===expected;
  },progress,signal),
  roomMapIdentity:()=>maps.roomMapId,
  onRoomCore:(value,expected,active)=>maps.loadRoomCore(value,expected,active),
  onRoomImage:(index,source,expected)=>maps.loadRoomImage(index,source,expected),
  restoreRoomMap:()=>maps.leaveRoomMap(),
  exportRoomMap:()=>maps.save(),
  hingeSnapshot:()=>maps.hingeSnapshot(),
  applyHinges:(states,initial)=>maps.receiveHinges(states,initial),
  roomMapSource:forRoom=>maps.roomMapSource(forRoom),
  makeReplica:type=>{
    const mesh=makePropMesh(type,true);
    if(mesh)grade(mesh.material);
    return mesh;
  },
  onAction:handleNetworkAction,
  onStatus:()=>{if(page===5)hudDirty=true;},
  onShot:shot=>blaster.receiveShot(shot,spectator.role==='vr'),
  applyLight:mode=>{arena.setTimeOfDay(mode??settings.timeOfDay-1);hudDirty=true;if(!renderer.xr.isPresenting)desktopMenu();},
});
function saveVRModel(asHead){
  const pieces=maps.modelPieces();
  if(!pieces.length||pieces.length>modelLimits.parts){
    showGameHint('Compose un modèle de 1 à '+modelLimits.parts+' pièces dans l’atelier.');return;
  }
  const pack=readModelPack(localStorage);
  if(pack.models.length>=modelLimits.models){showGameHint('La collection de modèles est pleine.');return;}
  const min=new T.Vector3(Infinity,Infinity,Infinity),max=new T.Vector3(-Infinity,-Infinity,-Infinity);
  for(const p of pieces){min.min(new T.Vector3(p.x-p.w/2,p.y-p.h/2,p.z-p.d/2));max.max(new T.Vector3(p.x+p.w/2,p.y+p.h/2,p.z+p.d/2));}
  const center=min.clone().lerp(max,.5);
  const ratio=Math.min(1,3/Math.max(max.x-min.x,max.y-min.y,max.z-min.z));
  const id='custom-model-vr-'+Date.now().toString(36);
  const model={id,name:'Modèle VR '+(pack.models.length+1),inGame:!asHead,properties:{
    grabbable:settings.modelGrab,frozen:settings.modelFrozen,collidable:settings.modelCollidable,supportWhileHeld:settings.modelSupport,
  },hitbox:{mode:'auto',shape:'convex',precision:48},parts:pieces.map(p=>({shape:'box',name:p.name,position:[(p.x-center.x)*ratio,(p.y-center.y)*ratio,(p.z-center.z)*ratio],
    rotation:[p.pitch,p.yaw,0],scale:[p.w*ratio,p.h*ratio,p.d*ratio],color:p.color==='#ffffff'?materialColors[p.material]:p.color,
    surface:'plain'}))};
  pack.models.push(model);
  if(asHead)pack.avatarId=id;
  try{
    localStorage.setItem(modelStorageKey,JSON.stringify(normalizeModelPack(pack)));
    showGameHint('Modèle sauvegardé. Recharge le jeu pour l’utiliser.');
  }catch{showGameHint('Le navigateur ne peut pas enregistrer ce modèle.');}
}
const paintedTextureCache=new Map();
function mapPiece(){
  const dims=[
    {name:'Bloc',w:1.25,h:.55,d:1.25},{name:'Rampe',w:1.75,h:.32,d:2.3,pitch:18},
    {name:'Mur',w:1.75,h:2.2,d:.38},{name:'Dalle',w:2.1,h:.25,d:2.1},{name:'Terrain',w:12,h:.12,d:12},
  ][settings.mapShape-1];
  const terrain=normalizeTerrain({detail:[8,16,32,48][settings.terrainResolution-1],
    amplitude:(settings.terrainAmplitude-1)*.34,frequency:.05+settings.terrainFrequency*.025,
    seed:settings.terrainSeed,grass:(settings.terrainGrass-1)/9,shrub:(settings.terrainShrub-1)/9});
  const textureIndex=settings.mapTexture-2;
  if(textureIndex>=0&&!paintedTextureCache.has(textureIndex))
    paintedTextureCache.set(textureIndex,seamlessTexture(textureIndex).toDataURL('image/webp',.83));
  return makePiece({...dims,material:settings.mapMaterial-1,yaw:settings.mapShape===5?0:(settings.mapTurn-1)*45,
    ...surfacePresets[Object.keys(surfacePresets)[settings.mapSurface-1]],
    texture:paintedTextureCache.get(textureIndex)??null,
    terrain:settings.mapShape===5||settings.mapMode===9?terrain:null,
    brushRadius:.5+settings.brushRadius*.5,brushStrength:settings.brushStrength*.15});
}
function aimMap(frame,space,{source,click}){
  const pose=frame.getPose(source.targetRaySpace,space);
  if(!pose)return;
  const p=pose.transform.position,q=pose.transform.orientation;
  raySource.set(p.x,p.y-drop,p.z).applyAxisAngle(up,yaw).add(rig.position);
  spin.set(q.x,q.y,q.z,q.w);
  forward.set(0,0,-1).applyQuaternion(spin).applyAxisAngle(up,yaw);
  maps.edit(raySource,forward,click,{mode:settings.mapMode,piece:mapPiece(),head:worldHead,feet:rig.position.y});
  if(click)hudDirty=true;
}
function touchFixture(hand){
  if(!maps.builtIn||!hand.valid||hand.held||hand.remoteHeld||menu)return;
  let touched=null;
  for(const key of fixtures.targets){
    key.getWorldPosition(fixtureKeyPoint);
    if(hand.mesh.position.distanceToSquared(fixtureKeyPoint)>.11**2)continue;
    key.worldToLocal(fixtureTouchPoint.copy(hand.mesh.position));
    if(Math.abs(fixtureTouchPoint.x)<key.userData.touchWidth*.5+.025&&Math.abs(fixtureTouchPoint.y)<.095&&Math.abs(fixtureTouchPoint.z)<.046){touched=key;break;}
  }
  if(touched&&hand.lastFixture!==touched)touched.userData.action();
  hand.lastFixture=touched;
}
function fixtureRay(origin,direction,activate){
  if(!maps.builtIn)return;
  ray.set(origin,direction);
  ray.far=5.5;
  const hits=ray.intersectObjects(fixtures.targets,false);
  ray.far=Infinity;
  const hit=hits[0];
  if(!hit)return;
  cursor.visible=true;cursor.position.copy(hit.point).addScaledVector(direction,-.012);
  if(!activate)return;
  if(hit.object.userData.action)hit.object.userData.action(hit.uv);
  desktopMenu();
}

const toolDirection=new T.Vector3(),toolRotation=new T.Quaternion();
const toolVisual=createToolVisual(scene);
const blaster=createBlasterSystem({scene,rig,camera,arena,objects,spectator});
const tool=toolVisual.mesh;
const toolEnd=new T.Vector3(),toolRotationWorld=new T.Quaternion(),toolOrigin=new T.Vector3();
const toolState={mode:0,position:toolOrigin,quaternion:toolRotationWorld,end:toolEnd};
const toolObstruction=new T.Vector3(),toolNormal=new T.Vector3();
const toolColors=['#f47655','#73c8ff','#89ebad','#ffcd69','#c895ff','#fff6df','#242b36'];
const toolStyles=['Mat','Brillant','Transparent','Lumineux'];
const toolPosition=new T.Vector3();
const desktopHand={position:toolOrigin,quaternion:toolRotationWorld,pressure:[.1,.66,.08]};
const heldPosition=new T.Vector3(),heldRotation=new T.Quaternion();
function releaseFlat(launch){
  const body=desktopActor.held;
  if(!body)return;
  release(desktopActor,launch);
}
function requestObjectChange(typeId,local){
  if(spectator.role==='pc'){showGameHint('Rejoins le salon en joueur pour modifier les objets.');return;}
  if(!spectator.guestActive){local();return;}
  if(!spectator.sendAction({type:'world',mode:3,typeId}))showGameHint('Attends la connexion à l’hôte.');
}
function clearSpawnBank(){requestObjectChange(0,clearObjects);}
function requestResetObjects(){requestObjectChange(1,resetObjects);}
function canRunSphereBenchmark(){
  return maps.exercise==='boules'&&!spectator.role&&settings.objects&&objects.length===2&&
    sphereBenchPair.length===2&&sphereBenchPair.every(ball=>objects.includes(ball)&&!ball.owner&&!ball.frozen);
}
function startSphereBenchmark(){
  if(sphereBenchmark.active)return;
  if(!canRunSphereBenchmark()){
    showGameHint('Charge le banc en solo avec les deux boules libres.');
    return;
  }
  for(const ball of sphereBenchPair)restoreObject(ball);
  const mode=renderer.xr.isPresenting?'VR':'PC';
  sphereBenchmark.start(mode,{auto:settings.auto,quality:liveLevel,preciseHitboxes:settings.preciseHitboxes,
    gravity:settings.gravity,bounce:settings.bounce,refreshHz:renderer.xr.getSession()?.frameRate??null});
  diagnostics.record('sphere-benchmark-start',{mode});
  if(mode==='VR')menu=false;
  showGameHint('Mesure en cours · laisse les boules libres.');
}
function cancelSphereBenchmark(reason,notify=false){
  if(!sphereBenchmark.cancel(reason))return;
  diagnostics.record('sphere-benchmark-cancelled',{reason});
  if(notify)showGameHint('Mesure arrêtée · '+reason);
}
function sampleSphereBenchmark(frame){
  if(!sphereBenchmark.active)return;
  if(frame.mode!==sphereBenchmark.mode||!canRunSphereBenchmark()){
    cancelSphereBenchmark('boules ou mode de jeu modifiés',true);
    return;
  }
  const status=sphereBenchmark.sample(frame);
  if(status==='drop'){
    const [large,small]=sphereBenchPair;
    restoreObject(large);
    restoreObject(small);
    small.mesh.position.copy(large.mesh.position);
    small.mesh.position.x+=.028;
    small.mesh.position.y+=large.radius+small.radius+.32;
    small.mesh.updateMatrixWorld(true);
    small.beforePhysics?.copy(small.mesh.position);
  }else if(status==='complete'){
    const result=sphereBenchmark.snapshot(frame.mode);
    diagnostics.record('sphere-benchmark-completed',{mode:frame.mode,drops:result.drops});
    saveReport(frame.mode,true);
    showGameHint('Mesure terminée · '+result.baseline.fps+' / '+result.collision.fps+' FPS · JSON prêt');
  }
}
function requestSpawn(index,origin=null){
  settings.objects=true;
  if(index>=workshopTypeBase&&spectator.role){showGameHint('Intègre ce modèle à la carte pour le partager dans le salon.');return;}
  if(spectator.role==='pc'){showGameHint('Commence par rejoindre le salon en joueur.');return;}
  if(spectator.guestActive){
    if(!spectator.sendAction({type:'spawn',typeId:index}))showGameHint('Attends la connexion à l’hôte.');
  }else spawnObject(index,origin);
}
function handleNetworkAction(action,peer){
  if(!peer)return;
  if(action.type==='hinge'){maps.receiveHingeRequest(action.objectId,spawnOrigin.copy(peer));return;}
  if(action.type==='world'){
    if(action.mode===1){settings.timeOfDay=action.typeId+1;applyVisual();}
    else if(action.mode===3)[clearObjects,resetObjects][action.typeId]?.();
    return;
  }
  if(action.type==='spawn'){
    if(spawnTypes.includes(action.typeId)){settings.objects=true;spawnObject(action.typeId,null,peer);}
    return;
  }
  const body=objects.find(o=>o.netId===action.objectId);
  if(!body)return;
  if(action.type==='item'){
    if(body.owner?.peerId===peer.id&&body.owner.hand&&!body.toolHold){
      applyItemAction(body,action.mode,peer,performance.now(),peer.avatar?.head);
    }
    return;
  }
  const hand=action.hand??0,actorId=peer.id*3+hand;
  const mode=action.type==='hold'?1:action.mode;
  let actor=remoteActors.get(actorId);
  if(!actor&&mode===1){
    actor={peerId:peer.id,hand,held:null,controllerRotation:new T.Quaternion()};
    remoteActors.set(actorId,actor);
  }
  if(action.type==='release'){
    if(actor?.held===body){
      const motion=hand?spectator.handMotion(peer.id,hand-1):null;
      if(motion)body.velocity.copy(motion);
      release(actor,true);
    }
    return;
  }
  if(!settings.objects||mode===1&&actor.held)return;
  const handPose=hand?peer.avatar?.hands[hand-1]:null;
  if(hand&&!handPose)return;
  const origin=spawnOrigin.copy(handPose?.position??(action.type==='tool'?peer.avatar?.tool?.position:null)??peer);
  const distance=hand?distanceToObject(origin,body):origin.distanceTo(body.mesh.position);
  if(distance>(hand ? .42 : 10))return;
  const clearDistance=Math.max(0,distanceToObject(origin,body)-.015);
  spawnDirection.subVectors(body.mesh.position,origin).normalize();
  if(clearDistance>.035&&handContact(origin,toolObstruction.copy(origin).addScaledVector(spawnDirection,clearDistance),
    .006,activeBoxes,spawnHit,spawnNormal))return;
  if(actor){
    const rotation=handPose?.quaternion??peer.avatar?.tool?.quaternion??peer.avatar?.head;
    if(rotation)actor.controllerRotation.copy(rotation);
  }
  manipulateBody(body,mode,actor,T.MathUtils.clamp(distance,1.1,5));
  if(hand&&actor?.held===body){
    body.toolHold=false;
    inverseGrip.copy(actor.controllerRotation).invert();
    body.offset.copy(body.mesh.position).sub(origin).applyQuaternion(inverseGrip);
  }
}
function updateHeldBodies(dt){
  if(renderer.xr.isPresenting){
    for(const hand of hands)if(hand.valid&&hand.held){
      driveHeldObject(hand.held,hand.mesh.position,hand.aimDirection,hand.controllerRotation,dt);
    }
  }
  for(const [id,actor] of remoteActors){
    const peer=spectator.getPeer(actor.peerId);
    const handPose=actor.hand?peer?.avatar?.hands[actor.hand-1]:null;
    if(!peer||actor.hand&&!handPose){release(actor,false);remoteActors.delete(id);continue;}
    const body=actor.held;
    if(!body)continue;
    const aim=handPose?.quaternion??peer.avatar?.tool?.quaternion??peer.avatar?.head;
    if(aim)actor.controllerRotation.copy(aim);
    spawnOrigin.copy(handPose?.position??peer.avatar?.tool?.position??peer);
    actor.position??=spawnOrigin.clone();
    if(actor.position.distanceToSquared(spawnOrigin)>2.25)actor.position.copy(spawnOrigin);
    else actor.position.lerp(spawnOrigin,1-Math.exp(-dt*24));
    spawnDirection.set(0,0,-1).applyQuaternion(actor.controllerRotation);
    driveHeldObject(body,actor.position,spawnDirection,actor.controllerRotation,dt);
  }
  const body=desktopActor.held;
  if(body){
    camera.getWorldPosition(toolPosition);camera.getWorldDirection(toolDirection);
    camera.getWorldQuaternion(toolRotationWorld);
    driveHeldObject(body,toolPosition,toolDirection,toolRotationWorld,dt);
  }
}
// Les objets tenus en VR, sur PC et par un pair passent par le même balayage cinématique.
function driveHeldObject(body,origin,direction,rotation,dt){
  if(body.toolHold)heldPosition.copy(origin).addScaledVector(direction,body.toolDistance);
  else heldPosition.copy(body.offset).applyQuaternion(rotation).add(origin);
  heldRotation.multiplyQuaternions(rotation,body.relativeRotation);
  moveKinematic(body,heldPosition,heldRotation,activeBoxes,dt,!spectator.role?maps.queueTerrainImpact:undefined);
}
function customMaterial(body){
  if(!body.customMaterial){
    body.mesh.material=clonePropMaterial(body.mesh.material);
    body.customMaterial=true;
    grade(body.mesh.material);
  }
  return body.mesh.material;
}
function paintStyle(body){
  const all=customMaterial(body),style=body.materialStyle;
  for(const material of Array.isArray(all)?all:[all]){
    material.roughness=[.94,.12,.16,.40][style];
    material.metalness=[0,.87,.12,0][style];
    material.transparent=style===2;
    material.depthWrite=style!==2;
    material.opacity=style===2?.40:1;
    material.emissive.copy(material.color);
    material.emissiveIntensity=style===3?1.65:0;
    material.needsUpdate=true;
  }
}
function findToolTarget(origin,direction,objectsInView){
  ray.set(origin,direction);ray.far=9;
  const hit=ray.intersectObjects(objectsInView,false)[0];
  ray.far=Infinity;
  toolEnd.copy(origin).addScaledVector(direction,hit?.distance??9);
  if(handContact(origin,toolEnd,.006,activeBoxes,toolObstruction,toolNormal)){
    toolEnd.copy(toolObstruction);
    return null;
  }
  return hit;
}
function manipulateBody(body,mode,actor,heldAt){
  if(mode===1){
    if(actor?.held){
      if(actor===desktopActor)releaseFlat(true);else release(actor,true);
      return;
    }
    if(!body||body.owner||!body.grabbable)return;
    body.frozen=false;body.toolHold=true;body.toolDistance=heldAt;
    const rotation=actor.controllerRotation??toolRotationWorld;
    body.relativeRotation.multiplyQuaternions(toolRotation.copy(rotation).invert(),body.mesh.quaternion);
    body.velocity.set(0,0,0);body.angular.set(0,0,0);
    body.owner=actor;actor.held=body;
    return;
  }
  if(!body)return;
  if(mode===3&&!body.protected){
    if(body.owner)release(body.owner,false);
    phoneUI.remove(body.mesh);scene.remove(body.mesh,body.shadow);
    if(body.customMaterial)for(const mat of Array.isArray(body.mesh.material)?body.mesh.material:[body.mesh.material])mat.dispose();
    objects.splice(objects.indexOf(body),1);
  }else if(body.owner)return;
  else if(mode===2){
    body.frozen=!body.frozen;body.velocity.set(0,0,0);body.angular.set(0,0,0);
  }else if(mode===4&&!body.protected){
    toolPosition.copy(body.mesh.position).addScaledVector(up,body.radius*2+.08);
    const duplicate=spawnObject(body.netType,toolPosition);
    if(duplicate){
      duplicate.mesh.quaternion.copy(body.mesh.quaternion);duplicate.startRotation.copy(body.mesh.quaternion);
      duplicate.paint=body.paint;duplicate.materialStyle=body.materialStyle;
      if(body.customMaterial){duplicate.mesh.material=clonePropMaterial(body.mesh.material);duplicate.customMaterial=true;grade(duplicate.mesh.material);}
      placeObject(duplicate,arena.boxes);
    }
  }else if(mode===5){
    const all=customMaterial(body),tint=toolColors[body.paint++%toolColors.length];
    for(const material of Array.isArray(all)?all:[all]){
      material.color.set(tint);
      if(body.materialStyle===3)material.emissive.copy(material.color);
    }
  }else if(mode===6||mode===7){
    body.materialStyle=body.materialStyle<0?(mode===6?0:3):(body.materialStyle+(mode===6?1:3))%4;
    paintStyle(body);
  }
  hudDirty=true;
}
const toolTargets=[];
function useToolRay(origin,direction,activate,hand){
  if(!settings.objects)return;
  const onlinePlayer=spectator.guestActive;
  toolTargets.length=0;
  if(onlinePlayer)spectator.forEachReplica(mesh=>toolTargets.push(mesh));
  else for(const body of objects)if((!body.owner||settings.toolMode===3)&&body.mesh.visible)toolTargets.push(body.mesh);
  const hit=findToolTarget(origin,direction,toolTargets);
  toolState.mode=settings.toolMode;
  if(hand){
    toolOrigin.copy(hand.mesh.position);
    toolRotationWorld.copy(hand.controllerRotation);
  }else{
    camera.getWorldQuaternion(toolRotationWorld);
    toolOrigin.set(.16,-.17,-.43).applyQuaternion(toolRotationWorld).add(origin);
  }
  toolVisual.update(toolState);
  if(!activate)return;
  if(onlinePlayer){
    if(settings.toolMode===1&&desktopActor.remoteHeld){
      spectator.sendAction({type:'release',objectId:desktopActor.remoteHeld});desktopActor.remoteHeld=0;
    }else if(hit){
      const objectId=hit.object.userData.netId;
      if(spectator.sendAction({type:'tool',mode:settings.toolMode,objectId})&&settings.toolMode===1){
        startReplicaGrip(desktopActor,hit.object,toolOrigin,toolRotationWorld,
          T.MathUtils.clamp(toolOrigin.distanceTo(hit.object.position),1.1,5),true);
      }
    }
    return;
  }
  const body=hit&&objects.find(o=>o.mesh===hit.object);
  manipulateBody(body,settings.toolMode,hand??desktopActor,hit?T.MathUtils.clamp(hit.distance+(body?.radius??0)*.35,1.1,5):1.1);
}
function aimTool(frame,space,{source,hand,click}){
  const pose=frame.getPose(source.targetRaySpace,space);
  if(!pose)return;
  const p=pose.transform.position,q=pose.transform.orientation;
  raySource.set(p.x,p.y-drop,p.z).applyAxisAngle(up,yaw).add(rig.position);
  spin.set(q.x,q.y,q.z,q.w);
  forward.set(0,0,-1).applyQuaternion(spin).applyAxisAngle(up,yaw);
  useToolRay(raySource,forward,click,hand);
}

function dispatchControl(event,actor){
  if(event.notice)showGameHint(event.notice);
  if(actor?.side&&event.part)pulseHand(actor,.16,25);
  notifyMapTrigger(event);
}
function useDecorReaction(origin,direction,actor,ownsDoors,turn){
  if(riddenVehicle)return false;
  const event=maps.interactReaction(origin,direction,ownsDoors,actor?.held,spectator.role||!actor?null:
    (body,position,rotation)=>{
      release(actor,false);
      body.mesh.position.copy(position);
      body.mesh.quaternion.copy(rotation);
      body.frozen=true;
    },turn);
  if(!event)return false;
  dispatchControl(event,actor);
  return true;
}
function useCreature(origin,direction,actor){
  if(spectator.role&&spectator.role!=='vr'||riddenVehicle)return false;
  localCreaturePlayer.x=worldHead.x;localCreaturePlayer.y=worldHead.y;localCreaturePlayer.z=worldHead.z;
  if(!creatureSimulation.interact(origin,direction,localCreaturePlayer,arena.boxes))return false;
  if(actor?.side)pulseHand(actor,.14,24);
  return true;
}
function aimFixture(frame,space,input,activate){
  const pose=frame.getPose(input.targetRaySpace,space);
  if(!pose)return;
  const p=pose.transform.position,q=pose.transform.orientation;
  raySource.set(p.x,p.y-drop,p.z).applyAxisAngle(up,yaw).add(rig.position);
  spin.set(q.x,q.y,q.z,q.w);
  forward.set(0,0,-1).applyQuaternion(spin).applyAxisAngle(up,yaw);
  const hand=hands.find(candidate=>candidate.side===input.handedness);
  if(activate&&(useDecorReaction(raySource,forward,hand,!spectator.role||spectator.role==='vr')||
    useCreature(raySource,forward,hand)))return;
  fixtureRay(raySource,forward,activate);
}
const cursor=shape(scene,new T.MeshBasicMaterial({color:'#f5dfa0'}),0,0,0,.009,.009,.009);
const panelRayGeometry=new T.BufferGeometry();
const panelRayPositions=new T.Float32BufferAttribute(6,3).setUsage(T.DynamicDrawUsage);
panelRayGeometry.setAttribute('position',panelRayPositions);
const panelRayMesh=new T.Line(panelRayGeometry,new T.LineBasicMaterial({color:'#9df6e1',transparent:true,opacity:.65,depthTest:true,depthWrite:false,toneMapped:false}));
panelRayMesh.frustumCulled=false;panelRayMesh.visible=false;panelRayMesh.renderOrder=12;scene.add(panelRayMesh);
const panelRayEnd=new T.Vector3();
cursor.visible=false;cursor.castShadow=false;
let hitAreas=[], pendingAim=null,vrQuickOpen=true;
function drawPanel(){
  const c=panel.ctx;hitAreas=[];
  c.clearRect(0,0,640,652);c.fillStyle='#101e27';c.fillRect(0,0,640,652);
  c.fillStyle='#8de4c8';c.fillRect(0,0,640,4);
  c.font='bold 26px system-ui';c.fillStyle='#eff9f3';c.fillText('Gorilla Lab '+labRelease,25,39,208);
  c.font='18px system-ui';c.fillText(fps+' FPS · Q'+liveLevel+(settings.auto?' auto':''),250,39,182);
  function item(x,y,w,h,label,action,color='#294856'){
    c.beginPath();c.roundRect(x,y,w,h,7);c.fillStyle=color;c.fill();
    c.strokeStyle='#7faea86b';c.stroke();c.fillStyle='#eff9f3';c.font='600 20px system-ui';
    c.textAlign='center';c.fillText(label,x+w/2,y+h/2+7,w-8);c.textAlign='left';
    hitAreas.push({x,y,w,h,action,label});
  }
  item(451,10,162,43,'Accès rapide',()=>{vrQuickOpen=true;vrRoomDraft=null;},vrQuickOpen?'#356f5f':'#294856');
  const tabWidth=Math.floor(587/sections.length);
  sections.forEach(([name],i)=>item(25+i*tabWidth,61,tabWidth-4,44,name,()=>{
    vrQuickOpen=false;selectPage(i);
  },!vrQuickOpen&&page===i?'#356f5f':'#294856'));
  if(vrQuickOpen){
    drawQuickSettings(c,item,{
      travel:settings.vrTravel,speed:settingValue('vrTravelSpeed'),stepVolume:settingValue('stepVolume'),
      turnWithPanel:settings.snapWithMenu,preset:settingValue('preset'),quality:fps+' FPS · Qualité '+liveLevel+'/10',
      hint:vrHint||travelHelp[settings.vrTravel-1],
    },{
      travel:value=>{if(value!==settings.vrTravel)change('vrTravel',value-settings.vrTravel);},speed:step=>change('vrTravelSpeed',step),
      volume:step=>change('stepVolume',step),preset:step=>change('preset',step),turn:()=>change('snapWithMenu',1),
      recenter:positionVrPanel,close:()=>{menu=false;},
    });
    panel.texture.needsUpdate=true;
    return;
  }
  if(page===5&&vrRoomDraft!==null){
    c.fillStyle='#e9e5ce';c.font='22px system-ui';c.fillText('Code du salon privé',25,139,587);
    c.font='bold 30px monospace';c.fillText(vrRoomDraft||'—',25,188,587);
    for(const [i,key] of Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789').entries()){
      item(25+(i%9)*66,216+Math.floor(i/9)*56,59,48,key,()=>{
        if(vrRoomDraft.length<12)vrRoomDraft+=key;
      });
    }
    item(25,450,190,44,'Effacer un caractère',()=>{vrRoomDraft=vrRoomDraft.slice(0,-1);});
    item(223,450,190,44,'Tout effacer',()=>{vrRoomDraft='';});
    item(421,450,190,44,'Annuler',()=>{vrRoomDraft=null;});
    if(/^[A-Z0-9]{5,12}$/.test(vrRoomDraft)){
      item(25,519,587,49,'Rejoindre '+vrRoomDraft,()=>{
        const code=vrRoomDraft;
        vrRoomDraft=null;
        spectator.connect('player',code);
      });
    }else{
      c.fillStyle='#c4d5d8';c.font='20px system-ui';c.fillText('Saisis entre 5 et 12 caractères.',25,548,587);
    }
    panel.texture.needsUpdate=true;
    return;
  }
  if(page===5){
    c.fillStyle='#e9e5ce';c.font='22px system-ui';c.fillText(spectator.caption,25,145,587);
    c.fillText('Salons publics',25,190);
    publicRooms.forEach((code,i)=>{
      const y=204+i*48;
      c.fillText('Arène '+(i+1),25,y+29);
      item(200,y,190,40,'Rejoindre',()=>spectator.connect('player',code));
      item(406,y,206,40,'Héberger',()=>spectator.connect('vr',code));
    });
    c.fillText('Salon privé',25,390);
    item(25,405,286,44,'Saisir un code',()=>{
      const code=roomCode(document.querySelector('#cloud-room').value);
      vrRoomDraft=/^[A-Z0-9]{5,12}$/.test(code)?code:'';
    });
    item(325,405,287,44,'Créer un salon privé',()=>document.querySelector('#cloud-new').click());
    c.font='17px system-ui';
    if(spectator.downloadCaption){
      c.fillText(spectator.downloadCaption,25,511,275);
      c.fillStyle='#344b59';c.fillRect(25,518,275,7);
      if(spectator.downloadFraction!==null){
        c.fillStyle='#8ac4bb';c.fillRect(25,518,275*spectator.downloadFraction,7);
      }
      item(325,486,287,40,'Annuler le chargement',spectator.cancelMapLoad);
    }else if(spectator.canResumeMap){
      item(325,486,287,40,'Reprendre le chargement',spectator.resumeMapLoad);
    }
    const vs=spectator.getVoiceState();
    const voicePeers=vs.connectedCount+'/'+(vs.peerCount===1?'1 pair':vs.peerCount+' pairs');
    const voiceLine=!vs.enabled?(vs.error?'Vocal coupé · '+vs.error:'Vocal coupé'):
      vs.receiveOnly?(vs.error?'Écoute seule · '+vs.error:'Écoute seule · '+voicePeers):
      vs.muted?'Micro coupé · '+voicePeers:
      vs.mode==='ptt'?(vs.pttActive?'PTT actif · '+voicePeers:'PTT prêt · '+voicePeers):
      'Micro actif · '+voicePeers;
    if(!spectator.downloadCaption&&!spectator.canResumeMap){
      item(25,486,186,38,vs.mode==='ptt'?'Mode : PTT':'Mode : Libre',()=>{spectator.setVoiceMode?.(vs.mode==='ptt'?'open':'ptt');hudDirty=true;},vs.mode==='ptt'?'#546947':'#294856');
      item(221,486,186,38,vs.pttActive?'Relâcher PTT':'Parler (PTT)',()=>{spectator.setVoicePtt?.(!vs.pttActive);hudDirty=true;},vs.pttActive?'#356f5f':'#294856');
      item(417,486,195,38,vs.enabled?'Quitter vocal':'Activer vocal',()=>{void spectator.toggleVoice().then(()=>{hudDirty=true;});},vs.enabled?'#356f5f':'#294856');
      item(25,533,286,36,vs.muted?'Micro coupé':'Couper micro',()=>{spectator.setVoiceMuted(!vs.muted);hudDirty=true;},vs.muted?'#754738':vs.enabled&&!vs.receiveOnly?'#356f5f':'#294856');
      item(325,533,287,36,'Capturer le rapport',captureReport);
    }else{
      item(25,533,138,36,vs.enabled?'Quitter vocal':'Vocal',()=>{void spectator.toggleVoice().then(()=>{hudDirty=true;});},vs.enabled?'#356f5f':'#294856');
      item(171,533,140,36,vs.muted?'Micro coupé':'Micro',()=>{spectator.setVoiceMuted(!vs.muted);hudDirty=true;},vs.muted?'#754738':vs.enabled&&!vs.receiveOnly?'#356f5f':'#294856');
      item(325,533,287,36,'Capturer le rapport',captureReport);
    }
    item(25,579,286,44,'Déconnecter',()=>spectator.leave());
    item(325,579,287,44,'Fermer',()=>menu=false);
    c.fillStyle=vs.error?'#f09a88':'#c4d5d8';c.font='17px system-ui';c.fillText(voiceLine,25,645,587);
    panel.texture.needsUpdate=true;
    return;
  }
  const grouped=page>=2&&page<=4;
  if(grouped)menuGroups().forEach(([name],i)=>{
    const selected=currentGroup()===i;
    const width=Math.min(144,Math.floor(586/menuGroups().length)-4);
    item(25+i*(width+4),114,width,38,name,()=>selectGroup(i),selected?'#546947':'#263d49');
  });
  const rows=currentRows(),perPage=grouped?7:8,pages=Math.max(1,Math.ceil(rows.length/perPage));
  vrRowsPage=Math.max(0,Math.min(vrRowsPage,pages-1));
  rows.slice(vrRowsPage*perPage,(vrRowsPage+1)*perPage).forEach(([name,key],i)=>{
    const y=(grouped?166:113)+i*50;
    if(i%2===0){c.fillStyle='#20323e';c.fillRect(25,y,587,44);}
    c.fillStyle='#e9e5ce';c.font='22px system-ui';c.fillText(name,37,y+29,286);
    if(typeof key==='function') item(406,y,206,44,actionLabel(key),key);
    else if(typeof settings[key]==='boolean') item(406,y,206,44,toggleLabel(key),()=>change(key,1),settings[key]?'#356f5f':'#294856');
    else {
      item(350,y,52,44,'−',()=>change(key,-1));
      c.font='20px system-ui';c.textAlign='center';c.fillText(String(settingValue(key)),482,y+29,145);c.textAlign='left';
      item(560,y,52,44,'+',()=>change(key,1));
    }
  });
  if(pages>1){
    item(25,533,180,35,'Précédent',()=>{vrRowsPage=(vrRowsPage+pages-1)%pages;hudDirty=true;});
    item(432,533,180,35,'Suivant',()=>{vrRowsPage=(vrRowsPage+1)%pages;hudDirty=true;});
    c.fillStyle='#e9e5ce';c.font='19px system-ui';c.fillText((vrRowsPage+1)+' / '+pages,285,558);
  }
  item(25,579,286,44,'Réglages par défaut',restore);
  item(325,579,287,44,'Fermer',()=>menu=false);
  c.fillStyle='#c4d5d8';c.font='17px system-ui';c.fillText(vrHint|| (page===6?'v '+velocity.length().toFixed(2)+' m/s | g '+currentGravity.toFixed(2)+' m/s² | Jaune collider, cyan maillage':page===4&&maps.status?maps.status.slice(0,64):reportSnapshot?'Rapport capturé. Quitte la VR pour le télécharger.':'Gâchette : choisir  ·  B/Y : panneau  ·  ¹ Prochaine session VR'),25,645,587);
  panel.texture.needsUpdate=true;
}
function setMenu(side){
  menu=!menu;
  if(menu){
    panelHand=side;
    vrQuickOpen=true;vrRoomDraft=null;
    positionVrPanel();
  }
  hudDirty=true;
}
function positionVrPanel(){
  panelFacing.set(0,0,-1).applyAxisAngle(up,bodyYaw);
  panel.mesh.position.copy(worldHead).addScaledVector(panelFacing,1.25);
  panel.mesh.position.y+=.08;
  panel.mesh.lookAt(worldHead);
  panel.mesh.updateMatrixWorld(true);
  panelHover.visible=false;
}
function aim(frame,space,input,trig){
  const pose=input.targetRaySpace&&frame.getPose(input.targetRaySpace,space);
  if(!pose) return;
  const p=pose.transform.position,q=pose.transform.orientation;
  raySource.set(p.x,p.y-drop,p.z).applyAxisAngle(up,yaw).add(rig.position);
  spin.set(q.x,q.y,q.z,q.w);
  forward.set(0,0,-1).applyQuaternion(spin).applyAxisAngle(up,yaw);
  ray.set(raySource,forward);
  const hit=ray.intersectObject(panel.mesh,false)[0];
  panelRayEnd.copy(hit?.point??raySource).addScaledVector(forward,hit?-.018:1.8);
  panelRayPositions.setXYZ(0,raySource.x,raySource.y,raySource.z);
  panelRayPositions.setXYZ(1,panelRayEnd.x,panelRayEnd.y,panelRayEnd.z);
  panelRayPositions.needsUpdate=true;panelRayMesh.visible=true;
  if(!hit)return;
  cursor.visible=true;cursor.position.copy(panelRayEnd);cursor.scale.setScalar(.022);
  cursor.material.depthTest=true;cursor.renderOrder=14;
  const target=panelButtonAt(hitAreas,hit.uv.x*panel.w,(1-hit.uv.y)*panel.h);
  if(target){
    const {width,height}=panel.mesh.geometry.parameters;
    panelHover.position.x=((target.x+target.w/2)/panel.w-.5)*width;
    panelHover.position.y=(.5-(target.y+target.h/2)/panel.h)*height;
    panelHover.scale.set(target.w/panel.w*width,target.h/panel.h*height,1);
    panelHover.visible=true;
  }
  if(trig&&target){
    target.action();
    const hand=hands.find(candidate=>candidate.side===input.handedness);
    if(hand?.valid)pulseHand(hand,.16,24);
    hudDirty=true;
  }
}
const keyboard=createKeyboardState(),{held:keys,pressed:actions}=keyboard;
const blasterTrigger=bindBlasterTrigger(renderer.domElement,document.querySelector('#touch-fire'));
const settingsPanel=document.querySelector('#game-settings'),openSettings=document.querySelector('#open-settings');
const hint=document.querySelector('#game-hint');
let hintUntil=0;
const caption=createCaption(camera);
function showGameHint(message,seconds=2.4){
  caption.write(message);
  hint.textContent=message;hint.hidden=false;hintUntil=performance.now()+seconds*1000;
  vrHint=message;hudDirty=true;
}
let vrHint='';
function toggleSettings(force){
  const hidden=force??!settingsPanel.hidden;
  settingsPanel.hidden=hidden;openSettings.hidden=!hidden;
  mobileGame?.synchronize();
  if(hidden)renderer.domElement.focus();
}
openSettings.onclick=()=>toggleSettings(false);
document.querySelector('#close-settings').onclick=()=>toggleSettings(true);
let terminalWheel=0;
renderer.domElement.addEventListener('wheel',event=>{
  if(renderer.xr.isPresenting||!settingsPanel.hidden||!event.deltaY)return;
  event.preventDefault();
  terminalWheel=Math.sign(event.deltaY);
},{passive:false});
const flat=createFlatControls({
  canvas:renderer.domElement,enabled:()=>!renderer.xr.isPresenting&&(!mobileGame||mobileGame.playing),
  onStick:(x,z)=>mobileGame?.stickMoved(x,z),tapToInteract:!mobileScreen,
  onLook:(x,y,factor)=>{yaw-=x*factor;pitch=T.MathUtils.clamp(pitch-y*factor,-1.42,1.42);},
  onAction:action=>{
    if(action==='reset'){resetPlayer();return;}
    const key={interact:'KeyE',tool:'KeyG',mode:'KeyT',spawn:'KeyF',camera:'KeyC',lamp:'KeyL',weapon:'KeyX',mine:'KeyV'}[action];
    if(key)actions.add(key);
  },
  onMenu:()=>toggleSettings(),
});
const mobileGame=createMobileGame({enabled:mobileScreen,settingsPanel,openSettings,stopInput:()=>{
  clearFlatInput();velocity.x=velocity.z=0;
}});
function clearFlatInput(){swimAscendHeld=false;keyboard.clear();flat.clear();blasterTrigger.clear();spectator?.setVoicePtt?.(false);}
addEventListener('keydown',e=>{
  if(e.target.closest?.('button,select,input,textarea'))return;
  if(!renderer.xr.isPresenting&&(e.code==='Tab'||e.code==='Escape')){
    e.preventDefault();if(!e.repeat)toggleSettings();return;
  }
  if(mobileGame&&!mobileGame.playing&&!renderer.xr.isPresenting)return;
  if(e.code==='Space'){e.preventDefault();swimAscendHeld=true;}
  if(e.code==='KeyB'&&!e.repeat&&!renderer.xr.isPresenting)spectator.setVoicePtt(true);
  keyboard.down(e.code,e.repeat);
  if(e.code==='KeyR')resetPlayer();
});
addEventListener('keyup',e=>{if(e.code==='Space')swimAscendHeld=false;if(e.code==='KeyB')spectator.setVoicePtt(false);keyboard.up(e.code);});
addEventListener('blur',()=>{spectator.setVoicePtt(false);if(mobileGame)mobileGame.clear();else clearFlatInput();});
addEventListener('orientationchange',()=>mobileGame?.clear());
document.addEventListener('visibilitychange',()=>{if(document.hidden){spectator.setVoicePtt(false);mobileGame?.clear();}});
function grabFlat(origin,direction){
  if(riddenVehicle){
    const body=riddenVehicle;riddenVehicle=null;driveSpeed=0;
    rig.position.copy(body.mesh.position).add(scratch.set(body.radius+.38,0,0));
    velocity.set(0,0,0);hasPreviousHead=false;
    showGameHint('Descendu du véhicule.');return true;
  }
  if(!settings.objects)return false;
  const online=spectator.guestActive;
  if(online&&desktopActor.remoteHeld){
    spectator.sendAction({type:'release',objectId:desktopActor.remoteHeld});desktopActor.remoteHeld=0;return true;
  }
  if(desktopActor.held){releaseFlat(true);return true;}
  toolTargets.length=0;
  if(online)spectator.forEachReplica(mesh=>toolTargets.push(mesh));
  else for(const body of objects)if(!body.owner&&body.mesh.visible)toolTargets.push(body.mesh);
  const hit=findToolTarget(origin,direction,toolTargets);
  if(!hit||hit.distance>2.8)return false;
  if(online){
    const objectId=hit.object.userData.netId;
    if(spectator.sendAction({type:'hold',objectId})){
      camera.getWorldQuaternion(toolRotationWorld);
      startReplicaGrip(desktopActor,hit.object,origin,toolRotationWorld,
        T.MathUtils.clamp(origin.distanceTo(hit.object.position),1.1,5));
    }
  }else{
    const body=objects.find(o=>o.mesh===hit.object);
    if(!spectator.role&&body?.spec.properties?.drivable&&!body.frozen){
      riddenVehicle=body;driveSpeed=0;driveHeading=vehicleEuler.setFromQuaternion(body.mesh.quaternion).y;velocity.set(0,0,0);hasPreviousHead=false;
      showGameHint('Véhicule · déplacement pour piloter, E pour descendre');return true;
    }
    camera.getWorldQuaternion(toolRotationWorld);
    manipulateBody(body,1,desktopActor,Math.max(.75,hit.distance));
  }
  return true;
}
const pickaxeEnd=new T.Vector3(),pickaxePoint=new T.Vector3(),pickaxeNormal=new T.Vector3();
let nextPickaxeSwing=0;
function strikeWithPickaxe(origin,direction){
  if(spectator.role||settings.toolActive||settings.blasterActive)return;
  const body=desktopActor.held;
  if(body?.spec.assetId!=='spawn-pickaxe')return;
  const now=performance.now();
  if(now<nextPickaxeSwing)return;
  nextPickaxeSwing=now+290;
  pickaxeEnd.copy(origin).addScaledVector(direction,2.2);
  const contact=handContact(origin,pickaxeEnd,.04,arena.boxes,pickaxePoint,pickaxeNormal);
  if(!contact||!maps.queueTerrainImpact(body,contact,pickaxePoint.addScaledVector(pickaxeNormal,-.04),14,pickaxeNormal)){
    showGameHint('Vise une roche ou un sol creusable à portée de pioche.');
  }else steps.playCue('click',.38,0,0);
}
const remoteBlockers=[];
function replicaBlockers(){
  remoteBlockers.length=0;
  spectator.forEachReplica(mesh=>{
    const type=mesh.userData.netType;
    if(!objectSpecs[type]||objectSpecs[type].properties?.collidable===false||mesh.userData.held)return;
    const spec=objectSpecs[type],shape=itemShape(spec,settings.preciseHitboxes,mesh.userData.itemState);
    const collider=mesh.userData.playerCollider??={mesh,blocksPlayer:true,frozen:true};
    collider.shape=shape;collider.radius=shape.radius;collider.precise=settings.preciseHitboxes;
    collider.handCollider??={objectBody:collider,friction:.96,gravity:1};
    remoteBlockers.push(collider);
  });
  return remoteBlockers;
}
function maintainSpectatorCamera(){
  if(spectator.role!=='vr'||!spectator.remoteSpectator)return;
  if(!objects.some(object=>object.netType===CAMERA_TYPE))spawnObject(CAMERA_TYPE,null,null,true);
}
const enter=document.querySelector('#vr');
const xrStatus=document.querySelector('#status');
let enteringVR=false,vrStartup=null,xrStartupTimer=0,xrFailure='';
function clearXrStartupTimer(){
  clearTimeout(xrStartupTimer);xrStartupTimer=0;
}
function stopVrWithError(message,error){
  const session=renderer.xr.getSession();
  if(!session||xrFailure)return;
  xrFailure=message;
  xrStatus.textContent=message;
  clearXrStartupTimer();
  console.error('[Gorilla Lab WebXR]',message,error??'');
  diagnostics.record('xr-error',{message,reason:error?.message??null});
  void session.end().catch(()=>{enter.disabled=false;});
}
function watchVrStartup(session){
  clearXrStartupTimer();
  xrStartupTimer=setTimeout(()=>{
    if(!vrStartup||renderer.xr.getSession()!==session)return;
    if(session.visibilityState&&session.visibilityState!=='visible'){
      watchVrStartup(session);return;
    }
    stopVrWithError('VR : aucune image rendue après 15 s. Réessaie avec le casque actif.');
  },15000);
}
gameCanvas.addEventListener('webglcontextlost',()=>{
  if(renderer.xr.isPresenting)stopVrWithError('VR : le contexte graphique a été perdu. Recharge la page.');
});
navigator.xr?.isSessionSupported('immersive-vr').then(ok=>{
  enter.disabled=!ok;
  if(ok)xrStatus.textContent='WebXR prêt';
}).catch(()=>{});
enter.onclick=async()=>{
  if(enteringVR||renderer.xr.isPresenting)return;
  if(startingMap){xrStatus.textContent='La carte se charge. Réessaie après le premier affichage.';return;}
  let session;
  const started=performance.now();
  enteringVR=true;xrFailure='';
  void steps.unlock().then(()=>waterFx.prepareAudio());
  try{
    enter.disabled=true;
    xrStatus.textContent='Ouverture de la session VR…';
    session=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']});
    const granted=performance.now();
    xrStatus.textContent='Connexion du rendu au casque…';
    if(settings.auto){resetAutoQuality(autoQuality,qualityCaps(),true);liveLevel=autoQuality.detail;qualityTimer=lowCount=highCount=0;}
    const xrRes=settings.auto?autoQuality.resolution:settings.resolution;
    renderer.xr.setFramebufferScaleFactor(.45+xrRes*.055);
    await renderer.xr.setSession(session);
    refreshRate=session.frameRate||72;
    refreshOptions=Array.from(session.supportedFrameRates??[]).sort((a,b)=>a-b);
    fpsGoal=targetMinFps({inVR:true,refreshRate});
    rawFrameMs=[];diagnostics.reset();frameSampleIndex=0;diagAt=0;contactFrames=trackedFrames=launchCount=0;lastLaunch=null;reportHadVR=true;capturedVRThisSession=false;lastVR=null;
    const connected=performance.now();
    standingHeight=NaN;drop=0;frameTime=0;resetPlayer();applyVisual();
    // Une transition ancienne ne doit pas masquer la première image du casque.
    if(!portalInProgress){worldFade.visible=false;worldFade.material.opacity=0;}
    vrStartup={started,permissionMs:granted-started,rendererMs:connected-granted,setupMs:performance.now()-connected};
    watchVrStartup(session);
    document.body.classList.add('immersive');
  }catch(error){
    clearXrStartupTimer();vrStartup=null;
    xrFailure='VR : '+(error?.message??String(error));
    if(session) await session.end().catch(()=>{});
    enter.disabled=false;xrStatus.textContent=xrFailure;
  }finally{
    enteringVR=false;
  }
};
renderer.xr.addEventListener('sessionend',()=>{
  clearXrStartupTimer();vrStartup=null;frameTime=0;
  xrStatus.textContent=xrFailure||'WebXR prêt';
  cancelTeleport();
  heldItems.stop();
  cancelSphereBenchmark('session VR terminée');
  if(lastVR&&!capturedVRThisSession)saveReport('VR',true);
  enter.disabled=false;menu=false;vrRoomDraft=null;panel.mesh.visible=false;wrist.mesh.visible=false;
  document.body.classList.remove('immersive');resetPlayer();resize();
});

const surfaceProbe=new T.Vector3(),surfaceNormal=new T.Vector3(),surfaceFrom=new T.Vector3(),surfaceTo=new T.Vector3();
const triSweepFrom=new T.Vector3(),triSweepTo=new T.Vector3(),triSweepHit=new T.Vector3(),triSweepNormal=new T.Vector3();
const triSweepBestHit=new T.Vector3(),triSweepBestNormal=new T.Vector3(),triSlideTo=new T.Vector3();
const triSweepHit2=new T.Vector3(),triSweepNormal2=new T.Vector3(),triCrease=new T.Vector3();
function surfaceAt(p){
  if(!maps.active)for(const b of arena.floors){
    if(Math.abs(p.x-b.position.x)<=b.half.x&&Math.abs(p.z-b.position.z)<=b.half.z)return b;
  }
  if(maps.active){
    let top=-Infinity,surface;
    for(const b of arena.boxes){
      if(b.heightfield){
        if(p.x<b.xMin||p.x>b.xMax||p.z<b.zMin||p.z>b.zMax||b.isHole?.(p.x,p.z))continue;
        const height=b.height(p.x,p.z);
        if(height>=top&&height<=p.y+.5){top=height;surface=b;}
        continue;
      }
      if(b.triMesh){
        if(p.x<b.xMin||p.x>b.xMax||p.z<b.zMin||p.z>b.zMax||p.y<b.yMin-.5||p.y>b.yMax+2.5)continue;
        surfaceFrom.set(p.x,p.y+.1,p.z);
        surfaceTo.set(p.x,p.y-2.1,p.z);
        const t=triMeshSweep(surfaceFrom,surfaceTo,.18,b,surfaceProbe,surfaceNormal);
        if(t>=0&&surfaceNormal.y>.3){
          const height=surfaceProbe.y-.18;
          if(height>=top&&height<=p.y+.5){top=height;surface=b;}
        }
        continue;
      }
      if(!b.position||!b.half)continue;
      const height=b.position.y+b.half.y;
      if(height<top||height>p.y+.5||Math.abs(p.x-b.position.x)>b.half.x||Math.abs(p.z-b.position.z)>b.half.z)continue;
      top=height;surface=b;
    }
    return surface;
  }
}
// Convertit les poses du repère du casque dans le monde avant les tests de saisie et d’appui.
function trackRemoteGrip(hand,grip){
  const side=hand.side==='left'?1:2;
  if(hand.remoteHeld&&!spectator.replica(hand.remoteHeld))hand.remoteHeld=0;
  if(!grip&&hand.remoteHeld){
    spectator.sendAction({type:'release',objectId:hand.remoteHeld,hand:side});
    hand.remoteHeld=0;
  }
  if(menu||!grip||hand.grip||!settings.objects)return;
  let closest=null,distance=.15;
  spectator.forEachReplica(mesh=>{
    if(mesh.userData.held)return;
    const spec=objectSpecs[mesh.userData.netType];
    if(!spec||spec.properties?.grabbable===false||mesh.position.distanceToSquared(hand.target)>(spec.shape.radius+.18)**2)return;
    const separation=distanceToObject(hand.target,{mesh,shape:spec.shape,radius:spec.shape.radius});
    if(separation<distance){closest=mesh;distance=separation;}
  });
  if(closest){
    const objectId=closest.userData.netId;
    if(spectator.sendAction({type:'hold',objectId,hand:side})){
      startReplicaGrip(hand,closest,hand.target,hand.mesh.quaternion);
    }
  }
}
function startReplicaGrip(actor,mesh,origin,rotation,distance=null,tool=false){
  actor.remoteHeld=mesh.userData.netId;
  inverseGrip.copy(rotation).invert();
  actor.replicaOffset??=new T.Vector3();
  actor.replicaRotation??=new T.Quaternion();
  if(distance===null)actor.replicaOffset.copy(mesh.position).sub(origin).applyQuaternion(inverseGrip);
  else actor.replicaOffset.set(0,0,-distance);
  actor.replicaRotation.multiplyQuaternions(inverseGrip,mesh.quaternion);
  actor.replicaConfirmed=false;actor.replicaRequestedAt=performance.now();actor.replicaTool=tool;
}
function predictRemoteGrip(actor,position,rotation){
  if(!actor.remoteHeld)return;
  const mesh=spectator.replica(actor.remoteHeld);
  if(!mesh||!mesh.visible){actor.remoteHeld=0;return;}
  const waited=performance.now()-actor.replicaRequestedAt;
  const side=actor.side??'tool';
  if(mesh.userData.held){
    if(!actor.replicaConfirmed)diagnostics.record('remote-grip-confirmed',{waitMs:Math.round(waited),side});
    actor.replicaConfirmed=true;
  }else if(actor.replicaConfirmed||waited>1800){
    if(!actor.replicaConfirmed)diagnostics.record('remote-grip-timeout',{side});
    actor.remoteHeld=0;return;
  }
  heldPosition.copy(actor.replicaOffset).applyQuaternion(rotation).add(position);
  heldRotation.multiplyQuaternions(rotation,actor.replicaRotation);
  const spec=objectSpecs[mesh.userData.netType];
  if(spec?.properties?.collidable!==false&&spec){
    const shape=itemShape(spec,settings.preciseHitboxes,mesh.userData.itemState);
    if(palmContact(mesh.position,heldPosition,heldRotation,activeBoxes,spawnHit,spawnNormal,shape,mesh.quaternion)){
      heldPosition.copy(spawnHit);
    }
  }
  mesh.position.copy(heldPosition);
  mesh.quaternion.copy(heldRotation);
  mesh.updateMatrixWorld(true);
}
// WebXR fournit les prises. xr-palm.js calcule leur pose dans l'arène avant
// que locomotion.js ne les contraigne par la portée des bras et les contacts.
function trackHands(frame,space,dt){
  const inputs=[...frame.session.inputSources];
  for(const h of hands){
    const source=inputs.find(s=>s.handedness===h.side&&s.gripSpace);
    const pose=source&&frame.getPose(source.gripSpace,space);
    h.gamepad=pose?source.gamepad:null;
    h.mesh.visible=Boolean(pose)&&settings.hands&&!settings.body;
    if(!pose){
      if(spectator.guestActive)trackRemoteGrip(h,false);
      h.valid=false;h.surface=null;release(h,false);continue;
    }
    placeTrackedPalm(h,pose.transform,drop,yaw,rig.position);
    h.valid=true;
    const grip=Boolean(source.gamepad?.buttons[1]?.pressed);
    gripRotation.copy(h.controllerRotation);
    animateFingers(h,source.gamepad?.buttons??[],dt);
    if(spectator.guestActive)trackRemoteGrip(h,grip);
    else if(!menu&&grip&&!h.grip&&settings.objects&&!h.held){
      let body=null, best=.15;
      for(const o of objects){
        if(o.owner||!o.grabbable||o.mesh.position.distanceToSquared(h.target)>(o.radius+.18)**2)continue;
        const distance=distanceToObject(h.target,o);
        if(distance<best){best=distance;body=o;}
      }
      if(body&&!h.held){
        h.held=body;body.owner=h;body.frozen=false;
        inverseGrip.copy(gripRotation).invert();
        body.offset.copy(body.mesh.position).sub(h.target).applyQuaternion(inverseGrip);
        body.relativeRotation.multiplyQuaternions(inverseGrip,body.mesh.quaternion);
        body.velocity.set(0,0,0);body.angular.set(0,0,0);
      }
    }
    if(!grip&&h.grip&&!h.held?.toolHold)release(h,!menu);
    h.grip=grip;
    h.hasSupport=false;
    h.supportShape=null;
    const carried=h.held;
    const replica=!carried&&h.remoteHeld?spectator.replica(h.remoteHeld):null;
    const remoteSpec=replica&&objectSpecs[replica.userData.netType];
    if(carried&&!carried.toolHold&&carried.collidable){
      h.supportShape=carried.shape;
      h.supportOffset.copy(carried.offset).applyQuaternion(gripRotation);
      h.supportRotation.multiplyQuaternions(gripRotation,carried.relativeRotation);
    }else if(remoteSpec&&!h.replicaTool&&remoteSpec.properties?.collidable!==false){
      h.supportShape=itemShape(remoteSpec,settings.preciseHitboxes,replica.userData.itemState);
      h.supportOffset.copy(h.replicaOffset).applyQuaternion(h.mesh.quaternion);
      h.supportRotation.multiplyQuaternions(h.mesh.quaternion,h.replicaRotation);
    }
    h.hasSupport=Boolean(h.supportShape);
    if(h.held?.toolHold){
      const rayPose=frame.getPose(source.targetRaySpace,space);
      const a=rayPose?.transform.orientation;
      if(a)h.aimDirection.set(0,0,-1).applyQuaternion(toolRotation.set(a.x,a.y,a.z,a.w)).applyAxisAngle(up,yaw);
      else h.aimDirection.set(0,0,-1).applyQuaternion(gripRotation);
    }
    const btn=Boolean(source.gamepad?.buttons[5]?.pressed||source.gamepad?.buttons[3]?.pressed&&h.side==='left');
    if(btn&&!h.menu)setMenu(h.side);
    h.menu=btn;
    const toolButton=Boolean(source.gamepad?.buttons[4]?.pressed);
    if(h.side==='right'&&toolButton&&!h.toolButton&&!menu)change('toolActive',1);
    h.toolButton=toolButton;
    const cycle=Boolean(source.gamepad?.buttons[3]?.pressed);
    if(h.side==='right'&&cycle&&!h.toolCycle&&settings.toolActive&&!menu)change('toolMode',1);
    h.toolCycle=cycle;
    const trigger=Boolean(source.gamepad?.buttons[0]?.pressed);
    const heldSpec=carried?.spec??remoteSpec;
    if(!menu&&heldSpec?.id==='flashlight'&&trigger&&!h.trigger&&!carried?.toolHold&&(carried||!h.replicaTool)){
      if(carried)applyItemAction(carried,1,worldHead,performance.now());
      else spectator.sendAction({type:'item',mode:1,objectId:h.remoteHeld});
    }
    if(menu){
      const click=trigger&&!h.trigger;
      if(click||!pendingAim||!pendingAim.click&&h.side!==panelHand)pendingAim={source,click};
    }
    else if(!menu&&h.side==='right'&&settings.mapEdit)mapLook={source,click:trigger&&!h.trigger};
    else if(!menu&&h.side==='right'&&settings.toolActive)toolLook={source,hand:h,click:trigger&&!h.trigger};
    else if(!menu&&!settings.blasterActive&&heldSpec?.id!=='flashlight'&&heldSpec?.id!=='radio'&&(trigger&&!h.trigger||h.side==='right'&&!fixtureAim?.click))fixtureAim={source,click:trigger&&!h.trigger};
    h.trigger=trigger;
  }
}
// Le casque fixe le cou. La portée moyenne des manettes incline le torse
// dans le repère du joueur. body-skin.js raccorde ensuite les poignets résolus.
function updateTorso(inVR,dt){
  const lookDown=inVR?-headForward.y:Math.max(0,-Math.sin(pitch));
  let reachX=0,reachZ=0,tracked=0;
  if(inVR){
    inverseYaw.setFromAxisAngle(up,-bodyYaw);
    for(const hand of hands){
      if(!hand.valid)continue;
      wristReach.copy(hand.gripPosition).sub(worldHead).applyQuaternion(inverseYaw);
      reachX+=wristReach.x-(hand.side==='left'?-.20:.20);
      reachZ+=wristReach.z+.24;
      tracked++;
    }
  }
  const forward=tracked?T.MathUtils.clamp(-reachZ/tracked,-.35,.45):0;
  const sideways=tracked?T.MathUtils.clamp(reachX/tracked,-.35,.35):0;
  const blend=1-Math.exp(-dt*13);
  const bend=inVR?torsoBend(lookDown,forward):-.31*T.MathUtils.smoothstep(lookDown,.20,.92);
  torsoTilt.x=T.MathUtils.lerp(torsoTilt.x,bend,blend);
  torsoTilt.y=T.MathUtils.lerp(torsoTilt.y,-sideways*.62,blend);
  bodyEuler.set(torsoTilt.x,bodyYaw,torsoTilt.y,'YXZ');
  monkey.quaternion.setFromEuler(bodyEuler);
}

const vehicleEuler=new T.Euler(0,0,0,'YXZ'),vehicleForward=new T.Vector3();
function confine(position,speed,headroom,margin){
  const boundary=maps.boundary;
  if(!boundary)return;
  const radius=boundary.diameter/2-margin,distance=Math.hypot(position.x,position.z);
  if(distance>radius){
    const x=position.x/distance,z=position.z/distance;
    position.x=radius*x;position.z=radius*z;
    const outward=Math.max(0,x*speed.x+z*speed.z);
    speed.x-=x*outward;speed.z-=z*outward;
  }
  const top=boundary.ceiling-headroom;
  if(position.y>top){position.y=top;speed.y=Math.min(0,speed.y);}
}
function saveVrTravel(){
  try{localStorage.setItem('gorilla-lab-vr-travel',JSON.stringify({mode:settings.vrTravel,speed:settings.vrTravelSpeed}));}catch{}
}
function cancelTeleport(){
  teleportGesture(teleportState,0,false);
  teleportGuide.hide();
}
function canLandAt(point){
  teleportFeet.copy(point);teleportFeet.x-=trackedHeadOffset.x;teleportFeet.z-=trackedHeadOffset.z;
  const boundary=maps.boundary,limits=maps.worldLimits;
  const headroom=Math.max(head.y,bodyCalibration.calibrated?bodyProportions.targetEye:standingEyeHeight(settings.size,true))+.14;
  if(boundary&&(Math.max(Math.hypot(point.x,point.z),Math.hypot(teleportFeet.x,teleportFeet.z))>boundary.diameter/2-.28||
      point.y+headroom>boundary.ceiling))return false;
  if(maps.active){
    if(outsideObjectWorld(teleportFeet,limits??true)||outsideObjectWorld(point,limits??true))return false;
  }else if(point.y<-8||Math.abs(point.x)>32.7||point.z<-56.7||point.z>12.7||
    Math.abs(teleportFeet.x)>32.7||teleportFeet.z<-56.7||teleportFeet.z>12.7)return false;
  return !maps.waterAt(point.x,point.z,point.y+.10);
}
function updateTeleport(frame,space,source,blockers){
  const axes=source?.gamepad?.axes,i=axes?.length>=4?3:1;
  const pose=source?.targetRaySpace&&frame.getPose(source.targetRaySpace,space);
  const enabled=settings.vrTravel===3&&!menu&&!settings.mapEdit&&pose&&Number.isFinite(axes?.[i])&&Number.isFinite(axes?.[i-1]);
  const gesture=teleportGesture(teleportState,axes?.[i]??0,enabled,axes?.[i-1]??0);
  if(!gesture){teleportGuide.hide();return;}
  const {position:p,orientation:q}=pose.transform;
  teleportOrigin.set(p.x,p.y-drop,p.z).applyAxisAngle(up,yaw).add(rig.position);
  teleportDirection.set(0,0,-1).applyQuaternion(teleportRotation.set(q.x,q.y,q.z,q.w)).applyAxisAngle(up,yaw);
  trackedHeadOffset.copy(head).applyAxisAngle(up,yaw);
  teleportObstacles.length=0;
  if(settings.objects)for(const body of blockers)if(body.handCollider&&!body.owner)teleportObstacles.push(body.handCollider);
  const headroom=Math.max(head.y,bodyCalibration.calibrated?bodyProportions.targetEye:standingEyeHeight(settings.size,true));
  const result=traceTeleport(teleportOrigin,teleportDirection,arena.boxes,headroom,canLandAt,teleportObstacles);
  if(gesture==='aim'){teleportGuide.show(result);return;}
  teleportGuide.hide();
  if(!result.valid)return;
  teleportShift.copy(rig.position).negate();
  rig.position.copy(result.landing);
  rig.position.x-=trackedHeadOffset.x;rig.position.z-=trackedHeadOffset.z;
  teleportShift.add(rig.position);
  for(const hand of hands){
    const body=hand.held;
    if(!body)continue;
    body.mesh.position.add(teleportShift);
    body.beforePhysics?.add(teleportShift);
    body.velocity.set(0,0,0);
    body.angular.set(0,0,0);
  }
  velocity.set(0,0,0);grounded=false;walkingSupport.normal.set(0,0,0);walkingSupport.surface=null;
  locomotion.reset();hasPreviousHead=false;
  for(const sample of swimSamples)sample.volume=null;
  waterFx.reset();
  for(const hand of hands)waterHandPoints.delete(hand);
  diagnostics.record('vr-teleport',{landing:result.landing.toArray()});
  const hand=hands.find(hand=>hand.side==='left');
  if(hand?.valid)pulseHand(hand,.16,25);
}
function character(frame,space,pose,dt,inputDt=dt,strokeDt=dt){
  const inVR=Boolean(pose);
  const blockers=spectator.guestActive?replicaBlockers():objects;
  let leftInput;
  if(riddenVehicle&&(inVR||spectator.role||!objects.includes(riddenVehicle)||riddenVehicle.owner))riddenVehicle=null;
  let targetEye=standingEyeHeight(settings.size,inVR);
  if(inVR){
    const p=pose.transform.position;
    const stableGround=grounded||locomotion.contacts>0||!hasPreviousHead;
    standingHeight=updateHeightCalibration(bodyCalibration,p.y,inputDt,stableGround);
    computeBodyProportions(bodyCalibration,settings.size,settings.arms,true,bodyProportions);
    targetEye=bodyProportions.targetEye;
    drop=vrHeadDrop(standingHeight,targetEye,p.y,underSurfaceCrouch);
    eye.position.y=-drop;
    head.set(p.x,p.y-drop,p.z);
    let source;
    for(const input of frame.session.inputSources){
      if(input.handedness==='left'&&input.gamepad)leftInput=input;
      if(input.handedness==='right'&&input.gamepad)source=input;
    }
    const x=readTurnAxis(source?.gamepad);
    const turn=consumeSnap(snapState,x,{menu,allowMenu:settings.snapWithMenu});
    if(turn){
      diagnostics.record('snap-turn',{direction:turn,menu});
      point.copy(head).applyAxisAngle(up,yaw);
      yaw-=turn*Math.PI/4;
      rotated.copy(head).applyAxisAngle(up,yaw);
      rig.position.add(point.sub(rotated));
      locomotion.reset();hasPreviousHead=false;
      for(const sample of swimSamples)sample.volume=null;
    }
    if(settings.vrTravel===3)updateTeleport(frame,space,leftInput,blockers);
  }else{
    computeBodyProportions(bodyCalibration,settings.size,settings.arms,false,bodyProportions);
    eye.position.y=0;head.set(0,targetEye,0);camera.position.copy(head);camera.rotation.set(pitch,0,0,'YXZ');
  }
  worldHead.copy(head).applyAxisAngle(up,yaw).add(rig.position);
  if(inVR){
    const orientation=pose.transform.orientation;
    headRotation.set(orientation.x,orientation.y,orientation.z,orientation.w);
    headForward.set(0,0,-1).applyQuaternion(headRotation);
    if(headForward.x**2+headForward.z**2>.018)bodyYaw=yaw+Math.atan2(-headForward.x,-headForward.z);
  }else bodyYaw=yaw;
  const floor=surfaceAt(worldHead);
  const gravity=9.81*(settings.gravity/5)*(floor?.gravity??1);
  currentGravity=gravity;
  const volume=maps.waterAt(worldHead.x,worldHead.z,rig.position.y+.14,worldHead.y);
  const immersion=volume?T.MathUtils.clamp((maps.waterHeight(volume,worldHead.x,worldHead.z)-rig.position.y)/Math.max(.5,head.y),0,1):0;
  const swimming=Boolean(volume&&immersion>(swimmingLast?.20:.27)&&!riddenVehicle);
  if(swimming!==swimmingLast){
    if(!(inVR&&settings.vrTravel===1))locomotion.reset();
    if(swimming){
      showGameHint(inVR?'Nage en repoussant l’eau avec les mains.':'Nage · Espace pour remonter · Ctrl pour plonger');
    }
  }
  swimmingLast=swimming;
  priorPlayer.copy(rig.position);
  if(inVR){
    trackHands(frame,space,inputDt);
    updateArmReachCalibration(bodyCalibration,worldHead,hands[0].valid?hands[0].gripPosition:null,hands[1].valid?hands[1].gripPosition:null,inputDt);
    computeBodyProportions(bodyCalibration,settings.size,settings.arms,true,bodyProportions);
    updateTorso(true,inputDt);
    if(hands.some(h=>h.valid))trackedFrames++;
    const useGorilla=settings.vrTravel===1;
    if(!menu&&!settings.mapEdit&&settings.vrTravel===2)readMoveStick(leftInput?.gamepad,moveStick);
    else moveStick.set(0,0);
    if(swimming){
      if(useGorilla){
        handBoxes.length=0;
        for(const box of activeBoxes)handBoxes.push(box);
        if(settings.collisions&&settings.objects)for(const body of blockers)if(body.handCollider&&!body.owner)handBoxes.push(body.handCollider);
        locomotion.move({head:worldHead,dt,inputDt,gravity,settings,boxes:handBoxes,velocity,movement:delta,reach:armSegmentLength()*2+.16,inWater:true});
      }
      for(const [i,h] of hands.entries()){
        const sample=swimSamples[i];
        if(useGorilla&&h.surface){
          sample.volume=null;
          continue;
        }
        const wet=h.valid&&!menu?maps.waterAt(h.target.x,h.target.z,h.target.y):null;
        if(wet){
          swimPoint.copy(h.target).sub(rig.position);
          if(sample.volume===wet&&inputDt>0&&inputDt<=TRACKING_GAP_SECONDS){
            swimStroke.copy(sample.point).sub(swimPoint).multiplyScalar(1/inputDt);
            applySwimStroke(velocity,swimStroke,bodyYaw,h.side,wet.config.propulsion,strokeDt,headForward.y);
          }
          sample.point.copy(swimPoint);
        }
        sample.volume=wet;
        if(!useGorilla&&h.valid){h.locomotionTarget.copy(h.target);h.surface=null;h.groundContact=false;}
      }
      if(settings.vrTravel===2){
        swimStickDirection(stickTarget,moveStick.x,moveStick.y,bodyYaw,headForward.y);
        velocity.addScaledVector(stickTarget,volume.config.propulsion*5*dt);
      }
      if(!useGorilla||locomotion.contacts===0){
        prior.copy(velocity);
        applyWaterMotion(velocity,volume,immersion,dt,gravity);
        velocity.clampLength(0,6+volume.config.propulsion*1.5);
        delta.addVectors(prior,velocity).multiplyScalar(.5*dt);
      }
    }else{
      for(const sample of swimSamples)sample.volume=null;
      if(useGorilla){
        handBoxes.length=0;
        for(const box of activeBoxes)handBoxes.push(box);
        if(settings.collisions&&settings.objects)for(const body of blockers)if(body.handCollider&&!body.owner)handBoxes.push(body.handCollider);
        locomotion.move({head:worldHead,dt,inputDt,gravity,settings,boxes:handBoxes,velocity,movement:delta,reach:armSegmentLength()*2+.16});
      }else{
        for(const h of hands)if(h.valid){h.locomotionTarget.copy(h.target);h.surface=null;h.groundContact=false;}
        walkWithStick(moveStick,bodyYaw,travelSpeed(settings.vrTravelSpeed),dt,gravity,grounded,walkingSupport,velocity,delta,stickTarget);
      }
    }
    for(const hand of hands)updateGroundHaptics(hand,settings.stepHaptics,inputDt,.08+settings.stepHapticStrength*.04,40);
  }else{
    updateTorso(false,inputDt);
    const prevVy=velocity.y;
    if(!swimming)velocity.y-=gravity*dt;
    const x=Number(keys.has('KeyD'))-Number(keys.has('KeyA')||keys.has('KeyQ'))+flat.movement.x;
    const z=Number(keys.has('KeyS'))-Number(keys.has('KeyW')||keys.has('KeyZ'))+flat.movement.z;
    if(riddenVehicle){
      const body=riddenVehicle;
      const steering=T.MathUtils.clamp(x,-1,1),throttle=T.MathUtils.clamp(-z,-1,1);
      const turn=steering*dt*(1.42+Math.abs(throttle)*.48)*(throttle<-.05?-1:1);
      driveHeading-=turn;
      yaw-=turn;
      vehicleEuler.set(0,driveHeading,0,'YXZ');
      body.mesh.quaternion.setFromEuler(vehicleEuler);
      body.angular.set(0,0,0);
      driveSpeed=T.MathUtils.lerp(driveSpeed,throttle*(throttle<0?2.7:6.2),1-Math.exp(-dt*4));
      vehicleForward.set(0,0,-1).applyQuaternion(body.mesh.quaternion).multiplyScalar(driveSpeed);
      body.velocity.x=vehicleForward.x;body.velocity.z=vehicleForward.z;body.sleeping=false;
      confine(body.mesh.position,body.velocity,1.8,body.radius);
      rig.position.copy(body.mesh.position).addScaledVector(up,body.shape.thickness*.42);
      worldHead.copy(rig.position).add(head);
      velocity.set(0,0,0);delta.set(0,0,0);
    }else if(swimming){
      scratch.set(x,0,z).clampLength(0,1);
      swimStickDirection(scratch,scratch.x,scratch.z,yaw,Math.sin(pitch));
      const thrust=volume.config.propulsion*5;
      velocity.addScaledVector(scratch,thrust*dt);
      const tapped=flat.consumeJump();
      const ascend=swimAscendHeld||mobileGame?.ascending||tapped;
      const descend=keys.has('ControlLeft')||keys.has('ControlRight')||mobileGame?.diving;
      velocity.y+=(Number(Boolean(ascend))-Number(Boolean(descend)))*thrust*1.35*dt+(tapped?.7:0);
      prior.copy(velocity);
      applyWaterMotion(velocity,volume,immersion,dt,gravity);
      velocity.clampLength(0,6+volume.config.propulsion*1.5);
      delta.addVectors(prior,velocity).multiplyScalar(.5*dt);
      actions.delete('Space');
    }else{
    const sprint=keys.has('ShiftLeft')||keys.has('ShiftRight');
    scratch.set(x,0,z).clampLength(0,1).applyAxisAngle(up,yaw).multiplyScalar(sprint?5.4:3.4);
    const a=1-Math.exp(-dt*(floor?.friction<.1?2:grounded?13:4));
    velocity.x=T.MathUtils.lerp(velocity.x,scratch.x,a);velocity.z=T.MathUtils.lerp(velocity.z,scratch.z,a);
    const jump=flat.consumeJump()||actions.delete('Space');
    jumpBuffer=jump?.16:Math.max(0,jumpBuffer-dt);
    const takeoff=jumpBuffer>0&&grounded;
    if(takeoff)jumpBuffer=0;
    const n=walkingSupport.normal;
    const stickToGround=!takeoff&&grounded&&n.y>=.62&&(walkingSupport.surface?.friction??0)>=.45;
    if(takeoff)velocity.y=3.1+settings.jump*.18;
    else if(stickToGround){
      // Follow the support plane at the requested horizontal speed.
      velocity.y=-(velocity.x*n.x+velocity.z*n.z)/n.y;
    }
    delta.copy(velocity).multiplyScalar(dt);
    if(takeoff){
      delta.y-=.5*gravity*dt*dt;
      velocity.y-=gravity*dt;
    }else if(!stickToGround){
      delta.y=(prevVy+velocity.y)*.5*dt;
    }
    // Bias into the surface along its normal. A vertical bias alone injects
    // a downhill step on every collision correction, even with no input.
    if(stickToGround)delta.addScaledVector(n,-gravity*dt*dt);
    }
  }

  let ceilingPush=0;
  if(settings.collisions&&hasPreviousHead&&!riddenVehicle){
    const swept=sweepHeadSlide(previousHead,worldHead,delta,velocity,HEAD_RADIUS,activeBoxes,handContact,headSweepScratch);
    if(swept&&headSweepScratch.firstNormal.y<-.5&&delta.y<-.001)ceilingPush=Math.max(ceilingPush,-delta.y);
  }
  const stepAllowed=(!inVR||settings.vrTravel===2||swimming)
    ?(swimming?((!inVR&&(swimAscendHeld||mobileGame?.ascending))||velocity.y>.02||immersion<.55||(inVR&&locomotion.contacts>0&&delta.y>.002)):grounded)
    :(locomotion.contacts>0&&delta.y>.002);
  if(settings.collisions&&!riddenVehicle&&stepAllowed){
    const minFeet=swimming?maps.waterHeight(volume,worldHead.x,worldHead.z)-.48:-Infinity;
    if(tryPlayerStep({position:worldHead,feetY:rig.position.y,headHeight:head.y,movement:delta,boxes:activeBoxes,swimming,minFeet}))
      velocity.y=Math.max(0,velocity.y);
  }
  if(settings.collisions&&delta.y<0){
    const x=worldHead.x+delta.x,z=worldHead.z+delta.z;
    for(const field of activeBoxes){
      if(!field.heightfield||x<field.xMin||x>field.xMax||z<field.zMin||z>field.zMax||field.isHole?.(x,z))continue;
      const top=field.height(x,z),feet=rig.position.y;
      const thin=!(field.thickness>0);
      if((thin||feet>=top-.015)&&feet+delta.y<top-(thin?0:.08))delta.y=thin?top-feet:top-.004-feet;
    }
  }
  if(settings.collisions&&!riddenVehicle&&delta.lengthSq()>1e-8){
    const proxyScale=inVR?bodyProportions.proxyScale:1;
    const footRadius=bodyProxyRadius(0,inVR,proxyScale);
    const footHeight=bodyProxyHeight(0,head.y,inVR,proxyScale);
    triSweepFrom.set(worldHead.x,rig.position.y+footHeight,worldHead.z);
    triSweepTo.copy(triSweepFrom).add(delta);
    let bestT=Infinity;
    for(const field of activeBoxes){
      if(!field.triMesh)continue;
      const t=triMeshSweep(triSweepFrom,triSweepTo,footRadius,field,triSweepHit,triSweepNormal);
      if(t>=0&&t<bestT){
        bestT=t;
        triSweepBestHit.copy(triSweepHit);
        triSweepBestNormal.copy(triSweepNormal);
      }
    }
    if(bestT<Infinity){
      let remX=triSweepTo.x-triSweepBestHit.x;
      let remY=triSweepTo.y-triSweepBestHit.y;
      let remZ=triSweepTo.z-triSweepBestHit.z;
      const n1=triSweepBestNormal;
      const vn=remX*n1.x+remY*n1.y+remZ*n1.z;
      if(vn<0){
        if(n1.y>=.62&&delta.y<-.15){
          // Fast downward fall onto a walkable slope: keep only the horizontal component along the slope
          // so vertical overshoot never teleports the player sideways/downhill.
          remY=-(remX*n1.x+remZ*n1.z)/n1.y;
          triSlideTo.set(triSweepBestHit.x+remX,triSweepBestHit.y+remY,triSweepBestHit.z+remZ);
        }else{
          triSlideTo.set(
            triSweepBestHit.x+(remX-vn*n1.x),
            triSweepBestHit.y+(remY-vn*n1.y),
            triSweepBestHit.z+(remZ-vn*n1.z),
          );
        }
        // Zero positive skin offset here so solve() sees the contact and preserves grounded/friction/jump.
        let blockedT=Infinity;
        for(const field of activeBoxes){
          if(!field.triMesh)continue;
          const t2=triMeshSweep(triSweepBestHit,triSlideTo,footRadius,field,triSweepHit,triSweepNormal);
          if(t2>=0&&t2<blockedT){
            blockedT=t2;
            triSweepHit2.copy(triSweepHit);
            triSweepNormal2.copy(triSweepNormal);
          }
        }
        if(blockedT<Infinity){
          const r2x=triSlideTo.x-triSweepHit2.x,r2y=triSlideTo.y-triSweepHit2.y,r2z=triSlideTo.z-triSweepHit2.z;
          const dot=n1.x*triSweepNormal2.x+n1.y*triSweepNormal2.y+n1.z*triSweepNormal2.z;
          if(Math.abs(dot)<.99){
            triCrease.crossVectors(n1,triSweepNormal2).normalize();
            const along=r2x*triCrease.x+r2y*triCrease.y+r2z*triCrease.z;
            triSlideTo.copy(triSweepHit2).addScaledVector(triCrease,along);
          }else{
            const vn2=r2x*triSweepNormal2.x+r2y*triSweepNormal2.y+r2z*triSweepNormal2.z;
            triSlideTo.set(
              triSweepHit2.x+(r2x-Math.min(0,vn2)*triSweepNormal2.x),
              triSweepHit2.y+(r2y-Math.min(0,vn2)*triSweepNormal2.y),
              triSweepHit2.z+(r2z-Math.min(0,vn2)*triSweepNormal2.z),
            );
          }
          let blocked3=false;
          for(const field of activeBoxes){
            if(!field.triMesh)continue;
            if(triMeshSweep(triSweepHit2,triSlideTo,footRadius,field,triSweepHit,triSweepNormal)>=0){blocked3=true;break;}
          }
          delta.subVectors(blocked3?triSweepHit2:triSlideTo,triSweepFrom);
        }else{
          delta.subVectors(triSlideTo,triSweepFrom);
        }
      }
    }
  }
  rig.position.add(delta);
  confine(rig.position,velocity,head.y,.28);
  worldHead.copy(head).applyAxisAngle(up,yaw).add(rig.position);
  const landingSpeed=-velocity.y;
  const wasOnGround=grounded;
  grounded=false;
  walkingSupport.normal.set(0,0,0);walkingSupport.surface=null;
  if(settings.collisions&&!riddenVehicle){
    // Garde les sphères pieds/torse centrées verticalement sous la tête (découplées du pitch).
    bodyCollisionBack.set(0,0,0);
    const proxyScale=inVR?bodyProportions.proxyScale:1;
    for(let i=0;i<3;i++){
      const radius=bodyProxyRadius(i,inVR,proxyScale),height=bodyProxyHeight(i,head.y,inVR,proxyScale);
      bodyProxies[i].radius=radius;
      point.set(worldHead.x,rig.position.y+height,worldHead.z);
      if(i<2)point.add(bodyProxyOffset(inVR,bodyCollisionBack,0,scratch));
      prior.copy(point);
      const proxyDrag=i===0?(inVR&&settings.vrTravel===1&&swimming?0:3+settings.grip):0;
      let solveDrag=proxyDrag;
      if(i===0&&solveDrag>0&&inVR&&settings.vrTravel===1){
        let launching=velocity.y>.12||Math.hypot(velocity.x,velocity.z)>.85;
        if(!launching)for(let k=0;k<locomotion.hands.length;k++)if(locomotion.hands[k].releaseTime>0){launching=true;break;}
        solveDrag=launching?0:1.2+settings.grip*.18;
      }
      const supported=solve(point,radius,arena.boxes,velocity,0,solveDrag,dt,i===0?walkingSupport:null);
      grounded=grounded||i===0&&supported;
      let hitObject=false;
      if(settings.objects)for(const object of blockers){
        const heldSupport=!inVR&&i===0&&object.owner===desktopActor&&!object.toolHold&&!!object.spec.supportAxis;
        if((!object.owner||heldSupport)&&playerObjectContact(point,radius,object,velocity,playerNormal,heldSupport)){
          hitObject=true;
          if(playerNormal.y>.6)grounded=true;
        }
      }
      if(hitObject)solve(point,radius,arena.boxes,velocity,0,0,dt);
      scratch.subVectors(point,prior);
      if(inVR&&i===2&&scratch.y<-.001)ceilingPush=Math.max(ceilingPush,-scratch.y);
      rig.position.add(scratch);worldHead.add(scratch);
      for(let j=0;j<i;j++)bodyProxies[j].position.add(scratch);
      bodyProxies[i].position.copy(point);
    }
  }

  appliedMove.subVectors(rig.position,priorPlayer);
  const landingSound=walkingSupport.surface?.sound;
  const landedWithSound=!inVR&&settings.stepAudio&&!wasOnGround&&grounded&&landingSpeed>=2.2&&landingSound&&
    mapAudio.impact(rig,landingSound,rig.position,landingSpeed);
  steps.update({dt:inputDt,inVR,hands,grounded,travel:Math.hypot(appliedMove.x,appliedMove.z),
    volume:settings.stepVolume,enabled:settings.stepAudio&&!landedWithSound&&!swimming,surface:walkingSupport.surface??floor,
    position:rig.position,playSurface:mapAudio.playSurface});
  if(inVR&&settings.vrTravel===1){
    // L'impulsion utilise le déplacement réalisé, une fois les collisions du corps résolues.
    let viewOffsetDelta=0;
    if(!swimming||underSurfaceCrouch>0){
      const bracedUnderSurface=!swimming&&locomotion.hands.some(({hand,normal})=>hand.surface&&normal.y<-.55);
      const previousCrouch=underSurfaceCrouch;
      let nextCrouch=updateUnderSurfaceCrouch(previousCrouch,locomotion.planned.y,appliedMove.y,bracedUnderSurface,head.y,inputDt);
      if(!swimming&&grounded&&ceilingPush>0)nextCrouch=Math.max(nextCrouch,updateCeilingCrouch(previousCrouch,ceilingPush,head.y,inputDt));
      if(settings.collisions&&nextCrouch<previousCrouch){
        candidate.copy(worldHead);candidate.y+=previousCrouch-nextCrouch;
        const ceiling=handContact(worldHead,candidate,HEAD_RADIUS,activeBoxes,point,playerNormal);
        if(ceiling&&playerNormal.y<-.35){
          nextCrouch=previousCrouch-T.MathUtils.clamp(point.y-worldHead.y,0,previousCrouch-nextCrouch);
        }
      }
      underSurfaceCrouch=nextCrouch;
      viewOffsetDelta=nextCrouch-previousCrouch;
    }
    const result=locomotion.finish(appliedMove,velocity,viewOffsetDelta);
    if(result.contacts)contactFrames++;
    if(result.launched){launchCount++;lastLaunch={handSpeed:result.launchSpeed,velocity:velocity.toArray(),t:performance.now()};}
  }else if(inVR&&(!swimming||underSurfaceCrouch>0)){
    const previousCrouch=underSurfaceCrouch;
    let nextCrouch=!swimming&&grounded&&ceilingPush>0
      ?updateCeilingCrouch(previousCrouch,ceilingPush,head.y,inputDt)
      :Math.max(0,previousCrouch-inputDt*.65);
    if(settings.collisions&&nextCrouch<previousCrouch){
      candidate.copy(worldHead);candidate.y+=previousCrouch-nextCrouch;
      const ceiling=handContact(worldHead,candidate,HEAD_RADIUS,activeBoxes,point,playerNormal);
      if(ceiling&&playerNormal.y<-.35){
        nextCrouch=previousCrouch-T.MathUtils.clamp(point.y-worldHead.y,0,previousCrouch-nextCrouch);
      }
    }
    underSurfaceCrouch=nextCrouch;
  }
  if(maps.active?outsideObjectWorld(rig.position,maps.worldLimits??true):(rig.position.y<-9||Math.abs(rig.position.x)>33||rig.position.z<-57||rig.position.z>13)){
    resetPlayer();worldHead.copy(head).applyAxisAngle(up,yaw).add(rig.position);
  }
  if(hasPreviousHead)triggerPrevHead.copy(previousHead);
  hasTriggerPrevHead=hasPreviousHead;
  previousHead.copy(worldHead);hasPreviousHead=true;
  rig.rotation.y=yaw;
  if(inVR)camera.position.set(0,0,0);
  for(let hi=0;hi<hands.length;hi++){
    const h=hands[hi];
    if(inVR&&h.valid){
      const onSurface=h.surface||h.groundContact;
      const lightTool=Boolean(h.held?.toolHold);
      const freeVisual=!onSurface&&(!h.held||lightTool||h.hasSupport)&&!h.remoteHeld;
      h.mesh.position.copy(onSurface?h.anchor:(h.held&&!lightTool&&!h.hasSupport)||h.remoteHeld?h.target:h.locomotionTarget).addScaledVector(appliedMove,onSurface?0:1);
      if(freeVisual&&settings.collisions){
        scratch.copy(palmCenter).applyQuaternion(h.mesh.quaternion);
        point.copy(h.mesh.position).add(scratch);
        let clamped=false;
        const state=locomotion.hands[hi];
        const handRef=state?.tracked&&state.previousPalm?state.previousPalm:worldHead;
        const reachPad=Math.max(.65,(state?.reachAssist||0)+.40);
        if(state&&state.releaseTime>0&&state.releaseSurface&&!state.releaseSurface.heightfield&&activeBoxes.includes(state.releaseSurface)){
          locomotion.supportBoxes[0]=state.releaseSurface;
          candidate.copy(point).addScaledVector(state.normal,reachPad);
          if(handContact(candidate,point,.036,locomotion.supportBoxes,prior,playerNormal)&&playerNormal.dot(state.normal)>.5){
            point.copy(prior);clamped=true;
          }
        }
        for(const field of activeBoxes){
          if(field.triMesh){
            if(triMeshSweep(handRef,point,.036,field,prior,playerNormal)>=0){
              point.copy(prior);
              const overlap=triMeshContact(point,.036,field,candidate,handRef);
              if(overlap>0)point.addScaledVector(playerNormal,overlap);
              point.addScaledVector(playerNormal,.002);
              clamped=true;
            }
            continue;
          }
          if(!field.heightfield||point.x<field.xMin||point.x>field.xMax||point.z<field.zMin||point.z>field.zMax||field.isHole?.(point.x,point.z))continue;
          if(field.normalAt)field.normalAt(point.x,point.z,playerNormal);
          else{
            const x0=Math.max(field.xMin,point.x-.045),x1=Math.min(field.xMax,point.x+.045);
            const z0=Math.max(field.zMin,point.z-.045),z1=Math.min(field.zMax,point.z+.045);
            playerNormal.set(
              x1>x0?-(field.height(x1,point.z)-field.height(x0,point.z))/(x1-x0):0,
              1,
              z1>z0?-(field.height(point.x,z1)-field.height(point.x,z0))/(z1-z0):0,
            ).normalize();
          }
          const top=field.height(point.x,point.z)+.036/Math.max(.5,Math.abs(playerNormal.y));
          if(worldHead.y>=top-.036&&point.y<top&&point.y>=top-Math.max(reachPad,(field.thickness||0)+.1)){point.y=top;clamped=true;}
        }
        prior.copy(point);
        solve(point,.036,activeBoxes,null,0,0,0,null,handRef);
        if(clamped||point.distanceToSquared(prior)>1e-12)h.mesh.position.copy(point).sub(scratch);
      }
      h.gripPosition.add(appliedMove);
    }
    if(!inVR)h.mesh.visible=false;
  }
  const bodyScale=inVR?bodyProportions.bodyScale:avatarWidth(settings.size);
  const torsoScale=inVR?bodyProportions.torsoScale:bodyScale*.68;
  monkey.visible=settings.body&&(inVR?!sculptedAvatar:!pcAvatar&&!sculptedAvatar);
  avatarHead.position.copy(worldHead);
  if(inVR)avatarHead.quaternion.copy(headRotation).premultiply(spin.setFromAxisAngle(up,yaw));
  else avatarHead.quaternion.setFromEuler(new T.Euler(pitch,yaw,0,'YXZ'));
  neck.set(0,-.145*(inVR?bodyProportions.eyeScale:1),.045*(inVR?bodyProportions.proxyScale:1)).applyQuaternion(avatarHead.quaternion).add(worldHead);
  // Le sommet du maillage (profil dans body-skin.js) reste au cou malgré le tilt.
  monkey.position.set(0,.46*torsoScale,.04*bodyScale).applyQuaternion(monkey.quaternion).negate().add(neck);
  if(monkey.visible)poseBody(bodyScale,torsoScale);
  rig.updateMatrixWorld(true);
  camera.updateWorldMatrix(true,false);
}
const debugHud=document.getElementById('debug-hud');
let showDebugHud=false,lastDebugHudAt=0;
addEventListener('keydown',event=>{
  if(event.ctrlKey&&event.altKey&&event.code==='KeyD'){
    event.preventDefault();
    showDebugHud=!showDebugHud;
    if(debugHud)debugHud.hidden=!showDebugHud;
  }
});
if(readings){
  readings.style.cursor='pointer';
  readings.title='Cliquer (ou Ctrl+Alt+D) pour le HUD debug avancé';
  readings.addEventListener('click',()=>{
    showDebugHud=!showDebugHud;
    if(debugHud)debugHud.hidden=!showDebugHud;
  });
}
function updateAdvancedDebugHud(time,inVR){
  if(!showDebugHud||!debugHud||time-lastDebugHudAt<250)return;
  lastDebugHudAt=time;
  const samples=rawFrameMs.filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);
  const p50=samples.length?samples[Math.floor(samples.length*.5)]:0;
  const p95=samples.length?samples[Math.floor(samples.length*.95)]:0;
  const p99=samples.length?samples[Math.floor(samples.length*.99)]:0;
  const low1=p99>0?Math.round(1000/p99):0;
  const r=renderer.info.render,m=renderer.info.memory;
  const state=swimmingLast?'EAU':grounded?'SOL':'AIR';
  const mode=inVR?'VR '+(renderer.xr.getSession()?.frameRate??refreshRate)+'Hz':'PC';
  const cpuMs=physicsCpuMs+renderSubmissionCpuMs+mirrorCpuMs;
  const estCpuFps=Math.min(999,Math.round(1000/Math.max(1,cpuMs)));
  // Indicative Quest 3 estimate: includes XR resolution scale, foveation savings, stereo CPU, calls & triangles.
  const xrRes=settings.auto?autoQuality.resolution:settings.resolution;
  const xrFov=settings.auto?autoQuality.foveation:0;
  const resFactor=Math.pow((.45+xrRes*.055)/.78,1.55)*Math.max(.68,1-xrFov*.032);
  const q3CpuMs=cpuMs*2.0+1.2;
  const q3GpuMs=(1.6+r.calls*.038+(r.triangles/1000)*.015)*resFactor;
  const q3Ms=Math.max(q3CpuMs,q3GpuMs);
  const estQ3Fps=Math.min(120,Math.max(5,Math.round(1000/Math.max(1,q3Ms))));
  const q3Tag=estQ3Fps>=80?'OK':estQ3Fps>=65?'LIM':'LOURD';
  const vs=maps.vegetationStats;
  const vegLine=vs&&vs.chunksTotal>0
    ?`VEG    ${vs.chunksVisible}/${vs.chunksTotal} ch · ${(vs.instancesVisible/1000).toFixed(1)}k/${(vs.instancesTotal/1000).toFixed(1)}k inst  fog:${scene.fog?Math.round(scene.fog.far)+'m':'off'}`
    :null;
  debugHud.textContent=[
    `PERF [${mode}]  ${fps} FPS  (1% low: ${low1})`,
    `frame  med ${p50.toFixed(1)} · p95 ${p95.toFixed(1)} · p99 ${p99.toFixed(1)} ms`,
    `CPU    phys ${physicsCpuMs.toFixed(2)} · rend ${renderSubmissionCpuMs.toFixed(2)} · mir ${mirrorCpuMs.toFixed(2)} ms`,
    `GPU    ${r.calls} calls · ${(r.triangles/1000).toFixed(1)}k tris`,
    ...(vegLine?[vegLine]:[]),
    `EST*   PC ~${estCpuFps} (CPU) · Q3 ~${estQ3Fps} FPS [${q3Tag}]`,
    `MEM    ${m.geometries} geo · ${m.textures} tex · ${renderer.info.programs?.length??0} shd`,
    `QUAL   ${settings.auto?autoQualitySummary(autoQuality)+' Rés'+autoQuality.resolution+' Fov'+autoQuality.foveation:'Man '+liveLevel+'/10'}`,
    `POS    ${worldHead.x.toFixed(1)}, ${worldHead.y.toFixed(1)}, ${worldHead.z.toFixed(1)} [${state}]`,
    `VIT    ${velocity.length().toFixed(2)} m/s  (g=${currentGravity.toFixed(1)})`,
  ].join('\n');
}
function updateFps(dt,inVR){
  windowElapsed+=dt;windowFrames++;
  qualityTimer+=dt;
  if(windowElapsed<1)return;
  fps=Math.round(windowFrames/windowElapsed);
  windowFrames=0;windowElapsed=0;hudDirty=true;
  readings.textContent=fps+' FPS · '+(settings.auto?'auto '+autoQualitySummary(autoQuality):'qualité '+liveLevel+'/10 · manuel');
  if(!settings.auto||qualityTimer<(inVR?1.5:3))return;
  qualityTimer=0;
  const step=stepAutoQuality(autoQuality,{fps,inVR,refreshRate,mobile:mobileScreen,caps:qualityCaps(),now:performance.now()*.001});
  if(inVR)fpsGoal=step.minFps;
  if(step.changed){
    liveLevel=autoQuality.detail;applyVisual();
  }
}
arena.bakeLightmap();
const photoContrast={value:1},photoSaturation={value:1},photoWarmth={value:0},shaderMode={value:0};
const graded=new WeakSet();
function grade(material){
  if(Array.isArray(material)){for(const mat of material)grade(mat);return;}
  if(!material||graded.has(material))return;
  graded.add(material);
  const previous=material.onBeforeCompile;
  const cacheKey=material.customProgramCacheKey.call(material);
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    Object.assign(shader.uniforms,{uPhotoContrast:photoContrast,uPhotoSaturation:photoSaturation,uPhotoWarmth:photoWarmth,uLabShader:shaderMode});
    shader.fragmentShader='uniform float uPhotoContrast; uniform float uPhotoSaturation; uniform float uPhotoWarmth; uniform int uLabShader;\n'+shader.fragmentShader;
    const dirShadowLine='directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
    if(shader.fragmentShader.includes('#include <lights_fragment_begin>')&&shader.fragmentShader.includes('#include <lights_fragment_end>')&&T.ShaderChunk.lights_fragment_begin.includes(dirShadowLine)){
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',
        'float labSunVis = 1.0;\n'+T.ShaderChunk.lights_fragment_begin.replace(dirShadowLine,
          'float labDirVis = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#if ( UNROLLED_LOOP_INDEX == 0 )\n\t\tlabSunVis = labDirVis;\n\t\t#endif\n\t\tdirectLight.color *= labDirVis;'
        )
      ).replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 ) && defined( RE_IndirectSpecular )
          reflectedLight.indirectSpecular *= mix( 0.22, 1.0, labSunVis );
        #endif
      `);
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <colorspace_fragment>',`
      #include <colorspace_fragment>
      vec3 photo=gl_FragColor.rgb;
      photo=mix(vec3(dot(photo,vec3(.2126,.7152,.0722))),photo,uPhotoSaturation);
      photo=(photo-.5)*uPhotoContrast+.5;
      photo=clamp(photo+uPhotoWarmth*vec3(1.,.16,-1.),0.,1.);
      float luma=dot(photo,vec3(.2126,.7152,.0722));
      if(uLabShader==1){
        float band=floor(luma*6.+.5)/6.;
        photo*=.35+.65*(band/max(.035,luma));
      }else if(uLabShader==2){
        vec3 ink=mix(vec3(.071,.13,.24),vec3(.99,.83,.54),smoothstep(.10,.92,luma));
        photo=mix(ink,photo,.28);
      }else if(uLabShader==3){
        vec2 tile=mod(floor(gl_FragCoord.xy/2.),2.);
        float threshold=mod(2.*tile.x+3.*tile.y,4.)*.25;
        photo=floor(photo*7.+threshold)/7.;
      }
      gl_FragColor.rgb=clamp(photo,0.,1.);
    `);
  };
  material.customProgramCacheKey=()=>cacheKey+'-lab-style-v4';
  material.needsUpdate=true;
}
for(const material of arena.materials) grade(material);
scene.traverse(object=>{ if(object.isMesh&&![panel.mesh,wrist.mesh,cursor].includes(object))grade(object.material); });
applyVisual();
const mapQuery=new URLSearchParams(location.search);
let worldProject=null,worldCard=null,worldMap=null,warmedImages=[];
const worldFade=new T.Mesh(new T.SphereGeometry(.5,16,12),
  new T.MeshBasicMaterial({color:'#000000',side:T.BackSide,transparent:true,opacity:0,depthTest:false,depthWrite:false,toneMapped:false,fog:false}));
worldFade.frustumCulled=false;worldFade.renderOrder=10_000;worldFade.visible=false;
scene.add(worldFade);
let fadeStart=0,fadeFrom=0,fadeTo=0,fadeDuration=1;
function animateWorldFade(from,to,duration){
  fadeStart=performance.now();fadeFrom=from;fadeTo=to;fadeDuration=duration;
  worldFade.material.opacity=from;worldFade.visible=from>0||to>0;
  return new Promise(resolve=>setTimeout(resolve,duration));
}
function updateWorldFade(inVR=false){
  if(!worldFade.visible)return;
  if(inVR)worldFade.position.copy(worldHead);else camera.getWorldPosition(worldFade.position);
  const fraction=T.MathUtils.clamp((performance.now()-fadeStart)/fadeDuration,0,1);
  worldFade.material.opacity=T.MathUtils.lerp(fadeFrom,fadeTo,fraction);
  worldFade.visible=fraction<1||fadeTo>0;
}
function warmWorldDestinations(){
  warmedImages=[];
  if(!worldProject||worldMap!==maps.currentMap)return;
  const warmed=new Set();
  for(const piece of worldMap.pieces){
    if(piece.worldLink?.mode!=='discrete')continue;
    let target;
    try{target=resolveWorldLink(worldProject,worldCard,worldMap,piece.worldLink);}
    catch{continue;}
    if(target.same)continue;
    const near=target.map.pieces.slice().sort((a,b)=>
      (a.x-target.arrival.x)**2+(a.z-target.arrival.z)**2-(b.x-target.arrival.x)**2-(b.z-target.arrival.z)**2);
    for(const node of near){
      const samples=[node.texture,...(node.model?.parts??[]).map(part=>part.texture)];
      for(const src of samples){
        if(!src||warmed.has(src)||src.length>750_000)continue;
        warmed.add(src);
        const image=new Image();image.src=src;image.decode().catch(()=>{});
        warmedImages.push(image);
        if(warmedImages.length>=8)return;
      }
    }
  }
}
let startingMap=true;
async function restoreStartingMap(){
  try{
    if(mapQuery.get('project')==='1'){
      const raw=await readLocalMap(projectPlayKey);
      if(!raw)throw Error('Aucun projet à jouer. Lance-le depuis l’atelier des cartes.');
      worldProject=parseWorldProject(raw,parseMap,maxMapBytes);
      const card=worldProject.maps.find(card=>card.id===mapQuery.get('card'))??worldProject.maps.find(card=>card.id===worldProject.entry);
      maps.loadWorldMap(card.map);
      worldMap=maps.currentMap;worldCard=card.id;
      maps.lockWorldLinks();warmWorldDestinations();updateWorldEditorLink();
    }else if(mapQuery.has('map'))await maps.loadURL(mapQuery.get('map'));
    else if(mapQuery.get('exercise')==='blackwater')maps.load(blackwaterLab());
    else if(mapQuery.get('exercise')==='poolroom')maps.load(poolRoom());
    else if(mapQuery.get('exercise')==='mining')maps.load(miningCourse());
  else if(mapQuery.get('exercise')==='validation')maps.load(createValidationCourse());
  else if(mapQuery.get('exercise')==='lunar')maps.load(createLunarCourse());
    else if(mapQuery.get('exercise')==='signal')maps.load(signalCourse());
    else if(mapQuery.get('exercise')==='entites')maps.load(entityExercise());
    else if(mapQuery.get('exercise')==='appuis')maps.load(thinSurfaceCourse());
    else if(mapQuery.get('exercise')==='boules')maps.load(sphereTestCourse());
    else{
      const saved=await readLocalMap(storageKey);
      if(saved&&!maps.active)maps.load(saved);
    }
  }catch(error){maps.inform(error.message);}
  finally{startingMap=false;}
}
restoreStartingMap();
function captureNetworkAvatar(){
  const inVR=renderer.xr.isPresenting;
  return {
    head:avatarHead.quaternion,hands:inVR?hands.map(h=>h.valid?{position:h.mesh.position,quaternion:h.mesh.quaternion,pressure:h.pressure}:null):[null,toolState.mode?desktopHand:null],
    height:head.y,bodySize:inVR?settings.size:0,armSpan:armSegmentLength()*2,light:settings.timeOfDay-1,
    color:avatarColor,menuOpen:inVR&&menu,
    tool:toolState.mode?toolState:null,gun:blaster.gun,
  };
}
const mouth=new T.Vector3(),itemForward=new T.Vector3();
function setItemState(body,state){
  body.itemState=state;
  body.mesh.scale.x=itemScale(body.spec,state);
  body.shape=itemShape(body.spec,body.precise,state);
  body.radius=body.shape.radius;
}
function mouthPosition(headPosition,rotation){
  itemForward.set(0,-.13,-.085).applyQuaternion(rotation);
  return mouth.copy(headPosition).add(itemForward);
}
function sendPhonePhoto(mesh,source){
  const body=objects.find(object=>object.mesh===mesh);
  const id=body?.netId??mesh.userData.netId;
  if(id)spectator.publishPhoto(id,source);
}
function togglePhonePower(mesh){
  const body=objects.find(object=>object.mesh===mesh);
  if(body)applyItemAction(body,3,worldHead,performance.now());
  else if(mesh.userData.netId)spectator.sendAction({type:'item',mode:3,objectId:mesh.userData.netId});
}
function receivePhonePhoto(id,peer,source){
  const body=objects.find(object=>object.netId===id);
  if(body?.spec.id!=='phone')return false;
  const owned=body.owner?.peerId===peer.id&&body.owner.hand&&!body.toolHold;
  const recentlyReleased=!body.owner&&body.releasedBy===peer.id&&performance.now()-body.releasedAt<12_000;
  if(!owned&&!recentlyReleased)return false;
  if(source)phoneUI.setPhoto(body.mesh,source);
  return true;
}
function applyItemAction(body,mode,headPosition,time,rotation){
  if(mode===3&&body.spec.id==='phone'){body.itemState=body.itemState?0:1;return;}
  if(mode===1&&body.spec.id==='flashlight'){
    body.itemState=body.itemState?0:1;
    return;
  }
  if(mode!==2||body.spec.id!=='bread'||!rotation||time<(body.nextBite??0))return;
  const target=mouthPosition(headPosition,rotation);
  if(distanceToObject(target,body)>(body.owner?.peerId!==undefined ? .145 : .085))return;
  body.nextBite=time+420;
  if(body.owner?.peerId===undefined)heldItems.bite(target);
  if(body.itemState===3)manipulateBody(body,3,body.owner,0);
  else setItemState(body,(body.itemState??0)+1);
}
function updateHeldInteractions(enabled,time){
  if(enabled)for(const hand of hands){
    if(!hand.valid)continue;
    const body=hand.held;
    const replica=!body&&hand.remoteHeld?spectator.replica(hand.remoteHeld):null;
    const mesh=body?.mesh??replica;
    const spec=body?.spec??objectSpecs[replica?.userData.netType];
    if(!mesh||body?.toolHold||(!body&&hand.replicaTool))continue;
    if(spec?.id==='phone'){
      phoneUI.touch(mesh,hands.find(other=>other!==hand));
    }else if(spec?.id==='radio'){
      if(hand.trigger)heldItems.talk(mesh,mesh.position.distanceToSquared(worldHead)<.45**2);
    }else if(spec?.id==='bread'){
      const shape=body?.shape??itemShape(spec,settings.preciseHitboxes,mesh.userData.itemState);
      const target=mouthPosition(worldHead,headRotation);
      if(distanceToObject(target,{mesh,shape,radius:shape.radius})>.085||time<(hand.biteAt??0))continue;
      hand.biteAt=time+540;
      if(body)applyItemAction(body,2,worldHead,time,headRotation);
      else if(spectator.sendAction({type:'item',mode:2,objectId:hand.remoteHeld}))heldItems.bite(target);
    }
  }
  heldItems.finishTalk();
}
const cueOffset=new T.Vector3(),cueRight=new T.Vector3(),cueRotation=new T.Quaternion();
function notifyMapTrigger(event){
  if(event.signal&&!spectator.role)creatureSimulation.signal(event.signal,0);
  const option=event.terminalOption;
  if(option?.action==='quality'){
    settings.preset=Object.keys(visualPresets).indexOf(option.value)+1;
    usePreset(option.value);persistScreenRendering();showGameHint('Qualité · '+option.value);
  }else if(option?.action==='signal'){
    if(!spectator.role)creatureSimulation.signal(option.value,0);
    showGameHint(option.label);
  }
  if(event.worldLink)useWorldLink(event.worldLink);
  if(event.teleportTo)useLocalTeleport(event.teleportTo);
  if(event.portal||option?.action==='portal')useMapPortal(event.portal??option.value);
  diagnostics.record('map-trigger',event);
  window.dispatchEvent(new CustomEvent('gorilla-model-trigger',{detail:event}));
  const cue=event.cue;
  if(!cue)return;
  camera.getWorldQuaternion(cueRotation);
  cueRight.set(1,0,0).applyQuaternion(cueRotation);
  cueOffset.fromArray(cue.at).sub(worldHead);
  const distance=cueOffset.length();
  steps.playCue(cue.name,cue.volume,distance,cueOffset.dot(cueRight)/Math.max(.001,distance));
}
function syncActiveMapLinks(){
  const current=maps?.active?maps.currentMap:null;
  try{
    if(current){
      const plan={name:current.name,spawn:current.spawn,pieces:current.pieces.map(p=>({
        name:p.name,x:p.x,y:p.y,z:p.z,w:p.w,h:p.h,d:p.d,yaw:p.yaw??0,solid:p.solid,
        water:Boolean(p.water),primitive:p.primitive??'box',lamp:Boolean(p.lamp),color:p.color,
      }))};
      localStorage.setItem('gorilla-lab-active-floor-plan',JSON.stringify(plan));
    }else localStorage.removeItem('gorilla-lab-active-floor-plan');
  }catch{}
  try{
    const write=current?writeLocalMap('gorilla-lab-editor-from-game',JSON.stringify(current)):clearLocalMap('gorilla-lab-editor-from-game');
    write.catch(()=>{});
  }catch{}
  const href=worldProject&&worldCard&&worldMap===current
    ?'./editor.html?project=1&card='+encodeURIComponent(worldCard)
    :current?'./editor.html?fromGame=1'
    :startingMap&&mapQuery.get('exercise')?'./editor.html?exercise='+encodeURIComponent(mapQuery.get('exercise'))
    :'./editor.html';
  for(const link of document.querySelectorAll('a[href^="./editor.html"]'))link.href=href;
}
function updateWorldEditorLink(){syncActiveMapLinks();}
function positionAtArrival(arrival,headAngle){
  const destination=T.MathUtils.degToRad(arrival.yaw??0);
  yaw=destination-(renderer.xr.isPresenting?headAngle:0);
  pitch=0;rig.rotation.y=yaw;
  teleportShift.copy(rig.position).negate();
  rig.position.set(arrival.x,arrival.y,arrival.z);
  if(renderer.xr.isPresenting){
    trackedHeadOffset.copy(head).applyAxisAngle(up,yaw);
    rig.position.x-=trackedHeadOffset.x;rig.position.z-=trackedHeadOffset.z;
  }
  teleportShift.add(rig.position);
  for(const body of new Set([desktopActor.held,...hands.map(hand=>hand.held)].filter(Boolean))){
    body.mesh.position.add(teleportShift);
    body.beforePhysics?.add(teleportShift);
    body.velocity.set(0,0,0);body.angular.set(0,0,0);
  }
  velocity.set(0,0,0);grounded=false;jumpBuffer=0;
  walkingSupport.normal.set(0,0,0);walkingSupport.surface=null;
  locomotion.reset();hasPreviousHead=false;hasTriggerPrevHead=false;waterFx.reset();cancelTeleport();
  for(const sample of swimSamples)sample.volume=null;
  for(const hand of hands)waterHandPoints.delete(hand);
}
function requireClearArrival(arrival){
  if(!settings.collisions)return;
  const point=new T.Vector3(arrival.x,arrival.y,arrival.z),normal=new T.Vector3();
  const height=Math.max(.9,head.y);
  for(const [offset,radius] of [[.23,.17],[Math.max(.4,height-.34),.17],[height,.12]]){
    point.y=arrival.y+offset;
    for(const box of arena.boxes){
      if(penetration(point,radius,box,normal)>.008)throw Error('Le repère d’arrivée est obstrué.');
    }
  }
}
function snapshotHeldForTransfer(){
  const localTypes=new Set(placedModelTypes.values());
  return [desktopActor,...hands].flatMap(actor=>{
    const body=actor.held;
    if(!body||body.protected||localTypes.has(body.netType))return [];
    return [{actor,type:body.netType,relativeRotation:body.relativeRotation.clone(),rotation:body.mesh.quaternion.clone(),
      offset:body.offset.clone(),toolHold:body.toolHold,toolDistance:body.toolDistance,gripDistance:body.gripDistance,
      itemState:body.mesh.userData.itemState}];
  });
}
function restoreHeldAfterTransfer(items){
  for(const item of items){
    const origin=new T.Vector3(0,1.3,-.55).applyAxisAngle(up,yaw).add(rig.position);
    const body=spawnObject(item.type,origin,null,true);
    if(!body)continue;
    body.mesh.quaternion.copy(item.rotation);
    body.offset.copy(item.offset);body.relativeRotation.copy(item.relativeRotation);
    body.toolHold=item.toolHold;body.toolDistance=item.toolDistance;body.gripDistance=item.gripDistance;
    if(item.itemState!=null)setItemState(body,item.itemState);
    body.frozen=false;body.owner=item.actor;item.actor.held=body;
  }
}
async function useWorldLink(link){
  if(portalInProgress||performance.now()<portalCooldown||riddenVehicle)return;
  const sourceMap=maps.currentMap;
  const role=spectator.role,room=spectator.roomIdentity;
  const inProject=worldProject&&worldMap===sourceMap&&(!role||role==='vr');
  const headAngle=bodyYaw-yaw;
  let target;
  try{
    if(role&&role!=='vr'&&link.map!=='local')throw Error('L’hôte déclenche les passages entre cartes du salon.');
    target=resolveWorldLink(inProject?worldProject:null,inProject?worldCard:null,maps.currentMap,link);
  }catch(error){showGameHint(error.message);return;}
  portalInProgress=true;
  const fade=link.transition==='fade';
  let fading=false;
  try{
    let route=null;
    if(!target.same&&role==='vr'){
      showGameHint('Préparation de la destination du salon…');
      route=await maps.prepareRoomRoute(target.map,target.arrival,link.transition);
    }
    if(maps.currentMap!==sourceMap||spectator.roomIdentity!==room)return;
    if(fade){fading=true;await animateWorldFade(0,1,160);}
    if(maps.currentMap!==sourceMap||spectator.roomIdentity!==room)return;
    if(!target.same){
      const held=snapshotHeldForTransfer();
      const snapshot={x:rig.position.x,y:rig.position.y,z:rig.position.z,yaw:T.MathUtils.radToDeg(yaw)},oldPitch=pitch;
      try{
        maps.loadWorldMap(route?.candidate??target.map,route?.encoded);
        requireClearArrival(target.arrival);
      }catch(error){
        if(maps.currentMap!==sourceMap)maps.loadWorldMap(sourceMap);
        positionAtArrival(snapshot,0);pitch=oldPitch;worldMap=maps.currentMap;
        maps.lockWorldLinks();restoreHeldAfterTransfer(held);
        throw error;
      }
      worldMap=maps.currentMap;worldCard=target.id;
      const url=new URL(location.href);url.searchParams.set('card',worldCard);
      history.replaceState(history.state,'',url);
      updateWorldEditorLink();warmWorldDestinations();
      positionAtArrival(target.arrival,headAngle);
      if(link.carry)restoreHeldAfterTransfer(held);
    }else{
      requireClearArrival(target.arrival);
      positionAtArrival(target.arrival,headAngle);
    }
    maps.lockWorldLinks();
    if(link.mode!=='discrete')showGameHint(target.map.name);
    window.dispatchEvent(new CustomEvent('gorilla-world-arrival',{detail:{card:target.id,map:target.map.name,anchor:link.anchor}}));
  }catch(error){showGameHint('Le transfert a échoué. '+error.message);}
  finally{
    if(fading)await animateWorldFade(1,0,200);
    portalInProgress=false;portalCooldown=performance.now()+350;
  }
}

function useMapPortal(destination){
  if(spectator.role||portalInProgress||performance.now()<portalCooldown)return;
  portalInProgress=true;
  Promise.resolve().then(()=>{
    if(destination==='arena'){maps.reset();return true;}
    if(destination==='exercise:lunar'){maps.load(createLunarCourse());return true;}
    if(destination==='exercise:validation'){maps.load(createValidationCourse());return true;}
    return maps.loadURL(destination);
  }).then(success=>showGameHint(success?'Carte chargée.':'Impossible de charger la carte du portail.'))
    .catch(()=>showGameHint('Impossible de charger la carte du portail.'))
    .finally(()=>{portalInProgress=false;portalCooldown=performance.now()+1000;});
}
function animateTeleportFade(from,to,duration){
  const inVR=Boolean(renderer.xr.isPresenting);
  if(inVR)return animateWorldFade(from,to,duration);
  teleportFade.style.display='block';
  teleportFade.style.opacity=String(from);
  return new Promise(resolve=>{
    const start=performance.now();
    const step=()=>{
      const t=Math.min(1,(performance.now()-start)/Math.max(1,duration));
      const eased=t*t*(3-2*t);
      const value=T.MathUtils.lerp(from,to,eased);
      teleportFade.style.opacity=value.toFixed(3);
      if(t<1)requestAnimationFrame(step);
      else{
        if(to<=0)teleportFade.style.display='none';
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
}
function useLocalTeleport(destination){
  if(!destination||portalInProgress||performance.now()<portalCooldown||riddenVehicle)return;
  portalInProgress=true;
  const sourceMap=maps.currentMap;
  const headAngle=bodyYaw-yaw;
  (async()=>{
    try{
      await animateTeleportFade(0,1,280);
      if(maps.currentMap!==sourceMap)return;
      velocity.set(0,0,0);
      borderDeathTimer=0;
      pendingSnapSkyZone=true;
      positionAtArrival(destination,headAngle);
      if(destination.message)showGameHint(destination.message);
    }finally{
      await animateTeleportFade(1,0,500);
      portalInProgress=false;portalCooldown=performance.now()+900;
    }
  })();
}
function playBorderDeathSting(){
  try{
    const ctx=typeof steps?.audioContext==='function'?steps.audioContext():soundContext;
    if(!ctx||ctx.state!=='running')return;
    const now=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type='sawtooth';osc.frequency.setValueAtTime(118,now);osc.frequency.exponentialRampToValueAtTime(34,now+0.9);
    gain.gain.setValueAtTime(0.0001,now);gain.gain.linearRampToValueAtTime(0.18,now+0.04);gain.gain.exponentialRampToValueAtTime(0.0001,now+1.1);
    const filter=ctx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=420;
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.onended=()=>{osc.disconnect();filter.disconnect();gain.disconnect();};
    osc.start(now);osc.stop(now+1.15);
  }catch{}
}
const activeRadioPeers=new Set(),seenRadioPeers=new Set();
function updateRadioVoice(){
  const localHasRadio=[desktopActor,...hands].some(actor=>actor.held?.spec?.id==='radio'||(actor.remoteHeld!=null&&objectSpecs[spectator.replica?.(actor.remoteHeld)?.userData?.netType]?.id==='radio'));
  spectator.setLocalRadio?.(localHasRadio);
  seenRadioPeers.clear();
  for(const body of objects){
    const peerId=body.owner?.peerId;
    if(body.spec?.id==='radio'&&peerId!=null){
      seenRadioPeers.add(peerId);
      if(!activeRadioPeers.has(peerId)){activeRadioPeers.add(peerId);spectator.setPeerRadio?.(peerId,true);}
    }
  }
  for(const peerId of activeRadioPeers){
    if(!seenRadioPeers.has(peerId)){activeRadioPeers.delete(peerId);spectator.setPeerRadio?.(peerId,false);}
  }
}
function updateItemDispensers(dt){
  const dispensers=maps.itemDispensers;
  if(!dispensers?.length||spectator.role&&spectator.role!=='vr')return;
  const maxPerType=Math.max(2,1+(spectator.peerCount??0));
  for(const dispenser of dispensers){
    const itemId=dispenser.itemId;
    let total=0,presentNear=false;
    for(const body of objects){
      if(body.spec?.id!==itemId)continue;
      total++;
      const dx=body.mesh.position.x-dispenser.x,dy=body.mesh.position.y-dispenser.y,dz=body.mesh.position.z-dispenser.z;
      if(dx*dx+dy*dy+dz*dz<=1.5*1.5)presentNear=true;
    }
    if(presentNear){dispenser.cooldown=0;continue;}
    if(total>=maxPerType){dispenser.cooldown=0;continue;}
    dispenser.cooldown=(dispenser.cooldown??0)+dt;
    if(dispenser.cooldown>=1.0){
      dispenser.cooldown=0;
      const typeIdx=spawnTypes.find(t=>objectSpecs[t]?.id===itemId);
      if(typeIdx!=null){
        settings.objects=true;
        spawnObject(typeIdx,new T.Vector3(dispenser.x,dispenser.y+0.14,dispenser.z),null,true);
      }
    }
  }
}
function contactWater(source,x,y,z,speed,time){
  const volume=maps.waterAt(x,z,y);
  const surface=volume?maps.waterHeight(volume,x,z):0;
  if(waterFx.contact(source,volume,x,surface,z,speed,time,worldHead)){
    const detail={source:typeof source==='string'?source:source.side??source.spec?.id??'prop',profile:volume.config.contactSound};
    diagnostics.record('water-contact',detail);
    window.dispatchEvent(new CustomEvent('gorilla-water-contact',{detail}));
  }
}

// Une image enchaîne les entrées, la simulation locale, la réception des états distants et le rendu.
let wasGuestActive=false,portalInProgress=false,portalCooldown=0;
// WebGLAnimation schedules the next XR frame only after this callback returns.
// Do not allow an exception to silently stop XR's animation loop.
renderer.setAnimationLoop((time,frame)=>{
  try{runGameFrame(time,frame);}
  catch(error){
    if(!renderer.xr.isPresenting)throw error;
    stopVrWithError('VR : erreur de rendu. '+(error?.message??String(error)),error);
  }
});
function runGameFrame(time,frame){
  if(renderer.xr.isPresenting&&xrFailure)return;
  const actual=frameTime?Math.max(0,(time-frameTime)/1000):.014;
  frameTime=time;
  if(startingMap||arena.skyLoading&&gameCanvas.dataset.loading==='true')return;
  gameCanvas.removeAttribute('data-loading');
  maps.updateWater(time/1000);
  // Ralentir la simulation locale sans changer la cadence WebXR, audio ou réseau.
  const speed=!spectator.role?debugSpeeds[settings.debugSpeed-1]:1;
  const {simDt,inputDt,dt,strokeDt,gap}=computeFrameStep(actual,speed,TRACKING_GAP_SECONDS,frameStep);
  const inVR=renderer.xr.isPresenting;
  const space=renderer.xr.getReferenceSpace(), pose=frame&&space&&frame.getViewerPose(space);
  if(!inVR&&screenSizeDirty)resize();
  if(inVR&&pose&&vrStartup&&vrStartup.firstTrackedFrameMs===undefined){
    vrStartup.firstTrackedFrameMs=performance.now()-vrStartup.started;
  }
  if(inVR&&(!pose||gap)){
    locomotion.reset();
    hasPreviousHead=false;
    for(const sample of swimSamples)sample.volume=null;
    for(const hand of hands)waterHandPoints.delete(hand);
    if(!pose){cancelTeleport();return;}
  }
  const guestActive=spectator.guestActive;
  if(guestActive&&!wasGuestActive)releaseAll();
  if(maps.entities!==activeEntityDefinitions){
    activeEntityDefinitions=maps.entities;
    entityVisuals.set(activeEntityDefinitions??[]);
    creatureSimulation.set(activeEntityDefinitions??[]);
    pendingCreatureCapture=null;larryResetAt=0;lastCaptureEntityId=null;borderDeathTimer=0;larryAudio.reset();
    queuedEntityEffects.length=0;creatureCameraEffect=null;
  }
  const authority=!spectator.role||spectator.role==='vr';
  if(authority!==entityAuthority){
    entityAuthority=authority;creatureSimulation.set(activeEntityDefinitions??[]);
  }
  if(pendingCreatureCapture){
    const hit=pendingCreatureCapture;
    pendingCreatureCapture=null;
    const definition=activeEntityDefinitions?.find(d=>d.id===hit.id),scare=definition?.sculpt?.screamer;
    const rule=definition?.sculpt?.reactions?.[hit.reactionRule-1];
    lastCaptureEntityId=hit.id;
    if(definition?.hostKiller&&spectator.role){
      larryResetAt=time;
    }else if(rule){
      for(const action of rule.actions)if(action.type!=='animation')queuedEntityEffects.push({action,hit,at:time+action.at*1000});
    }else if(scare||definition?.look==='larry'||definition?.audioSlots?.attack||definition?.sculpt?.audioSlots?.attack){
      larryAudio.scream({x:hit.x,y:hit.y+.85*(Number.isFinite(hit.scale)?hit.scale:definition?.scale??1),z:hit.z},scare?.volume,definition);
      if(definition?.sculpt?.contact!=='animate')larryResetAt=time+(scare?.duration??.68)*1000;
      showGameHint(definition.name);
    }else larryResetAt=time;
  }
  for(let i=0;i<queuedEntityEffects.length;){
    const {action,hit,at}=queuedEntityEffects[i];
    if(time<at){i++;continue;}
    queuedEntityEffects.splice(i,1);
    if(action.type==='scream')larryAudio.reaction({x:hit.x,y:hit.y+.85*(Number.isFinite(hit.scale)?hit.scale:activeEntityDefinitions?.find(d=>d.id===hit.id)?.scale??1),z:hit.z},action,activeEntityDefinitions?.find(d=>d.id===hit.id));
    else if(action.type==='camera')creatureCameraEffect={start:time,end:time+action.duration*1000,action};
    else if(action.type==='message'){
      showGameHint(action.text);
      hintUntil=time+action.duration*1000;
      window.dispatchEvent(new CustomEvent('gorilla-entity-message',{detail:{text:action.text}}));
    }
    else if(action.type==='push'){
      reactionPush.set(worldHead.x-hit.x,0,worldHead.z-hit.z);
      if(reactionPush.lengthSq()<.001)reactionPush.set(-Math.sin(hit.yaw),0,-Math.cos(hit.yaw));
      reactionPush.normalize().multiplyScalar(action.speed);reactionPush.y=action.lift;
      velocity.add(reactionPush);
    }
  }
  if(larryResetAt&&time>=larryResetAt){
    const entityId=lastCaptureEntityId;
    larryResetAt=0;lastCaptureEntityId=null;
    window.dispatchEvent(new CustomEvent('gorilla-player-death',{detail:{cause:'entity',entityId}}));
    resetPlayer();
    showGameHint('La créature t’a attrapé · retour au départ');
  }
  wasGuestActive=guestActive;
  animateProps(time*.001);
  setModelEffectTime(time*.001);
  maps.updateFlights(time*.001,simDt,Boolean(spectator.role));
  const vegLodScale=inVR&&settings.auto?Math.min(1,Math.max(.35,autoQuality.detail*.12)):1;
  maps.updateVegetation?.(worldHead,scene.fog?.far??0,vegLodScale,inVR,settings.optionalProps!==false,settings.grassLod!==false);
  const support=walkingSupport.surface;
  if(grounded&&support?.travel&&walkingSupport.normal.y>.62&&settings.collisions&&!riddenVehicle&&
    spectator.role!=='pc'&&arena.boxes.includes(support))carry(support,rig,previousHead,locomotion.hands);
  maps.updateHinges(dt,!spectator.role||spectator.role==='vr',spectator.role==='player'||spectator.role==='pc');
  if(hintUntil&&time>hintUntil){hint.hidden=true;hintUntil=0;vrHint='';}
  cursor.visible=false;cursor.scale.setScalar(.009);cursor.material.depthTest=true;cursor.renderOrder=0;panelHover.visible=false;panelRayMesh.visible=false;toolVisual.hide();toolState.mode=0;
  activeBoxes=settings.collisions?arena.boxes:blocked;
  pendingAim=null;fixtureAim=null;toolLook=null;mapLook=null;
  maps.clearGhost();
  panel.mesh.visible=false;
  if(!inVR&&spectator.role==='pc'){
    monkey.visible=false;
    for(const h of hands)h.mesh.visible=false;
  }else character(frame,space,pose,dt,inputDt,strokeDt);
  const spectating=!inVR&&spectator.role==='pc';
  const mapAssets=maps.soundAssets??[];
  const entSounds=activeEntityDefinitions?.flatMap(d=>d.sculpt?.embeddedSounds??[])??[];
  if(!entSounds.length)mapAudio.setAssets(mapAssets);
  else{
    const mergedKey=mapAssets.length+':'+entSounds.map(s=>s.id).join(',');
    if(mergedKey!==mapAudio._entKey){mapAudio._entKey=mergedKey;mapAudio.setAssets([...mapAssets,...entSounds]);}
  }
  mapAudio.setZones(maps.soundZones);
  if(spectating)camera.getWorldPosition(lightView);
  camera.getWorldDirection(lightGaze);
  maps.updateLights(spectating?lightView:worldHead,lightGaze);
  mapAudio.update(simDt,spectating?lightView:worldHead,spectating?yaw:bodyYaw,settings.ambienceAudio?settings.ambienceVolume/10:0);
  const ownsReactionDoors=!spectator.role||spectator.role==='vr';
  if(!spectating)for(const event of maps.checkTriggers(worldHead,ownsReactionDoors,hasTriggerPrevHead?triggerPrevHead:null,{allowTeleport:!portalInProgress&&performance.now()>=portalCooldown&&!riddenVehicle})){
    notifyMapTrigger(event);
    if(!event.worldLink&&!event.teleportTo&&(event.message||event.phase==='enter'))showGameHint(event.message??'Déclencheur · '+event.part,event.duration);
  }
  // En spectateur ou joueur invité, les objets reçus sont dessinés comme répliques du monde VR.
  const remoteWorld=spectating||spectator.guestActive;
  if(!spectator.guestActive){desktopActor.remoteHeld=0;for(const h of hands)h.remoteHeld=0;}
  if(!remoteWorld){updateHeldBodies(dt);maintainSpectatorCamera();}

  physicsCpuMs=0;
  for(const object of objects){
    object.mesh.visible=settings.objects&&!remoteWorld;
    const {x,y,z}=object.mesh.position;
    const outOfMap=outsideObjectWorld(object.mesh.position,maps.worldLimits??false);
    if(outOfMap){
      if(!object.owner)restoreObject(object);
    }
    object.shadow.visible=!remoteWorld&&settings.shadows&&shadowLevel()<1&&settings.objects&&object.mesh.position.y<2;
    if(object.shadow.visible){
      const {x,z}=object.mesh.position;
      const hills=arena.boxes.find(b=>b.heightfield&&x>=b.xMin&&x<=b.xMax&&z>=b.zMin&&z<=b.zMax&&!b.isHole?.(x,z));
      const shadowY=hills?hills.height(x,z):0;
      object.shadow.position.set(x,shadowY+.006,z);
    }
  }
  const simulatesObjects=!remoteWorld&&settings.objects;
  if(simulatesObjects){
    const physicsStart=performance.now();
    if(maps.hasPropWater)for(const body of objects){
      if(body.owner||body.frozen)continue;
      const {x,y,z}=body.mesh.position;
      const water=maps.propWaterAt(x,z,y-body.radius,y+body.radius);
      if(!water)continue;
      const gravity=9.81*settings.gravity/5*(body.spec?.physics?.gravity??1)*(surfaceAt(body.mesh.position)?.gravity??1);
      applyPropWater(body,water,dt,gravity,maps.waterHeight(water,x,z));
    }
    solveObjects(objects,arena.boxes,dt,9.81*settings.gravity/5,.12+settings.bounce*.064,surfaceAt,mapAudio.impact,!spectator.role?maps.queueTerrainImpact:undefined);
    physicsCpuMs=performance.now()-physicsStart;

  }
  if(!spectator.role)maps.updateDigging(time,worldHead,spawnMinedOre);
  if(maps.hasWater&&!spectating){
    const seconds=time/1000;
    contactWater('player',worldHead.x,rig.position.y+.16,worldHead.z,velocity.length(),seconds);
    if(inVR)for(const hand of hands){
      if(!hand.valid){
        waterHandPoints.delete(hand);
        waterFx.contact(hand,null,0,0,0,0,seconds);
        continue;
      }
      const current=hand.mesh.position;
      let previous=waterHandPoints.get(hand);
      if(!previous){previous=current.clone();waterHandPoints.set(hand,previous);}
      contactWater(hand,current.x,current.y,current.z,Math.min(10,current.distanceTo(previous)/inputDt),seconds);
      previous.copy(current);
    }
    if(simulatesObjects)for(const body of objects){
      if(body.frozen)continue;
      const {x,y,z}=body.mesh.position;
      contactWater(body,x,y-body.radius,z,body.velocity.length(),seconds);
    }
  }
  waterFx.update(simDt);
  if(inVR)for(const hand of hands){
    const active=!menu&&!settings.mapEdit&&spectator.role!=='pc';
    const event=maps.touchReaction(hand,ownsReactionDoors,active&&hand.valid&&!hand.held&&!hand.remoteHeld);
    if(event)dispatchControl(event,hand);
    if(active)touchFixture(hand);
  }
  arena.probe.rotation.y+=dt*.29;
  updateFps(Math.min(.3,actual),inVR);
  panel.mesh.visible=inVR&&menu;
  if(panel.mesh.visible&&hudDirty)drawPanel();
  if(panel.mesh.visible){
    // Point continuously, even when a controller has no valid grip pose.
    const source=pendingAim?.source??Array.from(frame.session.inputSources).find(input=>input.targetRaySpace&&input.handedness!==panelHand)??Array.from(frame.session.inputSources).find(input=>input.targetRaySpace);
    if(source)aim(frame,space,source,Boolean(pendingAim?.click));
  }
  else if(inVR&&mapLook)aimMap(frame,space,mapLook);
  else if(inVR&&toolLook)aimTool(frame,space,toolLook);
  else if(inVR&&fixtureAim)aimFixture(frame,space,fixtureAim.source,fixtureAim.click);
  else if(!inVR&&!spectating&&(!mobileGame||mobileGame.playing)){
    camera.getWorldPosition(raySource);camera.getWorldDirection(forward);
    if(actions.delete('KeyX'))change('blasterActive',1);
    if(actions.delete('KeyG')){change('toolActive',1);if(settings.toolActive)showGameHint('Outil · '+toolModes[settings.toolMode-1]);}
    if(actions.delete('KeyT'))change('toolMode',1);
    if(actions.delete('KeyV'))strikeWithPickaxe(raySource,forward);
    const interact=actions.delete('KeyE');
    if(terminalWheel){
      if(!settings.toolActive)useDecorReaction(raySource,forward,desktopActor,ownsReactionDoors,terminalWheel);
      terminalWheel=0;
    }
    if(settings.toolActive)useToolRay(raySource,forward,interact,null);
    else if(interact){
      const hosting=spectator.role==='vr';
      const request=spectator.guestActive?id=>spectator.sendAction({type:'hinge',objectId:id}):null;
      if(!useDecorReaction(raySource,forward,desktopActor,ownsReactionDoors)&&!useCreature(raySource,forward,desktopActor)){
        const door=riddenVehicle?false:maps.interactHinge(raySource,forward,ownsReactionDoors,request,hosting);
        if(door)showGameHint(door);
        else if(!grabFlat(raySource,forward))fixtureRay(raySource,forward,true);
      }
    }
    else if(!interact&&!remoteWorld)fixtureRay(raySource,forward,false);
    if(actions.delete('KeyL')){
      desktopLampOn=!desktopLampOn;showGameHint(desktopLampOn?'Lampe torche allumée':'Lampe torche éteinte');
    }
    if(actions.delete('KeyF')){settings.objects=true;requestSpawn(spawnTypes[0]);}
  }
  const wristWasVisible=wrist.mesh.visible;
  wrist.mesh.visible=inVR&&!menu&&hands[0].valid;
  if(wrist.mesh.visible){
    wrist.mesh.position.copy(hands[0].mesh.position).y+=.12;
    wrist.mesh.lookAt(worldHead);
  }
  if(hudDirty||time-lastDraw>1100||wrist.mesh.visible&&!wristWasVisible){
    hudDirty=false;lastDraw=time;
    if(menu)drawPanel();
    // Le CanvasTexture du poignet n’est téléversé que quand le panneau est visible.
    if(wrist.mesh.visible){
      const c=wrist.ctx;c.clearRect(0,0,416,84);c.fillStyle='#182632';c.fillRect(0,0,416,84);
      c.fillStyle='#fff0cf';c.font='bold 25px system-ui';c.fillText(fps+' FPS     Q '+liveLevel+'/10',17,32);
      c.font='20px system-ui';c.fillText(settings.mapEdit?'Édition : '+mapToolNames[settings.mapMode-1]:settings.blasterActive?'Pistolet : maintenir la gâchette':settings.toolActive?'Tool Gun : '+toolModes[settings.toolMode-1]:settings.vrTravel===3?'Stick gauche ↑ : viser · relâcher':settings.vrTravel===2?'Stick gauche : déplacement':'B/Y : réglages   ·   A : Tool Gun',17,66);wrist.texture.needsUpdate=true;
    }
  }
  blaster.update({frame,space,inVR,remoteWorld,dt,yaw,drop,rightHand:hands[1],
    enabled:settings.blasterActive&&!spectating&&!menu&&!settings.mapEdit&&(inVR||!mobileGame||mobileGame.playing)&&(!inVR||!['flashlight','radio'].includes(hands[1].held?.spec.id??objectSpecs[spectator.replica(hands[1].remoteHeld)?.userData.netType]?.id)),
    flatFiring:blasterTrigger.held||keys.has('KeyJ'),
  });
  if(authority&&activeEntityDefinitions?.length){
    localCreaturePlayer.yaw=bodyYaw;localCreaturePlayer.x=worldHead.x;localCreaturePlayer.y=worldHead.y;localCreaturePlayer.z=worldHead.z;
    const players=spectator.role==='vr'?[localCreaturePlayer,...spectator.entityPlayers()]:[localCreaturePlayer];
    if(spectator.role||!menu)creatureSimulation.update(simDt,players,arena.boxes,spectator.role==='vr');
  }
  spectator.update({inVR,time,dt:simDt,position:worldHead,yaw:spectating?yaw:bodyYaw,pitch,camera,rig,keys,actions,flat,avatar:captureNetworkAvatar,
    bodies:settings.objects?objects:noBodies,entities:authority&&activeEntityDefinitions?.length?creatureSimulation.poses:null});
  if(spectator.guestActive){
    if(inVR)for(const hand of hands)if(hand.valid)predictRemoteGrip(hand,hand.mesh.position,hand.mesh.quaternion);
    if(desktopActor.remoteHeld){
      if(desktopActor.replicaTool&&toolState.mode)predictRemoteGrip(desktopActor,toolOrigin,toolRotationWorld);
      else if(!inVR){
        camera.getWorldQuaternion(toolRotation);
        predictRemoteGrip(desktopActor,worldHead,toolRotation);
      }
    }
  }
  updateHeldInteractions(inVR&&!document.hidden&&!menu&&!settings.mapEdit&&settings.objects,time);
  heldItems.beginLights();
  desktopLamp.visible=desktopLampOn&&!inVR&&!spectating;
  if(desktopLamp.visible){
    camera.getWorldDirection(desktopLampAim);
    // Keep position locked to the player head so jumping/sprinting never leaves the lamp behind.
    desktopLamp.position.copy(worldHead).addScaledVector(desktopLampAim,.12);
    desktopLamp.position.y-=.13;
    desktopLampTargetQuat.setFromUnitVectors(lampAxis,desktopLampAim);
    if(!desktopLampWasVisible){
      desktopLamp.quaternion.copy(desktopLampTargetQuat);
    }else{
      const smoothDt=Math.min(.05,Math.max(0,actual||1/60));
      desktopLamp.quaternion.slerp(desktopLampTargetQuat,1-Math.exp(-12*smoothDt));
    }
    heldItems.considerLight(desktopLamp,true,worldHead);
  }
  desktopLampWasVisible=desktopLamp.visible;
  beamObjectBoxes.length=0;
  if(settings.objects){
    if(remoteWorld)spectator.forEachReplica(mesh=>{
      const spec=objectSpecs[mesh.userData.netType];
      if(spec&&spec.properties?.collidable!==false){
        const shape=itemShape(spec,settings.preciseHitboxes,mesh.userData.itemState);
        const proxy=mesh.userData.lightCollider??={objectBody:{mesh}};
        Object.assign(proxy.objectBody,{shape,radius:shape.radius});
        beamObjectBoxes.push(proxy);
      }
      if(spec?.id==='flashlight')heldItems.considerLight(mesh,mesh.userData.itemState===1,lightView);
      if(spec?.id==='phone'){
        const photo=spectator.photo(mesh.userData.netId);
        if(photo)phoneUI.setPhoto(mesh,photo);
        phoneUI.refresh(mesh,mesh.userData.itemState!==1);
      }
      mesh.scale.x=itemScale(objectSpecs[mesh.userData.netType],mesh.userData.itemState);
    });
    else for(const body of objects){
      if(body.collidable&&body.mesh.visible&&body.handCollider){
        const proxy=body.lightCollider??={objectBody:{mesh:body.mesh}};
        Object.assign(proxy.objectBody,{shape:body.shape,radius:body.radius});
        beamObjectBoxes.push(proxy);
      }
      if(body.spec.id==='flashlight')heldItems.considerLight(body.mesh,body.itemState===1,lightView);
      if(body.spec.id==='phone')phoneUI.refresh(body.mesh,body.itemState!==1);
    }
  }
  heldItems.update(simDt,arena.boxes,beamObjectBoxes);
  let currentPoses=null;
  if(activeEntityDefinitions?.length){
    const poses=authority?creatureSimulation.poses:spectator.entityPoses();
    currentPoses=poses;
    const killer=spectator.role&&activeEntityDefinitions.find(d=>d.hostKiller);
    entityVisuals.draw(killer?poses.filter(p=>p.id!==killer.id):poses,simDt,arena.boxes,beamObjectBoxes);
    larryAudio.update(poses,activeEntityDefinitions,time);
  }
  updateRadioVoice();
  updateItemDispensers(simDt);
  const activeSkyZone=maps.skyZoneAt?.(worldHead)??null;
  const snapZoneNow=pendingSnapSkyZone;
  if(pendingSnapSkyZone)pendingSnapSkyZone=false;
  const horrorEnv=maps.currentMap?.environment??null;
  const horrorCfg=horrorEnv?.horror?.enabled?horrorEnv.horror:null;
  if(horrorCfg){
    zoneOnlyState=null;
    const sig=maps.signature??'';
    if(horrorEnv!==horrorEnvRef||horrorCfg!==horrorCfgRef||sig!==horrorSigRef){
      horrorEnvRef=horrorEnv;horrorCfgRef=horrorCfg;horrorSigRef=sig;
      horrorBaseBg=scene.background;
      horrorBaseEnvIntensity=scene.environmentIntensity;
      horrorBaseDiskVisible=arena.lighting[3]?.visible??true;
      horrorCtrl=createHorrorAtmosphere(horrorCfg,horrorEnv);
    }
    const borderRadius=maps.boundary?.diameter>0?maps.boundary.diameter/2:maps.currentMap?.worldSize>0?maps.currentMap.worldSize/2:0;
    const borderRatio=borderRadius>0?Math.hypot(worldHead.x,worldHead.z)/borderRadius:0;
    const chasing=Boolean(currentPoses?.some(p=>p.state===1));
    const h=horrorCtrl.step(simDt,{chasing,borderRatio,time:time*0.001,zoneEnv:activeSkyZone,snapZone:snapZoneNow});
    if(borderRatio>=0.96&&!spectating){
      borderDeathTimer+=simDt;
      if(borderDeathTimer>=3.2){
        borderDeathTimer=0;
        horrorVignette.style.display='block';
        horrorVignette.style.opacity='1';
        playBorderDeathSting();
        window.dispatchEvent(new CustomEvent('gorilla-player-death',{detail:{cause:'border'}}));
        resetPlayer();
        showGameHint('Les ténèbres des confins t’ont englouti…');
      }
    }else if(borderDeathTimer>0){
      borderDeathTimer=Math.max(0,borderDeathTimer-simDt*2);
    }
    const [atmoAmbient,atmoSun,,atmoDisk]=arena.lighting;
    if(atmoAmbient)atmoAmbient.intensity=h.ambientPower;
    if(atmoSun)atmoSun.intensity=h.sunPower;
    if(scene.fog){
      scene.fog.color.set(h.fogColor);
      scene.fog.near=h.fogNear;
      scene.fog.far=h.fogFar;
    }
    const weight=Math.max(h.nightWeight,h.chaseWeight,h.borderDanger??0);
    if(weight>0.01||h.zoneActive){
      scene.background=horrorBgColor.set(scene.fog?h.fogColor:h.skyColor);
      scene.environmentIntensity=(horrorBaseEnvIntensity??scene.environmentIntensity)*Math.max(0.08,1-weight*0.88);
      if(atmoDisk){
        const sunFade=Math.max(0,Math.min(1,h.sunPower/Math.max(0.01,horrorEnv.sunPower||1)));
        if(atmoDisk.material)atmoDisk.material.opacity=sunFade;
        atmoDisk.visible=sunFade>0.005&&Boolean(horrorBaseDiskVisible);
      }
    }else{
      if(horrorBaseBg!==null)scene.background=horrorBaseBg;
      if(horrorBaseEnvIntensity!==null)scene.environmentIntensity=horrorBaseEnvIntensity;
      if(atmoDisk&&horrorBaseDiskVisible!==null){
        atmoDisk.visible=horrorBaseDiskVisible;
        if(atmoDisk.material)atmoDisk.material.opacity=1;
      }
    }
    const vOpacity=!inVR&&(h.chaseWeight>0.01||(h.borderDanger??0)>0.01)?Math.min(0.95,Math.max(0,h.vignette)):0;
    horrorVignette.style.display=vOpacity>0.01?'block':'none';
    horrorVignette.style.opacity=vOpacity.toFixed(3);
    const vhsOpacity=!inVR&&(h.vhs??0)>0.01?Math.min(0.75,h.vhs*0.85):0;
    horrorVhs.style.display=vhsOpacity>0.01?'block':'none';
    horrorVhs.style.opacity=vhsOpacity.toFixed(3);
    if(vhsOpacity>0.01){
      const yOff=Math.floor((time*0.06)%3);
      horrorVhs.style.backgroundPosition=`0 ${yOff}px`;
    }
    const gValue=!inVR?(h.grain??0):0;
    if(gValue>0.005){
      const gOpacity=Math.min(0.62,gValue*0.58);
      horrorGrainOverlay.style.display='block';
      horrorGrainOverlay.style.opacity=gOpacity.toFixed(3);
      if(time-lastHorrorGrainAt>=35||time<lastHorrorGrainAt){
        lastHorrorGrainAt=time;
        const jx=((Math.random()*56)-28)|0;
        const jy=((Math.random()*56)-28)|0;
        const bx=(Math.random()*128)|0;
        const by=(Math.random()*128)|0;
        horrorGrainOverlay.style.transform=`translate3d(${jx}px,${jy}px,0)`;
        horrorGrainOverlay.style.backgroundPosition=`${bx}px ${by}px`;
      }
    }else{
      horrorGrainOverlay.style.opacity='0';
      horrorGrainOverlay.style.display='none';
    }
    const nextFilter=!inVR&&(Math.abs((h.desat??1)-1)>0.01||Math.abs((h.contrast??1)-1)>0.01)
      ?`saturate(${(h.desat??1).toFixed(2)}) contrast(${(h.contrast??1).toFixed(2)})`
      :'';
    if(nextFilter!==lastHorrorFilter){
      renderer.domElement.style.filter=nextFilter;
      lastHorrorFilter=nextFilter;
    }
    heldItems.setLightScale?.(h.torchGain??1);
  }else{
    if(horrorCtrl)resetHorrorAtmosphere();
    if(activeSkyZone||zoneOnlyState){
      const [atmoAmbient,atmoSun]=arena.lighting;
      const baseEnv=maps.currentMap?.environment??null;
      const sig=maps.signature??'';
      if(!zoneOnlyState||zoneOnlyState.sig!==sig){
        zoneOnlyState={
          sig,
          baseBg:scene.background,
          baseFogColor:scene.fog?scene.fog.color.clone():null,
          baseFogNear:scene.fog?.near??20,
          baseFogFar:scene.fog?.far??120,
          baseSun:atmoSun?.intensity??1,
          baseAmbient:atmoAmbient?.intensity??1,
          bg:scene.background?.isColor?scene.background.clone():zoneBaseBgColor.set(baseEnv?.skyColor??'#808894').clone(),
          fogColor:scene.fog?scene.fog.color.clone():new T.Color(baseEnv?.fogColor??baseEnv?.skyColor??'#808894'),
          fogNear:scene.fog?.near??(baseEnv?.fogNear??20),
          fogFar:scene.fog?.far??(baseEnv?.fogFar??120),
          sun:atmoSun?.intensity??1,
          ambient:atmoAmbient?.intensity??1,
          fadeSeconds:1.2,
        };
      }
      if(activeSkyZone?.fadeSeconds)zoneOnlyState.fadeSeconds=activeSkyZone.fadeSeconds;
      const alpha=snapZoneNow?1:(1-Math.exp(-simDt*(3.2/Math.max(0.1,zoneOnlyState.fadeSeconds))));
      const targetBgHex=activeSkyZone?.skyColor??activeSkyZone?.fogColor;
      const targetFogHex=activeSkyZone?.fogColor??activeSkyZone?.skyColor;
      const tBg=targetBgHex?zoneBgColor.set(targetBgHex):(zoneOnlyState.baseBg?.isColor?zoneOnlyState.baseBg:zoneBaseBgColor.set(baseEnv?.skyColor??'#808894'));
      const tFog=targetFogHex?zoneFogTarget.set(targetFogHex):(zoneOnlyState.baseFogColor??tBg);
      const tNear=Number.isFinite(activeSkyZone?.fogNear)?activeSkyZone.fogNear:zoneOnlyState.baseFogNear;
      const tFar=Number.isFinite(activeSkyZone?.fogFar)?activeSkyZone.fogFar:zoneOnlyState.baseFogFar;
      const tSun=Number.isFinite(activeSkyZone?.sunPower)?activeSkyZone.sunPower:zoneOnlyState.baseSun;
      const tAmb=Number.isFinite(activeSkyZone?.ambientPower)?activeSkyZone.ambientPower:zoneOnlyState.baseAmbient;
      zoneOnlyState.bg.lerp(tBg,alpha);
      zoneOnlyState.fogColor.lerp(tFog,alpha);
      zoneOnlyState.fogNear=T.MathUtils.lerp(zoneOnlyState.fogNear,tNear,alpha);
      zoneOnlyState.fogFar=T.MathUtils.lerp(zoneOnlyState.fogFar,tFar,alpha);
      zoneOnlyState.sun=T.MathUtils.lerp(zoneOnlyState.sun,tSun,alpha);
      zoneOnlyState.ambient=T.MathUtils.lerp(zoneOnlyState.ambient,tAmb,alpha);
      if(activeSkyZone){
        scene.background=zoneOnlyState.bg;
        if(scene.fog){scene.fog.color.copy(zoneOnlyState.fogColor);scene.fog.near=zoneOnlyState.fogNear;scene.fog.far=zoneOnlyState.fogFar;}
        if(atmoSun)atmoSun.intensity=zoneOnlyState.sun;
        if(atmoAmbient)atmoAmbient.intensity=zoneOnlyState.ambient;
      }else{
        const diff=Math.abs(zoneOnlyState.bg.r-tBg.r)+Math.abs(zoneOnlyState.bg.g-tBg.g)+Math.abs(zoneOnlyState.bg.b-tBg.b)+Math.abs(zoneOnlyState.sun-tSun)+Math.abs(zoneOnlyState.ambient-tAmb);
        if(diff<0.01){
          if(zoneOnlyState.baseBg!==null)scene.background=zoneOnlyState.baseBg;
          if(scene.fog&&zoneOnlyState.baseFogColor){scene.fog.color.copy(zoneOnlyState.baseFogColor);scene.fog.near=zoneOnlyState.baseFogNear;scene.fog.far=zoneOnlyState.baseFogFar;}
          if(atmoSun)atmoSun.intensity=zoneOnlyState.baseSun;
          if(atmoAmbient)atmoAmbient.intensity=zoneOnlyState.baseAmbient;
          zoneOnlyState=null;
        }else{
          scene.background=zoneOnlyState.bg;
          if(scene.fog){scene.fog.color.copy(zoneOnlyState.fogColor);scene.fog.near=zoneOnlyState.fogNear;scene.fog.far=zoneOnlyState.fogFar;}
          if(atmoSun)atmoSun.intensity=zoneOnlyState.sun;
          if(atmoAmbient)atmoAmbient.intensity=zoneOnlyState.ambient;
        }
      }
    }
  }
  actions.clear();
  const debugStart=performance.now();
  debugView.update({settings,boxes:activeBoxes,bodies:remoteWorld?(settings.debugHitboxes?replicaBlockers():noBodies):objects,hands,locomotion,velocity,
    head:worldHead,neck,body:monkey.position,proxies:bodyProxies,gravity:currentGravity,appliedMove,playerActive:!spectating,inVR,viewQuaternion:avatarHead.quaternion});
  debugCpuMs=performance.now()-debugStart;
  if(!spectating&&time-diagAt>350){
    lastPlayerDiagnostics={simulationScale:speed,gravity:currentGravity,velocity:velocity.toArray(),
      grounded,torsoDegrees:[torsoTilt.x,torsoTilt.y].map(T.MathUtils.radToDeg),
      hands:inVR?locomotion.hands.map(({hand,normal,offset})=>!hand.valid?null:{
        side:hand.side,gripPosition:hand.gripPosition.toArray(),
        idleAlignmentMeters:point.copy(palmCenter).applyQuaternion(hand.mesh.quaternion).add(hand.target).add(appliedMove).distanceTo(hand.gripPosition),
        palmCenter:point.copy(palmCenter).applyQuaternion(hand.mesh.quaternion).add(hand.mesh.position).toArray(),
        contactCenter:point.copy(hand.mesh.position).add(offset).toArray(),
        normal:hand.surface?normal.toArray():null,surface:hand.surface?.name??hand.surface?.objectBody?.spec?.name??null,
      }):[]};
  }
  updatePropLights(remoteWorld);
  const far=renderer.xr.isPresenting?150:Math.max(210,maps.worldSize*1.5,maps.fogDistance+10);
  if(camera.far!==far){camera.far=far;camera.updateProjectionMatrix();}
  arena.centerSky(lightView,camera.far);
  arena.centerShadows(lightView);
  const interval=inVR?Math.max(55,145-shadowLevel()*9):25+(10-shadowLevel())*4;
  if(renderer.shadowMap.enabled&&time-lastShadowRender>=interval){
    renderer.shadowMap.needsUpdate=true;lastShadowRender=time;
  }
  if(sculptedAvatar){
    sculptedAvatar.root.visible=settings.body&&!spectating;
    if(sculptedAvatar.root.visible){
      const s=avatarWidth(settings.size);
      sculptedAvatar.root.quaternion.setFromAxisAngle(up,bodyYaw);
      sculptedAvatar.root.scale.setScalar(s);
      sculptedAvatar.root.position.copy(worldHead).sub(wristReach.copy(sculptedAvatar.headPivot)
        .multiplyScalar(s).applyQuaternion(sculptedAvatar.root.quaternion));
      sculptedAvatar.setFirstPerson(inVR);
      const speedRatio=Math.min(1,Math.hypot(velocity.x,velocity.z)*.28);
      const swing=Math.sin(time*.012)*speedRatio;
      if(!inVR)sculptHeadQuat.setFromEuler(sculptHeadEuler.set(pitch,0,0,'YXZ'));
      sculptedAvatar.updateFromHands({
        headQuaternion:inVR?headRotation:sculptHeadQuat,
        leftHand:{reach:.45+Math.max(0,swing)*.3,pitch:swing*45,yaw:0,pressure:hands[0].pressure},
        rightHand:{reach:.45+Math.max(0,-swing)*.3,pitch:-swing*45,yaw:0,pressure:hands[1].pressure},
      });
    }
  }
  if(pcAvatar){
    pcAvatar.root.visible=settings.body&&!inVR&&!spectating;
    if(pcAvatar.root.visible){
      pcAvatar.root.quaternion.setFromAxisAngle(up,bodyYaw);
      pcAvatar.root.scale.setScalar(avatarWidth(settings.size));
      pcAvatar.root.position.copy(worldHead).sub(wristReach.copy(pcAvatar.headPivot)
        .multiplyScalar(pcAvatar.root.scale.x).applyQuaternion(pcAvatar.root.quaternion));
      pcAvatar.setBend('head',pitch/(Math.PI/2));
      const swing=Math.sin(time*.012)*Math.min(.32,Math.hypot(velocity.x,velocity.z)*.07);
      for(const [side,sign] of [['left',1],['right',-1]]){
        pcAvatar.setBend(side+'Arm',swing*sign);
        pcAvatar.setBend(side+'Forearm',-.12-Math.max(0,swing*sign));
        pcAvatar.bones[side+'Hand'].visible=settings.hands;
      }
    }
  }
  phoneUI.flush();
  updateMirror(time,pose);
  const renderStart=performance.now();
  const bloomProfile=settings.bloom?arena.bloomProfile:null;
  const vrBloomRequested=inVR&&settings.bloom;
  // XR swapchains must be submitted by the native stereo renderer. Keep the
  // custom HDR eye compositor off until it is qualified on real headsets.
  const vrPostRendered=false;
  const useVrTrace=inVR&&settings.rayTrace;
  updateRayProbe(useVrTrace,objects);
  if(creatureCameraEffect&&time>=creatureCameraEffect.end)creatureCameraEffect=null;
  const cameraCue=creatureCameraEffect;
  const cueStrength=cameraCue?(cameraCue.end-time)/(cameraCue.end-cameraCue.start):0;
  const visibleField=Math.max(.35,settings.vrFov/100-(inVR&&cameraCue?cameraCue.action.vr*.55*cueStrength:0));
  if(cameraCue&&!inVR){
    reactionCamera.copy(camera.quaternion);
    camera.rotateZ(Math.sin((time-cameraCue.start)*.037)*cameraCue.action.shake*cueStrength*.065);
  }
  const wetView=maps.waterAt(lightView.x,lightView.z,lightView.y);
  const wetDepth=wetView?maps.waterHeight(wetView,lightView.x,lightView.z)-lightView.y:0;
  renderWaterReflection(maps.waterSurfaces,lightView,camera,time,!wetView&&!inVR&&!mobileScreen&&settings.reflections&&reflectionLevel()>=1,reflectionLevel());
  const restoreWaterView=waterVision(scene,wetView,wetDepth,time/1000);
  try{

    vrFovMask.material.uniforms.visibleField.value=visibleField;
    vrFovMask.visible=inVR&&visibleField<1;
    const bodyVisible=monkey.visible,rigVisible=pcAvatar?.root.visible;
    if(!inVR){
      if(pitch<-.52){monkey.visible=false;if(pcAvatar)pcAvatar.root.visible=false;}
      if(pcAvatar)pcAvatar.bones.head.visible=false;
    }
    try{
      caption.panel.visible=inVR&&hintUntil>time;
      updateWorldFade(inVR);
      const useScreenBloom=!inVR&&!worldFade.visible&&settings.bloom&&(!mobileScreen||!settings.auto||liveLevel>=4);
      if(!useScreenBloom||!screenBloom.render(scene,camera,arena.bloomProfile))renderer.render(scene,camera);
      if(inVR&&vrStartup){
        const {started,...stages}=vrStartup;
        diagnostics.record('xr-startup',{...stages,firstRenderedFrameMs:performance.now()-started});
        clearXrStartupTimer();vrStartup=null;xrStatus.textContent='Session VR active';
      }
    }finally{
      vrFovMask.visible=false;monkey.visible=bodyVisible;
      if(pcAvatar){pcAvatar.root.visible=rigVisible;pcAvatar.bones.head.visible=true;}
    }
  }finally{
    restoreWaterView();
    if(cameraCue&&!inVR)camera.quaternion.copy(reactionCamera);
  }
  renderSubmissionCpuMs=performance.now()-renderStart;
  maps.didRender();
  if(mobileGame&&!inVR)mobileGame.update({time,name:maps.name,fps,quality:liveLevel,auto:settings.auto,
    swimming:swimmingLast,holding:Boolean(desktopActor.held||desktopActor.remoteHeld),driving:Boolean(riddenVehicle),
    torch:desktopLampOn,hasTool:settings.toolActive,toolMode:toolModes[settings.toolMode-1],hasWeapon:settings.blasterActive,spectating,
    canMine:!spectator.role&&desktopActor.held?.spec.assetId==='spawn-pickaxe'});
  const frameDiagnostics={mode:inVR?'VR':'PC',frameMs:actual*1000,physicsCpuMs,debugCpuMs,mirrorCpuMs,renderSubmissionCpuMs,objects:remoteWorld?spectator.replicaCount:objects.length,
    moving:remoteWorld?null:objects.filter(o=>!o.owner&&!o.frozen&&!o.sleeping&&o.velocity.lengthSq()>.0001).length,
    physicsSubsteps:simulatesObjects?objectPhysicsStats.substeps:null,
    activePhysicsObjects:simulatesObjects?objectPhysicsStats.active:null,
    debugSegments:debugView.stats.segments,qualityActive:liveLevel};
  diagnostics.sample(frameDiagnostics);
  sampleSphereBenchmark(frameDiagnostics);
  if(time-diagAt>350){
    debugReadout.hidden=!(settings.debugForces||debugView.stats.truncated);
    if(!debugReadout.hidden)debugReadout.textContent='Vitesse joueur : '+velocity.length().toFixed(2)+' m/s · Gravité : '+currentGravity.toFixed(2)+' m/s² · Segments : '+debugView.stats.segments+(debugView.stats.truncated?' (budget atteint : augmenter Budget debug ou réduire la portée)':'');
  }
  {
    rawFrameMs[frameSampleIndex]=actual*1000;
    frameSampleIndex=(frameSampleIndex+1)%720;
    if(time-diagAt>350){
    diagAt=time;
    const {calls,triangles,lines,points}=renderer.info.render;
    renderStats={calls,triangles,lines,points,textures:renderer.info.memory.textures};
    updateAdvancedDebugHud(time,inVR);
    if(inVR)lastVR={
      refreshHz:renderer.xr.getSession()?.frameRate??null,targetFps:fpsGoal,supportedHz:refreshOptions.slice(),
      foveation:renderer.xr.getFoveation()??null,
      visualEffects:{post:vrPostRendered,bloom:false,rayTrace:useVrTrace,
        bloomRequested:vrBloomRequested,bloomSupported:false,bloomStrength:bloomProfile?.strength??0,renderPath:'native-xr'},
      eyeViewports:renderer.xr.getCamera().cameras.map(c=>({width:c.viewport?.z??null,height:c.viewport?.w??null})),
    };
    }
  }
}
