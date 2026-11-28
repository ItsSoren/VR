import * as T from 'three';

export function mapLampMaterial(piece){
  return new T.MeshBasicMaterial({color:piece.lamp.color,toneMapped:false});
}

export function createMapLights(scene,limit=4){
  const group=new T.Group();
  group.visible=false;
  scene.add(group);
  const lights=Array.from({length:limit},()=>{
    const light=new T.PointLight('#ffffff',0,0,2);
    group.add(light);
    return light;
  });
  let sources=[];
  const nearest=[];
  return {
    set(pieces){
      sources=pieces.filter(piece=>piece.lamp);
      group.visible=Boolean(sources.length);
      for(const light of lights)light.intensity=0;
    },
    update(position,preview=false){
      if(!group.visible)return;
      nearest.length=0;
      for(const piece of sources){
        const height=position.y-piece.y;
        if(!preview&&(height< -3.50||height>.50))continue;
        const horizontal=(position.x-piece.x)**2+(position.z-piece.z)**2;
        if(!preview&&horizontal>(piece.lamp.range+1)**2)continue;
        const score=horizontal+height*height;
        const index=nearest.findIndex(entry=>entry.score>score);
        if(index===-1){if(nearest.length<limit)nearest.push({piece,score});}
        else{
          nearest.splice(index,0,{piece,score});
          if(nearest.length>limit)nearest.pop();
        }
      }
      for(const [i,light] of lights.entries()){
        const fixture=nearest[i]?.piece;
        light.intensity=fixture?.lamp.power??0;
        if(!fixture)continue;
        light.distance=fixture.lamp.range;
        light.color.set(fixture.lamp.color);
        light.position.set(fixture.x,fixture.y-.22,fixture.z);
      }
    },
  };
}
