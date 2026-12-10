import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {boxCollider,palmContact} from '../gorilla-lab/physics.js';
import {createPlayerStep} from '../gorilla-lab/player-step.js';
import {applySwimStroke} from '../gorilla-lab/swim-stroke.js';
import {applyWaterMotion} from '../gorilla-lab/water.js';

function collisionBox(position,half,quaternion=new T.Quaternion()){
  return {
    position,half,min:half.clone().negate(),quaternion,
    mesh:{position,quaternion,visible:true},
    shape:boxCollider(half),friction:1,
  };
}

function makeWaterVolume(top=.30){
  return {
    top,bottom:-3,amplitude:0,flowX:0,flowZ:0,
    config:{density:1.0,drag:2.4,current:0,verticalCurrent:0,propulsion:1.0},
  };
}

test('fast energetic swim strokes clamp cleanly to 9 m/s instead of dropping, while rejecting tracking spikes',()=>{
  const dt=1/72;
  for(const [heading,lookY,dir] of [
    [0,0,new T.Vector3(0,0,-1)],
    [0.7,0.55,new T.Vector3(-0.6,0.55,-0.58).normalize()],
    [Math.PI,-0.6,new T.Vector3(0.3,-0.6,0.74).normalize()],
  ]){
    const ref=new T.Vector3();
    const refStroke=dir.clone().multiplyScalar(9);
    assert.equal(applySwimStroke(ref,refStroke,heading,'left',1,dt,lookY),true);
    assert.ok(ref.length()>.15,'9 m/s reference stroke produces solid thrust');

    for(const speed of [10,12,15,17.5]){
      const velocity=new T.Vector3();
      const fast=dir.clone().multiplyScalar(speed);
      const before=fast.clone();
      assert.equal(applySwimStroke(velocity,fast,heading,'left',1,dt,lookY),true,`stroke at ${speed} m/s should clamp, not drop`);
      assert.ok(velocity.distanceTo(ref)<1e-9,`stroke at ${speed} m/s should match clamped 9 m/s thrust`);
      assert.ok(fast.distanceTo(before)<1e-12,'input stroke vector must not be mutated');
    }
  }

  // Tracking spikes (>= 18 m/s), slow jitter, NaN, and invalid dt still return false with zero velocity change.
  const v=new T.Vector3();
  assert.equal(applySwimStroke(v,new T.Vector3(0,18,0),0,'left',1,dt),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,20,0),0,'left',1,dt),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0.1,0,0),0,'left',1,dt),false);
  assert.equal(applySwimStroke(v,new T.Vector3(NaN,0,0),0,'left',1,dt),false);
  assert.equal(applySwimStroke(v,new T.Vector3(Infinity,0,0),0,'left',1,dt),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,0,-3),0,'left',1,0),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,0,-3),0,'left',1,-0.01),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,0,-3),0,'left',1,0.2),false);
  assert.equal(v.length(),0);
});

test('VR inWater free swimming preserves swim velocity without air gravity, then rim grab hoists and launches seamlessly out of water',()=>{
  const rate=90,dt=1/rate,gravity=9.81,headY=.85;
  const settings={size:5,arms:5,grip:5,slide:3,jump:5,weight:5,movement:true};
  // Pool deck / rim with top at y = 0.40, extending forward from z = -0.35 to -2.35; water top at y = 0.30.
  const rim=collisionBox(new T.Vector3(0,-0.60,-1.35),new T.Vector3(2,1.0,1.0));
  const volume=makeWaterVolume(.30);
  const left={valid:true,side:'left',mesh:{quaternion:new T.Quaternion()},target:new T.Vector3()};
  const right={valid:true,side:'right',mesh:{quaternion:new T.Quaternion()},target:new T.Vector3()};
  const hands=[left,right];
  const locomotion=new GorillaLocomotion(T.Vector3,hands,palmContact);

  const body=new T.Vector3(0,-0.35,0);
  const velocity=new T.Vector3();
  const delta=new T.Vector3();
  const head=new T.Vector3();
  const swimSamples=[{point:new T.Vector3(),volume:null},{point:new T.Vector3(),volume:null}];
  const swimPoint=new T.Vector3(),swimStroke=new T.Vector3();
  let swimmingLast=true;

  function stepFrame(leftLocal,rightLocal){
    const immersion=T.MathUtils.clamp((volume.top-body.y)/Math.max(.5,headY),0,1);
    const swimming=immersion>(swimmingLast?.20:.27);
    // Gorilla VR mode must NOT call locomotion.reset() on water<->land transitions.
    swimmingLast=swimming;
    head.set(body.x,body.y+headY,body.z);
    left.target.copy(leftLocal).add(body);
    right.target.copy(rightLocal).add(body);

    locomotion.move({head,dt,inputDt:dt,gravity,settings,boxes:[rim],velocity,movement:delta,reach:1.25,inWater:swimming});

    if(swimming){
      for(const [i,h] of hands.entries()){
        const sample=swimSamples[i];
        if(h.surface){sample.volume=null;continue;}
        const wet=h.target.y<=volume.top?volume:null;
        if(wet){
          swimPoint.copy(h.target).sub(body);
          if(sample.volume===wet){
            swimStroke.copy(sample.point).sub(swimPoint).multiplyScalar(1/dt);
            applySwimStroke(velocity,swimStroke,0,h.side,wet.config.propulsion,dt,0);
          }
          sample.point.copy(swimPoint);
        }
        sample.volume=wet;
      }
      if(locomotion.contacts===0){
        applyWaterMotion(velocity,volume,immersion,dt,gravity);
        velocity.clampLength(0,6+volume.config.propulsion*1.5);
        delta.copy(velocity).multiplyScalar(dt);
      }
    }else{
      for(const sample of swimSamples)sample.volume=null;
    }

    body.add(delta);
    const result=locomotion.finish(delta,velocity,0);
    return {swimming,immersion,result,delta:delta.clone()};
  }

  // Phase 1: Free swimming away from the rim (0 solid contacts).
  // Seed hand in water, then pull hand backward (z increases -> reaction is -z forward).
  stepFrame(new T.Vector3(-0.25,0.45,0.20),new T.Vector3(0.25,0.45,0.20));
  const vyBefore=velocity.y;
  for(let i=1;i<=10;i++){
    const z=0.20+i*0.03;
    const f=stepFrame(new T.Vector3(-0.25,0.45,z),new T.Vector3(0.25,0.45,z));
    assert.equal(f.swimming,true);
    assert.equal(locomotion.contacts,0);
  }
  assert.ok(velocity.z<-0.3,'free wet hand strokes propel forward in water');
  assert.ok(velocity.y>=vyBefore-0.25,'inWater:true with 0 contacts must not apply full air gravity fall');

  // Phase 2: Move next to pool rim, plant right hand on solid rim top (y=0.40) while left hand stays free in water.
  body.set(0,-0.25,0.05);
  velocity.set(0,0,0);
  const startBodyY=body.y;
  // First contact: right hand reaches forward onto rim top (world y ~ 0.38 -> penetrates top at 0.40).
  const grab=stepFrame(new T.Vector3(-0.25,0.40,0.10),new T.Vector3(0.25,0.63,-0.45));
  assert.equal(grab.swimming,true,'still swimming when grabbing rim');
  assert.equal(locomotion.contacts,1,'right hand must anchor to solid pool rim while swimming');
  assert.equal(right.surface,rim);
  assert.equal(left.surface,null);
  assert.equal(swimSamples[1].volume,null,'anchored hand must clear swim sample and skip swim stroke');

  // Pull right hand downward firmly to hoist body UP and OUT of water across the swimming->dry boundary!
  let sawExitTransition=false;
  let launched=false;
  let maxLaunchVy=0;
  let rightY=0.63;
  for(let i=0;i<24;i++){
    rightY-=0.032;
    const prevSwim=swimmingLast;
    const f=stepFrame(new T.Vector3(-0.25,0.40,0.10),new T.Vector3(0.25,rightY,-0.45));
    if(prevSwim&&!f.swimming)sawExitTransition=true;
    if(f.result.launched){
      launched=true;
      maxLaunchVy=Math.max(maxLaunchVy,velocity.y);
      break;
    }
  }
  assert.ok(body.y>startBodyY+0.25,`pulling on rim must lift body significantly (lifted ${(body.y-startBodyY).toFixed(3)}m)`);
  assert.ok(sawExitTransition||body.y>=volume.top-0.20*headY,'hoisting on rim exits water or reaches surface cleanly');
  if(!launched){
    // Release hand away from rim to complete launch if still planted.
    const release=stepFrame(new T.Vector3(-0.25,0.40,0.10),new T.Vector3(0.25,rightY+0.25,-0.20));
    launched=release.result.launched;
    maxLaunchVy=Math.max(maxLaunchVy,velocity.y);
  }
  assert.equal(launched,true,'pushing/hoisting off pool rim must launch cleanly out of water');
  assert.ok(maxLaunchVy>1.2,`rim launch should propel upward cleanly (got vy=${maxLaunchVy.toFixed(2)})`);
});

test('VR Gorilla push-off from an underwater pool floor launches cleanly while submerged',()=>{
  const rate=90,dt=1/rate,gravity=9.81;
  const settings={size:5,arms:5,grip:5,slide:3,jump:5,weight:5,movement:true};
  const floor=collisionBox(new T.Vector3(0,-0.5,0),new T.Vector3(5,0.5,5));
  const hand={valid:true,side:'right',mesh:{quaternion:new T.Quaternion()},target:new T.Vector3()};
  const locomotion=new GorillaLocomotion(T.Vector3,[hand],palmContact);

  const body=new T.Vector3(0,0.02,0);
  const velocity=new T.Vector3();
  const delta=new T.Vector3();
  const head=new T.Vector3();

  let hadContact=false,launched=false;
  // Approach floor and push down hard while fully submerged (inWater: true).
  const heights=[0.12,0.02,-0.06,-0.14,-0.22,-0.30];
  for(const y of heights){
    head.set(body.x,body.y+0.85,body.z);
    hand.target.set(0.20,y,-0.15).add(body);
    locomotion.move({head,dt,inputDt:dt,gravity,settings,boxes:[floor],velocity,movement:delta,reach:1.25,inWater:true});
    if(locomotion.contacts>0)hadContact=true;
    body.add(delta);
    const res=locomotion.finish(delta,velocity,0);
    if(res.launched){launched=true;break;}
  }
  if(!launched){
    // Lift hand away to trigger release launch if push stayed planted.
    head.set(body.x,body.y+0.85,body.z);
    hand.target.set(0.20,0.25,-0.15).add(body);
    locomotion.move({head,dt,inputDt:dt,gravity,settings,boxes:[floor],velocity,movement:delta,reach:1.25,inWater:true});
    body.add(delta);
    launched=locomotion.finish(delta,velocity,0).launched;
  }

  assert.equal(hadContact,true,'hand must make solid contact with pool floor when inWater:true');
  assert.equal(launched,true,'pushing off pool floor while inWater:true must launch');
  assert.ok(velocity.y>1.2,`underwater floor push-off should launch upward (got vy=${velocity.y.toFixed(2)})`);
});

test('tryPlayerStep assists stepping onto a pool rim when swimming/climbing at the surface',()=>{
  const tryStep=createPlayerStep();
  // Pool deck top at y = 0.25, water at y = 0.0, player feet at y = -0.25 moving toward rim at z = -0.5.
  const deck=collisionBox(new T.Vector3(0,-0.25,-1.5),new T.Vector3(3,0.5,1.0));
  const movement=new T.Vector3(0,0.01,-0.12);
  const stepped=tryStep({
    position:new T.Vector3(0,0.60,-0.35),
    feetY:-0.25,
    headHeight:0.85,
    movement,
    boxes:[deck],
    swimming:true,
    minFeet:-0.48,
  });
  assert.equal(stepped,true,'tryPlayerStep should lift player onto reachable pool rim');
  assert.ok(movement.y>=0.50,'movement.y should lift feet above rim height');
});

test('main.js integrates VR Gorilla swimming with inWater:true, solid contact, finish(), seamless exit, and rim step',()=>{
  const src=readFileSync(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
  assert.match(src,/if\(!\(inVR&&settings\.vrTravel===1\)\)locomotion\.reset\(\)/,'VR Gorilla mode must not reset locomotion on swimming transitions');
  assert.match(src,/locomotion\.move\(\{head:worldHead,dt,inputDt,gravity,settings,boxes:handBoxes,velocity,movement:delta,reach:armSegmentLength\(\)\*2\+\.16,inWater:true\}\)/,'VR swimming must call locomotion.move with inWater:true');
  assert.match(src,/if\(useGorilla&&h\.surface\)\{[\s\S]*?sample\.volume=null;[\s\S]*?continue;/,'anchored solid hands must skip applySwimStroke');
  assert.match(src,/if\(!useGorilla\|\|locomotion\.contacts===0\)\{[\s\S]*?applyWaterMotion\(/,'water motion must only override delta when locomotion.contacts === 0');
  assert.match(src,/if\(inVR&&settings\.vrTravel===1\)\{[\s\S]*?locomotion\.finish\(appliedMove,velocity,viewOffsetDelta\)/,'locomotion.finish must run in VR Gorilla mode both on land and in water');
  assert.doesNotMatch(src,/if\(inVR&&settings\.vrTravel===1&&!swimming\)/,'old !swimming gate on locomotion.finish must be removed');
  assert.match(src,/\(!inVR\|\|settings\.vrTravel===2\|\|swimming\)/,'tryPlayerStep must remain enabled while swimming in VR');
});
