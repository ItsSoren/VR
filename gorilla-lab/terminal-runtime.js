import * as T from 'three';

export function toggleTerminalPower(state,now=performance.now()){
  state.active=!state.active;
  state.bootUntil=state.active?now+650:0;
  if(state.active){
    state.page=0;
    state.line='';
    state.submitted='';
  }
  return state.active;
}

export function terminalInput(state, key, pageCount, direction = 1, now=performance.now(),menu=false) {
  if (!state.active||state.bootUntil>now||typeof key!=='string'||!key) return false;
  if (key === 'Enter') {
    state.submitted = state.line;
    state.line = '';
    return true;
  }
  if(menu&&/^[1-8]$/.test(key)&&Number(key)<=pageCount)state.page=Number(key)-1;
  else if (key === 'Backspace') state.line = state.line.slice(0, -1);
  else if (key === 'Clear') state.line = '';
  else if (key === 'Dial' || key === 'ArrowUp' || key === 'ArrowDown') {
    const delta = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : Math.sign(direction);
    state.page = (state.page + delta + pageCount) % pageCount;
  } else if (state.line.length < 24) state.line += key === 'Space' ? ' ' : key;
  return false;
}

export function createTerminalScreen(mesh) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  const size = box.getSize(new T.Vector3());
  const face = new T.Mesh(new T.PlaneGeometry(size.x * .91, size.y * .83),
    new T.MeshBasicMaterial({map:texture, toneMapped:false}));
  box.getCenter(face.position);
  face.position.z = box.min.z - .0015;
  face.rotation.y = Math.PI;
  mesh.add(face);

  function draw(state, config, now=performance.now()) {
    const pages = config.pages?.length ? config.pages : ['Accueil'];
    ctx.fillStyle = '#081a1d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#143a37';
    ctx.fillRect(0, 0, canvas.width, 51);
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = '#91f5d2';
    ctx.fillText(state.active ? 'POSTE DE SERVICE  /  SYSTÈME' : 'POSTE HORS TENSION', 24, 26, 460);
    if(state.active&&state.bootUntil>now){
      ctx.font='bold 30px monospace';
      ctx.fillText('Vérification du poste',24,110,464);
      ctx.font='20px monospace';
      ctx.fillStyle='#a4beb7';
      ctx.fillText('Écran  •  Clavier  •  Relais',24,151,464);
      ctx.fillStyle='#366b60';
      ctx.fillRect(26,184,460,7);
    }else if(state.active&&config.options?.length){
      const options=config.options;
      const first=Math.max(0,Math.min(state.page-2,options.length-5));
      for(const [index,option] of options.slice(first,first+5).entries()){
        const selected=first+index===state.page;
        const y=70+index*29;
        if(selected){
          ctx.fillStyle='#245c50';
          ctx.fillRect(17,y-13,478,26);
        }
        ctx.font=selected?'bold 20px monospace':'20px monospace';
        ctx.fillStyle=selected?'#dafbe9':'#a4beb7';
        ctx.fillText((selected?'› ':'  ')+option.label,25,y,459);
      }
      ctx.font='18px monospace';
      ctx.fillStyle='#c1e4d7';
      ctx.fillText(state.line?'> '+state.line+'_':'▲ ▼ Sélection   OK Valider',24,231,465);
    }else if (state.active) {
      ctx.font = 'bold 34px monospace';
      ctx.fillText(pages[state.page], 24, 93, 410);
      ctx.font = '22px monospace';
      ctx.fillStyle = '#a4beb7';
      ctx.fillText((state.page + 1) + ' / ' + pages.length, 24, 129);
      ctx.fillText(state.submitted ? 'Dernier envoi  ' + state.submitted : 'Saisir une commande', 24, 174, 464);
      ctx.fillStyle = '#fff2bf';
      ctx.fillText('> ' + state.line + '_', 24, 224, 464);
    } else {
      ctx.fillStyle = '#a4beb7';
      ctx.fillText(config.options?.length?'Appuyer sur Marche / Arrêt':'Toucher l’écran pour démarrer',24,136,464);
    }
    texture.needsUpdate = true;
  }

  function update(state,config,now=performance.now()){
    if(!state.bootUntil||now<state.bootUntil)return;
    state.bootUntil=0;
    draw(state,config,now);
  }

  return {draw,update,dispose() {
    mesh.remove(face);
    face.geometry.dispose();
    face.material.dispose();
    texture.dispose();
  }};
}

const keyNames = {Enter:'OK', Backspace:'⌫', Clear:'C', Space:'ESP', ArrowUp:'▲', ArrowDown:'▼', Dial:'↻', Power:'I/O'};

export function labelQuadUvs(u,v,u2,v2){
  return [u2,v2,u,v,u,v2,u2,v2,u2,v,u,v];
}

export function createControlLabels(controls) {
  if (!controls.length) return null;
  const columns = 8, cell = 64, rows = Math.ceil(controls.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const positions = [], uvs = [];
  controls.forEach(({mesh, part}, i) => {
    const {mode}=part.reaction;
    const key=mode==='dial'?'Dial':mode==='power'?'Power':part.reaction.key;
    const label = keyNames[key] || key;
    if(!label)return;
    const column = i % columns, row = Math.floor(i / columns);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff3d4';
    ctx.font = 'bold 43px monospace';
    ctx.fillText(label, (column + .5) * cell, (row + .5) * cell, cell - 6);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const {x,y:midY,z} = box.getCenter(new T.Vector3());
    const halfWidth = Math.min(box.max.x-box.min.x,(box.max.z-box.min.z)*Math.max(1,label.length*.43))*.46;
    const halfDepth = Math.min(box.max.x-box.min.x,box.max.z-box.min.z)*.46;
    const y = box.max.y + .002;
    const u = (column+.023)/columns, u2 = (column+.977)/columns;
    const v = 1-(row+.023)/rows, v2 = 1-(row+.977)/rows;
    if(mode==='power'&&box.max.z-box.min.z<box.max.y-box.min.y){
      const front=box.min.z-.002,halfHeight=(box.max.y-box.min.y)*.36,frontWidth=(box.max.x-box.min.x)*.40;
      positions.push(x-frontWidth,midY-halfHeight,front,x+frontWidth,midY+halfHeight,front,x+frontWidth,midY-halfHeight,front,
        x-frontWidth,midY-halfHeight,front,x-frontWidth,midY+halfHeight,front,x+frontWidth,midY+halfHeight,front);
    }else{
      positions.push(x-halfWidth,y,z-halfDepth, x+halfWidth,y,z+halfDepth, x+halfWidth,y,z-halfDepth,
        x-halfWidth,y,z-halfDepth, x-halfWidth,y,z+halfDepth, x+halfWidth,y,z+halfDepth);
    }
    uvs.push(...labelQuadUvs(u,v,u2,v2));
  });
  if(!positions.length)return null;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy=4;
  const material = new T.MeshBasicMaterial({map,transparent:true,alphaTest:.32,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false});
  return new T.Mesh(geometry,material);
}
