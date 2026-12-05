import {strict as assert} from 'node:assert';
import test from 'node:test';
import {Mesh,MeshStandardMaterial,Quaternion,Raycaster,Scene,Vector3} from 'three';
import {createEntitySimulation} from '../gorilla-lab/creature-runtime.js';
import {connectMaps} from '../gorilla-lab/custom-maps.js';
import {parseMap} from '../gorilla-lab/map-format.js';
import {miningCourse} from '../gorilla-lab/mining-course.js';
import {createBuiltinModelTemplates} from '../gorilla-lab/model-assets.js';
import {createModelPartGeometry,createModelPropDefinitions,normalizeModelPack} from '../gorilla-lab/model-pack.js';
import {boxCollider,moveKinematic} from '../gorilla-lab/physics.js';
import {applyPropWater,normalizeWater,waterVolume} from '../gorilla-lab/water.js';
import {normalizeTerrain,sculptTerrain,terrainGeometry,terrainHeight,updateTerrainGeometry} from '../gorilla-lab/terrain-edit.js';

function openCourse(t){
  const original=globalThis.document;
  globalThis.document={querySelector:()=>({})};
  t.after(()=>{globalThis.document=original;});
  const scene=new Scene(),material=new MeshStandardMaterial();
  const arena={boxes:[],bakeLightmap(){},setEnvironment(){},mapMaterial:()=>material};
  const maps=connectMaps({scene,arena,boot:new Vector3(),onReset(){},onVisual(){},getLevel:()=>0,defaultObjects:[]});
  const authored=miningCourse();
  maps.load(JSON.stringify(authored));
  scene.updateMatrixWorld(true);
  return {arena,maps,authored};
}

test('a swing contacts the vein, then repeated impacts release ore with a finite yield',t=>{
  const {arena,maps}=openCourse(t);
  const vein=arena.boxes.find(box=>box.oreNode?.ore==='copper');
  const rotation=new Quaternion(),position=vein.position.clone();
  position.y+=vein.half.y+.08;
  const shape=boxCollider(new Vector3(.045,.045,.045));
  const body={mesh:{position,quaternion:rotation},shape,radius:shape.radius,
    spec:{assetId:'spawn-pickaxe'},velocity:new Vector3(),angular:new Vector3()};
  let contacts=0;
  moveKinematic(body,position.clone().add(new Vector3(0,-.35,0)),rotation,[vein],.012,
    (object,box,point,speed)=>{
      contacts++;
      maps.queueTerrainImpact(object,box,point,speed);
    });
  assert.ok(contacts>0);
  const drops=[],track=(ore,_point,left)=>drops.push([ore,left]),outside=new Vector3(10,0,10);
  maps.updateDigging(0,outside,track);
  assert.deepEqual(drops,[]);
  maps.queueTerrainImpact(body,vein,vein.position,1);
  maps.updateDigging(300,outside,track);
  assert.deepEqual(drops,[]);
  for(let i=1;i<=16;i++){
    maps.queueTerrainImpact(body,vein,vein.position,7);
    maps.updateDigging(300+i*300,outside,track);
  }
  assert.deepEqual(drops,Array.from({length:6},(_,i)=>['copper',5-i]));
});

test('digging changes collision height, keeps the original map and restores the ore reserve',t=>{
  const {arena,maps}=openCourse(t);
  const ground=arena.boxes.find(box=>box.diggableTerrainRow);
  const hit=new Vector3(),outside=new Vector3(15,0,15);
  const body={spec:{assetId:'spawn-pickaxe'}};
  const initial=ground.height(0,0),identity=maps.signature,drops=[];
  maps.queueTerrainImpact(body,ground,hit,4);
  maps.queueTerrainImpact({spec:{assetId:'ore-copper'}},ground,hit,20);
  maps.updateDigging(0,hit);
  assert.equal(ground.height(0,0),initial);
  const strike=time=>{
    maps.queueTerrainImpact(body,ground,hit,15);
    maps.updateDigging(time,hit,(ore,_point,left)=>drops.push([ore,left]));
  };
  strike(0);strike(250);
  assert.ok(ground.height(0,0)<initial-.5);
  assert.equal(ground.diggableTerrainRow.diggablePiece.terrain.heights!==null,true);
  assert.equal(maps.signature,identity);
  assert.deepEqual(drops,[['copper',5]]);
  maps.updateDigging(70000,hit);
  assert.ok(ground.height(0,0)<initial);
  maps.updateDigging(70001,outside);
  maps.updateDigging(130001,outside);
  assert.equal(ground.height(0,0),initial);
  strike(131000);strike(131250);
  assert.deepEqual(drops,[['copper',5],['copper',5]]);
});

test('the editable terminal sends a named signal and the matching entity reacts once',t=>{
  const {arena,maps,authored}=openCourse(t),events=[];
  const loaded=parseMap(authored);
  const entity=createEntitySimulation((player,reaction)=>events.push([player.id,reaction.reactionRule]));
  entity.set(loaded.entities);
  const player={id:0,x:0,y:.9,z:-2};
  const origin=new Vector3(player.x,player.y,player.z),direction=new Vector3(0,0,-1);
  const attacked=maps.interactReaction(origin,direction,true,null,null);
  assert.equal(attacked.signal,'veille');
  assert.match(attacked.notice,/en ligne/);
  assert.equal(maps.interactReaction(origin,direction,true,null,null)?.signal,undefined);
  entity.signal('not-this-one',player.id);
  entity.update(.067,[player],arena.boxes);
  assert.deepEqual(events,[]);
  entity.signal(attacked.signal,player.id);
  entity.update(.067,[player],arena.boxes);
  assert.deepEqual(events,[[0,1]]);
});

test('water separates wave direction from three-dimensional currents and optional prop buoyancy',t=>{
  const {maps}=openCourse(t);
  const water=maps.propWaterAt(6.25,0,-1.1,-.7);
  assert.ok(water);
  assert.equal(maps.propWaterAt(0,0,-1.1,-.7),null);
  const volume=waterVolume({x:0,y:0,z:0,w:8,d:8,h:4,yaw:0,
    water:normalizeWater({direction:0,currentDirection:90,current:3,verticalCurrent:1,affectProps:true})});
  assert.ok(Math.abs(volume.phaseX)<1e-6&&volume.flowX>.999);
  const body={mesh:{position:new Vector3()},radius:.15,velocity:new Vector3(),sleeping:true};
  assert.equal(applyPropWater(body,volume,.02,9.81,2),true);
  assert.ok(body.velocity.x>0&&body.velocity.y>9.81*.02);
  assert.equal(body.sleeping,false);
});

test('ore deposits, pieces and terminal properties survive export and import through the model workshop',()=>{
  const templates=createBuiltinModelTemplates().filter(model=>/ore-|vein-|workshop-/.test(model.assetId));
  const {models}=normalizeModelPack(JSON.parse(JSON.stringify({version:1,models:templates})));
  assert.equal(models.length,8);
  assert.equal(models.find(model=>model.assetId==='workshop-terminal').parts[1].reaction.mode,'terminal');
  const quartzVein=models.find(model=>model.assetId==='vein-quartz');
  assert.ok(quartzVein.parts.filter(part=>part.assetId==='quartz-prism').length>=4);
  const [shard]=createModelPropDefinitions({models:[{...models.find(model=>model.assetId==='ore-quartz'),inGame:true}]});
  assert.equal(shard.assetId,'ore-quartz');
});

test('the editable desk preserves its screen pages, key links and physically reachable contacts',()=>{
  const template=createBuiltinModelTemplates().find(model=>model.assetId==='workshop-console');
  const {models:[desk]}=normalizeModelPack(JSON.parse(JSON.stringify({version:1,models:[template]})));
  const screen=desk.parts.find(part=>part.reaction?.mode==='terminal');
  const dial=desk.parts.find(part=>part.reaction?.mode==='dial');
  const keys=desk.parts.filter(part=>part.reaction?.mode==='key');
  assert.deepEqual(screen.reaction.pages,['Accueil','Diagnostic','Journal']);
  assert.equal(keys.length,41);
  assert.equal(new Set(keys.map(part=>part.reaction.key)).size,keys.length);
  assert.ok(keys.every(part=>part.zone==='pass'&&part.reaction.terminal===screen.actionId));
  assert.equal(dial.reaction.terminal,screen.actionId);
  assert.equal(keys.find(part=>part.reaction.key==='Enter').reaction.signal,'terminal-valider');

  const material=new MeshStandardMaterial();
  const meshes=desk.parts.map(part=>{
    const mesh=new Mesh(createModelPartGeometry(part),material);
    mesh.userData.part=part;
    return mesh;
  });
  const raycaster=new Raycaster();
  for(const part of [...keys,dial,screen]){
    const target=new Vector3(...part.position);
    const origin=target.clone().add(part===screen?new Vector3(0,.1,-.8):new Vector3(0,.65,-.32));
    raycaster.set(origin,target.sub(origin).normalize());
    assert.equal(raycaster.intersectObjects(meshes)[0]?.object.userData.part,part,part.name);
  }
  meshes.forEach(mesh=>mesh.geometry.dispose());
  material.dispose();
});

test('local terrain updates match full geometry and collision re-computation after repeated strikes',()=>{
  const literal={x:0,y:0,z:0,w:8,d:8,yaw:90,terrain:normalizeTerrain({
    detail:48,triangulation:'irregular',amplitude:.44,
  })};
  const full=structuredClone(literal),a=terrainGeometry(literal),b=terrainGeometry(full);
  for(const [index,[x,z]] of [[0,0],[.35,.2],[-1.9,1.8],[3.93,-3.93]].entries()){
    const changedVertices=[],brush={mode:'lower',radius:.75,strength:.3};
    assert.ok(sculptTerrain(literal,x,z,{...brush,reuseOffsets:index>0,changedVertices}));
    assert.ok(sculptTerrain(full,x,z,brush));
    updateTerrainGeometry(a,literal,changedVertices);
    updateTerrainGeometry(b,full);
    assert.deepEqual(a.attributes.position.array,b.attributes.position.array);
    assert.ok(a.attributes.normal.array.every((value,i)=>Math.abs(value-b.attributes.normal.array[i])<3e-7));
    assert.equal(terrainHeight(literal,x,z),terrainHeight(full,x,z));
  }
  a.dispose();b.dispose();
});
