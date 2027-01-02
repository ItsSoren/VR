
import * as T from 'three';
import {boxCollider} from './physics.js';
import {tiledBox,archGeometry,stairsGeometry,vaultGeometry} from './texture-geometry.js';
import {environmentPreset} from './map-environment.js';
import {createLabSky,reflectionPanorama,fogPanorama} from './sky-texture.js';
import {labBounds,labFloors,labMaterialSample,labProbe,labStructures,labZones,labHillSeed} from './lab-layout.js';

function canvasTexture(w,h,paint) {
  const c=document.createElement('canvas');c.width=w;c.height=h;
  paint(c.getContext('2d'),w,h);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  return map;
}
// L’arène garde ensemble les maillages, les volumes de collision et les ressources de rendu.
export function buildArena(scene,renderer) {
  const {day:sky,sunset,night:nightSky}=createLabSky();
  const panoramas=[sky,sunset,nightSky],backgroundColor=new T.Color(),fog=new T.Fog('#a6d4ea',55,135);
  // The solar disk and its optical halo share one sprite and one texture.
  const diskTexture=canvasTexture(128,128,(ctx,w)=>{
    const g=ctx.createRadialGradient(w/2,w/2,0,w/2,w/2,w*.5);
    g.addColorStop(0,'#fff');g.addColorStop(.083,'#fff');
    g.addColorStop(.095,'rgba(255,255,255,.48)');
    g.addColorStop(.22,'rgba(255,255,255,.24)');
    g.addColorStop(.5,'rgba(255,255,255,.075)');
    g.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=g;ctx.fillRect(0,0,w,w);
  });
  const haloAmount={value:1};
  const disk=new T.Sprite(new T.SpriteMaterial({map:diskTexture,transparent:true,alphaTest:.002,depthWrite:false,fog:false}));
  disk.material.onBeforeCompile=shader=>{
    shader.uniforms.uHaloAmount=haloAmount;
    shader.fragmentShader='uniform float uHaloAmount;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      diffuseColor.a=mix(clamp(diffuseColor.a*uHaloAmount,0.,1.),diffuseColor.a,smoothstep(.6,.95,diffuseColor.a));`);
  };
  disk.material.customProgramCacheKey=()=> 'lab-solar-halo-v1';
  scene.add(disk);scene.userData.labSunDisk=disk;
  // Prepare the three cheap reflection atlases before XR; switching weather
  // must never trigger an offscreen convolution inside an immersive frame.
  const pmrem=new T.PMREMGenerator(renderer);
  const reflections=panoramas.map(panorama=>{
    const small=reflectionPanorama(panorama),target=pmrem.fromEquirectangular(small);small.dispose();return target;
  });
  pmrem.dispose();
  let importedReflection=null,reflectionSource=null;
  scene.environment=reflections[0].texture;
  const labSun={direction:new T.Vector3(),color:new T.Color(),power:0};
  scene.userData.labSun=labSun;
  const ambient=new T.HemisphereLight('#daeaff','#88724c',2.25);
  const sun=new T.DirectionalLight('#fff0d0',3);
  sun.position.set(-14,25,-16);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-25,right:25,top:25,bottom:-25,near:1,far:72});
  sun.shadow.bias=-.00025;
  sun.shadow.normalBias=.014;
  scene.add(ambient,sun,sun.target);
  const lightOffset=new T.Vector3();

  let mood=0,environment=null,skyQuality=true,source=null,importedSky=null,skyLoading=false;
  let baseReflection=0,skyRequest=0;
  const direction=new T.Vector3();
  let clearBackground=null,hazeBackground=null,hazeSource=null,hazeTint=null;
  let tinted=null,tintSource=null,tintColor=null,pixelSky=null,pixelSource=null,retro=false,lastShadowLevel=0;
  function tintPanorama(panorama,color){
    if(color==='#ffffff')return panorama;
    if(panorama===tintSource&&color===tintColor)return tinted;
    const image=panorama.image;
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext('2d');
    if(panorama.isDataTexture)context.putImageData(new ImageData(new Uint8ClampedArray(image.data),image.width,image.height),0,0);
    else context.drawImage(image,0,0);
    context.globalCompositeOperation='multiply';
    context.fillStyle=color;
    context.fillRect(0,0,canvas.width,canvas.height);
    tinted?.dispose();
    tinted=new T.CanvasTexture(canvas);
    tinted.mapping=T.EquirectangularReflectionMapping;
    tinted.colorSpace=T.SRGBColorSpace;
    tinted.flipY=panorama.flipY;
    tintSource=panorama;tintColor=color;
    return tinted;
  }
  function pixelateSky(panorama){
    if(pixelSource===panorama)return pixelSky;
    pixelSky?.dispose();
    const tiny=document.createElement('canvas'),expanded=document.createElement('canvas');
    tiny.width=384;tiny.height=192;expanded.width=1536;expanded.height=768;
    tiny.getContext('2d').drawImage(panorama.image,0,0,tiny.width,tiny.height);
    const ctx=expanded.getContext('2d');
    ctx.imageSmoothingEnabled=false;ctx.drawImage(tiny,0,0,expanded.width,expanded.height);
    pixelSky=new T.CanvasTexture(expanded);
    pixelSky.mapping=T.EquirectangularReflectionMapping;pixelSky.colorSpace=T.SRGBColorSpace;pixelSky.flipY=panorama.flipY;
    pixelSource=panorama;return pixelSky;
  }
  function updateShadowRange(light){
    const extent=light.shadowRange?Math.max(13,light.shadowRange):13+lastShadowLevel*1.2;
    const distance=Math.max(33,extent*1.4);
    lightOffset.copy(direction).multiplyScalar(distance);
    Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,far:Math.max(72,distance+extent*1.5)});
    sun.shadow.camera.updateProjectionMatrix();
  }
  function backgroundForFog(enabled){
    const light=environment??environmentPreset(mood);
    if(!enabled||!clearBackground)return clearBackground;
    if(clearBackground.isColor)return new T.Color(light.fogColor);
    if(hazeSource!==clearBackground||hazeTint!==light.fogColor){
      hazeBackground?.dispose();hazeBackground=fogPanorama(clearBackground,light.fogColor);
      hazeSource=clearBackground;hazeTint=light.fogColor;
    }
    return hazeBackground;
  }
  function setTimeOfDay(index){
    mood=[0,1,2].includes(index)?index:0;
    const light=environment??environmentPreset(mood);
    const azimuth=T.MathUtils.degToRad(light.azimuth),elevation=T.MathUtils.degToRad(light.elevation);
    direction.set(Math.cos(azimuth)*Math.cos(elevation),Math.sin(elevation),Math.sin(azimuth)*Math.cos(elevation));
    updateShadowRange(light);
    ambient.color.set(light.ambientColor);
    ambient.groundColor.set(light.groundColor);
    ambient.intensity=light.ambientPower;
    sun.color.set(light.sunColor);
    sun.intensity=light.sunPower;
    sun.position.copy(sun.target.position).add(lightOffset);
    disk.material.color.set(light.sunColor).multiplyScalar(light.sunRadiance??Math.max(1,light.sunPower*2.5));
    disk.visible=light.sunPower>0&&light.elevation>0;
    haloAmount.value=light.sunHalo;
    labSun.direction.copy(direction);labSun.color.set(light.sunColor);labSun.power=light.sunPower;
    const panorama=light.sky==='image'&&importedSky?importedSky:panoramas[light.preset];
    const colored=tintPanorama(panorama,light.skyTint);
    clearBackground=light.sky==='color'||!skyQuality?backgroundColor.set(light.skyColor):retro&&!colored.isDataTexture?pixelateSky(colored):colored;
    scene.background=backgroundForFog(light.fog);
    scene.backgroundRotation.y=T.MathUtils.degToRad(light.rotation);
    scene.environmentRotation.y=scene.backgroundRotation.y;
    // A custom panorama receives its own atlas outside XR. Built-in skies
    // always have a matching atlas ready, including when in VR.
    const custom=light.sky==='image'&&importedSky?colored:light.sky!=='color'&&colored!==panorama?colored:null;
    if(custom&&custom!==reflectionSource&&!renderer.xr.isPresenting){
      const generator=new T.PMREMGenerator(renderer);
      const old=importedReflection;
      try{
        const reduced=canvasTexture(512,256,(ctx,w,h)=>ctx.drawImage(custom.image,0,0,w,h));
        reduced.mapping=T.EquirectangularReflectionMapping;reduced.flipY=custom.flipY;
        try{importedReflection=generator.fromEquirectangular(reduced);reflectionSource=custom;old?.dispose();}
        finally{reduced.dispose();}
      }
      finally{generator.dispose();}
    }
    scene.environment=custom&&custom===reflectionSource?importedReflection.texture:reflections[light.preset].texture;
    if(!custom&&importedReflection){importedReflection.dispose();importedReflection=null;reflectionSource=null;}
    fog.color.set(light.fogColor);
    fog.near=light.fogNear;
    fog.far=light.fogFar;
    scene.fog=light.fog?fog:null;
    scene.environmentIntensity=baseReflection*light.environmentStrength*(light.sky==='color'?.48:1);
  }
  function setEnvironment(value,onReady=()=>{}){
    environment=value;
    const image=value?.sky==='image'?value.skyImage:null;
    if(source!==image){
      source=image;
      const request=++skyRequest;
      importedSky?.dispose();importedSky=null;skyLoading=Boolean(image);
      if(image)new T.TextureLoader().load(image,texture=>{
        if(skyRequest!==request){texture.dispose();return;}
        texture.colorSpace=T.SRGBColorSpace;texture.mapping=T.EquirectangularReflectionMapping;
        importedSky=texture;skyLoading=false;setTimeOfDay(mood);onReady();
      },undefined,()=>{if(request===skyRequest){skyLoading=false;onReady();}});
    }
    setTimeOfDay(mood);
  }
  function centerSky(point,far=210){
    const light=environment??environmentPreset(mood),distance=far*.96;
    const size=2*distance*Math.tan(T.MathUtils.degToRad(light.sunDiameter/2));
    disk.position.copy(point).addScaledVector(direction,distance);
    disk.scale.setScalar(size*12);
  }
  // Centre la zone d’ombres près du joueur par pas de quatre mètres pour stabiliser la projection.
  function centerShadows(point){
    if(!sun.castShadow)return;
    const target=sun.target.position;
    const x=Math.round(point.x/2)*2,y=Math.round(point.y/2)*2,z=Math.round(point.z/2)*2;
    if(target.x===x&&target.y===y&&target.z===z)return;
    target.set(x,y,z);sun.position.copy(target).add(lightOffset);
  }
  setTimeOfDay(0);
  const palette=[
    ['Ardoise','#555e6a','#b8c8d2',.77,0,1],
    ['Nacre','#537586','#f5e9de',.22,.34,1],
    ['Brique','#855443','#e8a879',.92,0,1],
    ['Sable','#a28e61','#e3c58e',.96,0,1],
    ['Marbre','#bbb8b0','#676d95',.24,.03,1],
    ['Bois','#664527','#d9a864',.63,0,1],
    ['Cuivre','#794a36','#f4a461',.25,.83,1],
    ['Chrome','#758291','#eaf2fa',.10,.97,1],
    ['Carreaux','#293e4b','#a5d9cb',.19,.15,1],
    ['Béton','#626664','#acafa0',.96,0,1],
    ['Verre bleu','#94cfdd','#e3fcff',.12,.24,.39],
    ['Verre ambre','#d1a053','#f9e3a4',.18,.26,.46],
    ['Glace','#7cb0cf','#e4fcff',.16,.20,.64],
    ['Caoutchouc','#45404b','#a1a1b6',.98,0,1],
    ['Émail','#40468c','#f5e1a8',.30,.14,1],
    ['Mosaique','#455d62','#f4d2a4',.52,.16,1],
    ['Benchmark','#141414','#efefef',.86,0,1],
  ];
  function drawTile(ctx,index,detailSize){
      const [,color,accent]=palette[index],w=512;
      ctx.save();ctx.scale(detailSize/512,detailSize/512);
      ctx.fillStyle=color;ctx.fillRect(0,0,w,w);
      let seed=index+19;
      function rng(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
      ctx.fillStyle=accent;
      if(index===16){
        for(let y=0;y<16;y++)for(let x=0;x<16;x++)if((x+y)%2===0)ctx.fillRect(x*32,y*32,32,32);
        ctx.fillStyle='#ff3957';ctx.fillRect(253,0,6,512);ctx.fillRect(0,253,512,6);
      }else if([0,2,8,15].includes(index)){
        const step=index===15?32:64;
        ctx.globalAlpha=.48;
        for(let y=0;y<w;y+=step) {
          ctx.fillRect(0,y,w,index===8?3:2);
          for(let x=-step;x<w;x+=step)ctx.fillRect(x+(y/step%2)*(index===2?step/2:0),y,2,step);
        }
      }else if([4,5,6,7,10,11,12].includes(index)){
        const lines=index===5?38:index===7?64:18;
        for(let j=0;j<lines;j++){
          ctx.strokeStyle=accent;ctx.globalAlpha=.08+rng()*.22;
          ctx.lineWidth=index===5?1+rng()*8:1+rng()*4;
          const y=rng()*w;
          const frequency=index===5?.018:.009;
          ctx.beginPath();
          for(let x=0;x<=w;x+=8){
            const v=y+Math.sin(x*frequency+j)*((index===6||index===7)?4:12+j%5*3)+(index===4?x*.28:0);
            if(x===0)ctx.moveTo(x,v);else ctx.lineTo(x,v);
          }
          ctx.stroke();
        }
      }else{
        ctx.globalAlpha=.27;
        for(let j=0;j<120;j++){
          const x=rng()*w,y=rng()*w,r=2+rng()*6;
          ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
        }
      }
      if(index!==16) for(let i=0;i<4400;i++){
        ctx.globalAlpha=.05+rng()*.10;
        ctx.fillStyle=rng()>.5?accent:'#222324';
        ctx.fillRect(rng()*w,rng()*w,1+rng()*4,1+rng()*3);
      }
      ctx.restore();
  }
  const detailedTiles=new Set([0,2,4,5,8,15,16]);
  const terrainShadowChunk=T.ShaderChunk.shadowmap_pars_fragment.replace(
    'return mix( 1.0, shadow, shadowIntensity );',
    'vec2 edge = min(shadowCoord.xy, 1.0 - shadowCoord.xy); return mix(1.0, shadow, shadowIntensity * smoothstep(0.0, 0.14, min(edge.x, edge.y)));'
  );
  const tiles=palette.map(([name,color,accent,roughness,metalness,opacity],index)=>{
    const size=detailedTiles.has(index)?512:256;
    const tex=canvasTexture(size,size,ctx=>drawTile(ctx,index,size));
    tex.wrapS=tex.wrapT=T.RepeatWrapping;
    const material=new T.MeshStandardMaterial({map:tex,roughness,metalness,flatShading:false,opacity,
      transparent:opacity<1,depthWrite:opacity===1});
    material.name=name;
    return material;
  });
  const originals=tiles.map(m=>m.map.image);
  let textureSize=512;
  const alt=tiles.map(m=>new T.MeshLambertMaterial({map:m.map,flatShading:false,opacity:m.opacity,transparent:m.transparent,depthWrite:m.depthWrite}));
  const focusAmount={value:0}, focusRadius={value:.24};
  const lightmap={value:null}, bakedStrength={value:0},bakedBounds={value:new T.Vector4(-26,-54,52,64)};
  // Cette texture d’occlusion approximative est réutilisée jusqu’à la prochaine modification de carte.
  function bakeLightmap(){
    lightmap.value?.dispose();
    const candidates=boxes.filter(b=>b.position&&b.half&&!b.zone&&b.half.y>.18&&b.half.y>Math.min(b.half.x,b.half.z)*.1&&b.position.y-b.half.y<2.8&&b.position.y+b.half.y>.22);
    let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
    for(const b of candidates){
      const radius=Math.hypot(b.half.x,b.half.z)+2;
      minX=Math.min(minX,b.position.x-radius);maxX=Math.max(maxX,b.position.x+radius);
      minZ=Math.min(minZ,b.position.z-radius);maxZ=Math.max(maxZ,b.position.z+radius);
    }
    if(!candidates.length){minX=-26;minZ=-54;maxX=26;maxZ=10;}
    const spanX=Math.max(1,maxX-minX),spanZ=Math.max(1,maxZ-minZ);
    bakedBounds.value.set(minX,minZ,spanX,spanZ);
    lightmap.value=canvasTexture(512,512,(ctx,w)=>{
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,w);
      const sx=w/spanX,sz=w/spanZ;
      for(const b of candidates){
        const x=(b.position.x-minX)*sx,z=(b.position.z-minZ)*sz;
        const rx=Math.max(2,(b.half.x+.65)*sx),rz=Math.max(2,(b.half.z+.65)*sz);
        ctx.save();ctx.translate(x,z);ctx.scale(rx,rz);
        if(b.quaternion){
          const q=b.quaternion;const angle=Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.y*q.y+q.z*q.z));
          // Canvas rotation is only an approximation for rotated footprints.
          ctx.rotate(-angle);
        }
        const g=ctx.createRadialGradient(0,0,.12,0,0,1);
        g.addColorStop(0,'rgba(24,26,30,.68)');g.addColorStop(.55,'rgba(30,33,38,.35)');g.addColorStop(1,'rgba(35,38,42,0)');
        ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
      }
    });
  }
  for(const material of [...tiles,...alt]) {
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',terrainShadowChunk);
      shader.uniforms.uFocusAmount=focusAmount;
      shader.uniforms.uFocusRadius=focusRadius;
      shader.uniforms.uLabLightmap=lightmap;
      shader.uniforms.uLabBakedStrength=bakedStrength;
      shader.uniforms.uLabBakedBounds=bakedBounds;
      shader.vertexShader='varying vec3 vLabPosition;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvLabPosition=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader='uniform float uFocusAmount; uniform float uFocusRadius; uniform sampler2D uLabLightmap; uniform float uLabBakedStrength; uniform vec4 uLabBakedBounds; varying vec3 vLabPosition;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        #ifdef USE_MAP
          float eccentricity=length(vViewPosition.xy)/max(.01,vViewPosition.z);
          float fade=smoothstep(uFocusRadius,uFocusRadius+.42,eccentricity);
          diffuseColor *= texture2D(map,vMapUv,fade*uFocusAmount);
        #endif
        if(uLabBakedStrength>.001){
          vec2 localUV=(vLabPosition.xz-uLabBakedBounds.xy)/uLabBakedBounds.zw;
          vec2 bakedUV=vec2(localUV.x,1.-localUV.y);
          float floorWeight=1.-smoothstep(.03,2.8,max(vLabPosition.y,0.));
          diffuseColor.rgb*=mix(vec3(1.),texture2D(uLabLightmap,bakedUV).rgb,uLabBakedStrength*floorWeight*step(0.,min(localUV.x,localUV.y))*step(max(localUV.x,localUV.y),1.));
        }
      `);
    };
    material.customProgramCacheKey=()=> 'gorilla-lab-focus-lightmap-v4';
  }
  const boxes=[], props=[];
  function box(name,x,y,z,w,h,d,type=0,angle=0,friction=1,gravity=1,showTexture=false) {
    const mesh=new T.Mesh(showTexture?new T.BoxGeometry(w,h,d):tiledBox(w,h,d),tiles[type]);
    mesh.position.set(x,y,z);
    mesh.rotation.x=angle;
    mesh.receiveShadow=true;mesh.castShadow=true;
    scene.add(mesh);
    const half=new T.Vector3(w/2,h/2,d/2);
    const b={mesh,position:mesh.position,quaternion:mesh.quaternion,half,min:half.clone().negate(),friction,gravity,name,type,shape:boxCollider(half)};
    boxes.push(b);return b;
  }
  const floors=labFloors.map(({name,bounds,type=0,friction=.78,gravity=1})=>{
    const {xMin,xMax,zMin,zMax}=bounds;
    return box(name,(xMin+xMax)/2,-.33,(zMin+zMax)/2,xMax-xMin,.66,zMax-zMin,type,0,friction,gravity);
  });
  for(const pieces of Object.values(labStructures))for(const piece of pieces)box(...piece);
  const {xMin,xMax,zMin,zMax}=labBounds;
  box('Butée arrière',0,1.35,zMin+.4,xMax-xMin,2.7,.6,2);
  box('Butée ouest',xMin+.3,1.05,(zMin+zMax)/2,.6,2.1,zMax-zMin,2);
  box('Butée est',xMax-.3,1.05,(zMin+zMax)/2,.6,2.1,zMax-zMin,2);

  let hillSeed=labHillSeed;
  function setHillSeed(seed){hillSeed=seed;}
  function addCollider(name,x,y,z,w,h,d,friction=1,angle=0){
    const half=new T.Vector3(w/2,h/2,d/2);
    const position=new T.Vector3(x,y,z);
    const quaternion=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),angle);
    boxes.push({position,quaternion,half,min:half.clone().negate(),friction,gravity:1,name});
  }
  function addArch(name,x,y,z,w,h,d,type=4,friction=1){
    const mesh=new T.Mesh(archGeometry(w,h,d),tiles[type]);
    mesh.position.set(x,y,z);mesh.receiveShadow=true;mesh.castShadow=true;
    scene.add(mesh);props.push(mesh);
    const legW=Math.max(.18,w*.24),lintelH=Math.max(.18,h*.28);
    addCollider(name+" pilier O",x-(w-legW)/2,y,z,legW,h,d,friction);
    addCollider(name+" pilier E",x+(w-legW)/2,y,z,legW,h,d,friction);
    addCollider(name+" linteau",x,y+(h-lintelH)/2,z,w,lintelH,d,friction);
    return mesh;
  }
  function addStairs(name,x,y,z,w,h,d,type=3,friction=1){
    const mesh=new T.Mesh(stairsGeometry(w,h,d),tiles[type]);
    mesh.position.set(x,y,z);mesh.receiveShadow=true;mesh.castShadow=true;
    scene.add(mesh);props.push(mesh);
    const slope=Math.atan2(h,d),len=Math.hypot(h,d);
    addCollider(name,x,y-h*.06,z,w,Math.max(.22,h*.36),len,friction,slope);
    return mesh;
  }
  function addVault(name,x,y,z,w,h,d,type=1,friction=1){
    const mesh=new T.Mesh(vaultGeometry(w,h,d),tiles[type]);
    mesh.position.set(x,y,z);mesh.receiveShadow=true;mesh.castShadow=true;
    scene.add(mesh);props.push(mesh);
    const legW=Math.max(.18,w*.22),roofH=Math.max(.18,h*.28);
    addCollider(name+" mur O",x-(w-legW)/2,y,z,legW,h,d,friction);
    addCollider(name+" mur E",x+(w-legW)/2,y,z,legW,h,d,friction);
    addCollider(name+" voûte",x,y+(h-roofH)/2,z,w,roofH,d,friction);
    return mesh;
  }
  addArch("Arche accueil",0,2.25,-4.6,8.4,4.5,1.1,4);
  addArch("Arche terrasses",-16,1.8,-27.2,6.4,3.6,.9,4);
  addStairs("Escalier parcours",-3.75,.8,-33.4,2.4,1.6,7.6,3);
  addVault("Voûte arrivée",1.02,4.35,-46.42,3.4,3.2,3.2,1);
  function sign(text,x,z,color,y=1.45) {
    const texture=canvasTexture(384,72,(c,w,h)=>{
      c.fillStyle='#202a32';c.fillRect(0,0,w,h);c.fillStyle=color;
      c.font='bold 31px system-ui';c.textAlign='center';c.fillText(text,w/2,48,w-20);
    });
    const mesh=new T.Mesh(new T.PlaneGeometry(3.2,.6),new T.MeshBasicMaterial({map:texture,side:T.DoubleSide}));
    mesh.position.set(x,y,z);scene.add(mesh);props.push(mesh);
  }
  const outlineVertices=[],outlineColors=[];
  for(const zone of Object.values(labZones)){
    sign(zone.name.toLocaleUpperCase("fr"),...zone.sign,zone.color);
    const {xMin,xMax,zMin,zMax}=zone.bounds;
    const c=new T.Color(zone.color);
    const segs=[[xMin,zMin,xMax,zMin],[xMax,zMin,xMax,zMax],[xMax,zMax,xMin,zMax],[xMin,zMax,xMin,zMin]];
    for(const [x1,z1,x2,z2] of segs){
      outlineVertices.push(x1,.025,z1,x2,.025,z2);
      outlineColors.push(c.r,c.g,c.b,c.r,c.g,c.b);
    }
  }
  const outlineGeo=new T.BufferGeometry();
  outlineGeo.setAttribute("position",new T.Float32BufferAttribute(outlineVertices,3));
  outlineGeo.setAttribute("color",new T.Float32BufferAttribute(outlineColors,3));
  const outline=new T.LineSegments(outlineGeo,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.72}));
  scene.add(outline);props.push(outline);
  sign('PALIERS ET RAMPE',-3.75,-28.4,'#e8d2ff');
  sign('MURS HAUTS',3,-31,'#e8d2ff');
  sign('ARRIVÉE',1.02,-48.15,'#e8d2ff',3.4);
  const chrome=new T.MeshStandardMaterial({color:'#c8e6ed',metalness:1,roughness:.16});
  const probe=new T.Mesh(new T.IcosahedronGeometry(.54,2),chrome);
  probe.userData.editorAssetId='chrome-sphere';
  probe.position.set(labProbe.x,labProbe.y,labProbe.z);probe.castShadow=true;scene.add(probe);
  const display=palette.map((_,i)=>{
    const {x,z}=labMaterialSample(i);
    return box('Échantillon '+palette[i][0],x,.325,z,.65,.65,.65,i,0,1,1,true).mesh;
  });
  const shadowGeo=new T.CircleGeometry(1,12).rotateX(-Math.PI/2);
  const shadowMaterial=new T.MeshBasicMaterial({color:0x564b38,transparent:true,opacity:.13,depthWrite:false});
  function shadow(r) {const mesh=new T.Mesh(shadowGeo,shadowMaterial);mesh.scale.setScalar(r);scene.add(mesh);return mesh;}
  function visual(level,shadows,lighting,reflections,textures,size,baked) {
    const sunShadows=shadows>=1;
    renderer.shadowMap.enabled=sunShadows;
    sun.castShadow=sunShadows;
    shadowMaterial.opacity=shadows===2?.17:.11;
    bakedStrength.value=baked?.38+lighting*.04:0;
    const shadowSize=shadows>=9?2048:shadows>=7?1024:512;
    sun.shadow.intensity=sunShadows?Math.min(1,.64+shadows*.036):0;
    sun.shadow.radius=.65+shadows*.12;
    lastShadowLevel=shadows;
    if(sun.shadow.mapSize.x!==shadowSize){sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.mapSize.set(shadowSize,shadowSize);}
    if(size!==textureSize){
      textureSize=size;
      tiles.forEach((m,i)=>{
        const tex=m.userData.texture??m.map;
        const targetSize=detailedTiles.has(i)?size:Math.min(256,size);
        if(tex.image.width===targetSize)return;
        const image=document.createElement('canvas');
        image.width=image.height=targetSize;
        const ctx=image.getContext('2d');
        if(targetSize>512)drawTile(ctx,i,targetSize);
        else ctx.drawImage(originals[i],0,0,targetSize,targetSize);
        const resized=new T.CanvasTexture(image);
        resized.colorSpace=tex.colorSpace;resized.wrapS=tex.wrapS;resized.wrapT=tex.wrapT;resized.repeat.copy(tex.repeat);
        for(const material of [m,alt[i]]){material.userData.texture=resized;material.map=resized;material.needsUpdate=true;}
        tex.dispose();
      });
    }
    const standard=level>=4;
    for(const b of boxes) if(b.mesh?.isMesh&&!b.zone&&!b.triMesh) b.mesh.material=standard?tiles[b.type]:alt[b.type];
    for(let i=0;i<display.length;i++)display[i].material=standard?tiles[i]:alt[i];
    tiles.forEach((m,i)=>{for(const material of [m,alt[i]]) {
      if(!material.userData.texture) material.userData.texture=material.map;
      const nextMap=textures?material.userData.texture:null;
      if(material.map!==nextMap){material.map=nextMap;material.needsUpdate=true;}
      material.color.set(textures?'#ffffff':palette[i][1]);
    }});
    baseReflection=reflections?(.21+lighting*.067):0;
    chrome.metalness=reflections?.95:.1;
    chrome.roughness=reflections?.13:.46;
    skyQuality=level>=2;
    setTimeOfDay(mood);
  }
  return {boxes,floors,probe,display,visual,shadow,setTimeOfDay,setEnvironment,centerSky,backgroundForFog,setRetroSky(value){if(retro!==value){retro=value;setTimeOfDay(mood);}},sunDirection:()=>direction.clone(),centerShadows,lighting:[ambient,sun,sun.target,disk],sunDisk:disk,get bloomProfile(){
    const light=environment??environmentPreset(mood);
    return {strength:light.sunHalo*.19,radius:light.bloomRadius,threshold:light.bloomThreshold,
      softness:light.bloomSoftness,resolution:light.bloomResolution};},get skyLoading(){return skyLoading;},get hillSeed(){return hillSeed;},setHillSeed,bakeLightmap,mapMaterial:(i,level)=>level>=4?tiles[i]:alt[i],builtObjects:[...boxes.map(b=>b.mesh).filter(m=>m?.isObject3D),probe,...props],materials:[...tiles,...alt],focus(enabled,intensity,radius){focusAmount.value=enabled?intensity*.75:0;focusRadius.value=.07+radius*.058;}};
}
