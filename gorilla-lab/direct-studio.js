import * as T from 'three';
import {addDirectFace,arcDirectPoints,createDirectGeometry,eraseDirectFace,extrudeDirectFace,faceBasis,insetDirectFace,scaleDirectFace,splitDirectFace,revolveDirectFace,sweepDirectFace,insertDirectEdgePoint} from './direct-mesh.js';

const tools=[
  ['select','⌖','Face','V'],['line','╱','Ligne','L'],['rectangle','▭','Rectangle','R'],['circle','○','Cercle','C'],['arc','⌒','Arc 3 points','A'],['curve','∿','Courbe Bézier','B'],['freehand','✎','Main levée','D'],['edge','⊕','Point sur arête','I'],['revolve','⟳','Révolution','T'],['sweep','↝','Suivre trajet','F'],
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
export function openDirectStudio({canvas,camera,scene,orbit,render,initial,part,onApply,onClose}){
  const root=canvas.parentElement,group=new T.Group(),visual=new T.Group(),guides=new T.Group();
  group.add(visual,guides);scene.add(group);
  if(part){group.position.fromArray(part.position);group.rotation.set(...part.rotation.map(T.MathUtils.degToRad),'ZYX');group.scale.fromArray(part.scale);}
  group.updateMatrixWorld(true);
  const meshMaterial=new T.MeshStandardMaterial({color:'#92a8b1',roughness:.82,side:T.DoubleSide});
  const edgeMaterial=new T.LineBasicMaterial({color:'#172a32',depthTest:true});
  const lineMaterial=new T.LineBasicMaterial({color:'#7be1dd',depthTest:false});
  const hintMaterial=new T.MeshBasicMaterial({color:'#e8aa66',transparent:true,opacity:.28,side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const dotMaterial=new T.PointsMaterial({color:'#ffce86',size:8,sizeAttenuation:false,depthTest:false});
  let data=initial?copy(initial):{vertices:[],faces:[]},mesh=null,selected=-1,hover=-1,tool='line',draft=[],basis=null,parent=-1,arcMiddle=null,operation=null,closed=false,undo=[],redo=[],currentPoint=null,stroke=false,strokeScreen=null;
  const panel=document.createElement('section');panel.className='direct-workspace';
  panel.innerHTML='<div class="direct-head"><div><strong>FOUNDRY / CONSTRUCTION</strong><small>Modélisation directe · unités locales en mètres</small></div><span class="direct-actions"><button data-direct="undo" title="Ctrl Z">↶</button><button data-direct="redo" title="Ctrl Y">↷</button><button data-direct="cancel">Annuler la session</button><button data-direct="done" class="direct-primary">Utiliser le modèle ✓</button></span></div><div class="direct-tools" role="toolbar" aria-label="Construction 3D"></div><div class="direct-settings"><label>Plan libre <select data-direct="plane"><option value="ground">Sol XZ</option><option value="front">Face XY</option><option value="side">Côté YZ</option></select></label><label>Précision <select data-direct="snap"><option value="0">Libre</option><option value=".001">1 mm</option><option value=".01" selected>1 cm</option><option value=".05">5 cm</option><option value=".1">10 cm</option></select></label><label>Mesure <input data-direct="measure" placeholder="ex. 12 cm" autocomplete="off"></label><button data-direct="apply">Appliquer ↵</button><button data-direct="close-loop">Fermer contour</button><output data-direct="count"></output></div><div class="direct-hint" role="status" aria-live="polite"></div>';
  root.append(panel);root.classList.add('direct-active');
  const q=id=>panel.querySelector('[data-direct="'+id+'"]'),hint=panel.querySelector('.direct-hint'),toolbar=panel.querySelector('.direct-tools');
  for(const [id,icon,label,key] of tools){const btn=document.createElement('button');btn.type='button';btn.dataset.directTool=id;btn.title=label+' · '+key;btn.innerHTML='<b>'+icon+'</b><span>'+label+'</span><kbd>'+key+'</kbd>';btn.onclick=()=>switchTool(id);toolbar.append(btn);}
  const oldMouse=orbit.mouseButtons.LEFT;orbit.mouseButtons.LEFT=null;
  const raycaster=new T.Raycaster(),ndc=new T.Vector2();
  function message(s,error=false){hint.textContent=s;hint.dataset.error=String(error);}
  function updateUI(){
    for(const b of toolbar.children)b.setAttribute('aria-pressed',String(b.dataset.directTool===tool));
    q('undo').disabled=!undo.length;q('redo').disabled=!redo.length;q('done').disabled=!data.faces.length||!!operation;
    q('close-loop').textContent=tool==='sweep'?'Terminer le trajet':'Fermer contour';q('close-loop').disabled=draft.length<(tool==='sweep'?2:3);q('done').disabled||=Boolean(draft.length);
    q('count').textContent=data.faces.length+' faces · '+(mesh?.geometry.attributes.position.count??0)/3+' triangles';
  }
  function clear(g){for(const obj of [...g.children]){g.remove(obj);obj.geometry?.dispose();}}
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
    if(currentPoint){const dot=new T.Points(new T.BufferGeometry().setFromPoints([vec(currentPoint)]),dotMaterial);dot.renderOrder=12;guides.add(dot);}
    render();
  }
  function remember(){undo.push(copy(data));if(undo.length>32)undo.shift();redo=[];}
  function commit(next,index=-1){remember();data=next;selected=index;hover=-1;draft=[];basis=null;parent=-1;arcMiddle=null;operation=null;currentPoint=null;rebuild();}
  function restore(stack,other){if(!stack.length)return;other.push(copy(data));data=stack.pop();reset();rebuild();message('Historique restauré.');}
  function reset(){stroke=false;draft=[];basis=null;parent=-1;arcMiddle=null;operation=null;selected=-1;hover=-1;currentPoint=null;drawGuides();updateUI();}
  function switchTool(next){
    if(!labels[next])return;
    if(operation){data=operation.source;operation=null;rebuild();}
    if(!(['line','arc','curve','freehand'].includes(next)&&['line','arc','curve','freehand'].includes(tool)&&draft.length)){reset();}
    else arcMiddle=null;
    tool=next;currentPoint=null;updateUI();drawGuides();
    message(({select:'Clique sur une face pour la sélectionner.',line:'Clique pour tracer des arêtes. Reviens au premier point pour former une surface.',rectangle:'Deux clics : coin de départ puis coin opposé.',circle:'Deux clics : centre puis rayon.',arc:'Clique le départ, un point intermédiaire, puis la fin. Termine le contour avec Ligne.',curve:'Clique départ, point de contrôle et fin de courbe.',freehand:'Maintiens le clic et dessine. Ferme le contour quand il est prêt.',edge:'Clique une arête ou son milieu pour y insérer un sommet partagé.',revolve:'Clique une surface indépendante, puis deux points pour définir son axe.',sweep:'Clique une surface indépendante, puis trace le trajet sur le plan choisi. Termine le trajet pour créer le volume.',push:'Clique une face, déplace la souris le long de sa normale puis clique pour valider. Ou saisis la distance.',inset:'Clique une face puis entre la distance de décalage.',scale:'Clique une face, glisse pour changer son échelle, puis valide.',erase:'Clique une face pour la retirer (peut ouvrir le solide).'})[next]);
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
  function pointOnPlane(event,b){
    const inverse=group.matrixWorld.clone().invert(),ray=raycaster.ray.clone().applyMatrix4(inverse);
    const p=ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(b.normal,b.origin),new T.Vector3());
    if(!p)return null;
    for(const pt of [...draft.slice(0,1),...data.vertices]){
      if(Math.abs(vec(pt).sub(b.origin).dot(b.normal))>1e-4)continue;
      const xy=screen(pt);if(Math.hypot(event.clientX-xy[0],event.clientY-xy[1])<9)return pt.slice();
    }
    if(parent>=0&&data.faces[parent]){
      const f=data.faces[parent];
      for(const loop of [f.outer,...f.holes])for(let i=0;i<loop.length;i++){
        const a=vec(data.vertices[loop[i]]),z=vec(data.vertices[loop[(i+1)%loop.length]]),d=z.clone().sub(a);
        const mid=a.clone().addScaledVector(d,.5).toArray(),midScreen=screen(mid);if(Math.hypot(event.clientX-midScreen[0],event.clientY-midScreen[1])<10)return mid;
        const t=T.MathUtils.clamp(p.clone().sub(a).dot(d)/d.lengthSq(),0,1),candidate=a.addScaledVector(d,t).toArray(),xy=screen(candidate);
        if(Math.hypot(event.clientX-xy[0],event.clientY-xy[1])<7)return candidate;
      }
    }
    const s=Number(q('snap').value),xy=b.project(p.toArray()).map(n=>snapValue(n,s));
    if(event.shiftKey&&draft.length){const a=b.project(draft.at(-1));if(Math.abs(xy[0]-a[0])>Math.abs(xy[1]-a[1]))xy[1]=a[1];else xy[0]=a[0];}
    return b.unproject(xy);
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
      if(draft.length>=3)face(draft);
    }catch(e){message(e.message,true);}
  }
  function startOperation(index,event){
    if(index<0){message('Vise une face existante.',true);return;}
    selected=index;const b=faceBasis(data,data.faces[index]),center=data.faces[index].outer.reduce((s,i)=>s.add(vec(data.vertices[i])),new T.Vector3()).divideScalar(data.faces[index].outer.length);
    const a=screen(center.toArray()),z=screen(center.clone().add(b.normal).toArray());
    let dx=z[0]-a[0],dy=z[1]-a[1];if(Math.hypot(dx,dy)<20){dx=0;dy=-100;}
    operation={index,source:copy(data),x:event.clientX,y:event.clientY,dx,dy,value:0,preview:null};q('measure').value=tool==='scale'?'1':'';
    message(tool==='push'?'Bouge puis clique, ou entre une distance signée.':tool==='inset'?'Entre une distance positive (ex. 3 cm).':'Déplace la souris ou entre un facteur (ex. 1,5).');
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
        if(tool==='rectangle'){const parts=raw.split(/[;×x]/);const w=parseMeasure(parts[0]),h=parseMeasure(parts[1]);if(!(w>0&&h>0))throw Error('Entre largeur ; hauteur, par exemple 40 cm ; 20 cm.');face(shapePoints(tool,draft[0],basis.unproject([a[0]+w*Math.sign(dx||1),a[1]+h*Math.sign(dy||1)])));return;}
        const length=parseMeasure(raw);if(!(length>0))throw Error('Entre une longueur positive.');const norm=Math.hypot(dx,dy)||1,p=basis.unproject([a[0]+length*(dx||(!dy?1:0))/norm,a[1]+length*dy/norm]);
        if(tool==='circle'){face(shapePoints(tool,draft[0],p));return;}
        if(tool==='line'){draft.push(p);currentPoint=null;drawGuides();updateUI();message('Arête de '+fmt(length)+' m créée.');return;}
      }
      const value=parseMeasure(q('measure').value,tool==='scale');
      const next=nextOperation(value),index=tool==='inset'?next.faces.length-1:operation.index;
      data=operation.source;commit(next,index);message(labels[tool]+' appliqué. Clique une autre face pour continuer.');
    }catch(e){message(e.message,true);}
  }
  function pointerMove(event){
    if(closed||event.buttons&6)return;
    setupRay(event);
    if(operation&&['push','scale'].includes(tool)){
      const op=operation,px=event.clientX-op.x,py=event.clientY-op.y;
      const distance=tool==='scale'?Math.max(.05,Math.min(20,Math.round((1+(px-py)/120)*100)/100)):snapValue((px*op.dx+py*op.dy)/(op.dx*op.dx+op.dy*op.dy),Number(q('snap').value));
      if(distance===op.value)return;op.value=distance;q('measure').value=fmt(distance);
      try{data=nextOperation(distance);op.preview=data;rebuild();message(labels[tool]+' : '+fmt(distance)+(tool==='scale'?' ×':' m')+' · clique ou Entrée pour valider.');}
      catch{data=op.source;op.preview=null;rebuild();}return;
    }
    hover=hit();currentPoint=['line','rectangle','circle','arc','curve','freehand','sweep','revolve','edge'].includes(tool)?pointOnPlane(event,basis??(hover>=0?faceBasis(data,data.faces[hover]):planeBasis())):null;
    if(stroke&&currentPoint&&draft.length<110&&Math.hypot(event.clientX-strokeScreen[0],event.clientY-strokeScreen[1])>9&&vec(currentPoint).distanceTo(vec(draft.at(-1)))>.005){draft.push(currentPoint);strokeScreen=[event.clientX,event.clientY];updateUI();}
    drawGuides();
  }
  function cancelStroke(){stroke=false;currentPoint=null;drawGuides();updateUI();}
  function pointerDown(event){if(event.button!==0||closed)return;event.preventDefault();event.stopImmediatePropagation();if(tool==='freehand'){setupRay(event);if(!basis){parent=hit();basis=parent>=0?faceBasis(data,data.faces[parent]):planeBasis();}const p=pointOnPlane(event,basis);if(p){if(!draft.length||vec(p).distanceTo(vec(draft.at(-1)))>.005)draft.push(p);stroke=true;strokeScreen=[event.clientX,event.clientY];canvas.setPointerCapture(event.pointerId);drawGuides();updateUI();}}}
  function pointerUp(event){
    if(event.button!==0||closed)return;event.preventDefault();event.stopImmediatePropagation();
    setupRay(event);
    try{
      if(operation){if(['push','scale'].includes(tool))applyOperation();return;}
      const index=hit();
      if(tool==='freehand'){stroke=false;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);message('Tracé ajouté · Fermer contour ou poursuis avec Ligne.');return;}
      if(['sweep','revolve'].includes(tool)){
        if(!basis){
          if(index<0)throw Error('Sélectionne une surface indépendante.');
          parent=selected=index;
          const f=data.faces[index],b=faceBasis(data,f);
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
      if(tool==='edge'){if(index<0)throw Error('Vise une arête visible.');parent=index;const b=faceBasis(data,data.faces[index]),p=pointOnPlane(event,b);if(p){commit(insertDirectEdgePoint(data,index,p),index);message('Sommet ajouté sur l’arête, partagé avec les faces voisines.');}return;}
      if(tool==='select'){selected=index;drawGuides();return;}
      if(tool==='erase'){if(index>=0){commit(eraseDirectFace(data,index));message('Face effacée.');}return;}
      if(['push','inset','scale'].includes(tool)){startOperation(index,event);return;}
      if(!basis){parent=index;basis=index>=0?faceBasis(data,data.faces[index]):planeBasis();}
      const p=pointOnPlane(event,basis);if(!p){message('Oriente la caméra vers le plan de dessin.',true);return;}
      if(!draft.length){draft.push(p);message('Point de départ placé.');drawGuides();updateUI();return;}
      if(tool==='rectangle'||tool==='circle'){face(shapePoints(tool,draft[0],p));return;}
      if(tool==='line'&&parent>=0&&draft.length===1){try{const next=splitDirectFace(data,parent,draft[0],p);commit(next,next.faces.length-1);message('Face divisée en deux surfaces indépendantes.');return;}catch{/* Une arête intérieure peut continuer un contour. */}}
      if(['arc','curve'].includes(tool)&&!arcMiddle){arcMiddle=p;message('Clique le point final de l’arc.');return;}
      if(['arc','curve'].includes(tool)&&arcMiddle){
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
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(operation)data=operation.source;reset();rebuild();message('Action annulée.');return;}
    if(event.key==='Enter'&&(operation||draft.length&&q('measure').value)){event.preventDefault();event.stopImmediatePropagation();applyOperation();return;}
    if(edit)return;
    if(event.key==='Backspace'&&draft.length){event.preventDefault();event.stopImmediatePropagation();draft.pop();arcMiddle=null;currentPoint=null;drawGuides();updateUI();return;}
    if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())){event.preventDefault();event.stopImmediatePropagation();if(operation)data=operation.source;operation=null;if(event.key.toLowerCase()==='y'||event.shiftKey)restore(redo,undo);else restore(undo,redo);return;}
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const t=tools.find(x=>x[3].toLowerCase()===event.key.toLowerCase());if(t){event.preventDefault();event.stopImmediatePropagation();switchTool(t[0]);}
  }
  function close(applied){
    if(closed)return;closed=true;canvas.removeEventListener('pointerdown',pointerDown,true);canvas.removeEventListener('pointerup',pointerUp,true);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointercancel',cancelStroke);window.removeEventListener('keydown',key,true);
    orbit.mouseButtons.LEFT=oldMouse;scene.remove(group);clear(visual);clear(guides);for(const m of [meshMaterial,edgeMaterial,lineMaterial,hintMaterial,dotMaterial])m.dispose();panel.remove();root.classList.remove('direct-active');onClose?.(applied);render();
  }
  q('undo').onclick=()=>{if(operation){data=operation.source;reset();rebuild();}restore(undo,redo);};
  q('redo').onclick=()=>{if(operation){data=operation.source;reset();rebuild();}restore(redo,undo);};
  q('apply').onclick=applyOperation;q('close-loop').onclick=closeLoop;
  q('cancel').onclick=()=>close(false);
  q('done').onclick=()=>{try{if(data.faces.length){onApply(copy(data));close(true);}}catch(e){message(e.message,true);}};
  q('plane').onchange=()=>{if(operation)data=operation.source;reset();rebuild();message('Plan libre changé.');};
  canvas.addEventListener('pointerdown',pointerDown,true);canvas.addEventListener('pointerup',pointerUp,true);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointercancel',cancelStroke);window.addEventListener('keydown',key,true);
  rebuild();switchTool(initial?'select':'line');
  return {close:()=>close(false)};
}
