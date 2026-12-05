import {Vector3} from 'three';
import {handContact} from './physics.js';

const footRadius=.18, stepHeight=.24, ledgeHeight=.64, landingProbeRadius=.036;

// Keep the normal walking collision path unless the feet hit a riser. Only lift
// after finding a walkable top and verifying the raised body can fit.
export function createPlayerStep(){
  const from=new Vector3(),to=new Vector3(),hit=new Vector3(),normal=new Vector3();
  return function step({position,feetY,headHeight,movement,boxes,swimming=false,minFeet=-Infinity}){
    const distance=Math.hypot(movement.x,movement.z);
    if(distance<.001||feetY<minFeet)return false;
    const height=swimming?ledgeHeight:stepHeight;
    const x=position.x,z=position.z;
    from.set(x,feetY+footRadius+.008,z);
    to.copy(from);to.x+=movement.x;to.z+=movement.z;
    if(!handContact(from,to,footRadius,boxes,hit,normal)||normal.y>=.62)return false;

    // Sample just over the edge with a thin probe. The body's centre can still
    // be behind the edge when its wider foot sphere first touches the riser.
    const reach=1+(footRadius+.024)/distance;
    const nextX=x+movement.x*reach,nextZ=z+movement.z*reach;
    from.set(nextX,feetY+height+landingProbeRadius+.004,nextZ);
    to.set(nextX,feetY+landingProbeRadius+.015,nextZ);
    if(!handContact(from,to,landingProbeRadius,boxes,hit,normal)||normal.y<.72)return false;
    const rise=hit.y-landingProbeRadius-.001-feetY;
    if(rise<.025||rise>height+.004)return false;

    const lift=rise+.011;
    // Sweep each proxy up before moving forward. Treat any ceiling or further
    // vertical obstacle as blocking, instead of pushing through it on a step.
    for(let i=0;i<3;i++){
      const offset=i===0?footRadius:i===1?Math.max(.26,headHeight*.57):headHeight;
      const radius=i===0?footRadius:i===1?.17:.105;
      from.set(x,feetY+offset+.008,z);
      to.copy(from);to.y+=lift;
      if(handContact(from,to,radius,boxes,hit,normal)&&normal.y<-.01)return false;
      from.copy(to);to.x+=movement.x;to.z+=movement.z;
      if(handContact(from,to,radius,boxes,hit,normal))return false;
    }

    movement.y=Math.max(lift,movement.y);
    return true;
  };
}
