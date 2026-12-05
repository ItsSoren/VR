import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {mineableImpact,digImpactStrength,terrainDigSettings} from '../gorilla-lab/mining.js';
import {makePiece,parseMap} from '../gorilla-lab/map-format.js';
import {sculptTerrain,terrainHeight} from '../gorilla-lab/terrain-edit.js';

test('soil edits require the pickaxe and a deliberate impact',()=>{
  assert.equal(mineableImpact('ore-copper',20),false);
  assert.equal(mineableImpact('spawn-ball',20),false);
  assert.equal(mineableImpact('spawn-pickaxe',3.3),false);
  assert.equal(mineableImpact('spawn-pickaxe',9),true);
  assert.equal(mineableImpact('spawn-pickaxe',9,9),false);
  assert.ok(digImpactStrength(12,2)>digImpactStrength(12,8));
  assert.equal(digImpactStrength(3.3,4),0);
});

test('authored excavation limits and non-stretch projection survive a map export',()=>{
  const normalize=piece=>parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:[piece]})).pieces[0];
  const legacy=normalize(makePiece({w:4,d:4,terrain:{detail:4,diggable:true}}));
  assert.deepEqual(terrainDigSettings(legacy.terrain),{hardness:4,radius:.85,depth:2});
  assert.equal(legacy.terrain.projection,'triplanar');
  const piece=makePiece({w:4,d:4,terrain:{detail:4,diggable:true,digHardness:8,digRadius:1.55,digDepth:.65,projection:'flat'}});
  const restored=normalize(piece);
  assert.deepEqual(terrainDigSettings(restored.terrain),{hardness:8,radius:1.55,depth:.65});
  assert.equal(restored.terrain.projection,'flat');
});

test('repeated strikes cannot excavate past the original sculpted profile',()=>{
  const original=Array(25).fill(.55);
  const piece=makePiece({x:0,y:0,z:0,w:4,d:4,terrain:{detail:4,diggable:true,heights:original}});
  const undug=terrainHeight(piece,0,0);
  const settings={mode:'lower',radius:.8,strength:.22,excavationDepth:.4,originalOffsets:original};
  assert.equal(sculptTerrain(piece,0,0,settings),true);
  assert.equal(sculptTerrain(piece,0,0,{...settings,reuseOffsets:true}),true);
  assert.equal(sculptTerrain(piece,0,0,{...settings,reuseOffsets:true}),false);
  assert.ok(Math.abs((undug-terrainHeight(piece,0,0))-.4)<1e-8);
  assert.equal(terrainHeight(piece,0,1),undug);
  assert.deepEqual(original,Array(25).fill(.55));
});
