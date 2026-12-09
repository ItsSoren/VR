import test from 'node:test';
import assert from 'node:assert/strict';
import {addDirectFace,extrudeDirectFace,insetDirectFace,scaleDirectFace,eraseDirectFace,normalizeDirectMesh,createDirectGeometry,faceBasis,arcDirectPoints,splitDirectFace,directCube} from '../gorilla-lab/direct-mesh.js';
import {normalizeSketch,createSketchGeometry,validateSketch,startingSketch} from '../gorilla-lab/custom-shape.js';
const empty=()=>({vertices:[],faces:[]});
const square=()=>addDirectFace(empty(),[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],-1,[0,0,1]);
const solid=()=>extrudeDirectFace(square(),0,1);
function volume(data){
 const g=createDirectGeometry(data),a=g.attributes.position.array;let n=0;
 for(let i=0;i<a.length;i+=9)n+=(a[i]*(a[i+4]*a[i+8]-a[i+5]*a[i+7])+a[i+1]*(a[i+5]*a[i+6]-a[i+3]*a[i+8])+a[i+2]*(a[i+3]*a[i+7]-a[i+4]*a[i+6]))/6;
 g.dispose();return n;
}
function manifold(data){
 const m=new Map();for(const f of data.faces)for(const l of [f.outer,...f.holes])for(let i=0;i<l.length;i++){const a=l[i],b=l[(i+1)%l.length],k=[Math.min(a,b),Math.max(a,b)].join(':');m.set(k,(m.get(k)??0)+(a<b?1:-1));}
 return [...m.values()].every(x=>x===0);
}
test('a rectangle becomes a planar face, then a closed solid',()=>{
 const f=square();assert.equal(f.faces.length,1);const s=solid();assert.equal(s.faces.length,6);assert.equal(s.vertices.length,8);assert.ok(manifold(s));assert.ok(Math.abs(volume(s)-1)<1e-6);
});
test('negative extrusion from standalone profile is outward oriented',()=>{
 const s=extrudeDirectFace(square(),0,-.5);assert.ok(manifold(s));assert.ok(Math.abs(volume(s)-.5)<1e-6);
});
test('draw on a face, extrude the inner patch, preserve the ring and connected topology',()=>{
 const s=solid(),p=addDirectFace(s,[[.2,.2,1],[.8,.2,1],[.8,.8,1],[.2,.8,1]],0);
 assert.equal(p.faces[0].holes.length,1);assert.ok(manifold(p));const result=extrudeDirectFace(p,p.faces.length-1,.5);
 assert.ok(manifold(result));assert.ok(Math.abs(volume(result)-1.18)<1e-6);
});
test('negative push on an inset makes a recessed pocket, not a separate overlapping block',()=>{
 const s=insetDirectFace(solid(),0,.2),r=extrudeDirectFace(s,s.faces.length-1,-.3);
 assert.ok(manifold(r));assert.ok(Math.abs(volume(r)-.892)<1e-6);
});
test('a side face can receive a sketch and further protrusion',()=>{
 const s=solid(),b=faceBasis(s,s.faces[2]),p=addDirectFace(s,[[.2,.2],[.6,.2],[.6,.6],[.2,.6]].map(b.unproject),2);
 const r=extrudeDirectFace(p,p.faces.length-1,.2);assert.ok(manifold(r));assert.ok(Math.abs(volume(r)-1.032)<1e-6);
});
test('scale a cap while preserving joined walls',()=>{
 const r=scaleDirectFace(solid(),0,.5);assert.ok(manifold(r));assert.ok(Math.abs(volume(r)-7/12)<1e-6);
});
test('concave profile triangulation and extrusion',()=>{
 const s=addDirectFace(empty(),[[0,0,0],[2,0,0],[2,1,0],[1,1,0],[1,2,0],[0,2,0]],-1,[0,0,1]);
 const r=extrudeDirectFace(s,0,.3);assert.ok(manifold(r));assert.ok(Math.abs(volume(r)-.9)<1e-6);
});
test('reject boundary intersections and self intersecting contours',()=>{
 assert.throws(()=>addDirectFace(solid(),[[0,.2,1],[.8,.2,1],[.8,.8,1],[0,.8,1]],0));
 assert.throws(()=>addDirectFace(empty(),[[0,0,0],[1,1,0],[0,1,0],[1,0,0]]));
});
test('erase face and keep serializable topology',()=>{
 const r=eraseDirectFace(solid(),0);assert.equal(r.faces.length,5);assert.deepEqual(normalizeDirectMesh(JSON.parse(JSON.stringify(r))),r);
});
test('round trip through the existing sketch geometry format; historical profile unchanged',()=>{
 const profile={mode:'mesh',mesh:solid()};const normalized=normalizeSketch(profile);assert.deepEqual(normalized,profile);assert.equal(validateSketch(normalized),null);
 const g=createSketchGeometry(normalized);assert.equal(g.attributes.position.count,36);assert.ok(g.attributes.uv.array.every(v=>v>=0&&v<=1));g.dispose();
 const old=startingSketch();assert.equal(old.mode,'extrude');assert.ok(createSketchGeometry(old).attributes.position.count>0);
});
test('three point arc includes endpoints and follows requested side',()=>{
 const p=arcDirectPoints([1,0],[0,1],[-1,0]);assert.deepEqual(p[0],[1,0]);assert.deepEqual(p.at(-1),[-1,0]);assert.ok(Math.abs(p[8][1]-1)<1e-6);assert.throws(()=>arcDirectPoints([0,0],[1,0],[2,0]));
});
test('split a cube face between edge midpoints, then pull only one half',()=>{
 const c=solid(),s=splitDirectFace(c,0,[.5,0,1],[.5,1,1]);assert.equal(s.faces.length,7);assert.ok(manifold(s));
 const r=extrudeDirectFace(s,s.faces.length-1,.4);assert.ok(manifold(r));assert.ok(Math.abs(volume(r)-1.2)<1e-6);
});
test('unit cube can be converted without changing size or volume',()=>{const c=directCube();assert.ok(manifold(c));assert.ok(Math.abs(volume(c)-1)<1e-6);assert.ok(c.vertices.every(p=>p.every(n=>Math.abs(n)===.5)));});
