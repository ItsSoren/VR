import {Plane} from 'three';

export function connectSectionView({renderer,axis,level,reverse,redraw}){
  const plane=new Plane();
  function update(){
    const direction=reverse.checked?-1:1;
    plane.normal.set(0,0,0);
    if(axis.value)plane.normal[axis.value]=-direction;
    plane.constant=direction*Number(level.value||0);
    const enabled=Boolean(axis.value);
    renderer.clippingPlanes=enabled?[plane]:[];
    level.disabled=reverse.disabled=!enabled;
    redraw();
  }
  for(const field of [axis,level,reverse])field.addEventListener('input',update);
  return {contains(point){return !axis.value||plane.distanceToPoint(point)>=-.0001;}};
}
