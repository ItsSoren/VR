import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
// Optional GPU smoke/benchmark: npm install --no-save --package-lock=false playwright-core
// node scripts/check-render-look.mjs output.png
const probe=await build({stdin:{contents:`
import * as T from 'three';
import {buildArena} from './gorilla-lab/arena.js';
import {environmentPreset} from './gorilla-lab/map-environment.js';
import {makeWaterMesh,normalizeWater,waterVolume} from './gorilla-lab/water.js';
import {createWaterReflection} from './gorilla-lab/water-reflection.js';
window.runLook=()=>{
 const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:true});
 renderer.setSize(640,360);renderer.setPixelRatio(1);renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
 document.body.style.margin=0;document.body.append(renderer.domElement);
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,640/360,.035,210);
 const start=performance.now(),arena=buildArena(scene,renderer);
 const setup=performance.now()-start;
 for(const mesh of arena.builtObjects)mesh.visible=false;
 arena.visual(7,6,7,true,true,512,false);
 arena.setEnvironment({...environmentPreset(0),fogNear:32,fogFar:110,azimuth:-115,elevation:28});
 const box=(x,y,z,w,h,d,color,rough=.8)=>{
   const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,roughness:rough}));
   m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;scene.add(m);return m;
 };
 box(0,-1.27,0,70,.3,70,'#71805a');
 box(0,.12,-15,32,.65,14,'#7d8e45');
 box(0,2.4,-15,6,4,4.2,'#8b6951');
 const roof=new T.Mesh(new T.CylinderGeometry(0,4.5,2.1,4),new T.MeshStandardMaterial({color:'#46352e'}));
 roof.position.set(0,5.35,-15);roof.rotation.y=Math.PI/4;roof.castShadow=true;scene.add(roof);
 for(const x of [-1.85,1.85])for(const y of [1.6,3.2])box(x,y,-12.87,.86,1.05,.09,'#243743',.2);
 box(0,1.05,-12.85,1.05,2,.12,'#392b22');
 for(let i=0;i<12;i++){
   const x=(i-5.5)*2.5,z=-20-Math.sin(i*3.81)*3;
   box(x,1.3,z,.32,2.6,.32,'#624938');
   const crown=new T.Mesh(new T.IcosahedronGeometry(1.45,1),new T.MeshStandardMaterial({color:i%2?'#3d602c':'#536f34',roughness:1}));
   crown.position.set(x,3.25,z);crown.castShadow=true;scene.add(crown);
 }
 const piece={x:0,y:-1,z:3,w:32,h:2,d:28,yaw:0,water:normalizeWater({localReflection:true,waves:.8,waveHeight:.13,wavelength:2.2,opacity:.64,reflection:.92,roughness:.12,spread:1,irregularity:.9,rippleStrength:.85,color:'#578a96',deep:'#193c49'})};
 const mesh=makeWaterMesh(piece);mesh.position.set(piece.x,piece.y,piece.z);mesh.scale.set(piece.w,piece.h,piece.d);scene.add(mesh);
 const reflect=createWaterReflection(renderer,scene,null),surfaces=[{mesh,volume:waterVolume(piece)}];
 camera.position.set(3,1.64,10);camera.lookAt(0,2.7,-15);
 const readback=new Uint8Array(4);
 const draw=i=>{
   mesh.material.uniforms.t.value=2+i*.016;
   arena.centerSky(camera.position,camera.far);arena.centerShadows(camera.position);
   if(i%5===0)renderer.shadowMap.needsUpdate=true;
   reflect(surfaces,camera.position,camera,i*16,true,7);
   renderer.render(scene,camera);
   const gl=renderer.getContext();gl.readPixels(320,180,1,1,gl.RGBA,gl.UNSIGNED_BYTE,readback);
 };
 for(let i=0;i<12;i++)draw(i);
 const times=[];
 for(let i=12;i<36;i++){const t=performance.now();draw(i);times.push(performance.now()-t);}
 times.sort((a,b)=>a-b);
 const stats={setupMs:setup,medianMs:times[Math.floor(times.length/2)],p90Ms:times[Math.floor(times.length*.9)],calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,image:renderer.domElement.toDataURL('image/png')};
 const p=performance.now();reflect(surfaces,camera.position,camera,2000,true,7);renderer.render(scene,camera);renderer.getContext().readPixels(320,180,1,1,renderer.getContext().RGBA,renderer.getContext().UNSIGNED_BYTE,readback);
 stats.probeBakeMs=performance.now()-p;stats.probeReady=Boolean(mesh.userData.bakedReflection);
 reflect(surfaces,camera.position,camera,2100,false,7);renderer.render(scene,camera);
 stats.localProbeUsed=mesh.material.uniforms.localEnvironment.value===1;
 const day=scene.environment;
 arena.setEnvironment(environmentPreset(2));stats.nightAtlasChanged=day!==scene.environment;
 reflect(surfaces,camera.position,camera,2200,false,7);
 stats.probeInvalidated=!mesh.userData.bakedReflection;
 return stats;
};
`,resolveDir:process.cwd()},bundle:true,format:'iife',write:false});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome'),headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:640,height:360}}),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/THREE|GL_INVALID|shader/i.test(m.text()))errors.push(m.text());});
 await page.addScriptTag({content:probe.outputFiles[0].text});
 const {image,...stats}=await page.evaluate(()=>window.runLook());
 assert.deepEqual(errors,[]);
 assert.equal(stats.probeReady,true);assert.equal(stats.localProbeUsed,true);assert.equal(stats.nightAtlasChanged,true);assert.equal(stats.probeInvalidated,true);
 if(process.argv[2])await writeFile(process.argv[2],Buffer.from(image.split(',')[1],'base64'));
 console.log(JSON.stringify(stats));
}finally{await browser.close();}
