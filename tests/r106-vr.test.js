import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Quaternion} from 'three';
import {encodeAvatar,decodeAvatar,encodePose} from '../gorilla-lab/cloud-link.js';
import {applySwimStroke,swimStickDirection} from '../gorilla-lab/swim-stroke.js';
import {bodyProxyHeight,bodyProxyRadius,standingEyeHeight,vrTorsoStretch} from '../gorilla-lab/player-pose.js';

test('a complete vertical and horizontal stroke produces real thrust instead of cancelling',()=>{
  for(const heading of [0,.8,Math.PI]){
    const velocity=new Vector3();
    const push=new Vector3(-Math.sin(heading)*2,2,-Math.cos(heading)*2);
    for(let i=0;i<18;i++)applySwimStroke(velocity,push,heading,'left',1,1/72);
    const power=velocity.clone();
    for(let i=0;i<18;i++)applySwimStroke(velocity,push.clone().negate(),heading,'left',1,1/72);
    assert.ok(velocity.y>power.y*.8);
    assert.ok(velocity.dot(power)>power.lengthSq()*.8);
  }
});
test('tracking spikes are ignored and deliberate downward strokes remain possible',()=>{
  const velocity=new Vector3();
  assert.equal(applySwimStroke(velocity,new Vector3(0,20,0),0,'left',1,1/72),false);
  assert.equal(velocity.length(),0);
  applySwimStroke(velocity,new Vector3(0,-2,-2),0,'left',1,1/72,-.9);
  assert.ok(velocity.y<-.05&&velocity.z<0);
});
test('compact VR body uses smaller tangent foot proxy and head-relative torso',()=>{
  assert.equal(bodyProxyHeight(0,.8,true),bodyProxyRadius(0,true));
  assert.ok(bodyProxyRadius(0,true)<bodyProxyRadius(0,false));
  assert.ok(bodyProxyHeight(1,.8,true)>.4);
  assert.ok(bodyProxyHeight(1,.3,true)<.3);
  assert.ok(standingEyeHeight(5,true)<standingEyeHeight(5,false));
  assert.ok(vrTorsoStretch>=.45&&vrTorsoStretch<=.55);
});

test('remote menu status uses reserved avatar bits and does not extend packets',()=>{
  const time=Date.now();
  const pose=encodePose({time,id:1234567,x:0,y:0,z:0,yaw:0,map:4321},true);
  const data={head:new Quaternion(),height:.7,armSpan:.8,bodySize:5};
  const a=encodeAvatar(pose,data,null,{version:6,ready:true});
  const b=encodeAvatar(pose,{...data,menuOpen:true},null,{version:6,ready:true});
  assert.equal(a.length,b.length);
  assert.notEqual(a,b);
  const decoded=decodeAvatar(b,time);
  assert.equal(decoded?.avatar?.bodySize,5);
  assert.equal(decoded?.avatar?.menuOpen,true);
  assert.equal(decodeAvatar(a,time)?.avatar?.menuOpen,undefined);
});

test('gaze-directed strokes retain thrust for a complete dive, ascent or horizontal cycle',()=>{
  for(const lookY of [-1,-.95,-.5,0,.5,.95,1])for(const heading of [0,.9,Math.PI]){
    const forward=new Vector3(-Math.sin(heading)*Math.sqrt(1-lookY*lookY),lookY,-Math.cos(heading)*Math.sqrt(1-lookY*lookY));
    const velocity=new Vector3(),push=forward.clone().multiplyScalar(3);
    for(let i=0;i<18;i++)applySwimStroke(velocity,push,heading,'right',1,1/72,lookY);
    const before=velocity.dot(forward);
    push.negate();
    for(let i=0;i<18;i++)applySwimStroke(velocity,push,heading,'right',1,1/72,lookY);
    assert.ok(velocity.dot(forward)>before*.85);
    assert.ok(velocity.clone().cross(forward).length()<1e-9);
    assert.ok(swimStickDirection(new Vector3(),0,-1,heading,lookY).distanceTo(forward)<1e-9);
  }
});
