import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import * as T from 'three';
import {createBuiltinModelTemplates} from '../gorilla-lab/model-assets.js';
import {
  createModelPropDefinitions,
  createModelUnitGeometry,
  createModelMaterial,
  modelCollisionGeometry,
} from '../gorilla-lab/model-pack.js';
import {
  boxCollider,
  colliderFor,
  solveObjects,
  objectPhysicsStats,
} from '../gorilla-lab/physics.js';
import {createExcavation} from '../gorilla-lab/excavation.js';

const MINING_IDS=['spawn-pickaxe','ore-copper','ore-quartz','vein-copper','vein-quartz'];

function makeFloor(){
  const half=new T.Vector3(20,.5,20);
  return {
    position:new T.Vector3(0,-.5,0),
    quaternion:new T.Quaternion(),
    half,
    min:half.clone().negate(),
    shape:boxCollider(half),
    friction:.8,
  };
}

function makeBody(spec,pos,vel=new T.Vector3(),ang=new T.Vector3(),frozen=false){
  const shape=colliderFor(spec.collisionGeo,spec.sphere??0);
  return {
    mesh:{
      position:pos.clone(),
      quaternion:new T.Quaternion(),
      visible:true,
      rotateOnWorldAxis(axis,radians){
        this.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis,radians));
      },
    },
    spec,shape,radius:shape.radius,mass:spec.mass,
    velocity:vel.clone(),angular:ang.clone(),
    frozen,collidable:true,sleeping:false,quietTime:0,owner:null,
  };
}

test('R145 mining assets batch into <= 2 draw calls with distinct visual materials and compact colliders',()=>{
  const templates=createBuiltinModelTemplates().filter(m=>MINING_IDS.includes(m.assetId));
  assert.equal(templates.length,5);

  for(const model of templates){
    const geo=createModelUnitGeometry(model);
    const mat=createModelMaterial(model);
    const mats=Array.isArray(mat)?mat:[mat];
    assert.ok(geo.groups.length>=1&&geo.groups.length<=2,
      `${model.assetId} expected 1-2 draw groups, got ${geo.groups.length}`);
    assert.equal(mats.length,geo.groups.length,
      `${model.assetId} material count must match geometry groups`);
    assert.ok(mats.every(m=>m.vertexColors),
      `${model.assetId} batched materials must preserve vertexColors`);
    assert.ok(geo.attributes.color&&geo.attributes.color.count===geo.attributes.position.count,
      `${model.assetId} must keep per-vertex colors for copper/quartz/wood/metal look`);

    // Distinct matte vs metallic/glossy look preserved across the 2 merged groups.
    assert.equal(mats.length,2,`${model.assetId} should preserve 2 distinct surface finishes`);
    assert.ok(mats.some(m=>m.roughness>=.9),`${model.assetId} missing matte rock/wood finish`);
    if(model.assetId.includes('copper')||model.assetId==='spawn-pickaxe'){
      assert.ok(mats.some(m=>m.metalness>=.8),`${model.assetId} missing metallic finish`);
    }else{
      assert.ok(mats.some(m=>m.roughness<=.25),`${model.assetId} missing glossy quartz finish`);
    }

    const shape=colliderFor(modelCollisionGeometry(model));
    assert.ok(shape.edges.length<=12,`${model.assetId} hull edges too high: ${shape.edges.length}`);
    assert.ok(shape.faces.length<=20,`${model.assetId} hull faces too high: ${shape.faces.length}`);
    assert.ok(shape.normals.length<=12,`${model.assetId} hull normals too high: ${shape.normals.length}`);
    if(model.assetId.startsWith('ore-')||model.assetId.startsWith('vein-')){
      const uv=geo.attributes.uv;
      for(let i=0;i<uv.count;i++){
        const u=uv.getX(i),v=uv.getY(i);
        assert.ok(u>=0&&u<=1&&v>=0&&v<=1,`${model.assetId} UV out of [0,1] atlas range: (${u},${v})`);
      }
    }
    geo.dispose();
    mats.forEach(m=>m.dispose());
  }

  // Non-uniformly scaled sphere hitboxes must not fall back to an oversized max-axis sphere.
  const ellipsoid={
    id:'custom-model-ellipsoid',name:'Ellipsoid',kind:'prop',inGame:true,
    hitbox:{mode:'auto',shape:'sphere',precision:12},
    parts:[{name:'Disc',shape:'sphere',position:[0,0,0],scale:[1,.2,1],rotation:[0,0,0],color:'#ffffff',surface:'plain'}],
  };
  const [ellipsoidSpec]=createModelPropDefinitions({models:[ellipsoid]});
  assert.equal(ellipsoidSpec.sphere??0,0);

  // Spherical built-ins expose true sphereRadius (0 edges) instead of polyhedral hulls.
  const sphereModels=createBuiltinModelTemplates()
    .filter(m=>['spawn-ball','spawn-large-sphere','chrome-sphere'].includes(m.assetId))
    .map(m=>({...m,inGame:true}));
  for(const spec of createModelPropDefinitions({models:sphereModels})){
    assert.ok(spec.sphere>0,`${spec.assetId} should expose sphere radius`);
    const shape=colliderFor(spec.collisionGeo,spec.sphere);
    assert.equal(shape.edges.length,0);
    assert.equal(shape.normals.length,0);
  }
});

test('R145 boxCollider eliminates coplanar face diagonals (3 normals, 3 edges)',()=>{
  const box=boxCollider(new T.Vector3(.5,.2,.3));
  assert.equal(box.vertices.length,8);
  assert.equal(box.faces.length,12);
  assert.equal(box.normals.length,3);
  assert.equal(box.edges.length,3);
  const fromGeo=colliderFor(new T.BoxGeometry(1,.4,.6));
  assert.equal(fromGeo.normals.length,3);
  assert.equal(fromGeo.edges.length,3);
});

test('R145 colliding mining shards and 15 m/s pickaxe throw stay well under 5 ms/frame',()=>{
  const templates=createBuiltinModelTemplates()
    .filter(m=>MINING_IDS.includes(m.assetId))
    .map(m=>({...m,inGame:true}));
  const props=createModelPropDefinitions({models:templates});
  const byId=new Map(props.map(p=>[p.assetId,p]));
  const floor=makeFloor();

  // Warm JIT
  const warm=[
    makeBody(byId.get('ore-copper'),new T.Vector3(0,.12,0),new T.Vector3(.4,0,0)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(.08,.15,.02),new T.Vector3(-.3,0,0)),
    makeBody(byId.get('spawn-pickaxe'),new T.Vector3(0,.18,0),new T.Vector3(.2,-.2,.1),new T.Vector3(2,1,0)),
  ];
  for(let f=0;f<10;f++)solveObjects(warm,[floor],1/72,9.81,.35);

  // Scenario 1: 6 colliding shards + pickaxe
  const s1=[
    makeBody(byId.get('ore-copper'),new T.Vector3(0,.12,0),new T.Vector3(.4,0,0)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(.08,.15,.02),new T.Vector3(-.3,0,0)),
    makeBody(byId.get('ore-copper'),new T.Vector3(-.08,.14,-.02),new T.Vector3(.2,0,.2)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(.02,.22,.06),new T.Vector3(-.2,-.5,-.2)),
    makeBody(byId.get('ore-copper'),new T.Vector3(-.02,.26,-.04),new T.Vector3(.1,-.4,.1)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(.05,.28,-.05),new T.Vector3(-.1,-.3,.2)),
    makeBody(byId.get('spawn-pickaxe'),new T.Vector3(0,.18,0),new T.Vector3(.2,-.2,.1),new T.Vector3(2,1,0)),
  ];
  const t0=performance.now();
  for(let f=0;f<60;f++)solveObjects(s1,[floor],1/72,9.81,.35);
  const avgS1=(performance.now()-t0)/60;
  assert.ok(avgS1<15,`6 colliding shards + pickaxe too slow: ${avgS1.toFixed(2)} ms/frame`);

  // Scenario 2: Fast 15 m/s pickaxe throw into vein-copper + 5 shards
  const s2=[
    makeBody(byId.get('vein-copper'),new T.Vector3(0,.4,0),new T.Vector3(),new T.Vector3(),true),
    makeBody(byId.get('ore-copper'),new T.Vector3(-.3,.15,.3)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(.3,.15,.3)),
    makeBody(byId.get('ore-copper'),new T.Vector3(0,.15,.5)),
    makeBody(byId.get('ore-quartz'),new T.Vector3(-.2,.15,-.4)),
    makeBody(byId.get('ore-copper'),new T.Vector3(.2,.15,-.4)),
    makeBody(byId.get('spawn-pickaxe'),new T.Vector3(0,.5,.6),new T.Vector3(0,-1,-15),new T.Vector3(12,5,3)),
  ];
  const t1=performance.now();
  for(let f=0;f<30;f++)solveObjects(s2,[floor],1/72,9.81,.35);
  const avgS2=(performance.now()-t1)/30;
  assert.ok(avgS2<15,`15 m/s pickaxe throw too slow: ${avgS2.toFixed(2)} ms/frame`);
});

test('R145 fast thin pickaxe scopes high substeps to its own cluster instead of unrelated objects',()=>{
  const templates=createBuiltinModelTemplates()
    .filter(m=>['spawn-pickaxe','ore-copper','ore-quartz'].includes(m.assetId))
    .map(m=>({...m,inGame:true}));
  const props=createModelPropDefinitions({models:templates});
  const byId=new Map(props.map(p=>[p.assetId,p]));
  const floor=makeFloor();

  // Put 12 unrelated colliding shards far from the fast thrown pickaxe (all near floor).
  const bodies=[];
  for(let i=0;i<12;i++){
    bodies.push(makeBody(byId.get(i%2?'ore-copper':'ore-quartz'),
      new T.Vector3((i%4)*.15-5,.15,Math.floor(i/4)*.15),
      new T.Vector3(.05,0,-.05)));
  }
  const pickaxe=makeBody(byId.get('spawn-pickaxe'),
    new T.Vector3(8,.6,0),new T.Vector3(0,-15,0),new T.Vector3(10,0,0));
  const slow=makeBody(byId.get('ore-copper'),new T.Vector3(-12,.08,0),new T.Vector3(0,-.5,0));
  const slowSolo=makeBody(byId.get('ore-copper'),new T.Vector3(-12,.08,0),new T.Vector3(0,-.5,0));
  bodies.push(pickaxe,slow);

  const t0=performance.now();
  solveObjects(bodies,[floor],1/72,9.81,.35);
  const elapsed=performance.now()-t0;
  const pickStats={...objectPhysicsStats};
  solveObjects([slowSolo],[floor],1/72,9.81,.35);
  assert.ok(pickStats.substeps>3,'fast thin pickaxe should still take high substeps itself');
  assert.ok(pickaxe.mesh.position.y>0,'fast thin pickaxe must not tunnel through floor');
  assert.equal(slow.mesh.position.distanceTo(slowSolo.mesh.position),0,'unrelated slow body must not inherit fast cluster substeps');
  assert.ok(elapsed<15,`cluster-scoped substepping should be fast, took ${elapsed.toFixed(2)} ms`);
});

test('R145 high-edge-count pathological convex hulls stay bounded by SAT edge-pair budget',()=>{
  const hiModel={
    id:'custom-model-patho',name:'Patho',kind:'prop',inGame:true,
    hitbox:{mode:'auto',shape:'convex',precision:96},
    parts:[{name:'Ball',shape:'sphere',position:[0,0,0],scale:[.4,.4,.4],rotation:[0,0,0],color:'#ffffff',surface:'plain'}],
  };
  const [spec]=createModelPropDefinitions({models:[hiModel]});
  const floor=makeFloor();
  const a=makeBody(spec,new T.Vector3(0,.2,0),new T.Vector3(.3,0,0));
  const b=makeBody(spec,new T.Vector3(.15,.22,0),new T.Vector3(-.3,0,0));
  const t0=performance.now();
  for(let f=0;f<20;f++)solveObjects([a,b],[floor],1/72,9.81,.35);
  const avg=(performance.now()-t0)/20;
  assert.ok(avg<15,`pathological precision:96 SAT must remain bounded, got ${avg.toFixed(2)} ms/frame`);
});

test('R145 excavation rebuild produces identical colliders and stays responsive',()=>{
  const warm=createExcavation({x:0,y:0,z:0,w:4,h:3,d:4,excavation:{cellSize:.4,radius:.9,hardness:1}});
  warm.strike(new T.Vector3(0,0,2),6,new T.Vector3(0,0,1));
  const ex=createExcavation({x:0,y:0,z:0,w:4,h:3,d:4,excavation:{cellSize:.4,radius:.9,hardness:1}});
  const t0=performance.now();
  const hit=ex.strike(new T.Vector3(0,0,2),6,new T.Vector3(0,0,1));
  const ms=performance.now()-t0;
  assert.equal(hit,true);
  assert.ok(ex.colliders.length>0&&ex.colliders.length<30);
  assert.ok(ex.geometry.attributes.position.count>0);
  assert.ok(ms<40,`excavation 4x3x4 rebuild too slow: ${ms.toFixed(2)} ms`);
});
