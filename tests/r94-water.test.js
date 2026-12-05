import assert from 'node:assert/strict';
import test from 'node:test';
import {Fog,FogExp2,Scene} from 'three';
import {createWaterVision,normalizeWater} from '../gorilla-lab/water.js';
import {createWaterContactFx} from '../gorilla-lab/water-contact-fx.js';

test('water vision preserves the scene fog type and restores its exact parameters after drawing',()=>{
  const scene=new Scene(),vision=createWaterVision(),volume={config:normalizeWater({clarity:8})};
  for(const original of [new Fog('#aabbcc',12,180),new FogExp2('#aabbcc',.002),null]){
    scene.fog=original;
    const before=original?.toJSON();
    const restore=vision(scene,volume,.65,2.4);
    const veil=scene.getObjectByName('Underwater absorption');
    assert.equal(scene.fog,original);
    assert.equal(veil.material.uniforms.wetAmount.value,1);
    assert.equal(veil.material.uniforms.elapsed.value,2.4);
    assert.equal(veil.visible,true);
    if(original?.isFog)assert.equal(original.far,5.2);
    if(original?.isFogExp2)assert.equal(original.density,1.65/8);
    restore();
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
