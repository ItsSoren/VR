import {strict as assert} from 'node:assert';
import test from 'node:test';
import {Mesh,Raycaster,Quaternion,Vector3} from 'three';
import {createEntitySimulation,entityState} from '../gorilla-lab/creature-runtime.js';
import {normalizeEntities} from '../gorilla-lab/entity-format.js';
import {createMapLoadProfile} from '../gorilla-lab/map-load-profile.js';
import {createSculptContactQueries} from '../gorilla-lab/sculpt-contacts.js';
import {readSculptEntityFile,writeSculptEntityFile} from '../gorilla-lab/sculpt-entity-file.js';
import {normalizeSculpt,sculptPose} from '../gorilla-lab/sculpt-format.js';
import {sculptChoices} from '../gorilla-lab/sculpt-motion.js';
import {applySculptPose,sculptBones,sculptGeometry,sculptVertices} from '../gorilla-lab/sculpt-rig.js';
import {heightToNormalMap} from '../gorilla-lab/surface-normal-map.js';
import {makeWaterMesh,normalizeWater,waterAt,waterSurfaceHeight,waterVolume} from '../gorilla-lab/water.js';

const box=(x,y,z,w,h,d)=>({position:new Vector3(x,y,z),half:new Vector3(w,h,d).multiplyScalar(.5),quaternion:new Quaternion()});
const floor=box(0,-.25,0,50,.5,50);
const ticks=(sim,count,players,boxes=[floor])=>{for(let i=0;i<count;i++)sim.update(.067,players,boxes);};
const makeSculpt=raw=>{
  const mesh=sculptGeometry('sphere');
  const sculpt=normalizeSculpt({base:'sphere',vertices:sculptVertices(mesh),...raw});
  mesh.dispose();
  return sculpt;
};

test('a contact volume follows its wrist and rejects its back',()=>{
  const sculpt=makeSculpt({contacts:[{bone:4,radius:.1,length:.12,offset:[0,-.08,-.24],directions:['front']}]});
  const rig=sculptBones(sculpt),queries=createSculptContactQueries();
  const entity={x:0,y:0,z:0,yaw:0};
  const wrist=sculpt.contacts[0],old=new Vector3(),rotated=new Vector3();
  queries.transform(wrist,rig.bones[4],old,new Quaternion());
  const pose=sculptPose(sculpt),offsets=sculptPose(sculpt);
  offsets[4][2]=-.42;pose[4][0]=34;
  applySculptPose(rig,pose,offsets);
  queries.transform(wrist,rig.bones[4],rotated,new Quaternion());
  assert.ok(old.distanceTo(rotated)>.2);
  assert.equal(queries.contact(sculpt.contacts,rig.bones,entity,old),-1);
  assert.equal(queries.contact(sculpt.contacts,rig.bones,entity,rotated),0);
  wrist.directions=['back'];
  assert.equal(queries.contact(sculpt.contacts,rig.bones,entity,rotated),-1);
});

test('a fixed tentacle reacts from the front and runs its named attack on the authored schedule',()=>{
  const sculpt=makeSculpt({namedVariants:{18:{name:'Coup de tentacule',group:3}},
    variantClips:{18:[{duration:.35,pose:[]}]},reactions:[{type:'enter',direction:'front',radius:2,
      actions:[{type:'animation',slot:18,at:.15,duration:.35},{type:'scream',at:.25},{type:'push',at:.35,speed:5}]}]});
  const defs=normalizeEntities([{x:0,y:0,z:0,fixed:true,sculpt}]),events=[];
  assert.deepEqual(sculptChoices(defs[0].sculpt,3),[18]);
  const sim=createEntitySimulation((player,entity)=>events.push([player.id,entity.reactionRule]));
  const player={id:1234567,x:0,y:1,z:1};
  sim.set(defs);ticks(sim,5,[player]);assert.deepEqual(events,[]);
  player.z=-1;ticks(sim,1,[player]);
  assert.deepEqual(events,[[player.id,1]]);
  assert.equal(sim.poses[0].animationSlot,0);
  ticks(sim,3,[player]);assert.equal(sim.poses[0].animationSlot,18);
  ticks(sim,35,[player]);assert.equal(events.length,1);
  assert.deepEqual([sim.poses[0].x,sim.poses[0].y,sim.poses[0].z],[0,0,0]);
  player.z=-4;ticks(sim,3,[player]);
  player.z=-1;ticks(sim,1,[player]);assert.equal(events.length,2);
});

test('entity collision prevents two hunters from overlapping',()=>{
  const defs=normalizeEntities([
    {x:0,y:0,z:2.2,speed:3.2,entityCollision:true,sight:20},
    {x:0,y:0,z:1.35,speed:1.5,entityCollision:true,sight:20},
  ]);
  const sim=createEntitySimulation(),player={id:42,x:0,y:.85,z:-16};
  sim.set(defs);
  let min=Infinity;
  for(let i=0;i<38;i++){
    ticks(sim,1,[player]);
    min=Math.min(min,Math.hypot(sim.poses[0].x-sim.poses[1].x,sim.poses[0].z-sim.poses[1].z));
  }
  assert.ok(sim.poses.every(e=>e.state===entityState.chase&&e.z<1));
  assert.ok(min>=.679,`separation fell to ${min}`);
});

test('pursuit routes around a U beneath the sight line and accepts a separately configured vertical range',()=>{
  const wall=[box(0,.35,-1.7,3.2,.7,.25),box(-1.6,.35,-.32,.25,.7,3.0),box(1.6,.35,-.32,.25,.7,3.0)];
  const player={id:2,x:0,y:1.02,z:-5};
  const sim=createEntitySimulation(),spawn={x:0,y:0,z:0,sight:18,speed:2.3};
  sim.set(normalizeEntities([spawn]));
  let side=0;
  for(let i=0;i<180;i++){
    ticks(sim,1,[player],[floor,...wall]);
    side=Math.max(side,Math.abs(sim.poses[0].x));
    if(sim.poses[0].z<-3)break;
  }
  assert.ok(side>1.8,`maximum deviation was ${side}`);
  assert.ok(sim.poses[0].z<-3,'the hunter must reach the far side');
  const slope={heightfield:true,xMin:-10,xMax:10,zMin:-10,zMax:10,height:(_x,z)=>2+z*.48};
  sim.set(normalizeEntities([{...spawn,y:2,sightVertical:4}]));
  ticks(sim,7,[{...player,y:.64,z:-4}],[slope]);
  assert.equal(sim.poses[0].state,entityState.chase);
  assert.ok(sim.poses[0].y<1.6);
});

test('animated immersion agrees with the actual triangles on a bent rotated surface',()=>{
  const piece={x:3,y:1,z:4,w:6,h:2,d:5,yaw:37,
    water:normalizeWater({waves:.66,waveHeight:1.3,speed:2,wavelength:2.6,spread:0,irregularity:0,diagonal:'alternating',direction:61,bend:.42,detail:9})};
  const volume=waterVolume(piece),mesh=makeWaterMesh(piece);
  const actual=new Mesh(mesh.geometry,mesh.material);
  actual.position.set(piece.x,piece.y,piece.z);actual.scale.set(piece.w,piece.h,piece.d);actual.rotation.y=piece.yaw*Math.PI/180;
  actual.updateMatrixWorld(true);
  const positions=mesh.geometry.attributes.position,time=.61;
  const amplitude=mesh.material.uniforms.height.value,heading=mesh.material.uniforms.heading.value;
  for(let i=0;i<positions.count;i++){
    const phase=(positions.getX(i)*piece.w*heading.x+positions.getZ(i)*piece.d*heading.y)*2*Math.PI/piece.water.wavelength-time*piece.water.speed;
    positions.setY(i,.5+Math.sin(phase)*amplitude);
  }
  mesh.geometry.computeBoundingSphere();
  for(const [x,z] of [[3,4],[3.77,3.39],[2.5,5.23],[4.3,4.7]]){
    const ray=new Raycaster(new Vector3(x,9,z),new Vector3(0,-1,0));
    const point=ray.intersectObject(actual)[0]?.point;
    assert.ok(point);
    const surface=waterSurfaceHeight(volume,x,z,time);
    assert.ok(Math.abs(surface-point.y)<1e-5,`${surface} vs ${point.y}`);
    assert.equal(waterAt([volume],x,z,surface-.001,surface-.001,time),volume);
    assert.equal(waterAt([volume],x,z,surface+.001,surface+.001,time),null);
  }
  const crest=waterSurfaceHeight(volume,3,4,time),trough=waterSurfaceHeight(volume,3,4,time+Math.PI/piece.water.speed);
  assert.ok(Math.abs(crest-trough)>.2);
});

test('entity files preserve long masks, projections, named animations and reactions',()=>{
  const oldest=[0,.68,-.34,0,0,-1,.10];
  const sculpt=makeSculpt({
    textures:{all:'data:image/png;base64,AAAA'},texturePlacement:{all:{projection:'wrap'}},
    paintZones:[{stamps:[oldest,...Array.from({length:701},()=>[0,.68,.34,0,0,1,.04])]}],
    contacts:[{name:'Main',bone:4}],namedVariants:{15:{name:'Torsion',group:3}},
    variantClips:{15:[{duration:.5,pose:[]}]},
    reactions:[{type:'contact',contact:0,actions:[{type:'animation',slot:15},{type:'camera',vr:.5}]}],
  });
  const saved=writeSculptEntityFile({name:'Tentacule',sculpt});
  assert.deepEqual(readSculptEntityFile(JSON.parse(JSON.stringify(saved))),{name:'Tentacule',sculpt});
  assert.equal(sculpt.paintZones[0].stamps.length,702);
  assert.deepEqual(sculpt.paintZones[0].stamps[0],oldest);
});

test('grayscale variation tilts a normal while uniform pixels stay flat',()=>{
  const pixels=Uint8ClampedArray.from([0,40,255,0,40,255,0,40,255].flatMap(level=>[level,level,level,255]));
  const normals=heightToNormalMap(pixels,3,3);
  assert.ok(normals[4]<75);
  assert.equal(normals[5],128);
  assert.deepEqual([...heightToNormalMap(new Uint8ClampedArray(16),2,2).slice(0,4)],[128,128,255,255]);
});

test('loading reports construction, first frame, and the frame with the last texture',()=>{
  let time=20;
  const reports=[],profile=createMapLoadProfile({now:()=>time,report:row=>reports.push(row)});
  profile.prepared('Blackwater',5,244);
  time=50;profile.rendered({pending:4,images:9,failed:0});
  time=85;profile.rendered({pending:1,images:9,failed:0});
  assert.equal(reports.length,0);
  time=115;profile.rendered({pending:0,images:9,failed:1});
  assert.deepEqual(reports,[{name:'Blackwater',pieces:244,preparationMs:15,firstFrameMs:45,texturesMs:110,
    texturesAfterFirstFrameMs:65,images:9,failed:1}]);
});

test('wave packets vary along a crest even with crossing swells disabled',()=>{
  const base={x:0,y:0,z:0,w:100,h:3,d:96,yaw:0};
  const config={waves:1,waveHeight:1,wavelength:8,spread:0,detail:80,diagonal:'aligned'};
  const regular=waterVolume({...base,water:normalizeWater({...config,irregularity:0})});
  const irregular=waterVolume({...base,water:normalizeWater({...config,irregularity:1,seed:14})});
  const heights=volume=>[-18,-9,0,9,18].map(x=>waterSurfaceHeight(volume,x,1.9,.26));
  const extent=values=>Math.max(...values)-Math.min(...values);
  assert.ok(extent(heights(regular))<1e-8);
  assert.ok(extent(heights(irregular))>.25);
  assert.ok(heights(irregular).every(y=>Math.abs(y-irregular.top)<=irregular.amplitude));
});
