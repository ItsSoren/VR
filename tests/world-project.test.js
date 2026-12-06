import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createArrivalGate,parseWorldProject,resolveWorldLink} from '../gorilla-lab/world-project.js';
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
