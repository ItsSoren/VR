import assert from 'node:assert/strict';
import test from 'node:test';
import {Fog,FogExp2,Scene} from 'three';
import {createWaterVision,makeWaterMesh,normalizeWater,waterPresets,waterVolume,waterSurfaceHeight} from '../gorilla-lab/water.js';
import {createWaterContactFx} from '../gorilla-lab/water-contact-fx.js';

test('water vision preserves the scene fog type and restores its exact parameters after drawing',()=>{
  const scene=new Scene(),vision=createWaterVision(),volume={config:normalizeWater({clarity:8})};
  for(const original of [new Fog('#aabbcc',12,180),new FogExp2('#aabbcc',.002),null]){
    scene.fog=original;
    const before=original?.toJSON();
    const restore=vision(scene,volume,.65,2.4);
    const veil=scene.getObjectByName('Underwater absorption');
    assert.equal(Boolean(scene.fog.isFogExp2),Boolean(original?.isFogExp2));
    assert.ok(scene.fog.color.equals(scene.background));
    assert.equal(veil.material.uniforms.wetAmount.value,1);
    assert.equal(veil.material.uniforms.elapsed.value,2.4);
    assert.equal(veil.visible,true);
    if(!original?.isFogExp2)assert.equal(scene.fog.far,5.2);
    if(original?.isFogExp2)assert.equal(scene.fog.density,1.65/8);
    restore();
    assert.equal(scene.fog,original);
    assert.deepEqual(original?.toJSON(),before);
    assert.equal(veil.visible,false);
    const restoreShallow=vision(scene,volume,.08);
    assert.ok(veil.material.uniforms.wetAmount.value<.1);
    restoreShallow();
  }
  assert.equal(scene.children.length,1);
});

test('splash audio prewarm caches one lightweight buffer per audio context',()=>{
  const createContext=()=>({
    allocations:0,
    createBuffer(channels,length,sampleRate){
      this.allocations++;
      assert.deepEqual([channels,length,sampleRate],[1,8000,16000]);
      const channel=new Float32Array(length);
      return {getChannelData:()=>channel};
    },
  });
  let context=null;
  const fx=createWaterContactFx(new Scene(),()=>context);
  fx.prepareAudio();
  context=createContext();
  fx.prepareAudio();
  fx.prepareAudio();
  fx.reset();
  fx.prepareAudio();
  assert.equal(context.allocations,1);
  context=createContext();
  fx.prepareAudio();
  assert.equal(context.allocations,1);
});

test('ocean settings produce six bounded crossing waves and expose independent optical controls',()=>{
  const config=normalizeWater({...waterPresets.ocean,rippleStrength:.72,rippleScale:.63,foam:.83,foamThreshold:.24});
  assert.deepEqual(normalizeWater(JSON.parse(JSON.stringify(config))),config);
  const piece={x:0,y:0,z:0,w:128,h:4,d:128,yaw:0,water:config};
  const volume=waterVolume(piece),mesh=makeWaterMesh(piece);
  assert.equal(volume.terms.length,6);
  assert.equal(mesh.material.uniforms.waveTerms.value.length,6);
  assert.equal(mesh.material.uniforms.waveOffsets.value.length,6);
  assert.equal(mesh.material.uniforms.foam.value,.83);
  assert.equal(mesh.material.uniforms.rippleScale.value,.63);
  const heights=[];
  for(let x=-50;x<=50;x+=5)for(let z=-50;z<=50;z+=5){
    const height=waterSurfaceHeight(volume,x,z,1.32);
    assert.ok(Math.abs(height-volume.top)<=volume.amplitude+1e-9);
    heights.push(height);
  }
  assert.ok(Math.max(...heights)-Math.min(...heights)>.3);
  mesh.geometry.dispose();mesh.material.dispose();
});
