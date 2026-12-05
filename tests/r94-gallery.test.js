import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Vector3} from 'three';
import {createExcavation} from '../gorilla-lab/excavation.js';
import {parseMap} from '../gorilla-lab/map-format.js';
import {handContact} from '../gorilla-lab/physics.js';
import {createValidationCourse} from '../gorilla-lab/validation-course.js';

test('the Aqueduct gallery preserves its ceiling, opens at player height, and resets its front',()=>{
  const map=parseMap(JSON.stringify(createValidationCourse()));
  const piece=map.pieces.find(piece=>piece.excavation?.profile==='gallery');
  const volume=createExcavation(piece);
  const contact=new Vector3(),normal=new Vector3();
  const sweep=(start,end,radius)=>handContact(start,end,radius,volume.colliders,contact,normal);
  const front=piece.z+piece.d/2+.1,back=piece.z-piece.d/2-.1;
  const entrance=new Vector3(piece.x,1.05,front),exit=new Vector3(piece.x,1.05,back);
  assert.ok(sweep(entrance,exit,.1));
  assert.equal(volume.strike(contact,1,normal),false);
  for(let strike=0;strike<25&&sweep(entrance,exit,.1);strike++){
    assert.ok(volume.strike(contact,14,normal));
  }
  for(const height of [.25,.85,1.5]){
    for(const offset of [-.35,0,.35]){
      assert.equal(sweep(new Vector3(piece.x+offset,height,front),new Vector3(piece.x+offset,height,back),.12),null);
    }
  }
  assert.ok(sweep(new Vector3(piece.x,4,piece.z),new Vector3(piece.x,1.7,piece.z),.1));
  assert.equal(volume.strike(contact,14,normal),false);
  volume.reset();
  assert.ok(sweep(entrance,exit,.1));
  volume.geometry.dispose();
});
