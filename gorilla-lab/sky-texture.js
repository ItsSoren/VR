import * as T from 'three';

function hash(x,z){
  let n=Math.imul(x,374761393)+Math.imul(z,668265263);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967295;
}
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(min,max,n)=>{
  const t=Math.max(0,Math.min(1,(n-min)/(max-min)));
  return t*t*(3-2*t);
};
function noise(x,z){
  const ix=Math.floor(x),iz=Math.floor(z),u=smooth(0,1,x-ix),v=smooth(0,1,z-iz);
  return mix(mix(hash(ix,iz),hash(ix+1,iz),u),mix(hash(ix,iz+1),hash(ix+1,iz+1),u),v);
}
function clouds(x,z){
  return noise(x,z)*.54+noise(x*2.07+3.4,z*2.07-6.1)*.26
    +noise(x*4.2+9,z*4.2)*.13+noise(x*8.6,z*8.6-13)*.07;
}
// Bake cloud density and self-shadow into the panorama. No ray marching in game.
let baked;
function bakePanoramas(){
  const width=1024,height=512;
  const day=new Uint8Array(width*height*4),sunset=new Uint8Array(day.length),night=new Uint8Array(day.length);
  const angles=Array.from({length:width},(_,x)=>{const a=(x+.5)/width*2*Math.PI-Math.PI;return [Math.cos(a),Math.sin(a)];});
  const sunAngle=-144*Math.PI/180,sunX=Math.cos(sunAngle),sunZ=Math.sin(sunAngle);
  for(let y=0;y<height;y++){
    const elevation=Math.sin((y/(height-1)-.5)*Math.PI),distance=Math.sqrt(Math.max(0,1-elevation*elevation));
    const altitude=Math.max(0,elevation),blend=altitude**.56;
    const dayBase=[mix(208,65,blend),mix(225,132,blend),mix(234,194,blend)];
    const ground=smooth(-.45,0,elevation);
    for(let x=0;x<width;x++){
      const i=4*(x+y*width),[dx,dz]=angles[x];
      let cloud=0,light=0,cirrus=0;
      if(elevation>.012){
        // Broad cloud masses plus a finer layer, with independently warped density.
        const scale=3.1*distance/(elevation+.19);
        const u=dx*scale+3.6,v=dz*scale-8.1;
        const warp=noise(u*.43+19,v*.43-7)-.5;
        const cu=u+warp*.72,cv=v-warp*.46;
        const density=clouds(cu,cv);
        const shade=clouds(cu-.19,cv+.11);
        const thick=smooth(.40,.68,density);
        cloud=smooth(.43,.61,density)*smooth(.012,.125,elevation);
        // Soft illuminated edges, darker thick cloud interiors and blue ambient fill.
        light=Math.max(.28,Math.min(1,.91+(density-shade)*4.8-thick*.57));
        const high=clouds(u*.48+27,v*.92-16);
        cirrus=smooth(.57,.75,high)*.30*smooth(.07,.26,elevation);
      }
      const glow=(Math.max(0,dx*sunX+dz*sunZ)**4)*Math.exp(-altitude*4.2);
      const duskBase=[mix(188+48*glow,56,blend),mix(138+24*glow,80,blend),mix(126,139,blend)];
      const sparkle=elevation>.035&&hash(x+792,y+677)>.9988?90+hash(x+73,y)*145:0;
      const fade=smooth(.035,.24,elevation);
      for(let c=0;c<3;c++){
        const cloudDay=[111+144*light,134+121*light,159+96*light][c];
        const cloudDusk=[126+111*light+18*glow,105+105*light+15*glow,126+80*light][c];
        day[i+c]=Math.round(mix([78,91,103][c],mix(mix(dayBase[c],235,cirrus),cloudDay,cloud),ground));
        sunset[i+c]=Math.round(mix([49,43,60][c],mix(mix(duskBase[c],180,cirrus),cloudDusk,cloud),ground));
        night[i+c]=Math.round(mix([7,10,22][c],[mix(19,3,blend),mix(28,7,blend),mix(52,20,blend)][c],ground)+sparkle*fade*[1,.94,.86][c]);
      }
      day[i+3]=sunset[i+3]=night[i+3]=255;
    }
  }
  return {width,height,day,sunset,night};
}
function panorama(pixels,width,height){
  const tex=new T.DataTexture(pixels,width,height,T.RGBAFormat);
  tex.colorSpace=T.SRGBColorSpace;tex.mapping=T.EquirectangularReflectionMapping;
  tex.wrapS=T.RepeatWrapping;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearFilter;tex.needsUpdate=true;
  return tex;
}
export function createLabSky(){
  baked??=bakePanoramas();
  const {width,height,day,sunset,night}=baked;
  return {day:panorama(day,width,height),sunset:panorama(sunset,width,height),night:panorama(night,width,height)};
}
// Reflection convolution only needs half the panorama's linear resolution.
export function reflectionPanorama(source){
  const {data,width,height}=source.image,w=width/2,h=height/2;
  const pixels=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(2*y*width+2*x)*4,j=(y*w+x)*4;
    for(let c=0;c<4;c++)pixels[j+c]=(data[i+c]+data[i+4+c]+data[i+width*4+c]+data[i+width*4+4+c])/4;
  }
  return panorama(pixels,w,h);
}

 // Blend the entire lower hemisphere to the same sRGB tint used by Three's fog.
 export function horizonFogWeight(elevation){return 1-smooth(.015,.30,elevation);}
 export function fogPanorama(source,color){
   const {width,height}=source.image;
   let pixels;
   if(source.isDataTexture)pixels=new Uint8Array(source.image.data);
   else{
     const c=document.createElement('canvas');c.width=width;c.height=height;
     const ctx=c.getContext('2d');ctx.drawImage(source.image,0,0);pixels=new Uint8Array(ctx.getImageData(0,0,width,height).data);
   }
   const rgb=new T.Color(color).getRGB(new T.Color(),T.SRGBColorSpace);
   const tint=[rgb.r*255,rgb.g*255,rgb.b*255];
   for(let y=0;y<height;y++){
     const latitude=((source.flipY?1-y/(height-1):y/(height-1))-.5)*Math.PI;
     const weight=horizonFogWeight(Math.sin(latitude));
     for(let x=0;x<width;x++)for(let c=0;c<3;c++){
       const i=4*(x+y*width)+c;pixels[i]=Math.round(mix(pixels[i],tint[c],weight));
     }
   }
   const result=panorama(pixels,width,height);result.flipY=source.flipY;return result;
 }
