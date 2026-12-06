import * as T from 'three';

export const stickerLimit=4;
const imageLimit=400000;
const clamp=T.MathUtils.clamp;
const rasterData=/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const vector=(value,length)=>Array.isArray(value)&&value.length===length&&value.every(Number.isFinite);

export function normalizeModelStickers(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,stickerLimit).flatMap(sticker=>{
    if(typeof sticker?.image!=='string'||sticker.image.length>imageLimit||!rasterData.test(sticker.image)
      ||!vector(sticker.center,3)||!vector(sticker.normal,3)||!vector(sticker.size,2))return [];
    const normal=new T.Vector3(...sticker.normal);
    if(!(normal.lengthSq()>.001&&normal.lengthSq()<100))return [];
    return [{
      name:typeof sticker.name==='string'?sticker.name.trim().slice(0,60)||'Sticker':'Sticker',
      image:sticker.image,
      center:sticker.center.map(value=>clamp(value,-128,128)),
      normal:normal.normalize().toArray(),
      size:sticker.size.map(value=>clamp(value,.005,128)),
      angle:Number.isFinite(sticker.angle)?clamp(sticker.angle,-180,180):0,
      opacity:Number.isFinite(sticker.opacity)?clamp(sticker.opacity,0,1):1,
    }];
  });
}

export function addModelStickerCoordinates(geometry){
  geometry.setAttribute('stickerPoint',geometry.attributes.position.clone());
  geometry.setAttribute('stickerNormal',geometry.attributes.normal.clone());
}

export function applyModelStickers(material,stickers){
  if(!stickers?.length||typeof document==='undefined')return material;
  const previousCompile=material.onBeforeCompile;
  const previousKey=material.customProgramCacheKey();
  const loader=new T.TextureLoader();
  const uniforms={};
  const declarations=[];
  const layers=[];
  const textures=[];
  const loading=[];
  stickers.forEach((sticker,index)=>{
    const normal=new T.Vector3(...sticker.normal);
    const up=Math.abs(normal.y)>.92?new T.Vector3(0,0,-1):new T.Vector3(0,1,0);
    const tangent=up.cross(normal).normalize().applyAxisAngle(normal,T.MathUtils.degToRad(sticker.angle));
    const bitangent=new T.Vector3().crossVectors(normal,tangent);
    const enabled={value:0};
    loading.push(new Promise(resolve=>{
      const texture=loader.load(sticker.image,()=>{enabled.value=sticker.opacity;resolve();},undefined,resolve);
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=4;
      textures.push(texture);
      uniforms['uStickerImage'+index]={value:texture};
    }));
    uniforms['uStickerCenter'+index]={value:new T.Vector3(...sticker.center)};
    uniforms['uStickerNormal'+index]={value:normal};
    uniforms['uStickerU'+index]={value:tangent.multiplyScalar(1/sticker.size[0])};
    uniforms['uStickerV'+index]={value:bitangent.multiplyScalar(1/sticker.size[1])};
    uniforms['uStickerFade'+index]={value:clamp(Math.min(...sticker.size)*.24,.006,.12)};
    uniforms['uStickerOpacity'+index]=enabled;

    declarations.push('uniform sampler2D uStickerImage'+index+'; uniform vec3 uStickerCenter'+index+',uStickerNormal'+index+',uStickerU'+index+',uStickerV'+index+'; uniform float uStickerFade'+index+'; uniform float uStickerOpacity'+index+';');
    layers.push(`{
      vec3 offset=vStickerPoint-uStickerCenter${index};
      vec2 uv=vec2(dot(offset,uStickerU${index}),dot(offset,uStickerV${index}))+.5;
      float margin=.5-max(abs(uv.x-.5),abs(uv.y-.5));
      float coverage=smoothstep(0.,max(fwidth(margin),.0001),margin);
      float depth=uStickerFade${index};
      coverage*=1.-smoothstep(depth*.5,depth,abs(dot(offset,uStickerNormal${index})));
      coverage*=smoothstep(.2,.65,dot(normalize(vStickerNormal),uStickerNormal${index}));
      vec4 sticker=texture2D(uStickerImage${index},clamp(uv,0.,1.));
      diffuseColor.rgb=mix(diffuseColor.rgb,sticker.rgb,sticker.a*coverage*uStickerOpacity${index});
    }`);
  });
  const varyings='varying vec3 vStickerPoint; varying vec3 vStickerNormal;\n';
  material.onBeforeCompile=function(shader,renderer){
    previousCompile.call(this,shader,renderer);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=varyings+'attribute vec3 stickerPoint; attribute vec3 stickerNormal;\n'
      +shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvStickerPoint=stickerPoint; vStickerNormal=stickerNormal;');
    shader.fragmentShader=varyings+declarations.join('\n')+'\n'
      +shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+layers.join('\n'));
  };
  material.customProgramCacheKey=()=>previousKey+'|stickers-'+stickers.length;
  material.addEventListener('dispose',()=>textures.forEach(texture=>texture.dispose()));
  material.userData.stickersReady=Promise.all(loading);
  return material;
}

export async function readStickerImage(file,keyColor=null,tolerance=15){
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d',{willReadFrequently:Boolean(keyColor)});
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    if(keyColor){
      const key=[1,3,5].map(offset=>parseInt(keyColor.slice(offset,offset+2),16));
      const pixels=context.getImageData(0,0,canvas.width,canvas.height);
      const cutoff=tolerance*2.55;
      for(let offset=0;offset<pixels.data.length;offset+=4){
        const distance=Math.hypot(pixels.data[offset]-key[0],pixels.data[offset+1]-key[1],pixels.data[offset+2]-key[2])/Math.sqrt(3);
        pixels.data[offset+3]*=clamp((distance-cutoff)/12,0,1);
      }
      context.putImageData(pixels,0,0);
    }
    const png=canvas.toDataURL('image/png');
    const image=png.length<=imageLimit?png:canvas.toDataURL('image/webp',.88);
    if(image.length>imageLimit||!rasterData.test(image))throw Error('Image trop détaillée. Essaie une image plus petite.');
    return {image,aspect:bitmap.width/bitmap.height};
  }finally{bitmap.close();}
}
