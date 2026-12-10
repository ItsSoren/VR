// Shared, allocation-free rules for player calibration and collision response.
const standingEyeBase=.43, sizeStep=.088;
export const vrTorsoStretch=.27;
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
  return Math.max(0,standingEyeHeight(size??3)-standingEyeHeight(3))*lowered;
}

export function calibratedHeight(previous, sample) {
  if (!Number.isFinite(sample) || sample < .1) return previous;
  // Rising from a seated start updates the reference; crouching keeps its range.
  return Number.isFinite(previous) ? Math.max(previous, sample) : sample;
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
export function bodyProxyRadius(index,inVR){
  return index===2?.105:index===0?(inVR?.135:.18):(inVR?.13:.17);
}
export function bodyProxyHeight(index,headHeight,inVR){
  if(index===2)return headHeight;
  if(index===0)return bodyProxyRadius(0,inVR);
  return inVR?Math.max(.135,headHeight-.24):Math.max(.26,headHeight*.57);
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
  const base=Math.max(-.65,Math.min(1.7,standingHeight-targetEye))+underSurfaceCrouch;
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
