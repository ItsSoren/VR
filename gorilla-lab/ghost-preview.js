import {MeshBasicMaterial} from 'three';

export function createGhostPreview(){
  const tint=new MeshBasicMaterial({color:'#86c8dd',transparent:true,opacity:.23,depthWrite:false,toneMapped:false});
  const originals=new WeakMap();
  return {
    set(mesh,ghosted){
      if(ghosted&&!originals.has(mesh)){
        originals.set(mesh,mesh.material);
        mesh.material=tint;
      }else if(!ghosted&&originals.has(mesh)){
        mesh.material=originals.get(mesh);
        originals.delete(mesh);
      }
    },
  };
}

export function toggleGhostTargets(targets,ghosts){
  const showOriginal=targets.every(target=>ghosts.has(target));
  for(const target of targets){
    if(showOriginal)ghosts.delete(target);
    else ghosts.add(target);
  }
}
