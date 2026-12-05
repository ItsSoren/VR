import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Vector3,Quaternion} from 'three';
import {solve} from '../gorilla-lab/physics.js';
import {createPlayerStep} from '../gorilla-lab/player-step.js';

function box(x,y,z,w,h,d){
  const half=new Vector3(w,h,d).multiplyScalar(.5);
  return {position:new Vector3(x,y,z),half,min:half.clone().negate(),quaternion:new Quaternion(),friction:.8};
}

function run(boxes,{start=[0,0,.5],speed=5.4,total=2}={}){
  const step=createPlayerStep(),feet=new Vector3(...start),velocity=new Vector3(0,0,-speed);
  const movement=new Vector3(),position=new Vector3(),probe=new Vector3(),before=new Vector3(),headHeight=.87;
  const heights=[.18,.87*.57,.87],radii=[.18,.17,.105];
  const dt=1/60;
  let grounded=true,steps=0;
  for(let i=0;i<total/dt;i++){
    velocity.z+=(-speed-velocity.z)*(1-Math.exp(-dt*13));
    if(grounded)velocity.y=0;
    else velocity.y-=9.81*dt;
    movement.copy(velocity).multiplyScalar(dt);
    if(grounded)movement.y-=9.81*dt*dt;
    position.copy(feet);position.y+=headHeight;
    if(grounded&&step({position,feetY:feet.y,headHeight,movement,boxes})){steps++;velocity.y=0;}
    feet.add(movement);grounded=false;
    for(let i=0;i<heights.length;i++){
      probe.copy(feet);probe.y+=heights[i];before.copy(probe);
      if(solve(probe,radii[i],boxes,velocity,0,9,dt)&&i===0)grounded=true;
      solve(probe,radii[i],boxes,velocity,0,9,dt);
      feet.add(probe.sub(before));
    }
  }
  return {feet,steps};
}

test('PC sprint and left-stick walking climb 20 cm solid treads without jumping',()=>{
  const stairs=[box(0,-.2,0,4,.4,20)];
  for(let i=0;i<10;i++){
    const height=(i+1)*.2;
    stairs.push(box(0,height/2,-.18-i*.36,2,height,.36));
  }
  stairs.push(box(0,1,-5.7,2,2,4.2));
  for(const speed of [5.4,1.8]){
    const {feet,steps}=run(stairs,{speed,total:speed===5.4?1.45:3.6});
    assert.ok(steps>=8,`only ${steps} steps at ${speed} m/s, feet at ${feet.toArray()}`);
    assert.ok(feet.y>1.98&&feet.z<-3.6,`failed climb at ${speed} m/s, feet at ${feet.toArray()}`);
  }
});

test('walking cannot step above the limit, under a low ceiling or into obstacles',()=>{
  const floor=box(0,-.1,0,4,.2,6);
  const riser=box(0,.1,-.5,2,.2,1);
  const wall=box(0,.48,-.5,2,.96,1);
  assert.ok(run([floor,wall],{total:.65}).feet.z>.1);
  const step=createPlayerStep(),position=new Vector3(0,.87,.185);
  const movement=new Vector3(0,0,-.035);
  assert.ok(step({position,feetY:0,headHeight:.87,movement,boxes:[floor,riser]}));
  movement.y=0;
  const ceiling=box(0,1.12,.08,2,.18,.7);
  assert.equal(step({position,feetY:0,headHeight:.87,movement,boxes:[floor,riser,ceiling]}),false);
  assert.equal(movement.y,0);
});

test('near-surface swimmers can clear a low rim, while deep swimmers and walls stay blocked',()=>{
  const step=createPlayerStep(),position=new Vector3(0,.4,.18),movement=new Vector3(0,0,-.04);
  const params={position,headHeight:.85,movement,swimming:true,minFeet:-.62};
  const rim=box(0,-.55,-.8,2,1.1,1.6);
  assert.ok(step({...params,feetY:-.45,boxes:[rim]}));
  assert.ok(movement.y>.45&&movement.y<.5);
  movement.y=0;
  assert.equal(step({...params,feetY:-.75,boxes:[rim]}),false);
  const wall=box(0,.35,-.8,2,2.9,1.6);
  assert.equal(step({...params,feetY:-.45,boxes:[wall]}),false);
});
