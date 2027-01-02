// Shared, allocation-free rules for player calibration and collision response.
const standingEyeBase=.43, sizeStep=.088;
const REF_STANDING_HEIGHT=1.70, REF_OBSERVED_REACH=.78;
const MIN_PLAYER_HEIGHT=.65, MAX_PLAYER_HEIGHT=2.35;
const MIN_VALID_SAMPLE=.55, MAX_VALID_SAMPLE=2.50;
export const vrTorsoStretch=.48;
export function standingEyeHeight(size,inVR=false) {
  return standingEyeBase+sizeStep*size-(inVR?.13:0);
}
export function avatarWidth(size) {
  return .72+size*.05;
}
export function avatarSizeFromHeight(height) {
  return Math.max(1,Math.min(10,(height-standingEyeBase)/sizeStep));
}
export function extraGroundReach(size,lowered) {
  return Math.max(0,standingEyeHeight(size??3,true)-standingEyeHeight(3,true))*lowered;
}

export function calibratedHeight(previous, sample) {
  if (!Number.isFinite(sample) || sample < .1) return previous;
  // Rising from a seated start updates the reference; crouching keeps its range.
  return Number.isFinite(previous) ? Math.max(previous, sample) : sample;
}

function clamp(value,min,max){
  return value<min?min:value>max?max:value;
}

export function createBodyCalibration(referenceHeight=NaN){
  const valid=Number.isFinite(referenceHeight)&&referenceHeight>=MIN_VALID_SAMPLE&&referenceHeight<=MAX_VALID_SAMPLE;
  const clamped=valid?clamp(referenceHeight,MIN_PLAYER_HEIGHT,MAX_PLAYER_HEIGHT):NaN;
  return {
    standingHeight:clamped,
    candidateHeight:clamped,
    candidateTime:0,
    prevSample:clamped,
    observedReach:NaN,
    reachSamples:0,
    calibrated:valid,
  };
}

export function resetBodyCalibration(state){
  state.standingHeight=NaN;
  state.candidateHeight=NaN;
  state.candidateTime=0;
  state.prevSample=NaN;
  state.observedReach=NaN;
  state.reachSamples=0;
  state.calibrated=false;
  return state;
}

// Smoothly calibrate standing/seated eye height from stable grounded samples:
// rejects transient jumps/headset lifts and outliers while adapting to seated <-> standing changes.
export function updateHeightCalibration(state,sampleY,dt=.014,grounded=true){
  if(!Number.isFinite(sampleY)||sampleY<MIN_VALID_SAMPLE||sampleY>MAX_VALID_SAMPLE){
    return state.standingHeight;
  }
  const safeDt=Number.isFinite(dt)&&dt>0?Math.min(dt,.12):.014;
  const clamped=clamp(sampleY,MIN_PLAYER_HEIGHT,MAX_PLAYER_HEIGHT);
  if(!Number.isFinite(state.standingHeight)){
    state.standingHeight=clamped;
    state.candidateHeight=clamped;
    state.candidateTime=0;
    state.prevSample=clamped;
    state.calibrated=true;
    return state.standingHeight;
  }
  const headSpeed=Math.abs(clamped-state.prevSample)/Math.max(safeDt,.001);
  state.prevSample=clamped;
  const stable=Boolean(grounded)&&headSpeed<.35;
  if(stable){
    if(Math.abs(clamped-state.candidateHeight)<=.12){
      state.candidateTime=Math.min(10,state.candidateTime+safeDt);
      state.candidateHeight+=(clamped-state.candidateHeight)*(1-Math.exp(-safeDt*4));
    }else{
      state.candidateHeight=clamped;
      state.candidateTime=0;
    }
  }else{
    state.candidateTime=Math.max(0,state.candidateTime-safeDt*2);
    if(headSpeed>=.65)state.candidateTime=0;
    return state.standingHeight;
  }
  const diff=state.candidateHeight-state.standingHeight;
  const absDiff=Math.abs(diff);
  if(absDiff<=.08){
    if(state.candidateTime>=.25){
      const step=diff*(1-Math.exp(-safeDt*2.5));
      state.standingHeight=clamp(state.standingHeight+step,MIN_PLAYER_HEIGHT,MAX_PLAYER_HEIGHT);
    }
  }else if(diff>0){
    const holdRequired=diff>.35?1.2:.9;
    if(state.candidateTime>=holdRequired){
      const rawStep=diff*(1-Math.exp(-safeDt*3.0));
      const maxStep=.45*safeDt;
      state.standingHeight=clamp(state.standingHeight+Math.min(rawStep,maxStep),MIN_PLAYER_HEIGHT,MAX_PLAYER_HEIGHT);
    }
  }else{
    // Downward adaptation waits long enough that ordinary physical squats/ducks stay 1:1,
    // while sustained seated play smoothly recalibrates without snapping.
    if(state.candidateTime>=2.2){
      const rawStep=diff*(1-Math.exp(-safeDt*1.8));
      const maxStep=.35*safeDt;
      state.standingHeight=clamp(state.standingHeight+Math.max(rawStep,-maxStep),MIN_PLAYER_HEIGHT,MAX_PLAYER_HEIGHT);
    }
  }
  state.calibrated=true;
  return state.standingHeight;
}

// Observe natural extended controller reach from head without per-frame allocations.
export function updateArmReachCalibration(state,headPos,leftHandPos,rightHandPos,dt=.014){
  if(!headPos||!Number.isFinite(headPos.x)||!Number.isFinite(headPos.y)||!Number.isFinite(headPos.z)){
    return state.observedReach;
  }
  const safeDt=Number.isFinite(dt)&&dt>0?Math.min(dt,.12):.014;
  let maxDist=0;
  for(let i=0;i<2;i++){
    const hand=i===0?leftHandPos:rightHandPos;
    if(!hand||!Number.isFinite(hand.x)||!Number.isFinite(hand.y)||!Number.isFinite(hand.z))continue;
    const dx=hand.x-headPos.x, dy=hand.y-headPos.y, dz=hand.z-headPos.z;
    const d=Math.hypot(dx,dy,dz);
    if(d>=.35&&d<=1.25&&d>maxDist)maxDist=d;
  }
  if(maxDist<=0)return state.observedReach;
  if(!Number.isFinite(state.observedReach)){
    if(maxDist>=.48){
      state.observedReach=maxDist;
      state.reachSamples=1;
    }
    return state.observedReach;
  }
  if(maxDist>state.observedReach){
    const step=Math.min((maxDist-state.observedReach)*(1-Math.exp(-safeDt*2.0)),.15*safeDt);
    state.observedReach=clamp(state.observedReach+step,.45,1.15);
    state.reachSamples=Math.min(600,state.reachSamples+1);
  }else if(maxDist>=.45){
    // Gentle downward relaxation if a shorter player takes over the headset.
    const step=(maxDist-state.observedReach)*(1-Math.exp(-safeDt*.05));
    state.observedReach=clamp(state.observedReach+step,.45,1.15);
    state.reachSamples=Math.min(600,state.reachSamples+1);
  }
  return state.observedReach;
}

// Derive proportional eye height, body width, torso stretch, arm segment, and proxy scale
// blended cleanly with user size/arms fine-tuning settings. PC/mobile mode stays untouched.
export function computeBodyProportions(calibration,settingsSize=5,settingsArms=5,inVR=true,out={}){
  const size=Number.isFinite(settingsSize)?settingsSize:5;
  const arms=Number.isFinite(settingsArms)?settingsArms:5;
  const baseEye=standingEyeHeight(size,inVR);
  const baseWidth=avatarWidth(size);
  const baseArm=.24+arms*.036;
  if(!inVR||!calibration||!calibration.calibrated||!Number.isFinite(calibration.standingHeight)){
    out.eyeScale=1;
    out.armScale=1;
    out.proxyScale=1;
    out.targetEye=baseEye;
    out.bodyScale=baseWidth;
    out.torsoScale=inVR?vrTorsoStretch:baseWidth*.68;
    out.armSegment=baseArm;
    return out;
  }
  const rawRatio=clamp(calibration.standingHeight/REF_STANDING_HEIGHT,.65,1.25);
  const eyeScale=clamp(1+(rawRatio-1)*.65,.76,1.18);
  const widthScale=clamp(1+(rawRatio-1)*.45,.82,1.16);
  const heightArmScale=clamp(1+(rawRatio-1)*.55,.84,1.18);
  let armScale=heightArmScale;
  if(Number.isFinite(calibration.observedReach)&&calibration.reachSamples>0){
    const observedScale=clamp(calibration.observedReach/REF_OBSERVED_REACH,.80,1.25);
    const weight=Math.min(.65,(calibration.reachSamples/90)*.65);
    armScale=heightArmScale*(1-weight)+observedScale*weight;
  }
  const proxyScale=clamp(eyeScale,.78,1.15);
  out.eyeScale=eyeScale;
  out.armScale=armScale;
  out.proxyScale=proxyScale;
  out.targetEye=baseEye*eyeScale;
  out.bodyScale=baseWidth*widthScale;
  out.torsoScale=vrTorsoStretch*eyeScale;
  out.armSegment=baseArm*armScale;
  return out;
}

// Smoothly absorb vertical ceiling compression into underSurfaceCrouch so feet stay on the floor
// without vertical bounce/jitter when standing up under low arches or ceilings.
export function updateCeilingCrouch(currentCrouch,ceilingPush,headY,dt=.014){
  const safeDt=Number.isFinite(dt)&&dt>0?Math.min(dt,.12):.014;
  const maxCrouch=Math.min(.42,Math.max(0,headY+currentCrouch-.28));
  if(ceilingPush>0){
    const step=Math.min(ceilingPush,safeDt*3.0);
    return clamp(currentCrouch+step,0,maxCrouch);
  }
  return clamp(currentCrouch,0,maxCrouch);
}

export function torsoBend(lookDown, forward) {
  const t = Math.max(0, Math.min(1, (lookDown - .2) / .72));
  return -1.12 * t * t * (3 - 2 * t) - forward * .45;
}
export function removeInwardVelocity(velocity, normal) {
  const inward = velocity.dot(normal);
  if (inward < 0) velocity.addScaledVector(normal, -inward);
}
export function bodyProxyOffset(inVR, back, distance, out) {
  // A PC view rotation must never move the feet or torso collision axes.
  return out.copy(back).multiplyScalar(inVR ? distance : 0);
}

// Compact VR body; keep the lower sphere tangent to the floor and preserve PC dimensions.
export function bodyProxyRadius(index,inVR,scale=1){
  const s=inVR&&Number.isFinite(scale)?clamp(scale,.78,1.18):1;
  if(index===2)return .105;
  if(index===0)return inVR?clamp(.135*s,.11,.16):.18;
  return inVR?clamp(.13*s,.105,.155):.17;
}
export function bodyProxyHeight(index,headHeight,inVR,scale=1){
  if(index===2)return headHeight;
  if(index===0)return bodyProxyRadius(0,inVR,scale);
  const s=inVR&&Number.isFinite(scale)?clamp(scale,.78,1.18):1;
  return inVR?Math.max(bodyProxyRadius(0,true,s),headHeight-.20*s):Math.max(.26,headHeight*.57);
}

// Separate clamped simulation step from true controller sample duration (up to trackingGap).
export function computeFrameStep(actual,speed=1,trackingGap=.12,out={}){
  const raw=Number.isFinite(actual)&&actual>0?actual:.014;
  const simDt=Math.max(.001,Math.min(.035,raw));
  const inputDt=Math.max(.001,Math.min(trackingGap,raw));
  out.simDt=simDt;
  out.inputDt=inputDt;
  out.dt=simDt*speed;
  out.strokeDt=inputDt*speed;
  out.gap=raw>trackingGap;
  return out;
}

// Keep virtual eye height above the floor proxy even during a deep physical squat.
export function vrHeadDrop(standingHeight,targetEye,physicalHeadY,underSurfaceCrouch=0,minEyeHeight=.22){
  const ref=Number.isFinite(standingHeight)?standingHeight:(Number.isFinite(physicalHeadY)?physicalHeadY:targetEye);
  const crouch=Number.isFinite(underSurfaceCrouch)?Math.max(0,underSurfaceCrouch):0;
  const base=Math.max(-.65,Math.min(1.7,ref-targetEye))+crouch;
  if(!Number.isFinite(physicalHeadY))return base;
  return Math.max(-.65,Math.min(base,physicalHeadY-minEyeHeight));
}

function segmentedContact(from,to,radius,boxes,contactFn,outHit,outNormal,segStart,segEnd){
  const dist=from.distanceTo(to);
  const segments=Math.min(8,Math.max(1,Math.ceil(dist/1.0)));
  if(segments===1)return contactFn(from,to,radius,boxes,outHit,outNormal);
  segStart.copy(from);
  for(let i=1;i<=segments;i++){
    segEnd.copy(from).lerp(to,i/segments);
    const hit=contactFn(segStart,segEnd,radius,boxes,outHit,outNormal);
    if(hit)return hit;
    segStart.copy(segEnd);
  }
  return null;
}

// Swept head collision with tangential sliding and 2-plane corner safety:
// prevents clipping through walls on lag spikes without blocking upward pulls onto ledges.
export function sweepHeadSlide(previousHead,worldHead,delta,velocity,headRadius,boxes,contactFn,scratch){
  const {start,end,hit,normal,rem,firstNormal,crease}=scratch;
  const segStart=scratch.segStart??(scratch.segStart=start.clone());
  const segEnd=scratch.segEnd??(scratch.segEnd=end.clone());
  end.copy(worldHead).add(delta);
  const first=segmentedContact(previousHead,end,headRadius,boxes,contactFn,hit,normal,segStart,segEnd);
  if(!first)return false;
  rem.subVectors(end,hit);
  const inward=rem.dot(normal);
  if(inward>=0)return false;
  removeInwardVelocity(velocity,normal);
  firstNormal.copy(normal);
  start.copy(hit);
  end.addScaledVector(normal,-inward);
  if(start.distanceToSquared(end)>1e-10){
    const second=segmentedContact(start,end,headRadius,boxes,contactFn,hit,normal,segStart,segEnd);
    if(second){
      rem.subVectors(end,hit);
      const inward2=rem.dot(normal);
      if(inward2<0){
        removeInwardVelocity(velocity,normal);
        if(Math.abs(firstNormal.dot(normal))>.99){
          end.copy(hit);
        }else{
          crease.crossVectors(firstNormal,normal).normalize();
          const along=rem.dot(crease);
          start.copy(hit);
          end.copy(hit).addScaledVector(crease,along);
          if(start.distanceToSquared(end)>1e-10){
            const third=segmentedContact(start,end,headRadius,boxes,contactFn,hit,normal,segStart,segEnd);
            if(third){
              removeInwardVelocity(velocity,normal);
              end.copy(hit);
            }
          }
        }
      }
    }
  }
  delta.copy(end).sub(worldHead);
  return true;
}
