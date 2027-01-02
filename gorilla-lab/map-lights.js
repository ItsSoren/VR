import * as T from 'three';

export function mapLampMaterial(piece){
  const {color,power,enabled}=piece.lamp;
  const brightness=enabled===false||!power?.22:1+Math.min(5,Math.log1p(power/40));
  return new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(brightness),toneMapped:false});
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
  const staticLights=new T.Group();
  group.add(staticLights);
  const direction=new T.Vector3();
  function fixtureDirection(piece,out){
    const rotation=new T.Euler(T.MathUtils.degToRad(piece.pitch??0),T.MathUtils.degToRad(piece.yaw??0),0,'YXZ');
    return out.set(0,0,-1).applyEuler(rotation);
  }
  function aim(light,piece){
    fixtureDirection(piece,light.target.position).add(light.position);
  }
  let sources=[],fixtures=[],fixed=[];
  let glare;
  const delta=new T.Vector3();
  function halo(){
    const side=64,pixels=new Uint8Array(side*side*4);
    for(let i=0;i<side*side;i++){
      const r=Math.hypot(((i%side)+.5)/side-.5,(Math.floor(i/side)+.5)/side-.5)*2;
      pixels.set([255,255,255,Math.round(255*Math.max(0,1-r)**3)],i*4);
    }
    const map=new T.DataTexture(pixels,side,side);map.needsUpdate=true;
    const sprite=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending,toneMapped:false}));
    sprite.visible=false;scene.add(sprite);return sprite;
  }
  function updateGlare(position,forward){
    if(!forward||!fixtures.length){if(glare)glare.visible=false;return;}
    let best=0,source=null,scale=0;
    for(const piece of fixtures){
      if(piece.lamp.kind!=='spot')continue;
      delta.set(piece.x-position.x,piece.y-position.y,piece.z-position.z);
      const distance=delta.length();
      if(distance<.15||(piece.lamp.range>0&&distance>piece.lamp.range))continue;
      delta.multiplyScalar(1/distance);
      const facing=forward.dot(delta);
      if(facing<.82)continue;
      if(piece.lamp.angle<360&&-fixtureDirection(piece,direction).dot(delta)<Math.cos(coneAngle(piece.lamp.angle)))continue;
      const amount=T.MathUtils.smoothstep(facing,.82,1)*Math.min(.82,Math.log1p(piece.lamp.power/22)/(1+distance*.12));
      if(amount>best){source=piece;best=amount;scale=Math.min(distance*.65,.7+distance*.27);}
    }
    if(!source){if(glare)glare.visible=false;return;}
    glare??=halo();
    glare.visible=true;glare.material.opacity=best;glare.material.color.set(source.lamp.color);
    glare.position.set(source.x,source.y,source.z).addScaledVector(fixtureDirection(source,direction),.30).lerp(position,.055);
    glare.scale.setScalar(scale);
  }
  function coneAngle(angle){return T.MathUtils.degToRad(Math.min(180,Math.max(.01,angle))/2);}
  function moveLight(light,piece){
    if(light.isSpotLight)fixtureDirection(piece,direction).multiplyScalar(.28);
    else direction.set(0,-.22,0);
    light.position.set(piece.x,piece.y,piece.z).add(direction);
    if(light.isSpotLight)aim(light,piece);
  }
  const nearest=[];
  return {
    set(pieces){
      fixtures=pieces.filter(piece=>piece.lamp&&piece.lamp.enabled!==false&&piece.lamp.power>0);
      sources=fixtures;fixed=[];
      if(glare)glare.visible=false;
      const permanent=sources.filter(piece=>piece.lamp.permanent||piece.lamp.kind==='spot').slice(0,24);
      staticLights.clear();
      for(const piece of permanent){
        const {color,power,range,kind,angle}=piece.lamp;
        const decay=Number.isFinite(piece.lamp.decay)?Math.max(0,Math.min(4,piece.lamp.decay)):2;
        const light=kind==='spot'&&angle<360?new T.SpotLight(color,power,range,coneAngle(angle),(piece.lamp.dispersion??35)/100,decay):
          new T.PointLight(color,power,range,decay);
        moveLight(light,piece);
        if(light.isSpotLight)staticLights.add(light.target);
        fixed.push({light,piece});
        staticLights.add(light);
      }
      sources=sources.filter(piece=>!piece.lamp.permanent&&piece.lamp.kind!=='spot');
      group.visible=Boolean(sources.length||permanent.length);
      for(const light of lights){light.intensity=0;light.visible=Boolean(sources.length);}
    },
    update(position,preview=false,forward=null){
      if(preview)for(const {light,piece} of fixed)moveLight(light,piece);
      updateGlare(position,forward);
      if(!group.visible)return;
      nearest.length=0;
      for(const piece of sources){
        const height=position.y-piece.y;
        const maxVert=piece.lamp.range>0?Math.max(3.5,piece.lamp.range):Infinity;
        if(!preview&&Math.abs(height)>maxVert)continue;
        const horizontal=(position.x-piece.x)**2+(position.z-piece.z)**2;
        if(!preview&&horizontal>(piece.lamp.range?piece.lamp.range+1:Infinity)**2)continue;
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
        light.decay=Number.isFinite(fixture.lamp.decay)?Math.max(0,Math.min(4,fixture.lamp.decay)):2;
        light.color.set(fixture.lamp.color);
        light.position.set(fixture.x,fixture.y-.22,fixture.z);
      }
    },
  };
}
