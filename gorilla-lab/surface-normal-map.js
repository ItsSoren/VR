export function heightToNormalMap(pixels,width,height,strength=3){
  const normal=new Uint8ClampedArray(width*height*4);
  const sample=(x,y)=>{
    const index=((y+height)%height*width+(x+width)%width)*4;
    return (.2126*pixels[index]+.7152*pixels[index+1]+.0722*pixels[index+2])/255;
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dx=(sample(x-1,y)-sample(x+1,y))*strength;
    const dy=(sample(x,y+1)-sample(x,y-1))*strength;
    const length=Math.hypot(dx,dy,1),offset=(y*width+x)*4;
    normal[offset]=(dx/length*.5+.5)*255;
    normal[offset+1]=(dy/length*.5+.5)*255;
    normal[offset+2]=(1/length*.5+.5)*255;
    normal[offset+3]=255;
  }
  return normal;
}

export async function surfaceNormalImage(file,fromHeight){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choisis un PNG, JPG ou WebP.');
  const bitmap=await createImageBitmap(file,{colorSpaceConversion:'none'});
  const canvas=document.createElement('canvas'),scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:fromHeight});
  try{context.drawImage(bitmap,0,0,canvas.width,canvas.height);}finally{bitmap.close();}
  if(fromHeight){
    const {width,height}=canvas;
    const image=context.getImageData(0,0,width,height);
    image.data.set(heightToNormalMap(image.data,width,height));
    context.putImageData(image,0,0);
  }
  const source=canvas.toDataURL('image/png');
  if(source.length>1_000_000)throw Error('La carte de normales dépasse 1 Mo.');
  return source;
}
