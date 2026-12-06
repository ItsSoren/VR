import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createArrivalGate,parseWorldProject,resolveWorldLink} from '../gorilla-lab/world-project.js';
import {encodeRoomMapLink,decodeRoomMapDocument} from '../gorilla-lab/room-map-link.js';
import {prepareProgressiveMap,decodeMapCore} from '../gorilla-lab/progressive-map.js';
import {mapCode} from '../gorilla-lab/cloud-link.js';
import {maxMapBytes,parseMap} from '../gorilla-lab/map-format.js';

const map=(name,arrivals=[],link)=>({format:'gorilla-lab-map',version:1,name,
  pieces:link?[{name:'liaison',worldLink:link}]:[],arrivals,spawn:{x:1,y:.06,z:3,yaw:25}});
const containing=(maps,entry='first')=>({format:'gorilla-lab-world',version:1,name:'Voyage',entry,maps});
test('a project export keeps local and remote addresses and named arrival poses',()=>{
  const link={map:'second',anchor:'lift',mode:'discrete',transition:'instant',carry:true};
  const arrival={id:'lift',name:'Ascenseur',x:8,y:4,z:2,yaw:90};
  const project=parseWorldProject(JSON.stringify(containing([
    {id:'first',map:map('Départ',[],link)},{id:'second',map:map('Terminus',[arrival])},
  ])),parseMap,maxMapBytes);
  const a=project.maps[0];
  assert.deepEqual(a.map.pieces[0].worldLink,link);
  const distant=resolveWorldLink(project,a.id,a.map,link);
  assert.equal(distant.same,false);
  assert.deepEqual(distant.arrival,arrival);
  const local=resolveWorldLink(null,null,a.map,{map:'local',anchor:'spawn'});
  assert.equal(local.same,true);
  assert.deepEqual(local.arrival,{x:1,y:.06,z:3,yaw:25});
});
test('missing cards or anchors leave the source map addressable',()=>{
  const project=parseWorldProject(containing([{id:'first',map:map('Départ')}]),parseMap,maxMapBytes);
  const a=project.maps[0];
  assert.throws(()=>resolveWorldLink(project,a.id,a.map,{map:'second',anchor:'spawn'}),/destination manque/);
  assert.throws(()=>resolveWorldLink(project,a.id,a.map,{map:'local',anchor:'missing'}),/repère/);
  assert.throws(()=>parseWorldProject(containing([a,a]),parseMap,maxMapBytes),/identifiant/);
  assert.equal(a.map.name,'Départ');
});
test('automatic links rearm only once the player has left all arrival volumes',()=>{
  const gate=createArrivalGate();
  assert.ok(gate.allows(1));
  gate.lock();
  assert.equal(gate.allows(2),false);
  assert.equal(gate.allows(1),false);
  assert.equal(gate.allows(0),false);
  assert.equal(gate.allows(1),true);
});

test('room route survives relay and progressive transfer without altering authored spawn',async()=>{
  const base=map('Tunnel');
  base.pieces.push({name:'Mur',texture:'data:image/png;base64,AAAA'});
  const arrival={visit:'visit-one',x:8,y:.05,z:-4,yaw:90,transition:'fade'};
  const route=parseMap({...base,roomArrival:arrival});
  const payload=await encodeRoomMapLink(route,true);
  const loaded=parseMap(await decodeRoomMapDocument(payload,maxMapBytes));
  assert.deepEqual(loaded,route);
  assert.deepEqual(loaded.roomArrival,arrival);
  assert.deepEqual(loaded.spawn,base.spawn);
  const progressive=prepareProgressiveMap(route);
  const first=await decodeMapCore(await progressive.core);
  assert.deepEqual(parseMap(first.map).roomArrival,arrival);
  const repeat=parseMap({...base,roomArrival:{...arrival,visit:'visit-two'}});
  const signature=map=>mapCode('custom-'+mapCode(JSON.stringify(map)));
  assert.notEqual(signature(repeat),signature(route));
  const project=parseWorldProject(containing([{id:'first',map:route}]),parseMap,maxMapBytes);
  assert.equal(project.maps[0].map.roomArrival,undefined);
  assert.deepEqual(project.maps[0].map.spawn,base.spawn);
});
