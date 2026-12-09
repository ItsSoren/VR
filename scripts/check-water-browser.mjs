// Optional: npm install --no-save --package-lock=false playwright-core; node scripts/check-water-browser.mjs
import {strict as assert} from 'node:assert';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const probe=await build({stdin:{contents:`
import * as T from 'three';
import {makeWaterMesh,normalizeWater,createWaterVision} from './gorilla-lab/water.js';
window.probe=()=>{
 const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true});renderer.setSize(180,120);
 document.body.append(renderer.domElement);
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,1.5,.1,100);
 scene.background=new T.Color('#374960');scene.fog=new T.Fog('#374960',8,52);
 camera.position.set(1,1.2,3);camera.lookAt(0,0,0);
 const colors=new Uint8Array(64*32*4).fill(200),sky=new T.DataTexture(colors,64,32);
 sky.needsUpdate=true;sky.mapping=T.EquirectangularReflectionMapping;
 const pmrem=new T.PMREMGenerator(renderer);
 scene.environment=pmrem.fromEquirectangular(sky).texture;
 const piece={w:7,h:2,d:7,water:normalizeWater({ceiling:true,waves:1,waveHeight:.24})};
 const water=makeWaterMesh(piece);water.scale.set(piece.w,piece.h,piece.d);water.position.y=-1;
 scene.add(water,new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial()));
 const vision=createWaterVision(),volume={config:piece.water};
 const render=(vol)=>{const restore=vision(scene,vol,.8,1);renderer.render(scene,camera);restore();return renderer.domElement.toDataURL();};
 const dry=render(null),programs=renderer.info.programs.length,wet=render(volume);
 const unchanged=programs===renderer.info.programs.length;
 water.material.uniforms.sceneReflection.value=sky;
 water.material.uniforms.sceneReflectionMatrix.value.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
 water.material.uniforms.sceneReflectionMix.value=.95;
 const planar=render(null);
 water.material.uniforms.irregularity.value=0;
 const regular=render(null);
 water.material.uniforms.irregularity.value=.85;
 water.material.uniforms.foam.value=1;
 water.material.uniforms.foamThreshold.value=.28;
 const foamy=render(null);
 water.material.uniforms.t.value=1.6;
 const foamyLater=render(null);
 water.material.uniforms.foam.value=0;
 water.material.uniforms.opacity.value=.2;
 const clear=render(null);
 water.material.uniforms.opacity.value=.98;
 const opaque=render(null);
 return {unchanged,wetChanged:dry!==wet,planarChanged:dry!==planar,packetChanged:regular!==planar,foamChanged:foamy!==planar,foamMoves:foamy!==foamyLater,opacityChanged:clear!==opaque};
};
`,resolveDir:process.cwd()},write:false,bundle:true,format:'iife'});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome'),headless:true,
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage(),errors=[];
page.on('pageerror',error=>errors.push(String(error)));
page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
try{
 await page.addScriptTag({content:probe.outputFiles[0].text});
 const actual=await page.evaluate(()=>window.probe());
 console.log(actual,errors);
 assert.deepEqual(errors,[]);
 assert.deepEqual(actual,{unchanged:true,wetChanged:true,planarChanged:true,packetChanged:true,foamChanged:true,foamMoves:true,opacityChanged:true});
}finally{await browser.close();}

