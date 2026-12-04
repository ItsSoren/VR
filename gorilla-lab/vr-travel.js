import {BufferAttribute,BufferGeometry,DynamicDrawUsage,Line,LineBasicMaterial,Mesh,MeshBasicMaterial,Quaternion,RingGeometry,Vector3} from 'three';
import {handContact,penetration} from './physics.js';

export const travelModes=['Appuis Gorilla','Joystick','Téléportation'];
export const travelHelp=['Pousse sur les surfaces avec les mains.','Stick gauche pour te déplacer, stick droit pour tourner.',
  'Pousse le stick gauche pour viser. Relâche pour partir, incline de côté pour annuler.'];
export const travelSpeed=level=>[1,1.4,1.8,2.2,2.6][level-1];

export function readMoveStick(pad,out){
  const axes=pad?.axes,i=axes?.length>=4?2:0;
  const x=axes?.[i],y=axes?.[i+1];
  if(!Number.isFinite(x)||!Number.isFinite(y))return out.set(0,0);
  const length=Math.hypot(x,y);
  if(length<=.18)return out.set(0,0);
  return out.set(x,y).multiplyScalar((Math.min(length,1)-.18)/(.82*length));
}

export function teleportGesture(state,axis,enabled=true,lateral=0){
  if(!enabled||axis>.4||Math.abs(lateral)>.65){state.aiming=false;state.ready=false;return null;}
  if(Math.hypot(axis,lateral)<.18){
    const release=state.aiming;
    state.aiming=false;state.ready=true;
    return release?'release':null;
  }
  if(state.ready&&axis<-.52)state.aiming=true;
  return state.aiming?'aim':null;
}

export function walkWithStick(stick,heading,speed,dt,gravity,grounded,support,velocity,delta,target){
  target.set(stick.x,0,stick.y).multiplyScalar(speed);
  const x=target.x,z=target.z,c=Math.cos(heading),s=Math.sin(heading);
  const acceleration=1-Math.exp(-dt*(grounded?14:7));
  velocity.x+=(x*c+z*s-velocity.x)*acceleration;
  velocity.z+=(z*c-x*s-velocity.z)*acceleration;
  if(grounded&&support.normal.y>=.62){
    const n=support.normal;
    velocity.y=-(velocity.x*n.x+velocity.z*n.z)/n.y;
    delta.copy(velocity).multiplyScalar(dt).addScaledVector(n,-gravity*dt*dt);
  }else{
    velocity.y-=gravity*dt;
    delta.copy(velocity).multiplyScalar(dt);
  }
}

const segments=20,arcRadius=.065;
const vertical=new Vector3(0,1,0);

export function createTeleportTrace(){
  const points=new Float32Array((segments+1)*3);
  const previous=new Vector3(),next=new Vector3(),hit=new Vector3(),normal=new Vector3();
  const landing=new Vector3(),candidate=new Vector3(),floorNormal=new Vector3(),clearance=new Vector3();
  const result={points,count:0,valid:false,landing,normal:floorNormal};
  const emptyObstacles=[];
  function blocked(point,radius,boxes){
    for(const box of boxes)if(penetration(point,radius,box,clearance)>.008)return true;
    return false;
  }
  function trace(origin,direction,boxes,headHeight,allowed,obstacles=emptyObstacles){
    previous.copy(origin);origin.toArray(points);
    result.count=1;result.valid=false;
    for(let i=1;i<=segments;i++){
      const time=i*.055;
      next.copy(origin).addScaledVector(direction,time*6.2);
      next.y-=5.4*time*time;
      const surface=handContact(previous,next,arcRadius,boxes,hit,normal);
      (surface?hit:next).toArray(points,i*3);
      result.count=i+1;
      if(!surface){previous.copy(next);continue;}
      floorNormal.copy(normal);
      if(normal.y<.72)return result;
      landing.copy(hit).addScaledVector(normal,-arcRadius).addScaledVector(vertical,.025);
      if(!allowed(landing))return result;
      // Check the torso and head using the same approximations as the player controller.
      candidate.copy(landing);
      for(let bodyPart=0;bodyPart<3;bodyPart++){
        candidate.y=landing.y+(bodyPart===0?.19:bodyPart===1?Math.max(.26,headHeight-.34):headHeight);
        const radius=bodyPart===2?.12:.17;
        if(blocked(candidate,radius,boxes)||blocked(candidate,radius,obstacles))return result;
      }
      result.valid=true;
      return result;
    }
    return result;
  }
  return trace;
}

export function createTeleportGuide(scene){
  const geometry=new BufferGeometry();
  const position=new BufferAttribute(new Float32Array((segments+1)*3),3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position',position);
  const line=new Line(geometry,new LineBasicMaterial({toneMapped:false,transparent:true,opacity:.85}));
  const marker=new Mesh(new RingGeometry(.15,.23,28),new MeshBasicMaterial({toneMapped:false,depthWrite:false}));
  const face=new Vector3(0,0,1),orientation=new Quaternion();
  line.frustumCulled=false;scene.add(line,marker);
  function hide(){line.visible=marker.visible=false;}
  function show(result){
    position.array.set(result.points);position.needsUpdate=true;
    geometry.setDrawRange(0,result.count);
    line.material.color.setHex(result.valid?0x57f9d5:0xff8069);
    line.visible=true;marker.visible=result.valid;
    if(result.valid){
      marker.material.color.copy(line.material.color);
      marker.position.copy(result.landing);
      marker.quaternion.copy(orientation.setFromUnitVectors(face,result.normal));
    }
  }
  hide();
  return {hide,show};
}
