import {audioSlotKeys,normalizeAudioSlots,readSculpts,sculptStorage} from './sculpt-format.js';
import {writeLocalMap} from './map-storage.js';
import {ambientSounds,maxSoundAssets,normalizeSoundAssets,surfaceSounds} from './map-audio-format.js';
import {larryClips} from './larry-audio.js';
import {openAudioStudio} from './audio-studio.js';
import * as T from 'three';
import {createEntityVisuals} from './creature-visuals.js';
import {creatureLooks,creaturePalette,maxMapEntities,maxPatrolPoints,normalizeEntities} from './entity-format.js';

export const entityEditKey='gorilla-lab-edit-map-entity';
export const safeUuid=()=>globalThis.crypto?.randomUUID?.()??
  ('ent-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));

export function createEntityEditor({container,scene,getMap,getPoint,getGroundY,remember,save,render,onSelectionChange,onNotice}){
  const group=new T.Group();
  group.visible=false;scene.add(group);
  const previewGroup=new T.Group();scene.add(previewGroup);
  const preview=createEntityVisuals(previewGroup);
  let outline;
  let previewKey,displayedDefinitions,library=readSculpts(localStorage);
  const sculptStyles=new WeakMap();
  function sculptStyle(sculpt){
    if(!sculpt)return null;
    if(!sculptStyles.has(sculpt))sculptStyles.set(sculpt,JSON.stringify([
      sculpt.color,sculpt.vertices,sculpt.indices,sculpt.skinTexture,sculpt.textures,
      sculpt.textureScales,sculpt.texturePlacement,sculpt.paintZones,sculpt.surfaceStamps,
      sculpt.finish,sculpt.subparts,sculpt.pivots,sculpt.extraBones,sculpt.hitbox,
      sculpt.contacts,sculpt.reactions,
    ]));
    return sculptStyles.get(sculpt);
  }
  const markerGeometry=new T.ConeGeometry(.30,.58,5);
  const nodeMaterial=new T.MeshBasicMaterial({color:'#74dadb',depthTest:false});
  const routeMaterial=new T.LineBasicMaterial({color:'#74dadb',depthTest:false});
  let selected=0,visible=false,placement=null,pendingSculpt=null;
  const make=(type,text,className)=>{
    const element=document.createElement(type);
    if(text)element.textContent=text;
    if(className)element.className=className;
    return element;
  };
  const button=(label,action)=>{
    const element=make('button',label);element.type='button';element.onclick=action;return element;
  };
  const section=(title,open=true)=>{
    const details=make('details',null,'entity-section');
    details.open=open;
    const summary=make('summary',title);
    const body=make('div',null,'entity-section-body');
    details.append(summary,body);
    return {details,summary,body};
  };
  const list=make('select'),form=make('div',null,'entity-form'),route=make('ul',null,'entity-route-list'),message=make('p',null,'entity-status');
  const desc=make('p','Place la créature et ses points sur un sol. Elle patrouille, poursuit un joueur visible et le cherche derrière les obstacles.','entity-desc');
  const actions=make('div',null,'entity-actions');
  const add=button('+ Ajouter',()=>{
    const map=getMap();
    if(!map||definitions().length>=maxMapEntities)return;
    commit(()=>{(map.entities??=[]).push({name:'Sentinelle',...getPoint()});selected=map.entities.length-1;});
  });
  const drop=button('Supprimer',()=>commit(()=>getMap().entities.splice(selected,1)));
  const resetColors=button('Couleurs du mod\u00e8le',()=>commit(()=>{
    delete current().fur;
    delete current().face;
  }));
  function setPlacement(value){
    pendingSculpt=null;
    placement=placement===value?null:value;
    refresh();render();
  }
  const place=button('Placer au clic',()=>setPlacement('spawn'));
  const ground=button('Poser au sol',()=>{
    const d=current();
    if(!d)return;
    const y=getGroundY?.(d.x,d.z);
    if(!Number.isFinite(y)){onNotice?.('Aucun sol solide trouvé sous cette créature.');return;}
    commit(()=>{d.y=Number(y.toFixed(3));});
    syncPoseInputs();
    onSelectionChange?.(current()??null);
    onNotice?.(d.name+' posée au sol (y = '+d.y.toFixed(2)+' m).');
  });
  const waypoint=button('Tracer',()=>setPlacement('route'));
  const cancel=button('Annuler',()=>{clearPlacement();refresh();render();});
  const hubLinks=make('div',null,'entity-hub-links');
  actions.append(add,drop,place,ground,waypoint,cancel);
  container.append(make('h3','Créatures de la carte'),desc,list,actions,hubLinks,form,message);
  const definitions=()=>getMap()?.entities??[];
  const current=()=>definitions()[selected];
  const routeLimit=d=>d?.look==='larry'?24:maxPatrolPoints;
  function commit(change){
    remember();change();
    const map=getMap();
    map.entities=normalizeEntities(map.entities);
    if(!map.entities.length)delete map.entities;
    const saving=save();refresh();render();return saving;
  }
  const source=make('select'),sourceLabel=make('label','Corps sculpté ');
  const buildSculptParams=()=>{
    const currentParams=new URLSearchParams(location.search);
    const out=new URLSearchParams({sculpt:'1'});
    const exercise=currentParams.get('exercise');
    if(exercise)out.set('exercise',exercise);
    if(currentParams.get('project')==='1')out.set('project','1');
    const card=currentParams.get('card');
    if(card)out.set('card',card);
    return out;
  };
  const sculptLink=make('a','Atelier Entités');
  const sculptParams=buildSculptParams();
  sculptLink.href='./model-editor.html?'+sculptParams;sculptLink.target='_blank';sculptLink.rel='noopener';
  const avatarLink=make('a','Avatar / Rig');
  avatarLink.href='./model-editor.html?avatar=1';avatarLink.target='_blank';avatarLink.rel='noopener';
  const editSculpt=button('Modifier le corps et le squelette',async()=>{
    const d=current();
    if(!d)return;
    const saved=await save();
    if(saved===false){
      message.textContent='Sauvegarde la carte avant d’ouvrir la sculpture.';return;
    }
    const params=buildSculptParams();
    params.set('mode','motion');
    if(!d.sculpt){
      params.set('preset',d.look);
      location.assign('./model-editor.html?'+params);return;
    }
    const payload={
      entityId:d.id,
      entityIndex:selected,
      name:d.name,
      look:d.look,
      sculptId:d.sculptId??null,
      sculpt:d.sculpt,
      savedAt:Date.now(),
    };
    try{
      await writeLocalMap(entityEditKey,JSON.stringify(payload));
    }catch(error){
      message.textContent='Impossible de préparer l’édition de l’entité : '+(error?.message||'stockage indisponible.');
      return;
    }
    // Best-effort non-fatal mirror into localStorage library for convenience only.
    try{
      const chosen=readSculpts(localStorage);
      let id=d.sculptId;
      if((!id||!chosen.some(item=>item.id===id))&&chosen.length<20){
        id=id??safeUuid();
        localStorage.setItem(sculptStorage,JSON.stringify([...chosen,{id,name:d.name,sculpt:d.sculpt}]));
        library=readSculpts(localStorage);
      }
      if(id)params.set('entity',id);
    }catch{
      // Non-fatal: IndexedDB staging is the source of truth for editMapEntity=1.
    }
    params.set('editMapEntity','1');
    location.assign('./model-editor.html?'+params);
  });
  const updateSculpt=button('Appliquer le corps enregistré',()=>{
    const model=readSculpts(localStorage).find(item=>item.id===current()?.sculptId);
    if(model)commit(()=>{current().sculpt=model.sculpt;current().name=model.name;});
  });
  sourceLabel.append(source);
  hubLinks.append(sculptLink,avatarLink);
  source.onchange=()=>{
    const model=library.find(item=>item.id===source.value);
    commit(()=>{
      const d=current();
      if(model){d.sculpt=model.sculpt;d.sculptId=model.id;d.name=model.name;}
      else{delete d.sculpt;delete d.sculptId;}
    });
  };
  const fields={};
  function input(key,label,type,min,max,step,title){
    const row=make('label',label),element=make(type==='look'?'select':'input');
    if(title){row.title=title;element.title=title;}
    if(type==='look')for(const value of creatureLooks)element.add(new Option(value==='vigie'?'Vigie':value==='larry'?'Big Larry':'Sentinelle',value));
    else{
      element.type=type;
      if(type==='number')Object.assign(element,{min,max,step});
      else element.maxLength=36;
    }
    element.onchange=()=>{
      const value=type==='number'?element.valueAsNumber:element.value;
      if(type==='number'&&!Number.isFinite(value)){refresh();return;}
      commit(()=>{current()[key]=value;});
    };
    row.append(element);fields[key]=element;return row;
  }
  function check(label,control){
    const row=make('label',label,'check');
    row.append(control);
    return row;
  }

  // 1. Identité & Apparence
  const identitySec=section('Identité & Apparence',true);
  const identityStack=make('div',null,'entity-stack');
  identityStack.append(input('name','Nom','text'),sourceLabel,editSculpt,updateSculpt);
  const lookGrid=make('div',null,'entity-grid');
  lookGrid.append(
    input('look','Modèle','look'),
    input('fur','Pelage','color'),
    input('face','Visage','color'),
    resetColors
  );
  identitySec.body.append(identityStack,lookGrid);

  // 2. Position & Taille
  const poseSec=section('Position & Taille',true);
  const xyzGrid=make('div',null,'entity-xyz');
  xyzGrid.append(
    input('x','X','number',-1024,1024,.05),
    input('y','Sol Y','number',-2999,2999,.05),
    input('z','Z','number',-1024,1024,.05)
  );
  const poseGrid=make('div',null,'entity-grid');
  poseGrid.append(
    input('yaw','Orientation (°)','number',-360,360,1),
    input('scale','Échelle','number',.1,10,.05)
  );
  poseSec.body.append(xyzGrid,poseGrid);

  // 3. Comportement & IA
  const aiSec=section('Comportement & IA',true);
  const behavior=make('select');
  for(const [key,label] of [['','Choisir un comportement'],['guard','Gardien de zone'],['hunter','Chasseur rapide'],['passive','Patrouille passive']])
    behavior.append(new Option(label,key));
  behavior.onchange=()=>{
    const settings={guard:{passive:false,leash:14,speed:1.45,chaseSpeed:1.45,sight:10,hearing:4},
      hunter:{passive:false,leash:0,speed:2.25,chaseSpeed:1.95,sight:16,hearing:8},
      passive:{passive:true,leash:0,speed:1.45,chaseSpeed:1,sight:8,hearing:0}}[behavior.value];
    if(settings)commit(()=>Object.assign(current(),settings));
    behavior.value='';
  };
  const behaviorLabel=make('label','Préréglage');behaviorLabel.append(behavior);
  const aiTop=make('div',null,'entity-stack');
  aiTop.append(behaviorLabel);
  const aiGrid=make('div',null,'entity-grid');
  aiGrid.append(
    input('speed','Vitesse (m/s)','number',.5,4,.05),
    input('chaseSpeed','Mult. poursuite','number',.5,4,.05),
    input('sight','Vue horiz. (m)','number',2,120,.5),
    input('sightVertical','Vue vert. (m)','number',.2,28,.25),
    input('hearing','Ouïe (m)','number',0,120,.5),
    input('leash','Rayon libre (m)','number',0,512,1,'0 = libre sur toute la carte')
  );
  const blockedPolicy=make('select');
  blockedPolicy.append(new Option('Recalculer et poursuivre','retry'),new Option('Abandonner la poursuite','abandon'));
  blockedPolicy.onchange=()=>commit(()=>{current().blockedPolicy=blockedPolicy.value;});
  const blockedLabel=make('label','Si bloqué');blockedLabel.append(blockedPolicy);
  const aiBlocked=make('div',null,'entity-stack');
  aiBlocked.append(blockedLabel);
  const passive=make('input');passive.type='checkbox';
  passive.onchange=()=>commit(()=>{current().passive=passive.checked;});
  const fly=make('input');fly.type='checkbox';
  fly.onchange=()=>commit(()=>{current().flying=fly.checked;});
  const fixed=make('input');fixed.type='checkbox';
  fixed.onchange=()=>commit(()=>{current().fixed=fixed.checked;});
  const entityCollision=make('input');entityCollision.type='checkbox';
  entityCollision.onchange=()=>commit(()=>{current().entityCollision=entityCollision.checked;});
  const toggles={};
  const toggleRows=[];
  for(const [key,title] of [['freezeGaze','Figée sous le regard'],['hostKiller','Hôte = tueur (multi, 85 cm)']]){
    const control=make('input');control.type='checkbox';toggles[key]=control;
    control.onchange=()=>commit(()=>{
      if(key==='hostKiller')for(const entity of definitions())delete entity.hostKiller;
      current()[key]=control.checked;
    });
    toggleRows.push(check(title,control));
  }
  const aiChecks=make('div',null,'entity-checks');
  aiChecks.append(
    check('Ignorer les joueurs',passive),
    check('Peut voler',fly),
    check('Entité fixe',fixed),
    check('Collision entre entités',entityCollision),
    ...toggleRows
  );
  aiSec.body.append(aiTop,aiGrid,aiBlocked,aiChecks);

  // 4. Patrouille & Errance
  const patrolSec=section('Patrouille & Errance',true);
  const wander=make('input');wander.type='checkbox';
  wander.onchange=()=>commit(()=>{
    if(wander.checked)current().wanderRadius=6;
    else delete current().wanderRadius;
  });
  const wanderLabel=check('Errer sans parcours',wander);
  const patrolChecks=make('div',null,'entity-checks');
  patrolChecks.append(wanderLabel);
  const patrolStack=make('div',null,'entity-stack');
  patrolStack.append(input('wanderRadius','Rayon d’errance (m)','number',.5,512,1));
  patrolSec.body.append(patrolChecks,patrolStack,route);

  // 5. Sons (Studio audio)
  const audioSec=section('Sons (0/4)',false);
  const audioSlotLabels={idle:'Repos',alert:'Alerte',attack:'Attaque',step:'Pas'};
  const audioSelects={};
  const audioStack=make('div',null,'entity-stack');
  for(const slot of audioSlotKeys){
    const label=make('label',audioSlotLabels[slot]);
    const sel=make('select');
    sel.onchange=()=>commit(()=>{
      const d=current();if(!d)return;
      const next=normalizeAudioSlots({...d.audioSlots,[slot]:sel.value});
      if(Object.keys(next).length)d.audioSlots=next;
      else delete d.audioSlots;
    });
    label.append(sel);audioStack.append(label);audioSelects[slot]=sel;
  }
  const newAudioBtn=button('+ Créer / enregistrer un son',()=>{
    const map=getMap();if(!map)return;
    if((map.soundAssets??[]).length>=maxSoundAssets){message.textContent=`Limite de ${maxSoundAssets} sons atteinte.`;return;}
    openAudioStudio({onSave:({name,dataUrl})=>{
      const asset={id:`audio-${safeUuid()}`,name,data:dataUrl};
      const next=normalizeSoundAssets([...(map.soundAssets??[]),asset]);
      if(!next.some(item=>item.id===asset.id)){message.textContent='Son refusé (taille ou limite).';return;}
      commit(()=>{map.soundAssets=next;});
      message.textContent=`Son « ${name} » prêt — sélectionne-le ci-dessus !`;
    }});
  });
  audioStack.append(newAudioBtn);
  audioSec.body.append(audioStack);

  form.append(identitySec.details,poseSec.details,aiSec.details,patrolSec.details,audioSec.details);
  list.onchange=()=>{selected=Number(list.value);clearPlacement();refresh();render();onSelectionChange?.(current()??null);};
  function refreshPreviews(data){
    if(data===displayedDefinitions)return;
    displayedDefinitions=data;
    const style=JSON.stringify(data.map(d=>[d.id,d.look,d.fur,d.face,sculptStyle(d.sculpt)]));
    if(style!==previewKey){
      previewKey=style;
      preview.set(data);
    }
    preview.draw(data.map(d=>({...d,yaw:T.MathUtils.degToRad(d.yaw),state:0})),0,[],[],false);
  }
  function drawRoute(d){
    if(outline){
      outline.removeFromParent();outline.geometry.dispose();outline.material.dispose();outline=null;
    }
    const target=d&&visible&&previewGroup.children.find(root=>root.userData.entityId===d.id);
    if(target){
      target.updateMatrixWorld(true);
      outline=new T.BoxHelper(target,'#ffbe94');
      group.add(outline);
    }
    for(const child of [...group.children]){
      if(child===outline)continue;
      group.remove(child);
      if(child.isLine)child.geometry.dispose();
    }
    if(!visible||!d)return;
    const points=[d,...d.route];
    for(const p of d.route){
      const marker=new T.Mesh(markerGeometry,nodeMaterial);
      marker.position.set(p.x,p.y+.34,p.z);marker.rotation.z=Math.PI;
      marker.renderOrder=20;group.add(marker);
    }
    if(!d.route.length&&d.wanderRadius){
      const points=Array.from({length:48},(_,i)=>{
        const angle=i/48*Math.PI*2;
        return new T.Vector3(d.x+Math.cos(angle)*d.wanderRadius,d.y+.09,d.z+Math.sin(angle)*d.wanderRadius);
      });
      const boundary=new T.LineLoop(new T.BufferGeometry().setFromPoints(points),routeMaterial);
      boundary.renderOrder=20;group.add(boundary);
    }
    if(d.route.length){
      const path=d.route.length>1?[...points,d.route[0]]:points;
      const line=new T.Line(new T.BufferGeometry().setFromPoints(path.map(p=>new T.Vector3(p.x,p.y+.055,p.z))),routeMaterial);
      line.renderOrder=20;group.add(line);
    }
  }
  function refresh(){
    const data=definitions();
    refreshPreviews(data);
    if(!visible)return;
    selected=Math.min(selected,Math.max(0,data.length-1));
    list.replaceChildren(...(data.length?data.map((d,i)=>new Option(d.name,String(i))):[new Option('Aucune créature','')]));
    list.value=data.length?String(selected):'';
    const d=current();
    add.disabled=data.length>=maxMapEntities;drop.disabled=place.disabled=ground.disabled=!d;
    if(!pendingSculpt&&(!d||placement==='route'&&d.route.length>=routeLimit(d)))placement=null;
    waypoint.disabled=!d||d.route.length>=routeLimit(d);
    cancel.hidden=!pendingSculpt&&!placement;
    place.setAttribute('aria-pressed',String(placement==='spawn'));
    waypoint.setAttribute('aria-pressed',String(placement==='route'));
    form.hidden=!d;route.replaceChildren();
    if(d){
      source.replaceChildren(new Option('Préréglage Gorilla Lab',''),
        ...library.map(model=>new Option(model.name,model.id)));
      if(d.sculpt&&!library.some(model=>model.id===d.sculptId))source.add(new Option('Modèle intégré à la carte',d.sculptId??'embedded'));
      source.value=d.sculpt?(d.sculptId??'embedded'):'';
      lookGrid.hidden=Boolean(d.sculpt);
      for(const key of ['look','fur','face'])fields[key].parentElement.hidden=Boolean(d.sculpt);
      resetColors.hidden=Boolean(d.sculpt);
      fly.checked=Boolean(d.flying);
      passive.checked=Boolean(d.passive);
      entityCollision.checked=Boolean(d.entityCollision);
      for(const [key,c] of Object.entries(toggles))c.checked=Boolean(d[key]);
      fixed.checked=Boolean(d.fixed);
      blockedPolicy.value=d.blockedPolicy??'retry';
      wander.checked=Boolean(d.wanderRadius);
      wanderLabel.hidden=Boolean(d.route.length);
      patrolChecks.hidden=wanderLabel.hidden;
      fields.wanderRadius.parentElement.hidden=!wander.checked||wanderLabel.hidden;
      patrolStack.hidden=fields.wanderRadius.parentElement.hidden;
      route.hidden=!d.route.length;
      editSculpt.hidden=false;
      editSculpt.textContent=d.sculpt?'Modifier le corps et le squelette':'Créer une copie modifiable';
      updateSculpt.hidden=!d.sculptId||!library.some(model=>model.id===d.sculptId);
      const palette=creaturePalette(d);
      for(const [key,element] of Object.entries(fields))element.value=typeof d[key]==='number'?Number(d[key].toFixed(3)):palette[key]??d[key]??({scale:1,hearing:4,leash:0,chaseSpeed:1.65,sightVertical:1.2}[key]??'');
      const mapAssets=getMap()?.soundAssets??[];
      const embeddedAssets=d.sculpt?.embeddedSounds??[];
      const clipChoices=[
        ['','(Défaut)'],
        ...mapAssets.map(a=>[a.id,'🎙 '+a.name]),
        ...embeddedAssets.filter(a=>!mapAssets.some(m=>m.id===a.id)).map(a=>[a.id,'📦 '+a.name]),
        ...Object.keys(larryClips).map(id=>[id,'Entité: '+id.replace('larry-','')]),
        ...Object.entries(surfaceSounds).map(([id,label])=>[id,label]),
        ...Object.entries(ambientSounds).map(([id,label])=>[id,label]),
      ];
      let assignedAudio=0;
      for(const slot of audioSlotKeys){
        const sel=audioSelects[slot];
        sel.replaceChildren(...clipChoices.map(([id,text])=>new Option(text,id)));
        const value=d.audioSlots?.[slot]??d.sculpt?.audioSlots?.[slot]??'';
        sel.value=value;
        if(value)assignedAudio++;
      }
      audioSec.summary.textContent='Sons ('+assignedAudio+'/4)';
      patrolSec.summary.textContent=!d.route.length&&d.wanderRadius
        ?'Patrouille & Errance (Errance '+d.wanderRadius+' m)'
        :'Patrouille & Errance ('+d.route.length+'/'+routeLimit(d)+')';
      for(const [i,p] of d.route.entries()){
        const row=make('li');
        const coord=make('span',p.x.toFixed(2)+' / '+p.y.toFixed(2)+' / '+p.z.toFixed(2),'entity-route-coord');
        const btns=make('div',null,'entity-route-btns');
        btns.append(
          button('Replacer',()=>commit(()=>Object.assign(p,getPoint()))),
          button('Retirer',()=>commit(()=>d.route.splice(i,1)))
        );
        row.append(coord,btns);
        route.append(row);
      }
    }else{
      patrolSec.summary.textContent='Patrouille & Errance';
      audioSec.summary.textContent='Sons (0/4)';
    }
    message.textContent=pendingSculpt?'Clique sur un sol pour placer « '+pendingSculpt.name+' ».':placement==='spawn'?'Clique au sol pour placer la créature.':
      placement==='route'?'Clique au sol pour ajouter des points. Reclique sur Tracer pour terminer.':
      d&&!d.route.length&&d.wanderRadius?'Errance dans un rayon de '+d.wanderRadius+' m.':
      d?d.route.length+' / '+routeLimit(d)+' points':'';
    drawRoute(d);
  }
  window.addEventListener('storage',event=>{if(event.key===sculptStorage){library=readSculpts(localStorage);refresh();}});
  function clearPlacement(){
    pendingSculpt=null;placement=null;
  }
  function getSelectedRoot(){
    const d=current();
    if(!d||!visible)return null;
    return previewGroup.children.find(root=>root.userData.entityId===d.id)??null;
  }
  function syncOutline(){
    if(outline)outline.update();
  }
  function syncScaleInput(value){
    if(fields.scale&&Number.isFinite(value))fields.scale.value=String(Number(value.toFixed(3)));
  }
  function syncPoseInputs(){
    const d=current();
    if(!d)return;
    for(const key of ['x','y','z','yaw','scale']){
      if(!fields[key])continue;
      const v=key==='scale'?(d.scale??1):(d[key]??0);
      fields[key].value=String(Number(Number(v).toFixed(3)));
    }
  }
  return {
    refresh,
    getSelected:()=>visible?(current()??null):null,
    getSelectedRoot,
    syncOutline,
    syncScaleInput,
    syncPoseInputs,
    get selectedId(){return visible?current()?.id:null;},
    select(id){
      const index=definitions().findIndex(entity=>entity.id===id);
      if(index<0)return false;
      selected=index;clearPlacement();refresh();render();onSelectionChange?.(current()??null);return true;
    },
    hit(ray){
      previewGroup.updateMatrixWorld(true);
      for(const hit of ray.intersectObjects(previewGroup.children,true)){
        let root=hit.object;
        while(root&&root.parent!==previewGroup){
          if(!root.visible)break;
          root=root.parent;
        }
        if(root?.visible&&root.parent===previewGroup&&root.userData.entityId!==undefined){
          return {id:root.userData.entityId,distance:hit.distance};
        }
      }
      return null;
    },
    startSculptPlacement(id){
      library=readSculpts(localStorage);
      const model=library.find(item=>item.id===id);
      if(!model)return 'Entité introuvable. Enregistre-la dans l’atelier des modèles, puis réessaie.';
      if(definitions().length>=maxMapEntities)return 'Cette carte contient déjà '+maxMapEntities+' entités.';
      pendingSculpt=model;placement=null;refresh();render();
      return null;
    },
    get placing(){return visible&&(Boolean(pendingSculpt)||Boolean(placement)&&Boolean(current()));},
    cancelPlacement(){
      if(!this.placing)return false;
      clearPlacement();refresh();render();return true;
    },
    place(point){
      if(!point)return;
      if(pendingSculpt){
        const map=getMap(),model=pendingSculpt;
        clearPlacement();
        if(!map||definitions().length>=maxMapEntities){refresh();return;}
        commit(()=>{
          (map.entities??=[]).push({...point,name:model.name,sculptId:model.id,sculpt:model.sculpt});
          selected=map.entities.length-1;
        });
        return model.name;
      }
      if(placement==='spawn'){placement=null;commit(()=>Object.assign(current(),point));}
      else if(placement==='route')commit(()=>current().route.push(point));
    },
    setVisible(value){
      visible=value;
      if(!value){clearPlacement();drawRoute(null);}
      group.visible=value;refresh();render();
    },
  };
}
