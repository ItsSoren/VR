import * as T from 'three';
import {addDirectFace,arcDirectPoints,arrayDirectMesh,bevelDirectFace,createDirectGeometry,eraseDirectFace,extrudeDirectFace,faceBasis,flipDirectFace,insetDirectFace,mirrorDirectMesh,moveDirectVertex,scaleDirectFace,splitDirectFace,revolveDirectFace,sweepDirectFace,insertDirectEdgePoint,weldDirectVertices} from './direct-mesh.js';

const tools=[
  ['select','⌖','Face','V'],['line','╱','Ligne','L'],['rectangle','▭','Rectangle','R'],['circle','○','Cercle','C'],['arc','⌒','Arc 3 points','A'],['curve','∿','Courbe Bézier','B'],['freehand','✎','Main levée','D'],['edge','⊕','Point sur arête','I'],['vertex','◈','Déplacer sommet','M'],['revolve','⟳','Révolution','T'],['sweep','↝','Suivre trajet','F'],
  ['push','↕','Pousser / tirer','P'],['inset','▣','Décalage','O'],['scale','⤢','Échelle face','S'],['erase','⌫','Effacer face','E']
];
const labels=Object.fromEntries(tools.map(([id,,label])=>[id,label]));
const snapValue=(n,s)=>s>0?Math.round(n/s)*s:n;
const vec=p=>new T.Vector3(...p);
const copy=structuredClone;
const fmt=n=>Number(n.toFixed(4)).toString();
function parseMeasure(text,scalar=false){
  const m=String(text).trim().replace(',','.').match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m)?$/i);
  if(!m||scalar&&m[2])return NaN;
  return +m[1]*({mm:.001,cm:.01,m:1}[m[2]?.toLowerCase()]??1);
}
export function openDirectStudio({canvas,camera,scene,orbit,render,initial,part,onApply,onClose,initialTool='line',onHistory}){
  const root=canvas.parentElement,group=new T.Group(),visual=new T.Group(),guides=new T.Group();
  group.add(visual,guides);scene.add(group);
  function applyPartTransform(target){
    if(target){group.position.fromArray(target.position);group.rotation.set(...target.rotation.map(T.MathUtils.degToRad),'ZYX');group.scale.fromArray(target.scale);}
    else{group.position.set(0,0,0);group.rotation.set(0,0,0,'ZYX');group.scale.set(1,1,1);}
    group.updateMatrixWorld(true);
  }
  applyPartTransform(part);
  const meshMaterial=new T.MeshStandardMaterial({color:'#92a8b1',roughness:.82,side:T.DoubleSide});
  const edgeMaterial=new T.LineBasicMaterial({color:'#172a32',depthTest:true});
  const lineMaterial=new T.LineBasicMaterial({color:'#7be1dd',depthTest:false});
  const hintMaterial=new T.MeshBasicMaterial({color:'#e8aa66',transparent:true,opacity:.28,side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const dotMaterial=new T.PointsMaterial({color:'#ffce86',size:8,sizeAttenuation:false,depthTest:false});
  const snapMaterials={
    vertex:new T.PointsMaterial({color:'#6cf59b',size:11,sizeAttenuation:false,depthTest:false}),
    midpoint:new T.PointsMaterial({color:'#58e7ff',size:10,sizeAttenuation:false,depthTest:false}),
    edge:new T.PointsMaterial({color:'#7ca8ff',size:9,sizeAttenuation:false,depthTest:false}),
  };
  const axisMaterials={
    x:new T.LineBasicMaterial({color:'#ff6868',depthTest:false}),
    y:new T.LineBasicMaterial({color:'#68f08c',depthTest:false}),
    z:new T.LineBasicMaterial({color:'#6aa8ff',depthTest:false}),
  };
  let data=initial?copy(initial):{vertices:[],faces:[]},mesh=null,selected=-1,hover=-1,tool='line',draft=[],basis=null,parent=-1,arcMiddle=null,operation=null,closed=false,undo=[],redo=[],currentPoint=null,stroke=false,strokeScreen=null;
  let lastSnapKind=null,axisLock=null,movingVertex=-1,pointerClient=[0,0];
  const cursorHud=document.createElement('div');
  cursorHud.className='direct-cursor-hud';
  cursorHud.hidden=true;
  (document.body??root).append(cursorHud);
  const panel=document.createElement('section');panel.className='direct-workspace';
  panel.innerHTML='<div class="direct-settings"><label>Plan <select data-direct="plane"><option value="ground">Sol XZ</option><option value="front">Face XY</option><option value="side">Côté YZ</option></select></label><label>Aimant <select data-direct="snap"><option value="0">Libre</option><option value=".001">1 mm</option><option value=".01" selected>1 cm</option><option value=".05">5 cm</option><option value=".1">10 cm</option></select></label><label>Cote <input data-direct="measure" placeholder="12 cm · 40;20" autocomplete="off"></label><button data-direct="apply">↵</button><button data-direct="close-loop">Fermer</button><button data-direct="vertex-tool" title="Déplacer un sommet (M)">Sommet ±</button><button data-direct="bevel" title="Chanfreiner la face sélectionnée">Chanfrein</button><button data-direct="flip" title="Inverser la normale de la face sélectionnée">Inverser</button><button data-direct="weld" title="Souder les sommets proches">Souder</button><button data-direct="mirror-x" title="Dupliquer en miroir sur X">Miroir X</button><button data-direct="mirror-z" title="Dupliquer en miroir sur Z">Miroir Z</button><button data-direct="array" title="Répéter ×3">×3</button><button data-direct="cancel" title="Annuler uniquement le tracé en cours">Échap</button><output data-direct="count"></output></div><div class="direct-hint" role="status" aria-live="polite"></div>';

  root.append(panel);root.classList.add('direct-active');
  const q=id=>panel.querySelector('[data-direct="'+id+'"]'),hint=panel.querySelector('.direct-hint'),toolbar=document.querySelector('.tool-rail:not(.sculpt-rail)');

  const oldMouse=orbit.mouseButtons.LEFT;orbit.mouseButtons.LEFT=null;
  const raycaster=new T.Raycaster(),ndc=new T.Vector2();
  function message(s,error=false){hint.textContent=s;hint.dataset.error=String(error);}
  function updateUI(){
    for(const b of toolbar?.querySelectorAll('[data-direct-tool]')??[])b.setAttribute('aria-pressed',String(b.dataset.directTool===tool));
    q('close-loop').textContent=tool==='sweep'?'Terminer le trajet':'Fermer contour';q('close-loop').disabled=draft.length<(tool==='sweep'?2:3);
    q('count').textContent=data.faces.length+' faces · '+(mesh?.geometry.attributes.position.count??0)/3+' triangles';
  }
  function updateCursorHud(){
    const tags=[];
    if(axisLock)tags.push('Axe '+axisLock.toUpperCase());
    if(lastSnapKind==='vertex')tags.push('● Sommet');
    else if(lastSnapKind==='midpoint')tags.push('▲ Milieu');
    else if(lastSnapKind==='edge')tags.push('○ Arête');
    if(operation&&['push','inset','scale'].includes(tool)){
      tags.push(labels[tool]+' '+fmt(operation.value)+(tool==='scale'?'×':' m'));
    }else if(draft.length&&currentPoint&&basis){
      if(tool==='rectangle'&&draft.length===1){
        const a=basis.project(draft[0]),b=basis.project(currentPoint);
        tags.push(fmt(Math.abs(b[0]-a[0]))+' × '+fmt(Math.abs(b[1]-a[1]))+' m');
      }else if(tool==='circle'&&draft.length===1){
        tags.push('R '+fmt(vec(currentPoint).distanceTo(vec(draft[0])))+' m');
      }else{
        tags.push(fmt(vec(currentPoint).distanceTo(vec(draft.at(-1))))+' m');
      }
    }else if(tool==='vertex'&&movingVertex>=0){
      tags.push('Sommet #'+(movingVertex+1));
    }
    if(!tags.length){cursorHud.hidden=true;return;}
    cursorHud.hidden=false;
    if(cursorHud.style){
      cursorHud.style.left=(pointerClient[0]+14)+'px';
      cursorHud.style.top=(pointerClient[1]+14)+'px';
    }
    cursorHud.textContent=tags.join(' · ');
  }
  function clear(g){for(const obj of [...g.children]){g.remove(obj);obj.geometry?.dispose();}}
  function rebuildPreview(){
    // Lightweight drag preview: swap mesh geometry only without rebuilding edge/guide overlays every frame.
    if(!mesh){rebuild();return;}
    const nextGeo=createDirectGeometry(data);
    mesh.geometry.dispose();
    mesh.geometry=nextGeo;
    updateCursorHud();
    render();
  }
  function rebuild(){
    clear(visual);mesh=new T.Mesh(createDirectGeometry(data),meshMaterial);visual.add(mesh);
    const edges=[];
    for(const f of data.faces)for(const l of [f.outer,...f.holes])for(let i=0;i<l.length;i++)edges.push(...data.vertices[l[i]],...data.vertices[l[(i+1)%l.length]]);
    const eg=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(edges,3));
    visual.add(new T.LineSegments(eg,edgeMaterial));group.updateMatrixWorld(true);drawGuides();updateUI();
  }
  function drawGuides(){
    clear(guides);
    const active=selected>=0?selected:hover;
    if(data.faces[active])guides.add(new T.Mesh(createDirectGeometry(data,active),hintMaterial));
    if(draft.length){
      const points=draft.slice();
      if(currentPoint){
        try{
          if(tool==='rectangle'&&draft.length===1)points.splice(0,1,...shapePoints('rectangle',draft[0],currentPoint),draft[0]);
          else if(tool==='circle'&&draft.length===1){const s=shapePoints('circle',draft[0],currentPoint);points.splice(0,1,...s,s[0]);}
          else if(tool==='curve'&&arcMiddle)points.push(...curvePoints(draft.at(-1),arcMiddle,currentPoint).slice(1));
          else if(tool==='arc'&&arcMiddle)points.push(...arcDirectPoints(basis.project(draft.at(-1)),basis.project(arcMiddle),basis.project(currentPoint)).slice(1).map(basis.unproject));
          else points.push(currentPoint);
        }catch{points.push(currentPoint);}
      }
      const g=new T.BufferGeometry().setFromPoints(points.map(vec));const line=new T.Line(g,lineMaterial);line.renderOrder=10;guides.add(line);
      const dots=new T.Points(new T.BufferGeometry().setFromPoints(draft.map(vec)),dotMaterial);dots.renderOrder=11;guides.add(dots);
    }
    if(axisLock&&(draft.length||movingVertex>=0)&&currentPoint){
      const origin=movingVertex>=0?vec(data.vertices[movingVertex]):vec(draft.at(-1));
      const dir=new T.Vector3(axisLock==='x'?1:0,axisLock==='y'?1:0,axisLock==='z'?1:0);
      const ag=new T.BufferGeometry().setFromPoints([origin.clone().addScaledVector(dir,-6),origin.clone().addScaledVector(dir,6)]);
      const al=new T.Line(ag,axisMaterials[axisLock]);al.renderOrder=9;guides.add(al);
    }
    if(currentPoint){
      const mat=snapMaterials[lastSnapKind]??dotMaterial;
      const dot=new T.Points(new T.BufferGeometry().setFromPoints([vec(currentPoint)]),mat);dot.renderOrder=12;guides.add(dot);
    }
    updateCursorHud();
    render();
  }
  function remember(){undo.push(copy(data));if(undo.length>32)undo.shift();redo=[];}
  function commit(next,index=-1){const prev=copy(data);onApply(copy(next));if(!onHistory){undo.push(prev);if(undo.length>32)undo.shift();redo=[];}data=next;selected=index;hover=-1;draft=[];basis=null;parent=-1;arcMiddle=null;operation=null;currentPoint=null;q('measure').value='';rebuild();}
  function restore(stack,other,isRedo){if(!stack.length){message(isRedo?'Rien à rétablir.':'Rien à annuler.');return;}other.push(copy(data));const next=stack.pop();onApply?.(copy(next));data=next;reset();rebuild();message(isRedo?'Rétabli · Ctrl Y':'Annulé · Ctrl Z');}
  function reset(){stroke=false;draft=[];basis=null;parent=-1;arcMiddle=null;operation=null;selected=-1;hover=-1;currentPoint=null;lastSnapKind=null;axisLock=null;movingVertex=-1;q('measure').value='';drawGuides();updateUI();}
  function switchTool(next){
    if(!labels[next])return;
    if(operation){data=operation.source;operation=null;rebuild();}
    if(!(['line','arc','curve','freehand'].includes(next)&&['line','arc','curve','freehand'].includes(tool)&&draft.length)){reset();}
    else arcMiddle=null;
    tool=next;currentPoint=null;updateUI();drawGuides();
    message(({select:'Clique sur une face pour la sélectionner.',line:'Clique pour tracer des arêtes (←/↑/→ verrouille X/Y/Z, tape une cote directement).',rectangle:'Deux clics ou tape largeur;hauteur (ex. 40cm;20cm).',circle:'Deux clics ou tape le rayon.',arc:'Clique départ, point intermédiaire, puis fin.',curve:'Clique départ, point de contrôle et fin de courbe.',freehand:'Maintiens le clic et dessine.',edge:'Clique une arête ou son milieu pour insérer un sommet.',vertex:'Clique un sommet pour le déplacer (←/↑/→ verrouille X/Y/Z), puis reclique pour poser.',revolve:'Clique une surface indépendante, puis deux points d’axe.',sweep:'Clique une surface indépendante, puis trace le trajet.',push:'Clique une face, glisse ou tape la distance signée.',inset:'Clique une face, glisse ou tape la distance.',scale:'Clique une face, glisse ou tape le facteur.',erase:'Clique une face pour la retirer.'})[next]);
  }
  function setupRay(event){
    const r=canvas.getBoundingClientRect();ndc.set(2*(event.clientX-r.left)/r.width-1,1-2*(event.clientY-r.top)/r.height);
    camera.updateMatrixWorld();group.updateMatrixWorld(true);raycaster.setFromCamera(ndc,camera);
  }
  function hit(){if(!data.faces.length)return -1;const h=raycaster.intersectObject(mesh,false)[0];return h?mesh.geometry.userData.triangleFaces[h.faceIndex]:-1;}
  function screen(p){const r=canvas.getBoundingClientRect();const q=group.localToWorld(vec(p)).project(camera);return [r.left+(q.x+1)*r.width/2,r.top+(1-q.y)*r.height/2];}
  function planeBasis(){
    const plan=q('plane').value,normal=new T.Vector3(...(plan==='front'?[0,0,1]:plan==='side'?[1,0,0]:[0,1,0]));
    const origin=new T.Vector3(),u=plan==='side'?new T.Vector3(0,1,0):new T.Vector3(1,0,0),w=normal.clone().cross(u);
    return {origin,normal,u,w,project:p=>[vec(p).dot(u),vec(p).dot(w)],unproject:p=>origin.clone().addScaledVector(u,p[0]).addScaledVector(w,p[1]).toArray()};
  }
  function snapEdgeOnFace(event,faceIndex,rayPlanePoint,requireInterior=false){
    const f=data.faces[faceIndex];if(!f)return null;
    let bestMid=null,bestMidDist=10,bestEdge=null,bestEdgeDist=requireInterior?9:7;
    for(const loop of [f.outer,...f.holes])for(let i=0;i<loop.length;i++){
      const a=vec(data.vertices[loop[i]]),z=vec(data.vertices[loop[(i+1)%loop.length]]),d=z.clone().sub(a);
      if(d.lengthSq()<1e-12)continue;
      const mid=a.clone().addScaledVector(d,.5).toArray(),ms=screen(mid),md=Math.hypot(event.clientX-ms[0],event.clientY-ms[1]);
      if(md<bestMidDist){bestMidDist=md;bestMid={faceIndex,point:mid,kind:'midpoint',dist:md};}
      const rawT=rayPlanePoint.clone().sub(a).dot(d)/d.lengthSq();
      const t=T.MathUtils.clamp(rawT,requireInterior?.005:0,requireInterior?.995:1);
      if(requireInterior&&(rawT<=.002||rawT>=.998))continue;
      const candidate=a.clone().addScaledVector(d,t).toArray(),cs=screen(candidate),cd=Math.hypot(event.clientX-cs[0],event.clientY-cs[1]);
      if(cd<bestEdgeDist){bestEdgeDist=cd;bestEdge={faceIndex,point:candidate,kind:'edge',dist:cd};}
    }
    return bestMid??bestEdge;
  }
  function pickEdgeTarget(event,hitIndex){
    const inverse=group.matrixWorld.clone().invert(),ray=raycaster.ray.clone().applyMatrix4(inverse);
    const tryFace=fi=>{
      const f=data.faces[fi];if(!f)return null;
      const b=faceBasis(data,f),p=ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(b.normal,b.origin),new T.Vector3());
      return p?snapEdgeOnFace(event,fi,p,true):null;
    };
    if(hitIndex>=0){const direct=tryFace(hitIndex);if(direct)return direct;}
    let best=null;
    for(let i=0;i<data.faces.length;i++){
      if(i===hitIndex)continue;
      const found=tryFace(i);
      if(found&&(!best||(found.kind==='midpoint'&&best.kind!=='midpoint')||(found.kind===best.kind&&found.dist<best.dist)))best=found;
    }
    return best;
  }
  function pickVertexIndex(event,maxDist=12){
    let best=-1,bestDist=maxDist;
    for(let i=0;i<data.vertices.length;i++){
      const xy=screen(data.vertices[i]);
      const d=Math.hypot(event.clientX-xy[0],event.clientY-xy[1]);
      if(d<bestDist){bestDist=d;best=i;}
    }
    return best;
  }
  function applyAxisLock(point,originPt){
    if(!axisLock||!originPt)return point;
    const out=originPt.slice();
    const idx=axisLock==='x'?0:axisLock==='y'?1:2;
    out[idx]=point[idx];
    return out;
  }
  function pointOnPlane(event,b,snapFace=parent){
    lastSnapKind=null;
    const inverse=group.matrixWorld.clone().invert(),ray=raycaster.ray.clone().applyMatrix4(inverse);
    const p=ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(b.normal,b.origin),new T.Vector3());
    if(!p)return null;
    for(const pt of [...draft.slice(0,1),...data.vertices]){
      if(Math.abs(vec(pt).sub(b.origin).dot(b.normal))>1e-4)continue;
      const xy=screen(pt);if(Math.hypot(event.clientX-xy[0],event.clientY-xy[1])<10){
        lastSnapKind='vertex';
        return draft.length?applyAxisLock(pt.slice(),draft.at(-1)):pt.slice();
      }
    }
    const candidateFaces=[];
    if(snapFace>=0&&data.faces[snapFace])candidateFaces.push(snapFace);
    for(let i=0;i<data.faces.length;i++){
      if(i===snapFace)continue;
      if(data.faces[i].outer.every(id=>Math.abs(vec(data.vertices[id]).sub(b.origin).dot(b.normal))<1e-4))candidateFaces.push(i);
    }
    let bestSnap=null;
    for(const fi of candidateFaces){
      const found=snapEdgeOnFace(event,fi,p,false);
      if(found&&(!bestSnap||(found.kind==='midpoint'&&bestSnap.kind!=='midpoint')||(found.kind===bestSnap.kind&&found.dist<bestSnap.dist)))bestSnap=found;
    }
    if(bestSnap){
      lastSnapKind=bestSnap.kind;
      return draft.length?applyAxisLock(bestSnap.point,draft.at(-1)):bestSnap.point;
    }
    const s=Number(q('snap').value),xy=b.project(p.toArray()).map(n=>snapValue(n,s));
    if(event.shiftKey&&draft.length){const a=b.project(draft.at(-1));if(Math.abs(xy[0]-a[0])>Math.abs(xy[1]-a[1]))xy[1]=a[1];else xy[0]=a[0];}
    const worldPt=b.unproject(xy);
    return draft.length?applyAxisLock(worldPt,draft.at(-1)):worldPt;
  }
  function shapePoints(kind,a,b){
    const [x,y]=basis.project(a),[u,w]=basis.project(b);
    if(kind==='rectangle')return [[x,y],[u,y],[u,w],[x,w]].map(basis.unproject);
    const radius=Math.hypot(u-x,w-y),angle=Math.atan2(w-y,u-x);
    return Array.from({length:32},(_,i)=>basis.unproject([x+radius*Math.cos(angle+2*Math.PI*i/32),y+radius*Math.sin(angle+2*Math.PI*i/32)]));
  }
  function face(points){const next=addDirectFace(data,points,parent,basis.normal.toArray());commit(next,next.faces.length-1);message('Surface créée. P pour pousser/tirer, O pour décaler, ou continue à dessiner.');}
  function curvePoints(a,b,c){return Array.from({length:17},(_,i)=>{const t=i/16;return vec(a).multiplyScalar((1-t)**2).addScaledVector(vec(b),2*t*(1-t)).addScaledVector(vec(c),t*t).toArray();});}
  function closeLoop(){
    try{
      if(tool==='sweep'){if(draft.length<2)return;const result=sweepDirectFace(data,parent,draft);commit(result,result.faces.length-1);message('Balayage créé.');return;}
      const pts=draft.slice();
      while(pts.length>3&&vec(pts.at(-1)).distanceTo(vec(pts[0]))<1e-5)pts.pop();
      if(pts.length>=3)face(pts);
    }catch(e){message(e.message,true);}
  }
  function startOperation(index,event){
    if(index<0){message('Vise une face existante.',true);return;}
    selected=index;const b=faceBasis(data,data.faces[index]),center=data.faces[index].outer.reduce((s,i)=>s.add(vec(data.vertices[i])),new T.Vector3()).divideScalar(data.faces[index].outer.length);
    const a=screen(center.toArray()),z=screen(center.clone().addScaledVector(b.normal,.1).toArray()),uPt=screen(center.clone().addScaledVector(b.u,.1).toArray());
    let dx=(z[0]-a[0])*10,dy=(z[1]-a[1])*10;if(Math.hypot(dx,dy)<20){dx=0;dy=-100;}
    const planeScale=Math.max(40,Math.hypot(uPt[0]-a[0],uPt[1]-a[1])*10);
    operation={index,source:copy(data),x:event.clientX,y:event.clientY,dx,dy,planeScale,value:0,preview:null};q('measure').value=tool==='scale'?'1':'';
    message(tool==='push'?'Bouge puis clique, ou entre une distance signée.':tool==='inset'?'Bouge la souris ou entre une distance positive (ex. 3 cm).':'Déplace la souris ou entre un facteur (ex. 1,5).');
    drawGuides();updateUI();
  }
  function nextOperation(value){
    const op=operation;if(!op)throw Error('Sélectionne une face avant d’appliquer.');
    return tool==='push'?extrudeDirectFace(op.source,op.index,value):tool==='inset'?insetDirectFace(op.source,op.index,value):scaleDirectFace(op.source,op.index,value);
  }
  function applyOperation(){
    try{
      if(!operation&&draft.length&&basis){
        const a=basis.project(draft.at(-1)),b=currentPoint?basis.project(currentPoint):[a[0]+1,a[1]+1],dx=b[0]-a[0],dy=b[1]-a[1],raw=q('measure').value;
        if(tool==='rectangle'){const parts=raw.split(/[;×x]/i);const w=parseMeasure(parts[0]),h=parseMeasure(parts[1]);if(!(w>0&&h>0))throw Error('Entre largeur ; hauteur, par exemple 40 cm ; 20 cm.');face(shapePoints(tool,draft[0],basis.unproject([a[0]+w*Math.sign(dx||1),a[1]+h*Math.sign(dy||1)])));return;}
        const length=parseMeasure(raw);if(!(length>0))throw Error('Entre une longueur positive.');const norm=Math.hypot(dx,dy)||1,p=basis.unproject([a[0]+length*(dx||(!dy?1:0))/norm,a[1]+length*dy/norm]);
        if(tool==='circle'){face(shapePoints(tool,draft[0],p));return;}
        if(tool==='revolve'){const r=revolveDirectFace(data,parent,draft[0],p);commit(r,r.faces.length-1);message('Révolution créée.');return;}
        if(tool==='sweep'){if(draft.length<32){draft.push(p);currentPoint=null;q('measure').value='';drawGuides();updateUI();message('Segment de trajet de '+fmt(length)+' m ajouté.');}return;}
        if(tool==='line'){
          if(parent>=0&&draft.length===1){try{const next=splitDirectFace(data,parent,draft[0],p);commit(next,next.faces.length-1);message('Face divisée en deux surfaces indépendantes.');return;}catch{}}
          if(draft.length>=3&&vec(p).distanceTo(vec(draft[0]))<1e-4){closeLoop();return;}
          draft.push(p);currentPoint=null;q('measure').value='';drawGuides();updateUI();message('Arête de '+fmt(length)+' m créée.');return;
        }
        throw Error('Termine ce tracé à la souris ou avec Fermer contour.');
      }
      const value=parseMeasure(q('measure').value,tool==='scale');
      const next=nextOperation(value),index=tool==='inset'?next.faces.length-1:operation.index;
      data=operation.source;commit(next,index);message(labels[tool]+' appliqué. Clique une autre face pour continuer.');
    }catch(e){message(e.message,true);}
  }
  function pointerMove(event){
    if(closed||event.buttons&6)return;
    pointerClient=[event.clientX,event.clientY];
    setupRay(event);
    if(operation&&['push','inset','scale'].includes(tool)){
      const op=operation,px=event.clientX-op.x,py=event.clientY-op.y,snapStep=Number(q('snap').value);
      const distance=tool==='scale'?Math.max(.05,Math.min(20,Math.round((1+(px-py)/120)*100)/100)):tool==='inset'?Math.max(.001,snapValue(Math.hypot(px,py)/op.planeScale,snapStep||.001)):snapValue((px*op.dx+py*op.dy)/(op.dx*op.dx+op.dy*op.dy),snapStep);
      if(distance===op.value)return;op.value=distance;
      if(document.activeElement!==q('measure'))q('measure').value=fmt(distance);
      try{data=nextOperation(distance);op.preview=data;rebuildPreview();message(labels[tool]+' : '+fmt(distance)+(tool==='scale'?' ×':' m')+' · clique ou Entrée pour valider.');}
      catch{data=op.source;op.preview=null;rebuildPreview();}return;
    }
    hover=hit();
    if(tool==='vertex'){
      if(movingVertex>=0){
        const b=planeBasis();
        const originPt=data.vertices[movingVertex];
        const nextPt=pointOnPlane(event,{...b,origin:vec(originPt)});
        if(nextPt)currentPoint=applyAxisLock(nextPt,originPt);
      }else{
        const vi=pickVertexIndex(event);
        currentPoint=vi>=0?data.vertices[vi].slice():null;
        lastSnapKind=vi>=0?'vertex':null;
      }
      drawGuides();return;
    }
    if(tool==='edge'){
      const edgeSnap=pickEdgeTarget(event,hover);
      currentPoint=edgeSnap?edgeSnap.point:null;
      lastSnapKind=edgeSnap?edgeSnap.kind:null;
      drawGuides();return;
    }
    currentPoint=['line','rectangle','circle','arc','curve','freehand','sweep','revolve'].includes(tool)?pointOnPlane(event,basis??(hover>=0?faceBasis(data,data.faces[hover]):planeBasis()),parent>=0?parent:hover):null;
    if(stroke&&currentPoint&&draft.length<110&&Math.hypot(event.clientX-strokeScreen[0],event.clientY-strokeScreen[1])>9&&vec(currentPoint).distanceTo(vec(draft.at(-1)))>.005){
      if(!(draft.length>=3&&vec(currentPoint).distanceTo(vec(draft[0]))<1e-4)){draft.push(currentPoint);strokeScreen=[event.clientX,event.clientY];updateUI();}
    }
    drawGuides();
  }
  function cancelStroke(){stroke=false;currentPoint=null;drawGuides();updateUI();}
  function pointerDown(event){if(event.button!==0||closed)return;event.preventDefault();event.stopImmediatePropagation();if(tool==='freehand'){setupRay(event);const hitIndex=hit(),nextBasis=basis??(hitIndex>=0?faceBasis(data,data.faces[hitIndex]):planeBasis()),p=pointOnPlane(event,nextBasis,basis?parent:hitIndex);if(p){if(!basis){parent=hitIndex;basis=nextBasis;}if(!draft.length||vec(p).distanceTo(vec(draft.at(-1)))>.005)draft.push(p);stroke=true;strokeScreen=[event.clientX,event.clientY];try{canvas.setPointerCapture?.(event.pointerId);}catch{}drawGuides();updateUI();}}}
  function pointerUp(event){
    if(event.button!==0||closed)return;event.preventDefault();event.stopImmediatePropagation();
    setupRay(event);
    try{
      if(operation){if(['push','inset','scale'].includes(tool))applyOperation();return;}
      const index=hit();
      if(tool==='freehand'){
        stroke=false;try{if(canvas.hasPointerCapture?.(event.pointerId))canvas.releasePointerCapture?.(event.pointerId);}catch{}
        if(draft.length>=3&&basis){const p=pointOnPlane(event,basis);if(p&&vec(p).distanceTo(vec(draft[0]))<1e-4){closeLoop();return;}}
        message('Tracé ajouté · Fermer contour ou poursuis avec Ligne.');return;
      }
      if(['sweep','revolve'].includes(tool)){
        if(!basis){
          if(index<0)throw Error('Sélectionne une surface indépendante.');
          const f=data.faces[index];
          if(f.holes.length||data.faces.some((o,i)=>i!==index&&[o.outer,...o.holes].flat().some(id=>f.outer.includes(id))))throw Error('Choisis une surface de profil indépendante, sans trou.');
          parent=selected=index;
          const b=faceBasis(data,f);
          if(tool==='revolve'){basis=b;message('Clique les deux extrémités de l’axe de révolution.');}
          else{const center=f.outer.reduce((s,id)=>s.add(vec(data.vertices[id])),new T.Vector3()).divideScalar(f.outer.length);
            const p=planeBasis(),origin=center.clone();basis={...p,origin,project:q=>{const x=vec(q).sub(origin);return [x.dot(p.u),x.dot(p.w)];},unproject:q=>origin.clone().addScaledVector(p.u,q[0]).addScaledVector(p.w,q[1]).toArray()};draft=[center.toArray()];message('Trace les points du trajet, puis termine le trajet.');}
          drawGuides();updateUI();return;
        }
        const p=pointOnPlane(event,basis);if(!p)throw Error('Place la caméra face au plan.');
        if(tool==='revolve'&&draft.length){const r=revolveDirectFace(data,parent,draft[0],p);commit(r,r.faces.length-1);message('Révolution créée.');return;}
        if(draft.length<32&&(!draft.length||vec(p).distanceTo(vec(draft.at(-1)))>.001))draft.push(p);
        drawGuides();updateUI();return;
      }
      if(tool==='vertex'){
        if(movingVertex<0){
          const vi=pickVertexIndex(event);
          if(vi<0)throw Error('Vise un sommet existant.');
          movingVertex=vi;currentPoint=data.vertices[vi].slice();
          message('Déplace le sommet (←/↑/→ verrouille X/Y/Z), puis clique pour valider.');drawGuides();return;
        }
        if(!currentPoint)throw Error('Déplace la souris vers la nouvelle position.');
        const next=moveDirectVertex(data,movingVertex,currentPoint);
        movingVertex=-1;commit(next);message('Sommet déplacé.');return;
      }
      if(tool==='edge'){
        const target=pickEdgeTarget(event,index);
        if(!target)throw Error('Vise une arête visible ou son milieu.');
        commit(insertDirectEdgePoint(data,target.faceIndex,target.point),target.faceIndex);
        message(target.kind==='midpoint'?'Sommet ajouté au milieu de l’arête, partagé avec les faces voisines.':'Sommet ajouté sur l’arête, partagé avec les faces voisines.');
        return;
      }
      if(tool==='select'){selected=index;drawGuides();message(index>=0?'Face #'+(index+1)+' sélectionnée ('+data.faces[index].outer.length+' sommets) · P extruder, O décaler, S échelle, E effacer.':'Aucune face sélectionnée.');return;}
      if(tool==='erase'){if(index>=0){commit(eraseDirectFace(data,index));message('Face effacée.');}return;}
      if(['push','inset','scale'].includes(tool)){startOperation(index,event);return;}
      const nextBasis=basis??(index>=0?faceBasis(data,data.faces[index]):planeBasis());
      const p=pointOnPlane(event,nextBasis,basis?parent:index);if(!p){message('Oriente la caméra vers le plan de dessin.',true);return;}
      if(!basis){parent=index;basis=nextBasis;}
      if(!draft.length){draft.push(p);message('Point de départ placé.');drawGuides();updateUI();return;}
      if(tool==='rectangle'||tool==='circle'){face(shapePoints(tool,draft[0],p));return;}
      if(tool==='line'&&parent>=0&&draft.length===1){try{const next=splitDirectFace(data,parent,draft[0],p);commit(next,next.faces.length-1);message('Face divisée en deux surfaces indépendantes.');return;}catch{/* Une arête intérieure peut continuer un contour. */}}
      if(['arc','curve'].includes(tool)&&!arcMiddle){arcMiddle=p;message('Clique le point final de l’arc.');return;}
      if(['arc','curve'].includes(tool)&&arcMiddle){
        if(tool==='curve'&&vec(p).distanceTo(vec(draft.at(-1)))<1e-4)throw Error('Le point final doit être distinct du départ.');
        const sample=tool==='curve'?curvePoints(draft.at(-1),arcMiddle,p).slice(1):arcDirectPoints(basis.project(draft.at(-1)),basis.project(arcMiddle),basis.project(p)).slice(1).map(basis.unproject);arcMiddle=null;
        if(vec(p).distanceTo(vec(draft[0]))<1e-5&&draft.length+sample.length>3){face([...draft,...sample.slice(0,-1)]);return;}
        draft.push(...sample);message('Arc ajouté. Continue le contour avec Ligne ou Arc.');
      }else if(draft.length>=3&&vec(p).distanceTo(vec(draft[0]))<1e-5){closeLoop();return;}
      else if(vec(p).distanceTo(vec(draft.at(-1)))>1e-5){draft.push(p);message('Arête ajoutée. Ferme le contour sur son premier point.');}
      currentPoint=null;drawGuides();updateUI();
    }catch(e){message(e.message,true);}
  }
  function key(event){
    if(closed||!panel.isConnected)return;
    const edit=event.target.closest?.('input,select,textarea');
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(!operation&&!draft.length&&!basis){close(false);return;}if(operation)data=operation.source;reset();rebuild();message('Action annulée.');return;}
    if(event.key==='Enter'){
      if(operation||(draft.length&&q('measure').value.trim())){event.preventDefault();event.stopImmediatePropagation();applyOperation();return;}
      if(draft.length>=(tool==='sweep'?2:3)){event.preventDefault();event.stopImmediatePropagation();closeLoop();return;}
    }
    if(edit)return;
    // Axis lock shortcuts (SketchUp-style): Left=X, Up=Y, Right=Z.
    if(event.key==='ArrowLeft'){event.preventDefault();axisLock=axisLock==='x'?null:'x';drawGuides();message(axisLock?'Axe X verrouillé.':'Verrou d’axe retiré.');return;}
    if(event.key==='ArrowUp'){event.preventDefault();axisLock=axisLock==='y'?null:'y';drawGuides();message(axisLock?'Axe Y verrouillé.':'Verrou d’axe retiré.');return;}
    if(event.key==='ArrowRight'){event.preventDefault();axisLock=axisLock==='z'?null:'z';drawGuides();message(axisLock?'Axe Z verrouillé.':'Verrou d’axe retiré.');return;}
    // Live VCB typing: start typing a dimension directly without clicking the Cote input.
    if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&/^[0-9.,;\-]$/.test(event.key)&&(operation||draft.length)){
      event.preventDefault();const inp=q('measure');inp.value+=event.key;inp.focus();return;
    }
    if(event.key==='Delete'&&tool==='select'&&selected>=0&&!operation&&!draft.length){event.preventDefault();event.stopImmediatePropagation();try{commit(eraseDirectFace(data,selected));message('Face effacée.');}catch(e){message(e.message,true);}return;}
    if(event.key==='Backspace'&&draft.length){event.preventDefault();event.stopImmediatePropagation();draft.pop();if(!draft.length){basis=null;parent=-1;}arcMiddle=null;currentPoint=null;drawGuides();updateUI();return;}
    if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())){
      event.preventDefault();event.stopImmediatePropagation();
      const isRedo=event.key.toLowerCase()==='y'||event.shiftKey;
      if(operation){data=operation.source;operation=null;}
      if(!isRedo&&draft.length){draft.pop();if(!draft.length){basis=null;parent=-1;}arcMiddle=null;currentPoint=null;rebuild();message('Dernier point retiré.');return;}
      if(onHistory){
        const synced=onHistory(isRedo);
        if(synced===false){close(false);return;}
        if(synced&&synced.data){applyPartTransform(synced.part);data=copy(synced.data);reset();rebuild();message(isRedo?'Rétabli · Ctrl Y':'Annulé · Ctrl Z');return;}
        rebuild();message(isRedo?'Rien à rétablir.':'Rien à annuler.');return;
      }
      restore(isRedo?redo:undo,isRedo?undo:redo,isRedo);return;
    }
    if((event.ctrlKey||event.metaKey)&&['s','d','g'].includes(event.key.toLowerCase())){close(false);return;}
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const t=tools.find(x=>x[3].toLowerCase()===event.key.toLowerCase());if(t){event.preventDefault();event.stopImmediatePropagation();switchTool(t[0]);}
  }
  function close(applied){
    if(closed)return;closed=true;canvas.removeEventListener('pointerdown',pointerDown,true);canvas.removeEventListener('pointerup',pointerUp,true);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointercancel',cancelStroke);window.removeEventListener('keydown',key,true);
    orbit.mouseButtons.LEFT=oldMouse;scene.remove(group);clear(visual);clear(guides);for(const m of [meshMaterial,edgeMaterial,lineMaterial,hintMaterial,dotMaterial,...Object.values(snapMaterials),...Object.values(axisMaterials)])m.dispose();cursorHud.remove();panel.remove();root.classList.remove('direct-active');for(const button of toolbar?.querySelectorAll('[data-direct-tool]')??[])button.setAttribute('aria-pressed','false');onClose?.(applied);render();
  }
  const runQuick=(fn,okMsg)=>{try{const next=fn();commit(next,Math.min(selected,next.faces.length-1));message(okMsg);}catch(e){message(e.message,true);}};
  const bindQuick=(id,fn)=>{const el=q(id);if(el)el.onclick=fn;};
  bindQuick('vertex-tool',()=>switchTool('vertex'));
  bindQuick('bevel',()=>runQuick(()=>bevelDirectFace(data,selected,.04),'Chanfrein appliqué sur la face sélectionnée.'));
  bindQuick('flip',()=>runQuick(()=>flipDirectFace(data,selected),'Normale de la face inversée.'));
  bindQuick('weld',()=>runQuick(()=>weldDirectVertices(data,.004),'Sommets proches soudés.'));
  bindQuick('mirror-x',()=>runQuick(()=>mirrorDirectMesh(data,'x'),'Miroir X appliqué.'));
  bindQuick('mirror-z',()=>runQuick(()=>mirrorDirectMesh(data,'z'),'Miroir Z appliqué.'));
  bindQuick('array',()=>runQuick(()=>arrayDirectMesh(data,3,[.6,0,0]),'Répétition ×3 créée.'));
  q('apply').onclick=applyOperation;q('close-loop').onclick=closeLoop;
  q('cancel').onclick=()=>{if(operation)data=operation.source;reset();rebuild();message('Tracé annulé. Les opérations terminées restent enregistrées.');};
  q('plane').onchange=()=>{if(operation)data=operation.source;reset();rebuild();message('Plan libre changé.');};
  canvas.addEventListener('pointerdown',pointerDown,true);canvas.addEventListener('pointerup',pointerUp,true);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointercancel',cancelStroke);window.addEventListener('keydown',key,true);
  rebuild();switchTool(initialTool);
  return {close:()=>close(false),setTool:switchTool,getState:()=>({tool,data:copy(data),selected,draft:copy(draft)})};
}
