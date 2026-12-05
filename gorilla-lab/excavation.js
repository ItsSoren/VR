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
    const positions=[],normals=[],uvs=[];
    const used=new Uint8Array(solid.length);
    const nextColliders=[];
    const free=(x,y,z)=>x<nx&&y<ny&&z<nz&&solid[index(x,y,z)]&&!used[index(x,y,z)];
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      if(!solid[index(x,y,z)])continue;
      const coords=[x,y,z];
      for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
        const neighbor=coords.slice();neighbor[axis]+=sign;
        if(neighbor[axis]>=0&&neighbor[axis]<count[axis]&&solid[index(...neighbor)])continue;
        const u=(axis+1)%3,v=(axis+2)%3;
        const order=sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2];
        for(const corner of order){
          const vertex=coords.map((i,a)=>start[a]+i*cell[a]);
          if(sign>0)vertex[axis]+=cell[axis];
          if(corner===1||corner===2)vertex[u]+=cell[u];
          if(corner>=2)vertex[v]+=cell[v];
          positions.push(...vertex);
          for(let a=0;a<3;a++)normals.push(a===axis?sign:0);
          uvs.push(vertex[u]*.65,vertex[v]*.65);
        }
      }
      if(!free(x,y,z))continue;
      let endX=x+1,endY=y+1,endZ=z+1;
      while(free(endX,y,z))endX++;
      const layer=(yy,zz)=>{
        for(let xx=x;xx<endX;xx++)if(!free(xx,yy,zz))return false;
        return true;
      };
      while(layer(endY,z))endY++;
      const plane=zz=>{
        for(let yy=y;yy<endY;yy++)if(!layer(yy,zz))return false;
        return true;
      };
      while(plane(endZ))endZ++;
      for(let zz=z;zz<endZ;zz++)for(let yy=y;yy<endY;yy++)for(let xx=x;xx<endX;xx++)used[index(xx,yy,zz)]=1;
      const ends=[endX,endY,endZ];
      const half=new Vector3(...coords.map((i,a)=>(ends[a]-i)*cell[a]/2));
      const center=new Vector3(...coords.map((i,a)=>start[a]+(ends[a]+i)*cell[a]/2));
      nextColliders.push({position:center.applyQuaternion(toWorld).add(position),quaternion:toWorld.clone(),
        half,min:half.clone().negate(),shape:boxCollider(half),friction:piece.grip??.8,gravity:piece.gravity??1,
        bounce:piece.bounce??1,type:piece.material,sound:piece.surfaceSound,excavation:volume});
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
