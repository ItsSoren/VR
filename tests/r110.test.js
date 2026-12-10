import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createWaterVision,makeWaterMesh,normalizeWater,waterPresets} from '../gorilla-lab/water.js';
import {createWaterReflection} from '../gorilla-lab/water-reflection.js';
const volume={config:{filter:'#183c66',clarity:20}};
test('marine fog and background match at depth, restore original air and sky',()=>{
 const scene=new T.Scene(),sky=new T.Texture(),air=new T.Fog('#abcdee',15,90),reflection=new T.Texture();
 scene.fog=air;scene.background=sky;scene.environment=reflection;
 const apply=createWaterVision(),restore=apply(scene,volume,1,2);
 assert.equal(scene.background.getHexString(),'183c66');assert.ok(scene.background.equals(scene.fog.color));assert.equal(scene.fog.far,13);assert.equal(scene.environment,reflection);
 assert.equal(air.far,90);assert.equal(air.color.getHexString(),'abcdee');
 restore();assert.equal(scene.fog,air);assert.equal(scene.background,sky);assert.equal(scene.environment,reflection);
});
test('marine fog exists even with terrestrial fog disabled',()=>{
 const scene=new T.Scene(),sky=new T.Color('#ffffff');scene.background=sky;
 const apply=createWaterVision();const restore=apply(scene,volume,.01);
 assert.ok(scene.fog.isFog);assert.ok(scene.fog.color.equals(scene.background));restore();assert.equal(scene.fog,null);assert.equal(scene.background,sky);
});
test('shallow immersion matches background and exponential marine fog restores air',()=>{
 const scene=new T.Scene(),air=new T.FogExp2('#abcdef',.01);scene.fog=air;
 const apply=createWaterVision();let restore=apply(scene,volume,.08);
 assert.ok(scene.fog.isFogExp2);assert.ok(scene.fog.color.equals(scene.background));assert.notEqual(scene.fog.color.getHexString(),'abcdef');restore();
 assert.equal(scene.fog,air);assert.equal(air.density,.01);
 restore=apply(scene,null);assert.equal(scene.fog,air);restore();
});

test('marine immersion hides solar sprite and restores it after rendering',()=>{
 const scene=new T.Scene(),sun=new T.Object3D();scene.userData.labSunDisk=sun;
 const apply=createWaterVision(),restore=apply(scene,volume,1);
 assert.equal(sun.visible,false);restore();assert.equal(sun.visible,true);
});

test('planar capture excludes sky and sun, preserves clear state and rate budget',()=>{
 const scene=new T.Scene(),sky=new T.Texture(),sun=new T.Object3D();scene.background=sky;scene.userData.labSunDisk=sun;
 const camera=new T.PerspectiveCamera(50,1,.1,100);camera.position.set(0,2,3);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 let clear=new T.Color('#abcdef'),alpha=1,target=null,passes=0;
 const renderer={xr:{enabled:false,isPresenting:false},shadowMap:{autoUpdate:true,needsUpdate:true},autoClear:true,state:{buffers:{depth:{setMask(){}}},viewport(){}},getRenderTarget:()=>target,setRenderTarget:x=>{target=x;},getClearColor:x=>x.copy(clear),getClearAlpha:()=>alpha,setClearColor:(x,a)=>{clear.set(x);alpha=a;},render:s=>{passes++;assert.equal(s.background,null);assert.equal(sun.visible,false);assert.equal(alpha,0);}};
 const mesh=new T.Mesh();mesh.material={uniforms:{sceneReflection:{value:null},sceneReflectionMix:{value:0},sceneReflectionMatrix:{value:new T.Matrix4()}}};
 const surface={mesh,volume:{piece:{x:0,z:0,w:10,d:10},config:{reflection:.9},top:0,cos:1,sin:0}};
 const reflect=createWaterReflection(renderer,scene,null);
 reflect([surface],camera.position,camera,0,true,7);assert.equal(passes,1);
 reflect([surface],camera.position,camera,17,true,7);assert.equal(passes,1);
 const stationaryMix=mesh.material.uniforms.sceneReflectionMix.value;assert.ok(stationaryMix>.9);
 camera.position.x+=1;camera.updateMatrixWorld();
 reflect([surface],camera.position,camera,34,true,7);assert.equal(passes,1);assert.equal(mesh.material.uniforms.sceneReflectionMix.value,0);
 reflect([surface],camera.position,camera,201,true,7);assert.equal(passes,2);assert.ok(mesh.material.uniforms.sceneReflectionMix.value>.9);
 reflect([surface],camera.position,camera,220,false,7);assert.equal(mesh.material.uniforms.sceneReflection.value,null);
 assert.equal(scene.background,sky);assert.equal(sun.visible,true);assert.equal(clear.getHexString(),'abcdef');assert.equal(alpha,1);assert.equal(target,null);
});

// GLSL reserves patch (tessellation qualifier); a valid JavaScript module alone cannot detect it.
test('whitecap shader does not declare GLSL reserved identifiers',()=>{
 const mesh=makeWaterMesh({x:0,y:0,z:0,w:12,h:3,d:12,yaw:0,water:normalizeWater({...waterPresets.ocean})});
 assert.doesNotMatch(mesh.material.fragmentShader,/\b(?:float|vec[234])\s+patch\b/);
 mesh.geometry.dispose();mesh.material.dispose();
});

 test('water surface opacity converges to fog for linear and exponential modes',()=>{
 const mesh=makeWaterMesh({x:0,y:0,z:0,w:12,h:3,d:12,yaw:0,water:normalizeWater({...waterPresets.ocean})});
 assert.match(mesh.material.fragmentShader,/gl_FragColor\.a=mix\(gl_FragColor\.a,1\.,fogFactor\)/);
 assert.match(mesh.material.fragmentShader,/fwidth\(crestLevel\)/);
 mesh.geometry.dispose();mesh.material.dispose();
});
