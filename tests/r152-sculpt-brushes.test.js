import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DEFAULT_SCULPT_MAX_EXTENT,
  sculptFalloffNames,
  sculptToolNames,
  normalizeSculptTool,
  evaluateFalloff,
  sculptNeighbors,
  sculptInfluence,
  snapSeamX,
  taubinSmooth,
  shapeSculpt,
  createStrokeSampler,
  createSculptDeltaHistory,
} from '../gorilla-lab/sculpt-brush.js';

function makeSphere(detail=4,radius=1){
  const src=new T.IcosahedronGeometry(radius,detail);
  src.deleteAttribute('uv');src.deleteAttribute('normal');
  const geo=mergeVertices(src,1e-5);
  src.dispose();
  geo.computeVertexNormals();
  return geo;
}

function makePlaneGrid(size=2,segs=20){
  const src=new T.PlaneGeometry(size,size,segs,segs);
  src.rotateX(-Math.PI/2);
  src.deleteAttribute('uv');src.deleteAttribute('normal');
  const geo=mergeVertices(src,1e-5);
  src.dispose();
  geo.computeVertexNormals();
  return geo;
}

function signedMeshVolume(geometry){
  const pos=geometry.attributes.position.array,idx=geometry.index.array;
  let vol=0;
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),cross=new T.Vector3();
  for(let i=0;i<idx.length;i+=3){
    a.fromArray(pos,idx[i]*3);
    b.fromArray(pos,idx[i+1]*3);
    c.fromArray(pos,idx[i+2]*3);
    cross.crossVectors(b,c);
    vol+=a.dot(cross)/6;
  }
  return Math.abs(vol);
}

test('R152 falloff curves are complete, bounded, monotonic, and distinct',()=>{
  assert.deepEqual(sculptFalloffNames,['smooth','sharp','sphere','flat','tip','linear']);
  const midpoints={};
  for(const curve of sculptFalloffNames){
    assert.equal(evaluateFalloff(-0.5,curve),1);
    assert.equal(evaluateFalloff(0,curve),1);
    assert.equal(evaluateFalloff(1,curve),0);
    assert.equal(evaluateFalloff(1.5,curve),0);
    let prev=1;
    for(let i=1;i<=20;i++){
      const v=evaluateFalloff(i/20,curve);
      assert.ok(Number.isFinite(v)&&v>=0&&v<=1);
      assert.ok(v<=prev+1e-12,`${curve} must be non-increasing at ${i/20}`);
      prev=v;
    }
    midpoints[curve]=evaluateFalloff(0.4,curve);
  }
  // Distinct ordering at t=0.4
  assert.ok(midpoints.flat>midpoints.sphere);
  assert.ok(midpoints.sphere>midpoints.smooth);
  assert.ok(midpoints.smooth>midpoints.linear);
  assert.ok(midpoints.linear>midpoints.sharp);
  assert.ok(midpoints.sharp>midpoints.tip);
  assert.equal(evaluateFalloff(0.5,'linear'),0.5);
  assert.equal(evaluateFalloff(0.5,'smooth'),0.5);
});

test('R152 sculptInfluence supports selectable falloffs and mask weights without breaking BFS',()=>{
  const geo=makePlaneGrid(2,20);
  const adj=sculptNeighbors(geo);
  const pos=geo.attributes.position.array;
  const center=new T.Vector3(0,0,0),radius=0.6;
  const smoothW=new Map(sculptInfluence(pos,adj,center,radius,undefined,{falloff:'smooth'}));
  const flatW=new Map(sculptInfluence(pos,adj,center,radius,undefined,{falloff:'flat'}));
  const tipW=new Map(sculptInfluence(pos,adj,center,radius,undefined,{falloff:'tip'}));
  let checkedMid=false;
  for(const [id,sw] of smoothW){
    const d=Math.hypot(pos[id*3],pos[id*3+2])/radius;
    if(d>0.3&&d<0.5){
      assert.ok(flatW.get(id)>sw);
      assert.ok(tipW.get(id)<sw);
      checkedMid=true;
    }
  }
  assert.ok(checkedMid);

  // Mask a strip near x=0; vertices behind the mask must still be reached by BFS.
  const mask=new Float32Array(pos.length/3);
  let maskedCount=0,beyondCount=0;
  for(let i=0;i<mask.length;i++){
    if(pos[i*3]>0.05&&pos[i*3]<0.2){mask[i]=1;maskedCount++;}
  }
  assert.ok(maskedCount>0);
  const maskedW=sculptInfluence(pos,adj,center,radius,undefined,{falloff:'smooth',mask});
  for(const [id,w] of maskedW){
    assert.ok(w>0);
    assert.ok(mask[id]<1);
    if(pos[id*3]>=0.2)beyondCount++;
  }
  assert.ok(beyondCount>0,'BFS must traverse through fully masked vertices');
  // Partial mask halves weight.
  const halfMask=new Float32Array(mask.length).fill(0.5);
  const halfW=new Map(sculptInfluence(pos,adj,center,radius,undefined,{falloff:'smooth',mask:halfMask}));
  for(const [id,sw] of smoothW){
    assert.ok(Math.abs(halfW.get(id)-sw*0.5)<1e-12);
  }
  // Empty / invalid radius returns []
  assert.deepEqual(sculptInfluence(pos,adj,center,0),[]);
  geo.dispose();
});

test('R152 Taubin smooth preserves volume dramatically better than Laplacian while removing noise',()=>{
  const geoT=makeSphere(3,1);
  const geoL=makeSphere(3,1);
  const posT=geoT.attributes.position.array,posL=geoL.attributes.position.array;
  // Add deterministic radial high-frequency noise
  for(let i=0;i<posT.length/3;i++){
    const sign=(i%2===0?1:-1)*0.04;
    const x=posT[i*3],y=posT[i*3+1],z=posT[i*3+2];
    const len=Math.hypot(x,y,z);
    const scale=(len+sign)/len;
    posT[i*3]=posL[i*3]=x*scale;
    posT[i*3+1]=posL[i*3+1]=y*scale;
    posT[i*3+2]=posL[i*3+2]=z*scale;
  }
  const radialVariance=arr=>{
    let sum=0,n=arr.length/3;
    const r=new Float64Array(n);
    for(let i=0;i<n;i++){r[i]=Math.hypot(arr[i*3],arr[i*3+1],arr[i*3+2]);sum+=r[i];}
    const mean=sum/n;
    let v=0;for(let i=0;i<n;i++)v+=(r[i]-mean)**2;
    return v/n;
  };
  const adj=sculptNeighbors(geoT);
  const allWeights=Array.from({length:posT.length/3},(_,i)=>[i,1]);
  const initialVol=signedMeshVolume(geoT);
  const initialVar=radialVariance(posT);
  const center=new T.Vector3(),zero=new T.Vector3();
  const nT=geoT.attributes.normal.array,nL=geoL.attributes.normal.array;

  for(let step=0;step<25;step++){
    shapeSculpt(posT,posT.slice(),nT,adj,allWeights,center,'smooth',zero,0.8);
    shapeSculpt(posL,posL.slice(),nL,adj,allWeights,center,'smooth',zero,0.8,false,{smoothMode:'laplacian'});
  }
  const taubinVol=signedMeshVolume(geoT);
  const laplacianVol=signedMeshVolume(geoL);
  const taubinLoss=Math.abs(taubinVol-initialVol)/initialVol;
  const laplacianLoss=Math.abs(laplacianVol-initialVol)/initialVol;
  assert.ok(radialVariance(posT)<initialVar*0.15,'Taubin must strongly smooth high-frequency noise');
  assert.ok(taubinLoss<0.02,`Taubin volume drift too large: ${(taubinLoss*100).toFixed(2)}%`);
  assert.ok(laplacianLoss>0.35,`Expected Laplacian to shrink heavily: ${(laplacianLoss*100).toFixed(2)}%`);
  assert.ok(taubinLoss*5<laplacianLoss);

  // Direct taubinSmooth respects mask weight
  const orig=posT.slice();
  const mask=new Float32Array(posT.length/3);
  mask[0]=1;
  taubinSmooth(posT,adj,allWeights,{mask,passes:3});
  assert.equal(posT[0],orig[0]);assert.equal(posT[1],orig[1]);assert.equal(posT[2],orig[2]);

  geoT.dispose();geoL.dispose();
});

test('R152 tool aliases and distinct brushes: draw/relief, carve/creuser, inflate, clay, clayStrips, flatten, scrape, crease, pinch',()=>{
  assert.ok(sculptToolNames.length>=12);
  assert.equal(normalizeSculptTool('relief'),'draw');
  assert.equal(normalizeSculptTool('creuser'),'carve');
  assert.equal(normalizeSculptTool('hook'),'snakeHook');
  assert.equal(normalizeSculptTool('allonger'),'snakeHook');
  assert.equal(normalizeSculptTool('lisser'),'smooth');
  assert.equal(normalizeSculptTool('pincer'),'pinch');
  assert.equal(normalizeSculptTool('deplacer'),'grab');

  const center=new T.Vector3(0,0,0),zero=new T.Vector3();

  // Draw vs Carve on flat plane (relief raises, carve digs a sharper groove)
  {
    const geo=makePlaneGrid(2,24);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    const dPos=pos.slice(),cPos=pos.slice();
    shapeSculpt(dPos,pos,n,adj,weights,center,'relief',zero,0.2);
    shapeSculpt(cPos,pos,n,adj,weights,center,'creuser',zero,-0.2);
    let maxD=0,minC=0,sumRatioD=0,sumRatioC=0,cnt=0;
    for(const [id,w] of weights){
      const dy=dPos[id*3+1],cy=cPos[id*3+1];
      if(dy>maxD)maxD=dy;
      if(cy<minC)minC=cy;
      if(w>0.2&&w<0.7){sumRatioD+=dy/0.2;sumRatioC+=Math.abs(cy)/0.2;cnt++;}
    }
    assert.ok(maxD>0.18);
    assert.ok(minC<-0.18);
    assert.ok(cnt>0&&sumRatioC<sumRatioD,'carve groove must have sharper mid-ring falloff than draw');
    geo.dispose();
  }

  // Inflate uses per-vertex normals on curved sphere vs draw using blended avg normal
  {
    const geo=makeSphere(3,1);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const pole=new T.Vector3(0,1,0);
    const weights=sculptInfluence(pos,adj,pole,0.9);
    const infPos=pos.slice(),drwPos=pos.slice();
    shapeSculpt(infPos,pos,n,adj,weights,pole,'inflate',zero,0.25);
    shapeSculpt(drwPos,pos,n,adj,weights,pole,'draw',zero,0.25);
    // Inflate expands radial distance more uniformly than draw on the flanks
    let infOut=0,drwOut=0;
    for(const [id,w] of weights){
      if(w<0.15||w>0.7)continue;
      const r0=Math.hypot(pos[id*3],pos[id*3+1],pos[id*3+2]);
      infOut+=Math.hypot(infPos[id*3],infPos[id*3+1],infPos[id*3+2])-r0;
      drwOut+=Math.hypot(drwPos[id*3],drwPos[id*3+1],drwPos[id*3+2])-r0;
    }
    assert.ok(infOut>drwOut*1.05,'inflate must expand flanks radially more than draw');
    // Negative inflate deflates
    const defPos=pos.slice();
    shapeSculpt(defPos,pos,n,adj,weights,pole,'inflate',zero,-0.25);
    let defDelta=0;
    for(const [id] of weights){
      defDelta+=Math.hypot(defPos[id*3],defPos[id*3+1],defPos[id*3+2])-1;
    }
    assert.ok(defDelta<0);
    geo.dispose();
  }

  // Clay fills hollows faster than it lifts peaks; ClayStrips differs anisotropically
  {
    const geo=makePlaneGrid(2,24);
    const pos=geo.attributes.position.array;
    let pitId=-1,bumpId=-1;
    for(let i=0;i<pos.length/3;i++){
      const x=pos[i*3],z=pos[i*3+2];
      if(Math.hypot(x+0.16,z)<0.09){pos[i*3+1]=-0.12;pitId=i;}
      if(Math.hypot(x-0.16,z)<0.09){pos[i*3+1]=0.12;bumpId=i;}
    }
    geo.computeVertexNormals();
    const adj=sculptNeighbors(geo),n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    const clayPos=pos.slice(),stripPos=pos.slice();
    shapeSculpt(clayPos,pos,n,adj,weights,center,'clay',zero,0.08);
    shapeSculpt(stripPos,pos,n,adj,weights,center,'clayStrips',new T.Vector3(0.1,0,0),0.08);
    const pitGain=clayPos[pitId*3+1]-pos[pitId*3+1];
    const bumpGain=clayPos[bumpId*3+1]-pos[bumpId*3+1];
    assert.ok(pitGain>0.08,'clay must strongly fill hollow');
    assert.ok(bumpGain<pitGain*0.25,'clay must level bump rather than blindly extruding it');
    // Verify clayStrips differs from clay
    let maxDiff=0;
    for(const [id] of weights)maxDiff=Math.max(maxDiff,Math.abs(stripPos[id*3+1]-clayPos[id*3+1]));
    assert.ok(maxDiff>0.005,'clayStrips must produce distinct buildup from clay');
    geo.dispose();
  }

  // Flatten moves both peaks and valleys toward avg plane; Scrape only shaves peaks
  {
    const geo=makePlaneGrid(2,24);
    const pos=geo.attributes.position.array;
    let pitId=-1,bumpId=-1;
    for(let i=0;i<pos.length/3;i++){
      const x=pos[i*3],z=pos[i*3+2];
      if(Math.hypot(x+0.16,z)<0.08){pos[i*3+1]=-0.15;pitId=i;}
      if(Math.hypot(x-0.16,z)<0.08){pos[i*3+1]=0.15;bumpId=i;}
    }
    geo.computeVertexNormals();
    const adj=sculptNeighbors(geo),n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.55);
    const flatPos=pos.slice(),scrapePos=pos.slice();
    shapeSculpt(flatPos,pos,n,adj,weights,center,'flatten',zero,0.8,{planeOrigin:center,planeNormal:new T.Vector3(0,1,0)});
    shapeSculpt(scrapePos,pos,n,adj,weights,center,'scrape',zero,0.8,{planeOrigin:center,planeNormal:new T.Vector3(0,1,0)});
    assert.ok(flatPos[pitId*3+1]>pos[pitId*3+1]+0.04,'flatten raises valley');
    assert.ok(flatPos[bumpId*3+1]<pos[bumpId*3+1]-0.04,'flatten lowers peak');
    assert.equal(scrapePos[pitId*3+1],pos[pitId*3+1],'scrape must leave valley untouched');
    assert.ok(scrapePos[bumpId*3+1]<pos[bumpId*3+1]-0.04,'scrape shaves peak');
    geo.dispose();
  }

  // Crease both carves inward and pinches flanks inward; negative crease raises a ridge
  {
    const geo=makePlaneGrid(2,24);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    const cPos=pos.slice(),rPos=pos.slice();
    shapeSculpt(cPos,pos,n,adj,weights,center,'crease',zero,0.18);
    shapeSculpt(rPos,pos,n,adj,weights,center,'crease',zero,-0.18);
    const mid=weights.reduce((a,b)=>a[1]>b[1]?a:b)[0];
    assert.ok(cPos[mid*3+1]<-0.1,'positive crease carves fold downward');
    assert.ok(rPos[mid*3+1]>0.1,'negative crease builds sharp ridge');
    let pinchedCount=0;
    for(const [id,w] of weights){
      const r0=Math.hypot(pos[id*3],pos[id*3+2]);
      if(r0>0.08&&w>0.1){
        const r1=Math.hypot(cPos[id*3],cPos[id*3+2]);
        assert.ok(r1<r0,'crease must pinch flank toward center');
        pinchedCount++;
      }
    }
    assert.ok(pinchedCount>5);
    geo.dispose();
  }

  // Pinch with tangent only pulls perpendicular to stroke axis
  {
    const geo=makePlaneGrid(2,24);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    const pPos=pos.slice();
    shapeSculpt(pPos,pos,n,adj,weights,center,'pinch',zero,0.3,false,{tangent:new T.Vector3(1,0,0)});
    let movedZ=0;
    for(const [id] of weights){
      assert.ok(Math.abs(pPos[id*3]-pos[id*3])<1e-12,'tangent pinch must not pull along tangent X');
      if(Math.abs(pPos[id*3+2])<Math.abs(pos[id*3+2])-1e-4)movedZ++;
    }
    assert.ok(movedZ>10);
    geo.dispose();
  }
});

test('R152 snakeHook is distinct from grab, tapers, follows trail, and supports center-seam mirror snap',()=>{
  const geo=makePlaneGrid(2,24);
  const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
  const center=new T.Vector3(0,0,0);
  const weights=sculptInfluence(pos,adj,center,0.55);
  const pull=new T.Vector3(0,0.3,0);
  const grabPos=pos.slice(),hookPos=pos.slice();
  shapeSculpt(grabPos,pos,n,adj,weights,center,'grab',pull,1);
  shapeSculpt(hookPos,pos,n,adj,weights,center,'snakeHook',pull,1);

  const tipId=weights.reduce((a,b)=>a[1]>b[1]?a:b)[0];
  assert.ok(Math.abs(hookPos[tipId*3+1]-grabPos[tipId*3+1])<1e-3,'hook tip tracks pull like grab');
  // Mid-ring flanks must be narrower/tapered and pulled inward radially compared to grab
  let taperedCount=0,neckedCount=0;
  for(const [id,w] of weights){
    if(w>0.2&&w<0.7){
      if(hookPos[id*3+1]<grabPos[id*3+1]-1e-3)taperedCount++;
      const rg=Math.hypot(grabPos[id*3],grabPos[id*3+2]);
      const rh=Math.hypot(hookPos[id*3],hookPos[id*3+2]);
      if(rh<rg-1e-3)neckedCount++;
    }
  }
  assert.ok(taperedCount>5,'snakeHook must taper height falloff vs grab');
  assert.ok(neckedCount>5,'snakeHook must pinch flanks inward toward pull axis');

  // Trail bending: pulling straight up with trail angled +X bends trailing verts toward +X
  const trailPos=pos.slice();
  shapeSculpt(trailPos,pos,n,adj,weights,center,'snakeHook',new T.Vector3(0,0.2,0),1,false,{
    trail:[new T.Vector3(0,0,0),new T.Vector3(0.3,0.1,0)],
  });
  let bentX=0;
  for(const [id,w] of weights)if(w<0.6&&w>0.1&&trailPos[id*3]>pos[id*3]+1e-4)bentX++;
  assert.ok(bentX>5,'snakeHook must bend trailing vertices along cursor trail');

  // Center-seam snapping
  const seamPos=pos.slice();
  shapeSculpt(seamPos,pos,n,adj,weights,center,'snakeHook',new T.Vector3(0.25,0.2,0),1,false,{seamEpsilon:0.02});
  for(const [id] of weights){
    if(Math.abs(pos[id*3])<0.02)assert.equal(seamPos[id*3],0);
  }
  const manual=new Float32Array([0.002,1,0,-0.003,1,0,0.05,1,0]);
  assert.equal(snapSeamX(manual,null,0.004),2);
  assert.equal(manual[0],0);assert.equal(manual[3],0);assert.ok(Math.abs(manual[6]-0.05)<1e-6);
  geo.dispose();
});

test('R152 configurable bounds replace silent [-3,3] clamp',()=>{
  assert.equal(DEFAULT_SCULPT_MAX_EXTENT,8);
  const pos=new Float32Array([0,0,0]);
  const orig=pos.slice(),normals=new Float32Array([1,0,0]),adj=[[]],weights=[[0,1]];
  const center=new T.Vector3(),pull=new T.Vector3(10,0,0);

  // Default generous clamp at 8
  shapeSculpt(pos,orig,normals,adj,weights,center,'grab',pull,1);
  assert.equal(pos[0],8);

  // Explicit legacy maxExtent: 3
  shapeSculpt(pos,orig,normals,adj,weights,center,'grab',pull,1,false,{maxExtent:3});
  assert.equal(pos[0],3);

  // Asymmetric bounds
  shapeSculpt(pos,orig,normals,adj,weights,center,'grab',new T.Vector3(-5,5,2),1,false,{
    bounds:{min:[-1,0,-1],max:[2,4,1]},
  });
  assert.deepEqual(Array.from(pos),[-1,4,1]);

  // Disabled clamp
  shapeSculpt(pos,orig,normals,adj,weights,center,'grab',pull,1,false,{maxExtent:Infinity});
  assert.equal(pos[0],10);
});

test('R152 createStrokeSampler handles even dab spacing and lazy mouse',()=>{
  const sampler=createStrokeSampler({spacing:0.1,lazyRadius:0});
  assert.ok(sampler.reset(new T.Vector3(0,0,0)).equals(new T.Vector3(0,0,0)));
  assert.equal(sampler.sample(new T.Vector3(0.05,0,0)).length,0);
  const stamps=sampler.sample(new T.Vector3(0.35,0,0));
  assert.equal(stamps.length,3);
  assert.ok(Math.abs(stamps[0].x-0.1)<1e-6);
  assert.ok(Math.abs(stamps[1].x-0.2)<1e-6);
  assert.ok(Math.abs(stamps[2].x-0.3)<1e-6);

  // Lazy mouse holds still inside lazyRadius then drags smoothly at distance lazyRadius behind cursor
  const lazy=createStrokeSampler({spacing:0.05,lazyRadius:0.2});
  lazy.reset(new T.Vector3(0,0,0));
  assert.equal(lazy.sample(new T.Vector3(0.15,0,0)).length,0);
  assert.equal(lazy.anchor.x,0);
  const dragged=lazy.sample(new T.Vector3(0.32,0,0));
  assert.ok(dragged.length>=2);
  assert.ok(Math.abs(lazy.anchor.x-0.12)<1e-6,'anchor trails cursor by lazyRadius');
  lazy.setOptions({spacing:0.1,lazyRadius:0.05});
  assert.equal(lazy.spacing,0.1);
  assert.equal(lazy.lazyRadius,0.05);
});

test('R152 createSculptDeltaHistory stores sparse deltas, evicts past maxSteps, and roundtrips BufferGeometry + topology',()=>{
  const geo=makePlaneGrid(2,16);
  const pos=geo.attributes.position.array;
  const history=createSculptDeltaHistory({maxSteps:3});
  const initial=pos.slice();

  // No-op record returns false
  assert.equal(history.record(initial,pos,[0,1]),false);
  assert.equal(history.canUndo,false);

  // 4 sparse edits on a ~289-vertex mesh -> history should stay tiny & evict step 0
  const states=[initial.slice()];
  for(let step=1;step<=4;step++){
    const before=pos.slice();
    pos[step*3+1]+=0.1*step;
    assert.equal(history.record(before,pos,[step],'stroke-'+step),true);
    states.push(pos.slice());
  }
  assert.equal(history.undoCount,3);
  assert.ok(history.byteLength<initial.byteLength*0.5,'delta storage must be much smaller than full mesh copies');

  // Undo 3 steps back to state[1]
  for(let i=3;i>=1;i--){
    const res=history.undo(geo);
    assert.equal(res.kind,'delta');
    assert.equal(res.count,1);
    assert.deepEqual(Array.from(pos),Array.from(states[i]));
  }
  assert.equal(history.undo(geo),null);
  assert.equal(history.redoCount,3);

  // Redo 1 step (restores stroke-2) then record new edit clears remaining redo
  assert.equal(history.redo(geo).label,'stroke-2');
  const branchBefore=pos.slice();
  pos[0]+=0.5;
  history.record(branchBefore,pos,[0],'branch');
  assert.equal(history.canRedo,false);

  // Topology snapshot undo/redo
  const beforePos=pos.slice(),beforeIdx=geo.index.array.slice();
  const afterPos=new Float32Array(pos.length+3);afterPos.set(pos);afterPos[pos.length]=2;
  const afterIdx=new Uint32Array(beforeIdx.length+3);afterIdx.set(beforeIdx);
  afterIdx[beforeIdx.length]=0;afterIdx[beforeIdx.length+1]=1;afterIdx[beforeIdx.length+2]=pos.length/3;
  history.recordTopology({beforePositions:beforePos,beforeIndices:beforeIdx,afterPositions:afterPos,afterIndices:afterIdx,label:'refine'});
  assert.equal(history.undo(geo).kind,'topology');
  assert.equal(geo.attributes.position.count,beforePos.length/3);
  assert.equal(history.redo(geo).kind,'topology');
  assert.equal(geo.attributes.position.count,afterPos.length/3);

  geo.dispose();
});

test('R152 review regressions: strength=0 no-op, scale-invariant clayStrips, mirror plane, pinch/crease clamp, sampler & delta validation',()=>{
  const center=new T.Vector3(0,0,0),zero=new T.Vector3();

  // strength=0 must not deform clay, clayStrips, or snakeHook
  {
    const geo=makePlaneGrid(2,20);
    const pos=geo.attributes.position.array;
    pos[Math.floor(pos.length/6)*3+1]=0.25;
    geo.computeVertexNormals();
    const adj=sculptNeighbors(geo),n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    for(const [tool,tr] of [['clay',zero],['clayStrips',new T.Vector3(1,0,0)],['snakeHook',new T.Vector3(0,0.3,0)]]){
      const out=pos.slice();
      shapeSculpt(out,pos,n,adj,weights,center,tool,tr,0);
      assert.deepEqual(Array.from(out),Array.from(pos),`${tool} with strength=0 must be a no-op`);
    }
    geo.dispose();
  }

  // clayStrips remains anisotropic at small Gorilla Lab brush radius (r=0.08m)
  {
    const geo=makePlaneGrid(0.4,32);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.08);
    const out=pos.slice();
    shapeSculpt(out,pos,n,adj,weights,center,'clayStrips',new T.Vector3(0.05,0,0),0.02);
    let alongH=0,perpH=0;
    for(const [id] of weights){
      const x=Math.abs(pos[id*3]),z=Math.abs(pos[id*3+2]),y=out[id*3+1];
      if(x>0.04&&x<0.06&&z<0.01)alongH=Math.max(alongH,y);
      if(z>0.04&&z<0.06&&x<0.01)perpH=Math.max(perpH,y);
    }
    assert.ok(alongH>perpH*2,`expected strong clayStrips anisotropy at r=0.08: along=${alongH} perp=${perpH}`);
    geo.dispose();
  }

  // mirror=true reflects options.planeOrigin and options.planeNormal
  {
    const geo=makePlaneGrid(2,20);
    const pos=geo.attributes.position.array;
    for(let i=0;i<pos.length/3;i++)pos[i*3+1]=Math.abs(pos[i*3])*0.5;
    geo.computeVertexNormals();
    const adj=sculptNeighbors(geo),n=geo.attributes.normal.array;
    const cR=new T.Vector3(0.5,0.25,0),cL=new T.Vector3(-0.5,0.25,0);
    const nR=new T.Vector3(-0.5,1,0).normalize();
    const out=pos.slice();
    shapeSculpt(out,pos,n,adj,sculptInfluence(pos,adj,cR,0.3),cR,'flatten',zero,1,false,{planeOrigin:cR,planeNormal:nR});
    shapeSculpt(out,pos,n,adj,sculptInfluence(pos,adj,cL,0.3),cL,'flatten',zero,1,true,{planeOrigin:cR,planeNormal:nR});
    let maxAsym=0;
    for(let i=0;i<pos.length/3;i++){
      const x=pos[i*3],z=pos[i*3+2];
      if(x<-0.25&&x>-0.75){
        for(let j=0;j<pos.length/3;j++){
          if(Math.abs(pos[j*3]+x)<1e-4&&Math.abs(pos[j*3+2]-z)<1e-4){
            maxAsym=Math.max(maxAsym,Math.abs(out[i*3+1]-out[j*3+1]));
          }
        }
      }
    }
    assert.ok(maxAsym<1e-5,`mirrored flatten plane asymmetry too high: ${maxAsym}`);
    geo.dispose();
  }

  // High-strength pinch & crease do not cross brush center and invert mesh
  {
    const geo=makePlaneGrid(2,24);
    const adj=sculptNeighbors(geo),pos=geo.attributes.position.array,n=geo.attributes.normal.array;
    const weights=sculptInfluence(pos,adj,center,0.5);
    for(const tool of ['pinch','crease']){
      const out=pos.slice();
      shapeSculpt(out,pos,n,adj,weights,center,tool,zero,1.5);
      for(const [id] of weights){
        if(pos[id*3]>0.01)assert.ok(out[id*3]>=0,`${tool} must not cross center (+X -> -X)`);
        if(pos[id*3]<-0.01)assert.ok(out[id*3]<=0,`${tool} must not cross center (-X -> +X)`);
      }
    }
    geo.dispose();
  }

  // Stroke sampler guards non-finite coords & caps tiny-spacing floods
  {
    const s=createStrokeSampler({spacing:0,maxStamps:64});
    s.reset(new T.Vector3(0,0,0));
    const flood=s.sample(new T.Vector3(0.5,0,0));
    assert.equal(flood.length,64);
    assert.ok(Math.abs(flood[flood.length-1].x-0.5)<1e-6);
    assert.equal(s.sample(new T.Vector3(Infinity,0,0)).length,0);
    assert.equal(s.sample(new T.Vector3(NaN,0,0)).length,0);
  }

  // Delta history validates candidate bounds & recordDelta lengths
  {
    const h=createSculptDeltaHistory();
    const before=new Float32Array([0,0,0, 1,0,0]);
    const after=new Float32Array([0,1,0, 1,0,0, 2,0,0]);
    assert.equal(h.record(before,after,[0,2,-1]),true);
    const target=after.slice(0,6);
    assert.equal(h.undo(target).count,1);
    assert.deepEqual(Array.from(target),[0,0,0, 1,0,0]);
    assert.equal(h.recordDelta({ids:[0],before:[1,2],after:[3]}),false);
    assert.equal(h.recordDelta({ids:[0],before:[1,2,3],after:[4,5,6]}),true);
  }
});
