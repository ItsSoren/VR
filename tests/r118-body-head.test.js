import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {boxCollider,handContact} from '../gorilla-lab/physics.js';
import {
  avatarWidth,
  bodyProxyHeight,
  bodyProxyRadius,
  calibratedHeight,
  computeBodyProportions,
  createBodyCalibration,
  resetBodyCalibration,
  standingEyeHeight,
  sweepHeadSlide,
  updateArmReachCalibration,
  updateCeilingCrouch,
  updateHeightCalibration,
  vrHeadDrop,
  vrTorsoStretch,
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

test('auto-calibration converges cleanly for short (1.45m), average (1.72m), tall (1.95m), and seated (1.15m) players',()=>{
  const dt=1/72;
  for(const [label,height] of [['seated',1.15],['short',1.45],['average',1.72],['tall',1.95]]){
    const cal=createBodyCalibration();
    assert.equal(cal.calibrated,false);
    // Simulate 1 second of stable grounded frames with subtle +-5mm breathing sway.
    for(let i=0;i<72;i++){
      const sample=height+Math.sin(i*0.2)*0.005;
      updateHeightCalibration(cal,sample,dt,true);
    }
    assert.equal(cal.calibrated,true,`${label} should be calibrated`);
    assert.ok(
      Math.abs(cal.standingHeight-height)<0.015,
      `${label} calibrated height (${cal.standingHeight.toFixed(4)}) must track ${height}m`
    );
  }

  // Smooth seated -> standing transition (stays standing for 3s) without abrupt 1-frame snap.
  const rise=createBodyCalibration(1.15);
  let maxSingleFrameRise=0;
  for(let i=0;i<72*4;i++){
    const prev=rise.standingHeight;
    updateHeightCalibration(rise,1.72,dt,true);
    maxSingleFrameRise=Math.max(maxSingleFrameRise,Math.abs(rise.standingHeight-prev));
  }
  assert.ok(rise.standingHeight>1.65,`standing up should smoothly adapt to ~1.72m (got ${rise.standingHeight.toFixed(3)})`);
  assert.ok(maxSingleFrameRise<0.012,`standing adaptation must be smooth (max frame step ${maxSingleFrameRise.toFixed(4)})`);

  // Smooth standing -> seated transition: brief 1.2s squat does NOT corrupt standing height,
  // while sustained 5s seated play adapts smoothly down toward 1.15m.
  const sit=createBodyCalibration(1.72);
  for(let i=0;i<Math.round(72*1.2);i++)updateHeightCalibration(sit,1.15,dt,true);
  assert.ok(Math.abs(sit.standingHeight-1.72)<1e-6,'brief 1.2s squat must keep standing reference intact');
  let maxSingleFrameDrop=0;
  for(let i=0;i<72*5;i++){
    const prev=sit.standingHeight;
    updateHeightCalibration(sit,1.15,dt,true);
    maxSingleFrameDrop=Math.max(maxSingleFrameDrop,Math.abs(sit.standingHeight-prev));
  }
  assert.ok(sit.standingHeight<1.25,`sustained seated play must adapt down toward 1.15m (got ${sit.standingHeight.toFixed(3)})`);
  assert.ok(maxSingleFrameDrop<0.01,`seated adaptation must be smooth (max frame step ${maxSingleFrameDrop.toFixed(4)})`);

  // Reset clears state in-place.
  resetBodyCalibration(sit);
  assert.equal(sit.calibrated,false);
  assert.ok(Number.isNaN(sit.standingHeight));
});

test('height calibration rejects transient jump spikes, headset lifts, airborne frames, and extreme outliers',()=>{
  const dt=1/72;
  const cal=createBodyCalibration(1.72);

  // 1. Extreme outliers (tracking glitches, floor drop, NaN) are completely ignored.
  for(const bad of [NaN,Infinity,-1,0.05,0.40,2.80,4.50]){
    updateHeightCalibration(cal,bad,dt,true);
  }
  assert.equal(cal.standingHeight,1.72);

  // 2. Physical jump (+0.38m arc over 0.55s) while airborne/grounded must NOT corrupt standing height.
  for(let i=0;i<40;i++){
    const phase=i/39;
    const jumpY=1.72+Math.sin(phase*Math.PI)*0.38;
    updateHeightCalibration(cal,jumpY,dt,phase<0.1||phase>0.9);
  }
  assert.ok(Math.abs(cal.standingHeight-1.72)<0.005,`jump arc must not corrupt standing height (got ${cal.standingHeight.toFixed(4)})`);

  // 3. Lifting headset to forehead (+0.42m for 0.85s) then putting it back down must NOT permanently raise standingHeight.
  for(let i=0;i<60;i++)updateHeightCalibration(cal,2.14,dt,true);
  for(let i=0;i<30;i++)updateHeightCalibration(cal,1.72,dt,true);
  assert.ok(Math.abs(cal.standingHeight-1.72)<0.005,`brief headset lift must not corrupt standing height (got ${cal.standingHeight.toFixed(4)})`);

  // 4. Legacy 2-arg calibratedHeight stays backwards-compatible.
  assert.equal(calibratedHeight(NaN,0.9),0.9);
  assert.equal(calibratedHeight(0.9,1.7),1.7);
  assert.equal(calibratedHeight(1.7,1.1),1.7);
});

test('proportional arm reach, body scale, and body proxies scale consistently across heights without breaking PC mode',()=>{
  const out={};
  const profiles=[
    {label:'seated',height:1.15,naturalReach:0.74},
    {label:'short',height:1.45,naturalReach:0.68},
    {label:'average',height:1.72,naturalReach:0.78},
    {label:'tall',height:1.95,naturalReach:0.89},
  ];

  const metrics={};
  for(const p of profiles){
    const cal=createBodyCalibration(p.height);
    const props=computeBodyProportions(cal,5,5,true,{});
    const totalReach=props.armSegment*2+0.16;
    const groundMargin=totalReach-props.targetEye;
    metrics[p.label]={...props,totalReach,groundMargin};

    // Every stature has comfortable ground reach margin (can reach the floor without hunching).
    assert.ok(
      groundMargin>=0.20&&groundMargin<=0.36,
      `${p.label} ground reach margin (${groundMargin.toFixed(3)}m) must stay consistent`
    );

    // Body proxies stay strictly ordered: foot < torso < head, and foot stays tangent to floor.
    const footR=bodyProxyRadius(0,true,props.proxyScale);
    const torsoR=bodyProxyRadius(1,true,props.proxyScale);
    const footY=bodyProxyHeight(0,props.targetEye,true,props.proxyScale);
    const torsoY=bodyProxyHeight(1,props.targetEye,true,props.proxyScale);
    const headY=bodyProxyHeight(2,props.targetEye,true,props.proxyScale);
    assert.equal(footY,footR,'foot proxy must stay tangent to floor');
    assert.ok(footY<torsoY&&torsoY<headY,`${p.label} proxies must stay ordered (${footY.toFixed(3)} < ${torsoY.toFixed(3)} < ${headY.toFixed(3)})`);
    assert.ok(torsoR>=0.105&&torsoR<=0.155,`${p.label} torso radius must stay within safe bounds`);
  }

  // Monotonic scaling across short -> average -> tall.
  assert.ok(metrics.seated.targetEye<metrics.short.targetEye);
  assert.ok(metrics.short.targetEye<metrics.average.targetEye);
  assert.ok(metrics.average.targetEye<metrics.tall.targetEye);
  assert.ok(metrics.short.bodyScale<metrics.average.bodyScale&&metrics.average.bodyScale<metrics.tall.bodyScale);
  assert.ok(metrics.short.armSegment<metrics.average.armSegment&&metrics.average.armSegment<metrics.tall.armSegment);

  // Observed natural controller reach refines armSegment smoothly (e.g. seated adult with full-length arms).
  const seatedAdult=createBodyCalibration(1.15);
  const beforeObs=computeBodyProportions(seatedAdult,5,5,true,{}).armSegment;
  const headPos={x:0,y:1.15,z:0};
  const extendedHand={x:0.25,y:0.45,z:-0.35}; // ~0.82m from head
  for(let i=0;i<120;i++)updateArmReachCalibration(seatedAdult,headPos,extendedHand,null,1/72);
  const afterObs=computeBodyProportions(seatedAdult,5,5,true,{}).armSegment;
  assert.ok(afterObs>beforeObs+0.02,`observed adult arm reach should lengthen seated armSegment (${beforeObs.toFixed(3)} -> ${afterObs.toFixed(3)})`);

  // User settings.size and settings.arms continue to act as clean fine-tuning offsets.
  const avgCal=createBodyCalibration(1.72);
  const smallSize=computeBodyProportions(avgCal,3,5,true,{});
  const largeSize=computeBodyProportions(avgCal,8,5,true,{});
  assert.ok(smallSize.targetEye<largeSize.targetEye&&smallSize.bodyScale<largeSize.bodyScale);
  const shortArms=computeBodyProportions(avgCal,5,2,true,{});
  const longArms=computeBodyProportions(avgCal,5,8,true,{});
  assert.ok(shortArms.armSegment<longArms.armSegment);

  // PC/mobile mode (inVR=false) is completely untouched even if calibration has VR data.
  computeBodyProportions(avgCal,5,5,false,out);
  assert.equal(out.targetEye,standingEyeHeight(5,false));
  assert.equal(out.bodyScale,avatarWidth(5));
  assert.equal(out.torsoScale,avatarWidth(5)*0.68);
  assert.equal(out.armSegment,0.24+5*0.036);
  assert.equal(out.proxyScale,1);
});

test('VR head tracking stays drift-free in roomscale, smooth under low ceilings, and never fights gentle head motion',()=>{
  const HEAD_RADIUS=0.105;
  const scratch=makeSweepScratch();
  const cal=createBodyCalibration(1.72);
  const props=computeBodyProportions(cal,5,5,true,{});

  // 1. Roomscale walking and turning in open space: zero drift and zero collision interference.
  const openBoxes=[makeBox(new T.Vector3(0,-0.5,0),new T.Vector3(10,0.5,10))]; // floor at y = 0
  let prevHead=new T.Vector3(0,props.targetEye,0);
  const velocity=new T.Vector3();
  const delta=new T.Vector3();
  for(let i=1;i<=60;i++){
    const angle=i*0.08;
    const physY=1.72+Math.sin(i*0.15)*0.02; // gentle walking bob
    const drop=vrHeadDrop(cal.standingHeight,props.targetEye,physY,0);
    const virtualY=physY-drop;
    // Exact 1:1 vertical tracking (zero drift).
    assert.ok(Math.abs(virtualY-(props.targetEye+(physY-cal.standingHeight)))<1e-9);
    const worldHead=new T.Vector3(Math.sin(angle)*0.4,virtualY,Math.cos(angle)*0.4-0.4);
    delta.set(0,0,0);
    const hit=sweepHeadSlide(prevHead,worldHead,delta,velocity,HEAD_RADIUS,openBoxes,handContact,scratch);
    assert.equal(hit,false,'open roomscale head motion must never be blocked');
    assert.equal(delta.lengthSq(),0,'zero drift on gentle roomscale movement');
    prevHead.copy(worldHead);
  }

  // 2. vrHeadDrop handles NaN standingHeight safely without producing NaN eye offset.
  const safeDrop=vrHeadDrop(NaN,props.targetEye,1.65,0);
  assert.ok(Number.isFinite(safeDrop)&&Math.abs((1.65-safeDrop)-props.targetEye)<1e-9);

  // 3. Standing up under a low arch/ceiling smoothly engages updateCeilingCrouch without snap/bounce.
  const lowArch=makeBox(new T.Vector3(0,1.05,0),new T.Vector3(2,0.5,2)); // ceiling bottom at y = 0.55
  let crouch=0;
  let maxCrouchStep=0;
  for(let i=0;i<30;i++){
    const drop=vrHeadDrop(1.72,props.targetEye,1.72,crouch);
    const headY=1.72-drop;
    const desiredHead=new T.Vector3(0,headY,0);
    const prev=new T.Vector3(0,Math.min(headY,0.55-HEAD_RADIUS),0);
    delta.set(0,0,0);
    velocity.set(0,0,0);
    const hit=sweepHeadSlide(prev,desiredHead,delta,velocity,HEAD_RADIUS,[lowArch],handContact,scratch);
    const push=hit&&scratch.firstNormal.y<-0.5&&delta.y<0?-delta.y:0;
    const nextCrouch=updateCeilingCrouch(crouch,push,headY,1/72);
    maxCrouchStep=Math.max(maxCrouchStep,Math.abs(nextCrouch-crouch));
    crouch=nextCrouch;
  }
  assert.ok(crouch>0.20,'standing under a low 0.55m arch must smoothly engage ceiling crouch');
  assert.ok(maxCrouchStep<0.05,`ceiling crouch transition must be smooth (max step ${maxCrouchStep.toFixed(4)})`);
  const finalHeadY=1.72-vrHeadDrop(1.72,props.targetEye,1.72,crouch);
  assert.ok(finalHeadY<=0.55-HEAD_RADIUS+0.015,`virtual head must stay cleanly under arch (y=${finalHeadY.toFixed(3)})`);

  // 4. Wiring check in main.js: auto-calibration and proportional scaling are active in VR loop.
  const mainSrc=readFileSync(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
  assert.match(mainSrc,/updateHeightCalibration\(bodyCalibration,p\.y,inputDt,stableGround\)/);
  assert.match(mainSrc,/updateArmReachCalibration\(bodyCalibration,worldHead,/);
  assert.match(mainSrc,/computeBodyProportions\(bodyCalibration,settings\.size,settings\.arms,true,bodyProportions\)/);
  assert.match(mainSrc,/updateCeilingCrouch\(/);
  assert.equal(vrTorsoStretch,0.27);
});
