import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Scene} from 'three';
import {terminalInput} from '../gorilla-lab/terminal-runtime.js';
import {createWaterContactFx} from '../gorilla-lab/water-contact-fx.js';

test('terminal power gates input and the dial wraps both ways',()=>{
  const state={active:false,page:0,line:'',submitted:''};
  terminalInput(state,'A',3);
  assert.equal(state.line,'');
  state.active=true;
  for(const key of ['A','Space','Q','Backspace','X'])terminalInput(state,key,3);
  assert.equal(state.line,'A X');
  terminalInput(state,'Dial',3,-1);
  assert.equal(state.page,2);
  terminalInput(state,'ArrowDown',3);
  assert.equal(state.page,0);
  assert.ok(terminalInput(state,'Enter',3));
  assert.equal(state.submitted,'A X');
  assert.equal(state.line,'');
  for(let i=0;i<32;i++)terminalInput(state,'Q',3);
  assert.equal(state.line.length,24);
  terminalInput(state,'Clear',3);
  assert.equal(state.line,'');
});

test('water effects only fire on entry and reuse a bounded pool',()=>{
  const scene=new Scene(),fx=createWaterContactFx(scene,()=>null);
  const volume={config:{contactParticles:2,contactSound:'none'}};
  assert.ok(fx.contact('player',volume,0,0,0,4,0));
  assert.ok(!fx.contact('player',volume,0,0,0,4,.02));
  fx.contact('player',null,0,0,0,0,.03);
  assert.ok(!fx.contact('player',volume,0,0,0,4,.04));
  fx.contact('player',null,0,0,0,0,.2);
  assert.ok(fx.contact('player',volume,0,0,0,4,.21));
  for(let i=0;i<12;i++)fx.contact({},volume,0,0,0,10,.23);
  fx.update(.01);
  const points=scene.children[0];
  assert.equal(points.geometry.drawRange.count,96);
  assert.equal(points.visible,true);
  fx.update(1);
  assert.equal(points.visible,false);
  assert.ok(!fx.contact({}, {config:{contactParticles:0,contactSound:'none'}},0,0,0,4,2));
  assert.ok(!fx.contact({},volume,0,0,0,4,2,{x:30,y:0,z:0}));
});
