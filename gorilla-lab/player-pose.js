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
