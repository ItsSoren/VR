import * as T from 'three';
import {maxSculptVertices} from './sculpt-format.js';

export const DEFAULT_SCULPT_MAX_EXTENT=8;
export const sculptFalloffNames=['smooth','sharp','sphere','flat','tip','linear'];
export const sculptToolNames=[
  'draw','carve','clay','clayStrips','inflate','flatten','scrape','crease','pinch','grab','snakeHook','smooth',
];

const TOOL_ALIASES=Object.freeze({
  draw:'draw',relief:'draw',
  carve:'carve',creuser:'carve',
  clay:'clay',
  clayStrips:'clayStrips','clay-strips':'clayStrips',claystrips:'clayStrips',
  inflate:'inflate',
  flatten:'flatten',aplanir:'flatten',
  scrape:'scrape',gratter:'scrape',
  crease:'crease',pli:'crease',
  pinch:'pinch',pincer:'pinch',
  grab:'grab',deplacer:'grab',
  snakeHook:'snakeHook',hook:'snakeHook',allonger:'snakeHook',
  smooth:'smooth',lisser:'smooth',
});

export function normalizeSculptTool(tool){
  return TOOL_ALIASES[tool]??'draw';
}

const clamp01=v=>v<=0?0:v>=1?1:v;
const smoothstep01=t=>t*t*(3-2*t);

export function evaluateFalloff(t,curve='smooth'){
  const u=clamp01(t);
  if(u>=1)return 0;
  if(u<=0)return 1;
  switch(curve){
    case 'linear':return 1-u;
    case 'sharp':{const inv=1-u;return inv*inv;}
    case 'sphere':return Math.sqrt(Math.max(0,1-u*u));
    case 'flat':return u<=.65?1:1-smoothstep01((u-.65)/.35);
    case 'tip':{const inv=1-u;return inv*inv*inv*inv;}
    case 'smooth':
    default:return 1-smoothstep01(u);
  }
}

export function sculptNeighbors(geometry){
  const indices=geometry.index.array;
  const links=Array.from({length:geometry.attributes.position.count},()=>new Set());
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const a=indices[i+j],b=indices[i+(j+1)%3];
      links[a].add(b);links[b].add(a);
    }
  }
  return links.map(link=>Array.from(link));
}

function replaceTopology(geometry,positions,indices){
  // Release buffers for the old attributes before replacing the topology.
  geometry.dispose();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.deleteAttribute('normal');
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingBox=null;geometry.computeBoundingSphere();
}

export function refineSculpt(geometry,centers,radius,spacing,directions){
  const pos=geometry.attributes.position,index=geometry.index.array;
  const midpoint=new Map(),triangle=new T.Triangle(),nearest=new T.Vector3(),normal=new T.Vector3();
  const positions=Array.from(pos.array),indices=[];
  const edgeKey=(a,b)=>Math.min(a,b)*maxSculptVertices+Math.max(a,b);
  function split(a,b,pa,pb){
    if(pa.distanceToSquared(pb)<spacing*spacing||positions.length>=maxSculptVertices*3)return;
    const key=edgeKey(a,b);
    if(midpoint.has(key))return;
    midpoint.set(key,positions.length/3);
    positions.push((pa.x+pb.x)/2,(pa.y+pb.y)/2,(pa.z+pb.z)/2);
  }
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    triangle.a.fromBufferAttribute(pos,a);triangle.b.fromBufferAttribute(pos,b);triangle.c.fromBufferAttribute(pos,c);
    if(directions)triangle.getNormal(normal);
    if(!centers.some((center,k)=>(!directions||normal.dot(directions[k])>.24)&&
      triangle.closestPointToPoint(center,nearest).distanceToSquared(center)<radius*radius))continue;
    split(a,b,triangle.a,triangle.b);split(b,c,triangle.b,triangle.c);split(c,a,triangle.c,triangle.a);
  }
  if(!midpoint.size)return false;
  for(let i=0;i<index.length;i+=3){
    let a=index[i],b=index[i+1],c=index[i+2];
    let ab=midpoint.get(edgeKey(a,b)),bc=midpoint.get(edgeKey(b,c)),ca=midpoint.get(edgeKey(c,a));
    const count=Number(ab!==undefined)+Number(bc!==undefined)+Number(ca!==undefined);
    if(!count){indices.push(a,b,c);continue;}
    if(count===3){indices.push(a,ab,ca,ab,b,bc,bc,c,ca,ab,bc,ca);continue;}
    // Rotate until AB is split and BC has the second split, when present.
    while(ab===undefined||(count===2&&bc===undefined)){
      [a,b,c]=[b,c,a];[ab,bc,ca]=[bc,ca,ab];
    }
    if(count===1)indices.push(a,ab,c,ab,b,c);
    else indices.push(ab,b,bc,a,ab,c,ab,bc,c);
  }
  replaceTopology(geometry,positions,indices);
  return true;
}

export function sculptInfluence(pos,adjacency,center,radius,seeds,options={}){
  if(!(radius>0)||!pos?.length)return [];
  const falloff=typeof options==='string'?options:(options?.falloff??'smooth');
  const mask=typeof options==='object'&&options?options.mask:null;
  const point=new T.Vector3(),queue=[],seen=new Uint8Array(pos.length/3),weights=[];
  if(seeds?.length){
    for(const seed of seeds)if(seed>=0&&seed<seen.length)queue.push(seed);
  }else{
    let nearest=Infinity,seed=-1;
    for(let i=0;i<seen.length;i++){
      const dist=point.fromArray(pos,i*3).distanceToSquared(center);
      if(dist<nearest){nearest=dist;seed=i;}
    }
    if(seed>=0)queue.push(seed);
  }
  for(let i=0;i<queue.length;i++){
    const id=queue[i];
    if(seen[id])continue;
    seen[id]=1;
    const distance=point.fromArray(pos,id*3).distanceTo(center);
    if(distance>=radius)continue;
    const baseWeight=evaluateFalloff(distance/radius,falloff);
    const maskFactor=mask?1-clamp01(mask[id]??0):1;
    const weight=baseWeight*maskFactor;
    if(weight>0)weights.push([id,weight]);
    const ring=adjacency[id];
    if(ring)for(let j=0;j<ring.length;j++){
      const next=ring[j];
      if(!seen[next])queue.push(next);
    }
  }
  return weights;
}

export function snapSeamX(pos,ids,epsilon=.004){
  if(!(epsilon>0)||!pos?.length)return 0;
  let snapped=0;
  if(ids){
    for(let i=0;i<ids.length;i++){
      const entry=ids[i];
      const id=Array.isArray(entry)?entry[0]:entry;
      const at=id*3;
      if(Math.abs(pos[at])<epsilon){pos[at]=0;snapped++;}
    }
  }else{
    for(let at=0;at<pos.length;at+=3){
      if(Math.abs(pos[at])<epsilon){pos[at]=0;snapped++;}
    }
  }
  return snapped;
}

function resolveBounds(options){
  if(!options||options.maxExtent===Infinity||options.maxExtent===null||options.maxExtent===false){
    return options?.bounds??null;
  }
  if(options.bounds){
    if(Array.isArray(options.bounds)&&options.bounds.length===2){
      const [min,max]=options.bounds;
      return {minX:min,minY:min,minZ:min,maxX:max,maxY:max,maxZ:max};
    }
    const min=options.bounds.min,max=options.bounds.max;
    const mn=Array.isArray(min)?min:[min??-DEFAULT_SCULPT_MAX_EXTENT,min??-DEFAULT_SCULPT_MAX_EXTENT,min??-DEFAULT_SCULPT_MAX_EXTENT];
    const mx=Array.isArray(max)?max:[max??DEFAULT_SCULPT_MAX_EXTENT,max??DEFAULT_SCULPT_MAX_EXTENT,max??DEFAULT_SCULPT_MAX_EXTENT];
    return {minX:mn[0],minY:mn[1],minZ:mn[2],maxX:mx[0],maxY:mx[1],maxZ:mx[2]};
  }
  const extent=Number.isFinite(options.maxExtent)&&options.maxExtent>0?options.maxExtent:DEFAULT_SCULPT_MAX_EXTENT;
  return {minX:-extent,minY:-extent,minZ:-extent,maxX:extent,maxY:extent,maxZ:extent};
}

function clampPoint(point,bounds){
  if(!bounds)return point;
  if(point.x<bounds.minX)point.x=bounds.minX;
  else if(point.x>bounds.maxX)point.x=bounds.maxX;
  if(point.y<bounds.minY)point.y=bounds.minY;
  else if(point.y>bounds.maxY)point.y=bounds.maxY;
  if(point.z<bounds.minZ)point.z=bounds.minZ;
  else if(point.z>bounds.maxZ)point.z=bounds.maxZ;
  return point;
}

function computeAveragePlane(original,normals,weights,options){
  const origin=new T.Vector3();
  const normal=new T.Vector3();
  let sumW=0;
  for(let i=0;i<weights.length;i++){
    const [id,w]=weights[i],at=id*3;
    origin.x+=original[at]*w;
    origin.y+=original[at+1]*w;
    origin.z+=original[at+2]*w;
    normal.x+=normals[at]*w;
    normal.y+=normals[at+1]*w;
    normal.z+=normals[at+2]*w;
    sumW+=w;
  }
  if(sumW>0)origin.multiplyScalar(1/sumW);
  if(options?.planeOrigin)origin.copy(options.planeOrigin);
  if(options?.planeNormal){
    normal.copy(options.planeNormal);
  }
  if(normal.lengthSq()>1e-12)normal.normalize();
  else normal.set(0,1,0);
  return {origin,normal};
}

export function taubinSmooth(pos,adjacency,weights,options={}){
  if(!weights?.length)return 0;
  const original=options.original??pos;
  const strength=Number.isFinite(options.strength)?Math.min(1,Math.max(0,options.strength)):1;
  const lambda=Number.isFinite(options.lambda)?options.lambda:.5;
  const mu=Number.isFinite(options.mu)?options.mu:-.51;
  const passes=Math.max(1,Math.round(options.passes??1));
  const mask=options.mask??null;
  const seamEpsilon=options.seamEpsilon??(options.snapSeam?.004:0);
  const bounds=resolveBounds(options);

  const count=weights.length;
  const indexMap=new Map();
  const cur=new Float64Array(count*3);
  const next=new Float64Array(count*3);
  const effW=new Float64Array(count);

  for(let i=0;i<count;i++){
    const [id,w]=weights[i],at=id*3,li=i*3;
    indexMap.set(id,i);
    cur[li]=original[at];cur[li+1]=original[at+1];cur[li+2]=original[at+2];
    const m=mask?1-clamp01(mask[id]??0):1;
    effW[i]=w*strength*m;
  }

  const runPass=(src,dst,factor)=>{
    for(let i=0;i<count;i++){
      const [id]=weights[i],ring=adjacency[id],li=i*3;
      const sx=src[li],sy=src[li+1],sz=src[li+2];
      const w=effW[i];
      if(!ring?.length||w===0){
        dst[li]=sx;dst[li+1]=sy;dst[li+2]=sz;
        continue;
      }
      let ax=0,ay=0,az=0;
      for(let j=0;j<ring.length;j++){
        const nid=ring[j];
        const local=indexMap.get(nid);
        if(local!==undefined){
          const nli=local*3;
          ax+=src[nli];ay+=src[nli+1];az+=src[nli+2];
        }else{
          const nat=nid*3;
          ax+=original[nat];ay+=original[nat+1];az+=original[nat+2];
        }
      }
      const inv=1/ring.length;
      const k=factor*w;
      dst[li]=sx+(ax*inv-sx)*k;
      dst[li+1]=sy+(ay*inv-sy)*k;
      dst[li+2]=sz+(az*inv-sz)*k;
    }
  };

  for(let p=0;p<passes;p++){
    runPass(cur,next,lambda);
    runPass(next,cur,mu);
  }

  const point=new T.Vector3();
  for(let i=0;i<count;i++){
    const [id]=weights[i],at=id*3,li=i*3;
    point.set(cur[li],cur[li+1],cur[li+2]);
    if(seamEpsilon>0&&(Math.abs(original[at])<seamEpsilon||Math.abs(point.x)<seamEpsilon)){
      point.x=0;
    }
    clampPoint(point,bounds).toArray(pos,at);
  }
  return count;
}

export function shapeSculpt(pos,original,normals,adjacency,weights,center,tool,translation,strength,mirror=false,options={}){
  if(!weights?.length)return;
  const mode=normalizeSculptTool(tool);
  const opts=options&&typeof options==='object'?options:{};
  const mask=opts.mask??null;
  const bounds=resolveBounds(opts);
  const seamEpsilon=opts.seamEpsilon??(opts.snapSeam?.004:0);
  const point=new T.Vector3(),vector=new T.Vector3(),axis=new T.Vector3(),tangent=new T.Vector3();

  if(mode==='smooth'){
    const useTaubin=opts.smoothMode!=='laplacian'&&opts.taubin!==false;
    if(useTaubin){
      const tCfg=opts.taubin&&typeof opts.taubin==='object'?opts.taubin:{};
      taubinSmooth(pos,adjacency,weights,{
        original,
        strength:Math.min(1,Math.abs(strength)),
        lambda:tCfg.lambda??.5,
        mu:tCfg.mu??-.51,
        passes:tCfg.passes??1,
        mask,
        seamEpsilon,
        bounds:bounds?{min:[bounds.minX,bounds.minY,bounds.minZ],max:[bounds.maxX,bounds.maxY,bounds.maxZ]}:null,
        maxExtent:bounds?undefined:Infinity,
      });
      return;
    }
    for(let i=0;i<weights.length;i++){
      const [id,rawW]=weights[i],ring=adjacency[id],at=id*3;
      const weight=mask?rawW*(1-clamp01(mask[id]??0)):rawW;
      point.fromArray(original,at);
      if(ring?.length&&weight>0){
        vector.set(0,0,0);
        for(let j=0;j<ring.length;j++){
          const nat=ring[j]*3;
          vector.x+=original[nat];vector.y+=original[nat+1];vector.z+=original[nat+2];
        }
        point.lerp(vector.multiplyScalar(1/ring.length),Math.min(1,Math.abs(strength))*weight);
      }
      if(seamEpsilon>0&&(Math.abs(original[at])<seamEpsilon||Math.abs(point.x)<seamEpsilon))point.x=0;
      clampPoint(point,bounds).toArray(pos,at);
    }
    return;
  }

  let plane=null;
  if(mode==='draw'||mode==='carve'||mode==='clay'||mode==='clayStrips'||mode==='flatten'||mode==='scrape'||mode==='crease'){
    plane=computeAveragePlane(original,normals,weights,opts);
  }

  const hasTranslation=Boolean(translation&&(translation.x!==0||translation.y!==0||translation.z!==0));
  if(opts.tangent){
    tangent.copy(opts.tangent);
    if(mirror)tangent.x*=-1;
    if(tangent.lengthSq()>1e-12)tangent.normalize();
  }else if(hasTranslation){
    tangent.copy(translation);
    if(mirror)tangent.x*=-1;
    if(tangent.lengthSq()>1e-12)tangent.normalize();
  }

  const trail=Array.isArray(opts.trail)&&opts.trail.length>=2?opts.trail:null;
  const trailDir=new T.Vector3();
  if(trail){
    const last=trail[trail.length-1],prev=trail[trail.length-2];
    trailDir.subVectors(last,prev);
    if(mirror)trailDir.x*=-1;
    if(trailDir.lengthSq()>1e-12)trailDir.normalize();
    else trailDir.set(0,0,0);
  }

  const pullLength=hasTranslation?Math.hypot(translation.x,translation.y,translation.z):0;
  const hookTaper=Number.isFinite(opts.taper)?opts.taper:1.45;
  const hookPinch=Number.isFinite(opts.pinch)?opts.pinch:.35;
  const hookNeck=Math.min(1,pullLength*6)*hookPinch;
  const stripRatio=Number.isFinite(opts.stripAspect)?opts.stripAspect:.55;

  for(let i=0;i<weights.length;i++){
    const [id,rawW]=weights[i],at=id*3;
    const weight=mask?rawW*(1-clamp01(mask[id]??0)):rawW;
    if(weight<=0)continue;
    point.fromArray(original,at);

    if(mode==='grab'){
      vector.copy(translation);
      if(mirror)vector.x*=-1;
      point.addScaledVector(vector,weight*strength);
    }else if(mode==='snakeHook'){
      vector.copy(translation);
      if(mirror)vector.x*=-1;
      if(trailDir.lengthSq()>0&&pullLength>0){
        const curveBlend=(1-weight)*.35;
        vector.lerp(axis.copy(trailDir).multiplyScalar(pullLength),curveBlend);
      }
      const tapered=Math.pow(weight,hookTaper);
      point.addScaledVector(vector,tapered*strength);
      if(hookNeck>0&&tangent.lengthSq()>0){
        axis.subVectors(point,center);
        const along=axis.dot(tangent);
        axis.addScaledVector(tangent,-along);
        // Pull flanks gently inward toward the pull axis (0 at exact tip w=1) to sculpt a tapered horn.
        point.addScaledVector(axis,-hookNeck*weight*(1-weight));
      }
    }else if(mode==='pinch'){
      vector.subVectors(center,point);
      if(tangent.lengthSq()>0){
        const along=vector.dot(tangent);
        vector.addScaledVector(tangent,-along);
      }
      point.addScaledVector(vector,strength*weight);
    }else if(mode==='inflate'){
      vector.fromArray(normals,at);
      if(vector.lengthSq()>1e-12)vector.normalize();
      point.addScaledVector(vector,strength*weight);
    }else if(mode==='draw'){
      // Cohesive organic relief: blend average stroke normal (70%) with vertex normal (30%).
      vector.fromArray(normals,at);
      if(vector.lengthSq()>1e-12)vector.normalize();
      axis.copy(plane.normal).multiplyScalar(.7).addScaledVector(vector,.3);
      if(axis.lengthSq()>1e-12)axis.normalize();
      else axis.copy(plane.normal);
      point.addScaledVector(axis,strength*weight);
    }else if(mode==='carve'){
      // Focused groove channel along average normal with sharper falloff profile.
      const groove=Math.pow(weight,1.35);
      point.addScaledVector(plane.normal,strength*groove);
    }else if(mode==='clay'){
      // Average-plane fill/level: raises hollows faster and gently levels peaks toward plane + strength.
      const h=axis.subVectors(point,plane.origin).dot(plane.normal);
      const targetOffset=strength;
      point.addScaledVector(plane.normal,(targetOffset-h)*weight);
    }else if(mode==='clayStrips'){
      // Ribbon-like flat-topped clay buildup oriented along stroke tangent when available.
      let stripW=clamp01(weight*1.45);
      if(tangent.lengthSq()>0){
        axis.subVectors(point,center);
        const along=Math.abs(axis.dot(tangent));
        const perp=axis.addScaledVector(tangent,-axis.dot(tangent)).length();
        const aniso=clamp01(1-Math.max(0,perp-along*stripRatio)*1.5);
        stripW*=Math.max(.35,aniso);
      }
      const h=axis.subVectors(point,plane.origin).dot(plane.normal);
      const targetOffset=strength*1.15;
      point.addScaledVector(plane.normal,(targetOffset-h)*stripW);
    }else if(mode==='flatten'){
      const h=axis.subVectors(point,plane.origin).dot(plane.normal);
      const factor=Math.min(1,Math.abs(strength))*weight;
      point.addScaledVector(plane.normal,-h*factor);
    }else if(mode==='scrape'){
      const h=axis.subVectors(point,plane.origin).dot(plane.normal);
      const factor=Math.min(1,Math.abs(strength))*weight;
      if(strength>=0?h>0:h<0){
        point.addScaledVector(plane.normal,-h*factor);
      }
    }else if(mode==='crease'){
      // Sharp V-fold: pinch flanks toward center/stroke axis + carve sharply inward (positive strength carves, negative builds ridge).
      vector.subVectors(center,point);
      if(tangent.lengthSq()>0){
        const along=vector.dot(tangent);
        vector.addScaledVector(tangent,-along);
      }
      const pinchWeight=weight*(1-.25*weight);
      point.addScaledVector(vector,Math.abs(strength)*1.25*pinchWeight);
      const fold=weight*weight;
      const n=axis.fromArray(normals,at);
      if(n.lengthSq()>1e-12)n.normalize();
      else n.copy(plane.normal);
      point.addScaledVector(n,-strength*fold);
    }else{
      point.addScaledVector(vector.fromArray(normals,at),strength*weight);
    }

    if(seamEpsilon>0&&(Math.abs(original[at])<seamEpsilon||Math.abs(point.x)<seamEpsilon)){
      point.x=0;
    }
    clampPoint(point,bounds).toArray(pos,at);
  }
}

export function createStrokeSampler({spacing=.02,lazyRadius=0,minStep=1e-5}={}){
  let currentSpacing=Math.max(minStep,spacing);
  let currentLazy=Math.max(0,lazyRadius);
  let active=false;
  const anchor=new T.Vector3();
  const lastEmitted=new T.Vector3();
  const delta=new T.Vector3();

  return {
    get spacing(){return currentSpacing;},
    get lazyRadius(){return currentLazy;},
    get anchor(){return anchor.clone();},
    get last(){return lastEmitted.clone();},
    setOptions(next={}){
      if(Number.isFinite(next.spacing))currentSpacing=Math.max(minStep,next.spacing);
      if(Number.isFinite(next.lazyRadius))currentLazy=Math.max(0,next.lazyRadius);
    },
    reset(point){
      if(!point){active=false;return null;}
      anchor.set(point.x,point.y,point.z);
      lastEmitted.copy(anchor);
      active=true;
      return anchor.clone();
    },
    sample(point){
      if(!point)return [];
      if(!active){
        return [this.reset(point)];
      }
      if(currentLazy>0){
        delta.set(point.x-anchor.x,point.y-anchor.y,point.z-anchor.z);
        const dist=delta.length();
        if(dist<=currentLazy)return [];
        anchor.addScaledVector(delta,(dist-currentLazy)/dist);
      }else{
        anchor.set(point.x,point.y,point.z);
      }
      const stamps=[];
      delta.subVectors(anchor,lastEmitted);
      let dist=delta.length();
      if(dist+1e-12<currentSpacing)return stamps;
      delta.multiplyScalar(1/dist);
      while(dist+1e-12>=currentSpacing){
        lastEmitted.addScaledVector(delta,currentSpacing);
        stamps.push(lastEmitted.clone());
        dist-=currentSpacing;
      }
      return stamps;
    },
  };
}

export function createSculptDeltaHistory({maxSteps=40}={}){
  const limit=Math.max(1,Math.round(maxSteps));
  const undoStack=[];
  const redoStack=[];

  const entryBytes=entry=>{
    if(entry.kind==='topology'){
      return (entry.beforePositions.byteLength+entry.afterPositions.byteLength+
        entry.beforeIndices.byteLength+entry.afterIndices.byteLength);
    }
    return entry.ids.byteLength+entry.before.byteLength+entry.after.byteLength;
  };

  const pushEntry=entry=>{
    undoStack.push(entry);
    redoStack.length=0;
    while(undoStack.length>limit)undoStack.shift();
  };

  const applyEntry=(target,entry,direction)=>{
    const isGeometry=Boolean(target?.attributes?.position);
    const pos=isGeometry?target.attributes.position.array:target;
    if(entry.kind==='topology'){
      if(!isGeometry)throw new Error('Topology undo/redo requires a BufferGeometry target');
      const nextPos=direction==='undo'?entry.beforePositions:entry.afterPositions;
      const nextIdx=direction==='undo'?entry.beforeIndices:entry.afterIndices;
      replaceTopology(target,new Float32Array(nextPos),new nextIdx.constructor(nextIdx));
      return {kind:'topology',count:nextPos.length/3,label:entry.label};
    }
    const values=direction==='undo'?entry.before:entry.after;
    for(let i=0;i<entry.ids.length;i++){
      const at=entry.ids[i]*3,vi=i*3;
      pos[at]=values[vi];pos[at+1]=values[vi+1];pos[at+2]=values[vi+2];
    }
    if(isGeometry){
      target.attributes.position.needsUpdate=true;
      target.computeVertexNormals();
      target.boundingBox=null;target.computeBoundingSphere();
    }
    return {kind:'delta',count:entry.ids.length,label:entry.label};
  };

  return {
    get maxSteps(){return limit;},
    get canUndo(){return undoStack.length>0;},
    get canRedo(){return redoStack.length>0;},
    get undoCount(){return undoStack.length;},
    get redoCount(){return redoStack.length;},
    get byteLength(){
      let total=0;
      for(const e of undoStack)total+=entryBytes(e);
      for(const e of redoStack)total+=entryBytes(e);
      return total;
    },
    clear(){undoStack.length=0;redoStack.length=0;},
    record(beforePos,afterPos,candidateIds=null,label=''){
      const ids=[],before=[],after=[];
      if(candidateIds){
        const seen=new Set();
        for(let i=0;i<candidateIds.length;i++){
          const item=candidateIds[i];
          const id=Array.isArray(item)?item[0]:item;
          if(seen.has(id))continue;
          seen.add(id);
          const at=id*3;
          const bx=beforePos[at],by=beforePos[at+1],bz=beforePos[at+2];
          const ax=afterPos[at],ay=afterPos[at+1],az=afterPos[at+2];
          if(bx!==ax||by!==ay||bz!==az){
            ids.push(id);before.push(bx,by,bz);after.push(ax,ay,az);
          }
        }
      }else{
        const count=Math.min(beforePos.length,afterPos.length)/3;
        for(let id=0;id<count;id++){
          const at=id*3;
          const bx=beforePos[at],by=beforePos[at+1],bz=beforePos[at+2];
          const ax=afterPos[at],ay=afterPos[at+1],az=afterPos[at+2];
          if(bx!==ax||by!==ay||bz!==az){
            ids.push(id);before.push(bx,by,bz);after.push(ax,ay,az);
          }
        }
      }
      if(!ids.length)return false;
      pushEntry({
        kind:'delta',
        ids:Uint32Array.from(ids),
        before:Float32Array.from(before),
        after:Float32Array.from(after),
        label,
      });
      return true;
    },
    recordDelta({ids,before,after,label=''}){
      if(!ids?.length)return false;
      pushEntry({
        kind:'delta',
        ids:ids instanceof Uint32Array?ids.slice():Uint32Array.from(ids),
        before:before instanceof Float32Array?before.slice():Float32Array.from(before),
        after:after instanceof Float32Array?after.slice():Float32Array.from(after),
        label,
      });
      return true;
    },
    recordTopology({beforePositions,beforeIndices,afterPositions,afterIndices,label=''}){
      if(!beforePositions||!beforeIndices||!afterPositions||!afterIndices)return false;
      const toIdx=arr=>arr instanceof Uint32Array?arr.slice():
        arr instanceof Uint16Array?arr.slice():Uint32Array.from(arr);
      pushEntry({
        kind:'topology',
        beforePositions:beforePositions instanceof Float32Array?beforePositions.slice():Float32Array.from(beforePositions),
        beforeIndices:toIdx(beforeIndices),
        afterPositions:afterPositions instanceof Float32Array?afterPositions.slice():Float32Array.from(afterPositions),
        afterIndices:toIdx(afterIndices),
        label,
      });
      return true;
    },
    undo(target){
      const entry=undoStack.pop();
      if(!entry)return null;
      redoStack.push(entry);
      return applyEntry(target,entry,'undo');
    },
    redo(target){
      const entry=redoStack.pop();
      if(!entry)return null;
      undoStack.push(entry);
      return applyEntry(target,entry,'redo');
    },
  };
}

export function simplifySculpt(geometry,centers,radius,spacing,{directions,aggression=0}={}){
  const position=geometry.attributes.position,index=geometry.index.array,count=position.count;
  const neighbors=sculptNeighbors(geometry);
  const points=Array.from({length:count},(_,i)=>new T.Vector3().fromBufferAttribute(position,i));
  const radius2=radius*radius;
  const normals=geometry.attributes.normal,normalAt=new T.Vector3();
  const inside=(id,k)=>centers[k].distanceToSquared(points[id])<radius2&&
    (!directions||normalAt.fromBufferAttribute(normals,id).dot(directions[k])>.24);
  const region=points.map((_,id)=>centers.some((_,k)=>inside(id,k)));
  if(!region.some(Boolean))return false;
  const incident=Array.from({length:count},()=>[]);
  const faces=[];
  for(let i=0;i<index.length;i+=3){
    const ids=[index[i],index[i+1],index[i+2]];
    const normal=ids.some(id=>region[id])?T.Triangle.getNormal(...ids.map(id=>points[id]),new T.Vector3()):null;
    const face={ids,normal};
    for(const id of ids)incident[id].push(face);
    faces.push(face);
  }
  const sharp=incident.map((ring,id)=>region[id]&&ring.some((face,i)=>
    ring.slice(i+1).some(other=>face.normal.dot(other.normal)<(.82-aggression*.16))));
  const maxLength2=spacing*spacing,candidates=[];
  for(let a=0;a<count;a++){
    if(!region[a]||sharp[a])continue;
    for(const b of neighbors[a]){
      if(b<=a||!region[b]||sharp[b]||!centers.some((_,k)=>inside(a,k)&&inside(b,k)))continue;
      const length2=points[a].distanceToSquared(points[b]);
      if(length2<maxLength2)candidates.push({a,b,length2});
    }
  }
  candidates.sort((a,b)=>a.length2-b.length2);
  const locked=new Set(),removed=new Map();
  const midpoint=new T.Vector3(),normal=new T.Vector3();
  for(const {a,b} of candidates){
    if(locked.has(a)||locked.has(b))continue;
    const common=neighbors[a].filter(id=>neighbors[b].includes(id));
    if(common.length!==2)continue;
    const disappearing=incident[a].filter(face=>face.ids.includes(b));
    if(disappearing.length!==2)continue;
    const facesA=incident[a].filter(face=>!face.ids.includes(b));
    const facesB=incident[b].filter(face=>!face.ids.includes(a));
    if(facesA.some(face=>common.every(id=>face.ids.includes(id)))&&facesB.some(face=>common.every(id=>face.ids.includes(id))))continue;
    midpoint.copy(points[a]).lerp(points[b],.5);
    if([...facesA,...facesB].some(face=>{
      const vertices=face.ids.map(id=>id===a||id===b?midpoint:points[id]);
      return T.Triangle.getNormal(...vertices,normal).dot(face.normal)<(.85-aggression*.12);
    }))continue;
    points[a].copy(midpoint);
    removed.set(b,a);
    locked.add(a);locked.add(b);
    for(const id of [...neighbors[a],...neighbors[b]])locked.add(id);
    if(removed.size>=64)break;
  }
  if(!removed.size)return false;
  const positions=[],indices=[],renumber=new Int32Array(count);
  for(let id=0;id<count;id++){
    if(removed.has(id))continue;
    renumber[id]=positions.length/3;
    positions.push(...points[id]);
  }
  for(const {ids} of faces){
    const [a,b,c]=ids.map(id=>renumber[removed.get(id)??id]);
    if(a!==b&&b!==c&&c!==a)indices.push(a,b,c);
  }
  replaceTopology(geometry,positions,indices);
  return true;
}
