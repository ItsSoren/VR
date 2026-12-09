import test from 'node:test';
import assert from 'node:assert/strict';
import {createLabSky,reflectionPanorama} from '../gorilla-lab/sky-texture.js';
import {environmentPreset,normalizeEnvironment} from '../gorilla-lab/map-environment.js';
import {normalizeWater} from '../gorilla-lab/water.js';
test('sky presets have distinct panoramic pixels and bounded reflection atlases',()=>{
  const sky=createLabSky(),second=createLabSky();
  for(const key of ['day','sunset','night']){
    const tex=sky[key],small=reflectionPanorama(tex);
    assert.equal(tex.image.width,1024);assert.equal(small.image.width,512);
    assert.equal(small.image.height,256);assert.notEqual(tex,second[key]);
    assert.equal(tex.image.data,second[key].image.data);
    assert.equal(small.image.data[3],255);
    tex.dispose();small.dispose();second[key].dispose();
  }
  assert.notDeepEqual(sky.day.image.data.slice(1000000,1000016),sky.night.image.data.slice(1000000,1000016));
});
test('map ambient reflection strength and water local probe settings normalize and round-trip',()=>{
  const config=normalizeEnvironment({...environmentPreset(0),environmentStrength:1.6});
  assert.equal(config.environmentStrength,1.6);
  assert.equal(normalizeEnvironment({...config,environmentStrength:30}).environmentStrength,2);
  assert.deepEqual(normalizeEnvironment(JSON.parse(JSON.stringify(config))),config);
  assert.equal(normalizeWater({localReflection:true}).localReflection,true);
  assert.equal(normalizeWater({}).localReflection,undefined);
});
