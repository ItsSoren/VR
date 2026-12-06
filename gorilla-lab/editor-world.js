import {readLocalMap,writeLocalMap} from './map-storage.js';
import {maxMapBytes,parseMap} from './map-format.js';
import {maxArrivalPoints,maxProjectBytes,maxProjectMaps,parseWorldProject,projectDraftKey,projectId,
  projectPlayKey,resolveWorldLink} from './world-project.js';

export function createWorldEditor(dialog,api){
  const field=id=>dialog.querySelector('#world-'+id);
  const parse=value=>parseWorldProject(value,parseMap,maxMapBytes);
  let project=null,active=null;
  const note=text=>{field('status').textContent=text;};
  const getCard=id=>project?.maps.find(card=>card.id===id);
  const selectedPiece=()=>api.piece();
  const anchors=()=>api.map().arrivals??[];

  function checkpoint(map=api.map()){
    if(!project)return;
    const card=getCard(active);
    if(card)card.map=map;
  }
  async function saveDraft(map){
    checkpoint(map);
    const raw=JSON.stringify(project);
    if(new TextEncoder().encode(raw).length>maxProjectBytes)throw Error('Le projet dépasse 48 Mo.');
    await writeLocalMap(projectDraftKey,raw);
  }
  function markUrl(){
    const url=new URL(location.href);
    url.searchParams.set('project','1');url.searchParams.set('card',active);
    url.searchParams.delete('exercise');
    history.replaceState(history.state,'',url);
  }
  function activate(id){
    const card=getCard(id);
    if(!card)return;
    checkpoint();
    active=id;
    markUrl();
    api.load(card.map);
    refresh();
  }
  function adopt(next,id){
    project=next;
    active=null;
    activate(project.maps.some(card=>card.id===id)?id:project.entry);
  }
  function add(map){
    if(project.maps.length>=maxProjectMaps)throw Error('Le projet contient déjà 12 cartes.');
    const card={id:projectId(),map:parseMap(map)};
    project.maps.push(card);activate(card.id);
  }
  function useAnchor(point){
    field('anchor-name').value=point?.name??'';
    const pose=point??api.suggestArrival();
    for(const key of ['x','y','z','yaw'])field(key).value=Number((pose[key]??0).toFixed(3));
    field('anchor-remove').disabled=!point;
    field('anchor-save').textContent=point?'Enregistrer le repère':'Ajouter le repère';
  }
  function targetOptions(preferred){
    const id=field('target').value;
    const map=id==='local'?api.map():getCard(id)?.map;
    const select=field('destination');
    select.replaceChildren(new Option('Point de départ','spawn'),...(map?.arrivals??[]).map(point=>new Option(point.name,point.id)));
    if(preferred&&![...select.options].some(option=>option.value===preferred))
      select.add(new Option('Repère manquant',preferred));
    select.value=preferred||'spawn';
  }
  function refresh(preferredAnchor){
    field('empty').hidden=Boolean(project);
    field('body').hidden=!project;
    if(!project)return;
    field('name').value=project.name;
    const options=()=>project.maps.map(card=>new Option(card.map.name,card.id));
    field('cards').replaceChildren(...options());field('cards').value=active;
    field('entry').replaceChildren(...options());field('entry').value=project.entry;
    field('remove-map').disabled=project.maps.length===1;
    const pointList=field('anchors');
    const chosen=preferredAnchor??pointList.value;
    pointList.replaceChildren(new Option('Nouveau repère',''),...anchors().map(point=>new Option(point.name,point.id)));
    pointList.value=anchors().some(point=>point.id===chosen)?chosen:'';
    useAnchor(anchors().find(point=>point.id===pointList.value));
    const piece=selectedPiece(),existing=piece?.worldLink;
    const useExisting=Boolean(piece&&!piece.water&&!piece.terrain&&!piece.flight&&!piece.excavation);
    field('selection').textContent=useExisting?'Pièce sélectionnée · '+piece.name:'Sélectionne une pièce ou ajoute un volume de liaison.';
    field('link-save').disabled=!useExisting;field('link-remove').disabled=!existing;
    field('target').replaceChildren(new Option('Cette carte','local'),...project.maps.filter(card=>card.id!==active).map(card=>new Option(card.map.name,card.id)));
    const target=existing?.map===active?'local':existing?.map??'local';
    if(![...field('target').options].some(option=>option.value===target))field('target').add(new Option('Carte manquante',target));
    field('target').value=target;targetOptions(existing?.anchor);
    field('mode').value=existing?.mode??'portal';
    field('transition').value=existing?.transition??'fade';
    field('carry').checked=existing?.carry===true;
    let broken=0;
    for(const card of project.maps){
      for(const row of card.map.pieces){
        if(!row.worldLink)continue;
        try{resolveWorldLink(project,card.id,card.map,row.worldLink);}
        catch{broken++;}
      }
    }
    note(broken?broken+' lien(s) ont une destination manquante.':'');
  }
  const link=()=>({map:field('target').value,anchor:field('destination').value,mode:field('mode').value,transition:field('transition').value,carry:field('carry').checked});
  function assertTarget(next){resolveWorldLink(project,active,api.map(),next);}
  function download(){
    checkpoint();
    const raw=JSON.stringify(parse(project));
    const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='projet.gorilla.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  const act=(id,fn)=>{field(id).onclick=async()=>{try{await fn();}catch(error){note(error.message);}};};
  act('create',()=>{
    const id=projectId();
    adopt({format:'gorilla-lab-world',version:1,name:api.map().name,entry:id,maps:[{id,map:api.map()}]},id);
  });
  act('new-map',()=>add(api.blank()));
  act('copy-map',()=>{
    checkpoint();
    const id=projectId();
    const copy=structuredClone(api.map());
    copy.name=(copy.name+' · copie').slice(0,56);
    for(const piece of copy.pieces)if(piece.worldLink?.map===active)piece.worldLink.map='local';
    if(project.maps.length>=maxProjectMaps)throw Error('Le projet contient déjà 12 cartes.');
    project.maps.push({id,map:copy});activate(id);
  });
  act('remove-map',()=>{
    if(project.maps.length===1||!confirm('Retirer cette carte du projet ? Les liens vers elle seront à corriger.'))return;
    const old=active,next=project.maps.find(card=>card.id!==old);
    project.maps=project.maps.filter(card=>card.id!==old);
    if(project.entry===old)project.entry=next.id;
    activate(next.id);
  });
  act('export',download);
  act('play-entry',()=>launch(project.entry));
  act('open-project',()=>field('project-file').click());
  act('add-file',()=>field('map-file').click());
  act('close',()=>dialog.close());
  act('leave',()=>{
    const url=new URL(location.href);
    url.searchParams.delete('project');url.searchParams.delete('card');
    location.href=url.href;
  });
  act('anchor-save',()=>{
    const id=field('anchors').value||projectId(),current=anchors(),position={};
    if(current.length>=maxArrivalPoints&&!current.some(point=>point.id===id))throw Error('La carte contient déjà 64 repères.');
    for(const key of ['x','y','z','yaw']){
      const input=field(key);
      if(!input.checkValidity()||!Number.isFinite(input.valueAsNumber))throw Error('Vérifie les coordonnées du repère.');
      position[key]=input.valueAsNumber;
    }
    const point={id,name:field('anchor-name').value.trim()||'Arrivée',...position};
    api.change(()=>{
      api.map().arrivals=[...current.filter(other=>other.id!==id),point];
    });
    refresh(id);
  });
  act('anchor-remove',()=>{
    const id=field('anchors').value;
    if(!id)return;
    api.change(()=>{api.map().arrivals=anchors().filter(point=>point.id!==id);});
    refresh('');
  });
  act('link-save',()=>{
    const piece=selectedPiece();
    if(!piece)return;
    const next=link();assertTarget(next);
    api.change(()=>{piece.worldLink=next;});
    refresh();
  });
  act('link-remove',()=>{
    const piece=selectedPiece();
    if(!piece?.worldLink)return;
    api.change(()=>{delete piece.worldLink;});
    refresh();
  });
  act('link-add',()=>{
    const next=link();assertTarget(next);
    api.createLink(next);
    refresh();
    dialog.close();
  });
  async function read(input,maxBytes,load){
    const file=input.files?.[0];input.value='';
    if(!file)return;
    try{
      if(file.size>maxBytes)throw Error('Fichier trop volumineux.');
      const raw=await file.text();
      if(dialog.open)load(raw);
    }catch(error){note(error.message);}
  }
  field('map-file').onchange=event=>read(event.target,maxMapBytes,raw=>add(raw));
  field('project-file').onchange=event=>read(event.target,maxProjectBytes,raw=>{
    if(project&&!confirm('Ouvrir ce projet à la place du brouillon de projet actuel ?'))return;
    adopt(parse(raw));
  });
  field('name').onchange=()=>{project.name=field('name').value.trim()||'Mon projet';api.save();};
  field('entry').onchange=()=>{project.entry=field('entry').value;api.save();};
  field('cards').onchange=()=>activate(field('cards').value);
  field('anchors').onchange=()=>useAnchor(anchors().find(point=>point.id===field('anchors').value));
  field('target').onchange=()=>targetOptions();

  async function launch(id=active){
    checkpoint();
    const clean=parse(project);
    await writeLocalMap(projectDraftKey,JSON.stringify(clean));
    await writeLocalMap(projectPlayKey,JSON.stringify(clean));
    location.href='./?project=1&card='+encodeURIComponent(id);
  }
  return {
    get active(){return Boolean(project);},
    open(){refresh();dialog.showModal();},
    async restore(id){
      const raw=await readLocalMap(projectDraftKey);
      if(!raw)throw Error('Aucun projet sauvegardé.');
      adopt(parse(raw),id);
    },
    saveDraft,
    launch,
  };
}
