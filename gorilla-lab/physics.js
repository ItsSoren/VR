
import * as T from 'three';
import {createPalmHullGeometry} from './hand-skin.js';
import {triMeshContact,triMeshContacts,triMeshSweep} from './free-mesh.js';

const qInv=new T.Quaternion(), local=new T.Vector3(), closest=new T.Vector3(), boxMinScratch=new T.Vector3();
const boundsRotation=new T.Matrix4();
const boxBounds=new WeakMap();
function boundsFor(box){
  if(box.heightfield||box.triMesh||box.objectBody)return null;
  const cached=boxBounds.get(box);
  if(cached?.position.equals(box.position)&&cached.quaternion.equals(box.quaternion)&&cached.half.equals(box.half))return cached.bounds;
  const m=boundsRotation.makeRotationFromQuaternion(box.quaternion).elements;
  const h=box.half,p=box.position;
  const x=Math.abs(m[0])*h.x+Math.abs(m[4])*h.y+Math.abs(m[8])*h.z;
  const y=Math.abs(m[1])*h.x+Math.abs(m[5])*h.y+Math.abs(m[9])*h.z;
  const z=Math.abs(m[2])*h.x+Math.abs(m[6])*h.y+Math.abs(m[10])*h.z;
  const bounds={minX:p.x-x,maxX:p.x+x,minY:p.y-y,maxY:p.y+y,minZ:p.z-z,maxZ:p.z+z};
  boxBounds.set(box,{bounds,position:p.clone(),quaternion:box.quaternion.clone(),half:h.clone()});
  return bounds;
}
function nearBox(point,radius,box){
  const b=boundsFor(box);
  return !b||(point.x+radius>=b.minX&&point.x-radius<=b.maxX&&point.y+radius>=b.minY&&point.y-radius<=b.maxY&&point.z+radius>=b.minZ&&point.z-radius<=b.maxZ);
}
export function penetration(position,radius,box,normal,allowUnderside=false) {
  if(box.heightfield)return heightContact(position,radius,box,normal,allowUnderside);
  if(box.triMesh)return triMeshContact(position,radius,box,normal);
  if(box.objectBody)return objectPenetration(position,radius,box.objectBody,normal);
  if(!nearBox(position,radius,box))return 0;
  qInv.copy(box.quaternion).invert();
  local.copy(position).sub(box.position).applyQuaternion(qInv);
  if(box.convex)return convexContact(radius,box,normal);
  const h=box.half;
  const min=box.min??boxMinScratch.copy(h).negate();
  closest.copy(local).clamp(min,h);
  normal.subVectors(local,closest);
  const d=normal.length();
  if(d>=radius) return 0;
  if(d>1e-6) {
    normal.multiplyScalar(1/d).applyQuaternion(box.quaternion);
    return radius-d;
  }
  const x=h.x-Math.abs(local.x),y=h.y-Math.abs(local.y),z=h.z-Math.abs(local.z);
  if(y<=x&&y<=z) normal.set(0,Math.sign(local.y)||1,0);
  else if(x<=z) normal.set(Math.sign(local.x)||1,0,0);
  else normal.set(0,0,Math.sign(local.z)||1);
  normal.applyQuaternion(box.quaternion);
  return radius+Math.min(x,y,z);
}

const MAX_SOLVE_CONTACTS=16;
const normal=new T.Vector3(), tangent=new T.Vector3();
const solveNormal=new T.Vector3(), solveBestNormal=new T.Vector3();
const solveContactNormals=Array.from({length:MAX_SOLVE_CONTACTS},()=>new T.Vector3());
const solveContactFrictions=new Float64Array(MAX_SOLVE_CONTACTS);
const solveContactBoxes=new Array(MAX_SOLVE_CONTACTS).fill(null);
const triContactsBuf=Array.from({length:MAX_SOLVE_CONTACTS},()=>({
  tri:0,depth:0,dist:0,feature:0,internalEdge:false,
  nx:0,ny:1,nz:0,fnx:0,fny:1,fnz:0,cx:0,cy:0,cz:0,
}));
const solveRefPos=new T.Vector3();
const solveSweepHit=new T.Vector3(), solveSweepNormal=new T.Vector3();
const solveBestTriHit=new T.Vector3(), solveBestTriNormal=new T.Vector3();
function applySolveVelocity(velocity,n,bounce,isTri=false){
  if(!velocity)return;
  const vn=velocity.dot(n);
  if(vn>=0)return;
  const prevVx=velocity.x, prevVy=velocity.y, prevVz=velocity.z;
  velocity.addScaledVector(n,-vn*(Math.abs(vn)<.55?1:1+bounce));
  // On walkable triMesh slopes, prevent a downward impact from launching the player sideways
  // downhill while preserving any intentional horizontal walking/VR velocity.
  if(isTri&&bounce===0&&n.y>=.62&&prevVy<-.5){
    const prevHSq=prevVx*prevVx+prevVz*prevVz;
    const newHSq=velocity.x*velocity.x+velocity.z*velocity.z;
    if(newHSq>prevHSq){
      if(prevHSq<1e-6){
        velocity.set(0,0,0);
      }else{
        velocity.x=prevVx;
        velocity.z=prevVz;
        velocity.y=-(prevVx*n.x+prevVz*n.z)/n.y;
      }
    }
  }
}
function recordSolveContact(n,box,friction,count){
  const isTri=Boolean(box?.triMesh);
  for(let i=0;i<count;i++){
    const sameTri=isTri&&solveContactBoxes[i]===box;
    if(solveContactNormals[i].dot(n)>(sameTri?.90:.99)){
      if(friction>solveContactFrictions[i])solveContactFrictions[i]=friction;
      if(sameTri&&n.y>solveContactNormals[i].y)solveContactNormals[i].copy(n);
      return count;
    }
  }
  if(count<MAX_SOLVE_CONTACTS){
    solveContactNormals[count].copy(n);
    solveContactFrictions[count]=friction;
    solveContactBoxes[count]=box;
    return count+1;
  }
  return count;
}
function recordSupport(support,n,box){
  if(n.y>=.62){
    if(support&&n.y>support.normal.y){support.normal.copy(n);support.surface=box;}
    return true;
  }
  return false;
}
export function solve(position,radius,boxes,velocity,bounce=0,drag=0,dt=0,support=null,prevPos=null) {
  let floor=false, contactCount=0;
  let refPos=null;
  if(prevPos){
    solveRefPos.copy(prevPos);
    refPos=solveRefPos;
    if(prevPos.distanceToSquared(position)>1e-8){
      for(let slide=0;slide<2;slide++){
        let bestT=Infinity, bestTriBox=null;
        for(const box of boxes){
          if(!box.triMesh)continue;
          const t=triMeshSweep(solveRefPos,position,radius,box,solveSweepHit,solveSweepNormal);
          if(t>=0&&t<bestT){
            bestT=t;
            bestTriBox=box;
            solveBestTriHit.copy(solveSweepHit);
            solveBestTriNormal.copy(solveSweepNormal);
          }
        }
        if(!bestTriBox)break;
        const skin=.0002;
        const remX=position.x-solveBestTriHit.x, remY=position.y-solveBestTriHit.y, remZ=position.z-solveBestTriHit.z;
        if(solveBestTriNormal.y>=.62){
          // On walkable slopes, only carry horizontal remainder along the tangent plane so a
          // large vertical fall overshoot never teleports the player downhill on landing.
          const hvn=remX*solveBestTriNormal.x+remZ*solveBestTriNormal.z;
          position.set(
            solveBestTriHit.x+remX-hvn*solveBestTriNormal.x+solveBestTriNormal.x*skin,
            solveBestTriHit.y-hvn*solveBestTriNormal.y+solveBestTriNormal.y*skin,
            solveBestTriHit.z+remZ-hvn*solveBestTriNormal.z+solveBestTriNormal.z*skin,
          );
        }else{
          const vn=remX*solveBestTriNormal.x+remY*solveBestTriNormal.y+remZ*solveBestTriNormal.z;
          position.set(
            solveBestTriHit.x+remX-vn*solveBestTriNormal.x+solveBestTriNormal.x*skin,
            solveBestTriHit.y+remY-vn*solveBestTriNormal.y+solveBestTriNormal.y*skin,
            solveBestTriHit.z+remZ-vn*solveBestTriNormal.z+solveBestTriNormal.z*skin,
          );
        }
        if(recordSupport(support,solveBestTriNormal,bestTriBox))floor=true;
        applySolveVelocity(velocity,solveBestTriNormal,bounce,true);
        contactCount=recordSolveContact(solveBestTriNormal,bestTriBox,bestTriBox.friction??.8,contactCount);
        solveRefPos.copy(solveBestTriHit).addScaledVector(solveBestTriNormal,skin);
        if(solveRefPos.distanceToSquared(position)<=1e-6)break;
      }
      solveRefPos.copy(prevPos);
    }
  }else if(velocity&&velocity.lengthSq()>1e-4){
    const backDt=dt>0?Math.min(dt,.05):1/60;
    const speed=velocity.length();
    const backLen=Math.min(1.5,speed*backDt);
    solveRefPos.copy(position).addScaledVector(velocity,-backLen/speed);
    refPos=solveRefPos;
  }
  for(let pass=0;pass<8;pass++) {
    let moved=false, bestDepth=0, bestBox=null;
    for(const box of boxes) {
      if(box.triMesh){
        const count=triMeshContacts(position,radius,box,triContactsBuf,MAX_SOLVE_CONTACTS,refPos);
        if(count<=0)continue;
        const friction=box.friction??.8;
        // Record walkable support across ALL overlapping triangles so a deeper side wall
        // never overwrites a walkable floor normal or blocks jumping.
        for(let i=0;i<count;i++){
          const c=triContactsBuf[i];
          if(c.ny>=.62){
            solveNormal.set(c.nx,c.ny,c.nz);
            if(recordSupport(support,solveNormal,box))floor=true;
          }
        }
        for(let i=0;i<count;i++){
          const c=triContactsBuf[i];
          const sep=(position.x-c.cx)*c.nx+(position.y-c.cy)*c.ny+(position.z-c.cz)*c.nz;
          let remaining=radius-sep;
          if(remaining<=1e-5)continue;
          if(remaining>c.depth)remaining=c.depth;
          solveNormal.set(c.nx,c.ny,c.nz);
          position.addScaledVector(solveNormal,remaining+.0001);
          applySolveVelocity(velocity,solveNormal,bounce,true);
          contactCount=recordSolveContact(solveNormal,box,friction,contactCount);
          moved=true;
        }
        continue;
      }
      const depth=penetration(position,radius,box,solveNormal);
      if(depth>bestDepth) {
        bestDepth=depth;
        bestBox=box;
        solveBestNormal.copy(solveNormal);
      }
    }
    if(bestBox){
      position.addScaledVector(solveBestNormal,bestDepth+.0001);
      // Walking support is separate from hand contact, which also accepts vertical walls.
      if(recordSupport(support,solveBestNormal,bestBox))floor=true;
      applySolveVelocity(velocity,solveBestNormal,bounce);
      contactCount=recordSolveContact(solveBestNormal,bestBox,bestBox.friction??.8,contactCount);
      moved=true;
    }
    if(!moved) break;
  }
  // If a prior sweep stopped a few millimeters outside a walkable triMesh surface,
  // still recognize ground support and friction so jumping and slope grip keep working.
  if(!floor&&(!velocity||velocity.y<=.15)){
    const probePad=.012;
    for(const box of boxes){
      if(!box.triMesh)continue;
      const count=triMeshContacts(position,radius+probePad,box,triContactsBuf,8,refPos);
      const friction=box.friction??.8;
      for(let i=0;i<count;i++){
        const c=triContactsBuf[i];
        if(c.ny>=.62){
          solveNormal.set(c.nx,c.ny,c.nz);
          if(recordSupport(support,solveNormal,box)){
            floor=true;
            applySolveVelocity(velocity,solveNormal,0,true);
            contactCount=recordSolveContact(solveNormal,box,friction,contactCount);
          }
        }
      }
    }
  }
  if(velocity&&drag>0&&dt>0&&contactCount>0){
    for(let i=0;i<contactCount;i++){
      const cn=solveContactNormals[i];
      const k=drag*solveContactFrictions[i];
      if(k<=0) continue;
      tangent.copy(velocity).addScaledVector(cn,-velocity.dot(cn));
      velocity.addScaledVector(tangent,-(1-Math.exp(-k*dt)));
    }
    if(contactCount>1){
      for(let i=0;i<contactCount;i++){
        const cn=solveContactNormals[i];
        const vn=velocity.dot(cn);
        if(vn<0) velocity.addScaledVector(cn,-vn);
      }
    }
  }
  return floor;
}

const occInv=new T.Quaternion(), occLocal=new T.Vector3(), occNormal=new T.Vector3(), occProbe=new T.Vector3();
const occCenter=new T.Vector3(), occVec=new T.Vector3(), occFaceNormal=new T.Vector3();
function pointInsideStaticBox(point,box,margin=0){
  if(box.heightfield||box.triMesh||box.objectBody)return false;
  if(!nearBox(point,Math.max(0,margin),box))return false;
  occInv.copy(box.quaternion).invert();
  occLocal.copy(point).sub(box.position).applyQuaternion(occInv);
  if(box.convex){
    const {faces,vertices}=box.shape;
    occCenter.set(0,0,0);
    for(const v of vertices)occCenter.add(v);
    occCenter.multiplyScalar(1/vertices.length);
    for(const face of faces){
      occFaceNormal.copy(face.n);
      if(occFaceNormal.dot(occVec.subVectors(occCenter,face.a))>0)occFaceNormal.negate();
      if(occFaceNormal.dot(occVec.subVectors(occLocal,face.a))>margin)return false;
    }
    return true;
  }
  const h=box.half;
  return Math.abs(occLocal.x)<=h.x+margin&&Math.abs(occLocal.y)<=h.y+margin&&Math.abs(occLocal.z)<=h.z+margin;
}
function isContactFaceOccluded(center,hitNormal,box,candidates){
  if(box.heightfield||box.triMesh||box.objectBody||box.convex||candidates.length<2)return false;
  occInv.copy(box.quaternion).invert();
  occLocal.copy(center).sub(box.position).applyQuaternion(occInv);
  occNormal.copy(hitNormal).applyQuaternion(occInv);
  const h=box.half;
  occLocal.x=T.MathUtils.clamp(occLocal.x,-h.x,h.x);
  occLocal.y=T.MathUtils.clamp(occLocal.y,-h.y,h.y);
  occLocal.z=T.MathUtils.clamp(occLocal.z,-h.z,h.z);
  for(let i=0;i<3;i++){
    if(Math.abs(occNormal.getComponent(i))<.5){
      const c=occLocal.getComponent(i), hi=h.getComponent(i);
      const inset=Math.min(.002,hi*.5);
      if(Math.abs(c)>hi-inset)occLocal.setComponent(i,Math.sign(c)*Math.max(0,hi-inset));
    }
  }
  occProbe.copy(occLocal).applyQuaternion(box.quaternion).add(box.position).addScaledVector(hitNormal,.004);
  for(let j=0;j<candidates.length;j++){
    const other=candidates[j];
    if(other===box)continue;
    if(pointInsideStaticBox(occProbe,other,-.0002))return true;
  }
  return false;
}

const sample=new T.Vector3(), prevSample=new T.Vector3(), sweepDir=new T.Vector3();
const candOut=new T.Vector3(), candNormal=new T.Vector3();
const bestOut=new T.Vector3(), bestNormal=new T.Vector3(), tempNormal=new T.Vector3();
const sphereLocalFrom=new T.Vector3(), sphereLocalTo=new T.Vector3(), sphereTestPos=new T.Vector3();
const sweepCandidates=[];
let thinTestDepth=0;
function thinSphereBoxCrossing(from,to,radius,box,out,hitNormal){
  qInv.copy(box.quaternion).invert();
  sphereLocalFrom.copy(from).sub(box.position).applyQuaternion(qInv);
  sphereLocalTo.copy(to).sub(box.position).applyQuaternion(qInv);
  let enter=-Infinity, exit=1, hitAxis=-1, side=0;
  for(let axis=0;axis<3;axis++){
    const start=sphereLocalFrom.getComponent(axis), d=sphereLocalTo.getComponent(axis)-start;
    const h=box.half.getComponent(axis)+radius;
    if(Math.abs(d)<1e-9){if(Math.abs(start)>h)return -1;continue;}
    const sign=Math.sign(d);
    const arrival=(-sign*h-start)/d;
    if(arrival>enter){enter=arrival;hitAxis=axis;side=-sign;}
    exit=Math.min(exit,(sign*h-start)/d);
    if(enter>exit)return -1;
  }
  if(hitAxis<0||enter<0||enter>1)return -1;
  hitNormal.set(0,0,0).setComponent(hitAxis,side).applyQuaternion(box.quaternion);
  out.lerpVectors(from,to,enter);
  const eps=Math.min(.002,Math.max(1e-5,Math.min(box.half.getComponent(hitAxis)*.5,radius*.5)+1e-4));
  sphereTestPos.copy(out).addScaledVector(hitNormal,-eps);
  thinTestDepth=penetration(sphereTestPos,radius,box,tempNormal);
  if(thinTestDepth<=0)return -1;
  out.addScaledVector(hitNormal,.001);
  return enter;
}
const triSweepOut=new T.Vector3(), triSweepNormal=new T.Vector3();
const triBestOut=new T.Vector3(), triBestNormal=new T.Vector3();
export function handContact(from,to,radius,boxes,out,hitNormal) {
  const distance=from.distanceTo(to);
  const hasMotion=distance>1e-8;
  if(hasMotion)sweepDir.subVectors(to,from).multiplyScalar(1/distance);
  const steps=Math.min(128,Math.max(1,Math.ceil(distance/Math.max(1e-4,.45*radius))));
  const stepDist=distance/steps;
  const checkThin=stepDist>.45*radius;
  sweepCandidates.length=0;
  let bestTriBox=null, bestTriT=Infinity;
  const x0=Math.min(from.x,to.x)-radius,x1=Math.max(from.x,to.x)+radius;
  const y0=Math.min(from.y,to.y)-radius,y1=Math.max(from.y,to.y)+radius;
  const z0=Math.min(from.z,to.z)-radius,z1=Math.max(from.z,to.z)+radius;
  for(const box of boxes){
    if(box.triMesh){
      if(x1<box.xMin||x0>box.xMax||y1<box.yMin||y0>box.yMax||z1<box.zMin||z0>box.zMax)continue;
      if(hasMotion){
        const t=triMeshSweep(from,to,radius,box,triSweepOut,triSweepNormal);
        if(t>=0&&t<bestTriT){
          bestTriT=t;
          bestTriBox=box;
          triBestOut.copy(triSweepOut).addScaledVector(triSweepNormal,.001);
          triBestNormal.copy(triSweepNormal);
        }
      }else{
        const depth=triMeshContact(from,radius,box,triSweepNormal);
        if(depth>0&&0<bestTriT){
          bestTriT=0;
          bestTriBox=box;
          triBestOut.copy(from).addScaledVector(triSweepNormal,depth+.001);
          triBestNormal.copy(triSweepNormal);
        }
      }
      continue;
    }
    const b=boundsFor(box);
    if(!b||x1>=b.minX&&x0<=b.maxX&&y1>=b.minY&&y0<=b.maxY&&z1>=b.minZ&&z0<=b.maxZ)sweepCandidates.push(box);
  }
  if(bestTriBox&&bestTriT===0){
    out.copy(triBestOut);
    hitNormal.copy(triBestNormal);
    return bestTriBox;
  }
  if(!sweepCandidates.length){
    if(bestTriBox){
      out.copy(triBestOut);
      hitNormal.copy(triBestNormal);
      return bestTriBox;
    }
    return null;
  }
  prevSample.copy(from);
  for(let i=1;i<=steps;i++) {
    const frac=i/steps;
    if(bestTriBox&&bestTriT<(i-1)/steps){
      out.copy(triBestOut);
      hitNormal.copy(triBestNormal);
      return bestTriBox;
    }
    sample.copy(from).lerp(to,frac);
    let bestBox=null, bestUnoccluded=false, bestNotBackface=false, bestScore=-Infinity;
    for(const box of sweepCandidates) {
      if(checkThin&&!box.heightfield&&!box.triMesh&&!box.objectBody&&!box.convex){
        const enter=thinSphereBoxCrossing(prevSample,sample,radius,box,candOut,candNormal);
        if(enter>=0&&!isContactFaceOccluded(candOut,candNormal,box,sweepCandidates)){
          const score=1e6+(1-enter)*10+thinTestDepth;
          if(!bestBox||!bestUnoccluded||!bestNotBackface||score>bestScore){
            bestBox=box;bestUnoccluded=true;bestNotBackface=true;bestScore=score;
            bestOut.copy(candOut);bestNormal.copy(candNormal);
          }
          continue;
        }
      }
      const depth=penetration(sample,radius,box,candNormal);
      if(depth<=0) continue;
      const unoccluded=!isContactFaceOccluded(sample,candNormal,box,sweepCandidates);
      const notBackface=!hasMotion||candNormal.dot(sweepDir)<.35;
      const better=!bestBox
        ||(unoccluded!==bestUnoccluded?unoccluded
          :(notBackface!==bestNotBackface?notBackface:depth>bestScore));
      if(better){
        bestBox=box;bestUnoccluded=unoccluded;bestNotBackface=notBackface;bestScore=depth;
        bestOut.copy(sample).addScaledVector(candNormal,depth+.001);
        bestNormal.copy(candNormal);
      }
    }
    if(bestTriBox&&bestTriT<=frac){
      if(!bestBox){
        out.copy(triBestOut);
        hitNormal.copy(triBestNormal);
        return bestTriBox;
      }
      const triLocalT=(bestTriT-(i-1)/steps)*steps;
      if(triLocalT<1){
        out.copy(triBestOut);
        hitNormal.copy(triBestNormal);
        return bestTriBox;
      }
    }
    if(bestBox){
      out.copy(bestOut);
      hitNormal.copy(bestNormal);
      return bestBox;
    }
    prevSample.copy(sample);
  }
  if(bestTriBox){
    out.copy(triBestOut);
    hitNormal.copy(triBestNormal);
    return bestTriBox;
  }
  return null;
}


const probePoint=new T.Vector3(), contact=new T.Vector3(), supportAxis=new T.Vector3();
const triangle=new T.Triangle(), nearestPoint=new T.Vector3();
const hullCenter=new T.Vector3(), hullVector=new T.Vector3(), hullNormal=new T.Vector3(), hullClosest=new T.Vector3();
function convexContact(radius,box,out){
  const {faces,vertices}=box.shape;
  hullCenter.set(0,0,0);
  for(const v of vertices)hullCenter.add(v);
  hullCenter.multiplyScalar(1/vertices.length);
  let plane=-Infinity,distance=Infinity;
  for(const face of faces){
    hullNormal.copy(face.n);
    if(hullNormal.dot(hullVector.subVectors(hullCenter,face.a))>0)hullNormal.negate();
    const signed=hullNormal.dot(hullVector.subVectors(local,face.a));
    if(signed>plane){plane=signed;out.copy(hullNormal);}
    triangle.set(face.a,face.b,face.c).closestPointToPoint(local,nearestPoint);
    const ds=nearestPoint.distanceToSquared(local);
    if(ds<distance){distance=ds;hullClosest.copy(nearestPoint);}
  }
  if(plane<=0){out.applyQuaternion(box.quaternion);return radius-plane;}
  if(distance>=radius*radius)return 0;
  if(distance>1e-12)out.subVectors(local,hullClosest).multiplyScalar(1/Math.sqrt(distance));
  out.applyQuaternion(box.quaternion);
  return radius-Math.sqrt(distance);
}
export function colliderFor(geometry,sphereRadius=0) {
  const positions=geometry.attributes.position;
  const vertices=[], faces=[], keys=new Set();
  for(let i=0;i<positions.count;i++){
    const p=new T.Vector3().fromBufferAttribute(positions,i);
    const key=p.toArray().map(n=>n.toFixed(5)).join(',');
    if(!keys.has(key)){keys.add(key);vertices.push(p);}
  }
  for(let i=0;i<(geometry.index?.count??positions.count);i+=3) {
    const at=n=>new T.Vector3().fromBufferAttribute(positions,geometry.index?geometry.index.getX(n):n);
    const a=at(i),b=at(i+1),c=at(i+2);
    const n=new T.Triangle(a,b,c).getNormal(new T.Vector3());
    if(n.lengthSq()>.1)faces.push({a,b,c,n});
  }
  const radius=sphereRadius||Math.max(...vertices.map(v=>v.length()));
  const {x,y,z}=new T.Box3().setFromPoints(vertices).getSize(new T.Vector3());
  // Use the solid sphere tensor or approximate a hull's tensor with its local bounds.
  const sphereInertia=Math.max(.0001,sphereRadius**2*.4);
  const inverseInertia=sphereRadius?new T.Vector3().setScalar(1/sphereInertia):new T.Vector3(
    12/Math.max(.001,y*y+z*z),
    12/Math.max(.001,x*x+z*z),
    12/Math.max(.001,x*x+y*y)
  );
  const thickness=sphereRadius?2*sphereRadius:Math.min(x,y,z);
  const unique=list=>{
    const result=[];
    for(const direction of list)if(direction.lengthSq()>.5&&!result.some(n=>Math.abs(n.dot(direction))>.9999))result.push(direction);
    return result;
  };
  const fmt=n=>(Math.abs(n)<5e-5?'0.0000':n.toFixed(4));
  const edgeNormals=new Map();
  const edgeKey=(p,q)=>{
    const a=p.toArray().map(fmt).join(','),b=q.toArray().map(fmt).join(',');
    return a<b?a+'|'+b:b+'|'+a;
  };
  for(const f of faces){
    for(const [p,q] of [[f.a,f.b],[f.b,f.c],[f.c,f.a]]){
      const k=edgeKey(p,q);
      let list=edgeNormals.get(k);
      if(!list){list={p,q,normals:[]};edgeNormals.set(k,list);}
      list.normals.push(f.n);
    }
  }
  const realEdges=[];
  for(const {p,q,normals:ns} of edgeNormals.values()){
    if(ns.length===2&&Math.abs(ns[0].dot(ns[1]))>.9999)continue;
    const dir=new T.Vector3().subVectors(q,p);
    if(dir.lengthSq()>1e-10)realEdges.push(dir.normalize());
  }
  return {vertices,faces,sphereRadius,radius,inverseInertia,thickness,
    normals:sphereRadius?[]:unique(faces.map(f=>f.n)),
    edges:sphereRadius?[]:unique(realEdges),
  };
}
export function distanceToObject(point,body){
  const {mesh,shape}=body;
  if(shape.sphereRadius)return Math.max(0,point.distanceTo(mesh.position)-shape.sphereRadius);
  qInv.copy(mesh.quaternion).invert();
  local.copy(point).sub(mesh.position).applyQuaternion(qInv);
  if(shape.faces.every(f=>f.n.dot(probePoint.subVectors(local,f.a))<=.0001))return 0;
  let distance=Infinity;
  for(const {a,b,c} of shape.faces) {
    triangle.set(a,b,c).closestPointToPoint(local,nearestPoint);
    distance=Math.min(distance,local.distanceToSquared(nearestPoint));
  }
  return Math.sqrt(distance);
}
function vertexContact(body,box,outNormal,outPoint,allowUnderside=false) {
  const {mesh,shape}=body;
  if(shape.sphereRadius){
    const amount=penetration(mesh.position,shape.sphereRadius,box,outNormal,allowUnderside);
    outPoint.copy(mesh.position).addScaledVector(outNormal,-shape.sphereRadius);
    return amount;
  }
  if(!box.heightfield&&!box.triMesh){
    qInv.copy(box.quaternion).invert();
    local.copy(mesh.position).sub(box.position).applyQuaternion(qInv);
    closest.copy(local).clamp(box.min,box.half);
    if(local.distanceToSquared(closest)>shape.radius*shape.radius)return 0;
  }
  if(box.heightfield&&mesh.position.x>=box.xMin&&mesh.position.x<=box.xMax&&mesh.position.z>=box.zMin&&mesh.position.z<=box.zMax&&!box.isHole?.(mesh.position.x,mesh.position.z)){
    const height=box.height(mesh.position.x,mesh.position.z);
    // Resolve a downward crossing from the top even if the hull's vertices skipped the skin.
    if(body.previousY>height&&mesh.position.y<=height&&body.velocity?.y<0){
      floorNormal(box,mesh.position.x,mesh.position.z,outNormal);
      const extent=support(body,hullNormal.copy(outNormal).negate());
      outPoint.copy(mesh.position).addScaledVector(outNormal,-extent);
      return extent+(height-mesh.position.y)*outNormal.y;
    }
  }
  let deepest=0, matches=0;
  for(const vertex of shape.vertices){
    probePoint.copy(vertex).applyQuaternion(mesh.quaternion).add(mesh.position);
    const depth=penetration(probePoint,.007,box,supportAxis,allowUnderside);
    if(depth<=0)continue;
    if(depth>deepest+.003 || !matches){
      deepest=depth;matches=1;
      outPoint.copy(probePoint);outNormal.copy(supportAxis);
    }else if(Math.abs(depth-deepest)<.003&&supportAxis.dot(outNormal)>.98){
      outPoint.lerp(probePoint,1/(++matches));
      deepest=Math.max(deepest,depth);
    }
  }
  return deepest;
}
const satAxis=new T.Vector3(), satCross=new T.Vector3(), satPoint=new T.Vector3();
const separating=new T.Vector3();
const satInverseA=new T.Quaternion(),satInverseB=new T.Quaternion();
const projectionAxis=new T.Vector3(),projectionA={min:0,max:0},projectionB={min:0,max:0};
function projectShape(shape,axis,inverse,out){
  if(shape.sphereRadius){
    out.min=-shape.sphereRadius;
    out.max=shape.sphereRadius;
    return;
  }
  projectionAxis.copy(axis).applyQuaternion(inverse);
  let min=Infinity,max=-Infinity;
  for(const vertex of shape.vertices){
    const value=vertex.dot(projectionAxis);
    min=Math.min(min,value);
    max=Math.max(max,value);
  }
  out.min=min;out.max=max;
}
const BOX_NORMALS=[new T.Vector3(1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,0,1)];
const BOX_EDGES=BOX_NORMALS;
const BOX_FACE_INDICES=[
  [4,6,7,0],[4,7,5,0],[1,3,2,1],[1,2,0,1],
  [2,3,7,2],[2,7,6,2],[0,4,5,3],[0,5,1,3],
  [0,2,6,4],[0,6,4,4],[5,7,3,5],[5,3,1,5],
];
const BOX_FACE_NORMALS=[
  new T.Vector3(1,0,0),new T.Vector3(-1,0,0),
  new T.Vector3(0,1,0),new T.Vector3(0,-1,0),
  new T.Vector3(0,0,1),new T.Vector3(0,0,-1),
];
export function boxCollider(half) {
  const hx=half.x,hy=half.y,hz=half.z;
  const vertices=[
    new T.Vector3(-hx,-hy,-hz),new T.Vector3(-hx,-hy,hz),
    new T.Vector3(-hx,hy,-hz),new T.Vector3(-hx,hy,hz),
    new T.Vector3(hx,-hy,-hz),new T.Vector3(hx,-hy,hz),
    new T.Vector3(hx,hy,-hz),new T.Vector3(hx,hy,hz),
  ];
  const faces=BOX_FACE_INDICES.map(([a,b,c,n])=>({a:vertices[a],b:vertices[b],c:vertices[c],n:BOX_FACE_NORMALS[n]}));
  const x=hx*2,y=hy*2,z=hz*2;
  const radius=Math.hypot(hx,hy,hz);
  const inverseInertia=new T.Vector3(
    12/Math.max(.001,y*y+z*z),
    12/Math.max(.001,x*x+z*z),
    12/Math.max(.001,x*x+y*y)
  );
  return {vertices,faces,sphereRadius:0,radius,inverseInertia,thickness:Math.min(x,y,z),normals:BOX_NORMALS,edges:BOX_EDGES};
}
function sat(a,b,out) {
  const d=separating.subVectors(a.mesh.position,b.mesh.position);
  const rSum=(a.shape.radius||a.shape.sphereRadius||0)+(b.shape.radius||b.shape.sphereRadius||0);
  if(rSum>0&&d.lengthSq()>=rSum*rSum)return 0;
  if(a.shape.sphereRadius&&b.shape.sphereRadius){
    const distance=d.length();
    if(distance>1e-8)out.copy(d).divideScalar(distance);
    else out.set(1,0,0);
    return Math.max(0,a.shape.sphereRadius+b.shape.sphereRadius-distance);
  }
  let best=Infinity;
  satInverseA.copy(a.mesh.quaternion).invert();
  satInverseB.copy(b.mesh.quaternion).invert();
  function axisTest(axis){
    if(axis.lengthSq()<.00001)return true;
    axis.normalize();
    const center=d.dot(axis);
    projectShape(a.shape,axis,satInverseA,projectionA);
    projectShape(b.shape,axis,satInverseB,projectionB);
    const towardPositive=projectionB.max-projectionA.min-center;
    const towardNegative=projectionA.max-projectionB.min+center;
    if(towardPositive<=0||towardNegative<=0)return false;
    if(Math.min(towardPositive,towardNegative)<best){
      best=Math.min(towardPositive,towardNegative);
      out.copy(axis).multiplyScalar(towardPositive<towardNegative?1:-1);
    }
    return true;
  }
  for(const n of a.shape.normals)if(!axisTest(satAxis.copy(n).applyQuaternion(a.mesh.quaternion)))return 0;
  for(const n of b.shape.normals)if(!axisTest(satAxis.copy(n).applyQuaternion(b.mesh.quaternion)))return 0;
  const aEdges=a.shape.edges,bEdges=b.shape.edges;
  if(aEdges.length&&bEdges.length){
    const totalPairs=aEdges.length*bEdges.length;
    if(totalPairs<=256){
      for(const ae of aEdges){
        satPoint.copy(ae).applyQuaternion(a.mesh.quaternion);
        for(const be of bEdges)if(!axisTest(satAxis.copy(be).applyQuaternion(b.mesh.quaternion).cross(satPoint)))return 0;
      }
    }else{
      const strideA=Math.max(1,Math.ceil(aEdges.length/16));
      const strideB=Math.max(1,Math.ceil(bEdges.length/16));
      for(let i=0;i<aEdges.length;i+=strideA){
        satPoint.copy(aEdges[i]).applyQuaternion(a.mesh.quaternion);
        for(let j=0;j<bEdges.length;j+=strideB){
          if(!axisTest(satAxis.copy(bEdges[j]).applyQuaternion(b.mesh.quaternion).cross(satPoint)))return 0;
        }
      }
    }
  }
  if(a.shape.sphereRadius||b.shape.sphereRadius){
    if(!axisTest(satCross.copy(d)))return 0;
    const ball=a.shape.sphereRadius?a:b, hull=ball===a?b:a;
    if(!hull.shape.sphereRadius){
      let distance=Infinity;
      qInv.copy(hull.mesh.quaternion).invert();
      local.copy(ball.mesh.position).sub(hull.mesh.position).applyQuaternion(qInv);
      for(const {a,b,c} of hull.shape.faces){
        triangle.set(a,b,c).closestPointToPoint(local,nearestPoint);
        const dd=local.distanceToSquared(nearestPoint);
        if(dd<distance){distance=dd;satPoint.copy(nearestPoint);}
      }
      if(!axisTest(satAxis.subVectors(local,satPoint).applyQuaternion(hull.mesh.quaternion)))return 0;
    }
  }
  return Number.isFinite(best)?best:0;
}
const boxFace=new T.Vector3();
function singleFaceContact(body,box,outNormal){
  qInv.copy(box.quaternion).invert();
  local.copy(body.mesh.position).sub(box.position).applyQuaternion(qInv);
  let axis=-1;
  for(let i=0;i<3;i++){
    if(box.half.getComponent(i)-Math.abs(local.getComponent(i))>=body.radius)continue;
    if(axis>=0)return null;
    axis=i;
  }
  if(axis<0)return null;
  const position=local.getComponent(axis), half=box.half.getComponent(axis);
  outNormal.set(0,0,0).setComponent(axis,1).applyQuaternion(box.quaternion);
  const positive=half+support(body,boxFace.copy(outNormal).negate())-position;
  const negative=half+support(body,outNormal)+position;
  if(negative<positive)outNormal.negate();
  return Math.max(0,Math.min(positive,negative));
}

function shapeContact(body,box,outNormal,outPoint,allowUnderside=false) {
  if(body.shape.sphereRadius||box.heightfield||!box.shape)return vertexContact(body,box,outNormal,outPoint??contact,allowUnderside);
  // A hull within two of the box slabs can only contact the third slab's faces.
  // Static colliders own a world pose. Some have no render mesh, and hinged
  // colliders may be offset from the mesh origin.
  const target={mesh:box,shape:box.shape};
  const depth=(box.convex?null:singleFaceContact(body,box,outNormal))??sat(body,target,outNormal);
  if(depth>0&&outPoint)contactPoint(body,target,outNormal,outPoint);
  return depth;
}
const palmHull=colliderFor(createPalmHullGeometry());
const palmBody={mesh:{position:new T.Vector3(),quaternion:new T.Quaternion()},shape:palmHull,radius:palmHull.radius,precise:true};
const palmPrevious=new T.Vector3(),palmOffset=new T.Vector3(),palmSweepPoint=new T.Vector3(),palmInterpOffset=new T.Vector3();
const palmLocalFrom=new T.Vector3(),palmLocalTo=new T.Vector3(),palmBoxHalf=new T.Vector3(),palmAxis=new T.Vector3(),palmTestPos=new T.Vector3();
const palmOffsets=palmHull.vertices.map(()=>new T.Vector3());
const palmPrevOffsets=palmHull.vertices.map(()=>new T.Vector3());
function thinBoxCrossing(from,to,box,out,hitNormal){
  qInv.copy(box.quaternion).invert();
  palmLocalFrom.copy(from).sub(box.position).applyQuaternion(qInv);
  palmLocalTo.copy(to).sub(box.position).applyQuaternion(qInv);
  for(let axis=0;axis<3;axis++){
    palmAxis.set(0,0,0).setComponent(axis,1).applyQuaternion(box.quaternion);
    palmBoxHalf.setComponent(axis,box.half.getComponent(axis)+support(palmBody,palmAxis));
  }
  let enter=-Infinity,exit=1,hitAxis=-1,side=0;
  for(let axis=0;axis<3;axis++){
    const start=palmLocalFrom.getComponent(axis),d=palmLocalTo.getComponent(axis)-start,h=palmBoxHalf.getComponent(axis);
    if(Math.abs(d)<1e-9){if(Math.abs(start)>h)return -1;continue;}
    const sign=Math.sign(d);
    const arrival=(-sign*h-start)/d;
    if(arrival>enter){enter=arrival;hitAxis=axis;side=-sign;}
    exit=Math.min(exit,(sign*h-start)/d);
    if(enter>exit)return -1;
  }
  if(hitAxis<0||enter<0||enter>1)return -1;
  hitNormal.set(0,0,0).setComponent(hitAxis,side).applyQuaternion(box.quaternion);
  out.lerpVectors(from,to,enter);
  const eps=Math.min(.002,Math.max(1e-5,Math.min(box.half.getComponent(hitAxis)*.5,palmBody.radius*.5)+1e-4));
  palmTestPos.copy(palmBody.mesh.position);
  palmBody.mesh.position.copy(out).addScaledVector(hitNormal,-eps);
  thinTestDepth=shapeContact(palmBody,box,tempNormal);
  palmBody.mesh.position.copy(palmTestPos);
  if(thinTestDepth<=0)return -1;
  out.addScaledVector(hitNormal,.001);
  return enter;
}
function thinPalmCrossing(from,to,field,out,hitNormal,offsetCount){
  const radius=palmBody.radius;
  if(Math.max(from.x,to.x)+radius<field.xMin||Math.min(from.x,to.x)-radius>field.xMax||
      Math.max(from.z,to.z)+radius<field.zMin||Math.min(from.z,to.z)-radius>field.zMax)return -1;
  let first=Infinity,side=1;
  for(let i=0;i<offsetCount;i++){
    const prevOff=palmPrevOffsets[i], offset=palmOffsets[i];
    const x0=from.x+prevOff.x,z0=from.z+prevOff.z,x1=to.x+offset.x,z1=to.z+offset.z;
    let enter=0,exit=1;
    const dx=x1-x0,dz=z1-z0;
    if(dx===0){if(x0<field.xMin||x0>field.xMax)continue;}
    else{
      const a=(field.xMin-x0)/dx,b=(field.xMax-x0)/dx;
      enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    }
    if(dz===0){if(z0<field.zMin||z0>field.zMax)continue;}
    else{
      const a=(field.zMin-z0)/dz,b=(field.zMax-z0)/dz;
      enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    }
    if(enter>exit)continue;
    const y0=from.y+prevOff.y, y1=to.y+offset.y, dy=y1-y0;
    let start=y0+dy*enter-field.height(x0+dx*enter,z0+dz*enter);
    let end=y0+dy*exit-field.height(x0+dx*exit,z0+dz*exit);
    const plane=field.thickness>0&&start<=-field.thickness?-field.thickness:0;
    start-=plane;end-=plane;
    if(field.thickness>0&&(plane===0?start<0:start>0))continue;
    if(!(field.thickness>0)&&field.solidGround&&(start<0||end>0))continue;
    if(start*end>0||start===end)continue;
    const approach=!(field.thickness>0)&&field.solidGround?1:(Math.sign(start)||-Math.sign(end));
    let low=enter,high=exit;
    for(let k=0;k<9;k++){
      const t=(low+high)*.5;
      palmInterpOffset.lerpVectors(prevOff,offset,t);
      palmSweepPoint.lerpVectors(from,to,t).add(palmInterpOffset);
      if((palmSweepPoint.y-field.height(palmSweepPoint.x,palmSweepPoint.z)-plane)*approach>0)low=t;
      else high=t;
    }
    if(high>=first)continue;
    palmInterpOffset.lerpVectors(prevOff,offset,high);
    palmSweepPoint.lerpVectors(from,to,high).add(palmInterpOffset);
    if(field.isHole?.(palmSweepPoint.x,palmSweepPoint.z))continue;
    first=high;side=approach;palmOffset.copy(palmInterpOffset);
  }
  if(!Number.isFinite(first))return -1;
  out.lerpVectors(from,to,first);
  palmSweepPoint.copy(out).add(palmOffset);
  floorNormal(field,palmSweepPoint.x,palmSweepPoint.z,hitNormal).multiplyScalar(side);
  out.addScaledVector(hitNormal,.0075);
  return first;
}
const palmTriFrom=new T.Vector3(), palmTriTo=new T.Vector3();
function thinPalmTriCrossing(from,to,field,out,hitNormal,offsetCount,sphereRadius){
  if(
    Math.max(from.x,to.x)+palmBody.radius<field.xMin||Math.min(from.x,to.x)-palmBody.radius>field.xMax||
    Math.max(from.y,to.y)+palmBody.radius<field.yMin||Math.min(from.y,to.y)-palmBody.radius>field.yMax||
    Math.max(from.z,to.z)+palmBody.radius<field.zMin||Math.min(from.z,to.z)-palmBody.radius>field.zMax
  )return -1;
  if(sphereRadius>0){
    const t=triMeshSweep(from,to,sphereRadius,field,triSweepOut,triSweepNormal);
    if(t<0)return -1;
    out.copy(triSweepOut);
    const overlap=triMeshContact(out,sphereRadius,field,tempNormal,from);
    if(overlap>0){
      out.addScaledVector(tempNormal,overlap+.0005);
      hitNormal.copy(tempNormal);
    }else{
      out.addScaledVector(triSweepNormal,.0005);
      hitNormal.copy(triSweepNormal);
    }
    return t;
  }
  let bestT=Infinity;
  const vertexRadius=.007;
  for(let i=0;i<offsetCount;i++){
    palmTriFrom.copy(from).add(palmPrevOffsets[i]);
    palmTriTo.copy(to).add(palmOffsets[i]);
    const t=triMeshSweep(palmTriFrom,palmTriTo,vertexRadius,field,triSweepOut,triSweepNormal);
    if(t>=0&&t<bestT){
      bestT=t;
      out.lerpVectors(from,to,t).addScaledVector(triSweepNormal,.0005);
      hitNormal.copy(triSweepNormal);
    }
  }
  // Sweep the palm center too so a thin mesh spike between hull vertices cannot slip through.
  const tc=triMeshSweep(from,to,vertexRadius,field,triSweepOut,triSweepNormal);
  if(tc>=0&&tc<bestT){
    bestT=tc;
    out.lerpVectors(from,to,tc).addScaledVector(triSweepNormal,.0005);
    hitNormal.copy(triSweepNormal);
  }
  return Number.isFinite(bestT)?bestT:-1;
}
const sphereDirections=[new T.Vector3(1,0,0),new T.Vector3(-1,0,0),new T.Vector3(0,1,0),
  new T.Vector3(0,-1,0),new T.Vector3(0,0,1),new T.Vector3(0,0,-1)];
export function palmContact(from,to,rotation,boxes,out,hitNormal,shape=palmHull,previousRotation=rotation,ignoreContact=null){
  const startRotation=previousRotation??rotation;
  const distance=from.distanceTo(to);
  const hasMotion=distance>1e-8;
  if(hasMotion)sweepDir.subVectors(to,from).multiplyScalar(1/distance);
  const r=shape.radius;
  const travel=distance+(shape.sphereRadius?0:startRotation.angleTo(rotation)*r);
  const thickness=shape.thickness||r*2;
  const stride=Math.min(.018,Math.max(.005,thickness*.35));
  const steps=Math.min(96,Math.max(1,Math.ceil(travel/stride)));
  const stepDist=distance/steps;
  palmBody.shape=shape;
  palmBody.radius=r;
  sweepCandidates.length=0;
  for(const box of boxes){
    if(box.triMesh){
      if(Math.max(from.x,to.x)+r<box.xMin||Math.min(from.x,to.x)-r>box.xMax
        ||Math.max(from.y,to.y)+r<box.yMin||Math.min(from.y,to.y)-r>box.yMax
        ||Math.max(from.z,to.z)+r<box.zMin||Math.min(from.z,to.z)-r>box.zMax)continue;
      sweepCandidates.push(box);
      continue;
    }
    const b=boundsFor(box);
    if(b&&(Math.max(from.x,to.x)+r<b.minX||Math.min(from.x,to.x)-r>b.maxX
      ||Math.max(from.y,to.y)+r<b.minY||Math.min(from.y,to.y)-r>b.maxY
      ||Math.max(from.z,to.z)+r<b.minZ||Math.min(from.z,to.z)-r>b.maxZ))continue;
    sweepCandidates.push(box);
  }
  if(!sweepCandidates.length)return null;
  const center=palmBody.mesh.position;
  const needsOffsets=sweepCandidates.some(box=>box.heightfield||box.triMesh);
  const vertices=shape.sphereRadius?sphereDirections:shape.vertices;
  if(needsOffsets)for(let j=0;j<vertices.length;j++){
    const prevOff=palmPrevOffsets[j]??=(new T.Vector3());
    prevOff.copy(vertices[j]);
    if(shape.sphereRadius)prevOff.multiplyScalar(shape.sphereRadius);
    else prevOff.applyQuaternion(startRotation);
  }
  palmPrevious.copy(from);
  for(let i=1;i<=steps;i++){
    const fraction=i/steps;
    center.lerpVectors(from,to,fraction);
    palmBody.mesh.quaternion.slerpQuaternions(startRotation,rotation,fraction);
    if(needsOffsets)for(let j=0;j<vertices.length;j++){
      const offset=palmOffsets[j]??=(new T.Vector3());
      offset.copy(vertices[j]);
      if(shape.sphereRadius)offset.multiplyScalar(shape.sphereRadius);
      else offset.applyQuaternion(palmBody.mesh.quaternion);
    }
    let bestBox=null, bestUnoccluded=false, bestNotBackface=false, bestScore=-Infinity;
    for(const box of sweepCandidates){
      const object=box.objectBody;
      if(object&&(object.owner||center.distanceToSquared(object.mesh.position)>(r+object.radius)**2))continue;
      // Retenir le côté d'où vient la paume, même si un sommet a franchi
      // toute la surface fine entre deux échantillons.
      if(box.heightfield){
        const tCross=thinPalmCrossing(palmPrevious,center,box,candOut,candNormal,vertices.length);
        if(tCross>=0&&!(ignoreContact&&ignoreContact(box,candNormal))){
          const score=1e6+(1-tCross)*10;
          if(!bestBox||!bestUnoccluded||!bestNotBackface||score>bestScore){
            bestBox=box;bestUnoccluded=true;bestNotBackface=true;bestScore=score;
            bestOut.copy(candOut);bestNormal.copy(candNormal);
          }
          continue;
        }
      }
      if(box.triMesh){
        const tCross=thinPalmTriCrossing(palmPrevious,center,box,candOut,candNormal,vertices.length,shape.sphereRadius);
        if(tCross>=0&&!(ignoreContact&&ignoreContact(box,candNormal))){
          const score=1e6+(1-tCross)*10;
          if(!bestBox||!bestUnoccluded||!bestNotBackface||score>bestScore){
            bestBox=box;bestUnoccluded=true;bestNotBackface=true;bestScore=score;
            bestOut.copy(candOut);bestNormal.copy(candNormal);
          }
          continue;
        }
      }
      if(!object&&!box.heightfield&&!box.triMesh&&!box.convex&&distance>.005){
        const minHalf=Math.min(box.half.x,box.half.y,box.half.z);
        if(stepDist>minHalf+thickness*.4){
          const enter=thinBoxCrossing(palmPrevious,center,box,candOut,candNormal);
          if(enter>=0&&!isContactFaceOccluded(candOut,candNormal,box,sweepCandidates)&&!(ignoreContact&&ignoreContact(box,candNormal))){
            const score=1e6+(1-enter)*10+thinTestDepth;
            if(!bestBox||!bestUnoccluded||!bestNotBackface||score>bestScore){
              bestBox=box;bestUnoccluded=true;bestNotBackface=true;bestScore=score;
              bestOut.copy(candOut);bestNormal.copy(candNormal);
            }
            continue;
          }
        }
      }
      const allowUnderside=Boolean(box.heightfield&&!(box.thickness>0)&&!box.solidGround&&hasMotion&&sweepDir.y>0
        &&from.y<box.height(T.MathUtils.clamp(from.x,box.xMin,box.xMax),T.MathUtils.clamp(from.z,box.zMin,box.zMax)));
      const depth=object?sat(palmBody,object,candNormal)
        :box.triMesh?(shape.sphereRadius?triMeshContact(center,shape.sphereRadius,box,candNormal,from):triMeshContact(center,r,box,candNormal,from))
        :shapeContact(palmBody,box,candNormal,undefined,allowUnderside);
      if(depth<=0||(ignoreContact&&ignoreContact(box,candNormal)))continue;
      const unoccluded=object?true:!isContactFaceOccluded(center,candNormal,box,sweepCandidates);
      const notBackface=!hasMotion||candNormal.dot(sweepDir)<.35;
      const better=!bestBox
        ||(unoccluded!==bestUnoccluded?unoccluded
          :(notBackface!==bestNotBackface?notBackface:depth>bestScore));
      if(better){
        bestBox=box;bestUnoccluded=unoccluded;bestNotBackface=notBackface;bestScore=depth;
        bestOut.copy(center).addScaledVector(candNormal,depth+.0005);
        bestNormal.copy(candNormal);
      }
    }
    if(bestBox){
      out.copy(bestOut);
      hitNormal.copy(bestNormal);
      return bestBox;
    }
    palmPrevious.copy(center);
    if(needsOffsets)for(let j=0;j<vertices.length;j++)palmPrevOffsets[j].copy(palmOffsets[j]);
  }
  return null;
}

const kinematicContactVelocity=new T.Vector3(),kinematicContactLever=new T.Vector3();
export function placeObject(body,boxes,onTerrainImpact,linear,angular){
  for(let pass=0;pass<4;pass++){
    let moved=false;
    for(const box of boxes){
      if(!nearBox(body.mesh.position,body.radius,box))continue;
      const depth=shapeContact(body,box,normal,onTerrainImpact&&(box.oreNode||box.excavation)?contact:undefined);
      if(depth<=1e-6)continue;
      if(onTerrainImpact&&(box.heightfield||box.oreNode||box.excavation)){
        kinematicContactLever.subVectors(contact,body.mesh.position);
        kinematicContactVelocity.crossVectors(angular,kinematicContactLever).add(linear);
        const speed=-normal.dot(kinematicContactVelocity);
        if(speed>2)onTerrainImpact(body,box,contact,speed,normal);
      }
      body.mesh.position.addScaledVector(normal,depth);
      moved=true;
    }
    if(!moved)break;
  }
}

const kinematicStart=new T.Vector3(), kinematicStep=new T.Vector3(), kinematicSpin=new T.Vector3();
const kinematicRotation=new T.Quaternion(), turn=new T.Quaternion(), turnStep=new T.Quaternion();
const kinematicLinearVelocity=new T.Vector3(),kinematicAngularVelocity=new T.Vector3();
function rotationDelta(from,to,out){
  out.copy(from).invert().premultiply(to).normalize();
  if(out.w<0)out.set(-out.x,-out.y,-out.z,-out.w);
  return 2*Math.atan2(Math.hypot(out.x,out.y,out.z),out.w);
}

export function moveKinematic(body,targetPosition,targetRotation,boxes,dt,onTerrainImpact){
  const {mesh,shape}=body;
  kinematicStart.copy(mesh.position);
  kinematicRotation.copy(mesh.quaternion);
  kinematicStep.subVectors(targetPosition,kinematicStart);
  const angle=rotationDelta(kinematicRotation,targetRotation,turn);
  const travel=kinematicStep.length()+angle*shape.radius;
  const stride=travelLimit(shape);
  const count=Math.max(1,Math.min(12,Math.ceil(travel/stride)));
  const fraction=travel>0?Math.min(1,count*stride/travel):1;
  const radiansPerStep=angle*fraction/count;
  kinematicSpin.set(turn.x,turn.y,turn.z).normalize();
  turnStep.setFromAxisAngle(kinematicSpin,radiansPerStep);
  kinematicStep.multiplyScalar(fraction/count);
  const elapsed=Math.max(.006,dt||0);
  if(onTerrainImpact){
    kinematicLinearVelocity.copy(kinematicStep).multiplyScalar(count/elapsed);
    kinematicAngularVelocity.copy(kinematicSpin).multiplyScalar(angle*fraction/elapsed);
  }
  // Apply each successive controller increment from the last valid pose, preserving
  // motion along the surface when another component of the motion is blocked.
  for(let i=0;i<count;i++){
    mesh.position.add(kinematicStep);
    mesh.quaternion.premultiply(turnStep).normalize();
    placeObject(body,boxes,onTerrainImpact,kinematicLinearVelocity,kinematicAngularVelocity);
  }
  const blend=1-Math.exp(-54*elapsed);
  body.velocity.lerp(kinematicStep.subVectors(mesh.position,kinematicStart).divideScalar(elapsed).clampLength(0,23),blend);
  const movedAngle=rotationDelta(kinematicRotation,mesh.quaternion,turn);
  kinematicSpin.set(turn.x,turn.y,turn.z).normalize().multiplyScalar(Math.min(24,movedAngle/elapsed));
  body.angular.lerp(kinematicSpin,blend);
}
function support(body,direction){
  if(body.shape.sphereRadius)return body.shape.sphereRadius;
  qInv.copy(body.mesh.quaternion).invert();
  supportAxis.copy(direction).applyQuaternion(qInv);
  let extent=-Infinity;
  for(const vertex of body.shape.vertices)extent=Math.max(extent,vertex.dot(supportAxis));
  return extent;
}

const featureU=new T.Vector3(), featureV=new T.Vector3(), featureNormal=new T.Vector3();
const featurePoint=new T.Vector3(), featureA={}, featureB={};
function contactFeature(body,axis,sign,out){
  const {mesh,shape}=body;
  const extent=support(body,featureNormal.copy(axis).multiplyScalar(sign));
  out.plane=mesh.position.dot(axis)+sign*extent;
  if(shape.sphereRadius){
    out.minU=out.maxU=mesh.position.dot(featureU);
    out.minV=out.maxV=mesh.position.dot(featureV);
    return;
  }
  out.minU=out.minV=Infinity;
  out.maxU=out.maxV=-Infinity;
  for(const vertex of shape.vertices){
    if(vertex.dot(supportAxis)<extent-.0015)continue;
    featurePoint.copy(vertex).applyQuaternion(mesh.quaternion).add(mesh.position);
    const u=featurePoint.dot(featureU), v=featurePoint.dot(featureV);
    out.minU=Math.min(out.minU,u);
    out.maxU=Math.max(out.maxU,u);
    out.minV=Math.min(out.minV,v);
    out.maxV=Math.max(out.maxV,v);
  }
}

function contactPoint(a,b,axis,out){
  // Use the overlapping part of the opposing faces or edges, so a corner hit
  // applies its impulse at the corner while a flat landing stays balanced.
  if(Math.abs(axis.y)<.8)featureU.set(-axis.z,0,axis.x).normalize();
  else featureU.set(axis.y,-axis.x,0).normalize();
  featureV.crossVectors(axis,featureU);
  contactFeature(a,axis,-1,featureA);
  contactFeature(b,axis,1,featureB);
  const u=(Math.max(featureA.minU,featureB.minU)+Math.min(featureA.maxU,featureB.maxU))*.5;
  const v=(Math.max(featureA.minV,featureB.minV)+Math.min(featureA.maxV,featureB.maxV))*.5;
  out.copy(axis).multiplyScalar((featureA.plane+featureB.plane)*.5)
    .addScaledVector(featureU,u).addScaledVector(featureV,v);
}

const bodyBoundsPoint=new T.Vector3();
function updateBodyBounds(state){
  const {mesh,shape}=state.body, {bounds}=state;
  if(shape.sphereRadius){
    bounds.min.copy(mesh.position).addScalar(-shape.sphereRadius);
    bounds.max.copy(mesh.position).addScalar(shape.sphereRadius);
  }else{
    bounds.makeEmpty();
    for(const vertex of shape.vertices){
      bodyBoundsPoint.copy(vertex).applyQuaternion(mesh.quaternion).add(mesh.position);
      bounds.expandByPoint(bodyBoundsPoint);
    }
  }
}

function overlapsArena(bounds,box,b){
  const {min,max}=bounds;
  if(box.heightfield)return min.x<=box.xMax&&max.x>=box.xMin&&min.z<=box.zMax&&max.z>=box.zMin;
  if(box.triMesh)return min.x<=box.xMax&&max.x>=box.xMin&&min.y<=box.yMax&&max.y>=box.yMin&&min.z<=box.zMax&&max.z>=box.zMin;
  return !b||max.x>=b.minX&&min.x<=b.maxX&&max.y>=b.minY&&min.y<=b.maxY&&max.z>=b.minZ&&min.z<=b.maxZ;
}

function isDynamic(body){
  return !body.owner&&!body.frozen;
}

const leverA=new T.Vector3(), leverB=new T.Vector3();
const relativeVelocity=new T.Vector3(), secondVelocity=new T.Vector3();
const torque=new T.Vector3(), rotatedTorque=new T.Vector3(), spinAxis=new T.Vector3();
function pointVelocity(state,lever,out){
  return state&&(state.inverseMass>0||state.held)
    ?out.crossVectors(state.body.angular,lever).add(state.body.velocity)
    :out.set(0,0,0);
}

function inverseInertia(state,lever,axis,out){
  const {mesh,shape}=state.body;
  qInv.copy(mesh.quaternion).invert();
  torque.crossVectors(lever,axis);
  return out.copy(torque).applyQuaternion(qInv).multiply(shape.inverseInertia)
    .applyQuaternion(mesh.quaternion).multiplyScalar(state.inverseMass);
}

function impulseResponse(state,lever,axis){
  if(!state?.inverseMass)return 0;
  inverseInertia(state,lever,axis,rotatedTorque);
  return state.inverseMass+torque.dot(rotatedTorque);
}

function applyImpulse(state,lever,axis,amount){
  if(!state?.inverseMass)return;
  if(state.body.sleeping&&Math.abs(amount)>.005){state.body.sleeping=false;state.body.quietTime=0;}
  state.body.velocity.addScaledVector(axis,amount*state.inverseMass);
  state.body.angular.addScaledVector(inverseInertia(state,lever,axis,rotatedTorque),amount);
}

function frictionOf(body){
  return body.friction??body.spec?.friction??.78;
}

function resolveContact(a,b,box,depth,rebound,onImpact,onTerrainImpact){
  const {body}=a;
  const other=b?.body;
  const friction=other?Math.sqrt(frictionOf(body)*frictionOf(other)):Math.min(frictionOf(body),box.friction??.78);
  leverA.subVectors(contact,body.mesh.position);
  if(other)leverB.subVectors(contact,other.mesh.position);
  pointVelocity(a,leverA,relativeVelocity).sub(pointVelocity(b,leverB,secondVelocity));
  const inwardSpeed=relativeVelocity.dot(normal);
  let changed=false;
  if(inwardSpeed<-1e-5){
    if((box?.heightfield||box?.oreNode||box?.excavation)&&inwardSpeed<-2)onTerrainImpact?.(body,box,contact,-inwardSpeed,normal);
    if(box?.sound&&-inwardSpeed>=box.sound.minImpact)onImpact?.(body,box.sound,contact,-inwardSpeed);
    const bounce=inwardSpeed<-.8?T.MathUtils.clamp(rebound*(box?.bounce??1)*(body.spec?.physics?.bounce??1)*(other?.spec?.physics?.bounce??1),0,.98):0;
    const impulse=-inwardSpeed*(1+bounce)/(impulseResponse(a,leverA,normal)+impulseResponse(b,leverB,normal));
    applyImpulse(a,leverA,normal,impulse);
    applyImpulse(b,leverB,normal,-impulse);

    pointVelocity(a,leverA,relativeVelocity).sub(pointVelocity(b,leverB,secondVelocity));
    tangent.copy(relativeVelocity).addScaledVector(normal,-relativeVelocity.dot(normal));
    const tangentSpeed=tangent.length();
    if(tangentSpeed>1e-5&&friction>0){
      tangent.divideScalar(tangentSpeed);
      const drag=Math.min(impulse*friction,
        tangentSpeed/(impulseResponse(a,leverA,tangent)+impulseResponse(b,leverB,tangent)));
      applyImpulse(a,leverA,tangent,-drag);
      applyImpulse(b,leverB,tangent,drag);
    }
    changed=true;
  }

  const correction=depth-.00015;
  if(correction>1e-6){
    const inverseMass=a.inverseMass+(b?.inverseMass??0);
    if(a.inverseMass){
      body.mesh.position.addScaledVector(normal,correction*a.inverseMass/inverseMass);
      updateBodyBounds(a);
    }
    if(b?.inverseMass){
      other.mesh.position.addScaledVector(normal,-correction*b.inverseMass/inverseMass);
      updateBodyBounds(b);
    }
    changed=true;
  }

  if(a.inverseMass&&normal.y>.57&&inwardSpeed<.2){
    a.groundFriction=Math.max(a.groundFriction,friction);
    a.groundY=Math.max(a.groundY,normal.y);
  }
  if(b?.inverseMass&&normal.y<-.57&&inwardSpeed<.2){
    b.groundFriction=Math.max(b.groundFriction,friction);
    b.groundY=Math.max(b.groundY,-normal.y);
  }
  return changed;
}

function slowRolling(state,dt){
  const {body,groundFriction}=state;
  if(!groundFriction)return;
  const {velocity,angular,shape}=body;
  if(shape.sphereRadius){
    const resistance=Math.exp(-dt*groundFriction*.6);
    velocity.x*=resistance;
    velocity.z*=resistance;
    angular.multiplyScalar(resistance);
    if(state.groundY>.999&&velocity.lengthSq()<.000144&&angular.lengthSq()<.01){
      velocity.set(0,0,0);
      angular.set(0,0,0);
    }
  }else{
    angular.multiplyScalar(Math.exp(-dt*groundFriction*2.5));
    if(velocity.lengthSq()<.0016&&angular.lengthSq()<.012){
      velocity.set(0,0,0);
      angular.set(0,0,0);
    }
  }
}

const MAX_SUBSTEPS=96, SOLVER_PASSES=5;
function travelLimit(shape){
  return Math.max(.008,shape.thickness*.35);
}

export const objectPhysicsStats={substeps:0,active:0,free:0,sleeping:0};

function advanceBody(body,dt,gravity,surfaceAt){
  body.previousY=body.mesh.position.y;
  body.velocity.y-=gravity*dt*(body.spec?.physics?.gravity??1)*(surfaceAt?.(body.mesh.position)?.gravity??1);
  body.mesh.position.addScaledVector(body.velocity,dt);
  const speed=body.angular.length();
  if(speed>1e-5)body.mesh.rotateOnWorldAxis(spinAxis.copy(body.angular).divideScalar(speed),Math.min(speed,30)*dt);
}

function sweptBounds(body,dt,gravity){
  // A sphere bounds every orientation, including rapid rotation and gravity.
  const bounds=new T.Box3().setFromCenterAndSize(body.mesh.position,new T.Vector3());
  const end=body.mesh.position.clone().addScaledVector(body.velocity,dt);
  const acceleration=gravity*surfaceAtGravity(body);
  end.y-=acceleration*dt*dt;
  const turning=body.velocity.y/(2*acceleration);
  if(turning>0&&turning<dt){
    const peak=body.mesh.position.clone().addScaledVector(body.velocity,turning);
    peak.y-=acceleration*turning*turning;bounds.expandByPoint(peak);
  }
  bounds.expandByPoint(end).expandByScalar(body.shape.radius+.002);
  return bounds;
}
function surfaceAtGravity(body){return body.sweepGravity??1;}

export function solveObjects(objects,boxes,dt,gravity,rebound,surfaceAt,onImpact,onTerrainImpact) {
  Object.assign(objectPhysicsStats,{substeps:0,active:0,free:0,sleeping:0});
  if(!Number.isFinite(dt)||dt<=0)return;
  const states=[], free=[], arena=boxes.map(box=>({box,bounds:boundsFor(box)}));
  const visible=objects.filter(body=>body.mesh.visible!==false);
  const sweeps=new Map();
  for(const body of visible){
    body.sweepGravity=surfaceAt?.(body.mesh.position)?.gravity??1;
    sweeps.set(body,sweptBounds(body,dt,gravity));
  }
  const baseCount=Math.max(1,Math.ceil(dt/.006));
  let maxNeeded=1;
  for(const body of visible){
    const dynamic=isDynamic(body);
    if(body.sleeping&&(body.velocity.lengthSq()>1e-8||body.angular.lengthSq()>1e-8||!dynamic)){
      body.sleeping=false;body.quietTime=0;
    }
    if(body.collidable===false){if(dynamic)free.push(body);continue;}
    const sweep=sweeps.get(body);
    const nearArena=arena.some(({box,bounds})=>overlapsArena(sweep,box,bounds));
    const nearObject=visible.some(other=>other!==body&&other.collidable!==false&&sweep.intersectsBox(sweeps.get(other)));
    if(dynamic&&!nearArena&&!nearObject){body.sleeping=false;body.quietTime=0;free.push(body);continue;}
    let needed=1;
    if(dynamic&&!body.sleeping){
      const angularSpeed=Math.min(body.angular.length(),30);
      const speed=body.velocity.length()+(body.shape.sphereRadius?0:angularSpeed*body.shape.radius)+Math.abs(gravity*body.sweepGravity)*dt;
      needed=Math.min(MAX_SUBSTEPS,Math.max(baseCount,Math.ceil(speed*dt/travelLimit(body.shape))));
      if(needed>maxNeeded)maxNeeded=needed;
    }
    const state={body,inverseMass:dynamic?1/body.mass:0,held:body.owner&&!body.frozen,
      bounds:new T.Box3(),groundFriction:0,groundY:0,sweepStart:0,sweepEnd:0,needed,sweep};
    updateBodyBounds(state);states.push(state);
  }
  // Isolated free flight does not impose thin-collider substeps on resting objects.
  for(const body of free)advanceBody(body,dt,gravity,surfaceAt);
  const runCluster=(cluster,compCount)=>{
    const step=dt/compCount;
    for(let k=0;k<compCount;k++){
      for(const state of cluster){
        if(!state.inverseMass)continue;
        const {body}=state;
        state.groundFriction=0;state.groundY=0;
        if(!body.sleeping){
          advanceBody(body,step,gravity,surfaceAt);
          updateBodyBounds(state);
        }
      }
      for(let pass=0;pass<SOLVER_PASSES;pass++){
        let changed=false;
        for(const state of cluster){
          if(!state.inverseMass)continue;
          for(const {box,bounds} of arena){
            if(!overlapsArena(state.bounds,box,bounds))continue;
            const depth=shapeContact(state.body,box,normal,contact);
            if(depth>0)changed=resolveContact(state,null,box,depth,rebound,onImpact,onTerrainImpact)||changed;
          }
        }
        for(const state of cluster){state.sweepStart=state.bounds.min.x;state.sweepEnd=state.bounds.max.x;}
        cluster.sort((a,b)=>a.sweepStart-b.sweepStart);
        for(let i=0;i<cluster.length;i++){
          const a=cluster[i];
          for(let j=i+1;j<cluster.length;j++){
            const b=cluster[j];
            if(b.sweepStart>a.sweepEnd)break;
            // Bodies resting independently on the ground cannot change each other's contacts.
            if((!a.inverseMass&&!b.inverseMass)||
              (a.body.sleeping&&b.body.sleeping&&a.groundY>.9&&b.groundY>.9)||!a.bounds.intersectsBox(b.bounds))continue;
            const depth=sat(a.body,b.body,normal);
            if(depth<=0)continue;
            contactPoint(a.body,b.body,normal,contact);
            changed=resolveContact(a,b,null,depth,rebound)||changed;
          }
        }
        if(!changed)break;
      }
      for(const state of cluster)if(state.inverseMass)slowRolling(state,step);
    }
  };
  let reportedSubsteps=1;
  if(maxNeeded>baseCount&&states.length>1){
    // Keep high substeps scoped to the connected sweep cluster of a fast/thin body
    // so unrelated objects do not pay 15-96x substeps per frame.
    const parent=states.map((_,i)=>i);
    const find=x=>{while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}return x;};
    for(let i=0;i<states.length;i++){
      for(let j=i+1;j<states.length;j++){
        if((!states[i].inverseMass&&!states[j].inverseMass)||!states[i].sweep.intersectsBox(states[j].sweep))continue;
        const ra=find(i),rb=find(j);
        if(ra!==rb)parent[rb]=ra;
      }
    }
    const groups=new Map();
    for(let i=0;i<states.length;i++){
      const root=find(i);
      let g=groups.get(root);
      if(!g){g=[];groups.set(root,g);}
      g.push(states[i]);
    }
    for(const cluster of groups.values()){
      let compCount=1;
      for(const s of cluster)if(s.inverseMass&&!s.body.sleeping&&s.needed>compCount)compCount=s.needed;
      if(compCount>reportedSubsteps)reportedSubsteps=compCount;
      runCluster(cluster,compCount);
    }
  }else{
    reportedSubsteps=states.some(s=>s.inverseMass&&!s.body.sleeping)?Math.min(MAX_SUBSTEPS,maxNeeded):1;
    runCluster(states,reportedSubsteps);
  }
  Object.assign(objectPhysicsStats,{substeps:reportedSubsteps,active:states.length,free:free.length});
  for(const state of states){
    if(!state.inverseMass)continue;
    const body=state.body;
    const ball=Boolean(body.shape.sphereRadius);
    const quiet=state.groundY>.9&&body.velocity.lengthSq()<(ball ? .000144 : .0064)&&
      body.angular.lengthSq()*(ball ? 1 : body.shape.radius**2)<(ball ? .01 : .0144);
    body.quietTime=quiet?(body.quietTime??0)+dt:0;
    if(body.quietTime>.25){body.sleeping=true;body.velocity.set(0,0,0);body.angular.set(0,0,0);}
    else if(!quiet)body.sleeping=false;
    if(body.sleeping)objectPhysicsStats.sleeping++;
  }
}

function heightContact(p,radius,field,out,allowUnderside=false) {
  if(field.thickness>0)return volumeHeightContact(p,radius,field,out);
  if(p.x<field.xMin||p.x>field.xMax||p.z<field.zMin||p.z>field.zMax||field.isHole?.(p.x,p.z))return 0;
  const h=field.height(p.x,p.z);
  // Test signed distance to the supporting triangle, not vertical distance.
  // A palm can touch a steep face while sitting well above its height at the same X/Z.
  floorNormal(field,p.x,p.z,out);
  // On near-vertical funnel/pit walls (slope > ~63°), the infinite tangent plane cuts
  // far above the actual ground height h(x,z). Ignore ghost contacts high above h(x,z)
  // and clamp extreme sideways push depth so players fall cleanly instead of bouncing.
  const steep=!allowUnderside&&out.y<0.45;
  if(steep&&p.y>h&&(p.y-h)>Math.max(0.75,radius*2.5))return 0;
  const distance=(p.y-h)*out.y;
  if(allowUnderside){
    if(distance<0)out.negate();
    return Math.max(0,radius-Math.abs(distance));
  }
  // Single-sided heightfield (thickness === 0): always keep normal pointing upward
  // so hands, feet, and dynamic props cannot be pulled beneath the floor.
  if(distance>=radius)return 0;
  const depth=radius-distance;
  return steep&&p.y<h?Math.min(depth,radius*2):depth;
}

function floorNormal(field,x,z,out){
  if(field.normalAt){field.normalAt(x,z,out);return out;}
  const eps=.045;
  const x0=T.MathUtils.clamp(x-eps,field.xMin,field.xMax),x1=T.MathUtils.clamp(x+eps,field.xMin,field.xMax);
  const z0=T.MathUtils.clamp(z-eps,field.zMin,field.zMax),z1=T.MathUtils.clamp(z+eps,field.zMin,field.zMax);
  const dx=x1>x0?(field.height(x1,z)-field.height(x0,z))/(x1-x0):0;
  const dz=z1>z0?(field.height(x,z1)-field.height(x,z0))/(z1-z0):0;
  return out.set(-dx,1,-dz).normalize();
}

function volumeHeightContact(p,radius,field,out){
  const x=T.MathUtils.clamp(p.x,field.xMin,field.xMax),z=T.MathUtils.clamp(p.z,field.zMin,field.zMax);
  if(field.isHole?.(x,z))return 0;
  const dx=p.x-x,dz=p.z-z;
  if(dx*dx+dz*dz>=radius*radius)return 0;
  const top=field.height(x,z),bottom=top-field.thickness;
  if(dx||dz){
    const dy=p.y-T.MathUtils.clamp(p.y,bottom,top);
    const distance=Math.hypot(dx,dy,dz);
    if(distance>=radius)return 0;
    out.set(dx/distance,dy/distance,dz/distance);
    return radius-distance;
  }
  floorNormal(field,x,z,out);
  const roof=(p.y-top)*out.y,floor=(bottom-p.y)*out.y;
  const west=x-field.xMin,east=field.xMax-x,north=z-field.zMin,south=field.zMax-z;
  const wall=Math.min(west,east,north,south);
  const distance=Math.max(roof,floor,-wall);
  if(distance===floor)out.negate();
  else if(distance===-wall){
    if(wall===west)out.set(-1,0,0);
    else if(wall===east)out.set(1,0,0);
    else if(wall===north)out.set(0,0,-1);
    else out.set(0,0,1);
  }
  return Math.max(0,radius-distance);
}

const playerProbe={mesh:{position:null,quaternion:new T.Quaternion()},shape:{sphereRadius:0,normals:[],edges:[]}};
function objectPenetration(position,radius,object,out,heldSupport=false){
  if(!object.blocksPlayer || object.owner&&!heldSupport || !object.mesh.visible)return 0;
  if(position.distanceToSquared(object.mesh.position)>(radius+object.radius)**2)return 0;
  playerProbe.mesh.position=position;
  playerProbe.shape.sphereRadius=radius;
  return sat(playerProbe,object,out);
}
export function playerObjectContact(position,radius,object,velocity,outNormal,heldSupport=false){
  const depth=objectPenetration(position,radius,object,normal,heldSupport);
  if(heldSupport&&normal.y<.62)return false;
  if(depth<=0)return false;
  position.addScaledVector(normal,depth+.001);
  outNormal?.copy(normal);
  const inward=velocity.dot(normal);
  if(inward<0){
    velocity.addScaledVector(normal,-inward);
    if(Math.abs(normal.y)<.6&&isDynamic(object))object.velocity.addScaledVector(normal,-Math.min(2.8,-inward*.24));
  }
  return true;
}
