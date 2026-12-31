import * as T from 'three';

export const directLimits={vertices:2048,faces:1024,loop:128,extent:12};
const EPS=1e-6;
const v=p=>new T.Vector3(...p);
const copy=x=>structuredClone(x);
export function faceBasis(data,face){
  const pts=face.outer.map(i=>v(data.vertices[i]));
  const origin=pts[0],normal=new T.Vector3();
  for(let i=0;i<pts.length;i++)normal.add(new T.Vector3().crossVectors(pts[i].clone().sub(origin),pts[(i+1)%pts.length].clone().sub(origin)));
  if(normal.lengthSq()<EPS*EPS)throw Error('Surface dégénérée.');
  normal.normalize();
  const u=pts[1].clone().sub(origin).normalize(),w=normal.clone().cross(u).normalize();
  return {origin,normal,u,w,project:p=>{const q=v(p).sub(origin);return [q.dot(u),q.dot(w)];},unproject:p=>origin.clone().addScaledVector(u,p[0]).addScaledVector(w,p[1]).toArray()};
}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area=loop=>loop.reduce((sum,p,i)=>sum+p[0]*loop[(i+1)%loop.length][1]-p[1]*loop[(i+1)%loop.length][0],0)/2;
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<EPS;
function on(a,b,p){return Math.abs(cross(a,b,p))<EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS;}
function intersects(a,b,c,d){return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);}
function simple(loop){
  if(loop.length<3||Math.abs(area(loop))<1e-8)return false;
  for(let i=0;i<loop.length;i++){
    const a=loop[i],b=loop[(i+1)%loop.length];if(near(a,b))return false;
    for(let j=i+2;j<loop.length;j++){if(!i&&j===loop.length-1)continue;if(intersects(a,b,loop[j],loop[(j+1)%loop.length]))return false;}
  }return true;
}
function inside(p,loop){
  let yes=false;for(let i=0,j=loop.length-1;i<loop.length;j=i++){
    const a=loop[i],b=loop[j];if(on(a,b,p))return false;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;
  }return yes;
}
function loopsCross(a,b){return a.some((p,i)=>b.some((q,j)=>intersects(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));}
export function normalizeDirectMesh(raw){
  if(!Array.isArray(raw?.vertices)||!Array.isArray(raw?.faces)||raw.vertices.length>directLimits.vertices||raw.faces.length>directLimits.faces)return null;
  if(!raw.vertices.every(p=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=directLimits.extent)))return null;
  const data={vertices:raw.vertices.map(p=>p.slice()),faces:[]};
  const validLoop=l=>Array.isArray(l)&&l.length>=3&&l.length<=directLimits.loop&&new Set(l).size===l.length&&l.every(i=>Number.isInteger(i)&&i>=0&&i<data.vertices.length);
  try{
    for(const f of raw.faces){
      if(!validLoop(f?.outer)||!Array.isArray(f.holes??[])||(f.holes??[]).length>32||!(f.holes??[]).every(validLoop))return null;
      const face={outer:f.outer.slice(),holes:(f.holes??[]).map(l=>l.slice())};
      const basis=faceBasis(data,face),loops=[face.outer,...face.holes];
      if(loops.flat().some(i=>Math.abs(v(data.vertices[i]).sub(basis.origin).dot(basis.normal))>1e-4))return null;
      const projected=loops.map(l=>l.map(i=>basis.project(data.vertices[i])));
      if(!projected.every(simple))return null;
      for(let i=1;i<projected.length;i++){
        const hole=projected[i],outer=projected[0];
        if(!hole.every(p=>inside(p,outer))||loopsCross(hole,outer))return null;
        for(let j=1;j<i;j++)if(loopsCross(hole,projected[j])||inside(hole[0],projected[j])||inside(projected[j][0],hole))return null;
        if(area(hole)>0)face.holes[i-1].reverse();
      }
      data.faces.push(face);
    }
  }catch{return null;}
  return data;
}
function checked(data){const clean=normalizeDirectMesh(data);if(!clean)throw Error('Géométrie invalide, contour croisé ou limite atteinte.');return clean;}
function appendVertices(data,points){return points.map(p=>data.vertices.push(p.slice())-1);}
function compact(data){const ids=[...new Set(data.faces.flatMap(f=>[...f.outer,...f.holes.flat()]))],map=new Map(ids.map((id,i)=>[id,i]));return {vertices:ids.map(id=>data.vertices[id]),faces:data.faces.map(f=>({outer:f.outer.map(i=>map.get(i)),holes:f.holes.map(l=>l.map(i=>map.get(i)))}))};}
export function addDirectFace(source,points,parent=-1,desiredNormal=null){
  const data=copy(source),outer=appendVertices(data,points),face={outer,holes:[]};
  if(parent>=0){
    const base=data.faces[parent];if(!base)throw Error('Face introuvable.');
    const basis=faceBasis(data,base);
    if(faceBasis(data,face).normal.dot(basis.normal)<0)outer.reverse();
    base.holes.push(outer.slice().reverse());
  }else if(desiredNormal&&faceBasis(data,face).normal.dot(v(desiredNormal))<0)outer.reverse();
  data.faces.push(face);return checked(data);
}
export function extrudeDirectFace(source,index,distance){
  if(!Number.isFinite(distance)||Math.abs(distance)<.0001)throw Error('Distance trop petite.');
  const data=copy(source),face=data.faces[index];if(!face)throw Error('Sélectionne une face.');
  const n=faceBasis(data,face).normal,loops=[face.outer,...face.holes];
  const loopVerts=new Set(loops.flat());
  const neighbors=data.faces.map((f,i)=>i!==index&&[f.outer,...f.holes].some(l=>l.some(id=>loopVerts.has(id)))?i:-1).filter(i=>i>=0);
  const shared=neighbors.length>0;
  if(shared){
    const neighborNormals=neighbors.map(i=>faceBasis(data,data.faces[i]).normal);
    if(neighborNormals.every(m=>Math.abs(m.dot(n))<1e-5)){
      const slid=copy(data);
      for(const id of loopVerts)slid.vertices[id]=v(slid.vertices[id]).addScaledVector(n,distance).toArray();
      let valid=true;
      for(let k=0;k<neighbors.length;k++){
        try{
          const nextNormal=faceBasis(slid,slid.faces[neighbors[k]]).normal;
          if(nextNormal.dot(neighborNormals[k])<.999){valid=false;break;}
        }catch{valid=false;break;}
      }
      if(valid){
        const clean=normalizeDirectMesh(compact(slid));
        if(clean)return clean;
      }
      throw Error('Extrusion bloquée par une face adjacente ou la limite.');
    }
  }
  if(!shared&&distance<0){for(const l of loops)l.reverse();n.negate();distance=-distance;}
  const mapped=new Map(loops.flat().map(id=>[id,data.vertices.push(v(data.vertices[id]).addScaledVector(n,distance).toArray())-1]));
  data.faces[index]={outer:face.outer.map(i=>mapped.get(i)),holes:face.holes.map(l=>l.map(i=>mapped.get(i)))};
  if(!shared)data.faces.push({outer:face.outer.slice().reverse(),holes:face.holes.map(l=>l.slice().reverse())});
  for(const loop of loops)for(let i=0;i<loop.length;i++){const a=loop[i],b=loop[(i+1)%loop.length];data.faces.push({outer:[a,b,mapped.get(b),mapped.get(a)],holes:[]});}
  return checked(compact(data));
}
// Split a simple face with a chord; split the matching edges of its neighbors too.
export function splitDirectFace(source,index,start,end){
  const data=copy(source),face=data.faces[index];
  if(!face||face.holes.length)throw Error('Le découpage par ligne nécessite une face sans trous.');
  const basis=faceBasis(data,face),polygon=face.outer.map(i=>basis.project(data.vertices[i]));
  const a=basis.project(start),b=basis.project(end);
  if(near(a,b)||!inside([(a[0]+b[0])/2,(a[1]+b[1])/2],polygon))throw Error('La ligne doit traverser l’intérieur de la face.');
  if(!polygon.some((p,i)=>on(p,polygon[(i+1)%polygon.length],a))||!polygon.some((p,i)=>on(p,polygon[(i+1)%polygon.length],b)))throw Error('Accroche les deux extrémités à des arêtes.');
  for(let i=0;i<polygon.length;i++){const p=polygon[i],q=polygon[(i+1)%polygon.length];if(intersects(a,b,p,q)&&!on(p,q,a)&&!on(p,q,b))throw Error('La ligne quitte la face.');}
  function insert(point){
    const f=data.faces[index],xy=basis.project(point);
    for(const id of f.outer)if(vecDistance(data.vertices[id],point)<EPS)return id;
    for(let i=0;i<f.outer.length;i++){
      const x=f.outer[i],y=f.outer[(i+1)%f.outer.length];
      if(!on(basis.project(data.vertices[x]),basis.project(data.vertices[y]),xy))continue;
      const id=data.vertices.push(point.slice())-1;
      for(const item of data.faces)for(const loop of [item.outer,...item.holes]){
        for(let j=0;j<loop.length;j++){const u=loop[j],w=loop[(j+1)%loop.length];if(u===x&&w===y||u===y&&w===x){loop.splice(j+1,0,id);break;}}
      }
      return id;
    }
    throw Error('Extrémité hors arête.');
  }
  const x=insert(start),y=insert(end),loop=face.outer,ix=loop.indexOf(x),iy=loop.indexOf(y);
  function walk(i,j){const out=[loop[i]];while(i!==j){i=(i+1)%loop.length;out.push(loop[i]);}return out;}
  const first=walk(ix,iy),second=walk(iy,ix);
  if(first.length<3||second.length<3)throw Error('La ligne suit déjà une arête.');
  data.faces[index]={outer:first,holes:[]};data.faces.push({outer:second,holes:[]});
  return checked(data);
}
const vecDistance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export function directCube(){
  let data=addDirectFace({vertices:[],faces:[]},[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,.5,-.5],[-.5,.5,-.5]],-1,[0,0,1]);
  return extrudeDirectFace(data,0,1);
}
export function insetDirectFace(source,index,distance){
  const face=source.faces[index];if(!face||!Number.isFinite(distance)||distance<=0)throw Error('Choisis une face et une distance positive.');
  const basis=faceBasis(source,face),loop=face.outer.map(i=>basis.project(source.vertices[i]));
  const shifted=loop.map((a,i)=>{const b=loop[(i+1)%loop.length],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);return [[a[0]-dy/length*distance,a[1]+dx/length*distance],[dx/length,dy/length]];});
  const points=shifted.map(([b,d],i)=>{const [a,c]=shifted[(i+shifted.length-1)%shifted.length],det=c[0]*d[1]-c[1]*d[0];
    if(Math.abs(det)<EPS){if(c[0]*d[0]+c[1]*d[1]>0)return basis.unproject(b);throw Error('Arêtes parallèles : simplifie le contour.');}
    const k=((b[0]-a[0])*d[1]-(b[1]-a[1])*d[0])/det;return basis.unproject([a[0]+k*c[0],a[1]+k*c[1]]);});
  return addDirectFace(source,points,index);
}
export function scaleDirectFace(source,index,factor){
  if(!Number.isFinite(factor)||factor<.05||factor>20)throw Error('Facteur entre 0,05 et 20.');
  const data=copy(source),face=data.faces[index];if(!face)throw Error('Sélectionne une face.');
  const center=face.outer.reduce((c,id)=>c.add(v(data.vertices[id])),new T.Vector3()).divideScalar(face.outer.length);
  for(const id of new Set([...face.outer,...face.holes.flat()]))data.vertices[id]=v(data.vertices[id]).sub(center).multiplyScalar(factor).add(center).toArray();
  return checked(data);
}
export function eraseDirectFace(source,index){const data=copy(source);data.faces.splice(index,1);return checked(compact(data));}
export function createDirectGeometry(data,only=-1){
  const pos=[],uv=[],triangleFaces=[];
  for(let k=0;k<data.faces.length;k++){
    if(only>=0&&only!==k)continue;
    const face=data.faces[k],basis=faceBasis(data,face);
    const loops=[face.outer,...face.holes],ids=loops.flat(),p=loops.map(l=>l.map(i=>new T.Vector2(...basis.project(data.vertices[i]))));
    const minX=Math.min(...p[0].map(v=>v.x)),maxX=Math.max(...p[0].map(v=>v.x)),minY=Math.min(...p[0].map(v=>v.y)),maxY=Math.max(...p[0].map(v=>v.y));
    const triangles=T.ShapeUtils.triangulateShape(p[0],p.slice(1));
    for(let tri of triangles){
      const a=v(data.vertices[ids[tri[0]]]),b=v(data.vertices[ids[tri[1]]]),c=v(data.vertices[ids[tri[2]]]);
      if(b.sub(a).cross(c.sub(a)).dot(basis.normal)<0)tri=[tri[0],tri[2],tri[1]];
      for(const i of tri){const point=data.vertices[ids[i]];pos.push(...point);const xy=basis.project(point);uv.push((xy[0]-minX)/Math.max(maxX-minX,EPS),(xy[1]-minY)/Math.max(maxY-minY,EPS));}
      triangleFaces.push(k);
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();g.userData.triangleFaces=triangleFaces;return g;
}
export function arcDirectPoints(a,b,c,segments=16){
  const d=2*(a[0]*(b[1]-c[1])+b[0]*(c[1]-a[1])+c[0]*(a[1]-b[1]));
  if(Math.abs(d)<EPS)throw Error('Trois points non alignés sont nécessaires.');
  const aa=a[0]**2+a[1]**2,bb=b[0]**2+b[1]**2,cc=c[0]**2+c[1]**2;
  const x=(aa*(b[1]-c[1])+bb*(c[1]-a[1])+cc*(a[1]-b[1]))/d,y=(aa*(c[0]-b[0])+bb*(a[0]-c[0])+cc*(b[0]-a[0]))/d;
  const ang=p=>Math.atan2(p[1]-y,p[0]-x),start=ang(a),mod=t=>(t%(2*Math.PI)+2*Math.PI)%(2*Math.PI),end=mod(ang(c)-start),middle=mod(ang(b)-start),sweep=middle<=end?end:end-2*Math.PI,r=Math.hypot(a[0]-x,a[1]-y);
  return Array.from({length:segments+1},(_,i)=>i===0?a.slice():i===segments?c.slice():[x+r*Math.cos(start+sweep*i/segments),y+r*Math.sin(start+sweep*i/segments)]);
}

function standaloneProfile(data,index){
  const face=data.faces[index];
  if(!face||face.holes.length||data.faces.some((f,i)=>i!==index&&[f.outer,...f.holes].flat().some(id=>face.outer.includes(id))))throw Error('Choisis une surface de profil indépendante, sans trou.');
  return face;
}
function ringSolid(source,index,rings,closed){
  const data=copy(source),face=data.faces[index];data.faces.splice(index,1);
  const ids=rings.map(r=>r.map(p=>{
    // Weld only within the generated solid, including points on a revolution axis.
    return data.vertices.push(p)-1;
  }));
  const weld=new Map();
  for(const ring of ids)for(let i=0;i<ring.length;i++){
    const id=ring[i],key=data.vertices[id].map(n=>Math.round(n*1e7)).join(':');
    if(weld.has(key))ring[i]=weld.get(key);else weld.set(key,id);
  }
  function emit(loop){
    loop=[...new Set(loop)];if(loop.length<3)return;
    const f={outer:loop,holes:[]};
    try{const b=faceBasis(data,f);if(loop.every(id=>Math.abs(v(data.vertices[id]).sub(b.origin).dot(b.normal))<1e-4)){data.faces.push(f);return;}}catch{}
    if(loop.length===4){emit([loop[0],loop[1],loop[2]]);emit([loop[0],loop[2],loop[3]]);}
  }
  for(let i=0;i<(closed?ids.length:ids.length-1);i++){
    const a=ids[i],b=ids[(i+1)%ids.length];
    for(let j=0;j<a.length;j++){const k=(j+1)%a.length;emit([a[j],a[k],b[k],b[j]]);}
  }
  if(!closed){emit(ids[0].slice().reverse());emit(ids.at(-1));}
  const result=checked(compact(data));
  // Orient the generated solid outward (independent of clockwise path/axis).
  const generated=result.faces.slice(source.faces.length-1);
  let volume=0;
  for(const f of generated){const a=v(result.vertices[f.outer[0]]);for(let i=1;i<f.outer.length-1;i++)volume+=a.dot(v(result.vertices[f.outer[i]]).cross(v(result.vertices[f.outer[i+1]])))/6;}
  if(volume<0)for(const f of generated)f.outer.reverse();
  return result;
}
export function revolveDirectFace(data,index,a,b,segments=32){
  const face=standaloneProfile(data,index),basis=faceBasis(data,face),origin=v(a),axis=v(b).sub(origin);
  if(axis.length()<.001||Math.abs(axis.clone().normalize().dot(basis.normal))>1e-4||Math.abs(origin.clone().sub(basis.origin).dot(basis.normal))>1e-4)throw Error('Trace un axe dans le plan du profil.');
  axis.normalize();const side=basis.normal.clone().cross(axis);
  const points=face.outer.map(id=>v(data.vertices[id]));
  const radii=points.map(p=>p.clone().sub(origin).dot(side));
  if(Math.min(...radii)<-1e-5&&Math.max(...radii)>1e-5)throw Error('Le profil ne doit pas traverser son axe.');
  const roomFaces=directLimits.faces-(data.faces.length-1),roomVerts=directLimits.vertices-data.vertices.length;
  const maxSeg=Math.min(48,Math.floor(roomFaces/Math.max(1,face.outer.length)),Math.floor(roomVerts/Math.max(1,face.outer.length)));
  if(maxSeg<8)throw Error('Limite de géométrie atteinte pour cette révolution.');
  segments=Math.max(8,Math.min(maxSeg,Math.round(segments)));
  const rings=Array.from({length:segments},(_,i)=>points.map(p=>p.clone().sub(origin).applyAxisAngle(axis,2*Math.PI*i/segments).add(origin).toArray()));
  return ringSolid(data,index,rings,true);
}
export function sweepDirectFace(data,index,path,smoothPath=true){
  const face=standaloneProfile(data,index),basis=faceBasis(data,face);
  if(path.length<2||path.length>32)throw Error('Trace un trajet de 2 à 32 points.');
  const points=path.map(v);if(points.some((p,i)=>i&&p.distanceTo(points[i-1])<.001))throw Error('Points du trajet trop proches.');
  const center=face.outer.reduce((p,id)=>p.add(v(data.vertices[id])),new T.Vector3()).divideScalar(face.outer.length);
  const curve=new T.CatmullRomCurve3(points,false,'centripetal');
  const roomFaces=directLimits.faces-(data.faces.length-1)-2,roomVerts=directLimits.vertices-data.vertices.length;
  const maxSteps=Math.max(1,Math.min(40,(points.length-1)*6,Math.floor(roomFaces/Math.max(1,face.outer.length*2)),Math.floor(roomVerts/Math.max(1,face.outer.length))-1));
  const samples=smoothPath&&points.length>2?curve.getSpacedPoints(maxSteps):points;
  let normal=basis.normal.clone(),q=new T.Quaternion(),rings=[];
  for(let i=0;i<samples.length;i++){
    const tangent=samples[Math.min(i+1,samples.length-1)].clone().sub(samples[Math.max(0,i-1)]);
    if(tangent.lengthSq()<EPS*EPS)tangent.copy(normal);else tangent.normalize();
    q.premultiply(new T.Quaternion().setFromUnitVectors(normal,tangent));normal=tangent;
    rings.push(face.outer.map(id=>v(data.vertices[id]).sub(center).applyQuaternion(q).add(samples[i]).toArray()));
  }
  return ringSolid(data,index,rings,false);
}

export function insertDirectEdgePoint(source,faceIndex,point){
  const data=copy(source),f=data.faces[faceIndex];if(!f)throw Error('Sélectionne une arête.');
  const p=v(point);
  for(const loop of [f.outer,...f.holes])for(let i=0;i<loop.length;i++){
    const a=loop[i],b=loop[(i+1)%loop.length],start=v(data.vertices[a]),delta=v(data.vertices[b]).sub(start);
    const t=p.clone().sub(start).dot(delta)/delta.lengthSq();
    if(t<=.001||t>=.999||start.clone().addScaledVector(delta,t).distanceTo(p)>1e-4)continue;
    const id=data.vertices.push(start.addScaledVector(delta,t).toArray())-1;
    for(const face of data.faces)for(const l of [face.outer,...face.holes])for(let j=0;j<l.length;j++){
      const x=l[j],y=l[(j+1)%l.length];if(x===a&&y===b||x===b&&y===a){l.splice(j+1,0,id);break;}
    }
    return checked(data);
  }
  throw Error('Vise un point intérieur sur une arête.');
}

export function flipDirectFace(source,index){
  const data=copy(source),f=data.faces[index];
  if(!f)throw Error('Sélectionne une face à inverser.');
  f.outer.reverse();
  for(const h of f.holes)h.reverse();
  return checked(data);
}

export function moveDirectVertex(source,vertexIndex,nextPoint){
  const data=copy(source);
  if(!Number.isInteger(vertexIndex)||!data.vertices[vertexIndex])throw Error('Sommet invalide.');
  if(!Array.isArray(nextPoint)||nextPoint.length!==3||!nextPoint.every(n=>Number.isFinite(n)&&Math.abs(n)<=directLimits.extent))
    throw Error('Position hors limites.');
  data.vertices[vertexIndex]=nextPoint.slice();
  return checked(data);
}

export function weldDirectVertices(source,tolerance=.004){
  const data=copy(source),tol=Math.max(1e-5,Math.min(.25,Number(tolerance)||.004));
  const map=new Array(data.vertices.length).fill(-1);
  const verts=[];
  for(let i=0;i<data.vertices.length;i++){
    const p=v(data.vertices[i]);
    let found=-1;
    for(let j=0;j<verts.length;j++){
      if(v(verts[j]).distanceTo(p)<=tol){found=j;break;}
    }
    if(found>=0)map[i]=found;
    else map[i]=verts.push(data.vertices[i].slice())-1;
  }
  const cleanLoop=loop=>{
    const out=[];
    for(const id of loop){
      const m=map[id];
      if(!out.length||out.at(-1)!==m)out.push(m);
    }
    if(out.length>1&&out[0]===out.at(-1))out.pop();
    return new Set(out).size===out.length&&out.length>=3?out:null;
  };
  const faces=[];
  for(const f of data.faces){
    const outer=cleanLoop(f.outer);
    if(!outer)continue;
    const holes=f.holes.map(cleanLoop).filter(Boolean);
    faces.push({outer,holes});
  }
  return checked(compact({vertices:verts,faces}));
}

export function bevelDirectFace(source,index,amount=.04){
  const dist=Math.max(.005,Math.min(1,Number(amount)||.04));
  const inMesh=insetDirectFace(source,index,dist);
  return extrudeDirectFace(inMesh,inMesh.faces.length-1,dist*.8);
}

export function arrayDirectMesh(source,count=3,step=[.6,0,0]){
  const data=copy(source);
  const n=Math.max(2,Math.min(12,Math.round(Number(count)||3)));
  const dx=Number(step?.[0])||0,dy=Number(step?.[1])||0,dz=Number(step?.[2])||0;
  if(Math.hypot(dx,dy,dz)<1e-4)throw Error('Décalage de répétition nul.');
  const baseVerts=data.vertices.slice();
  const baseFaces=data.faces.slice();
  if(baseVerts.length*n>directLimits.vertices||baseFaces.length*n>directLimits.faces)
    throw Error('Limite de sommets ou de faces atteinte.');
  for(let k=1;k<n;k++){
    const offset=data.vertices.length;
    for(const p of baseVerts)data.vertices.push([p[0]+dx*k,p[1]+dy*k,p[2]+dz*k]);
    for(const f of baseFaces)data.faces.push({
      outer:f.outer.map(id=>id+offset),
      holes:f.holes.map(h=>h.map(id=>id+offset)),
    });
  }
  return checked(data);
}

export function mirrorDirectMesh(source,axis='x'){
  const data=copy(source);
  const ax=axis==='z'?2:axis==='y'?1:0;
  const baseVerts=data.vertices.slice();
  const baseFaces=data.faces.slice();
  if(baseVerts.length*2>directLimits.vertices||baseFaces.length*2>directLimits.faces)
    throw Error('Limite de sommets ou de faces atteinte.');
  const offset=data.vertices.length;
  for(const p of baseVerts){
    const copyPt=p.slice();
    copyPt[ax]=-copyPt[ax];
    data.vertices.push(copyPt);
  }
  for(const f of baseFaces){
    data.faces.push({
      outer:f.outer.map(id=>id+offset).reverse(),
      holes:f.holes.map(h=>h.map(id=>id+offset).reverse()),
    });
  }
  return checked(weldDirectVertices(data,.002));
}
