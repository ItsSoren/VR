import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {sculptRigJoints} from './sculpt-format.js';

export function sculptGeometry(base,vertices,indices){
  if(indices){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices.map(n=>n/1000),3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
  const source=base==='cube'?new T.BoxGeometry(.9,1.25,.67,18,18,18):new T.IcosahedronGeometry(1,15);
  source.deleteAttribute('normal');
  source.deleteAttribute('uv');
  const geometry=mergeVertices(source,.00001);
  source.dispose();
  if(base==='sphere')geometry.scale(.46,.64,.34);
  geometry.translate(0,.68,0);
  if(vertices)geometry.attributes.position.array.set(vertices.map(n=>n/1000));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
export function sculptVertices(geometry){
  return Array.from(geometry.attributes.position.array,n=>Math.round(n*1000));
}
export function sculptRig(data,geometry=sculptGeometry(data.base,data.vertices,data.indices)){
  const material=new T.MeshStandardMaterial({color:data.color,roughness:.86,side:T.DoubleSide});
  const mesh=new T.SkinnedMesh(geometry,material);
  mesh.frustumCulled=false;
  const pivots=data.pivots.map(point=>new T.Vector3(...point));
  const joints=sculptRigJoints(data);
  const bones=joints.map((_,i)=>{
    const bone=new T.Bone();
    bone.position.copy(pivots[i]);
    return bone;
  });
  const segments=joints.map(([,parent],i)=>{
    if(parent<0)mesh.add(bones[i]);
    else{
      bones[parent].add(bones[i]);
      bones[i].position.sub(pivots[parent]);
    }
    const from=parent<0?pivots[0].clone().add(new T.Vector3(0,.19,0)):pivots[parent].clone().lerp(pivots[i],.55);
    return new T.Line3(from,pivots[i]);
  });
  const pos=geometry.attributes.position,indices=[],weights=[];
  const blend=4.6-4*(data.skinBlend??.5);
  const point=new T.Vector3(),near=new T.Vector3();
  for(let i=0;i<pos.count;i++){
    point.fromBufferAttribute(pos,i);
    const selected=segments.map((segment,j)=>[j,(segment.distanceSq()<1e-10?segment.end:segment.closestPointToPoint(point,true,near)).distanceToSquared(point)])
      .sort((a,b)=>a[1]-b[1]).slice(0,4);
    const strength=selected.map(([,dist])=>1/(.0018+dist)**blend);
    const total=strength.reduce((a,b)=>a+b,0);
    for(let j=0;j<4;j++){indices.push(selected[j][0]);weights.push(strength[j]/total);}
  }
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  mesh.bind(new T.Skeleton(bones));
  const materials=[material],textures=[];
  if(data.textures&&typeof document!=='undefined'&&document.createElementNS){
    const slots=new Map();
    for(const [zone,source] of Object.entries(data.textures)){
      const texture=new T.TextureLoader().load(source,data.onTextureLoad);
      texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
      textures.push(texture);
      slots.set(zone,materials.length);
      materials.push(new T.MeshStandardMaterial({color:'#ffffff',map:texture,roughness:.86,side:T.DoubleSide}));
    }
    const indices=geometry.index.array,buckets=materials.map(()=>[]),uv=[];
    geometry.computeBoundingBox();
    const {min,max}=geometry.boundingBox;
    const width=Math.max(.001,max.x-min.x),height=Math.max(.001,max.y-min.y);
    for(let i=0;i<pos.count;i++)uv.push((pos.getX(i)-min.x)/width,(pos.getY(i)-min.y)/height);
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2];
      const y=((pos.getY(a)+pos.getY(b)+pos.getY(c))/3-min.y)/height;
      const x=Math.abs(((pos.getX(a)+pos.getX(b)+pos.getX(c))/3-min.x)/width-.5);
      const zone=y>.77?'head':x>.26?'arms':y<.35?'legs':'body';
      buckets[slots.get(zone)??slots.get('all')??0].push(a,b,c);
    }
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.clearGroups();
    let start=0;
    for(const [i,bucket] of buckets.entries()){if(bucket.length)geometry.addGroup(start,bucket.length,i);start+=bucket.length;}
    geometry.setIndex(buckets.flat());mesh.material=materials;
  }
  return {mesh,bones,dispose(){
    mesh.removeFromParent();mesh.skeleton.dispose();geometry.dispose();
    for(const m of materials)m.dispose();
    for(const texture of textures)texture.dispose();
  }};
}
export function applySculptPose(rig,pose){
  for(const [i,bone] of rig.bones.entries())bone.rotation.set(...(pose[i]??[0,0,0]).map(T.MathUtils.degToRad));
}
export function playSculptClip(rig,frames,time,loop=true){
  if(!frames.length)return;
  const duration=frames.reduce((sum,frame)=>sum+frame.duration,0);
  time=loop?time%duration:Math.min(time,duration);
  for(const [i,frame] of frames.entries()){
    if(time>frame.duration&&i<frames.length-1){time-=frame.duration;continue;}
    const next=frames[loop?(i+1)%frames.length:Math.min(i+1,frames.length-1)];
    const t=T.MathUtils.smoothstep(time/frame.duration,0,1);
    for(const [j,bone] of rig.bones.entries())bone.rotation.set(...(frame.pose[j]??[0,0,0]).map((v,axis)=>
      T.MathUtils.degToRad(T.MathUtils.lerp(v,next.pose[j]?.[axis]??0,t))));
    return;
  }
}
