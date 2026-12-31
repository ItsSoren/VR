import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {terrainCollider,terrainGeometry,normalizeTerrain} from '../gorilla-lab/terrain-edit.js';
import {penetration,solve,palmContact,solveObjects,boxCollider} from '../gorilla-lab/physics.js';

const RATES=[45,72,90,120];

function make256Terrain(thickness=0){
  const terrain=normalizeTerrain({
    detail:256,seed:42,amplitude:8,frequency:.08,octaves:4,triangulation:'irregular',thickness,
  });
  const piece={x:0,y:0,z:0,w:256,d:256,yaw:0,terrain};
  return {piece,field:terrainCollider(piece,null)};
}

test('R146 256x256 single-sided terrain uses zero extra triangles',()=>{
  const {piece}=make256Terrain(0);
  const geo=terrainGeometry(piece);
  assert.equal(geo.index.count/3,256*256*2);
  geo.dispose();
});

test('R146 heightContact on thickness:0 never flips normal downward below the surface',()=>{
  const {field}=make256Terrain(0);
  const normal=new T.Vector3();
  for(const [x,z] of [[0,0],[12.3,-45.7],[-77.1,33.4],[102.5,-88.2]]){
    const h=field.height(x,z);
    for(const dy of [.1,.02,-.001,-.02,-.1,-.3,-2.0]){
      const depth=penetration(new T.Vector3(x,h+dy,z),.18,field,normal);
      assert.ok(depth>0,`expected upward recovery depth for dy=${dy} at (${x},${z}), got ${depth}`);
      assert.ok(normal.y>0,`normal must stay upward for dy=${dy} at (${x},${z}), got ${normal.toArray()}`);
    }
  }
  // Outside footprint still returns 0.
  assert.equal(penetration(new T.Vector3(200,0,0),.18,field,normal),0);
  assert.equal(penetration(new T.Vector3(0,0,-200),.18,field,normal),0);
});

test('R146 downward falls at 45/72/90/120 Hz never tunnel or flip normal on 256x256 single-sided terrain',()=>{
  const {field}=make256Terrain(0);
  const radius=.18;
  for(const hz of RATES){
    const dt=1/hz;
    for(const [x,z,startOffset,vy0] of [
      [10,-10,3.0,-15],
      [10,-10,.15,-22],
      [-55,28,-.05,-18],
      [42,61,-.5,-10],
    ]){
      const pos=new T.Vector3(x,field.height(x,z)+startOffset,z);
      const vel=new T.Vector3(0,vy0,0);
      for(let i=0;i<hz;i++){
        vel.y-=9.81*dt;
        pos.addScaledVector(vel,dt);
        const support={normal:new T.Vector3(),surface:null};
        solve(pos,radius,[field],vel,0,3,dt,support);
        const diff=pos.y-field.height(pos.x,pos.z);
        assert.ok(diff>=0,`@${hz}Hz tunneled (start=${startOffset}, vy0=${vy0}): diff=${diff.toFixed(4)}`);
        if(support.surface)assert.ok(support.normal.y>0,`@${hz}Hz downward support normal: ${support.normal.toArray()}`);
      }
      assert.ok(pos.y>=field.height(pos.x,pos.z)+radius-.02,`@${hz}Hz should settle on top surface`);
    }
  }
});

test('R146 fast palm slaps across irregular 256x256 terrain always resolve upward at 45/72/90/120 Hz',()=>{
  const {field}=make256Terrain(0);
  const rot=new T.Quaternion(),out=new T.Vector3(),hitNormal=new T.Vector3();
  const spots=[[0,0],[24.5,-17.2],[-63.8,44.1],[88.3,-9.7],[-12.4,-71.6]];
  for(const hz of RATES){
    const dt=1/hz;
    const stepY=12*dt;
    for(const [x,z] of spots){
      const h=field.height(x,z);
      // Downward slap from above surface
      const hit=palmContact(new T.Vector3(x,h+Math.max(.08,stepY*.6),z),
        new T.Vector3(x,h-Math.max(.12,stepY*.8),z),rot,[field],out,hitNormal);
      assert.equal(hit,field,`@${hz}Hz slap missed at (${x},${z})`);
      assert.ok(hitNormal.y>.25,`@${hz}Hz slap normal must point upward, got ${hitNormal.toArray()}`);
      assert.ok(out.y>field.height(out.x,out.z)-.02,`@${hz}Hz slap resolved under terrain`);

      // Palm starting slightly below surface moving further downward resolves upward
      const underHit=palmContact(new T.Vector3(x,h-.05,z),
        new T.Vector3(x,h-.30,z),rot,[field],out,hitNormal);
      assert.equal(underHit,field,`@${hz}Hz under-surface downward palm missed`);
      assert.ok(hitNormal.y>.25,`@${hz}Hz under-surface downward normal flipped: ${hitNormal.toArray()}`);
      assert.ok(out.y>field.height(out.x,out.z),`@${hz}Hz under-surface downward resolved under terrain`);
    }
  }
});

test('R146 walking and jumping across irregular 256x256 terrain stays above surface at 45/72/90/120 Hz',()=>{
  const {field}=make256Terrain(0);
  const radius=.18;
  for(const hz of RATES){
    const dt=1/hz;
    const pos=new T.Vector3(-40,field.height(-40,0)+radius,0);
    const vel=new T.Vector3(10,0,3);
    for(let i=0;i<hz*2;i++){
      if(i===Math.floor(hz*.5)||i===Math.floor(hz*1.2))vel.y=6.2; // jump
      vel.y-=9.81*dt;
      pos.addScaledVector(vel,dt);
      const support={normal:new T.Vector3(),surface:null};
      solve(pos,radius,[field],vel,0,0,dt,support);
      assert.ok(pos.y>=field.height(pos.x,pos.z),
        `@${hz}Hz step ${i} tunneled: y=${pos.y} vs h=${field.height(pos.x,pos.z)}`);
      if(support.surface)assert.ok(support.normal.y>0);
    }
  }
});

test('R146 thick terrain (thickness > 0) keeps closed underside collision unchanged',()=>{
  const {field}=make256Terrain(2);
  const normal=new T.Vector3();
  const top=field.height(0,0);
  assert.ok(penetration(new T.Vector3(0,top+.1,0),.2,field,normal)>.09);
  assert.ok(normal.y>.5);
  assert.ok(penetration(new T.Vector3(0,top-2-.1,0),.2,field,normal)>.09);
  assert.ok(normal.y<-.5);
  assert.equal(penetration(new T.Vector3(0,top-2.5,0),.2,field,normal),0);
});

test('R146 dynamic object dropped onto 256x256 single-sided terrain settles on top',()=>{
  const {field}=make256Terrain(0);
  const h=field.height(5,5);
  const half=new T.Vector3(.15,.15,.15);
  const body={
    mesh:{
      position:new T.Vector3(5,h+2,5),
      quaternion:new T.Quaternion(),
      visible:true,
      rotateOnWorldAxis(axis,r){this.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis,r));},
    },
    shape:boxCollider(half),radius:half.length(),mass:1,
    velocity:new T.Vector3(0,-12,0),angular:new T.Vector3(),
    frozen:false,collidable:true,sleeping:false,quietTime:0,owner:null,
  };
  for(let f=0;f<90;f++)solveObjects([body],[field],1/72,9.81,.2);
  assert.ok(body.mesh.position.y>=field.height(body.mesh.position.x,body.mesh.position.z)-.02,
    `dynamic object fell beneath terrain: y=${body.mesh.position.y}`);
});

test('R146 palmContact clamps height queries inside thin heightfield bounds and keeps stationary/horizontal palms upward',()=>{
  const {field}=make256Terrain(0);
  const rot=new T.Quaternion(),out=new T.Vector3(),hitNormal=new T.Vector3();
  for(const [x,z] of [[0,0],[24.5,-17.2],[-63.8,44.1]]){
    const h=field.height(x,z);
    // Stationary or horizontal palm sitting slightly beneath surface always resolves upward.
    const hit=palmContact(new T.Vector3(x,h-.05,z),new T.Vector3(x+.08,h-.05,z),rot,[field],out,hitNormal);
    assert.equal(hit,field,`horizontal under-surface palm missed at (${x},${z})`);
    assert.ok(hitNormal.y>.25,`horizontal under-surface normal flipped downward: ${hitNormal.toArray()}`);
    assert.ok(out.y>field.height(out.x,out.z),`horizontal under-surface resolved beneath terrain: y=${out.y}`);
  }
  const guarded={
    heightfield:true,thickness:0,xMin:-2,xMax:2,zMin:-2,zMax:2,
    height(x,z){
      if(x<-2||x>2||z<-2||z>2)throw new RangeError(`out-of-bounds height query (${x},${z})`);
      return 0;
    },
  };
  assert.equal(
    palmContact(new T.Vector3(2.05,-.24,0),new T.Vector3(1.95,.24,0),rot,[guarded],out,hitNormal),
    guarded,
  );
  assert.ok(hitNormal.y<-.99);
});
