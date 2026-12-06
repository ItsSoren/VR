import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {Box3,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {createSketchGeometry,normalizeSketch,validateSketch} from '../gorilla-lab/custom-shape.js';
import {modelStaticCollisionGeometries,createModelUnitGeometry} from '../gorilla-lab/model-pack.js';
import {parseMap} from '../gorilla-lab/map-format.js';

const path=[[-1,-1],[-1,0],[0,1],[1,1]];
const profile=normalizeSketch({mode:'sweep',points:[[-.12,-.08],[.12,-.08],[.12,.08],[-.12,.08]],path,segments:24});

test('sweep geometry survives map import and collisions leave the inside of a bend empty',()=>{
  const geometry=createSketchGeometry(profile);
  geometry.computeBoundingBox();
  assert.ok(Math.abs(geometry.boundingBox.getSize(new Vector3()).y-.16)<1e-6);
  assert.deepEqual(normalizeSketch(profile).path,path);
  const piece={w:4,h:.5,d:4,model:{id:'custom-model-sweep-test',kind:'structure',parts:[
    {name:'Traverse',shape:'custom',profile,scale:[1,1,1]},
  ]}};
  const restored=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:[piece]})).pieces[0];
  assert.equal(restored.model.parts[0].profile.mode,'sweep');
  assert.deepEqual(restored.model.parts[0].profile.path,path);
  const dimensions=new Vector3(restored.w,restored.h,restored.d);
  const hulls=modelStaticCollisionGeometries(restored.model,dimensions);
  assert.equal(hulls.length,profile.segments);
  const visual=createModelUnitGeometry(restored.model).scale(...dimensions);
  visual.computeBoundingBox();
  const physical=new Box3();
  for(const hull of hulls){hull.computeBoundingBox();physical.union(hull.boundingBox);}
  assert.ok(physical.getSize(new Vector3()).distanceTo(visual.boundingBox.getSize(new Vector3()))<1e-4);
  const mat=new MeshBasicMaterial();
  const meshes=hulls.map(hull=>new Mesh(hull,mat));
  const trace=(x,z)=>new Raycaster(new Vector3(x,4,z),new Vector3(0,-1,0)).intersectObjects(meshes);
  assert.equal(trace(1,-1).length,0);
  assert.ok(trace(-1.75,-1.2).length>0);
  geometry.dispose();visual.dispose();mat.dispose();
  for(const hull of hulls)hull.dispose();
});

test('sweep rejects repeated and crossing route points',()=>{
  assert.match(validateSketch({...profile,path:[[0,0],[0,0]]}),/points du trajet/);
  assert.match(validateSketch({...profile,path:[[-1,-1],[1,1],[-1,1],[1,-1]]}),/trajet se croise/);
});
