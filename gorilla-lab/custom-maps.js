import {advancePlatform} from './stage.js';
import {createArrivalGate,projectId} from './world-project.js';
import {applySurfaceMaterial} from './surface-materials.js';
import {createControlLabels,createTerminalScreen,terminalInput,toggleTerminalPower} from './terminal-runtime.js';
import {digImpactStrength,mineableImpact,recordOreStrike,terrainDigSettings} from './mining.js';
import {createExcavation} from './excavation.js';
import {createTransitField} from './transit-field.js';
import {makeWaterMesh,waterVolume,waterAt,waterSurfaceHeight,createWaterCausticsState,syncWaterCausticsState,applyWaterCaustics} from './water.js';
import {createMapLoadProfile} from './map-load-profile.js';
import {createMapTextureCache} from './map-textures.js';
import {encodeRoomMapLink,decodeRoomMapDocument,isEncodedRoomMap} from './room-map-link.js';
import {prepareProgressiveMap,decodeMapCore,putMapImage} from './progressive-map.js';

import {createTraffic} from './traffic.js';
import {clearLocalMap,writeLocalMap} from './map-storage.js';
import * as T from 'three';
import {createMapLights,mapLampMaterial} from './map-lights.js';
import {shouldKeepArenaAsset} from './arena-map-pieces.js';
import {tiledBox,transformUVs,applyWorldUVs,decorPrimitiveGeometry,rampGeometry,archGeometry,archBoxSpecs,stairsGeometry,vaultGeometry,vaultBoxSpecs,shaftGeometry,shaftBoxSpecs,pitGeometry,pitBoxSpecs,tunnelGeometry,tunnelBoxSpecs} from './texture-geometry.js';
import {terrainGeometry,updateTerrainGeometry,reducedTerrainGeometry,applyTerrainProjection,terrainCollider,terrainVegetation,updateVegetationVisibility,terrainInstanceBoxes,disposeVegetation,sculptTerrain,normalizeTerrain,resizeTerrain} from './terrain-edit.js';
import {freeMeshGeometry,applyFreeMeshTriplanar,freeMeshCollider} from './free-mesh.js';
import {applyMechanism} from './model-hinge.js';
import {boxCollider,colliderFor} from './physics.js';
import {createModelUnitGeometry,createModelMaterial,modelCollisionZones,modelStaticCollisionGeometries,modelCollisionGeometry,disposeModelMaterial,createMapModelPartGeometry,createModelPartMaterial,modelPartForTextureScale,modelBounds} from './model-pack.js';
import {mapCode,maxSyncedHinges} from './cloud-link.js';
import {parseMap,makePiece,snapPlacement,maxPieces,maxMapBytes,storageKey,downloadMap} from './map-format.js';

export function connectMaps({scene,arena,boot,isImmersive=()=>false,onReset,onVisual,getLevel,textureAnisotropy,lowTerrainDetail=()=>false,defaultObjects}){
  const builtBoxes=arena.boxes.slice();
  const replaceableMeshes=new Set(builtBoxes.filter(box=>box.half&&box.mesh?.isObject3D).map(box=>box.mesh));
  const group=new T.Group();scene.add(group);
  const traffic=createTraffic(scene),mapLights=createMapLights(scene);
  const meshRows=[],hingeRows=[],mirrorRows=[],history=[],triggerRows=[],dispenserRows=[],skyZoneRows=[],pickTargets=[];
  const touchRows=[],touchLatch=new WeakMap();
  const hingeById=new Map(),waters=[],propWaters=[],waveMeshes=[],waterSurfaces=[],transitFields=[];
  const causticsState=createWaterCausticsState();
  let causticsDirty=false;
  let insideTriggers=new Set(),waterTime=0;
  const arrivalGate=createArrivalGate();
  const loadProfile=createMapLoadProfile({report:detail=>window.dispatchEvent(new CustomEvent('gorilla-map-load',{detail}))});
  const headsetBrowser=/OculusBrowser|Quest/i.test(globalThis.navigator?.userAgent??'');
  const textures=createMapTextureCache({maxSize:2048,eager:true,anisotropy:textureAnisotropy,
    parallel:()=>headsetBrowser||isImmersive()?2:8,
    onOversize:()=>inform('Une texture a été ignorée : maximum 2048 px.')});
  let loadRequest=0,roomBase=null,loadedSource=null,progressiveRoom=null,projectMap=false;
  let packedRoute=null;
  const activeRoomArrival=()=>(roomBase||projectMap)?map?.roomArrival:null;
  let map=null, signature='', selection=-1,moving=-1,status='', lastGhostKey='';
  const slab=new T.BoxGeometry(1,1,1),ramp=rampGeometry();
  const ghost=new T.Mesh(slab,new T.MeshBasicMaterial({color:'#8be4b9',wireframe:true,transparent:true,opacity:.8,depthWrite:false}));
  ghost.visible=false;scene.add(ghost);
  const trace=new T.Raycaster(), rotatedNormal=new T.Vector3(), facing=new T.Vector3();
  const statusNode=document.querySelector('#map-note');
  function inform(message){status=message;statusNode.textContent=message;}
  function memo(){if(history.length>=20)history.shift();history.push(JSON.stringify(map));}
  function card(model){
    const base=arena.mapMaterial(model.material,model.normalMap||model.surfaceMaterial?Math.max(4,getLevel()):getLevel());
    if(!model.texture&&!model.normalMap&&!model.surfaceMaterial&&model.color==='#ffffff')return {material:base,custom:false};
    const material=model.surfaceMaterial?new T.MeshPhysicalMaterial({
      map:map?.arenaBase&&!model.texture?base.map:null,
    }):base.clone();
    material.onBeforeCompile=base.onBeforeCompile;
    material.customProgramCacheKey=base.customProgramCacheKey;
    if(model.surfaceMaterial)applySurfaceMaterial(material,model.surfaceMaterial);
    else material.color.multiply(new T.Color(model.color));
    applyWaterCaustics(material,causticsState);
    return {material,custom:true,ownTexture:model.texture?textures.acquire(model.texture,material):null};
  }
  function removeRow(row){
    group.remove(row.mesh);
    if(row.hinges){
      for(const source of row.terminals.values())source.screen?.dispose();
      if(row.labels){
        row.mesh.remove(row.labels);
        row.labels.geometry.dispose();
        row.labels.material.map.dispose();
        row.labels.material.dispose();
      }
      for(const mesh of row.mesh.children){mesh.geometry.dispose();disposeModelMaterial(mesh.material);}
      return;
    }
    (row.fullGeometry??row.mesh.geometry).dispose();
    row.lowGeometry?.dispose();
    if(row.vegetation)disposeVegetation(row.vegetation);
    if(row.custom){row.ownTexture?.materials.delete(row.mesh.material);row.ownNormal?.materials.delete(row.mesh.material);if(row.model)disposeModelMaterial(row.mesh.material);else row.mesh.material.dispose();}
  }
  const neutralPosition=new T.Vector3(),neutralRotation=new T.Quaternion();
  function moveHinges(row){
    row.mesh.updateMatrixWorld(true);
    for(const hinge of row.hinges){
      for(const {mesh,collider,center} of [hinge,...hinge.children]){
        applyMechanism(mesh,hinge.pivot,neutralPosition,neutralRotation,hinge.config,hinge.progress,hinge.distanceScale);
        if(!collider)continue;
        collider.position.copy(center).applyQuaternion(mesh.quaternion).add(mesh.position).applyMatrix4(row.mesh.matrixWorld);
        row.mesh.getWorldQuaternion(collider.quaternion).multiply(mesh.quaternion);
      }
    }
    row.mesh.updateMatrixWorld(true);
  }
  function makeHingedRow(piece,index,dimensions){
    const {model}=piece,root=new T.Group();
    root.position.set(piece.x,piece.y,piece.z);
    root.rotation.set(...[piece.pitch,piece.yaw,piece.roll??0].map(T.MathUtils.degToRad),'YXZ');
    root.userData.mapIndex=index;
    group.add(root);
    const bounds=modelBounds(model),center=bounds.getCenter(new T.Vector3());
    const ratio=dimensions.clone().divide(bounds.getSize(new T.Vector3()).max(new T.Vector3(.00001,.00001,.00001)));
    const row={mesh:root,hinges:[],colliders:[],model:true,targets:new Map(),terminals:new Map(),controls:[]};
    const articulated=model.parts.some(part=>part.hinge);
    const zones=modelCollisionZones(articulated?{...model,partCollisions:true}:model,dimensions);
    if(zones===null)row.colliders.push(globalModelCollider(piece,dimensions,root));
    const attached=[];
    let zoneIndex=0;
    root.updateMatrixWorld(true);
    for(const [partIndex,part] of model.parts.entries()){
      const geometry=createMapModelPartGeometry(part,ratio,piece.modelTextureScale);
      geometry.translate(-center.x,-center.y,-center.z).scale(ratio.x,ratio.y,ratio.z);
      const mesh=new T.Mesh(geometry,createModelPartMaterial(modelPartForTextureScale(part,piece.modelTextureScale)));
      mesh.userData.mapIndex=index;mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);
      if(part.zone==='trigger'){mesh.visible=false;mesh.castShadow=false;}
      if(part.actionId)row.targets.set(part.actionId,{mesh,hinge:null,lightOn:false,
        originalEmission:mesh.material.emissive?.clone()});
      if(part.reaction?.phase==='use'){
        const source={row,part,mesh};
        mesh.userData.reaction=source;
        const {mode}=part.reaction;
        if(mode)row.controls.push(source);
        if(mode==='terminal'&&part.actionId)row.terminals.set(part.actionId,source);
      }
      if(part.zone==='trigger')mesh.userData.triggerVolume=true;
      const zone=zones?.length&&part.zone!=='pass'?zones[zoneIndex++]:null;
      let collider=null;
      if(zone){
        const half=zone.size.clone().multiplyScalar(.5);
        const position=root.localToWorld(zone.center.clone());
        const quaternion=root.quaternion.clone();
        if(zone.mode==='trigger'){
          triggerRows.push({name:zone.name,model:piece.name,position,notice:zone.notice,portal:zone.portal,
            reaction:part.reaction,sourceRow:row,inverse:quaternion.invert(),bounds:new T.Box3(half.clone().negate(),half)});
        }else{
          collider={position,quaternion,half,min:half.clone().negate(),shape:boxCollider(half),
            friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,zone:true,type:piece.material};
          row.colliders.push(collider);
        }
      }
      if(part.group&&!part.hinge&&part.zone!=='trigger')attached.push({group:part.group,mesh,collider,center:zone?.center});
      if(part.hinge){
        const pivot=new T.Vector3(...part.hinge.pivot).sub(center).multiply(ratio);
        const id=index*100+partIndex+1;
        const hinge={id,mesh,pivot,collider,group:part.group,children:[],center:zone?.center,config:part.hinge,distanceScale:ratio[part.hinge.axis??'y'],progress:0,target:0,remoteProgress:0};
        row.hinges.push(hinge);hingeById.set(id,hinge);mesh.userData.hingeId=id;
        if(part.actionId)row.targets.get(part.actionId).hinge=hinge;
      }
    }
    for(const child of attached){
      const parent=row.hinges.find(hinge=>hinge.group===child.group);
      if(parent){parent.children.push(child);child.mesh.userData.hingeId=parent.id;}
    }
    const keys=row.controls.filter(({part})=>['key','dial','power'].includes(part.reaction.mode));
    for(const {part} of keys){
      const target=row.terminals.get(part.reaction.terminal);
      if(!target)continue;
      target.terminalState??={active:false,page:0,line:'',submitted:''};
      if(part.reaction.mode==='power'&&!target.screen){
        target.screen=createTerminalScreen(target.mesh);
        target.screen?.draw(target.terminalState,target.part.reaction);
      }
    }
    if(typeof document!=='undefined')row.labels=createControlLabels(keys);
    if(row.labels)root.add(row.labels);
    if(row.controls.length){
      row.touchBounds=new T.Box3();
      for(const {mesh} of row.controls){
        mesh.geometry.computeBoundingBox();
        row.touchBounds.union(mesh.geometry.boundingBox);
      }
      touchRows.push(row);
    }
    moveHinges(row);
    return row;
  }
  function updateHinges(dt,enabled,remote=false){
    const now=performance.now();
    for(const row of hingeRows){
      for(const source of row.terminals.values())if(source.terminalState?.bootUntil)
        source.screen?.update(source.terminalState,source.part.reaction,now);
      let moved=false;
      for(const hinge of row.hinges){
        if(remote){
          const error=hinge.remoteProgress-hinge.progress;
          if(!error)continue;
          hinge.progress=Math.abs(error)<.003?hinge.remoteProgress:hinge.progress+error*(1-Math.exp(-dt*24));
          moved=true;continue;
        }
        const goal=enabled?hinge.target:0;
        if(!enabled)hinge.target=0;
        if(hinge.holdUntil&&performance.now()>=hinge.holdUntil){hinge.target=0;hinge.holdUntil=0;}
        if(hinge.progress===goal)continue;
        const step=dt/hinge.config.seconds;
        hinge.progress=goal?Math.min(goal,hinge.progress+step):Math.max(0,hinge.progress-step);
        moved=true;
      }
      if(moved)moveHinges(row);
    }
  }
  function pickPiece(origin,direction){
    trace.set(origin,direction);trace.far=3.5;
    return trace.intersectObjects(pickTargets,false).find(({object})=>object.visible&&object.parent?.visible);
  }
  function pickHinge(origin,direction){
    return hingeRows.length?hingeById.get(pickPiece(origin,direction)?.object.userData.hingeId):null;
  }
  let hasUseReaction=false,hasWorldInteraction=false;
  function performReaction(row,reaction,position,ownsDoors){
    const door=row.targets.get(reaction.door)?.hinge;
    if(door&&ownsDoors&&reaction.doorState!=='hold')door.target=reaction.doorState==='toggle'?1-door.target:Number(reaction.doorState==='open');
    const light=row.targets.get(reaction.light);
    if(light?.originalEmission){
      light.lightOn=reaction.lightState==='toggle'?!light.lightOn:reaction.lightState==='on';
      const color=light.mesh.material.emissive;
      if(light.lightOn)color.set(reaction.lightColor);
      else color.copy(light.originalEmission);
    }
    if(!reaction.sound&&!reaction.signal&&!door&&!light?.originalEmission)return null;
    return {
      ...(reaction.sound?{cue:{name:reaction.sound,volume:reaction.soundVolume,at:position.toArray()}}:{}),
      ...(reaction.signal?{signal:reaction.signal}:{}),
    };
  }
  function interactReaction(origin,direction,ownsDoors,held,dock,turn){
    if(!hasUseReaction&&!hasWorldInteraction)return null;
    const hit=pickPiece(origin,direction),source=hit?.object.userData.reaction;
    const piece=map?.pieces[hit?.object.userData.mapIndex??hit?.object.parent?.userData.mapIndex];
    if(!turn&&piece?.worldLink?.mode==='use')return {phase:'use',part:piece.name,worldLink:piece.worldLink};
    if(!source||turn&&source.part.reaction.mode!=='dial')return null;
    return activateControl(source,hit.point,ownsDoors,held,dock,turn);
  }
  function activateControl(source,point,ownsDoors,held,dock,turn){
    const object=source.mesh;
    const config=source.part.reaction;
    const now=performance.now();
    if(config.mode&&now<(source.readyAt??0))return {phase:'use'};
    if(config.receiver){
      if(!dock)return {phase:'use',notice:'Le raccordement de la batterie se fait en solo.'};
      const socket=source.row;
      if(socket.battery&&!socket.battery.frozen)socket.battery=null;
      if(socket.battery)return {phase:'use',notice:'Station alimentée.'};
      if(held?.spec.id!==config.receiver)return {phase:'use',notice:'Prends le module de réserve, puis vise le logement et appuie sur E.'};
      socket.battery=held;
      if(!object.geometry.boundingBox)object.geometry.computeBoundingBox();
      const position=object.localToWorld(object.geometry.boundingBox.getCenter(new T.Vector3()));
      dock(held,position,source.row.mesh.quaternion);
    }
    if(config.mode)source.readyAt=now+config.cooldown*1000;
    if(config.mode==='power'){
      const target=source.row.terminals.get(config.terminal),state=target?.terminalState;
      if(!state)return {phase:'use',notice:'Écran non relié.'};
      toggleTerminalPower(state,now);
      target.screen??=createTerminalScreen(target.mesh);
      target.screen?.draw(state,target.part.reaction);
      return {phase:'use',part:source.part.name,
        notice:state.active?'Démarrage du terminal…':'Terminal éteint.',...performReaction(source.row,config,point,ownsDoors)};
    }
    if(config.mode==='key'||config.mode==='dial'){
      const target=source.row.terminals.get(config.terminal),state=target?.terminalState;
      if(!state?.active)return {phase:'use',notice:target?'Allume d’abord le terminal.':'Écran non relié.'};
      if(state.bootUntil&&now<state.bootUntil)return {phase:'use',notice:'Démarrage du terminal…'};
      const key=config.mode==='dial'?'Dial':config.key;
      const options=target.part.reaction.options;
      const submit=terminalInput(state,key,options?.length||target.part.reaction.pages?.length||1,turn,now,Boolean(options?.length));
      target.screen?.draw(state,target.part.reaction);
      const cue=performReaction(source.row,config,point,ownsDoors);
      if(submit&&options?.length)return {phase:'use',part:source.part.name,terminalOption:options[state.page],...(cue?.cue?{cue:cue.cue}:{})};
      const event=submit?performReaction(source.row,target.part.reaction,point,ownsDoors):null;
      return {phase:'use',part:source.part.name,terminal:{key,page:state.page,line:state.line,submitted:state.submitted},
        ...event,...cue};
    }
    if(config.mode==='terminal'){
      if(source.row.controls.some(control=>control.part.reaction.mode==='power'&&control.part.reaction.terminal===source.part.actionId))
        return {phase:'use',notice:'Utilise le bouton Marche à côté de l’écran.'};
      source.active=!source.active;
      if(source.terminalState){
        source.terminalState.active=source.active;
        source.screen??=createTerminalScreen(object);
        source.screen?.draw(source.terminalState,config);
      }
      const emission=object.material.emissive;
      if(emission){
        source.idleEmission??=emission.clone();
        if(source.active)emission.set('#125652');
        else emission.copy(source.idleEmission);
      }
      if(source.terminalState)return {phase:'use',part:source.part.name,
        notice:source.active?(config.messageOn||'Terminal en ligne'):(config.messageOff||'Terminal hors ligne'),
        ...(config.sound?{cue:{name:config.sound,volume:config.soundVolume,at:point.toArray()}}:{})};
      if(!source.active)return {phase:'use',part:source.part.name,notice:config.messageOff||'Terminal hors ligne'};
    }
    const reaction=performReaction(source.row,config,point,ownsDoors);
    const notice=config.receiver?'Batterie raccordée : circuit alimenté.':
      config.messageOn||(config.mode==='terminal'?'Terminal en ligne':config.mode==='button'?'Bouton actionné':'');
    return reaction||notice?{phase:'use',part:source.part.name,...(notice?{notice}:{}),...reaction}:null;
  }
  const touchLocal=new T.Vector3(),touchCenter=new T.Vector3();
  const touchBounds=new T.Box3();
  function touchReaction(hand,ownsDoors,enabled){
    if(!enabled){touchLatch.delete(hand);return null;}
    const position=hand.mesh.position;
    let nearest=null,distance=Infinity;
    for(const row of touchRows){
      if(!row.mesh.visible)continue;
      row.mesh.worldToLocal(touchLocal.copy(position));
      if(!row.hinges.length&&!touchBounds.copy(row.touchBounds).expandByScalar(.025).containsPoint(touchLocal))continue;
      for(const source of row.controls){
        const {mesh}=source;
        if(row.hinges.length)mesh.worldToLocal(touchLocal.copy(position));
        const bounds=mesh.geometry.boundingBox;
        if(!touchBounds.copy(bounds).expandByScalar(.018).containsPoint(touchLocal))continue;
        const d=touchLocal.distanceToSquared(bounds.getCenter(touchCenter));
        if(d<distance){nearest=source;distance=d;}
      }
    }
    const previous=touchLatch.get(hand);
    if(previous===nearest)return null;
    touchLatch.set(hand,nearest);
    return nearest?activateControl(nearest,position,ownsDoors,undefined,null):null;
  }
  function toggleHinge(hinge,online){
    if(online&&hingeById.size>maxSyncedHinges)return 'Trop de portes à synchroniser sur cette carte.';
    hinge.target=1-hinge.target;
    return hinge.target?'Ouverture':'Fermeture';
  }
  function interactHinge(origin,direction,enabled,request,online=false){
    const hinge=pickHinge(origin,direction);
    if(!hinge)return false;
    if(request)return request(hinge.id)?'Demande envoyée à l’hôte.':'Porte indisponible chez l’hôte.';
    return enabled?toggleHinge(hinge,online):'Attends la connexion à l’hôte.';
  }
  const hingeCenter=new T.Vector3(),hingeDirection=new T.Vector3();
  function receiveHingeRequest(id,point){
    const hinge=hingeById.get(id);
    if(!hinge||hingeById.size>maxSyncedHinges)return false;
    const {mesh}=hinge;
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
    mesh.localToWorld(mesh.geometry.boundingBox.getCenter(hingeCenter));
    hingeDirection.copy(hingeCenter).sub(point);
    if(hingeDirection.lengthSq()>3.65**2||pickHinge(point,hingeDirection.normalize())!==hinge)return false;
    toggleHinge(hinge,true);
    return true;
  }
  function hingeSnapshot(){
    const states=[];
    for(const hinge of hingeById.values())if(hinge.progress>0)states.push({id:hinge.id,progress:hinge.progress});
    return states;
  }
  function receiveHinges(states,initial){
    const targets=new Map(states.map(state=>[state.id,state.progress]));
    for(const row of hingeRows){
      for(const hinge of row.hinges){
        hinge.remoteProgress=targets.get(hinge.id)??0;
        if(initial)hinge.progress=hinge.remoteProgress;
      }
      if(initial)moveHinges(row);
    }
  }
  function globalModelCollider(piece,dimensions,mesh){
    const collisionGeometry=modelCollisionGeometry(piece.model,dimensions);
    collisionGeometry.computeBoundingBox();const bounds=collisionGeometry.boundingBox;
    const half=new T.Vector3(Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x)),
      Math.max(Math.abs(bounds.min.y),Math.abs(bounds.max.y)),Math.max(Math.abs(bounds.min.z),Math.abs(bounds.max.z)));
    const shape=colliderFor(collisionGeometry);collisionGeometry.dispose();
    return {mesh,position:mesh.position,quaternion:mesh.quaternion,half,min:half.clone().negate(),
      shape,radius:shape.radius,friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,zone:true,type:piece.material};
  }
  function makeRow(piece,index){
    if(piece.worldLink?.mode==='discrete'){
      const mesh=new T.Mesh(new T.BoxGeometry(piece.w,piece.h,piece.d),new T.MeshBasicMaterial());
      mesh.position.set(piece.x,piece.y,piece.z);mesh.visible=false;
      group.add(mesh);
      return {mesh,custom:true,colliders:[]};
    }
    if(piece.worldLink?.mode==='portal'||piece.sceneryId==='transit-field'&&!piece.solid){
      const mesh=createTransitField(piece);
      mesh.userData.mapIndex=index;
      mesh.rotation.set(T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ');
      group.add(mesh);transitFields.push(mesh);
      return {mesh,custom:true,colliders:[]};
    }
    if(piece.water){
      const mesh=makeWaterMesh(piece,textures);
      mesh.position.set(piece.x,piece.y,piece.z);
      mesh.scale.set(piece.w,piece.h,piece.d);
      mesh.rotation.y=T.MathUtils.degToRad(piece.yaw);
      mesh.userData.mapIndex=index;
      group.add(mesh);
      const volume=waterVolume(piece);
      waters.push(volume);
      causticsDirty=true;
      waterSurfaces.push({mesh,volume});
      if(volume.config.affectProps)propWaters.push(volume);
      if(mesh.userData.animatedWater)waveMeshes.push(mesh);
      return {mesh,custom:true,colliders:[],ownTexture:mesh.userData.textureEntry};
    }
    if(piece.model){
      const dimensions=new T.Vector3(piece.w,piece.h,piece.d);
      if(piece.model.parts.some(part=>part.reaction?.phase==='use'))hasUseReaction=true;
      if(piece.model.parts.some(part=>part.hinge||part.reaction))return makeHingedRow(piece,index,dimensions);
      const geometry=createModelUnitGeometry(piece.model,dimensions,piece.modelTextureScale);
      geometry.scale(piece.w,piece.h,piece.d);
      const material=createModelMaterial(piece.model,piece.modelTextureScale);
      if(piece.normalMap){
        for(const mat of Array.isArray(material)?material:[material]){
          if(textures.acquire(piece.normalMap,mat,'normalMap')&&mat.normalScale){
            mat.normalScale.setScalar(piece.normalStrength??1);
          }
        }
      }
      const mesh=new T.Mesh(geometry,material);
      mesh.position.set(piece.x,piece.y,piece.z);
      mesh.rotation.set(T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ');
      mesh.castShadow=mesh.receiveShadow=true;
      if(piece.model.parts.every(part=>part.zone==='trigger')){mesh.visible=false;mesh.castShadow=false;}
      mesh.userData.mapIndex=index;
      if(piece.model.kind==='prop')mesh.visible=false; // Dynamic prop is spawned by the object physics system.
      group.add(mesh);
      const staticHulls=piece.solid?modelStaticCollisionGeometries(piece.model,dimensions):null;
      if(staticHulls){
        const colliders=staticHulls.map(hull=>{
          hull.computeBoundingBox();
          const center=hull.boundingBox.getCenter(new T.Vector3()),half=hull.boundingBox.getSize(new T.Vector3()).multiplyScalar(.5);
          hull.translate(-center.x,-center.y,-center.z);
          const shape=colliderFor(hull);
          hull.dispose();
          return {mesh,position:center.applyQuaternion(mesh.quaternion).add(mesh.position),quaternion:mesh.quaternion,half,
            min:half.clone().negate(),shape,radius:shape.radius,friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,
            zone:true,type:piece.material};
        });
        return {mesh,colliders,custom:true,model:true};
      }
      const zones=modelCollisionZones(piece.model,dimensions);
      if(zones){
        const colliders=[];
        for(const zone of zones){
          const half=zone.size.clone().multiplyScalar(.5);
          const position=zone.center.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
          const quaternion=mesh.quaternion.clone();
          if(zone.mode==='trigger'){
            triggerRows.push({name:zone.name,model:piece.name,position,notice:zone.notice,portal:zone.portal,
              inverse:quaternion.invert(),bounds:new T.Box3(half.clone().negate(),half)});
          }else colliders.push({position,quaternion,half,min:half.clone().negate(),shape:boxCollider(half),
            friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,zone:true,type:piece.material});
        }
        return {mesh,colliders,custom:true,model:true};
      }
      const collider=globalModelCollider(piece,dimensions,mesh);
      return {mesh,collider,custom:true,model:true};
    }
    let {material,custom,ownTexture}=piece.lamp?{material:mapLampMaterial(piece),custom:true}:card(piece);
    if(piece.lamp&&piece.texture)ownTexture=textures.acquire(piece.texture,material);
    const ownNormal=piece.normalMap?textures.acquire(piece.normalMap,material,'normalMap'):null;
    if(ownNormal)material.normalScale.setScalar(piece.normalStrength);
    if(piece.terrain){
      if(!custom){
        const base=material;
        material=base.clone();material.onBeforeCompile=base.onBeforeCompile;
        material.customProgramCacheKey=base.customProgramCacheKey;custom=true;
      }
      material.side=(piece.terrain.thickness>0||piece.terrain.singleSided||(piece.terrain.projection==='regolith'&&Math.min(piece.w,piece.d)>=128))?T.FrontSide:T.DoubleSide;
      if(piece.terrain.projection==='regolith')material.flatShading=false;
      applyTerrainProjection(material,piece);
    }
    if(piece.freeMesh){
      material.side=T.DoubleSide;
      material.flatShading=false;
      applyFreeMeshTriplanar(material,piece);
      const fmGeo=freeMeshGeometry(piece.freeMesh);
      const fmMesh=new T.Mesh(fmGeo,material);
      fmMesh.position.set(piece.x,piece.y,piece.z);
      fmMesh.rotation.set(T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ');
      fmMesh.castShadow=fmMesh.receiveShadow=true;
      fmMesh.userData.mapIndex=index;
      group.add(fmMesh);
      return {mesh:fmMesh,collider:freeMeshCollider(piece,fmMesh),custom,ownTexture,ownNormal};
    }
    const excavation=piece.excavation?createExcavation(piece):null;
    const geometry=excavation?.geometry??(piece.terrain?terrainGeometry(piece):piece.primitive==='ramp'?rampGeometry(piece.w,piece.h,piece.d):piece.primitive==='arch'?archGeometry(piece.w,piece.h,piece.d):piece.primitive==='stairs'?stairsGeometry(piece.w,piece.h,piece.d):piece.primitive==='vault'?vaultGeometry(piece.w,piece.h,piece.d):piece.primitive==='shaft'?shaftGeometry(piece.w,piece.h,piece.d):piece.primitive==='pit'?pitGeometry(piece.w,piece.h,piece.d):piece.primitive==='tunnel'?tunnelGeometry(piece.w,piece.h,piece.d):piece.primitive&&piece.primitive!=='box'
      ?decorPrimitiveGeometry(piece.primitive,piece.w,piece.h,piece.d).scale(piece.w,piece.h,piece.d)
      :tiledBox(piece.w,piece.h,piece.d));
    if(!excavation&&!piece.terrain&&piece.worldUv)applyWorldUVs(geometry,piece);
    const mesh=new T.Mesh(excavation?geometry:transformUVs(geometry,piece),material);
    mesh.position.set(piece.x,piece.y,piece.z);
    mesh.rotation.set(T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ');
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.userData.mapIndex=index;
    if(piece.lamp){mesh.castShadow=false;if(piece.lamp.hidden)mesh.visible=false;}
    if(piece.sceneryId==='lab-mirror')mesh.userData.mirrorSize={w:piece.w,h:piece.h,d:piece.d};
    group.add(mesh);
    if(excavation)return {mesh,colliders:excavation.colliders,excavation,custom,ownTexture,ownNormal};
    if(piece.primitive==='arch'||piece.primitive==='vault'||piece.primitive==='shaft'||piece.primitive==='pit'||piece.primitive==='tunnel'){
      const specs=piece.primitive==='vault'?vaultBoxSpecs(piece.w,piece.h,piece.d):piece.primitive==='shaft'?shaftBoxSpecs(piece.w,piece.h,piece.d):piece.primitive==='pit'?pitBoxSpecs(piece.w,piece.h,piece.d):piece.primitive==='tunnel'?tunnelBoxSpecs(piece.w,piece.h,piece.d):archBoxSpecs(piece.w,piece.h,piece.d);
      const colliders=specs.map(part=>{
        const partHalf=new T.Vector3(part.w/2,part.h/2,part.d/2);
        const center=new T.Vector3(part.x,part.y,part.z).applyQuaternion(mesh.quaternion).add(mesh.position);
        const quaternion=part.yaw||part.roll?mesh.quaternion.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(0,part.yaw??0,part.roll??0,'YXZ'))):mesh.quaternion.clone();
        return {mesh,position:center,quaternion,half:partHalf,min:partHalf.clone().negate(),
          shape:boxCollider(partHalf),friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,zone:true,type:piece.material};
      });
      return {mesh,colliders,custom,ownTexture,ownNormal};
    }
    const half=new T.Vector3(piece.w/2,piece.h/2,piece.d/2);
    const isSloped=piece.primitive==='ramp'||piece.primitive==='stairs';
    const slopeGeo=piece.primitive==='stairs'?rampGeometry(piece.w,piece.h,piece.d):geometry;
    const collider={mesh,position:mesh.position,quaternion:mesh.quaternion,half,min:half.clone().negate(),
      convex:isSloped,shape:isSloped?colliderFor(slopeGeo):boxCollider(half),friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,zone:true,type:piece.material};
    if(piece.primitive==='stairs')slopeGeo.dispose();
    if(!piece.terrain)return {mesh,collider,custom,ownTexture,ownNormal};
    if(piece.terrain.projection==='regolith')mesh.castShadow=false;
    const vegetation=terrainVegetation(piece);
    if(vegetation)mesh.add(vegetation);
    const diggablePiece=piece.solid&&piece.terrain.diggable?{...piece,terrain:{...piece.terrain}}:null;
    return {mesh,collider:terrainCollider(diggablePiece??piece,mesh),custom,ownTexture,ownNormal,vegetation,
      fullGeometry:geometry,diggablePiece};
  }
  const scars=new Map(),pendingDig=new Map(),pendingOre=new Map(),pendingExcavation=new Map();
  let nextDig=0;
  function queueTerrainImpact(body,box,point,speed,normal){
    const asset=body.spec?.assetId;
    if(![point.x,point.y,point.z].every(Number.isFinite))return false;
    const excavation=box.excavation;
    if(excavation){
      if(!mineableImpact(asset,speed,excavation.hardness*3.35))return false;
      if(speed>(pendingExcavation.get(excavation)?.speed??0))
        pendingExcavation.set(excavation,{point:new T.Vector3(point.x,point.y,point.z),speed,normal:normal?.clone()});
      return true;
    }
    const node=box.oreNode;
    if(node){
      if(!mineableImpact(asset,speed))return false;
      if(node.remaining>0&&!pendingOre.has(node))pendingOre.set(node,{x:point.x,y:point.y,z:point.z});
      return node.remaining>0;
    }
    const row=box.diggableTerrainRow;
    if(!row||!mineableImpact(asset,speed,terrainDigSettings(row.diggablePiece.terrain).hardness))return false;
    const previous=pendingDig.get(row);
    if(!previous||speed>previous.speed)pendingDig.set(row,{x:point.x,y:point.y,z:point.z,speed});
    return true;
  }
  function updateDigging(now,player,onDrop=()=>{}){
    if(pendingExcavation.size&&now>=nextDig){
      const [volume,hit]=pendingExcavation.entries().next().value;
      if(volume.strike(hit.point,hit.speed,hit.normal)){
        for(let i=arena.boxes.length-1;i>=0;i--)if(arena.boxes[i].excavation===volume)arena.boxes.splice(i,1);
        arena.boxes.push(...volume.colliders);
        nextDig=now+180;
      }
    }
    pendingExcavation.clear();
    for(const [node,point] of pendingOre){
      if(now<node.nextStrike)continue;
      node.nextStrike=now+240;
      if(recordOreStrike(node,node.ore))onDrop(node.ore,point,node.remaining);
    }
    pendingOre.clear();
    if(pendingDig.size&&now>=nextDig){
      const [row,hit]=pendingDig.entries().next().value;
      const piece=row.diggablePiece;
      let scar=scars.get(row);
      const original=scar?scar.original:piece.terrain.heights;
      const {hardness,radius,depth}=terrainDigSettings(piece.terrain);
      const changedVertices=[];
      if(sculptTerrain(piece,hit.x,hit.z,{mode:'lower',radius,strength:digImpactStrength(hit.speed,hardness),
        excavationDepth:depth,originalOffsets:original,reuseOffsets:Boolean(scar),changedVertices})){
        if(!scar){scar={original,emptySince:null,strikes:0,remaining:piece.terrain.oreYield??0};scars.set(row,scar);}
        if(piece.terrain.ore&&recordOreStrike(scar,piece.terrain.ore))onDrop(piece.terrain.ore,hit,scar.remaining);
        scar.emptySince=null;
        updateTerrainGeometry(row.fullGeometry,piece,changedVertices);
        nextDig=now+180;
      }
    }
    pendingDig.clear();
    for(const [row,scar] of scars){
      const piece=row.diggablePiece;
      const delay=piece.terrain.digResetSeconds;
      if(!delay)continue;
      const box=row.collider;
      const occupied=player.x>=box.xMin-.5&&player.x<=box.xMax+.5&&player.z>=box.zMin-.5&&player.z<=box.zMax+.5;
      if(occupied){scar.emptySince=null;continue;}
      scar.emptySince??=now;
      if(now-scar.emptySince<delay*1000)continue;
      piece.terrain.heights=scar.original;
      updateTerrainGeometry(row.fullGeometry,piece);
      scars.delete(row);
    }
  }
  function refreshMaterials(){
    textures.refreshFiltering();
    for(const row of meshRows){
      const model=map?.pieces[row.mesh.userData.mapIndex];
      if(!model)continue;
      if(row.fullGeometry&&!model.terrain?.diggable&&model.terrain?.projection==='regolith'&&model.terrain.detail>128&&Math.min(model.w,model.d)>=128){
        if(lowTerrainDetail()){
          row.lowGeometry??=transformUVs(reducedTerrainGeometry(model,128),model);
          row.mesh.geometry=row.lowGeometry;
        }else row.mesh.geometry=row.fullGeometry;
      }
      if((model.worldLink&&model.worldLink.mode!=='use')||row.ownTexture||row.model||model.normalMap||model.lamp||model.water||model.surfaceMaterial&&!map.arenaBase||model.sceneryId==='transit-field')continue;
      const base=arena.mapMaterial(model.material,getLevel());
      if(!row.custom)row.mesh.material=base;
      else if(row.mesh.material.map!==base.map){
        row.mesh.material.map=base.map;row.mesh.material.needsUpdate=true;
      }
    }
  }
  const flights=[],platforms=[],vegetationRows=[];let elapsed=0;
  const vegetationStats={chunksVisible:0,chunksTotal:0,instancesVisible:0,instancesTotal:0};
  function updateVegetation(cameraPos,fogFar=0,lodScale=1,inVR=false,showOptional=true,enableLod=true){
    vegetationStats.chunksVisible=vegetationStats.chunksTotal=vegetationStats.instancesVisible=vegetationStats.instancesTotal=0;
    for(const entry of vegetationRows)updateVegetationVisibility(entry.group,cameraPos,entry.mesh,fogFar,vegetationStats,lodScale,inVR,Infinity,showOptional,enableLod);
  }
  function updateFlights(time,dt,online){
    elapsed+=dt;
    const clock=online?Date.now()/1000:elapsed;
    for(const row of platforms)advancePlatform(row,clock);
    traffic.update(time);
    for(const {mesh,piece:{x,y,z,yaw,flight}} of flights){
      const angle=time/flight.seconds*Math.PI*2+T.MathUtils.degToRad(flight.phase);
      const sin=Math.sin(angle),cos=Math.cos(angle);
      mesh.position.set(x+flight.x*cos,y+flight.rise*Math.sin(angle*2),z+flight.z*sin);
      mesh.rotation.y=T.MathUtils.degToRad(yaw)+Math.atan2(flight.x*sin,-flight.z*cos);
    }
  }
  let worldLimits=null;
  const worldBox=new T.Box3(),pieceBox=new T.Box3();
  function rebuild(serialized=map?JSON.stringify(map):null,preparedSignature){
    scars.clear();pendingDig.clear();pendingOre.clear();pendingExcavation.clear();nextDig=0;
    progressiveRoom=null;waters.length=propWaters.length=waveMeshes.length=waterSurfaces.length=transitFields.length=0;
    syncWaterCausticsState(causticsState,waters);
    for(const row of meshRows)removeRow(row);
    meshRows.length=hingeRows.length=touchRows.length=pickTargets.length=0;hingeById.clear();
    platforms.length=0;vegetationRows.length=0;elapsed=0;flights.length=0;mirrorRows.length=0;triggerRows.length=0;dispenserRows.length=0;skyZoneRows.length=0;insideTriggers.clear();hasUseReaction=hasWorldInteraction=false;
    const nodes=map?.pieces??[];
    traffic.set(map?.traffic);mapLights.set(nodes);
    signature=preparedSignature??(map?'custom-'+mapCode(serialized):'');
    // Asset-backed map pieces replace their matching built-in fixture instead of stacking on it.
    const mappedAssets=new Set(nodes.map(piece=>piece.model?.assetId).filter(Boolean));
    const mappedScenery=new Set(nodes.map(piece=>piece.sceneryId).filter(Boolean));
    defaultObjects.forEach(mesh=>{
      const assetId=mesh.userData?.editorAssetId;
      mesh.visible=!map||!replaceableMeshes.has(mesh)&&shouldKeepArenaAsset(map,assetId,mappedAssets,mappedScenery);
    });
    const instanceColliders=[];
    for(const [index,piece] of nodes.entries()){
      const row=makeRow(piece,index);
      meshRows.push(row);
      if(row.vegetation)vegetationRows.push({group:row.vegetation,mesh:row.mesh});
      if(piece.shuttle&&row.collider){
        row.collider.travel=new T.Vector3();
        platforms.push({piece,collider:row.collider});
      }
      if(piece.caption){
        const half=new T.Vector3(piece.w/2,piece.h/2,piece.d/2);
        row.mesh.visible=false;
        triggerRows.push({name:piece.name,model:piece.name,position:row.mesh.position,
          inverse:row.mesh.quaternion.clone().invert(),bounds:new T.Box3(half.clone().negate(),half),caption:piece.caption});
      }
      if(piece.worldLink?.mode==='use')hasWorldInteraction=true;
      else if(piece.worldLink){
        const half=new T.Vector3(piece.w/2,piece.h/2,piece.d/2);
        const quaternion=new T.Quaternion().setFromEuler(new T.Euler(
          T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ'));
        triggerRows.push({name:piece.name,model:piece.name,position:row.mesh.position,
          inverse:quaternion.invert(),bounds:new T.Box3(half.clone().negate(),half),worldLink:piece.worldLink});
      }
      if(piece.teleportTo){
        const half=new T.Vector3(piece.w/2,piece.h/2,piece.d/2);
        const quaternion=new T.Quaternion().setFromEuler(new T.Euler(
          T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ'));
        triggerRows.push({name:piece.name,model:piece.name,position:row.mesh.position,
          inverse:quaternion.invert(),bounds:new T.Box3(half.clone().negate(),half),teleportTo:piece.teleportTo});
      }
      if(piece.skyZone){
        if(!piece.solid&&!piece.texture){row.mesh.visible=false;row.mesh.castShadow=false;}
        const half=new T.Vector3(piece.w/2,piece.h/2,piece.d/2);
        const quaternion=new T.Quaternion().setFromEuler(new T.Euler(
          T.MathUtils.degToRad(piece.pitch),T.MathUtils.degToRad(piece.yaw),T.MathUtils.degToRad(piece.roll??0),'YXZ'));
        skyZoneRows.push({
          position:row.mesh.position,
          inverse:quaternion.invert(),
          bounds:new T.Box3(half.clone().negate(),half),
          volume:piece.w*piece.h*piece.d,
          skyZone:piece.skyZone,
        });
      }
      if(piece.itemDispenser){
        dispenserRows.push({name:piece.name,itemId:piece.itemDispenser,x:piece.x,y:piece.y,z:piece.z,mesh:row.mesh,cooldown:0});
      }
      if(row.hinges){
        for(const target of row.mesh.children)if(!target.userData.triggerVolume&&target!==row.labels)pickTargets.push(target);
      }else if(piece.sceneryId!=='transit-field')pickTargets.push(row.mesh);
      if(row.diggablePiece)row.collider.diggableTerrainRow=row;
      const mining=piece.model?.mining;
      if(mining&&piece.solid){
        const deposit={...mining,strikes:0,remaining:mining.reserve,nextStrike:0};
        for(const collider of row.colliders??[row.collider])if(collider)collider.oreNode=deposit;
      }
      if(piece.surfaceSound){
        for(const collider of row.colliders??[row.collider])collider.sound=piece.surfaceSound;
      }
      if(piece.flight){row.mesh.castShadow=false;flights.push({mesh:row.mesh,piece});}
      if(row.hinges)hingeRows.push(row);
      for(const box of terrainInstanceBoxes(piece,row.vegetation)){
        instanceColliders.push({...box,min:box.half.clone().negate(),shape:boxCollider(box.half),
          friction:piece.grip,gravity:piece.gravity,bounce:piece.bounce,sound:piece.surfaceSound,zone:false,type:piece.material});
      }
    }
    for(const row of meshRows)if(row.mesh.userData.mirrorSize)mirrorRows.push(row);
    textures.prune();
    if(map){
      const retained=builtBoxes.filter(box=>!replaceableMeshes.has(box.mesh)&&shouldKeepArenaAsset(map,box.editorAssetId,mappedAssets,mappedScenery));
      const colliders=meshRows.filter((row,i)=>nodes[i].solid&&nodes[i].model?.kind!=='prop'&&nodes[i].model?.properties?.collidable!==false)
        .flatMap(row=>row.colliders??[row.collider]);
      arena.boxes.splice(0,arena.boxes.length,...retained,...colliders,...instanceColliders);
    }
    else arena.boxes.splice(0,arena.boxes.length,...builtBoxes);
    group.updateMatrixWorld(true);
    worldLimits=null;
    if(map){
      worldBox.makeEmpty();worldBox.expandByPoint(boot);
      for(const {mesh,hinges} of meshRows){
        if(hinges){worldBox.union(pieceBox.setFromObject(mesh));continue;}
        if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
        worldBox.union(pieceBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
      }
      const reach=Math.max(155,map.worldSize/2);
      for(const {piece,collider} of platforms){
        const end=collider.position.clone().add(piece.shuttle);
        worldBox.expandByPoint(end.clone().add(collider.half));worldBox.expandByPoint(end.sub(collider.half));
      }
      worldLimits={minX:Math.min(-reach,worldBox.min.x-16),maxX:Math.max(reach,worldBox.max.x+16),
        minZ:Math.min(-reach,worldBox.min.z-16),maxZ:Math.max(reach,worldBox.max.z+16),minY:Math.min(-24,worldBox.min.y-24)};
    }
    arena.setEnvironment(map?.environment??null);
    arena.bakeLightmap();
    onVisual();
    if(!roomBase&&!projectMap){
      const write=map?writeLocalMap(storageKey,serialized):clearLocalMap(storageKey);
      write.catch(()=>inform('Sauvegarde locale indisponible. Exporte la carte pour la conserver.'));
    }
  }
  function applyMap(value,serialized,preparedSignature,start=performance.now()){
    loadProfile.cancel();
    map=value;selection=moving=-1;
    const arrival=activeRoomArrival(),spawn=arrival??map?.spawn;
    boot.set(spawn?.x??0,spawn?.y??0,spawn?.z??3);
    rebuild(serialized,preparedSignature);
    if(arrival)arrivalGate.lock();
    onReset(spawn?.yaw??0,roomBase?arrival:null);
    if(map)loadProfile.prepared(map.name,start,map.pieces.length);
  }
  function load(value,start=performance.now()){loadValidated(parseMap(value),start);}
  function loadValidated(validated,start,fromProject=false){
    projectMap=fromProject;packedRoute=null;
    loadRequest++;roomBase=null;loadedSource=null;history.length=0;
    applyMap(validated,undefined,undefined,start);
    inform('Map : '+(map?.name??'Arène')+' · '+(map?.pieces.length??0)+' pièces');
  }
  async function prepareRoomRoute(next,arrival,transition){
    const candidate=parseMap({...next,roomArrival:{...arrival,transition,visit:projectId()}});
    if(!candidate.roomArrival)throw Error('Le repère d’arrivée est invalide.');
    const encoded=await encodeRoomMapLink(candidate,true);
    if(!encoded)throw Error('Cette carte dépasse la capacité de transfert du salon.');
    return {candidate,encoded};
  }
  function loadWorldMap(next,encoded){
    const previous=map,wasProject=projectMap,previousRoute=packedRoute;
    try{
      loadValidated(next,performance.now(),true);
      if(encoded)packedRoute={signature,encoded};
    }
    catch(error){
      if(previous)loadValidated(previous,performance.now(),wasProject);else reset();
      packedRoute=previousRoute;
      throw error;
    }
  }
  function reset(){
    projectMap=false;packedRoute=null;
    loadRequest++;roomBase=null;loadedSource=null;history.length=0;
    applyMap(null);inform('Arène intégrée');
  }
  function blank(){
    load({format:'gorilla-lab-map',version:1,name:'Atelier VR',spawn:{x:0,y:.04,z:3},
      pieces:[makePiece({name:'Sol',x:0,y:-.25,z:-3,w:24,h:.5,d:24,material:0})]});
  }
  function undo(){
    if(!history.length)return inform('Rien à annuler.');
    map=parseMap(history.pop());selection=moving=-1;
    boot.set(map.spawn.x,map.spawn.y,map.spawn.z);
    rebuild();inform('Dernière modification annulée.');
  }
  function save(){if(map)downloadMap(map);else inform('Crée ou importe une map avant de l’exporter.');}
  function recenter(x,y,z,yaw){
    if(!map)return;
    memo();
    map.spawn={x,y,z,yaw:T.MathUtils.radToDeg(T.MathUtils.euclideanModulo(yaw+Math.PI,2*Math.PI)-Math.PI)};
    boot.set(x,y,z);
    rebuild();inform('Point de départ mémorisé.');
  }
  function edit(origin,direction,click,{mode,piece,head,feet}){
    trace.set(origin,direction);trace.far=12;
    const targets=meshRows.flatMap(row=>row.hinges?row.mesh.children:[row.mesh]);
    if(mode===1&&map?.arenaBase&&!map.editableArena)targets.push(...builtBoxes.filter(box=>box.heightfield&&
      !map.pieces.some(piece=>piece.sceneryId===box.editorAssetId)).map(box=>box.mesh));
    const hits=trace.intersectObjects(targets,false);
    const hit=mode>=5?hits.find(item=>map?.pieces[item.object.userData.mapIndex]?.terrain):hits[0];
    ghost.visible=false;
    if(!map)return;
    if(mode>=5){
      const index=hit?.object.userData.mapIndex;
      const target=map.pieces[index];
      if(!target?.terrain)return;
      if(!click)return;
      memo();
      if(mode===9){
        const detail=piece.terrain?.detail??target.terrain.detail;
        const resized=resizeTerrain(target.terrain,detail);
        target.terrain=normalizeTerrain({...resized,...piece.terrain,heights:resized.heights});
      }else{
        const brush={mode:['raise','lower','smooth','flatten'][mode-5],
          radius:piece.brushRadius,strength:piece.brushStrength,target:target.y};
        sculptTerrain(target,hit.point.x,hit.point.z,brush);
      }
      rebuild();inform('Relief modifié.');
      return;
    }
    if(mode===2||mode===3||mode===4){
      if(!hit)return;
      const index=hit.object.userData.mapIndex;
      const selectedPiece=map.pieces[index];
      if(click&&mode===2){selection=index;moving=index;inform('Pièce saisie. Mode Poser pour la déplacer.');}
      if(click&&mode===3){
        memo();map.pieces.splice(index,1);selection=moving=-1;rebuild();inform('Pièce supprimée.');
      }
      if(click&&mode===4){
        memo();Object.assign(map.pieces[index],{material:piece.material,grip:piece.grip,gravity:piece.gravity,bounce:piece.bounce,solid:piece.solid,texture:piece.texture});
        rebuild();inform('Surface modifiée.');
      }
      if(hit){
        ghost.geometry=selectedPiece.primitive==="ramp"?ramp:slab;ghost.position.copy(hit.object.position);ghost.rotation.copy(hit.object.rotation);ghost.scale.set(selectedPiece.w,selectedPiece.h,selectedPiece.d).multiplyScalar(1.006);ghost.visible=true;
        ghost.material.color.set(mode===3?'#ff8271':'#ffe2a2');
      }
      return;
    }
    if(!hit)return;
    const shape=moving>=0?map.pieces[moving]:piece;
    if(hit.object.userData.mapIndex===moving)return;
    rotatedNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    const next=shape.terrain?{...shape,x:Math.round(hit.point.x*2)/2,y:hit.point.y,z:Math.round(hit.point.z*2)/2,pitch:0,yaw:shape.yaw??0}:snapPlacement(hit.point,rotatedNormal,shape);
    if(!next)return;
    ghost.geometry=next.primitive==="ramp"?ramp:slab;
    ghost.position.set(next.x,next.y,next.z);
    ghost.rotation.set(T.MathUtils.degToRad(next.pitch),T.MathUtils.degToRad(next.yaw),T.MathUtils.degToRad(next.roll??0),'YXZ');
    ghost.scale.set(next.w,next.h,next.d);ghost.updateMatrixWorld(true);ghost.visible=true;
    const bounds=new T.Box3().setFromObject(ghost);
    const playerBox=new T.Box3(new T.Vector3(head.x-.26,feet+.01,head.z-.26),new T.Vector3(head.x+.26,head.y+.19,head.z+.26));
    const blocked=next.solid&&bounds.intersectsBox(playerBox);
    ghost.material.color.set(blocked?'#fd7763':'#8be4b9');
    if(click){
      if(blocked)return inform('Déplace-toi : la pièce toucherait ton corps.');
      if(moving<0&&map.pieces.length>=maxPieces)return inform('Limite de '+maxPieces+' pièces atteinte.');
      memo();
      const [placed]=parseMap({format:'gorilla-lab-map',version:1,pieces:[next]}).pieces;
      if(moving>=0){map.pieces[moving]=placed;moving=-1;}else map.pieces.push(placed);
      rebuild();inform('Pièce posée · '+map.pieces.length+' pièces');
    }
  }
  const input=document.querySelector('#map-file'), url=document.querySelector('#map-url');
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    const request=++loadRequest;
    input.value='';
    try{
      if(file.size>maxMapBytes)throw Error('Map trop lourde.');
      const start=performance.now(),contents=await file.text();
      if(request===loadRequest)load(JSON.parse(contents),start);
    }catch(e){if(request===loadRequest)inform(e.message);}
  };
  // Une importation peut se terminer après un reset ou un autre import. Seule l’opération courante peut charger la carte.
  async function fetchMap(value,httpsOnly,progress,signal){
    const url=new URL(value,location.href);
    if(url.username||url.password||!(httpsOnly?url.protocol==='https:':['http:','https:'].includes(url.protocol)))
      throw Error(httpsOnly?'La carte du salon doit être accessible en HTTPS.':'Il faut une URL HTTP ou HTTPS.');
    const start=performance.now();
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal});
    if(!response.ok)throw Error('URL de map inaccessible ('+response.status+').');
    if(Number(response.headers.get('content-length'))>maxMapBytes)throw Error('Map trop lourde.');
    const reader=response.body.getReader(),decoder=new TextDecoder();
    const total=response.headers.get('content-encoding')?0:Number(response.headers.get('content-length'));
    let contents='',bytes=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.byteLength;
        progress?.({loaded:bytes,total,seconds:(performance.now()-start)/1000});
        if(bytes>maxMapBytes){await reader.cancel();throw Error('Map trop lourde.');}
        contents+=decoder.decode(value,{stream:true});
      }
    }finally{reader.releaseLock();}
    return {url:url.href,map:parseMap(JSON.parse(contents+decoder.decode()))};
  }
  async function loadURL(value){
    const request=++loadRequest,start=performance.now();
    try{
      const source=await fetchMap(value,false);
      if(request!==loadRequest)return;
      loadValidated(source.map,start);
      loadedSource={url:source.url,signature};
      return true;
    }catch(e){if(request===loadRequest)inform(e.message);}
    return false;
  }
  async function loadRoomMap(value,accepts,progress,signal){
    const request=++loadRequest,start=performance.now();
    try{
      if(value instanceof Blob&&value.size>maxMapBytes)throw Error('Carte trop lourde.');
      const remote=value==='arena'?null:value instanceof Blob?parseMap(JSON.parse(await value.text())):isEncodedRoomMap(value)?
        parseMap(await decodeRoomMapDocument(value,maxMapBytes,signal)):(await fetchMap(value,true,progress,signal)).map;
      if(request!==loadRequest||signal?.aborted)return false;
      const serialized=remote?JSON.stringify(remote):null;
      const preparedSignature=remote?'custom-'+mapCode(serialized):'';
      if(!accepts(remote,preparedSignature))return false;
      roomBase??={map,history:history.slice(),source:loadedSource};
      history.length=0;applyMap(remote,serialized,preparedSignature,start);
      inform(remote?'Carte du salon · '+remote.name:'Carte du salon · Arène intégrée');
      return true;
    }catch(e){
      if(request===loadRequest&&!signal?.aborted)inform('Carte du salon indisponible · '+e.message);
      return false;
    }
  }
  function leaveRoomMap(){
    loadRequest++;
    if(!roomBase){
      if(projectMap&&map?.roomArrival){
        delete map.roomArrival;
        boot.set(map.spawn.x,map.spawn.y,map.spawn.z);
        signature='custom-'+mapCode(JSON.stringify(map));
        packedRoute=null;
      }
      return;
    }
    const previous=roomBase;
    roomBase=null;loadedSource=previous.source;
    history.splice(0,history.length,...previous.history);
    applyMap(previous.map);
    inform(previous.map?'Carte locale restaurée · '+previous.map.name:'Arène locale restaurée');
  }
  async function loadRoomCore(value,expected,active){
    const request=++loadRequest,start=performance.now();
    const {map:data,images,aliases=[]}=await decodeMapCore(value,maxMapBytes);
    const remote=parseMap(data),fingerprint=JSON.stringify(remote);
    if(request!==loadRequest||!active())return null;
    if(progressiveRoom?.id===expected&&progressiveRoom.fingerprint===fingerprint){
      progressiveRoom.pending=new Set(images);progressiveRoom.aliases=new Map(aliases.map(([i,...rest])=>[i,rest]));
      return images.length;
    }
    roomBase??={map,history:history.slice(),source:loadedSource};
    history.length=0;
    applyMap(remote,fingerprint,undefined,start);
    progressiveRoom={id:expected,fingerprint,bytes:new Blob([fingerprint]).size,pending:new Set(images),aliases:new Map(aliases.map(([i,...rest])=>[i,rest]))};
    inform('Carte du salon · '+map.name+' · images en cours');
    return images.length;
  }
  function loadRoomImage(index,source,expected){
    if(progressiveRoom?.id!==expected||!progressiveRoom.pending.has(index))return false;
    const indices=[index,...(progressiveRoom.aliases.get(index)??[])],original=[];
    let bytes=progressiveRoom.bytes;
    function revert(){for(const {record,old} of original)Object.assign(record,old);}
    for(const target of indices){
      const record=target===-1?map.environment:map.pieces[target];
      if(!record){revert();return false;}
      const old=target===-1?{sky:record.sky,skyImage:record.skyImage}:{texture:record.texture};
      if(!putMapImage(map,target,source)){revert();return false;}
      original.push({target,record,old});
      bytes+=source.length-((old.skyImage??old.texture)?.length??2);
    }
    if(bytes>maxMapBytes){revert();return false;}
    const last=progressiveRoom.pending.size===1;
    const finalSignature=last?'custom-'+mapCode(JSON.stringify(map)):null;
    if(last&&mapCode(finalSignature)!==expected){revert();return false;}
    for(const {target,old} of original){
      if(target===-1){arena.setEnvironment(map.environment);continue;}
      if(old.texture===source)continue;
      const row=meshRows[target],material=row.mesh.material;
      if(!row.custom){
        row.mesh.material=material.clone();
        row.mesh.material.onBeforeCompile=material.onBeforeCompile;
        row.mesh.material.customProgramCacheKey=material.customProgramCacheKey;
        row.custom=true;
      }
      row.ownTexture?.materials.delete(row.mesh.material);
      row.ownTexture=textures.acquire(source,row.mesh.material);
      row.mesh.material.needsUpdate=true;
    }
    textures.prune();
    progressiveRoom.bytes=bytes;
    progressiveRoom.pending.delete(index);
    if(last){
      signature=finalSignature;
      progressiveRoom=null;
      inform('Carte du salon · '+map.name);
    }
    return true;
  }
  async function roomMapSource(forRoom=false){
    if(!map)return 'arena';
    if(!forRoom&&loadedSource?.signature===signature&&loadedSource.url.startsWith('https:'))return loadedSource.url;
    if(typeof CompressionStream==='undefined')return null;
    if(forRoom==='progressive')return prepareProgressiveMap(map);
    if(forRoom&&packedRoute?.signature===signature)return packedRoute.encoded;
    const packed=await encodeRoomMapLink(map,forRoom);
    return packed;
  }
  const triggerRay=new T.Ray(),triggerEnd=new T.Vector3(),triggerHit=new T.Vector3();
  const triggerSweepRay=new T.Ray(),triggerSweepStart=new T.Vector3(),triggerSweepDir=new T.Vector3();
  function checkTriggers(head,ownsDoors=true,prevHead=null,options=null){
    if(!triggerRows.length){arrivalGate.allows(0);return [];}
    const events=[],inside=new Set();
    const allowTeleport=options?.allowTeleport!==false;
    const hasSweep=Boolean(prevHead)&&prevHead.distanceToSquared(head)>1e-6;
    let linksInside=0;
    for(const row of triggerRows){
      if(row.used)continue;
      triggerRay.origin.copy(head).sub(row.position).applyQuaternion(row.inverse);
      triggerRay.direction.set(0,-1,0).applyQuaternion(row.inverse);
      triggerEnd.copy(triggerRay.origin).addScaledVector(triggerRay.direction,1.45);
      const hit=triggerRay.intersectBox(row.bounds,triggerHit);
      let triggered=row.bounds.containsPoint(triggerRay.origin)||row.bounds.containsPoint(triggerEnd)||
        Boolean(hit&&triggerHit.distanceToSquared(triggerRay.origin)<=1.45**2);
      if(!triggered&&hasSweep){
        triggerSweepStart.copy(prevHead).sub(row.position).applyQuaternion(row.inverse);
        triggerSweepDir.copy(triggerRay.origin).sub(triggerSweepStart);
        const segLenSq=triggerSweepDir.lengthSq();
        if(segLenSq>1e-12){
          triggerSweepRay.origin.copy(triggerSweepStart);
          triggerSweepRay.direction.copy(triggerSweepDir).multiplyScalar(1/Math.sqrt(segLenSq));
          const headHit=triggerSweepRay.intersectBox(row.bounds,triggerHit);
          if(row.bounds.containsPoint(triggerSweepStart)||
            (headHit&&triggerHit.distanceToSquared(triggerSweepStart)<=segLenSq)){
            triggered=true;
          }else{
            triggerSweepRay.origin.copy(triggerSweepStart).addScaledVector(triggerRay.direction,1.45);
            const footHit=triggerSweepRay.intersectBox(row.bounds,triggerHit);
            if(row.bounds.containsPoint(triggerSweepRay.origin)||
              (footHit&&triggerHit.distanceToSquared(triggerSweepRay.origin)<=segLenSq)){
              triggered=true;
            }
          }
        }
      }
      if(triggered){
        if(row.teleportTo&&!row.worldLink&&!allowTeleport)continue;
        inside.add(row);
        if(row.worldLink)linksInside++;
        if(ownsDoors&&row.reaction?.doorState==='hold'){
          const door=row.sourceRow?.targets.get(row.reaction.door)?.hinge;
          if(door){door.target=1;door.holdUntil=performance.now()+row.reaction.doorDelay*1000;}
        }
        if(row.caption){
          if(!insideTriggers.has(row)&&row.caption.phase==='enter'){
            events.push({phase:'enter',part:row.name,message:row.caption.text,duration:row.caption.duration});
            row.used=row.caption.once;
          }
        }else if(!insideTriggers.has(row))events.push({phase:'enter',part:row.name,model:row.model,...(row.notice?.phase==='enter'?{message:row.notice.text}:{}),...(row.portal?{portal:row.portal}:{}),...(row.worldLink?{worldLink:row.worldLink}:{}),...(row.teleportTo?{teleportTo:row.teleportTo}:{}),...zoneReaction(row,'enter',ownsDoors)});
      }else if(row.caption){
        if(insideTriggers.has(row)&&row.caption.phase==='exit'){
          events.push({phase:'exit',part:row.name,message:row.caption.text,duration:row.caption.duration});
          row.used=row.caption.once;
        }
      }else if(insideTriggers.has(row))events.push({phase:'exit',part:row.name,model:row.model,...(row.notice?.phase==='exit'?{message:row.notice.text}:{}),...zoneReaction(row,'exit',ownsDoors)});
    }
    insideTriggers=inside;
    return arrivalGate.allows(linksInside)?events:events.filter(event=>!event.worldLink);
  }
  function zoneReaction(row,phase,ownsDoors){
    return row.reaction?.phase===phase?performReaction(row.sourceRow,row.reaction,row.position,ownsDoors):{};
  }
  const skyZonePoint=new T.Vector3();
  function skyZoneAt(position){
    if(!skyZoneRows.length||!position)return null;
    let best=null,bestVolume=Infinity;
    for(const row of skyZoneRows){
      skyZonePoint.copy(position).sub(row.position).applyQuaternion(row.inverse);
      if(row.bounds.containsPoint(skyZonePoint)&&row.volume<bestVolume){
        bestVolume=row.volume;
        best=row.skyZone;
      }
    }
    return best;
  }
  document.querySelector('#map-load-url').onclick=()=>loadURL(url.value);
  document.querySelector('#map-export').onclick=save;
  document.querySelector('#map-reset').onclick=reset;
  return {get hasWater(){return waters.length>0;},get hasPropWater(){return propWaters.length>0;},
    propWaterAt:(x,z,low,high)=>waterAt(propWaters,x,z,low,high,waterTime),
    waterAt:(x,z,low,high)=>waterAt(waters,x,z,low,high,waterTime),
    waterHeight:(volume,x,z)=>waterSurfaceHeight(volume,x,z,waterTime),
    updateWater(time){
      waterTime=time;
      if(causticsDirty){syncWaterCausticsState(causticsState,waters);causticsDirty=false;}
      causticsState.time.value=time;
      for(const mesh of waveMeshes)mesh.material.uniforms.t.value=time;
      for(const mesh of transitFields)mesh.material.uniforms.time.value=time;
    },
    get waterSurfaces(){return waterSurfaces;},
    didRender(){
      if(!loadProfile.active)return;
      const status=textures.status();
      status.pending+=(progressiveRoom?.pending.size??0)+Number(Boolean(arena.skyLoading));
      loadProfile.rendered(status);
    },
    get loadMetrics(){return loadProfile.last;},
    get currentMap(){return map;},
    lockWorldLinks:()=>arrivalGate.lock(),
    prepareRoomRoute,loadWorldMap,
    updateLights:(position,direction)=>mapLights.update(position,false,direction),get trafficCount(){return traffic.count;},get entities(){return map?.entities;},get itemDispensers(){return dispenserRows;},get soundZones(){return map?.soundZones;},get soundAssets(){return map?.soundAssets;},get boundary(){return map?.boundary??null;},get vegetationStats(){return vegetationStats;},skyZoneAt,updateFlights,updateVegetation,checkTriggers,interactReaction,touchReaction,updateHinges,interactHinge,receiveHingeRequest,hingeSnapshot,receiveHinges,get worldLimits(){return worldLimits;},placedModels:()=>map?.pieces.filter(p=>p.model?.kind==='prop'&&(!p.worldLink||p.worldLink.mode==='use'))??[],modelPieces:()=>map?.pieces.filter(p=>!p.terrain&&p.name!=='Sol')??[],refreshMaterials,queueTerrainImpact,updateDigging,load,loadURL,loadRoomMap,loadRoomCore,loadRoomImage,leaveRoomMap,roomMapSource,reset,blank,undo,save,edit,recenter,inform,
    mirrors:()=>mirrorRows,
    get usesBuiltInMirror(){return !map||map.arenaBase&&!map.editableArena&&!map.pieces.some(piece=>piece.sceneryId==='lab-mirror');},
    clearGhost(){ghost.visible=false;},get active(){return Boolean(map);},get builtIn(){return !map||map.arenaBase===true;},get assetLayer(){return map?.assetLayer===true;},
    hasAsset(assetId){return Boolean(map?.pieces.some(piece=>piece.model?.assetId===assetId));},
    getAssetPiece(assetId){return map?.pieces.find(piece=>piece.model?.assetId===assetId)??null;},
    get status(){return status;},get yaw(){return (activeRoomArrival()??map?.spawn)?.yaw??0;},
    get worldSize(){return map?.worldSize??0;},get fogDistance(){return map?.environment?.fog?map.environment.fogFar:0;},
    get nodes(){return map?.pieces.length??0;},get name(){return map?.name??null;},get roomMapId(){return progressiveRoom?.id??null;},get exercise(){return map?.exercise??null;},get signature(){return signature;},
  };
}
