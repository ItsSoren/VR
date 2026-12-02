import {Euler,Quaternion,Vector3} from 'three';
import {reactionDirection} from './sculpt-reactions.js';

const directions=['front','back','left','right'];
const bounded=(value,min,max,fallback=0)=>Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;
export const maxSculptContacts=12;

export function normalizeSculptContacts(value,jointCount){
  if(!Array.isArray(value))return [];
  return value.slice(0,maxSculptContacts).map((volume,i)=>({
    name:typeof volume?.name==='string'&&volume.name.trim()?volume.name.trim().slice(0,32):'Contact '+(i+1),
    bone:Math.round(bounded(volume?.bone,0,jointCount-1)),
    radius:bounded(volume?.radius,.03,3,.18),
    length:bounded(volume?.length,0,6,.22),
    offset:[0,1,2].map(axis=>bounded(volume?.offset?.[axis],-3,3)),
    rotation:[0,1,2].map(axis=>bounded(volume?.rotation?.[axis],-180,180)),
    reacts:volume?.reacts!==false,
    directions:directions.filter(direction=>volume?.directions?.includes?.(direction)),
  }));
}

export function createSculptContactQueries(){
  const bonePosition=new Vector3(),boneRotation=new Quaternion(),rotation=new Quaternion(),entityRotation=new Quaternion();
  const center=new Vector3(),axis=new Vector3(),nearest=new Vector3(),relative=new Vector3();
  const yawAxis=new Vector3(0,1,0),angles=new Euler();
  function transform(volume,bone,position,quaternion){
    bone.getWorldPosition(bonePosition);
    bone.getWorldQuaternion(boneRotation);
    position.fromArray(volume.offset).applyQuaternion(boneRotation).add(bonePosition);
    const [x,y,z]=volume.rotation;
    angles.set(x*Math.PI/180,y*Math.PI/180,z*Math.PI/180);
    quaternion.copy(boneRotation).multiply(rotation.setFromEuler(angles));
  }
  const capsuleRotation=new Quaternion();
  function contact(volumes,bones,entity,point,visible=()=>true,selected=-1){
    const yaw=entityRotation.setFromAxisAngle(yawAxis,entity.yaw);
    const {side}=reactionDirection(entity,point);
    for(let i=0;i<volumes.length;i++){
      const volume=volumes[i];
      if(selected>=0&&selected!==i||!volume.reacts||volume.directions.length&&!volume.directions.includes(side))continue;
      const bone=bones[volume.bone];
      if(!bone)continue;
      transform(volume,bone,center,capsuleRotation);
      center.applyQuaternion(yaw).add(entity);
      axis.set(0,1,0).applyQuaternion(capsuleRotation).applyQuaternion(yaw);
      relative.subVectors(point,center);
      const along=Math.min(volume.length*.5,Math.max(-volume.length*.5,relative.dot(axis)));
      nearest.copy(center).addScaledVector(axis,along);
      if(nearest.distanceToSquared(point)<=volume.radius**2&&visible(nearest,point))return i;
    }
    return -1;
  }
  return {transform,contact};
}
