import {sampleSculptClip} from './sculpt-timeline.js';
import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildSculptPaintLayers,paintedSculptMaterial} from './sculpt-surface-paint.js';
import {sculptRigJoints,sculptTextureScale,sculptTexturePlacement} from './sculpt-format.js';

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
  let refreshPaint=()=>{};
  const slots=new Map(),paintSlots=new Map();
  function setTextureScale(zone,scale,placement){
    const slot=typeof zone==='number'?paintSlots.get(zone):slots.get(zone);
    const map=materials[slot]?.map;
    if(!map)return;
    map.repeat.setScalar(1/sculptTextureScale(scale));
    const {angle,u,v}=sculptTexturePlacement(placement);
    map.center.setScalar(.5);
    map.rotation=T.MathUtils.degToRad(angle);
    map.offset.set(u,v);
  }
  if((data.textures||data.paintZones?.length)&&typeof document!=='undefined'&&document.createElementNS){
    function materialSlot(source,color='#ffffff'){
      const map=source?new T.TextureLoader().load(source,data.onTextureLoad):null;
      if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.wrapS=map.wrapT=T.RepeatWrapping;textures.push(map);}
      materials.push(new T.MeshStandardMaterial({color,map,roughness:material.roughness,side:material.side}));
      return materials.length-1;
    }
    for(const [zone,source] of Object.entries(data.textures??{}))slots.set(zone,materialSlot(source));
    for(const [i,zone] of (data.paintZones??[]).entries()){
      if(zone.texture&&data.showPaintTextures!==false||data.showPaintMask===i)paintSlots.set(i,materialSlot(
        data.showPaintMask===i?null:zone.texture,data.showPaintMask===i||!zone.texture?'#e89469':'#ffffff'));
    }
    for(const zone of slots.keys())setTextureScale(zone,data.textureScales?.[zone],data.texturePlacement?.[zone]);
    for(const index of paintSlots.keys())setTextureScale(index,data.paintZones[index].scale,data.texturePlacement?.['zone-'+index]);
    const original=geometry.index.array,uv=[];
    geometry.computeBoundingBox();
    const {min,max}=geometry.boundingBox;
    const width=Math.max(.001,max.x-min.x),height=Math.max(.001,max.y-min.y);
    for(let i=0;i<pos.count;i++)uv.push((pos.getX(i)-min.x)/width,(pos.getY(i)-min.y)/height);
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const center=new T.Vector3(),normal=new T.Vector3(),leg1=new T.Vector3(),leg2=new T.Vector3();
    refreshPaint=()=>{
      const layers=buildSculptPaintLayers(data.paintZones??[],paintSlots);
      const buckets=materials.map(()=>[]);
      for(let i=0;i<original.length;i+=3){
        const a=original[i],b=original[i+1],c=original[i+2];
        center.fromBufferAttribute(pos,a);
        leg1.fromBufferAttribute(pos,b).sub(center);
        leg2.fromBufferAttribute(pos,c).sub(center);
        center.addScaledVector(leg1,1/3).addScaledVector(leg2,1/3);
        const y=(center.y-min.y)/height,x=Math.abs((center.x-min.x)/width-.5);
        const zone=y>.77?'head':x>.26?'arms':y<.35?'legs':'body';
        const painted=layers.length?paintedSculptMaterial(layers,center,normal.crossVectors(leg1,leg2).normalize()):undefined;
        buckets[painted??slots.get(zone)??slots.get('all')??0].push(a,b,c);
      }
      geometry.clearGroups();
      let start=0;
      for(const [i,bucket] of buckets.entries()){if(bucket.length)geometry.addGroup(start,bucket.length,i);start+=bucket.length;}
      geometry.setIndex(buckets.flat());
    };
    refreshPaint();mesh.material=materials;
  }
  return {mesh,bones,restPositions:bones.map(bone=>bone.position.clone()),refreshPaint,setTextureScale,dispose(){
    mesh.removeFromParent();mesh.skeleton.dispose();geometry.dispose();
    for(const m of materials)m.dispose();
    for(const texture of textures)texture.dispose();
  }};
}
export function applySculptPose(rig,pose,offsets,previous,blend=1){
  const {degToRad,lerp}=T.MathUtils;
  for(const [i,bone] of rig.bones.entries()){
    const angles=pose[i],from=previous?.pose[i],offset=offsets?.[i],origin=previous?.offsets?.[i];
    bone.rotation.set(degToRad(lerp(from?.[0]??0,angles?.[0]??0,blend)),
      degToRad(lerp(from?.[1]??0,angles?.[1]??0,blend)),
      degToRad(lerp(from?.[2]??0,angles?.[2]??0,blend)));
    bone.position.copy(rig.restPositions[i]);
    if(offset||origin){
      bone.position.x+=lerp(origin?.[0]??0,offset?.[0]??0,blend);
      bone.position.y+=lerp(origin?.[1]??0,offset?.[1]??0,blend);
      bone.position.z+=lerp(origin?.[2]??0,offset?.[2]??0,blend);
    }
  }
}
export function playSculptClip(rig,frames,time,loop=true,previous,blend){
  const pose=sampleSculptClip(frames,time,loop);
  if(pose)applySculptPose(rig,pose,sampleSculptClip(frames,time,loop,'offsets'),previous,blend);
}
