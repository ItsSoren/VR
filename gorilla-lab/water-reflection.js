import {MathUtils,Matrix4,PlaneGeometry} from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';

export function createWaterReflection(renderer,scene,mirror){
  let reflector,active,lastRender=-Infinity,previousWidth=0;
  const inverse=new Matrix4();
  return (surfaces,position,camera,time,enabled,quality=7)=>{
    let next=null,minDistance=100;
    if(enabled)for(const surface of surfaces){
      const {piece,config,top,sin,cos}=surface.volume;
      if(config.reflection<.20||position.y<top+.025||position.y>top+14)continue;
      const x=position.x-piece.x,z=position.z-piece.z;
      const dx=Math.max(0,Math.abs(x*cos-z*sin)-piece.w*.5);
      const dz=Math.max(0,Math.abs(x*sin+z*cos)-piece.d*.5);
      const distance=dx*dx+dz*dz;
      if(distance<minDistance){minDistance=distance;next=surface;}
    }
    if(next!==active){
      if(active)active.mesh.material.uniforms.sceneReflectionMix.value=0;
      active=next;
      lastRender=-Infinity;
    }
    if(!active)return;
    const uniforms=active.mesh.material.uniforms;
    const nearWater=MathUtils.smoothstep(position.y-active.volume.top,.025,.19);
    if(uniforms.sceneReflection.value)uniforms.sceneReflectionMix.value=.96*nearWater;
    if(time-lastRender<(quality>=8?125:200))return;
    lastRender=time;
    if(!reflector){
      reflector=new Reflector(new PlaneGeometry(1,1),{
        textureWidth:416,textureHeight:256,multisample:0,clipBias:.003,
      });
      reflector.rotation.x=-Math.PI*.5;
    }
    const width=quality>=8?640:quality>=5?480:320;
    if(previousWidth!==width){
      reflector.getRenderTarget().setSize(width,Math.round(width*.6));
      previousWidth=width;
    }
    reflector.position.set(active.volume.piece.x,active.volume.top,active.volume.piece.z);
    reflector.updateMatrixWorld(true);
    camera.updateWorldMatrix(true,false);
    const visibility=surfaces.map(({mesh})=>mesh.visible),mirrorVisible=mirror?.visible;
    const target=renderer.getRenderTarget(),xrEnabled=renderer.xr.enabled;
    const {autoUpdate,needsUpdate}=renderer.shadowMap;
    if(mirror)mirror.visible=false;
    for(const {mesh} of surfaces)mesh.visible=false;
    renderer.shadowMap.needsUpdate=false;
    try{
      reflector.onBeforeRender(renderer,scene,camera);

      uniforms.sceneReflection.value=reflector.getRenderTarget().texture;
      inverse.copy(reflector.matrixWorld).invert();
      uniforms.sceneReflectionMatrix.value.multiplyMatrices(reflector.material.uniforms.textureMatrix.value,inverse);
      uniforms.sceneReflectionMix.value=.96*nearWater;
    }finally{
      renderer.xr.enabled=xrEnabled;
      renderer.shadowMap.autoUpdate=autoUpdate;
      renderer.shadowMap.needsUpdate=needsUpdate;
      renderer.setRenderTarget(target);
      surfaces.forEach(({mesh},index)=>{mesh.visible=visibility[index];});
      if(mirror)mirror.visible=mirrorVisible;
    }
  };
}
