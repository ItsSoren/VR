import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateDecor,generatorPresets,normalizeGeneratorZone} from '../gorilla-lab/decor-generator.js';
import {parseMap} from '../gorilla-lab/map-format.js';

const zone=normalizeGeneratorZone({x:0,z:0,w:24,d:24});

test('both generators reproduce a seed, vary across seeds, and respect capacity',()=>{
  for(const recipe of generatorPresets){
    const first=generateDecor({recipe,zone,seed:'lab'});
    assert.deepEqual(first,generateDecor({recipe,zone,seed:'lab'}));
    assert.notDeepEqual(first,generateDecor({recipe,zone,seed:'other'}));
    assert.throws(()=>generateDecor({recipe,zone,seed:'lab'},first.length-1),/nombre de pièces/);
  }
});

test('maze internal walls leave a route to every cell',()=>{
  const recipe=generatorPresets[1];
  const walls=generateDecor({recipe,zone,seed:'maze'}).filter(piece=>piece.name==='Cloison du secteur');
  const count=6,step=4,edge=-12;
  const visited=new Set([0]),queue=[0];
  while(queue.length){
    const index=queue.shift(),row=Math.floor(index/count),column=index%count;
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const x=column+dx,z=row+dz,next=z*count+x;
      if(x<0||x>=count||z<0||z>=count||visited.has(next))continue;
      const midX=edge+(column+.5+dx*.5)*step,midZ=edge+(row+.5+dz*.5)*step;
      if(walls.some(wall=>Math.abs(midX-wall.x)<.001&&Math.abs(midZ-wall.z)<.001))continue;
      visited.add(next);queue.push(next);
    }
  }
  assert.equal(visited.size,count*count);
  assert.ok(!walls.some(wall=>wall.x===-10&&wall.z===-12));
  assert.ok(!walls.some(wall=>wall.x===10&&wall.z===12));
});

test('mandatory modules and reserved space survive the generator and map round trip',()=>{
  const asset={name:'Balise',w:1,h:1,d:1};
  const recipe={name:'Balises',layout:'grid',spacing:5,density:0,gap:1,lights:0,
    rules:[{role:'module',asset,weight:0,yaws:[90],required:true}]};
  const reserved={...zone,reserves:[{x:0,z:0,w:20,d:22}]};
  assert.throws(()=>generateDecor({recipe,zone:reserved,seed:'lab'}),/Aucun emplacement libre/);
  const id='gen-test',request={recipe,zone,seed:'lab'};
  const generated=generateDecor(request);
  assert.equal(generated.length,1);
  assert.equal(generated[0].yaw,90);
  const map=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,
    generators:[{id,...request}],pieces:[{...generated[0],generatorId:id},{name:'Libre',generatorId:'gen-orphan'}]}));
  assert.equal(map.generators[0].recipe.rules[0].required,true);
  assert.equal(map.pieces[0].generatorId,id);
  assert.equal(map.pieces[1].generatorId,undefined);
});
