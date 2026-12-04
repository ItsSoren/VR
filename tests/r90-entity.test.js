import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {createEntitySimulation} from '../gorilla-lab/creature-runtime.js';
import {defaultSculptClips} from '../gorilla-lab/sculpt-motion.js';
import {normalizeSculptReactions} from '../gorilla-lab/sculpt-reactions.js';

test('a use reaction requires an unobstructed aim from its configured side and rearms after its sequence',()=>{
  const sculpt={clips:defaultSculptClips()};
  sculpt.reactions=normalizeSculptReactions([{
    type:'use',direction:'front',radius:2,cooldown:.5,
    actions:[{type:'message',text:' Hello '},{type:'animation',slot:3}],
  }],sculpt);
  assert.equal(sculpt.reactions[0].actions[0].text,'Hello');
  assert.equal(sculpt.reactions[0].actions[0].duration,3);

  const events=[];
  const simulation=createEntitySimulation((player,entity)=>events.push([player.id,entity.id,entity.reactionRule]));
  simulation.set([
    {id:12,x:0,y:0,z:.25,yaw:0,fixed:true,sculpt},
    {id:13,x:0,y:0,z:0,yaw:0,fixed:true,sculpt},
  ]);
  const origin=new T.Vector3(0,1.1,-1.5),aim=new T.Vector3(0,0,1);
  const player={id:0,...origin};
  simulation.update(.07,[player],[]);
  assert.equal(events.length,0);

  const wall={position:new T.Vector3(0,1.1,-.2),half:new T.Vector3(.5,.8,.05),quaternion:new T.Quaternion()};
  assert.equal(simulation.interact(origin,aim,player,[wall]),false);
  assert.equal(simulation.interact(origin,new T.Vector3(1,0,0),player,[]),false);
  assert.equal(simulation.interact(origin,aim,{...player,z:1.5},[]),false);
  assert.equal(simulation.interact(origin,aim,player,[]),true);
  simulation.update(.07,[player],[]);
  assert.deepEqual(events,[[0,13,1]]);

  // Isolate the first target to test rearming without selecting the other entity behind it.
  const solo=createEntitySimulation();
  solo.set([{id:13,x:0,y:0,z:0,yaw:0,fixed:true,sculpt}]);
  assert.equal(solo.interact(origin,aim,player,[]),true);
  assert.equal(solo.interact(origin,aim,player,[]),false);
  solo.update(.07,[player],[]);
  assert.equal(solo.interact(origin,aim,player,[]),false);
  for(let i=0;i<55;i++)solo.update(.067,[player],[]);
  assert.equal(solo.interact(origin,aim,player,[]),true);
});
