import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Raycaster,Mesh,MeshBasicMaterial,Vector3} from 'three';
import {createBuiltinModelTemplates} from '../gorilla-lab/model-assets.js';
import {createModelPartGeometry,normalizeModelPack,normalizeTerminalOptions} from '../gorilla-lab/model-pack.js';
import {labelQuadUvs,terminalInput,toggleTerminalPower} from '../gorilla-lab/terminal-runtime.js';

test('key label UVs agree across both shared vertices of the quad',()=>{
  const uv=labelQuadUvs(.1,.8,.2,.6);
  const corners=Array.from({length:6},(_,i)=>uv.slice(i*2,i*2+2));
  assert.deepEqual(corners,[[.2,.6],[.1,.8],[.1,.6],[.2,.6],[.2,.8],[.1,.8]]);
});

test('service PC round-trips with reachable controls, physical power and authored menu actions',()=>{
  const template=createBuiltinModelTemplates().find(model=>model.assetId==='workshop-console-r93');
  const {models:[pc]}=normalizeModelPack(JSON.parse(JSON.stringify({version:1,models:[template]})));
  const screen=pc.parts.find(part=>part.reaction?.mode==='terminal');
  assert.deepEqual(screen.reaction.options.map(option=>option.action),['quality','quality','signal']);
  const keys=pc.parts.filter(part=>part.reaction?.mode==='key').map(part=>part.reaction.key);
  for(const key of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')assert.ok(keys.includes(key),key);
  const power=pc.parts.find(part=>part.reaction?.mode==='power');
  const tower=pc.parts.find(part=>part.name==='Unité centrale');
  assert.ok(Math.abs(power.position[0]-tower.position[0])<.01);
  assert.ok(power.scale[2]<power.scale[1]);
  const material=new MeshBasicMaterial();
  const meshes=pc.parts.map(part=>{
    const mesh=new Mesh(createModelPartGeometry(part),material);
    mesh.userData.part=part;
    return mesh;
  });
  const source=new Vector3(0,.52,-1.02),direction=new Vector3(),ray=new Raycaster();
  try{
    for(const mesh of meshes.filter(item=>['power','key','dial'].includes(item.userData.part.reaction?.mode))){
      assert.equal(mesh.userData.part.reaction.terminal,screen.actionId);
      mesh.geometry.computeBoundingBox();
      const target=mesh.geometry.boundingBox.getCenter(new Vector3());
      ray.set(source,direction.subVectors(target,source).normalize());
      assert.equal(ray.intersectObjects(meshes)[0]?.object,mesh,mesh.userData.part.name);
    }
  }finally{
    for(const mesh of meshes)mesh.geometry.dispose();
    material.dispose();
  }
});

test('menu number keys select rows and remaining keyboard keys still edit text',()=>{
  const state={active:true,page:0,line:'',submitted:''};
  terminalInput(state,'3',4,1,100,true);
  assert.equal(state.page,2);
  terminalInput(state,'Q',4,1,100,true);
  terminalInput(state,'Space',4,1,100,true);
  terminalInput(state,'Z',4,1,100,true);
  terminalInput(state,'Backspace',4,1,100,true);
  assert.equal(state.line,'Q ');
});

test('power gates action confirmation during startup and reinitializes the selected row',()=>{
  const state={active:false,page:0,line:'',submitted:''};
  assert.equal(toggleTerminalPower(state,100),true);
  assert.equal(terminalInput(state,'ArrowDown',3,1,101),false);
  assert.equal(state.page,0);
  terminalInput(state,'ArrowDown',3,1,751);
  assert.equal(state.page,1);
  assert.equal(terminalInput(state,'Enter',3,1,752),true);
  assert.equal(toggleTerminalPower(state,800),false);
  assert.equal(state.bootUntil,0);
  assert.equal(terminalInput(state,'Enter',3,1,900),false);
  toggleTerminalPower(state,1000);
  assert.equal(state.page,0);
});

test('menu authoring validates known presets, signal channels and internal destinations',()=>{
  assert.deepEqual(normalizeTerminalOptions([
    'Mode HD | quality | equilibre',
    'Rapport | signal | Terminal-Valider',
    'Lune | portal | exercise:lunar',
    'Retour | portal | exercise:validation',
    'Cible non prise en charge | portal | anchor:sas',
    'Non autorisé | portal | javascript:alert(1)',
    'Inconnu | quality | p4',
  ].join('\n')),[
    {label:'Mode HD',action:'quality',value:'Équilibré'},
    {label:'Rapport',action:'signal',value:'terminal-valider'},
    {label:'Lune',action:'portal',value:'exercise:lunar'},
    {label:'Retour',action:'portal',value:'exercise:validation'},
  ]);
});

test('AZERTY reads from left to right when facing the terminal',()=>{
  const console=createBuiltinModelTemplates().find(model=>model.assetId==='workshop-console-r93');
  const row=console.parts.filter(part=>/^[AZERTYUIOP]$/.test(part.name)&&Math.abs(part.position[2]+.396)<.0001);
  assert.equal(row.sort((a,b)=>b.position[0]-a.position[0]).map(part=>part.name).join(''),'AZERTYUIOP');
});
