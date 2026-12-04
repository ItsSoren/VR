import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Quaternion,Vector2,Vector3} from 'three';
import {createTeleportTrace,readMoveStick,teleportGesture,walkWithStick} from '../gorilla-lab/vr-travel.js';

const box=(x,y,z,w,h,d)=>({
  position:new Vector3(x,y,z),quaternion:new Quaternion(),half:new Vector3(w/2,h/2,d/2),
  min:new Vector3(-w/2,-h/2,-d/2),friction:.8,
});
const floor=box(0,-.2,0,14,.4,14);
const origin=new Vector3(0,.84,0);
const forward=new Vector3(0,0,-1);

test('XR stick ignores dead zone and keeps diagonal speed bounded on both mappings',()=>{
  const out=new Vector2();
  assert.deepEqual(readMoveStick({axes:[1,1,.1,.1]},out).toArray(),[0,0]);
  assert.ok(Math.abs(readMoveStick({axes:[1,-1]},out).length()-1)<1e-10);
  assert.deepEqual(readMoveStick({axes:[1,NaN]},out).toArray(),[0,0]);
  assert.deepEqual(readMoveStick(undefined,out).toArray(),[0,0]);
});

test('joystick walks in the headset heading, follows a slope and retains gravity in the air',()=>{
  const stick=new Vector2(0,-1),velocity=new Vector3(),delta=new Vector3(),scratch=new Vector3();
  const support={normal:new Vector3(.5,Math.sqrt(.75),0)};
  walkWithStick(stick,Math.PI/2,1.8,.03,9.81,true,support,velocity,delta,scratch);
  assert.ok(delta.x<0&&delta.y>0&&Math.abs(delta.z)<1e-9);
  const rise=velocity.y;
  walkWithStick(stick,Math.PI/2,1.8,.03,9.81,false,support,velocity,delta,scratch);
  assert.ok(Math.abs(velocity.y-(rise-.03*9.81))<1e-9);
});

test('teleport commits exactly once and requires neutral after a tracking loss or cancellation',()=>{
  const state={};
  assert.equal(teleportGesture(state,-1),null);
  teleportGesture(state,0);
  assert.equal(teleportGesture(state,-.9),'aim');
  assert.equal(teleportGesture(state,-.35),'aim');
  assert.equal(teleportGesture(state,0),'release');
  assert.equal(teleportGesture(state,0),null);
  assert.equal(teleportGesture(state,-1),'aim');
  assert.equal(teleportGesture(state,0,false),null);
  assert.equal(teleportGesture(state,-1),null);
  teleportGesture(state,0);
  assert.equal(teleportGesture(state,-1),'aim');
  assert.equal(teleportGesture(state,.8),null);
  assert.equal(teleportGesture(state,0),null);
  assert.equal(teleportGesture(state,-1),'aim');
  assert.equal(teleportGesture(state,-.38,true,.76),null);
  assert.equal(teleportGesture(state,0),null);
});

test('teleport has a dry, supported target and cannot cross a thin wall, land under a low ceiling or fall into a void',()=>{
  const trace=createTeleportTrace();
  const allowed=()=>true;
  const dry=trace(origin,forward,[floor],.8,allowed);
  assert.equal(dry.valid,true);
  const target=dry.landing.clone();
  assert.ok(target.z<-2&&target.z>-3);
  assert.ok(target.y>=0&&target.y<.08);
  assert.equal(trace(origin,forward,[floor,box(0,1,-1,2,2,.02)],.8,allowed).valid,false);
  assert.equal(trace(origin,forward,[floor,box(target.x,.68,target.z,.6,.18,.6)],.8,allowed).valid,false);
  assert.equal(trace(origin,forward,[],.8,allowed).valid,false);
  assert.equal(trace(origin,forward,[floor],.8,()=>false).valid,false);
  assert.equal(trace(origin,forward,[floor],.8,allowed,[box(target.x,.19,target.z,.5,.38,.5)]).valid,false);
});
