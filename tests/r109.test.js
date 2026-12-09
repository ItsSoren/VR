import test from 'node:test';import assert from 'node:assert/strict';
import {addDirectFace,revolveDirectFace,sweepDirectFace,createDirectGeometry,insertDirectEdgePoint,extrudeDirectFace} from '../gorilla-lab/direct-mesh.js';
import {horizonFogWeight,fogPanorama} from '../gorilla-lab/sky-texture.js';
import * as T from 'three';
const profile=points=>addDirectFace({vertices:[],faces:[]},points);
function closed(d){const edges=new Map();for(const f of d.faces)for(const l of [f.outer,...f.holes])for(let i=0;i<l.length;i++){const a=l[i],b=l[(i+1)%l.length],k=[Math.min(a,b),Math.max(a,b)].join(':');const p=edges.get(k)??[0,0];p[a<b?0:1]++;edges.set(k,p);}return [...edges.values()].every(p=>p[0]===1&&p[1]===1);}
test('revolution profile touching axis creates a closed cylinder',()=>{const d=profile([[0,0,0],[1,0,0],[1,1,0],[0,1,0]]);const r=revolveDirectFace(d,0,[0,0,0],[0,1,0],24);assert.ok(closed(r));assert.ok(createDirectGeometry(r).attributes.position.count>0);});
test('off-axis revolution creates closed annular geometry',()=>{const d=profile([[.5,0,0],[1,0,0],[1,1,0],[.5,1,0]]);assert.ok(closed(revolveDirectFace(d,0,[0,0,0],[0,1,0],24)));});
test('curved sweep creates connected capped geometry',()=>{const d=profile([[-.1,-.1,0],[.1,-.1,0],[.1,.1,0],[-.1,.1,0]]);const r=sweepDirectFace(d,0,[[0,0,0],[0,0,1],[1,0,2]]);assert.ok(closed(r));});
test('horizon blends exactly to fog color and retains upper sky',()=>{assert.equal(horizonFogWeight(0),1);assert.equal(horizonFogWeight(-1),1);assert.equal(horizonFogWeight(1),0);const tex=new T.DataTexture(new Uint8Array(4*4*4).fill(255),4,4,T.RGBAFormat);const fog=fogPanorama(tex,'#a0b0c0');assert.deepEqual([...fog.image.data.slice(0,3)],[160,176,192]);assert.deepEqual([...fog.image.data.slice(-4,-1)],[255,255,255]);});
test('edge insertion shares the midpoint between adjacent faces',()=>{const d=extrudeDirectFace(profile([[0,0,0],[1,0,0],[1,1,0],[0,1,0]]),0,1);const r=insertDirectEdgePoint(d,0,[.5,0,1]);assert.ok(closed(r));assert.equal(r.vertices.length,d.vertices.length+1);});
