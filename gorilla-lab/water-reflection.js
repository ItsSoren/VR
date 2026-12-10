import {Color,MathUtils,Matrix4,Vector3,Quaternion,PlaneGeometry,CubeCamera,WebGLCubeRenderTarget,PMREMGenerator} from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';

export function waterReflectionProfile(quality=7){
  const q=Math.max(1,Math.min(10,Math.round(Number.isFinite(quality)?quality:7)));
  // Calibrated so 4/10 matches the 320px soft baseline, scaling up to crisp 960px at 10/10.
  const widths=[128,176,240,320,400,480,576,680,800,960];
  const blurs=[1.55,1.30,1.08,.90,.72,.56,.40,.26,.14,.05];
  const intervals=[45,38,33,28,24,20,18,16,16,16];
  return {quality:q,width:widths[q-1],height:Math.round(widths[q-1]*.6),blur:blurs[q-1],interval:intervals[q-1]};
}

export function createWaterReflection(renderer,scene,mirror){
  let reflector,active,lastRender=-Infinity,previousWidth=0;
  const inverse=new Matrix4(),clearColor=new Color();
  const capturedPosition=new Vector3(),capturedRotation=new Quaternion(),currentPosition=new Vector3(),currentRotation=new Quaternion();
  let probeOwner=null,probeTarget=null,probeAttempt=null,activeSince=0,probeEnvironment=null;
  function discardProbe(){
    if(probeOwner)delete probeOwner.mesh.userData.bakedReflection;
    probeTarget?.dispose();probeOwner=probeTarget=null;
  }
  function bakeProbe(surface,surfaces){
    // Never issue extra render passes while WebXR presents. This single
    // low-resolution capture is reused as an ordinary environment lookup.
    if(renderer.xr.isPresenting)return;
    const previous=renderer.getRenderTarget(),xr=renderer.xr.enabled;
    const {autoUpdate,needsUpdate}=renderer.shadowMap;
    const visibility=surfaces.map(({mesh})=>mesh.visible),mirrorVisible=mirror?.visible;
    let cube,generator,target;
    try{
      cube=new WebGLCubeRenderTarget(64);
      const probeCamera=new CubeCamera(.12,90,cube);
      const {piece,top}=surface.volume;
      probeCamera.position.set(piece.x,top+.25,piece.z);
      for(const {mesh} of surfaces)mesh.visible=false;
      if(mirror)mirror.visible=false;
      renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=false;
      probeCamera.update(renderer,scene);
      generator=new PMREMGenerator(renderer);
      target=generator.fromCubemap(cube.texture);
      discardProbe();probeOwner=surface;probeTarget=target;
      probeEnvironment=scene.environment;
      surface.mesh.userData.bakedReflection=target.texture;
    }catch(error){target?.dispose();console.warn('Water probe unavailable',error);}
    finally{
      generator?.dispose();cube?.dispose();
      renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=autoUpdate;renderer.shadowMap.needsUpdate=needsUpdate;
      renderer.setRenderTarget(previous);
      surfaces.forEach(({mesh},i)=>{mesh.visible=visibility[i];});
      if(mirror)mirror.visible=mirrorVisible;
    }
  }
  return (surfaces,position,camera,time,enabled,quality=7)=>{
    if(probeOwner&&(!surfaces.includes(probeOwner)||probeEnvironment!==scene.environment)){discardProbe();probeAttempt=null;}
    if(probeAttempt&&!surfaces.includes(probeAttempt))probeAttempt=null;
    let next=null,minDistance=100;
    const allowPlanar=Boolean(enabled)&&!renderer.xr?.isPresenting;
    if(allowPlanar)for(const surface of surfaces){
      const {piece,config,top,sin,cos}=surface.volume;
      if(config.reflection<.20||position.y<top+.025||position.y>top+14)continue;
      const x=position.x-piece.x,z=position.z-piece.z;
      const dx=Math.max(0,Math.abs(x*cos-z*sin)-piece.w*.5);
      const dz=Math.max(0,Math.abs(x*sin+z*cos)-piece.d*.5);
      const distance=dx*dx+dz*dz;
      if(distance<minDistance){minDistance=distance;next=surface;}
    }
    if(next!==active){
      if(active){
        const old=active.mesh.material.uniforms;
        old.sceneReflectionMix.value=0;old.sceneReflection.value=null;
      }
      active=next;activeSince=time;
      lastRender=-Infinity;
    }
    if(!active)return;
    if(!renderer.xr.isPresenting&&quality>=5&&active.volume.config.localReflection&&!probeOwner&&probeAttempt!==active&&time-activeSince>850){
      probeAttempt=active;bakeProbe(active,surfaces);
    }
    const uniforms=active.mesh.material.uniforms;
    const profile=waterReflectionProfile(quality);
    if(uniforms.sceneReflectionBlur)uniforms.sceneReflectionBlur.value=profile.blur;
    const nearWater=MathUtils.smoothstep(position.y-active.volume.top,.025,.19);
    if(uniforms.sceneReflection.value){
      camera.getWorldPosition(currentPosition);camera.getWorldQuaternion(currentRotation);
      const movement=capturedPosition.distanceTo(currentPosition);
      const rotation=capturedRotation.angleTo(currentRotation);
      // Reprojection breaks down on sudden jumps (>0.95m) or fast snaps. Keep
      // planar reflections steady during normal walking and head turns.
      const confidence=(1-MathUtils.smoothstep(movement,.45,1.2))*(1-MathUtils.smoothstep(rotation,.35,1.3));
      uniforms.sceneReflectionMix.value=.92*nearWater*confidence;
    }
    if(time-lastRender<profile.interval)return;
    lastRender=time;
    if(!reflector){
      reflector=new Reflector(new PlaneGeometry(1,1),{
        textureWidth:profile.width,textureHeight:profile.height,multisample:0,clipBias:.003,
      });
      reflector.rotation.x=-Math.PI*.5;
      previousWidth=profile.width;
    }
    const width=profile.width;
    if(previousWidth!==width){
      reflector.getRenderTarget().setSize(width,profile.height);
      previousWidth=width;
    }
    reflector.position.set(active.volume.piece.x,active.volume.top,active.volume.piece.z);
    reflector.updateMatrixWorld(true);
    camera.updateWorldMatrix(true,false);
    camera.getWorldPosition(currentPosition);
    if(currentPosition.y<=active.volume.top){
      uniforms.sceneReflectionMix.value=0;
      return;
    }
    const visibility=surfaces.map(({mesh})=>mesh.visible),mirrorVisible=mirror?.visible;
    const target=renderer.getRenderTarget(),xrEnabled=renderer.xr.enabled;
    const background=scene.background,clearAlpha=renderer.getClearAlpha(),sunDisk=scene.userData.labSunDisk,sunVisible=sunDisk?.visible;
    renderer.getClearColor(clearColor);
    const {autoUpdate,needsUpdate}=renderer.shadowMap;
    if(mirror)mirror.visible=false;
    for(const {mesh} of surfaces)mesh.visible=false;
    renderer.shadowMap.needsUpdate=false;
    try{
      scene.background=null;renderer.setClearColor(0x000000,0);if(sunDisk)sunDisk.visible=false;
      reflector.onBeforeRender(renderer,scene,camera);

      uniforms.sceneReflection.value=reflector.getRenderTarget().texture;
      inverse.copy(reflector.matrixWorld).invert();
      uniforms.sceneReflectionMatrix.value.multiplyMatrices(reflector.material.uniforms.textureMatrix.value,inverse);
      camera.getWorldPosition(capturedPosition);camera.getWorldQuaternion(capturedRotation);
      uniforms.sceneReflectionMix.value=.96*nearWater;
    }finally{
      scene.background=background;renderer.setClearColor(clearColor,clearAlpha);if(sunDisk)sunDisk.visible=sunVisible;
      renderer.xr.enabled=xrEnabled;
      renderer.shadowMap.autoUpdate=autoUpdate;
      renderer.shadowMap.needsUpdate=needsUpdate;
      renderer.setRenderTarget(target);
      surfaces.forEach(({mesh},index)=>{mesh.visible=visibility[index];});
      if(mirror)mirror.visible=mirrorVisible;
    }
  };
}
