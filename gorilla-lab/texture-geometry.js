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
    case 'shaft':return shaftGeometry(w,h,d);
    case 'pit':return pitGeometry(w,h,d);
    case 'tunnel':return tunnelGeometry(w,h,d);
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

// Vertical hollow cylindrical shaft open at top and bottom (128 tris, clean 0..1 UVs).
export function shaftGeometry(w=1,h=1,d=1){
  const seg=16,hh=h*.5;
  const rxIn=w*.46,rzIn=d*.46,rxOut=w*.5,rzOut=d*.5,rxRim=w*.54,rzRim=d*.54;
  const pos=[],nrm=[],uv=[],idx=[];
  let base=0;
  const pushQuad=(a,b,c,d)=>{idx.push(a,b,c,b,d,c);};

  // Outer wall (outward normals)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    const nx=ca/rxOut,nz=sa/rzOut,nl=Math.hypot(nx,nz)||1;
    pos.push(ca*rxOut,hh,sa*rzOut,ca*rxOut,-hh,sa*rzOut);
    nrm.push(nx/nl,0,nz/nl,nx/nl,0,nz/nl);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const p0=base+i*2,p1=p0+2,p2=p0+1,p3=p1+1;
    pushQuad(p0,p1,p2,p3);
  }

  // Inner wall (inward normals)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    const nx=-ca/rxIn,nz=-sa/rzIn,nl=Math.hypot(nx,nz)||1;
    pos.push(ca*rxIn,hh,sa*rzIn,ca*rxIn,-hh,sa*rzIn);
    nrm.push(nx/nl,0,nz/nl,nx/nl,0,nz/nl);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const p0=base+i*2,p1=p0+2,p2=p0+1,p3=p1+1;
    pushQuad(p0,p2,p1,p3);
  }

  // Top rim collar (+Y normal)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    pos.push(ca*rxIn,hh,sa*rzIn,ca*rxRim,hh,sa*rzRim);
    nrm.push(0,1,0,0,1,0);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const i0=base+i*2,i1=i0+2,o0=i0+1,o1=i1+1;
    pushQuad(i0,i1,o0,o1);
  }

  // Bottom rim collar (-Y normal)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    pos.push(ca*rxIn,-hh,sa*rzIn,ca*rxRim,-hh,sa*rzRim);
    nrm.push(0,-1,0,0,-1,0);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const i0=base+i*2,i1=i0+2,o0=i0+1,o1=i1+1;
    pushQuad(i0,o0,i1,o1);
  }

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(nrm,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(idx);
  return geometry;
}

// Organic vertical hollow pit/gut with flared upper mouth, ribbed/undulating walls, and seamless meter-scaled UVs.
export function pitGeometry(w=1,h=1,d=1){
  const seg=20,rings=10,hh=h*.5;
  const baseRx=w*.46,baseRz=d*.46;
  const tile=Math.max(1.5,Math.min(w,d)*.42);
  const pos=[],uv=[],idx=[];
  const pushQuad=(a,b,c,e)=>{idx.push(a,b,c,b,e,c);};
  const ringPoint=(v,u,sideOffset=0)=>{
    const a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    // Flared mouth at the top (v=0), organic constriction + gentle sway down into the pit (v=1).
    const flare=Math.pow(Math.max(0,1-v*3.2),2)*.36;
    const taper=1-.24*Math.pow(v,1.15)+flare;
    const ribs=Math.sin(v*Math.PI*5)*.055+Math.sin(v*Math.PI*9+1.2)*.025;
    const fold=Math.sin(a*3+v*4.8)*.055+Math.cos(a*5-v*6.1)*.035+Math.sin(a*2+v*2.4)*.03;
    const swayX=Math.sin(v*Math.PI*1.35)*w*.045;
    const swayZ=Math.cos(v*Math.PI*1.15+.6)*d*.035-Math.cos(.6)*d*.035;
    const scale=Math.max(.52,taper+ribs+fold)+sideOffset;
    const y=hh-v*h;
    return [ca*baseRx*scale+swayX,y,sa*baseRz*scale+swayZ];
  };
  const uCircum=Math.PI*(w+d)*.5;
  const uTile=Math.max(1,Math.round(uCircum/tile));
  const vTile=Math.max(1,h/tile);

  // Inner wall (inward normals, player sees this when standing above or falling inside)
  const inBase=pos.length/3;
  for(let r=0;r<=rings;r++){
    const v=r/rings;
    for(let i=0;i<=seg;i++){
      const u=i/seg;
      const [x,y,z]=ringPoint(v,u,0);
      pos.push(x,y,z);
      uv.push(u*uTile,v*vTile);
    }
  }
  const stride=seg+1;
  for(let r=0;r<rings;r++){
    for(let i=0;i<seg;i++){
      const p0=inBase+r*stride+i,p1=p0+1,p2=p0+stride,p3=p2+1;
      pushQuad(p0,p2,p1,p3);
    }
  }

  // Flared organic rim collar at top (bridges cleanly over terrain hole edge)
  const rimBase=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg;
    const [ix,iy,iz]=ringPoint(0,u,0);
    const [ox,,oz]=ringPoint(0,u,.22);
    pos.push(ix,iy,iz,ox,iy-.18,oz);
    uv.push(u*uTile,0,u*uTile,.35);
  }
  for(let i=0;i<seg;i++){
    const i0=rimBase+i*2,i1=i0+2,o0=i0+1,o1=i1+1;
    pushQuad(i0,i1,o0,o1);
  }

  // Outer shell (so looking from underneath the mountain in editor shows a solid fleshy organ)
  const outBase=pos.length/3;
  for(let r=0;r<=rings;r++){
    const v=r/rings;
    for(let i=0;i<=seg;i++){
      const u=i/seg;
      const [x,y,z]=ringPoint(v,u,.08);
      pos.push(x,y,z);
      uv.push(u*uTile,v*vTile);
    }
  }
  for(let r=0;r<rings;r++){
    for(let i=0;i<seg;i++){
      const p0=outBase+r*stride+i,p1=p0+1,p2=p0+stride,p3=p2+1;
      pushQuad(p0,p1,p2,p3);
    }
  }

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}

export function pitBoxSpecs(w=1,h=1,d=1){
  const n=12,rxMid=w*.40,rzMid=d*.40,t=Math.min(w,d)*.09;
  const step=Math.PI*2/n,specs=[];
  for(let i=0;i<n;i++){
    const a=i*step,ca=Math.cos(a),sa=Math.sin(a);
    const tx=-sa*rxMid,tz=ca*rzMid;
    const segLen=step*Math.hypot(tx,tz)*1.08;
    specs.push({x:ca*rxMid,y:0,z:sa*rzMid,w:segLen,h,d:t,yaw:Math.atan2(-tz,tx)});
  }
  return specs;
}

export function shaftBoxSpecs(w=1,h=1,d=1){
  const n=12,rxMid=w*.5,rzMid=d*.5,t=Math.min(w,d)*.08;
  const step=Math.PI*2/n,specs=[];
  for(let i=0;i<n;i++){
    const a=i*step,ca=Math.cos(a),sa=Math.sin(a);
    const tx=-sa*rxMid,tz=ca*rzMid;
    const segLen=step*Math.hypot(tx,tz)*1.04;
    specs.push({x:ca*rxMid,y:0,z:sa*rzMid,w:segLen,h,d:t,yaw:Math.atan2(-tz,tx)});
  }
  return specs;
}

// Horizontal hollow cylindrical tunnel open at -Z and +Z (128 tris, clean 0..1 UVs).
export function tunnelGeometry(w=1,h=1,d=1){
  const seg=16,hd=d*.5;
  const rxIn=w*.46,ryIn=h*.46,rxOut=w*.5,ryOut=h*.5,rxRim=w*.54,ryRim=h*.54;
  const pos=[],nrm=[],uv=[],idx=[];
  let base=0;
  const pushQuad=(a,b,c,d)=>{idx.push(a,b,c,b,d,c);};

  // Inner wall (inward normals)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    const nx=-ca/rxIn,ny=-sa/ryIn,nl=Math.hypot(nx,ny)||1;
    pos.push(ca*rxIn,sa*ryIn,hd,ca*rxIn,sa*ryIn,-hd);
    nrm.push(nx/nl,ny/nl,0,nx/nl,ny/nl,0);
    uv.push(u,1,u,0);
  }
  for(let i=0;i<seg;i++){
    const p0=base+i*2,p1=p0+2,p2=p0+1,p3=p1+1;
    pushQuad(p0,p1,p2,p3);
  }

  // Outer wall (outward normals)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    const nx=ca/rxOut,ny=sa/ryOut,nl=Math.hypot(nx,ny)||1;
    pos.push(ca*rxOut,sa*ryOut,hd,ca*rxOut,sa*ryOut,-hd);
    nrm.push(nx/nl,ny/nl,0,nx/nl,ny/nl,0);
    uv.push(u,1,u,0);
  }
  for(let i=0;i<seg;i++){
    const p0=base+i*2,p1=p0+2,p2=p0+1,p3=p1+1;
    pushQuad(p0,p2,p1,p3);
  }

  // Front rim collar (+Z normal)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    pos.push(ca*rxIn,sa*ryIn,hd,ca*rxRim,sa*ryRim,hd);
    nrm.push(0,0,1,0,0,1);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const i0=base+i*2,i1=i0+2,o0=i0+1,o1=i1+1;
    pushQuad(i0,o0,i1,o1);
  }

  // Back rim collar (-Z normal)
  base=pos.length/3;
  for(let i=0;i<=seg;i++){
    const u=i/seg,a=u*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
    pos.push(ca*rxIn,sa*ryIn,-hd,ca*rxRim,sa*ryRim,-hd);
    nrm.push(0,0,-1,0,0,-1);
    uv.push(u,0,u,1);
  }
  for(let i=0;i<seg;i++){
    const i0=base+i*2,i1=i0+2,o0=i0+1,o1=i1+1;
    pushQuad(i0,i1,o0,o1);
  }

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(nrm,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(idx);
  return geometry;
}

export function tunnelBoxSpecs(w=1,h=1,d=1){
  const n=12,rxMid=w*.5,ryMid=h*.5,t=Math.min(w,h)*.08;
  const step=Math.PI*2/n,specs=[];
  for(let i=0;i<n;i++){
    const a=i*step,ca=Math.cos(a),sa=Math.sin(a);
    const tx=-sa*rxMid,ty=ca*ryMid;
    const segLen=step*Math.hypot(tx,ty)*1.04;
    specs.push({x:ca*rxMid,y:sa*ryMid,z:0,w:segLen,h:t,d,roll:Math.atan2(ty,tx)});
  }
  return specs;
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
