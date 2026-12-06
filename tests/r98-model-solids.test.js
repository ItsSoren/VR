import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {Box3,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {parseMap} from '../gorilla-lab/map-format.js';
import {createModelPartGeometry,modelStaticCollisionGeometries,validateModelSolid} from '../gorilla-lab/model-pack.js';

test('a saved wall opening stays open in automatic collisions and moves with the wall',()=>{
  const pose={position:[0,0,0],rotation:[0,0,0],scale:[4,3,.4]};
  const wall={...pose,name:'Mur',shape:'box',color:'#ffffff',booleans:[{operation:'subtract',anchor:pose,part:{
    name:'Ouverture',shape:'box',position:[0,-.7,0],rotation:[0,0,0],scale:[1.35,2.4,1],color:'#aa8844',
  }}]};
  const model={id:'custom-model-door-test',kind:'structure',parts:[wall]};
  const file={format:'gorilla-lab-map',version:1,pieces:[{name:'Mur',w:8,h:6,d:.8,model}]};
  const {pieces:[piece]}=parseMap(JSON.stringify(file));
  assert.equal(piece.model.parts[0].booleans[0].part.color,'#aa8844');
  assert.equal(validateModelSolid(piece.model.parts[0]),null);
  const hulls=modelStaticCollisionGeometries(piece.model,new Vector3(piece.w,piece.h,piece.d));
  assert.equal(hulls.length,3);
  const boxes=hulls.map(hull=>{const box=new Box3().setFromBufferAttribute(hull.attributes.position);hull.dispose();return box;});
  assert.equal(boxes.some(box=>box.containsPoint(new Vector3(0,0,0))),false);
  assert.equal(boxes.some(box=>box.containsPoint(new Vector3(3,0,0))),true);
  assert.equal(boxes.some(box=>box.containsPoint(new Vector3(0,2.5,0))),true);
  const geometry=createModelPartGeometry({...piece.model.parts[0],position:[1,.5,0]});
  const material=new MeshBasicMaterial(),mesh=new Mesh(geometry,material);
  const trace=(x,y)=>new Raycaster(new Vector3(x,y,3),new Vector3(0,0,-1)).intersectObject(mesh);
  assert.equal(trace(1,.5).length,0);
  assert.ok(trace(2,.5).length>0);
  geometry.dispose();material.dispose();
});

test('full subtraction is rejected during authoring, while invalid imported geometry remains usable',()=>{
  const pose={position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  const part={...pose,shape:'box',surface:'plain',color:'#ffffff',booleans:[
    {operation:'subtract',anchor:pose,part:{...pose,shape:'box',scale:[2,2,2]}},
  ]};
  assert.match(validateModelSolid(part),/retirerait tout/);
  const geometry=createModelPartGeometry(part);
  assert.equal(geometry.attributes.position.count,36);
  geometry.dispose();
});
