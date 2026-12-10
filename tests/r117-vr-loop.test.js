import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {applySwimStroke,swimStickDirection} from '../gorilla-lab/swim-stroke.js';
import {applyWaterMotion} from '../gorilla-lab/water.js';
import {boxCollider,handContact} from '../gorilla-lab/physics.js';
import {TRACKING_GAP_SECONDS} from '../gorilla-lab/locomotion.js';
import {createSettings} from '../gorilla-lab/game-settings.js';
import {
  bodyProxyHeight,
  bodyProxyRadius,
  computeFrameStep,
  standingEyeHeight,
  sweepHeadSlide,
  vrHeadDrop,
} from '../gorilla-lab/player-pose.js';

function makeBox(position,half,quaternion=new T.Quaternion()){
  return {
    position,half,min:half.clone().negate(),quaternion,
    mesh:{position,quaternion,visible:true},
    shape:boxCollider(half),friction:1,
  };
}

function makeSweepScratch(){
  return {
    start:new T.Vector3(),end:new T.Vector3(),hit:new T.Vector3(),normal:new T.Vector3(),
    rem:new T.Vector3(),firstNormal:new T.Vector3(),crease:new T.Vector3(),
    segStart:new T.Vector3(),segEnd:new T.Vector3(),
  };
}

test('applySwimStroke produces identical velocity impulse across 45/60/72/90/120 Hz and variable hitch frames',()=>{
  const totalTime=0.5;
  const cases=[
    {label:'forward breaststroke',disp:new T.Vector3(0.25,0.10,1.20),heading:0,side:'left',lookY:0},
    {label:'angled dive stroke',disp:new T.Vector3(-0.60,-0.80,0.70),heading:0.85,side:'right',lookY:-0.65},
    {label:'upward ascent stroke',disp:new T.Vector3(0.15,1.10,-0.40),heading:Math.PI,side:'left',lookY:0.75},
    {label:'clamped fast 12 m/s stroke',disp:new T.Vector3(0,0,6.0),heading:0.3,side:'right',lookY:0.15},
  ];
  // Build dt schedules whose total duration is strictly identical (0.50 s) across 45/60/72/90/120 Hz and hitch frames.
  const schedules={
    '45Hz':Array.from({length:22},()=>1/45).concat([totalTime-22/45]),
    '60Hz':Array.from({length:30},()=>1/60),
    '72Hz':Array.from({length:36},()=>1/72),
    '90Hz':Array.from({length:45},()=>1/90),
    '120Hz':Array.from({length:60},()=>1/120),
    'hitch-20Hz':Array.from({length:10},()=>0.05),
    'hitch-mixed':[0.011,0.065,0.014,0.095,0.015,0.080,0.020,0.100,0.050,0.050],
  };

  for(const c of cases){
    const results={};
    for(const [name,dts] of Object.entries(schedules)){
      const velocity=new T.Vector3();
      const stepState={};
      const prevPoint=new T.Vector3();
      const currPoint=new T.Vector3();
      const stroke=new T.Vector3();
      let elapsed=0;
      for(const rawDt of dts){
        elapsed+=rawDt;
        const {inputDt,strokeDt,gap}=computeFrameStep(rawDt,1,TRACKING_GAP_SECONDS,stepState);
        assert.equal(gap,false,`${name} frame ${rawDt}s should not trigger tracking gap`);
        // Hand moves linearly along -disp (so reaction sample.point - swimPoint is +disp).
        currPoint.copy(c.disp).multiplyScalar(-elapsed/totalTime);
        stroke.copy(prevPoint).sub(currPoint).multiplyScalar(1/inputDt);
        const applied=applySwimStroke(velocity,stroke,c.heading,c.side,1.25,strokeDt,c.lookY);
        assert.equal(applied,true,`${c.label} at ${name} should apply cleanly`);
        prevPoint.copy(currPoint);
      }
      results[name]=velocity;
    }
    const ref=results['72Hz'];
    assert.ok(ref.length()>0.5,`${c.label} reference impulse must be substantial`);
    for(const [name,vel] of Object.entries(results)){
      assert.ok(
        vel.distanceTo(ref)<1e-10,
        `${c.label}: ${name} impulse (${vel.toArray().map(n=>n.toFixed(6))}) must match 72Hz (${ref.toArray().map(n=>n.toFixed(6))})`
      );
    }
  }
});

test('applySwimStroke rejects non-finite dt, propulsion, heading, and negative propulsion safely',()=>{
  const v=new T.Vector3();
  const validStroke=new T.Vector3(0,0,-3);
  assert.equal(applySwimStroke(v,validStroke,0,'left',1,NaN),false);
  assert.equal(applySwimStroke(v,validStroke,0,'left',1,Infinity),false);
  assert.equal(applySwimStroke(v,validStroke,0,'left',NaN,1/72),false);
  assert.equal(applySwimStroke(v,validStroke,0,'left',-1,1/72),false);
  assert.equal(applySwimStroke(v,validStroke,NaN,'left',1,1/72),false);
  assert.equal(v.length(),0);
  // Zero propulsion is safe (no NaN, zero delta).
  assert.equal(applySwimStroke(v,validStroke,0,'left',0,1/72),true);
  assert.equal(v.length(),0);
});

test('VR swim loop with water drag and midpoint integration stays frame-rate invariant across 45/60/72/90/120 Hz',()=>{
  const volume={
    top:1,bottom:-3,amplitude:0,flowX:0,flowZ:0,
    config:{density:1.0,drag:2.4,current:0,verticalCurrent:0,propulsion:1.0},
  };
  const immersion=0.75,gravity=9.81,totalTime=0.5;
  const strokeSpeed=new T.Vector3(0,0,-3.2);
  const outcomes={};

  for(const hz of [45,60,72,90,120]){
    const dt=1/hz;
    const steps=Math.round(totalTime*hz);
    const velocity=new T.Vector3();
    const prior=new T.Vector3();
    const pos=new T.Vector3();
    for(let i=0;i<steps;i++){
      const stepDt=i===steps-1?totalTime-i*dt:dt;
      applySwimStroke(velocity,strokeSpeed,0,'left',volume.config.propulsion,stepDt,0);
      prior.copy(velocity);
      applyWaterMotion(velocity,volume,immersion,stepDt,gravity);
      velocity.clampLength(0,6+volume.config.propulsion*1.5);
      pos.addScaledVector(prior,0.5*stepDt).addScaledVector(velocity,0.5*stepDt);
    }
    outcomes[hz]={vz:velocity.z,distZ:pos.z};
  }
  const ref=outcomes[72];
  assert.ok(ref.distZ<-0.5,'swimmer must travel forward significantly');
  for(const hz of [45,60,72,90,120]){
    const relVel=Math.abs(outcomes[hz].vz-ref.vz)/Math.abs(ref.vz);
    const relDist=Math.abs(outcomes[hz].distZ-ref.distZ)/Math.abs(ref.distZ);
    assert.ok(relVel<0.025,`${hz}Hz velocity drift too large: ${(relVel*100).toFixed(2)}%`);
    assert.ok(relDist<0.025,`${hz}Hz distance drift too large: ${(relDist*100).toFixed(2)}%`);
  }
});

test('computeFrameStep keeps exact real inputDt across 45-120 Hz and slow hitches without velocity spikes',()=>{
  const out={};
  // Normal VR refresh rates: simDt === inputDt === dt === strokeDt.
  for(const hz of [45,60,72,90,120]){
    const actual=1/hz;
    computeFrameStep(actual,1,TRACKING_GAP_SECONDS,out);
    assert.ok(Math.abs(out.simDt-actual)<1e-12);
    assert.ok(Math.abs(out.inputDt-actual)<1e-12);
    assert.ok(Math.abs(out.dt-actual)<1e-12);
    assert.ok(Math.abs(out.strokeDt-actual)<1e-12);
    assert.equal(out.gap,false);
  }
  // Slow frame hitch (0.08s, <= 0.12s): simDt clamps to 0.035 for physics stability,
  // while inputDt and strokeDt preserve true 0.08s sample interval.
  computeFrameStep(0.08,1,TRACKING_GAP_SECONDS,out);
  assert.equal(out.simDt,0.035);
  assert.equal(out.inputDt,0.08);
  assert.equal(out.dt,0.035);
  assert.equal(out.strokeDt,0.08);
  assert.equal(out.gap,false);

  // Debug slow-mo scales dt and strokeDt while preserving real inputDt.
  computeFrameStep(0.06,0.5,TRACKING_GAP_SECONDS,out);
  assert.equal(out.simDt,0.035);
  assert.equal(out.inputDt,0.06);
  assert.equal(out.dt,0.0175);
  assert.equal(out.strokeDt,0.03);
  assert.equal(out.gap,false);

  // Lag spike above TRACKING_GAP_SECONDS sets gap=true.
  computeFrameStep(0.25,1,TRACKING_GAP_SECONDS,out);
  assert.equal(out.gap,true);
  assert.equal(out.simDt,0.035);
  assert.equal(out.inputDt,TRACKING_GAP_SECONDS);

  // Duplicate timestamp (actual === 0) or NaN falls back cleanly to 0.014s (never 0.0001s).
  computeFrameStep(0,1,TRACKING_GAP_SECONDS,out);
  assert.equal(out.inputDt,0.014);
  computeFrameStep(NaN,1,TRACKING_GAP_SECONDS,out);
  assert.equal(out.inputDt,0.014);
});

test('sweepHeadSlide stops head clipping through thin walls on lag spikes while preserving upward ledge pulls and corner slides',()=>{
  const HEAD_RADIUS=0.105;
  const scratch=makeSweepScratch();

  // 1. Huge lag spike trying to clip straight through a thin 0.08m wall at z = 0.
  const thinWall=makeBox(new T.Vector3(0,1,0),new T.Vector3(3,2,0.04));
  const prevHead=new T.Vector3(0,1.0,0.80);
  const worldHead=prevHead.clone();
  const delta=new T.Vector3(0,0,-2.50);
  const vel=new T.Vector3(0,0,-12);
  const hit=sweepHeadSlide(prevHead,worldHead,delta,vel,HEAD_RADIUS,[thinWall],handContact,scratch);
  assert.equal(hit,true,'lag-spike sweep through thin wall must be blocked');
  const finalZ=worldHead.z+delta.z;
  assert.ok(finalZ>=0.04+HEAD_RADIUS-0.002,`head must remain outside front wall face (got z=${finalZ.toFixed(4)})`);
  assert.ok(vel.z>=-1e-9,'inward velocity into wall must be removed');

  // 2. Pulling straight UP along a vertical wall while head grazes slightly inward:
  // must push head out of wall AND preserve 100% of upward pull (never block ledge climbing!).
  const climbWall=makeBox(new T.Vector3(0,1,-0.5),new T.Vector3(3,2,0.5)); // front face at z = 0
  const climbPrev=new T.Vector3(0,0.90,0.12);
  const climbHead=new T.Vector3(0,0.90,0.09); // head leaned 0.015m into wall radius
  const climbDelta=new T.Vector3(0,0.16,0);
  const climbVel=new T.Vector3(0,3.0,-0.5);
  const climbHit=sweepHeadSlide(climbPrev,climbHead,climbDelta,climbVel,HEAD_RADIUS,[climbWall],handContact,scratch);
  assert.equal(climbHit,true);
  assert.ok(climbHead.z+climbDelta.z>=HEAD_RADIUS-0.002,'head stays outside wall face');
  assert.ok(climbDelta.y>=0.158,`upward pull along wall must be preserved (got dy=${climbDelta.y.toFixed(4)})`);
  assert.ok(climbVel.y===3.0&&climbVel.z>=-1e-9,'upward velocity preserved while inward Z removed');

  // 3. 90-degree wall + ceiling corner: pulling diagonally into corner slides smoothly along X crease without clipping either plane.
  const wall=makeBox(new T.Vector3(0,1,-0.5),new T.Vector3(4,2,0.5)); // front face z = 0
  const ceiling=makeBox(new T.Vector3(0,2.5,0),new T.Vector3(4,0.5,4)); // bottom face y = 2.0
  const cornerPrev=new T.Vector3(0,1.86,0.14);
  const cornerHead=cornerPrev.clone();
  const cornerDelta=new T.Vector3(0.18,0.14,-0.14);
  const cornerVel=new T.Vector3(2.0,2.0,-2.0);
  const cornerHit=sweepHeadSlide(cornerPrev,cornerHead,cornerDelta,cornerVel,HEAD_RADIUS,[wall,ceiling],handContact,scratch);
  assert.equal(cornerHit,true);
  const resCorner=cornerHead.clone().add(cornerDelta);
  assert.ok(resCorner.z>=HEAD_RADIUS-0.003,`corner slide must stay outside wall (z=${resCorner.z.toFixed(4)})`);
  assert.ok(resCorner.y<=2.0-HEAD_RADIUS+0.003,`corner slide must stay below ceiling (y=${resCorner.y.toFixed(4)})`);
  assert.ok(cornerDelta.x>=0.17,`corner slide must preserve tangential X movement (dx=${cornerDelta.x.toFixed(4)})`);
  assert.ok(cornerVel.y<=1e-9&&cornerVel.z>=-1e-9&&Math.abs(cornerVel.x-2.0)<1e-9,'only inward corner velocity components removed');
});

test('vrHeadDrop preserves normal standing/crouching eye height and prevents deep-squat proxy inversion',()=>{
  const targetEye=standingEyeHeight(5,true);
  // Normal standing (1.70m physical): eye height equals targetEye.
  const standDrop=vrHeadDrop(1.70,targetEye,1.70,0);
  assert.ok(Math.abs((1.70-standDrop)-targetEye)<1e-9);
  // Under-surface crouch (0.34m): lowers eye cleanly by 0.34m.
  const crouchDrop=vrHeadDrop(1.70,targetEye,1.70,0.34);
  assert.ok(Math.abs((1.70-crouchDrop)-(targetEye-0.34))<1e-9);
  // Deep physical squat down to 0.70m after standing at 1.70m: virtual head stays >= 0.22m (above foot proxy!).
  const squatDrop=vrHeadDrop(1.70,targetEye,0.70,0);
  const squatEye=0.70-squatDrop;
  assert.ok(squatEye>=0.219&&squatEye>bodyProxyRadius(0,true),`deep squat must keep eye above floor proxy (got ${squatEye.toFixed(3)})`);
  assert.ok(bodyProxyHeight(2,squatEye,true)>bodyProxyHeight(0,squatEye,true),'head proxy must stay above foot proxy');
});

test('main.js VR loop, zero-lag tracking, swim stroke timing, head slide, and Quest 3 defaults invariants hold',()=>{
  const mainSrc=readFileSync(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
  const xrPalmSrc=readFileSync(new URL('../gorilla-lab/xr-palm.js',import.meta.url),'utf8');

  // 1. Tracking has no position/rotation lerp in placeTrackedPalm; visual smoothing uses exp(-dt*k).
  assert.doesNotMatch(xrPalmSrc,/\.lerp\(|slerp\(/,'placeTrackedPalm must stay raw and zero-lag');
  assert.match(mainSrc,/const blend=1-Math\.exp\(-dt\*22\);/,'finger animation must be dt-independent');
  assert.match(mainSrc,/const blend=1-Math\.exp\(-dt\*13\);/,'torso tilt smoothing must be dt-independent');

  // 2. VR loop separates simDt/inputDt/strokeDt via computeFrameStep and clears swimSamples on gaps/turns/teleports.
  assert.match(mainSrc,/computeFrameStep\(actual,speed,TRACKING_GAP_SECONDS,frameStep\)/);
  assert.match(mainSrc,/if\(inVR&&\(!pose\|\|gap\)\)\{[\s\S]*?locomotion\.reset\(\);[\s\S]*?for\(const sample of swimSamples\)sample\.volume=null;/);
  assert.match(mainSrc,/if\(sample\.volume===wet&&inputDt>0&&inputDt<=TRACKING_GAP_SECONDS\)\{[\s\S]*?applySwimStroke\(velocity,swimStroke,bodyYaw,h\.side,wet\.config\.propulsion,strokeDt,headForward\.y\)/);

  // 3. Swept head slide, safe deep-squat vrHeadDrop, zero sticky torso/head wall drag, and ceiling-checked crouch exit.
  assert.match(mainSrc,/sweepHeadSlide\(previousHead,worldHead,delta,velocity,HEAD_RADIUS,activeBoxes,handContact,headSweepScratch\)/);
  assert.match(mainSrc,/drop=vrHeadDrop\(standingHeight,targetEye,p\.y,underSurfaceCrouch\)/);
  assert.match(mainSrc,/const proxyDrag=i===0\?\(inVR&&settings\.vrTravel===1&&swimming\?0:3\+settings\.grip\):0;/);
  assert.match(mainSrc,/if\(!swimming\|\|underSurfaceCrouch>0\)\{/);

  // 4. Default Quest 3 locomotion settings match the balanced R116/R117 locomotion curve.
  const defaults=createSettings(false);
  assert.equal(defaults.jump,5);
  assert.equal(defaults.weight,5);
  assert.equal(defaults.grip,6);
  assert.equal(defaults.slide,3);
  assert.equal(defaults.arms,5);
  assert.equal(defaults.vrTravel,1);
  assert.equal(swimStickDirection(new T.Vector3(),0,-1,0,0).z,-1);
});
