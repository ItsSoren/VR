import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {MeshPhysicalMaterial,Texture} from 'three';
import {parseMap} from '../gorilla-lab/map-format.js';
import {createModelMaterial,createModelUnitGeometry,normalizeModelPack} from '../gorilla-lab/model-pack.js';
import {applySurfaceMaterial,normalizeSurfaceMaterial,surfaceMaterialPresets} from '../gorilla-lab/surface-materials.js';

test('named surfaces round-trip in model parts and map pieces independently from the library',()=>{
  const finish=normalizeSurfaceMaterial({...surfaceMaterialPresets.ceramic,name:'Carreau du bassin',roughness:.37,opacity:.8});
  const part={shape:'box',name:'Carreau',color:'#223344',surfaceMaterial:finish};
  const source={id:'custom-model-material-test',kind:'structure',parts:[part]};
  const model=normalizeModelPack({version:1,models:[source]}).models[0];
  const map=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:[
    {name:'Carreau',surfaceMaterial:finish},
    {name:'Structure',model},
    {name:'Ancienne pièce',color:'#abcdef'},
  ]}));
  assert.deepEqual(map.pieces[0].surfaceMaterial,finish);
  assert.deepEqual(map.pieces[1].model.parts[0].surfaceMaterial,finish);
  assert.equal(map.pieces[2].surfaceMaterial,undefined);
  assert.deepEqual(parseMap(JSON.stringify(map)),map);

  const mesh=createModelUnitGeometry(model);
  const materials=createModelMaterial(model);
  assert.equal(mesh.groups[0].materialIndex,0);
  assert.equal(materials[0].isMeshPhysicalMaterial,true);
  assert.equal(materials[0].color.getHexString(),finish.color.slice(1));
  assert.equal(materials[0].clearcoat,.85);
  assert.equal(materials[0].roughness,.37);
  assert.equal(materials[0].transparent,true);
  assert.equal(mesh.attributes.color.getX(0),1);
  mesh.dispose();materials[0].dispose();
});

test('finishes preserve existing image and normal textures and clamp invalid values',()=>{
  const map=new Texture(),normalMap=new Texture();
  const physical=new MeshPhysicalMaterial({map,normalMap});
  applySurfaceMaterial(physical,{...surfaceMaterialPresets.metal,roughness:-1,opacity:1.5});
  assert.equal(physical.roughness,0);
  assert.equal(physical.opacity,1);
  assert.equal(physical.anisotropy,.45);
  assert.equal(physical.map,map);
  assert.equal(physical.normalMap,normalMap);
  physical.dispose();map.dispose();normalMap.dispose();
});
