import {sampleSculptClip} from './sculpt-timeline.js';
import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildSculptPaintLayers,sampleSculptPaint,sampleSculptColor} from './sculpt-surface-paint.js';
import {sculptRigJoints,sculptTextureScale,sculptTexturePlacement,maxPaintZones,sculptFinishes} from './sculpt-format.js';

const wrapProjectionGLSL=`
varying vec3 vSculptPosition;
varying vec3 vSculptNormal;
uniform vec3 sculptCenter;
uniform float sculptExtent;
vec3 sculptWrap(sampler2D image, mat3 transform) {
  vec3 p = (vSculptPosition - sculptCenter) / sculptExtent;
  vec3 n = normalize(vSculptNormal);
  vec3 weights = pow(abs(n), vec3(6.0));
  weights /= max(dot(weights, vec3(1.0)), 0.001);
  vec2 x = vec2(p.z * (n.x < 0.0 ? 1.0 : -1.0), p.y) + 0.5;
  vec2 y = vec2(p.x, p.z * (n.y < 0.0 ? 1.0 : -1.0)) + 0.5;
  vec2 z = vec2(p.x * (n.z < 0.0 ? -1.0 : 1.0), p.y) + 0.5;
  return weights.x * texture2D(image, (transform * vec3(x, 1.0)).xy).rgb
       + weights.y * texture2D(image, (transform * vec3(y, 1.0)).xy).rgb
       + weights.z * texture2D(image, (transform * vec3(z, 1.0)).xy).rgb;
}
`;

function enableSculptSurface(material,paints,direct,bounds){
  const wrapBase=material.userData.projection==='wrap';
  const wrap=wrapBase||[...paints.values()].some(paint=>paint.userData.projection==='wrap');
  material.onBeforeCompile=shader=>{
    const uniforms=[],layers=[];
    for(const [i,paint] of paints){
      const name='sculptLayer'+i;
      shader.uniforms[name+'Color']={value:paint.color};
      uniforms.push('uniform vec3 '+name+'Color;');
      let color=name+'Color';
      if(paint.map){
        shader.uniforms[name+'Map']={value:paint.map};
        shader.uniforms[name+'Matrix']={value:paint.map.matrix};
        uniforms.push('uniform sampler2D '+name+'Map;','uniform mat3 '+name+'Matrix;');
        color+=paint.userData.projection==='wrap'?' * sculptWrap('+name+'Map,'+name+'Matrix)':
          ' * texture2D('+name+'Map,('+name+'Matrix * vec3(vSculptUv,1.0)).xy).rgb';
      }
      layers.push('if (vSculptPaint['+i+'] > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, '+color+', vSculptPaint['+i+']);');
    }
    if(direct){
      uniforms.push('varying vec4 vSculptColor;');
      layers.push('diffuseColor.rgb = diffuseColor.rgb * (1.0 - vSculptColor.a) + vSculptColor.rgb;');
    }
    let vertexDeclarations='',vertexAssignments='';
    if(paints.size){
      vertexDeclarations+='attribute vec4 sculptPaint; varying vec4 vSculptPaint; varying vec2 vSculptUv;';
      vertexAssignments+='vSculptPaint = sculptPaint; vSculptUv = uv;';
      uniforms.push('varying vec4 vSculptPaint; varying vec2 vSculptUv;');
    }
    if(direct){
      vertexDeclarations+='attribute vec4 sculptColor; varying vec4 vSculptColor;';
      vertexAssignments+='vSculptColor = sculptColor;';
    }
    if(wrap){
      vertexDeclarations+='varying vec3 vSculptPosition; varying vec3 vSculptNormal;';
      vertexAssignments+='vSculptPosition = position; vSculptNormal = normal;';
      shader.uniforms.sculptCenter={value:bounds.center};
      shader.uniforms.sculptExtent={value:bounds.extent};
      uniforms.push(wrapProjectionGLSL);
    }
    if(wrapBase){
      shader.uniforms.sculptBaseMatrix={value:material.map.matrix};
      uniforms.push('uniform mat3 sculptBaseMatrix;');
    }
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\n'+vertexDeclarations)
      .replace('#include <uv_vertex>','#include <uv_vertex>\n'+vertexAssignments);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+uniforms.join('\n'))
      .replace('#include <map_fragment>',(wrapBase?'diffuseColor.rgb *= sculptWrap(map, sculptBaseMatrix);':'#include <map_fragment>')+
        '\n'+layers.join('\n'));
  };
  material.customProgramCacheKey=()=>[Number(wrapBase),Number(direct),
    ...[...paints].map(([i,paint])=>[i,Number(Boolean(paint.map)),paint.userData.projection??'front'].join(':'))].join(',');
}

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
export function sculptBones(data,root=new T.Group()){
  const pivots=data.pivots.map(point=>new T.Vector3(...point));
  const joints=sculptRigJoints(data);
  const bones=joints.map((_,i)=>{
    const bone=new T.Bone();
    bone.position.copy(pivots[i]);
    return bone;
  });
  const segments=joints.map(([,parent],i)=>{
    if(parent<0)root.add(bones[i]);
    else{
      bones[parent].add(bones[i]);
      bones[i].position.sub(pivots[parent]);
    }
    const from=parent<0?pivots[0].clone().add(new T.Vector3(0,.19,0)):pivots[parent].clone().lerp(pivots[i],.55);
    return new T.Line3(from,pivots[i]);
  });
  return {root,bones,segments,restPositions:bones.map(bone=>bone.position.clone())};
}

export function makeSubpartGeometry(shape){
  switch(shape){
    case 'box':return new T.BoxGeometry(1,1,1,1,1,1);
    case 'capsule':return new T.CapsuleGeometry(.35,.6,6,14);
    case 'cone':return new T.ConeGeometry(.5,1,16);
    case 'cylinder':return new T.CylinderGeometry(.5,.5,1,16);
    case 'torus':return new T.TorusGeometry(.42,.13,12,28);
    case 'ring':return new T.TorusGeometry(.46,.06,10,32);
    default:return new T.SphereGeometry(.5,20,16);
  }
}

export function attachSculptSubparts(data,bones,pivots=data?.pivots??[]){
  const list=Array.isArray(data?.subparts)?data.subparts:[];
  const created=[];
  const disposables=[];
  for(const [index,part] of list.entries()){
    const boneIdx=Math.max(0,Math.min(bones.length-1,part.bone??0));
    const bone=bones[boneIdx];
    const bonePivot=pivots[boneIdx]??[0,0,0];
    const geo=makeSubpartGeometry(part.shape);
    const hasDom=typeof document!=='undefined'&&document.createElementNS;
    const map=part.texture&&hasDom?new T.TextureLoader().load(part.texture,data?.onTextureLoad):null;
    if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.wrapS=map.wrapT=T.RepeatWrapping;disposables.push(map);}
    const mat=new T.MeshStandardMaterial({
      color:map?'#ffffff':(part.color??'#d8dce2'),
      map,
      roughness:part.roughness??.45,
      metalness:part.metalness??0,
      emissive:part.emissive??'#000000',
      emissiveIntensity:part.emissiveIntensity??0,
    });
    disposables.push(geo,mat);
    const sides=part.mirror&&Math.abs(part.pos?.[0]??0)>.001?[1,-1]:[1];
    for(const sign of sides){
      const mesh=new T.Mesh(geo,mat);
      mesh.name=part.name+(sign<0?' (Sym)':'');
      mesh.userData.subpartIndex=index;
      mesh.userData.subpartMirror=sign<0;
      mesh.castShadow=true;mesh.receiveShadow=true;
      mesh.position.set((part.pos?.[0]??0)*sign-bonePivot[0],(part.pos?.[1]??0)-bonePivot[1],(part.pos?.[2]??0)-bonePivot[2]);
      mesh.rotation.set(
        T.MathUtils.degToRad(part.rot?.[0]??0),
        T.MathUtils.degToRad((part.rot?.[1]??0)*sign),
        T.MathUtils.degToRad((part.rot?.[2]??0)*sign)
      );
      mesh.scale.set(part.scale?.[0]??.25,part.scale?.[1]??.25,part.scale?.[2]??.25);
      bone.add(mesh);
      created.push(mesh);
    }
  }
  return {
    meshes:created,
    dispose(){
      for(const m of created)m.removeFromParent();
      for(const d of disposables)d.dispose();
    },
  };
}

export function sculptRig(data,geometry=sculptGeometry(data.base,data.vertices,data.indices)){
  const mesh=new T.SkinnedMesh(geometry);
  mesh.material.dispose();
  mesh.frustumCulled=false;
  const {bones,segments,restPositions}=sculptBones(data,mesh);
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
  const surface=materializeSculpt(data,mesh);
  const subparts=attachSculptSubparts(data,bones,data.pivots);
  return {mesh,bones,restPositions,subparts:subparts.meshes,...surface,dispose(){
    subparts.dispose();mesh.skeleton.dispose();surface.dispose();
  }};
}

export function materializeSculpt(data,mesh){
  const geometry=mesh.geometry,pos=geometry.attributes.position;
  const finish=sculptFinishes[data.finish]??sculptFinishes.standard;
  const material=new T.MeshStandardMaterial({color:data.color,...finish,side:T.DoubleSide});
  mesh.material=material;
  const materials=[material],textures=[];
  let refreshPaint=()=>{};
  const slots=new Map(),paintSlots=new Map();
  function setTextureScale(zone,scale,placement){
    const slot=typeof zone==='number'?paintSlots.get(zone):slots.get(zone);
    const map=materials[slot]?.map;
    if(!map)return;
    const {angle,u,v,stretchU=1,stretchV=1,pivot=[.5,.5]}=sculptTexturePlacement(placement);
    map.repeat.set(1/(sculptTextureScale(scale)*stretchU),1/(sculptTextureScale(scale)*stretchV));
    map.center.fromArray(pivot);
    map.rotation=T.MathUtils.degToRad(angle);
    map.offset.set(u,v);map.updateMatrix();
  }
  const direct=Boolean(data.surfaceStamps);
  if((data.textures||data.paintZones?.length||direct)&&typeof document!=='undefined'&&document.createElementNS){
    function materialSlot(source,color='#ffffff'){
      const map=source?new T.TextureLoader().load(source,data.onTextureLoad):null;
      if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.wrapS=map.wrapT=T.RepeatWrapping;textures.push(map);}
      materials.push(new T.MeshStandardMaterial({color,map,...finish,side:material.side}));
      return materials.length-1;
    }
    for(const [zone,source] of Object.entries(data.textures??{})){
      const slot=materialSlot(source);slots.set(zone,slot);
      materials[slot].userData.projection=data.texturePlacement?.[zone]?.projection;
    }
    for(const [i,zone] of (data.paintZones??[]).entries()){
      if(zone.texture&&data.showPaintTextures!==false||data.showPaintMask===i){
        const mask=data.showPaintMask===i;
        const slot=materialSlot(mask?null:zone.texture,mask?'#e89469':'#ffffff');
        paintSlots.set(i,slot);
        if(!mask)materials[slot].userData.projection=data.texturePlacement?.['zone-'+i]?.projection;
      }
    }
    for(const zone of slots.keys())setTextureScale(zone,data.textureScales?.[zone],data.texturePlacement?.[zone]);
    for(const index of paintSlots.keys())setTextureScale(index,data.paintZones[index].scale,data.texturePlacement?.['zone-'+index]);
    const baseMaterialCount=materials.length-paintSlots.size;
    const original=geometry.index.array,uv=[];
    geometry.computeBoundingBox();
    const {min,max}=geometry.boundingBox;
    const width=Math.max(.001,max.x-min.x),height=Math.max(.001,max.y-min.y);
    for(let i=0;i<pos.count;i++)uv.push((pos.getX(i)-min.x)/width,(pos.getY(i)-min.y)/height);
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    const center=new T.Vector3(),normal=new T.Vector3();
    const size=max.clone().sub(min);
    const bounds={center:geometry.boundingBox.getCenter(new T.Vector3()),extent:Math.max(.001,size.x,size.y,size.z)};
    const paints=new Map([...paintSlots].map(([i,slot])=>[i,materials[slot]]));
    for(const material of materials.slice(0,baseMaterialCount)){
      if(paints.size||direct||material.userData.projection==='wrap')enableSculptSurface(material,paints,direct,bounds);
    }
    if(paintSlots.size||direct){
      const weights=new T.Float32BufferAttribute(new Float32Array(pos.count*maxPaintZones),maxPaintZones);
      geometry.setAttribute('sculptPaint',weights);
      const colors=direct?new T.Float32BufferAttribute(new Float32Array(pos.count*4),4):null;
      if(colors){colors.setUsage(T.DynamicDrawUsage);geometry.setAttribute('sculptColor',colors);}
      weights.setUsage(T.DynamicDrawUsage);
      refreshPaint=()=>{
        const layers=buildSculptPaintLayers(data.paintZones??[],paintSlots);
        const [colorLayer]=direct?buildSculptPaintLayers([{stamps:data.surfaceStamps}],new Map([[0,0]])):[];
        weights.array.fill(0);
        colors?.array.fill(0);
        if(layers.length||colorLayer)for(let i=0;i<pos.count;i++){
          center.fromBufferAttribute(pos,i);
          normal.fromBufferAttribute(geometry.attributes.normal,i);
          if(layers.length)sampleSculptPaint(layers,center,normal,weights.array,i*maxPaintZones);
          if(colorLayer)sampleSculptColor(colorLayer,center,normal,colors.array,i*4);
        }
        weights.needsUpdate=true;
        if(colors)colors.needsUpdate=true;
      };
      refreshPaint();
    }
    const buckets=materials.slice(0,baseMaterialCount).map(()=>[]);
    for(let i=0;i<original.length;i+=3){
      const a=original[i],b=original[i+1],c=original[i+2];
      const y=((pos.getY(a)+pos.getY(b)+pos.getY(c))/3-min.y)/height;
      const x=Math.abs(((pos.getX(a)+pos.getX(b)+pos.getX(c))/3-min.x)/width-.5);
      const zone=y>.77?'head':x>.26?'arms':y<.35?'legs':'body';
      buckets[slots.get(zone)??slots.get('all')??0].push(a,b,c);
    }
    geometry.clearGroups();
    let start=0;
    for(const [i,bucket] of buckets.entries()){if(bucket.length)geometry.addGroup(start,bucket.length,i);start+=bucket.length;}
    geometry.setIndex(buckets.flat());mesh.material=materials.slice(0,baseMaterialCount);
  }
  return {refreshPaint,setTextureScale,dispose(){
    mesh.removeFromParent();geometry.dispose();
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
