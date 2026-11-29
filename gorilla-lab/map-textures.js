import * as T from 'three';

// Keep one texture per source and spread the first GPU uploads across frames.
export function createMapTextureCache({onReady,maxSize=Infinity,onOversize}={}){
  const loader=new T.ImageLoader(),entries=new Map(),pending=[],decoded=[];
  let active=0,frame=0;
  function schedule(){
    if(!frame&&(pending.length||decoded.length))frame=requestAnimationFrame(update);
  }
  function update(){
    frame=0;
    let pixels=0,ready=false;
    while(decoded.length&&pixels<512*512){
      const [entry,image]=decoded.shift();
      if(entries.get(entry.source)!==entry)continue;
      entry.texture.image=image;entry.texture.needsUpdate=true;
      pixels+=image.width*image.height;ready=true;
    }
    if(ready)onReady?.();
    while(active<2&&pending.length){
      const entry=pending.shift();
      if(entries.get(entry.source)!==entry)continue;
      active++;
      const finish=image=>{
        active--;
        if(entries.get(entry.source)===entry){
          if(image&&image.width<=maxSize&&image.height<=maxSize)decoded.push([entry,image]);
          else{
            entry.failed=true;
            for(const material of entry.materials){
              if(material.map===entry.texture){material.map=null;material.needsUpdate=true;}
            }
            if(image)onOversize?.();
            onReady?.();
          }
        }
        schedule();
      };
      loader.load(entry.source,finish,undefined,()=>finish());
    }
    if(decoded.length)schedule();
  }
  return {
    acquire(source,material){
      let entry=entries.get(source);
      if(!entry){
        const texture=new T.Texture();
        texture.colorSpace=T.SRGBColorSpace;
        texture.wrapS=texture.wrapT=T.RepeatWrapping;
        entry={source,texture,materials:new Set(),failed:false};
        entries.set(source,entry);pending.push(entry);schedule();
      }
      entry.materials.add(material);
      material.map=entry.failed?null:entry.texture;
      return entry;
    },
    prune(){
      for(const [source,entry] of entries){
        if(entry.materials.size)continue;
        entries.delete(source);entry.texture.dispose();
      }
    },
  };
}
