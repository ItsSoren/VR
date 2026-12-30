import * as T from 'three';
import {detectImageAlpha,applyTextureAlpha} from './texture-alpha.js';

// Keep one texture per source and spread the first GPU uploads across frames.
export function createMapTextureCache({onReady,maxSize=Infinity,onOversize,eager=false,parallel=()=>8,anisotropy=()=>1}={}){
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
      if(entries.get(entry.key)!==entry)continue;
      entry.texture.image=image;entry.texture.needsUpdate=true;entry.ready=true;
      if(entry.channel==='map'){
        entry.alphaMode=detectImageAlpha(image);
        if(entry.alphaMode!=='opaque')for(const material of entry.materials)applyTextureAlpha(material,entry.alphaMode,T.DoubleSide);
      }
      pixels+=image.width*image.height;ready=true;
    }
    if(ready)onReady?.();
    pump();
    if(decoded.length)schedule();
  }
  function pump(){
    while(active<(eager?parallel():2)&&pending.length){
      const entry=pending.shift();
      if(entries.get(entry.key)!==entry)continue;
      active++;
      const finish=image=>{
        active--;
        if(entries.get(entry.key)===entry){
          if(image&&image.width<=maxSize&&image.height<=maxSize){
            if(eager){
              entry.texture.image=image;entry.texture.needsUpdate=true;entry.ready=true;
              if(entry.channel==='map'){
                entry.alphaMode=detectImageAlpha(image);
                if(entry.alphaMode!=='opaque')for(const material of entry.materials)applyTextureAlpha(material,entry.alphaMode,T.DoubleSide);
              }
              onReady?.();
            }else decoded.push([entry,image]);
          }
          else{
            entry.failed=true;
            for(const material of entry.materials){
              if(material[entry.channel]===entry.texture){material[entry.channel]=null;material.needsUpdate=true;}
            }
            if(image)onOversize?.();
            onReady?.();
          }
        }
        if(eager)queueMicrotask(pump);else schedule();
      };
      loader.load(entry.source,finish,undefined,()=>finish());
    }
  }
  return {
    acquire(source,material,channel='map'){
      const key=channel+':'+source;
      let entry=entries.get(key);
      if(!entry){
        const texture=new T.Texture();
        texture.colorSpace=channel==='normalMap'?T.NoColorSpace:T.SRGBColorSpace;
        texture.wrapS=texture.wrapT=T.RepeatWrapping;
        texture.anisotropy=anisotropy();
        entry={source,key,channel,texture,materials:new Set(),failed:false};
        entries.set(key,entry);pending.push(entry);
        if(eager)queueMicrotask(pump);else schedule();
      }
      entry.materials.add(material);
      material[channel]=entry.failed?null:entry.texture;
      if(channel==='map'&&entry.alphaMode&&entry.alphaMode!=='opaque')applyTextureAlpha(material,entry.alphaMode,T.DoubleSide);
      return entry;
    },
    status(){
      let images=0,pending=0,failed=0;
      for(const entry of entries.values()){
        if(!entry.materials.size)continue;
        images++;
        if(entry.failed)failed++;
        else if(!entry.ready)pending++;
      }
      return {images,pending,failed};
    },
    refreshFiltering(){
      const level=anisotropy();
      for(const {texture,ready} of entries.values()){
        if(texture.anisotropy===level)continue;
        texture.anisotropy=level;
        if(ready)texture.needsUpdate=true;
      }
    },
    prune(){
      for(const [source,entry] of entries){
        if(entry.materials.size)continue;
        entries.delete(source);entry.texture.dispose();
      }
    },
  };
}
