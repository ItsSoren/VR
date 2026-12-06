import {Vector3} from 'three';
import {encodeModelInk,paintSurfacePoint,paintTileSize,stickerPaintPoint} from './model-stickers.js';

export function createModelPaintTool({canvas,controls,part,mesh,pick,preview,render,commit}){
  let active=null,stroke=null,request=0,frame=0;

  function stop(refresh=true){
    request++;
    const hadPreview=Boolean(active);
    if(stroke&&canvas.hasPointerCapture(stroke.id))canvas.releasePointerCapture(stroke.id);
    active=stroke=null;
    delete canvas.dataset.painting;
    controls.panel.hidden=true;
    controls.status.textContent='';
    if(refresh&&hadPreview)preview();
  }

  async function start(target){
    stop();
    const id=request,selected=part(),object=mesh();
    if(!selected||!object?.visible||object.userData.ghosted||selected.zone==='trigger')return;
    const sticker=target==='paint'?null:selected.stickers?.[target];
    const existing=target==='paint'?selected.paint:sticker;
    if(target!=='paint'&&!sticker)return;
    const buffer=document.createElement('canvas');
    const context=buffer.getContext('2d',{willReadFrequently:true});
    const geometry=object.geometry;
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    const bounds=geometry.boundingBox;
    const settings=selected.paint??{
      min:bounds.min.toArray(),
      size:bounds.getSize(new Vector3()).toArray().map(value=>Math.max(value,.0001)),
    };
    controls.panel.hidden=false;
    controls.status.textContent='Préparation du pinceau…';
    try{
      let image=null;
      if(existing?.image){
        image=new Image();image.src=existing.image;
        await image.decode();
      }
      if(request!==id||selected!==part())return;
      const ratio=image?Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight)):1;
      buffer.width=target==='paint'?paintTileSize*3:Math.max(1,Math.round(image.naturalWidth*ratio));
      buffer.height=target==='paint'?paintTileSize*2:Math.max(1,Math.round(image.naturalHeight*ratio));
      if(image)context.drawImage(image,0,0,buffer.width,buffer.height);
      active={part:selected,target,canvas:buffer,context,settings,sticker};
      canvas.dataset.painting='';
      controls.status.textContent=sticker?'Peinture sur « '+sticker.name+' ».':'Peinture sur « '+selected.name+' ».';
      preview();
    }catch{
      if(request===id)controls.status.textContent='Impossible de préparer cette image.';
    }
  }

  function dab(x,y){
    const hit=pick({clientX:x,clientY:y});
    if(!hit?.face||hit.object!==mesh())return false;
    const point=hit.object.worldToLocal(hit.point.clone());
    const normal=hit.normal??hit.face.normal;
    const texel=active.sticker?stickerPaintPoint(point,normal,active.sticker,active.canvas.width,active.canvas.height)
      :paintSurfacePoint(point,normal,active.settings);
    if(!texel)return false;
    const {context}=active;
    const radius=stroke.size*.5;
    context.save();
    if(texel.clip){
      context.beginPath();
      context.rect(...texel.clip);
      context.clip();
    }
    context.globalCompositeOperation=stroke.erase?'destination-out':'source-over';
    const pigment=stroke.erase?'#000000':stroke.color;
    const gradient=context.createRadialGradient(texel.x,texel.y,radius*.55,texel.x,texel.y,radius);
    gradient.addColorStop(0,pigment);
    gradient.addColorStop(1,pigment+'00');
    context.fillStyle=gradient;
    context.fillRect(texel.x-radius,texel.y-radius,2*radius,2*radius);
    context.restore();
    return true;
  }
  function showPaint(){
    const texture=mesh()?.material.userData.livePaintTexture;
    if(texture)texture.needsUpdate=true;
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;
      render();
    });
  }
  function down(event){
    if(!active||event.button!==0||stroke)return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const x=event.clientX,y=event.clientY;
    stroke={id:event.pointerId,x,y,color:controls.color.value,size:Number(controls.size.value),
      erase:controls.brush.value==='erase',before:active.context.getImageData(0,0,active.canvas.width,active.canvas.height)};
    stroke.changed=dab(x,y);
    canvas.setPointerCapture(event.pointerId);
    if(stroke.changed)showPaint();
  }
  function move(event){
    if(stroke?.id!==event.pointerId)return;
    event.stopImmediatePropagation();
    const x=event.clientX,y=event.clientY,dx=x-stroke.x,dy=y-stroke.y;
    const steps=Math.min(100,Math.ceil(Math.hypot(dx,dy)/3));
    let changed=false;
    for(let i=1;i<=steps;i++)changed=dab(stroke.x+dx*i/steps,stroke.y+dy*i/steps)||changed;
    stroke.x=x;stroke.y=y;
    if(changed){stroke.changed=true;showPaint();}
  }
  function end(event){
    if(stroke?.id!==event.pointerId)return;
    event.stopImmediatePropagation();
    const finished=stroke;
    stroke=null;
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    if(!finished.changed)return;
    try{
      if(event.type==='pointerup'){
        commit(active,encodeModelInk(active.canvas));
        return;
      }
    }catch(error){controls.status.textContent=error.message;}
    active.context.putImageData(finished.before,0,0);
    showPaint();
  }

  canvas.addEventListener('pointerdown',down,true);
  canvas.addEventListener('pointermove',move,true);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,end,true);
  controls.done.onclick=()=>stop();
  return {start,stop,get active(){return active;}};
}
