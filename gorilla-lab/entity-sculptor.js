import {clipDuration,keyTimes,sampleSculptClip,moveSculptKey,insertSculptKey,minKeyGap,maxKeyGap} from './sculpt-timeline.js';
import {larryBuffer} from './larry-audio.js';
import * as T from 'three';
import {defaultSculptClips} from './sculpt-motion.js';
import {sculptPreset,applyLarryTexture} from './larry-model.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {readSculpts,normalizeSculpt,sculptStorage,sculptJoints,sculptStates,sculptPose,maxSculptVertices,sculptTextureZones,sculptRigJoints,maxExtraBones} from './sculpt-format.js';
import {sculptNeighbors,refineSculpt,simplifySculpt,sculptInfluence,shapeSculpt} from './sculpt-brush.js';
import {sculptGeometry,sculptVertices,sculptRig,applySculptPose} from './sculpt-rig.js';

export function openEntitySculptor({canvas,renderer,onClose}){
  const models=readSculpts(localStorage);
  const params=new URLSearchParams(location.search);
  const requested=params.get('entity');
  const make=(tag,className,markup)=>{
    const element=document.createElement(tag);element.className=className;element.innerHTML=markup;return element;
  };
  const toolbar=make('div','sculpt-toolbar',`
    <select data-ui="library" aria-label="Entit&eacute; enregistr&eacute;e"></select>
    <input data-ui="name" aria-label="Nom" maxlength="36">
    <button data-ui="sphere">Nouvelle sph&egrave;re</button><button data-ui="cube">Nouveau cube</button>
    <button class="strong" data-ui="save">Enregistrer l&rsquo;entit&eacute;</button>
    <button type="button" data-ui="place">Placer sur la carte</button>`);
  const brushes=[
    ['hook','K','Allonger','Prolonge une forme dans la direction du trait'],
    ['grab','G','Déplacer','Déplace le volume sous la brosse'],
    ['draw','D','Relief','Ajoute du volume le long de la surface'],
    ['carve','C','Creuser','Repousse la surface vers l’intérieur'],
    ['smooth','S','Lisser','Estompe les bosses et les raccords'],
    ['pinch','P','Pincer','Resserre les sommets pour marquer un pli'],
    ['refine','B','Densifier','Subdivise les grandes arêtes sous la brosse'],
    ['simplify','N','Simplifier','Fusionne les arêtes courtes sous la brosse'],
  ];
  const rail=make('nav','tool-rail sculpt-rail',brushes.map(([key,letter,label,title])=>
    `<button class="rail-btn" data-brush="${key}" title="${title} (${letter})"><span>${letter}</span><span>${label}</span></button>`).join(''));
  rail.setAttribute('aria-label','Brosses de sculpture');
  const inspector=make('aside','side sculpt-inspector',`
        <h2>Entité</h2>
        <div class="sculpt-tabs" aria-label="Mode de travail">
          <button data-ui="sculpt-tab">Sculpture</button>
          <button data-ui="motion-tab">Squelette</button>
          <button data-ui="animation-tab">Animations</button>
          <button data-ui="textures-tab">Textures</button>
        </div>
        <select data-ui="mode" hidden><option value="sculpt">Sculpture</option><option value="motion">Squelette</option><option value="animation">Animations</option><option value="textures">Textures</option></select>
        <label data-ui="preset-label">Modèle de départ <select data-ui="preset"><option value="">Choisir un modèle à copier</option><option value="sentinelle">Sentinelle</option><option value="vigie">Vigie</option><option value="larry">Big Larry</option></select></label>
        <label><input data-ui="work-light" type="checkbox" checked> Éclairage de travail</label>
        <div data-ui="sculpt">
          <label>Rayon <input data-ui="radius" type="range" min="8" max="160" step="1" value="52"></label>
          <label data-ui="spacing-label" hidden>Taille des ar&ecirc;tes <input data-ui="spacing" type="range" min="3" max="34" step="1" value="11"><span data-ui="spacing-value">11 px</span></label>
          <label data-ui="strength-label">Intensit&eacute; <input data-ui="strength" type="range" min=".15" max="1" step=".05" value=".65"></label>
          <label><input data-ui="mirror" type="checkbox" checked> Sym&eacute;trie gauche / droite</label>
          <label><input data-ui="adaptive" type="checkbox" checked> Ajouter des polygones sous la brosse</label>
          <p data-ui="mesh-count"></p>
          <button data-ui="simplify-all">Simplifier tout le mod&egrave;le</button>
          <label><input data-ui="wire" type="checkbox"> Afficher les polygones</label>
          <label>Couleur <input data-ui="color" type="color"></label>
          <button data-ui="undo">Annuler</button> <button data-ui="redo">R&eacute;tablir</button>
          <p data-ui="hint"></p>
        </div>
        <div data-ui="textures" hidden>
          <label>Zone <select data-ui="texture-zone"></select></label>
          <label>Importer une image <input data-ui="texture-file" type="file" accept="image/png,image/jpeg,image/webp"></label>
          <button data-ui="texture-remove">Retirer la texture de cette zone</button>
          <p data-ui="texture-summary"></p>
        </div>
        <div data-ui="motion" hidden>
          <section data-ui="skeleton">
          <label>Articulation <select data-ui="joint"></select></label>
          <div data-ui="bind-settings">
            <div class="entity-actions"><button data-ui="bone-add">Ajouter un os enfant</button><button data-ui="bone-remove">Retirer le dernier os ajouté</button></div>
            <label data-ui="bone-name-label">Nom de l’os ajouté<input data-ui="bone-name" maxlength="24"></label>
          <label>Souplesse des articulations <input data-ui="blend" type="range" min="0" max="1" step=".05" value=".5"></label>
          <p>Clique une articulation pour la choisir. Glisse-la pour d&eacute;placer son pivot en pose de repos.</p>
          <fieldset><legend>Pivot XYZ (m)</legend><div data-ui="pivot" style="display:flex;gap:4px"></div></fieldset>
          </div>
          <fieldset><legend>Rotation XYZ (&deg;)</legend><div data-ui="rotation" style="display:flex;gap:4px"></div></fieldset>
          </section><section data-ui="animation">
          <label>Animation <select data-ui="clip"></select></label>
          <button data-ui="default-motion">Générer les animations de base</button>
          <label>Axe de rotation à la souris <select data-ui="pose-axis"><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></select></label>
          <p>Glisse une articulation dans la vue pour la tourner. Ajoute ensuite une pose clé.</p>
          <select data-ui="frame" hidden aria-label="Pose clé"></select>

          <label>Position de la clé (s)<input data-ui="key-time" type="number" min="0" step=".01"></label>
          <label>Dur&eacute;e de la pose <input data-ui="duration" type="number" min=".08" max="30" step=".01" value=".35"></label>
          <label>Temps immobile (s)<input data-ui="hold" type="number" min="0" max="30" step=".01" value="0"></label>
          <label>Transition<select data-ui="curve"><option value="">Progressive</option><option value="linear">Linéaire</option><option value="step">Coupe</option></select></label>
          <div class="entity-actions"><button data-ui="add">Ajouter une pose clé</button><button data-ui="replace">Mettre &agrave; jour</button><button data-ui="delete">Supprimer</button></div>
          <div class="entity-actions"><button data-ui="rest">Remettre la pose &agrave; z&eacute;ro</button><button data-ui="play">Lire</button></div>
          <label>Échanger les poses avec <select data-ui="swap-clip"></select></label>
          <label>Au contact <select data-ui="contact"><option value="kill">Animation + &eacute;limination</option><option value="animate">Animation seule</option></select></label>
          <fieldset><legend>Screamer au contact</legend>
            <label><input data-ui="scare" type="checkbox"> Activer</label>
            <label>Durée (s)<input data-ui="scare-duration" type="number" min=".15" max="2" step=".05"></label>
            <label>Volume (%)<input data-ui="scare-volume" type="number" min="0" max="100" step="5"></label>
            <button data-ui="scare-preview">Tester le cri et la pose d’attaque</button>
          </fieldset>
          </section>
        </div>
        <output data-ui="status" role="status"></output>
  `);
  const views=make('div','sculpt-views','<button data-view="front">Avant</button><button data-view="side">Côté</button><button data-view="top">Dessus</button><button data-view="fit">Tout voir</button>');
  const layout=document.querySelector('main.layout'),head=layout.querySelector('.viewport-head');
  const timePanel=make('section','sculpt-time-panel',`
    <div class="sculpt-time-head">
      <label><input data-ui="ghost" type="checkbox" checked> Fantôme de la pose précédente</label>
      <label>Aller à (s) <input data-ui="time-value" type="number" min="0" step=".01" value="0"></label>
      <output data-ui="time-end"></output>
    </div>
    <div data-ui="timeline" class="sculpt-track" aria-label="Poses clés"></div>
    <input data-ui="playhead" type="range" min="0" max="1" step=".001" value="0" aria-label="Curseur de lecture">
  `);
  timePanel.hidden=true;
  layout.querySelector('.viewport').insertBefore(timePanel,layout.querySelector('.viewport-foot'));
  const title=head.querySelector('strong'),footer=layout.querySelector('.preview-footer');
  const previousTitle=title.textContent,previousFooter=footer.textContent;
  const $=key=>inspector.querySelector('[data-ui="'+key+'"]')??toolbar.querySelector('[data-ui="'+key+'"]')??timePanel.querySelector('[data-ui="'+key+'"]');
  document.querySelector('.top-actions').append(toolbar);
  layout.prepend(rail);layout.append(inspector);head.append(views);
  const wasFullscreen=document.body.classList.contains('preview-fullscreen');
  document.body.classList.remove('preview-fullscreen');
  document.body.dataset.workspace='sculpt';
  title.textContent='Entité / Sculpture';footer.textContent='Clic droit : tourner · Molette : zoomer · Clic molette : déplacer la vue';
  const scene=new T.Scene();scene.background=new T.Color('#182029');
  const camera=new T.PerspectiveCamera(44,1,.03,100);camera.position.set(2,1.55,-2.7);
  const events=new AbortController();
  const listen=(target,event,handler)=>target.addEventListener(event,handler,{signal:events.signal});
  const controls=new OrbitControls(camera,canvas);controls.target.set(0,.65,0);
  controls.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.PAN,RIGHT:T.MOUSE.ROTATE};
  const sky=new T.HemisphereLight('#e5f0ff','#5c3d46',2.1),light=new T.DirectionalLight('#fff0e0',2.7);
  const fill=new T.DirectionalLight('#eef5ff',0);
  light.position.set(-2,4,-3);
  const grid=new T.GridHelper(6,24,'#c6d9e9','#748b9e');
  grid.material.toneMapped=false;
  scene.add(sky,light,fill,grid);
  function applyWorkLight(){
    const enabled=$('work-light').checked;
    scene.background.set(enabled?'#344350':'#182029');
    sky.color.set(enabled?'#f1f6ff':'#e5f0ff');
    sky.groundColor.set(enabled?'#c3c9d5':'#5c3d46');
    sky.intensity=enabled?3.2:2.1;
    fill.intensity=enabled?2.7:0;
  }
  applyWorkLight();
  $('work-light').onchange=()=>{applyWorkLight();requestRender();};
  const material=new T.MeshStandardMaterial({color:'#62566b',roughness:.84,side:T.DoubleSide});
  const brushMesh=new T.Mesh(new T.RingGeometry(.978,1,44),new T.MeshBasicMaterial({color:'#d0f1ff',side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,opacity:.8}));
  brushMesh.renderOrder=4;
  scene.add(brushMesh);brushMesh.visible=false;
  const guides=new T.Group();scene.add(guides);
  const dotGeo=new T.SphereGeometry(.027,9,6),jointMaterial=new T.MeshBasicMaterial({color:'#92b9db',depthTest:false});
  const activeMaterial=new T.MeshBasicMaterial({color:'#ffc35e',depthTest:false});
  const guideLine=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:'#96a9bb',depthTest:false}));
  guides.add(guideLine);
  const dots=[];
  let audition,previewScareUntil=0,playTime=0,ghostRig,dragKey=null;
  const ghostMaterial=new T.MeshBasicMaterial({color:'#8ddcff',transparent:true,opacity:.25,wireframe:true,depthWrite:false});
  const ray=new T.Raycaster(),pointer=new T.Vector2(),plane=new T.Plane(),axis=new T.Vector3();
  const undo=[],redo=[];
  let activeBrush='hook',adaptiveMesh=false;
  let id,mesh,rig,data,pose,dirty=false,stroke,pivotDrag,poseDrag,frame=0,started=null,raf=0,adjacency=[];
  const option=(value,label)=>new Option(label,value);
  $('texture-zone').replaceChildren(...Object.entries(sculptTextureZones).map(([id,label])=>new Option(label,id)));
  function syncJoints(index=joint()){
    const joints=sculptRigJoints(data);
    $('joint').replaceChildren(...joints.map(([name],i)=>option(i,name)));
    $('joint').value=String(T.MathUtils.clamp(index,0,joints.length-1));
    while(dots.length>joints.length)dots.pop().removeFromParent();
    while(dots.length<joints.length){
      const dot=new T.Mesh(dotGeo,jointMaterial);dot.renderOrder=3;guides.add(dot);dots.push(dot);
    }
  }
  $('clip').replaceChildren(...sculptStates.map((name,i)=>option(i,name)));
  const fields=(key,step,min,max)=>{
    const inputs=['X','Y','Z'].map(axis=>{
      const input=document.createElement('input');
      Object.assign(input,{type:'number',min,max,step});
      input.style.width='33%';input.setAttribute('aria-label',key+' '+axis);$(key).append(input);
      return input;
    });
    return inputs;
  };
  const pivots=fields('pivot',.02,-3,3),rotations=fields('rotation',1,-180,180);
  const requestRender=()=>{if(!raf)raf=requestAnimationFrame(render);};
  controls.addEventListener('change',requestRender);
  const observer=new ResizeObserver(requestRender);observer.observe(canvas);
  const topologyBrush=key=>key==='refine'||key==='simplify';
  const selectBrush=key=>{
    activeBrush=key;
    for(const button of rail.querySelectorAll('[data-brush]'))button.setAttribute('aria-pressed',String(button.dataset.brush===key));
    const info=brushes.find(([name])=>name===key);
    const topology=topologyBrush(key);
    $('spacing-label').hidden=!topology;$('strength-label').hidden=topology;
    $('hint').textContent=info[3]+(topology?'. Réduis la taille pour des détails plus fins.':'. Maj pour lisser, Ctrl pour inverser Relief ou Creuser.');

  };
  selectBrush(activeBrush);
  $('spacing').oninput=()=>{$('spacing-value').textContent=$('spacing').value+' px';};
  for(const button of rail.querySelectorAll('[data-brush]'))button.onclick=()=>selectBrush(button.dataset.brush);
  views.onclick=event=>{
    const view=event.target.dataset.view;if(!view)return;
    mesh.geometry.computeBoundingSphere();
    const bounds=mesh.geometry.boundingSphere,distance=Math.max(.60,bounds.radius*3.6);
    controls.target.copy(bounds.center);
    const offset=view==='front'?[0,0,-1]:view==='side'?[1,0,0]:view==='top'?[0,1,-.001]:[.55,.22,-1];
    camera.position.fromArray(offset).normalize().multiplyScalar(distance).add(controls.target);
    controls.update();requestRender();
  };
  const status=message=>{$('status').textContent=message;};
  const countText=new Intl.NumberFormat('fr-FR');
  function updateCount(){
    const {geometry}=mesh;
    if(data?.skinTexture==='larry'&&geometry.attributes.uv?.count!==geometry.attributes.position.count)applyLarryTexture(mesh);
    $('mesh-count').textContent=countText.format(geometry.index.count/3)+' triangles · '+countText.format(geometry.attributes.position.count)+' sommets';
  }
  const edit=()=>{dirty=true;status('Modifications en cours');requestRender();};
  const joint=()=>Number($('joint').value);
  const clip=()=>data.clips[Number($('clip').value)];
  function library(){
    $('library').replaceChildren(option('','Brouillon'),...models.map(model=>option(model.id,model.name)));
    $('library').value=id??'';
  }
  function stop(){
    started=null;$('play').textContent='Lire';
    if(rig)applySculptPose(rig,pose);
    requestRender();
  }
  const clipIndex=()=>Number($('clip').value);
  const previewFrames=()=>clip().length?clip():defaultSculptClips()[clipIndex()];
  function updatePlayhead(){
    const duration=clipDuration(previewFrames());
    $('playhead').max=duration;
    $('playhead').value=playTime;
    if(document.activeElement!==$('time-value'))$('time-value').value=playTime.toFixed(2);
    $('time-value').max=duration;
    $('time-end').textContent=duration.toFixed(2)+' s au total';
  }
  function seek(time){
    const frames=previewFrames();
    playTime=T.MathUtils.clamp(time,0,clipDuration(frames));
    const sampled=sampleSculptClip(frames,playTime,false);
    if(sampled)pose=data.pivots.map((_,i)=>sampled[i]??[0,0,0]);
    stop();
    rotations.forEach((input,i)=>{input.value=pose[joint()][i];});
    updatePlayhead();
  }
  function renderTimeline(){
    const track=$('timeline'),times=keyTimes(clip()),duration=clipDuration(previewFrames());
    track.replaceChildren();
    for(const [i,at] of times.entries()){
      const key=document.createElement('button');key.type='button';key.draggable=true;
      key.textContent=String(i+1);
      key.title='Pose '+(i+1)+' à '+at.toFixed(2)+' s';
      key.setAttribute('aria-label',key.title);
      key.style.left=(at/duration*100)+'%';
      key.setAttribute('aria-pressed',String(i===frame));
      key.onclick=()=>{frame=i;selectFrame();};
      key.onkeydown=event=>{
        if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
        event.preventDefault();
        const delta=(event.key==='ArrowLeft'?-1:1)*(event.shiftKey?.25:.05);
        applyKeys(moveSculptKey(clip(),i,at+delta));
        $('timeline').children[frame]?.focus();
      };
      key.ondragstart=event=>{dragKey=i;event.dataTransfer.setData('text/plain',String(i));};
      key.ondragend=()=>{dragKey=null;};
      track.append(key);
    }
  }
  function updateControls(){
    pivots.forEach((input,i)=>{input.value=data.pivots[joint()][i];});
    rotations.forEach((input,i)=>{input.value=pose[joint()][i];});
    frame=Math.min(frame,Math.max(0,clip().length-1));
    $('frame').replaceChildren(...clip().map((_,i)=>option(i,'Pose '+(i+1))));
    $('frame').value=String(frame);
    renderTimeline();updatePlayhead();
    $('bone-add').disabled=(data.extraBones?.length??0)>=maxExtraBones;
    $('bone-remove').disabled=!data.extraBones?.length;
    const extra=data.extraBones?.[joint()-sculptJoints.length];
    $('bone-name-label').hidden=!extra;
    $('bone-name').value=extra?.name??'';
    $('scare').checked=Boolean(data.screamer?.enabled);
    $('scare-duration').value=data.screamer?.duration??.68;
    $('scare-volume').value=Math.round((data.screamer?.volume??.7)*100);
    $('key-time').disabled=clip().length<2;
    $('key-time').max=Math.max(0,clipDuration(clip())-minKeyGap);
    $('key-time').value=keyTimes(clip())[frame]?.toFixed(2)??'';
    $('duration').value=clip()[frame]?.duration??.35;
    $('hold').value=clip()[frame]?.hold??0;
    $('curve').value=clip()[frame]?.curve??'';
    $('swap-clip').replaceChildren(new Option('Choisir une animation',''),
      ...sculptStates.flatMap((name,i)=>i===clipIndex()?[]:[new Option(name,String(i))]));
    $('replace').disabled=$('delete').disabled=!clip().length;
    $('add').disabled=clip().length>=12;
  }
  function updateMode(){
    stop();rig?.dispose();rig=null;ghostRig?.dispose();ghostRig=null;
    const mode=$('mode').value;
    for(const key of ['sculpt','motion','animation','textures']){
      $(key+'-tab').setAttribute('aria-pressed',String(key===mode));
    }
    mesh.visible=mode==='sculpt';guides.visible=mode==='motion'||mode==='animation';brushMesh.visible=false;
    $('sculpt').hidden=mode!=='sculpt';
    $('motion').hidden=mode!=='motion'&&mode!=='animation';
    $('bind-settings').hidden=mode!=='motion';$('animation').hidden=mode!=='animation';
    $('preset-label').hidden=mode!=='sculpt';
    document.body.dataset.sculptPanel=mode;
    $('textures').hidden=mode!=='textures';rail.hidden=mode!=='sculpt';timePanel.hidden=mode!=='animation';
    const zones=Object.keys(data.textures??{});
    $('texture-summary').textContent=zones.length?zones.map(zone=>sculptTextureZones[zone]).join(' · '):'Aucune texture importée.';
    $('texture-remove').disabled=!data.textures?.[$('texture-zone').value];
    for(const button of rail.querySelectorAll('[data-brush]'))button.disabled=!mesh.visible;
    title.textContent='Entité / '+{sculpt:'Sculpture',motion:'Squelette',animation:'Animations',textures:'Textures'}[mode];
    if(!mesh.visible){
      rig=sculptRig({...data,...snapshot(),onTextureLoad:()=>{if(inspector.isConnected)requestRender();}});
      if(data.skinTexture==='larry'&&!data.textures)applyLarryTexture(rig.mesh);
      scene.add(rig.mesh);applySculptPose(rig,pose);
    }
    updateControls();
  }
  function load(shape,model){
    mesh?.removeFromParent();mesh?.geometry.dispose();
    id=model?.id;
    const geometry=sculptGeometry(shape,model?.sculpt.vertices,model?.sculpt.indices);
    mesh=new T.Mesh(geometry,material);scene.add(mesh);
    adjacency=sculptNeighbors(geometry);adaptiveMesh=Boolean(model?.sculpt.indices);updateCount();
    data=normalizeSculpt(model?.sculpt??{base:shape,vertices:sculptVertices(geometry)});
    if(!data.skinTexture&&material.map){material.map=null;material.needsUpdate=true;}
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    pose=sculptPose(data);syncJoints(0);frame=0;playTime=0;undo.length=redo.length=0;dirty=false;
    $('name').value=model?.name??'Ma créature';$('contact').value=data.contact;
    $('color').value=data.color;material.color.set(data.color);
    $('blend').value=data.skinBlend??.5;
    $('mode').value='sculpt';status('');library();updateMode();
  }
  function canLeave(){return !dirty||confirm('Quitter ce brouillon sans enregistrer les modifications ?');}
  $('sphere').onclick=()=>{if(canLeave())load('sphere');};
  $('cube').onclick=()=>{if(canLeave())load('cube');};
  $('library').onchange=()=>{
    const model=models.find(item=>item.id===$('library').value);
    if(model&&canLeave())load(model.sculpt.base,model);
    else library();
  };
  $('mode').onchange=updateMode;
  const showMode=mode=>{$('mode').value=mode;updateMode();};
  $('sculpt-tab').onclick=()=>showMode('sculpt');
  $('motion-tab').onclick=()=>showMode('motion');
  $('animation-tab').onclick=()=>showMode('animation');
  $('textures-tab').onclick=()=>showMode('textures');
  $('texture-zone').onchange=()=>{$('texture-remove').disabled=!data.textures?.[$('texture-zone').value];};
  $('texture-remove').onclick=()=>{
    if(!data.textures)return;
    delete data.textures[$('texture-zone').value];
    if(!Object.keys(data.textures).length)delete data.textures;
    edit();updateMode();
  };
  $('texture-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    const zone=$('texture-zone').value,target=data;
    let bitmap;
    try{
      bitmap=await createImageBitmap(file);
      const image=document.createElement('canvas');
      const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
      image.width=Math.max(1,Math.round(bitmap.width*scale));image.height=Math.max(1,Math.round(bitmap.height*scale));
      image.getContext('2d').drawImage(bitmap,0,0,image.width,image.height);
      let url=image.toDataURL('image/webp',.78);
      if(url.length>160000)url=image.toDataURL('image/webp',.55);
      if(url.length>160000)throw Error();
      if(data!==target||!inspector.isConnected)return;
      data.textures={...data.textures,[zone]:url};
      edit();updateMode();
    }catch{status('Image illisible ou trop lourde.');}
    finally{bitmap?.close();}
  };
  $('default-motion').onclick=()=>{
    data.clips=normalizeSculpt({...data,clips:data.clips.map((clip,i)=>clip.length?clip:defaultSculptClips()[i])}).clips;
    frame=0;selectFrame();edit();
  };
  $('preset').onchange=()=>{
    const value=$('preset').value;$('preset').value='';
    if(value&&canLeave())load('sphere',sculptPreset(value));
  };
  $('blend').onchange=()=>{data.skinBlend=Number($('blend').value);edit();updateMode();};
  $('wire').onchange=()=>{material.wireframe=$('wire').checked;requestRender();};
  $('color').oninput=()=>{data.color=$('color').value;material.color.set(data.color);edit();};
  $('name').oninput=edit;
  $('contact').onchange=()=>{data.contact=$('contact').value;edit();};
  function saveSculpt(){
    if(!id&&models.length>=20){status('La bibliothèque contient déjà 20 créatures.');return;}
    const sculpt=normalizeSculpt({...data,...snapshot()});
    if(!sculpt){status('Le maillage de cette entité est invalide.');return;}
    const entry={id:id??crypto.randomUUID(),name:$('name').value.trim()||'Ma créature',sculpt};
    const next=[...models.filter(model=>model.id!==id),entry];
    try{localStorage.setItem(sculptStorage,JSON.stringify(next));}
    catch{status('Sauvegarde impossible. Le stockage du navigateur est plein ou bloqué.');return;}
    models.splice(0,models.length,...next);id=entry.id;dirty=false;library();
    status('Entité enregistrée.');
    return entry;
  }
  $('save').onclick=saveSculpt;
  $('place').onclick=()=>{
    const entry=saveSculpt();
    if(!entry)return;
    const params=new URLSearchParams({tab:'entities',entity:entry.id});
    if(new URLSearchParams(location.search).get('exercise')==='entites')params.set('exercise','entites');
    location.assign('./editor.html?'+params);
  };
  $('joint').onchange=()=>{updateControls();requestRender();};
  pivots.forEach((input,i)=>{input.onchange=()=>{
    if(!Number.isFinite(input.valueAsNumber)){updateControls();return;}
    data.pivots[joint()][i]=T.MathUtils.clamp(input.valueAsNumber,-3,3);edit();updateMode();
  };});
  rotations.forEach((input,i)=>{input.oninput=()=>{
    if(!Number.isFinite(input.valueAsNumber))return;
    pose[joint()][i]=T.MathUtils.clamp(input.valueAsNumber,-180,180);stop();
  };});
  function selectFrame(){
    if(clip().length)pose=structuredClone(clip()[frame].pose);
    else pose=sculptPose(data);
    playTime=keyTimes(clip())[frame]??0;
    stop();updateControls();
  }
  $('bone-add').onclick=()=>{
    const parent=joint(),index=data.pivots.length;
    (data.extraBones??=[]).push({name:'Os '+(index-sculptJoints.length+1),parent});
    const [x,y,z]=data.pivots[parent];data.pivots.push([x,Math.min(3,y+.12),z]);
    pose.push([0,0,0]);
    for(const clip of data.clips)for(const key of clip)key.pose.push([0,0,0]);
    syncJoints(index);edit();updateMode();
  };
  $('bone-remove').onclick=()=>{
    if(!data.extraBones?.length)return;
    data.extraBones.pop();data.pivots.pop();pose.pop();
    for(const clip of data.clips)for(const key of clip)key.pose.pop();
    syncJoints();edit();updateMode();
  };
  $('bone-name').onchange=()=>{
    const bone=data.extraBones?.[joint()-sculptJoints.length],name=$('bone-name').value.trim();
    if(bone&&name){bone.name=name;syncJoints();edit();}
  };
  for(const name of ['scare','scare-duration','scare-volume'])$(name).onchange=()=>{
    const volume=$('scare-volume').valueAsNumber;
    data.screamer={enabled:$('scare').checked,duration:T.MathUtils.clamp($('scare-duration').valueAsNumber||.68,.15,2),
      volume:T.MathUtils.clamp(Number.isFinite(volume)?volume/100:.7,0,1)};
    edit();updateControls();
  };
  $('scare-preview').onclick=async()=>{
    $('clip').value='3';frame=0;selectFrame();
    previewScareUntil=performance.now()+Math.max(.15,$('scare-duration').valueAsNumber||.68)*1000;
    $('play').click();
    const Audio=window.AudioContext??window.webkitAudioContext;
    if(!Audio)return;
    try{
      audition??=new Audio();await audition.resume();
      const source=audition.createBufferSource(),gain=audition.createGain();
      source.buffer=larryBuffer(audition,'larry-scream')[0];
      gain.gain.value=.55*T.MathUtils.clamp(($('scare-volume').valueAsNumber||0)/100,0,1);
      source.connect(gain);gain.connect(audition.destination);source.start();
      source.onended=()=>{source.disconnect();gain.disconnect();};
    }catch{status('Le navigateur ne peut pas lire le cri.');}
  };
  $('clip').onchange=()=>{frame=0;selectFrame();};
  $('frame').onchange=()=>{frame=Number($('frame').value);selectFrame();};
  const makeFrame=()=>({
    duration:T.MathUtils.clamp($('duration').valueAsNumber||.35,minKeyGap,maxKeyGap),
    hold:T.MathUtils.clamp($('hold').valueAsNumber||0,0,$('duration').valueAsNumber||.35),
    curve:$('curve').value,
    pose:structuredClone(pose),
  });
  function applyKeys(result){
    data.clips[clipIndex()]=result.frames;frame=result.index;edit();selectFrame();
  }
  $('add').onclick=()=>{if(clip().length<12)applyKeys(insertSculptKey(clip(),playTime,makeFrame()));};
  $('replace').onclick=()=>{clip()[frame]=makeFrame();edit();selectFrame();};
  for(const field of ['duration','hold','curve'])$(field).onchange=()=>{
    const key=clip()[frame];
    if(!key)return;
    const {duration,hold,curve}=makeFrame();
    Object.assign(key,{duration,hold,curve});edit();selectFrame();
  };
  $('delete').onclick=()=>{clip().splice(frame,1);frame=Math.max(0,frame-1);edit();selectFrame();};
  $('rest').onclick=()=>{pose=sculptPose(data);stop();updateControls();};
  $('playhead').oninput=()=>seek($('playhead').valueAsNumber);
  $('key-time').onchange=()=>{
    const time=$('key-time').valueAsNumber;
    if(Number.isFinite(time))applyKeys(moveSculptKey(clip(),frame,time));
  };
  $('time-value').onchange=()=>{if(Number.isFinite($('time-value').valueAsNumber))seek($('time-value').valueAsNumber);};
  $('ghost').onchange=requestRender;
  $('timeline').ondragover=event=>{if(dragKey!==null)event.preventDefault();};
  $('timeline').ondrop=event=>{
    if(dragKey===null)return;
    event.preventDefault();
    const track=$('timeline').getBoundingClientRect();
    const t=T.MathUtils.clamp((event.clientX-track.left)/track.width,0,1)*clipDuration(clip());
    const index=dragKey;dragKey=null;
    applyKeys(moveSculptKey(clip(),index,t));
  };
  $('swap-clip').onchange=()=>{
    const other=$('swap-clip').value;
    if(other==='')return;
    const i=clipIndex(),j=Number(other);
    [data.clips[i],data.clips[j]]=[data.clips[j],data.clips[i]];
    frame=0;edit();selectFrame();
  };
  $('play').onclick=()=>{
    if(started!==null){seek(playTime);return;}
    if(!clip().length)status('Aperçu de l’animation de base.');
    if(playTime>=clipDuration(previewFrames()))playTime=0;
    started=performance.now()-playTime*1000;$('play').textContent='Pause';requestRender();
  };
  const buffer=()=>mesh.geometry.attributes.position;
  const snapshot=()=>({base:data.base,vertices:sculptVertices(mesh.geometry),
    indices:adaptiveMesh?Array.from(mesh.geometry.index.array):undefined});
  function changed(){
    buffer().needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();edit();
  }
  function history(from,to){
    if(!from.length||stroke||!mesh.visible)return;
    to.push(snapshot());
    const prior=from.pop();
    mesh.geometry.dispose();
    mesh.geometry=sculptGeometry(prior.base,prior.vertices,prior.indices);
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    adaptiveMesh=Boolean(prior.indices);adjacency=sculptNeighbors(mesh.geometry);updateCount();
    edit();
  }
  $('undo').onclick=()=>history(undo,redo);
  $('redo').onclick=()=>history(redo,undo);
  const brushNormal=new T.Vector3(),ringNormal=new T.Vector3(0,0,1),cameraPoint=new T.Vector3();
  function radiusAt(point){
    cameraPoint.copy(point).applyMatrix4(camera.matrixWorldInverse);
    return Math.max(.004,Number($('radius').value)*2*Math.abs(cameraPoint.z)*Math.tan(T.MathUtils.degToRad(camera.fov/2))/Math.max(canvas.clientHeight,1));
  }
  function setRay(x,y){
    camera.updateMatrixWorld();
    const rect=canvas.getBoundingClientRect();
    pointer.set(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height);
    ray.setFromCamera(pointer,camera);
  }
  const hit=()=>ray.intersectObject(mesh,false)[0];
  function cursor(found){
    brushMesh.visible=Boolean(found);
    if(found){
      brushNormal.copy(found.face.normal);
      brushMesh.position.copy(found.point).addScaledVector(brushNormal,.002);
      brushMesh.quaternion.setFromUnitVectors(ringNormal,brushNormal);
      brushMesh.scale.setScalar(radiusAt(found.point));
    }
    requestRender();
  }
  const reflected=center=>center.clone().setX(-center.x);
  function addDetail(center,radius,mirror,passes){
    if(!$('adaptive').checked)return false;
    const centers=mirror?[center,reflected(center)]:[center];
    let changedTopology=false;
    for(let i=0;i<passes;i++){
      if(!refineSculpt(mesh.geometry,centers,radius*1.16,radius*.56))break;
      changedTopology=true;
    }
    if(changedTopology){adaptiveMesh=true;adjacency=sculptNeighbors(mesh.geometry);updateCount();}
    return changedTopology;
  }
  function influence(center,radius,mirror,face){
    const seeds=face?[face.a,face.b,face.c]:undefined;
    const direct=sculptInfluence(buffer().array,adjacency,center,radius,seeds);
    const other=mirror&&Math.abs(center.x)>radius*.035?
      sculptInfluence(buffer().array,adjacency,reflected(center),radius):[];
    if(!other.length)return {direct,other};
    const strongest=new Map(direct);
    const mirrored=new Map(other);
    return {direct:direct.filter(([id,w])=>w>=(mirrored.get(id)??0)),
      other:other.filter(([id,w])=>w>(strongest.get(id)??0))};
  }
  function apply(center,weights,tool,delta,power,original=buffer().array.slice()){
    const pos=buffer().array,normals=mesh.geometry.attributes.normal.array;
    shapeSculpt(pos,original,normals,adjacency,weights.direct,center,tool,delta,power);
    shapeSculpt(pos,original,normals,adjacency,weights.other,reflected(center),tool,delta,power,true);
  }
  function remember(prior=snapshot()){
    undo.push(prior);if(undo.length>16)undo.shift();redo.length=0;
  }
  $('simplify-all').onclick=()=>{
    if(stroke||!mesh.visible)return;
    const geometry=mesh.geometry,prior=snapshot();
    geometry.computeBoundingSphere();
    const {center,radius}=geometry.boundingSphere;
    let reduced=false;
    for(let i=0;i<6;i++){
      if(!simplifySculpt(geometry,[center],radius+.01,Math.max(.03,radius*.14)))break;
      reduced=true;
    }
    if(!reduced){status('Aucune arête courte ne peut être fusionnée.');return;}
    remember(prior);adaptiveMesh=true;adjacency=sculptNeighbors(geometry);updateCount();edit();
  };
  function topologyStamp(point,radius){
    const centers=stroke.mirror?[point,reflected(point)]:[point];
    const spacing=Number($('spacing').value)*radius/Number($('radius').value);
    const geometry=mesh.geometry,refining=stroke.tool==='refine';
    const changedTopology=refining?refineSculpt(geometry,centers,radius,spacing):
      simplifySculpt(geometry,centers,radius,spacing*1.4);
    if(!changedTopology){
      if(stroke.prior){
        if(refining&&buffer().count>=maxSculptVertices)status('Limite de sommets atteinte. Simplifie une zone pour continuer.');
        else status(refining?'Aucune arête à subdiviser ici. Réduis la taille des arêtes.':
          'Aucune arête à fusionner ici. Augmente la taille des arêtes ou le rayon.');
      }
      return;
    }
    if(stroke.prior){remember(stroke.prior);stroke.prior=null;}
    adaptiveMesh=true;adjacency=sculptNeighbors(geometry);updateCount();edit();
  }
  function stamp(found,event,power){
    const {point}=found,rad=radiusAt(point);
    if(topologyBrush(stroke.tool)){topologyStamp(point,rad);return;}
    const tool=event.shiftKey?'smooth':stroke.tool;
    if(!stroke.detailAt||stroke.detailAt.distanceToSquared(point)>rad*rad*.30){
      if(addDetail(point,rad,stroke.mirror,2))found=hit()??found;
      stroke.detailAt=point.clone();
    }
    const weights=influence(found.point,rad,stroke.mirror,found.face);
    if(!weights.direct.length&&!weights.other.length)return;
    const intensity=Number($('strength').value);
    const sign=(tool==='carve'?-1:1)*(event.ctrlKey||event.metaKey?-1:1);
    const strength=tool==='smooth'?.55:tool==='pinch'?.16:sign*rad*.19;
    apply(found.point,weights,tool,axis,power*intensity*strength);
    changed();
  }
  listen(canvas,'pointerdown',event=>{
    if(event.button!==0||stroke||pivotDrag||poseDrag)return;
    setRay(event.clientX,event.clientY);
    if(!mesh.visible){
      const mode=$('mode').value;
      if(mode!=='motion'&&mode!=='animation')return;
      const found=ray.intersectObjects(dots,false)[0];
      if(!found)return;
      const index=dots.indexOf(found.object);
      $('joint').value=String(index);
      if(mode==='animation'){
        stop();updateControls();
        const axis=Number($('pose-axis').value);
        poseDrag={id:event.pointerId,index,axis,from:event.clientX,value:pose[index]?.[axis]??0};
        canvas.setPointerCapture(event.pointerId);controls.enabled=false;
        return;
      }
      stop();applySculptPose(rig,sculptPose(data));
      const point=new T.Vector3(...data.pivots[index]);
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),point);
      const origin=ray.ray.intersectPlane(plane,new T.Vector3());
      if(!origin)return;
      pivotDrag={id:event.pointerId,index,offset:point.sub(origin)};
      updateControls();
    }else{
      let found=hit();if(!found)return;
      const center=found.point,radius=radiusAt(center),mirror=$('mirror').checked;
      if(topologyBrush(activeBrush)&&!event.shiftKey){
        stroke={id:event.pointerId,tool:activeBrush,mirror,x:event.clientX,y:event.clientY,prior:snapshot()};
        topologyStamp(center,radius);
      }else{
        const tool=event.shiftKey?'smooth':activeBrush;
        remember();
        if(addDetail(center,radius,mirror,4)){found=hit()??found;edit();}
        const weights=influence(found.point,radius,mirror,found.face);
        if(!weights.direct.length){
          status(buffer().count>=maxSculptVertices?'Limite de polygones atteinte. Agrandis la brosse.':'Agrandis la brosse pour atteindre les sommets de cette zone.');
          return;
        }
        plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),found.point);
        stroke={id:event.pointerId,tool,center:found.point,mirror,radius,weights,
          anchor:weights.direct.reduce((best,w)=>w[1]>best[1]?w:best)[0],
          original:tool==='grab'?buffer().array.slice():null,
          projected:found.point.clone(),x:event.clientX,y:event.clientY,detailAt:found.point.clone()};
        if(tool!=='hook'&&tool!=='grab')stamp(found,event,1);
      }
      cursor(null);
    }
    canvas.setPointerCapture(event.pointerId);controls.enabled=false;
  });
  const delta=new T.Vector3(),tip=new T.Vector3();
  listen(canvas,'pointermove',event=>{
    if(poseDrag?.id===event.pointerId){
      const {index,axis,from,value}=poseDrag;
      pose[index]??=[0,0,0];
      pose[index][axis]=T.MathUtils.clamp(Math.round(value+(event.clientX-from)*.85),-180,180);
      rotations[axis].value=pose[index][axis];applySculptPose(rig,pose);requestRender();
      return;
    }
    if(pivotDrag?.id===event.pointerId){
      setRay(event.clientX,event.clientY);
      if(!ray.ray.intersectPlane(plane,axis))return;
      const values=axis.add(pivotDrag.offset).clampScalar(-3,3).toArray().map(n=>Math.round(n*1000)/1000);
      data.pivots[pivotDrag.index]=values;
      pivots.forEach((input,i)=>{input.value=values[i];});
      edit();return;
    }
    if(!mesh.visible)return;
    setRay(event.clientX,event.clientY);
    if(!stroke){cursor(hit());return;}
    if(stroke.id!==event.pointerId)return;
    const intensity=Number($('strength').value);
    if(stroke.tool==='grab'||stroke.tool==='hook'){
      if(!ray.ray.intersectPlane(plane,axis))return;
      if(stroke.tool==='grab'){
        delta.subVectors(axis,stroke.center);
        apply(stroke.center,stroke.weights,'grab',delta,intensity,stroke.original);
      }else{
        delta.subVectors(axis,stroke.projected);
        const steps=Math.min(24,Math.max(1,Math.ceil(delta.length()/(stroke.radius*.20))));
        delta.multiplyScalar(1/steps);
        for(let i=0;i<steps;i++){
          tip.fromBufferAttribute(buffer(),stroke.anchor);
          if(stroke.detailAt.distanceToSquared(tip)>stroke.radius**2*.42){
            addDetail(tip,stroke.radius,stroke.mirror,1);stroke.detailAt.copy(tip);
          }
          apply(tip,influence(tip,stroke.radius,stroke.mirror),'hook',delta,.75+intensity*.35);
        }
        stroke.projected.copy(axis);
      }
      changed();return;
    }
    const distance=Math.hypot(event.clientX-stroke.x,event.clientY-stroke.y);
    const spacing=Math.max(2,Number($('radius').value)*.17);
    if(distance<spacing)return;
    const steps=Math.min(topologyBrush(stroke.tool)?3:12,Math.floor(distance/spacing));
    for(let i=1;i<=steps;i++){
      setRay(T.MathUtils.lerp(stroke.x,event.clientX,i/steps),T.MathUtils.lerp(stroke.y,event.clientY,i/steps));
      const found=hit();
      if(found)stamp(found,event,.75);
    }
    stroke.x=event.clientX;stroke.y=event.clientY;
  });
  listen(canvas,'lostpointercapture',event=>{
    if(poseDrag?.id===event.pointerId){poseDrag=null;controls.enabled=true;}
    if(pivotDrag?.id===event.pointerId){
      pivotDrag=null;controls.enabled=true;updateMode();
    }
    if(stroke?.id!==event.pointerId)return;
    const {tool,center,radius,mirror}=stroke;
    if(tool==='grab'||tool==='hook'){
      tip.fromBufferAttribute(buffer(),stroke.anchor);
      if(tip.distanceToSquared(center)>1e-6&&addDetail(tip,radius,mirror,2))edit();
    }
    stroke=null;controls.enabled=true;
    setRay(event.clientX,event.clientY);cursor(hit());
  });
  listen(canvas,'pointerleave',()=>{cursor(null);});
  function close(){
    if(!canLeave())return;
    void audition?.close();
    events.abort();observer.disconnect();cancelAnimationFrame(raf);controls.dispose();rig?.dispose();
    ghostRig?.dispose();ghostMaterial.dispose();
    const resources=new Set();
    scene.traverse(node=>{if(node.geometry)resources.add(node.geometry);if(node.material)resources.add(node.material);});
    resources.add(activeMaterial);resources.add(jointMaterial);
    for(const resource of resources)resource.dispose();
    delete document.body.dataset.workspace;delete document.body.dataset.sculptPanel;
    if(wasFullscreen)document.body.classList.add('preview-fullscreen');
    title.textContent=previousTitle;footer.textContent=previousFooter;
    toolbar.remove();rail.remove();inspector.remove();views.remove();timePanel.remove();
    // OrbitControls disposal clears the shared canvas's touch-action style.
    canvas.style.touchAction='none';onClose();
  }
  listen(window,'beforeunload',event=>{if(dirty)event.preventDefault();});
  listen(window,'keydown',event=>{
    const editing=event.target.closest?.('input,select,textarea');
    if(editing||stroke||pivotDrag||poseDrag)return;
    const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
    if(modifier&&key==='s'){event.preventDefault();$('save').click();return;}
    if(modifier&&(key==='z'||key==='y')){
      event.preventDefault();$(event.shiftKey||key==='y'?'redo':'undo').click();return;
    }
    if(modifier||!mesh.visible)return;
    const tool=brushes.find(([,shortcut])=>shortcut.toLowerCase()===key);
    if(tool){event.preventDefault();selectBrush(tool[0]);}
  });
  function render(now){
    raf=0;
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
    if(canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
    if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}
    controls.update();
    if(rig){
      if(started!==null){
        const frames=previewFrames(),duration=clipDuration(frames),elapsed=(now-started)/1000;
        const loop=clipIndex()!==3;
        playTime=loop?elapsed%duration:Math.min(elapsed,duration);
        const sampled=sampleSculptClip(frames,playTime,false);
        if(sampled)applySculptPose(rig,sampled);
        updatePlayhead();
        if(!loop&&elapsed>=duration)seek(duration);
      }
      const times=keyTimes(clip()),previous=times.findLastIndex(at=>at<playTime-.001);
      if(!timePanel.hidden&&$('ghost').checked&&started===null&&previous>=0){
        if(!ghostRig){
          ghostRig=sculptRig({...data,...snapshot(),textures:undefined});
          ghostRig.mesh.material=ghostMaterial;ghostRig.mesh.renderOrder=2;scene.add(ghostRig.mesh);
        }
        ghostRig.mesh.visible=true;
        applySculptPose(ghostRig,clip()[previous].pose);
      }else if(ghostRig)ghostRig.mesh.visible=false;
      rig.mesh.scale.setScalar(now<previewScareUntil?1.085:1);
      rig.mesh.updateMatrixWorld(true);
      const lines=[];
      for(const [i,[,parent]] of sculptRigJoints(data).entries()){
        const point=dots[i].position;
        if(pivotDrag)point.fromArray(data.pivots[i]);
        else rig.bones[i].getWorldPosition(point);
        dots[i].material=i===joint()?activeMaterial:jointMaterial;
        if(parent>=0)lines.push(...dots[parent].position,...point);
      }
      const prior=guideLine.geometry.getAttribute('position');
      if(prior?.array.length===lines.length){prior.array.set(lines);prior.needsUpdate=true;}
      else guideLine.geometry.setAttribute('position',new T.Float32BufferAttribute(lines,3));
      guideLine.frustumCulled=false;
    }
    if(fill.intensity)camera.getWorldDirection(fill.position).multiplyScalar(-4);
    renderer.render(scene,camera);
    if(started!==null)requestRender();
  }
  const preset=params.get('preset');
  const opening=preset?sculptPreset(preset):models.find(model=>model.id===requested)??models.at(-1);
  load(opening?.sculpt.base??'sphere',opening);
  if(params.get('mode')==='motion'){$('mode').value='motion';updateMode();}
  requestRender();
  return {requestRender,close};
}
