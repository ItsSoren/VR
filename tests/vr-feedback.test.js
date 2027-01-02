import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler, IcosahedronGeometry, Object3D, Quaternion, Vector3} from 'three';
import {boxCollider, colliderFor, objectPhysicsStats, palmContact, solveObjects} from '../gorilla-lab/physics.js';
import {createObjectFeed, mapCode} from '../gorilla-lab/cloud-link.js';
import {createSphereBenchmark} from '../gorilla-lab/sphere-benchmark.js';
import {GorillaLocomotion} from '../gorilla-lab/locomotion.js';
import {makePiece, parseMap, snapPlacement} from '../gorilla-lab/map-format.js';
import {decodeRoomMapLink, encodeRoomMapLink} from '../gorilla-lab/room-map-link.js';
import {floorBox} from './object-fixtures.js';
test('six online players share compact authoritative entities and measure relay round trips',async()=>{
  const {createCloudClient,maxRoomPlayers,roomLatencyBudget}=await import('../gorilla-lab/cloud-link.js');
  const {createEntityReplicas}=await import('../gorilla-lab/entity-replicas.js');
  assert.deepEqual([1,2,3,4,5,6].map(roomLatencyBudget),[0,50,100,150,200,250]);
  const clients=[],links=[],queue=[],sends=[];
  const epoch=1780000000000;
  let time=0;
  class Relay{
    constructor(){this.readyState=1;this.bufferedAmount=0;links.push(this);}
    send(raw){
      if(JSON.parse(raw).method!=='set')return;
      sends.push({time,from:links.indexOf(this)});
      for(const link of links)if(link!==this)queue.push({at:time+25,link,raw});
    }
    close(){this.readyState=3;}
  }
  const replicas=createEntityReplicas();
  let mapPayload=false;
  function join(role,index){
    const client=createCloudClient({adaptive:true,Socket:Relay,now:()=>epoch+time,monotonicNow:()=>time,
      random:()=>.16+index*.081,onPose(pose){
        if(index!==1||!pose)return;
        if(pose.entities)replicas.receive(pose.entities,pose.time,pose.arrival);
        if(pose.roomSource==='part:fixture')mapPayload=true;
      }});
    client.join('TEST57',role);links.at(-1).onopen();clients.push(client);
  }
  function advance(end){
    for(;time<end;time+=25){
      for(let i=0;i<queue.length;){
        const msg=queue[i];
        if(msg.at>time){i++;continue;}
        queue.splice(i,1);msg.link.onmessage?.({data:msg.raw});
      }
      clients.forEach((client,i)=>client.tick({x:i,y:1,z:0,yaw:0,map:8,
        entities:i===0?[{id:1,x:time/1000,y:0,z:0,yaw:0,state:2}]:[{id:2,x:5,y:0,z:0,yaw:0,state:9}],
        roomSource:i===0?'part:fixture':null}));
    }
  }
  join('vr',0);advance(1200);
  for(let i=1;i<=maxRoomPlayers;i++){join('player',i);advance(1200+i*1600);}
  const {roomTiming}=clients[0].stats;
  assert.equal(roomTiming.count,6);
  assert.equal(roomTiming.measuredPeers,5);
  assert.equal(roomTiming.p95Ms,50);
  assert.equal(clients.at(-1).state,'capacity');
  assert.equal(mapPayload,true);
  const positions=replicas.update(time);
  assert.equal(positions.length,1);
  assert.equal(positions[0].state,2);
  assert.ok(positions[0].x>8);
  const idle=sends.filter(e=>e.from===1&&e.time>5000);
  assert.ok(idle.length>2&&idle.slice(1).every((e,i)=>e.time-idle[i].time>=250));
});
import {standingEyeHeight, avatarWidth, vrTorsoStretch} from '../gorilla-lab/player-pose.js';

test('creature gaze follows the head and stops at a thin wall without extra scene lights',async()=>{
  const {Scene}=await import('three');
  const {createEntityVisuals}=await import('../gorilla-lab/creature-visuals.js');
  const scene=new Scene(),visual=createEntityVisuals(scene);
  const pose={id:1,x:0,y:0,z:0,yaw:0,state:0};
  const half=new Vector3(.9,.9,.004);
  const wall={position:new Vector3(0,1.1,-1.3),quaternion:new Quaternion(),half,
    min:half.clone().negate(),shape:boxCollider(half)};
  visual.set([{id:1,look:'sentinelle'}]);
  visual.draw([pose],.05,[wall]);
  const beams=[],glows=[];
  scene.traverse(node=>{
    assert.ok(!node.isLight);
    if(node.name==='Faisceau du regard')beams.push(node);
    if(node.name==='Halo du regard')glows.push(node);
  });
  assert.equal(beams.length,2);
  assert.ok(beams.every(beam=>beam.scale.y>.23&&beam.scale.y<.31));
  assert.ok(glows.every(glow=>glow.visible));
  pose.yaw=Math.PI;
  visual.draw([pose],.35,[wall]);
  assert.ok(beams.every(beam=>beam.scale.y===1));
  assert.ok(glows.every(glow=>!glow.visible));
  const source=beams[0].getWorldPosition(new Vector3());
  assert.ok(beams[0].localToWorld(new Vector3(0,1,0)).z>source.z+.98);
  visual.draw([],1,[wall]);
  assert.equal(scene.children.length,0);
});

test('creature limbs move slowly and its head can look independently while standing',async()=>{
  const {Scene}=await import('three');
  const {createEntityVisuals}=await import('../gorilla-lab/creature-visuals.js');
  const scene=new Scene(),visual=createEntityVisuals(scene);
  const pose={id:1,x:0,y:0,z:0,yaw:0,state:0};
  visual.draw([pose],1/60);
  const head=scene.getObjectByName('Tête de la créature');
  const shoulder=scene.getObjectByName('Épaule de la créature');
  const beam=scene.getObjectByName('Faisceau du regard');
  const height=head.position.y;
  let changes=0,previous=0,maxSwing=0;
  for(let i=0;i<180;i++){
    pose.z-=1.55/60;
    visual.draw([pose],1/60);
    const swing=shoulder.rotation.x-.22;
    maxSwing=Math.max(maxSwing,Math.abs(swing));
    const sign=Math.sign(swing);
    if(previous&&sign!==previous)changes++;
    previous=sign;
  }
  assert.ok(maxSwing>.43&&maxSwing<=.51);
  assert.ok(changes>=2&&changes<=4);
  const before=head.rotation.y;
  for(let i=0;i<95;i++)visual.draw([pose],1/60);
  assert.ok(Math.abs(shoulder.rotation.x-.22)<.002);
  assert.equal(head.position.y,height);
  assert.equal(head.parent.rotation.y,0);
  assert.ok(Math.abs(head.rotation.y-before)>.065);
  const from=beam.getWorldPosition(new Vector3());
  const forward=beam.localToWorld(new Vector3(0,1,0)).sub(from).normalize();
  const look=new Vector3(0,0,-1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
  assert.ok(forward.dot(look)>.999);
});

test('entity exercise survives map export with a bounded route and stable ids',async()=>{
  const {entityExercise,normalizeEntities}=await import('../gorilla-lab/entity-format.js');
  const exercise=parseMap(JSON.stringify(entityExercise()));
  assert.equal(exercise.entities[0].id,1);
  assert.equal(exercise.entities[0].route.length,4);
  assert.deepEqual(JSON.parse(JSON.stringify(exercise.entities)),parseMap(exercise).entities);
  const colored=parseMap({...exercise,entities:[{...exercise.entities[0],fur:'#374B18',face:'invalid'}]});
  assert.equal(colored.entities[0].fur,'#374b18');
  assert.equal(colored.entities[0].face,undefined);
  assert.deepEqual(parseMap(JSON.stringify(colored)).entities,colored.entities);
  const raw={...exercise.entities[0],speed:99,sight:1000,route:Array.from({length:32},()=>({x:1800,y:0,z:3}))};
  const clean=normalizeEntities([null,{},...Array.from({length:20},()=>raw)]);
  assert.equal(clean.length,16);
  assert.equal(clean.at(-1).id,16);
  assert.equal(clean[0].speed,4);
  assert.equal(clean[0].sight,120);
  assert.equal(clean[0].route.length,12);
  assert.equal(clean[0].route[0].x,1024);
});

test('host AI sees around walls, searches after occlusion, and captures once',async()=>{
  const {createEntitySimulation,entityState}=await import('../gorilla-lab/creature-runtime.js');
  const worldFloor=floorBox();
  const wall={half:new Vector3(1,1,.008),position:new Vector3(0,1,-1),quaternion:new Quaternion()};
  const catches=[];
  const sim=createEntitySimulation((player,entity)=>catches.push([player.id,entity.captureSeq]));
  const def={id:1,x:0,y:0,z:0,yaw:0,route:[],speed:1,sight:8};
  const player={id:2345678,x:0,y:.8,z:-2};
  sim.set([def]);
  const frames=(count,players,boxes)=>{for(let i=0;i<count;i++)sim.update(.067,players,boxes);};
  frames(7,[player],[worldFloor,wall]);
  assert.equal(sim.poses[0].state,entityState.patrol);
  frames(4,[player],[worldFloor]);
  assert.equal(sim.poses[0].state,entityState.chase);
  frames(5,[player],[worldFloor,wall]);
  assert.equal(sim.poses[0].state,entityState.search);
  frames(45,[player],[worldFloor,wall]);
  assert.ok(sim.poses[0].z>-.8);
  assert.equal(sim.poses[0].state,entityState.patrol);
  sim.set([def]);
  frames(4,[{...player,z:-.4}],[worldFloor]);
  assert.deepEqual(catches,[[2345678,1]]);
  assert.equal(sim.poses[0].state,entityState.caught);
  frames(18,[{...player,z:-.4}],[worldFloor]);
  assert.equal(catches.length,1);
});

test('a six-player room carries captures and maps in the same entity packet',async()=>{
  const {createCloudClient,decodeAvatar}=await import('../gorilla-lab/cloud-link.js');
  let time=0,last;
  class Relay{
    constructor(){this.readyState=1;this.bufferedAmount=0;globalSocket=this;}
    send(raw){const packet=JSON.parse(raw);if(packet.method==='set')last=decodeAvatar(packet.value,null);}
    close(){}
  }
  let globalSocket;
  const client=createCloudClient({adaptive:true,Socket:Relay,now:()=>1780000000000+time,monotonicNow:()=>time,random:()=>.5});
  client.join('TEST58','vr');globalSocket.onopen();
  time=1000;
  const entities=Array.from({length:16},(_,i)=>({id:i+1,x:i,y:0,z:0,yaw:0,state:0}));
  Object.assign(entities[4],{state:3,caught:7654321,captureSeq:2,animationSlot:11});
  entities[5].animationSlot=13;
  assert.ok(client.tick({x:0,y:1,z:0,yaw:0,map:8,entities,roomSource:'part:fixture'}));
  assert.equal(last.roomSource,'part:fixture');
  assert.equal(last.entities.length,16);
  assert.deepEqual(last.entities[4],entities[4]);
  assert.deepEqual(last.entities[5],entities[5]);
  time=1100;
  assert.ok(client.tick({x:0,y:1,z:0,yaw:0,map:8,entities,roomSource:'part:fixture'}));
  assert.equal(last.entities,undefined);
  time=1300;
  Object.assign(entities[4],{animationSlot:38,reactionRule:8,captureSeq:3});
  assert.ok(client.tick({x:0,y:1,z:0,yaw:0,map:8,entities,roomSource:'part:fixture'}));
  assert.deepEqual(last.entities[4],entities[4]);
});

test('a taller VR player keeps the same short torso and low hand reach',()=>{
  assert.ok(Math.abs(standingEyeHeight(5)-standingEyeHeight(3)-.176)<1e-9);
  assert.ok(Math.abs(standingEyeHeight(3)-standingEyeHeight(3,true)-.13)<1e-9);
  assert.ok(avatarWidth(5)>avatarWidth(3));
  assert.ok(vrTorsoStretch>=.45&&vrTorsoStretch<=avatarWidth(3)*.60);
  const hand={mesh:{quaternion:new Quaternion()},valid:true,target:new Vector3()};
  const locomotion=new GorillaLocomotion(Vector3,[hand],palmContact);
  function atSize(size,relativeY){
    const head=new Vector3(0,standingEyeHeight(size),0);
    hand.target.set(.17,head.y+relativeY,0);
    locomotion.move({head,dt:1/90,gravity:9.81,settings:{size,arms:5},boxes:[],
      velocity:new Vector3(),movement:new Vector3(),reach:1.0});
    return hand.locomotionTarget.clone();
  }
  assert.ok(atSize(5,-.76).distanceTo(atSize(3,-.76))<1e-9);
  assert.ok(Math.abs(atSize(5,0).y-standingEyeHeight(5))<1e-9);
});

test('remote torso proportions stay tied to standing size through crouching',async()=>{
  const {encodeAvatar,decodeAvatar,encodePose}=await import('../gorilla-lab/cloud-link.js');
  const time=Date.now();
  const pose=encodePose({time,id:1234567,x:0,y:0,z:0,yaw:0,map:4321},true);
  const avatar={head:new Quaternion(),height:.38,bodySize:5};
  const v=encodeAvatar(pose,avatar,null,{version:6,ready:true});
  const vOld=encodeAvatar(pose,{...avatar,bodySize:undefined},null,{version:6,ready:true});
  assert.equal(v.length,vOld.length);
  assert.equal(decodeAvatar(v,time).avatar.bodySize,5);
  assert.equal(decodeAvatar(v,time).avatar.height,.38);
  assert.equal(decodeAvatar(vOld,time).avatar.bodySize,undefined);
});

test('lowered controllers gain downward reach without moving the view or a horizontal grip',()=>{
  const hand={mesh:{quaternion:new Quaternion()},valid:true,target:new Vector3()};
  const locomotion=new GorillaLocomotion(Vector3,[hand],palmContact);
  const head=new Vector3(0,.87,0),movement=new Vector3(),velocity=new Vector3();
  const pose={head,dt:.011,gravity:9.81,settings:{arms:5},boxes:[],velocity,movement,reach:1};
  hand.target.set(.2,.14,0);locomotion.move(pose);
  assert.ok(hand.locomotionTarget.y<.05);
  assert.equal(hand.locomotionTarget.x,.2);
  assert.equal(head.y,.87);
  hand.target.set(.7,.87,0);locomotion.move(pose);
  assert.deepEqual(hand.locomotionTarget.toArray(),hand.target.toArray());
});

test('a fast grip sweep stops on the entry side of a centimetre-thick rotated slab',()=>{
  const half=new Vector3(1,.005,1),center=new Vector3(0,.1,0);
  const rotation=new Quaternion().setFromEuler(new Euler(.31,0,.1));
  const up=new Vector3(0,1,0).applyQuaternion(rotation);
  const slab={position:center,quaternion:rotation,half,min:half.clone().negate(),shape:boxCollider(half)};
  const point=new Vector3(),normal=new Vector3();
  for(const side of [-1,1]){
    const start=center.clone().addScaledVector(up,side*.7);
    const end=center.clone().addScaledVector(up,-side*.6);
    assert.equal(palmContact(start,end,new Quaternion(),[slab],point,normal),slab);
    assert.ok(normal.dot(up)*side>.98);
    assert.ok(point.clone().sub(center).dot(up)*side>.005);
  }
});

test('one centimetre of solid terrain still stops a palm crossing in one frame from either side',()=>{
  const field={heightfield:true,xMin:-1,xMax:1,zMin:-1,zMax:1,thickness:.01,
    height:(x,z)=>x*.23+z*.09,normalAt:(_x,_z,n)=>n.set(-.23,1,-.09).normalize()};
  const point=new Vector3(),normal=new Vector3();
  for(const side of [-1,1]){
    const start=new Vector3(.1,side*.62,0),end=new Vector3(.6,-side*.89,.2);
    assert.equal(palmContact(start,end,new Quaternion(),[field],point,normal),field);
    assert.ok(normal.y*side>.9);
  }
});

function ball(radius,y){
  const mesh=new Object3D();mesh.position.y=y;
  const shape=colliderFor(new IcosahedronGeometry(radius,0),radius);
  return {mesh,shape,radius,mass:3.7,velocity:new Vector3(),angular:new Vector3(),collidable:true,netType:5};
}

test('spinning stacked spheres stay finite without paying for their visual rotation in the physics budget',()=>{
  const lower=ball(.6,.6),upper=ball(.225,1.425);
  upper.angular.set(0,30,0);
  const floor=floorBox();
  for(let i=0;i<15;i++){
    solveObjects([lower,upper],[floor],.035,9.81,0);
    assert.ok(objectPhysicsStats.substeps<=6);
    assert.ok(lower.mesh.position.y>=.599&&upper.mesh.position.y>=1.42);
  }
});

test('a sphere held by a player receives the fast update cadence regardless of its size',()=>{
  const body=ball(.6,1);body.netId=1;body.owner={};
  const feed=createObjectFeed();
  assert.ok(feed.capture(0,[body]).full);
  body.mesh.position.x=.4;
  assert.equal(feed.capture(100,[body]).records.length,1);
});

test('an edited workshop can be serialized with the same room identity and its import can be cancelled',async()=>{
  const draft={format:'gorilla-lab-map',version:1,name:'Atelier VR',pieces:[]};
  const map=parseMap(draft);
  const block=snapPlacement(new Vector3(),new Vector3(0,1,0),makePiece({brushRadius:2,brushStrength:.5,terrain:null}));
  const [piece]=parseMap({...draft,pieces:[block]}).pieces;
  map.pieces.push(piece);
  const encoded=await encodeRoomMapLink(map,true);
  const raw=await decodeRoomMapLink(encoded,16_000_000);
  assert.equal(mapCode(JSON.stringify(parseMap(raw))),mapCode(JSON.stringify(map)));
  const controller=new AbortController();controller.abort();
  await assert.rejects(decodeRoomMapLink(encoded,16_000_000,controller.signal),{name:'AbortError'});
});

test('a virtual crouch offsets hand intent but retains the last sweep origin',()=>{
  const hand={mesh:{quaternion:new Quaternion()},valid:true,target:new Vector3(0,.4,0)};
  const locomotion=new GorillaLocomotion(Vector3,[hand],()=>null);
  const movement=new Vector3(),velocity=new Vector3();
  locomotion.move({head:new Vector3(0,.85,0),dt:.012,gravity:0,settings:{arms:5},boxes:[],velocity,movement,reach:1});
  locomotion.finish(movement,velocity,.024);
  const state=locomotion.hands[0];
  assert.ok(Math.abs(state.previousTarget.y-(hand.locomotionTarget.y-.024))<1e-10);
  assert.ok(Math.abs(state.previousPalm.y-(hand.locomotionTarget.y+state.offset.y))<1e-10);
});

test('an untracked support discards its previous launch samples',()=>{
  const hand={mesh:{quaternion:new Quaternion()},valid:false};
  const locomotion=new GorillaLocomotion(Vector3,[hand],()=>null);
  hand.surface={};
  locomotion.hands[0].tracked=true;
  locomotion.history[0].duration=.02;
  locomotion.pushDuration=.02;
  locomotion.move({head:new Vector3(),dt:.012,gravity:0,settings:{arms:5},boxes:[hand.surface],
    velocity:new Vector3(),movement:new Vector3(),reach:1});
  assert.equal(locomotion.history[0].duration,0);
  assert.equal(locomotion.pushDuration,0);
});

test('the sphere benchmark measures baseline and six drops separately',()=>{
  const bench=createSphereBenchmark();
  bench.start('VR',{auto:true});
  const frame={mode:'VR',frameMs:10,physicsCpuMs:1,physicsSubsteps:2,qualityActive:5};
  assert.equal(bench.sample({...frame,mode:'PC',frameMs:1700}),null);
  const commands=[];
  for(let i=0;i<670;i++){
    const command=bench.sample(i<160?frame:{...frame,physicsCpuMs:3,physicsSubsteps:6,qualityActive:4});
    if(command)commands.push(command);
  }
  assert.deepEqual(commands,['drop','drop','drop','drop','drop','drop','complete']);
  const result=bench.snapshot('VR');
  assert.equal(result.status,'completed');
  assert.equal(result.baseline.samples,160);
  assert.equal(result.baseline.meanPhysicsMs,1);
  assert.equal(result.collision.samples,510);
  assert.equal(result.collision.maxSubsteps,6);
  assert.equal(result.collision.meanPhysicsMs,3);
  assert.deepEqual(result.collision.qualityRange,[4,4]);
  assert.equal(bench.snapshot('PC'),null);
  bench.start('VR',{auto:false});
  bench.sample(frame);
  assert.equal(bench.cancel('interrupted'),true);
  assert.equal(bench.sample(frame),null);
  assert.equal(bench.snapshot().baseline.samples,1);
});

test('direct map signalling uses the existing numeric room packet for offers and answers',async()=>{
  const {encodeMapSignal,decodeMapSignal}=await import('../gorilla-lab/direct-map.js');
  const {encodeAvatar,decodeAvatar,encodePose}=await import('../gorilla-lab/cloud-link.js');
  const stamp=Date.now();
  const base=encodePose({time:stamp,id:1234567,x:0,y:0,z:0,yaw:0,map:4321},true);
  for(const type of ['offer','answer']){
    const description={type,sdp:'v=0\r\na=group:BUNDLE 0\r\n'};
    const signal=encodeMapSignal(3456789,4321,description);
    const value=encodeAvatar(base,null,null,{version:6,ready:true,roomSource:signal});
    assert.match(value,/^\d+$/);
    assert.deepEqual(decodeMapSignal(decodeAvatar(value,stamp).roomSource),{target:3456789,map:4321,description});
  }
  assert.equal(decodeMapSignal('rtc:1234567:1:o:%%%'),null);
});

test('direct map chunks preserve the encoded document and reject excessive data',async()=>{
  const {createMapReceiver}=await import('../gorilla-lab/direct-map.js');
  const source='gzip:'+'a'.repeat(3_160_000);
  const receiver=createMapReceiver();
  assert.equal(receiver.push('size:'+source.length),null);
  let complete;
  for(let i=0;i<source.length;i+=16384)complete=receiver.push(source.slice(i,i+16384));
  assert.equal(complete,source);
  assert.equal(receiver.progress.loaded,source.length);
  assert.throws(()=>receiver.push('a'));
  assert.throws(()=>createMapReceiver().push('size:99999999'));
});

test('an authored terrain catches palms crossing diagonally near its edge, from both sides',async()=>{
  const {terrainCollider}=await import('../gorilla-lab/terrain-edit.js');
  for(const thickness of [0,.01]){
    const field=terrainCollider({x:0,y:0,z:0,w:512,d:512,yaw:0,terrain:{detail:64,amplitude:0,seed:1,frequency:.02,octaves:1,thickness,twoSided:thickness===0}},null);
    const rotation=new Quaternion(),point=new Vector3(),normal=new Vector3();
    for(const side of [-1,1]){
      const plank=side<0?-thickness:0;
      assert.equal(palmContact(new Vector3(256.05,plank+side*.24,0),new Vector3(255.93,plank-side*.24,0),rotation,[field],point,normal),field);
      assert.ok(normal.y*side>.99);
      assert.ok((point.y-plank)*side>0);
    }
  }
});

test('progressive transfer sends collision geometry before sorted original-size images',async()=>{
  const {prepareProgressiveMap,decodeMapCore,putMapImage}=await import('../gorilla-lab/progressive-map.js');
  const floorTexture='data:image/webp;base64,UklGRg==';
  const skyImage='data:image/png;base64,'+'a'.repeat(200);
  const full=parseMap({format:'gorilla-lab-map',version:1,name:'Lune',
    environment:{sky:'image',skyImage},
    pieces:[makePiece({texture:floorTexture}),makePiece({terrain:{detail:16,amplitude:0}})]});
  const staged=prepareProgressiveMap(full);
  const {map:core,images}=await decodeMapCore(await staged.core);
  const base=parseMap(core);
  assert.deepEqual(images,[0,-1]);
  assert.equal(base.pieces[0].texture,null);
  assert.equal(base.environment.sky,'preset');
  assert.deepEqual(base.pieces[1],full.pieces[1]);
  assert.equal(putMapImage(base,0,'file:///example.png'),false);
  for(const item of staged.images)assert.equal(putMapImage(base,item.index,item.source),true);
  assert.deepEqual(base,full);
  assert.equal(mapCode(JSON.stringify(base)),mapCode(JSON.stringify(full)));
});

test('the guest becomes ready on the core and applying the panorama does not rebuild physics',async()=>{
  const T=await import('three');
  const {connectMaps}=await import('../gorilla-lab/custom-maps.js');
  const {prepareProgressiveMap}=await import('../gorilla-lab/progressive-map.js');
  const original=globalThis.document;
  globalThis.document={querySelector:()=>({})};
  try{
    let resets=0,environment;
    const arena={boxes:[],bakeLightmap(){},setEnvironment(value){environment=value;},mapMaterial:()=>new T.MeshStandardMaterial()};
    const maps=connectMaps({scene:new T.Scene(),arena,boot:new Vector3(),onReset(){resets++;},onVisual(){},getLevel:()=>0,defaultObjects:[]});
    const image='data:image/png;base64,'+'a'.repeat(200);
    const map=parseMap({format:'gorilla-lab-map',version:1,name:'Lune',environment:{sky:'image',skyImage:image},pieces:[makePiece()]});
    const transfer=prepareProgressiveMap(map),id=mapCode('custom-'+mapCode(JSON.stringify(map)));
    assert.equal(await maps.loadRoomCore(await transfer.core,id,()=>true),1);
    assert.equal(maps.roomMapId,id);
    assert.equal(environment.sky,'preset');
    assert.equal(resets,1);
    const collider=arena.boxes[0];
    assert.equal(maps.loadRoomImage(-1,image,id),true);
    assert.equal(arena.boxes[0],collider);
    assert.equal(resets,1);
    assert.equal(maps.roomMapId,null);
    assert.equal(mapCode(maps.signature),id);
    assert.equal(environment.skyImage,image);
  }finally{
    if(original===undefined)delete globalThis.document;
    else globalThis.document=original;
  }
});

test('the direct channel waits for the core to be applied before sending lossless binary images',async()=>{
  const {createDirectMapSession}=await import('../gorilla-lab/direct-map.js');
  const original=globalThis.RTCPeerConnection;
  const connections=[];
  const channel=()=>({readyState:'connecting',bufferedAmount:0,close(){this.readyState='closed';},
    send(data){queueMicrotask(()=>this.peer.onmessage?.({data}));}});
  const down=channel(),up=channel();
  down.peer=up;up.peer=down;
  globalThis.RTCPeerConnection=class{
    constructor(){connections.push(this);this.iceGatheringState='complete';}
    async createOffer(){return {type:'offer',sdp:'offer'};}
    async createAnswer(){return {type:'answer',sdp:'answer'};}
    async setLocalDescription(data){this.localDescription=data;}
    async setRemoteDescription(data){
      if(data.type==='offer')this.ondatachannel({channel:up});
      else{
        down.readyState=up.readyState='open';
        down.onopen();up.onopen();
      }
    }
    createDataChannel(){return down;}
    close(){}
  };
  const core='gzip:abc';
  const image='data:image/png;base64,'+Buffer.alloc(25_003,177).toString('base64');
  let host,guest,received;
  try{
    const parts=[];
    const finished=new Promise(resolve=>{received=resolve;});
    guest=createDirectMapSession({target:1234567,map:1,onSource:async(source,section)=>{
      parts.push([section,source]);
      if(section==='core')return 1;
      received();
      return true;
    }});
    host=createDirectMapSession({target:2345678,map:1,upload:{full:Promise.resolve(null),
      progressive:{core:Promise.resolve(core),images:[{index:-1,source:image}]}}});
    await host.accept({type:'offer',sdp:'offer'});
    assert.equal(parts.length,0);
    await guest.accept({type:'answer',sdp:'answer'});
    let timer;
    try{
      await Promise.race([finished,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No image arrived')),1000);})]);
    }finally{clearTimeout(timer);}
    assert.deepEqual(parts,[['core',core],['image:-1',image]]);
  }finally{
    guest?.close();host?.close();
    if(original===undefined)delete globalThis.RTCPeerConnection;
    else globalThis.RTCPeerConnection=original;
  }
});

test('a sideways box held by either a local player or an invited player can push off the floor',()=>{
  const cases=[{held:{}},{remoteHeld:17}];
  const shape=boxCollider(new Vector3(.22,.09,.12));
  const floor=floorBox();
  for(const grip of cases){
    const hand={...grip,mesh:{quaternion:new Quaternion()},valid:true,target:new Vector3(),
      hasSupport:true,supportShape:shape,supportOffset:new Vector3(0,-.18,0),supportRotation:new Quaternion()};
    const locomotion=new GorillaLocomotion(Vector3,[hand],palmContact);
    const velocity=new Vector3(),movement=new Vector3(),rig=new Vector3(),head=new Vector3();
    let launch=false;
    for(let i=0;i<14;i++){
      hand.target.set(-i*.01,.41-i*.028,0).add(rig);
      head.set(0,.85,0).add(rig);
      locomotion.move({head,dt:1/90,gravity:9.81,settings:{arms:5,grip:5,slide:3,jump:5,weight:5},
        boxes:[floor],velocity,movement,reach:1.2});
      rig.add(movement);
      launch||=locomotion.finish(movement,velocity).launched;
      if(launch)break;
    }
    assert.ok(launch && velocity.y>0);
  }
});

test('item state shares the object packet without changing its color or record size',async()=>{
  const {encodeObjectState,encodeAvatar,decodeAvatar,encodePose}=await import('../gorilla-lab/cloud-link.js');
  const {Color}=await import('three');
  const stamp=Date.now();
  const base=encodePose({time:stamp,id:1234567,x:0,y:0,z:0,yaw:0,map:4321},true);
  const body={netId:12,netType:8,mesh:{position:new Vector3(),quaternion:new Quaternion(),material:{color:new Color(0xbd6140)}},
    velocity:new Vector3(),angular:new Vector3(),itemState:3};
  const record=encodeObjectState(body,true);
  assert.equal(record.length,encodeObjectState({...body,itemState:0},true).length);
  const avatar={head:new Quaternion()};
  const packet=encodeAvatar(base,avatar,{full:true,records:[record]},{version:6,ready:true});
  const decoded=decodeAvatar(packet,stamp).objects.records[0];
  assert.equal(decoded.itemState,3);
  assert.equal(decoded.color,0xbd6140);
});

test('the phone only responds inside physical key areas and a bite shrinks its collision hull',async()=>{
  const {phoneKeyAt,itemShape}=await import('../gorilla-lab/held-items.js');
  assert.equal(phoneKeyAt(new Vector3(-.03,.0475,.014)),0);
  assert.equal(phoneKeyAt(new Vector3(0,-.0575,.014)),10);
  assert.equal(phoneKeyAt(new Vector3(-.015,.0475,.014)),-1);
  const shape=boxCollider(new Vector3(.28,.05,.05));
  const chewed=itemShape({id:'bread',shape},true,2);
  assert.ok(Math.abs(Math.max(...chewed.vertices.map(p=>p.x))-.14)<1e-6);
});

test('each lit torch has a beam and adds a separate dynamic light',async()=>{
  const {Scene,Object3D}=await import('three');
  const {createHeldItems}=await import('../gorilla-lab/held-items.js');
  const scene=new Scene(),items=createHeldItems(scene,()=>null,assert.fail);
  const slots=scene.children.filter(light=>light.isSpotLight);
  assert.equal(slots.length,6);
  const lamps=Array.from({length:4},()=>new Object3D());
  items.beginLights();
  for(const lamp of lamps)items.considerLight(lamp,true,new Vector3());
  items.update(.016);
  assert.equal(scene.children.filter(light=>light.isSpotLight&&light.intensity>0).length,4);
  for(const lamp of lamps)assert.equal(lamp.children[0].children.length,2);
  items.beginLights();items.considerLight(lamps[0],false,new Vector3());
  items.considerLight(lamps[1],true,new Vector3());items.update(.016);
  assert.equal(scene.children.filter(light=>light.isSpotLight&&light.intensity>0).length,1);
  assert.equal(lamps[0].children[0].visible,false);
  items.beginLights();
  for(const lamp of [...lamps,...Array.from({length:6},()=>new Object3D())])items.considerLight(lamp,true,new Vector3());
  items.update(.016);
  assert.deepEqual(scene.children.filter(light=>light.isSpotLight),slots);
});

test('the phone distinguishes camera switching, capture and the narrow home control',async()=>{
  const {phoneTap}=await import('../gorilla-lab/phone-ui.js');
  assert.equal(phoneTap('camera',204,311),'flip');
  assert.equal(phoneTap('camera',120,311),'shutter');
  assert.equal(phoneTap('photos',65,385),null);
  assert.equal(phoneTap('photos',120,359),null);
  assert.equal(phoneTap('photos',120,385),'home');
});

test('flashlights use a fixed shadow pool and their beam stops at solid walls and props',async()=>{
  const {Scene}=await import('three');
  const {createHeldItems}=await import('../gorilla-lab/held-items.js');
  const scene=new Scene(),renderer={shadowMap:{needsUpdate:false}};
  const items=createHeldItems(scene,()=>null,assert.fail,renderer);
  const lamp=new Object3D(),eye=new Vector3();
  const wall={position:new Vector3(0,.69,0),quaternion:new Quaternion(),half:new Vector3(2,.004,2)};
  wall.min=wall.half.clone().negate();wall.shape=boxCollider(wall.half);
  items.beginLights();items.considerLight(lamp,true,eye);items.update(.016,[wall]);
  const beam=lamp.children[0].children[1];
  assert.ok(beam.scale.y<.25);
  const slots=scene.children.filter(light=>light.isSpotLight);
  assert.equal(slots.length,6);
  assert.ok(slots.every(light=>light.castShadow));
  assert.equal(slots.filter(light=>light.shadow.needsUpdate).length,1);
  assert.equal(renderer.shadowMap.needsUpdate,true);
  const prop=new Object3D();
  prop.position.y=1.6;
  const shape=boxCollider(new Vector3(.2,.1,.2));
  items.update(.09,[],[{objectBody:{mesh:prop,shape,radius:shape.radius}}]);
  assert.ok(beam.scale.y>.35&&beam.scale.y<.5);
  items.update(.09);
  assert.equal(beam.scale.y,1);
});

test('phone photos reassemble out of order and remain associated with their object',async()=>{
  const {createPhoneShare,splitPhoto}=await import('../gorilla-lab/phone-share.js');
  const bytes=new Uint8Array(4420);
  bytes.set(new TextEncoder().encode('RIFF0000WEBPVP8 '));
  bytes.set([0x9d,1,0x2a,240,0,150,0],23);
  const source=Buffer.from(bytes).toString('base64');
  const parts=splitPhoto(19,'abcdef123456',source);
  assert.equal(parts.length,3);
  const host=createPhoneShare();
  for(const part of parts)assert.equal(host.receive(part,5,0,()=>false),null);
  let result;
  for(const part of parts.toReversed())result=host.receive(part,5,1,id=>id===19);
  assert.deepEqual(result,{id:19,revision:'abcdef123456',source});
  assert.ok(host.publish(result.id,result.source,1));
  assert.equal(host.get(19),source);
  assert.equal(host.get(20),undefined);
  assert.ok(host.frame(2).startsWith('photo:19:'));
  host.sent(2);
  assert.equal(host.frame(102),null);
  bytes[27]=1;
  assert.deepEqual(splitPhoto(19,'abcdef123456',Buffer.from(bytes).toString('base64')),[]);
});

test('the hand rig retains thickness at the wrist when the controller rolls and bends',async()=>{
  const {MeshBasicMaterial}=await import('three');
  const {createHandSkin}=await import('../gorilla-lab/hand-skin.js');
  const {createBodySkin}=await import('../gorilla-lab/body-skin.js');
  const material=new MeshBasicMaterial();
  const skins=['left','right'].map(side=>createHandSkin(side,material,{openWrist:true}));
  const rig=createBodySkin(material,skins.map(s=>({geometry:s.mesh.geometry,wristIndices:s.wristIndices})));
  for(const pitch of [-Math.PI/2,0,Math.PI/2])for(const roll of [-Math.PI/2,0,Math.PI/2]){
    const hands=skins.map((s,i)=>{
      s.pose([1,1,1]);
      return {position:new Vector3(i?.42:-.42,.02,-.44),quaternion:new Quaternion().setFromEuler(new Euler(pitch,0,roll))};
    });
    rig.pose(hands,.48,.87,.71,true);
    const vertices=rig.mesh.geometry.attributes.position;
    for(const ring of [108,114,120]){
      const a=new Vector3().fromBufferAttribute(vertices,ring);
      const b=new Vector3().fromBufferAttribute(vertices,ring+3);
      assert.ok(a.distanceTo(b)>.025);
    }
    assert.ok(vertices.array.every(Number.isFinite));
  }
});

test('a sculpted body survives map transfer and deforms as one mesh with animation keys',async()=>{
  const {sculptGeometry,sculptVertices,sculptRig,playSculptClip}=await import('../gorilla-lab/sculpt-rig.js');
  const {normalizeSculpt,sculptPose}=await import('../gorilla-lab/sculpt-format.js');
  const {entityExercise}=await import('../gorilla-lab/entity-format.js');
  const {encodeRoomMapLink,decodeRoomMapLink}=await import('../gorilla-lab/room-map-link.js');
  for(const base of ['sphere','cube']){
    const source=sculptGeometry(base);
    const pose=sculptPose(),end=sculptPose();
    end[3][0]=85;
    source.attributes.position.setX(50,.49);
    const sculpt=normalizeSculpt({base,vertices:sculptVertices(source),clips:[[],[{duration:1,pose},{duration:1,pose:end}]]});
    source.dispose();
    const map=entityExercise();
    map.entities[0].sculpt=sculpt;
    const received=parseMap(await decodeRoomMapLink(await encodeRoomMapLink(map)));
    assert.deepEqual(received.entities[0].sculpt,sculpt);
    const rig=sculptRig(received.entities[0].sculpt);
    assert.equal(rig.mesh.geometry.index.count%3,0);
    const weights=rig.mesh.geometry.attributes.skinWeight;
    assert.ok(weights.array.every(Number.isFinite));
    const posedVertex=new Vector3(),rest=new Vector3();
    let index=0;
    for(let i=1;i<weights.count;i++){
      if(rig.mesh.geometry.attributes.position.getX(i)<rig.mesh.geometry.attributes.position.getX(index))index=i;
    }
    rig.mesh.getVertexPosition(index,rest);
    playSculptClip(rig,sculpt.clips[1],.5);
    rig.mesh.updateMatrixWorld(true);
    rig.mesh.getVertexPosition(index,posedVertex);
    assert.ok(posedVertex.distanceTo(rest)>.005);
    rig.dispose();
  }
});

test('custom contact can animate harmlessly or capture after the clip starts',async()=>{
  const {createEntitySimulation,entityState}=await import('../gorilla-lab/creature-runtime.js');
  const catches=[];
  const sim=createEntitySimulation(p=>catches.push(p.id));
  const player={id:2345678,x:0,y:.8,z:-.3},floor=floorBox();
  const definition={id:1,x:0,y:0,z:0,yaw:0,route:[],speed:1,sight:8};
  const run=count=>{for(let i=0;i<count;i++)sim.update(.067,[player],[floor]);};
  const clips=[[],[],[],[{duration:1}]];
  sim.set([{...definition,sculpt:{clips,contact:'animate'}}]);
  run(1);
  assert.equal(sim.poses[0].state,entityState.caught);
  run(40);
  assert.deepEqual(catches,[]);
  sim.set([{...definition,sculpt:{clips,contact:'kill'}}]);
  run(1);
  assert.equal(sim.poses[0].state,entityState.caught);
  assert.deepEqual(catches,[]);
  run(10);
  assert.deepEqual(catches,[player.id]);
});

test('a refined cube supports a thin brush and a continuous pull that bends into an elbow',async()=>{
  const {Mesh,MeshBasicMaterial,Raycaster,DoubleSide}=await import('three');
  const {sculptGeometry,sculptVertices,sculptRig}=await import('../gorilla-lab/sculpt-rig.js');
  const {sculptNeighbors,refineSculpt,sculptInfluence,shapeSculpt}=await import('../gorilla-lab/sculpt-brush.js');
  const {normalizeSculpt}=await import('../gorilla-lab/sculpt-format.js');
  const geometry=sculptGeometry('cube'),before=geometry.attributes.position.count;
  const material=new MeshBasicMaterial({side:DoubleSide}),mesh=new Mesh(geometry,material);
  const ray=new Raycaster(new Vector3(.29,.83,-3),new Vector3(0,0,1));
  let hit=ray.intersectObject(mesh)[0];
  const thinRadius=.012;
  const refine=(point,radius)=>{
    for(let i=0;i<4;i++)if(!refineSculpt(geometry,[point],radius*1.16,radius*.56))break;
    return sculptNeighbors(geometry);
  };
  let neighbors=refine(hit.point,thinRadius);
  hit=ray.intersectObject(mesh)[0];
  let pos=geometry.attributes.position.array;
  let weights=sculptInfluence(pos,neighbors,hit.point,thinRadius,[hit.face.a,hit.face.b,hit.face.c]);
  assert.ok(weights.length>0);
  const cut=weights.reduce((a,b)=>a[1]>b[1]?a:b)[0];
  const depth=pos[cut*3+2];
  shapeSculpt(pos,pos.slice(),geometry.attributes.normal.array,neighbors,weights,hit.point,'carve',new Vector3(),-.04);
  assert.ok(pos[cut*3+2]>depth+.005);
  geometry.computeVertexNormals();

  ray.set(new Vector3(3,1,.06),new Vector3(-1,0,0));
  hit=ray.intersectObject(mesh)[0];
  const radius=.14;
  neighbors=refine(hit.point,radius);pos=geometry.attributes.position.array;
  weights=sculptInfluence(pos,neighbors,hit.point,radius);
  const anchor=weights.reduce((a,b)=>a[1]>b[1]?a:b)[0],tip=new Vector3();
  for(const delta of [new Vector3(.033,0,0),new Vector3(0,-.033,0)]){
    for(let i=0;i<12;i++){
      tip.fromArray(pos,anchor*3);
      if(i%4===0){neighbors=refine(tip,radius);pos=geometry.attributes.position.array;}
      weights=sculptInfluence(pos,neighbors,tip,radius);
      shapeSculpt(pos,pos.slice(),geometry.attributes.normal.array,neighbors,weights,tip,'hook',delta,1);
    }
  }
  tip.fromArray(pos,anchor*3);
  assert.ok(tip.x>.79&&tip.y<.7);
  assert.ok(geometry.attributes.position.count>before);
  const indices=Array.from(geometry.index.array),edges=new Map();
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const a=indices[i+j],b=indices[i+(j+1)%3];
      const key=Math.min(a,b)+':'+Math.max(a,b);
      edges.set(key,(edges.get(key)??0)+1);
    }
  }
  assert.ok([...edges.values()].every(count=>count===2));
  const sculpt=normalizeSculpt({base:'cube',indices,vertices:sculptVertices(geometry)});
  assert.ok(sculpt);
  assert.equal(normalizeSculpt({...sculpt,indices:[...indices.slice(0,-1),100000]}),null);
  const rig=sculptRig(sculpt);
  assert.deepEqual(Array.from(rig.mesh.geometry.index.array),indices);
  assert.ok(rig.mesh.geometry.attributes.skinWeight.array.every(Number.isFinite));
  rig.dispose();geometry.dispose();material.dispose();
});

test('local mesh simplification preserves sharp edges, untouched regions and a closed mesh',async()=>{
  const {sculptGeometry,sculptVertices,sculptRig}=await import('../gorilla-lab/sculpt-rig.js');
  const {refineSculpt,simplifySculpt}=await import('../gorilla-lab/sculpt-brush.js');
  const {normalizeSculpt}=await import('../gorilla-lab/sculpt-format.js');
  const geometry=sculptGeometry('cube'),center=new Vector3(0,.68,-.335),radius=.22;
  const count=()=>geometry.attributes.position.count;
  const original=count();
  const positions=()=>sculptVertices(geometry).reduce((points,value,i,array)=>{
    if(i%3===0)points.add(array.slice(i,i+3).join(','));
    return points;
  },new Set());
  const before=positions();
  assert.ok(refineSculpt(geometry,[center],radius*.65,.024));
  assert.ok(count()>original);
  const refined=count();
  assert.ok(simplifySculpt(geometry,[center],radius,.115));
  assert.ok(count()<refined);
  for(let i=0;i<8;i++)simplifySculpt(geometry,[center],radius,.13);
  assert.ok(count()<original);
  const after=positions();
  for(const key of before){
    const [x,y,z]=key.split(',').map(n=>n/1000);
    if(center.distanceTo(new Vector3(x,y,z))>radius+.002)assert.ok(after.has(key));
  }
  const cubeEdge=new Vector3(0,.055,-.335);
  const edgeBefore=positions();
  simplifySculpt(geometry,[cubeEdge],.12,.15);
  const edgeAfter=positions();
  for(const key of edgeBefore)if(key.endsWith(',55,-335'))assert.ok(edgeAfter.has(key));
  const indices=Array.from(geometry.index.array),edgeFaces=new Map();
  for(let i=0;i<indices.length;i+=3){
    const triangle=indices.slice(i,i+3);
    assert.equal(new Set(triangle).size,3);
    for(let j=0;j<3;j++){
      const a=triangle[j],b=triangle[(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
      const edge=edgeFaces.get(key)??{uses:0,dir:0};
      edge.uses++;edge.dir+=Math.sign(a-b);edgeFaces.set(key,edge);
    }
  }
  assert.ok([...edgeFaces.values()].every(edge=>edge.uses===2&&edge.dir===0));
  const sculpt=normalizeSculpt({base:'cube',indices,vertices:sculptVertices(geometry)});
  assert.ok(sculpt);
  const rig=sculptRig(sculpt);
  assert.equal(rig.mesh.geometry.attributes.position.count,count());
  rig.dispose();geometry.dispose();
});

test('a sculpt handoff places the saved entity in the map and keeps its preview across tabs',async t=>{
  const {Scene}=await import('three');
  const {createEntityEditor}=await import('../gorilla-lab/editor-entities.js');
  const {entityExercise}=await import('../gorilla-lab/entity-format.js');
  const {sculptGeometry,sculptVertices}=await import('../gorilla-lab/sculpt-rig.js');
  class Element{
    constructor(){this.children=[];}
    append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
    replaceChildren(...children){this.children=[];this.append(...children);}
    add(child){this.append(child);}
    setAttribute(){}
  }
  const geometry=sculptGeometry('cube');
  const sculpt={base:'cube',vertices:sculptVertices(geometry),color:'#572734'};
  geometry.dispose();
  const globals={
    document:{createElement:()=>new Element()},
    Option:class extends Element{constructor(text,value){super();Object.assign(this,{textContent:text,value});}},
    window:{addEventListener(){}},
    location:{search:''},
    localStorage:{getItem:()=>JSON.stringify([{id:'sculpt-test',name:'Mon monstre',sculpt}])},
  };
  const originals=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [name,value] of Object.entries(globals))Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>{for(const [name,descriptor] of Object.entries(originals)){
    if(descriptor)Object.defineProperty(globalThis,name,descriptor);
    else delete globalThis[name];
  }});
  const map=parseMap({...entityExercise(),entities:[]}),scene=new Scene();
  let saved;
  const editor=createEntityEditor({container:new Element(),scene,getMap:()=>map,
    getPoint:()=>({x:0,y:0,z:0}),remember(){},save(){saved=JSON.stringify(map);},render(){}});
  editor.setVisible(true);
  assert.ok(editor.startSculptPlacement('missing'));
  assert.equal(editor.startSculptPlacement('sculpt-test'),null);
  assert.ok(editor.placing);
  assert.equal(map.entities,undefined);
  assert.equal(editor.place({x:2,y:.4,z:-2}),'Mon monstre');
  assert.equal(editor.placing,false);
  const entity=parseMap(saved).entities[0];
  assert.deepEqual([entity.x,entity.y,entity.z],[2,.4,-2]);
  assert.equal(entity.sculptId,'sculpt-test');
  assert.deepEqual(entity.sculpt.vertices,sculpt.vertices);
  assert.equal(entity.sculpt.color,sculpt.color);
  const {Raycaster}=await import('three');
  const ray=new Raycaster(new Vector3(2,1,-5),new Vector3(0,0,1));
  assert.equal(editor.hit(ray)?.id,entity.id);
  assert.equal(editor.startSculptPlacement('sculpt-test'),null);
  editor.place({x:7,y:.4,z:-2});
  assert.notEqual(editor.selectedId,entity.id);
  assert.equal(editor.select(editor.hit(ray).id),true);
  assert.equal(editor.selectedId,entity.id);
  assert.ok(scene.children[0].children.some(node=>node.isBoxHelper||node.type==='BoxHelper'));
  editor.setVisible(false);
  let visibleMesh;
  scene.traverseVisible(node=>{if(node.isSkinnedMesh&&node.parent.userData.entityId===entity.id)visibleMesh=node;});
  assert.ok(visibleMesh);
  assert.ok(visibleMesh.getWorldPosition(new Vector3()).distanceTo(new Vector3(2,.4,-2))<1e-6);
});

test('ground creatures land from twenty metres and resume patrolling a heightfield',async()=>{
  const {createEntitySimulation}=await import('../gorilla-lab/creature-runtime.js');
  const {normalizeEntities}=await import('../gorilla-lab/entity-format.js');
  const [ground,flying]=normalizeEntities([
    {x:-64,y:20,z:-64,route:[{x:-59,y:18,z:-64}]},
    {x:-64,y:20,z:-62,flying:true,route:[{x:-64,y:23,z:-62}]},
  ]);
  const sim=createEntitySimulation();
  sim.set([ground,flying]);
  const terrain={heightfield:true,xMin:-100,xMax:100,zMin:-100,zMax:100,height:()=>0};
  for(let i=0;i<80;i++)sim.update(.067,[],[terrain]);
  assert.equal(sim.poses[0].y,0);
  assert.ok(sim.poses[0].x>-62);
  assert.ok(sim.poses[1].y>22);
});

test('low-detail terrain geometry reduces render triangles without changing the collider',async()=>{
  const {terrainGeometry,reducedTerrainGeometry,terrainCollider}=await import('../gorilla-lab/terrain-edit.js');
  const piece={x:0,y:0,z:0,w:512,d:512,terrain:{detail:256,amplitude:0,seed:7}};
  const full=terrainGeometry(piece),reduced=reducedTerrainGeometry(piece,128);
  assert.equal(full.index.count,256*256*6);
  assert.equal(reduced.index.count,full.index.count/4);
  assert.equal(piece.terrain.detail,256);
  assert.equal(terrainCollider(piece,{geometry:reduced}).height(-64,-64),0);
  full.dispose();reduced.dispose();
});

test('Blackwater imports and Larry completes a four-deck patrol on its solid geometry',async()=>{
  const {blackwaterLab}=await import('../gorilla-lab/blackwater-lab.js');
  const {createEntitySimulation}=await import('../gorilla-lab/creature-runtime.js');
  const map=parseMap(JSON.stringify(blackwaterLab()));
  assert.equal(map.entities[0].look,'larry');
  assert.equal(map.soundZones.length,4);
  const boxes=map.pieces.filter(p=>p.solid).map(p=>({position:new Vector3(p.x,p.y,p.z),
    half:new Vector3(p.w/2,p.h/2,p.d/2),quaternion:new Quaternion()}));
  const sim=createEntitySimulation(),reached=new Set(),decks=new Set();
  sim.set(map.entities);
  for(let i=0;i<1850;i++){
    sim.update(.067,[],boxes);
    const {waypoint,y}=sim.poses[0];
    reached.add(waypoint);
    if(Math.abs(y/4-Math.round(y/4))<.001)decks.add(Math.round(y));
  }
  assert.deepEqual([...decks].sort((a,b)=>a-b),[-12,-8,-4,0]);
  assert.equal(reached.size,map.entities[0].route.length);
});

test('Larry waits when watched at range and gives chase when the player turns away',async()=>{
  const {createEntitySimulation,entityState}=await import('../gorilla-lab/creature-runtime.js');
  const captures=[];
  const sim=createEntitySimulation(player=>captures.push(player.id));
  sim.set([{id:1,x:0,y:0,z:0,yaw:0,sight:13,speed:2,look:'larry',route:[]}]);
  const player={id:8,x:0,y:1,z:-4,yaw:Math.PI};
  const boxes=[{heightfield:true,xMin:-10,xMax:10,zMin:-10,zMax:10,height:()=>0}];
  for(let i=0;i<3;i++)sim.update(.067,[player],boxes);
  assert.equal(sim.poses[0].state,entityState.patrol);
  player.yaw=0;
  for(let i=0;i<45;i++)sim.update(.067,[player],boxes);
  assert.deepEqual(captures,[8]);
});

test('Blackwater lamps illuminate the spawn and stay on across decks',async()=>{
  const {Scene}=await import('three');
  const {blackwaterLab}=await import('../gorilla-lab/blackwater-lab.js');
  const {createMapLights,mapLampMaterial}=await import('../gorilla-lab/map-lights.js');
  const map=parseMap(blackwaterLab());
  const fixtures=map.pieces.filter(piece=>piece.lamp);
  assert.equal(fixtures.length,18);
  const scene=new Scene(),lights=createMapLights(scene);
  lights.set(map.pieces);
  const active=()=>scene.children[0].children.flatMap(light=>light.isGroup?light.children:[light]).filter(light=>light.intensity>0);
  lights.update({x:map.spawn.x,y:1.6,z:map.spawn.z});
  assert.ok(active().some(light=>Math.hypot(light.position.x-map.spawn.x,light.position.z-map.spawn.z)<3));
  assert.equal(active().length,18);
  const levels=active().map(light=>light.intensity);
  assert.ok(new Set(levels).size>1);
  lights.update({x:12,y:-6.4,z:-9});
  assert.ok(active().length>0);
  assert.deepEqual(active().map(light=>light.intensity),levels);
  assert.equal(map.pieces.filter(p=>p.model?.assetId==='spawn-flashlight').length,4);
  assert.equal(new Set(map.pieces.map(p=>p.texture).filter(Boolean)).size,9);
  assert.equal(mapLampMaterial(fixtures[0]).toneMapped,false);
  const normalized=parseMap({...map,pieces:[{...fixtures[0],lamp:undefined}]});
  assert.ok(normalized.pieces[0].lamp);
  lights.set([]);
  assert.equal(active().length,0);
});

test('Larry has a single connected textured rig and detects players close behind him',async()=>{
  const {createLarryRig}=await import('../gorilla-lab/larry-model.js');
  const {createEntitySimulation,entityState}=await import('../gorilla-lab/creature-runtime.js');
  const rig=createLarryRig(),geometry=rig.mesh.geometry;
  assert.ok(rig.mesh.isSkinnedMesh&&geometry.attributes.uv);
  const neighbors=Array.from({length:geometry.attributes.position.count},()=>[]);
  const index=geometry.index.array;
  for(let i=0;i<index.length;i+=3){
    for(let j=0;j<3;j++){
      const a=index[i+j],b=index[i+(j+1)%3];neighbors[a].push(b);neighbors[b].push(a);
    }
  }
  const seen=new Set([0]),queue=[0];
  for(let i=0;i<queue.length;i++)for(const next of neighbors[queue[i]])if(!seen.has(next)){seen.add(next);queue.push(next);}
  assert.equal(seen.size,neighbors.length);
  rig.dispose();
  const sim=createEntitySimulation();
  sim.set([{id:1,x:0,y:0,z:0,yaw:0,sight:13,speed:2,look:'larry',route:[]}]);
  sim.update(.067,[{id:8,x:0,y:1,z:3,yaw:Math.PI}],[
    {heightfield:true,xMin:-10,xMax:10,zMin:-10,zMax:10,height:()=>0},
  ]);
  assert.equal(sim.poses[0].state,entityState.chase);
});

test('empty sculpt clips animate an imported creature and editable presets retain the Larry texture',async()=>{
  const {Scene}=await import('three');
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {createEntityVisuals}=await import('../gorilla-lab/creature-visuals.js');
  const {normalizeSculpt}=await import('../gorilla-lab/sculpt-format.js');
  for(const look of ['sentinelle','vigie','larry'])assert.ok(normalizeSculpt(sculptPreset(look).sculpt));
  const sculpt=normalizeSculpt({...sculptPreset('larry').sculpt,clips:[]});
  assert.equal(sculpt.skinTexture,'larry');
  const scene=new Scene(),visual=createEntityVisuals(scene);
  visual.set([{id:1,look:'larry',sculpt}]);
  visual.draw([{id:1,x:0,y:0,z:0,yaw:0,state:0}],.016);
  visual.draw([{id:1,x:.2,y:0,z:0,yaw:0,state:0}],.016);
  const mesh=scene.children[0].children[0];
  assert.ok(Math.abs(mesh.skeleton.bones[2].rotation.x)>.05);
  visual.clear();
});

test('an editable projector survives map export and follows fixture rotation',async()=>{
  const {Scene}=await import('three');
  const {createMapLights}=await import('../gorilla-lab/map-lights.js');
  const map=parseMap({format:'gorilla-lab-map',version:1,pieces:[{name:'Projecteur',x:4,y:3,z:2,
    solid:false,yaw:90,lamp:{kind:'spot',color:'#ffeeaa',angle:40,power:52,range:8,permanent:true}}]});
  const scene=new Scene(),lighting=createMapLights(scene);
  lighting.set(parseMap(JSON.stringify(map)).pieces);
  const lights=[];scene.traverse(node=>{if(node.isSpotLight)lights.push(node);});
  assert.equal(lights.length,1);
  const [spot]=lights;
  assert.ok(spot.target.position.x<spot.position.x-.99);
  assert.equal(spot.distance,8);
  assert.equal(spot.intensity,52);
});

test('projectors keep large user values, support narrow beams and glare only towards the viewer',async()=>{
  const {Scene}=await import('three');
  const {createMapLights}=await import('../gorilla-lab/map-lights.js');
  const fixture={name:'Projecteur',x:0,y:2,z:0,solid:false,lamp:{kind:'spot',color:'#ffeeaa',
    angle:1,power:4500,range:150,permanent:true}};
  const input={format:'gorilla-lab-map',version:1,pieces:[fixture,
    {...fixture,x:30,lamp:{...fixture.lamp,angle:100000}},
    {...fixture,x:-30,lamp:{...fixture.lamp,enabled:false}}]};
  const map=parseMap(JSON.stringify(parseMap(input)));
  assert.equal(map.pieces[0].lamp.power,4500);
  assert.equal(map.pieces[0].lamp.range,150);
  assert.equal(map.pieces[0].lamp.angle,1);
  assert.equal(map.pieces[1].lamp.angle,100000);
  const scene=new Scene(),lighting=createMapLights(scene);
  lighting.set(map.pieces);
  lighting.update({x:0,y:2,z:-5},false,new Vector3(0,0,1));
  assert.ok(scene.children.some(node=>node.isSprite&&node.visible));
  lighting.update({x:0,y:2,z:-5},false,new Vector3(0,0,-1));
  assert.ok(!scene.children.some(node=>node.isSprite&&node.visible));
  let active=0;scene.traverse(node=>{if(node.isLight&&node.intensity>0)active++;});
  assert.equal(active,2);
});

test('regional creature textures and independent light dispersion survive map normalization',async()=>{
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {Scene}=await import('three');
  const {createMapLights}=await import('../gorilla-lab/map-lights.js');
  const sample='data:image/png;base64,AAAA';
  const map=parseMap({format:'gorilla-lab-map',version:1,
    entities:[{x:0,y:0,z:0,sculpt:{...sculptPreset('vigie').sculpt,textures:{head:sample,arms:sample,other:sample}}}],
    pieces:[{x:0,y:1,z:0,lamp:{kind:'spot',angle:36,dispersion:78,permanent:true}}]});
  const reloaded=parseMap(JSON.stringify(map));
  assert.deepEqual(reloaded.entities[0].sculpt.textures,{head:sample,arms:sample});
  const scene=new Scene(),lighting=createMapLights(scene);
  lighting.set(reloaded.pieces);
  const active=[];scene.traverse(node=>{if(node.isSpotLight)active.push(node);});
  assert.equal(active[0].penumbra,.78);
  assert.ok(Math.abs(active[0].angle-Math.PI/10)<.00001);
});

test('custom child bones survive export, animate and can trigger a scare without elimination',async()=>{
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {sculptRig,playSculptClip}=await import('../gorilla-lab/sculpt-rig.js');
  const {createEntitySimulation}=await import('../gorilla-lab/creature-runtime.js');
  const raw=sculptPreset('vigie').sculpt;
  raw.extraBones=[{parent:2,name:'Griffe'}];
  raw.pivots.push([-.3,.5,0]);
  raw.clips[3][0].pose.push([42,0,0]);
  raw.screamer={enabled:true,volume:.4,duration:.9};
  raw.contact='animate';
  const map=parseMap({format:'gorilla-lab-map',version:1,pieces:[],entities:[{x:0,y:0,z:0,sculpt:raw}]});
  const entity=parseMap(JSON.stringify(map)).entities[0];
  const rig=sculptRig(entity.sculpt);
  assert.equal(rig.bones[20].parent,rig.bones[2]);
  playSculptClip(rig,entity.sculpt.clips[3],0,false);
  assert.ok(Math.abs(rig.bones[20].rotation.x-42*Math.PI/180)<.0001);
  rig.dispose();
  const contacts=[];
  const sim=createEntitySimulation((player,hit)=>contacts.push([player.id,hit.definition.sculpt.contact]));
  sim.set([entity]);
  sim.update(.067,[{id:1234567,x:0,y:.8,z:-.3}],[{heightfield:true,xMin:-10,xMax:10,zMin:-10,zMax:10,height:()=>0}]);
  assert.deepEqual(contacts,[[1234567,'animate']]);
  assert.equal(sim.poses[0].captureSeq,1);
});

test('animation timeline holds, interpolates, inserts and reorders poses at precise times',async()=>{
  const {keyTimes,clipDuration,sampleSculptClip,moveSculptKey,insertSculptKey}=await import('../gorilla-lab/sculpt-timeline.js');
  const keys=[{duration:1,hold:.4,curve:'linear',pose:[[0,0,0]]},
    {duration:1,curve:'step',pose:[[60,0,0]]},{duration:1,pose:[[-30,0,0]]}];
  assert.equal(sampleSculptClip(keys,.39,false)[0][0],0);
  assert.ok(Math.abs(sampleSculptClip(keys,.7,false)[0][0]-30)<.00001);
  assert.equal(sampleSculptClip(keys,1.7,false)[0][0],60);
  assert.equal(sampleSculptClip(keys,2,false)[0][0],-30);
  const inserted=insertSculptKey(keys,.65,{duration:.35,pose:[[25,0,0]]});
  assert.equal(inserted.index,1);
  assert.deepEqual(keyTimes(inserted.frames),[0,.65,1,2]);
  assert.equal(clipDuration(inserted.frames),3);
  const moved=moveSculptKey(inserted.frames,1,2.5);
  assert.equal(moved.index,3);
  assert.deepEqual(keyTimes(moved.frames),[0,1,2,2.5]);
  assert.equal(clipDuration(moved.frames),3);
});

test('closing the timeline interpolates translations and preserves authored key times on resize',async()=>{
  const {clipDuration,keyTimes,resizeSculptClip,sampleSculptClip,removeSculptKey}=await import('../gorilla-lab/sculpt-timeline.js');
  const start={duration:1,pose:[[0,0,0]]};
  const end={duration:1,hold:.5,curve:'step',pose:[[0,45,0]],offsets:[[0,0,-.5]]};
  const keys=resizeSculptClip([start,end],3);
  assert.equal(clipDuration(keys),3);
  assert.deepEqual(keyTimes(keys),[0,1]);
  assert.ok(sampleSculptClip(keys,2.8,true,'offsets')[0][2]>-.1);
  assert.equal(sampleSculptClip(keys,3,true)[0][1],0);
  assert.equal(sampleSculptClip(keys,3,false,'offsets')[0][2],-.5);
  assert.equal(clipDuration(removeSculptKey(keys,1)),3);
});

test('an entity wanders within its radius and the host rotates saved idle variants',async()=>{
  const {createEntitySimulation}=await import('../gorilla-lab/creature-runtime.js');
  const {normalizeEntities}=await import('../gorilla-lab/entity-format.js');
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {defaultSculptClips}=await import('../gorilla-lab/sculpt-motion.js');
  const presets=defaultSculptClips();
  const model={...sculptPreset('vigie').sculpt,variantClips:{4:presets[4],5:presets[5]},
    motionGroups:{0:{shuffle:true,repeats:1}}};
  const definitions=normalizeEntities([
    {x:0,y:0,z:0,flying:true,wanderRadius:3},
    {x:8,y:0,z:0,flying:true,sculpt:model},
  ]);
  const sim=createEntitySimulation(),slots=new Set();
  sim.set(definitions);
  let furthest=0;
  for(let i=0;i<520;i++){
    sim.update(.067,[],[]);
    const [wandering,resting]=sim.poses;
    furthest=Math.max(furthest,Math.hypot(wandering.x,wandering.z));
    slots.add(resting.animationSlot);
  }
  assert.ok(furthest>.5&&furthest<=3);
  assert.ok(slots.has(4)&&slots.has(5));
});

test('a moving player behind a creature triggers the authored hearing alert',async()=>{
  const {createEntitySimulation,entityState}=await import('../gorilla-lab/creature-runtime.js');
  const {normalizeEntities}=await import('../gorilla-lab/entity-format.js');
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {defaultSculptClips}=await import('../gorilla-lab/sculpt-motion.js');
  for(const enabled of [false,true]){
    const sculpt={...sculptPreset('vigie').sculpt,variantClips:{14:defaultSculptClips()[14]}};
    const sim=createEntitySimulation();
    sim.set(normalizeEntities([{x:0,y:0,z:0,yaw:0,flying:true,hearing:enabled?4:0,sculpt}]));
    const player={id:1,x:0,y:1.1,z:2.4};
    sim.update(.067,[player],[]);
    player.z+=.2;
    for(let i=0;i<4;i++)sim.update(.067,[player],[]);
    assert.equal(sim.poses[0].state,enabled?entityState.search:entityState.patrol);
    if(enabled)assert.equal(sim.poses[0].animationSlot,14);
  }
});

test('sculpt paint zones retain facing, erasure and layer order after map export',async()=>{
  const {buildSculptPaintLayers,paintedSculptMaterial}=await import('../gorilla-lab/sculpt-surface-paint.js');
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const tile='data:image/webp;base64,AA==';
  const sculpt=sculptPreset('vigie').sculpt;
  sculpt.paintZones=[
    {name:'Torse',texture:tile,stamps:[[0,1,0,0,0,-1,.2]]},
    {name:'Marque',texture:tile,stamps:[[0,1,0,0,0,-1,.15],[0,1,0,0,0,-1,-.02]]},
  ];
  const map=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:[],entities:[{x:0,y:0,z:0,sculpt}]}));
  const zones=map.entities[0].sculpt.paintZones;
  assert.deepEqual(zones,sculpt.paintZones);
  const layers=buildSculptPaintLayers(zones,new Map([[0,1],[1,2]]));
  const front={x:0,y:0,z:-1},back={x:0,y:0,z:1};
  assert.equal(paintedSculptMaterial(layers,{x:0,y:1,z:0},front),1);
  assert.equal(paintedSculptMaterial(layers,{x:.09,y:1,z:0},front),2);
  assert.equal(paintedSculptMaterial(layers,{x:.09,y:1,z:0},back),undefined);
});

test('sculpt paint mixes independent zone weights with soft edges and shaped strokes',async()=>{
  const {buildSculptPaintLayers,sampleSculptPaint}=await import('../gorilla-lab/sculpt-surface-paint.js');
  const slots=new Map([[0,1],[1,2]]);
  const zones=[{stamps:[[0,0,0,0,0,1,.2]]},{
    stamps:[[0,0,0,0,0,1,.2,2,0,.8,0,0]],
  }];
  const weights=new Float32Array(4);
  const sample=(x,y)=>{
    weights.fill(0);
    sampleSculptPaint(buildSculptPaintLayers(zones,slots),{x,y,z:0},{x:0,y:0,z:1},weights,0);
    return Array.from(weights);
  };
  const center=sample(0,0);
  assert.equal(center[0],1);
  assert.ok(Math.abs(center[1]-.8)<1e-6);
  const edge=sample(.15,.15);
  assert.equal(edge[0],0);
  assert.ok(edge[1]>0&&edge[1]<.2);
  zones[1].stamps.push([0,0,0,0,0,1,.1,0,1,1,0,1]);
  assert.equal(sample(0,0)[1],.5);
  zones[1].stamps.push([0,0,0,0,0,1,-.1,0,1,.5,0,0]);
  assert.equal(sample(0,0)[1],.25);
  zones[1].stamps=[[0,0,0,0,0,1,.2,1,1,1,90,0]];
  assert.equal(sample(.15,0)[1],0);
  assert.equal(sample(0,.15)[1],1);
});

test('direct sculpt paint preserves colors, shadows and texture anchors through export',async()=>{
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const {buildSculptPaintLayers,sampleSculptColor}=await import('../gorilla-lab/sculpt-surface-paint.js');
  const stamps=[[0,0,0,0,0,1,.2,0,1,1,0,0,0xff0000],[0,0,0,0,0,1,.1,0,1,.4,0,0,0]];
  const model={...sculptPreset('vigie').sculpt,finish:'matte',surfaceStamps:stamps,
    textures:{all:'data:image/webp;base64,AA=='},textureScales:{all:.01},
    texturePlacement:{all:{stretchU:2,stretchV:.5,pivot:[.12,.8]}}};
  const parsed=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:[],entities:[{x:0,y:0,z:0,sculpt:model}]}));
  const saved=parsed.entities[0].sculpt;
  assert.deepEqual(saved.texturePlacement.all,{angle:0,u:0,v:0,stretchU:2,stretchV:.5,pivot:[.12,.8]});
  assert.equal(saved.finish,'matte');
  assert.equal(saved.textureScales.all,.01);
  assert.deepEqual(saved.surfaceStamps,stamps);
  const [layer]=buildSculptPaintLayers([{stamps:saved.surfaceStamps}],new Map([[0,0]]));
  const sample=new Float32Array(4);
  sampleSculptColor(layer,{x:0,y:0,z:0},{x:0,y:0,z:1},sample,0);
  assert.ok(Math.abs(sample[0]-.6)<1e-6);
  assert.equal(sample[3],1);
});

test('optional creature hitbox respects its dimensions and intervening walls',async()=>{
  const {Vector3,Quaternion}=await import('three');
  const {createEntitySimulation}=await import('../gorilla-lab/creature-runtime.js');
  const {normalizeEntities}=await import('../gorilla-lab/entity-format.js');
  const {sculptPreset}=await import('../gorilla-lab/larry-model.js');
  const player={id:1,x:0,y:1.35,z:1.5};
  const wall={position:new Vector3(0,1,.8),half:new Vector3(1,1,.15),quaternion:new Quaternion()};
  for(const [hitbox,boxes,expected] of [
    [undefined,[],0],[{radius:1.75,height:1,base:0},[],0],
    [{radius:1.75,height:1.6,base:0},[wall],0],[{radius:1.75,height:1.6,base:0},[],1],
  ]){
    const model={...sculptPreset('vigie').sculpt,clips:[],hitbox};
    const defs=normalizeEntities([{x:0,y:0,z:0,yaw:0,look:'vigie',flying:true,sculpt:model}]);
    let captures=0;
    const sim=createEntitySimulation(()=>captures++);
    sim.set(defs);sim.update(.067,[player],boxes);
    assert.equal(captures,expected);
  }
});

test('room maps send repeated media once and restore every shared texture without loss',async()=>{
  const {encodeRoomMapLink,decodeRoomMapDocument}=await import('../gorilla-lab/room-map-link.js');
  const {prepareProgressiveMap,decodeMapCore,putMapImage}=await import('../gorilla-lab/progressive-map.js');
  const {randomBytes}=await import('node:crypto');
  const a='data:image/webp;base64,'+randomBytes(42000).toString('base64');
  const b='data:image/webp;base64,'+randomBytes(31000).toString('base64');
  const map={pieces:Array.from({length:20},(_,i)=>({texture:i%2?a:b})),
    environment:{sky:'image',skyImage:a}};
  const [compact,legacy]=await Promise.all([encodeRoomMapLink(map,true),encodeRoomMapLink(map,true,false)]);
  assert.ok(compact.length<legacy.length/5);
  assert.deepEqual(await decodeRoomMapDocument(compact),map);
  assert.deepEqual(await decodeRoomMapDocument(legacy),map);
  await assert.rejects(decodeRoomMapDocument(compact,200000),/trop lourde/);
  const plan=prepareProgressiveMap(map);
  assert.equal(plan.images.length,21);
  assert.equal(plan.shared.images.length,2);
  const {map:restored,images,aliases}=await decodeMapCore(await plan.shared.core);
  for(const image of plan.shared.images){
    assert.ok(images.includes(image.index));
    const group=aliases.find(group=>group[0]===image.index)??[image.index];
    for(const index of group)assert.ok(putMapImage(restored,index,image.source));
  }
  assert.deepEqual(restored,map);
});

test('curved water uses the same orientation, bounds and depth as its visible mesh',async()=>{
  const {Vector3}=await import('three');
  const {waterVolume,waterAt,makeWaterMesh,applyWaterMotion,normalizeWater}=await import('../gorilla-lab/water.js');
  const map=parseMap({format:'gorilla-lab-map',version:1,pieces:[
    {x:4,y:0,z:3,w:8,h:4,d:12,yaw:90,pitch:45,solid:true,water:{bend:.6,detail:12,density:2,current:.5}},
  ]});
  const piece=map.pieces[0],volume=waterVolume(piece),mesh=makeWaterMesh(piece);
  assert.equal(piece.solid,false);
  assert.equal(piece.pitch,0);
  assert.equal(mesh.geometry.index.count/3,288);
  assert.equal(waterAt([volume],4,7,0),volume);
  assert.equal(waterAt([volume],4,-1,0),null);
  assert.equal(waterAt([volume],4,7,4),null);
  const rising=new Vector3();
  applyWaterMotion(rising,volume,1,.1,9.81);
  assert.ok(rising.y>0&&rising.x>0);
  volume.config=normalizeWater({density:0,waveHeight:0,waves:0});
  const sinking=new Vector3();
  applyWaterMotion(sinking,volume,1,.1,9.81);
  assert.ok(sinking.y<0);
  const still=makeWaterMesh({...piece,water:volume.config});
  assert.equal(still.geometry.index.count/3,2);
  assert.equal(still.userData.animatedWater,false);
});

test('pool room exports as a playable map with water and no entities',async()=>{
  const {poolRoom}=await import('../gorilla-lab/pool-room.js');
  const map=parseMap(poolRoom());
  assert.equal(map.entities,undefined);
  assert.equal(map.pieces.filter(piece=>piece.water).length,2);
  assert.equal(map.environment.sky,'color');
  assert.ok(map.pieces.some(piece=>piece.solid&&piece.name==='Passerelle'));
  assert.deepEqual(parseMap(JSON.stringify(map)),map);
});


test('repeated inward sculpt strokes stop at the required thickness without moving the back of a thin shell',async()=>{
  const {BoxGeometry,Vector3}=await import('three');
  const {mergeVertices}=await import('three/addons/utils/BufferGeometryUtils.js');
  const {sculptThicknessGuard}=await import('../gorilla-lab/sculpt-thickness.js');
  const {sculptNeighbors,shapeSculpt}=await import('../gorilla-lab/sculpt-brush.js');
  const template=new BoxGeometry(1,1,.045,8,8,1);
  template.deleteAttribute('uv');template.deleteAttribute('normal');
  const geometry=mergeVertices(template),position=geometry.attributes.position;
  geometry.computeVertexNormals();
  const neighbors=sculptNeighbors(geometry);
  const weights=[],back=[];
  for(let i=0;i<position.count;i++){
    if(position.getZ(i)>.02)back.push([i,position.getZ(i)]);
    else if(Math.abs(position.getX(i))<.32&&Math.abs(position.getY(i))<.32)weights.push([i,1]);
  }
  const protect=sculptThicknessGuard(geometry.index.array,position.array);
  const center=new Vector3(0,0,-.0225),translation=new Vector3();
  for(let i=0;i<20;i++){
    const original=position.array.slice();
    shapeSculpt(position.array,original,geometry.attributes.normal.array,neighbors,weights,center,'carve',translation,-.018);
    protect(original,position.array,weights,.01);
    geometry.computeVertexNormals();
  }
  for(const [id,z] of back)assert.equal(position.getZ(id),z);
  for(const [id] of weights)assert.ok(position.getZ(id)<=.012501);
  assert.ok(weights.some(([id])=>position.getZ(id)>.01));
  const original=position.array.slice();
  for(const [id] of back)position.array[id*3+2]+=.05;
  const facing=new Vector3(0,0,-2.5);
  protect(original,position.array,back,.01,{origin:facing,mirrored:facing,splitAt:back.length});
  for(const [id,z] of back)assert.equal(position.getZ(id),z);
  template.dispose();geometry.dispose();
});

test('directional local simplification frees budget and leaves the opposite side and a separate detail zone intact',async()=>{
  const {BoxGeometry,Vector3}=await import('three');
  const {mergeVertices}=await import('three/addons/utils/BufferGeometryUtils.js');
  const {simplifySculpt,refineSculpt}=await import('../gorilla-lab/sculpt-brush.js');
  const template=new BoxGeometry(1.6,1,.06,40,26,1);
  template.deleteAttribute('uv');template.deleteAttribute('normal');
  const geometry=mergeVertices(template);
  geometry.computeVertexNormals();
  const back=()=>{
    const pos=geometry.attributes.position,points=[];
    for(let i=0;i<pos.count;i++)if(pos.getZ(i)>.02)points.push([pos.getX(i),pos.getY(i),pos.getZ(i)]);
    return points;
  };
  const expected=back(),front=new Vector3(0,0,-1);
  const before=geometry.index.count/3;
  for(let i=0;i<6;i++)simplifySculpt(geometry,[new Vector3(-.4,0,-.03)],.3,.16,{directions:[front],aggression:.7});
  const reduced=geometry.index.count/3;
  assert.ok(before-reduced>60);
  assert.deepEqual(back(),expected);
  assert.ok(refineSculpt(geometry,[new Vector3(.4,0,-.03)],.16,.025,[front]));
  assert.ok(geometry.index.count/3>reduced);
  assert.deepEqual(back(),expected);
  template.dispose();geometry.dispose();
});
