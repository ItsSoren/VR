// A swim stroke is measured relative to the player, never from rig motion.
// Downward/backward/outward phases transfer more water than the relaxed return.
export function applySwimStroke(velocity,stroke,heading,side,propulsion,dt,lookY=0){
  const speedSq=stroke.lengthSq();
  if(!Number.isFinite(speedSq)||speedSq<.06||speedSq>81||dt<=0||dt>.12)return false;
  const sin=Math.sin(heading),cos=Math.cos(heading);
  const forward=-sin*stroke.x-cos*stroke.z;
  const lateral=cos*stroke.x-sin*stroke.z;
  const vertical=stroke.y;
  // stroke is the reaction vector (opposite to the hand motion).
  const power=1.0, recovery=.13;
  const thrustForward=forward*(forward>=0?power:recovery);
  const dive=vertical<0&&lookY<-.55&&forward>.25;
  const thrustUp=vertical*(vertical>=0?power:dive?.8:recovery);
  // A breaststroke opens outward, then brings the hands back in.
  const thrustSide=lateral*(lateral*(side==='left'?1:-1)>=0?.72:.22);
  const gain=propulsion*3.25*dt;
  velocity.x+=(-sin*thrustForward+cos*thrustSide)*gain;
  velocity.z+=(-cos*thrustForward-sin*thrustSide)*gain;
  velocity.y+=thrustUp*gain;
  return true;
}
