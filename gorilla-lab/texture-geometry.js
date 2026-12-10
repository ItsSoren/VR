import * as T from 'three';

// Planar UVs in metre units so cubes and elongated walls share the same texel density.
export function tiledBox(w,h,d){
  const geometry=new T.BoxGeometry(w,h,d);
  const {uv,normal}=geometry.attributes;
  for(let i=0;i<uv.count;i++){
    const side=Math.abs(normal.getX(i))>.5,top=Math.abs(normal.getY(i))>.5;
    const width=side?d:w,height=top?d:h;
    uv.setXY(i,uv.getX(i)*width/2.6,uv.getY(i)*height/2.6);
  }
  return geometry;
}

// Edit texture coordinates per piece, never mutate a shared texture used elsewhere.
export function applyWorldUVs(geometry,piece){
  const pos=geometry.attributes.position,norm=geometry.attributes.normal,uv=geometry.attributes.uv;
  if(!pos||!norm||!uv)return geometry;
  const q=new T.Quaternion().setFromEuler(new T.Euler(
    T.MathUtils.degToRad(piece.pitch??0),
    T.MathUtils.degToRad(piece.yaw??0),
    T.MathUtils.degToRad(piece.roll??0),'YXZ'));
  const v=new T.Vector3(),n=new T.Vector3();
  const isCyl=piece.primitive==='cylinder'||piece.primitive==='cone';
  for(let i=0;i<uv.count;i++){
    v.set(pos.getX(i),pos.getY(i),pos.getZ(i)).applyQuaternion(q);
    const wx=v.x+(piece.x??0),wy=v.y+(piece.y??0),wz=v.z+(piece.z??0);
    if(isCyl){
      const angle=Math.atan2(pos.getX(i),pos.getZ(i));
      const circum=Math.PI*((piece.w??1)+(piece.d??1))*.5;
      uv.setXY(i,(angle/(Math.PI*2)+.5)*circum/2.6,wy/2.6);
      continue;
    }
    n.set(norm.getX(i),norm.getY(i),norm.getZ(i)).applyQuaternion(q);
    const ax=Math.abs(n.x),ay=Math.abs(n.y),az=Math.abs(n.z);
    if(ay>ax&&ay>az)uv.setXY(i,wx/2.6,wz/2.6);
    else if(ax>az)uv.setXY(i,wz/2.6,wy/2.6);
    else uv.setXY(i,wx/2.6,wy/2.6);
  }
  uv.needsUpdate=true;
  return geometry;
}

export function transformUVs(geometry,piece){
  const uv=geometry.attributes.uv;
  if(!uv)return geometry;
  const scale=1/(piece.uvScale??1),angle=(piece.uvRotation??0)*Math.PI/180;
  const ca=Math.cos(angle),sa=Math.sin(angle),x0=piece.uvOffsetX??0,y0=piece.uvOffsetY??0;
  for(let i=0;i<uv.count;i++){
    const u=uv.getX(i)*scale,v=uv.getY(i)*scale;
    uv.setXY(i,u*ca-v*sa+x0,u*sa+v*ca+y0);
  }
  uv.needsUpdate=true;
  return geometry;
}

// Basic decorative shapes. Geometry stays unit-sized in the editor and can be
// baked to world dimensions when the game builds a static map.
export function decorPrimitiveGeometry(kind,w=1,h=1,d=1){
  let geometry;
  switch(kind){
    case 'sphere':geometry=new T.SphereGeometry(.5,24,16);break;
    case 'cylinder':geometry=new T.CylinderGeometry(.5,.5,1,24);break;
    case 'cone':geometry=new T.ConeGeometry(.5,1,24);break;
    case 'torus':geometry=new T.TorusGeometry(.34,.14,12,32);break;
    case 'capsule':geometry=new T.CapsuleGeometry(.32,.36,8,16);break;
    case 'arch':return archGeometry(w,h,d);
    case 'stairs':return stairsGeometry(w,h,d);
    case 'vault':return vaultGeometry(w,h,d);
    default:return new T.BoxGeometry(1,1,1);
  }
  const uv=geometry.attributes.uv;
  if(uv&&(w!==1||h!==1||d!==1)){
    const uScale=kind==='cylinder'||kind==='cone'?Math.PI*(w+d)*.5/2.6:Math.max(w,d)/2.6;
    const vScale=h/2.6;
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*uScale,uv.getY(i)*vScale);
    uv.needsUpdate=true;
  }
  return geometry;
}

// Architectural arch / vault centered at origin with open pass-through below.
export function archGeometry(w=1,h=1,d=1){
  const hw=w/2,hh=h/2,openHalf=w*.34,springY=-hh+h*.42,ry=h*.36,segments=16;
  const shape=new T.Shape();
  shape.moveTo(-hw,-hh);
  shape.lineTo(-openHalf,-hh);
  shape.lineTo(-openHalf,springY);
  for(let i=1;i<=segments;i++){
    const a=Math.PI*i/segments;
    shape.lineTo(-Math.cos(a)*openHalf,springY+Math.sin(a)*ry);
  }
  shape.lineTo(openHalf,-hh);
  shape.lineTo(hw,-hh);
  shape.lineTo(hw,hh);
  shape.lineTo(-hw,hh);
  shape.closePath();
  const geometry=new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:false,steps:1,curveSegments:segments});
  geometry.translate(0,0,-d/2);
  geometry.computeVertexNormals();
  const pos=geometry.attributes.position,norm=geometry.attributes.normal,uv=geometry.attributes.uv;
  if(uv&&pos&&norm){
    for(let i=0;i<uv.count;i++){
      const ax=Math.abs(norm.getX(i)),ay=Math.abs(norm.getY(i)),az=Math.abs(norm.getZ(i));
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      if(ay>ax&&ay>az)uv.setXY(i,x/2.6,z/2.6);
      else if(ax>az)uv.setXY(i,z/2.6,y/2.6);
      else uv.setXY(i,x/2.6,y/2.6);
    }
    uv.needsUpdate=true;
  }
  return geometry;
}

export function archBoxSpecs(w=1,h=1,d=1){
  const pierW=w*.16,lintelH=h*.22;
  return [
    {x:-w*.5+pierW*.5,y:0,z:0,w:pierW,h,d},
    {x:w*.5-pierW*.5,y:0,z:0,w:pierW,h,d},
    {x:0,y:h*.5-lintelH*.5,z:0,w,h:lintelH,d},
  ];
}

// Parametric solid masonry staircase ascending from +Z (low) to -Z (high) with metre UVs.
export function stairsGeometry(w=1,h=1,d=1){
  const steps=Math.max(3,Math.min(24,Math.round(h/.26)));
  const hw=w/2,hh=h/2,hd=d/2,stepH=h/steps,stepD=d/steps;
  const shape=new T.Shape();
  shape.moveTo(-hd,-hh);
  shape.lineTo(hd,-hh);
  for(let i=0;i<steps;i++){
    const zFront=hd-i*stepD, zBack=hd-(i+1)*stepD;
    const yTop=-hh+(i+1)*stepH;
    shape.lineTo(zFront,yTop);
    shape.lineTo(zBack,yTop);
  }
  shape.closePath();
  const geometry=new T.ExtrudeGeometry(shape,{depth:w,bevelEnabled:false,steps:1});
  geometry.translate(0,0,-hw);
  geometry.rotateY(-Math.PI/2);
  geometry.computeVertexNormals();
  const pos=geometry.attributes.position,norm=geometry.attributes.normal,uv=geometry.attributes.uv;
  if(uv&&pos&&norm){
    for(let i=0;i<uv.count;i++){
      const ax=Math.abs(norm.getX(i)),ay=Math.abs(norm.getY(i)),az=Math.abs(norm.getZ(i));
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      if(ay>ax&&ay>az)uv.setXY(i,x/2.6,z/2.6);
      else if(ax>az)uv.setXY(i,z/2.6,y/2.6);
      else uv.setXY(i,x/2.6,y/2.6);
    }
    uv.needsUpdate=true;
  }
  return geometry;
}

// Curved barrel-vault ceiling (semicircular underside along Z, solid spandrels above) with metre UVs.
export function vaultGeometry(w=1,h=1,d=1){
  const hw=w/2,hh=h/2,rx=w*.46,ry=h*.76,segments=18;
  const shape=new T.Shape();
  shape.moveTo(-hw,-hh);
  shape.lineTo(-rx,-hh);
  for(let i=1;i<=segments;i++){
    const a=Math.PI*i/segments;
    shape.lineTo(-Math.cos(a)*rx,-hh+Math.sin(a)*ry);
  }
  shape.lineTo(hw,-hh);
  shape.lineTo(hw,hh);
  shape.lineTo(-hw,hh);
  shape.closePath();
  const geometry=new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:false,steps:1,curveSegments:segments});
  geometry.translate(0,0,-d/2);
  geometry.computeVertexNormals();
  const pos=geometry.attributes.position,norm=geometry.attributes.normal,uv=geometry.attributes.uv;
  if(uv&&pos&&norm){
    for(let i=0;i<uv.count;i++){
      const ax=Math.abs(norm.getX(i)),ay=Math.abs(norm.getY(i)),az=Math.abs(norm.getZ(i));
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      if(ay>ax&&ay>az)uv.setXY(i,x/2.6,z/2.6);
      else if(ax>az)uv.setXY(i,z/2.6,y/2.6);
      else uv.setXY(i,x/2.6,y/2.6);
    }
    uv.needsUpdate=true;
  }
  return geometry;
}

export function vaultBoxSpecs(w=1,h=1,d=1){
  const sideW=w*.06,crownH=h*.24;
  return [
    {x:-w*.5+sideW*.5,y:0,z:0,w:sideW,h,d},
    {x:w*.5-sideW*.5,y:0,z:0,w:sideW,h,d},
    {x:0,y:h*.5-crownH*.5,z:0,w,h:crownH,d},
  ];
}


// Solid triangular prism. Each face has its own metre-based UV projection.
export function rampGeometry(w=1,h=1,d=1){
  const vertices=[
    [-w/2,-h/2,-d/2],[w/2,-h/2,-d/2],[-w/2,-h/2,d/2],
    [w/2,-h/2,d/2],[-w/2,h/2,-d/2],[w/2,h/2,-d/2],
  ].map(point=>new T.Vector3(...point));
  const positions=[],uvs=[];
  for(const face of [[0,1,3,2],[0,4,5,1],[2,3,5,4],[0,2,4],[1,5,3]]){
    const points=face.map(i=>vertices[i]);
    const origin=points[0];
    const u=points[1].clone().sub(origin).normalize();
    const v=points.at(-1).clone().sub(origin);
    v.addScaledVector(u,-v.dot(u)).normalize();
    for(let i=1;i<points.length-1;i++){
      for(const point of [origin,points[i],points[i+1]]){
        positions.push(...point);
        const delta=point.clone().sub(origin);
        uvs.push(delta.dot(u)/2.6,delta.dot(v)/2.6);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  geometry.computeVertexNormals();
  return geometry;
}
