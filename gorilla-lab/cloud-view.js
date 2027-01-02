import * as T from 'three';
import {avatarWidth,avatarSizeFromHeight,vrTorsoStretch} from './player-pose.js';
import {createAvatarStyle} from './avatar-style.js';
import {createHandSkin} from './hand-skin.js';
import {createBodySkin} from './body-skin.js';
import {createBlasterModel} from './arcade-blaster.js';
import {createToolVisual} from './tool-visual.js';
import {createPhoneShare} from './phone-share.js';
import {createEntityReplicas} from './entity-replicas.js';
import {createCloudClient,mapCode,roomCode,createObjectFeed,publicRooms,maxRoomSourceLength,maxRoomPlayers,optimalRoomPlayers} from './cloud-link.js';

import {createDirectMapSession,decodeMapSignal} from './direct-map.js';
import {createDirectSync,directSyncPrefix} from './direct-sync.js';
import {splitRoomMap,receiveMapFragment} from './room-map-link.js';
import {createProximityChat,voiceSignalPrefix} from './proximity-chat.js';

const up=T.Object3D.DEFAULT_UP;
const cameraType=15;
const cameraModes=['Libre','Face au joueur','Troisième personne','Caméra physique'];

function makeOrb(){
  const model=new T.Group();
  const core=new T.Mesh(new T.IcosahedronGeometry(.155,1),new T.MeshStandardMaterial({
    color:'#a8eeeb',roughness:.38,emissive:'#2cb7c4',emissiveIntensity:.68,flatShading:true,
  }));
  const hover=new T.Mesh(new T.TorusGeometry(.23,.018,5,20),new T.MeshBasicMaterial({
    color:'#84e6ff',transparent:true,opacity:.85,blending:T.AdditiveBlending,depthWrite:false,
  }));
  hover.rotation.x=Math.PI/2;hover.position.y=-.12;
  const trail=new T.Mesh(new T.ConeGeometry(.11,.28,9,1,true),new T.MeshBasicMaterial({
    color:'#55c7ff',transparent:true,opacity:.45,side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false,
  }));
  trail.rotation.x=Math.PI;trail.position.y=-.20;model.add(core,hover,trail);
  return {model,draw(pose,time){
    core.rotation.y=time*.0014;
    hover.position.y=-.13+Math.sin(time*.008)*.035;
    trail.scale.y=.75+Math.sin(time*.013)*.24;
  }};
}

function makeAvatar(localColor){
  const model=new T.Group(),toolRoot=new T.Group();
  const style=createAvatarStyle(0),head=style.createHead();
  const voiceRing=new T.Mesh(new T.TorusGeometry(.19,.016,6,18),new T.MeshBasicMaterial({
    color:'#63f5b2',transparent:true,opacity:.85,depthWrite:false,
  }));
  voiceRing.rotation.x=Math.PI/2;voiceRing.position.set(0,-.16,0);voiceRing.visible=false;
  head.add(voiceRing);
  const hands=['left','right'].map(side=>{
    const skin=createHandSkin(side,style.hand,{openWrist:true});
    return {skin,position:new T.Vector3(),quaternion:new T.Quaternion(),pressure:[0,0,0],tracked:false};
  });
  const skin=createBodySkin(style.fur,hands.map(h=>({geometry:h.skin.mesh.geometry,wristIndices:h.skin.wristIndices})));
  const body=skin.mesh;
  model.add(head,body);
  const tool=createToolVisual(toolRoot);
  let gun=null;
  const handPoint=new T.Vector3(),handPoses=[null,null],look=new T.Vector3();
  const panelAnchor=new T.Vector3(),panelForward=new T.Vector3(),panelRotation=new T.Quaternion();
  let remotePanel=null,panelWasOpen=false;
  function createRemotePanel(){
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=220;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#122631';ctx.fillRect(0,0,320,220);
    ctx.strokeStyle='#75cdb5';ctx.lineWidth=5;ctx.strokeRect(5,5,310,210);
    ctx.fillStyle='#75cdb5';ctx.fillRect(12,12,296,7);
    ctx.font='bold 34px system-ui';ctx.textAlign='center';ctx.fillStyle='#effaf5';
    ctx.fillText('RÉGLAGES',160,94);
    ctx.font='21px system-ui';ctx.fillStyle='#a9c9c8';ctx.fillText('Joueur en pause',160,140);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    const mesh=new T.Mesh(new T.PlaneGeometry(.98,.68),new T.MeshBasicMaterial({map,side:T.DoubleSide,toneMapped:false}));
    model.add(mesh);return mesh;
  }
  function displayRemotePanel(pose,data){
    if(!data?.menuOpen){if(remotePanel)remotePanel.visible=false;panelWasOpen=false;return;}
    if(!remotePanel)remotePanel=createRemotePanel();
    if(!panelWasOpen){
      panelForward.set(0,0,-1).applyQuaternion(data.head);panelForward.y=0;
      if(panelForward.lengthSq()<.001)panelForward.set(-Math.sin(pose.yaw),0,-Math.cos(pose.yaw));
      panelForward.normalize();panelAnchor.copy(pose).addScaledVector(panelForward,1.25);panelAnchor.y+=.08;
      panelRotation.setFromAxisAngle(up,Math.atan2(-panelForward.x,-panelForward.z));
    }
    panelWasOpen=true;remotePanel.visible=true;
    remotePanel.position.copy(panelAnchor).sub(model.position).applyQuaternion(relative);
    remotePanel.quaternion.copy(relative).multiply(panelRotation);
  }
  const predictedHand=new T.Vector3();
  const relative=new T.Quaternion(),torsoRelative=new T.Quaternion(),goal=new T.Quaternion();
  const toolState={mode:0,position:new T.Vector3(),quaternion:new T.Quaternion(),end:new T.Vector3()};
  function draw(pose,time,dt,speaking=false,prediction=0,handMotion=null,headTarget=pose){
    const data=pose.avatar,smooth=1-Math.exp(-dt*32);
    voiceRing.visible=Boolean(speaking);
    if(speaking)voiceRing.material.opacity=.72+Math.sin(time*.016)*.18;
    if(!data){
      displayRemotePanel(pose,null);
      body.position.set(0,-.46,0);body.rotation.x=0;
      handPoses.fill(null);
      skin.pose(handPoses,.42,.97,.68,true);
      tool.hide();toolState.mode=0;
      if(gun)gun.visible=false;
      return;
    }
    relative.copy(model.quaternion).invert();
    displayRemotePanel(pose,data);
    goal.copy(data.head).premultiply(relative);
    head.quaternion.slerp(goal,smooth);
    look.set(0,0,-1).applyQuaternion(head.quaternion);
    const lean=T.MathUtils.smoothstep(-look.y,.28,.94);
    const scale=avatarWidth(data.bodySize??avatarSizeFromHeight(data.height));
    const stretch=data.bodySize?vrTorsoStretch:scale*.59;
    body.rotation.x=-.5*lean;
    body.position.set(0,-.145,.045).applyQuaternion(head.quaternion)
      .sub(handPoint.set(0,.46*stretch,.04*scale).applyQuaternion(body.quaternion));
    torsoRelative.copy(body.quaternion).invert();
    const color=data.color??0;
    style.setColor(color===localColor?(color===1?2:1):color);
    for(let i=0;i<hands.length;i++){
      const h=hands[i],state=data.hands[i];
      handPoses[i]=state?h:null;
      if(!state){h.tracked=false;continue;}
      predictedHand.copy(state.position);
      if(prediction>0&&handMotion?.[i])predictedHand.addScaledVector(handMotion[i],prediction);
      handPoint.copy(predictedHand).sub(headTarget).applyQuaternion(relative).sub(body.position).applyQuaternion(torsoRelative);
      goal.copy(state.quaternion).premultiply(relative).premultiply(torsoRelative);
      if(h.tracked){h.position.lerp(handPoint,smooth);h.quaternion.slerp(goal,smooth);}
      else {h.position.copy(handPoint);h.quaternion.copy(goal);}
      h.tracked=true;
      for(let j=0;j<3;j++)h.pressure[j]+=((state.pressure?.[j]??0)-h.pressure[j])*smooth;
      h.skin.pose(h.pressure,false);
    }
    skin.pose(handPoses,data.armSpan*.5,scale,stretch,true);
    if(data.gun){
      if(!gun){gun=createBlasterModel();gun.visible=false;toolRoot.add(gun);}
      const a=gun.visible?smooth:1;
      gun.position.lerp(data.gun.position,a);
      gun.quaternion.slerp(goal.copy(data.gun.quaternion),a);
      gun.visible=true;
    }else if(gun)gun.visible=false;
    const toolData=data.tool;
    if(!toolData){tool.hide();toolState.mode=0;return;}
    const a=toolState.mode?smooth:1;
    toolState.mode=toolData.mode;
    toolState.position.lerp(toolData.position,a);
    toolState.quaternion.slerp(goal.copy(toolData.quaternion),a);
    toolState.end.lerp(toolData.end,a);
    tool.update(toolState);
  }
  return {model,toolRoot,draw,dispose(){
    for(const h of hands)h.skin.mesh.geometry.dispose();
    style.hand.dispose();
    voiceRing.geometry.dispose();voiceRing.material.dispose();
    remotePanel?.material.map?.dispose();
  }};
}

function disposeArt(root){
  if(!root)return;
  root.removeFromParent();
  const materials=new Set();
  root.traverse(node=>{
    if(!node.isMesh)return;
    node.geometry.dispose();
    for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material);
  });
  for(const material of materials)material?.dispose();
}

export function addSpectator({scene,localColor,currentMap,seedArena,makeReplica,applyLight,onAction,onShot,onStatus,onRoomMap,onRoomCore,onRoomImage,roomMapIdentity,restoreRoomMap,exportRoomMap,roomMapSource,hingeSnapshot,applyHinges,acceptPhoto,onReplicaRemove,onEntityCapture}){
  const peers=new Map(),replicas=new Map(),feed=createObjectFeed({fullInterval:3200});
  const entityReplicas=createEntityReplicas(),seenCaptures=new Map();
  function removePeer(id,entry){
    directUploads.get(id)?.close();
    directUploads.delete(id);
    if(entry.art){disposeArt(entry.art.model);disposeArt(entry.art.toolRoot);entry.art.dispose?.();}
    peers.delete(id);
  }
  let replicaHost=0,replicaMap=-1,replicaLight=-1,hasInitialWorld=false;
  let sharedSourceMap=-1,sharedSource=null,sourceAt=-Infinity,mapFragments=null,fragmentIndex=0,sourceGeneration=0;
  let directSource=null,directDownload=null,directAttempt='',signalledAt=-Infinity,signallingSlot=0,voiceTurn=true,signalBurst=0;
  const listenerQuatScratch=new T.Quaternion();
  const directUploads=new Map(),peerPoseMap=new Map();
  let cachedMap='',cachedId=0;
  function localMap(){
    const override=roomMapIdentity?.();
    if(override!==null&&override!==undefined)return override;
    const name=currentMap();
    if(name!==cachedMap){cachedMap=name;cachedId=mapCode(name);}
    return cachedId;
  }
  function readyHere(pose){return !!pose?.ready&&pose.map===localMap();}
  function guestActive(){
    return client.role==='player'&&client.state==='open'&&readyHere(client.remote)&&client.remote.protocol>=5&&hasInitialWorld;
  }
  function removeReplica(id){
    const r=replicas.get(id);
    if(!r)return;
    scene.remove(r.mesh);
    for(const material of Array.isArray(r.mesh.material)?r.mesh.material:[r.mesh.material])material?.dispose();
    replicas.delete(id);
    onReplicaRemove?.(r.mesh);
    phoneShare.forget(id);
  }
  function clearReplicas(){
    for(const id of replicas.keys())removeReplica(id);
    entityReplicas.clear();seenCaptures.clear();
    replicaHost=0;replicaMap=-1;hasInitialWorld=false;
    if(replicaLight!==-1){replicaLight=-1;applyLight?.(null);}
  }
  function setReplicaAppearance(replica,record){
    if(replica.color===record.color&&replica.style===record.style)return;
    replica.color=record.color;replica.style=record.style;
    const m=replica.mesh.material;
    if(!m?.color)return;
    m.color.setHex(record.color);
    if(record.style===0){
      Object.assign(m,replica.baseMaterial);
      if(replica.baseEmissive)m.emissive.copy(replica.baseEmissive);
      m.needsUpdate=true;
      return;
    }
    m.roughness=[.44,.94,.12,.16,.40][record.style];
    m.metalness=[.10,0,.87,.12,0][record.style];
    m.opacity=record.style===3?.40:1;m.transparent=record.style===3;m.depthWrite=!m.transparent;
    m.emissive?.copy(m.color);m.emissiveIntensity=record.style===4?1.65:0;m.needsUpdate=true;
  }
  // Une carte différente peut réutiliser les mêmes identifiants. Filtre avant de créer les répliques.
  function takeObjects(pose){
    if(!readyHere(pose)){clearReplicas();return;}
    if(replicaHost!==pose.id||replicaMap!==pose.map){clearReplicas();replicaHost=pose.id;replicaMap=pose.map;}
    const initial=!hasInitialWorld;
    if(pose.entities){
      for(const entity of pose.entities){
        if(entity.caught!==client.id||!entity.captureSeq||seenCaptures.get(entity.id)===entity.captureSeq)continue;
        seenCaptures.set(entity.id,entity.captureSeq);
        if(!initial&&client.role==='player')onEntityCapture?.(entity);
      }
      entityReplicas.receive(pose.entities,pose.time,pose.arrival);
    }
    if(initial&&!pose.objects?.full)return;
    if(pose.hinges)applyHinges?.(pose.hinges,initial);
    hasInitialWorld=true;
    if(pose.avatar&&pose.avatar.light!==replicaLight){replicaLight=pose.avatar.light;applyLight?.(replicaLight);}
    if(!pose.objects)return;
    const present=pose.objects.full?new Set():null;
    for(const record of pose.objects.records){
      if(record.removed){removeReplica(record.id);continue;}
      present?.add(record.id);
      let r=replicas.get(record.id);
      if(r&&r.type!==record.type){removeReplica(record.id);r=null;}
      if(!r){
        const mesh=makeReplica?.(record.type);if(!mesh)continue;
        const {roughness,metalness,transparent,depthWrite,opacity,emissiveIntensity}=mesh.material??{};
        const baseMaterial={roughness,metalness,transparent,depthWrite,opacity,emissiveIntensity};
        mesh.userData.netId=record.id;mesh.userData.netType=record.type;
        r={mesh,baseMaterial,baseEmissive:mesh.material?.emissive?.clone(),type:record.type,target:new T.Vector3().copy(record.position),
          quaternion:new T.Quaternion().copy(record.rotation),velocity:new T.Vector3(),time:pose.time};
        mesh.position.copy(r.target);mesh.quaternion.copy(r.quaternion);
        replicas.set(record.id,r);scene.add(mesh);
      }
      const difference=(pose.time-r.time)/1000;
      if(difference>.016&&difference<.65&&!(record.flags&6))r.velocity.copy(record.position).sub(r.target).multiplyScalar(1/difference).clampLength(0,23);
      else r.velocity.set(0,0,0);
      r.target.copy(record.position);r.quaternion.copy(record.rotation);r.time=pose.time;r.flags=record.flags;
      r.frequent=difference>.016&&difference<.16;
      r.received=pose.arrival;
      r.mesh.userData.netFlags=record.flags;r.mesh.userData.held=Boolean(record.flags&1);
      r.mesh.userData.itemState=record.itemState??0;
      setReplicaAppearance(r,record);
    }
    if(present)for(const id of replicas.keys())if(!present.has(id))removeReplica(id);
  }
  const objectTarget=new T.Vector3();
  // Le lecteur interpole la pose reçue et la pose affichée sans simuler une deuxième physique.
  function drawReplicas(dt,visible,now){
    const normalBlend=1-Math.exp(-dt*22),fastBlend=1-Math.exp(-dt*32);
    for(const r of replicas.values()){
      r.mesh.visible=visible;if(!visible)continue;
      const smooth=r.frequent?fastBlend:normalBlend;
      const horizon=r.flags&6?0:Math.min(r.frequent ? .04 : .10,Math.max(0,(now-r.received)/1000));
      objectTarget.copy(r.target).addScaledVector(r.velocity,horizon);
      if(r.mesh.position.distanceToSquared(objectTarget)>16 || ((r.flags&6)&&r.mesh.position.distanceToSquared(r.target)<.0001))r.mesh.position.copy(objectTarget);
      else r.mesh.position.lerp(objectTarget,smooth);
      r.mesh.quaternion.slerp(r.quaternion,smooth);
      if((r.flags&6)&&r.mesh.quaternion.angleTo(r.quaternion)<.008)r.mesh.quaternion.copy(r.quaternion);
      r.mesh.updateMatrixWorld(true);
    }
  }

  const $=id=>document.querySelector(id);
  const status=$('#cloud-status'),room=$('#cloud-room'),modeButton=$('#cloud-camera');
  const start=$('#cloud-private-start'),active=$('#cloud-private-active');
  const copyButton=$('#cloud-copy'),playerButton=$('#cloud-player');
  const importButton=$('#cloud-import'),fileInput=$('#cloud-map-file'),exportButton=$('#cloud-export');
  const voiceToggle=$('#cloud-voice-toggle'),voiceMute=$('#cloud-voice-mute');
  const voiceMode=$('#cloud-voice-mode'),voiceVolume=$('#cloud-voice-volume');
  const voiceRange=$('#cloud-voice-range'),voiceStatus=$('#cloud-voice-status');
  let voiceUiAt=-Infinity;
  const voiceChat=createProximityChat({
    onStatus:()=>refreshVoiceUI(true),
    onError:()=>refreshVoiceUI(true),
  });
  let directSync=null;
  function formatVoicePeers(vs){
    const label=vs.peerCount===1?'1 pair':vs.peerCount+' pairs';
    return vs.connectedCount+'/'+label;
  }
  function refreshVoiceUI(force=false){
    const now=performance.now();
    if(!force&&now-voiceUiAt<150)return;
    voiceUiAt=now;
    const vs=voiceChat.getState();
    let caption='Vocal coupé';
    if(!vs.enabled&&vs.error)caption='Vocal coupé · '+vs.error;
    else if(vs.enabled&&vs.receiveOnly)caption=vs.error?'Écoute seule (micro refusé)':'Écoute seule · '+formatVoicePeers(vs);
    else if(vs.enabled&&vs.muted)caption='Micro coupé · '+formatVoicePeers(vs);
    else if(vs.enabled&&vs.mode==='ptt'&&!vs.pttActive)caption='PTT prêt (B) · '+formatVoicePeers(vs);
    else if(vs.enabled&&vs.connectedCount===0&&vs.peerCount>0)caption='Micro actif · en attente du vocal en face (0/'+vs.peerCount+')';
    else if(vs.enabled)caption='Micro actif · '+formatVoicePeers(vs);
    if(voiceStatus&&voiceStatus.textContent!==caption)voiceStatus.textContent=caption;
    if(voiceToggle){
      voiceToggle.textContent=vs.enabled?'Quitter vocal':'Activer vocal';
      voiceToggle.setAttribute('aria-pressed',String(Boolean(vs.enabled)));
    }
    if(voiceMute){
      voiceMute.disabled=!vs.enabled||vs.receiveOnly;
      voiceMute.textContent=vs.muted?'Micro coupé':'Couper micro';
      voiceMute.setAttribute('aria-pressed',String(Boolean(vs.muted)));
    }
    if(voiceMode&&voiceMode.value!==vs.mode)voiceMode.value=vs.mode;
    if(voiceVolume&&document.activeElement!==voiceVolume)voiceVolume.value=String(vs.volume);
    if(voiceRange&&document.activeElement!==voiceRange)voiceRange.value=String(vs.maxDistance);
  }
  async function toggleVoice(){
    const next=!voiceChat.getState().enabled;
    await voiceChat.setEnabled(next);
    if(!next)voiceChat.syncPeers(0,[]);
    refreshVoiceUI(true);
    return voiceChat.getState().enabled;
  }
  function setVoiceMuted(muted){voiceChat.setMuted(Boolean(muted));refreshVoiceUI(true);}
  function setVoiceMode(mode){voiceChat.setMode(mode==='ptt'?'ptt':'open');refreshVoiceUI(true);}
  function setVoicePtt(active){voiceChat.setPttActive(Boolean(active));refreshVoiceUI(true);}
  function setLocalRadio(active){voiceChat.setLocalRadio?.(Boolean(active));}
  function setPeerRadio(peerId,active){voiceChat.setPeerRadio?.(peerId,Boolean(active));}
  function getVoiceState(){return voiceChat.getState();}
  if(voiceToggle)voiceToggle.onclick=()=>{void toggleVoice();};
  if(voiceMute)voiceMute.onclick=()=>setVoiceMuted(!voiceChat.getState().muted);
  if(voiceMode)voiceMode.onchange=()=>{voiceChat.setMode(voiceMode.value==='ptt'?'ptt':'open');refreshVoiceUI(true);};
  if(voiceVolume)voiceVolume.oninput=()=>{voiceChat.setVolume(Number(voiceVolume.value));};
  if(voiceRange)voiceRange.oninput=()=>{voiceChat.setMaxDistance(Number(voiceRange.value));};
  refreshVoiceUI(true);
  let mapLoadError='',downloadProgress=null,downloadFraction=null;
  const progressPanel=$('#cloud-map-transfer'),progressBar=$('#cloud-map-progress'),progressEta=$('#cloud-map-eta');
  function transferProgress(data){
    downloadFraction=null;
    progressPanel.hidden=!data;
    if(!data)return;
    const {loaded=0,total,seconds=0}=data;
    if(!total){
      progressBar.removeAttribute('value');
      progressEta.textContent=loaded?Math.round(loaded/1024)+' Ko reçus · durée inconnue':'En attente des données de la carte…';
      return;
    }
    const fraction=downloadFraction=Math.min(1,loaded/total);
    progressBar.value=fraction;
    const remaining=seconds>0&&loaded>0?Math.ceil((total-loaded)*seconds/loaded):null;
    const time=remaining===null?'estimation en cours':remaining<60?('environ '+remaining+' s'):
      ('environ '+Math.ceil(remaining/60)+' min '+(Math.round(remaining/60)>=60?'(relais lent)':''));
    progressEta.textContent=Math.floor(fraction*100)+' % · '+(loaded>=total?'ouverture de la carte…':time);
  }
  function refreshRoomActions(){
    start.hidden=Boolean(client.role);
    active.hidden=!client.role;
    copyButton.hidden=client.role!=='vr';
    const host=client.remote;
    importButton.hidden=client.role!=='player'&&client.role!=='pc'||!host?.ready||host.map===localMap()||roomMapPending;
    exportButton.hidden=client.role!=='vr'||sharedSource!=='file';
  }
  let statusAt=-Infinity,cameraMode=0,networkCaption='Hors ligne',copyUntil=0;
  function setCamera(mode){
    cameraMode=mode;
    modeButton.textContent='Caméra : '+cameraModes[mode];
  }
  function cycleCamera(){setCamera((cameraMode+1)%cameraModes.length);}
  modeButton.onclick=cycleCamera;
  const phoneShare=createPhoneShare();
  let photoScope='';
  const netConfig=globalThis.GORILLA_NET_CONFIG??{};
  const client=createCloudClient({
    adaptive:true,
    relayUrl:netConfig.relayUrl||undefined,
    onStatus(text){networkCaption=text;status.textContent=text;onStatus?.();},
    onPose(pose){if(client.role!=='vr')takeObjects(pose);},
    onPeer(pose,previous){
      if(!pose){
        const entry=peers.get(previous.id);
        if(entry)entry.inactive=true;
        return;
      }
      let entry=peers.get(pose.id);
      if(!entry){entry={art:null,motion:new T.Vector3(),handMotion:[new T.Vector3(),new T.Vector3()]};peers.set(pose.id,entry);}
      const prior=entry.pose;
      if(client.role==='vr'&&readyHere(pose)&&(!readyHere(prior)||entry.inactive)){
        feed.requestFull();phoneShare.resend(pose.arrival);
      }
      if(pose.roomSource?.startsWith(directSyncPrefix)){
        if(client.role!=='pc'&&pose.role!=='pc'&&readyHere(pose)){
          directSync?.receiveSignal(pose.id,pose.roomSource);
        }
      }else if(pose.roomSource?.startsWith(voiceSignalPrefix)){
        if(client.role!=='pc'&&pose.role!=='pc'&&readyHere(pose)){
          voiceChat.receiveSignal(pose.id,pose.roomSource);
        }
      }else if(pose.roomSource?.startsWith('photo:')){
        const hosting=client.role==='vr';
        if(readyHere(pose)&&(hosting?pose.role==='player':pose.id===client.remote?.id)){
          const photo=phoneShare.receive(pose.roomSource,pose.id,pose.arrival,id=>!hosting||acceptPhoto?.(id,pose));
          if(photo){
            if(hosting){if(acceptPhoto?.(photo.id,pose,photo.source))phoneShare.publish(photo.id,photo.source,pose.arrival);}
            else phoneShare.save(photo.id,photo.source);
          }
        }
      }else if(pose.roomSource?.startsWith('rtc:'))receiveDirectSignal(pose);
      else if(pose.role==='vr'&&pose.roomSource&&!mapPaused){
        let value=pose.roomSource;
        if(value.startsWith('part:')){
          if(entry.transfer?.map!==pose.map)entry.transfer={map:pose.map};
          value=receiveMapFragment(value,entry.transfer);
        }
        if(value)entry.source={map:pose.map,value};
      }
      entry.motion.set(0,0,0);
      for(const motion of entry.handMotion)motion.set(0,0,0);
      if(prior&&prior.map===pose.map){
        const seconds=(pose.time-prior.time)/1000;
        if(seconds>=.016&&seconds<=.65){
          entry.motion.set(pose.x-prior.x,pose.y-prior.y,pose.z-prior.z).multiplyScalar(1/seconds);
          if(entry.motion.lengthSq()>=18**2)entry.motion.set(0,0,0);
          for(let i=0;i<2;i++){
            const before=prior.avatar?.hands[i],after=pose.avatar?.hands[i];
            if(before&&after)entry.handMotion[i].copy(after.position).sub(before.position).multiplyScalar(1/seconds).clampLength(0,23);
          }
        }
      }
      entry.pose=pose;entry.inactive=false;
    },
    onAction,onShot,
  });
  directSync=createDirectSync({
    onPacket:(peerId,value)=>client.receiveDirect(peerId,value),
    onVoiceSignal:(peerId,vcSig)=>{
      if(voiceChat.getState().enabled)voiceChat.receiveSignal(peerId,vcSig);
    },
    iceServers:Array.isArray(netConfig.iceServers)&&netConfig.iceServers.length?netConfig.iceServers:undefined,
  });
  const roomFromURL=roomCode(new URLSearchParams(location.search).get('room')??'');
  function privateCode(){
    return Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>(n%36).toString(36)).join('').toUpperCase();
  }
  room.value=/^[A-Z0-9]{5,12}$/.test(roomFromURL)?roomFromURL:'';
  const invitedMap=new URLSearchParams(location.hash.slice(1)).get('roomMap')??
    new URLSearchParams(location.search).get('roomMap');
  let roomMapPending=null,visit=0,lastMapAttempt=null,lastMapTransfer=null,telemetryAt=-Infinity,mapPaused=false;
  function stopMapLoad(){
    visit++;
    roomMapPending?.controller.abort();
    roomMapPending=null;downloadProgress=null;
  }
  function stopDirectDownload(){
    const prior=directDownload;
    directDownload=null;
    prior?.session.close();
  }
  function closeDirectUploads(){
    for(const session of directUploads.values())session.close();
    directUploads.clear();
  }
  function receiveDirectSignal(pose){
    const signal=decodeMapSignal(pose.roomSource);
    if(!signal||signal.target!==client.id)return;
    if(client.role==='vr'&&pose.role!=='vr'&&pose.ready&&signal.description.type==='offer'&&
        directSource&&signal.map===sharedSourceMap&&signal.map===localMap()){
      let session=directUploads.get(pose.id);
      if(session&&session.offer!==signal.description.sdp){
        session.close();directUploads.delete(pose.id);session=null;
      }
      if(!session){
        try{
          session=createDirectMapSession({target:pose.id,map:signal.map,upload:directSource});
          session.offer=signal.description.sdp;
          directUploads.set(pose.id,session);
        }catch{return;}
      }
      session.accept(signal.description);
    }else if(client.role!=='vr'&&pose.role==='vr'&&signal.description.type==='answer'&&
        directDownload?.id===pose.id&&directDownload.map===signal.map){
      directDownload.session.accept(signal.description);
    }
  }
  function startDirectDownload(host){
    if(typeof RTCPeerConnection==='undefined')return;
    const key=host.id+':'+host.map;
    if(directAttempt===key)return;
    directAttempt=key;
    const transfer={id:host.id,map:host.map,progress:null,startedAt:performance.now()};
    try{
      transfer.session=createDirectMapSession({target:host.id,map:host.map,
        onProgress:(progress,section)=>{transfer.progress=progress;transfer.section=section;},
        onSource:async(source,section)=>{
          const active=()=>directDownload===transfer&&!mapPaused&&!roomMapPending&&
            client.remote?.id===host.id&&client.remote.map===host.map;
          if(!active())return false;
          if(section==='core'){
            const count=await onRoomCore?.(source,host.map,active);
            if(!count||!active())return false;
            transfer.images=count;transfer.receivedImages=0;
            const elapsedMs=Math.round(performance.now()-transfer.startedAt);
            lastMapTransfer={transport:'direct',ok:true,complete:false,playableMs:elapsedMs,images:count,elapsedMs:null};
            return count;
          }
          if(section.startsWith('image:')){
            if(!onRoomImage?.(Number(section.slice(6)),source,host.map))return false;
            transfer.receivedImages++;
            if(transfer.receivedImages===transfer.images&&lastMapTransfer?.transport==='direct'){
              lastMapTransfer.complete=true;
              lastMapTransfer.elapsedMs=Math.round(performance.now()-transfer.startedAt);
            }
            return true;
          }
          lastMapAttempt={id:host.id,map:host.map,source};
          return loadRoomSource(source,host,false,'direct',transfer.startedAt);
        },
        onClose:()=>{if(directDownload===transfer)directDownload=null;},
      });
      directDownload=transfer;
    }catch{}
  }
  function cancelMapLoad(){
    if(!client.role||client.role==='vr')return;
    stopMapLoad();stopDirectDownload();mapPaused=true;mapLoadError='';onStatus?.();
  }
  function resumeMapLoad(){
    mapPaused=false;lastMapAttempt=null;mapLoadError='';directAttempt='';onStatus?.();
  }
  $('#cloud-map-cancel').onclick=cancelMapLoad;
  const resumeButton=$('#cloud-map-resume');
  resumeButton.onclick=resumeMapLoad;
  function leave(){
    stopMapLoad();stopDirectDownload();closeDirectUploads();resumeMapLoad();
    directSync?.syncPeers(0,[]);
    voiceChat.setEnabled(false);voiceChat.syncPeers(0,[]);refreshVoiceUI(true);
    client.leave();phoneShare.clear();photoScope='';
    resumeButton.hidden=true;
    downloadProgress=null;transferProgress(null);
    sharedSourceMap=-1;sharedSource=null;directSource=null;sourceAt=signalledAt=-Infinity;
    for(const [id,entry] of peers)removePeer(id,entry);restoreRoomMap?.();refreshRoomActions();
    const output=$('#cloud-telemetry');
    if(output)output.textContent='';
  }
  function connect(role,value=room.value){
    const code=roomCode(value);
    if(client.role===role&&client.code===code)return;
    if(!/^[A-Z0-9]{5,12}$/.test(code)){status.textContent='Entre un code de 5 à 12 lettres ou chiffres.';return;}
    if(client.role)leave();
    if(!client.join(code,role))return;
    room.value=code;
    refreshRoomActions();
    if(role!=='vr')$('#game').focus();
    feed.reset();setCamera(0);sourceAt=-Infinity;
    seedArena(mapCode(code));cachedMap='';
  }
  $('#cloud-new').onclick=()=>connect('vr',privateCode());
  for(const [index,code] of publicRooms.entries()){
    $(`#public-join-${index}`).onclick=()=>connect('player',code);
    $(`#public-host-${index}`).onclick=()=>connect('vr',code);
  }
  $('#cloud-pc').onclick=()=>connect('pc');
  playerButton.onclick=()=>connect('player');
  room.addEventListener('keydown',event=>{if(event.key==='Enter')connect('player');});
  if(room.value){
    if(invitedMap)playerButton.textContent='Rejoindre la partie invitée';
    queueMicrotask(showInvitation);
  }
  $('#cloud-leave').onclick=()=>{copyUntil=0;leave();};
  exportButton.onclick=()=>exportRoomMap?.();
  importButton.onclick=()=>fileInput.click();
  fileInput.onchange=()=>{
    const file=fileInput.files[0],host=client.remote;
    fileInput.value='';
    if(file&&client.role&&client.role!=='vr'&&host?.ready&&host.map!==localMap()){
      resumeMapLoad();loadRoomSource(file,host,true);
    }
  };
  async function loadRoomSource(source,host,manual=false,transport=manual?'file':'relay',startedAt=performance.now()){
    if(manual)stopDirectDownload();
    const attempt=++visit;
    const controller=new AbortController();
    roomMapPending={id:host.id,map:host.map,controller};
    downloadProgress=source.startsWith?.('gzip:')||manual?{loaded:1,total:1}:{};
    mapLoadError='';
    try{
      const ok=await onRoomMap(source,host.map,()=>attempt===visit&&client.remote?.id===host.id&&client.remote?.map===host.map,
        progress=>{if(attempt===visit)downloadProgress=progress;},controller.signal);
      if(attempt===visit)lastMapTransfer={transport,ok:Boolean(ok),elapsedMs:Math.round(performance.now()-startedAt),
        encodedChars:typeof source==='string'?source.length:null};
      if(attempt===visit&&!ok&&source!=='arena')mapLoadError=manual?
        'Ce fichier ne correspond pas à la carte du salon ou son import a échoué. Demande à l’hôte le JSON actuel.':
        'Carte inaccessible ou différente. Récupère le JSON actuel auprès de l’hôte.';
    }catch(error){
      if(attempt===visit)mapLoadError=error.message;
    }finally{
      if(attempt===visit){roomMapPending=null;downloadProgress=null;}
    }
    return attempt===visit&&lastMapTransfer?.ok===true;
  }
  $('#cloud-copy').onclick=async()=>{
    if(copyButton.disabled)return;
    copyButton.disabled=true;
    const label=copyButton.textContent;
    copyButton.textContent='Préparation…';
    try{
    const url=new URL(location.href);
    url.hash='';
    url.searchParams.delete('roomMap');
    url.searchParams.delete('map');
    url.searchParams.delete('custom');
    url.searchParams.set('room',client.code||roomCode(room.value));
    if(client.role==='vr'){
      const code=client.code;
      let source;
      try{source=await roomMapSource?.();}catch{}
      if(client.role!=='vr'||client.code!==code)return;
      if(!source||source==='file'){
        try{await navigator.clipboard.writeText(url.href);}catch{window.prompt('Copie le lien du salon',url.href);}
        status.textContent='Lien copié. La carte sera proposée au salon. Le fichier JSON reste disponible si nécessaire.';
        copyUntil=performance.now()+12000;return;
      }
      url.hash=new URLSearchParams({roomMap:source}).toString();
    }
    try{await navigator.clipboard.writeText(url.href);status.textContent='Invitation copiée. Envoie le lien complet à ton invité.';}
    catch{window.prompt('Copie le lien d’invitation',url.href);}
    copyUntil=performance.now()+3500;
    }finally{copyButton.disabled=false;copyButton.textContent=label;}
  };
  addEventListener('pagehide',()=>{directSync?.dispose();voiceChat.dispose();client.leave();});
  function showInvitation(){
    document.querySelectorAll('[data-page]')[5]?.click();
  }

  const target=new T.Vector3(),followTarget=new T.Vector3(),orbitOffset=new T.Vector3(),flight=new T.Vector3();
  let jumpTime=0;
  function fly({dt,position,yaw,pitch,camera,rig,keys,flat}){
    const move=flat?.movement;
    const x=Number(keys.has('KeyD'))-Number(keys.has('KeyQ')||keys.has('KeyA'))+(move?.x??0);
    const z=Number(keys.has('KeyS'))-Number(keys.has('KeyZ')||keys.has('KeyW'))+(move?.z??0);
    if(flat?.consumeJump?.())jumpTime=.26;
    jumpTime=Math.max(0,jumpTime-dt);
    const y=Number(keys.has('Space')||jumpTime>0)-Number(keys.has('ShiftLeft')||keys.has('ShiftRight'));
    const speed=keys.has('ControlLeft')||keys.has('ControlRight')?11:3.2;
    flight.set(x,y,z).clampLength(0,1).applyAxisAngle(up,yaw);
    rig.position.addScaledVector(flight,dt*speed).clampScalar(-175,175);
    rig.rotation.set(0,yaw,0);
    camera.position.set(0,0,0);camera.rotation.set(pitch,0,0,'YXZ');
    rig.updateMatrixWorld(true);
    position.copy(rig.position);
  }
  function renderPeers(ready,time,dt,now){
    for(const [id,entry] of peers){
      const pose=entry.pose;
      if(entry.inactive&&now-pose.arrival>=60000){removePeer(id,entry);continue;}
      const visible=ready&&readyHere(pose);
      if(!visible){
        if(entry.art){entry.art.model.visible=false;if(entry.art.toolRoot)entry.art.toolRoot.visible=false;}
        continue;
      }
      if(!entry.art){
        entry.art=pose.role==='pc'?makeOrb():makeAvatar(localColor);
        scene.add(entry.art.model);entry.art.model.visible=false;
        if(entry.art.toolRoot)scene.add(entry.art.toolRoot);
      }
      const {model,toolRoot}=entry.art;
      if(entry.inactive){model.visible=true;if(toolRoot)toolRoot.visible=false;continue;}
      const prediction=Math.min(.12,Math.max(0,(now-pose.arrival)/1000+.025));
      target.copy(pose).addScaledVector(entry.motion,prediction);
      if(!model.visible||model.position.distanceToSquared(target)>64)model.position.copy(target);
      else model.position.lerp(target,1-Math.exp(-dt*34));
      const turn=pose.yaw-model.rotation.y;
      model.rotation.y=model.visible?model.rotation.y+Math.atan2(Math.sin(turn),Math.cos(turn))*(1-Math.exp(-dt*18)):pose.yaw;
      model.visible=true;if(toolRoot)toolRoot.visible=true;
      entry.art.draw(pose,time,dt,pose.role!=='pc'&&voiceChat.isPeerSpeaking(id),prediction,entry.handMotion,target);
    }
  }
  function updateStatus(localReady,now){
    const host=client.remote;
    const fragments=host&&peers.get(host.id)?.transfer;
    const needsMap=client.role&&client.role!=='vr'&&host?.ready&&host.map!==localMap();
    const imagesPending=Boolean(host&&roomMapIdentity?.()===host.map);
    const waiting=(needsMap||imagesPending&&directDownload)&&!mapLoadError&&!mapPaused;
    resumeButton.hidden=!(needsMap||imagesPending)||(!mapPaused&&!mapLoadError&&(!imagesPending||directDownload));
    const direct=directDownload?.progress;
    const directProgress=direct?{...direct,seconds:(now-directDownload.startedAt)/1000}:null;
    transferProgress(waiting?(downloadProgress??directProgress??(fragments?.map===host.map&&fragments.total?
      {loaded:fragments.fragments.size,total:fragments.total,seconds:Math.max(0,fragments.lastAt-fragments.firstAt)/1000}:{})):null);
    if(now<copyUntil)return;
    let caption=networkCaption;
    if(client.state==='open'){
      const prefix='Salon '+client.code+' · ';
      const readyPeers=client.peers.filter(pose=>pose.ready);
      if((needsMap||imagesPending)&&mapPaused)caption=prefix+'chargement annulé';
      else if(imagesPending)caption=prefix+(directDownload?'tu peux jouer · images '+(directDownload.receivedImages??0)+'/'+(directDownload.images??'…'):'tu peux jouer · reprise des images disponible');
      else if(roomMapPending)caption=prefix+'chargement de la carte du salon';
      else if(!localReady)caption=prefix+'quitte la session VR pour utiliser le mode spectateur';
      else if(client.role!=='vr'&&host&&host.map!==localMap()){
        const advertised=peers.get(host.id)?.source;
        const requiresFile=advertised?.map===host.map&&advertised.value==='file';
        const progress=peers.get(host.id)?.transfer;
        caption=prefix+(mapLoadError||(directProgress?'transfert direct · '+Math.round(directProgress.loaded/directProgress.total*100)+' %':progress?.map===host.map&&progress.total?'réception de la carte '+progress.fragments.size+'/'+progress.total:requiresFile?
          'carte trop volumineuse pour cet envoi. Demande le JSON à l’hôte puis charge-le ici.':
          'carte différente. En attente de sa source. Tu peux aussi charger le JSON de l’hôte.'));
      }
      else if(client.role!=='vr'&&host&&!host.ready)caption=prefix+'hôte connecté · partie en préparation';
      else if(client.role==='player'&&host&&host.protocol<5)caption=prefix+'mets à jour le jeu chez l’hôte pour synchroniser la partie';
      else if(client.role!=='vr'&&readyHere(host))caption=prefix+(hasInitialWorld?'hôte connecté · état du monde synchronisé':'hôte connecté · réception de l’état initial');
      else if(client.role==='player'&&!host)caption=prefix+'aucun hôte pour l’instant · tu joues en solo en attendant';
      else if(client.role==='vr'){
        const local=readyPeers.filter(readyHere);
        const count=local.filter(p=>p.role==='player').length;
        const watcher=local.some(p=>p.role==='pc');
        caption=prefix+'tu héberges · '+(count+1)+'/'+maxRoomPlayers+' joueurs';
        if(watcher)caption+=' · spectateur connecté';
        if(readyPeers.some(p=>!readyHere(p)))caption+=sharedSource==='file'?
          ' · exporte la carte et envoie le JSON à tes invités':' · un invité charge la carte';
      }
    }
    if(status.textContent!==caption){status.textContent=caption;onStatus?.();}
    else if(waiting)onStatus?.();
  }
  function update(frame){
    const {inVR,time,dt,position,yaw,camera,rig,keys,avatar,bodies,entities}=frame;
    refreshRoomActions();
    if(!client.role){
      if(voiceChat.getState().peerCount>0)voiceChat.syncPeers(0,[]);
      clearReplicas();refreshVoiceUI(false);return;
    }
    const ready=client.role!=='pc'||!inVR,now=performance.now();
    const map=localMap(),host=client.role!=='vr'?client.remote:null;
    if(ready&&client.state==='open'){
      const directPeerIds=client.peers.filter(p=>readyHere(p)&&p.role!=='pc').map(p=>p.id);
      directSync?.syncPeers(client.id,directPeerIds);
    }else{
      directSync?.syncPeers(0,[]);
    }
    const scope=client.code+':'+map+':'+(host?.id??client.id);
    if(photoScope!==scope){phoneShare.clear();photoScope=scope;}
    if(roomMapPending&&(host?.id!==roomMapPending.id||host?.map!==roomMapPending.map))stopMapLoad();
    if(directDownload&&(host?.id!==directDownload.id||host?.map!==directDownload.map||host?.map===map&&!directDownload.images))stopDirectDownload();
    if(lastMapAttempt&&(host?.id!==lastMapAttempt.id||host?.map!==lastMapAttempt.map)){
      mapLoadError='';lastMapAttempt=null;
    }
    if(ready&&client.state==='open'&&host?.ready&&host.map!==map&&onRoomMap&&!roomMapPending&&!mapPaused){
      const advertised=peers.get(host.id)?.source;
      const announcement=advertised?.map===host.map?advertised.value:null;
      const invite=client.code===roomFromURL?invitedMap:null;
      const source=announcement==='file'?(invite??'file'):(announcement??invite);
      if(source&&source!=='file'&&(lastMapAttempt?.id!==host.id||lastMapAttempt?.map!==host.map||lastMapAttempt?.source!==source)){
        lastMapAttempt={id:host.id,map:host.map,source};
        stopDirectDownload();
        const startedAt=peers.get(host.id)?.transfer?.firstAt??performance.now();
        loadRoomSource(source,host,false,source.startsWith('https:')?'https':'relay',startedAt);
      }else if(!mapLoadError)startDirectDownload(host);
    }
    if(ready&&host?.ready&&roomMapIdentity?.()===host.map&&!mapPaused&&!roomMapPending)startDirectDownload(host);
    const showWorld=ready&&(client.role==='player'?guestActive():readyHere(host)&&hasInitialWorld);
    if(!readyHere(host)&&client.role!=='vr'&&replicaMap!==-1)clearReplicas();
    drawReplicas(dt,showWorld,now);
    renderPeers(ready,time,dt,now);
    if(client.role==='pc'&&!inVR){
      if((frame.actions??keys).delete('KeyC'))cycleCamera();
      const physical=cameraMode===3&&showWorld?[...replicas.values()].find(r=>r.type===cameraType)?.mesh:null;
      const model=showWorld?peers.get(host.id)?.art?.model:null;
      if(physical){
        orbitOffset.set(0,0,-.23).applyQuaternion(physical.quaternion);
        rig.position.copy(physical.position).add(orbitOffset);rig.rotation.set(0,0,0);
        camera.position.set(0,0,0);camera.quaternion.copy(physical.quaternion);
        rig.updateMatrixWorld(true);position.copy(rig.position);
      }else if(model&&(cameraMode===1||cameraMode===2)){
        orbitOffset.set(0,.72,cameraMode===1?-2.7:2.7).applyAxisAngle(up,model.rotation.y);
        followTarget.copy(model.position).add(orbitOffset);
        rig.position.lerp(followTarget,1-Math.exp(-dt*11));
        camera.position.set(0,0,0);
        rig.updateMatrixWorld(true);camera.lookAt(model.position);camera.updateWorldMatrix(true,false);
        position.copy(rig.position);
      }else fly(frame);
    }
    const hosting=ready&&client.role==='vr';
    const needsUpload=hosting&&client.peers.some(p=>p.role!=='vr'&&p.ready&&p.map!==map);
    if(needsUpload&&sharedSourceMap!==map){
      const code=client.code;
      const generation=++sourceGeneration;
      closeDirectUploads();
      sharedSourceMap=map;sharedSource=null;directSource=null;sourceAt=-Infinity;mapFragments=null;fragmentIndex=0;
      function currentUpload(){return client.role==='vr'&&client.code===code&&sourceGeneration===generation;}
      const full=Promise.resolve().then(()=>roomMapSource?.(true)).catch(()=>null);
      Promise.resolve().then(()=>roomMapSource?.('progressive')).catch(()=>null).then(progressive=>{
        if(currentUpload())directSource={progressive,full};
      });
      full.then(source=>{
        if(!currentUpload())return;
        mapFragments=splitRoomMap(source);
        sharedSource=mapFragments?'fragments':source&&source.length<=maxRoomSourceLength?source:'file';
      });
    }
    const voiceState=voiceChat.getState();
    const voiceActive=Boolean(voiceState.enabled&&ready&&client.role!=='pc');
    if(voiceActive){
      const readyPeerIds=[];
      peerPoseMap.clear();
      for(const p of client.peers){
        if(!readyHere(p)||p.role==='pc')continue;
        readyPeerIds.push(p.id);
        const art=peers.get(p.id)?.art;
        const pos=art?.model.visible?art.model.position:p;
        peerPoseMap.set(p.id,{x:pos.x,y:pos.y,z:pos.z});
      }
      voiceChat.syncPeers(client.id,readyPeerIds);
      const listenerQuat=avatar?.head??(camera?.getWorldQuaternion?camera.getWorldQuaternion(listenerQuatScratch):null);
      voiceChat.updateSpatial({x:position.x,y:position.y,z:position.z,yaw,quaternion:listenerQuat},peerPoseMap,dt);
    }else if(voiceState.peerCount>0){
      voiceChat.syncPeers(0,[]);
    }
    const share=needsUpload&&sharedSourceMap===map&&sharedSource&&now-sourceAt>=(mapFragments?100:500);
    const signals=hosting?[...directUploads.values()].map(session=>session.signal).filter(Boolean):
      directDownload?.session.signal?[directDownload.session.signal]:[];
    const signal=signals.length&&now-signalledAt>=200?signals[signallingSlot%signals.length]:null;
    if(hosting&&bodies)phoneShare.retain(new Set(bodies.filter(body=>body.spec?.id==='phone').map(body=>body.netId)));
    const allowVoiceSignal=voiceActive&&!(directDownload&&!directDownload.images);
    const allowDirectSignal=Boolean(ready&&client.state==='open'&&client.role!=='pc'&&!(directDownload&&!directDownload.images));
    const dsSignal=allowDirectSignal?directSync?.peekSignal(now):null;
    let vcSignal=allowVoiceSignal?voiceChat.peekSignal(now):null;
    if(vcSignal&&directSync){
      const vcMatch=/^vc:(\d{7}):/.exec(vcSignal);
      if(vcMatch&&directSync.sendVoiceSignal(Number(vcMatch[1]),vcSignal)){
        voiceChat.markSignalSent(now);
        vcSignal=null;
      }
    }
    const pendingPhoto=phoneShare.frame(now);
    let roomSource=null,sourceKind='';
    const yieldForData=(signalBurst>=2)&&Boolean(share||pendingPhoto);
    if(!yieldForData){
      if(signal&&vcSignal){
        if(voiceTurn){roomSource=vcSignal;sourceKind='voice';}
        else {roomSource=signal;sourceKind='rtc';}
      }else if(signal){
        roomSource=signal;sourceKind='rtc';
      }else if(dsSignal&&vcSignal){
        if(voiceTurn){roomSource=vcSignal;sourceKind='voice';}
        else {roomSource=dsSignal;sourceKind='ds';}
      }else if(dsSignal){
        roomSource=dsSignal;sourceKind='ds';
      }else if(vcSignal){
        roomSource=vcSignal;sourceKind='voice';
      }
    }
    if(!roomSource){
      if(share){roomSource=mapFragments?.[fragmentIndex]??sharedSource;sourceKind='share';}
      else if(pendingPhoto){roomSource=pendingPhoto;sourceKind='photo';}
      else if(signal){roomSource=signal;sourceKind='rtc';}
      else if(dsSignal){roomSource=dsSignal;sourceKind='ds';}
      else if(vcSignal){roomSource=vcSignal;sourceKind='voice';}
    }
    const sent=client.tick({x:position.x,y:position.y,z:position.z,yaw,map,ready:ready&&!mapPaused,avatar:ready&&client.role!=='pc'?avatar:null,
      roomSource,hinges:hosting?hingeSnapshot?.():null,
      entities:hosting?entities:null,
      direct:directSync,
      objectFeed:hosting&&bodies&&client.peers.length?(t,p2p)=>feed.capture(t,bodies,true,p2p):null});
    if(sent){
      if(sourceKind==='voice'){voiceChat.markSignalSent(now);voiceTurn=false;signalBurst++;}
      else if(sourceKind==='ds'){directSync?.markSignalSent(now);voiceTurn=true;signalBurst++;}
      else if(sourceKind==='rtc'){voiceTurn=true;signalledAt=now;signallingSlot++;signalBurst++;}
      else if(sourceKind==='photo'){phoneShare.sent(now);signalBurst=0;}
      else if(sourceKind==='share'){
        sourceAt=now;signalBurst=0;
        if(mapFragments)fragmentIndex=(fragmentIndex+1)%mapFragments.length;
      }
    }
    if(now-statusAt>=150){statusAt=now;updateStatus(ready,now);refreshVoiceUI(true);}
    if(now-telemetryAt>=750){
      telemetryAt=now;
      const output=$('#cloud-telemetry'),timing=showWorld||client.role==='vr'?client.stats.peerTiming:null;
      const room=client.stats.roomTiming;
      if(output)output.textContent=client.role?
        room.count+'/'+maxRoomPlayers+' joueurs · recommandé : '+optimalRoomPlayers+
        (room.count>1?(room.transport==='p2p'?' · P2P direct':' · Relais TurboWarp'):'')+
        ' · Aller-retour p95 : '+(room.count===1?'0 ms (solo)':room.p95Ms===null?'en attente':room.p95Ms+' ms ('+room.measuredPeers+'/'+(room.count-1)+' pairs)')+
        ' · Cible : '+room.targetMs+' ms'+(timing?' · Intervalle des paquets : '+timing.intervalMs+' ms':''):'Hors ligne';
    }
  }
  function getPeer(id){const pose=peers.get(id)?.pose;return readyHere(pose)?pose:null;}
  return {update,getPeer,connect,leave,cancelMapLoad,resumeMapLoad,
    voiceChat,toggleVoice,setVoiceMuted,setVoiceMode,getVoiceState,setVoicePtt,setLocalRadio,setPeerRadio,
    get peerCount(){return client.peers.filter(readyHere).length;},
    entityPlayers(){return client.peers.filter(p=>p.role==='player'&&readyHere(p));},
    entityPoses(now=performance.now()){return client.role&&readyHere(client.remote)?entityReplicas.update(now):[];},
    get downloadCaption(){return progressPanel.hidden?'':progressEta.textContent;},
    get downloadFraction(){return downloadFraction;},
    get canResumeMap(){return !resumeButton.hidden;},
    clearMapReplicas:clearReplicas,get caption(){return status.textContent;},handMotion(id,index){return peers.get(id)?.handMotion[index];},sendAction(action){return client.sendAction(action,localMap());},
    sendShot(position,quaternion){client.queueShot(position,quaternion,localMap());},
    get stats(){return {...client.stats,lastMapTransfer};},
    get role(){return client.role;},get roomIdentity(){return client.role?client.code+':'+client.id:null;},get connected(){return readyHere(client.remote)&&hasInitialWorld;},get guestActive(){return guestActive();},
    get remoteSpectator(){return client.peers.find(p=>p.role==='pc'&&readyHere(p))??null;},
    get remoteLight(){return replicaLight===-1?null:replicaLight;},get replicaCount(){return replicas.size;},
    publishPhoto(id,source){return !!client.role&&phoneShare.publish(id,source,performance.now());},
    photo(id){return phoneShare.get(id);},
    replica(id){return replicas.get(id)?.mesh??null;},
    forEachReplica(fn){for(const r of replicas.values())if(r.mesh.visible)fn(r.mesh);}};
}
