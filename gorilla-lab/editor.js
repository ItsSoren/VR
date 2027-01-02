import {signalCourse,plainBlock,normalizeStage} from './stage.js';
import {createWorldEditor} from './editor-world.js';
import {createDecorGeneratorEditor} from './editor-generators.js';
import {createGhostPreview,toggleGhostTargets} from './ghost-preview.js';
import {connectSectionView} from './section-view.js';
import {normalizeWater,makeWaterMesh,waterVolume,waterAt,waterSurfaceHeight,createWaterVision} from './water.js';
import {createWaterReflection} from './water-reflection.js';
import {ores,terrainDigSettings} from './mining.js';
import {createExcavation,normalizeExcavation} from './excavation.js';
import {traceWall} from './wall-trace.js';
import {createWaterEditor} from './water-editor.js';
import {applySurfaceMaterial,createSurfaceMaterialEditor} from './surface-materials.js';
import {poolRoom} from './pool-room.js';
import {miningCourse} from './mining-course.js';
import {createValidationCourse} from './validation-course.js';
import {createLunarCourse} from './lunar-course.js';
import {surfaceNormalImage,normalMapFromSource} from './surface-normal-map.js';
import {openNormalMapStudio,maxNormalStrength} from './normal-map-studio.js';
import {createMapTextureCache} from './map-textures.js';
import {blackwaterLab} from './blackwater-lab.js';
import {createScreenBloom} from './hdr-bloom.js';
import {defaultHorrorEnvironment,environmentPreset,environmentPresets,maxSkyFileBytes,normalizeEnvironment} from './map-environment.js';
import {readLocalMap,writeLocalMap} from './map-storage.js';
import * as T from 'three';
import {createMapLights,mapLampMaterial} from './map-lights.js';
import {buildArena} from './arena.js';
import {addLabFixtures} from './fixtures.js';
import {createArenaObjectSpecs,forEachStartupObject} from './arena-objects.js';
import {labMirror,labProbe} from './lab-layout.js';
import {defaultMirrorPiece,shouldKeepArenaAsset} from './arena-map-pieces.js';
import {tiledBox,transformUVs,applyWorldUVs,decorPrimitiveGeometry,rampGeometry,archGeometry,stairsGeometry,vaultGeometry} from './texture-geometry.js';
import {readModelPack,modelStorageKey,normalizeModelPack,createModelUnitGeometry,createModelMaterial,modelCollisionZones,modelCollisionGeometry,modelStaticCollisionGeometries,disposeModelMaterial,modelPhysics,modelDimensions,modelBounds} from './model-pack.js';
import {createBuiltinModelTemplates,spawnAssetIds} from './model-assets.js';
import {normalizeTerrain,normalizeTerrainRule,maxTerrainRules,maxTerrainDensity,maxTerrainPropSize,maxTerrainRuleColors,maxTerrainSizeVariation,terrainQuarterYaw,terrainSeam,stitchTerrain,resizeTerrain,sculptTerrain,terrainHeight,terrainGeometry,updateTerrainGeometry,applyTerrainProjection,terrainVegetation,updateVegetationVisibility,disposeVegetation,isGrassLikeRule,getTerrainCellLevel,isTerrainSubHole,isTerrainTriHole,terrainCellFlipped} from './terrain-edit.js';
import {terrainToFreeMesh,freeMeshToTerrain,cleanFreeMesh,isotropicRemeshFreeMesh,freeMeshGeometry,applyFreeMeshTriplanar,sculptFreeMesh,FREE_MESH_LIMITS} from './free-mesh.js';
import {voxelRemeshFreeMesh} from './voxel-remesh.js';
import {openTextureStudio} from './texture-studio.js';
import {mostlyInRectangle} from './marquee-selection.js';
import {createTrafficEditor} from './editor-traffic.js';
import {createEntityEditor,entityEditKey} from './editor-entities.js';
import {createPortalEditor,drawPortalLinks} from './editor-portals.js';
import {createTransitField} from './transit-field.js';
import {normalizeSculpt} from './sculpt-format.js';
import {entityExercise} from './entity-format.js';
import {createAudioEditor} from './editor-audio.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import {resizedCenter,scaleHandleSigns} from './editor-scale.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  EDITOR_SHELL_CLASSES,
  mountTransformRailGroup,
  syncTransformToolButtons,
  createViewSettingsPopover,
  createFileMenu,
  syncSuiteSwitcher,
  installStudioColorPicker,
} from './editor-shell.js';
const studioColorPicker = installStudioColorPicker();
import {
  parseMap, arenaMap, exampleMap, makePiece, mapMaterials, materialColors, surfacePresets,
  maxPieces, maxMapBytes, maxWorldReach, maxWorldHeight, maxObjectSize, maxTerrainSize, snapPlacement, downloadMap, storageKey, normalizeSkyZone,
} from './map-format.js';
import {optimizeMap,browserCompressImage} from './map-optimizer.js';

const $ = id => document.getElementById(id);
const fields = ['name', 'x', 'y', 'z', 'w', 'h', 'd', 'pitch', 'yaw', 'roll', 'material', 'color', 'grip', 'gravity', 'bounce', 'solid'];
const excavationFields=['cellSize','radius','hardness','openingWidth','openingHeight','entryDepth'];
const terrainDigFields={hardness:'digHardness',radius:'digRadius',depth:'digDepth'};
const canExcavate=piece=>Boolean(piece&&!piece.water&&!piece.model&&!piece.terrain&&!piece.lamp&&!piece.flight&&
  (!piece.primitive||piece.primitive==='box'));
const uvFields=['uvScale','uvRotation','uvOffsetX','uvOffsetY'];
const toolButtons = [...document.querySelectorAll('.tool')];
const exercise=new URLSearchParams(location.search).get('exercise');
const entityDemo=exercise==='entites';
let draftKey=exercise==='signal'?'gorilla-lab-signal-draft':exercise==='lunar'?'gorilla-lab-lunar-draft':exercise==='validation'?'gorilla-lab-validation-r93-draft':exercise==='mining'?'gorilla-lab-mining-draft':exercise==='poolroom'?'gorilla-lab-poolroom-draft':exercise==='blackwater'?'gorilla-lab-blackwater-draft':entityDemo?'gorilla-lab-entity-exercise-draft':'gorilla-lab-editor-draft';
const modelPack = readModelPack(localStorage);
const builtinModelLibrary=createBuiltinModelTemplates();
const modelLibrary=[...new Map([...builtinModelLibrary,...modelPack.models.filter(model=>model.kind!=='avatar')].map(model=>[model.id,model])).values()].filter(model=>model.parts.length);
function refreshModelSelectors(preferredModel){
  const selected=preferredModel??$('model-library').value;
  $('model-library').replaceChildren(
    new Option('Sélectionner un modèle…', ''),
    ...modelLibrary.map(model=>new Option(model.name+(model.kind==='structure'?' · Décor':' · Objet'),model.id))
  );
  if(modelLibrary.some(model=>model.id===selected))$('model-library').value=selected;
  else if(modelLibrary.length===1)$('model-library').value=modelLibrary[0].id;
  $('place-model').disabled=!modelLibrary.length;

}
const editorParams=new URLSearchParams(location.search);
const requestedModel=editorParams.get('model');
const requestedEntity=editorParams.get('entity');
const modelEditKey='gorilla-lab-edit-map-model';
refreshModelSelectors(requestedModel);
function selectedModel() { return modelLibrary.find(model => model.id === $('model-library').value); }
function modelPiece(model=selectedModel()) {
  if (!model) return null;
  const size = modelDimensions(model);
  return makePiece({
    name:model.name.slice(0,36),model:structuredClone(model),x:0,y:Math.max(.15,size.y/2),z:0,
    w:T.MathUtils.clamp(size.x,.2,64),h:T.MathUtils.clamp(size.y,.12,36),d:T.MathUtils.clamp(size.z,.2,64),
    ...modelPhysics(model),color:'#ffffff',solid:model.properties.collidable!==false
  });
}
$('model-library').addEventListener('change',()=>{
  if(tool==='model')showGhost(null);
  updateToolHelp();
});
const shapes = {
  block: makePiece({w:1,h:1,d:1}),
  ramp: makePiece({ name: 'Rampe', w: 3, h: 1.15, d: 4, primitive:'ramp', material: 5 }),
  water:makePiece({name:'Volume d’eau',w:9,h:2,d:12,solid:false,water:normalizeWater({})}),
  terrain: makePiece({name:'Terrain',w:18,h:.12,d:18,y:0,material:3,terrain:normalizeTerrain({amplitude:.7,grassDensity:1.7})}),
  wall: makePiece({ name: 'Mur', w: .45, h: 2.5, d: 3.5, material: 2 }),
};
const toolHelp = {
  move: 'Clique sur une pièce ou sur l’anneau du départ pour faire ta sélection. Glisse une pièce pour la déplacer au sol.',
  translate: 'Sélectionne une pièce ou le départ et tire une flèche pour le déplacer sur un axe. La grille fixe le pas.',
  rotate: 'Sélectionne une pièce puis tire un anneau coloré pour la tourner par crans de 5°.',
  scale: 'Tire une poignée pour agrandir depuis une face. Maintiens Ctrl pendant le geste pour redimensionner symétriquement autour du centre.',
  view: 'Glisse dans la vue 3D pour tourner. Utilise la molette ou pince à deux doigts pour zoomer.',
  block: 'Clique dans la vue 3D ou sur le plan pour poser un bloc. Échap revient à la sélection.',
  ramp: 'Clique dans la vue 3D ou sur le plan pour poser une rampe. Échap revient à la sélection.',
  wall: 'Clique sur le plan ou dans la vue 3D pour tracer les angles du mur. Entrée pour créer le tracé, Échap pour annuler.',
  terrain:'Clique pour poser un terrain. Sélectionne-le pour régler le bruit ou la végétation.',
  sculpt:'Clique ou glisse sur un terrain. Le pinceau est réglable dans Relief et végétation.',
  preset:'Choisis une forme rapide et clique où la placer. Tu peux ensuite la modifier ou la remplacer par un modèle.',
  spawn: 'Clique sur une surface solide pour placer le départ.',
  model: 'Choisis un modèle dans la bibliothèque, puis clique dans la vue 3D ou sur le plan pour le poser.',
};
const spawnSelection=-2;
let map, selected = -1, tool = 'move', gesture = null, ghost = null, audioEditor, trafficEditor, entityEditor, generatorEditor, portalEditor, gizmoReady = false;
let pieceMeshStats=[],sceneMeshStats=null;
const editorEvents=[];
function editorTrace(event,details={},level='info'){
  const entry={time:new Date().toISOString(),event,tool,selected,...details};
  editorEvents.push(entry);
  if(editorEvents.length>100)editorEvents.shift();
  console[level]('[Gorilla Lab éditeur] '+event,entry);
}
window.gorillaEditorDiagnostics=()=>{
  const piece=current(),render=renderer.info.render;
  return {version:__LAB_RELEASE__,map:{name:map.name,pieces:map.pieces.length},tool,selected,
    piece:piece?{name:piece.name,terrain:Boolean(piece.terrain),yaw:piece.yaw,w:piece.w,h:piece.h,d:piece.d}:null,
    rules:piece?.terrain?.rules.map(({kind,density,fit,colors,collidable})=>({kind,density,fit,teintes:colors.length,collidable})),
    viewport:[screen.width,screen.height],render:{...render},events:[...editorEvents]};
};
window.addEventListener('error',event=>{
  if(event.message)editorTrace('erreur JavaScript',{message:event.message,stack:event.error?.stack},'error');
});
window.addEventListener('unhandledrejection',event=>editorTrace('promesse rejetée',
  {message:String(event.reason),stack:event.reason?.stack},'error'));
const undoStack = [];
const redoStack = [];
function syncHistoryButtons() {
  if ($('undo')) $('undo').disabled = undoStack.length === 0;
  if ($('redo')) $('redo').disabled = redoStack.length === 0;
}
const screen = $('preview'), plan = $('plan'), context = plan.getContext('2d');
function presetPiece(){
  const presets={
    slab:['Dalle',3,.12,3],column:['Colonne',.6,3,.6],beam:['Poutre',4,.4,.45],
    platform:['Plateforme',7,.4,5],fence:['Barrière',4,1.3,.18],
    stair:['Marche',1.7,.25,.8],tiny:['Petit décor',.35,.35,.35],
    sphere:['Sphère',1,1,1],cylinder:['Cylindre',1,2,1],cone:['Cône',1.6,2,1.6],
    torus:['Anneau',2,.65,2],capsule:['Capsule',1,2,1],arch:['Arche',4,4.5,.9],stairs:['Escalier',3,2.2,4.5],vault:['Voûte',6,3,9],
    shaft:['Puits creux',4,8,4],pit:['Boyau organique',10,24,10],tunnel:['Tunnel creux',4,3.5,8]
  };
  const [name,w,h,d]=presets[$('shape-preset').value]??presets.slab;
  return makePiece({name,w,h,d,y:h/2,primitive:['sphere','cylinder','cone','torus','capsule','arch','stairs','vault','shaft','pit','tunnel'].includes($('shape-preset').value)?$('shape-preset').value:'box'});
}
const editorViews=$('editor-views');
function applyLayout(){
  editorViews.dataset.layout=$('layout-mode').value;
  document.documentElement.style.setProperty('--view-fraction',$('view-split').value+'%');
  $('view-divider').setAttribute('aria-valuenow',$('view-split').value);
  document.documentElement.style.setProperty('--side-width',$('sidebar-width').value+'px');
  requestAnimationFrame(()=>{resizeRenderer();resizePlan();});
}
for(const id of ['layout-mode','view-split','sidebar-width'])$(id).addEventListener('input',applyLayout);
const suiteHeader=$('suite-header');
if(suiteHeader){
  syncSuiteSwitcher(suiteHeader,'cards',location.search);
  const fileAnchor=$('suite-file-anchor');
  const importLabel=$('import-map')?.closest('label');
  if(fileAnchor){
    const fileMenu=createFileMenu({
      id:'map-file-menu',
      label:'Fichier ▾',
      items:[
        {type:'heading',label:'Carte'},
        {label:'Enregistrer (Ctrl+S)',onClick:()=>saveMapNow({showNotice:true})},
        {label:'Optimiser la map',onClick:()=>optimizeActiveMap()},
        {element:$('blank-map')},
        {type:'separator'},
        {type:'heading',label:'Exemples'},
        {element:$('new-example')},
        {element:$('signal-template')},
        {type:'separator'},
        {type:'heading',label:'Échange'},
        {element:importLabel,closeOnClick:false},
        {element:$('export-map')},
        {type:'separator'},
        {element:$('back-to-game')},
      ],
    });
    fileAnchor.append(fileMenu.element);
    $('import-map')?.addEventListener('change',()=>fileMenu.close());
  }
}
$('open-projects')?.addEventListener('click',()=>{
  worldEditor.open();
});
$('open-model-editor')?.addEventListener('click',event=>{
  if(suiteHeader)syncSuiteSwitcher(suiteHeader,'cards',location.search);
});
$('sidebar-toggle').onclick=()=>{document.body.classList.toggle('inspector-hidden');applyLayout();};
const divider=$('view-divider');
const setSplit=value=>{$('view-split').value=value;applyLayout();};
function dragSplit(event){
  const {left,width}=editorViews.getBoundingClientRect();
  if(width)setSplit(Math.round((event.clientX-left)/width*100));
}
divider.onpointerdown=event=>{
  if(event.button!==0)return;
  divider.setPointerCapture(event.pointerId);dragSplit(event);
};
divider.onpointermove=event=>{if(divider.hasPointerCapture(event.pointerId))dragSplit(event);};
divider.onkeydown=event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  setSplit(event.key==='Home'?25:event.key==='End'?80:+$('view-split').value+(event.key==='ArrowLeft'?-2:2));
};
const workspaceFullscreen=$('workspace-fullscreen');
workspaceFullscreen.onclick=async()=>{
  try{
    if(document.fullscreenElement===document.documentElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{notice('Plein écran indisponible dans ce navigateur.');}
};
document.addEventListener('fullscreenchange',()=>{
  const active=document.fullscreenElement===document.documentElement;
  workspaceFullscreen.setAttribute('aria-pressed',String(active));
  workspaceFullscreen.textContent=active?'Quitter le plein écran':'Plein écran';
  requestAnimationFrame(()=>{resizeRenderer();resizePlan();});
});
$('focus-3d').onclick=()=>{$('layout-mode').value='only-3d';applyLayout();};
$('focus-plan').onclick=()=>{$('layout-mode').value='only-plan';applyLayout();};

// A single viewport-first workspace, inspired by desktop 3D editors.
// All existing editor controls are reparented (never duplicated), keeping their
// original IDs, keyboard shortcuts, and event listeners.
function buildWorkspaceShell(){
  const main=document.querySelector('main'),aside=main.querySelector('aside.panel');
  aside.id='scene-sidebar';
  const make=(tag,className,text)=>{
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  };
  const rail=make('nav','tool-rail '+EDITOR_SHELL_CLASSES.rail);
  rail.id='tool-rail';
  rail.setAttribute('aria-label','Outils de l’atelier');
  main.prepend(rail);
  aside.classList.add(EDITOR_SHELL_CLASSES.sidebar);
  const transformIds=new Set(['move','translate','rotate','scale']);
  const transformBtns=toolButtons.filter(button=>transformIds.has(button.dataset.tool));
  mountTransformRailGroup(rail,transformBtns,{useMapId:true});
  const toolIcons={move:'⌖',translate:'✣',rotate:'↻',scale:'⤢',
    view:'◉',block:'▣',ramp:'◩',wall:'▥',terrain:'▦',
    sculpt:'〰',model:'⬡',preset:'⊞',spawn:'⊕'};
  const groups={view:'build',block:'build',terrain:'terrain',model:'library',spawn:'spawn'};
  let addedBuildDivider=false;
  for(const button of toolButtons){
    const type=button.dataset.tool;
    if(transformIds.has(type))continue;
    const name=button.textContent.trim().replace(/\s+[VG RSC1234]$/,'').trim();
    if(groups[type]&&!(groups[type]==='build'&&addedBuildDivider)){
      if(groups[type]==='build')addedBuildDivider=true;
      const divider=make('div','rail-divider '+EDITOR_SHELL_CLASSES.railDivider);
      divider.title={build:'Construction',terrain:'Terrain',library:'Bibliothèque',spawn:'Départ'}[groups[type]];
      rail.append(divider);
    }
    button.classList.add('rail-tool');
    button.title=name+' · '+(toolHelp[type]??'');
    button.setAttribute('aria-label',name);
    button.replaceChildren(make('span','rail-glyph',toolIcons[type]??'□'),
      make('span','rail-caption',name==='Redimensionner'?'Échelle':name==='Sélectionner'?'Sélect.':name==='Déplacer'?'Déplacer':name==='Atelier'?'Modèle':name));
    rail.append(button);
  }
  const insert=make('div','insert-palette');
  insert.id='insert-palette';
  insert.hidden=true;
  const paletteTitle=make('h2','','Ajouter un élément');
  insert.append(paletteTitle);
  const oldTools=document.querySelector('.command-bar .tools');
  const shapeLabel=$('shape-preset').closest('label');
  const modelSection=$('model-library').closest('.inspector-section');
  const modelLink=oldTools.querySelector('a[href*="model-editor"]');
  if(modelLink)modelLink.textContent='✎ Modifier dans l’atelier des modèles';
  insert.append(shapeLabel,modelSection);
  const modelAction=make('button','model-place-action','⬡ Placer ce modèle dans la scène');
  modelAction.id='model-place-action';
  modelAction.type='button';
  insert.append(modelAction);
  const deleteLibraryButton=make('button','delete-library-model','Supprimer de la bibliothèque');
  deleteLibraryButton.type='button';
  deleteLibraryButton.id='delete-library-model';
  deleteLibraryButton.title='Effacer cette création de la bibliothèque locale, sans retirer les exemplaires déjà posés sur la carte';
  insert.append(deleteLibraryButton);
  if(modelLink)insert.append(modelLink);
  const insertHint=make('p','palette-help','Choisis une forme, puis clique dans la scène.');
  insert.append(insertHint);
  const modelCount=make('p','model-count-hint','');
  insert.append(modelCount);
  main.append(insert);
  const toolRow=document.querySelector('.command-bar .command-row');
  oldTools.remove();
  const ribbonMenus=$('suite-ribbon-menus');
  const ribbonMeta=$('suite-ribbon-meta');
  const layout=$('layout-mode').closest('label');
  layout.classList.add('viewport-layout');
  const status=make('span','active-selection','Aucune sélection');
  status.id='active-selection';
  if(ribbonMeta)ribbonMeta.append(status);
  else layout.after(status);
  const settings=make('details','precision-menu');
  settings.id='precision-menu';
  settings.append(make('summary','','Accrochage ▾'));
  const inner=make('div','precision-options');
  const precisionIds=['snap','magnet','magnet-mode','magnet-distance','view-split'];
  for(const id of precisionIds){const input=$(id);if(input)inner.append(input.closest('label'));}
  settings.append(inner);
  if(ribbonMenus)ribbonMenus.append(settings);
  else toolRow.append(settings);
  if(ribbonMenus)toolRow.hidden=true;
  const placeRibbonPopover=details=>{
    if(!details.open)return;
    const panel=details.querySelector('.precision-options');
    const summary=details.querySelector('summary');
    if(!panel||!summary||!summary.getBoundingClientRect)return;
    const rect=summary.getBoundingClientRect();
    panel.style.top=Math.round(rect.bottom+5)+'px';
    panel.style.left=Math.round(Math.max(8,Math.min(rect.left,window.innerWidth-260)))+'px';
    panel.style.right='auto';
  };
  const showInsert=(mode)=>{
    if(mode==='close'){insert.hidden=true;return;}
    const showingModels=mode==='model';
    insert.hidden=false;
    insert.dataset.mode=mode;
    paletteTitle.textContent=showingModels?'Mes modèles / bibliothèque':'Ajouter une forme';
    modelSection.hidden=!showingModels;
    shapeLabel.hidden=showingModels;
    modelAction.hidden=!showingModels;
    deleteLibraryButton.hidden=!showingModels;
    if(modelLink)modelLink.hidden=!showingModels;
    insertHint.textContent=showingModels
      ?'Sélectionne un modèle, puis clique sur le terrain ou le plan pour le placer. Il sera intégré à la carte.'
      :'Choisis une forme puis clique dans la vue 3D ou sur le plan pour la poser.';
    modelCount.hidden=!showingModels;
    modelCount.textContent=showingModels
      ?modelLibrary.length+' modèle(s) enregistré(s) dans ce navigateur'
      :'';
    const name=selectedModel();
    modelAction.disabled=!name;
    modelAction.textContent=name?'⬡ Placer « '+name.name+' »':'Aucun modèle à placer';
    deleteLibraryButton.disabled=!name||!modelPack.models.some(entry=>entry.id===name.id);
    if(modelLink)modelLink.href='./model-editor.html'+(name?(name.assetId&&name.id==='custom-model-game-'+name.assetId?'?asset='+encodeURIComponent(name.assetId):'?model='+encodeURIComponent(name.id)):'');
    const target=showingModels?'model-library':'shape-preset';
    $(target).focus({preventScroll:true});
  };
  const createMenu=make('details','precision-menu');
  createMenu.id='create-menu';
  createMenu.append(make('summary','','Créer'));
  const createOptions=make('div','precision-options');
  for(const [label,mode] of [['Formes','preset'],['Bibliothèque','model'],['Sol','terrain'],['Eau','water']]){
    const button=make('button','',label);
    button.type='button';
    button.onclick=()=>{
      createMenu.open=false;
      setTool(mode);
      if(mode==='model'||mode==='preset')showInsert(mode);
      else{showInsert('close');window.setInspectorTab('surface');screen.focus({preventScroll:true});}
    };
    createOptions.append(button);
  }
  const sketchLink=make('a','','Esquisse · Atelier des modèles');
  sketchLink.href='./model-editor.html';
  sketchLink.onclick=()=>{
    const activeExercise=new URLSearchParams(location.search).get('exercise');
    if(activeExercise)sketchLink.href='./model-editor.html?exercise='+encodeURIComponent(activeExercise);
    createMenu.open=false;
  };
  const portalButton=make('button','','Portail intra-map');
  portalButton.id='create-portal';portalButton.type='button';
  portalButton.onclick=()=>{
    createMenu.open=false;
    showInsert('close');
    portalEditor?.createPortalAtCamera();
  };
  const generatorButton=make('button','','Générateurs');
  generatorButton.type='button';
  generatorButton.onclick=()=>{
    createMenu.open=false;
    showInsert('close');
    generatorEditor.open();
  };
  const projectButton=make('button','','Projet et liaisons');
  projectButton.id='open-world';projectButton.type='button';
  projectButton.onclick=()=>{createMenu.open=false;showInsert('close');worldEditor.open();};
  createOptions.append(portalButton,generatorButton,projectButton,sketchLink);
  createMenu.append(createOptions);
  settings.before(createMenu);
  for(const details of [createMenu,settings]){
    details.addEventListener('toggle',()=>{
      if(details.open){
        for(const other of [createMenu,settings])if(other!==details)other.open=false;
        placeRibbonPopover(details);
      }
    });
  }
  window.addEventListener('pointerdown',event=>{
    for(const details of [createMenu,settings]){
      if(details.open&&!details.contains(event.target))details.open=false;
    }
  });
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape'){createMenu.open=false;settings.open=false;}
  });
  window.addEventListener('resize',()=>{
    if(createMenu.open)placeRibbonPopover(createMenu);
    if(settings.open)placeRibbonPopover(settings);
  });
  modelAction.onclick=()=>{
    if(!selectedModel())return;
    setTool('model');
    showInsert('close');
    screen.focus({preventScroll:true});
    notice('Clique dans la scène pour placer « '+selectedModel().name+' ».');
  };
  deleteLibraryButton.onclick=()=>{
    const model=selectedModel();
    if(!model||!modelPack.models.some(entry=>entry.id===model.id))return;
    if(!confirm('Supprimer définitivement « '+model.name+' » de la bibliothèque de ce navigateur ?\\n\\nLes exemplaires déjà placés dans cette carte resteront en place.'))return;
    try{
      const updated=normalizeModelPack({
        ...modelPack,models:modelPack.models.filter(entry=>entry.id!==model.id),
        avatarId:modelPack.avatarId===model.id?null:modelPack.avatarId
      });
      localStorage.setItem(modelStorageKey,JSON.stringify(updated));
      Object.assign(modelPack,updated);
      const index=modelLibrary.findIndex(entry=>entry.id===model.id);
      if(index>=0)modelLibrary.splice(index,1);
      refreshModelSelectors();
      if(tool==='model'&&!modelLibrary.length)setTool('move');
      showGhost(null);
      updateToolHelp();
      showInsert('model');
      notice('« '+model.name+' » supprimé de la bibliothèque. Les exemplaires de la carte sont conservés.');
    }catch(error){
      notice('Suppression impossible : '+(error.message||'stockage local indisponible'));
    }
  };
  $('model-library').addEventListener('change',()=>{
    if(insert.dataset.mode==='model'&&!insert.hidden)showInsert('model');
  });
  for(const type of ['model','preset']){
    const btn=toolButtons.find(node=>node.dataset.tool===type);
    btn?.addEventListener('click',()=>showInsert(type));
  }
  window.addEventListener('pointerdown',event=>{
    if(!insert.hidden&&!insert.contains(event.target)&&!event.target.closest('.rail-tool'))showInsert('close');
  });
  window.addEventListener('keydown',event=>{if(event.key==='Escape')showInsert('close');});

  // Scene hierarchy above the contextual inspector: the viewport never scrolls.
  const outline=make('section','outliner '+EDITOR_SHELL_CLASSES.outliner);
  outline.id='scene-outline';
  const outlineHead=make('header','side-section-head');
  outlineHead.append(make('strong','','Hiérarchie de la scène'));
  outlineHead.append(make('span','outline-meta','Objets'));
  outline.append(outlineHead);
  const pieceSection=aside.querySelector('#pieces').closest('.inspector-section');
  pieceSection.id='outline-content';
  outline.append(pieceSection);
  const detailsPane=make('section','property-pane '+EDITOR_SHELL_CLASSES.inspector);
  const quickBar=make('div','quick-create-bar');
  quickBar.setAttribute('aria-label','Création rapide');
  for(const [label,title,onClick] of [
    ['+ Modéliser','Ouvrir Atelier modèles (Foundry)',()=>document.querySelector('a[href*="model-editor"]')?.click()],
    ['+ Texture','Ouvrir les textures / peindre une texture',()=>{if(map?.pieces?.[selected])window.setInspectorTab('textures');else setTool('box');}],
    ['+ Son','Enregistrer, éditer et compresser un son',()=>{window.setInspectorTab('audio');audioEditor?.openStudio?.();}],
    ['▶ Jouer','Tester la map en jeu',()=>$('test-map')?.click()],
  ]){
    const btn=make('button','quick-create-btn',label);
    btn.type='button';btn.title=title;
    btn.addEventListener('click',onClick);
    quickBar.append(btn);
  }
  const tabs=make('nav','inspector-tabs');
  tabs.setAttribute('aria-label','Propriétés');
  const categories=[
    ['Objet',[['object','Géométrie'],['surface','Sol / Eau'],['props','Végétation']]],
    ['Aspect',[['material','Matériaux'],['textures','Textures'],['uv','UV / Relief']]],
    ['Physique',[['collision','Collisions'],['behavior','Physique']]],
    ['Scène',[['scene','Carte'],['lights','Lumières'],['audio','Audio'],['entities','Entités'],['traffic','Circulation']]],
    ['Sortie',[['publish','Jouer / Exporter']]],
  ];
  for(const [name,specs] of categories){
    const row=make('div','inspector-category');
    row.append(make('span','inspector-category-name',name));
    for(const [key,label] of specs){
      const button=make('button','inspector-tab',label);
      button.type='button';
      button.dataset.tab=key;
      button.setAttribute('aria-pressed',String(key==='object'));
      row.append(button);
    }
    tabs.append(row);
  }
  const content=make('div','property-content');
  content.id='property-content';
  const objectSection=$('piece-inspector').closest('.inspector-section');
  objectSection.id='object-section';
  const surfaceControls=objectSection.querySelector('#surface').closest('details');
  surfaceControls.id='surface-controls';
  const surfaceFields=surfaceControls.querySelector('.fields');
  const textureOptions=make('section');textureOptions.id='texture-options';
  const textureGrid=make('div','fields');
  textureOptions.append(make('h3','','Textures et création'),textureGrid);
  const surfaceRelief=$('surface-relief');
  surfaceRelief.open=true;
  for(const node of [
    $('texture-file').closest('label'),
    $('texture-clear'),
    $('texture-paint'),
    $('normal-auto-generate').closest('label'),
    surfaceRelief,
  ])textureGrid.append(node);
  const uvOptions=make('section');uvOptions.id='uv-options';
  const uvGrid=make('div','fields');
  uvOptions.append(make('h3','','Projection et répétition UV'),uvGrid);
  for(const node of [
    $('terrain-texture-density-fields'),
    $('texture-scale-label'),
    $('p-uvRotation').closest('label'),
    $('p-uvOffsetX').closest('label'),
    $('p-uvOffsetY').closest('label'),
    $('p-worldUv').closest('label'),
    $('uv-reset'),
  ])uvGrid.append(node);
  for(const heading of [...surfaceFields.querySelectorAll(':scope > h3')]){
    if(/Textures et création|Projection et répétition/i.test(heading.textContent))heading.remove();
  }
  const collision=make('section');collision.id='collision-options';
  collision.append(make('h3','','Collisions de la pièce'));
  collision.append(objectSection.querySelector('#p-solid').closest('label'),$('excavation-controls'),$('transit-effect-control'),$('debug-controls'));
  const behavior=make('section');behavior.id='behavior-options';
  const fieldset=make('div','fields');
  for(const id of ['surface','p-grip','p-gravity','p-bounce']){
    fieldset.append(surfaceControls.querySelector('#'+id).closest('label'));
  }
  behavior.append(make('h3','','Propriétés physiques'));
  const stage=make('section');stage.id='stage';behavior.append(stage);
  behavior.append(fieldset,objectSection.querySelector('#model-object-controls'));
  const publish=make('section');publish.id='publish-options';
  for(const [id,label,title] of [
    ['test-map','Jouer cette map','Tester la carte'],['export-map','Exporter JSON','Exporter la carte'],
  ]){
    const actions=make('div','piece-actions');
    const button=make('button','',label);
    button.type='button';
    button.addEventListener('click',()=>$(id).click());
    actions.append(button);
    publish.append(make('h3','',title),actions);
  }
  const audio=make('section');audio.id='audio-options';
  const water=make('section');water.id='water-options';
  const traffic=make('section');traffic.id='traffic-options';
  const entities=make('section');entities.id='entity-options';
  const lighting=make('section');lighting.id='light-options';
  lighting.innerHTML=`<h3>Lumi&egrave;res</h3>
    <div class="piece-actions"><button id="light-add">Ajouter une lumi&egrave;re</button></div>
    <label class="compact"><input type="checkbox" id="work-light" checked> &Eacute;clairage de travail</label>
    <label>Puissance de travail <input id="work-light-power" type="range" min="0" max="2.5" step=".05" value="1"></label>
    <label>Luminaire<select id="light-list"></select></label>
    <div class="piece-actions">
      <button id="light-convert">Faire &eacute;mettre la pi&egrave;ce</button>
      <button id="light-remove">Supprimer le luminaire</button>
    </div>
    <label class="compact"><input type="checkbox" id="light-hitboxes"> Afficher les volumes de collision</label>
    <div class="fields" id="light-fields" hidden>
      <label class="compact"><input type="checkbox" data-lamp="enabled"> &Eacute;mission active</label>
      <label>Type<select data-lamp="kind"><option value="">Omnidirectionnelle</option><option value="spot">Projecteur</option></select></label>
      <label>Couleur<input type="color" data-lamp="color"></label>
      <label>Puissance<input type="number" min="0" step="any" data-lamp="power"></label>
      <label>Port&eacute;e (m)<input type="number" min="0" step="any" data-lamp="range"></label>
      <label class="wide">Att&eacute;nuation (chute avec la distance)<select data-lamp="decay"><option value="2">Physique (2 · halo serr&eacute;)</option><option value="1">Douce (1 · &eacute;claire loin)</option><option value="0.5">Tr&egrave;s douce (0.5)</option><option value="0">Uniforme (0 · toute la port&eacute;e)</option></select></label>
      <label data-spot-only>Dispersion du bord (%)<input type="number" min="0" max="100" data-lamp="dispersion"></label>
      <label data-spot-only>Ouverture (&deg;)<input type="number" min="0" step="any" data-lamp="angle"></label>
      <label data-spot-only>Inclinaison (&deg;)<input type="number" min="-180" max="180" data-lamp-transform="pitch"></label>
      <label data-spot-only>Orientation (&deg;)<input type="number" min="-360" max="360" data-lamp-transform="yaw"></label>
      <p id="light-omni-note" class="wide mesh-stats" hidden>Omnidirectionnelle : &eacute;claire &agrave; 360&deg;. Passe en &laquo; Projecteur &raquo; pour r&eacute;gler l&rsquo;ouverture, la dispersion et l&rsquo;orientation.</p>
      <label class="compact wide"><input type="checkbox" data-lamp="permanent"> Allum&eacute;e en permanence</label>
      <label class="compact wide"><input type="checkbox" data-lamp="hidden"> Masquer en jeu (source invisible)</label>
    </div>`;
  content.append(objectSection,textureOptions,uvOptions,collision,behavior,audio,water,traffic,entities,lighting,publish);
  const sceneOptions=make('section','scene-options');
  sceneOptions.id='scene-options';
  sceneOptions.append(make('h2','','Paramètres de carte'));
  const mapName=$('map-name').closest('label');
  const mapDims=$('map-world-size').closest('.fields');
  const draft=$('draft-status');
  sceneOptions.append(mapName,mapDims,draft);
  const misc=[...aside.children].filter(node=>node.tagName==='DETAILS');
  for(const detail of misc)sceneOptions.append(detail);
  const surfaceCreation=make('div','piece-actions');
  surfaceCreation.id='surface-creation';
  for(const [key,label] of [['terrain','Placer un sol'],['water','Placer de l’eau']]){
    const button=make('button','',label);
    button.type='button';
    button.onclick=()=>setTool(key);
    surfaceCreation.append(button);
  }
  content.prepend(surfaceCreation);
  content.append(sceneOptions);
  detailsPane.append(quickBar,tabs,content);
  aside.replaceChildren(outline,detailsPane);
  const setTab=(tab)=>{
    const piece=map?.pieces?.[selected];
    if(tab==='surface'||tab==='terrain'||tab==='water')tab=(piece?.terrain||piece?.freeMesh)?'terrain':'water';
    if(tab==='props'&&!piece?.terrain)tab='object';
    if(['material','textures','uv','behavior'].includes(tab)&&!piece)tab='object';
    aside.dataset.tab=tab;
    for(const button of tabs.querySelectorAll('button')){
      const key=button.dataset.tab;
      button.setAttribute('aria-pressed',String(key===tab||key==='surface'&&['terrain','water'].includes(tab)));
      button.hidden=key==='props'&&!piece?.terrain;
    }
    if(tab==='terrain')$('terrain-controls').open=true;
    if(tab==='material')surfaceControls.open=true;
    audioEditor?.setVisible(tab==='audio');
    trafficEditor?.setVisible(tab==='traffic');
    entityEditor?.setVisible(tab==='entities');
    attachGizmo();
    content.scrollTop=0;
  };
  for(const button of tabs.querySelectorAll('button'))button.addEventListener('click',()=>setTab(button.dataset.tab));
  window.setInspectorTab=setTab;
  setTab('object');
}
buildWorkspaceShell();

let planRange = { scale: 10, cx: 0, cz: -6, width: 30, height: 40 };

const renderer = new T.WebGLRenderer({ canvas: screen, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
screen.addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  editorTrace('contexte WebGL perdu',{},'warn');
  notice('Contexte 3D perdu (surcharge GPU). Décoche « Triangles / fil de fer » ou recharge la page.');
});
screen.addEventListener('webglcontextrestored',()=>{
  editorTrace('contexte WebGL restauré',{});
  notice('Contexte 3D restauré.');
  queueRender();
});
const camera = new T.PerspectiveCamera(52, 1, .1, 640);
camera.position.set(16, 15, 19);
const controls = new OrbitControls(camera, screen);
controls.target.set(0, 0, -5);
controls.mouseButtons.LEFT = null;
controls.mouseButtons.RIGHT = T.MOUSE.ROTATE;
controls.mouseButtons.MIDDLE = T.MOUSE.PAN;
controls.maxDistance = 580;
controls.maxPolarAngle = Math.PI - .035;

// Mode Freecam : joueur volant fixe (ZQSD/WASD + Espace/Q, clic droit pour regarder, molette = vitesse)
let freecamActive = false, freecamFromViewTool = false, freecamYaw = 0, freecamPitch = 0, freecamSpeed = 12;
let freecamLookPointer = null, freecamLastX = 0, freecamLastY = 0;
const freecamKeys = new Set();
const freecamEuler = new T.Euler(0, 0, 0, 'YXZ');
const freecamForward = new T.Vector3(), freecamRight = new T.Vector3(), freecamMove = new T.Vector3();
const FREECAM_CODES = new Set(['KeyW','KeyS','KeyA','KeyD','KeyE','KeyQ','KeyC','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight']);
const defaultViewFooterHtml = document.querySelector('.view-footer span')?.innerHTML ?? '';
function syncFreecamTarget() {
  freecamForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  controls.target.copy(camera.position).addScaledVector(freecamForward, 5);
}
function applyFreecamRotation() {
  freecamEuler.set(freecamPitch, freecamYaw, 0, 'YXZ');
  camera.quaternion.setFromEuler(freecamEuler);
  syncFreecamTarget();
}
function setFreecam(active, announce = true, fromViewTool = false) {
  const next = Boolean(active);
  if (next === freecamActive) {
    if (next && fromViewTool) freecamFromViewTool = true;
    return;
  }
  freecamActive = next;
  freecamFromViewTool = next ? Boolean(fromViewTool) : false;
  freecamKeys.clear();
  freecamLookPointer = null;
  controls.enabled = !next;
  const btn = $('view-freecam');
  if (btn) {
    btn.setAttribute('aria-pressed', String(next));
    btn.classList.toggle('active', next);
  }
  const footer = document.querySelector('.view-footer span');
  if (footer) {
    footer.innerHTML = next
      ? 'Freecam · ZQSD/WASD/Flèches : voler · Espace/E : monter · A/Q/C : descendre · Maj : vite<br>Clic gauche ou droit + glisser : regarder · Molette : vitesse · Échap : orbite'
      : defaultViewFooterHtml;
  }
  if (next) {
    freecamEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    freecamYaw = freecamEuler.y;
    freecamPitch = T.MathUtils.clamp(freecamEuler.x, -Math.PI * 0.49, Math.PI * 0.49);
    applyFreecamRotation();
    screen.focus({ preventScroll: true });
    if (announce) notice('Freecam activée — glisse pour regarder, ZQSD / WASD / Flèches pour voler.');
  } else {
    syncFreecamTarget();
    controls.update();
    if (announce) notice('Freecam désactivée — retour vue orbite.');
  }
  queueRender();
}
function stepFreecam(dt) {
  if (!freecamActive) return false;
  const fwd = (freecamKeys.has('KeyW') || freecamKeys.has('ArrowUp') ? 1 : 0) - (freecamKeys.has('KeyS') || freecamKeys.has('ArrowDown') ? 1 : 0);
  const str = (freecamKeys.has('KeyD') || freecamKeys.has('ArrowRight') ? 1 : 0) - (freecamKeys.has('KeyA') || freecamKeys.has('ArrowLeft') ? 1 : 0);
  const up = (freecamKeys.has('Space') || freecamKeys.has('KeyE') ? 1 : 0) - (freecamKeys.has('KeyQ') || freecamKeys.has('KeyC') ? 1 : 0);
  if (!fwd && !str && !up) return false;
  freecamForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  freecamRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  freecamMove.set(0, 0, 0)
    .addScaledVector(freecamForward, fwd)
    .addScaledVector(freecamRight, str);
  freecamMove.y += up;
  if (freecamMove.lengthSq() > 0) {
    const boost = (freecamKeys.has('ShiftLeft') || freecamKeys.has('ShiftRight')) ? 3 : 1;
    freecamMove.normalize().multiplyScalar(freecamSpeed * boost * Math.min(0.05, Math.max(0.001, dt)));
    camera.position.add(freecamMove);
    syncFreecamTarget();
  }
  return true;
}
screen.addEventListener('pointerdown', e => {
  const canLook = freecamActive && (e.button === 2 || (tool === 'view' && e.button === 0));
  if (!canLook) return;
  freecamLookPointer = e.pointerId;
  freecamLastX = e.clientX;
  freecamLastY = e.clientY;
  screen.focus({ preventScroll: true });
  screen.setPointerCapture?.(e.pointerId);
  e.preventDefault();
});
screen.addEventListener('pointermove', e => {
  if (!freecamActive || freecamLookPointer !== e.pointerId) return;
  const dx = e.clientX - freecamLastX;
  const dy = e.clientY - freecamLastY;
  freecamLastX = e.clientX;
  freecamLastY = e.clientY;
  freecamYaw -= dx * 0.0042;
  freecamPitch = T.MathUtils.clamp(freecamPitch - dy * 0.0042, -Math.PI * 0.49, Math.PI * 0.49);
  applyFreecamRotation();
  queueRender();
});
const endFreecamLook = e => {
  if (freecamLookPointer !== null && (e.pointerId === undefined || e.pointerId === freecamLookPointer)) {
    freecamLookPointer = null;
  }
};
screen.addEventListener('pointerup', endFreecamLook);
screen.addEventListener('pointercancel', endFreecamLook);
screen.addEventListener('wheel', e => {
  if (!freecamActive) return;
  e.preventDefault();
  e.stopPropagation();
  const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
  freecamSpeed = Math.round(T.MathUtils.clamp(freecamSpeed * factor, 1, 80) * 10) / 10;
  notice(`Vitesse Freecam : ${freecamSpeed} m/s`);
}, { passive: false, capture: true });
window.addEventListener('blur', () => { freecamKeys.clear(); freecamLookPointer = null; });
window.addEventListener('keyup', e => {
  if (freecamKeys.delete(e.code) && freecamActive) queueRender();
});

const mapSection=connectSectionView({renderer,axis:$('map-section-axis'),level:$('map-section-level'),
  reverse:$('map-section-reverse'),redraw:queueRender});
const scene = new T.Scene(),mapLights=createMapLights(scene),editorLightGaze=new T.Vector3();
audioEditor=createAudioEditor({container:$('audio-options'),scene,getMap:()=>map,getPiece:current,
  getCenter:()=>controls.target.toArray(),remember,save:pendingSave,render:queueRender});
trafficEditor=createTrafficEditor({container:$('traffic-options'),scene,getMap:()=>map,getPiece:current,
  getCenter:()=>controls.target.toArray(),remember,save:pendingSave,render:queueRender});
entityEditor=createEntityEditor({container:$('entity-options'),scene,getMap:()=>map,getPoint:()=>{
  const selectedPiece=current(),point=controls.target;
  if(!selectedPiece)return {x:point.x,y:point.y,z:point.z};
  const {x,y,z,h,terrain}=selectedPiece;
  return {x,y:terrain?y:y+h*.5,z};
},getGroundY:(x,z)=>{
  const hit=spawnOnTop(x,z,0);
  return hit?hit.y-.08:null;
},remember,save:pendingSave,render:()=>{paintPlan();queueRender();},onSelectionChange:entity=>{
  if(entity&&$('scene-sidebar').dataset.tab==='entities')$('active-selection').textContent=entity.name;
  attachGizmo();queueRender();
},onNotice:text=>notice(text)});
const editorWaterVision=createWaterVision(),editorWaters=[],editorWaves=[],editorWaterSurfaces=[],editorTransitFields=[];
const surfaceMaterialEditor=createSurfaceMaterialEditor({
  container:$('surface-material-editor'),
  current:()=>current()?.surfaceMaterial,
  apply(config){
    const piece=current();
    if(!piece||piece.model||piece.water||piece.lamp)return;
    remember();
    if(config)piece.surfaceMaterial=config;
    else delete piece.surfaceMaterial;
    sync();
  }
});
let dryCamera=null;
const waterEditor=createWaterEditor({container:$('water-options'),current,
  preview(piece){
    if(dryCamera){
      camera.position.copy(dryCamera.position);controls.target.copy(dryCamera.target);dryCamera=null;
    }else{
      dryCamera={position:camera.position.clone(),target:controls.target.clone()};
      const angle=T.MathUtils.degToRad(piece.yaw),positionY=piece.y+piece.h*.5-Math.min(piece.h*.48,1.3);
      const x=piece.x-piece.water.bend*piece.w*.5,z=piece.z;
      camera.position.set(piece.x+(x-piece.x)*Math.cos(angle),positionY,z-(x-piece.x)*Math.sin(angle));
      controls.target.copy(camera.position).add(new T.Vector3(-Math.sin(angle),.035,-Math.cos(angle)));
    }
    controls.update();queueRender();return Boolean(dryCamera);
  },remember,sync,triangles:()=>Math.round((group.children[selected]?.geometry.index?.count??0)/3)});
const neutralBackground=new T.Color('#8fb6c6');
scene.background = neutralBackground;
const ambient=new T.HemisphereLight('#f0f5ff', '#8e775c', 2.6);
scene.add(ambient);
const sun = new T.DirectionalLight('#fff1d2', 1.8);
sun.position.set(-9, 18, 6);
scene.add(sun);
// Reuse the game arena. Dynamic props and fixtures are serialized as normal map pieces,
// so selection, transforms, undo and saves all use the same data path.
const referenceScene=new T.Scene();
referenceScene.fog=new T.Fog('#a6d4ea',55,135);
const previewArena=buildArena(referenceScene,renderer);
const previewBloom=createScreenBloom(renderer);
previewArena.probe.userData.editorAssetId='chrome-sphere';
const labFixtures=addLabFixtures(referenceScene,previewArena.boxes,{quality:()=> '7/10',resolution:()=> '7/10',textureSize:()=> '512 px'});
const builtinByAsset=new Map(createBuiltinModelTemplates().map(model=>[model.assetId,model]));
function assetPiece(assetId,position,sourceModel=null,name=null){
  const model=structuredClone(sourceModel??builtinByAsset.get(assetId));
  if(!model)throw new Error('Asset intégré introuvable : '+assetId);
  const bounds=modelBounds(model),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
  return makePiece({name:(name??model.name).slice(0,36),model,
    x:position.x+center.x,y:position.y+center.y,z:position.z+center.z,
    w:Math.max(.05,size.x),h:Math.max(.05,size.y),d:Math.max(.05,size.z),
    color:'#ffffff',solid:model.properties?.collidable!==false});
}
const defaultMap=()=>{
  const next=arenaMap(previewArena.boxes);
  const hillBox=previewArena.boxes.find(box=>box.heightfield);
  if(hillBox){
    const {xMin,xMax,zMin,zMax}=hillBox,detail=32,w=xMax-xMin,d=zMax-zMin;
    const heights=Array.from({length:(detail+1)**2},(_,index)=>{
      const x=xMin+(index%(detail+1))/detail*w;
      const z=zMin+Math.floor(index/(detail+1))/detail*d;
      return hillBox.height(x,z);
    });
    next.pieces.push(makePiece({name:'Relief principal',sceneryId:'lab-hill',
      x:(xMin+xMax)/2,y:0,z:(zMin+zMax)/2,w,h:2,d,material:3,grip:.81,solid:true,
      terrain:normalizeTerrain({detail,seed:1,amplitude:0,heights})}));
  }
  next.assetLayer=true;
  next.editableArena=true;
  next.pieces.push(defaultMirrorPiece());
  forEachStartupObject((type,position)=>{
    const assetId=spawnAssetIds[type];
    if(assetId)next.pieces.push(assetPiece(assetId,position));
  });
  next.pieces.push(assetPiece('chrome-sphere',new T.Vector3(labProbe.x,labProbe.y,labProbe.z)));
  return parseMap(next);
};
map=parseMap({format:'gorilla-lab-map',version:1,name:'Chargement…',worldSize:48,spawn:{x:0,y:.06,z:3},pieces:[]});
const mirror=new T.Mesh(new T.BoxGeometry(1.8,2.03,.10),new T.MeshStandardMaterial({color:'#8daebc',metalness:.9,roughness:.12}));
mirror.position.set(labMirror.x,labMirror.y,labMirror.z);
mirror.userData.editorAssetId='lab-mirror';
referenceScene.add(mirror);
const editableArenaBoxes=previewArena.boxes.filter(box=>box.half&&box.mesh?.isObject3D);
editableArenaBoxes.forEach(box=>box.mesh.removeFromParent());
const arenaBackdrop=new T.Group();
arenaBackdrop.add(...[...referenceScene.children]);
scene.add(arenaBackdrop,...previewArena.lighting);
const previewHill=previewArena.boxes.find(box=>box.heightfield)?.mesh;
if(previewHill)previewHill.userData.editorAssetId='lab-hill';
previewArena.visual(7,0,7,true,true,512,false);
const environmentFields=[...document.querySelectorAll("[data-env]")];
const horrorFields=[...document.querySelectorAll("[data-horror]")];
const environmentStatus=$('environment-status');

const grid = new T.GridHelper(60, 60, '#d7e2e5', '#5e7b8a');
const editorWaterReflection=createWaterReflection(renderer,scene,grid);
grid.material.transparent = true;
grid.material.opacity = .35;
scene.add(grid);
const group = new T.Group();
scene.add(group);
// Three.js draws and picks the handles. The map remains the only saved state.
const gizmo=new TransformControls(camera,screen);
gizmo.setSize(.9);
gizmo.setRotationSnap(T.MathUtils.degToRad(5));
gizmo.enabled=false;
scene.add(gizmo.getHelper());
const transformModes=new Set(['translate','rotate','scale']);
let beforeTransform=null;
let heldSnap=null, altHeld=false, edgeMidpoint=null, midpointSnapped=false;
const magnetRange=()=>Number($('magnet-distance').value);
for(const id of ['magnet-mode','magnet-distance']){
  try{
    const saved=localStorage.getItem('gorilla-lab-'+id);
    if([...$(id).options].some(option=>option.value===saved))$(id).value=saved;
  }catch{}
  $(id).onchange=()=>{
    heldSnap=null;
    try{localStorage.setItem('gorilla-lab-'+id,$(id).value);}catch{}
  };
}
const rejectedSnaps=new Map();
try {$('magnet').checked=localStorage.getItem('gorilla-lab-editor-magnet')!=='off';}catch{}
$('magnet').onchange=()=>{
  heldSnap=null;rejectedSnaps.clear();
  try{localStorage.setItem('gorilla-lab-editor-magnet',$('magnet').checked?'on':'off');}catch{}
};
for(const type of ['keydown','keyup'])window.addEventListener(type,event=>{altHeld=event.altKey;});
window.addEventListener('blur',()=>{altHeld=false;heldSnap=null;});

// Only parallel box faces magnetize. Compare raw positions before grid rounding;
// require overlap along the other two axes so distant edges cannot pull a block.
function alignTranslation(piece,raw,axes,free){
  const aligned={...raw};
  if(!free)for(const axis of axes)aligned[axis]=Math.round(raw[axis]/snapStep())*snapStep();
  if(free||!$('magnet').checked||!piece.solid||piece.terrain){heldSnap=null;return aligned;}
  const range=magnetRange(),edgeMode=$('magnet-mode').value==='edge';
  const dimensions={x:'w',y:'h',z:'d'};
  const half=box=>{
    if(box.terrain||!box.solid||[box.pitch,box.yaw,box.roll??0].some(deg=>Math.abs(deg/90-Math.round(deg/90))>1e-6))return null;
    const euler=new T.Euler(...[box.pitch,box.yaw,box.roll??0].map(T.MathUtils.degToRad),'YXZ');
    const m=new T.Matrix4().makeRotationFromEuler(euler).elements;
    return Object.fromEntries(['x','y','z'].map((axis,i)=>[axis,(Math.abs(m[i])*box.w+Math.abs(m[4+i])*box.h+Math.abs(m[8+i])*box.d)/2]));
  };
  const moving=half(piece);
  if(!moving)return aligned;
  const candidates=[];
  for(const [index,other] of map.pieces.entries()){
    if(other===piece||!isPieceVisible(index)||isPieceGhosted(index))continue;
    const fixed=half(other);
    if(!fixed)continue;
    for(const axis of axes){
      const cross=Object.keys(dimensions).filter(key=>key!==axis);
      const overlaps=key=>Math.abs(aligned[key]-other[key])<moving[key]+fixed[key]-.001;
      const edge=cross.flatMap(key=>axes.includes(key)&&overlaps(cross.find(k=>k!==key))
        ?[-1,1].flatMap(a=>[-1,1].map(b=>{
          const value=other[key]+a*fixed[key]-b*moving[key];
          return {key,value,distance:Math.abs(raw[key]-value)};
        })):[]).sort((a,b)=>a.distance-b.distance)[0];
      if(edgeMode?(!edge||edge.distance>range*1.8):!cross.every(overlaps))continue;
      for(const side of [-1,1]){
        const value=other[axis]+side*(moving[axis]+fixed[axis]);
        const key=index+':'+axis+':'+side;
        candidates.push({key,axis,value,edge:edgeMode?edge:null,distance:Math.max(Math.abs(value-raw[axis]),edgeMode?edge.distance:0)});
      }
    }
  }
  const existing=candidates.find(c=>c.key===heldSnap);
  const apply=c=>{aligned[c.axis]=c.value;if(c.edge)aligned[c.edge.key]=c.edge.value;};
  if(existing&&existing.distance<=range*1.8){apply(existing);return aligned;}
  if(heldSnap){
    rejectedSnaps.set(heldSnap,(rejectedSnaps.get(heldSnap)??0)+1);
    heldSnap=null;
  }
  const next=candidates.filter(c=>c.distance<=range&&(rejectedSnaps.get(c.key)??0)<3).sort((a,b)=>a.distance-b.distance)[0];
  if(next){apply(next);heldSnap=next.key;}
  else for(const c of candidates){
    if(c.distance<=range&&(rejectedSnaps.get(c.key)??0)>=3&&Math.abs(aligned[c.axis]-c.value)<.001)aligned[c.axis]=raw[c.axis];
  }
  return aligned;
}
const sharedBox = new T.BoxGeometry(1, 1, 1);
const sharedRamp = rampGeometry();
const sharedArch = archGeometry();
const sharedStairs = stairsGeometry();
const sharedVault = vaultGeometry();
const mapTextures=createMapTextureCache({onReady:()=>{if(!mapShowTextures)refreshDiagnostics();queueRender();}});
const spawnOffset=.025;
const spawnRadius=.36;
const spawnGeometry=new T.RingGeometry(.24,spawnRadius,40).rotateX(-Math.PI/2);
const spawnMaterial=new T.MeshBasicMaterial({color:'#ffcd63',side:T.DoubleSide});
const spawn=new T.Mesh(spawnGeometry,spawnMaterial);
const heading=new T.Mesh(new T.PlaneGeometry(.12,.2).rotateX(-Math.PI/2),spawnMaterial);
heading.position.set(0,0,-.39);
spawn.add(heading);
scene.add(spawn);
gizmoReady = true;
const ghostBox = new T.Mesh(sharedBox, new T.MeshBasicMaterial({
  color: '#8ee7fc', opacity: .44, transparent: true, depthWrite: false,
}));
const midpointMarker=new T.Mesh(new T.SphereGeometry(.055,10,8),new T.MeshBasicMaterial({color:'#ffc85a',depthTest:false}));
midpointMarker.visible=false;midpointMarker.renderOrder=20;scene.add(midpointMarker);
const ghostMarker = new T.Mesh(spawn.geometry, new T.MeshBasicMaterial({
  color: '#ffe084', side:T.DoubleSide, opacity: .65, transparent: true, depthWrite: false,
}));
ghostBox.visible = ghostMarker.visible = false;
scene.add(ghostBox, ghostMarker);
const generatorPreviewGroup=new T.Group();
generatorPreviewGroup.name='generator-live-preview';
scene.add(generatorPreviewGroup);
const generatorPreviewBoxEdges=new T.EdgesGeometry(sharedBox);
const generatorPreviewEdgeMaterial=new T.LineBasicMaterial({color:'#6ee6ff',transparent:true,opacity:.46});
const generatorPreviewZoneMaterial=new T.LineBasicMaterial({color:'#78f0e2',transparent:true,opacity:.82});
const generatorPreviewTint=new T.Color('#68e1ff');
const generatorSharedGeometries=new Set([sharedBox,sharedRamp,sharedArch,sharedStairs,sharedVault,generatorPreviewBoxEdges]);
function clearGeneratorPreview(){
  for(const node of [...generatorPreviewGroup.children]){
    generatorPreviewGroup.remove(node);
    node.traverse(child=>{
      if(child.geometry&&!generatorSharedGeometries.has(child.geometry))child.geometry.dispose();
      if(child.material&&child.material!==generatorPreviewEdgeMaterial&&child.material!==generatorPreviewZoneMaterial){
        if(child.userData.isModelMaterial)disposeModelMaterial(child.material);
        else if(Array.isArray(child.material))child.material.forEach(mat=>mat.dispose());
        else child.material.dispose();
      }
    });
  }
}
function setGeneratorPreview(pieces,zone=null){
  clearGeneratorPreview();
  if(!Array.isArray(pieces)||!pieces.length){queueRender();return;}
  if(zone&&Number.isFinite(zone.x)&&Number.isFinite(zone.z)&&Number.isFinite(zone.w)&&Number.isFinite(zone.d)){
    const hw=zone.w/2,hd=zone.d/2,y=(zone.y??0)+.04;
    const pts=[
      new T.Vector3(zone.x-hw,y,zone.z-hd),
      new T.Vector3(zone.x+hw,y,zone.z-hd),
      new T.Vector3(zone.x+hw,y,zone.z+hd),
      new T.Vector3(zone.x-hw,y,zone.z+hd),
    ];
    const loop=new T.LineLoop(new T.BufferGeometry().setFromPoints(pts),generatorPreviewZoneMaterial);
    loop.renderOrder=8;
    generatorPreviewGroup.add(loop);
  }
  const showEdges=pieces.length<=160;
  for(const piece of pieces){
    const w=Math.max(.02,piece.w??1),h=Math.max(.02,piece.h??1),d=Math.max(.02,piece.d??1);
    const pose={...piece,w,h,d,pitch:piece.pitch??0,yaw:piece.yaw??0,roll:piece.roll??0};
    if(piece.model){
      const geometry=createModelUnitGeometry(piece.model,new T.Vector3(w,h,d),piece.modelTextureScale);
      const material=createModelMaterial(piece.model,piece.modelTextureScale);
      for(const mat of Array.isArray(material)?material:[material]){
        mat.transparent=true;
        mat.opacity=Math.min(mat.opacity??1,.82);
        mat.polygonOffset=true;mat.polygonOffsetFactor=-1;mat.polygonOffsetUnits=-1;
        if(mat.emissive){mat.emissive.set('#145064');mat.emissiveIntensity=.28;}
        else if(mat.color)mat.color.lerp(generatorPreviewTint,.14);
      }
      const mesh=new T.Mesh(geometry,material);
      mesh.userData.isModelMaterial=true;
      if(showEdges){
        const outline=new T.LineSegments(generatorPreviewBoxEdges,generatorPreviewEdgeMaterial);
        mesh.add(outline);
      }
      placeMesh(mesh,pose);
      generatorPreviewGroup.add(mesh);
      continue;
    }
    const primitive=piece.primitive??'box';
    const geometry=primitive==='ramp'?sharedRamp:
      primitive==='arch'?sharedArch:
      primitive==='stairs'?sharedStairs:
      primitive==='vault'?sharedVault:
      primitive!=='box'?decorPrimitiveGeometry(primitive,w,h,d):sharedBox;
    let material;
    if(piece.lamp){
      material=new T.MeshBasicMaterial({color:piece.lamp.color||'#ffe9a8',transparent:true,opacity:.86});
    }else if(piece.water){
      material=new T.MeshLambertMaterial({color:piece.water.color||'#3da4c4',transparent:true,opacity:.48,depthWrite:false});
    }else{
      const baseColor=new T.Color(materialColors[piece.material??0]??'#8fa4b0').multiply(new T.Color(piece.color||'#ffffff'));
      baseColor.lerp(generatorPreviewTint,.18);
      material=new T.MeshLambertMaterial({
        color:baseColor,transparent:true,opacity:piece.solid===false?.45:.80,depthWrite:piece.solid!==false,
        emissive:'#144b5c',emissiveIntensity:.26,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      });
    }
    const mesh=new T.Mesh(geometry,material);
    if(showEdges&&primitive==='box'){
      const outline=new T.LineSegments(generatorPreviewBoxEdges,generatorPreviewEdgeMaterial);
      mesh.add(outline);
    }
    placeMesh(mesh,pose);
    generatorPreviewGroup.add(mesh);
  }
  queueRender();
}
const wallPoints=[];
const wallLine=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:'#76dcf7',depthTest:false}));
wallLine.renderOrder=12;wallLine.frustumCulled=false;scene.add(wallLine);
function drawWallTrace(){
  const elevation=Number($('wall-base').value)+Number($('wall-height').value);
  wallLine.geometry.dispose();
  wallLine.geometry=new T.BufferGeometry().setFromPoints(wallPoints.map(({x,z})=>new T.Vector3(x,elevation,z)));
  $('wall-finish').disabled=wallPoints.length<2;
  $('wall-remove-point').disabled=!wallPoints.length;
  paintPlan();queueRender();
}
function clearWallTrace(){wallPoints.length=0;drawWallTrace();}
function finishWallTrace(){
  if(wallPoints.length<2)return;
  try{
    const number=(id,min,max)=>T.MathUtils.clamp(Number($(id).value),min,max);
    const pieces=traceWall(wallPoints,{
      width:number('wall-width',.15,24),height:number('wall-height',.1,128),base:number('wall-base',-maxWorldHeight,maxWorldHeight),
      repeat:Math.round(number('wall-repeat',1,24)),alternate:$('wall-alternate').checked,
      limit:(map.worldSize??240)/2,color:$('wall-color').value,
    });
    if(map.pieces.length+pieces.length>maxPieces)throw Error('Le tracé dépasse la limite de pièces.');
    remember();
    const first=map.pieces.length;
    map.pieces.push(...pieces);
    multiSelection.clear();
    pieces.forEach((_,i)=>multiSelection.add(first+i));
    selected=first;
    setTool('move');sync();
    notice(pieces.length+' sections créées et sélectionnées.');
  }catch(error){notice(error.message);}
}

const raycaster = new T.Raycaster();
const worldUp = new T.Vector3(0, 1, 0);
const horizontalPlane = new T.Plane(worldUp, 0);
const normalMatrix = new T.Matrix3();
const multiSelection=new Set(),extraSelectionBoxes=[];
// Track piece identity across normalization and undo without writing view state into map JSON.
let pieceViewIds=[],pieceVisibilityOverrides=new WeakSet();
let mapViewMask='all',mapShowTextures=true,mapViewSettings=null;
const visiblePieceMeshes=[],pickablePieces=[];
const ghostPreview=createGhostPreview();
let ghostedPieces=new WeakSet();
function isPieceGhosted(index){return ghostedPieces.has(pieceViewIds[index]);}
let piecesIsolated=false;

function isPieceVisible(index){
  // The set marks hidden pieces in the regular view and visible pieces in isolation.
  if(pieceVisibilityOverrides.has(pieceViewIds[index])!==piecesIsolated)return false;
  if(mapViewMask==='all')return true;
  const piece=map?.pieces?.[index];
  if(!piece)return true;
  if(mapViewMask==='solid')return piece.solid!==false;
  if(mapViewMask==='non-solid')return piece.solid===false;
  if(mapViewMask==='models')return Boolean(piece.model);
  if(mapViewMask==='terrain')return Boolean(piece.terrain||piece.water);
  return true;
}

function setPieceVisibility(index,visible){
  if(visible===piecesIsolated)pieceVisibilityOverrides.add(pieceViewIds[index]);
  else pieceVisibilityOverrides.delete(pieceViewIds[index]);
}

function selectedPieces(){return selectedPieceIndices().map(i=>map.pieces[i]).filter(Boolean);}
function selectedPieceIndices(){
  return multiSelection.size?[...multiSelection]:current()?[selected]:[];
}

function applyPieceVisibility(){
  const wireActive=Boolean($('debug-wire')?.checked);
  visiblePieceMeshes.length=pickablePieces.length=editorWaters.length=editorWaves.length=editorWaterSurfaces.length=0;
  group.children.forEach((mesh,index)=>{
    mesh.visible=isPieceVisible(index);
    const ghosted=isPieceGhosted(index);
    ghostPreview.set(mesh,ghosted);
    if(mesh.userData.vegetation)mesh.userData.vegetation.visible=!ghosted&&!wireActive;
    if(!mesh.visible)return;
    visiblePieceMeshes.push(mesh);
    if(ghosted)return;
    pickablePieces.push(mesh);
    if(mesh.userData.waterVolume){editorWaters.push(mesh.userData.waterVolume);editorWaterSurfaces.push({mesh,volume:mesh.userData.waterVolume});}
    if(mesh.userData.animatedWater)editorWaves.push(mesh);
  });
  mapLights.set(map.pieces.filter((_,index)=>isPieceVisible(index)&&!isPieceGhosted(index)));
  arenaBackdrop.visible=Boolean(map.arenaBase)&&!piecesIsolated;
}

function refreshPieceVisibility(){
  heldSnap=null;rejectedSnaps.clear();
  applyPieceVisibility();
  updateInspector();
  updateSceneSelection();
  refreshDiagnostics();
  if(ghost)showGhost(null);
  else paintPlan();
}

$('hide-selection').onclick=()=>{
  const indices=selectedPieceIndices(),show=indices.every(index=>!isPieceVisible(index));
  for(const index of indices)setPieceVisibility(index,show);
  refreshPieceVisibility();
};
$('ghost-selection').onclick=()=>{
  const keys=selectedPieceIndices().map(index=>pieceViewIds[index]).filter(Boolean);
  if(!keys.length)return;
  toggleGhostTargets(keys,ghostedPieces);
  refreshPieceVisibility();
};
$('isolate-selection').onclick=()=>{
  const selection=selectedPieceIndices();
  if(!selection.length)return;
  pieceVisibilityOverrides=new WeakSet();
  piecesIsolated=true;
  for(const index of selection)setPieceVisibility(index,true);
  refreshPieceVisibility();
};
$('show-all-pieces').onclick=()=>{
  ghostedPieces=new WeakSet();
  pieceVisibilityOverrides=new WeakSet();
  piecesIsolated=false;
  refreshPieceVisibility();
};
let marquee=null;
let selectionBox = null, renderRequested = false, editorFps=60, previousEditorFrame=-Infinity;

// L’éditeur ne redessine que si la vue ou le contenu change.
function queueRender() {
  if (renderRequested) return;
  renderRequested = true;
  requestAnimationFrame(time => {
    renderRequested = false;
    const animateTraffic=trafficEditor.update(time);
    const interval=time-previousEditorFrame;
    previousEditorFrame=time;
    const freecamMoved=stepFreecam(interval>0?interval/1000:0.016);
    if(interval<125)editorFps=T.MathUtils.lerp(editorFps,1000/Math.max(10,interval),.17);
    const distance=camera.position.distanceTo(controls.target);
    const fullRange=Math.max(640,map.worldSize*2,distance+map.worldSize*2);
    const reducedRange=Math.max(140,distance+map.worldSize*.35);
    const weight=$('adaptive-editor-view').checked?T.MathUtils.smoothstep(editorFps,24,50):1;
    const desired=T.MathUtils.lerp(reducedRange,fullRange,weight);
    camera.far=Math.max(reducedRange,T.MathUtils.lerp(camera.far,desired,.20));
    camera.updateProjectionMatrix();
    previewArena.centerSky(camera.position,camera.far);
    mapLights.update(camera.position,true,camera.getWorldDirection(editorLightGaze));
    for(const mesh of editorWaves)mesh.material.uniforms.t.value=time/1000;
    for(const mesh of editorTransitFields)if(mesh.material?.uniforms?.time)mesh.material.uniforms.time.value=time/1000;
    const wet=waterAt(editorWaters,camera.position.x,camera.position.z,camera.position.y,camera.position.y,time/1000);
    editorWaterReflection(editorWaterSurfaces,camera.position,camera,time,!wet&&!$('debug-wire').checked&&weight>.25,5);
    const depth=wet?waterSurfaceHeight(wet,camera.position.x,camera.position.z,time/1000)-camera.position.y:0;
    const restoreWaterView=editorWaterVision(scene,wet,depth,time/1000);
    const started=performance.now();
    try{
    const activeFogFar=scene.fog?.far??0;
    for(const mesh of group.children)if(mesh.userData.vegetation)updateVegetationVisibility(mesh.userData.vegetation,camera.position,mesh,activeFogFar);
    if(!previewBloom.render(scene,camera,$('environment-bloom-preview').checked&&previewArena.sunDisk.visible?previewArena.bloomProfile:null))renderer.render(scene,camera);
    }finally{restoreWaterView();}
    const elapsed=performance.now()-started;
    if(elapsed>25)editorFps=Math.min(editorFps,1000/elapsed);
    if(freecamMoved||animateTraffic||editorWaves.length||Math.abs(camera.far-desired)>3)queueRender();
    updateDebugStats();
  });
}

// Adapte le framebuffer et la projection à la taille de la vue 3D.
function resizeRenderer() {
  const width = screen.clientWidth || 1, height = screen.clientHeight || 1;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  queueRender();
}

// Adapte le plan aux pixels de l’écran, puis recalcule son échelle.
function resizePlan() {
  const width = Math.max(1, plan.clientWidth), height = Math.max(1, plan.clientHeight);
  if (width === plan.width && height === plan.height) return;
  plan.width = width;
  plan.height = height;
  scalePlan();
  paintPlan();
}

new ResizeObserver(resizeRenderer).observe(screen);
new ResizeObserver(resizePlan).observe(plan);
controls.addEventListener('change', queueRender);
controls.addEventListener('start', () => showGhost(null));

// Calcule les pixels par mètre pour conserver la carte entière dans le plan.
function scalePlan() {
  planRange.scale = Math.min(plan.width / planRange.width, plan.height / planRange.height);
}

// Convertit une position X/Z du monde en pixels du plan.
function transform(x, z) {
  return [
    plan.width / 2 + (x - planRange.cx) * planRange.scale,
    plan.height / 2 + (z - planRange.cz) * planRange.scale,
  ];
}

// Convertit la position du pointeur sur le plan en coordonnées du monde.
function toWorld(event) {
  const rect = plan.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * plan.width / rect.width - plan.width / 2) / planRange.scale + planRange.cx,
    z: ((event.clientY - rect.top) * plan.height / rect.height - plan.height / 2) / planRange.scale + planRange.cz,
  };
}

// Peint l’emprise approximative d’une pièce avec son cap et son inclinaison.
function drawFootprint(piece, fill, stroke, lineWidth, opacity) {
  const [x, z] = transform(piece.x, piece.z);
  const pitch=T.MathUtils.degToRad(piece.pitch),roll=T.MathUtils.degToRad(piece.roll??0);
  const projectedWidth=Math.abs(Math.cos(roll))*piece.w+Math.abs(Math.sin(roll))*piece.h;
  const projectedDepth=Math.abs(Math.cos(pitch))*piece.d+Math.abs(Math.sin(pitch))*
    (Math.abs(Math.sin(roll))*piece.w+Math.abs(Math.cos(roll))*piece.h);
  context.save();
  context.translate(x, z);
  context.rotate(-T.MathUtils.degToRad(piece.yaw));
  const w=projectedWidth*planRange.scale,d=projectedDepth*planRange.scale;
  context.globalAlpha = opacity;
  context.fillStyle = fill;
  if(piece.water){
    context.beginPath();
    for(let side=0;side<2;side++)for(let i=0;i<=20;i++){
      const z=(side?20-i:i)/20-.5;
      context.lineTo(w*((side?.5:-.5)+piece.water.bend*(4*z*z-.5)),z*d);
    }
    context.closePath();context.fill();
  }else context.fillRect(-w / 2, -d / 2, w, d);
  context.globalAlpha = 1;
  context.strokeStyle = stroke;
  context.lineWidth = lineWidth;
  if(piece.water)context.stroke();
  else context.strokeRect(-w / 2, -d / 2, w, d);
  context.restore();
}

// Dessine le point de départ et son orientation dans le plan.
const footprintCache=new WeakMap();
const planVertex=new T.Vector3();
function drawModelFootprint(mesh,color,active,opacity=1){
  mesh.updateWorldMatrix(true,false);
  const old=footprintCache.get(mesh);
  const matrix=mesh.matrixWorld;
  let outline=old?.outline;
  if(!old||!old.matrix.equals(matrix)){
    outline=new Path2D();
    const geometry=mesh.geometry,positions=geometry.attributes.position,index=geometry.index;
    const count=index?.count??positions.count,coords=new Float64Array(positions.count*2);
    for(let i=0;i<positions.count;i++){
      planVertex.fromBufferAttribute(positions,i).applyMatrix4(matrix);
      coords[i*2]=planVertex.x;coords[i*2+1]=planVertex.z;
    }
    for(let i=0;i+2<count;i+=3){
      const a=(index?.getX(i)??i)*2,b=(index?.getX(i+1)??i+1)*2,c=(index?.getX(i+2)??i+2)*2;
      const ax=coords[a],az=coords[a+1],bx=coords[b],bz=coords[b+1],cx=coords[c],cz=coords[c+1];
      const area=(bx-ax)*(cz-az)-(bz-az)*(cx-ax);
      if(Math.abs(area)<1e-10)continue;
      outline.moveTo(ax,az);
      if(area>0){outline.lineTo(bx,bz);outline.lineTo(cx,cz);}
      else{outline.lineTo(cx,cz);outline.lineTo(bx,bz);}
      outline.closePath();
    }
    footprintCache.set(mesh,{matrix:matrix.clone(),outline});
  }
  const [x,z]=transform(0,0);
  context.save();context.translate(x,z);context.scale(planRange.scale,planRange.scale);
  context.fillStyle=color;context.globalAlpha=opacity;
  if(active){context.shadowColor='#ffe095';context.shadowBlur=6;}
  context.fill(outline);context.restore();
  return true;
}
function drawMarker(point, isGhost, isEntity=false) {
  const [x, z] = transform(point.x, point.z);
  context.save();
  context.translate(x, z);
  context.rotate(T.MathUtils.degToRad(-point.yaw));
  const active=!isEntity&&!isGhost&&selected===spawnSelection;
  context.strokeStyle = isEntity ? (entityEditor.selectedId===point.id?'#ffddaa':'#ff8b86') : isGhost||active ? '#fff0bb' : '#ffd16e';
  context.lineWidth = active?3:2;
  context.beginPath();
  context.arc(0,0,6,0,Math.PI*2);
  context.moveTo(0,-6);
  context.lineTo(0,-11);
  context.stroke();
  context.restore();
}

// Redessine la grille, les pièces, la sélection et l’aperçu de pose.
function paintPlan() {
  context.fillStyle = '#192e3a';
  context.fillRect(0, 0, plan.width, plan.height);
  context.strokeStyle = '#37505f';
  context.lineWidth = 1;
  const gridStep=planRange.scale<1?25:planRange.scale<4?10:planRange.scale<12?5:1;
  const limit=(map.worldSize??240)/2;
  for (let i = -Math.ceil(limit/gridStep)*gridStep; i <= limit; i += gridStep) {
    const [x, z] = transform(i, i);
    if (x >= 0 && x <= plan.width) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, plan.height);
      context.stroke();
    }
    if (z >= 0 && z <= plan.height) {
      context.beginPath();
      context.moveTo(0, z);
      context.lineTo(plan.width, z);
      context.stroke();
    }
  }

  const [edgeX,edgeZ]=transform(-limit,-limit);
  context.strokeStyle='#ffda9077';context.lineWidth=2;
  context.strokeRect(edgeX,edgeZ,limit*2*planRange.scale,limit*2*planRange.scale);
  const layers = map.pieces.map((piece, index) => ({ piece, index })).sort((a, b) => a.piece.y - b.piece.y);
  for (const { piece, index } of layers) {
    if(!isPieceVisible(index))continue;
    const ghosted=isPieceGhosted(index);
    const isPortal=Boolean(piece.teleportTo);
    const isSkyZone=Boolean(piece.skyZone&&!piece.solid);
    const color = ghosted?'#86c8dd'
      :piece.water?.color
      ??piece.model?.parts[0]?.color
      ??(isSkyZone?(piece.skyZone.skyColor||'#8855aa')
      :(isPortal&&piece.color==='#ffffff'?'#52edda'
      :(piece.color === '#ffffff' ? materialColors[piece.material] : piece.color)));
    if(piece.model&&group.children[index]&&drawModelFootprint(group.children[index],color,index===selected||multiSelection.has(index),ghosted ? .23 : 1))continue;
    const stroke=index===selected||multiSelection.has(index)?'#ffe095':isPortal?'#66f2ff':isSkyZone?(piece.skyZone.skyColor||'#b588ff'):'#a4bac7';
    const lineWidth=index===selected||multiSelection.has(index)?2:isPortal?1.75:1;
    const opacity=ghosted?.23:isSkyZone?.12:piece.solid?.86:.42;
    drawFootprint(piece, color, stroke, lineWidth, opacity);
  }
  drawPortalLinks(context, map, { selected, multiSelection, transform, isPieceVisible });
  drawMarker(map.spawn, false);
  for(const arrival of map.arrivals??[]){
    const [x,z]=transform(arrival.x,arrival.z);
    const angle=T.MathUtils.degToRad(arrival.yaw);
    context.save();
    context.strokeStyle='#8de4d9';context.fillStyle='#b9f4ed';context.lineWidth=1.5;
    context.beginPath();context.arc(x,z,5,0,Math.PI*2);
    context.moveTo(x,z);context.lineTo(x-9*Math.sin(angle),z-9*Math.cos(angle));context.stroke();
    context.fillText(arrival.name,x+7,z-6);context.restore();
  }
  for(const entity of map.entities??[])drawMarker(entity,false,true);
  if(wallPoints.length){
    context.beginPath();
    for(const [index,{x,z}] of wallPoints.entries()){
      const point=transform(x,z);
      if(index===0)context.moveTo(...point);else context.lineTo(...point);
    }
    context.lineWidth=2;context.strokeStyle='#8ee7fc';context.stroke();
    for(const point of wallPoints)drawMarker(point,true);
  }
  if (ghost) {
    if (tool === 'spawn') drawMarker(ghost, true);
    else drawFootprint(ghost, '#8ee7fc', '#afefff', 2, .45);
  }
}

// Applique les mètres et les degrés de la carte au maillage Three.js.
function placeMesh(mesh, piece) {
  mesh.position.set(piece.x, piece.y, piece.z);
  if((piece.terrain||piece.freeMesh)&&mesh!==ghostBox)mesh.scale.setScalar(1);
  else mesh.scale.set(piece.w, piece.h, piece.d);
  mesh.rotation.set(T.MathUtils.degToRad(piece.pitch), T.MathUtils.degToRad(piece.yaw), T.MathUtils.degToRad(piece.roll??0), 'YXZ');
  mesh.updateMatrixWorld();
}

// Remplace le cadre jaune et rattache les poignées à la pièce active.
function updateSceneSelection() {
  spawnMaterial.color.set(selected===spawnSelection?'#fff0bb':'#ffcd63');
  for(const box of extraSelectionBoxes.splice(0)){scene.remove(box);box.geometry.dispose();box.material.dispose();}
  for(const index of multiSelection){
    if(index===selected||!group.children[index]?.visible)continue;
    const box=new T.BoxHelper(group.children[index],'#ffdf88');extraSelectionBoxes.push(box);scene.add(box);
  }
  if (selectionBox) {
    scene.remove(selectionBox);
    selectionBox.geometry.dispose();
    selectionBox.material.dispose();
  }
  const mesh = group.children[selected];
  selectionBox = mesh?.visible ? new T.BoxHelper(mesh, '#ffdf88') : null;
  if (selectionBox) scene.add(selectionBox);
  attachGizmo();
}

// Terrain rotates in quarter turns around Y to preserve its heightfield.
function attachGizmo() {
  if(!gizmoReady||!map)return;
  const sidebarTab=$('scene-sidebar')?.dataset?.tab;
  const entityRoot=selected<0&&sidebarTab==='entities'?entityEditor?.getSelectedRoot?.():null;
  const mesh=selected===spawnSelection&&tool==='translate'?spawn:(selected>=0?group.children[selected]:entityRoot);
  const terrain=current()?.terrain;
  const active=transformModes.has(tool)&&Boolean(mesh?.visible);
  gizmo.enabled=active;
  if(!active){
    gizmo.detach();
    return;
  }
  const isEntity=mesh===entityRoot&&Boolean(entityRoot);
  gizmo.setMode(tool);
  gizmo.setSpace(tool==='translate'?'world':'local');
  gizmo.setTranslationSnap(null);
  const terrainRotate=Boolean(!isEntity&&terrain&&tool==='rotate');
  gizmo.setRotationSnap(terrainRotate?Math.PI/2:null);
  gizmo.showX=gizmo.showZ=!terrainRotate;
  gizmo.showY=isEntity?(tool!=='rotate'):!(terrain&&tool==='scale');
  gizmo.attach(mesh);
  $('tool-help').textContent=isEntity
    ?(tool==='scale'?'Redimensionne l’entité uniformément (0,1× à 10×).':tool==='rotate'?'Tourne l’entité autour de l’axe vertical.':toolHelp[tool])
    :(terrainRotate?'Tourne le terrain à plat par pas de 90° avec l’anneau vert.':toolHelp[tool]);
}

// Default scaling moves one face while preserving the opposite face.
// Ctrl temporarily fixes the centre and grows/shrinks symmetrically.
let ctrlScaleHeld=false;
function syncScaleAnchor(){
  if(tool!=='scale')return;
  const piece=current(),original=beforeTransform?.map.pieces[selected],mesh=gizmo.object;
  if(!piece||!original||!mesh)return;
  const next=resizedCenter(original,piece,ctrlScaleHeld,beforeTransform?.scaleSides);
  const limit=(map.worldSize??240)/2;
  piece.x=T.MathUtils.clamp(next.x,-limit,limit);
  piece.y=T.MathUtils.clamp(next.y,-maxWorldHeight,maxWorldHeight);
  piece.z=T.MathUtils.clamp(next.z,-limit,limit);
  mesh.position.set(piece.x,piece.y,piece.z);
  selectionBox?.update();
  for(const key of ['x','y','z'])$('p-'+key).value=piece[key].toFixed(2);
  paintPlan();queueRender();
}
function trackScaleControl(event){
  const wasHeld=ctrlScaleHeld;
  ctrlScaleHeld=event.ctrlKey;
  if(wasHeld!==ctrlScaleHeld&&gizmo.dragging)syncScaleAnchor();
}
for(const type of ['keydown','keyup'])window.addEventListener(type,trackScaleControl);
screen.addEventListener('pointermove',trackScaleControl,{capture:true});

gizmo.addEventListener('change',queueRender);
gizmo.addEventListener('mouseDown',()=>{
  const piece=current();
  const entity=selected<0&&$('scene-sidebar')?.dataset?.tab==='entities'?entityEditor?.getSelected?.():null;
  heldSnap=null;
  if(piece||gizmo.object===spawn){
    const scaleSides=tool==='scale'?scaleHandleSigns(gizmo.axis,gizmo.pointStart,gizmo.worldQuaternionStart):undefined;
    beforeTransform={map:structuredClone(map),selected,scaleSides,pieceViewIds:[...pieceViewIds]};
    editorTrace('transformation démarrée',{name:piece?.name??'Départ',axis:gizmo.axis,scaleSides,terrain:Boolean(piece?.terrain)});
  }else if(entity&&gizmo.object===entityEditor?.getSelectedRoot?.()){
    beforeTransform={map:structuredClone(map),selected,entityId:entity.id,startScale:entity.scale??1,pieceViewIds:[...pieceViewIds]};
    editorTrace('transformation entité démarrée',{name:entity.name,axis:gizmo.axis,tool});
  }
  ctrlScaleHeld=Boolean(ctrlScaleHeld||window.event?.ctrlKey);
});
// Reflète la transformation de Three.js dans le modèle et l’inspecteur à chaque mouvement.
gizmo.addEventListener('objectChange',()=>{
  const piece=current(),mesh=gizmo.object,original=beforeTransform?.map.pieces[selected];
  const axes=['x','y','z'].filter(axis=>(gizmo.axis??'XYZ').includes(axis.toUpperCase()));
  if(beforeTransform?.entityId!=null){
    const entity=map.entities?.find(e=>e.id===beforeTransform.entityId);
    if(!entity||!mesh)return;
    const clamp=T.MathUtils.clamp;
    if(tool==='translate'){
      const limit=(map.worldSize??240)/2;
      entity.x=clamp(mesh.position.x,-limit,limit);
      entity.y=clamp(mesh.position.y,-maxWorldHeight,maxWorldHeight);
      entity.z=clamp(mesh.position.z,-limit,limit);
      mesh.position.set(entity.x,entity.y,entity.z);
    }else if(tool==='rotate'){
      entity.yaw=T.MathUtils.radToDeg(mesh.rotation.y);
      mesh.rotation.set(0,T.MathUtils.degToRad(entity.yaw),0);
    }else if(tool==='scale'){
      const base=beforeTransform.startScale||1;
      const sx=Math.abs(mesh.scale.x),sy=Math.abs(mesh.scale.y),sz=Math.abs(mesh.scale.z);
      const axisChoice=gizmo.axis==='X'?sx:gizmo.axis==='Y'?sy:gizmo.axis==='Z'?sz:
        Math.abs(sy-base)>=Math.abs(sx-base)&&Math.abs(sy-base)>=Math.abs(sz-base)?sy:
        Math.abs(sz-base)>=Math.abs(sx-base)?sz:sx;
      const nextScale=Math.round(clamp(axisChoice,.1,10)*1000)/1000;
      entity.scale=nextScale;
      mesh.scale.setScalar(nextScale);
      entityEditor.syncScaleInput?.(nextScale);
    }
    mesh.updateMatrixWorld(true);
    entityEditor.syncOutline?.();
    entityEditor.syncPoseInputs?.();
    paintPlan();
    queueRender();
    return;
  }
  if(mesh===spawn&&beforeTransform){
    const limit=(map.worldSize??240)/2;
    const clamp=T.MathUtils.clamp;
    const raw={x:spawn.position.x,y:spawn.position.y-spawnOffset,z:spawn.position.z};
    const next=alignTranslation(map.spawn,raw,axes,altHeld);
    for(const axis of axes){
      const bound=axis==='y'?maxWorldHeight:limit;
      map.spawn[axis]=clamp(next[axis],-bound,bound);
    }
    spawn.position.set(map.spawn.x,map.spawn.y+spawnOffset,map.spawn.z);
    for(const key of ['x','y','z'])$('spawn-'+key).value=map.spawn[key].toFixed(2);
    paintPlan();
    return;
  }
  if(!piece||!mesh||!original)return;
  const clamp=T.MathUtils.clamp;
  if(tool==='translate'){
    const next=alignTranslation(piece,{x:mesh.position.x,y:mesh.position.y,z:mesh.position.z},axes,altHeld);
    const limit=(map.worldSize??240)/2;
    piece.x=clamp(next.x,-limit,limit);
    piece.y=clamp(next.y,-maxWorldHeight,maxWorldHeight);
    piece.z=clamp(next.z,-limit,limit);
    mesh.position.set(piece.x,piece.y,piece.z);
  }else if(tool==='rotate'){
    piece.pitch=T.MathUtils.radToDeg(mesh.rotation.x);
    piece.yaw=T.MathUtils.radToDeg(mesh.rotation.y);
    piece.roll=T.MathUtils.radToDeg(mesh.rotation.z);
    if(piece.terrain){
      piece.pitch=piece.roll=0;
      piece.yaw=terrainQuarterYaw(piece.yaw);
      mesh.rotation.set(0,T.MathUtils.degToRad(piece.yaw),0,'YXZ');
    }
  }else{
    piece.w=clamp(mesh.scale.x*(piece.terrain?original.w:1),.05,piece.terrain?maxTerrainSize:maxObjectSize);
    piece.d=clamp(mesh.scale.z*(piece.terrain?original.d:1),.05,piece.terrain?maxTerrainSize:maxObjectSize);
    if(!piece.terrain)piece.h=clamp(mesh.scale.y,.05,256);
    mesh.scale.set(piece.terrain?piece.w/original.w:piece.w,piece.terrain?1:piece.h,piece.terrain?piece.d/original.d:piece.d);
    syncScaleAnchor();
  }
  mesh.updateMatrixWorld(true);
  selectionBox?.update();
  for(const key of ['x','y','z','pitch','yaw','roll','w','h','d'])$('p-'+key).value=Number(piece[key]??0).toFixed(2);
  paintPlan();
  queueRender();
});
// Commit one undo entry for the entire drag, then rebuild generated UVs and terrain.
gizmo.addEventListener('dragging-changed',({value})=>{
  controls.enabled=!value&&!freecamActive;
  if(value||!beforeTransform)return;
  const snapshot=beforeTransform;
  beforeTransform=null;
  if(snapshot.entityId!=null){
    const previous=snapshot.map.entities?.find(e=>e.id===snapshot.entityId);
    const next=map.entities?.find(e=>e.id===snapshot.entityId);
    if(JSON.stringify(previous)===JSON.stringify(next))return;
    if(undoStack.length>=35)undoStack.shift();
    undoStack.push(snapshot);
    redoStack.length=0;
    syncHistoryButtons();
    map=parseMap(map);
    sync();
    attachGizmo();
    notice('Transformation de l’entité appliquée.');
    return;
  }
  const spawnMoved=gizmo.object===spawn;
  const previous=spawnMoved?snapshot.map.spawn:snapshot.map.pieces[selected];
  const next=spawnMoved?map.spawn:current();
  if(JSON.stringify(previous)===JSON.stringify(next)){
    editorTrace('transformation sans changement',{name:next?.name,axis:gizmo.axis});
    return;
  }
  const pose=piece=>piece&&Object.fromEntries(['x','y','z','w','h','d','pitch','yaw','roll'].filter(key=>key in piece).map(key=>[key,piece[key]]));
  editorTrace('transformation appliquée',{name:next?.name??'Départ',avant:pose(previous),après:pose(next),scaleSides:snapshot.scaleSides});
  if(undoStack.length>=35)undoStack.shift();
  undoStack.push(snapshot);
  redoStack.length=0;
  syncHistoryButtons();
  map=parseMap(map);
  sync();
  notice('Transformation appliquée.');
});
screen.addEventListener('pointerup',()=>{if(!gizmo.dragging&&!freecamActive)controls.enabled=true;});
screen.addEventListener('pointercancel',()=>{if(gizmo.dragging)gizmo.pointerUp(null);if(!freecamActive)controls.enabled=true;});

// Recrée les maillages éditables à partir du JSON et libère leurs ressources précédentes.
function rebuildScene() {
  gizmo.detach();
  editorTransitFields.length=0;
  for (const mesh of [...group.children]) {
    group.remove(mesh);
    ghostPreview.set(mesh,false);
    if(mesh.geometry!==sharedBox)mesh.geometry.dispose();
    if(mesh.userData.pickProxy){
      if(mesh.userData.pickProxy.geometry!==sharedBox)mesh.userData.pickProxy.geometry.dispose();
      mesh.userData.pickProxy.material.dispose();
    }
    if(mesh.userData.portalOutline){
      if(mesh.userData.portalOutline.geometry!==generatorPreviewBoxEdges)mesh.userData.portalOutline.geometry.dispose();
      mesh.userData.portalOutline.material.dispose();
    }
    if(mesh.userData.vegetation)disposeVegetation(mesh.userData.vegetation);
    mesh.userData.textureEntry?.materials.delete(mesh.material);
    mesh.userData.normalEntry?.materials.delete(mesh.material);
    if(mesh.userData.textureEntry||mesh.userData.normalEntry)mesh.material.dispose();
    else disposeModelMaterial(mesh.material);
  }
  const mappedAssets=new Set(map.pieces.map(piece=>piece.model?.assetId).filter(Boolean));
  const mappedScenery=new Set(map.pieces.map(piece=>piece.sceneryId).filter(Boolean));
  arenaBackdrop.traverse(node=>{
    const assetId=node.userData.editorAssetId;
    if(assetId)node.visible=shouldKeepArenaAsset(map,assetId,mappedAssets,mappedScenery);
  });
  refreshEnvironment();
  for (const piece of map.pieces) {
    if(piece.water){
      const mesh=makeWaterMesh(piece,mapTextures);
      mesh.userData.mapIndex=group.children.length;
      group.add(mesh);placeMesh(mesh,piece);
      mesh.userData.waterVolume=waterVolume(piece);
      continue;
    }
    if(piece.model) {
      const mesh=new T.Mesh(createModelUnitGeometry(piece.model,new T.Vector3(piece.w,piece.h,piece.d),piece.modelTextureScale),
        createModelMaterial(piece.model,piece.modelTextureScale));
      for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
        material.userData.stickersReady?.then(queueRender);
        material.userData.textureReady?.then(queueRender);
        if(piece.normalMap){
          const normalEntry=mapTextures.acquire(piece.normalMap,material,'normalMap');
          if(normalEntry&&material.normalScale)material.normalScale.setScalar(piece.normalStrength??1);
        }
      }
      mesh.castShadow=mesh.receiveShadow=true;
      // Complex models can contain gaps or thin/back-facing faces. This invisible
      // unit box makes the whole model's bounds reliably clickable in the editor.
      const pickProxy=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({
        colorWrite:false,depthWrite:false,side:T.DoubleSide
      }));
      pickProxy.name='model-selection-volume';
      mesh.add(pickProxy);
      mesh.userData.pickProxy=pickProxy;
      mesh.userData.mapIndex=group.children.length;
      group.add(mesh);
      placeMesh(mesh,piece);
      continue;
    }
    if(!piece.terrain&&!piece.freeMesh&&!piece.lamp&&((piece.sceneryId==='transit-field'&&!piece.solid)||piece.worldLink?.mode==='portal')){
      const mesh=createTransitField({...piece,w:1,h:1});
      const outlineColor=piece.color==='#ffffff'?'#52edda':piece.color;
      const portalOutline=new T.LineSegments(generatorPreviewBoxEdges,new T.LineBasicMaterial({color:outlineColor,transparent:true,opacity:.72}));
      mesh.add(portalOutline);
      const pickProxy=new T.Mesh(sharedBox,new T.MeshBasicMaterial({colorWrite:false,depthWrite:false,side:T.DoubleSide}));
      pickProxy.name='portal-selection-volume';
      mesh.add(pickProxy);
      mesh.userData.portalOutline=portalOutline;
      mesh.userData.pickProxy=pickProxy;
      mesh.userData.mapIndex=group.children.length;
      group.add(mesh);
      placeMesh(mesh,piece);
      editorTransitFields.push(mesh);
      continue;
    }
    const glass = [10, 11, 12].includes(piece.material);
    const Material=piece.surfaceMaterial?T.MeshPhysicalMaterial:
      piece.normalMap?T.MeshStandardMaterial:T.MeshLambertMaterial;
    const isVolume=piece.worldLink&&piece.worldLink.mode!=='use';
    const isPortalVolume=Boolean(piece.teleportTo);
    const isSkyZoneVolume=Boolean(piece.skyZone&&!piece.solid);
    const material = piece.lamp?mapLampMaterial(piece):new Material({
      color: isVolume?new T.Color('#66d9d4')
        :isPortalVolume?new T.Color(piece.color==='#ffffff'?'#52edda':piece.color)
        :isSkyZoneVolume?new T.Color(piece.skyZone.skyColor||'#8855aa')
        :new T.Color(materialColors[piece.material]).multiply(new T.Color(piece.color)),
      side: (piece.terrain||piece.freeMesh)?T.DoubleSide:T.FrontSide,
      transparent: isVolume||isPortalVolume||isSkyZoneVolume||!piece.solid||glass,
      opacity: isVolume?.35:isPortalVolume?(piece.solid?.62:.42):isSkyZoneVolume?.10:piece.solid?(glass?.55:1):.40,
      ...(isSkyZoneVolume||isPortalVolume&&!piece.solid?{depthWrite:false}:{}),
      ...(isPortalVolume&&'emissive' in Material.prototype?{emissive:new T.Color('#147a8c'),emissiveIntensity:.35}:{}),
    });
    if(map.arenaBase&&!piece.texture){
      const original=previewArena.mapMaterial(piece.material,7);
      material.color.set(piece.color);
      material.map=original.map;
      material.opacity=piece.solid?original.opacity:.40;
      material.transparent=!piece.solid||original.transparent;
    }
    const textureEntry=piece.texture?mapTextures.acquire(piece.texture,material):null;
    if(textureEntry)material.color.set(piece.color);
    const normalEntry=piece.normalMap?mapTextures.acquire(piece.normalMap,material,'normalMap'):null;
    if(normalEntry)material.normalScale.setScalar(piece.normalStrength);
    if(piece.surfaceMaterial&&!piece.lamp)applySurfaceMaterial(material,piece.surfaceMaterial);
    if(piece.lamp?.hidden){material.wireframe=true;material.transparent=true;material.opacity=.4;}
    if(piece.terrain){
      if(piece.terrain.projection==='regolith')material.flatShading=false;
      applyTerrainProjection(material,piece);
    }else if(piece.freeMesh){
      material.flatShading=false;
      applyFreeMeshTriplanar(material,piece);
    }
    const generationStarted=piece.terrain?performance.now():0;
    const geometry=piece.terrain?terrainGeometry(piece):
      piece.freeMesh?freeMeshGeometry(piece.freeMesh):
      piece.excavation?.profile==='gallery'?createExcavation(piece).geometry.scale(1/piece.w,1/piece.h,1/piece.d):
      piece.primitive==='ramp'?rampGeometry(piece.w,piece.h,piece.d).scale(1/piece.w,1/piece.h,1/piece.d):
      piece.primitive==='arch'?archGeometry(piece.w,piece.h,piece.d).scale(1/piece.w,1/piece.h,1/piece.d):
      piece.primitive==='stairs'?stairsGeometry(piece.w,piece.h,piece.d).scale(1/piece.w,1/piece.h,1/piece.d):
      piece.primitive==='vault'?vaultGeometry(piece.w,piece.h,piece.d).scale(1/piece.w,1/piece.h,1/piece.d):
      piece.primitive&&piece.primitive!=='box'?decorPrimitiveGeometry(piece.primitive,piece.w,piece.h,piece.d):
      (piece.texture||piece.normalMap||piece.worldUv||map.arenaBase)?tiledBox(piece.w,piece.h,piece.d).scale(1/piece.w,1/piece.h,1/piece.d):sharedBox;
    if(geometry!==sharedBox&&!piece.terrain&&!piece.freeMesh&&!piece.excavation&&piece.worldUv){geometry.scale(piece.w,piece.h,piece.d);applyWorldUVs(geometry,piece);geometry.scale(1/piece.w,1/piece.h,1/piece.d);}
    if(geometry!==sharedBox&&!piece.freeMesh)transformUVs(geometry,piece);
    const mesh = new T.Mesh(geometry, material);
    mesh.userData.mapIndex=group.children.length;
    mesh.userData.textureEntry=textureEntry;mesh.userData.normalEntry=normalEntry;
    if(isPortalVolume||isSkyZoneVolume){
      const outlineColor=isPortalVolume?'#66f2ff':(piece.skyZone.skyColor||'#b588ff');
      const portalOutline=new T.LineSegments(generatorPreviewBoxEdges,new T.LineBasicMaterial({color:outlineColor,transparent:true,opacity:isPortalVolume?.80:.58}));
      mesh.add(portalOutline);
      mesh.userData.portalOutline=portalOutline;
    }
    if(piece.terrain){
      mesh.userData.generationMs=performance.now()-generationStarted;
      const vegetation=terrainVegetation(piece);
      if(vegetation){mesh.add(vegetation);mesh.userData.vegetation=vegetation;}
    }
    group.add(mesh);
    placeMesh(mesh, piece);
  }
  applyPieceVisibility();
  mapTextures.prune();
  collectMeshStats();
  spawn.position.set(map.spawn.x, map.spawn.y+spawnOffset, map.spawn.z);
  spawn.rotation.y=T.MathUtils.degToRad(map.spawn.yaw);
  refreshDiagnostics();
  updateSceneSelection();
}

// Renvoie la pièce active dans le modèle éditable.
function current() { return map.pieces[selected]; }

// Annonce le résultat d’une action dans la zone de statut.
function notice(message) { $('editor-note').textContent = message; }

// Prend une photo du modèle avant une action pour Ctrl+Z.
function remember() {
  if (undoStack.length >= 35) undoStack.shift();
  undoStack.push({ map: structuredClone(map), selected, pieceViewIds:[...pieceViewIds] });
  redoStack.length = 0;
  syncHistoryButtons();
}

// Enregistre le brouillon local et la carte active, avec retour visuel immédiat.
let saveGeneration=0,saveResetTimer=null;
function flashSaveButton(ok){
  const btn=$('save-map');
  if(!btn)return;
  clearTimeout(saveResetTimer);
  btn.textContent=ok?'✓ Enregistré':'! Erreur';
  btn.classList.toggle('active',ok);
  saveResetTimer=setTimeout(()=>{
    btn.textContent='Enregistrer';
    btn.classList.remove('active');
  },1400);
}
async function saveMapNow({showNotice=false}={}){
  const generation=++saveGeneration;
  try{
    const serialized=JSON.stringify(parseMap(map));
    if(worldEditor.active)await worldEditor.saveDraft(map);
    else{
      await writeLocalMap(draftKey,serialized);
      await writeLocalMap(storageKey,serialized);
    }
    if(generation===saveGeneration){
      $('draft-status').textContent='Carte enregistrée sur cet appareil';
      flashSaveButton(true);
      if(showNotice)notice('Map enregistrée sur cet appareil.');
    }
    return true;
  }catch(error){
    if(generation===saveGeneration){
      $('draft-status').textContent='Sauvegarde locale indisponible. Exporte le JSON pour garder la carte.';
      flashSaveButton(false);
      if(showNotice)notice(error?.message||'Impossible d’enregistrer la map localement.');
    }
    return false;
  }
}
async function pendingSave() {
  const generation=++saveGeneration;
  try {
    const serialized=JSON.stringify(map);
    if(worldEditor.active)await worldEditor.saveDraft(map);
    else{
      await writeLocalMap(draftKey,serialized);
      await writeLocalMap(storageKey,serialized);
    }
    if(generation===saveGeneration)$('draft-status').textContent = 'Brouillon sauvegardé sur cet appareil';
    return true;
  } catch {
    if(generation===saveGeneration)$('draft-status').textContent = 'Sauvegarde locale indisponible. Exporte le JSON pour garder la carte.';
    return false;
  }
}
if($('save-map'))$('save-map').onclick=()=>saveMapNow({showNotice:true});
document.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='s'){
    event.preventDefault();
    saveMapNow({showNotice:true});
  }
});

$('model-texture-scale').onchange=event=>{
  const piece=current();
  if(!piece?.model)return;
  const mode=event.target.value;
  const targets=multiSelection.size?[...multiSelection].map(index=>map.pieces[index]).filter(part=>part?.model):[piece];
  if(targets.every(target=>(target.modelTextureScale??'')===mode))return;
  remember();
  for(const target of targets){
    if(mode)target.modelTextureScale=mode;
    else delete target.modelTextureScale;
  }
  sync();
};
$('model-asset-edit-link').onclick=async event=>{
  event.preventDefault();
  const href=new URL(event.currentTarget.href),piece=current(),index=selected;
  if(!piece?.model||!await pendingSave())return;
  const params=new URLSearchParams(location.search);
  if(worldEditor.active){href.searchParams.set('project','1');href.searchParams.set('card',params.get('card'));}
  try{
    sessionStorage.setItem(modelEditKey,JSON.stringify({index,piece}));
    location.href=href.href;
  }catch{
    event.preventDefault();
    notice('Impossible de préparer le retour à la carte.');
  }
};

async function applyEditedEntity(){
  if(editorParams.get('applyEntity')!=='1')return;
  const cleanUrl=new URL(location.href);
  cleanUrl.searchParams.delete('applyEntity');
  history.replaceState(null,'',cleanUrl);
  let edit;
  try{
    const raw=await readLocalMap(entityEditKey);
    if(!raw)return;
    edit=JSON.parse(raw);
    await writeLocalMap(entityEditKey,'').catch(()=>{});
  }catch(error){
    notice('Impossible de relire l’entité modifiée : '+(error?.message||'erreur de stockage.'));
    return;
  }
  const sculpt=normalizeSculpt(edit?.sculpt);
  if(!sculpt){
    notice('L’entité modifiée est invalide.');
    return;
  }
  const list=map.entities;
  if(!Array.isArray(list)||!list.length){
    notice('Aucune entité trouvée sur cette carte.');
    return;
  }
  let index=list.findIndex(e=>edit.entityId!=null&&e.id===edit.entityId);
  if(index<0&&Number.isInteger(edit.entityIndex)&&list[edit.entityIndex])index=edit.entityIndex;
  if(index<0){
    notice('L’entité d’origine est introuvable sur cette carte.');
    return;
  }
  const target=list[index];
  remember();
  const next={
    ...target,
    sculpt,
    ...(typeof edit.name==='string'&&edit.name.trim()?{name:edit.name.trim().slice(0,36)}:{}),
  };
  list[index]=next;
  map=parseMap(map);
  selected=-1;
  sync();
  window.setInspectorTab('entities');
  entityEditor.select(map.entities[index].id);
  attachGizmo();
  notice(`Entité « ${map.entities[index].name} » mise à jour sur la carte.`);
}

function applyEditedModel(){
  const editedModelId=editorParams.get('applyModel');
  if(!editedModelId)return;
  const cleanUrl=new URL(location.href);
  cleanUrl.searchParams.delete('applyModel');
  history.replaceState(null,'',cleanUrl);
  let edit;
  try{
    edit=JSON.parse(sessionStorage.getItem(modelEditKey));
    sessionStorage.removeItem(modelEditKey);
  }catch{return;}
  const piece=map.pieces[edit?.index];
  const model=modelPack.models.find(model=>model.id===editedModelId&&model.parts.length);
  const expected=piece?.model;
  const matches=model&&expected&&(model.id===expected.id||model.id===edit?.workingModelId||
    (expected.id==='custom-model-game-'+expected.assetId&&model.assetId===expected.assetId));
  const before=matches&&edit?.piece?parseMap({format:map.format,version:map.version,worldSize:map.worldSize,pieces:[edit.piece]}).pieces[0]:null;
  if(!before||JSON.stringify(piece)!==JSON.stringify(before)){
    notice('La pièce ou le modèle a changé avant le retour à la carte.');
    return;
  }
  selected=edit.index;
  const oldSize=modelDimensions(piece.model),newSize=modelDimensions(model);
  const resize=(length,from,to,max)=>T.MathUtils.clamp(length*to/Math.max(from,.001),.05,max);
  const dimensions={w:resize(piece.w,oldSize.x,newSize.x,maxObjectSize),
    h:resize(piece.h,oldSize.y,newSize.y,256),d:resize(piece.d,oldSize.z,newSize.z,maxObjectSize)};
  const replacement=makePiece({...piece,...dimensions,
    model:{...piece.model,id:model.id,parts:model.parts,hitbox:model.hitbox,partCollisions:model.partCollisions===true}});
  if(JSON.stringify(replacement)!==JSON.stringify(piece)){
    remember();
    map.pieces[selected]=replacement;
  }
  notice('Géométrie appliquée à « '+piece.name+' ». Ctrl Z pour annuler.');
}

// Recherche insensible aux accents et à la casse.
const searchName = name => name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
// Filtre les pièces tout en conservant leurs index dans la carte.
function updatePieceList() {
  const query=searchName($('piece-search').value.trim());
  // Keep the original map index in each option so filtering never selects a different piece.
  const matches=[];
  map.pieces.forEach((piece,index)=>{
    const kind=piece.model?(piece.model.kind==='prop'?' · Objet saisissable':' · Structure'):'';
    if(searchName(piece.name+' '+kind).includes(query)){
      const visibility=!isPieceVisible(index)?' · Masquée':isPieceGhosted(index)?' · Transparente':'';
      matches.push(new Option(piece.name+kind+visibility,index,false,index===selected));
    }
  });
  $('pieces').replaceChildren(...matches);
  $('pieces').value=String(selected);
  if(!matches.length)$('pieces').append(new Option('Aucune pièce trouvée','',false,false));
  if(!matches.length)$('pieces').options[0].disabled=true;
  $('count').textContent=query?matches.length+' sur '+map.pieces.length:map.pieces.length+' / '+maxPieces;
}

// Rafraîchit les champs compatibles avec la pièce sélectionnée.
function stageInspector(p){
  const panel=$('stage');panel.replaceChildren();
  if(!plainBlock(p)){panel.textContent='Choisis un bloc simple pour créer une navette ou une zone de message.';return;}
  const solid=p.solid!==false,key=solid?'shuttle':'caption';
  if(solid&&(p.pitch||p.roll)){panel.textContent='Remets le tangage et le roulis à zéro pour créer une navette.';return;}
  const defaults=solid?{x:0,y:2,z:0,seconds:5,pause:1}:{text:'Ne te retourne pas.',duration:4,phase:'enter',once:false};
  const data=p[key]??defaults;
  function change(next){
    remember();delete p.shuttle;delete p.caption;
    if(next)Object.assign(p,normalizeStage({...p,[key]:next}));
    sync();
  }
  function field(title,k,type,min,max){
    const label=document.createElement('label'),el=document.createElement('input');
    label.textContent=title;el.type=type;el.id='stage-'+k;
    if(type==='checkbox')el.checked=k==='active'?Boolean(p[key]):k==='phase'?data.phase==='exit':data[k];
    else {el.value=data[k];if(type==='number')Object.assign(el,{min,max,step:'any'});else el.maxLength=120;}
    el.onchange=()=>{
      if(k==='active')return change(el.checked?defaults:null);
      if(!el.checkValidity()){el.reportValidity();return;}
      const value=type==='number'?el.valueAsNumber:type==='checkbox'?(k==='phase'?(el.checked?'exit':'enter'):el.checked):el.value;
      change({...data,[k]:value});
    };
    label.append(el);panel.append(label);
  }
  field(solid?'Plateforme mobile':'Zone invisible • message au joueur','active','checkbox');
  const help=document.createElement('p');panel.append(help);
  help.textContent=solid?'Trajet aller-retour en mètres. Vitesse limitée à 3 m/s. Désactive la collision pour créer une zone de message.':'Le volume disparaît en jeu. Le message suit le regard du joueur.';
  if(!p[key])return;
  if(solid){
    for(const a of ['x','y','z'])field('Décalage '+a.toUpperCase(),a,'number',-100,100);
    field('Aller (s)','seconds','number',1,180);field('Arrêt à chaque extrémité (s)','pause','number',0,60);
  }else{
    field('Message','text','text');field('Durée (s)','duration','number',1,30);
    field('À la sortie au lieu de l’entrée','phase','checkbox');field('Une seule fois','once','checkbox');
  }
}
function updateInspector() {
  stageInspector(current());
  updatePieceList();
  const visibilitySelection=selectedPieceIndices();
  const showSelection=visibilitySelection.length>0&&visibilitySelection.every(index=>!isPieceVisible(index));
  const hideButton=$('hide-selection');
  hideButton.disabled=!visibilitySelection.length;
  hideButton.textContent=showSelection?'Afficher':'Masquer';
  hideButton.title=hideButton.textContent+' la sélection dans la vue 3D et le plan';
  $('isolate-selection').disabled=!visibilitySelection.length;
  const ghostButton=$('ghost-selection');
  const allGhosted=visibilitySelection.length>0&&visibilitySelection.every(isPieceGhosted);
  ghostButton.disabled=!visibilitySelection.length;
  ghostButton.setAttribute('aria-pressed',String(allGhosted));
  ghostButton.textContent=allGhosted?'Rendu normal':'Transparence';
  $('show-all-pieces').disabled=!piecesIsolated&&pieceViewIds.every((_,index)=>isPieceVisible(index)&&!isPieceGhosted(index));
  const piece = current();
  $('piece-inspector').hidden=!piece;
  $('selection-help').hidden=Boolean(piece)||selected===spawnSelection;
  $('focus-piece').disabled=!piece;
  $('selection-title').textContent = piece
    ?piece.name+(piece.model?(piece.model.kind==='prop'?' · Objet saisissable':' · Structure'):'')
    :selected===spawnSelection?'Point de départ':'Aucune pièce sélectionnée';
  const isGrabProp=piece?.model?.kind==='prop';
  $('model-object-controls').hidden=!isGrabProp;
  $('model-structure-note').hidden=!piece?.model||piece.model.kind!=='structure';
  const assetEditLink=$('model-asset-edit-link');
  const source=piece?.model;
  assetEditLink.hidden=!source;
  $('model-texture-scale-field').hidden=!source;
  $('model-texture-scale').value=piece?.modelTextureScale??'';
  if(source){
    const library=modelLibrary.find(model=>model.id===source.id);
    const sameGeometry=library&&JSON.stringify(library.parts)===JSON.stringify(source.parts);
    const asset=source.assetId;
    const builtin=asset&&source.id==='custom-model-game-'+asset;
    const target=sameGeometry?(builtin?{asset}:{model:source.id}):{instance:'1'};
    const params=new URLSearchParams({...target,from:'cards'});
    const activeExercise=new URLSearchParams(location.search).get('exercise');
    if(activeExercise)params.set('exercise',activeExercise);
    assetEditLink.href='./model-editor.html?'+params;
  }
  if(isGrabProp){
    $('model-grabbable').checked=piece.model.properties?.grabbable!==false;
    $('model-frozen').checked=piece.model.properties?.frozen===true;
    $('model-collidable').checked=piece.model.properties?.collidable!==false;
    $('model-support-held').checked=piece.model.properties?.supportWhileHeld===true;
  }
  for (const key of fields) {
    const input = $('p-' + key);
    input.disabled = !piece;
    if (key === 'solid') input.checked = piece?.solid ?? false;
    else input.value = piece?.[key] ?? (key === 'color' ? '#ffffff' : '');
  }
  const excavation=canExcavate(piece)&&piece.excavation;
  $('transit-effect-control').hidden=!canExcavate(piece)||Boolean(excavation)||Boolean(piece.sceneryId&&piece.sceneryId!=='transit-field');
  $('transit-effect').checked=piece?.sceneryId==='transit-field';
  const sz=piece?.skyZone??null;
  $('sky-zone-enabled').checked=Boolean(sz);
  $('sky-zone-label').value=sz?.label??'';
  $('sky-zone-sky').value=sz?.skyColor??'#4a0305';
  $('sky-zone-fog').value=sz?.fogColor??sz?.skyColor??'#3b0406';
  $('sky-zone-near').value=Number.isFinite(sz?.fogNear)?sz.fogNear:'';
  $('sky-zone-far').value=Number.isFinite(sz?.fogFar)?sz.fogFar:'';
  $('sky-zone-sun').value=Number.isFinite(sz?.sunPower)?sz.sunPower:'';
  $('sky-zone-ambient').value=Number.isFinite(sz?.ambientPower)?sz.ambientPower:'';
  $('sky-zone-fade').value=Number.isFinite(sz?.fadeSeconds)?sz.fadeSeconds:1.2;
  for(const id of ['sky-zone-label','sky-zone-sky','sky-zone-fog','sky-zone-near','sky-zone-far','sky-zone-sun','sky-zone-ambient','sky-zone-fade'])$(id).disabled=!piece||!sz;
  $('sky-zone-enabled').disabled=!piece;
  if(sz&&$('sky-zone-controls'))$('sky-zone-controls').open=true;
  portalEditor?.refresh();
  $('excavation-controls').hidden=!canExcavate(piece);
  $('excavation-enabled').checked=Boolean(excavation);
  $('excavation-fields').hidden=!excavation;
  const excavationValues={...normalizeExcavation({profile:'gallery'}),...excavation};
  $('excavation-profile').value=excavation?.profile??'';
  for(const key of excavationFields)$('excavation-'+key).value=excavationValues[key];
  for(const key of ['openingWidth','openingHeight','entryDepth'])$('excavation-'+key).closest('label').hidden=excavation?.profile!=='gallery';
  for (const id of ['rotate', 'duplicate', 'texture-file', 'surface', 'spawn-here']) $(id).disabled = !piece;
  $('delete').disabled = !piece;
  $('delete').title=piece?.model
    ?'Retirer cet exemplaire de la carte (le modèle restera dans la bibliothèque)'
    :'Supprimer cette pièce de la carte';
  $('delete').firstChild.textContent=piece?.model?'Retirer ':'Supprimer ';
  $('texture-clear').disabled = !piece?.texture;
  $('texture-paint').disabled = !piece||Boolean(piece.model);
  $('surface-relief').hidden=!piece||Boolean(piece.water||piece.lamp);
  $('surface-material-editor').hidden=!piece||Boolean(piece.model||piece.water||piece.lamp);
  const canGenerateNormal=selectedPieces().some(p=>!p.water&&!p.lamp&&(p.texture||map.arenaBase||p.model?.parts?.some(part=>part.texture)));
  $('normal-from-texture').disabled=!canGenerateNormal;
  const normalStrength=T.MathUtils.clamp(Number.isFinite(piece?.normalStrength)?piece.normalStrength:1,0,maxNormalStrength);
  const normalPreview=$('normal-map-preview');
  normalPreview.src=piece?.normalMap||'';
  normalPreview.hidden=!piece?.normalMap;
  $('normal-map-edit').disabled=!reliefTargets().length;
  $('normal-map-remove').disabled=$('normal-map-strength').disabled=$('normal-map-strength-num').disabled=!piece?.normalMap;
  $('normal-map-strength').value=normalStrength;
  $('normal-map-strength-num').value=normalStrength;
  $('flight-controls').hidden=!piece||piece.solid||Boolean(piece.terrain)||piece.model?.kind==='prop';
  for(const [key,initial] of Object.entries(flightDefaults))$('flight-'+key).value=piece?.flight?.[key]??initial;
  const meshStats=pieceMeshStats[selected],statsOutput=$('selection-mesh-stats');
  statsOutput.hidden=!meshStats;
  if(meshStats)statsOutput.textContent=formatMeshStats(meshStats);
  const terrain=piece?.terrain;
  const freeMesh=piece?.freeMesh;
  $('terrain-grassTexture-paint').disabled = !terrain;
  for(const key of uvFields){const input=$('p-'+key);input.disabled=!piece||Boolean(piece?.model);input.value=piece?.[key]??(key==='uvScale'?1:0);}
  $('p-worldUv').disabled=!piece||Boolean(piece?.model)||Boolean(terrain)||Boolean(freeMesh);$('p-worldUv').checked=Boolean(piece?.worldUv);
  $('uv-reset').disabled=!piece||Boolean(piece?.model);
  $('terrain-controls').hidden=!terrain&&!freeMesh;
  $('terrain-props').hidden=$('terrain-texture-density-fields').hidden=!terrain;
  $('texture-scale-label').hidden=Boolean(terrain);
  if($('terrain-to-freemesh'))$('terrain-to-freemesh').hidden=!terrain;
  if($('terrain-refine-mesh'))$('terrain-refine-mesh').hidden=!terrain;
  if($('dyntopo-fields'))$('dyntopo-fields').hidden=!freeMesh;
  if($('terrain-controls'))$('terrain-controls').dataset.freeMesh=freeMesh?'1':'';
  if(freeMesh){
    if($('brush-dyntopo'))$('brush-dyntopo').checked=freeMesh.dyntopo!==false;
    if($('brush-dyntopo-edge'))$('brush-dyntopo-edge').value=freeMesh.maxEdge??1.5;
    if($('freemesh-stats'))$('freemesh-stats').textContent=`${(freeMesh.positions.length/3).toLocaleString('fr-FR')} sommets · ${(freeMesh.indices.length/3).toLocaleString('fr-FR')} triangles`;
    $('terrain-controls').open=true;
  }
  if(terrain){
    $('terrain-diggable').checked=Boolean(terrain.diggable);
    const dig=terrainDigSettings(terrain);
    for(const key of Object.keys(terrainDigFields)){
      const input=$('terrain-dig-'+key);
      input.disabled=!terrain.diggable;input.value=dig[key];
    }
    $('terrain-dig-reset').disabled=!terrain.diggable;
    $('terrain-dig-reset').value=terrain.digResetSeconds??60;
    $('terrain-ore').disabled=!terrain.diggable;
    $('terrain-ore').value=terrain.ore??'';
    $('terrain-ore-yield').disabled=!terrain.ore;
    $('terrain-ore-yield').value=terrain.oreYield??6;
    $('terrain-triangulation').value=terrain.triangulation??'regular';
    $('terrain-projection').value=terrain.projection??'flat';
    if($('terrain-no-stretch'))$('terrain-no-stretch').checked=terrain.projection==='triplanar'||terrain.projection==='regolith';
    const isRegolith=terrain.projection==='regolith';
    $('terrain-regolith-fields').hidden=!isRegolith;
    for(const [key,def] of [['scale2',.39],['scale3',.14],['blend',.26],['contrast',.43],['veinScale',.073],['tintNoise',.28]]){
      $('regolith-'+key).value=terrain.regolith?.[key]??def;
    }
    $('regolith-tintColor').value=terrain.regolith?.tintColor??'#8f8048';
    for(const key of terrainFields)$('terrain-'+key).value=terrain[key]??0;
    const reliefArea=terrain.reliefArea??defaultReliefArea(piece);
    $('terrain-relief-local').checked=Boolean(terrain.reliefArea);
    $('terrain-relief-fields').hidden=!terrain.reliefArea;
    for(const key of ['x','z','radius','blend'])$('terrain-relief-'+key).value=reliefArea[key];
    const generationMs=group.children[selected]?.userData.generationMs;
    $('terrain-generation-stats').textContent=Number.isFinite(generationMs)
      ?'Calcul du relief · '+generationMs.toFixed(1)+' ms · '+((terrain.detail+1)**2).toLocaleString('fr-FR')+' sommets. Collision par champ de hauteur.':'';
    const area=piece.w*piece.d,triangles=2*terrain.detail**2;
    const total=group.children[selected]?.geometry.index.count/3||triangles;
    const format=new Intl.NumberFormat('fr-FR',{maximumSignificantDigits:6});
    $('terrain-cell-size').textContent=format.format(piece.w/terrain.detail)+' × '+format.format(piece.d/terrain.detail)+
      ' m de pas moyen · '+format.format(total)+' triangles au total · '+format.format(triangles/area)+' triangles/m² au sol';
    $('terrain-texture-effective').textContent=format.format(terrain.textureDensity/(piece.uvScale??1)**2)+' motifs/m² à l’écran avec l’échelle enregistrée';
    renderTerrainRules(piece);
    const neighbor=$('terrain-neighbor'),previous=neighbor.value;
    const options=map.pieces.flatMap((other,index)=>terrainSeam(piece,other)?[new Option(other.name,String(index))]:[]);
    neighbor.replaceChildren(...(options.length?options:[new Option('Aucun bord à moins de 25 cm','')]));
    if(options.some(option=>option.value===previous))neighbor.value=previous;
    neighbor.disabled=$('terrain-stitch').disabled=!options.length;
    $('p-pitch').disabled=$('p-roll').disabled=true;
  }
  $('rotate').disabled=!piece;
  $('rotate').textContent=terrain?'Tourner +90°':'Tourner +45°';
  $('p-yaw').step=terrain?'90':'1';
  $('surface').value = '';
  syncHistoryButtons();
  const tab=document.querySelector('#scene-sidebar').dataset.tab;
  const selectedEntity=tab==='entities'?entityEditor?.getSelected?.():null;
  $('active-selection').textContent=piece?piece.name:(selectedEntity?selectedEntity.name:'Aucune sélection');
  if(tab==='props'&&!terrain||['behavior','material','textures','uv'].includes(tab)&&!piece)window.setInspectorTab('object');
  const isSurface=Boolean(terrain||freeMesh);
  if(tab==='terrain'&&!isSurface||tab==='water'&&isSurface)window.setInspectorTab('surface');
  for(const key of ['behavior','material','textures','uv']){
    const btn=document.querySelector(`.inspector-tab[data-tab="${key}"]`);
    if(btn)btn.disabled=!piece;
  }
  document.querySelector('.inspector-tab[data-tab="props"]').hidden=!terrain;
  waterEditor.refresh();
  surfaceMaterialEditor.refresh();
  audioEditor.refresh();
  trafficEditor.refresh();
  entityEditor.refresh();
  const lamp=piece?.lamp;
  const list=$('light-list');
  const options=[new Option('Choisir un luminaire',''),...map.pieces.flatMap((part,index)=>
    part.lamp?[new Option(part.name+' · X '+part.x.toFixed(1)+' / Y '+part.y.toFixed(1)+' / Z '+part.z.toFixed(1),String(index))]:[])];
  list.replaceChildren(...options);list.value=lamp?String(selected):'';
  $('light-convert').disabled=!piece||Boolean(lamp)||Boolean(piece.model||piece.terrain);
  $('light-remove').disabled=!lamp;
  $('light-hitboxes').checked=$('debug-hitboxes').checked;
  $('light-fields').hidden=!lamp;
  if(lamp){
    const isSpot=lamp.kind==='spot';
    for(const el of $('light-fields').querySelectorAll('[data-spot-only]'))el.hidden=!isSpot;
    if($('light-omni-note'))$('light-omni-note').hidden=isSpot;
    for(const field of $('light-fields').querySelectorAll('[data-lamp]')){
      const key=field.dataset.lamp;
      if(field.type==='checkbox')field.checked=key==='enabled'?lamp.enabled!==false:Boolean(lamp[key]);
      else if(key==='decay')field.value=String(lamp.decay??2);
      else field.value=lamp[key]??(key==='angle'?36:key==='dispersion'?35:'');
    }
    for(const field of $('light-fields').querySelectorAll('[data-lamp-transform]'))field.value=piece[field.dataset.lampTransform];
  }
  generatorEditor?.syncSelection?.();
}

function applyEnvironmentPreview(){
  const show=Boolean(map.arenaBase||map.environment||$('environment-fog-preview').checked);
  const work=$('work-light').checked,power=$('work-light-power').valueAsNumber;
  const factor=work?(Number.isFinite(power)?power:1):0.35;
  ambient.intensity=2.6*factor;sun.intensity=1.8*factor;
  sun.visible=ambient.visible=!show||work;
  for(const light of previewArena.lighting)light.visible=show&&!work;
  const {sunDisk}=previewArena;
  sunDisk.visible=show&&!work&&(map.environment?.sunPower??3)>0&&(map.environment?.elevation??50)>0;
  const previewFog=show&&$('environment-fog-preview').checked&&Boolean(referenceScene.fog);
  scene.background=show?previewArena.backgroundForFog(previewFog):neutralBackground;
  scene.backgroundRotation.copy(referenceScene.backgroundRotation);
  scene.fog=previewFog?referenceScene.fog:null;
  scene.environment=show||map.pieces.some(piece=>piece.water||piece.surfaceMaterial||piece.model?.parts.some(part=>part.surfaceMaterial))
    ?referenceScene.environment:null;
  scene.environmentIntensity=referenceScene.environmentIntensity;
  scene.environmentRotation.copy(referenceScene.environmentRotation);
  scene.userData.labSun=referenceScene.userData.labSun;
  scene.userData.labSunDisk=previewArena.sunDisk;
  queueRender();
}
function refreshEnvironment(){
  const config=map.environment??null;
  const values=config??environmentPreset(0);
  for(const field of environmentFields){
    const value=values[field.dataset.env];
    if(field.dataset.env==='skyTint')field.disabled=values.sky==='color';
    if(field.dataset.env==='skyColor')field.disabled=values.sky!=='color';
    if(field.type==='checkbox')field.checked=value;
    else field.value=value;
  }
  const horrorValues=config?.horror??defaultHorrorEnvironment;
  const horrorOn=Boolean(config?.horror?.enabled);
  for(const field of horrorFields){
    const key=field.dataset.horror;
    const value=horrorValues[key]??defaultHorrorEnvironment[key];
    field.disabled=key!=='enabled'&&!horrorOn;
    if(field.type==='checkbox')field.checked=Boolean(value);
    else field.value=value;
  }
  environmentStatus.textContent=config?(config.skyImage?'Panorama intégré au JSON de la carte.':'Ambiance enregistrée dans la carte.'):'La carte utilise les réglages d’ambiance du jeu.';
  previewArena.setEnvironment(config,applyEnvironmentPreview);
  applyEnvironmentPreview();
}
function changeEnvironment(values){
  const environment=normalizeEnvironment(values);
  remember();
  if(environment)map.environment=environment;
  else delete map.environment;
  refreshEnvironment();
  pendingSave();
}
const presetsField=environmentFields.find(field=>field.dataset.env==='preset');
presetsField.replaceChildren(...environmentPresets.map((name,index)=>new Option(name,index)));
for(const field of environmentFields)field.onchange=()=>{
  const key=field.dataset.env;
  if(key==='preset'){changeEnvironment(environmentPreset(Number(field.value)));return;}
  const current=map.environment??environmentPreset(0);
  if(key==='sky'&&field.value==='image'&&!current.skyImage){
    field.value=current.sky;environmentStatus.textContent='Importe d’abord une image panoramique 360°.';return;
  }
  const value=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
  changeEnvironment({...current,[key]:value});
};
for(const field of horrorFields)field.onchange=()=>{
  const key=field.dataset.horror;
  const current=map.environment??environmentPreset(0);
  const value=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
  const nextHorror={...defaultHorrorEnvironment,...(current.horror??{}),[key]:value};
  changeEnvironment({...current,horror:nextHorror});
};
$('environment-reset').onclick=()=>changeEnvironment(null);
$('environment-aim-sun').onclick=()=>{
  const light=map.environment??environmentPreset(0);
  if(!light.sunPower){environmentStatus.textContent='Augmente l’intensité du soleil pour le voir.';return;}
  const direction=previewArena.sunDirection();
  controls.target.copy(camera.position).addScaledVector(direction,8);
  controls.update();queueRender();
};
$('environment-fog-preview').onchange=applyEnvironmentPreview;
$('work-light').onchange=$('work-light-power').oninput=()=>{
  mapViewSettings?.setState({
    workLight:$('work-light').checked,
    workLightPower:$('work-light-power').valueAsNumber,
  },{silent:true});
  applyEnvironmentPreview();
};
$('light-list').onchange=event=>{
  if(event.target.value==='')return;
  setTool('move');choose(Number(event.target.value));
};
$('light-convert').onclick=()=>{
  const piece=current();
  if(!piece||piece.model||piece.terrain||piece.lamp)return;
  remember();
  piece.lamp={color:piece.color,power:52,range:8,permanent:true};
  map=parseMap(map);sync();
};
$('light-remove').onclick=()=>{if(current()?.lamp)removePiece();};
$('light-hitboxes').onchange=event=>{
  $('debug-hitboxes').checked=event.target.checked;refreshDiagnostics();
};
$('light-add').onclick=()=>{
  if(map.pieces.length>=maxPieces){notice('La carte a atteint sa limite de pièces.');return;}
  remember();
  const {x,y,z}=controls.target;
  map.pieces.push(makePiece({name:'Luminaire',x,y:y+1.8,z,w:.5,h:.13,d:.24,solid:false,color:'#fff4dc',
    lamp:{color:'#fff4dc',kind:'spot',angle:40,power:52,range:8,permanent:true},pitch:-65}));
  selected=map.pieces.length-1;multiSelection.clear();map=parseMap(map);sync();
};
for(const field of $('light-fields').querySelectorAll('input,select'))field.onchange=()=>{
  const piece=current();
  if(!piece?.lamp)return;
  const key=field.dataset.lamp;
  const value=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:key==='decay'?Number(field.value):field.value;
  if((field.type==='number'||key==='decay')&&!Number.isFinite(value))return;
  remember();
  if(field.dataset.lampTransform)piece[field.dataset.lampTransform]=value;
  else piece.lamp[key]=value;
  map=parseMap(map);sync();
};
$('environment-bloom-preview').onchange=queueRender;
$('environment-image').onchange=event=>{
  const field=event.currentTarget,file=field.files[0],editingMap=map;
  field.value='';
  if(!file)return;
  if(file.size>maxSkyFileBytes){
    environmentStatus.textContent='Image trop lourde. Choisis un panorama WebP, JPG ou PNG de 5 Mo maximum.';return;
  }
  const reader=new FileReader();
  reader.onload=()=>{
    if(map!==editingMap)return;
    const image=new Image();
    image.onload=()=>{
      if(map!==editingMap)return;
      if(image.width!==image.height*2){
        environmentStatus.textContent='Choisis une image 360° au format 2:1, par exemple 2048 × 1024.';return;
      }
      changeEnvironment({...map.environment??environmentPreset(0),sky:'image',skyImage:reader.result});
    };
    image.onerror=()=>{if(map===editingMap)environmentStatus.textContent='L’image ne peut pas être lue.';};
    image.src=reader.result;
  };
  reader.readAsDataURL(file);
};

// Réconcilie le modèle, la 3D, le plan, le formulaire et le brouillon.
function sync() {
  while(pieceViewIds.length<map.pieces.length){
    pieceViewIds.push({});
    setPieceVisibility(pieceViewIds.length-1,true);
  }
  $('map-name').value = map.name;
  if($('map-title')&&document.activeElement!==$('map-title'))$('map-title').value = map.name;
  $('map-world-size').value=map.worldSize??240;
  $('map-boundary').value=map.boundary?.diameter??0;
  $('map-ceiling').value=map.boundary?.ceiling??128;
  camera.far=Math.max(640,map.worldSize*2);camera.updateProjectionMatrix();
  controls.maxDistance=Math.max(580,map.worldSize*1.6);
  for (const key of ['x', 'y', 'z', 'yaw']) $('spawn-' + key).value = map.spawn[key];
  rebuildScene();
  updateInspector();
  paintPlan();
  queueRender();
  pendingSave();
}

// Change la sélection sans reconstruire tous les maillages.
function choose(index) {
  if(selected===index&&!multiSelection.size)return;
  multiSelection.clear();
  selected = index;
  editorTrace('sélection',{name:current()?.name,terrain:Boolean(current()?.terrain)});
  heldSnap=null;rejectedSnaps.clear();
  updateInspector();
  updateSceneSelection();
  paintPlan();
  queueRender();
}

// Ajoute et sélectionne une pièce dans la limite du format de carte.
function addPiece(piece) {
  if (map.pieces.length >= maxPieces) return notice('Limite de pièces atteinte.');
  remember();
  map.pieces.push(piece);
  multiSelection.clear();
  selected = map.pieces.length - 1;
  sync();
  notice(piece.name + ' ajouté à la map.');
}

generatorEditor=createDecorGeneratorEditor($('generator-dialog'),{
  groups:()=>map.generators??[],
  context:id=>map.pieces.filter(piece=>!id||piece.generatorId!==id),
  capacity:id=>maxPieces-map.pieces.filter(piece=>!id||piece.generatorId!==id).length,
  assets:()=>modelLibrary,
  asset:id=>modelPiece(modelLibrary.find(model=>model.id===id)??null),
  selection(){
    const piece=current();
    return piece&&!piece.water&&!piece.terrain&&!piece.flight&&!piece.excavation?piece:null;
  },
  selectionGroupPieces(){
    return selectedPieceIndices()
      .map(index=>map.pieces[index])
      .filter(piece=>piece&&!piece.water&&!piece.terrain&&!piece.flight&&!piece.excavation)
      .map(piece=>structuredClone(piece));
  },
  selectionGroup:()=>current()?.generatorId??null,
  initialZone(){
    const piece=current();
    if(piece)return {x:piece.x,z:piece.z,y:piece.y+piece.h/2,w:24,d:24};
    return {
      x:Math.round(controls.target.x*2)/2,
      z:Math.round(controls.target.z*2)/2,
      y:Math.max(0,Math.round(controls.target.y*4)/4),
      w:24,d:24,
    };
  },
  preview3D(pieces,zone){setGeneratorPreview(pieces,zone);},
  apply(id,request,preview){
    setGeneratorPreview(null);
    const generatorId=id??'gen-'+crypto.getRandomValues(new Uint32Array(2)).join('-');
    const generators=(map.generators??[]).filter(entry=>entry.id!==generatorId);
    generators.push({id:generatorId,...request});
    const pieces=map.pieces.filter(piece=>piece.generatorId!==generatorId);
    const viewIds=pieceViewIds.filter((_,index)=>map.pieces[index].generatorId!==generatorId);
    const added=preview.map(piece=>makePiece({...piece,generatorId}));
    const candidate={...map,generators,pieces:[...pieces,...added]};
    const parsed=parseMap(JSON.stringify(candidate));
    const validated=parsed.pieces.filter(piece=>piece.generatorId===generatorId);
    if(validated.length!==added.length)throw Error('Certains modules ne sont pas compatibles avec cette carte.');
    remember();
    map.generators=parsed.generators;
    map.pieces=[...pieces,...validated];
    pieceViewIds=viewIds;
    multiSelection.clear();
    if(validated.length>1&&validated.length<=12){
      for(let i=0;i<validated.length;i++)multiSelection.add(pieces.length+i);
    }
    selected=validated.length?pieces.length:-1;
    sync();
    notice(validated.length+(validated.length>1?' objets générés.':' objet généré.')+' Ctrl Z pour annuler.');
  },
  detach(id){
    setGeneratorPreview(null);
    remember();
    map.generators=map.generators.filter(entry=>entry.id!==id);
    if(!map.generators.length)delete map.generators;
    for(const piece of map.pieces)if(piece.generatorId===id)delete piece.generatorId;
    sync();
    notice('Le groupe a été détaché. Ses pièces restent dans la carte.');
  },
});

// Retire la pièce active et garde une sélection valide.
function removePiece() {
  if (!current()) return;
  const count=multiSelection.size||1,name=current().name;
  remember();
  const indices=new Set(selectedPieceIndices());
  map.pieces=map.pieces.filter((_,index)=>!indices.has(index));
  pieceViewIds=pieceViewIds.filter((_,index)=>!indices.has(index));
  multiSelection.clear();
  selected = Math.min(selected, map.pieces.length - 1);
  sync();
  notice(count>1?count+' pièces retirées.':name+' retiré de la map.');
}

// Crée une copie voisine avec les propriétés de la sélection.
function duplicatePiece() {
  const piece = current();
  if (!piece) return;
  const x = T.MathUtils.clamp(piece.x + piece.w + snapStep(), -120, 120);
  const copy=structuredClone(piece);
  delete copy.generatorId;
  addPiece({...copy,name:(piece.name+' bis').slice(0,36),x});
}

// Applique le raccourci de formulaire pour pivoter de 45° sur Y.
function rotatePiece() {
  const piece = current();
  if(!piece)return;
  remember();
  const before=piece.yaw;
  piece.yaw=(before+(piece.terrain?90:45))%360;
  editorTrace('rotation via le panneau',{name:piece.name,avant:before,après:piece.yaw});
  sync();
}

// Restaure la carte et la sélection de l’étape précédente.
function undo() {
  const last = undoStack.pop();
  if (!last) return;
  if (redoStack.length >= 35) redoStack.shift();
  redoStack.push({ map: structuredClone(map), selected, pieceViewIds:[...pieceViewIds] });
  map = last.map;
  pieceViewIds=last.pieceViewIds;
  multiSelection.clear();
  selected = last.selected;
  showGhost(null);
  sync();
  notice('Dernière modification annulée.');
}

// Rétablit l’étape annulée la plus récente.
function redo() {
  const next = redoStack.pop();
  if (!next) return;
  if (undoStack.length >= 35) undoStack.shift();
  undoStack.push({ map: structuredClone(map), selected, pieceViewIds:[...pieceViewIds] });
  map = next.map;
  pieceViewIds=next.pieceViewIds;
  multiSelection.clear();
  selected = next.selected;
  showGhost(null);
  sync();
  notice('Modification rétablie.');
}

// Synchronise le mode actif, les entrées, les poignées et l’aide affichée.
function updateToolHelp(){
  const tip=toolHelp[tool]??'';
  if(tool!=='model'||!selectedModel()){
    $('tool-help').textContent=tool==='water'?'Clique au fond du bassin pour placer une surface d’eau. Règle ensuite son volume dans Eau.':tip;
    return;
  }
  const piece=modelPiece();
  const format=value=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(value);
  $('tool-help').textContent='Dimensions initiales : '+[piece.w,piece.h,piece.d].map(format).join(' × ')+
    ' m (largeur × hauteur × profondeur). '+tip;
}
function setTool(next) {
  const prev = tool;
  if(tool!==next)editorTrace('changement d’outil',{ancien:tool,nouveau:next,name:current()?.name});
  if(tool==='wall'&&next!=='wall')clearWallTrace();
  tool = next;
  $('wall-trace-controls').hidden=next!=='wall';
  controls.mouseButtons.LEFT=null;
  if(next==='view'){
    setFreecam(true,true,true);
  }else if(prev==='view'&&freecamFromViewTool){
    setFreecam(false,false);
  }
  for (const button of toolButtons) button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  syncTransformToolButtons($('tool-rail'), tool);
for (const canvas of [screen, plan]) {
    canvas.dataset.tool = tool;
    canvas.removeAttribute('data-hit');
  }
  updateToolHelp();
  attachGizmo();
  if(next!=='sculpt')hideSculptRing();
  queueRender();
  showGhost(null);
}

// Cadre les pièces et le départ dans le plan et dans la caméra perspective.
function fitViews() {
  const bounds = new T.Box3();
  for(const mesh of visiblePieceMeshes)bounds.expandByObject(mesh);
  bounds.expandByPoint(spawn.position);
  const center = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3());
  planRange = {
    cx: center.x,
    cz: center.z,
    width: Math.max(size.x+5,Math.min(map.worldSize??240,500)),
    height: Math.max(size.z+5,Math.min(map.worldSize??240,500)),
  };
  scalePlan();
  const gridScale = Math.max(1, Math.ceil(Math.max(size.x, size.z) / 40));
  grid.scale.setScalar(gridScale);
  grid.position.set(Math.round(center.x / gridScale) * gridScale, -.035, Math.round(center.z / gridScale) * gridScale);

  const direction = camera.position.clone().sub(controls.target).normalize();
  const right = new T.Vector3().crossVectors(worldUp, direction).normalize();
  const up = new T.Vector3().crossVectors(direction, right);
  const slopeY = Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * .87;
  const slopeX = slopeY * camera.aspect;
  let distance = 6;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const corner = new T.Vector3(x, y, z).sub(center);
        const framing = Math.max(Math.abs(corner.dot(right)) / slopeX, Math.abs(corner.dot(up)) / slopeY);
        distance = Math.max(distance, framing + corner.dot(direction));
      }
    }
  }
  distance = Math.min(distance, controls.maxDistance);
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(direction, distance);
  controls.update();
  camera.updateMatrixWorld();
  paintPlan();
  queueRender();
}

// Remplace la carte courante en conservant une entrée d’annulation.
function loadMap(next, message) {
  generatorEditor?.close?.();
  dryCamera=null;waterEditor.resetPreview();
  $('debug-wire').checked=false;
  mapViewSettings?.setState({wireframe:false},{silent:true});
  remember();
  map = next;
  pieceViewIds=[];
  ghostedPieces=new WeakSet();
  pieceVisibilityOverrides=new WeakSet();
  piecesIsolated=false;
  heldSnap=null;rejectedSnaps.clear();
  multiSelection.clear();
  selected = -1;
  $('piece-search').value='';
  setTool('move');
  sync();
  fitViews();
  notice(message);
}

// Renvoie le pas de grille commun à la pose et à la translation.
function snapStep() { return Number($('snap').value); }

// Aligne un déplacement au sol sur le pas et les limites du monde.
function snapCoordinate(value) {
  const step = snapStep();
  const limit=(map.worldSize??240)/2;
  return T.MathUtils.clamp(Math.round(value / step) * step, -limit, limit);
}

// Les deux vues produisent un rayon dans le même monde 3D pour placer et déplacer les pièces.
// Construit un rayon 3D ou vertical depuis la vue où le pointeur agit.
function setEventRay(canvas, event) {
  if (canvas === plan) {
    const point = toWorld(event);
    raycaster.set(new T.Vector3(point.x, 80, point.z), new T.Vector3(0, -1, 0));
  } else {
    const rect = screen.getBoundingClientRect();
    camera.updateMatrixWorld();
    raycaster.setFromCamera({
      x: (event.clientX - rect.left) / rect.width * 2 - 1,
      y: 1 - (event.clientY - rect.top) / rect.height * 2,
    }, camera);
  }
}

// Intersecte le rayon avec le plan horizontal du geste courant.
function rayPlane(height) {
  horizontalPlane.constant = -height;
  return raycaster.ray.intersectPlane(horizontalPlane, new T.Vector3());
}

// Renvoie le premier point touché sur les pièces ou le relief de fond.
function pieceRoot(object){
  let node=object;
  while(node&&node.parent!==group)node=node.parent;
  return node?.parent===group?node:null;
}
function pointUnderPointer(canvas, event, floorOnly=false) {
  setEventRay(canvas, event);
  const objects=previewHill?.visible&&arenaBackdrop.visible?[...pickablePieces,previewHill]:pickablePieces;
  const hits=raycaster.intersectObjects(objects,true);
  if(!floorOnly&&canvas===plan&&$('scene-sidebar').dataset.tab==='lights'){
    const fixture=hits.find(hit=>map.pieces[pieceRoot(hit.object)?.userData.mapIndex]?.lamp);
    if(fixture)return {...fixture,object:pieceRoot(fixture.object)};
  }
  let skyZoneFallback=null;
  const isPickingMode=tool==='move'||transformModes.has(tool);
  for(const hit of hits){
    if(canvas===screen&&!mapSection.contains(hit.point))continue;
    if(canvas===plan&&(hit.object.name==='model-selection-volume'||hit.object.name==='portal-selection-volume'))continue;
    const isHill=hit.object===previewHill,root=isHill?previewHill:pieceRoot(hit.object);
    if(!root)continue;
    const pieceIndex=isHill?-1:group.children.indexOf(root);
    const piece=pieceIndex>=0?map.pieces[pieceIndex]:null;
    if(floorOnly){
      if(!hit.face||(!isHill&&!piece?.solid))continue;
      const normal=hit.face.normal.clone().applyNormalMatrix(normalMatrix.getNormalMatrix(hit.object.matrixWorld));
      if(normal.y<=.30)continue;
    }
    if(!isHill&&piece?.skyZone&&!piece.solid){
      if(!isPickingMode||pieceIndex!==selected){
        if(!skyZoneFallback)skyZoneFallback={...hit,object:root};
        continue;
      }
    }
    return {...hit,object:root};
  }
  return skyZoneFallback;
}

// Cherche une surface solide sous le futur point d’apparition.
function spawnOnTop(x, z, yaw, selectedMesh = null) {
  const surfaces=selectedMesh?[selectedMesh]:pickablePieces;
  let highest=0;
  for(const mesh of surfaces){
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
    const top=new T.Box3().copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld).max.y;
    highest=Math.max(highest,top);
  }
  const hasHill=previewHill?.visible&&arenaBackdrop.visible;
  if(hasHill)highest=Math.max(highest,80);
  raycaster.set(new T.Vector3(x, highest+1, z), new T.Vector3(0, -1, 0));
  const ground = selectedMesh ? raycaster.intersectObject(selectedMesh, false)[0]
    : raycaster.intersectObjects(hasHill?[...pickablePieces,previewHill]:pickablePieces, false).find(hit => hit.object===previewHill||map.pieces[group.children.indexOf(hit.object)]?.solid);
  if(!ground||Math.abs(ground.point.y+.08)>maxWorldHeight)return null;
  return {x,y:ground.point.y+.08,z,yaw};
}

// Calcule une pose valide selon l’outil, le rayon et la normale touchée.
function placementAt(canvas, event) {
  edgeMidpoint=null;midpointSnapped=false;
  const hit = pointUnderPointer(canvas, event);
  if (tool === 'spawn') {
    if (!hit) return null;
    const x = snapCoordinate(hit.point.x), z = snapCoordinate(hit.point.z);
    return spawnOnTop(x, z, map.spawn.yaw);
  }
  if(tool==='water'){
    const bottom=pointUnderPointer(canvas,event,true)?.point??rayPlane(0);
    const shape=shapes.water;
    return bottom?{...shape,x:snapCoordinate(bottom.x),y:bottom.y+shape.h*.5,z:snapCoordinate(bottom.z)}:null;
  }
  if(tool==='terrain'){
    const point=hit?.point??rayPlane(0);
    if(!point)return null;
    return {...shapes.terrain,terrain:normalizeTerrain(shapes.terrain.terrain),x:snapCoordinate(point.x),y:point.y,z:snapCoordinate(point.z)};
  }
  if(tool==='sculpt')return null;
  if(tool==='model'&&!selectedModel())return null;
  const point = hit?.point ?? rayPlane(0);
  if (!point) return null;
  const normal = hit ? hit.face.normal.clone().applyNormalMatrix(normalMatrix.getNormalMatrix(hit.object.matrixWorld)) : worldUp;
  const midpoint=hit&&nearestEdgeMidpoint(hit);
  const range=magnetRange();
  if(midpoint&&midpoint.distance<=range*2){
    edgeMidpoint=midpoint.point;
    midpointSnapped=$('magnet').checked&&!event.altKey&&$('magnet-mode').value==='edge'&&midpoint.point.distanceTo(point)<=range;
  }
  const step=midpointSnapped||event.altKey?.000001:snapStep();
  const chosen=tool==='model'?modelPiece():tool==='preset'?presetPiece():shapes[tool];
  const placed=snapPlacement(midpointSnapped?edgeMidpoint:point, normal, chosen, step);
  return placed&&Math.max(Math.abs(placed.x),Math.abs(placed.z))<=map.worldSize/2?placed:null;
}

// Locate the closest edge of the box face hit by the placement ray, in world metres.
function nearestEdgeMidpoint(hit){
  const mesh=hit.object, piece=map.pieces[group.children.indexOf(mesh)];
  if(!piece||piece.terrain)return null;
  const local=mesh.worldToLocal(hit.point.clone());
  const axes=['x','y','z'], tangent=axes.filter(axis=>Math.abs(hit.face.normal[axis])<.5);
  if(tangent.length!==2)return null;
  let best=null;
  for(const axis of tangent)for(const side of [-.5,.5]){
    const edge=local.clone();edge[axis]=side;
    const distance=mesh.localToWorld(edge.clone()).distanceTo(hit.point);
    edge[tangent.find(key=>key!==axis)]=0;
    if(!best||distance<best.distance)best={distance,point:mesh.localToWorld(edge)};
  }
  return best;
}

// Actualise l’aperçu temporaire sans écrire dans la carte.
function showGhost(preview) {
  if (!preview && !ghost) return;
  ghost = preview;
  midpointMarker.visible=Boolean(ghost&&edgeMidpoint);
  if(midpointMarker.visible)midpointMarker.position.copy(edgeMidpoint);
  ghostMarker.visible = Boolean(ghost && tool === 'spawn');
  ghostBox.visible = Boolean(ghost && tool !== 'spawn');
  if(ghostMarker.visible)ghostMarker.position.set(ghost.x,ghost.y+spawnOffset,ghost.z);
  if (ghostBox.visible) {
    ghostBox.geometry=ghost.primitive==='ramp'?sharedRamp:ghost.primitive==='arch'?sharedArch:ghost.primitive==='stairs'?sharedStairs:ghost.primitive==='vault'?sharedVault:sharedBox;
    placeMesh(ghostBox,ghost);
  }
  paintPlan();
  queueRender();
}

// Applique la pose calculée au clic, puis met à jour les vues.
function commitPlacement(canvas, event) {
  if(tool==='wall'){
    setEventRay(canvas,event);
    const point=canvas===plan?toWorld(event):rayPlane(Number($('wall-base').value));
    if(!point)return;
    const next={x:snapCoordinate(point.x),z:snapCoordinate(point.z)},last=wallPoints.at(-1);
    if(last&&Math.hypot(next.x-last.x,next.z-last.z)<.1)return;
    wallPoints.push(next);drawWallTrace();return;
  }
  const placement = placementAt(canvas, event);
  if (!placement) {
    notice(tool === 'spawn' ? 'Choisis une surface solide pour placer le départ.' : 'Choisis un point dans la zone de construction.');
    return;
  }
  if (tool === 'spawn') {
    remember();
    map.spawn = placement;
    setTool('move');
    sync();
    notice('Point de départ déplacé.');
  } else {
    const placingModel=tool==='model';
    showGhost(null);
    addPiece(placement);
    // Place once, then return to selection so the new object can immediately
    // be moved, rotated, resized, or edited without accidentally duplicating it.
    if(placement.water){
      setTool('move');window.setInspectorTab('water');
      notice('Volume d’eau placé.');
    }else if(placingModel){
      setTool('move');
      notice(placement.name+' placé · sélectionné. Tu peux maintenant le déplacer ou le modifier.');
    }
  }
}

// Répartit le pointeur entre caméra, poignées, sélection, pinceau et création.
function pickEntity(canvas,event){
  setEventRay(canvas,event);
  if(canvas===plan){
    const point=toWorld(event);
    let best=null,bestDistance=10/planRange.scale;
    for(const entity of map.entities??[]){
      const distance=Math.hypot(point.x-entity.x,point.z-entity.z);
      if(distance<bestDistance||(distance===bestDistance&&best&&entity.y>best.y)){
        best=entity;bestDistance=distance;
      }
    }
    return best?.id;
  }
  const hit=entityEditor.hit(raycaster);
  if(!hit)return;
  const front=pointUnderPointer(canvas,event);
  if(!front||front.distance>=hit.distance-.025||!map.pieces[front.object.userData.mapIndex]?.solid)return hit.id;
}
function pickSpawn(canvas,event,front){
  if(canvas===plan){
    const point=toWorld(event);
    return Math.hypot(point.x-map.spawn.x,point.z-map.spawn.z)*planRange.scale<=10;
  }
  const center=rayPlane(spawn.position.y);
  if(!center||!mapSection.contains(center))return false;
  const inside=Math.hypot(center.x-spawn.position.x,center.z-spawn.position.z)<=spawnRadius;
  const hit=inside?center:raycaster.intersectObject(heading,false)[0]?.point;
  return Boolean(hit&&(!front||raycaster.ray.origin.distanceTo(hit)<=front.distance));
}
function beginGesture(canvas, event) {
  if(entityEditor.placing&&event.button===0&&event.isPrimary&&!gesture&&!gizmo.dragging){
    event.stopImmediatePropagation();
    const hit=pointUnderPointer(canvas,event,true);
    if(!hit){notice('Clique sur le dessus d’un sol ou d’une plateforme solide.');return;}
    const {x,y,z}=hit.point;
    const name=entityEditor.place({x,y,z});
    if(name)notice(name+' est dans la carte. Tu peux tracer sa patrouille.');
    return;
  }
  if (tool==='view'||event.button !== 0 || !event.isPrimary || gesture||gizmo.dragging) return;
  if(transformModes.has(tool)){
    if(canvas===screen&&gizmo.enabled){
      const rect=screen.getBoundingClientRect();
      gizmo.pointerHover({x:(event.clientX-rect.left)/rect.width*2-1,y:1-(event.clientY-rect.top)/rect.height*2,button:0});
      if(gizmo.axis){controls.enabled=false;return;}
    }
  }
  if(tool==='move'||transformModes.has(tool)){
    const entity=pickEntity(canvas,event);
    if(entity!==undefined){
      event.stopImmediatePropagation();
      canvas.focus({preventScroll:true});
      choose(-1);
      window.setInspectorTab('entities');
      entityEditor.select(entity);
      attachGizmo();
      return;
    }
  }
  if(transformModes.has(tool)){
    event.stopImmediatePropagation();
    const hit=pointUnderPointer(canvas,event);
    choose(pickSpawn(canvas,event,hit)?spawnSelection:hit?group.children.indexOf(hit.object):-1);
    return;
  }
  event.stopImmediatePropagation();
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(event.pointerId);
  const start = { canvas, id: event.pointerId, clientX: event.clientX, clientY: event.clientY, tool };
  gesture = start;
  heldSnap=null;
  if(tool==='sculpt'){applyBrush(canvas,event);return;}
  if (tool !== 'move') return;

  const hit = pointUnderPointer(canvas, event);
  if(pickSpawn(canvas,event,hit)){
    choose(spawnSelection);
    return;
  }
  const hitIndex=hit?group.children.indexOf(hit.object):-1;
  if(multiSelection.has(hitIndex)){selected=hitIndex;updateInspector();updateSceneSelection();}
  else choose(hitIndex);
  const piece = current();
  if (!hit||!piece) return;
  start.height = hit.point.y;
  start.dx = hit.point.x - piece.x;
  start.dz = hit.point.z - piece.z;
}

// Met à jour un aperçu, un déplacement au sol ou les passages du pinceau.
function moveGesture(canvas, event) {
  if(tool==='view'||transformModes.has(tool)||gizmo.dragging)return;
  if(tool==='sculpt'){
    updateSculptRing(canvas,event);
    if(gesture?.id===event.pointerId&&gesture.canvas===canvas){
      const distance=Math.hypot(event.clientX-gesture.clientX,event.clientY-gesture.clientY);
      if(distance>=7){applyBrush(canvas,event);gesture.clientX=event.clientX;gesture.clientY=event.clientY;}
    }
    return;
  }
  if (!gesture) {
    if(tool==='move'){
      const hit=pointUnderPointer(canvas,event);
      canvas.toggleAttribute('data-hit',Boolean(hit||pickSpawn(canvas,event,hit)));
    }
    else if(tool!=='wall')showGhost(placementAt(canvas, event));
    return;
  }
  if (gesture.id !== event.pointerId || gesture.canvas !== canvas || gesture.height === undefined || !current()) return;
  const moved = Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY);
  if (moved < 4 && !gesture.recorded) return;
  setEventRay(canvas, event);
  const point = rayPlane(gesture.height);
  if (!point) return;
  const piece = current();
  const next=alignTranslation(piece,{x:point.x-gesture.dx,y:piece.y,z:point.z-gesture.dz},['x','z'],event.altKey);
  const limit=(map.worldSize??240)/2;
  const x=T.MathUtils.clamp(next.x,-limit,limit),z=T.MathUtils.clamp(next.z,-limit,limit);
  if (x === piece.x && z === piece.z) return;
  if (!gesture.recorded) {
    remember();
    gesture.recorded = true;
    canvas.toggleAttribute('data-dragging', true);
  }
  if(multiSelection.size>1){
    let minX=-Infinity,maxX=Infinity,minZ=-Infinity,maxZ=Infinity;
    for(const index of multiSelection){
      const part=map.pieces[index];
      minX=Math.max(minX,-limit-part.x);maxX=Math.min(maxX,limit-part.x);
      minZ=Math.max(minZ,-limit-part.z);maxZ=Math.min(maxZ,limit-part.z);
    }
    const dx=minX<=maxX?T.MathUtils.clamp(x-piece.x,minX,maxX):0;
    const dz=minZ<=maxZ?T.MathUtils.clamp(z-piece.z,minZ,maxZ):0;
    for(const index of multiSelection){
      const part=map.pieces[index];part.x+=dx;part.z+=dz;placeMesh(group.children[index],part);
    }
    for(const box of extraSelectionBoxes)box.update();
  }else{piece.x=x;piece.z=z;}
  placeMesh(group.children[selected], piece);
  selectionBox?.update();
  $('p-x').value = piece.x;
  $('p-z').value = piece.z;
  paintPlan();
  queueRender();
}

// Termine la capture du pointeur et valide le geste en une action.
function endGesture(canvas, event, commit) {
  if (!gesture || gesture.canvas !== canvas || gesture.id !== event.pointerId) return;
  const finished = gesture;
  gesture = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  canvas.removeAttribute('data-dragging');
  if(finished.tool==='sculpt'){
    if(finished.recorded){
      sync();
      const mode=$('terrain-brush').value;
      const piece=current();
      if((mode==='hole'||mode==='fill')&&piece?.terrain){
        const holeCount=piece.terrain.holes?.length??0;
        notice(holeCount?`Relief troué (${holeCount} case${holeCount>1?'s':''} supprimée${holeCount>1?'s':''}).`:'Tous les trous sont rebouchés.');
      }else{
        notice('Relief modifié.');
      }
    }
    return;
  }
  if (finished.recorded) {
    pendingSave();
    notice(multiSelection.size>1?multiSelection.size+' pièces déplacées.':current().name+' déplacé.');
  }
  if (commit && tool === finished.tool && tool !== 'move') {
    const moved = Math.hypot(event.clientX - finished.clientX, event.clientY - finished.clientY);
    if (moved < 6) commitPlacement(canvas, event);
  }
}

// Pan and zoom the plan independently of the perspective view.
let planPan=null,spaceHeld=false,rightStart=null;
document.addEventListener('keydown',event=>{
  if(event.code==='Space'&&!event.target.closest?.('input,select,textarea,button'))spaceHeld=true;
});
document.addEventListener('keyup',event=>{if(event.code==='Space')spaceHeld=false;});
window.addEventListener('blur',()=>{planPan=null;spaceHeld=false;});
plan.addEventListener('pointerdown',event=>{
  if(event.button!==1&&!(spaceHeld&&event.button===0))return;
  event.preventDefault();event.stopImmediatePropagation();
  planPan={id:event.pointerId,x:event.clientX,y:event.clientY};
  plan.setPointerCapture(event.pointerId);
  plan.style.cursor='grabbing';
},{capture:true});
plan.addEventListener('pointermove',event=>{
  if(!planPan||planPan.id!==event.pointerId)return;
  event.stopImmediatePropagation();
  planRange.cx-=(event.clientX-planPan.x)/planRange.scale;
  planRange.cz-=(event.clientY-planPan.y)/planRange.scale;
  planPan.x=event.clientX;planPan.y=event.clientY;
  paintPlan();
},{capture:true});
function endPlanPan(event){
  if(!planPan||planPan.id!==event.pointerId)return;
  planPan=null;plan.style.cursor='';
  if(plan.hasPointerCapture(event.pointerId))plan.releasePointerCapture(event.pointerId);
  event.stopImmediatePropagation();
}
plan.addEventListener('pointerup',endPlanPan,{capture:true});
plan.addEventListener('pointercancel',endPlanPan,{capture:true});
function zoomPlan(factor,event){
  const rect=plan.getBoundingClientRect();
  const x=event?.clientX??rect.left+rect.width/2,z=event?.clientY??rect.top+rect.height/2;
  const before=toWorld({clientX:x,clientY:z});
  const nextWidth=T.MathUtils.clamp(planRange.width/factor,.75,4096);
  const ratio=nextWidth/planRange.width;
  planRange.width=nextWidth;planRange.height*=ratio;scalePlan();
  const after=toWorld({clientX:x,clientY:z});
  planRange.cx+=before.x-after.x;planRange.cz+=before.z-after.z;
  paintPlan();
}
plan.addEventListener('wheel',event=>{
  event.preventDefault();
  zoomPlan(Math.exp(-Math.sign(event.deltaY)*.18),event);
},{passive:false});
$('plan-zoom-in').onclick=()=>zoomPlan(1.25);
$('plan-zoom-out').onclick=()=>zoomPlan(.8);
$('plan-fit').onclick=fitViews;

// Context actions apply to the object under the mouse, not a stale selection.
const quickMenu=$('context-actions');
let dismissRightContextMenu=false;
function closeQuickMenu(){quickMenu.hidden=true;}
for(const canvas of [screen,plan]){
  canvas.addEventListener('pointerdown',event=>{
    if(event.button===2)rightStart={canvas,x:event.clientX,y:event.clientY};
    else closeQuickMenu();
  });
  canvas.addEventListener('contextmenu',event=>{
    event.preventDefault();
    // A second right-click outside should dismiss, not immediately reopen.
    if(dismissRightContextMenu){dismissRightContextMenu=false;return;}
    if(rightStart?.canvas!==canvas||Math.hypot(event.clientX-rightStart.x,event.clientY-rightStart.y)>6)return;
    const hit=pointUnderPointer(canvas,event);
    const index=hit?group.children.indexOf(hit.object):-1;
    if(index<0){closeQuickMenu();return;}
    choose(index);
    $('context-title').textContent=current()?.name??'Pièce';
    quickMenu.querySelector('[data-context-action="delete"]').textContent=
      current()?.model?'Retirer de la carte':'Supprimer';
    quickMenu.hidden=false;
    const width=195,height=285;
    quickMenu.style.left=Math.max(4,Math.min(event.clientX,innerWidth-width-6))+'px';
    quickMenu.style.top=Math.max(4,Math.min(event.clientY,innerHeight-height-6))+'px';
  });
}
// Dismiss on the very first mouse press anywhere outside, including right
// clicks on menus or a different part of the 3D view.
document.addEventListener('pointerdown',event=>{
  if(quickMenu.hidden||quickMenu.contains(event.target))return;
  dismissRightContextMenu=event.button===2;
  closeQuickMenu();
},{capture:true});
document.addEventListener('contextmenu',event=>{
  if(dismissRightContextMenu&&event.target!==screen&&event.target!==plan){
    dismissRightContextMenu=false;
    event.preventDefault();
  }
  if(!quickMenu.hidden&&!quickMenu.contains(event.target)&&event.target!==screen&&event.target!==plan)
    closeQuickMenu();
},{capture:true});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeQuickMenu();});
for(const button of quickMenu.querySelectorAll('[data-context-action]'))button.onclick=()=>{
  const action=button.dataset.contextAction;closeQuickMenu();
  if(action==='duplicate')duplicatePiece();
  else if(action==='delete')removePiece();
  else if(action==='focus')$('focus-piece').click();
  else if(action==='select')setTool('move');
  else setTool(action);
};


const marqueeBox=document.createElement('div');
Object.assign(marqueeBox.style,{position:'fixed',pointerEvents:'none',zIndex:100,border:'1px solid #a6efff',background:'#60bfe633'});
marqueeBox.hidden=true;document.body.append(marqueeBox);
function rectangle(a,b){
  return {left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),right:Math.max(a.x,b.x),bottom:Math.max(a.y,b.y)};
}
function projectedPiece(mesh,canvas,rect){
  const geometry=mesh.geometry;
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox,result=[];
  for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
    const point=new T.Vector3(x,y,z).applyMatrix4(mesh.matrixWorld);
    if(canvas===plan){
      const [px,pz]=transform(point.x,point.z);
      result.push([rect.left+px*rect.width/plan.width,rect.top+pz*rect.height/plan.height]);
    }else{
      point.project(camera);
      if(point.z>-1&&point.z<=1&&Number.isFinite(point.x)&&Number.isFinite(point.y))
        result.push([rect.left+(point.x+1)*rect.width/2,rect.top+(1-point.y)*rect.height/2]);
    }
  }
  return result;
}
for(const canvas of [screen,plan]){
  canvas.addEventListener('pointerdown',event=>{
    if(!event.shiftKey||event.button!==0||!event.isPrimary||gesture||gizmo.dragging)return;
    event.preventDefault();event.stopImmediatePropagation();
    canvas.focus({preventScroll:true});canvas.setPointerCapture(event.pointerId);
    marquee={canvas,id:event.pointerId,x:event.clientX,y:event.clientY};
  },{capture:true});
  canvas.addEventListener('pointermove',event=>{
    if(marquee?.id!==event.pointerId||marquee.canvas!==canvas)return;
    event.stopImmediatePropagation();
    const r=rectangle(marquee,{x:event.clientX,y:event.clientY});
    Object.assign(marqueeBox.style,{left:r.left+'px',top:r.top+'px',width:r.right-r.left+'px',height:r.bottom-r.top+'px'});
    marqueeBox.hidden=false;
  },{capture:true});
  const finish=(event,commit)=>{
    if(marquee?.id!==event.pointerId||marquee.canvas!==canvas)return;
    event.stopImmediatePropagation();
    const r=rectangle(marquee,{x:event.clientX,y:event.clientY});
    marquee=null;marqueeBox.hidden=true;
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    if(!commit||r.right-r.left<4||r.bottom-r.top<4)return;
    const canvasBounds=canvas.getBoundingClientRect(),hits=[];
    camera.updateMatrixWorld();
    group.children.forEach((mesh,index)=>{
      if(mesh.visible&&mostlyInRectangle(projectedPiece(mesh,canvas,canvasBounds),r))hits.push(index);
    });
    multiSelection.clear();hits.forEach(index=>multiSelection.add(index));
    selected=hits.at(-1)??-1;
    updateInspector();updateSceneSelection();paintPlan();queueRender();
    notice(hits.length+' pièce'+(hits.length===1?' sélectionnée.':'s sélectionnées.'));
  };
  canvas.addEventListener('pointerup',event=>finish(event,true),{capture:true});
  canvas.addEventListener('pointercancel',event=>finish(event,false),{capture:true});
  canvas.addEventListener('lostpointercapture',event=>finish(event,false),{capture:true});
}

for (const canvas of [screen, plan]) {
  canvas.addEventListener('pointerdown', event => beginGesture(canvas, event), { capture: true });
  canvas.addEventListener('pointermove', event => moveGesture(canvas, event));
  canvas.addEventListener('pointerup', event => endGesture(canvas, event, true));
  canvas.addEventListener('pointercancel', event => {
    endGesture(canvas, event, false);
    if (canvas === screen) hideSculptRing();
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (!canvas.hasPointerCapture(event.pointerId)) endGesture(canvas, event, false);
  });
  canvas.addEventListener('pointerleave', () => {
    if (!gesture) showGhost(null);
    if (canvas === screen) hideSculptRing();
  });
}

$('p-material').append(...mapMaterials.map((name, index) => new Option(name, index)));
for(const key of uvFields){
  $('p-'+key).addEventListener('change',event=>{
    const piece=current();if(!piece||piece.model)return;
    remember();piece[key]=Number(event.target.value);
    map=parseMap(map);sync();
  });
}
$('p-worldUv').addEventListener('change',event=>{const piece=current();if(!piece||piece.model||piece.terrain)return;remember();if(event.target.checked)piece.worldUv=true;else delete piece.worldUv;map=parseMap(map);sync();});
$('uv-reset').onclick=()=>{
  const piece=current();if(!piece||piece.model)return;
  remember();Object.assign(piece,{uvScale:1,uvRotation:0,uvOffsetX:0,uvOffsetY:0});delete piece.worldUv;
  map=parseMap(map);sync();
};
const modelPropertyFields={
  grabbable:'model-grabbable',frozen:'model-frozen',
  collidable:'model-collidable',supportWhileHeld:'model-support-held'
};
for(const [key,id] of Object.entries(modelPropertyFields)){
  $(id).addEventListener('change',event=>{
    const piece=current();
    if(!piece?.model||piece.model.kind!=='prop')return;
    remember();
    piece.model.properties[key]=event.target.checked;
    if(key==='collidable')piece.solid=event.target.checked;
    map=parseMap(map);sync();
    const messages={
      grabbable:event.target.checked?'Objet saisissable par le joueur.':'Prise en main désactivée.',
      frozen:event.target.checked?'Objet figé au départ.':'Objet libre au départ.',
      collidable:event.target.checked?'Collision de l’objet activée.':'Collision de l’objet désactivée.',
      supportWhileHeld:event.target.checked?'L’objet peut servir d’appui pendant la prise.':'Appui pendant la prise désactivé.'
    };
    notice(messages[key]);
  });
}
for (const key of fields) {
  $('p-' + key).addEventListener('change', event => {
    const piece = current();
    if (!piece) return;
    remember();
    const input = event.target;
    if (key === 'solid') {
      piece[key] = input.checked;
      if(piece.model)piece.model.properties.collidable=input.checked;
    }else piece[key] = ['name', 'color'].includes(key) ? input.value : Number(input.value);
    map = parseMap(map);
    sync();
  });
}
for(const id of ['excavation-enabled','excavation-profile',...excavationFields.map(key=>'excavation-'+key)])$(id).onchange=()=>{
  const piece=current();
  if(!canExcavate(piece))return;
  remember();
  if($('excavation-enabled').checked){
    piece.solid=true;
    piece.excavation=normalizeExcavation({profile:$('excavation-profile').value,
      ...Object.fromEntries(excavationFields.map(key=>[key,$('excavation-'+key).valueAsNumber]))});
  }else delete piece.excavation;
  map=parseMap(map);
  sync();
};

const flightDefaults={x:0,z:0,seconds:90,phase:0,rise:0};
$('transit-effect').onchange=()=>{
  const piece=current();
  if(!canExcavate(piece)||piece.excavation)return;
  remember();
  if($('transit-effect').checked){piece.sceneryId='transit-field';piece.solid=false;}
  else delete piece.sceneryId;
  map=parseMap(map);sync();
};
function applySkyZoneFromUI(){
  const piece=current();
  if(!piece)return;
  remember();
  if(!$('sky-zone-enabled').checked){
    delete piece.skyZone;
  }else{
    const numOrUndef=id=>{const el=$(id);return el.value.trim()===''?undefined:el.valueAsNumber;};
    const raw={
      label:$('sky-zone-label').value.trim()||undefined,
      skyColor:$('sky-zone-sky').value,
      fogColor:$('sky-zone-fog').value,
      fogNear:numOrUndef('sky-zone-near'),
      fogFar:numOrUndef('sky-zone-far'),
      sunPower:numOrUndef('sky-zone-sun'),
      ambientPower:numOrUndef('sky-zone-ambient'),
      fadeSeconds:numOrUndef('sky-zone-fade')??1.2,
    };
    const normalized=normalizeSkyZone(raw);
    if(normalized)piece.skyZone=normalized;
    else delete piece.skyZone;
  }
  map=parseMap(map);sync();pendingSave();
}
for(const id of ['sky-zone-enabled','sky-zone-label','sky-zone-sky','sky-zone-fog','sky-zone-near','sky-zone-far','sky-zone-sun','sky-zone-ambient','sky-zone-fade']){
  $(id)?.addEventListener('change',applySkyZoneFromUI);
}
async function optimizeActiveMap(){
  if(!map)return;
  notice('Optimisation de la map en cours…');
  try{
    const result=await optimizeMap(map,{compressImage:browserCompressImage,maxSize:512});
    const toMB=b=>(b/(1024*1024)).toFixed(2)+' Mo';
    const warnLines=result.warnings.slice(0,5).map(w=>'• '+w.message);
    const summary=[
      `Taille : ${toMB(result.beforeBytes)} → ${toMB(result.afterBytes)} (−${(result.savedBytes/1024).toFixed(0)} Ko)`,
      ...(result.actions.length?['Actions : '+result.actions.join(' ; ')]:['Aucun changement de taille supplémentaire.']),
      ...(warnLines.length?['\nAvertissements :',...warnLines]:[]),
    ].join('\n');
    if(result.savedBytes>0&&confirm('Appliquer l’optimisation à la map courante ?\n\n'+summary)){
      remember();
      map=result.map;
      sync();pendingSave();
      notice(`Map optimisée : ${toMB(result.beforeBytes)} → ${toMB(result.afterBytes)}.`);
    }else{
      notice(result.warnings.length?`Analyse : ${result.warnings.length} avertissement(s). ${toMB(result.afterBytes)}.`:`Map déjà légère (${toMB(result.afterBytes)}).`);
      if(result.savedBytes===0&&result.warnings.length)alert('Diagnostic de la map :\n\n'+summary);
    }
  }catch(e){
    notice('Optimisation impossible : '+(e?.message??e));
  }
}
for(const key of Object.keys(flightDefaults))$('flight-'+key).onchange=()=>{
  const piece=current();
  if(!piece||piece.solid)return;
  remember();
  const values=Object.fromEntries(Object.entries(flightDefaults).map(([key,fallback])=>{
    const field=$('flight-'+key);
    return [key,T.MathUtils.clamp(Number.isFinite(field.valueAsNumber)?field.valueAsNumber:fallback,Number(field.min),Number(field.max))];
  }));
  if(values.x||values.z)piece.flight=values;
  else delete piece.flight;
  sync();pendingSave();
};

$('map-boundary').onchange=$('map-ceiling').onchange=()=>{
  remember();
  const diameter=$('map-boundary').valueAsNumber;
  if(diameter>0)map.boundary={diameter:T.MathUtils.clamp(diameter,12,2048),ceiling:T.MathUtils.clamp($('map-ceiling').valueAsNumber||128,3,256)};
  else delete map.boundary;
  sync();pendingSave();
};
$('map-world-size').onchange=event=>{
  remember();
  map.worldSize=T.MathUtils.clamp(Number(event.target.value)||240,24,2048);
  map=parseMap(map);sync();fitViews();
  notice('Zone de construction : '+map.worldSize+' × '+map.worldSize+' m.');
};
$('map-name').onchange = event => {
  remember();
  map.name = event.target.value;
  map = parseMap(map);
  sync();
};
if($('map-title')){
  $('map-title').onchange = event => {
    remember();
    map.name = event.target.value;
    map = parseMap(map);
    sync();
  };
}
$('piece-search').addEventListener('input',updatePieceList);
$('pieces').onchange = event => {if(event.target.value!=='')choose(Number(event.target.value));};
$('focus-piece').onclick=()=>{
  const mesh=group.children[selected];
  if(!mesh)return;
  const sphere=new T.Box3().setFromObject(mesh).getBoundingSphere(new T.Sphere());
  const direction=camera.position.clone().sub(controls.target).normalize();
  const halfFov=Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov/2))*Math.min(camera.aspect,1));
  const distance=Math.max(1.5,sphere.radius/Math.sin(halfFov)*1.15);
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(direction,distance);
  controls.update();
  queueRender();
};
for (const key of ['x', 'y', 'z', 'yaw']) {
  $('spawn-' + key).onchange = event => {
    remember();
    map.spawn[key] = Number(event.target.value);
    map = parseMap(map);
    sync();
  };
}
$('spawn-here').onclick = () => {
  const piece = current();
  if (!piece) return;
  const point = piece.solid && spawnOnTop(piece.x, piece.z, piece.yaw, group.children[selected]);
  if (!point) return notice('Choisis une pièce solide pour placer le départ.');
  remember();
  map.spawn = point;
  sync();
  notice('Départ placé au-dessus de la pièce.');
};

for (const button of toolButtons) button.onclick = () => setTool(button.dataset.tool);
$('duplicate').onclick = duplicatePiece;
$('add-mirror').onclick = () => addPiece(defaultMirrorPiece());
$('delete').onclick = removePiece;
$('rotate').onclick = rotatePiece;
$('undo').onclick = undo;
if ($('redo')) $('redo').onclick = redo;
$('zoom-fit').onclick = fitViews;
$('snap').onchange = () => showGhost(null);
$('wall-finish').onclick=finishWallTrace;
$('wall-remove-point').onclick=()=>{wallPoints.pop();drawWallTrace();};
for(const id of ['wall-base','wall-height'])$(id).onchange=drawWallTrace;
$('new-example').onclick = () => loadMap(defaultMap(), 'Arène de départ ouverte.');
$('blank-map').onclick = () => {
  const size=T.MathUtils.clamp(Number($('map-world-size').value)||240,24,2048);
  if(draftKey!=='gorilla-lab-editor-draft'){
    const url=new URL(location.href);
    url.searchParams.delete('exercise');
    history.replaceState(history.state,'',url);
    draftKey='gorilla-lab-editor-draft';
  }
  loadMap({
    format:'gorilla-lab-map',version:1,name:'Ma nouvelle map',worldSize:size,
    spawn:{x:0,y:.025,z:3,yaw:0},
    pieces:[makePiece({name:'Sol',y:-.25,w:Math.min(size,maxObjectSize),d:Math.min(size,maxObjectSize)})],
  },'Nouvelle carte : '+size+' × '+size+' m. Tu peux sélectionner et modeler le sol.');
};
$('surface').onchange = event => {
  const preset = surfacePresets[event.target.value];
  const piece = current();
  if (!preset || !piece) return;
  remember();
  Object.assign(piece, preset);
  sync();
};
$('texture-file').onchange = async event => {
  const file = event.target.files[0], piece = current();
  if (!file || !piece) return;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('Choisis un PNG, JPG ou WebP.');
    const bitmap = await createImageBitmap(file), canvas = document.createElement('canvas');
    const factor = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const texture = canvas.toDataURL('image/webp', .82);
    if (texture.length > 1_000_000) throw Error('Texture trop lourde pour une map.');
    if (!map.pieces.includes(piece)) return notice('Sélectionne à nouveau la pièce et son image.');
    const autoNormal = $('normal-auto-generate')?.checked;
    const normal = autoNormal
      ? await normalMapFromSource(texture, {invert: Boolean($('normal-map-invert')?.checked)})
      : null;
    remember();
    for (const target of selectedPieces()) {
      if (target.water || target.model) continue;
      target.texture = texture;
      if (normal) {
        target.normalMap = normal;
        target.normalStrength ??= 1;
      }
    }
    if (!piece.model) piece.texture = texture;
    if (normal && !piece.model) { piece.normalMap = normal; piece.normalStrength ??= 1; }
    sync();
    notice(normal
      ? 'Texture et relief (Normal Map) intégrés à ' + canvas.width + ' × ' + canvas.height + '.'
      : 'Texture intégrée à ' + canvas.width + ' × ' + canvas.height + '.');
  } catch (error) {
    notice(error.message);
  } finally {
    event.target.value = '';
  }
};
function reliefTargets(){
  return selectedPieces().filter(p=>!p.water&&!p.lamp);
}
function sourceTextureForPiece(target){
  if(target.texture)return target.texture;
  const partTex=target.model?.parts?.find(part=>part.texture)?.texture;
  if(partTex)return partTex;
  if(map.arenaBase){
    const img=previewArena.mapMaterial(target.material,7)?.map?.image;
    if(img?.toDataURL)return img.toDataURL('image/png');
  }
  return null;
}
$('normal-from-texture').onclick=async()=>{
  const targets=reliefTargets();
  if(!targets.length)return;
  const button=$('normal-from-texture');
  button.disabled=true;
  try{
    const invert=Boolean($('normal-map-invert')?.checked);
    const cache=new Map();
    let updated=0;
    for(const target of targets){
      const src=sourceTextureForPiece(target);
      if(!src)continue;
      if(!cache.has(src))cache.set(src,await normalMapFromSource(src,{invert}));
      if(!updated)remember();
      target.normalMap=cache.get(src);
      target.normalStrength??=1;
      updated++;
    }
    if(!updated)return notice('Ajoute d’abord une texture sur la pièce pour générer son relief.');
    sync();
    notice(updated>1?`Relief Sobel généré sur ${updated} pièces.`:'Carte de normales générée depuis la texture.');
  }catch(error){notice(error.message);}
  finally{button.disabled=false;}
};
for(const [id,height] of [['normal-map-file',false],['height-map-file',true]])$(id).onchange=async event=>{
  const file=event.target.files?.[0],targets=reliefTargets();
  if(!file||!targets.length)return;
  try{
    const invert=Boolean($('normal-map-invert')?.checked);
    const normal=await surfaceNormalImage(file,height,{invert,smooth:true});
    remember();
    for(const target of targets){target.normalMap=normal;target.normalStrength??=1;}
    sync();
    notice(height?'Carte de normales générée.':'Carte de normales importée.');
  }catch(error){notice(error.message);}
  finally{event.target.value='';}
};
for(const [key,def] of [['scale2',.39],['scale3',.14],['blend',.26],['contrast',.43],['veinScale',.073],['tintNoise',.28]]){
  $('regolith-'+key).onchange=()=>{
    const piece=current();
    if(!piece?.terrain)return;
    const value=$('regolith-'+key).valueAsNumber;
    if(!Number.isFinite(value))return sync();
    remember();
    piece.terrain=normalizeTerrain({...piece.terrain,projection:'regolith',regolith:{...piece.terrain.regolith,[key]:value}},piece.w*piece.d);
    sync();
  };
}
$('regolith-tintColor').onchange=()=>{
  const piece=current();
  if(!piece?.terrain)return;
  remember();
  piece.terrain=normalizeTerrain({...piece.terrain,projection:'regolith',regolith:{...piece.terrain.regolith,tintColor:$('regolith-tintColor').value}},piece.w*piece.d);
  sync();
};
function openSelectedNormalStudio(){
  const piece=current();
  if(!piece||!reliefTargets().length)return;
  openNormalMapStudio({
    initialNormalUrl:piece.normalMap??null,
    sourceTextureUrl:sourceTextureForPiece(piece),
    initialStrength:piece.normalStrength??1,
    title:piece.name,
    onApply:({normalMap,normalStrength})=>{
      remember();
      for(const t of reliefTargets()){t.normalMap=normalMap;t.normalStrength=normalStrength;}
      sync();
      notice('Carte de normales appliquée ('+normalStrength.toFixed(1)+'×).');
    },
  });
}
$('normal-map-preview').onclick=openSelectedNormalStudio;
$('normal-map-edit').onclick=openSelectedNormalStudio;
function applyNormalStrengthLive(sourceEl){
  const raw=sourceEl.valueAsNumber;
  if(!Number.isFinite(raw))return;
  const value=T.MathUtils.clamp(raw,0,maxNormalStrength);
  $('normal-map-strength').value=value;
  $('normal-map-strength-num').value=value;
  for(const index of selectedPieceIndices()){
    const mesh=group.children[index];
    if(!mesh||!map.pieces[index]?.normalMap)continue;
    for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(mat?.normalScale)mat.normalScale.setScalar(value);
    }
  }
  queueRender();
}
function commitNormalStrength(sourceEl){
  const targets=reliefTargets().filter(t=>t.normalMap);
  if(!targets.length)return;
  const raw=sourceEl.valueAsNumber;
  if(!Number.isFinite(raw))return sync();
  const value=T.MathUtils.clamp(raw,0,maxNormalStrength);
  $('normal-map-strength').value=value;
  $('normal-map-strength-num').value=value;
  remember();
  for(const target of targets)target.normalStrength=value;
  sync();
}
for(const id of ['normal-map-strength','normal-map-strength-num']){
  const el=$(id);
  el.oninput=()=>applyNormalStrengthLive(el);
  el.onchange=()=>commitNormalStrength(el);
}
$('normal-map-remove').onclick=()=>{
  const targets=reliefTargets().filter(t=>t.normalMap);
  if(!targets.length)return;
  remember();
  for(const target of targets){delete target.normalMap;delete target.normalStrength;}
  sync();
};
$('texture-paint').onclick=()=>{
  const piece=current();
  if(!piece||piece.model)return notice('Peins les pièces d’un modèle depuis GORILLA / FOUNDRY.');
  openTextureStudio({
    name:piece.name||'Élément du décor',initial:piece.texture,
    tint:piece.color&&piece.color!=='#ffffff'?piece.color:'#75838a',
    maxDataBytes:850000,
    onApply:async data=>{
      if(!map.pieces.includes(piece))throw Error('La pièce sélectionnée a changé ou été supprimée.');
      remember();piece.texture=data;
      map=parseMap(map);sync();notice('Texture peinte appliquée. Export JSON pour la conserver dans la carte.');
    },
    onApplyNormal:async ({texture,normalMap,normalStrength})=>{
      if(!map.pieces.includes(piece))throw Error('La pièce sélectionnée a changé ou été supprimée.');
      remember();piece.texture=texture;piece.normalMap=normalMap;piece.normalStrength=normalStrength;
      map=parseMap(map);sync();notice('Texture peinte et carte de normales appliquées.');
    }
  });
};
$('terrain-grassTexture-paint').onclick=()=>{
  const piece=current();
  if(!piece?.terrain)return;
  openTextureStudio({
    name:'Herbe / '+piece.name,initial:piece.terrain.grassTexture,
    tint:'#63814e',maxDataBytes:450000,
    onApply:async data=>{
      if(!map.pieces.includes(piece))throw Error('Terrain supprimé avant application.');
      remember();piece.terrain.grassTexture=data;
      map=parseMap(map);sync();notice('Texture d’herbe peinte et appliquée.');
    }
  });
};
$('texture-clear').onclick = () => {
  if (!current()?.texture) return;
  remember();
  current().texture = null;
  sync();
};
$('import-map').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if(file.size>maxMapBytes)throw Error('Cette map dépasse 16 Mo.');
    notice('Ouverture de la carte…');
    loadMap(parseMap(JSON.parse(await file.text())), 'Map chargée. Les textures apparaissent progressivement.');
  } catch (error) {
    notice(error.message);
  } finally {
    event.target.value = '';
  }
};
$('export-map').onclick = () => {
  try {
    downloadMap(map);
    notice('Map JSON exportée.');
  } catch (error) {
    notice(error.message);
  }
};
$('test-map').onclick = async () => {
  try {
    if(worldEditor.active){await worldEditor.launch();return;}
    await writeLocalMap(storageKey, JSON.stringify(parseMap(map)));
    location.href = './?custom=1';
  } catch(error) {
    notice(error.message||'Le stockage du navigateur est indisponible.');
  }
};

const terrainFields=['detail','thickness','seed','amplitude','frequency','octaves','roughness','ridge','edgeFade','textureDensity'];

const terrainCountFormat=new Intl.NumberFormat('fr-FR');
function renderTerrainRules(piece){
  const rules=piece.terrain.rules;
  const distributions=group.children[selected]?.userData.vegetation?.userData.distribution??[];
  $('terrain-add-rule').disabled=rules.length>=maxTerrainRules;
  $('terrain-grass-texture').hidden=!rules.some(rule=>rule.kind==='grass');
  $('terrain-rules').replaceChildren(...rules.map((rule,index)=>{
    const row=document.createElement('tr');
    const add=(name,control,wide=false)=>{
      const cell=document.createElement('td');
      if(wide)cell.dataset.wide='';
      const title=document.createElement('span');title.textContent=name;cell.append(title,control);row.append(cell);
      if(control.matches('input,select'))control.setAttribute('aria-label',name+' · règle '+(index+1));
      return cell;
    };
    const update=patch=>{
      remember();
      rules[index]=normalizeTerrainRule({...rule,...patch});
      editorTrace('règle de props modifiée',{name:piece.name,règle:index+1,champs:Object.keys(patch)});
      sync();
    };
    const select=(options,value,change)=>{
      const input=document.createElement('select');
      input.replaceChildren(...options.map(([text,id])=>new Option(text,id)));
      input.value=value;input.onchange=()=>change(input.value);
      return input;
    };
    const numeric=(key,min,max,step)=>{
      const input=document.createElement('input');input.type='number';input.value=rule[key]??0;
      input.min=min;input.max=max;input.step=step;
      input.onchange=()=>{if(Number.isFinite(input.valueAsNumber))update({[key]:input.valueAsNumber});else input.value=rule[key]??0;};
      return input;
    };
    const models=modelLibrary.some(model=>model.id===rule.model?.id)||!rule.model?modelLibrary:[...modelLibrary,rule.model];
    add('Genre',select([['Herbe','grass'],['Buisson','shrub'],...(models.length?[['Modèle','model']]:[])],rule.kind,kind=>{
      const color=kind==='grass'?'#527a34':kind==='shrub'?'#36583c':'#ffffff';
      update({kind,model:kind==='model'?models[0]:null,colors:rule.colors.map(()=>color),fit:'keep',size:1});
    }));
    if(rule.kind==='model')add('Modèle',select(models.map(model=>[model.name,model.id]),rule.model.id,id=>update({model:models.find(model=>model.id===id)})));
    const palette=document.createElement('div');palette.className='terrain-palette';
    palette.style.setProperty('--swatches',Math.min(rule.colors.length,5));
    const size=select(Array.from({length:maxTerrainRuleColors-1},(_,i)=>[String(i+2),String(i+2)]),String(rule.colors.length),value=>{
      const colors=rule.colors.slice(0,Number(value));
      while(colors.length<Number(value))colors.push(colors.at(-1));
      update({colors});
    });
    size.setAttribute('aria-label','Nombre de teintes · règle '+(index+1));
    palette.append(size);
    const swatches=document.createElement('div');swatches.className='terrain-swatches';
    for(const [i,value] of rule.colors.entries()){
      const input=document.createElement('input');input.type='color';input.value=value;
      const label='Teinte '+(i+1)+' · règle '+(index+1);
      input.setAttribute('aria-label',label);
      input.className='terrain-swatch-native';
      input.tabIndex=-1;
      const btn=document.createElement('button');btn.type='button';
      btn.className='terrain-swatch-btn';
      btn.style.backgroundColor=value;
      btn.title=label+' ('+value+')';
      btn.setAttribute('aria-label',label);
      btn.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        if(studioColorPicker)studioColorPicker.openFor(input,btn);
        else input.click();
      });
      input.oninput=()=>{btn.style.backgroundColor=input.value;btn.title=label+' ('+input.value+')';};
      input.onchange=()=>{
        btn.style.backgroundColor=input.value;
        update({colors:rule.colors.map((color,j)=>j===i?input.value:color)});
      };
      swatches.append(btn,input);
    }
    palette.append(swatches);
    add('Palette de teintes',palette,true);
    add('Instances / m²',numeric('density',0,maxTerrainDensity,'any'));
    add('Graine',numeric('seed',0,2147483647,1));
    if(rule.model)add('Mode de taille',select([['Conserver les proportions','keep'],['Réduire pour tenir dans un cube','fit'],['Déformer en cube','stretch']],rule.fit,fit=>update({fit})),true);
    add(rule.fit==='keep'?'Taille · facteur ×':'Taille · cube (m)',numeric('size',.05,maxTerrainPropSize,.05));
    add('Variation de taille',numeric('variation',0,maxTerrainSizeVariation,.05));
    add('Décalage vertical (m)',numeric('groundOffset',-10,10,.05));
    add('Découpage (chunks)',select([
      ['Auto (recommandé)','auto'],
      ['1×1 (aucun)','1'],['2×2 (4)','2'],['4×4 (16)','4'],['6×6 (36)','6'],['8×8 (64)','8'],
    ],rule.chunks?String(rule.chunks):'auto',val=>update({chunks:val==='auto'?undefined:Number(val)})));
    add('Distance max (m · 0=brouillard+1)',numeric('viewDistance',0,500,5));
    const lodCheck=document.createElement('input');lodCheck.type='checkbox';
    lodCheck.checked=typeof rule.lod==='boolean'?rule.lod:isGrassLikeRule(rule,0);
    lodCheck.onchange=()=>update({lod:lodCheck.checked});add('Alléger la densité au loin (LOD)',lodCheck);
    const lodRangeInput=numeric('lodRange',4,200,1);
    if(!Number.isFinite(rule.lodRange))lodRangeInput.value='20';
    add('Portée densité (m · 100/75/50/25%)',lodRangeInput);
    const optionalCheck=document.createElement('input');optionalCheck.type='checkbox';
    optionalCheck.checked=typeof rule.optional==='boolean'?rule.optional:isGrassLikeRule(rule,0);
    optionalCheck.onchange=()=>update({optional:optionalCheck.checked});add('Prop optionnel (herbe / décor)',optionalCheck);
    const collision=document.createElement('input');collision.type='checkbox';collision.checked=rule.collidable;
    collision.onchange=()=>update({collidable:collision.checked});add('Collision · boîte',collision);
    const alignSelect=select([['Vertical (défaut 0°)','vertical'],['Angle fixe (°)','angle'],['Suivre la pente du triangle','slope']],rule.alignMode??'vertical',val=>update({alignMode:val==='vertical'?undefined:val}));
    add('Alignement des props',alignSelect,true);
    if(rule.alignMode==='angle'){
      const pIn=numeric('alignPitch',-90,90,1);
      const rIn=numeric('alignRoll',-90,90,1);
      add('Inclinaison X (°)',pIn);
      add('Inclinaison Z (°)',rIn);
    }else if(rule.alignMode==='slope'){
      const bIn=document.createElement('input');bIn.type='number';bIn.min=0;bIn.max=100;bIn.step=5;
      bIn.value=Math.round((rule.alignBlend??1)*100);
      bIn.onchange=()=>{if(Number.isFinite(bIn.valueAsNumber))update({alignBlend:Math.max(0,Math.min(1,bIn.valueAsNumber/100))});};
      add('Suivi de pente (%)',bIn);
    }
    const filters=document.createElement('details');
    const summary=document.createElement('summary');summary.textContent='Zone, pente, altitude et rotation';
    const fields=document.createElement('div');fields.className='terrain-filter-fields';
    const defaults={minX:0,maxX:100,minZ:0,maxZ:100,minHeight:-300,maxHeight:300,maxSlope:90,yaw:0,yawVariation:360};
    filters.open=Boolean(rule.scatter);
    filters.append(summary,fields);
    for(const [key,name,min,max] of [
      ['minX','X min (%)',0,100],['maxX','X max (%)',0,100],['minZ','Z min (%)',0,100],['maxZ','Z max (%)',0,100],
      ['minHeight','Altitude min (m)',-300,300],['maxHeight','Altitude max (m)',-300,300],
      ['maxSlope','Pente max (°)',0,90],['yaw','Orientation (°)',-360,360],['yawVariation','Variation d’angle (°)',0,360],
    ]){
      const label=document.createElement('label'),input=document.createElement('input');label.textContent=name;
      input.type='number';input.min=min;input.max=max;input.step='any';input.value=rule.scatter?.[key]??defaults[key];
      input.onchange=()=>{if(Number.isFinite(input.valueAsNumber))update({scatter:{...rule.scatter,[key]:input.valueAsNumber}});};
      label.append(input);fields.append(label);
    }
    if(rule.scatter){
      const clear=document.createElement('button');clear.type='button';clear.textContent='Réinitialiser la zone';
      clear.onclick=()=>update({scatter:null});filters.append(clear);
    }
    const filterCell=document.createElement('td');filterCell.dataset.wide='';filterCell.append(filters);row.append(filterCell);
    const count=document.createElement('output');
    const distribution=distributions[index]??{count:0,requested:0,area:0};
    count.textContent=distribution.count+' / '+distribution.requested+' · '+distribution.area.toFixed(1)+' m²';
    if((distribution.chunks??1)>1)count.textContent+=' · '+distribution.chunks+' chunks';
    if(distribution.requested>distribution.count)count.textContent+=' · répartition limitée';
    if(rule.collidable)count.textContent+=' · '+terrainCountFormat.format(distribution.collisions??0)+' collisions';
    const cell=add('Affichées / demandées',count,true);
    const remove=document.createElement('button');remove.type='button';remove.textContent='Retirer la ligne';
    remove.onclick=()=>{remember();rules.splice(index,1);sync();};
    cell.append(remove);
    return row;
  }));
}
$('terrain-add-rule').onclick=()=>{
  const piece=current();
  if(!piece?.terrain||piece.terrain.rules.length>=maxTerrainRules)return;
  remember();
  piece.terrain.rules.push(normalizeTerrainRule({seed:piece.terrain.seed+piece.terrain.rules.length}));
  sync();
  $('terrain-rules').lastElementChild?.scrollIntoView({block:'nearest'});
};
$('terrain-stitch').onclick=()=>{
  const piece=current(),neighbor=map.pieces[Number($('terrain-neighbor').value)];
  const width=T.MathUtils.clamp(Number($('terrain-seam-width').value)||1.5,.1,25);
  const result=stitchTerrain(piece,neighbor,width);
  if(!result)return notice('Rapproche les bords à moins de 25 cm.');
  remember();map.pieces[selected]=result.piece;sync();
  notice(result.clipped?'Raccord appliqué. La limite de sculpture a été atteinte.':'Bords raccordés. Ctrl Z pour annuler.');
};
$('terrain-grassTexture-file').onchange=async event=>{
  const file=event.target.files?.[0],piece=current();
  event.target.value='';if(!file||!piece?.terrain)return;
  try{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Format PNG, JPG ou WebP uniquement.');
    const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas');
    const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    const texture=canvas.toDataURL('image/webp',.76);
    if(texture.length>=500000)throw Error('Texture de végétation trop volumineuse (maximum 500 Ko).');
    if(!map.pieces.includes(piece))return;
    remember();piece.terrain.grassTexture=texture;
    sync();notice('Texture d’herbe importée.');
  }catch(error){notice(error.message);}
};
$('terrain-grassTexture-clear').onclick=()=>{
  if(!current()?.terrain)return;
  remember();current().terrain.grassTexture=null;
  sync();
};
if($('terrain-no-stretch'))$('terrain-no-stretch').onchange=event=>{
  const piece=current();if(!piece?.terrain)return;
  remember();
  const next=event.target.checked?(piece.terrain.projection==='regolith'?'regolith':'triplanar'):'flat';
  piece.terrain=normalizeTerrain({...piece.terrain,projection:next},piece.w*piece.d);
  sync();
};
for(const key of ['triangulation','projection'])$('terrain-'+key).onchange=event=>{
  const piece=current();if(!piece?.terrain)return;
  remember();piece.terrain=normalizeTerrain({...piece.terrain,[key]:event.target.value},piece.w*piece.d);sync();
};
$('adaptive-editor-view').onchange=queueRender;
for(const key of terrainFields)$('terrain-'+key).onchange=event=>{
  const piece=current();if(!piece?.terrain)return;
  remember();
  piece.terrain=key==='detail'?resizeTerrain(piece.terrain,Number(event.target.value)):
    normalizeTerrain({...piece.terrain,[key]:Number(event.target.value)},piece.w*piece.d);
  sync();
};
function defaultReliefArea(piece){
  return {x:0,z:0,radius:Math.min(piece.w,piece.d)/4,blend:.5};
}
function changeReliefArea(change){
  const piece=current();
  if(!piece?.terrain)return;
  remember();
  piece.terrain=normalizeTerrain({...piece.terrain,reliefArea:change},piece.w*piece.d);
  sync();
}
$('terrain-relief-local').onchange=event=>{
  const piece=current();
  if(piece?.terrain)changeReliefArea(event.target.checked?defaultReliefArea(piece):null);
};
for(const key of ['x','z','radius','blend'])$('terrain-relief-'+key).onchange=event=>{
  const piece=current(),value=event.target.valueAsNumber;
  if(piece?.terrain?.reliefArea&&Number.isFinite(value))changeReliefArea({...piece.terrain.reliefArea,[key]:value});
};
$('terrain-ore').append(...Object.entries(ores).map(([id,ore])=>new Option(ore.name,id)));
for(const id of ['terrain-diggable','terrain-dig-reset','terrain-ore','terrain-ore-yield',
  ...Object.keys(terrainDigFields).map(key=>'terrain-dig-'+key)])$(id).onchange=()=>{
  const piece=current();
  if(!piece?.terrain)return;
  remember();
  piece.terrain=normalizeTerrain({...piece.terrain,diggable:$('terrain-diggable').checked,
    digResetSeconds:$('terrain-dig-reset').valueAsNumber,ore:$('terrain-ore').value,
    oreYield:$('terrain-ore-yield').valueAsNumber,
    ...Object.fromEntries(Object.entries(terrainDigFields).map(([field,key])=>[key,$('terrain-dig-'+field).valueAsNumber])),
  },piece.w*piece.d);
  sync();
};
$('terrain-reset').onclick=()=>{
  if(!current()?.terrain)return;
  remember();current().terrain.heights=null;sync();
};
if($('terrain-to-freemesh'))$('terrain-to-freemesh').onclick=()=>{
  const piece=current();
  if(!piece?.terrain)return;
  const estTris=2*(piece.terrain.detail??16)**2;
  if(estTris>FREE_MESH_LIMITS.maxTriangles)return notice(`Terrain trop dense (${estTris.toLocaleString('fr-FR')} tris > ${FREE_MESH_LIMITS.maxTriangles.toLocaleString('fr-FR')}). Réduis les cases ou utilise un patch dédié.`);
  const fm=terrainToFreeMesh(piece);
  if(!fm)return notice('Conversion impossible (limite de sommets/triangles dépassée).');
  remember();
  delete piece.terrain;
  piece.freeMesh=fm;
  setTool('sculpt');
  sync();
  notice(`Converti en maillage 3D libre (${(fm.positions.length/3).toLocaleString('fr-FR')} sommets, ${(fm.indices.length/3).toLocaleString('fr-FR')} tris). Ctrl+Z pour annuler.`);
};
if($('brush-dyntopo'))$('brush-dyntopo').onchange=event=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  piece.freeMesh.dyntopo=event.target.checked;
  saveMapNow();
  notice(piece.freeMesh.dyntopo?'Dyntopo activé : le pinceau ajoute des polygones sur les arêtes étirées.':'Dyntopo désactivé : le pinceau déplace uniquement les sommets existants.');
};
if($('brush-dyntopo-edge'))$('brush-dyntopo-edge').onchange=event=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  const v=event.target.valueAsNumber;
  if(!Number.isFinite(v))return;
  piece.freeMesh.maxEdge=T.MathUtils.clamp(v,FREE_MESH_LIMITS.minEdge,FREE_MESH_LIMITS.maxEdge);
  event.target.value=piece.freeMesh.maxEdge;
  saveMapNow();
};
if($('freemesh-remesh-1layer'))$('freemesh-remesh-1layer').onclick=()=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  const t0=performance.now();
  const targetEdge=T.MathUtils.clamp(Number($('brush-dyntopo-edge')?.value)||piece.freeMesh.maxEdge||1.5,FREE_MESH_LIMITS.minEdge,FREE_MESH_LIMITS.maxEdge);
  remember();
  piece.freeMesh.maxEdge=targetEdge;
  const res=isotropicRemeshFreeMesh(piece.freeMesh,{targetEdge,iterations:3});
  if(!res)return notice('Remesh 1 couche impossible sur ce maillage.');
  sync();
  const ms=Math.round(performance.now()-t0);
  notice(`Remesh 1 couche OK (${ms} ms) : ${res.vertices.toLocaleString('fr-FR')} sommets · ${res.triangles.toLocaleString('fr-FR')} tris (+${res.split}/-${res.collapsed}, 0 épaisseur ajoutée). Ctrl+Z pour annuler.`);
};
if($('freemesh-remesh'))$('freemesh-remesh').onclick=()=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  const t0=performance.now();
  const remeshed=voxelRemeshFreeMesh(piece.freeMesh,{targetCells:34,smoothPasses:3,maxTriangles:42_000});
  if(!remeshed)return notice('Remesh Voxel impossible sur ce maillage.');
  remember();
  piece.freeMesh={
    positions:remeshed.positions,
    indices:remeshed.indices,
    dyntopo:piece.freeMesh.dyntopo!==false,
    maxEdge:remeshed.maxEdge,
  };
  sync();
  const ms=Math.round(performance.now()-t0);
  const modeNote=remeshed.mode==='signed'?'SDF signé, 0 gonflement':'coque étanche';
  notice(`Remesh Voxel OK (${ms} ms, ${modeNote}) : ${(remeshed.positions.length/3).toLocaleString('fr-FR')} sommets · ${(remeshed.indices.length/3).toLocaleString('fr-FR')} tris. Ctrl+Z pour annuler.`);
};
if($('freemesh-cleanup'))$('freemesh-cleanup').onclick=()=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  remember();
  const maxEdge=piece.freeMesh.maxEdge??1.5;
  const res=cleanFreeMesh(piece.freeMesh,{
    weldDist:0,
    minArea:0,
    maxAspect:Infinity,
    stripFins:false,
    pruneIslands:true,
    capHoles:true,
    maxHoleLoop:12,
    collapseShort:true,
    minEdge:Math.max(0.14,maxEdge*0.42),
    maxEdge,
    flipEdges:true,
    smoothPasses:2,
  });
  sync();
  notice(`Maillage réparé : -${res.collapsed} arêtes courtes fusionnées, ${res.flipped} diagonales corrigées, ${res.triangles.toLocaleString('fr-FR')} tris propres (0 trou créé).`);
};
if($('freemesh-to-terrain'))$('freemesh-to-terrain').onclick=()=>{
  const piece=current();
  if(!piece?.freeMesh)return;
  const res=freeMeshToTerrain(piece,32);
  if(!res)return notice('Reconversion impossible.');
  remember();
  const yaw=T.MathUtils.degToRad(piece.yaw||0);
  piece.x+=res.dx*Math.cos(yaw)+res.dz*Math.sin(yaw);
  piece.z+=-res.dx*Math.sin(yaw)+res.dz*Math.cos(yaw);
  piece.w=res.w;
  piece.d=res.d;
  delete piece.freeMesh;
  piece.terrain=normalizeTerrain(res.terrain,res.w*res.d);
  sync();
  notice(res.overhangCols>0
    ?`Reconverti en heightfield (32×32). Attention : ${res.overhangCols} zones de surplomb/tunnel ont été aplaties (un heightfield ne stocke qu’une hauteur par X,Z). Ctrl+Z pour annuler.`
    :'Reconverti en Terrain heightfield (32×32). Ctrl+Z pour annuler.');
};
if($('terrain-refine-mesh'))$('terrain-refine-mesh').onclick=()=>{
  const piece=current();
  if(!piece?.terrain)return;
  const cur=piece.terrain.detail??16;
  const next=Math.min(128,Math.max(cur+1,cur*2));
  if(next===cur)return notice('Maillage déjà au maximum recommandé (128×128).');
  remember();
  piece.terrain=resizeTerrain(piece.terrain,next);
  sync();
  notice(`Maillage affiné : ${next}×${next} (${(2*next*next).toLocaleString('fr-FR')} triangles sculptables). Ctrl+Z pour annuler.`);
};
// Aperçu circulaire du pinceau de sculpture, plaqué sur le relief du terrain sélectionné.
const SCULPT_RING_SEGMENTS=64;
const SCULPT_MODE_COLORS={raise:0x6ee7b7,lower:0xf87171,smooth:0x60a5fa,flatten:0xfbbf24,hole:0xf43f5e,fill:0x38bdf8,subdivide:0xa78bfa,simplify:0x94a3b8};
const sculptRingGeo=new T.BufferGeometry();
sculptRingGeo.setAttribute('position',new T.BufferAttribute(new Float32Array(SCULPT_RING_SEGMENTS*3),3));
const sculptCenterGeo=new T.BufferGeometry();
sculptCenterGeo.setAttribute('position',new T.BufferAttribute(new Float32Array(4*3),3));
const sculptRingMat=new T.LineBasicMaterial({color:SCULPT_MODE_COLORS.raise,transparent:true,opacity:0.9,depthTest:false});
const sculptRing=new T.LineLoop(sculptRingGeo,sculptRingMat);
const sculptCenter=new T.LineSegments(sculptCenterGeo,sculptRingMat);
sculptRing.renderOrder=sculptCenter.renderOrder=25;
sculptRing.frustumCulled=sculptCenter.frustumCulled=false;
const sculptRingGroup=new T.Group();
const sculptCellGeo=new T.BufferGeometry();
const sculptCellMat=new T.LineBasicMaterial({color:0xfda4af,transparent:true,opacity:0.95,depthTest:false});
const sculptCellLines=new T.LineSegments(sculptCellGeo,sculptCellMat);
sculptCellLines.renderOrder=26;
sculptCellLines.frustumCulled=false;
sculptCellLines.visible=false;
sculptRingGroup.add(sculptRing,sculptCenter,sculptCellLines);
sculptRingGroup.visible=false;
scene.add(sculptRingGroup);
let lastSculptHit=null;
function hideSculptRing(){
  lastSculptHit=null;
  sculptCellLines.visible=false;
  if(!sculptRingGroup.visible)return;
  sculptRingGroup.visible=false;
  queueRender();
}
function updateSculptCellOutline(piece,wx,wz,radius,mode){
  if(mode!=='hole'&&mode!=='fill'&&mode!=='subdivide'&&mode!=='simplify'){sculptCellLines.visible=false;return;}
  const terrain=piece?.terrain;
  if(!terrain){sculptCellLines.visible=false;return;}
  const {detail}=terrain,w=piece.w,d=piece.d;
  const yaw=T.MathUtils.degToRad(piece.yaw||0);
  const cos=Math.cos(yaw),sin=Math.sin(yaw);
  const rx=wx-piece.x,rz=wz-piece.z;
  const localX=rx*cos-rz*sin,localZ=rx*sin+rz*cos;
  const dx=w/detail,dz=d/detail;
  const gx=(localX/w+0.5)*detail,gz=(localZ/d+0.5)*detail;
  const c0=Math.max(0,Math.floor(gx-radius/dx));
  const c1=Math.min(detail-1,Math.floor(gx+radius/dx));
  const r0=Math.max(0,Math.floor(gz-radius/dz));
  const r1=Math.min(detail-1,Math.floor(gz+radius/dz));
  const rSq=radius*radius;
  const meshPos=selected>=0&&map.pieces[selected]===piece?group.children[selected]?.geometry?.attributes?.position:null;
  const stride=detail+1;
  const toWorld=(fCol,fRow)=>{
    if(meshPos&&Number.isInteger(fCol)&&Number.isInteger(fRow)){
      const i=fRow*stride+fCol;
      if(i<meshPos.count){
        const lx=meshPos.getX(i),lz=meshPos.getZ(i);
        const px=piece.x+lx*cos+lz*sin;
        const pz=piece.z-lx*sin+lz*cos;
        return [px,piece.y+meshPos.getY(i)+0.10,pz];
      }
    }
    const lx=(fCol/detail-0.5)*w,lz=(fRow/detail-0.5)*d;
    const px=piece.x+lx*cos+lz*sin;
    const pz=piece.z-lx*sin+lz*cos;
    return [px,terrainHeight(piece,px,pz)+0.10,pz];
  };
  const verts=[];
  const maxCells=2048;
  let cells=0;
  for(let row=r0;row<=r1&&cells<maxCells;row++){
    const cz=((row+0.5)/detail-0.5)*d;
    for(let col=c0;col<=c1&&cells<maxCells;col++){
      const idx=row*detail+col;
      const level=getTerrainCellLevel(terrain,idx);
      if(mode==='hole'||mode==='fill'){
        if(level>=1){
          const n=1<<level;
          for(let sr=0;sr<n&&cells<maxCells;sr++){
            for(let sc=0;sc<n&&cells<maxCells;sc++){
              const u0=col+sc/n,u1=col+(sc+1)/n,v0=row+sr/n,v1=row+(sr+1)/n;
              let a,b,c,opp;
              for(let tri=0;tri<2&&cells<maxCells;tri++){
                const tfx=tri===0?1/3:2/3,tfz=tri===0?1/3:2/3;
                const tcx=((col+(sc+tfx)/n)/detail-0.5)*w;
                const tcz=((row+(sr+tfz)/n)/detail-0.5)*d;
                if((tcx-localX)**2+(tcz-localZ)**2>rSq)continue;
                const isDel=isTerrainTriHole(terrain,idx,sr,sc,tri);
                if(mode==='hole'&&isDel)continue;
                if(mode==='fill'&&!isDel)continue;
                if(!a){a=toWorld(u0,v0);b=toWorld(u1,v0);c=toWorld(u0,v1);opp=toWorld(u1,v1);}
                const [p0,p1,p2]=tri===0?[a,c,b]:[opp,b,c];
                verts.push(...p0,...p1,...p1,...p2,...p2,...p0);
                cells++;
              }
            }
          }
          continue;
        }
        const flipped=terrainCellFlipped(piece,col,row);
        let a,b,c,opp;
        for(let tri=0;tri<2&&cells<maxCells;tri++){
          const tfx=tri===0?1/3:2/3;
          const tfz=flipped?(tri===0?2/3:1/3):(tri===0?1/3:2/3);
          const tcx=((col+tfx)/detail-0.5)*w;
          const tcz=((row+tfz)/detail-0.5)*d;
          if((tcx-localX)**2+(tcz-localZ)**2>rSq)continue;
          const isDel=isTerrainTriHole(terrain,idx,0,0,tri);
          if(mode==='hole'&&isDel)continue;
          if(mode==='fill'&&!isDel)continue;
          if(!a){a=toWorld(col,row);b=toWorld(col+1,row);c=toWorld(col,row+1);opp=toWorld(col+1,row+1);}
          const [p0,p1,p2]=flipped?(tri===0?[a,c,opp]:[a,opp,b]):(tri===0?[a,c,b]:[opp,b,c]);
          verts.push(...p0,...p1,...p1,...p2,...p2,...p0);
          cells++;
        }
        continue;
      }
      const cx=((col+0.5)/detail-0.5)*w;
      if((cx-localX)**2+(cz-localZ)**2>rSq)continue;
      if(mode==='subdivide'&&level>=2)continue;
      if(mode==='simplify'&&level<=0)continue;
      const a=toWorld(col,row),b=toWorld(col+1,row),c=toWorld(col,row+1),opp=toWorld(col+1,row+1);
      verts.push(...a,...b,...b,...opp,...opp,...c,...c,...a);
      if(level>=1){
        const n=1<<level;
        for(let k=1;k<n;k++){
          const f=k/n;
          verts.push(...toWorld(col+f,row),...toWorld(col+f,row+1));
          verts.push(...toWorld(col,row+f),...toWorld(col+1,row+f));
        }
      }else{
        verts.push(...b,...c);
      }
      cells++;
    }
  }
  if(!cells){sculptCellLines.visible=false;return;}
  const previewColors={hole:0xfda4af,fill:0x7dd3fc,subdivide:0xc4b5fd,simplify:0xcbd5e1};
  sculptCellMat.color.setHex(previewColors[mode]??0xfda4af);
  sculptCellGeo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  sculptCellGeo.computeBoundingSphere();
  sculptCellLines.visible=true;
}
function positionSculptRing(piece,wx,wz){
  const radius=Math.max(0.05,Number($('brush-radius').value)||1);
  const mode=$('terrain-brush').value;
  sculptRingMat.color.setHex(SCULPT_MODE_COLORS[mode]??SCULPT_MODE_COLORS.raise);
  const pos=sculptRingGeo.attributes.position;
  for(let i=0;i<SCULPT_RING_SEGMENTS;i++){
    const a=(i/SCULPT_RING_SEGMENTS)*Math.PI*2;
    const px=wx+Math.cos(a)*radius,pz=wz+Math.sin(a)*radius;
    pos.setXYZ(i,px,terrainHeight(piece,px,pz)+0.08,pz);
  }
  pos.needsUpdate=true;
  const cpos=sculptCenterGeo.attributes.position;
  const cross=Math.min(0.25,radius*0.12);
  cpos.setXYZ(0,wx-cross,terrainHeight(piece,wx-cross,wz)+0.08,wz);
  cpos.setXYZ(1,wx+cross,terrainHeight(piece,wx+cross,wz)+0.08,wz);
  cpos.setXYZ(2,wx,terrainHeight(piece,wx,wz-cross)+0.08,wz-cross);
  cpos.setXYZ(3,wx,terrainHeight(piece,wx,wz+cross)+0.08,wz+cross);
  cpos.needsUpdate=true;
  updateSculptCellOutline(piece,wx,wz,radius,mode);
  lastSculptHit={piece,x:wx,z:wz};
  sculptRingGroup.visible=true;
  queueRender();
}
function terrainHoleFillPoint(piece){
  const baseY=lastSculptHit?.piece===piece?terrainHeight(piece,lastSculptHit.x,lastSculptHit.z):piece.y;
  let point=rayPlane(baseY);
  if(!point)return null;
  const refined=rayPlane(terrainHeight(piece,point.x,point.z));
  if(refined)point=refined;
  const hw=piece.w/2,hd=piece.d/2;
  const yaw=T.MathUtils.degToRad(piece.yaw||0);
  const dx=point.x-piece.x,dz=point.z-piece.z;
  const lx=dx*Math.cos(yaw)-dz*Math.sin(yaw);
  const lz=dx*Math.sin(yaw)+dz*Math.cos(yaw);
  if(Math.abs(lx)>hw+0.01||Math.abs(lz)>hd+0.01)return null;
  return point;
}
function updateSculptRing(canvas,event){
  if(tool!=='sculpt'||canvas!==screen){hideSculptRing();return;}
  const piece=selected>=0?map.pieces[selected]:null;
  const mesh=selected>=0?group.children[selected]:null;
  if((!piece?.terrain&&!piece?.freeMesh)||!mesh){hideSculptRing();return;}
  setEventRay(canvas,event);
  const hit=raycaster.intersectObject(mesh,false)[0];
  let point=hit?.point;
  if(!point&&piece.terrain&&$('terrain-brush').value==='fill'){
    point=terrainHoleFillPoint(piece);
  }
  if(!point){hideSculptRing();return;}
  if(piece.freeMesh){
    const radius=Math.max(0.05,Number($('brush-radius').value)||1);
    const mode=$('terrain-brush').value;
    sculptRingMat.color.setHex(SCULPT_MODE_COLORS[mode]??SCULPT_MODE_COLORS.raise);
    const n=(hit.face?hit.face.normal.clone().transformDirection(mesh.matrixWorld):new T.Vector3(0,1,0)).normalize();
    const t1=new T.Vector3(Math.abs(n.y)<0.9?0:1,Math.abs(n.y)<0.9?1:0,0).cross(n).normalize();
    const t2=new T.Vector3().crossVectors(n,t1).normalize();
    const pos=sculptRingGeo.attributes.position;
    for(let i=0;i<SCULPT_RING_SEGMENTS;i++){
      const a=(i/SCULPT_RING_SEGMENTS)*Math.PI*2;
      const px=point.x+(Math.cos(a)*t1.x+Math.sin(a)*t2.x)*radius+n.x*0.04;
      const py=point.y+(Math.cos(a)*t1.y+Math.sin(a)*t2.y)*radius+n.y*0.04;
      const pz=point.z+(Math.cos(a)*t1.z+Math.sin(a)*t2.z)*radius+n.z*0.04;
      pos.setXYZ(i,px,py,pz);
    }
    pos.needsUpdate=true;
    const cpos=sculptCenterGeo.attributes.position;
    const cross=Math.min(0.25,radius*0.12);
    cpos.setXYZ(0,point.x-t1.x*cross+n.x*0.04,point.y-t1.y*cross+n.y*0.04,point.z-t1.z*cross+n.z*0.04);
    cpos.setXYZ(1,point.x+t1.x*cross+n.x*0.04,point.y+t1.y*cross+n.y*0.04,point.z+t1.z*cross+n.z*0.04);
    cpos.setXYZ(2,point.x-t2.x*cross+n.x*0.04,point.y-t2.y*cross+n.y*0.04,point.z-t2.z*cross+n.z*0.04);
    cpos.setXYZ(3,point.x+t2.x*cross+n.x*0.04,point.y+t2.y*cross+n.y*0.04,point.z+t2.z*cross+n.z*0.04);
    cpos.needsUpdate=true;
    sculptCellLines.visible=false;
    sculptRingGroup.visible=true;
    queueRender();
    return;
  }
  positionSculptRing(piece,point.x,point.z);
}
for(const [id,ev] of [['brush-radius','input'],['brush-radius','change'],['terrain-brush','change']]){
  $(id)?.addEventListener(ev,()=>{
    if(tool==='sculpt'&&lastSculptHit&&map.pieces[selected]===lastSculptHit.piece){
      positionSculptRing(lastSculptHit.piece,lastSculptHit.x,lastSculptHit.z);
    }
  });
}
// Le relief est la donnée de référence. Le pinceau l’édite puis reconstruit la géométrie visible.
// Modifie le terrain via terrain-edit.js et actualise le maillage de prévisualisation.
function applyBrush(canvas,event){
  const mode=$('terrain-brush').value;
  const isHoleMode=mode==='hole'||mode==='fill'||mode==='subdivide'||mode==='simplify';
  setEventRay(canvas,event);
  let hit=raycaster.intersectObjects(pickablePieces,false).find(item=>{
    const p=map.pieces[group.children.indexOf(item.object)];
    return Boolean(p?.terrain||p?.freeMesh);
  });
  let index=hit?group.children.indexOf(hit.object):-1;
  let point=hit?.point;
  if(!hit&&mode==='fill'&&selected>=0&&map.pieces[selected]?.terrain){
    point=terrainHoleFillPoint(map.pieces[selected]);
    if(point)index=selected;
  }
  const piece=map.pieces[index];
  if((!piece?.terrain&&!piece?.freeMesh)||!point)return;
  if(!gesture.recorded){
    remember();gesture.recorded=true;gesture.flattenY=point.y;
    choose(index);$('terrain-controls').open=true;
  }
  if(index!==selected)return;
  if(piece.freeMesh){
    const mesh=group.children[index];
    const invQuat=mesh.quaternion.clone().invert();
    const localPoint=point.clone().sub(mesh.position).applyQuaternion(invQuat);
    const localNormal=hit.face?hit.face.normal.clone().normalize():new T.Vector3(0,1,0);
    const dyntopo=Boolean($('brush-dyntopo')?.checked??piece.freeMesh.dyntopo!==false);
    const maxEdge=T.MathUtils.clamp(Number($('brush-dyntopo-edge')?.value)||piece.freeMesh.maxEdge||1.5,FREE_MESH_LIMITS.minEdge,FREE_MESH_LIMITS.maxEdge);
    piece.freeMesh.dyntopo=dyntopo;
    piece.freeMesh.maxEdge=maxEdge;
    const res=sculptFreeMesh(piece.freeMesh,localPoint,localNormal,{
      mode:mode==='subdivide'||mode==='simplify'?'smooth':mode,
      radius:Number($('brush-radius').value)||3,
      strength:Number($('brush-strength').value)||0.6,
      dyntopo,maxEdge,
    });
    if(!res.changed)return;
    const newGeo=freeMeshGeometry(piece.freeMesh);
    mesh.geometry.dispose();
    mesh.geometry=newGeo;
    if($('freemesh-stats'))$('freemesh-stats').textContent=`${(piece.freeMesh.positions.length/3).toLocaleString('fr-FR')} sommets · ${(piece.freeMesh.indices.length/3).toLocaleString('fr-FR')} triangles`;
    if(res.filledHoles>0)notice(`Trou rebouché (${res.filledHoles} ouverture${res.filledHoles>1?'s':''}).`);
    else if(res.blocked>0)notice(`Épaisseur minimale atteinte (${res.blocked} sommet${res.blocked>1?'s':''} bloqué${res.blocked>1?'s':''}, 0 trou créé).`);
    else if(res.pierced>0)notice(`Parois fusionnées / nettoyées (-${res.pierced} triangle${res.pierced>1?'s':''}).`);
    else if(res.collapsed>0&&res.splitCount>0)notice(`Dyntopo : +${res.splitCount} découpée${res.splitCount>1?'s':''} / -${res.collapsed} fusionnée${res.collapsed>1?'s':''} (${res.triangles.toLocaleString('fr-FR')} tris).`);
    else if(res.collapsed>0)notice(`Dyntopo : -${res.collapsed} arête${res.collapsed>1?'s':''} courte${res.collapsed>1?'s':''} fusionnée${res.collapsed>1?'s':''} (${res.triangles.toLocaleString('fr-FR')} tris).`);
    else if(res.splitCount>0)notice(`Dyntopo : +${res.splitCount} arête${res.splitCount>1?'s':''} découpée${res.splitCount>1?'s':''} (${res.triangles.toLocaleString('fr-FR')} tris).`);
    updateSculptRing(canvas,event);
    selectionBox?.update();paintPlan();queueRender();
    return;
  }
  const brush={mode,radius:Number($('brush-radius').value),strength:Number($('brush-strength').value),target:gesture.flattenY};
  if(!sculptTerrain(piece,point.x,point.z,brush))return;
  if(isHoleMode){
    sync();
    positionSculptRing(piece,point.x,point.z);
    if(mode==='subdivide'||mode==='simplify'){
      const subdivCount=piece.terrain.cellDetail?.length??0;
      notice(mode==='subdivide'
        ?`Zone densifiée (${subdivCount} case${subdivCount>1?'s':''} subdivisée${subdivCount>1?'s':''}).`
        :(subdivCount?`Zone allégée (${subdivCount} case${subdivCount>1?'s':''} encore subdivisée${subdivCount>1?'s':''}).`:'Zone allégée (maillage de base).'));
    }else{
      const holeCount=piece.terrain.holes?.length??0;
      const subHoleCount=piece.terrain.subHoles?.length??0;
      const triHoleCount=piece.terrain.triHoles?.length??0;
      const total=holeCount+subHoleCount+triHoleCount;
      const parts=[];
      if(holeCount)parts.push(`${holeCount} case${holeCount>1?'s':''}`);
      if(subHoleCount)parts.push(`${subHoleCount} sous-case${subHoleCount>1?'s':''}`);
      if(triHoleCount)parts.push(`${triHoleCount} triangle${triHoleCount>1?'s':''}`);
      const detailText=parts.join(' + ');
      notice(mode==='hole'
        ?(total?`Trou percé (${detailText} supprimé${total>1?'s':''}).`:'Terrain intact.')
        :(total?`Trou rebouché (${detailText} restant${total>1?'s':''}).`:'Tous les trous sont rebouchés.'));
    }
    return;
  }
  const mesh=group.children[index];
  updateTerrainGeometry(mesh.geometry,piece);
  positionSculptRing(piece,point.x,point.z);
  selectionBox?.update();paintPlan();queueRender();
}
if ($('view-freecam')) $('view-freecam').onclick=()=>{
  const next=!freecamActive;
  setFreecam(next);
  if(!next&&tool==='view')setTool('move');
};
if ($('view-front')) $('view-front').onclick=()=>{
  if(freecamActive)setFreecam(false,false);
  const target=controls.target;
  const distance=Math.max(10,camera.position.distanceTo(target));
  camera.position.copy(target).add(new T.Vector3(0,0,-distance));
  controls.update();queueRender();
};
if ($('view-side')) $('view-side').onclick=()=>{
  if(freecamActive)setFreecam(false,false);
  const target=controls.target;
  const distance=Math.max(10,camera.position.distanceTo(target));
  camera.position.copy(target).add(new T.Vector3(distance,0,0));
  controls.update();queueRender();
};
$('view-top').onclick=()=>{
  if(freecamActive)setFreecam(false,false);
  const target=controls.target;
  const distance=Math.max(10,camera.position.distanceTo(target));
  camera.position.copy(target).add(new T.Vector3(0,distance,.001));
  controls.update();queueRender();
};
$('view-perspective').onclick=()=>{
  if(freecamActive)setFreecam(false,false);
  camera.position.copy(controls.target).add(new T.Vector3(16,15,24));
  fitViews();
};
$('view-spawn').onclick=()=>{
  // main.js computes the default eye height as .43 + 5 × .088 metres.
  const {x,y,z,yaw}=map.spawn;
  const direction=new T.Vector3(0,0,-1).applyAxisAngle(worldUp,T.MathUtils.degToRad(yaw));
  camera.position.set(x,y+.87,z);
  controls.target.copy(camera.position).addScaledVector(direction,5);
  camera.lookAt(controls.target);
  if(freecamActive){
    freecamEuler.setFromQuaternion(camera.quaternion,'YXZ');
    freecamYaw=freecamEuler.y;
    freecamPitch=T.MathUtils.clamp(freecamEuler.x,-Math.PI*0.49,Math.PI*0.49);
  }
  queueRender();
};
const toolKeys = { v: 'move', c: 'view', g: 'translate', r: 'rotate', s: 'scale', '1': 'block', '2': 'ramp', '3': 'wall', '4': 'spawn', escape: 'move' };
document.addEventListener('keydown', event => {
  if (event.target.closest?.('input, select, textarea, [contenteditable]') || gesture||gizmo.dragging) return;
  const key = event.key.toLowerCase();
  if(freecamActive&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
    if(key==='escape'){
      setFreecam(false);
      if(tool==='view')setTool('move');
      event.preventDefault();
      return;
    }
    if(FREECAM_CODES.has(event.code)){
      freecamKeys.add(event.code);
      event.preventDefault();
      queueRender();
      return;
    }
  }
  if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&key==='enter'&&tool==='wall'){finishWallTrace();event.preventDefault();return;}
  if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&key==='m'){toggleWire();event.preventDefault();return;}
  if(key==='escape'&&entityEditor.cancelPlacement()){event.preventDefault();return;}
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') { if (event.shiftKey) redo(); else undo(); }
    else if (key === 'y') redo();
    else if (key === 'd') duplicatePiece();
    else return;
  } else if (event.altKey) return;
  else if (toolKeys[key]) setTool(toolKeys[key]);
  else if (key === 'f') fitViews();
  else if (key === 'delete' || key === 'backspace') removePiece();
  else return;
  event.preventDefault();
});

const diagnosticBoxes=new T.Group();scene.add(diagnosticBoxes);
function geometryStats(root){
  let triangles=0,vertices=0,instances=0;
  root.traverse(node=>{
    if(!node.isMesh||!node.visible||node.name==='model-selection-volume'||node.name==='portal-selection-volume'||!node.geometry?.attributes.position)return;
    const geometry=node.geometry,count=node.isInstancedMesh?node.count:1;
    vertices+=geometry.attributes.position.count;
    triangles+=(geometry.index?.count??geometry.attributes.position.count)/3*count;
    if(node.isInstancedMesh)instances+=count;
  });
  return {triangles,vertices,instances};
}
function formatMeshStats(stats){
  const number=value=>Math.round(value).toLocaleString('fr-FR');
  return number(stats.triangles)+' triangles (2 par case) · '+number(stats.vertices)+' sommets stockés'+
    (stats.instances?' · '+number(stats.instances)+' instances':'');
}
function collectMeshStats(){
  pieceMeshStats=group.children.map(geometryStats);
  sceneMeshStats={triangles:0,vertices:0,instances:0,heavy:-1};
  for(const [index,stats] of pieceMeshStats.entries()){
    for(const key of ['triangles','vertices','instances'])sceneMeshStats[key]+=stats[key];
    if(sceneMeshStats.heavy<0||stats.triangles>pieceMeshStats[sceneMeshStats.heavy].triangles)sceneMeshStats.heavy=index;
  }
  $('scene-mesh-stats').textContent='Objets de la carte · '+formatMeshStats(sceneMeshStats);
  const heavy=sceneMeshStats.heavy;
  $('scene-heavy-mesh').textContent=heavy<0?'':'Plus détaillé · '+map.pieces[heavy].name+' · '+formatMeshStats(pieceMeshStats[heavy]);
  $('scene-select-heavy').disabled=heavy<0;
}
$('scene-select-heavy').onclick=()=>{
  const index=sceneMeshStats?.heavy??-1;
  if(index<0)return;
  choose(index);
  window.setInspectorTab('object');
  $('focus-piece').click();
};
function updateDebugStats(){
  if(!$('debug-stats'))return;
  const tris=renderer.info.render.triangles;
  const count=map?.pieces?.length??0;
  $('debug-stats').textContent=count+' éléments · '+tris.toLocaleString('fr-FR')+' triangles au rendu · espace '+(map?.worldSize??240)+' m';
}
const wireMaterials=new Map();
const textureMaterials=new Map();
function refreshDiagnostics(){
  for(const box of [...diagnosticBoxes.children]){diagnosticBoxes.remove(box);box.geometry.dispose();box.material.dispose();}
  grid.visible=$('debug-grid').checked;
  for(const [material,original] of wireMaterials)material.wireframe=original;
  wireMaterials.clear();
  for(const [material,saved] of textureMaterials){
    material.map=saved.map;
    material.normalMap=saved.normalMap;
    material.needsUpdate=true;
  }
  textureMaterials.clear();
  const wire=$('debug-wire').checked;
  const showTex=mapShowTextures;
  $('view-wire').setAttribute('aria-pressed',String(wire));
  $('view-wire').textContent=wire?'Quitter le maillage':'Maillage';
  for(const mesh of visiblePieceMeshes){
    const veg=mesh.userData.vegetation;
    if(veg)veg.visible=!isPieceGhosted(group.children.indexOf(mesh))&&!wire;
    if(wire||!showTex)mesh.traverse(node=>{
      if(veg){
        let inVeg=false;
        for(let cur=node;cur;cur=cur.parent)if(cur===veg){inVeg=true;break;}
        if(inVeg)return;
      }
      if(!node.isMesh||!node.material)return;
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        if(!material)continue;
        if(wire&&'wireframe' in material){
          if(!wireMaterials.has(material))wireMaterials.set(material,material.wireframe);
          material.wireframe=true;
        }
        if(!showTex&&(material.map||material.normalMap)){
          if(!textureMaterials.has(material))textureMaterials.set(material,{map:material.map,normalMap:material.normalMap});
          material.map=null;
          material.normalMap=null;
          material.needsUpdate=true;
        }
      }
    });
    if($('debug-hitboxes').checked){
      const index=group.children.indexOf(mesh),piece=map.pieces[index];
      if(piece?.model){
        const dimensions=new T.Vector3(piece.w,piece.h,piece.d);
        const staticHulls=piece.solid&&!piece.model.parts.some(part=>part.hinge||part.reaction)
          ?modelStaticCollisionGeometries(piece.model,dimensions):null;
        if(staticHulls){
          for(const hull of staticHulls){
            const wire=new T.LineSegments(new T.WireframeGeometry(hull),new T.LineBasicMaterial({color:'#fa9945'}));
            hull.dispose();
            wire.position.copy(mesh.position);
            wire.quaternion.copy(mesh.quaternion);
            diagnosticBoxes.add(wire);
          }
          continue;
        }
        const zones=modelCollisionZones(piece.model,dimensions);
        if(zones){
          for(const zone of zones){
            const geometry=new T.BoxGeometry(...zone.size);
            const wire=new T.Mesh(geometry,new T.MeshBasicMaterial({color:zone.mode==='trigger'?'#64dbf0':'#fa9945',wireframe:true}));
            wire.position.copy(zone.center).applyQuaternion(mesh.quaternion).add(mesh.position);
            wire.quaternion.copy(mesh.quaternion);diagnosticBoxes.add(wire);
          }
        }else{
          const geometry=modelCollisionGeometry(piece.model,dimensions);
          const wire=new T.Mesh(geometry,new T.MeshBasicMaterial({color:'#fa9945',wireframe:true,transparent:true,opacity:.95}));
          wire.position.copy(mesh.position);wire.rotation.copy(mesh.rotation);diagnosticBoxes.add(wire);
        }
      }else if(piece?.primitive==='ramp'||piece?.primitive==='arch'||piece?.primitive==='stairs'||piece?.primitive==='vault'){
        const wire=new T.LineSegments(new T.WireframeGeometry(mesh.geometry),new T.LineBasicMaterial({color:'#fa9945'}));
        wire.position.copy(mesh.position);
        wire.quaternion.copy(mesh.quaternion);
        wire.scale.copy(mesh.scale);
        diagnosticBoxes.add(wire);
      }else diagnosticBoxes.add(new T.BoxHelper(mesh,'#fa9945'));
    }
  }
  queueRender();
}
function toggleWire(){
  $('debug-wire').checked=!$('debug-wire').checked;
  mapViewSettings?.setState({wireframe:$('debug-wire').checked},{silent:true});
  refreshDiagnostics();
}
$('view-wire').onclick=toggleWire;
for(const id of ['debug-grid','debug-wire','debug-hitboxes'])$(id).onchange=()=>{
  if(id==='debug-grid'||id==='debug-wire'){
    mapViewSettings?.setState({
      grid:$('debug-grid').checked,
      wireframe:$('debug-wire').checked,
    },{silent:true});
  }
  refreshDiagnostics();
};
$('snap').addEventListener('change',()=>{
  mapViewSettings?.setState({snap:Number($('snap').value)},{silent:true});
});
// Mount shared R150 ⚙ Paramètres de vue popover into the 3D viewport header strip.
{
  const vpActions=document.querySelector('.view-3d .view-header .actions');
  if(vpActions){
    const mapSnapOptions=[...$('snap').options].map(opt=>({value:opt.value,label:opt.textContent}));
    const applyMapViewSettings=(next,changed)=>{
      const set=new Set(changed??['workLight','workLightPower','grid','wireframe','showTextures','mask','snap']);
      if(set.has('workLight'))$('work-light').checked=next.workLight;
      if(set.has('workLightPower'))$('work-light-power').value=String(next.workLightPower);
      if(set.has('workLight')||set.has('workLightPower'))applyEnvironmentPreview();
      if(set.has('grid'))$('debug-grid').checked=next.grid;
      if(set.has('wireframe'))$('debug-wire').checked=next.wireframe;
      if(set.has('showTextures'))mapShowTextures=next.showTextures;
      if(set.has('snap')){
        const match=[...$('snap').options].find(opt=>Math.abs(Number(opt.value)-next.snap)<1e-6);
        if(match)$('snap').value=match.value;
        showGhost(null);
      }
      if(set.has('mask')){
        mapViewMask=next.mask;
        refreshPieceVisibility();
      }else if(set.has('grid')||set.has('wireframe')||set.has('showTextures')){
        refreshDiagnostics();
      }
    };
    mapViewSettings=createViewSettingsPopover({
      id:'map-view-settings',
      scope:'map',
      defaults:{
        workLight:$('work-light').checked,
        workLightPower:Number.isFinite($('work-light-power').valueAsNumber)?$('work-light-power').valueAsNumber:1,
        grid:$('debug-grid').checked,
        wireframe:$('debug-wire').checked,
        showTextures:true,
        mask:'all',
        snap:Number.isFinite(Number($('snap').value))?Number($('snap').value):0.25,
      },
      masks:[
        {value:'all',label:'Tout afficher'},
        {value:'solid',label:'Solides uniquement'},
        {value:'non-solid',label:'Non solides / zones'},
        {value:'models',label:'Modèles 3D'},
        {value:'terrain',label:'Terrains & eau'},
      ],
      snapOptions:mapSnapOptions,
      onChange:applyMapViewSettings,
    });
    const focusBtn=$('focus-3d');
    if(focusBtn&&focusBtn.parentNode===vpActions)vpActions.insertBefore(mapViewSettings.element,focusBtn);
    else vpActions.append(mapViewSettings.element);
    applyMapViewSettings(mapViewSettings.getState());
  }
}
$('debug-coords').onchange=()=>{if(!$('debug-coords').checked)updateDebugStats();};
for(const canvas of [screen,plan])canvas.addEventListener('pointermove',event=>{
  if(!$('debug-coords').checked||gesture||planPan)return;
  const hit=pointUnderPointer(canvas,event);
  if(!hit)return;
  const point=hit.point;
  $('debug-stats').textContent='X '+point.x.toFixed(2)+' · Y '+point.y.toFixed(2)+' · Z '+point.z.toFixed(2)+' m · '+map.pieces.length+' éléments';
});
const worldEditor=createWorldEditor($('world-dialog'),{
  map:()=>map,piece:()=>current(),save:pendingSave,
  blank:()=>parseMap({format:'gorilla-lab-map',version:1,name:'Nouvelle carte',worldSize:48,
    spawn:{x:0,y:.06,z:3},pieces:[makePiece({name:'Sol',x:0,y:-.2,z:0,w:28,h:.4,d:28,material:9})]}),
  load(next){
    loadMap(next,'Carte du projet ouverte.');
    undoStack.length=0;redoStack.length=0;syncHistoryButtons();
  },
  change(edit){remember();edit();sync();},
  suggestArrival(){
    const part=current();
    return part?{x:part.x,z:part.z,y:part.y+part.h/2+.06,yaw:part.yaw}:map.spawn;
  },
  createLink(worldLink){
    if(map.pieces.length>=maxPieces)throw Error('Limite de pièces atteinte.');
    const {x,y,z,yaw=0}=map.spawn,radians=T.MathUtils.degToRad(yaw);
    addPiece(makePiece({name:worldLink.mode==='use'?'Commande de transfert':'Passage',
      x:x-2.5*Math.sin(radians),y:y+1.05,z:z-2.5*Math.cos(radians),yaw,
      w:1.55,h:2.1,d:.38,color:'#6accd0',solid:false,worldLink}));
  },
});

portalEditor=createPortalEditor({
  getMap:()=>map,
  setMap:next=>{map=next;},
  getPiece:current,
  getCamera:()=>camera,
  getControls:()=>controls,
  addPiece,
  choose,
  remember,
  parseMap,
  sync,
  notice,
  setInspectorTab:tab=>window.setInspectorTab(tab),
  focusDestination(dest){
    if(freecamActive)setFreecam(false,false);
    const offset=camera.position.clone().sub(controls.target);
    if(offset.length()<2||offset.length()>80)offset.set(8,6,10);
    controls.target.set(dest.x,dest.y,dest.z);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    planRange.cx=dest.x;
    planRange.cz=dest.z;
    paintPlan();
    queueRender();
  },
});

async function startEditor(){
let loadedActive=false;
const loadExerciseMap=()=>{
  if(exercise==='blackwater')return parseMap(blackwaterLab());
  if(exercise==='poolroom')return parseMap(poolRoom());
  if(exercise==='mining')return parseMap(miningCourse());
  if(exercise==='validation')return parseMap(createValidationCourse());
  if(exercise==='lunar')return parseMap(createLunarCourse());
  if(exercise==='signal')return parseMap(signalCourse());
  if(entityDemo)return parseMap(entityExercise());
  return null;
};
try {
  let loadedFromGame=false;
  if(editorParams.get('project')==='1'){
    await worldEditor.restore(editorParams.get('card'));
    loadedActive=Boolean(worldEditor.active);
  }else if(editorParams.get('fromGame')==='1'){
    const raw=await readLocalMap('gorilla-lab-editor-from-game');
    if(raw){
      map=parseMap(raw);loadedFromGame=true;loadedActive=true;
      await writeLocalMap(draftKey,JSON.stringify(map)).catch(()=>{});
      const cleanUrl=new URL(location.href);
      cleanUrl.searchParams.delete('fromGame');
      history.replaceState(history.state,'',cleanUrl);
    }
  }
  const draft = worldEditor.active||loadedFromGame?null:await readLocalMap(draftKey);
  if (draft) {
    const saved=parseMap(draft);
    // Previously just opening the editor automatically saved the demo as a draft.
    if(JSON.stringify(saved)!==JSON.stringify(exampleMap())){
      if(saved.arenaBase&&!saved.editableArena){
        const defaults=defaultMap(),knownAssets=new Set(saved.pieces.map(piece=>piece.model?.assetId).filter(Boolean));
        const knownScenery=new Set(saved.pieces.map(piece=>piece.sceneryId).filter(Boolean));
        const additions=defaults.pieces.filter(piece=>(piece.model?.assetId&&!knownAssets.has(piece.model.assetId))||
          (piece.sceneryId&&!knownScenery.has(piece.sceneryId)));
        if(additions.length&&saved.pieces.length+additions.length<=maxPieces){saved.pieces.push(...additions);saved.assetLayer=true;saved.editableArena=true;map=parseMap(saved);
          notice('Carte mise à niveau : relief, objets et éléments du Spawn désormais éditables.');
        }else map=saved;
      }else map=saved;
      loadedActive=true;
    }
  }
} catch {}
if(!loadedActive){
  const exMap=loadExerciseMap();
  map=exMap??defaultMap();
}
applyEditedModel();
await applyEditedEntity();
setTool('move');
sync();
resizeRenderer();
resizePlan();
fitViews();
applyLayout();
if(exercise==='poolroom'){
  choose(map.pieces.findIndex(piece=>piece.water));window.setInspectorTab('water');
}
if(entityDemo||requestedEntity||editorParams.get('tab')==='entities')window.setInspectorTab('entities');
if(requestedEntity){
  const url=new URL(location.href);
  url.searchParams.delete('entity');
  history.replaceState(history.state,'',url);
  document.body.classList.remove('inspector-hidden');
  resizeRenderer();resizePlan();
  const error=entityEditor.startSculptPlacement(requestedEntity);
  notice(error??'Clique sur un sol dans la vue 3D ou sur le plan pour poser ton entité.');
}
if(requestedModel){
  const selectedFromFoundry=modelLibrary.find(model=>model.id===requestedModel);
  if(selectedFromFoundry){
    $('place-model').click(); // tool + library popup: discoverable handoff
    notice('« '+selectedFromFoundry.name+' » est prêt à être placé. Clique dans la vue 3D ou sur le plan.');
  }else{
    notice('Modèle introuvable dans ce navigateur. Enregistre-le dans l’atelier des modèles, puis réessaie.');
  }
}


editorTrace('démarrage terminé',{version:__LAB_RELEASE__,name:map.name,pièces:map.pieces.length});

}
startEditor();
