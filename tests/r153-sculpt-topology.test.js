import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {
  buildSculptAdjacency,
  updateSculptAdjacency,
  getCachedAdjacency,
  invalidateAdjacencyCache,
  createSculptScratch,
  applySculptPositionsInPlace,
  updateTopologyBuffers,
  flipSculptEdges,
  simplifySculptQEM,
  createBrushRingPreview,
  createBrushRingGeometry,
  updateBrushRingGeometry,
} from '../gorilla-lab/sculpt-topology.js';
import {
  sculptNeighbors,
  refineSculpt,
  simplifySculpt,
  sculptInfluence,
  shapeSculpt,
} from '../gorilla-lab/sculpt-brush.js';

function makePlane(size=2,segs=10){
  const src=new T.PlaneGeometry(size,size,segs,segs);
  src.rotateX(-Math.PI/2);
  src.deleteAttribute('uv');src.deleteAttribute('normal');
  const geo=mergeVertices(src,1e-5);
  src.dispose();
  geo.computeVertexNormals();
  return geo;
}

function makeSphere(detail=3,radius=1){
  const src=new T.IcosahedronGeometry(radius,detail);
  src.deleteAttribute('uv');src.deleteAttribute('normal');
  const geo=mergeVertices(src,1e-5);
  src.dispose();
  geo.computeVertexNormals();
  return geo;
}

function referenceNeighbors(geometry){
  const idx=geometry.index.array;
  const sets=Array.from({length:geometry.attributes.position.count},()=>new Set());
  for(let i=0;i<idx.length;i+=3){
    for(let j=0;j<3;j++){
      const a=idx[i+j],b=idx[i+(j+1)%3];
      sets[a].add(b);sets[b].add(a);
    }
  }
  return sets.map(s=>Array.from(s).sort((a,b)=>a-b));
}

function assertClosedManifold(geometry){
  const idx=geometry.index.array;
  const edgeMap=new Map();
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    assert.ok(a!==b&&b!==c&&c!==a,'degenerate triangle');
    const pairs=[[a,b],[b,c],[c,a]];
    for(const [u,v] of pairs){
      const key=u<v?u+':'+v:v+':'+u;
      const rec=edgeMap.get(key)??{uses:0,dir:0};
      rec.uses++;rec.dir+=Math.sign(u-v);
      edgeMap.set(key,rec);
    }
  }
  for(const [key,rec] of edgeMap){
    assert.equal(rec.uses,2,`edge ${key} uses=${rec.uses}`);
    assert.equal(rec.dir,0,`edge ${key} inconsistent winding dir=${rec.dir}`);
  }
}

function minTriAspect(pos,idx,triIndices){
  let worst=Infinity;
  for(const t of triIndices){
    const a=idx[t*3],b=idx[t*3+1],c=idx[t*3+2];
    const ax=pos[a*3],ay=pos[a*3+1],az=pos[a*3+2];
    const bx=pos[b*3],by=pos[b*3+1],bz=pos[b*3+2];
    const cx=pos[c*3],cy=pos[c*3+1],cz=pos[c*3+2];
    const abx=bx-ax,aby=by-ay,abz=bz-az;
    const bcx=cx-bx,bcy=cy-by,bcz=cz-bz;
    const cax=ax-cx,cay=ay-cy,caz=az-cz;
    const area2=Math.hypot(aby*(-caz)-abz*(-cay),abz*(-cax)-abx*(-caz),abx*(-cay)-aby*(-cax));
    const denom=abx*abx+aby*aby+abz*abz+bcx*bcx+bcy*bcy+bcz*bcz+cax*cax+cay*cay+caz*caz;
    const q=denom>0?(3.4641016151377544*area2)/denom:0;
    if(q<worst)worst=q;
  }
  return worst;
}

test('R153 CSR adjacency matches reference Set-based neighbors, detects boundaries, caches, and works with brushes',()=>{
  const sphere=makeSphere(2,1);
  const plane=makePlane(2,8);

  const sAdj=buildSculptAdjacency(sphere);
  const sRef=referenceNeighbors(sphere);
  assert.equal(sAdj.vertexCount,sphere.attributes.position.count);
  assert.equal(sAdj.triangleCount,sphere.index.count/3);
  for(let v=0;v<sRef.length;v++){
    assert.deepEqual(Array.from(sAdj.getNeighbors(v)),sRef[v]);
    assert.equal(sAdj.isBoundary[v],0,'closed sphere must have no boundary vertices');
  }
  assert.deepEqual(sculptNeighbors(sphere).map(r=>r.slice().sort((a,b)=>a-b)),sRef);

  const pAdj=buildSculptAdjacency(plane);
  const pPos=plane.attributes.position.array;
  let borderCount=0,interiorCount=0;
  for(let v=0;v<pAdj.vertexCount;v++){
    const onBorder=Math.abs(Math.abs(pPos[v*3])-1)<1e-4||Math.abs(Math.abs(pPos[v*3+2])-1)<1e-4;
    assert.equal(Boolean(pAdj.isBoundary[v]),onBorder);
    if(onBorder)borderCount++;else interiorCount++;
  }
  assert.ok(borderCount>0&&interiorCount>0);

  // Cache hit & invalidation on index bump
  const c1=getCachedAdjacency(sphere);
  const c2=getCachedAdjacency(sphere);
  assert.equal(c1,c2);
  const prevVersion=c1.version;
  sphere.index.needsUpdate=true;
  const c3=getCachedAdjacency(sphere);
  assert.equal(c3.version,prevVersion+1);
  const prevBuf=c3.neighbors;
  updateSculptAdjacency(c3,sphere);
  assert.equal(c3.neighbors,prevBuf,'updateSculptAdjacency must reuse backing buffer');
  invalidateAdjacencyCache(sphere);

  // Works seamlessly with sculptInfluence + shapeSculpt (Taubin smooth)
  const w=sculptInfluence(pPos,pAdj,new T.Vector3(0,0,0),0.6);
  assert.ok(w.length>5);
  const before=pPos.slice();
  shapeSculpt(pPos,before,plane.attributes.normal.array,pAdj,w,new T.Vector3(),'smooth',new T.Vector3(),0.5);
  assert.ok(pPos.every(Number.isFinite));

  sphere.dispose();plane.dispose();
});

test('R153 in-place position/normal update and topology buffer reuse avoid unnecessary dispose()',()=>{
  const geo=makePlane(2,14);
  let disposeCalls=0;
  const origDispose=geo.dispose.bind(geo);
  geo.dispose=()=>{disposeCalls++;origDispose();};

  const pos=geo.attributes.position.array;
  const adj=getCachedAdjacency(geo);
  const w=sculptInfluence(pos,adj,new T.Vector3(0,0,0),0.45);
  const orig=pos.slice();
  shapeSculpt(pos,orig,geo.attributes.normal.array,adj,w,new T.Vector3(0,0,0),'draw',new T.Vector3(),0.18);

  // Partial in-place normal recompute must match full computeVertexNormals()
  applySculptPositionsInPlace(geo,w,{adjacency:adj});
  const partialNormals=geo.attributes.normal.array.slice();
  geo.computeVertexNormals();
  const fullNormals=geo.attributes.normal.array;
  let maxErr=0;
  for(let i=0;i<partialNormals.length;i++){
    maxErr=Math.max(maxErr,Math.abs(partialNormals[i]-fullNormals[i]));
  }
  assert.ok(maxErr<1e-5,`partial normal max error ${maxErr}`);
  assert.equal(disposeCalls,0,'in-place update must never dispose geometry');

  // Same-size updateTopologyBuffers reuses exact attribute instance
  const posAttrRef=geo.attributes.position;
  const idxAttrRef=geo.index;
  updateTopologyBuffers(geo,pos.slice(),geo.index.array.slice());
  assert.equal(geo.attributes.position,posAttrRef);
  assert.equal(geo.index,idxAttrRef);
  assert.equal(disposeCalls,0);

  // Reusable scratch works across refineSculpt calls
  const scratch=createSculptScratch(100,300);
  assert.ok(refineSculpt(geo,[new T.Vector3(0,0,0)],0.5,0.08,undefined,{scratch}));
  assert.equal(disposeCalls,0,'refineSculpt must not call geometry.dispose()');
  assert.ok(scratch.midpointMap.size>0);

  origDispose();
});

test('R153 flipSculptEdges removes sliver diagonals, keeps manifold winding, sharp creases, and center seam',()=>{
  // Build a non-square stretched quad (aspect ~4:1) split along the LONG diagonal -> bad sliver pair!
  const geo=new T.BufferGeometry();
  const positions=new Float32Array([
    0,0,0,    // 0
    1,0,0,    // 1
    1,0,0.4,  // 2
    0,0,0.4,  // 3
  ]);
  // Split along long diagonal 0-2: (0,2,1) and (2,0,3) -> counter-clockwise around +Y? Check: (2-0)x(1-0)=(1,0,.4)x(1,0,0)=(0,.4,0) => +Y!
  const indices=new Uint16Array([0,2,1, 2,0,3]);
  geo.setAttribute('position',new T.BufferAttribute(positions,3));
  geo.setIndex(new T.BufferAttribute(indices,1));
  geo.computeVertexNormals();

  // Wait: on a rectangle split along diagonal, both diagonals are symmetric by length.
  // To create a genuinely Delaunay-suboptimal pair, make a diamond elongated along X and split along the LONG axis X!
  const diamond=new T.BufferGeometry();
  const dPos=new Float32Array([
    -1,0,0,    // 0 left
     1,0,0,    // 1 right
     0,0,0.28, // 2 front
     0,0,-0.28,// 3 back
  ]);
  // Shared edge is long diagonal 0->1: (0,1,3) has normal +Y, (1,0,2) has normal +Y
  const dIdx=new Uint16Array([0,1,3, 1,0,2]);
  diamond.setAttribute('position',new T.BufferAttribute(dPos,3));
  diamond.setIndex(new T.BufferAttribute(dIdx,1));
  diamond.computeVertexNormals();

  const beforeQ=minTriAspect(diamond.attributes.position.array,diamond.index.array,[0,1]);
  const flipped=flipSculptEdges(diamond,{sharpCos:0.5});
  assert.equal(flipped,1);
  const afterQ=minTriAspect(diamond.attributes.position.array,diamond.index.array,[0,1]);
  assert.ok(afterQ>beforeQ*1.3,`expected big quality boost: before=${beforeQ.toFixed(3)} after=${afterQ.toFixed(3)}`);

  // Sharp crease (90 deg fold) must NOT flip
  const fold=new T.BufferGeometry();
  fold.setAttribute('position',new T.BufferAttribute(new Float32Array([
    -1,0,0, 1,0,0, 0,0.4,0.1, 0,0,-0.3,
  ]),3));
  fold.setIndex(new T.BufferAttribute(new Uint16Array([0,1,3, 1,0,2]),1));
  assert.equal(flipSculptEdges(fold,{sharpCos:0.82}),0);

  // Seam preservation: vertical center edge x=0 must NOT flip when seamEpsilon>0
  const seam=diamond.clone();
  seam.rotateY(Math.PI/2); // long diagonal now lies along x=0!
  seam.computeVertexNormals();
  assert.equal(flipSculptEdges(seam,{seamEpsilon:0.01}),0);

  // Closed sphere hook + refine with edge-flipping stays strictly closed-manifold
  const sphere=makeSphere(2,1);
  const tip=new T.Vector3(0,1,0);
  for(let i=0;i<6;i++){
    refineSculpt(sphere,[tip],0.45,0.15,undefined,{flipEdges:true});
    const adj=getCachedAdjacency(sphere);
    const p=sphere.attributes.position.array;
    const w=sculptInfluence(p,adj,tip,0.45);
    shapeSculpt(p,p.slice(),sphere.attributes.normal.array,adj,w,tip,'snakeHook',new T.Vector3(0,0.08,0),1);
    tip.y+=0.08;
    applySculptPositionsInPlace(sphere,w);
  }
  assertClosedManifold(sphere);

  geo.dispose();diamond.dispose();fold.dispose();seam.dispose();sphere.dispose();
});

test('R153 QEM-lite simplifySculpt preserves silhouettes, boundaries, center seam, and closed manifoldness',()=>{
  // Open plane with a flat region and a sharp raised bump — boundaries must stay intact.
  const plane=makePlane(2,18);
  const pos=plane.attributes.position.array;
  const origBorders=new Map();
  for(let i=0;i<plane.attributes.position.count;i++){
    const x=pos[i*3],z=pos[i*3+2];
    if(Math.abs(Math.abs(x)-1)<1e-4||Math.abs(Math.abs(z)-1)<1e-4){
      origBorders.set(i,[x,pos[i*3+1],z]);
    }
    // Add high-curvature bump on +X side
    const d=Math.hypot(x-0.35,z);
    if(d<0.28)pos[i*3+1]=0.22*(1-d/0.28);
  }
  plane.computeVertexNormals();
  const beforeCount=plane.attributes.position.count;
  assert.ok(simplifySculpt(plane,[new T.Vector3(0,0,0)],1.2,0.22,{aggression:0.2,preserveBoundaries:true}));
  assert.ok(plane.attributes.position.count<beforeCount);
  // Every original border coordinate must still exist!
  const remaining=new Set();
  for(let i=0;i<plane.attributes.position.count;i++){
    const p=plane.attributes.position;
    remaining.add(`${Math.round(p.getX(i)*1000)},${Math.round(p.getY(i)*1000)},${Math.round(p.getZ(i)*1000)}`);
  }
  for(const [,pt] of origBorders){
    const key=`${Math.round(pt[0]*1000)},${Math.round(pt[1]*1000)},${Math.round(pt[2]*1000)}`;
    assert.ok(remaining.has(key),`boundary vertex ${key} must be preserved`);
  }

  // On a closed high-detail sphere (1212 verts), verify >64 collapses per pass work when requested and manifoldness holds.
  const sphere=makeSphere(10,1);
  const sBefore=sphere.attributes.position.count;
  assert.ok(simplifySculptQEM(sphere,[new T.Vector3(0,1,0)],1.6,0.35,{maxCollapses:150,aggression:0.5}));
  const collapsed=sBefore-sphere.attributes.position.count;
  assert.ok(collapsed>64,`expected >64 collapses with maxCollapses=150, got ${collapsed}`);
  assertClosedManifold(sphere);

  // Center-seam preservation on closed sphere: vertices sitting near x=0 remain on x=0.
  const seamSphere=makeSphere(3,1);
  const sPos=seamSphere.attributes.position.array;
  const seamCountBefore=(()=>{let c=0;for(let i=0;i<sPos.length;i+=3)if(Math.abs(sPos[i])<1e-4)c++;return c;})();
  assert.ok(seamCountBefore>0);
  simplifySculptQEM(seamSphere,[new T.Vector3(0,1,0)],1.5,0.4,{seamEpsilon:0.002,maxCollapses:80});
  const afterPos=seamSphere.attributes.position.array;
  for(let i=0;i<afterPos.length;i+=3){
    if(Math.abs(afterPos[i])<0.002)assert.equal(afterPos[i],0);
  }
  assertClosedManifold(seamSphere);

  plane.dispose();sphere.dispose();seamSphere.dispose();
});

test('R153 brush ring preview builds oriented ring, inner ring, normal/tangent rays, mirror twin, and reuses buffers',()=>{
  const center=new T.Vector3(0.4,1.0,0.2);
  const normal=new T.Vector3(1,1,0).normalize();
  const strokeTangent=new T.Vector3(0,0,1);
  const radius=0.25;

  const preview=createBrushRingPreview(center,normal,radius,{
    segments:32,
    normalOffset:0.01,
    normalLength:0.2,
    innerRatio:0.5,
    strokeTangent,
    mirror:true,
  });

  assert.equal(preview.segments,32);
  assert.equal(preview.ring.length,33*3);
  assert.equal(preview.innerRing.length,33*3);
  assert.equal(preview.normalLine.length,6);
  assert.equal(preview.tangentLine.length,6);
  assert.ok(preview.mirror);

  // Orthonormal frame check
  const n=new T.Vector3(preview.normal.x,preview.normal.y,preview.normal.z);
  const t=new T.Vector3(preview.tangent.x,preview.tangent.y,preview.tangent.z);
  const b=new T.Vector3(preview.bitangent.x,preview.bitangent.y,preview.bitangent.z);
  assert.ok(Math.abs(n.dot(t))<1e-6);
  assert.ok(Math.abs(n.dot(b))<1e-6);
  assert.ok(Math.abs(t.dot(b))<1e-6);
  assert.ok(Math.abs(t.dot(strokeTangent)-1)<1e-6,'tangent aligns with projected stroke tangent');

  // Ring points lie on offset tangent plane at exact radius and loop closes
  const offsetCenter=center.clone().addScaledVector(n,0.01);
  for(let i=0;i<=32;i++){
    const pt=new T.Vector3(preview.ring[i*3],preview.ring[i*3+1],preview.ring[i*3+2]);
    assert.ok(Math.abs(pt.distanceTo(offsetCenter)-radius)<1e-5);
    assert.ok(Math.abs(pt.clone().sub(offsetCenter).dot(n))<1e-5);
  }
  assert.ok(Math.abs(preview.ring[0]-preview.ring[32*3])<1e-6);
  assert.ok(Math.abs(preview.ring[1]-preview.ring[32*3+1])<1e-6);
  assert.ok(Math.abs(preview.ring[2]-preview.ring[32*3+2])<1e-6);

  // Mirror twin reflects center and normal across X=0
  assert.ok(Math.abs(preview.mirror.normal.x+preview.normal.x)<1e-6);
  assert.ok(Math.abs(preview.mirror.normal.y-preview.normal.y)<1e-6);
  assert.ok(Math.abs(preview.mirror.normalLine[0]+preview.normalLine[0])<1e-6);

  // Zero-allocation reuse with `out`
  const ringRef=preview.ring;
  const mirrorRingRef=preview.mirror.ring;
  createBrushRingPreview(new T.Vector3(-0.2,0.5,0),new T.Vector3(0,1,0),0.15,{
    segments:32,innerRatio:0.5,strokeTangent:new T.Vector3(1,0,0),mirror:true,out:preview,
  });
  assert.equal(preview.ring,ringRef);
  assert.equal(preview.mirror.ring,mirrorRingRef);

  // BufferGeometry ring helper updates in place
  const ringGeo=createBrushRingGeometry(24);
  const attrRef=ringGeo.attributes.position;
  updateBrushRingGeometry(ringGeo,center,normal,radius,{normalOffset:0.01});
  assert.equal(ringGeo.attributes.position,attrRef);
  assert.equal(ringGeo.attributes.position.count,25);
  ringGeo.dispose();
});

test('R153 review regressions: non-indexed/degenerate adjacency, scratch partial normals & stale guard, scale-invariant QEM, ring innerRatio clamp',()=>{
  // Non-indexed geometry returns null instead of throwing
  const nonIndexed=new T.BoxGeometry(1,1,1).toNonIndexed();
  assert.equal(buildSculptAdjacency(nonIndexed),null);
  assert.equal(getCachedAdjacency(nonIndexed),null);
  nonIndexed.dispose();

  // Degenerate self-loop triangle never puts a vertex in its own neighbor list
  const degAdj=buildSculptAdjacency(new Uint16Array([0,0,1, 1,2,0]),3);
  assert.deepEqual(Array.from(degAdj.getNeighbors(0)),[1,2]);
  assert.ok(!Array.from(degAdj.getNeighbors(1)).includes(1));

  // Reusable scratch partial normals match full computeVertexNormals across repeated stamps
  const plane=makePlane(2,14);
  const scratch=createSculptScratch(plane.attributes.position.count,plane.index.count);
  const adj=getCachedAdjacency(plane);
  const pos=plane.attributes.position.array;
  const w1=sculptInfluence(pos,adj,new T.Vector3(-0.3,0,0),0.35);
  const w2=sculptInfluence(pos,adj,new T.Vector3(0.3,0,0),0.35);
  shapeSculpt(pos,pos.slice(),plane.attributes.normal.array,adj,w1,new T.Vector3(-0.3,0,0),'draw',new T.Vector3(),0.15);
  applySculptPositionsInPlace(plane,w1,{adjacency:adj,scratch});
  shapeSculpt(pos,pos.slice(),plane.attributes.normal.array,adj,w2,new T.Vector3(0.3,0,0),'draw',new T.Vector3(),0.12);
  applySculptPositionsInPlace(plane,new Set(w2.map(([id])=>id)),{adjacency:adj,scratch});
  const partialNormals=plane.attributes.normal.array.slice();
  plane.computeVertexNormals();
  let maxErr=0;
  for(let i=0;i<partialNormals.length;i++){
    maxErr=Math.max(maxErr,Math.abs(partialNormals[i]-plane.attributes.normal.array[i]));
  }
  assert.ok(maxErr<1e-5,`scratch partial normal max error ${maxErr}`);

  // Stale adjacency after refineSculpt is detected and falls back safely
  const stale=buildSculptAdjacency(plane);
  assert.ok(refineSculpt(plane,[new T.Vector3(0,0,0)],0.5,0.08,undefined,{scratch}));
  applySculptPositionsInPlace(plane,[plane.attributes.position.count-1],{adjacency:stale,scratch});
  assert.ok(plane.attributes.normal.array.every(Number.isFinite));

  // Invalid inputs return false cleanly
  assert.equal(refineSculpt(plane,[new T.Vector3()],0,0.1),false);
  assert.equal(simplifySculptQEM(plane,[new T.Vector3()],0.5,0),false);

  // Scale-invariant QEM collapses flat half before high-curvature half at both 1.0x and 0.1x scale
  for(const scale of [1.0,0.1]){
    const g=makePlane(0.4*scale,24);
    const p=g.attributes.position.array;
    for(let i=0;i<p.length/3;i++){
      const x=p[i*3]/scale,z=p[i*3+2]/scale;
      if(x>0.02)p[i*3+1]=scale*0.04*Math.sin((x-0.02)*25)*Math.cos(z*25);
    }
    g.computeVertexNormals();
    const countSide=(geo,sign)=>{
      const arr=geo.attributes.position.array;
      let c=0;
      for(let i=0;i<geo.attributes.position.count;i++)if(sign>0?arr[i*3]>0.02*scale:arr[i*3]<-0.02*scale)c++;
      return c;
    };
    const bf=countSide(g,-1),bc=countSide(g,1);
    assert.ok(simplifySculptQEM(g,[new T.Vector3(0,0,0)],0.25*scale,0.045*scale,{maxCollapses:20,qemWeight:1}));
    const flatRemoved=bf-countSide(g,-1);
    const curvedRemoved=bc-countSide(g,1);
    assert.ok(flatRemoved>curvedRemoved*3,`scale=${scale} expected flat(${flatRemoved}) >> curved(${curvedRemoved})`);
    g.dispose();
  }

  // Brush ring preview suppresses innerRing when innerRatio >= 1 or <= 0
  const badInner=createBrushRingPreview(new T.Vector3(),new T.Vector3(0,1,0),0.5,{innerRatio:1.5});
  assert.equal(badInner.innerRing,null);
  const negInner=createBrushRingPreview(new T.Vector3(),new T.Vector3(0,1,0),0.5,{innerRatio:-0.2});
  assert.equal(negInner.innerRing,null);

  plane.dispose();
});
