import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Quaternion} from 'three';
import {normalizeStage,advancePlatform,carry,signalCourse,fraction} from '../gorilla-lab/stage.js';
import {parseMap} from '../gorilla-lab/map-format.js';
import {createEntitySimulation} from '../gorilla-lab/creature-runtime.js';

test('SIGNAL 03 • JSON round-trip',()=>{
 const map=parseMap(signalCourse()),restored=parseMap(JSON.parse(JSON.stringify(map)));
 assert.deepEqual(restored,map);
 assert.equal(map.pieces.filter(p=>p.caption).length,2);
 assert.equal(map.entities[0].freezeGaze,true);
 assert.equal(map.pieces[1].shuttle.z,-8);
});
test('Reject incompatible shapes, clamp timing and distance',()=>{
 const shuttle={x:9000,seconds:-10,pause:-1};
 for(const extra of [{solid:false},{terrain:{}},{pitch:1},{model:{}},{primitive:'sphere'}])
   assert.deepEqual(normalizeStage({shuttle,...extra}),{});
 const result=normalizeStage({shuttle}).shuttle;
 assert.equal(result.x,100);assert.ok(result.seconds>=100*Math.PI/6);assert.equal(result.pause,0);
 assert.equal(normalizeStage({solid:false,caption:{text:'A'.repeat(500),duration:80}}).caption.text.length,120);
});
test('Platforms hold at each endpoint and reverse',()=>{
 const s={seconds:4,pause:2};
 assert.deepEqual([0,2,6,8,12].map(t=>fraction(t,s)),[0,0,1,1,0]);
});
for(const fps of [30,72,90,120])test('Moving support and tracked hand • '+fps+' Hz',()=>{
 const piece=parseMap(signalCourse()).pieces[1],collider={position:new Vector3().copy(piece),travel:new Vector3()};
 const rig={position:new Vector3()},head=new Vector3(0,1.6,0),hand={tracked:true,hand:{surface:collider},previousTarget:new Vector3(),previousPalm:new Vector3()};
 for(let i=1;i<=40*fps;i++){
  advancePlatform({piece,collider},i/fps);
  carry(collider,rig,head,[hand]);
  assert.ok(Math.abs(rig.position.y-collider.position.y-.2)<1e-8);
  assert.ok(Math.abs(hand.previousPalm.z-collider.position.z)<1e-8);
  assert.ok(Math.abs(head.y-rig.position.y-1.6)<1e-8);
 }
 assert.equal(carry(null,rig,head,[]),false);
});
const host={id:0,x:0,y:1.5,z:0,yaw:0},guest={...host,id:42,z:-.6};
const wall={position:new Vector3(0,1,-.3),half:new Vector3(2,2,.05),quaternion:new Quaternion()};
function sim(options,callback){
 const s=createEntitySimulation(callback);s.set([{...parseMap(signalCourse()).entities[0],x:0,y:0,z:-4,flying:true,leash:0,...options}]);return s;
}
test('A watched creature resumes chasing after the player turns',()=>{
 const s=sim({});
 for(let i=0;i<8;i++)s.update(.07,[host],[]);
 assert.equal(s.poses[0].z,-4);
 for(let i=0;i<8;i++)s.update(.07,[{...host,yaw:Math.PI}],[]);
 assert.ok(s.poses[0].z>-4);
});
test('Host captures only a nearby guest, respecting walls and cooldown',()=>{
 const hits=[],s=sim({hostKiller:true},p=>hits.push(p.id));
 s.update(.08,[host],[],true);s.update(.08,[host,{...guest,z:-3}],[],true);
 s.update(.08,[host,guest],[wall],true);assert.deepEqual(hits,[]);
 for(let i=0;i<35;i++)s.update(.07,[host,guest],[],true);
 assert.deepEqual(hits,[42]);assert.equal(s.poses[0].caught,42);
});
test('Only one host role per map',()=>{
 const m=signalCourse();m.entities[0].hostKiller=true;m.entities.push({...m.entities[0]});
 assert.equal(parseMap(m).entities.filter(d=>d.hostKiller).length,1);
});