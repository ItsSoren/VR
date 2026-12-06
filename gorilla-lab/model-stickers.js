import * as T from 'three';

export const stickerLimit=4;
export const paintTileSize=256;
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

export function normalizeModelPaint(value){
  if(typeof value?.image!=='string'||value.image.length>imageLimit||!rasterData.test(value.image)
    ||!vector(value.min,3)||!vector(value.size,3)||value.size.some(n=>n<.0001||n>256)
    ||value.min.some(n=>Math.abs(n)>256))return null;
  return {image:value.image,min:[...value.min],size:[...value.size]};
}

export function paintSurfacePoint(point,normal,paint){
  const axes=[Math.abs(normal.x),Math.abs(normal.y),Math.abs(normal.z)];
  const axis=axes[0]>=axes[1]&&axes[0]>=axes[2]?0:axes[1]>=axes[2]?1:2;
  const row=normal.getComponent(axis)<0?0:1;
  const uAxis=axis===0?2:0;
  const vAxis=axis===1?2:1;
  const coordinate=i=>clamp((point.getComponent(i)-paint.min[i])/paint.size[i],0,1);
  const x=axis*paintTileSize,y=row*paintTileSize;
  return {x:x+1+coordinate(uAxis)*(paintTileSize-2),y:y+1+(1-coordinate(vAxis))*(paintTileSize-2),
    clip:[x,y,paintTileSize,paintTileSize]};
}

function stickerBasis(sticker){
  const normal=new T.Vector3(...sticker.normal);
  const up=Math.abs(normal.y)>.92?new T.Vector3(0,0,-1):new T.Vector3(0,1,0);
  const tangent=up.cross(normal).normalize().applyAxisAngle(normal,T.MathUtils.degToRad(sticker.angle));
  const bitangent=new T.Vector3().crossVectors(normal,tangent);
  return {normal,u:tangent.multiplyScalar(1/sticker.size[0]),v:bitangent.multiplyScalar(1/sticker.size[1])};
}

export function stickerPaintPoint(point,normal,sticker,width,height){
  const basis=stickerBasis(sticker);
  const offset=point.clone().sub(new T.Vector3(...sticker.center));
  if(normal.dot(basis.normal)<.2||Math.abs(offset.dot(basis.normal))>=projectionDepth(sticker))return null;
  const u=offset.dot(basis.u)+.5,v=offset.dot(basis.v)+.5;
  return u<0||u>1||v<0||v>1?null:{x:u*width,y:(1-v)*height};
}
const projectionDepth=sticker=>clamp(Math.min(...sticker.size)*.24,.006,.12);

export function addModelStickerCoordinates(geometry){
  geometry.setAttribute('stickerPoint',geometry.attributes.position.clone());
  geometry.setAttribute('stickerNormal',geometry.attributes.normal.clone());
}

export function applyModelStickers(material,stickers=[],paint=null,live=null){
  if((!stickers.length&&!paint)||typeof document==='undefined')return material;
  const previousCompile=material.onBeforeCompile;
  const previousKey=material.customProgramCacheKey();
  const loader=new T.TextureLoader();
  const uniforms={};
  const declarations=[];
  const layers=[];
  const textures=[];
  const loading=[];
  function addImage(name,image,enabled,strength,source,atlas=false){
    const uniform=uniforms[name]={value:null};
    const setup=texture=>{
      texture.colorSpace=T.SRGBColorSpace;
      if(atlas||source){
        texture.generateMipmaps=false;
        texture.minFilter=T.LinearFilter;
      }else texture.anisotropy=4;
      textures.push(texture);
      uniform.value=texture;
    };
    if(source){
      setup(new T.CanvasTexture(source));
      material.userData.livePaintTexture=uniform.value;
      enabled.value=strength;
    }else{
      loading.push(new Promise(resolve=>{
        setup(loader.load(image,()=>{enabled.value=strength;resolve();},undefined,resolve));
      }));
    }
  }
  if(paint){
    const enabled={value:0};
    addImage('uSurfaceInk',paint.image,enabled,1,live?.target==='paint'?live.canvas:null,true);
    uniforms.uSurfaceInkEnabled=enabled;
    uniforms.uSurfaceInkMin={value:new T.Vector3(...paint.min)};
    uniforms.uSurfaceInkSize={value:new T.Vector3(...paint.size)};
    declarations.push('uniform sampler2D uSurfaceInk; uniform float uSurfaceInkEnabled; uniform vec3 uSurfaceInkMin,uSurfaceInkSize;');
    layers.push(`{
      vec3 n=abs(vStickerNormal);
      vec3 p=clamp((vStickerPoint-uSurfaceInkMin)/uSurfaceInkSize,0.,1.);
      float column;
      float row;
      vec2 uv;
      if(n.x>=n.y&&n.x>=n.z){column=0.;row=step(0.,vStickerNormal.x);uv=p.zy;}
      else if(n.y>=n.z){column=1.;row=step(0.,vStickerNormal.y);uv=p.xz;}
      else{column=2.;row=step(0.,vStickerNormal.z);uv=p.xy;}
      vec2 pixel=vec2(column,row)*${paintTileSize}.+1.+vec2(uv.x,1.-uv.y)*${paintTileSize-2}.;
      vec4 ink=texture2D(uSurfaceInk,vec2(pixel.x/${paintTileSize*3}.,1.-pixel.y/${paintTileSize*2}.));
      diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a*uSurfaceInkEnabled);
    }`);
  }
  stickers.forEach((sticker,index)=>{
    const basis=stickerBasis(sticker);
    const enabled={value:0};
    addImage('uStickerImage'+index,sticker.image,enabled,sticker.opacity,
      live?.target===index?live.canvas:null);
    uniforms['uStickerCenter'+index]={value:new T.Vector3(...sticker.center)};
    uniforms['uStickerNormal'+index]={value:basis.normal};
    uniforms['uStickerU'+index]={value:basis.u};
    uniforms['uStickerV'+index]={value:basis.v};
    uniforms['uStickerFade'+index]={value:projectionDepth(sticker)};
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
  material.customProgramCacheKey=()=>previousKey+'|surface-ink-'+Boolean(paint)+'|stickers-'+stickers.length;
  material.addEventListener('dispose',()=>textures.forEach(texture=>texture.dispose()));
  material.userData.stickersReady=Promise.all(loading);
  return material;
}

export async function readStickerSource(file){
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext('2d',{willReadFrequently:true}).drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{bitmap.close();}
}

export function previewStickerImage(source,preview,keyColor,tolerance){
  preview.width=source.width;preview.height=source.height;
  const context=preview.getContext('2d',{willReadFrequently:true});
  context.drawImage(source,0,0);
  if(!keyColor)return;
  const key=[1,3,5].map(offset=>parseInt(keyColor.slice(offset,offset+2),16));
  const pixels=context.getImageData(0,0,preview.width,preview.height);
  const cutoff=tolerance*2.55;
  for(let offset=0;offset<pixels.data.length;offset+=4){
    const distance=Math.hypot(pixels.data[offset]-key[0],pixels.data[offset+1]-key[1],pixels.data[offset+2]-key[2])/Math.sqrt(3);
    pixels.data[offset+3]*=clamp((distance-cutoff)/12,0,1);
  }
  context.putImageData(pixels,0,0);
}

export function encodeModelInk(canvas,maxBytes=imageLimit){
  const png=canvas.toDataURL('image/png');
  const image=png.length<=maxBytes?png:canvas.toDataURL('image/webp',.88);
  if(image.length>maxBytes||!rasterData.test(image))throw Error('Image trop détaillée pour être enregistrée.');
  return image;
}
