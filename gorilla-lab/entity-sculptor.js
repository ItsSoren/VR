import {maxEntityFileBytes,readSculptEntityFile,writeSculptEntityFile} from './sculpt-entity-file.js';
import {createSculptReactionEditor} from './sculpt-reaction-editor.js';
import {createSculptContactQueries,maxSculptContacts,normalizeSculptContacts} from './sculpt-contacts.js';
import {sculptThicknessGuard} from './sculpt-thickness.js';
import {mergeGeometries,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {sculptBrushAxes} from './sculpt-surface-paint.js';
import {clipDuration,keyTimes,sampleSculptClip,moveSculptKey,insertSculptKey,resizeSculptClip,fitSculptPreset,removeSculptKey,minKeyGap,maxKeyGap} from './sculpt-timeline.js';
import {larryBuffer,larryClips} from './larry-audio.js';
import {openAudioStudio} from './audio-studio.js';
import {synthesizeMapSound} from './map-audio-clips.js';
import {ambientSounds,normalizeSoundAssets,surfaceSounds} from './map-audio-format.js';
import * as T from 'three';
import {openTextureStudio} from './texture-studio.js';
import {defaultSculptClips,sculptFrames,sculptGroup,sculptLoop,sculptGroups,sculptGroupSlots,sculptSlotName,maxSculptVariants} from './sculpt-motion.js';
import {sculptPreset,applyLarryTexture} from './larry-model.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {readSculpts,normalizeSculpt,normalizeSculptSubparts,normalizeAvatarMeta,maxAvatarVrVertices,maxSculptSubparts,sculptSubpartShapes,sculptStorage,sculptJoints,sculptStates,sculptPose,maxSculptVertices,sculptTextureZones,sculptRigJoints,maxExtraBones,maxPaintZones,maxSculptTextureLength,sculptTextureScale,sculptTexturePlacement,sculptHitbox,sculptFinishes,scaleSculpt,sculptBounds} from './sculpt-format.js';
import {avatarPartsToSculpt,equippedSculptAvatarKey,vrAvatarBudgetReport} from './character-rig.js';
import {readModelPack} from './model-pack.js';
import {readLocalMap,writeLocalMap} from './map-storage.js';
import {entityEditKey,safeUuid} from './editor-entities.js';
import {createViewSettingsPopover,createTransformToolGroup} from './editor-shell.js';
import {
  sculptNeighbors,
  refineSculpt,
  simplifySculpt,
  sculptInfluence,
  shapeSculpt,
  sculptFalloffNames,
  createStrokeSampler,
  createSculptDeltaHistory,
  createSculptScratch,
  getCachedAdjacency,
  applySculptPositionsInPlace,
  createBrushRingPreview,
  createBrushRingGeometry,
  updateBrushRingGeometry,
} from './sculpt-brush.js';
import {sculptGeometry,sculptVertices,sculptRig,materializeSculpt,applySculptPose,makeSubpartGeometry} from './sculpt-rig.js';

export function openEntitySculptor({canvas,renderer,onClose,onOpenAvatar}){
  const models=readSculpts(localStorage);
  const params=new URLSearchParams(location.search);
  const requested=params.get('entity');
  const editingMapEntity=params.get('editMapEntity')==='1';
  let stagedMapEntity=null;
  let activeSculptSubtab='brush';
  const make=(tag,className,markup)=>{
    const element=document.createElement(tag);element.className=className;element.innerHTML=markup;return element;
  };
  const toolbar=make('div','sculpt-toolbar',`
    <div class="es-ribbon-group">
      <select data-ui="library" aria-label="Entit&eacute; enregistr&eacute;e"></select>
      <input data-ui="name" aria-label="Nom" maxlength="36" hidden>
      <button type="button" data-ui="sphere">Nouvelle sph&egrave;re</button>
      <button type="button" data-ui="cube">Nouveau cube</button>
    </div>
    <span class="es-ribbon-sep" aria-hidden="true"></span>
    <div class="es-ribbon-group">
      <button class="strong" type="button" data-ui="save">Enregistrer l&rsquo;entit&eacute;</button>
      <button class="strong" type="button" data-ui="apply-map" hidden>Appliquer &agrave; la carte</button>
      <button type="button" data-ui="place">Placer sur la carte</button>
    </div>`);
  const brushes=[
    ['snakeHook','K','Allonger','Tire une corne ou un membre effilé dans la direction du trait'],
    ['grab','G','Déplacer','Déplace le volume sous la brosse'],
    ['draw','D','Relief','Ajoute du volume organique le long de la surface'],
    ['carve','C','Creuser','Creuse un sillon net vers l’intérieur'],
    ['clay','A','Argile','Comble les creux et lisse vers le plan moyen'],
    ['clayStrips','T','Bandes','Dépose des bandes de matière orientées le long du trait'],
    ['inflate','I','Gonfler','Fait gonfler le volume le long des normales locales'],
    ['flatten','L','Aplatir','Aplanit la surface vers le plan moyen sous la brosse'],
    ['crease','E','Pli','Crée un pli net en pincement + creux en V'],
    ['smooth','S','Lisser','Lissage Taubin sans rétrécir le volume'],
    ['pinch','P','Pincer','Resserre les sommets vers l’axe du trait'],
    ['refine','B','Densifier','Subdivise les grandes arêtes sous la brosse'],
    ['simplify','N','Simplifier','Réduit les triangles par décimation QEM sous la brosse'],
  ];
  const brushBtn=key=>{
    const [,letter,label,title]=brushes.find(([name])=>name===key);
    return `<button type="button" class="rail-btn" data-brush="${key}" title="${title} (${letter})"><span>${letter}</span><span>${label}</span></button>`;
  };
  const railQuickShapes=[
    ['sphere','Sphère','Sphère',{}],
    ['box','Cube','Bloc',{}],
    ['capsule','Capsule','Capsule / Tentacule',{scale:[.14,.42,.14]}],
    ['cone','Cône','Cône / Corne',{scale:[.14,.36,.14]}],
    ['torus','Tore','Tore / Paupière',{scale:[.36,.22,.22]}],
    ['ring','Anneau','Anneau / Iris',{scale:[.28,.28,.12]}],
  ];
  const rail=make('nav','tool-rail es-rail sculpt-rail es-sculpt-rail-compact',`
    <div class="rail-split es-rail-divider"></div>
    <span class="es-rail-cat">FORMER</span>
    ${['snakeHook','grab','draw','carve','clay','clayStrips','inflate'].map(brushBtn).join('')}
    <span class="es-rail-cat">FINIR</span>
    ${['flatten','crease','smooth','pinch'].map(brushBtn).join('')}
    <span class="es-rail-cat">MAILLAGE</span>
    ${['refine','simplify'].map(brushBtn).join('')}
    <div class="rail-split es-rail-divider"></div>
    <span class="es-rail-cat">FORMES</span>
    ${railQuickShapes.map(([shape,label])=>`<button type="button" class="rail-btn" data-rail-add="${shape}" title="Ajouter un sous-objet : ${label}"><span>＋</span><span>${label}</span></button>`).join('')}
  `);
  const sculptTransformGroup=createTransformToolGroup({
    active:null,
    onSelect(id){
      toolMode=id;
      cursor(null);
      if(id==='select'){
        setSubGizmoMode('off');
      }else{
        if(gizmoTarget==='subpart'&&!(activeSubIndex>=0&&activeSubIndex<(data?.subparts?.length??0))){
          gizmoTarget='body';
          activeSubIndex=-1;
        }
        setSubGizmoMode(id);
      }
      syncLeftRailHighlight();
      const targetLabel=gizmoTarget==='subpart'&&data?.subparts?.[activeSubIndex]
        ?`« ${data.subparts[activeSubIndex].name??'forme'} »`
        :'l’entité entière (corps)';
      status(id==='select'
        ?`Mode Sélection — clique le corps entier ou une forme ajoutée (${targetLabel}).`
        :`Mode ${id==='translate'?'Déplacer':id==='rotate'?'Tourner':'Échelle'} actif sur ${targetLabel}. Clique une brosse pour sculpter.`);
    },
  });
  rail.prepend(sculptTransformGroup.element);
  rail.setAttribute('aria-label','Outils et brosses de sculpture');
  const inspector=make('aside','side sculpt-inspector',`
        <h2>Entit&eacute;s &amp; Avatars</h2>
        <div class="sculpt-tabs" aria-label="Mode de travail">
          <button data-ui="sculpt-tab">Sculpture</button>
          <button data-ui="motion-tab">Squelette</button>
          <button data-ui="animation-tab">Animations</button>
          <button data-ui="textures-tab">Textures</button>
        </div>
        <select data-ui="mode" hidden><option value="sculpt">Sculpture</option><option value="motion">Squelette</option><option value="animation">Animations</option><option value="textures">Textures</option></select>
        <div data-ui="sculpt">
          <nav class="es-sculpt-subtabs" aria-label="Sous-onglets Sculpture">
            <button type="button" data-ui="subtab-brush" data-subtab="brush" aria-pressed="true">Brosse</button>
            <button type="button" data-ui="subtab-objects" data-subtab="objects" aria-pressed="false">Objets / Kit</button>
            <button type="button" data-ui="subtab-mesh" data-subtab="mesh" aria-pressed="false">Maillage</button>
            <button type="button" data-ui="subtab-identity" data-subtab="identity" aria-pressed="false">Identité</button>
            <button type="button" data-ui="subtab-textures" data-subtab="textures" aria-pressed="false">Textures</button>
          </nav>
          <div data-ui="panel-brush">
            <label>Rayon <input data-ui="radius" type="range" min="8" max="160" step="1" value="52"></label>
            <label data-ui="spacing-label" hidden>Taille des ar&ecirc;tes <input data-ui="spacing" type="range" min="3" max="34" step="1" value="11"><span data-ui="spacing-value">11 px</span></label>
            <label data-ui="strength-label">Intensit&eacute; <input data-ui="strength" type="range" min=".05" max="1" step=".05" value=".65"></label>
            <label>Courbe d’att&eacute;nuation
              <select data-ui="falloff">
                <option value="smooth">Douce</option>
                <option value="sharp">Vive</option>
                <option value="sphere">Sph&eacute;rique</option>
                <option value="flat">Plate</option>
                <option value="tip">Pointe</option>
                <option value="linear">Lin&eacute;aire</option>
              </select>
            </label>
            <label>Espacement du trait <output data-ui="stroke-spacing-value">2 cm</output><input data-ui="stroke-spacing" type="range" min="0.5" max="10" step="0.5" value="2"></label>
            <label>Souris paresseuse <output data-ui="lazy-mouse-value">0 cm</output><input data-ui="lazy-mouse" type="range" min="0" max="12" step="0.5" value="0"></label>
            <label><input data-ui="mirror" type="checkbox" checked> Sym&eacute;trie gauche / droite</label>
            <label><input data-ui="adaptive" type="checkbox" checked> Ajouter des polygones sous la brosse</label>
            <div data-ui="thickness-options" hidden>
              <label><input data-ui="protect-shell" type="checkbox" checked> Protéger la paroi opposée</label>
              <label>Épaisseur minimale (mm) <input data-ui="min-thickness" type="number" min="1" max="200" value="10" step="1"></label>
            </div>
            <div data-ui="simplify-options" hidden>
              <label>Application <select data-ui="simplify-mode"><option value="brush">Pinceau · cliquer ou glisser</option><option value="zone">Zone · plusieurs passes au clic</option></select></label>
              <label>Réduction <input data-ui="simplify-strength" type="range" min="0" max="100" step="5" value="55"><output data-ui="simplify-percent">55 %</output></label>
              <output data-ui="simplify-estimate" role="status">Survole une zone pour estimer le gain.</output>
            </div>
            <div class="entity-actions"><button data-ui="undo">Annuler</button> <button data-ui="redo">R&eacute;tablir</button></div>
            <p data-ui="hint"></p>
          </div>
          <div data-ui="panel-objects" hidden>
          <fieldset style="margin:6px 0;padding:7px;border:1px solid #48736a;border-radius:5px;display:grid;gap:6px">
            <legend>Sous-objets indépendants (non fusionnés)</legend>
            <div class="entity-actions">
              <button type="button" data-ui="sub-add-sphere">+ Sphère</button>
              <button type="button" data-ui="sub-add-ring">+ Anneau</button>
              <button type="button" data-ui="sub-add-torus">+ Tore</button>
              <button type="button" data-ui="sub-add-cone">+ Cône</button>
              <button type="button" data-ui="sub-add-capsule">+ Capsule</button>
              <button type="button" data-ui="sub-add-box">+ Bloc</button>
              <button type="button" data-ui="sub-preset-eye" class="strong">👁 Œil géant</button>
            </div>
            <label>Calque actif <select data-ui="sub-list"></select></label>
            <div data-ui="sub-editor" hidden style="display:grid;gap:5px">
              <div class="entity-actions">
                <button type="button" data-ui="sub-gizmo-translate" aria-pressed="true" title="Déplacer en 3D">✣ Déplacer</button>
                <button type="button" data-ui="sub-gizmo-rotate" aria-pressed="false" title="Tourner en 3D">⟳ Tourner</button>
                <button type="button" data-ui="sub-gizmo-scale" aria-pressed="false" title="Redimensionner en 3D">⤢ Échelle</button>
                <button type="button" data-ui="sub-gizmo-off" aria-pressed="false" title="Masquer le gizmo pour sculpter le corps">Brosse</button>
              </div>
              <div class="entity-actions">
                <button type="button" data-ui="sub-dup" title="Dupliquer (Ctrl+D)">⧉ Dupliquer</button>
                <button type="button" data-ui="sub-del" title="Supprimer (Suppr)">⌫ Supprimer</button>
              </div>
              <label>Nom <input data-ui="sub-name" maxlength="28"></label>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">
                <label>Forme <select data-ui="sub-shape">
                  <option value="sphere">Sphère</option><option value="box">Bloc</option>
                  <option value="capsule">Capsule</option><option value="cone">Cône</option>
                  <option value="cylinder">Cylindre</option><option value="torus">Tore</option><option value="ring">Anneau</option>
                </select></label>
                <label>Os attaché <select data-ui="sub-bone"></select></label>
              </div>
              <fieldset><legend>Position XYZ (m)</legend><div data-ui="sub-pos" style="display:flex;gap:4px"></div></fieldset>
              <fieldset><legend>Rotation XYZ (°)</legend><div data-ui="sub-rot" style="display:flex;gap:4px"></div></fieldset>
              <fieldset><legend>Taille XYZ (m)</legend><div data-ui="sub-scale" style="display:flex;gap:4px"></div></fieldset>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">
                <label>Couleur <input data-ui="sub-color" type="color"></label>
                <label>Lueur <input data-ui="sub-emissive" type="color"></label>
              </div>
              <div class="entity-actions">
                <button type="button" data-ui="sub-paint" title="Peindre directement la texture du sous-objet (iris, pupille, veines…)">🎨 Peindre texture</button>
                <button type="button" data-ui="sub-tex-import" title="Importer une image PNG/JPG/WebP sur ce sous-objet">Importer</button>
                <button type="button" data-ui="sub-tex-clear" title="Retirer la texture">Retirer</button>
              </div>
              <input type="file" data-ui="sub-tex-file" accept="image/png,image/jpeg,image/webp" hidden>
              <label>Rugosité <input data-ui="sub-rough" type="range" min="0" max="1" step=".05"></label>
              <label>Intensité lueur <input data-ui="sub-glow" type="range" min="0" max="4" step=".1"></label>
              <label><input data-ui="sub-mirror" type="checkbox"> Symétrie X (miroir)</label>
            </div>
          </fieldset>
          <fieldset style="margin:6px 0;padding:7px;border:1px solid #486270;border-radius:5px">
            <legend>Kit Monstre (soudé au corps)</legend>
            <div class="entity-actions">
              <button type="button" data-ui="kit-head">+ Tête</button>
              <button type="button" data-ui="kit-arms">+ Bras ×2</button>
              <button type="button" data-ui="kit-horns">+ Cornes ×2</button>
              <button type="button" data-ui="kit-eyes">+ Yeux ×2</button>
              <button type="button" data-ui="kit-jaw">+ Mâchoire</button>
              <button type="button" data-ui="kit-spikes">+ Épines</button>
              <button type="button" data-ui="kit-tail">+ Queue</button>
            </div>
            <p class="hint" style="margin:4px 0 0;font-size:10.5px;color:#9eb5c4">[ / ] rayon · Shift+clic lisser · 1/3/7 vues · F cadrer · Ctrl+Z/Y</p>
          </fieldset>
          <details>
            <summary>Ajouter des membres ou assembler deux maillages</summary>
            <label>Pièce <select data-ui="mesh-part"></select></label>
            <label>Placement <select data-ui="mesh-side"><option value="one">Une pièce</option><option value="pair">Paire gauche / droite</option></select></label>
            <label>Taille <input data-ui="mesh-size" type="number" min=".05" max="2" step=".05" value=".65"></label>
            <fieldset><legend>Centre XYZ (m)</legend><div data-ui="mesh-position" style="display:flex;gap:4px"></div></fieldset>
            <button data-ui="mesh-merge">Assembler au maillage</button>
          </details>
          </div>
          <div data-ui="panel-mesh" hidden>
            <p data-ui="mesh-count"></p>
            <fieldset style="margin:6px 0;padding:7px;border:1px solid #486270;border-radius:5px;display:grid;gap:5px">
              <legend>Échelle globale (permanente)</legend>
              <output data-ui="scale-dims" class="es-scale-dims">L 0,00 × H 0,00 × P 0,00 m</output>
              <div class="es-scale-row">
                <button type="button" data-ui="scale-half">×0.5</button>
                <button type="button" data-ui="scale-double">×2</button>
                <input type="number" data-ui="scale-factor" min="0.1" max="10" step="0.05" value="1" aria-label="Facteur d’échelle">
                <button type="button" data-ui="scale-apply" class="strong">Appliquer</button>
              </div>
              <output data-ui="scale-report" role="status"></output>
            </fieldset>
            <button data-ui="simplify-all">Simplifier tout le mod&egrave;le</button>
            <label>Couleur de base <input data-ui="color" type="color"></label>
          </div>
          <div data-ui="panel-identity" hidden>
            <div class="entity-actions">
              <button data-ui="open-avatar" type="button" title="Basculer vers l’éditeur d’avatar joueur et de son rig articulé">Avatar joueur / Rig</button>
              <button data-ui="convert-legacy-avatar" type="button" title="Convertir ton avatar classique par pièces en personnage sculptable">Convertir l’avatar classique</button>
            </div>
            <label>Rôle du personnage
              <select data-ui="character-usage">
                <option value="entity">Entité / Créature</option>
                <option value="avatar">Avatar joueur (VR / PC)</option>
                <option value="both">Les deux (Entité + Avatar)</option>
              </select>
            </label>
            <fieldset data-ui="avatar-vr-options" hidden style="margin:6px 0;padding:7px;border:1px solid #486270;border-radius:5px;display:grid;gap:5px">
              <legend>Profil Avatar VR (Gorilla Tag)</legend>
              <output data-ui="avatar-budget"></output>
              <label><input data-ui="avatar-hide-head" type="checkbox" checked> Masquer la tête en 1re personne VR</label>
              <label><input data-ui="avatar-hide-legs" type="checkbox" checked> Sans jambes (style Gorilla Tag)</label>
              <div class="entity-actions">
                <button data-ui="avatar-optimize" type="button">Optimiser VR (&le; 4 000)</button>
                <button data-ui="avatar-equip" type="button" class="strong">Équiper comme mon avatar</button>
              </div>
            </fieldset>
            <label data-ui="preset-label">Modèle de départ <select data-ui="preset"><option value="">Choisir un modèle à copier</option><option value="sentinelle">Sentinelle</option><option value="vigie">Vigie</option><option value="larry">Big Larry</option></select></label>
            <details open><summary>Importer ou exporter une entité</summary>
              <label>Ouvrir un fichier .gorilla-entity.json <input data-ui="entity-import" type="file" accept=".json,application/json"></label>
              <button data-ui="entity-export" type="button">Exporter l’entité complète</button>
            </details>
          </div>
          <!-- Hidden proxy controls kept synced with shared ⚙ Paramètres popover -->
          <div hidden>
            <input data-ui="work-light" type="checkbox" checked>
            <input data-ui="work-light-power" type="range" min="0" max="2.5" step=".05" value="1">
            <input data-ui="sculpt-textures" type="checkbox" checked>
            <select data-ui="sculpt-mask"></select>
            <input data-ui="wire" type="checkbox">
          </div>
        </div>
        <div data-ui="textures" hidden>
          <label>Zone <select data-ui="texture-zone"></select></label>
          <div class="entity-actions"><button data-ui="paint-add">Ajouter une zone au pinceau</button><button data-ui="paint-delete" hidden>Supprimer la zone</button></div>
          <label data-ui="paint-name-label" hidden>Nom de la zone <input data-ui="paint-name" maxlength="24"></label>
          <label>Importer une image <input data-ui="texture-file" type="file" accept="image/png,image/jpeg,image/webp"></label>
          <div class="entity-actions"><button data-ui="texture-studio">Ouvrir l’atelier de textures</button><button data-ui="texture-remove">Retirer la texture</button></div>
          <div data-ui="texture-sizing" hidden>
            <label>Projection <select data-ui="texture-projection"><option value="front">De face</option><option value="wrap">Enveloppante</option></select></label>
            <label>Taille de la texture (%) <input data-ui="texture-scale" type="number" min="1" max="1600" step="1"></label>
            <label>Ajuster la taille <input data-ui="texture-scale-slider" type="range" min="1" max="400" step="1"></label>
            <label>Étirement horizontal (%) <input data-ui="texture-stretchU" type="number" min="1" max="1600" step="1"></label>
            <label>Étirement vertical (%) <input data-ui="texture-stretchV" type="number" min="1" max="1600" step="1"></label>
            <div class="entity-actions"><button data-ui="texture-anchor" aria-pressed="false">Choisir le point fixe sur le modèle</button>
            <button data-ui="texture-stretch-drag" aria-pressed="false">Étirer à la souris</button></div>
            <label>Rotation (°) <input data-ui="texture-angle" type="number" min="-360" max="360" step="1"></label>
            <label>Décalage horizontal (%) <input data-ui="texture-u" type="number" min="-300" max="300" step="1"></label>
            <label>Décalage vertical (%) <input data-ui="texture-v" type="number" min="-300" max="300" step="1"></label>
            <button data-ui="texture-scale-reset">Réinitialiser le placement</button>
            <p>En dessous de 100 %, le motif se répète. Au-dessus, il est agrandi.</p>
          </div>
          <button data-ui="texture-copy-global" hidden>Reprendre la texture globale dans cette zone</button>
          <label>Pinceau <select data-ui="paint-target"><option value="zone">Masque de zone</option><option value="color">Couleur directe</option><option value="shadow">Ombre peinte</option></select></label>
          <section data-ui="paint-controls" hidden>
            <label data-ui="paint-color-label" hidden>Couleur <input data-ui="paint-color" type="color" value="#875041"></label>
            <label>Outil sur le modèle <select data-ui="paint-tool"><option value="view">Observer</option><option value="paint">Peindre la zone</option><option value="erase">Effacer de la zone</option><option data-ui="paint-blend-option" value="blend">Fondre avec la texture du dessous</option></select></label>
            <label>Forme <select data-ui="paint-shape"><option value="0">Rond</option><option value="1">Ovale</option><option value="2">Carré</option><option value="3">Losange</option></select></label>
            <label>Orientation (°) <input data-ui="paint-angle" type="number" min="-180" max="180" step="1" value="0"></label>
            <label>Dureté du bord <output data-ui="paint-hardness-value">35 %</output><input data-ui="paint-hardness" type="range" min="0" max="100" value="35"></label>
            <label>Opacité du pinceau <output data-ui="paint-opacity-value">100 %</output><input data-ui="paint-opacity" type="range" min="1" max="100" value="100"></label>
            <label>Rayon du pinceau (cm) <input data-ui="paint-radius" type="number" min="1.5" max="45" step=".5" value="8"></label>
            <label><input data-ui="paint-mask" type="checkbox"> Afficher le masque de sélection</label>
          </section>
          <label><input data-ui="show-textures" type="checkbox" checked> Afficher les textures sur le modèle</label>
          <label>Shader du modèle <select data-ui="surface-finish"><option value="standard">Standard</option><option value="matte">Mat</option><option value="satin">Satiné</option><option value="metal">Métallique</option><option value="glow">Lumineux</option></select></label>
          <p data-ui="texture-summary"></p>
        </div>
        <div data-ui="motion" hidden>
          <section data-ui="skeleton">
          <label>Articulation <select data-ui="joint"></select></label>
          <div data-ui="bind-settings">
            <div class="entity-actions"><button data-ui="bone-add">Ajouter un os enfant</button><button data-ui="bone-pair">Ajouter une paire symétrique</button><button data-ui="bone-remove">Retirer le dernier os ajouté</button></div>
            <label data-ui="bone-name-label">Nom de l’os ajouté<input data-ui="bone-name" maxlength="24"></label>
          <label>Souplesse des articulations <input data-ui="blend" type="range" min="0" max="1" step=".05" value=".5"></label>
          <p>Clique une articulation pour la choisir. Glisse-la pour d&eacute;placer son pivot en pose de repos.</p>
          <fieldset><legend>Hitbox de contact</legend>
            <label><input data-ui="hitbox-enabled" type="checkbox"> Utiliser un volume personnalisé</label>
            <div data-ui="hitbox-fields" hidden>
              <label>Rayon (m)<input data-ui="hitbox-radius" type="number" min=".1" max="4" step=".01"></label>
              <label>Hauteur (m)<input data-ui="hitbox-height" type="number" min=".15" max="6" step=".01"></label>
              <label>Base (m)<input data-ui="hitbox-base" type="number" min="-3" max="3" step=".01"></label>
            </div>
          </fieldset>
          <fieldset><legend>Pivot XYZ (m)</legend><div data-ui="pivot" style="display:flex;gap:4px"></div></fieldset>
          </div>
          <fieldset data-ui="contact-volumes" hidden><legend>Volumes liés aux os</legend>
            <label>Volume <select data-ui="contact-volume"></select></label>
            <div class="entity-actions"><button data-ui="contact-add">Ajouter à l’articulation choisie</button>
            <button data-ui="contact-remove">Retirer</button></div>
            <div data-ui="contact-volume-fields" hidden>
              <label>Nom <input data-ui="contact-name" maxlength="32"></label>
              <label>Articulation <select data-ui="contact-bone"></select></label>
              <label>Rayon (m) <input data-ui="contact-radius" type="number" min=".03" max="3" step=".01"></label>
              <label>Longueur de l’axe (m) <input data-ui="contact-length" type="number" min="0" max="6" step=".01"></label>
              <fieldset><legend>Décalage XYZ (m)</legend><div data-ui="contact-offset" style="display:flex;gap:4px"></div></fieldset>
              <fieldset><legend>Rotation locale XYZ (°)</legend><div data-ui="contact-rotation" style="display:flex;gap:4px"></div></fieldset>
              <label><input data-ui="contact-reacts" type="checkbox"> Déclenche une réaction</label>
              <fieldset><legend>Côtés acceptés (tous si aucun coché)</legend>
                <label><input data-ui="contact-front" type="checkbox"> Avant</label>
                <label><input data-ui="contact-back" type="checkbox"> Arrière</label>
                <label><input data-ui="contact-left" type="checkbox"> Gauche</label>
                <label><input data-ui="contact-right" type="checkbox"> Droite</label>
              </fieldset>
            </div>
          </fieldset>
          <label data-ui="contact-guides-label" hidden><input data-ui="contact-guides" type="checkbox" checked> Afficher les volumes articulés</label>
          <fieldset><legend>Rotation XYZ (&deg;)</legend><div data-ui="rotation" style="display:flex;gap:4px"></div></fieldset>
          <fieldset data-ui="translation-panel" hidden><legend>Translation XYZ (m)</legend><div data-ui="translation" style="display:flex;gap:4px"></div></fieldset>
          </section><section data-ui="animation">
          <label>Animation <select data-ui="clip"></select></label>
          <button data-ui="default-motion">Charger le préréglage choisi</button>
          <fieldset style="margin:6px 0;padding:7px;border:1px solid #486270;border-radius:5px;display:grid;gap:5px">
            <legend>Sons de cette animation (multi-pistes)</legend>
            <div data-ui="clip-sound-tracks" style="display:grid;gap:6px"></div>
            <div class="entity-actions">
              <button type="button" data-ui="clip-sound-add">+ Piste</button>
              <button type="button" data-ui="clip-sound-studio">🎙 Nouveau son</button>
            </div>
          </fieldset>
          <label>Nom de la variante <input data-ui="variant-name" maxlength="40"></label>
          <div class="entity-actions"><button data-ui="variant-add">Ajouter une variante</button>
          <button data-ui="variant-rename" hidden>Renommer</button><button data-ui="variant-remove" hidden>Retirer la variante</button></div>
          <fieldset data-ui="variants"><legend>Variantes de ce comportement</legend>
            <label><input data-ui="shuffle" type="checkbox"> Tirage aléatoire des variantes enregistrées</label>
            <label data-ui="repeat-label">Cycles avant de changer <input data-ui="repeats" type="number" min="1" max="16" step="1"></label>
          </fieldset>
          <p>Modifie un os pour actualiser la clé sélectionnée ou en créer une à la position du curseur.</p>
          <select data-ui="frame" hidden aria-label="Pose clé"></select>

          <label>Position de la clé (s)<input data-ui="key-time" type="number" min="0" step=".01"></label>
          <label>Temps immobile (s)<input data-ui="hold" type="number" min="0" max="30" step=".01" value="0"></label>
          <label>Transition<select data-ui="curve" aria-describedby="sculpt-curve-help"><option value="">Progressive</option><option value="linear">Linéaire</option><option value="step">Coupe</option></select></label>
          <p id="sculpt-curve-help">Linéaire garde une vitesse constante. Progressive démarre doucement et ralentit à l’arrivée.</p>
          <div class="entity-actions"><button data-ui="add">Ajouter une pose clé</button><button data-ui="replace">Mettre &agrave; jour</button><button data-ui="delete">Supprimer</button></div>
          <div class="entity-actions"><button data-ui="rest">Remettre la pose &agrave; z&eacute;ro</button></div>
          <details data-ui="reaction-tools"><summary>Déclencheurs et actions</summary><div data-ui="reaction-editor"></div></details>
          <fieldset data-ui="target-tools" hidden><legend>Tête du joueur · repère déplaçable</legend>
            <label><input data-ui="target" type="checkbox" checked> Afficher le repère</label>
            <label>Décalage latéral (m)<input data-ui="target-x" type="number" min="-10" max="10" step=".01" value="0"></label>
            <label>Distance vers l’avant (m)<input data-ui="target-distance" type="number" min="-10" max="10" step=".01" value=".50"></label>
            <label>Hauteur des yeux (m)<input data-ui="target-height" type="number" min="-10" max="10" step=".01" value="1.35"></label>
            <button data-ui="target-view">Voir depuis les yeux du joueur</button>
          </fieldset>
          <label>Échanger les poses avec <select data-ui="swap-clip"></select></label>
          <label data-ui="contact-effect">Au contact <select data-ui="contact"><option value="kill">Animation + &eacute;limination</option><option value="animate">Animation seule</option></select></label>
          <fieldset data-ui="screamer-settings"><legend>Screamer au contact</legend>
            <label><input data-ui="scare" type="checkbox"> Activer</label>
            <label>Durée (s)<input data-ui="scare-duration" type="number" min=".15" max="2" step=".05"></label>
            <label>Volume (%)<input data-ui="scare-volume" type="number" min="0" max="100" step="5"></label>
            <button data-ui="scare-preview">Tester le cri et la pose d’attaque</button>
          </fieldset>
          </section>
        </div>
        <output data-ui="status" role="status"></output>
  `);
  const views=make('div','sculpt-views','<button data-view="front">Avant</button><button data-view="side">Côté</button><button data-view="top">Dessus</button><button data-view="fit">Tout voir</button><span class="es-sculpt-view-settings-slot"></span>');
  const layout=document.querySelector('main.layout'),head=layout.querySelector('.viewport-head');
  const timePanel=make('section','sculpt-time-panel',`
    <div class="sculpt-time-head">
      <button data-ui="play">Lire</button>
      <label>Geste <select data-ui="pose-tool"><option value="rotate">Rotation</option><option value="translate">Translation</option></select></label>
      <label>Axe <select data-ui="pose-axis"><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></select></label>
      <button data-ui="animation-undo" title="Ctrl+Z">Annuler</button>
      <button data-ui="animation-redo" title="Ctrl+Maj+Z">Rétablir</button>
      <label><input data-ui="loop" type="checkbox"> Boucle</label>
      <label>Durée (s) <input data-ui="clip-duration" type="number" min=".08" max="120" step=".01"></label>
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
  const suiteRibbon=document.querySelector('.es-ribbon')??document.querySelector('.top-actions');
  suiteRibbon?.append(toolbar);
  const suiteNameInput=document.getElementById('model-title');
  const prevSuitePlaceholder=suiteNameInput?.placeholder??'';
  const prevSuiteLabel=suiteNameInput?.getAttribute('aria-label')??'';
  if(suiteNameInput){
    suiteNameInput.placeholder='Nom de l’entité';
    suiteNameInput.setAttribute('aria-label','Renommer l’entité');
  }
  const syncSuiteName=()=>{
    if(!suiteNameInput)return;
    const val=$('name').value;
    if(suiteNameInput.value!==val)suiteNameInput.value=val;
  };
  const onSuiteNameInput=()=>{
    if(!suiteNameInput)return;
    const input=$('name');
    input.value=suiteNameInput.value.slice(0,36);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  if(suiteNameInput)suiteNameInput.addEventListener('input',onSuiteNameInput);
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
  light.position.set(-2,4,-3);light.target.position.y=.65;scene.add(light.target);
  light.castShadow=true;light.shadow.mapSize.set(512,512);
  Object.assign(light.shadow.camera,{left:-2,right:2,top:2,bottom:-2,near:.1,far:10});
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.normalBias=.014;light.shadow.bias=-.0003;
  const previousShadows=renderer.shadowMap.enabled;
  renderer.shadowMap.enabled=true;
  const grid=new T.GridHelper(6,24,'#c6d9e9','#748b9e');
  grid.material.toneMapped=false;
  scene.add(sky,light,fill,grid);
  const material=new T.MeshStandardMaterial({color:'#62566b',roughness:.84,side:T.DoubleSide});
  let anchorPicking=false,stretchTool=false,stretchDrag,sculptPreview,sculptPreviewDirty=false;
  function applyWorkLight(){
    const enabled=$('work-light').checked;
    scene.background.set(enabled?'#344350':'#182029');
    sky.color.set(enabled?'#f1f6ff':'#e5f0ff');
    sky.groundColor.set(enabled?'#c3c9d5':'#5c3d46');
    const power=$('work-light-power').valueAsNumber;
    sky.intensity=enabled?1.75*power:1.25;
    fill.intensity=enabled?.65*power:0;
    light.intensity=enabled?2.65*power:2.05;
  }
  function setSculptSubtab(next){
    if(next==='textures'){
      $('mode').value='textures';
      updateMode();
      return;
    }
    activeSculptSubtab=next;
    for(const key of ['brush','objects','mesh','identity']){
      const panel=$('panel-'+key);
      if(panel)panel.hidden=key!==next;
      const btn=$('subtab-'+key);
      if(btn)btn.setAttribute('aria-pressed',String(key===next));
    }
    const texBtn=$('subtab-textures');
    if(texBtn)texBtn.setAttribute('aria-pressed','false');
  }
  for(const key of ['brush','objects','mesh','identity','textures']){
    const btn=$('subtab-'+key);
    if(btn)btn.onclick=()=>setSculptSubtab(key);
  }
  const viewSettingsSlot=views.querySelector('.es-sculpt-view-settings-slot');
  const viewSettings=createViewSettingsPopover({
    id:'sculpt-view-settings',
    title:'Paramètres de vue',
    scope:'sculptor',
    masks:[{value:'',label:'Aucun'}],
    supports:{snap:false},
    onChange(next){
      $('work-light').checked=Boolean(next.workLight);
      $('work-light-power').value=String(next.workLightPower);
      $('sculpt-textures').checked=Boolean(next.showTextures);
      $('wire').checked=Boolean(next.wireframe);
      $('sculpt-mask').value=String(next.mask??'');
      grid.visible=Boolean(next.grid);
      material.wireframe=Boolean(next.wireframe);
      applyWorkLight();
      sculptPreviewDirty=true;
      requestRender();
    },
  });
  if(viewSettingsSlot)viewSettingsSlot.append(viewSettings.element);
  {
    const initialVs=viewSettings.getState();
    $('work-light').checked=Boolean(initialVs.workLight);
    $('work-light-power').value=String(initialVs.workLightPower);
    $('sculpt-textures').checked=Boolean(initialVs.showTextures);
    $('wire').checked=Boolean(initialVs.wireframe);
    grid.visible=Boolean(initialVs.grid);
    material.wireframe=Boolean(initialVs.wireframe);
  }
  applyWorkLight();
  $('work-light').onchange=$('work-light-power').oninput=()=>{applyWorkLight();requestRender();};
  const targetMarker=new T.Mesh(new T.SphereGeometry(.065,12,8),
    new T.MeshBasicMaterial({color:'#f9bb6c',wireframe:true,depthTest:false}));
  targetMarker.renderOrder=3;targetMarker.visible=false;scene.add(targetMarker);
  const hitboxVolume=new T.Mesh(new T.CylinderGeometry(1,1,1,20,1,true),
    new T.MeshBasicMaterial({color:'#ff9353',wireframe:true,transparent:true,opacity:.48,depthWrite:false}));
  hitboxVolume.visible=false;scene.add(hitboxVolume);
  const contactQueries=createSculptContactQueries(),contactGuides=new T.Group();
  const contactMaterial=new T.MeshBasicMaterial({color:'#e4ae76',wireframe:true,transparent:true,opacity:.55,depthWrite:false});
  const selectedContactMaterial=contactMaterial.clone();selectedContactMaterial.color.set('#54e5ed');
  scene.add(contactGuides);
  const anchorMarker=new T.Mesh(new T.SphereGeometry(.022,12,8),
    new T.MeshBasicMaterial({color:'#fac46b',depthTest:false}));
  anchorMarker.visible=false;anchorMarker.renderOrder=4;scene.add(anchorMarker);
  const roundBrush=new T.RingGeometry(.978,1,44);
  const diamondBrush=new T.RingGeometry(.978,1,4);
  const squareBrush=new T.RingGeometry(.978,1,4).rotateZ(Math.PI/4).scale(Math.SQRT2,Math.SQRT2,1);
  const brushShapes=[roundBrush,roundBrush,squareBrush,diamondBrush];
  const brushMesh=new T.Mesh(roundBrush,new T.MeshBasicMaterial({color:'#d0f1ff',side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,opacity:.8}));
  brushMesh.renderOrder=4;
  scene.add(brushMesh);brushMesh.visible=false;
  const brushRingLine=new T.Line(createBrushRingGeometry(48),new T.LineBasicMaterial({color:'#d0f1ff',depthTest:false,transparent:true,opacity:.92}));
  brushRingLine.renderOrder=5;brushRingLine.visible=false;scene.add(brushRingLine);
  const mirrorBrushRingLine=new T.Line(createBrushRingGeometry(48),new T.LineBasicMaterial({color:'#74dadb',depthTest:false,transparent:true,opacity:.65}));
  mirrorBrushRingLine.renderOrder=5;mirrorBrushRingLine.visible=false;scene.add(mirrorBrushRingLine);
  const brushRingPreviewOut={};
  const strokeSampler=createStrokeSampler({spacing:.02,lazyRadius:0});
  const deltaHistory=createSculptDeltaHistory({maxSteps:40});
  const sculptScratch=createSculptScratch();
  $('stroke-spacing').oninput=()=>{
    const cm=Number($('stroke-spacing').value)||2;
    $('stroke-spacing-value').textContent=cm.toFixed(cm%1?1:0)+' cm';
    strokeSampler.setOptions({spacing:cm/100});
  };
  $('lazy-mouse').oninput=()=>{
    const cm=Number($('lazy-mouse').value)||0;
    $('lazy-mouse-value').textContent=cm.toFixed(cm%1?1:0)+' cm';
    strokeSampler.setOptions({lazyRadius:cm/100});
  };
  const guides=new T.Group();scene.add(guides);
  const dotGeo=new T.SphereGeometry(.027,9,6),jointMaterial=new T.MeshBasicMaterial({color:'#92b9db',depthTest:false});
  const activeMaterial=new T.MeshBasicMaterial({color:'#ffc35e',depthTest:false});
  const guideLine=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:'#96a9bb',depthTest:false}));
  guides.add(guideLine);
  const dots=[];
  let audition,previewScareUntil=0,playTime=0,ghostRig,paintStroke,paintDirty=false,targetDrag;
  const previewTimers=[];
  const ghostMaterial=new T.MeshBasicMaterial({color:'#8ddcff',transparent:true,opacity:.25,wireframe:true,depthWrite:false});
  const ray=new T.Raycaster(),pointer=new T.Vector2(),plane=new T.Plane(),axis=new T.Vector3();
  const undo=[],redo=[],undoOrder=[],redoOrder=[],textureUndo=[],textureRedo=[];
  let activeBrush='snakeHook',adaptiveMesh=false;
  let toolMode='brush';
  let gizmoTarget='body';
  let bodyDragStart=null;
  let shiftHeld=false;
  const onShiftKey=e=>{if(e.key==='Shift')shiftHeld=e.type==='keydown';};
  const onWindowBlur=()=>{shiftHeld=false;};
  window.addEventListener('keydown',onShiftKey);
  window.addEventListener('keyup',onShiftKey);
  window.addEventListener('blur',onWindowBlur);
  const bodyGizmoProxy=new T.Object3D();
  bodyGizmoProxy.name='sculpt-body-gizmo-proxy';
  scene.add(bodyGizmoProxy);
  let id,mesh,rig,data,pose,offsets,dirty=false,stroke,pivotDrag,poseDrag,frame=0,started=null,raf=0,adjacency=[];
  const option=(value,label)=>new Option(label,value);
  const paintIndex=()=>/^zone-\d+$/.test($('texture-zone').value)?Number($('texture-zone').value.slice(5)):-1;
  const paintTarget=()=>$('paint-target').value;
  const selectedPaint=()=>data.paintZones?.[paintIndex()];
  const selectedTexture=()=>paintIndex()>=0?selectedPaint()?.texture:data.textures?.[$('texture-zone').value];
  function syncTextureControls(){
    const select=$('texture-zone'),previous=select.value;
    select.replaceChildren(...Object.entries(sculptTextureZones).map(([id,label])=>option(id,label)),
      ...(data.paintZones??[]).map(({name},i)=>option('zone-'+i,name)));
    select.value=Array.from(select.options).some(entry=>entry.value===previous)?previous:'all';
    const maskSelect=$('sculpt-mask'),previousMask=maskSelect.value;
    const maskItems=[{value:'',label:'Aucun'},...(data.paintZones??[]).map(({name},i)=>({value:String(i),label:name}))];
    maskSelect.replaceChildren(...maskItems.map(item=>option(item.value,item.label)));
    if([...maskSelect.options].some(entry=>entry.value===previousMask))maskSelect.value=previousMask;
    viewSettings.setMaskOptions(maskItems);
    const zone=selectedPaint();
    for(const key of ['paint-name-label','paint-delete','paint-mask'])$(key).hidden=!zone;
    $('paint-mask').parentElement.hidden=!zone||paintTarget()!=='zone';
    $('paint-controls').hidden=paintTarget()==='zone'&&!zone;
    $('paint-color-label').hidden=paintTarget()!=='color';
    $('paint-blend-option').disabled=paintTarget()!=='zone';
    if($('paint-blend-option').disabled&&$('paint-tool').value==='blend')$('paint-tool').value='paint';
    $('texture-copy-global').hidden=!zone||!data.textures?.all;
    $('surface-finish').value=data.finish??'standard';
    $('paint-add').disabled=(data.paintZones?.length??0)>=maxPaintZones;
    $('paint-name').value=zone?.name??'';
    $('texture-remove').disabled=$('texture-sizing').hidden=!selectedTexture();
    const scale=selectedPaint()?.scale??data.textureScales?.[select.value]??1;
    syncTextureScale(scale);
    const {angle,u,v,stretchU=1,stretchV=1,projection}=sculptTexturePlacement(data.texturePlacement?.[select.value]);
    $('texture-projection').value=projection??'front';
    $('texture-anchor').disabled=projection==='wrap';
    $('texture-anchor').title=projection==='wrap'?'Disponible en projection de face':'';
    $('texture-angle').value=angle;
    $('texture-stretchU').value=Math.round(stretchU*100);
    $('texture-stretchV').value=Math.round(stretchV*100);
    $('texture-u').value=Math.round(u*100);
    $('texture-v').value=Math.round(v*100);
    $('texture-summary').textContent=zone?'Peins la zone sur le modèle. Les zones les plus basses dans la liste ont priorité.':'La texture couvre toute la zone prédéfinie.';
  }
  function syncTextureScale(scale){
    $('texture-scale').value=Math.round(scale*100);
    $('texture-scale-slider').value=Math.round(scale*100);
  }
  function textureSnapshot(){
    return structuredClone({textures:data.textures,textureScales:data.textureScales,texturePlacement:data.texturePlacement,paintZones:data.paintZones,surfaceStamps:data.surfaceStamps,finish:data.finish});
  }
  function rememberTexture(){
    textureUndo.push(textureSnapshot());
    if(textureUndo.length>30)textureUndo.shift();
    textureRedo.length=0;
  }
  function undoTexture(from,to){
    if(!from.length)return;
    to.push(textureSnapshot());Object.assign(data,from.pop());edit();updateMode();
  }
  function syncJoints(index=joint()){
    const joints=sculptRigJoints(data);
    $('joint').replaceChildren(...joints.map(([name],i)=>option(i,name)));
    $('joint').value=String(T.MathUtils.clamp(index,0,joints.length-1));
    while(dots.length>joints.length)dots.pop().removeFromParent();
    while(dots.length<joints.length){
      const dot=new T.Mesh(dotGeo,jointMaterial);dot.renderOrder=3;guides.add(dot);dots.push(dot);
    }
  }
  const fields=(key,step,min,max)=>{
    const inputs=['X','Y','Z'].map(axis=>{
      const input=document.createElement('input');
      Object.assign(input,{type:'number',min,max,step});
      input.style.width='33%';input.setAttribute('aria-label',key+' '+axis);$(key).append(input);
      return input;
    });
    return inputs;
  };
  const pivots=fields('pivot',.02,-3,3),rotations=fields('rotation',1,-180,180),translations=fields('translation',.01,-3,3);
  const meshPosition=fields('mesh-position',.05,-3,3);
  [.46,.72,0].forEach((value,i)=>{meshPosition[i].value=value;});
  const subPosInputs=fields('sub-pos',.02,-4,4);
  const subRotInputs=fields('sub-rot',5,-360,360);
  const subScaleInputs=fields('sub-scale',.02,.01,4);
  let activeSubIndex=-1;
  let subGizmoMode='off';
  let subGizmoDragging=false;
  const subPreviewGroup=new T.Group();
  scene.add(subPreviewGroup);
  const subGizmo=new TransformControls(camera,canvas);
  const subGizmoHelper=subGizmo.getHelper();
  subGizmoHelper.renderOrder=10;
  scene.add(subGizmoHelper);
  subGizmo.setMode('translate');
  function syncLeftRailHighlight(){
    const inBrush=toolMode==='brush';
    sculptTransformGroup.setActive(inBrush?null:toolMode);
    for(const button of rail.querySelectorAll('[data-brush]')){
      button.setAttribute('aria-pressed',String(inBrush&&button.dataset.brush===activeBrush));
    }
  }
  function resetBodyVisualOffset(){
    mesh.position.set(0,0,0);mesh.quaternion.identity();mesh.scale.set(1,1,1);
    subPreviewGroup.position.set(0,0,0);subPreviewGroup.quaternion.identity();subPreviewGroup.scale.set(1,1,1);
    if(sculptPreview?.object){
      sculptPreview.object.position.set(0,0,0);
      sculptPreview.object.quaternion.identity();
      sculptPreview.object.scale.set(1,1,1);
    }
  }
  function syncBodyGizmoProxy(){
    if(!mesh.geometry?.attributes?.position?.count){
      bodyGizmoProxy.position.set(0,0,0);
    }else{
      mesh.geometry.computeBoundingBox();
      const box=mesh.geometry.boundingBox;
      if(box&&!box.isEmpty())box.getCenter(bodyGizmoProxy.position);
      else bodyGizmoProxy.position.set(0,0,0);
    }
    bodyGizmoProxy.quaternion.identity();
    bodyGizmoProxy.scale.set(1,1,1);
  }
  function resolveBodyScale(obj){
    const rawX=T.MathUtils.clamp(obj.scale.x,.1,10);
    const rawY=T.MathUtils.clamp(obj.scale.y,.1,10);
    const rawZ=T.MathUtils.clamp(obj.scale.z,.1,10);
    const uniform=shiftHeld||subGizmo.axis==='XYZ';
    if(!uniform)return new T.Vector3(rawX,rawY,rawZ);
    const ax=subGizmo.axis;
    const s=ax==='X'?rawX:ax==='Y'?rawY:ax==='Z'?rawZ:(rawX+rawY+rawZ)/3;
    return new T.Vector3(s,s,s);
  }
  function bakeBodyTransform(pivot,deltaPos,deltaQuat,scaleVec,prior){
    const sx=scaleVec.x,sy=scaleVec.y,sz=scaleVec.z;
    const hasMove=deltaPos.lengthSq()>1e-8;
    const hasRot=Math.abs(deltaQuat.w)<0.999999;
    const hasScale=Math.abs(sx-1)>1e-4||Math.abs(sy-1)>1e-4||Math.abs(sz-1)>1e-4;
    const isUniformScale=hasScale&&Math.abs(sx-sy)<1e-4&&Math.abs(sx-sz)<1e-4;
    if(!hasMove&&!hasRot&&!hasScale)return;
    const currentSculpt={...data,...prior};
    let nextSculpt=currentSculpt;
    if(isUniformScale){
      const scaledRes=scaleSculpt(nextSculpt,sx);
      nextSculpt=scaledRes.sculpt;
    }
    const tmp=new T.Vector3();
    const xformPt=(x,y,z)=>{
      tmp.set(x,y,z).sub(pivot);
      if(hasScale&&!isUniformScale)tmp.set(tmp.x*sx,tmp.y*sy,tmp.z*sz);
      if(hasRot)tmp.applyQuaternion(deltaQuat);
      tmp.add(pivot).add(deltaPos);
      return [
        T.MathUtils.clamp(tmp.x,-3,3),
        T.MathUtils.clamp(tmp.y,-3,3),
        T.MathUtils.clamp(tmp.z,-3,3),
      ];
    };
    const nextVerts=[...nextSculpt.vertices];
    for(let i=0;i<nextVerts.length;i+=3){
      const [nx,ny,nz]=xformPt(nextVerts[i]/1000,nextVerts[i+1]/1000,nextVerts[i+2]/1000);
      nextVerts[i]=Math.round(nx*1000);
      nextVerts[i+1]=Math.round(ny*1000);
      nextVerts[i+2]=Math.round(nz*1000);
    }
    const nextPivots=nextSculpt.pivots?nextSculpt.pivots.map(p=>xformPt(p[0],p[1],p[2])):undefined;
    const qPart=new T.Quaternion();
    const ePart=new T.Euler();
    const nextSubparts=Array.isArray(nextSculpt.subparts)?nextSculpt.subparts.map(sp=>{
      const [nx,ny,nz]=xformPt(sp.pos[0],sp.pos[1],sp.pos[2]);
      let rot=sp.rot?[...sp.rot]:[0,0,0];
      if(hasRot){
        ePart.set(T.MathUtils.degToRad(rot[0]),T.MathUtils.degToRad(rot[1]),T.MathUtils.degToRad(rot[2]));
        qPart.setFromEuler(ePart).premultiply(deltaQuat);
        ePart.setFromQuaternion(qPart);
        rot=[T.MathUtils.radToDeg(ePart.x),T.MathUtils.radToDeg(ePart.y),T.MathUtils.radToDeg(ePart.z)]
          .map(v=>Math.round(T.MathUtils.clamp(v,-360,360)*10)/10);
      }
      const nextScale=hasScale&&!isUniformScale&&Array.isArray(sp.scale)
        ?[
          Math.round(T.MathUtils.clamp(sp.scale[0]*sx,.01,4)*1000)/1000,
          Math.round(T.MathUtils.clamp(sp.scale[1]*sy,.01,4)*1000)/1000,
          Math.round(T.MathUtils.clamp(sp.scale[2]*sz,.01,4)*1000)/1000,
        ]
        :sp.scale;
      return {...sp,pos:[Math.round(nx*1000)/1000,Math.round(ny*1000)/1000,Math.round(nz*1000)/1000],rot,scale:nextScale};
    }):undefined;
    const xformStamps=list=>Array.isArray(list)?list.map(st=>{
      if(!Array.isArray(st)||st.length<3)return st;
      const [nx,ny,nz]=xformPt(st[0],st[1],st[2]);
      const copy=st.slice();copy[0]=nx;copy[1]=ny;copy[2]=nz;
      if(hasScale&&!isUniformScale&&copy.length>6&&Number.isFinite(copy[6])){
        const maxS=Math.max(sx,sy,sz);
        copy[6]=Math.sign(copy[6]||1)*T.MathUtils.clamp(Math.abs(copy[6])*maxS,.015,.45);
      }
      return copy;
    }):list;
    const nextPaintZones=Array.isArray(nextSculpt.paintZones)?nextSculpt.paintZones.map(z=>({...z,stamps:xformStamps(z.stamps)})):undefined;
    const nextSurfaceStamps=xformStamps(nextSculpt.surfaceStamps);
    const nextContacts=Array.isArray(nextSculpt.contacts)?nextSculpt.contacts.map(c=>{
      let next=c.offset?{...c,offset:xformPt(c.offset[0],c.offset[1],c.offset[2])}:c;
      if(hasScale&&!isUniformScale){
        const rScale=Math.max(sx,sz);
        if(Number.isFinite(next.radius))next={...next,radius:Math.round(T.MathUtils.clamp(next.radius*rScale,.03,3)*1000)/1000};
        if(Number.isFinite(next.length))next={...next,length:Math.round(T.MathUtils.clamp(next.length*sy,0,6)*1000)/1000};
      }
      return next;
    }):undefined;
    const nextReactions=Array.isArray(nextSculpt.reactions)?nextSculpt.reactions.map(r=>r.center?{...r,center:xformPt(r.center[0],r.center[1],r.center[2])}:r):undefined;
    let nextHitbox=nextSculpt.hitbox;
    if(nextHitbox){
      const updated={...nextHitbox};
      if(Number.isFinite(updated.base)){
        const [,ny]=xformPt(0,updated.base,0);
        updated.base=Math.round(ny*1000)/1000;
      }
      if(hasScale&&!isUniformScale){
        if(Number.isFinite(updated.radius))updated.radius=Math.round(T.MathUtils.clamp(updated.radius*Math.max(sx,sz),.1,4)*1000)/1000;
        if(Number.isFinite(updated.height))updated.height=Math.round(T.MathUtils.clamp(updated.height*sy,.15,6)*1000)/1000;
      }
      nextHitbox=updated;
    }
    remember(prior);
    mesh.geometry.dispose();
    mesh.geometry=sculptGeometry(nextSculpt.base,nextVerts,nextSculpt.indices);
    if(nextPivots)data.pivots=nextPivots;
    if(nextSubparts!==undefined)data.subparts=nextSubparts;
    if(nextHitbox!==undefined)data.hitbox=nextHitbox;
    if(nextContacts!==undefined)data.contacts=nextContacts;
    if(nextReactions!==undefined)data.reactions=nextReactions;
    if(nextPaintZones!==undefined)data.paintZones=nextPaintZones;
    if(nextSurfaceStamps!==undefined)data.surfaceStamps=nextSurfaceStamps;
    if(isUniformScale&&nextSculpt.clips)data.clips=nextSculpt.clips;
    if(isUniformScale&&nextSculpt.variantClips!==undefined)data.variantClips=nextSculpt.variantClips;
    if(isUniformScale&&nextSculpt.avatarMeta!==undefined)data.avatarMeta=nextSculpt.avatarMeta;
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    adaptiveMesh=Boolean(nextSculpt.indices);
    adjacency=sculptNeighbors(mesh.geometry);
    clearSculptPreview();sculptPreviewDirty=true;
    updateCount();syncSubUI?.();updateHitbox?.();updateControls?.();
    edit();
    status(isUniformScale?'Entité entière redimensionnée (symétrique).':'Entité entière transformée.');
  }
  subGizmo.addEventListener('dragging-changed',e=>{
    subGizmoDragging=Boolean(e.value);
    controls.enabled=!subGizmoDragging;
    if(subGizmoDragging){
      cursor(null);
      if(subGizmo.object===bodyGizmoProxy){
        bodyDragStart={
          prior:snapshot(),
          pivot:bodyGizmoProxy.position.clone(),
          pos:bodyGizmoProxy.position.clone(),
          quat:bodyGizmoProxy.quaternion.clone(),
        };
      }
    }else if(bodyDragStart){
      const start=bodyDragStart;bodyDragStart=null;
      const deltaPos=bodyGizmoProxy.position.clone().sub(start.pos);
      const deltaQuat=bodyGizmoProxy.quaternion.clone().multiply(start.quat.clone().invert());
      const scaleVec=resolveBodyScale(bodyGizmoProxy);
      resetBodyVisualOffset();
      bakeBodyTransform(start.pivot,deltaPos,deltaQuat,scaleVec,start.prior);
      syncBodyGizmoProxy();
      attachActiveSubGizmo();
      requestRender();
    }
  });
  subGizmo.addEventListener('objectChange',()=>{
    const obj=subGizmo.object;
    if(obj===bodyGizmoProxy&&bodyDragStart){
      const dp=obj.position.clone().sub(bodyDragStart.pos);
      const dq=obj.quaternion.clone().multiply(bodyDragStart.quat.clone().invert());
      const scaleVec=resolveBodyScale(obj);
      const piv=bodyDragStart.pivot;
      // Preview pivot-centered per-axis (or Shift-uniform) transform live on mesh and subparts.
      mesh.quaternion.copy(dq);
      mesh.scale.copy(scaleVec);
      mesh.position.copy(piv).sub(piv.clone().multiply(scaleVec).applyQuaternion(dq)).add(dp);
      subPreviewGroup.quaternion.copy(dq);
      subPreviewGroup.scale.copy(scaleVec);
      subPreviewGroup.position.copy(mesh.position);
      if(sculptPreview?.object){
        sculptPreview.object.quaternion.copy(dq);
        sculptPreview.object.scale.copy(scaleVec);
        sculptPreview.object.position.copy(mesh.position);
      }
      requestRender();
      return;
    }
    const part=data?.subparts?.[activeSubIndex];
    if(!obj||!part)return;
    part.pos=[obj.position.x,obj.position.y,obj.position.z].map(v=>Math.round(T.MathUtils.clamp(v,-4,4)*1000)/1000);
    part.rot=[
      T.MathUtils.radToDeg(obj.rotation.x),
      T.MathUtils.radToDeg(obj.rotation.y),
      T.MathUtils.radToDeg(obj.rotation.z),
    ].map(v=>Math.round(T.MathUtils.clamp(v,-360,360)*10)/10);
    part.scale=[obj.scale.x,obj.scale.y,obj.scale.z].map(v=>Math.round(T.MathUtils.clamp(v,.01,4)*1000)/1000);
    part.pos.forEach((v,i)=>{subPosInputs[i].value=v;});
    part.rot.forEach((v,i)=>{subRotInputs[i].value=v;});
    part.scale.forEach((v,i)=>{subScaleInputs[i].value=v;});
    // Sync mirrored twin immediately without rebuilding the dragged mesh.
    const twin=subPreviewGroup.children.find(c=>c.userData.subpartIndex===activeSubIndex&&c.userData.subpartMirror);
    if(twin){
      twin.position.set(-part.pos[0],part.pos[1],part.pos[2]);
      twin.rotation.set(T.MathUtils.degToRad(part.rot[0]),T.MathUtils.degToRad(-part.rot[1]),T.MathUtils.degToRad(-part.rot[2]));
      twin.scale.set(part.scale[0],part.scale[1],part.scale[2]);
    }
    edit();
    requestRender();
  });
  function syncSubGizmoButtons(){
    for(const mode of ['translate','rotate','scale','off']){
      const b=$('sub-gizmo-'+mode);
      if(b)b.setAttribute('aria-pressed',String(subGizmoMode===mode));
    }
  }
  function attachActiveSubGizmo(){
    const inSculpt=$('mode')?.value==='sculpt';
    if(!inSculpt||subGizmoMode==='off'||toolMode==='brush'){
      subGizmo.detach();return;
    }
    if(gizmoTarget==='subpart'&&subPreviewGroup.visible&&activeSubIndex>=0&&data?.subparts?.[activeSubIndex]){
      const primary=subPreviewGroup.children.find(c=>c.userData.subpartIndex===activeSubIndex&&!c.userData.subpartMirror);
      if(primary){subGizmo.setMode(subGizmoMode);subGizmo.attach(primary);return;}
    }
    gizmoTarget='body';
    syncBodyGizmoProxy();
    subGizmo.setMode(subGizmoMode);
    subGizmo.attach(bodyGizmoProxy);
  }
  function setSubGizmoMode(mode){
    subGizmoMode=mode;
    if(mode==='off'){
      if(toolMode!=='select')toolMode='brush';
    }else{
      toolMode=mode;
    }
    syncSubGizmoButtons();
    syncLeftRailHighlight();
    attachActiveSubGizmo();
    requestRender();
  }
  function clearSubPreview(){
    subGizmo.detach();
    for(const child of [...subPreviewGroup.children]){
      subPreviewGroup.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }
  }
  const subTexCache=new Map();
  function subTextureFor(url){
    if(!url)return null;
    if(subTexCache.has(url))return subTexCache.get(url);
    const tex=new T.TextureLoader().load(url,()=>requestRender());
    tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;tex.wrapS=tex.wrapT=T.RepeatWrapping;
    subTexCache.set(url,tex);
    return tex;
  }
  function refreshSubPreview(){
    clearSubPreview();
    subPreviewGroup.visible=Boolean(mesh?.visible);
    const list=data?.subparts??[];
    for(const [idx,part] of list.entries()){
      const geo=makeSubpartGeometry(part.shape);
      const selected=idx===activeSubIndex;
      const map=subTextureFor(part.texture);
      const mat=new T.MeshStandardMaterial({
        color:map?'#ffffff':part.color,
        map,
        roughness:part.roughness??.45,
        metalness:part.metalness??0,
        emissive:part.emissive??'#000000',
        emissiveIntensity:selected?Math.max(part.emissiveIntensity??0,.28):(part.emissiveIntensity??0),
      });
      const sides=part.mirror&&Math.abs(part.pos[0])>.001?[1,-1]:[1];
      for(const sign of sides){
        const m=new T.Mesh(geo,mat);
        m.userData.subpartIndex=idx;
        m.userData.subpartMirror=sign<0;
        m.position.set(part.pos[0]*sign,part.pos[1],part.pos[2]);
        m.rotation.set(T.MathUtils.degToRad(part.rot[0]),T.MathUtils.degToRad(part.rot[1]*sign),T.MathUtils.degToRad(part.rot[2]*sign));
        m.scale.set(part.scale[0],part.scale[1],part.scale[2]);
        m.castShadow=m.receiveShadow=true;
        subPreviewGroup.add(m);
      }
    }
    attachActiveSubGizmo();
    requestRender();
  }
  function syncSubUI(){
    const sel=$('sub-list'),editor=$('sub-editor');
    if(!sel||!editor)return;
    const list=data?.subparts??[];
    if(!list.length){activeSubIndex=-1;sel.replaceChildren(option('','Aucun sous-objet'));editor.hidden=true;refreshSubPreview();return;}
    activeSubIndex=Math.max(0,Math.min(list.length-1,activeSubIndex));
    sel.replaceChildren(...list.map((p,i)=>option(String(i),`${i+1}. ${p.name} (${p.shape})`)));
    sel.value=String(activeSubIndex);
    editor.hidden=false;
    const part=list[activeSubIndex];
    const boneSel=$('sub-bone');
    boneSel.replaceChildren(...sculptRigJoints(data).map(([name],i)=>option(String(i),name)));
    boneSel.value=String(part.bone??0);
    $('sub-name').value=part.name;
    $('sub-shape').value=part.shape;
    part.pos.forEach((v,i)=>{subPosInputs[i].value=Number(v.toFixed(3));});
    part.rot.forEach((v,i)=>{subRotInputs[i].value=Number(v.toFixed(1));});
    part.scale.forEach((v,i)=>{subScaleInputs[i].value=Number(v.toFixed(3));});
    $('sub-color').value=part.color;
    $('sub-emissive').value=part.emissive??'#000000';
    $('sub-rough').value=String(part.roughness??.45);
    $('sub-glow').value=String(part.emissiveIntensity??0);
    $('sub-mirror').checked=Boolean(part.mirror);
    refreshSubPreview();
  }
  function addSubpart(shape,overrides={}){
    const list=data.subparts??[];
    if(list.length>=maxSculptSubparts){status('Limite de '+maxSculptSubparts+' sous-objets atteinte.');return;}
    const next=normalizeSculptSubparts([...list,{name:overrides.name??shape,shape,pos:[0,1.25,-.28],scale:[.28,.28,.28],color:'#d8dce2',bone:1,...overrides}],sculptRigJoints(data).length);
    data.subparts=next;activeSubIndex=next.length-1;
    if(subGizmoMode==='off')subGizmoMode='translate';
    syncSubGizmoButtons();syncSubUI();edit();
    status('Sous-objet ajouté — glisse les flèches 3D pour le placer, Ctrl+D pour dupliquer.');
  }
  const bindSub=(key,fn)=>{const el=$(key);if(el)el.onclick=fn;};
  bindSub('sub-gizmo-translate',()=>setSubGizmoMode('translate'));
  bindSub('sub-gizmo-rotate',()=>setSubGizmoMode('rotate'));
  bindSub('sub-gizmo-scale',()=>setSubGizmoMode('scale'));
  bindSub('sub-gizmo-off',()=>setSubGizmoMode('off'));
  bindSub('sub-add-sphere',()=>addSubpart('sphere',{name:'Sphère'}));
  bindSub('sub-add-ring',()=>addSubpart('ring',{name:'Anneau / Iris',scale:[.28,.28,.12]}));
  bindSub('sub-add-torus',()=>addSubpart('torus',{name:'Tore / Paupière',scale:[.36,.22,.22]}));
  bindSub('sub-add-cone',()=>addSubpart('cone',{name:'Cône / Corne',scale:[.14,.36,.14]}));
  bindSub('sub-add-capsule',()=>addSubpart('capsule',{name:'Capsule / Tentacule',scale:[.14,.42,.14]}));
  bindSub('sub-add-box',()=>addSubpart('box',{name:'Bloc'}));
  bindSub('sub-preset-eye',()=>{
    const eyeParts=[
      {name:'Sclère (globe)',shape:'sphere',pos:[0,1.15,0],rot:[0,0,0],scale:[1.05,1.05,1.0],color:'#f0ebe3',roughness:.12,bone:1},
      {name:'Iris lumineux',shape:'ring',pos:[0,1.15,-.44],rot:[0,0,0],scale:[.62,.62,.28],color:'#d94818',emissive:'#ff3a14',emissiveIntensity:1.5,roughness:.2,bone:1},
      {name:'Pupille',shape:'sphere',pos:[0,1.15,-.48],rot:[0,0,0],scale:[.28,.34,.14],color:'#0c0b10',roughness:.05,bone:1},
      {name:'Reflet',shape:'sphere',pos:[-.12,1.27,-.52],rot:[0,0,0],scale:[.11,.11,.06],color:'#ffffff',emissive:'#ffffff',emissiveIntensity:1.2,roughness:.05,bone:1},
      {name:'Paupière haute',shape:'torus',pos:[0,1.35,-.14],rot:[32,0,0],scale:[1.24,.78,1.12],color:'#4a2c33',roughness:.75,bone:1},
      {name:'Paupière basse',shape:'torus',pos:[0,.95,-.14],rot:[-32,0,0],scale:[1.22,.72,1.08],color:'#4a2c33',roughness:.75,bone:1},
      {name:'Nerf optique',shape:'capsule',pos:[.32,1.05,.52],rot:[78,0,-22],scale:[.24,.75,.24],color:'#70323c',roughness:.65,bone:0,mirror:true},
    ];
    data.subparts=normalizeSculptSubparts(eyeParts,sculptRigJoints(data).length);
    activeSubIndex=1;syncSubUI();edit();
    status('👁 Œil géant créé en 7 calques indépendants — sélectionne n’importe lequel pour le bouger/colorer/agrandir !');
  });
  if($('sub-list'))$('sub-list').onchange=()=>{activeSubIndex=Number($('sub-list').value);syncSubUI();};
  bindSub('sub-dup',()=>{
    const list=data.subparts??[],p=list[activeSubIndex];if(!p||list.length>=maxSculptSubparts)return;
    data.subparts=normalizeSculptSubparts([...list,{...structuredClone(p),name:p.name+' (copie)',pos:[p.pos[0]+.12,p.pos[1],p.pos[2]]}],sculptRigJoints(data).length);
    activeSubIndex=data.subparts.length-1;syncSubUI();edit();
  });
  bindSub('sub-del',()=>{
    const list=data.subparts??[];if(!list[activeSubIndex])return;
    list.splice(activeSubIndex,1);
    if(!list.length)delete data.subparts;
    syncSubUI();edit();
  });
  bindSub('sub-paint',()=>{
    const p=data?.subparts?.[activeSubIndex];if(!p)return;
    openTextureStudio({
      name:p.name||'Sous-objet',
      initial:p.texture??null,
      tint:p.color,
      maxDataBytes:maxSculptTextureLength,
      onApply:async url=>{
        p.texture=url;refreshSubPreview();edit();
        status(`Texture appliquée sur « ${p.name} » !`);
      },
    });
  });
  bindSub('sub-tex-import',()=>$('sub-tex-file')?.click());
  bindSub('sub-tex-clear',()=>editActiveSub(p=>{delete p.texture;}));
  if($('sub-tex-file'))$('sub-tex-file').onchange=async e=>{
    const file=e.target.files?.[0];e.target.value='';
    const p=data?.subparts?.[activeSubIndex];
    if(!file||!p)return;
    try{
      const bmp=await createImageBitmap(file);
      const size=Math.min(512,Math.max(bmp.width,bmp.height));
      const c=document.createElement('canvas');c.width=c.height=size;
      c.getContext('2d').drawImage(bmp,0,0,size,size);bmp.close();
      let url=c.toDataURL('image/webp',.82);
      if(url.length>maxSculptTextureLength)url=c.toDataURL('image/webp',.55);
      if(url.length>maxSculptTextureLength)throw Error('Image trop lourde.');
      p.texture=url;refreshSubPreview();edit();
      status(`Texture importée sur « ${p.name} ».`);
    }catch(err){status('Import impossible : '+(err?.message??err));}
  };
  const editActiveSub=fn=>{
    const p=data?.subparts?.[activeSubIndex];if(!p)return;
    fn(p);refreshSubPreview();edit();
  };
  if($('sub-name'))$('sub-name').oninput=()=>editActiveSub(p=>{p.name=$('sub-name').value.slice(0,28)||'Pièce';});
  if($('sub-shape'))$('sub-shape').onchange=()=>editActiveSub(p=>{p.shape=$('sub-shape').value;});
  if($('sub-bone'))$('sub-bone').onchange=()=>editActiveSub(p=>{p.bone=Number($('sub-bone').value);});
  if($('sub-color'))$('sub-color').oninput=()=>editActiveSub(p=>{p.color=$('sub-color').value;});
  if($('sub-emissive'))$('sub-emissive').oninput=()=>editActiveSub(p=>{p.emissive=$('sub-emissive').value;});
  if($('sub-rough'))$('sub-rough').oninput=()=>editActiveSub(p=>{p.roughness=Number($('sub-rough').value);});
  if($('sub-glow'))$('sub-glow').oninput=()=>editActiveSub(p=>{p.emissiveIntensity=Number($('sub-glow').value);});
  if($('sub-mirror'))$('sub-mirror').onchange=()=>editActiveSub(p=>{if($('sub-mirror').checked)p.mirror=true;else delete p.mirror;});
  subPosInputs.forEach((inp,i)=>{inp.oninput=()=>editActiveSub(p=>{p.pos[i]=T.MathUtils.clamp(inp.valueAsNumber||0,-4,4);});});
  subRotInputs.forEach((inp,i)=>{inp.oninput=()=>editActiveSub(p=>{p.rot[i]=T.MathUtils.clamp(inp.valueAsNumber||0,-360,360);});});
  subScaleInputs.forEach((inp,i)=>{inp.oninput=()=>editActiveSub(p=>{p.scale[i]=T.MathUtils.clamp(inp.valueAsNumber||.1,.01,4);});});
  const requestRender=()=>{if(!raf)raf=requestAnimationFrame(render);};
  controls.addEventListener('change',requestRender);
  const observer=new ResizeObserver(requestRender);observer.observe(canvas);
  let estimateTimer=0,estimateHit=null,guardIndex,guardArray,guardCount=0,guardThickness;
  const topologyBrush=key=>key==='refine'||key==='simplify';
  const selectBrush=key=>{
    const info=brushes.find(([name])=>name===key)??brushes[0];
    key=info[0];
    activeBrush=key;
    toolMode='brush';
    subGizmoMode='off';
    subGizmo.detach();
    syncSubGizmoButtons();
    syncLeftRailHighlight();
    const topology=topologyBrush(key);
    $('spacing-label').hidden=key!=='refine';$('strength-label').hidden=topology;
    $('thickness-options').hidden=key!=='carve'&&key!=='draw'&&key!=='crease';
    $('simplify-options').hidden=key!=='simplify';
    cancelEstimate(true);
    $('hint').textContent=info[3]+(key==='refine'?'. Réduis la taille pour des détails plus fins.':key==='simplify'?'. Augmente la réduction ou agrandis la brosse pour récupérer plus de triangles.':'. Maj pour lisser, Ctrl pour inverser Relief ou Creuser.');

  };
  selectBrush(activeBrush);
  $('spacing').oninput=()=>{$('spacing-value').textContent=$('spacing').value+' px';};
  for(const button of rail.querySelectorAll('[data-brush]'))button.onclick=()=>{
    selectBrush(button.dataset.brush);
  };
  for(const button of rail.querySelectorAll('[data-rail-add]'))button.onclick=()=>{
    const spec=railQuickShapes.find(([shape])=>shape===button.dataset.railAdd);
    if(spec)addSubpart(spec[0],{name:spec[2],...spec[3]});
  };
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
  function updateScaleDims(){
    const el=$('scale-dims');
    if(!el||!mesh?.geometry)return;
    const {size}=sculptBounds({vertices:sculptVertices(mesh.geometry)});
    const fmt=n=>n.toFixed(2).replace('.',',');
    el.textContent=`L ${fmt(size[0])} × H ${fmt(size[1])} × P ${fmt(size[2])} m`;
  }
  function updateCount(){
    const {geometry}=mesh;
    if(data?.skinTexture==='larry'&&geometry.attributes.uv?.count!==geometry.attributes.position.count)applyLarryTexture(mesh);
    $('mesh-count').textContent=countText.format(geometry.index.count/3)+' triangles · '+countText.format(geometry.attributes.position.count)+' / '+countText.format(maxSculptVertices)+' sommets';
    updateScaleDims();
    updateAvatarBudgetUi();
  }
  function updateAvatarBudgetUi(){
    const el=$('avatar-budget'),box=$('avatar-vr-options');
    if(!el||!box)return;
    const isAvatar=data?.usage==='avatar'||data?.usage==='both';
    box.hidden=!isAvatar;
    if(!isAvatar)return;
    const count=mesh?.geometry?.attributes?.position?.count??0;
    const over=count>maxAvatarVrVertices;
    el.textContent=(over?'⚠ ':'✓ ')+countText.format(count)+' / '+countText.format(maxAvatarVrVertices)+' sommets recommandés VR';
    el.style.color=over?'#ff9878':'#8ee6a8';
  }
  const edit=()=>{sculptPreviewDirty||=$('mode').value==='sculpt';dirty=true;status('Modifications en cours');requestRender();};
  const joint=()=>Number($('joint').value);
  const clip=()=>sculptFrames(data,clipIndex());
  function setClip(slot,keys){
    if(slot<4)data.clips[slot]=keys;
    else (data.variantClips??={})[slot]=keys;
  }
  const animationUndo=[],animationRedo=[];
  const animationSnapshot=()=>structuredClone({
    clips:data.clips,variantClips:data.variantClips,clipOptions:data.clipOptions,motionGroups:data.motionGroups,namedVariants:data.namedVariants,
    reactions:data.reactions,
    pose,offsets,frame,playTime,slot:clipIndex(),
  });
  function rememberAnimation(){
    animationUndo.push(animationSnapshot());
    if(animationUndo.length>60)animationUndo.shift();
    animationRedo.length=0;
    updateHistoryButtons();
  }
  function updateHistoryButtons(){
    $('animation-undo').disabled=!animationUndo.length;
    $('animation-redo').disabled=!animationRedo.length;
  }
  function animationHistory(from,to){
    if(!from.length)return;
    to.push(animationSnapshot());
    const state=from.pop();
    for(const key of ['clips','variantClips','clipOptions','motionGroups','namedVariants','reactions'])data[key]=state[key];
    syncClipChoices(state.slot);
    ({frame,playTime,pose,offsets}=state);
    stop();edit();updateControls();updateHistoryButtons();reactionEditor.refresh();
  }
  function library(){
    $('library').replaceChildren(option('','Brouillon'),...models.map(model=>option(model.id,model.name)));
    $('library').value=id??'';
    const part=$('mesh-part'),prior=part.value;
    part.replaceChildren(option('sphere','Sphère'),option('capsule','Capsule / membre'),option('box','Bloc'),
      ...models.filter(model=>model.id!==id).map(model=>option('model:'+model.id,model.name)));
    if(Array.from(part.options).some(option=>option.value===prior))part.value=prior;
  }
  let clipAudioCtx=null,lastLoopCycle=-1,playSessionId=0;
  const activeTrackNodes=new Set(),activeTrackTimers=new Set(),loopingTracks=new Map(),openVarTracks=new Set();
  function getTracks(slot=clipIndex()){
    const opts=data?.clipOptions?.[slot];
    if(Array.isArray(opts?.soundTracks))return opts.soundTracks;
    if(opts?.sound)return [{clip:opts.sound,volume:opts.soundVolume??.85,mode:'animation',delay:0}];
    return [];
  }
  function setTracks(slot,tracks){
    const o=((data.clipOptions??={})[slot]??={});
    const clean=tracks.slice(0,6);
    if(clean.length){
      o.soundTracks=clean;
      o.sound=clean[0].clip;o.soundVolume=clean[0].volume;
    }else{
      delete o.soundTracks;delete o.sound;delete o.soundVolume;
    }
    syncClipSoundUI();edit();
  }
  function stopAllTrackSounds(){
    playSessionId++;
    for(const t of activeTrackTimers)clearTimeout(t);
    activeTrackTimers.clear();
    for(const src of activeTrackNodes){try{src.stop();}catch{}}
    activeTrackNodes.clear();
    loopingTracks.clear();
  }
  async function decodeClipBuffer(clipId){
    const Ctx=globalThis.AudioContext??globalThis.webkitAudioContext;
    clipAudioCtx??=new Ctx();
    await clipAudioCtx.resume();
    const embedded=(data?.embeddedSounds??[]).find(a=>a.id===clipId);
    if(embedded){
      const b64=embedded.data.slice(embedded.data.indexOf(',')+1);
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      return await clipAudioCtx.decodeAudioData(bytes.buffer);
    }
    return synthesizeMapSound(clipAudioCtx,clipId)?.[0]??null;
  }
  async function startTrack(track,trackKey=null,session=playSessionId){
    if(!track?.clip)return;
    try{
      const buf=await decodeClipBuffer(track.clip);
      if(!buf||session!==playSessionId)return;
      const isLoop=track.mode==='loop'&&trackKey!==null;
      const hasVariation=(track.pitchVariation??0)>0||(track.rateVariation??0)>0||(track.volumeVariation??0)>0;
      if(isLoop&&loopingTracks.has(trackKey))return;
      const fire=()=>{
        if(session!==playSessionId)return;
        const src=clipAudioCtx.createBufferSource(),gain=clipAudioCtx.createGain();
        src.buffer=buf;
        // Native src.loop freezes playbackRate/detune/gain forever; retrigger onended when random variation is enabled.
        src.loop=isLoop&&!hasVariation;
        const jitter=spread=>spread>0?(Math.random()*2-1)*spread:0;
        const rate=T.MathUtils.clamp((track.rate??1)+jitter(track.rateVariation??0),.25,3.2);
        const detune=T.MathUtils.clamp((track.pitch??0)+jitter(track.pitchVariation??0),-1800,1800);
        const vol=T.MathUtils.clamp((track.volume??.85)+jitter(track.volumeVariation??0),0,1);
        src.playbackRate.value=rate;
        if(src.detune)src.detune.value=detune;
        gain.gain.value=vol;
        src.connect(gain).connect(clipAudioCtx.destination);
        activeTrackNodes.add(src);
        if(isLoop)loopingTracks.set(trackKey,src);
        src.onended=()=>{
          activeTrackNodes.delete(src);
          if(trackKey!==null&&loopingTracks.get(trackKey)===src)loopingTracks.delete(trackKey);
          src.disconnect();gain.disconnect();
          if(isLoop&&hasVariation&&session===playSessionId&&started!==null){
            fire();
          }
        };
        src.start();
      };
      if((track.delay??0)>0.01&&track.mode!=='loop'){
        const id=setTimeout(()=>{activeTrackTimers.delete(id);fire();},track.delay*1000);
        activeTrackTimers.add(id);
      }else fire();
    }catch{status('Impossible de lire ce son.');}
  }
  function triggerClipSounds(slot=clipIndex(),isLoopCycle=false){
    const tracks=getTracks(slot);
    tracks.forEach((track,idx)=>{
      // 'loop' tracks start once and keep looping smoothly without cutting on animation restart.
      if(track.mode==='loop'){if(!loopingTracks.has(idx))void startTrack(track,idx);return;}
      // 'once' tracks play out fully without being cut on cycle rollover.
      if(track.mode==='once'){if(!isLoopCycle)void startTrack(track);return;}
      // 'animation' tracks re-trigger cleanly on each cycle.
      void startTrack(track);
    });
  }
  function clipSoundChoices(){
    const embedded=data?.embeddedSounds??[];
    return [
      ['','(Choisir un son)'],
      ...embedded.map(a=>[a.id,'🎙 '+a.name]),
      ...Object.keys(larryClips).map(id=>[id,'Entité · '+id.replace('larry-','')]),
      ...Object.entries(surfaceSounds).map(([id,label])=>[id,label]),
      ...Object.entries(ambientSounds).map(([id,label])=>[id,label]),
    ];
  }
  function syncClipSoundUI(){
    const host=$('clip-sound-tracks');
    if(!host)return;
    const slot=clipIndex(),tracks=getTracks(slot),choices=clipSoundChoices();
    const embeddedIds=new Set((data?.embeddedSounds??[]).map(a=>a.id));
    host.replaceChildren();
    if(!tracks.length){
      const empty=document.createElement('p');
      empty.className='hint';empty.style.margin='0';
      empty.textContent='Aucune piste — clique « + Piste » ou « 🎙 Nouveau son ».';
      host.append(empty);return;
    }
    tracks.forEach((track,idx)=>{
      const varKey=`${slot}:${idx}`;
      const card=document.createElement('div');
      card.className='sound-track-card';
      const sel=document.createElement('select');
      for(const [id,label] of choices)sel.append(option(id,label));
      sel.value=track.clip??'';
      sel.onchange=()=>{
        const next=tracks.map(t=>({...t}));
        next[idx].clip=sel.value;
        setTracks(slot,next.filter(t=>t.clip));
      };
      const row=document.createElement('div');
      row.className='sound-track-row';
      const mkCell=(labelText,el)=>{
        const wrap=document.createElement('label');
        wrap.append(document.createTextNode(labelText),el);
        return wrap;
      };
      const mode=document.createElement('select');
      mode.append(option('loop','Boucle libre'),option('once','Complet'),option('animation','Avec anim'));
      mode.value=track.mode??'animation';
      mode.onchange=()=>{const next=tracks.map(t=>({...t}));next[idx].mode=mode.value;setTracks(slot,next);};
      const vol=document.createElement('input');
      vol.type='number';vol.min='0';vol.max='100';vol.step='5';vol.value=String(Math.round((track.volume??.85)*100));
      vol.onchange=()=>{const next=tracks.map(t=>({...t}));next[idx].volume=T.MathUtils.clamp((vol.valueAsNumber||0)/100,0,1);setTracks(slot,next);};
      const del=document.createElement('input');
      del.type='number';del.min='0';del.max='10';del.step='0.05';del.value=String(Number((track.delay??0).toFixed(2)));
      del.onchange=()=>{const next=tracks.map(t=>({...t}));next[idx].delay=T.MathUtils.clamp(del.valueAsNumber||0,0,10);setTracks(slot,next);};
      row.append(mkCell('Mode',mode),mkCell('Vol %',vol),mkCell('Délai s',del));
      const btns=document.createElement('div');btns.className='entity-actions';
      const bPlay=document.createElement('button');bPlay.type='button';bPlay.textContent='▶';bPlay.title='Tester (avec variations aléatoires)';
      bPlay.onclick=()=>void startTrack({...track,mode:'once',delay:0},null,playSessionId);
      const bEdit=document.createElement('button');bEdit.type='button';bEdit.textContent='✎';bEdit.title='Modifier dans Studio audio';
      bEdit.disabled=!embeddedIds.has(track.clip);
      bEdit.onclick=()=>{
        const existing=(data.embeddedSounds??[]).find(a=>a.id===track.clip);if(!existing)return;
        stopAllTrackSounds();
        openAudioStudio({initialName:existing.name,initialDataUrl:existing.data,onSave:({name,dataUrl})=>{
          const updated={id:existing.id,name,data:dataUrl};
          const nextEmb=normalizeSoundAssets((data.embeddedSounds??[]).map(a=>a.id===existing.id?updated:a)).slice(0,6);
          if(!nextEmb.some(a=>a.id===existing.id)){status('Son refusé (taille > 450 ko).');return;}
          data.embeddedSounds=nextEmb;syncClipSoundUI();edit();status(`Son « ${name} » mis à jour !`);
        }});
      };
      const bRm=document.createElement('button');bRm.type='button';bRm.textContent='⌫';bRm.title='Retirer cette piste';
      bRm.onclick=()=>{stopAllTrackSounds();openVarTracks.delete(varKey);setTracks(slot,tracks.filter((_,i)=>i!==idx));};
      btns.append(bPlay,bEdit,bRm);
      const varDetails=document.createElement('details');
      varDetails.open=openVarTracks.has(varKey);
      varDetails.ontoggle=()=>{if(varDetails.open)openVarTracks.add(varKey);else openVarTracks.delete(varKey);};
      const varSum=document.createElement('summary');varSum.textContent='Pitch & variations aléatoires';
      const varGrid=document.createElement('div');varGrid.className='sound-track-vars';
      const mkNum=(labelText,key,min,max,step,def,scale=1)=>{
        const wrap=document.createElement('label');
        const inp=document.createElement('input');inp.type='number';inp.min=String(min);inp.max=String(max);inp.step=String(step);
        inp.value=String(Number(((track[key]??def)*scale).toFixed(2)));
        inp.onchange=()=>{
          const next=tracks.map(t=>({...t}));
          const raw=inp.valueAsNumber;
          next[idx][key]=Number.isFinite(raw)?T.MathUtils.clamp(raw/scale,min/scale,max/scale):def;
          openVarTracks.add(varKey);
          setTracks(slot,next);
        };
        wrap.append(document.createTextNode(labelText),inp);return wrap;
      };
      varGrid.append(
        mkNum('Pitch (cents)','pitch',-1200,1200,25,0),
        mkNum('± Pitch','pitchVariation',0,600,15,0),
        mkNum('Vitesse (×)','rate',.4,2.5,.05,1),
        mkNum('± Vitesse','rateVariation',0,.5,.02,0),
        mkNum('± Volume (%)','volumeVariation',0,60,5,0,100),
      );
      varDetails.append(varSum,varGrid);
      card.append(sel,row,varDetails,btns);
      host.append(card);
    });
  }
  if($('clip-sound-add'))$('clip-sound-add').onclick=()=>{
    const slot=clipIndex(),tracks=getTracks(slot);
    if(tracks.length>=6){status('Maximum 6 pistes audio par animation.');return;}
    const fallback=data.embeddedSounds?.[0]?.id??'larry-step';
    setTracks(slot,[...tracks,{clip:fallback,volume:.85,mode:'animation',delay:0}]);
  };
  if($('clip-sound-studio'))$('clip-sound-studio').onclick=()=>{
    stopAllTrackSounds();
    openAudioStudio({onSave:({name,dataUrl})=>{
      const asset={id:`audio-${safeUuid()}`,name,data:dataUrl};
      const next=normalizeSoundAssets([...(data.embeddedSounds??[]),asset]).slice(0,6);
      if(!next.some(a=>a.id===asset.id)){status('Limite atteinte (6 sons max par entité) ou taille > 450 ko.');return;}
      data.embeddedSounds=next;
      const slot=clipIndex(),tracks=getTracks(slot);
      setTracks(slot,[...tracks,{clip:asset.id,volume:.85,mode:'loop',delay:0}]);
      status(`Son « ${name} » ajouté en nouvelle piste — choisis Boucle / Complet / Avec l’anim !`);
    }});
  };
  function stop(){
    stopAllTrackSounds();lastLoopCycle=-1;
    started=null;$('play').textContent='Lire';
    if(rig)applySculptPose(rig,pose,$('mode').value==='animation'?offsets:undefined);
    requestRender();
  }
  const clipIndex=()=>Number($('clip').value);
  const presets=defaultSculptClips();
  const activeGroup=()=>sculptGroup(clipIndex(),data);
  const presetFor=slot=>presets[slot]??presets[sculptGroups[sculptGroup(slot,data)][0]];
  const selectableSlots=()=>sculptGroups.flatMap((slots,group)=>sculptGroupSlots(data,group).filter(slot=>
    slot===slots[0]||sculptFrames(data,slot).length||data.clipOptions?.[slot]||data.namedVariants?.[slot]));
  function syncClipChoices(slot){
    $('clip').replaceChildren(...selectableSlots().map(id=>option(id,sculptSlotName(data,id))));
    $('clip').value=String(slot);
    syncClipSoundUI();
    if($('clip').value==='')$('clip').value='0';
    const variant=data.namedVariants?.[clipIndex()];
    $('variant-name').value=variant?.name??'';
    $('variant-rename').hidden=$('variant-remove').hidden=!variant;
  }
  function previewFrames(){
    if(clip().length)return clip();
    const fallback=presetFor(clipIndex()),duration=data.clipOptions?.[clipIndex()]?.duration;
    return duration?fitSculptPreset(fallback,duration):fallback;
  }
  const repeats=()=>data.motionGroups?.[activeGroup()]?.repeats??3;
  const looping=()=>sculptLoop(data,clipIndex());
  function updateTarget(){
    targetMarker.position.set($('target-x').valueAsNumber||0,$('target-height').valueAsNumber||0,-($('target-distance').valueAsNumber||0));
    targetMarker.visible=!timePanel.hidden&&!$('target-tools').hidden&&$('target').checked;
    requestRender();
  }
  function updatePlayhead(){
    const duration=clipDuration(previewFrames());
    $('playhead').max=duration;
    $('playhead').value=playTime;
    if(document.activeElement!==$('time-value'))$('time-value').value=playTime.toFixed(2);
    $('time-value').max=duration;
    $('time-end').textContent=playTime.toFixed(2)+' / '+duration.toFixed(2)+' s';
    timePanel.style.setProperty('--play-progress',(playTime/duration*100)+'%');
  }
  function seek(time){
    const frames=previewFrames();
    playTime=T.MathUtils.clamp(time,0,clipDuration(frames));
    frame=keyTimes(clip()).findIndex(at=>Math.abs(at-playTime)<.001);
    const sampled=sampleSculptClip(frames,playTime,looping());
    const translations=sampleSculptClip(frames,playTime,looping(),'offsets');
    if(sampled)pose=data.pivots.map((_,i)=>sampled[i]??[0,0,0]);
    offsets=data.pivots.map((_,i)=>translations?.[i]??[0,0,0]);
    stop();
    updateControls();
  }
  function renderTimeline(){
    const track=$('timeline'),times=keyTimes(clip()),duration=clipDuration(previewFrames());
    track.replaceChildren();
    for(const [i,at] of times.entries()){
      const key=document.createElement('button');key.type='button';
      key.textContent=String(i+1);
      key.title='Pose '+(i+1)+' à '+at.toFixed(2)+' s';
      key.setAttribute('aria-label',key.title);
      key.style.left=(at/duration*100)+'%';
      key.setAttribute('aria-pressed',String(i===frame));
      key.onclick=()=>{frame=i;selectFrame();};
      track.append(key);
    }
  }
  function updateControls(){
    pivots.forEach((input,i)=>{input.value=data.pivots[joint()][i];});
    rotations.forEach((input,i)=>{input.value=pose[joint()][i];});
    translations.forEach((input,i)=>{input.value=offsets[joint()][i];});
    frame=Math.min(frame,Math.max(0,clip().length-1));
    $('frame').replaceChildren(...clip().map((_,i)=>option(i,'Pose '+(i+1))));
    $('frame').value=String(frame);
    renderTimeline();updatePlayhead();
    $('bone-add').disabled=(data.extraBones?.length??0)>=maxExtraBones;
    $('bone-pair').disabled=(data.extraBones?.length??0)>maxExtraBones-2;
    $('bone-remove').disabled=!data.extraBones?.length;
    const extra=data.extraBones?.[joint()-sculptJoints.length];
    $('bone-name-label').hidden=!extra;
    $('bone-name').value=extra?.name??'';
    $('scare').checked=Boolean(data.screamer?.enabled);
    $('scare-duration').value=data.screamer?.duration??.68;
    $('scare-volume').value=Math.round((data.screamer?.volume??.7)*100);
    const group=activeGroup();
    $('loop').checked=looping();
    $('clip-duration').value=Number(clipDuration(previewFrames()).toFixed(2));
    $('clip-duration').min=Number(((keyTimes(clip()).at(-1)??0)+minKeyGap).toFixed(2));
    $('shuffle').checked=Boolean(data.motionGroups?.[group]?.shuffle);
    $('repeats').value=repeats();
    $('repeat-label').hidden=group===3;
    $('variants').hidden=false;
    $('repeats').disabled=!$('shuffle').checked;
    $('contact-effect').hidden=$('screamer-settings').hidden=group!==3;
    $('target-tools').hidden=group!==3&&!$('reaction-tools').open;
    $('key-time').disabled=frame<=0;
    updateTarget();
    $('key-time').max=Math.max(0,clipDuration(clip())-minKeyGap);
    $('key-time').value=keyTimes(clip())[frame]?.toFixed(2)??'';
    $('hold').disabled=$('curve').disabled=!clip()[frame];
    $('hold').value=clip()[frame]?.hold??0;
    $('curve').value=clip()[frame]?.curve??'';
    $('swap-clip').replaceChildren(new Option('Choisir une animation',''),
      ...selectableSlots().filter(slot=>slot!==clipIndex()).map(slot=>option(slot,sculptSlotName(data,slot))));
    $('replace').disabled=$('delete').disabled=frame<0||!clip().length;
    updateHistoryButtons();
    $('add').disabled=clip().length>=12;
  }
  function updateMode(){
    cancelEstimate(true);stop();rig?.dispose();rig=null;ghostRig?.dispose();ghostRig=null;
    clearSculptPreview();anchorPicking=stretchTool=false;anchorMarker.visible=false;
    $('texture-anchor').setAttribute('aria-pressed','false');
    $('texture-stretch-drag').setAttribute('aria-pressed','false');
    material.setValues({emissive:'#000000',emissiveIntensity:1,...(sculptFinishes[data.finish]??sculptFinishes.standard)});
    const mode=$('mode').value;
    for(const key of ['sculpt','motion','animation','textures']){
      $(key+'-tab').setAttribute('aria-pressed',String(key===mode));
    }
    mesh.visible=mode==='sculpt';guides.visible=mode==='motion'||mode==='animation';brushMesh.visible=false;brushRingLine.visible=false;mirrorBrushRingLine.visible=false;
    $('sculpt').hidden=mode!=='sculpt';
    $('motion').hidden=mode!=='motion'&&mode!=='animation';
    $('bind-settings').hidden=mode!=='motion';$('animation').hidden=mode!=='animation';
    $('contact-volumes').hidden=mode!=='motion';
    $('contact-guides-label').hidden=mode!=='motion'&&mode!=='animation';
    $('preset-label').hidden=mode!=='sculpt';
    document.body.dataset.sculptPanel=mode;
    $('translation-panel').hidden=mode!=='animation';
    $('textures').hidden=mode!=='textures';rail.hidden=mode!=='sculpt';timePanel.hidden=mode!=='animation';
    const texSub=$('subtab-textures');
    if(texSub)texSub.setAttribute('aria-pressed',String(mode==='textures'));
    syncTextureControls();
    for(const button of rail.querySelectorAll('[data-brush]'))button.disabled=!mesh.visible;
    title.textContent='Entité / '+{sculpt:'Sculpture',motion:'Squelette',animation:'Animations',textures:'Textures'}[mode];
    if(!mesh.visible){
      const show=mode!=='textures'||$('show-textures').checked;
      const showPaintMask=mode==='textures'&&paintTarget()==='zone'&&$('paint-mask').checked?paintIndex():undefined;
      rig=sculptRig({...data,...snapshot(),textures:show?data.textures:undefined,
        paintZones:show||showPaintMask>=0?data.paintZones:undefined,showPaintMask,
        surfaceStamps:show?(data.surfaceStamps??(mode==='textures'?(data.surfaceStamps=[]):undefined)):undefined,
        showPaintTextures:show,onTextureLoad:()=>{if(inspector.isConnected)requestRender();}});
      if(show&&data.skinTexture==='larry'&&!data.textures)applyLarryTexture(rig.mesh);
      rig.mesh.castShadow=rig.mesh.receiveShadow=true;
      scene.add(rig.mesh);applySculptPose(rig,pose,mode==='animation'?offsets:undefined);
    }
    updateHitbox();
    if(mode==='animation')reactionEditor.refresh();
    if(mode==='sculpt')sculptPreviewDirty=true;
    updateControls();
  }
  function clearSculptPreview(){
    sculptPreview?.surface.dispose();sculptPreview=null;
    material.visible=true;
  }
  function updateSculptPreview(){
    sculptPreviewDirty=false;
    const show=$('sculpt-textures').checked;
    const mask=$('sculpt-mask').value;
    const showPaintMask=mask===''?undefined:Number(mask);
    const textured=show&&(data.skinTexture||data.textures||data.surfaceStamps?.length||data.paintZones?.some(zone=>zone.texture));
    if($('mode').value!=='sculpt'||!textured&&showPaintMask===undefined){clearSculptPreview();return;}
    const source=mesh.geometry;
    if(!sculptPreview||sculptPreview.source!==source||sculptPreview.index!==source.index){
      clearSculptPreview();
      const object=new T.Mesh(source.clone());object.material.dispose();
      const surface=materializeSculpt({...data,textures:show?data.textures:undefined,
        surfaceStamps:show?data.surfaceStamps:undefined,showPaintMask,showPaintTextures:show,
        onTextureLoad:()=>{if(inspector.isConnected)requestRender();}},object);
      if(show&&data.skinTexture==='larry'&&!data.textures)applyLarryTexture(object);
      const materials=Array.isArray(object.material)?object.material:[object.material];
      for(const previewMaterial of materials)previewMaterial.wireframe=material.wireframe;
      object.castShadow=object.receiveShadow=true;scene.add(object);
      sculptPreview={source,index:source.index,object,surface};
    }else{
      const {geometry}=sculptPreview.object;
      for(const key of ['position','normal']){
        const attribute=geometry.attributes[key];
        attribute.array.set(source.attributes[key].array);attribute.needsUpdate=true;
      }
      geometry.computeBoundingSphere();sculptPreview.surface.refreshPaint();
      const materials=Array.isArray(sculptPreview.object.material)?sculptPreview.object.material:[sculptPreview.object.material];
      materials[0].color.set(data.color);
      for(const previewMaterial of materials)previewMaterial.wireframe=material.wireframe;
    }
    material.visible=false;
  }
  const contactOffsets=fields('contact-offset',.01,-3,3),contactRotations=fields('contact-rotation',1,-180,180);
  const contactDirections=['front','back','left','right'];
  const contactIndex=()=>Number($('contact-volume').value);
  function updateContactVolumes(index=contactIndex()){
    const volumes=data.contacts??[];
    $('contact-volume').replaceChildren(...volumes.map(({name},i)=>option(i,name)));
    $('contact-volume').value=String(Math.min(index,volumes.length-1));
    const volume=volumes[contactIndex()];
    $('contact-remove').disabled=$('contact-volume-fields').hidden=!volume;
    $('contact-add').disabled=volumes.length>=maxSculptContacts;
    if(volume){
      $('contact-bone').replaceChildren(...sculptRigJoints(data).map(([name],i)=>option(i,name)));
      for(const field of ['name','bone','radius','length'])$('contact-'+field).value=volume[field];
      contactOffsets.forEach((input,i)=>{input.value=volume.offset[i];});
      contactRotations.forEach((input,i)=>{input.value=volume.rotation[i];});
      $('contact-reacts').checked=volume.reacts;
      for(const direction of contactDirections)$('contact-'+direction).checked=volume.directions.includes(direction);
    }
    for(const child of [...contactGuides.children]){child.geometry.dispose();child.removeFromParent();}
    for(const [i,{radius,length}] of volumes.entries())contactGuides.add(new T.Mesh(
      new T.CapsuleGeometry(radius,length,4,10),i===contactIndex()?selectedContactMaterial:contactMaterial));
    requestRender();
  }
  function editContact(changes){
    const index=contactIndex(),volume=data.contacts?.[index];
    if(!volume)return;
    data.contacts[index]={...volume,...changes};
    data.contacts=normalizeSculptContacts(data.contacts,data.pivots.length);
    edit();updateContactVolumes(index);
  }
  $('contact-volume').onchange=()=>updateContactVolumes();
  $('contact-guides').onchange=requestRender;
  $('contact-add').onclick=()=>{
    const contacts=(data.contacts??=[]);
    if(contacts.length>=maxSculptContacts)return;
    contacts.push({bone:joint()});
    data.contacts=normalizeSculptContacts(contacts,data.pivots.length);
    edit();updateContactVolumes(contacts.length-1);
  };
  $('contact-remove').onclick=()=>{
    if(!data.contacts?.length)return;
    const index=contactIndex();
    data.contacts.splice(index,1);
    for(const rule of data.reactions??[]){
      if(rule.contact===index)rule.contact=-1;
      else if(rule.contact>index)rule.contact--;
    }
    edit();updateContactVolumes();
  };
  $('contact-name').onchange=()=>editContact({name:$('contact-name').value});
  for(const key of ['bone','radius','length'])$('contact-'+key).onchange=()=>editContact({[key]:Number($('contact-'+key).value)});
  $('contact-reacts').onchange=()=>editContact({reacts:$('contact-reacts').checked});
  for(const key of contactDirections)$('contact-'+key).onchange=()=>editContact({directions:contactDirections.filter(side=>$('contact-'+side).checked)});
  for(const [key,inputs] of [['offset',contactOffsets],['rotation',contactRotations]]){
    for(const input of inputs)input.onchange=()=>editContact({[key]:inputs.map(field=>field.valueAsNumber)});
  }
  function updateHitbox(){
    updateContactVolumes();
    const box=sculptHitbox(data.hitbox);
    $('hitbox-enabled').checked=Boolean(data.hitbox);
    $('hitbox-fields').hidden=!data.hitbox;
    for(const key of ['radius','height','base'])$('hitbox-'+key).value=box[key];
    hitboxVolume.visible=Boolean(data.hitbox)&&!data.contacts?.length&&$('mode').value==='motion';
    hitboxVolume.position.y=box.base+box.height*.5;
    hitboxVolume.scale.set(box.radius,box.height,box.radius);
    requestRender();
  }
  $('hitbox-enabled').onchange=()=>{
    if($('hitbox-enabled').checked)data.hitbox=sculptHitbox();
    else delete data.hitbox;
    edit();updateHitbox();
  };
  for(const key of ['radius','height','base'])$('hitbox-'+key).onchange=()=>{
    const value=$('hitbox-'+key).valueAsNumber;
    if(Number.isFinite(value)){data.hitbox=sculptHitbox({...data.hitbox,[key]:value});edit();}
    updateHitbox();
  };
  function load(shape,model){
    mesh?.removeFromParent();mesh?.geometry.dispose();
    id=model?.id;
    const geometry=sculptGeometry(shape,model?.sculpt.vertices,model?.sculpt.indices);
    mesh=new T.Mesh(geometry,material);mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh);
    adjacency=sculptNeighbors(geometry);adaptiveMesh=Boolean(model?.sculpt.indices);updateCount();
    data=normalizeSculpt(model?.sculpt??{base:shape,vertices:sculptVertices(geometry)});
    if(!data.skinTexture&&material.map){material.map=null;material.needsUpdate=true;}
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    pose=sculptPose(data);offsets=sculptPose(data);syncJoints(0);frame=0;playTime=0;undo.length=redo.length=0;dirty=false;
    animationUndo.length=animationRedo.length=textureUndo.length=textureRedo.length=0;syncClipChoices(0);
    $('texture-zone').value='all';$('sculpt-mask').value='';$('paint-tool').value='view';$('paint-target').value='zone';$('paint-mask').checked=false;
    $('name').value=model?.name??'Ma créature';$('contact').value=data.contact;
    if($('character-usage'))$('character-usage').value=data.usage??'entity';
    const meta=normalizeAvatarMeta(data.avatarMeta);
    if($('avatar-hide-head'))$('avatar-hide-head').checked=meta.hideHeadInFirstPerson;
    if($('avatar-hide-legs'))$('avatar-hide-legs').checked=meta.hideLegsInGorillaMode;
    updateAvatarBudgetUi();
    syncSubUI();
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
  const avatarBtn=$('open-avatar');
  if(avatarBtn)avatarBtn.onclick=()=>{if(onOpenAvatar)onOpenAvatar();};
  $('animation-tab').onclick=()=>showMode('animation');
  $('textures-tab').onclick=()=>showMode('textures');
  for(const key of ['paint-hardness','paint-opacity'])$(key).oninput=()=>{
    $(key+'-value').value=$(key).value+' %';
  };
  $('texture-zone').onchange=()=>updateMode();
  $('show-textures').onchange=$('paint-mask').onchange=()=>updateMode();
  $('paint-target').onchange=()=>{
    if(paintTarget()!=='zone'&&$('paint-tool').value==='view')$('paint-tool').value='paint';
    updateMode();
  };
  $('sculpt-textures').onchange=$('sculpt-mask').onchange=()=>{
    clearSculptPreview();sculptPreviewDirty=true;requestRender();
  };
  $('surface-finish').onchange=()=>{rememberTexture();data.finish=$('surface-finish').value;edit();updateMode();};
  $('texture-copy-global').onclick=()=>{if(selectedPaint()&&data.textures?.all)setTexture(data.textures.all);};
  $('texture-anchor').onclick=()=>{
    anchorPicking=!anchorPicking;stretchTool=false;anchorMarker.visible=false;
    $('texture-stretch-drag').setAttribute('aria-pressed','false');
    $('texture-anchor').setAttribute('aria-pressed',String(anchorPicking));
    if(anchorPicking)status('Clique le point du modèle qui doit rester fixe pendant l’étirement.');
    requestRender();
  };
  $('texture-stretch-drag').onclick=()=>{
    stretchTool=!stretchTool;anchorPicking=false;
    $('texture-anchor').setAttribute('aria-pressed','false');
    $('texture-stretch-drag').setAttribute('aria-pressed',String(stretchTool));
    if(stretchTool)status('Glisse sur le modèle pour étirer la texture de la zone. Maj pour lier les deux axes.');
  };
  $('paint-add').onclick=()=>{
    const index=data.paintZones?.length??0;
    if(index>=maxPaintZones)return;
    rememberTexture();
    (data.paintZones??=[]).push({name:'Zone '+(index+1),stamps:[]});
    syncTextureControls();$('texture-zone').value='zone-'+index;
    $('paint-tool').value='paint';$('paint-target').value='zone';$('paint-mask').checked=true;edit();updateMode();
  };
  $('paint-delete').onclick=()=>{
    if(!selectedPaint())return;
    rememberTexture();
    const removed=paintIndex();
    data.paintZones.splice(removed,1);
    if(data.texturePlacement)data.texturePlacement=Object.fromEntries(Object.entries(data.texturePlacement).flatMap(([key,value])=>{
      if(!key.startsWith('zone-'))return [[key,value]];
      const index=Number(key.slice(5));
      return index===removed?[]:[['zone-'+(index>removed?index-1:index),value]];
    }));
    $('texture-zone').value='all';edit();updateMode();
  };
  $('paint-name').onchange=()=>{
    const zone=selectedPaint(),name=$('paint-name').value.trim();
    if(!zone||!name||name===zone.name){syncTextureControls();return;}
    rememberTexture();zone.name=name;edit();syncTextureControls();
  };
  function setTexture(value,selected=$('texture-zone').value){
    const index=selected.startsWith('zone-')?Number(selected.slice(5)):-1;
    const zone=data.paintZones?.[index];
    if(index>=0&&!zone)return;
    rememberTexture();
    if(zone){
      if(value)zone.texture=value;
      else delete zone.texture;
      if(selected===$('texture-zone').value)$('paint-mask').checked=!value;
    }else if(value)data.textures={...data.textures,[selected]:value};
    else{
      delete data.textures[selected];
      if(!Object.keys(data.textures).length)delete data.textures;
    }
    edit();updateMode();
  }
  function resizeTexture(value,placement=data.texturePlacement?.[$('texture-zone').value]){
    if(!Number.isFinite(value)||!selectedTexture())return;
    const scale=sculptTextureScale(value/100),zone=selectedPaint(),key=$('texture-zone').value;
    const previous=sculptTexturePlacement(data.texturePlacement?.[key]);
    const next=sculptTexturePlacement(placement);
    if(scale!==(zone?.scale??data.textureScales?.[key]??1)||JSON.stringify(next)!==JSON.stringify(previous)){
      rememberTexture();
      if(zone)zone.scale=scale;
      else (data.textureScales??={})[key]=scale;
      (data.texturePlacement??={})[key]=next;
      edit();
    }
    syncTextureControls();rig?.setTextureScale(zone?paintIndex():key,scale,next);
  }
  $('texture-scale').onchange=()=>$('texture-scale').value===''?syncTextureControls():resizeTexture($('texture-scale').valueAsNumber);
  $('texture-scale-slider').oninput=()=>{
    const value=$('texture-scale-slider').valueAsNumber;
    $('texture-scale').value=value;
    rig?.setTextureScale(selectedPaint()?paintIndex():$('texture-zone').value,value/100,data.texturePlacement?.[$('texture-zone').value]);requestRender();
  };
  $('texture-scale-slider').onchange=()=>resizeTexture($('texture-scale-slider').valueAsNumber);
  for(const [axis,divisor] of [['angle',1],['u',100],['v',100],['stretchU',100],['stretchV',100]]){
    $('texture-'+axis).onchange=()=>{
      const value=$('texture-'+axis).valueAsNumber;
      if(!Number.isFinite(value)){syncTextureControls();return;}
      const key=$('texture-zone').value;
      const placement={...data.texturePlacement?.[key],[axis]:value/divisor};
      const scale=selectedPaint()?.scale??data.textureScales?.[key]??1;
      resizeTexture(scale*100,placement);
    };
  }
  $('texture-projection').onchange=()=>{
    rememberTexture();
    const key=$('texture-zone').value;
    (data.texturePlacement??={})[key]=sculptTexturePlacement({...data.texturePlacement?.[key],projection:$('texture-projection').value});
    edit();updateMode();
  };
  $('texture-scale-reset').onclick=()=>resizeTexture(100,{projection:$('texture-projection').value});
  $('texture-remove').onclick=()=>{if(selectedTexture())setTexture(undefined);};
  $('texture-studio').onclick=()=>{
    const target=data,selected=$('texture-zone').value;
    openTextureStudio({name:selectedPaint()?.name??sculptTextureZones[selected],
      initial:selectedTexture(),tint:data.color,maxDataBytes:maxSculptTextureLength,
      onApply:async url=>{
        if(data!==target||!inspector.isConnected)throw Error('Le modèle actif a changé.');
        setTexture(url,selected);
      }});
  };
  $('texture-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    const selected=$('texture-zone').value,target=data;
    let bitmap;
    try{
      bitmap=await createImageBitmap(file);
      const image=document.createElement('canvas');
      const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
      image.width=Math.max(1,Math.round(bitmap.width*scale));image.height=Math.max(1,Math.round(bitmap.height*scale));
      image.getContext('2d').drawImage(bitmap,0,0,image.width,image.height);
      let url=image.toDataURL('image/webp',.78);
      if(url.length>maxSculptTextureLength)url=image.toDataURL('image/webp',.55);
      if(url.length>maxSculptTextureLength)throw Error();
      if(data===target&&inspector.isConnected)setTexture(url,selected);
    }catch{status('Image illisible ou trop lourde.');}
    finally{bitmap?.close();}
  };
  $('default-motion').onclick=()=>{
    if(clip().length&&!confirm('Remplacer les poses clés de cette animation ?'))return;
    rememberAnimation();
    const keys=presetFor(clipIndex()).map(key=>({...key,pose:data.pivots.map((_,i)=>[...(key.pose[i]??[0,0,0])])}));
    const duration=data.clipOptions?.[clipIndex()]?.duration;
    setClip(clipIndex(),duration?fitSculptPreset(keys,duration):keys);
    frame=0;selectFrame();edit();
  };
  $('preset').onchange=()=>{
    const value=$('preset').value;$('preset').value='';
    if(value&&canLeave())load('sphere',sculptPreset(value));
  };
  $('blend').onchange=()=>{data.skinBlend=Number($('blend').value);edit();updateMode();};
  $('wire').onchange=()=>{material.wireframe=$('wire').checked;sculptPreviewDirty=true;requestRender();};
  $('color').oninput=()=>{data.color=$('color').value;material.color.set(data.color);edit();};
  $('name').oninput=edit;
  $('contact').onchange=()=>{data.contact=$('contact').value;edit();};
  if($('character-usage'))$('character-usage').onchange=()=>{
    const usage=$('character-usage').value;
    if(usage==='entity'){delete data.usage;}
    else{data.usage=usage;data.avatarMeta=normalizeAvatarMeta(data.avatarMeta);}
    updateAvatarBudgetUi();
    syncSubUI();edit();
  };
  if($('avatar-hide-head'))$('avatar-hide-head').onchange=()=>{
    data.avatarMeta=normalizeAvatarMeta({...data.avatarMeta,hideHeadInFirstPerson:$('avatar-hide-head').checked});edit();
  };
  if($('avatar-hide-legs'))$('avatar-hide-legs').onchange=()=>{
    data.avatarMeta=normalizeAvatarMeta({...data.avatarMeta,hideLegsInGorillaMode:$('avatar-hide-legs').checked});edit();
  };
  if($('avatar-optimize'))$('avatar-optimize').onclick=()=>{
    if(stroke||!mesh.visible)return;
    const geometry=mesh.geometry;
    if(geometry.attributes.position.count<=maxAvatarVrVertices){
      status('Déjà sous le budget VR (≤ 4 000 sommets).');return;
    }
    const prior=snapshot();
    geometry.computeBoundingSphere();
    const {center,radius}=geometry.boundingSphere;
    let changed=false;
    for(let i=0;i<14&&geometry.attributes.position.count>maxAvatarVrVertices;i++){
      if(!simplifySculpt(geometry,[center],radius+.01,Math.max(.035,radius*(.12+i*.02))))break;
      changed=true;
    }
    if(changed){remember(prior);adaptiveMesh=true;adjacency=sculptNeighbors(geometry);updateCount();edit();}
    const rep=vrAvatarBudgetReport({vertices:new Array(geometry.attributes.position.count*3)});
    status(rep.overBudget?`Réduit à ${rep.vertices} sommets (simplifie encore un peu si besoin).`:`Optimisé pour VR : ${rep.vertices} / ${maxAvatarVrVertices} sommets.`);
  };
  if($('avatar-equip'))$('avatar-equip').onclick=()=>{
    if(data.usage!=='avatar'&&data.usage!=='both'){data.usage='avatar';if($('character-usage'))$('character-usage').value='avatar';updateAvatarBudgetUi();}
    const saved=saveSculpt();
    if(!saved)return;
    try{localStorage.setItem(equippedSculptAvatarKey,saved.id);}catch{}
    status(`« ${saved.name} » équipé comme ton avatar joueur (PC & VR) !`);
  };
  if($('convert-legacy-avatar'))$('convert-legacy-avatar').onclick=()=>{
    if(!canLeave())return;
    const pack=readModelPack(localStorage);
    const legacy=pack.models.find(m=>m.id===pack.avatarId&&m.kind==='avatar')??pack.models.find(m=>m.kind==='avatar');
    if(!legacy){status('Aucun avatar classique trouvé dans les modèles.');return;}
    const converted=avatarPartsToSculpt(legacy);
    if(!converted){status('Conversion impossible pour cet avatar.');return;}
    load('sphere',{id:undefined,name:legacy.name||'Mon avatar',sculpt:converted});
    status('Avatar converti ! Ajuste le maillage ou clique sur « Équiper comme mon avatar ».');
  };
  const buildReturnParams=(extra={})=>{
    const out=new URLSearchParams(extra);
    const exercise=params.get('exercise');
    if(exercise)out.set('exercise',exercise);
    if(params.get('project')==='1')out.set('project','1');
    const card=params.get('card');
    if(card)out.set('card',card);
    return out;
  };
  function saveSculpt(){
    if(!id&&models.length>=20){status('La bibliothèque contient déjà 20 créatures.');return;}
    const sculpt=normalizeSculpt({...data,...snapshot()});
    if(!sculpt){status('Le maillage de cette entité est invalide.');return;}
    const entry={id:id??safeUuid(),name:$('name').value.trim()||'Ma créature',sculpt};
    const next=[...models.filter(model=>model.id!==id),entry];
    try{localStorage.setItem(sculptStorage,JSON.stringify(next));}
    catch{status('Sauvegarde impossible. Le stockage du navigateur est plein ou bloqué.');return;}
    models.splice(0,models.length,...next);id=entry.id;dirty=false;library();
    status('Entité enregistrée.');
    return entry;
  }
  $('save').onclick=saveSculpt;
  const applyMapBtn=$('apply-map');
  if(applyMapBtn){
    applyMapBtn.hidden=!editingMapEntity;
    applyMapBtn.onclick=async()=>{
      const sculpt=normalizeSculpt({...data,...snapshot()});
      if(!sculpt){status('Le maillage de cette entité est invalide.');return;}
      const name=$('name').value.trim()||stagedMapEntity?.name||'Entité';
      const payload={
        entityId:stagedMapEntity?.entityId??null,
        entityIndex:stagedMapEntity?.entityIndex??null,
        name,
        look:stagedMapEntity?.look??'sentinelle',
        sculptId:id??stagedMapEntity?.sculptId??null,
        sculpt,
        savedAt:Date.now(),
      };
      try{
        await writeLocalMap(entityEditKey,JSON.stringify(payload));
      }catch(error){
        status('Impossible de sauvegarder le retour vers la carte : '+(error?.message||'stockage indisponible.'));
        return;
      }
      // Best-effort non-fatal localStorage mirror.
      try{
        const chosen=readSculpts(localStorage);
        if(payload.sculptId&&(chosen.some(m=>m.id===payload.sculptId)||chosen.length<20)){
          const next=[...chosen.filter(m=>m.id!==payload.sculptId),{id:payload.sculptId,name,sculpt}];
          localStorage.setItem(sculptStorage,JSON.stringify(next));
        }
      }catch{}
      dirty=false;
      location.assign('./editor.html?'+buildReturnParams({tab:'entities',applyEntity:'1'}));
    };
  }
  $('entity-export').onclick=()=>{
    try{
      const entry=writeSculptEntityFile({name:$('name').value,sculpt:{...data,...snapshot()}});
      const blob=new Blob([JSON.stringify(entry)],{type:'application/json'});
      if(blob.size>maxEntityFileBytes)throw Error('L’entité dépasse 8 Mo.');
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      const name=entry.name.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      link.href=url;link.download=(name||'entite')+'.gorilla-entity.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30_000);
      status('Entité exportée.');
    }catch(error){status(error.message);}
  };
  $('entity-import').onchange=async()=>{
    const input=$('entity-import'),file=input.files?.[0],prior=data;
    if(!file)return;
    try{
      if(file.size>maxEntityFileBytes)throw Error('Le fichier d’entité dépasse 8 Mo.');
      const imported=readSculptEntityFile(JSON.parse(await file.text()));
      if(data!==prior||!canLeave())return;
      if(models.length>=20)throw Error('La bibliothèque contient déjà 20 créatures.');
      const entry={id:safeUuid(),...imported};
      localStorage.setItem(sculptStorage,JSON.stringify([...models,entry]));
      models.push(entry);load(entry.sculpt.base,entry);status('Entité importée.');
    }catch(error){status(error.name==='QuotaExceededError'?'Le stockage du navigateur est plein.':error.message);}
    finally{input.value='';}
  };
  $('place').onclick=()=>{
    const entry=saveSculpt();
    if(!entry)return;
    location.assign('./editor.html?'+buildReturnParams({tab:'entities',entity:entry.id}));
  };
  $('joint').onchange=()=>{updateControls();requestRender();};
  pivots.forEach((input,i)=>{input.onchange=()=>{
    if(!Number.isFinite(input.valueAsNumber)){updateControls();return;}
    data.pivots[joint()][i]=T.MathUtils.clamp(input.valueAsNumber,-3,3);edit();updateMode();
  };});
  for(const [inputs,values,limit] of [[rotations,()=>pose,180],[translations,()=>offsets,3]]){
    inputs.forEach((input,axis)=>{
      let grouped=false;
      input.onblur=input.onchange=()=>{
        if(grouped){grouped=false;updateControls();}
      };
      input.oninput=()=>{
        if(!Number.isFinite(input.valueAsNumber))return;
        const animation=$('mode').value==='animation';
        const value=T.MathUtils.clamp(input.valueAsNumber,-limit,limit);
        if(value===values()[joint()][axis])return;
        if(animation&&!grouped){
          if(!beginPoseEdit()){updateControls();return;}
          grouped=true;
        }
        values()[joint()][axis]=value;
        if(animation)commitPoseEdit();
        stop();
      };
    });
  }
  function selectFrame(){
    const key=clip()[frame];
    pose=key?structuredClone(key.pose):sculptPose(data);
    offsets=key?.offsets?structuredClone(key.offsets):sculptPose(data);
    playTime=keyTimes(clip())[frame]??0;
    stop();updateControls();
  }
  function appendJoint(parent,pivot,name){
    const index=data.pivots.length;
    (data.extraBones??=[]).push({name:name??'Os '+(index-sculptJoints.length+1),parent});
    data.pivots.push(pivot);
    pose.push([0,0,0]);offsets.push([0,0,0]);
    for(const keys of [...data.clips,...Object.values(data.variantClips??{})])for(const key of keys){
      key.pose.push([0,0,0]);key.offsets?.push([0,0,0]);
    }
    return index;
  }
  function finishJointEdit(index){
    animationUndo.length=animationRedo.length=0;
    syncJoints(index);edit();updateMode();
  }
  $('bone-add').onclick=()=>{
    const parent=joint(),[x,y,z]=data.pivots[parent];
    finishJointEdit(appendJoint(parent,[x,Math.min(3,y+.12),z]));
  };
  $('bone-pair').onclick=()=>{
    const parent=joint(),[x,y,z]=data.pivots[parent];
    const offset=Math.max(.15,Math.abs(x)+.12);
    const label='Os '+(data.pivots.length-sculptJoints.length+1);
    const other=sculptRigJoints(data).findIndex((_,i)=>{
      const [ox,oy,oz]=data.pivots[i];
      return Math.abs(ox+x)+Math.abs(oy-y)+Math.abs(oz-z)<.035;
    });
    const first=appendJoint(x>0&&other>=0?other:parent,[-offset,y,z],label+' G');
    appendJoint(x<0&&other>=0?other:parent,[offset,y,z],label+' D');
    finishJointEdit(first);
  };
  $('bone-remove').onclick=()=>{
    if(!data.extraBones?.length)return;
    data.extraBones.pop();data.pivots.pop();pose.pop();offsets.pop();
    if(data.contacts){
      const prior=data.contacts;
      data.contacts=prior.filter(contact=>contact.bone<data.pivots.length);
      for(const rule of data.reactions??[])if(rule.contact>=0)rule.contact=data.contacts.indexOf(prior[rule.contact]);
    }
    for(const keys of [...data.clips,...Object.values(data.variantClips??{})])for(const key of keys){
      key.pose.pop();key.offsets?.pop();
    }
    animationUndo.length=animationRedo.length=0;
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
    if(activeGroup()!==3){$('clip').value='3';frame=0;selectFrame();}
    previewScareUntil=performance.now()+Math.max(.15,$('scare-duration').valueAsNumber||.68)*1000;
    seek(0);$('play').click();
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
  const stopReactionPreview=()=>{for(const timer of previewTimers.splice(0))clearTimeout(timer);};
  const reactionEditor=createSculptReactionEditor($('reaction-editor'),{data:()=>data,edit,preview:rule=>{
    stopReactionPreview();
    for(const action of rule.actions)previewTimers.push(setTimeout(async()=>{
      if($('mode').value!=='animation')return;
      if(action.type==='animation'){
        syncClipChoices(action.slot);seek(0);$('play').click();
        previewTimers.push(setTimeout(()=>{if(started!==null)seek(playTime);},action.duration*1000));
      }else if(action.type==='scream'){
        const Audio=window.AudioContext??window.webkitAudioContext;
        if(!Audio)return;
        try{
          audition??=new Audio();await audition.resume();
          const source=audition.createBufferSource(),gain=audition.createGain();
          source.buffer=larryBuffer(audition,action.sound==='growl'?'larry-hunt':'larry-scream')[0];
          gain.gain.value=action.volume*.55;source.connect(gain);gain.connect(audition.destination);
          source.start(0,0,Math.min(action.duration,source.buffer.duration));
          source.onended=()=>{source.disconnect();gain.disconnect();};
        }catch{status('Le son ne peut pas être lu dans cet aperçu.');}
      }else if(action.type==='camera')status('Caméra · '+action.duration.toFixed(2)+' s');
      else if(action.type==='message')status(action.text||'Message vide');
      else status('Impulsion · '+action.speed.toFixed(1)+' m/s');
    },action.at*1000));
  }});
  $('reaction-tools').ontoggle=()=>{
    $('target-tools').hidden=activeGroup()!==3&&!$('reaction-tools').open;
    updateTarget();
  };
  $('clip').onchange=()=>{syncClipChoices(clipIndex());frame=0;selectFrame();};
  $('variant-add').onclick=()=>{
    const slot=Array.from({length:maxSculptVariants},(_,i)=>i+sculptStates.length).find(i=>!data.namedVariants?.[i]);
    if(slot===undefined){status('La limite de variantes est atteinte.');return;}
    const group=activeGroup(),name=$('variant-name').value.trim()||sculptStates[sculptGroups[group][0]]+' · Variante '+(slot-sculptStates.length+1);
    rememberAnimation();
    const frames=structuredClone(previewFrames());
    (data.namedVariants??={})[slot]={group,name};
    setClip(slot,frames);
    syncClipChoices(slot);frame=0;edit();selectFrame();reactionEditor.refresh();
  };
  $('variant-rename').onclick=()=>{
    const variant=data.namedVariants?.[clipIndex()],name=$('variant-name').value.trim();
    if(!variant||!name||name===variant.name)return;
    rememberAnimation();variant.name=name;syncClipChoices(clipIndex());edit();updateControls();reactionEditor.refresh();
  };
  $('variant-remove').onclick=()=>{
    const slot=clipIndex(),variant=data.namedVariants?.[slot];
    if(!variant)return;
    rememberAnimation();
    delete data.namedVariants[slot];delete data.variantClips[slot];
    for(const rule of data.reactions??[])for(const action of rule.actions)if(action.slot===slot)action.slot=3;
    if(data.clipOptions)delete data.clipOptions[slot];
    syncClipChoices(sculptGroups[variant.group][0]);frame=0;edit();selectFrame();reactionEditor.refresh();
  };
  $('frame').onchange=()=>{frame=Number($('frame').value);selectFrame();};
  const makeFrame=()=>({pose:structuredClone(pose),offsets:structuredClone(offsets)});
  function poseKey(){
    const frames=previewFrames();
    const selected=keyTimes(frames).findIndex(at=>Math.abs(at-playTime)<.001);
    if(selected>=0)return {frames,index:selected};
    if(frames.length>=12){status('Cette animation contient déjà 12 poses clés.');return null;}
    const result=insertSculptKey(frames,playTime,{...makeFrame(),duration:.35});
    if(result.index<0){status('Écarte les poses clés pour ajouter une clé à cet endroit.');return null;}
    return result;
  }
  function beginPoseEdit(){
    const result=poseKey();
    if(!result)return false;
    rememberAnimation();
    setClip(clipIndex(),structuredClone(result.frames));frame=result.index;
    playTime=keyTimes(clip())[frame];
    renderTimeline();updatePlayhead();
    return true;
  }
  function commitPoseEdit(){
    Object.assign(clip()[frame],makeFrame());
    edit();
  }
  function applyKeys(result){
    if(result.frames===clip()||result.index<0)return;
    rememberAnimation();
    if(!result.frames.length)((data.clipOptions??={})[clipIndex()]??={}).duration=clipDuration(clip());
    setClip(clipIndex(),result.frames);frame=result.index;edit();selectFrame();
  }
  $('add').onclick=()=>{
    if(clip().length>=12)return;
    const key={...makeFrame(),duration:.35};
    const duration=clipDuration(previewFrames());
    const initial=playTime>=minKeyGap&&!clip().length?
      [{duration,pose:data.pivots.map((_,i)=>previewFrames()[0].pose[i]??[0,0,0])}]:clip();
    applyKeys(insertSculptKey(initial,playTime,key,duration));
  };
  $('replace').onclick=()=>{
    rememberAnimation();Object.assign(clip()[frame],makeFrame());edit();selectFrame();
  };
  for(const field of ['hold','curve'])$(field).onchange=()=>{
    const key=clip()[frame];
    if(!key)return;
    rememberAnimation();
    key.hold=T.MathUtils.clamp($('hold').valueAsNumber||0,0,key.duration);
    key.curve=$('curve').value;
    edit();updateControls();
  };
  $('delete').onclick=()=>applyKeys({frames:removeSculptKey(clip(),frame),index:Math.max(0,frame-1)});
  $('rest').onclick=()=>{
    if(!beginPoseEdit())return;
    pose=sculptPose(data);offsets=sculptPose(data);commitPoseEdit();stop();updateControls();
  };
  $('playhead').oninput=()=>seek($('playhead').valueAsNumber);
  $('timeline').onclick=event=>{
    if(event.target!==$('timeline'))return;
    const track=$('timeline').getBoundingClientRect();
    seek((event.clientX-track.left)/track.width*clipDuration(previewFrames()));
  };
  $('key-time').onchange=()=>{
    const time=$('key-time').valueAsNumber;
    if(Number.isFinite(time))applyKeys(moveSculptKey(clip(),frame,time));
  };
  $('time-value').onchange=()=>{if(Number.isFinite($('time-value').valueAsNumber))seek($('time-value').valueAsNumber);};
  $('clip-duration').onchange=()=>{
    const value=$('clip-duration').valueAsNumber;
    if(!Number.isFinite(value)){updateControls();return;}
    rememberAnimation();
    const duration=T.MathUtils.clamp(value,minKeyGap,maxKeyGap);
    const frames=clip().length?resizeSculptClip(clip(),duration):fitSculptPreset(previewFrames(),duration);
    const options=((data.clipOptions??={})[clipIndex()]??={});
    options.duration=clipDuration(frames);
    if(clip().length)setClip(clipIndex(),frames);
    edit();seek(playTime);
  };
  $('loop').onchange=()=>{
    rememberAnimation();
    ((data.clipOptions??={})[clipIndex()]??={}).loop=$('loop').checked;
    edit();seek(playTime);
  };
  $('shuffle').onchange=$('repeats').onchange=()=>{
    rememberAnimation();
    (data.motionGroups??={})[activeGroup()]={shuffle:$('shuffle').checked,
      repeats:T.MathUtils.clamp(Math.round($('repeats').valueAsNumber||3),1,16)};
    edit();updateControls();
  };
  $('ghost').onchange=requestRender;
  $('target').onchange=$('target-x').oninput=$('target-distance').oninput=$('target-height').oninput=updateTarget;
  $('target-view').onclick=()=>{
    updateTarget();
    camera.position.copy(targetMarker.position);
    controls.target.set(0,targetMarker.position.y,0);
    controls.update();requestRender();
  };
  $('animation-undo').onclick=()=>animationHistory(animationUndo,animationRedo);
  $('animation-redo').onclick=()=>animationHistory(animationRedo,animationUndo);
  $('swap-clip').onchange=()=>{
    const other=$('swap-clip').value;
    if(other==='')return;
    const i=clipIndex(),j=Number(other),first=clip(),second=sculptFrames(data,j);
    rememberAnimation();
    setClip(i,second);setClip(j,first);
    if(data.clipOptions)[data.clipOptions[i],data.clipOptions[j]]=[data.clipOptions[j],data.clipOptions[i]];
    frame=0;edit();selectFrame();
  };
  $('play').onclick=()=>{
    if(started!==null){seek(playTime);return;}
    if(!clip().length)status('Aperçu de l’animation de base.');
    if(playTime>=clipDuration(previewFrames()))playTime=0;
    lastLoopCycle=0;
    started=performance.now()-playTime*1000;$('play').textContent='Pause';
    triggerClipSounds(clipIndex(),false);
    requestRender();
  };
  const buffer=()=>mesh.geometry.attributes.position;
  const snapshot=()=>({
    base:data.base,
    vertices:sculptVertices(mesh.geometry),
    indices:adaptiveMesh?Array.from(mesh.geometry.index.array):undefined,
    pivots:structuredClone(data.pivots),
    subparts:structuredClone(data.subparts),
    hitbox:data.hitbox?structuredClone(data.hitbox):undefined,
    contacts:data.contacts?structuredClone(data.contacts):undefined,
    reactions:data.reactions?structuredClone(data.reactions):undefined,
    clips:structuredClone(data.clips),
    variantClips:data.variantClips?structuredClone(data.variantClips):undefined,
    paintZones:data.paintZones?structuredClone(data.paintZones):undefined,
    surfaceStamps:data.surfaceStamps?structuredClone(data.surfaceStamps):undefined,
    avatarMeta:data.avatarMeta?structuredClone(data.avatarMeta):undefined,
  });
  function changed(dirtyIds=null){
    if(dirtyIds&&mesh.geometry.attributes.normal&&mesh.geometry.index){
      applySculptPositionsInPlace(mesh.geometry,dirtyIds,{adjacency:getCachedAdjacency(mesh.geometry),scratch:sculptScratch});
    }else{
      buffer().needsUpdate=true;mesh.geometry.boundingBox=null;
      mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();
    }
    updateScaleDims();
    edit();
  }
  function history(from,to){
    if(!from.length||stroke||!mesh.visible)return;
    to.push(snapshot());
    const prior=from.pop();
    cancelEstimate(true);mesh.geometry.dispose();
    mesh.geometry=sculptGeometry(prior.base,prior.vertices,prior.indices);
    if(prior.pivots)data.pivots=structuredClone(prior.pivots);
    if(prior.subparts!==undefined)data.subparts=structuredClone(prior.subparts);
    if(prior.hitbox!==undefined)data.hitbox=prior.hitbox?structuredClone(prior.hitbox):undefined;
    if(prior.contacts!==undefined)data.contacts=prior.contacts?structuredClone(prior.contacts):undefined;
    if(prior.reactions!==undefined)data.reactions=prior.reactions?structuredClone(prior.reactions):undefined;
    if(prior.clips)data.clips=structuredClone(prior.clips);
    if(prior.variantClips!==undefined)data.variantClips=prior.variantClips?structuredClone(prior.variantClips):undefined;
    if(prior.paintZones!==undefined)data.paintZones=prior.paintZones?structuredClone(prior.paintZones):undefined;
    if(prior.surfaceStamps!==undefined)data.surfaceStamps=prior.surfaceStamps?structuredClone(prior.surfaceStamps):undefined;
    if(prior.avatarMeta!==undefined)data.avatarMeta=prior.avatarMeta?structuredClone(prior.avatarMeta):undefined;
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    adaptiveMesh=Boolean(prior.indices);adjacency=sculptNeighbors(mesh.geometry);
    clearSculptPreview();sculptPreviewDirty=true;
    updateCount();syncSubUI?.();updateHitbox?.();updateControls?.();
    edit();
  }
  function applyGlobalScale(factor){
    if(stroke||!mesh.visible)return;
    const f=Number(factor);
    if(!Number.isFinite(f)||f<=0||Math.abs(f-1)<1e-6)return;
    const prior=snapshot();
    const currentSculpt={...data,...prior};
    const {sculpt:scaled,clamped,warnings}=scaleSculpt(currentSculpt,f);
    remember(prior);
    mesh.geometry.dispose();
    mesh.geometry=sculptGeometry(scaled.base,scaled.vertices,scaled.indices);
    if(scaled.pivots)data.pivots=scaled.pivots;
    if(scaled.subparts!==undefined)data.subparts=scaled.subparts;
    if(scaled.hitbox!==undefined)data.hitbox=scaled.hitbox;
    if(scaled.contacts!==undefined)data.contacts=scaled.contacts;
    if(scaled.reactions!==undefined)data.reactions=scaled.reactions;
    if(scaled.clips)data.clips=scaled.clips;
    if(scaled.variantClips!==undefined)data.variantClips=scaled.variantClips;
    if(scaled.paintZones!==undefined)data.paintZones=scaled.paintZones;
    if(scaled.surfaceStamps!==undefined)data.surfaceStamps=scaled.surfaceStamps;
    if(scaled.avatarMeta!==undefined)data.avatarMeta=scaled.avatarMeta;
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    adaptiveMesh=Boolean(scaled.indices);
    adjacency=sculptNeighbors(mesh.geometry);
    clearSculptPreview();sculptPreviewDirty=true;
    updateCount();syncSubUI?.();updateHitbox?.();updateControls?.();
    edit();
    const report=$('scale-report');
    const msg=clamped
      ?`Échelle ×${f.toFixed(2)} appliquée (limité sur : ${warnings.join(', ')}).`
      :`Échelle ×${f.toFixed(2)} appliquée.`;
    if(report)report.textContent=msg;
    status(msg);
  }
  $('scale-half').onclick=()=>applyGlobalScale(.5);
  $('scale-double').onclick=()=>applyGlobalScale(2);
  $('scale-apply').onclick=()=>applyGlobalScale(Number($('scale-factor').value));
  const historyPush=entry=>{
    undoOrder.push(entry);
    redoOrder.length=0;
    while(undoOrder.length>40)undoOrder.shift();
  };
  $('undo').onclick=()=>{
    if(stroke||!mesh.visible)return;
    const kind=undoOrder.at(-1);
    if(kind==='delta'&&deltaHistory.canUndo){
      undoOrder.pop();redoOrder.push('delta');
      if(deltaHistory.undo(mesh.geometry)){updateScaleDims();edit();return;}
    }
    if(undo.length){
      if(kind==='snapshot'){undoOrder.pop();redoOrder.push('snapshot');}
      history(undo,redo);
    }
  };
  $('redo').onclick=()=>{
    if(stroke||!mesh.visible)return;
    const kind=redoOrder.at(-1);
    if(kind==='delta'&&deltaHistory.canRedo){
      redoOrder.pop();undoOrder.push('delta');
      if(deltaHistory.redo(mesh.geometry)){updateScaleDims();edit();return;}
    }
    if(redo.length){
      if(kind==='snapshot'){redoOrder.pop();undoOrder.push('snapshot');}
      history(redo,undo);
    }
  };
  $('mesh-merge').onclick=()=>{
    const kind=$('mesh-part').value,saved=models.find(model=>'model:'+model.id===kind);
    let part=saved?sculptGeometry(saved.sculpt.base,saved.sculpt.vertices,saved.sculpt.indices):
      kind==='box'?new T.BoxGeometry(.6,.6,.6,3,3,3):
      kind==='capsule'?new T.CapsuleGeometry(.19,.56,5,10):new T.IcosahedronGeometry(.38,3);
    const base=mesh.geometry.clone(),scale=T.MathUtils.clamp($('mesh-size').valueAsNumber||.65,.05,2);
    const xyz=meshPosition.map(input=>T.MathUtils.clamp(input.valueAsNumber||0,-3,3));
    for(const geometry of [base,part])for(const attribute of Object.keys(geometry.attributes))
      if(attribute!=='position')geometry.deleteAttribute(attribute);
    if(!part.index){const source=part;part=mergeVertices(source,1e-5);source.dispose();}
    part.scale(scale,scale,scale).translate(...xyz);
    const pieces=[base,part];
    if($('mesh-side').value==='pair'&&Math.abs(xyz[0])>.001){
      const mirrored=part.clone().scale(-1,1,1);
      const index=mirrored.index.array;
      for(let i=0;i<index.length;i+=3)[index[i],index[i+1]]=[index[i+1],index[i]];
      pieces.push(mirrored);
    }
    const merged=mergeGeometries(pieces);
    for(const geometry of pieces)geometry.dispose();
    if(!merged)return;
    const welded=mergeVertices(merged,.001);merged.dispose();
    if(welded.attributes.position.count>maxSculptVertices||welded.index.count>maxSculptVertices*7){
      welded.dispose();status('Maillage trop dense. Simplifie la pièce avant de l’assembler.');return;
    }
    remember(snapshot());
    mesh.geometry.dispose();mesh.geometry=welded;
    adaptiveMesh=true;adjacency=sculptNeighbors(welded);updateCount();
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    changed();status('Pièce assemblée. Les sommets coïncidents ont été soudés.');
  };
  function mergeKitSpecs(specs,label){
    if(stroke||!mesh.visible)return;
    const base=mesh.geometry.clone();
    const cleanAttr=g=>{for(const a of Object.keys(g.attributes))if(a!=='position')g.deleteAttribute(a);return g;};
    cleanAttr(base);
    const pieces=[base];
    const pushPart=(geo,pos=[0,0,0],rot=[0,0,0],mirror=false)=>{
      let g=geo.index?geo:mergeVertices(geo,1e-5);
      if(g!==geo)geo.dispose();
      cleanAttr(g);
      if(rot[0])g.rotateX(rot[0]);if(rot[1])g.rotateY(rot[1]);if(rot[2])g.rotateZ(rot[2]);
      g.translate(pos[0],pos[1],pos[2]);
      pieces.push(g);
      if(mirror&&Math.abs(pos[0])>.001){
        const m=g.clone().scale(-1,1,1);
        const idx=m.index.array;
        for(let i=0;i<idx.length;i+=3)[idx[i],idx[i+1]]=[idx[i+1],idx[i]];
        pieces.push(m);
      }
    };
    for(const spec of specs)pushPart(spec.geo(),spec.pos,spec.rot,spec.mirror);
    const merged=mergeGeometries(pieces);
    for(const g of pieces)g.dispose();
    if(!merged)return;
    const welded=mergeVertices(merged,.001);merged.dispose();
    if(welded.attributes.position.count>maxSculptVertices||welded.index.count>maxSculptVertices*7){
      welded.dispose();status('Maillage trop dense. Simplifie un peu avant d’ajouter cette pièce.');return;
    }
    remember(snapshot());
    mesh.geometry.dispose();mesh.geometry=welded;
    adaptiveMesh=true;adjacency=sculptNeighbors(welded);updateCount();
    if(data.skinTexture==='larry')applyLarryTexture(mesh);
    changed();status(label+' ajouté — sculpte ou lisse avec Shift.');
  }
  const bindKit=(key,fn)=>{const el=$(key);if(el)el.onclick=fn;};
  bindKit('kit-head',()=>mergeKitSpecs([{geo:()=>new T.IcosahedronGeometry(.28,2),pos:[0,1.42,.02]}],'Tête'));
  bindKit('kit-arms',()=>mergeKitSpecs([{geo:()=>new T.CapsuleGeometry(.11,.55,4,8),pos:[.52,.88,0],rot:[0,0,-.32],mirror:true}],'Paire de bras'));
  bindKit('kit-horns',()=>mergeKitSpecs([{geo:()=>new T.ConeGeometry(.085,.34,8),pos:[.18,1.58,.03],rot:[.22,0,-.35],mirror:true}],'Paire de cornes'));
  bindKit('kit-eyes',()=>mergeKitSpecs([{geo:()=>new T.IcosahedronGeometry(.065,1),pos:[.11,1.46,-.24],mirror:true}],'Paire d’yeux'));
  bindKit('kit-jaw',()=>mergeKitSpecs([{geo:()=>new T.BoxGeometry(.32,.14,.28,2,1,2),pos:[0,1.22,-.18]}],'Mâchoire'));
  bindKit('kit-spikes',()=>mergeKitSpecs([
    {geo:()=>new T.ConeGeometry(.075,.28,6),pos:[0,1.18,.32],rot:[.68,0,0]},
    {geo:()=>new T.ConeGeometry(.08,.32,6),pos:[0,.92,.36],rot:[.88,0,0]},
    {geo:()=>new T.ConeGeometry(.065,.24,6),pos:[0,.66,.32],rot:[1.05,0,0]},
  ],'Épines dorsales'));
  bindKit('kit-tail',()=>mergeKitSpecs([{geo:()=>new T.ConeGeometry(.12,.85,8),pos:[0,.42,.52],rot:[1.25,0,0]}],'Queue'));
  const brushNormal=new T.Vector3(),ringNormal=new T.Vector3(0,0,1),cameraPoint=new T.Vector3();
  const brushU=new T.Vector3(),brushV=new T.Vector3(),brushFrame=new T.Matrix4();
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
  const inward=(tool,event)=>!event.shiftKey&&(((tool==='carve'||tool==='crease')&&!(event.ctrlKey||event.metaKey))||
    (tool==='draw'&&(event.ctrlKey||event.metaKey)));
  function sculptHit(tool,event){
    const found=hit();
    const faceOnly=inward(tool,event)&&$('protect-shell').checked||topologyBrush(tool);
    return found&&(!faceOnly||found.face.normal.dot(ray.ray.direction)<-1e-5)?found:null;
  }
  function cursor(found,radius){
    const sculpting=Boolean(found&&radius===undefined&&mesh.visible&&toolMode==='brush'&&!subGizmoDragging);
    brushMesh.visible=Boolean(found&&radius!==undefined);
    brushRingLine.visible=sculpting;
    mirrorBrushRingLine.visible=false;
    if(found){
      brushNormal.copy(found.face.normal);
      if(sculpting){
        const r=radiusAt(found.point);
        const mirror=Boolean($('mirror').checked);
        const preview=createBrushRingPreview(found.point,brushNormal,r,{mirror,out:brushRingPreviewOut});
        brushRingLine.geometry.attributes.position.array.set(preview.ring);
        brushRingLine.geometry.attributes.position.needsUpdate=true;
        brushRingLine.geometry.boundingSphere=null;
        if(mirror&&preview.mirror){
          mirrorBrushRingLine.visible=true;
          mirrorBrushRingLine.geometry.attributes.position.array.set(preview.mirror.ring);
          mirrorBrushRingLine.geometry.attributes.position.needsUpdate=true;
          mirrorBrushRingLine.geometry.boundingSphere=null;
        }
      }else{
        brushMesh.position.copy(found.point).addScaledVector(brushNormal,.002);
        const shape=brushShape();
        brushMesh.geometry=brushShapes[shape];
        sculptBrushAxes(brushNormal,brushAngle(),brushU,brushV);
        brushMesh.quaternion.setFromRotationMatrix(brushFrame.makeBasis(brushU,brushV,brushNormal));
        brushMesh.scale.set(radius,radius*(shape===1?.5:1),radius);
      }
    }
    requestRender();
  }
  const brushShape=()=>Number($('paint-shape').value);
  const brushAngle=()=>T.MathUtils.clamp($('paint-angle').valueAsNumber||0,-180,180);
  const paintRadius=()=>T.MathUtils.clamp(($('paint-radius').valueAsNumber||8)/100,.015,.45);
  const painting=()=>$('mode').value==='textures'&&(paintTarget()!=='zone'||selectedPaint())&&$('paint-tool').value!=='view';
  function chooseAnchor(found){
    const uv=rig?.mesh.geometry.attributes.uv;
    if(!found||!uv||!found.barycoord)return;
    const {a,b,c}=found.face,bary=found.barycoord;
    const pivot=[uv.getX(a)*bary.x+uv.getX(b)*bary.y+uv.getX(c)*bary.z,
      uv.getY(a)*bary.x+uv.getY(b)*bary.y+uv.getY(c)*bary.z];
    const key=$('texture-zone').value;
    const scale=selectedPaint()?.scale??data.textureScales?.[key]??1;
    const placement=sculptTexturePlacement(data.texturePlacement?.[key]);
    const [oldU,oldV]=placement.pivot??[.5,.5];
    const du=pivot[0]-oldU,dv=pivot[1]-oldV;
    const angle=T.MathUtils.degToRad(placement.angle),cosa=Math.cos(angle),sina=Math.sin(angle);
    resizeTexture(scale*100,{...placement,pivot,
      u:placement.u+(cosa*du+sina*dv)/(scale*(placement.stretchU??1))-du,
      v:placement.v+(-sina*du+cosa*dv)/(scale*(placement.stretchV??1))-dv});
    anchorPicking=false;$('texture-anchor').setAttribute('aria-pressed','false');
    anchorMarker.position.copy(found.point);anchorMarker.visible=true;
    status('Point fixe choisi. Règle l’étirement horizontal ou vertical.');
    requestRender();
  }
  function paintAt(found){
    if(!found||!paintStroke)return;
    const point=found.point,radius=paintRadius();
    if(paintStroke.last?.distanceToSquared(point)<(radius*.30)**2)return;
    paintStroke.last=point.clone();
    const normal=found.face.normal;
    const stamps=paintStroke.stamps;
    const {shape,angle,hardness,opacity,mode,color}=paintStroke;
    const stamp=[...point,...normal,radius*(mode==='erase'?-1:1),shape,hardness,opacity,angle,Number(mode==='blend')]
      .map(n=>Math.round(n*1000)/1000);
    if(color!==undefined)stamp.push(color);
    stamps.push(stamp);
    paintDirty=true;edit();
  }
  const reflected=center=>center.clone().setX(-center.x);
  function addDetail(center,radius,mirror,passes,normal){
    if(!$('adaptive').checked)return false;
    const centers=mirror?[center,reflected(center)]:[center];
    const directions=normal?(mirror?[normal,reflected(normal)]:[normal]):undefined;
    let changedTopology=false;
    for(let i=0;i<passes;i++){
      if(!refineSculpt(mesh.geometry,centers,radius*1.16,radius*.56,directions))break;
      changedTopology=true;
    }
    if(changedTopology){adaptiveMesh=true;adjacency=sculptNeighbors(mesh.geometry);updateCount();}
    return changedTopology;
  }
  function influence(center,radius,mirror,face,protect=false){
    const seeds=face?[face.a,face.b,face.c]:undefined;
    const falloff=$('falloff')?.value||'smooth';
    let direct=sculptInfluence(buffer().array,adjacency,center,radius,seeds,{falloff});
    let other=mirror&&Math.abs(center.x)>radius*.035?
      sculptInfluence(buffer().array,adjacency,reflected(center),radius,undefined,{falloff}):[];
    if(protect){
      const normals=mesh.geometry.attributes.normal,normal=new T.Vector3();
      const facing=face.normal,opposite=reflected(facing);
      direct=direct.filter(([id])=>normal.fromBufferAttribute(normals,id).dot(facing)>.24);
      other=other.filter(([id])=>normal.fromBufferAttribute(normals,id).dot(opposite)>.24);
    }
    if(!other.length)return {direct,other};
    const strongest=new Map(direct);
    const mirrored=new Map(other);
    return {direct:direct.filter(([id,w])=>w>=(mirrored.get(id)??0)),
      other:other.filter(([id,w])=>w>(strongest.get(id)??0))};
  }
  function apply(center,weights,tool,delta,power,original=buffer().array.slice(),protect=false,radius=0,tangent=null){
    const pos=buffer().array,normals=mesh.geometry.attributes.normal.array;
    const opts={maxExtent:3,snapSeam:true,radius,...(tangent?{tangent}:{})};
    shapeSculpt(pos,original,normals,adjacency,weights.direct,center,tool,delta,power,false,opts);
    shapeSculpt(pos,original,normals,adjacency,weights.other,reflected(center),tool,delta,power,true,opts);
    if(!protect)return 0;
    const index=mesh.geometry.index;
    if(index!==guardIndex||index.array!==guardArray||index.count!==guardCount){
      guardIndex=index;guardArray=index.array;guardCount=index.count;
      guardThickness=sculptThicknessGuard(index.array,original);
    }
    const thickness=T.MathUtils.clamp($('min-thickness').valueAsNumber||10,1,200)/1000;
    return guardThickness(original,pos,[...weights.direct,...weights.other],thickness,
      {origin:camera.position,mirrored:reflected(camera.position),splitAt:weights.direct.length});
  }
  function remember(prior=snapshot()){
    undo.push(prior);
    while(undo.length>40)undo.shift();
    redo.length=0;
    historyPush('snapshot');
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
  function cancelEstimate(clear){
    clearTimeout(estimateTimer);
    estimateTimer=0;
    if(clear){
      estimateHit=null;
      $('simplify-estimate').textContent='Survole une zone pour estimer le gain.';
    }
  }
  function simplifyZone(geometry,found,radius,mirror){
    const centers=mirror?[found.point,reflected(found.point)]:[found.point];
    const directions=mirror?[found.face.normal,reflected(found.face.normal)]:[found.face.normal];
    const reduction=Number($('simplify-strength').value)/100;
    const spacing=radius*(.18+reduction*.84);
    const passes=$('simplify-mode').value==='zone'?6:1;
    const before=geometry.index.count/3;
    for(let i=0;i<passes;i++){
      if(!simplifySculpt(geometry,centers,radius,spacing,{directions,aggression:reduction}))break;
    }
    return before-geometry.index.count/3;
  }
  function queueEstimate(found){
    if(activeBrush!=='simplify'||!mesh.visible)return;
    cancelEstimate(false);
    if(!found){cancelEstimate(true);return;}
    estimateHit=found;
    estimateTimer=setTimeout(()=>{
      estimateTimer=0;
      if(stroke||!estimateHit||!mesh.visible||activeBrush!=='simplify')return;
      const preview=mesh.geometry.clone();
      const gain=simplifyZone(preview,estimateHit,radiusAt(estimateHit.point),$('mirror').checked);
      preview.dispose();
      $('simplify-estimate').textContent=gain?'Aperçu · '+countText.format(gain)+' triangles récupérables':'Aperçu · aucun triangle récupérable ici.';
    },85);
  }
  for(const name of ['simplify-mode','simplify-strength','mirror','radius'])$(name).addEventListener('input',()=>{
    $('simplify-percent').value=$('simplify-strength').value+' %';
    if(estimateHit)queueEstimate(estimateHit);
  });
  function topologyStamp(found,radius){
    const {point}=found;
    const centers=stroke.mirror?[point,reflected(point)]:[point];
    const spacing=Number($('spacing').value)*radius/Number($('radius').value);
    const geometry=mesh.geometry,refining=stroke.tool==='refine';
    const directions=stroke.mirror?[found.face.normal,reflected(found.face.normal)]:[found.face.normal];
    const result=refining?refineSculpt(geometry,centers,radius,spacing,directions):
      simplifyZone(geometry,found,radius,stroke.mirror);
    if(!result){
      if(stroke.prior){
        if(refining&&buffer().count>=maxSculptVertices)status('Limite de sommets atteinte. Simplifie une zone pour continuer.');
        else status(refining?'Aucune arête à subdiviser ici. Réduis la taille des arêtes.':
          'Aucun triangle récupérable ici. Augmente la réduction ou le rayon.');
      }
      return;
    }
    if(stroke.prior){remember(stroke.prior);stroke.prior=null;}
    estimateHit=null;
    adaptiveMesh=true;adjacency=sculptNeighbors(geometry);updateCount();edit();
    if(!refining){
      stroke.recovered=(stroke.recovered??0)+result;
      const message=countText.format(stroke.recovered)+' triangles récupérés.';
      $('simplify-estimate').textContent=message;
      status(message);
    }
  }
  function stamp(found,event,power,tangent=null){
    const {point}=found,rad=radiusAt(point);
    if(topologyBrush(stroke.tool)){topologyStamp(found,rad);return;}
    const tool=event.shiftKey?'smooth':stroke.tool;
    const protect=inward(tool,event)&&$('protect-shell').checked;
    if(!stroke.detailAt||stroke.detailAt.distanceToSquared(point)>rad*rad*.30){
      if(addDetail(point,rad,stroke.mirror,2,protect?found.face.normal:undefined))found=sculptHit(tool,event)??found;
      stroke.detailAt=point.clone();
    }
    const weights=influence(found.point,rad,stroke.mirror,found.face,protect);
    if(!weights.direct.length&&!weights.other.length)return;
    const intensity=Number($('strength').value);
    const sign=(tool==='carve'?-1:1)*(event.ctrlKey||event.metaKey?-1:1);
    const strength=tool==='smooth'?.55:tool==='pinch'?.16:sign*rad*.19;
    const stopped=apply(found.point,weights,tool,axis,power*intensity*strength,undefined,protect,rad,tangent);
    const dirtyIds=[];
    for(let i=0;i<weights.direct.length;i++)dirtyIds.push(weights.direct[i][0]);
    for(let i=0;i<weights.other.length;i++)dirtyIds.push(weights.other[i][0]);
    changed(dirtyIds);
    if(stopped)status('Épaisseur minimale atteinte sur la paroi opposée.');

  }
  listen(canvas,'pointerdown',event=>{
    if(event.button!==0||subGizmoDragging||stroke||pivotDrag||poseDrag||paintStroke||stretchDrag||targetDrag)return;
    setRay(event.clientX,event.clientY);
    if(toolMode!=='brush'&&$('mode')?.value==='sculpt'){
      // Let TransformControls handle its own axes/rings/cubes first.
      if(subGizmo.object&&subGizmo.axis)return;
      const subHit=subPreviewGroup.visible&&subPreviewGroup.children.length
        ?ray.intersectObjects(subPreviewGroup.children,false)[0]
        :null;
      if(subHit&&Number.isInteger(subHit.object.userData.subpartIndex)){
        gizmoTarget='subpart';
        activeSubIndex=subHit.object.userData.subpartIndex;
        syncSubUI();
        attachActiveSubGizmo();
        status(`Forme « ${data.subparts[activeSubIndex]?.name??''} » sélectionnée — glisse le gizmo, Ctrl+D dupliquer, Suppr retirer.`);
        return;
      }
      const bodyHit=mesh.visible?ray.intersectObject(mesh,false)[0]:null;
      if(bodyHit){
        gizmoTarget='body';
        activeSubIndex=-1;
        syncSubUI();
        attachActiveSubGizmo();
        status(subGizmoMode==='off'
          ?'Entité entière (corps) sélectionnée — clique Déplacer, Tourner ou Échelle pour la transformer.'
          :'Entité entière (corps) sélectionnée — glisse le gizmo.');
      }
      return;
    }
    if(subPreviewGroup.visible&&$('mode')?.value==='textures'&&subPreviewGroup.children.length){
      const subHit=ray.intersectObjects(subPreviewGroup.children,false)[0];
      if(subHit&&Number.isInteger(subHit.object.userData.subpartIndex)){
        activeSubIndex=subHit.object.userData.subpartIndex;
        syncSubUI();
        status(`« ${data.subparts[activeSubIndex]?.name??''} » est un sous-objet : utilise « 🎨 Peindre texture » dans Sculpture pour le peindre directement.`);
        return;
      }
    }
    if(targetMarker.visible&&ray.intersectObject(targetMarker,false).length){
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),targetMarker.position);
      const point=ray.ray.intersectPlane(plane,new T.Vector3());
      if(point){
        targetDrag={id:event.pointerId,offset:targetMarker.position.clone().sub(point)};
        canvas.setPointerCapture(event.pointerId);controls.enabled=false;return;
      }
    }
    if(anchorPicking){chooseAnchor(hit());return;}
    if(stretchTool){
      const key=$('texture-zone').value;
      if(!hit()||!selectedTexture())return;
      const scale=selectedPaint()?.scale??data.textureScales?.[key]??1;
      const from=sculptTexturePlacement(data.texturePlacement?.[key]);
      stretchDrag={id:event.pointerId,key,scale,from,next:from,x:event.clientX,y:event.clientY};
      canvas.setPointerCapture(event.pointerId);controls.enabled=false;return;
    }
    if(painting()){
      const found=hit();
      if(!found)return;
      rememberTexture();
      const target=paintTarget();
      const stamps=target==='zone'?selectedPaint().stamps:(data.surfaceStamps??=[]);
      const color=target==='zone'?undefined:target==='shadow'?0:Number.parseInt($('paint-color').value.slice(1),16);
      paintStroke={id:event.pointerId,stamps,color,mode:$('paint-tool').value,
        shape:brushShape(),angle:brushAngle(),hardness:Number($('paint-hardness').value)/100,
        opacity:Number($('paint-opacity').value)/100,x:event.clientX,y:event.clientY};
      canvas.setPointerCapture(event.pointerId);controls.enabled=false;
      paintAt(found);cursor(found,paintRadius());return;
    }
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
        const translate=$('pose-tool').value==='translate';
        const values=translate?offsets:pose;
        poseDrag={id:event.pointerId,index,axis,from:event.clientX,value:values[index][axis],translate,changed:false};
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
      cancelEstimate(false);
      let found=sculptHit(activeBrush,event);if(!found)return;
      const center=found.point,radius=radiusAt(center),mirror=$('mirror').checked;
      if(topologyBrush(activeBrush)&&!event.shiftKey){
        stroke={id:event.pointerId,tool:activeBrush,mirror,x:event.clientX,y:event.clientY,prior:snapshot()};
        topologyStamp(found,radius);
        if(activeBrush==='simplify'&&$('simplify-mode').value==='zone'){stroke=null;cursor(null);return;}
      }else{
        const tool=event.shiftKey?'smooth':activeBrush;
        const beforePos=buffer().array.slice();
        const beforeVertCount=buffer().count;
        const beforeIdxCount=mesh.geometry.index?.count??0;
        const protect=inward(tool,event)&&$('protect-shell').checked;
        let topologyChanged=false;
        const beforeTopology=snapshot();
        if(addDetail(center,radius,mirror,4,protect?found.face.normal:undefined)){
          remember(beforeTopology);
          topologyChanged=true;
          found=sculptHit(tool,event)??found;edit();
        }
        const weights=influence(found.point,radius,mirror,found.face,protect);
        if(!weights.direct.length){
          status(buffer().count>=maxSculptVertices?'Limite de polygones atteinte. Agrandis la brosse.':'Agrandis la brosse pour atteindre les sommets de cette zone.');
          return;
        }
        plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),found.point);
        strokeSampler.reset(found.point);
        stroke={id:event.pointerId,tool,center:found.point,mirror,radius,weights,
          anchor:weights.direct.reduce((best,w)=>w[1]>best[1]?w:best)[0],
          original:tool==='grab'?buffer().array.slice():null,
          beforePos:topologyChanged?null:beforePos,
          beforeVertCount,beforeIdxCount,topologyChanged,
          lastPoint:found.point.clone(),tangent:null,
          projected:found.point.clone(),x:event.clientX,y:event.clientY,detailAt:found.point.clone()};
        if(tool!=='snakeHook'&&tool!=='hook'&&tool!=='grab')stamp(found,event,1);
      }
      cursor(null);
    }
    canvas.setPointerCapture(event.pointerId);controls.enabled=false;
  });
  const delta=new T.Vector3(),tip=new T.Vector3();
  listen(canvas,'pointermove',event=>{
    if(stretchDrag?.id===event.pointerId){
      const {from,key,scale,x,y}=stretchDrag;
      const dx=(event.clientX-x)/150,dy=(y-event.clientY)/150;
      const next=sculptTexturePlacement({...from,stretchU:(from.stretchU??1)*Math.exp(dx),
        stretchV:(from.stretchV??1)*Math.exp(event.shiftKey?dx:dy)});
      stretchDrag.next=next;
      $('texture-stretchU').value=Math.round((next.stretchU??1)*100);
      $('texture-stretchV').value=Math.round((next.stretchV??1)*100);
      rig?.setTextureScale(selectedPaint()?paintIndex():key,scale,next);requestRender();return;
    }
    if(anchorPicking){setRay(event.clientX,event.clientY);cursor(hit(),.023);return;}
    if(stretchTool){cursor(null);return;}
    if(painting()){
      if(paintStroke?.id===event.pointerId){
        const {x,y}=paintStroke;
        const steps=Math.min(22,Math.max(1,Math.ceil(Math.hypot(event.clientX-x,event.clientY-y)/5)));
        for(let i=1;i<=steps;i++){
          setRay(T.MathUtils.lerp(x,event.clientX,i/steps),T.MathUtils.lerp(y,event.clientY,i/steps));
          paintAt(hit());
        }
        paintStroke.x=event.clientX;paintStroke.y=event.clientY;
      }
      setRay(event.clientX,event.clientY);
      cursor(hit(),paintRadius());return;
    }
    if(targetDrag?.id===event.pointerId){
      setRay(event.clientX,event.clientY);
      if(!ray.ray.intersectPlane(plane,axis))return;
      axis.add(targetDrag.offset).clampScalar(-10,10);
      $('target-x').value=axis.x.toFixed(2);$('target-height').value=axis.y.toFixed(2);
      $('target-distance').value=(-axis.z).toFixed(2);updateTarget();return;
    }
    if(poseDrag?.id===event.pointerId){
      const {index,axis,from,value,translate}=poseDrag;
      const change=event.clientX-from;
      if(!poseDrag.changed){
        if(Math.abs(change)<2)return;
        if(!beginPoseEdit())return;
        poseDrag.changed=true;
      }
      const values=translate?offsets:pose,limit=translate?3:180;
      const delta=translate?change*.004:change*.85;
      values[index][axis]=T.MathUtils.clamp(Math.round((value+delta)*1000)/1000,-limit,limit);
      (translate?translations:rotations)[axis].value=values[index][axis];
      commitPoseEdit();
      applySculptPose(rig,pose,offsets);requestRender();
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
    if(!stroke){
      if(toolMode!=='brush'||subGizmoDragging){cursor(null);return;}
      const found=sculptHit(activeBrush,event);cursor(found);queueEstimate(found);return;
    }
    if(stroke.id!==event.pointerId)return;
    const intensity=Number($('strength').value);
    if(stroke.tool==='grab'||stroke.tool==='hook'||stroke.tool==='snakeHook'){
      if(!ray.ray.intersectPlane(plane,axis))return;
      if(stroke.tool==='grab'){
        delta.subVectors(axis,stroke.center);
        apply(stroke.center,stroke.weights,'grab',delta,intensity,stroke.original,false,stroke.radius);
      }else{
        delta.subVectors(axis,stroke.projected);
        const steps=Math.min(24,Math.max(1,Math.ceil(delta.length()/(stroke.radius*.20))));
        delta.multiplyScalar(1/steps);
        for(let i=0;i<steps;i++){
          tip.fromBufferAttribute(buffer(),stroke.anchor);
          if(stroke.detailAt.distanceToSquared(tip)>stroke.radius**2*.42){
            addDetail(tip,stroke.radius,stroke.mirror,1);stroke.detailAt.copy(tip);
          }
          apply(tip,influence(tip,stroke.radius,stroke.mirror),'snakeHook',delta,.75+intensity*.35,undefined,false,stroke.radius);
        }
        stroke.projected.copy(axis);
      }
      changed();return;
    }
    if(topologyBrush(stroke.tool)){
      const distance=Math.hypot(event.clientX-stroke.x,event.clientY-stroke.y);
      const stepPx=Math.max(2,Number($('radius').value)*.17);
      if(distance<stepPx)return;
      const steps=Math.min(3,Math.floor(distance/stepPx));
      for(let i=1;i<=steps;i++){
        setRay(T.MathUtils.lerp(stroke.x,event.clientX,i/steps),T.MathUtils.lerp(stroke.y,event.clientY,i/steps));
        const found=sculptHit(stroke.tool,event);
        if(found)stamp(found,event,.75);
      }
      stroke.x=event.clientX;stroke.y=event.clientY;
      return;
    }
    const currentHit=sculptHit(stroke.tool,event);
    if(!currentHit)return;
    const samples=strokeSampler.sample(currentHit.point);
    if(!samples.length)return;
    const capped=samples.length>12?samples.slice(-12):samples;
    for(const samplePt of capped){
      if(stroke.lastPoint){
        delta.subVectors(samplePt,stroke.lastPoint);
        if(delta.lengthSq()>1e-8){
          stroke.tangent=(stroke.tangent??new T.Vector3()).copy(delta).normalize();
        }
        stroke.lastPoint.copy(samplePt);
      }else{
        stroke.lastPoint=samplePt.clone();
      }
      stamp({point:samplePt,face:currentHit.face},event,.75,stroke.tangent);
    }
    stroke.x=event.clientX;stroke.y=event.clientY;
  });
  listen(canvas,'lostpointercapture',event=>{
    if(targetDrag?.id===event.pointerId){targetDrag=null;controls.enabled=true;return;}
    if(stretchDrag?.id===event.pointerId){
      const {scale,next}=stretchDrag;
      stretchDrag=null;controls.enabled=true;resizeTexture(scale*100,next);return;
    }
    if(paintStroke?.id===event.pointerId){paintStroke=null;controls.enabled=true;return;}
    if(poseDrag?.id===event.pointerId){poseDrag=null;controls.enabled=true;updateControls();}
    if(pivotDrag?.id===event.pointerId){
      pivotDrag=null;controls.enabled=true;updateMode();
    }
    if(stroke?.id!==event.pointerId)return;
    const {tool,center,radius,mirror}=stroke;
    if(tool==='grab'||tool==='hook'||tool==='snakeHook'){
      tip.fromBufferAttribute(buffer(),stroke.anchor);
      if(tip.distanceToSquared(center)>1e-6&&addDetail(tip,radius,mirror,2))edit();
    }
    if(stroke.beforePos&&!stroke.topologyChanged&&
      buffer().count===stroke.beforeVertCount&&
      (mesh.geometry.index?.count??0)===stroke.beforeIdxCount){
      if(deltaHistory.record(stroke.beforePos,buffer().array))historyPush('delta');
    }
    stroke=null;controls.enabled=true;
    setRay(event.clientX,event.clientY);cursor(toolMode==='brush'?hit():null);
  });
  listen(canvas,'pointerleave',()=>{cancelEstimate(false);cursor(null);});
  function close(){
    if(!canLeave())return;
    viewSettings?.destroy?.();
    window.removeEventListener('keydown',onShiftKey);
    window.removeEventListener('keyup',onShiftKey);
    window.removeEventListener('blur',onWindowBlur);
    cancelEstimate(false);stopReactionPreview();stopAllTrackSounds();if(clipAudioCtx?.close)void clipAudioCtx.close().catch(()=>{});void audition?.close();
    light.shadow.map?.dispose();renderer.shadowMap.enabled=previousShadows;
    events.abort();observer.disconnect();cancelAnimationFrame(raf);controls.dispose();subGizmo.detach();subGizmoHelper.removeFromParent();subGizmo.dispose();for(const t of subTexCache.values())t.dispose();subTexCache.clear();rig?.dispose();
    ghostRig?.dispose();ghostMaterial.dispose();clearSculptPreview();clearSubPreview();
    const resources=new Set([contactMaterial,selectedContactMaterial]);
    scene.traverse(node=>{if(node.geometry)resources.add(node.geometry);if(node.material)resources.add(node.material);});
    resources.add(activeMaterial);resources.add(jointMaterial);
    for(const geometry of brushShapes)resources.add(geometry);
    for(const resource of resources)resource.dispose();
    delete document.body.dataset.workspace;delete document.body.dataset.sculptPanel;
    if(wasFullscreen)document.body.classList.add('preview-fullscreen');
    if(suiteNameInput){
      suiteNameInput.removeEventListener('input',onSuiteNameInput);
      suiteNameInput.placeholder=prevSuitePlaceholder;
      if(prevSuiteLabel)suiteNameInput.setAttribute('aria-label',prevSuiteLabel);
    }
    title.textContent=previousTitle;footer.textContent=previousFooter;
    toolbar.remove();rail.remove();inspector.remove();views.remove();timePanel.remove();
    // OrbitControls disposal clears the shared canvas's touch-action style.
    canvas.style.touchAction='none';onClose();
  }
  listen(window,'beforeunload',event=>{if(dirty)event.preventDefault();});
  listen(window,'keydown',event=>{
    const editing=event.target.closest?.('input,select,textarea');
    if(stroke||pivotDrag||poseDrag||paintStroke||stretchDrag||document.querySelector('.texture-backdrop'))return;
    const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
    const animation=$('mode').value==='animation';
    if(modifier&&(key==='z'||key==='y')&&animation&&(!editing||editing.type!=='text')){
      if(editing?.matches('input[type=number]'))editing.blur();
      event.preventDefault();$(event.shiftKey||key==='y'?'animation-redo':'animation-undo').click();return;
    }
    if(!editing&&modifier&&(key==='z'||key==='y')&&$('mode').value==='textures'){
      const redo=event.shiftKey||key==='y';
      event.preventDefault();undoTexture(redo?textureRedo:textureUndo,redo?textureUndo:textureRedo);return;
    }
    if(editing)return;
    if(modifier&&key==='s'){event.preventDefault();$('save').click();return;}
    if(modifier&&key==='d'&&subPreviewGroup.visible&&activeSubIndex>=0&&data?.subparts?.[activeSubIndex]){
      event.preventDefault();$('sub-dup')?.click();return;
    }
    if(key==='delete'&&subPreviewGroup.visible&&subGizmoMode!=='off'&&activeSubIndex>=0&&data?.subparts?.[activeSubIndex]){
      event.preventDefault();$('sub-del')?.click();return;
    }
    if(key==='escape'&&subGizmo.object){
      event.preventDefault();setSubGizmoMode('off');status('Gizmo masqué — tu peux sculpter le corps.');return;
    }
    if(modifier&&(key==='z'||key==='y')){
      event.preventDefault();$(event.shiftKey||key==='y'?'redo':'undo').click();return;
    }
    if(modifier||!mesh.visible)return;
    // Quick brush radius adjustment ([ / ] or - / =).
    if(key==='['||key==='-'){
      event.preventDefault();const r=$('radius');r.value=String(Math.max(8,Number(r.value)-8));
      status('Rayon brosse : '+r.value+' px');return;
    }
    if(key===']'||key==='='){
      event.preventDefault();const r=$('radius');r.value=String(Math.min(160,Number(r.value)+8));
      status('Rayon brosse : '+r.value+' px');return;
    }
    // Quick camera views (Blender-style: 1=Front, 3=Side, 7=Top, F=Frame).
    if(key==='1'||key==='3'||key==='7'||key==='f'){
      event.preventDefault();
      mesh.geometry.computeBoundingSphere();
      const s=mesh.geometry.boundingSphere,d=Math.max(2.1,s.radius*3.4);
      controls.target.copy(s.center);
      if(key==='1')camera.position.set(s.center.x,s.center.y,s.center.z-d);
      else if(key==='3')camera.position.set(s.center.x+d,s.center.y,s.center.z);
      else if(key==='7')camera.position.set(s.center.x,s.center.y+d,s.center.z+.01);
      else camera.position.set(s.center.x+d*.45,s.center.y+d*.3,s.center.z-d*.9);
      controls.update();requestRender();return;
    }
    const tool=brushes.find(([,shortcut])=>shortcut.toLowerCase()===key);
    if(tool){event.preventDefault();selectBrush(tool[0]);}
  });
  function render(now){
    raf=0;
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
    if(canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
    if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}
    controls.update();
    if(sculptPreviewDirty)updateSculptPreview();
    if(paintDirty){paintDirty=false;rig?.refreshPaint();}
    if(rig){
      subPreviewGroup.visible=false;
      subGizmo.detach();
      if(started!==null){
        const frames=previewFrames(),duration=clipDuration(frames),elapsed=(now-started)/1000;
        const loop=looping();
        playTime=loop?elapsed%duration:Math.min(elapsed,duration);
        if(loop){
          const cycle=Math.floor(elapsed/Math.max(.05,duration));
          if(cycle!==lastLoopCycle){lastLoopCycle=cycle;triggerClipSounds(clipIndex(),true);}
        }
        const sampled=sampleSculptClip(frames,playTime,loop);
        if(sampled)applySculptPose(rig,sampled,sampleSculptClip(frames,playTime,loop,'offsets'));
        updatePlayhead();
        if(!loop&&elapsed>=duration)seek(duration);
      }
      const times=keyTimes(clip());
      const earlier=times.findLastIndex(at=>at<playTime-.001);
      const previous=earlier<0&&looping()&&times.length>1?times.length-1:earlier;
      if(!timePanel.hidden&&$('ghost').checked&&started===null&&previous>=0){
        if(!ghostRig){
          ghostRig=sculptRig({...data,...snapshot(),textures:undefined,paintZones:undefined,surfaceStamps:undefined});
          ghostRig.mesh.material=ghostMaterial;ghostRig.mesh.renderOrder=2;scene.add(ghostRig.mesh);
        }
        ghostRig.mesh.visible=true;
        applySculptPose(ghostRig,clip()[previous].pose,clip()[previous].offsets);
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
    }else{
      subPreviewGroup.visible=Boolean(mesh?.visible);
      if(subPreviewGroup.visible&&subGizmoMode!=='off'&&activeSubIndex>=0&&!subGizmo.object)attachActiveSubGizmo();
    }
    if(fill.intensity)camera.getWorldDirection(fill.position).multiplyScalar(-4);
    const showingContacts=rig&&!$('contact-guides-label').hidden&&$('contact-guides').checked;
    contactGuides.visible=Boolean(showingContacts);
    if(showingContacts)for(const [i,guide] of contactGuides.children.entries()){
      const volume=data.contacts[i],bone=rig.bones[volume.bone];
      contactQueries.transform(volume,bone,guide.position,guide.quaternion);
    }
    renderer.render(scene,camera);
    if(started!==null)requestRender();
  }
  const preset=params.get('preset');
  const opening=preset?sculptPreset(preset):models.find(model=>model.id===requested)??models.at(-1);
  load(opening?.sculpt.base??'sphere',opening);
  if(['motion','animation'].includes(params.get('mode'))){$('mode').value=params.get('mode');updateMode();}
  if(editingMapEntity){
    void readLocalMap(entityEditKey).then(raw=>{
      if(!raw){
        status('Aucune entité de carte en attente d’édition.');
        return;
      }
      try{
        const staged=JSON.parse(raw);
        const sculpt=normalizeSculpt(staged?.sculpt);
        if(!sculpt)return;
        stagedMapEntity=staged;
        load(sculpt.base,{id:staged.sculptId??undefined,name:staged.name||'Entité de la carte',sculpt});
        if(['motion','animation'].includes(params.get('mode'))){$('mode').value=params.get('mode');updateMode();}
        status(`Édition de « ${staged.name||'Entité'} » depuis la carte — clique « Appliquer à la carte » pour sauvegarder.`);
        requestRender();
      }catch(error){
        status('Impossible de charger l’entité de la carte : '+(error?.message||'données invalides.'));
      }
    }).catch(error=>{
      status('Stockage local indisponible : '+(error?.message||'erreur IndexedDB.'));
    });
  }
  const syncNameObserver=new MutationObserver(syncSuiteName);
  syncNameObserver.observe($('name'),{attributes:true,attributeFilter:['value']});
  const origNameSetter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
  const origNameInput=$('name');
  let nameSyncRaf=0;
  const pollNameSync=()=>{
    syncSuiteName();
    nameSyncRaf=0;
  };
  const scheduleNameSync=()=>{
    if(!nameSyncRaf)nameSyncRaf=requestAnimationFrame(pollNameSync);
  };
  listen(origNameInput,'input',syncSuiteName);
  listen(toolbar,'change',scheduleNameSync);
  listen(toolbar,'click',scheduleNameSync);
  listen(inspector,'click',scheduleNameSync);
  syncSuiteName();
  function getPropertiesInfo(){
    const usageSelect=$('character-usage');
    const usageLabel=usageSelect?.selectedOptions?.[0]?.textContent??'Entité / Créature';
    const presetSelect=$('preset');
    const presetLabel=presetSelect?.selectedOptions?.[0]?.textContent??'Aucun';
    const verts=mesh?.geometry?.attributes?.position?.count??0;
    const modeSelect=$('mode');
    const modeLabel=modeSelect?.selectedOptions?.[0]?.textContent??'Sculpture';
    return {
      heading:'Propriétés de l’entité',
      rows:[
        ['Nom',$('name').value||'Sans nom'],
        ['Base',data?.base==='cube'?'Cube':'Sphère'],
        ['Rôle',usageLabel],
        ['Mode',modeLabel],
        ['Sommets',String(verts)],
        ['Modèle de départ',presetSelect?.value?presetLabel:'—'],
      ],
    };
  }
  function triggerUndo(){
    const mode=$('mode').value;
    if(mode==='animation')$('animation-undo')?.click();
    else if(mode==='textures')undoTexture(textureUndo,textureRedo);
    else $('undo')?.click();
  }
  function triggerRedo(){
    const mode=$('mode').value;
    if(mode==='animation')$('animation-redo')?.click();
    else if(mode==='textures')undoTexture(textureRedo,textureUndo);
    else $('redo')?.click();
  }
  requestRender();
  return {
    requestRender,
    close(){
      syncNameObserver.disconnect();
      if(nameSyncRaf)cancelAnimationFrame(nameSyncRaf);
      void origNameSetter;
      close();
    },
    undo:triggerUndo,
    redo:triggerRedo,
    newSphere:()=>$('sphere')?.click(),
    newCube:()=>$('cube')?.click(),
    save:()=>$('save')?.click(),
    exportEntity:()=>$('entity-export')?.click(),
    importEntity:()=>$('entity-import')?.click(),
    applyToMap:()=>$('apply-map')?.click(),
    canApplyMap:()=>Boolean($('apply-map')&&!$('apply-map').hidden),
    placeOnMap:()=>$('place')?.click(),
    getPropertiesInfo,
    syncSuiteName,
  };
}
