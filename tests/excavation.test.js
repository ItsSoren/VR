import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {Vector3,Mesh,MeshBasicMaterial,Raycaster} from 'three';
import {createExcavation,normalizeExcavation} from '../gorilla-lab/excavation.js';
import {penetration} from '../gorilla-lab/physics.js';

test('a gallery can be cut sideways while the roof stays solid and blocks light through the top',()=>{
  const volume=createExcavation({x:0,y:0,z:0,w:4,h:3,d:4,excavation:{cellSize:.4,radius:.9,hardness:1}});
  const originalGeometry=volume.geometry,colliders=volume.colliders;
  const occupied=(x,y,z)=>colliders.some(box=>penetration(new Vector3(x,y,z),.045,box,new Vector3())>0);
  assert.equal(colliders.length,1);
  assert.equal(volume.strike(new Vector3(0,0,2),1,new Vector3(0,0,1)),false);
  for(const z of [2,1.3,.65,0,-.7,-1.4])assert.equal(volume.strike(new Vector3(0,-.27,z),5,new Vector3(0,0,1)),true);
  assert.equal(volume.geometry,originalGeometry);
  assert.equal(volume.colliders,colliders);
  assert.ok(colliders.length<20);
  assert.equal(occupied(0,-.27,0),false);
  assert.equal(occupied(0,1.08,0),true);
  const object=new Mesh(volume.geometry,new MeshBasicMaterial());
  assert.equal(new Raycaster(new Vector3(0,-.27,3),new Vector3(0,0,-1)).intersectObject(object).length,0);
  assert.ok(new Raycaster(new Vector3(0,3,0),new Vector3(0,-1,0)).intersectObject(object).length);
  volume.reset();
  assert.equal(colliders.length,1);
  assert.equal(occupied(0,-.27,0),true);
});

test('rotated and translated volumes receive correctly oriented strikes',()=>{
  const v=createExcavation({x:5,y:2,z:8,w:4,h:3,d:2,yaw:90,excavation:{cellSize:.4,radius:.7,hardness:2}});
  assert.equal(v.strike(new Vector3(6,2,8),5,new Vector3(1,0,0)),false);
  assert.equal(v.strike(new Vector3(6,2,8),6,new Vector3(1,0,0)),true);
  assert.equal(v.strike(new Vector3(12,2,8),6),false);
  assert.ok(!v.colliders.some(b=>penetration(new Vector3(5.8,2,8),.05,b,new Vector3())));
  assert.deepEqual(normalizeExcavation({cellSize:.01,radius:8,hardness:0}),{cellSize:.25,radius:2,hardness:.5});
});
