import * as T from 'three';
import {maxSculptVertices} from './sculpt-format.js';

const adjacencyCache=new WeakMap();

/**
 * Build a flat CSR (Compressed Sparse Row) adjacency index from a triangle index buffer.
 * Zero Set allocations: uses counting sort + compact in-place deduplication.
 */
export function buildSculptAdjacency(geometryOrIndex,vertexCountArg,target=null){
  const isGeometry=Boolean(geometryOrIndex?.attributes?.position);
  if(isGeometry&&!geometryOrIndex.index)return null;
  const index=isGeometry?geometryOrIndex.index.array:geometryOrIndex;
  if(!index)return null;
  const vertexCount=isGeometry?geometryOrIndex.attributes.position.count:vertexCountArg;
  const triCount=Math.floor(index.length/3);
  const faceRefCount=triCount*3;
  const edgeDirCount=triCount*6;

  // Reuse buffers on target when capacity suffices.
  const reuse=target&&target.faceOffsets?.length>=vertexCount+1;
  const faceCounts=reuse&&target._faceCounts?.length>=vertexCount?
    target._faceCounts.fill(0,0,vertexCount):new Uint32Array(vertexCount);
  const edgeCounts=reuse&&target._edgeCounts?.length>=vertexCount?
    target._edgeCounts.fill(0,0,vertexCount):new Uint32Array(vertexCount);
  const faceOffsets=reuse?target.faceOffsets:new Uint32Array(vertexCount+1);
  const offsets=reuse?target.offsets:new Uint32Array(vertexCount+1);
  const isBoundary=reuse&&target.isBoundary?.length>=vertexCount?
    target.isBoundary.fill(0,0,vertexCount):new Uint8Array(vertexCount);

  for(let i=0;i<faceRefCount;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    faceCounts[a]++;faceCounts[b]++;faceCounts[c]++;
    if(b!==a)edgeCounts[a]++;if(c!==a)edgeCounts[a]++;
    if(c!==b)edgeCounts[b]++;if(a!==b)edgeCounts[b]++;
    if(a!==c)edgeCounts[c]++;if(b!==c)edgeCounts[c]++;
  }

  // Prefix sums for incident faces and raw directed edge slots.
  faceOffsets[0]=0;
  let fCursor=0,eCursor=0;
  const rawOffsets=reuse&&target._rawOffsets?.length>=vertexCount+1?
    target._rawOffsets:new Uint32Array(vertexCount+1);
  rawOffsets[0]=0;
  for(let v=0;v<vertexCount;v++){
    fCursor+=faceCounts[v];
    faceOffsets[v+1]=fCursor;
    eCursor+=edgeCounts[v];
    rawOffsets[v+1]=eCursor;
  }

  const faces=reuse&&target.faces?.length>=faceRefCount?
    target.faces:new Uint32Array(faceRefCount);
  const rawNeighbors=reuse&&target._rawNeighbors?.length>=edgeDirCount?
    target._rawNeighbors:new Uint32Array(edgeDirCount);

  const fWrite=reuse&&target._fWrite?.length>=vertexCount?
    target._fWrite:new Uint32Array(vertexCount);
  const eWrite=reuse&&target._eWrite?.length>=vertexCount?
    target._eWrite:new Uint32Array(vertexCount);
  for(let v=0;v<vertexCount;v++){
    fWrite[v]=faceOffsets[v];
    eWrite[v]=rawOffsets[v];
  }

  for(let t=0;t<triCount;t++){
    const i=t*3;
    const a=index[i],b=index[i+1],c=index[i+2];
    faces[fWrite[a]++]=t;
    faces[fWrite[b]++]=t;
    faces[fWrite[c]++]=t;
    if(b!==a)rawNeighbors[eWrite[a]++]=b;if(c!==a)rawNeighbors[eWrite[a]++]=c;
    if(c!==b)rawNeighbors[eWrite[b]++]=c;if(a!==b)rawNeighbors[eWrite[b]++]=a;
    if(a!==c)rawNeighbors[eWrite[c]++]=a;if(b!==c)rawNeighbors[eWrite[c]++]=b;
  }

  // Sort each vertex's directed neighbors, deduplicate, and detect boundary edges (count === 1).
  let totalUnique=0;
  const tmpNeighbors=reuse&&target._tmpNeighbors?.length>=edgeDirCount?
    target._tmpNeighbors:new Uint32Array(edgeDirCount);
  offsets[0]=0;
  for(let v=0;v<vertexCount;v++){
    const start=rawOffsets[v],end=rawOffsets[v+1];
    const len=end-start;
    if(len>1){
      // Small insertion sort is very fast for typical vertex valences (6..12).
      for(let i=start+1;i<end;i++){
        const val=rawNeighbors[i];
        let j=i-1;
        while(j>=start&&rawNeighbors[j]>val){
          rawNeighbors[j+1]=rawNeighbors[j];
          j--;
        }
        rawNeighbors[j+1]=val;
      }
    }
    let i=start;
    while(i<end){
      const n=rawNeighbors[i];
      let j=i+1;
      while(j<end&&rawNeighbors[j]===n)j++;
      const occurrences=j-i;
      if(occurrences===1)isBoundary[v]=1;
      tmpNeighbors[totalUnique++]=n;
      i=j;
    }
    offsets[v+1]=totalUnique;
  }

  const neighbors=reuse&&target.neighbors?.length>=totalUnique?
    target.neighbors:new Uint32Array(totalUnique);
  neighbors.set(tmpNeighbors.subarray(0,totalUnique));

  const out=target??{};
  out.vertexCount=vertexCount;
  out.triangleCount=triCount;
  out.edgeRefCount=totalUnique;
  out.offsets=offsets;
  out.neighbors=neighbors;
  out.faceOffsets=faceOffsets;
  out.faces=faces;
  out.isBoundary=isBoundary;
  out.version=(out.version??0)+1;
  out._indexVersion=isGeometry?(geometryOrIndex.index?.version??0):0;
  out._indexCount=index.length;
  out._faceCounts=faceCounts;
  out._edgeCounts=edgeCounts;
  out._rawOffsets=rawOffsets;
  out._rawNeighbors=rawNeighbors;
  out._tmpNeighbors=tmpNeighbors;
  out._fWrite=fWrite;
  out._eWrite=eWrite;
  out.getNeighbors=v=>out.neighbors.subarray(out.offsets[v],out.offsets[v+1]);
  out.getFaces=v=>out.faces.subarray(out.faceOffsets[v],out.faceOffsets[v+1]);
  out.toNeighborLists=()=>{
    const lists=new Array(out.vertexCount);
    for(let v=0;v<out.vertexCount;v++){
      const s=out.offsets[v],e=out.offsets[v+1];
      const row=new Array(e-s);
      for(let k=s;k<e;k++)row[k-s]=out.neighbors[k];
      lists[v]=row;
    }
    return lists;
  };
  return out;
}

/**
 * Incrementally refresh a cached CSR adjacency object.
 * When index length and vertex count match, reuses all backing typed arrays in place.
 */
export function updateSculptAdjacency(adj,geometryOrIndex,vertexCountArg){
  return buildSculptAdjacency(geometryOrIndex,vertexCountArg,adj);
}

/**
 * Return a WeakMap-cached CSR adjacency for a BufferGeometry, rebuilding only when
 * vertexCount, index length, or index buffer version changes.
 */
export function getCachedAdjacency(geometry){
  const idx=geometry?.index;
  const pos=geometry?.attributes?.position;
  if(!idx||!pos)return null;
  let cached=adjacencyCache.get(geometry);
  if(cached&&cached.vertexCount===pos.count&&cached._indexCount===idx.array.length&&cached._indexVersion===idx.version){
    return cached;
  }
  cached=buildSculptAdjacency(geometry,pos.count,cached??null);
  adjacencyCache.set(geometry,cached);
  return cached;
}

export function invalidateAdjacencyCache(geometry){
  adjacencyCache.delete(geometry);
}

/**
 * Reusable scratch container so sculpt passes avoid allocating fresh arrays per stamp.
 */
export function createSculptScratch(initialVertices=0,initialIndices=0){
  return {
    positions:new Float32Array(Math.max(0,initialVertices)*3),
    indices:new Uint32Array(Math.max(0,initialIndices)),
    seen:new Uint8Array(Math.max(0,initialVertices)),
    queue:new Uint32Array(Math.max(0,initialVertices)),
    midpointMap:new Map(),
    normalAccum:new Float32Array(Math.max(0,initialVertices)*3),
    ensureVertices(count){
      if(this.positions.length<count*3){
        const next=Math.ceil(Math.max(count,this.positions.length/3*1.5));
        this.positions=new Float32Array(next*3);
        this.normalAccum=new Float32Array(next*3);
      }
      if(this.seen.length<count){
        const next=Math.ceil(Math.max(count,this.seen.length*1.5));
        this.seen=new Uint8Array(next);
        this.queue=new Uint32Array(next);
      }
    },
    ensureIndices(count){
      if(this.indices.length<count){
        const next=Math.ceil(Math.max(count,this.indices.length*1.5));
        this.indices=new Uint32Array(next);
      }
    },
  };
}

/**
 * Update a geometry's vertex positions and normals in place without disposing the geometry.
 * When `dirtyIds` is supplied and a CSR adjacency is available, only normals for vertices
 * touching modified triangles are recomputed (fast path for small brush stamps).
 */
export function applySculptPositionsInPlace(geometry,dirtyIds=null,{recomputeNormals=true,recomputeBounds=true,adjacency=null,scratch=null}={}){
  const posAttr=geometry.attributes.position;
  posAttr.needsUpdate=true;
  if(recomputeNormals){
    const normAttr=geometry.attributes.normal;
    const dirtyCount=dirtyIds?(dirtyIds.length??dirtyIds.size??0):0;
    if(dirtyCount>0&&normAttr&&geometry.index){
      const idx=geometry.index.array;
      const vCount=posAttr.count;
      const triCount=Math.floor(idx.length/3);
      const adjValid=adjacency&&adjacency.vertexCount===vCount&&
        (!adjacency._indexCount||adjacency._indexCount===idx.length);
      const adj=adjValid?adjacency:getCachedAdjacency(geometry);
      if(!adj){
        geometry.computeVertexNormals();
      }else{
        const pos=posAttr.array,norm=normAttr.array;
        // Flat typed-array marks + accumulator (zero Set/Map/per-vertex Array allocations).
        let vertMark,faceMark,acc,dirtyList,faceList;
        if(scratch){
          scratch.ensureVertices(vCount);
          acc=scratch.normalAccum;
          if(!scratch._vertMark||scratch._vertMark.length<vCount)scratch._vertMark=new Uint8Array(vCount);
          if(!scratch._faceMark||scratch._faceMark.length<triCount)scratch._faceMark=new Uint8Array(triCount);
          if(!scratch._dirtyList||scratch._dirtyList.length<vCount)scratch._dirtyList=new Uint32Array(vCount);
          if(!scratch._faceList||scratch._faceList.length<triCount)scratch._faceList=new Uint32Array(triCount);
          vertMark=scratch._vertMark;
          faceMark=scratch._faceMark;
          dirtyList=scratch._dirtyList;
          faceList=scratch._faceList;
        }else{
          acc=new Float32Array(vCount*3);
          vertMark=new Uint8Array(vCount);
          faceMark=new Uint8Array(triCount);
          dirtyList=new Uint32Array(vCount);
          faceList=new Uint32Array(triCount);
        }
        let dvLen=0,dfLen=0;
        const markVert=v=>{
          if(vertMark[v])return;
          vertMark[v]=1;
          const at=v*3;
          acc[at]=0;acc[at+1]=0;acc[at+2]=0;
          dirtyList[dvLen++]=v;
        };
        const markFace=f=>{
          if(faceMark[f])return;
          faceMark[f]=1;
          faceList[dfLen++]=f;
        };
        const seedVert=entry=>{
          const id=Array.isArray(entry)?entry[0]:entry;
          if(!Number.isInteger(id)||id<0||id>=vCount)return;
          markVert(id);
          const fStart=adj.faceOffsets[id],fEnd=adj.faceOffsets[id+1];
          for(let k=fStart;k<fEnd;k++){
            const f=adj.faces[k];
            markFace(f);
            const fi=f*3;
            markVert(idx[fi]);markVert(idx[fi+1]);markVert(idx[fi+2]);
          }
        };
        if(dirtyIds.length!==undefined){
          for(let i=0;i<dirtyIds.length;i++)seedVert(dirtyIds[i]);
        }else{
          for(const entry of dirtyIds)seedVert(entry);
        }
        // Gather all remaining faces incident to dirty vertices so area-weighted normals match full recompute.
        for(let i=0;i<dvLen;i++){
          const v=dirtyList[i];
          const fStart=adj.faceOffsets[v],fEnd=adj.faceOffsets[v+1];
          for(let k=fStart;k<fEnd;k++)markFace(adj.faces[k]);
        }
        for(let i=0;i<dfLen;i++){
          const fi=faceList[i]*3;
          const a=idx[fi],b=idx[fi+1],c=idx[fi+2];
          const ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
          const abx=pos[b*3]-ax,aby=pos[b*3+1]-ay,abz=pos[b*3+2]-az;
          const acx=pos[c*3]-ax,acy=pos[c*3+1]-ay,acz=pos[c*3+2]-az;
          const nx=aby*acz-abz*acy;
          const ny=abz*acx-abx*acz;
          const nz=abx*acy-aby*acx;
          if(vertMark[a]){const o=a*3;acc[o]+=nx;acc[o+1]+=ny;acc[o+2]+=nz;}
          if(vertMark[b]){const o=b*3;acc[o]+=nx;acc[o+1]+=ny;acc[o+2]+=nz;}
          if(vertMark[c]){const o=c*3;acc[o]+=nx;acc[o+1]+=ny;acc[o+2]+=nz;}
        }
        for(let i=0;i<dvLen;i++){
          const v=dirtyList[i],at=v*3;
          const sx=acc[at],sy=acc[at+1],sz=acc[at+2];
          const len=Math.hypot(sx,sy,sz);
          if(len>1e-12){
            const inv=1/len;
            norm[at]=sx*inv;norm[at+1]=sy*inv;norm[at+2]=sz*inv;
          }
          vertMark[v]=0;
        }
        if(scratch){
          for(let i=0;i<dfLen;i++)faceMark[faceList[i]]=0;
        }
        normAttr.needsUpdate=true;
      }
    }else{
      geometry.computeVertexNormals();
    }
  }
  if(recomputeBounds){
    geometry.boundingBox=null;
    geometry.computeBoundingSphere();
  }
}

/**
 * Replace topology buffers on a BufferGeometry while avoiding unnecessary full geometry.dispose().
 * When buffer sizes are unchanged, copies straight into the existing BufferAttributes in place.
 */
export function updateTopologyBuffers(geometry,positions,indices,{recomputeNormals=true,recomputeBounds=true}={}){
  const posAttr=geometry.attributes.position;
  const idxAttr=geometry.index;
  const posTyped=positions instanceof Float32Array?positions:Float32Array.from(positions);
  const useUint32=idxAttr?.array instanceof Uint32Array||posTyped.length/3>65535;
  const idxTyped=indices instanceof (useUint32?Uint32Array:Uint16Array)?indices:
    (useUint32?Uint32Array.from(indices):Uint16Array.from(indices));

  if(posAttr&&posAttr.array.length===posTyped.length){
    posAttr.array.set(posTyped);
    posAttr.needsUpdate=true;
  }else{
    geometry.setAttribute('position',new T.BufferAttribute(posTyped,3));
    if(geometry.attributes.normal&&geometry.attributes.normal.count!==posTyped.length/3){
      geometry.deleteAttribute('normal');
    }
  }

  if(idxAttr&&idxAttr.array.length===idxTyped.length&&idxAttr.array.constructor===idxTyped.constructor){
    idxAttr.array.set(idxTyped);
    idxAttr.needsUpdate=true;
  }else{
    geometry.setIndex(new T.BufferAttribute(idxTyped,1));
  }

  if(recomputeNormals)geometry.computeVertexNormals();
  if(recomputeBounds){
    geometry.boundingBox=null;
    geometry.computeBoundingSphere();
  }
  invalidateAdjacencyCache(geometry);
}

/**
 * Triangle quality metric: scaled aspect ratio in [0, 1] (1 = equilateral, 0 = degenerate sliver).
 * Uses 4 * sqrt(3) * area / (l1^2 + l2^2 + l3^2), which is strictly correlated with min angle.
 */
function triQualityAndNormal(pos,a,b,c,outNormal){
  const ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
  const bx=pos[b*3],by=pos[b*3+1],bz=pos[b*3+2];
  const cx=pos[c*3],cy=pos[c*3+1],cz=pos[c*3+2];
  const abx=bx-ax,aby=by-ay,abz=bz-az;
  const bcx=cx-bx,bcy=cy-by,bcz=cz-bz;
  const cax=ax-cx,cay=ay-cy,caz=az-cz;
  const nx=aby*(-caz)-abz*(-cay);
  const ny=abz*(-cax)-abx*(-caz);
  const nz=abx*(-cay)-aby*(-cax);
  const area2=Math.hypot(nx,ny,nz);
  const denom=abx*abx+aby*aby+abz*abz+bcx*bcx+bcy*bcy+bcz*bcz+cax*cax+cay*cay+caz*caz;
  if(outNormal){
    if(area2>1e-16){
      const inv=1/area2;
      outNormal[0]=nx*inv;outNormal[1]=ny*inv;outNormal[2]=nz*inv;
    }else{
      outNormal[0]=0;outNormal[1]=0;outNormal[2]=0;
    }
  }
  if(area2<=1e-16||denom<=1e-16)return 0;
  // 2 * sqrt(3) * area2 / denom == 4 * sqrt(3) * area / (l1^2+l2^2+l3^2)
  return (3.4641016151377544*area2)/denom;
}

/**
 * Delaunay-like edge flipping to eliminate sliver triangles created by hook/grab/clay.
 * Preserves closed-manifold topology, face winding, sharp edges, and optional center seam.
 * Returns the number of edges flipped.
 */
export function flipSculptEdges(geometry,options={}){
  const posAttr=geometry.attributes.position;
  const idxAttr=geometry.index;
  if(!posAttr||!idxAttr)return 0;
  const pos=posAttr.array;
  const idx=idxAttr.array;
  const vertexCount=posAttr.count;
  const triCount=Math.floor(idx.length/3);

  const centers=options.centers??null;
  const radius=options.radius??Infinity;
  const radius2=radius*radius;
  const directions=options.directions??null;
  const maxFlips=options.maxFlips??256;
  const passes=Math.max(1,options.passes??2);
  const minImprovement=options.minAngleImprovement??.04;
  const minNormalDot=options.minNormalDot??.78;
  const sharpCos=options.sharpCos??.82;
  const seamEpsilon=options.seamEpsilon??0;
  const maxValence=options.maxValence??14;

  const edgeKey=(a,b)=>a<b?a*maxSculptVertices+b:b*maxSculptVertices+a;

  const inRegion=(a,b,normal)=>{
    if(!centers?.length)return true;
    const mx=(pos[a*3]+pos[b*3])*.5;
    const my=(pos[a*3+1]+pos[b*3+1])*.5;
    const mz=(pos[a*3+2]+pos[b*3+2])*.5;
    for(let k=0;k<centers.length;k++){
      const c=centers[k];
      const dx=mx-c.x,dy=my-c.y,dz=mz-c.z;
      if(dx*dx+dy*dy+dz*dz>=radius2)continue;
      if(directions&&directions[k]){
        const d=directions[k];
        if(normal[0]*d.x+normal[1]*d.y+normal[2]*d.z<=.24)continue;
      }
      return true;
    }
    return false;
  };

  let totalFlips=0;
  const n1=new Float64Array(3),n2=new Float64Array(3);
  const fn1=new Float64Array(3),fn2=new Float64Array(3);

  for(let pass=0;pass<passes&&totalFlips<maxFlips;pass++){
    // Map undirected edge -> up to 2 triangle references: [f1, opp1, dir1, f2, opp2, dir2]
    const edgeMap=new Map();
    const valence=new Uint16Array(vertexCount);
    for(let t=0;t<triCount;t++){
      const fi=t*3;
      const tri0=idx[fi],tri1=idx[fi+1],tri2=idx[fi+2];
      valence[tri0]++;valence[tri1]++;valence[tri2]++;
      const pairs=[[tri0,tri1,tri2],[tri1,tri2,tri0],[tri2,tri0,tri1]];
      for(let j=0;j<3;j++){
        const u=pairs[j][0],v=pairs[j][1],opp=pairs[j][2];
        const key=edgeKey(u,v);
        let rec=edgeMap.get(key);
        if(!rec){
          rec=[t,u,v,opp,-1,-1,-1,-1];
          edgeMap.set(key,rec);
        }else if(rec[4]===-1){
          rec[4]=t;rec[5]=u;rec[6]=v;rec[7]=opp;
        }else{
          rec[4]=-2; // non-manifold edge
        }
      }
    }

    const locked=new Uint8Array(vertexCount);
    let passFlips=0;

    for(const rec of edgeMap.values()){
      if(rec[4]<0)continue; // boundary or non-manifold
      const f1=rec[0],a=rec[1],b=rec[2],c=rec[3];
      const f2=rec[4],u2=rec[5],v2=rec[6],d=rec[7];
      // Require consistent opposite orientation on shared edge: tri1 has a->b, tri2 has b->a.
      if(u2!==b||v2!==a)continue;
      if(c===d||a===b||a===c||a===d||b===c||b===d)continue;
      if(locked[a]||locked[b]||locked[c]||locked[d])continue;
      // Preserve center seam edge loop.
      if(seamEpsilon>0&&Math.abs(pos[a*3])<seamEpsilon&&Math.abs(pos[b*3])<seamEpsilon)continue;
      // Avoid creating duplicate edge (c, d) -> would break manifoldness.
      if(edgeMap.has(edgeKey(c,d)))continue;
      // Avoid extreme valence spikes.
      if(valence[c]>=maxValence||valence[d]>=maxValence)continue;

      const q1=triQualityAndNormal(pos,a,b,c,n1);
      const q2=triQualityAndNormal(pos,b,a,d,n2);
      const dot12=n1[0]*n2[0]+n1[1]*n2[1]+n1[2]*n2[2];
      if(dot12<sharpCos)continue;

      const avgX=n1[0]+n2[0],avgY=n1[1]+n2[1],avgZ=n1[2]+n2[2];
      const avgLen=Math.hypot(avgX,avgY,avgZ);
      if(avgLen<1e-12)continue;
      const avgN=[avgX/avgLen,avgY/avgLen,avgZ/avgLen];
      if(!inRegion(a,b,avgN))continue;

      // Proposed flipped triangles: (a, d, c) and (b, c, d) — preserves winding & boundary edges.
      const nq1=triQualityAndNormal(pos,a,d,c,fn1);
      const nq2=triQualityAndNormal(pos,b,c,d,fn2);
      if(nq1<=0||nq2<=0)continue;
      const d1=fn1[0]*avgN[0]+fn1[1]*avgN[1]+fn1[2]*avgN[2];
      const d2=fn2[0]*avgN[0]+fn2[1]*avgN[1]+fn2[2]*avgN[2];
      if(d1<minNormalDot||d2<minNormalDot)continue;

      const curMin=Math.min(q1,q2);
      const newMin=Math.min(nq1,nq2);
      if(newMin<=curMin+minImprovement)continue;

      const fi1=f1*3,fi2=f2*3;
      idx[fi1]=a;idx[fi1+1]=d;idx[fi1+2]=c;
      idx[fi2]=b;idx[fi2+1]=c;idx[fi2+2]=d;
      locked[a]=locked[b]=locked[c]=locked[d]=1;
      valence[a]--;valence[b]--;valence[c]++;valence[d]++;
      passFlips++;
      totalFlips++;
      if(totalFlips>=maxFlips)break;
    }
    if(!passFlips)break;
  }

  if(totalFlips>0){
    idxAttr.needsUpdate=true;
    invalidateAdjacencyCache(geometry);
    if(options.recomputeNormals!==false)geometry.computeVertexNormals();
  }
  return totalFlips;
}

/**
 * Evaluate symmetric 10-float quadric Q at point (x, y, z).
 * Q = [a2, ab, ac, ad, b2, bc, bd, c2, cd, d2]
 */
function evalQuadric(q,offset,x,y,z){
  const a2=q[offset],ab=q[offset+1],ac=q[offset+2],ad=q[offset+3];
  const b2=q[offset+4],bc=q[offset+5],bd=q[offset+6];
  const c2=q[offset+7],cd=q[offset+8],d2=q[offset+9];
  const err=(
    a2*x*x+2*ab*x*y+2*ac*x*z+2*ad*x+
    b2*y*y+2*bc*y*z+2*bd*y+
    c2*z*z+2*cd*z+d2
  );
  return err>0?err:0;
}

/**
 * Solve optimal collapse point for Q = Q_a + Q_b using Cramer's rule with safe fallback
 * to the best of {midpoint, a, b}.
 */
function optimalQuadricPoint(sumQ,ax,ay,az,bx,by,bz,out){
  const mx=(ax+bx)*.5,my=(ay+by)*.5,mz=(az+bz)*.5;
  let bestX=mx,bestY=my,bestZ=mz;
  let bestErr=evalQuadric(sumQ,0,mx,my,mz);

  const errA=evalQuadric(sumQ,0,ax,ay,az);
  if(errA<bestErr){bestErr=errA;bestX=ax;bestY=ay;bestZ=az;}
  const errB=evalQuadric(sumQ,0,bx,by,bz);
  if(errB<bestErr){bestErr=errB;bestX=bx;bestY=by;bestZ=bz;}

  // Try solving the 3x3 linear system A*x = -b.
  const a00=sumQ[0],a01=sumQ[1],a02=sumQ[2],rhs0=-sumQ[3];
  const a11=sumQ[4],a12=sumQ[5],rhs1=-sumQ[6];
  const a22=sumQ[7],rhs2=-sumQ[8];
  const det=(
    a00*(a11*a22-a12*a12)-
    a01*(a01*a22-a12*a02)+
    a02*(a01*a12-a11*a02)
  );
  if(Math.abs(det)>1e-8){
    const inv=1/det;
    const sx=inv*(
      rhs0*(a11*a22-a12*a12)-
      a01*(rhs1*a22-a12*rhs2)+
      a02*(rhs1*a12-a11*rhs2)
    );
    const sy=inv*(
      a00*(rhs1*a22-a12*rhs2)-
      rhs0*(a01*a22-a12*a02)+
      a02*(a01*rhs2-rhs1*a02)
    );
    const sz=inv*(
      a00*(a11*rhs2-rhs1*a12)-
      a01*(a01*rhs2-rhs1*a02)+
      rhs0*(a01*a12-a11*a02)
    );
    const edgeLen=Math.hypot(bx-ax,by-ay,bz-az);
    const distMid=Math.hypot(sx-mx,sy-my,sz-mz);
    if(Number.isFinite(sx)&&Number.isFinite(sy)&&Number.isFinite(sz)&&distMid<=Math.max(1e-4,edgeLen*1.25)){
      const sErr=evalQuadric(sumQ,0,sx,sy,sz);
      if(sErr<bestErr){
        bestErr=sErr;bestX=sx;bestY=sy;bestZ=sz;
      }
    }
  }
  out[0]=bestX;out[1]=bestY;out[2]=bestZ;
  return bestErr;
}

/**
 * QEM-lite / silhouette-preserving local mesh simplification backed by CSR adjacency.
 */
export function simplifySculptQEM(geometry,centers,radius,spacing,options={}){
  const {
    directions=null,
    aggression=0,
    maxCollapses=128,
    preserveBoundaries=true,
    seamEpsilon=0,
    qemWeight=1,
    flipEdges=false,
  }=options;
  const posAttr=geometry?.attributes?.position;
  const idxAttr=geometry?.index;
  if(!posAttr||!idxAttr||!(radius>0)||!(spacing>0)||!centers?.length)return false;
  const pos=posAttr.array;
  const index=idxAttr.array;
  const count=posAttr.count;
  const triCount=Math.floor(index.length/3);
  const adjValid=options.adjacency&&options.adjacency.vertexCount===count&&
    (!options.adjacency._indexCount||options.adjacency._indexCount===index.length);
  const adj=adjValid?options.adjacency:getCachedAdjacency(geometry);
  if(!adj)return false;
  const normals=geometry.attributes.normal?.array;
  const radius2=radius*radius;

  const inside=(id,k)=>{
    const c=centers[k];
    const at=id*3;
    const dx=pos[at]-c.x,dy=pos[at+1]-c.y,dz=pos[at+2]-c.z;
    if(dx*dx+dy*dy+dz*dz>=radius2)return false;
    if(directions&&directions[k]&&normals){
      const d=directions[k];
      if(normals[at]*d.x+normals[at+1]*d.y+normals[at+2]*d.z<=.24)return false;
    }
    return true;
  };

  const region=new Uint8Array(count);
  let anyRegion=false;
  for(let id=0;id<count;id++){
    for(let k=0;k<centers.length;k++){
      if(inside(id,k)){region[id]=1;anyRegion=true;break;}
    }
  }
  if(!anyRegion)return false;

  // Compute face normals + area-weighted plane quadrics for vertices in the region.
  const faceNormals=new Float64Array(triCount*3);
  const faceActive=new Uint8Array(triCount);
  const quadrics=new Float64Array(count*10);
  for(let t=0;t<triCount;t++){
    const fi=t*3;
    const a=index[fi],b=index[fi+1],c=index[fi+2];
    if(!region[a]&&!region[b]&&!region[c])continue;
    faceActive[t]=1;
    const ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
    const abx=pos[b*3]-ax,aby=pos[b*3+1]-ay,abz=pos[b*3+2]-az;
    const acx=pos[c*3]-ax,acy=pos[c*3+1]-ay,acz=pos[c*3+2]-az;
    const cx=aby*acz-abz*acy,cy=abz*acx-abx*acz,cz=abx*acy-aby*acx;
    const len=Math.hypot(cx,cy,cz);
    if(len<1e-16)continue;
    const nx=cx/len,ny=cy/len,nz=cz/len;
    faceNormals[fi]=nx;faceNormals[fi+1]=ny;faceNormals[fi+2]=nz;
    const d=-(nx*ax+ny*ay+nz*az);
    const weight=Math.max(1e-6,len*.5);
    const q0=nx*nx*weight,q1=nx*ny*weight,q2=nx*nz*weight,q3=nx*d*weight;
    const q4=ny*ny*weight,q5=ny*nz*weight,q6=ny*d*weight;
    const q7=nz*nz*weight,q8=nz*d*weight,q9=d*d*weight;
    const verts=[a,b,c];
    for(let j=0;j<3;j++){
      const o=verts[j]*10;
      quadrics[o]+=q0;quadrics[o+1]+=q1;quadrics[o+2]+=q2;quadrics[o+3]+=q3;
      quadrics[o+4]+=q4;quadrics[o+5]+=q5;quadrics[o+6]+=q6;
      quadrics[o+7]+=q7;quadrics[o+8]+=q8;quadrics[o+9]+=q9;
    }
  }

  // Detect sharp feature vertices (protects cube/hard creases).
  const sharpCos=.82-aggression*.16;
  const sharp=new Uint8Array(count);
  for(let id=0;id<count;id++){
    if(!region[id])continue;
    const fStart=adj.faceOffsets[id],fEnd=adj.faceOffsets[id+1];
    outer:for(let i=fStart;i<fEnd;i++){
      const f1=adj.faces[i]*3;
      const n1x=faceNormals[f1],n1y=faceNormals[f1+1],n1z=faceNormals[f1+2];
      for(let j=i+1;j<fEnd;j++){
        const f2=adj.faces[j]*3;
        if(n1x*faceNormals[f2]+n1y*faceNormals[f2+1]+n1z*faceNormals[f2+2]<sharpCos){
          sharp[id]=1;break outer;
        }
      }
    }
  }

  const maxLength2=spacing*spacing;
  const sumQ=new Float64Array(10);
  const optPt=new Float64Array(3);
  const candidates=[];
  const lengthScale=maxLength2>1e-12?1/maxLength2:1;
  // Normalize quadric error (units: length^4) by maxLength2^2 so QEM scoring is scale-invariant.
  const qemScale=maxLength2>1e-12?1/(maxLength2*maxLength2):1;

  for(let a=0;a<count;a++){
    if(!region[a]||sharp[a])continue;
    const bStart=adj.offsets[a],bEnd=adj.offsets[a+1];
    for(let k=bStart;k<bEnd;k++){
      const b=adj.neighbors[k];
      if(b<=a||!region[b]||sharp[b])continue;
      if(preserveBoundaries&&(adj.isBoundary[a]||adj.isBoundary[b]))continue;
      if(adj.isBoundary[a]!==adj.isBoundary[b])continue;
      const onSeamA=seamEpsilon>0&&Math.abs(pos[a*3])<seamEpsilon;
      const onSeamB=seamEpsilon>0&&Math.abs(pos[b*3])<seamEpsilon;
      if(onSeamA!==onSeamB)continue;
      let sharedCenter=false;
      for(let c=0;c<centers.length;c++){
        if(inside(a,c)&&inside(b,c)){sharedCenter=true;break;}
      }
      if(!sharedCenter)continue;
      const ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
      const bx=pos[b*3],by=pos[b*3+1],bz=pos[b*3+2];
      const dx=ax-bx,dy=ay-by,dz=az-bz;
      const length2=dx*dx+dy*dy+dz*dz;
      if(length2>=maxLength2)continue;
      const oa=a*10,ob=b*10;
      for(let m=0;m<10;m++)sumQ[m]=quadrics[oa+m]+quadrics[ob+m];
      const qErr=optimalQuadricPoint(sumQ,ax,ay,az,bx,by,bz,optPt);
      if(onSeamA&&onSeamB)optPt[0]=0;
      // Blend scale-invariant normalized quadric error with edge length so flat planes collapse
      // shortest edges first while curved silhouette edges are preserved at any mesh scale.
      const score=qErr*qemScale*qemWeight*100+length2*lengthScale;
      candidates.push({a,b,score,x:optPt[0],y:optPt[1],z:optPt[2]});
    }
  }
  if(!candidates.length)return false;
  candidates.sort((u,v)=>u.score-v.score);

  const locked=new Uint8Array(count);
  const removed=new Int32Array(count).fill(-1);
  const points=new Float32Array(pos);
  const flipDot=.85-aggression*.12;
  let removedCount=0;

  const hasNeighbor=(v,target)=>{
    const s=adj.offsets[v],e=adj.offsets[v+1];
    for(let k=s;k<e;k++)if(adj.neighbors[k]===target)return true;
    return false;
  };

  for(let ci=0;ci<candidates.length;ci++){
    const cand=candidates[ci];
    const {a,b,x,y,z}=cand;
    if(locked[a]||locked[b])continue;

    // Link condition: common neighbors of (a, b) must be exactly 2 for closed interior edge.
    let c0=-1,c1=-1,commonCount=0;
    const naS=adj.offsets[a],naE=adj.offsets[a+1];
    for(let k=naS;k<naE;k++){
      const n=adj.neighbors[k];
      if(hasNeighbor(b,n)){
        if(commonCount===0)c0=n;
        else if(commonCount===1)c1=n;
        commonCount++;
        if(commonCount>2)break;
      }
    }
    if(commonCount!==2)continue;

    let disappearing=0,badCapA=false,badCapB=false;
    const faS=adj.faceOffsets[a],faE=adj.faceOffsets[a+1];
    for(let k=faS;k<faE;k++){
      const t=adj.faces[k],fi=t*3;
      const v0=index[fi],v1=index[fi+1],v2=index[fi+2];
      const hasB=v0===b||v1===b||v2===b;
      if(hasB){disappearing++;continue;}
      if((v0===c0||v1===c0||v2===c0)&&(v0===c1||v1===c1||v2===c1))badCapA=true;
    }
    if(disappearing!==2)continue;
    const fbS=adj.faceOffsets[b],fbE=adj.faceOffsets[b+1];
    for(let k=fbS;k<fbE;k++){
      const t=adj.faces[k],fi=t*3;
      const v0=index[fi],v1=index[fi+1],v2=index[fi+2];
      if(v0===a||v1===a||v2===a)continue;
      if((v0===c0||v1===c0||v2===c0)&&(v0===c1||v1===c1||v2===c1))badCapB=true;
    }
    if(badCapA&&badCapB)continue;

    // Normal flip guard for every surviving incident triangle around a and b.
    let flipped=false;
    const checkRing=(fS,fE,skipV)=>{
      for(let k=fS;k<fE;k++){
        const t=adj.faces[k],fi=t*3;
        const v0=index[fi],v1=index[fi+1],v2=index[fi+2];
        if(v0===skipV||v1===skipV||v2===skipV)continue;
        const p0x=v0===a||v0===b?x:points[v0*3];
        const p0y=v0===a||v0===b?y:points[v0*3+1];
        const p0z=v0===a||v0===b?z:points[v0*3+2];
        const p1x=v1===a||v1===b?x:points[v1*3];
        const p1y=v1===a||v1===b?y:points[v1*3+1];
        const p1z=v1===a||v1===b?z:points[v1*3+2];
        const p2x=v2===a||v2===b?x:points[v2*3];
        const p2y=v2===a||v2===b?y:points[v2*3+1];
        const p2z=v2===a||v2===b?z:points[v2*3+2];
        const abx=p1x-p0x,aby=p1y-p0y,abz=p1z-p0z;
        const acx=p2x-p0x,acy=p2y-p0y,acz=p2z-p0z;
        const nx=aby*acz-abz*acy,ny=abz*acx-abx*acz,nz=abx*acy-aby*acx;
        const len=Math.hypot(nx,ny,nz);
        if(len<1e-16){flipped=true;return;}
        const inv=1/len;
        const dot=(nx*inv)*faceNormals[fi]+(ny*inv)*faceNormals[fi+1]+(nz*inv)*faceNormals[fi+2];
        if(dot<flipDot){flipped=true;return;}
      }
    };
    checkRing(faS,faE,b);
    if(flipped)continue;
    checkRing(fbS,fbE,a);
    if(flipped)continue;

    points[a*3]=x;points[a*3+1]=y;points[a*3+2]=z;
    removed[b]=a;
    removedCount++;
    locked[a]=1;locked[b]=1;
    for(let k=naS;k<naE;k++)locked[adj.neighbors[k]]=1;
    const nbS=adj.offsets[b],nbE=adj.offsets[b+1];
    for(let k=nbS;k<nbE;k++)locked[adj.neighbors[k]]=1;
    if(removedCount>=maxCollapses)break;
  }

  if(!removedCount)return false;

  const renumber=new Int32Array(count);
  const newPositions=new Float32Array((count-removedCount)*3);
  let writeV=0;
  for(let id=0;id<count;id++){
    if(removed[id]!==-1)continue;
    renumber[id]=writeV;
    newPositions[writeV*3]=points[id*3];
    newPositions[writeV*3+1]=points[id*3+1];
    newPositions[writeV*3+2]=points[id*3+2];
    writeV++;
  }

  const newIndices=[];
  for(let t=0;t<triCount;t++){
    const fi=t*3;
    const rawA=index[fi],rawB=index[fi+1],rawC=index[fi+2];
    const a=renumber[removed[rawA]!==-1?removed[rawA]:rawA];
    const b=renumber[removed[rawB]!==-1?removed[rawB]:rawB];
    const c=renumber[removed[rawC]!==-1?removed[rawC]:rawC];
    if(a!==b&&b!==c&&c!==a)newIndices.push(a,b,c);
  }

  updateTopologyBuffers(geometry,newPositions,newIndices,{recomputeNormals:true,recomputeBounds:true});
  if(flipEdges){
    flipSculptEdges(geometry,{centers,radius,directions,seamEpsilon,sharpCos});
  }
  return true;
}

/**
 * Compute an oriented surface tangent frame for a brush ring.
 */
function buildTangentFrame(normal,strokeTangent,outT,outB,outN){
  const nLen=Math.hypot(normal.x,normal.y,normal.z);
  if(nLen>1e-12){
    outN.x=normal.x/nLen;outN.y=normal.y/nLen;outN.z=normal.z/nLen;
  }else{
    outN.x=0;outN.y=1;outN.z=0;
  }
  let hasStroke=false;
  if(strokeTangent){
    const dot=strokeTangent.x*outN.x+strokeTangent.y*outN.y+strokeTangent.z*outN.z;
    const tx=strokeTangent.x-outN.x*dot;
    const ty=strokeTangent.y-outN.y*dot;
    const tz=strokeTangent.z-outN.z*dot;
    const tLen=Math.hypot(tx,ty,tz);
    if(tLen>1e-8){
      outT.x=tx/tLen;outT.y=ty/tLen;outT.z=tz/tLen;
      hasStroke=true;
    }
  }
  if(!hasStroke){
    // Pick least-aligned world axis for a stable orthonormal basis.
    const refX=Math.abs(outN.y)<.9?0:1;
    const refY=Math.abs(outN.y)<.9?1:0;
    const tx=refY*outN.z;
    const ty=-refX*outN.z;
    const tz=refX*outN.y-refY*outN.x;
    const tLen=Math.hypot(tx,ty,tz);
    outT.x=tx/tLen;outT.y=ty/tLen;outT.z=tz/tLen;
  }
  // B = N x T
  outB.x=outN.y*outT.z-outN.z*outT.y;
  outB.y=outN.z*outT.x-outN.x*outT.z;
  outB.z=outN.x*outT.y-outN.y*outT.x;
}

function writeRingBuffer(out,center,t,b,n,radius,segments,offset){
  const cx=center.x+n.x*offset;
  const cy=center.y+n.y*offset;
  const cz=center.z+n.z*offset;
  const step=(Math.PI*2)/segments;
  for(let i=0;i<=segments;i++){
    const angle=i===segments?0:i*step;
    const ca=Math.cos(angle)*radius;
    const sa=Math.sin(angle)*radius;
    const at=i*3;
    out[at]=cx+t.x*ca+b.x*sa;
    out[at+1]=cy+t.y*ca+b.y*sa;
    out[at+2]=cz+t.z*ca+b.z*sa;
  }
}

function writeRayBuffer(out,center,dir,length,offset){
  const ox=center.x+dir.x*offset,oy=center.y+dir.y*offset,oz=center.z+dir.z*offset;
  out[0]=ox;out[1]=oy;out[2]=oz;
  out[3]=ox+dir.x*length;out[4]=oy+dir.y*length;out[5]=oz+dir.z*length;
}

/**
 * Generate oriented surface brush ring preview geometry (plus mirrored twin ring,
 * optional falloff inner ring, surface normal line, and stroke tangent line).
 * Supports passing a reusable `out` object to avoid per-frame allocations.
 */
export function createBrushRingPreview(center,normal,radius,options={}){
  const segments=Math.max(8,Math.round(options.segments??48));
  const normalOffset=options.normalOffset??.003;
  const normalLength=options.normalLength??Math.max(.04,radius*.85);
  const rawInnerRatio=options.innerRatio??0;
  const innerRatio=Number.isFinite(rawInnerRatio)&&rawInnerRatio>0&&rawInnerRatio<1?rawInnerRatio:0;
  const mirror=Boolean(options.mirror);
  const mirrorAxis=options.mirrorAxis==='y'?'y':options.mirrorAxis==='z'?'z':'x';
  const strokeTangent=options.strokeTangent??null;
  const ringLen=(segments+1)*3;

  const out=options.out??{};
  if(!out.ring||out.ring.length!==ringLen)out.ring=new Float32Array(ringLen);
  if(!out.normalLine||out.normalLine.length!==6)out.normalLine=new Float32Array(6);
  if(innerRatio>0){
    if(!out.innerRing||out.innerRing.length!==ringLen)out.innerRing=new Float32Array(ringLen);
  }else{
    out.innerRing=null;
  }
  if(strokeTangent){
    if(!out.tangentLine||out.tangentLine.length!==6)out.tangentLine=new Float32Array(6);
  }else{
    out.tangentLine=null;
  }

  const t=new T.Vector3(),b=new T.Vector3(),n=new T.Vector3();
  buildTangentFrame(normal,strokeTangent,t,b,n);
  writeRingBuffer(out.ring,center,t,b,n,radius,segments,normalOffset);
  if(out.innerRing)writeRingBuffer(out.innerRing,center,t,b,n,radius*innerRatio,segments,normalOffset);
  writeRayBuffer(out.normalLine,center,n,normalLength,normalOffset);
  if(out.tangentLine)writeRayBuffer(out.tangentLine,center,t,normalLength,normalOffset);

  out.segments=segments;
  out.normal={x:n.x,y:n.y,z:n.z};
  out.tangent={x:t.x,y:t.y,z:t.z};
  out.bitangent={x:b.x,y:b.y,z:b.z};

  if(mirror){
    const reflect=v=>({
      x:mirrorAxis==='x'?-v.x:v.x,
      y:mirrorAxis==='y'?-v.y:v.y,
      z:mirrorAxis==='z'?-v.z:v.z,
    });
    const mCenter=reflect(center),mNormal=reflect(normal);
    const mStroke=strokeTangent?reflect(strokeTangent):null;
    const mOut=out.mirror??{};
    if(!mOut.ring||mOut.ring.length!==ringLen)mOut.ring=new Float32Array(ringLen);
    if(!mOut.normalLine||mOut.normalLine.length!==6)mOut.normalLine=new Float32Array(6);
    if(innerRatio>0){
      if(!mOut.innerRing||mOut.innerRing.length!==ringLen)mOut.innerRing=new Float32Array(ringLen);
    }else{
      mOut.innerRing=null;
    }
    if(mStroke){
      if(!mOut.tangentLine||mOut.tangentLine.length!==6)mOut.tangentLine=new Float32Array(6);
    }else{
      mOut.tangentLine=null;
    }
    const mt=new T.Vector3(),mb=new T.Vector3(),mn=new T.Vector3();
    buildTangentFrame(mNormal,mStroke,mt,mb,mn);
    writeRingBuffer(mOut.ring,mCenter,mt,mb,mn,radius,segments,normalOffset);
    if(mOut.innerRing)writeRingBuffer(mOut.innerRing,mCenter,mt,mb,mn,radius*innerRatio,segments,normalOffset);
    writeRayBuffer(mOut.normalLine,mCenter,mn,normalLength,normalOffset);
    if(mOut.tangentLine)writeRayBuffer(mOut.tangentLine,mCenter,mt,normalLength,normalOffset);
    mOut.normal={x:mn.x,y:mn.y,z:mn.z};
    mOut.tangent={x:mt.x,y:mt.y,z:mt.z};
    mOut.bitangent={x:mb.x,y:mb.y,z:mb.z};
    out.mirror=mOut;
  }else{
    out.mirror=null;
  }

  return out;
}

/**
 * Create a reusable BufferGeometry for a brush preview ring (suitable for THREE.Line).
 */
export function createBrushRingGeometry(segments=48){
  const s=Math.max(8,Math.round(segments));
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array((s+1)*3),3));
  geometry.userData.segments=s;
  return geometry;
}

/**
 * Update a reusable brush ring BufferGeometry in place (zero allocations).
 */
export function updateBrushRingGeometry(geometry,center,normal,radius,options={}){
  const segments=geometry.userData.segments??Math.max(8,geometry.attributes.position.count-1);
  const pos=geometry.attributes.position.array;
  const offset=options.normalOffset??.003;
  const t=new T.Vector3(),b=new T.Vector3(),n=new T.Vector3();
  buildTangentFrame(normal,options.strokeTangent??null,t,b,n);
  writeRingBuffer(pos,center,t,b,n,radius,segments,offset);
  geometry.attributes.position.needsUpdate=true;
  geometry.boundingSphere=null;
  return geometry;
}
