import * as T from 'three';

export function terminalInput(state, key, pageCount, direction = 1) {
  if (!state.active) return false;
  if (key === 'Enter') {
    state.submitted = state.line;
    state.line = '';
    return true;
  }
  if (key === 'Backspace') state.line = state.line.slice(0, -1);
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

  function draw(state, config) {
    const pages = config.pages?.length ? config.pages : ['Accueil'];
    ctx.fillStyle = '#081a1d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#143a37';
    ctx.fillRect(0, 0, canvas.width, 51);
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = '#91f5d2';
    ctx.fillText(state.active ? 'LIAISON  /  EN LIGNE' : 'LIAISON  /  EN VEILLE', 24, 26, 460);
    if (state.active) {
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
      ctx.fillText('Toucher l’écran pour démarrer', 24, 136, 464);
    }
    texture.needsUpdate = true;
  }

  return {draw, dispose() {
    mesh.remove(face);
    face.geometry.dispose();
    face.material.dispose();
    texture.dispose();
  }};
}

const keyNames = {Enter:'↵', Backspace:'⌫', Clear:'C', Space:'ESPACE', ArrowUp:'▲', ArrowDown:'▼', Dial:'↻'};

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
    const key = part.reaction.mode === 'dial' ? 'Dial' : part.reaction.key;
    const label = keyNames[key] || key;
    const column = i % columns, row = Math.floor(i / columns);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffefc0';
    ctx.font = 'bold 36px monospace';
    ctx.fillText(label, (column + .5) * cell, (row + .5) * cell, cell - 6);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const {x,z} = box.getCenter(new T.Vector3());
    const halfWidth = (box.max.x - box.min.x) * .41;
    const halfDepth = (box.max.z - box.min.z) * .41;
    const y = box.max.y + .0013;
    const u = column / columns, u2 = (column + 1) / columns;
    const v = 1 - row / rows, v2 = 1 - (row + 1) / rows;
    positions.push(x-halfWidth,y,z-halfDepth, x+halfWidth,y,z+halfDepth, x+halfWidth,y,z-halfDepth,
      x-halfWidth,y,z-halfDepth, x-halfWidth,y,z+halfDepth, x+halfWidth,y,z+halfDepth);
    uvs.push(u2,v2,u,v2,u,v,u2,v2,u2,v,u,v);
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({map, transparent:true, alphaTest:.2, toneMapped:false});
  return new T.Mesh(geometry,material);
}
