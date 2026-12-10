import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {parseMap,exampleMap} from '../gorilla-lab/map-format.js';
import {archGeometry,archBoxSpecs,decorPrimitiveGeometry,tiledBox,applyWorldUVs} from '../gorilla-lab/texture-geometry.js';
import {swimStickDirection} from '../gorilla-lab/swim-stroke.js';
import {poolRoom} from '../gorilla-lab/pool-room.js';
import {generatorPresets,generateDecor} from '../gorilla-lab/decor-generator.js';
import {waterReflectionProfile} from '../gorilla-lab/water-reflection.js';

test('arch primitive serializes cleanly and builds pass-through colliders',()=>{
  const map=exampleMap();
  map.pieces[0].primitive='arch';
  assert.equal(parseMap(JSON.stringify(map)).pieces[0].primitive,'arch');

  const geo=decorPrimitiveGeometry('arch');
  assert.ok(geo.attributes.position.count>60);
  geo.dispose();

  const custom=archGeometry(4,5,1.2);
  assert.ok(custom.attributes.uv.count===custom.attributes.position.count);
  custom.dispose();

  const boxes=archBoxSpecs(4,5,1.2);
  assert.equal(boxes.length,3);
  assert.ok(boxes[0].x<0&&boxes[1].x>0);
  assert.ok(boxes[2].y>0);
});

test('worldUv aligns tile coordinates seamlessly across adjacent offset pieces',()=>{
  const a={x:0,y:1,z:0,w:4,h:2,d:1,pitch:0,yaw:0,roll:0,worldUv:true};
  const b={x:3.5,y:1,z:0,w:3,h:2,d:1,pitch:0,yaw:0,roll:0,worldUv:true};
  const ga=applyWorldUVs(tiledBox(a.w,a.h,a.d),a);
  const gb=applyWorldUVs(tiledBox(b.w,b.h,b.d),b);
  // Find vertices at shared world point (x=2, y=2, z=0.5) on front (+Z) face
  const findUV=(g,p,tx,ty,tz)=>{
    const pos=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
    for(let i=0;i<pos.count;i++){
      if(n.getZ(i)>.9&&Math.abs(pos.getX(i)+p.x-tx)<1e-4&&Math.abs(pos.getY(i)+p.y-ty)<1e-4&&Math.abs(pos.getZ(i)+p.z-tz)<1e-4)
        return [uv.getX(i),uv.getY(i)];
    }
    return null;
  };
  const uva=findUV(ga,a,2,2,.5),uvb=findUV(gb,b,2,2,.5);
  assert.ok(uva&&uvb);
  assert.ok(Math.abs(uva[0]-uvb[0])<1e-5&&Math.abs(uva[1]-uvb[1])<1e-5);
  ga.dispose();gb.dispose();
});

test('desktop forward swim input aligns with 3D gaze pitch',()=>{
  const up=swimStickDirection(new Vector3(),0,-1,0,Math.sin(Math.PI/4));
  assert.ok(up.y>0.6&&up.z<-0.6);
  const down=swimStickDirection(new Vector3(),0,-1,0,Math.sin(-Math.PI/4));
  assert.ok(down.y<-0.6&&down.z<-0.6);
});

test('realistic liminal pool room is watertight, anchored to floor, and passes map validation',()=>{
  const raw=poolRoom();
  const map=parseMap(raw);
  assert.equal(map.pieces.filter(p=>p.water).length,2);
  assert.ok(map.pieces.some(p=>p.primitive==='arch'));
  assert.ok(map.pieces.some(p=>p.worldUv===true));
  assert.ok(map.pieces.some(p=>p.normalMap));
  assert.ok(map.pieces.some(p=>p.surfaceMaterial?.clearcoat>0.5));
  assert.deepEqual(parseMap(JSON.stringify(map)),map);

  // Structural integrity: no floating walls, arches, columns, or pool-entry stairs above the pool floor
  const MAIN_FLOOR=-1.80, DEEP_FLOOR=-4.50;
  for(const p of map.pieces){
    if(!p.solid)continue;
    const bottom=p.y-p.h/2;
    if(p.primitive==='arch'||p.name.startsWith('Mur')||p.name.startsWith('Pilastre')||p.name.startsWith('Colonne')){
      const expectedFloor=p.z<-72.5?DEEP_FLOOR:MAIN_FLOOR;
      assert.ok(bottom<=expectedFloor+0.02,`${p.name} at z=${p.z} floats at bottom=${bottom} (expected <= ${expectedFloor})`);
    }
    if(p.name.startsWith('Marche ')){
      assert.ok(bottom<=MAIN_FLOOR+0.02,`${p.name} stair floats at bottom=${bottom}`);
    }
  }
  // Total navigable water basin area exceeds 20 000 m2 (>10x original)
  const totalWaterArea=map.pieces.filter(p=>p.water).reduce((sum,p)=>sum+p.w*p.d,0);
  assert.ok(totalWaterArea>=20000,`Expected >= 20000m2 Pool Room, got ${totalWaterArea}m2`);
  // No column overlaps any ceiling lamp
  const cols=map.pieces.filter(p=>p.name.startsWith('Colonne'));
  const lamps=map.pieces.filter(p=>p.lamp);
  for(const c of cols)for(const l of lamps){
    const dx=Math.abs(c.x-l.x),dz=Math.abs(c.z-l.z);
    assert.ok(dx>(c.w+l.w)/2||dz>(c.d+l.d)/2,`Column ${c.name} overlaps lamp ${l.name}`);
  }
  // No transverse arch (yaw=0) lands inside the open span of a perpendicular arch (yaw=90)
  const archesX=map.pieces.filter(p=>p.primitive==='arch'&&Math.abs(p.yaw%180)<1);
  const archesZ=map.pieces.filter(p=>p.primitive==='arch'&&Math.abs((Math.abs(p.yaw)%180)-90)<1);
  for(const ax of archesX)for(const az of archesZ){
    const axMinX=ax.x-ax.w/2,axMaxX=ax.x+ax.w/2;
    const touchesX=az.x+az.d/2>axMinX+0.01&&az.x-az.d/2<axMaxX-0.01;
    if(!touchesX)continue;
    const openHalf=az.w*.34;
    assert.ok(Math.abs(ax.z-az.z)>=openHalf,`${ax.name} at z=${ax.z} cuts into open span of ${az.name} at z=${az.z}`);
  }
  // Both water volumes share identical optical look so there is no artificial color seam
  const waters=map.pieces.filter(p=>p.water);
  assert.equal(waters[0].water.color,waters[1].water.color);
  assert.equal(waters[0].water.deep,waters[1].water.deep);
  assert.equal(waters[0].water.filter,waters[1].water.filter);
});

test('editor decor generator includes a Poolrooms arch maze preset with worldUv',()=>{
  const preset=generatorPresets.find(p=>p.name.includes('Poolrooms'));
  assert.ok(preset);
  const generated=generateDecor({recipe:preset,zone:{x:0,z:0,w:36,d:36,y:0,reserves:[]},seed:'pool-test'},256);
  assert.ok(generated.length>15);
  assert.ok(generated.some(p=>p.primitive==='arch'&&p.worldUv===true));
});

test('water reflection sharpness scales monotonically from quality 1/10 to 10/10',()=>{
  const profiles=Array.from({length:10},(_,i)=>waterReflectionProfile(i+1));
  assert.equal(profiles[3].width,320);
  assert.equal(profiles[9].width,960);
  for(let i=1;i<profiles.length;i++){
    assert.ok(profiles[i].width>profiles[i-1].width);
    assert.ok(profiles[i].blur<profiles[i-1].blur);
    assert.ok(profiles[i].interval<=profiles[i-1].interval);
  }
});
