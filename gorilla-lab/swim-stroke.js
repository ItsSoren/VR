// A swim stroke is measured relative to the player, never from rig motion.
// The power stroke follows the full gaze direction; recovery has much less drag.
export function applySwimStroke(velocity,stroke,heading,side,propulsion,dt,lookY=0){
  const speedSq=stroke.lengthSq();
  if(!Number.isFinite(speedSq)||speedSq<.06||speedSq>81||dt<=0||dt>.12)return false;
  const sin=Math.sin(heading),cos=Math.cos(heading);
  const forward=-sin*stroke.x-cos*stroke.z;
  const lateral=cos*stroke.x-sin*stroke.z;
  const vertical=stroke.y;
  const pitchSin=Math.max(-1,Math.min(1,Number.isFinite(lookY)?lookY:0));
  const pitchCos=Math.sqrt(Math.max(0,1-pitchSin*pitchSin));
  // Rotate the hand reaction into the gaze frame, including vertical pitch.
  const along=forward*pitchCos+vertical*pitchSin;
  const acrossUp=-forward*pitchSin+vertical*pitchCos;
  // stroke is the reaction vector (opposite to the hand motion).
  const power=1.0, recovery=.13;
  const thrustAlong=along*(along>=0?power:recovery);
  const thrustAcross=acrossUp*(acrossUp>=0?power:recovery);
  const thrustForward=thrustAlong*pitchCos-thrustAcross*pitchSin;
  const thrustUp=thrustAlong*pitchSin+thrustAcross*pitchCos;
  // A breaststroke opens outward, then brings the hands back in.
  const thrustSide=lateral*(lateral*(side==='left'?1:-1)>=0?.72:.22);
  const gain=propulsion*3.25*dt;
  velocity.x+=(-sin*thrustForward+cos*thrustSide)*gain;
  velocity.z+=(-cos*thrustForward-sin*thrustSide)*gain;
  velocity.y+=thrustUp*gain;
  return true;
}

// In water only, the joystick uses the same three-dimensional gaze frame.
export function swimStickDirection(out,x,y,heading,lookY){
  const pitchSin=Math.max(-1,Math.min(1,Number.isFinite(lookY)?lookY:0));
  const pitchCos=Math.sqrt(Math.max(0,1-pitchSin*pitchSin));
  const sin=Math.sin(heading),cos=Math.cos(heading);
  return out.set(x*cos+y*sin*pitchCos,-y*pitchSin,-x*sin+y*cos*pitchCos);
}
