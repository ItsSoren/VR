import {BufferGeometry,Float32BufferAttribute,Euler,Quaternion,Vector3,MathUtils} from 'three';
import {boxCollider} from './physics.js';

const setting=(value,min,max,fallback)=>Number.isFinite(value)?MathUtils.clamp(value,min,max):fallback;
export function normalizeExcavation(raw){
  if(!raw||typeof raw!=='object')return null;
  return {cellSize:setting(raw.cellSize,.25,2,.45),radius:setting(raw.radius,.25,2,.7),
    hardness:setting(raw.hardness,.5,4,1.2),...(raw.profile==='gallery'?{
      profile:'gallery',openingWidth:setting(raw.openingWidth,.6,6,1.55),
      openingHeight:setting(raw.openingHeight,1.05,5,1.40),entryDepth:setting(raw.entryDepth,.2,6,1.1),
    }:{})};
}

export function createExcavation(piece){
  const config=normalizeExcavation(piece.excavation);
  const dimensions=[piece.w,piece.h,piece.d];
  const count=dimensions.map(size=>Math.max(1,Math.min(24,Math.ceil(size/config.cellSize))));
  const [nx,ny,nz]=count;
  const cell=dimensions.map((size,axis)=>size/count[axis]);
  const start=dimensions.map(size=>-size/2);
  const solid=new Uint8Array(nx*ny*nz).fill(1);
  const index=(x,y,z)=>x+nx*(y+ny*z);
  const geometry=new BufferGeometry(),colliders=[];
  const toWorld=new Quaternion().setFromEuler(new Euler(...[piece.pitch??0,piece.yaw??0,piece.roll??0].map(MathUtils.degToRad),'YXZ'));
  const toLocal=toWorld.clone().invert();
  const position=new Vector3(piece.x,piece.y,piece.z);
  const point=new Vector3(),inward=new Vector3();
  const volume={geometry,colliders,strike,reset,hardness:config.hardness};
  const section=config.profile==='gallery'&&nx>=3&&ny>=3&&nz>=3?{
    side:Math.min(Math.floor((nx-1)/2),Math.max(1,Math.floor((piece.w-config.openingWidth)/2/cell[0]))),
    top:Math.max(1,Math.min(ny-1,Math.ceil(config.openingHeight/cell[1]))),
    entry:Math.max(1,Math.min(nz-1,Math.round(config.entryDepth/cell[2]))),
  }:null;
  const entrySide=new Vector3();

  function clearSection(first,last){
    let changed=false;
    for(let z=first;z<=last;z++)for(let y=0;y<section.top;y++)for(let x=section.side;x<nx-section.side;x++){
      const i=index(x,y,z);
      if(solid[i]){solid[i]=0;changed=true;}
    }
    return changed;
  }

  function rebuild(){
    const used=new Uint8Array(solid.length);
    const nextColliders=[];
    const nxy=nx*ny;
    const [cx,cy,cz]=cell,[sx,sy,sz]=start;
    let faceCount=0;
    for(let z=0;z<nz;z++){
      const zOff=z*nxy;
      for(let y=0;y<ny;y++){
        const yzOff=zOff+y*nx;
        for(let x=0;x<nx;x++){
          const i=yzOff+x;
          if(!solid[i])continue;
          if(x===0||!solid[i-1])faceCount++;
          if(x===nx-1||!solid[i+1])faceCount++;
          if(y===0||!solid[i-nx])faceCount++;
          if(y===ny-1||!solid[i+nx])faceCount++;
          if(z===0||!solid[i-nxy])faceCount++;
          if(z===nz-1||!solid[i+nxy])faceCount++;
        }
      }
    }
    const vertCount=faceCount*6;
    const positions=new Float32Array(vertCount*3);
    const normals=new Float32Array(vertCount*3);
    const uvs=new Float32Array(vertCount*2);
    let pOff=0,uOff=0;
    const emitVertex=(vx,vy,vz,nxv,nyv,nzv,u,v)=>{
      positions[pOff]=vx;positions[pOff+1]=vy;positions[pOff+2]=vz;
      normals[pOff]=nxv;normals[pOff+1]=nyv;normals[pOff+2]=nzv;
      pOff+=3;
      uvs[uOff]=(u===0?vx:u===1?vy:vz)*.65;
      uvs[uOff+1]=(v===0?vx:v===1?vy:vz)*.65;
      uOff+=2;
    };
    const emitFace=(bx,by,bz,axis,sign)=>{
      const u=(axis+1)%3,v=(axis+2)%3;
      const nxv=axis===0?sign:0,nyv=axis===1?sign:0,nzv=axis===2?sign:0;
      const ux=u===0?cx:0,uy=u===1?cy:0,uz=u===2?cz:0;
      const vx=v===0?cx:0,vy=v===1?cy:0,vz=v===2?cz:0;
      const x0=sx+bx*cx+(sign>0&&axis===0?cx:0);
      const y0=sy+by*cy+(sign>0&&axis===1?cy:0);
      const z0=sz+bz*cz+(sign>0&&axis===2?cz:0);
      const x1=x0+ux,y1=y0+uy,z1=z0+uz;
      const x2=x1+vx,y2=y1+vy,z2=z1+vz;
      const x3=x0+vx,y3=y0+vy,z3=z0+vz;
      if(sign>0){
        emitVertex(x0,y0,z0,nxv,nyv,nzv,u,v);
        emitVertex(x1,y1,z1,nxv,nyv,nzv,u,v);
        emitVertex(x2,y2,z2,nxv,nyv,nzv,u,v);
        emitVertex(x0,y0,z0,nxv,nyv,nzv,u,v);
        emitVertex(x2,y2,z2,nxv,nyv,nzv,u,v);
        emitVertex(x3,y3,z3,nxv,nyv,nzv,u,v);
      }else{
        emitVertex(x0,y0,z0,nxv,nyv,nzv,u,v);
        emitVertex(x2,y2,z2,nxv,nyv,nzv,u,v);
        emitVertex(x1,y1,z1,nxv,nyv,nzv,u,v);
        emitVertex(x0,y0,z0,nxv,nyv,nzv,u,v);
        emitVertex(x3,y3,z3,nxv,nyv,nzv,u,v);
        emitVertex(x2,y2,z2,nxv,nyv,nzv,u,v);
      }
    };
    const isFreeIdx=i=>solid[i]&&!used[i];
    for(let z=0;z<nz;z++){
      const zOff=z*nxy;
      for(let y=0;y<ny;y++){
        const yzOff=zOff+y*nx;
        for(let x=0;x<nx;x++){
          const i=yzOff+x;
          if(!solid[i])continue;
          if(x===0||!solid[i-1])emitFace(x,y,z,0,-1);
          if(x===nx-1||!solid[i+1])emitFace(x,y,z,0,1);
          if(y===0||!solid[i-nx])emitFace(x,y,z,1,-1);
          if(y===ny-1||!solid[i+nx])emitFace(x,y,z,1,1);
          if(z===0||!solid[i-nxy])emitFace(x,y,z,2,-1);
          if(z===nz-1||!solid[i+nxy])emitFace(x,y,z,2,1);
          if(used[i])continue;
          let endX=x+1,endY=y+1,endZ=z+1;
          while(endX<nx&&isFreeIdx(yzOff+endX))endX++;
          const layer=(yy,zz)=>{
            if(yy>=ny||zz>=nz)return false;
            const row=zz*nxy+yy*nx;
            for(let xx=x;xx<endX;xx++)if(!isFreeIdx(row+xx))return false;
            return true;
          };
          while(layer(endY,z))endY++;
          const plane=zz=>{
            if(zz>=nz)return false;
            for(let yy=y;yy<endY;yy++)if(!layer(yy,zz))return false;
            return true;
          };
          while(plane(endZ))endZ++;
          for(let zz=z;zz<endZ;zz++){
            const pZ=zz*nxy;
            for(let yy=y;yy<endY;yy++){
              const row=pZ+yy*nx;
              for(let xx=x;xx<endX;xx++)used[row+xx]=1;
            }
          }
          const half=new Vector3((endX-x)*cx*.5,(endY-y)*cy*.5,(endZ-z)*cz*.5);
          const center=new Vector3(sx+(endX+x)*cx*.5,sy+(endY+y)*cy*.5,sz+(endZ+z)*cz*.5);
          nextColliders.push({position:center.applyQuaternion(toWorld).add(position),quaternion:toWorld.clone(),
            half,min:half.clone().negate(),shape:boxCollider(half),friction:piece.grip??.8,gravity:piece.gravity??1,
            bounce:piece.bounce??1,type:piece.material,sound:piece.surfaceSound,excavation:volume});
        }
      }
    }
    geometry.dispose();
    geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
    geometry.setAttribute('normal',new Float32BufferAttribute(normals,3));
    geometry.setAttribute('uv',new Float32BufferAttribute(uvs,2));
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    colliders.splice(0,colliders.length,...nextColliders);
  }

  function strike(worldPoint,speed,normal){
    if(!(speed>=2.6*config.hardness))return false;
    point.copy(worldPoint).sub(position).applyQuaternion(toLocal);
    if(normal)point.addScaledVector(inward.copy(normal).applyQuaternion(toLocal),-.12);
    if(point.toArray().some((value,a)=>Math.abs(value)>dimensions[a]/2+.20))return false;
    const center=point.toArray();
    const cellIndex=center.map((value,a)=>MathUtils.clamp(Math.floor((value-start[a])/cell[a]),0,count[a]-1));
    if(section){
      if(!normal||entrySide.copy(normal).applyQuaternion(toLocal).z<.65||
         cellIndex[0]<section.side||cellIndex[0]>=nx-section.side||cellIndex[1]>=section.top)return false;
      const layers=Math.max(1,Math.min(3,Math.floor(config.radius/(cell[2]*Math.sqrt(config.hardness)))));
      const end=cellIndex[2],first=Math.max(0,end-layers+1);
      if(!clearSection(first,end))return false;
      rebuild();return true;
    }
    const radius2=config.radius**2*Math.min(1,1.2/config.hardness);
    let changed=false;
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const i=index(x,y,z);
      if(!solid[i])continue;
      const d=(start[0]+(x+.5)*cell[0]-point.x)**2+
        (start[1]+(y+.5)*cell[1]-point.y)**2+(start[2]+(z+.5)*cell[2]-point.z)**2;
      if(d>radius2&&(x!==cellIndex[0]||y!==cellIndex[1]||z!==cellIndex[2]))continue;
      solid[i]=0;changed=true;
    }
    if(changed)rebuild();
    return changed;
  }
  function reset(){
    solid.fill(1);
    if(section)clearSection(nz-section.entry,nz-1);
    rebuild();
  }
  reset();
  return volume;
}
