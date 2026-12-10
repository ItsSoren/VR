import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  buildStructureAssetFromPieces,generateDecor,generatorPresets,
  mergeGeneratedPieces,normalizeGeneratorRecipe,normalizeGeneratorZone,
} from '../gorilla-lab/decor-generator.js';
import {
  createModelMaterial,createModelUnitGeometry,modelShapes,
  modelStaticCollisionGeometries,normalizeModelPack,
} from '../gorilla-lab/model-pack.js';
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

test('model-pack supports ramp, arch, stairs, vault collisions and 256-part structures',()=>{
  for(const shape of ['ramp','arch','stairs','vault'])assert.ok(Object.hasOwn(modelShapes,shape));
  const structure=normalizeModelPack({version:1,models:[{
    id:'custom-model-arch-pack',name:'Galerie',kind:'structure',partCollisions:true,
    parts:[
      {name:'Arche',shape:'arch',position:[0,2,0],rotation:[0,0,0],scale:[4,4,1],color:'#d8d4c8',surface:'concrete'},
      {name:'Voûte',shape:'vault',position:[0,2,4],rotation:[0,0,0],scale:[4,4,2],color:'#c8c4b8',surface:'speckle'},
      {name:'Escalier',shape:'stairs',position:[5,1,0],rotation:[0,0,0],scale:[2,2,3],color:'#a8a498',surface:'concrete'},
      {name:'Rampe',shape:'ramp',position:[-5,1,0],rotation:[0,0,0],scale:[2,2,3],color:'#b8a488',surface:'wood'},
    ],
  }]}).models[0];
  const dims=new T.Vector3(12,4,5);
  const unit=createModelUnitGeometry(structure,dims);
  assert.ok(unit.attributes.position.count>100);
  unit.dispose();

  const archOnly=normalizeModelPack({version:1,models:[{
    id:'custom-model-open-arch',name:'Arche',kind:'structure',
    parts:[{name:'Arche',shape:'arch',position:[0,0,0],rotation:[0,0,0],scale:[4,4,1],color:'#ffffff',surface:'plain'}],
  }]}).models[0];
  const hulls=modelStaticCollisionGeometries(archOnly,new T.Vector3(4,4,1));
  assert.equal(hulls.length,3);
  const boxes=hulls.map(hull=>{const b=new T.Box3().setFromBufferAttribute(hull.attributes.position);hull.dispose();return b;});
  assert.equal(boxes.some(b=>b.containsPoint(new T.Vector3(0,-1,0))),false,'arch opening stays clear');
  assert.equal(boxes.some(b=>b.containsPoint(new T.Vector3(-1.8,0,0))),true,'left pier is solid');
  assert.equal(boxes.some(b=>b.containsPoint(new T.Vector3(0,1.8,0))),true,'top lintel is solid');

  const bigParts=Array.from({length:200},(_,i)=>({shape:'box',position:[i*.5,0,0],rotation:[0,0,0],scale:[.4,.4,.4]}));
  assert.equal(normalizeModelPack({version:1,models:[{id:'custom-model-big-struct',kind:'structure',parts:bigParts}]}).models[0].parts.length,200);
  assert.throws(()=>normalizeModelPack({version:1,models:[{id:'custom-model-too-big-prop',kind:'prop',parts:bigParts.slice(0,65)}]}));
});

test('jigsaw connects opposite sockets cleanly across cells and stacks multiple levels',()=>{
  const ccw=['N','W','S','E'];
  const rotate=(sockets,yaw)=>sockets.map(d=>ccw[(ccw.indexOf(d)+(((Math.round(yaw/90))%4)+4)%4)%4]);
  const opposite={N:'S',S:'N',E:'W',W:'E'};
  const offsets={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]};

  const preset=generatorPresets.find(entry=>entry.layout==='jigsaw');
  assert.ok(preset,'jigsaw preset exists');
  const separateRecipe=normalizeGeneratorRecipe({...preset,outputMode:'separate',levels:2,complexity:8});
  const pieces=generateDecor({recipe:separateRecipe,zone,seed:'dungeon-check'});
  const rooms=pieces.filter(p=>!p.lamp);
  assert.ok(rooms.length>=8);

  const ruleSocketsByName=new Map(separateRecipe.rules.filter(r=>r.role==='module').map(r=>[r.asset.name,r.sockets]));
  const levelsFound=new Set(rooms.map(r=>Math.round(r.y*10)));
  assert.equal(levelsFound.size,2,'two vertical levels generated');

  for(const yKey of levelsFound){
    const floorRooms=rooms.filter(r=>Math.round(r.y*10)===yKey);
    const grid=new Map();
    for(const r of floorRooms){
      const col=Math.round((r.x-(zone.x-zone.w/2))/6-.5);
      const row=Math.round((r.z-(zone.z-zone.d/2))/6-.5);
      grid.set(`${col},${row}`,{col,row,sockets:new Set(rotate(ruleSocketsByName.get(r.name),r.yaw))});
    }
    for(const cell of grid.values()){
      for(const [dir,[dc,dr]] of Object.entries(offsets)){
        const nb=grid.get(`${cell.col+dc},${cell.row+dr}`);
        if(!nb)continue;
        assert.equal(cell.sockets.has(dir),nb.sockets.has(opposite[dir]),
          `socket mismatch between (${cell.col},${cell.row})->${dir} and (${nb.col},${nb.row})`);
      }
    }
  }
});

test('curve layout and Blender deformers bend, elevate, twist, and jitter deterministically',()=>{
  const curvePreset=generatorPresets.find(entry=>entry.layout==='curve');
  assert.ok(curvePreset,'curve preset exists');
  const straight=generateDecor({recipe:normalizeGeneratorRecipe({...curvePreset,outputMode:'separate',bend:0,elevation:0,twist:0}),zone,seed:'c1'});
  assert.ok(straight.length>=3);
  assert.ok(straight.every(p=>Math.abs(p.z-zone.z)<1e-4));

  const spiral=generateDecor({recipe:normalizeGeneratorRecipe({
    ...curvePreset,outputMode:'separate',bend:240,elevation:.5,twist:12,scaleJitter:.15,posJitter:.25,
  }),zone,seed:'c1'});
  assert.ok(spiral.length>=4);
  assert.ok(spiral.at(-1).y>spiral[0].y+1,'elevation climbs along the spiral');
  assert.ok(spiral.some(p=>Math.abs(p.roll)>5),'twist tilts pieces progressively');
  assert.ok(spiral.some(p=>Math.abs(p.z-zone.z)>1),'bend curves pieces into XZ arc');

  const gridBase=normalizeGeneratorRecipe({name:'Grille',layout:'grid',spacing:6,gap:.5,density:1,
    rules:[{role:'module',asset:{name:'Bloc',w:2,h:2,d:2},weight:1,yaws:[0]}]});
  const flat=generateDecor({recipe:gridBase,zone,seed:'g1'});
  const deformed=generateDecor({recipe:normalizeGeneratorRecipe({
    ...gridBase,bend:90,elevation:.6,twist:10,scaleJitter:.2,posJitter:.4,
  }),zone,seed:'g1'});
  assert.equal(deformed.length,flat.length);
  assert.notDeepEqual(deformed,flat);
  assert.ok(deformed.some(p=>Math.abs(p.yaw)>1));
  assert.ok(deformed.some(p=>Math.abs(p.roll)>1));
});

test('merged-1 and merged-3 pack solids into composite structures, keep lights/water separate, and auto-split over 256 parts',()=>{
  const jigsaw=generatorPresets.find(entry=>entry.layout==='jigsaw');
  const merged3=generateDecor({recipe:jigsaw,zone,seed:'merge-3'});
  const structures=merged3.filter(p=>p.model);
  const lamps=merged3.filter(p=>p.lamp);
  assert.ok(structures.length>=1&&structures.length<=3);
  assert.ok(lamps.length>=1,'lights remain separate from merged structures');
  assert.ok(structures.every(p=>p.model.kind==='structure'&&p.model.partCollisions===true));

  const map=parseMap(JSON.stringify({
    format:'gorilla-lab-map',version:1,
    generators:[{id:'gen-jigsaw',recipe:jigsaw,zone,seed:'merge-3'}],
    pieces:merged3.map(p=>({...p,generatorId:'gen-jigsaw'})),
  }));
  assert.equal(map.generators[0].recipe.outputMode,'merged-3');
  assert.equal(map.generators[0].recipe.layout,'jigsaw');
  assert.deepEqual(map.generators[0].recipe.rules[0].sockets,['N','S']);
  assert.equal(map.pieces.length,merged3.length);

  for(const piece of structures){
    const geo=createModelUnitGeometry(piece.model,new T.Vector3(piece.w,piece.h,piece.d));
    const mat=createModelMaterial(piece.model);
    assert.ok(geo.attributes.position.count>0);
    geo.dispose();
    if(Array.isArray(mat))mat.forEach(m=>m.dispose());else mat.dispose();
  }

  const many=Array.from({length:300},(_,i)=>({
    name:'Bloc '+i,primitive:'box',x:(i%20)*2,y:1,z:Math.floor(i/20)*2,w:1,h:2,d:1,color:'#88aacc',solid:true,
  }));
  many.push({name:'Eau',x:0,y:0,z:0,w:10,h:1,d:10,water:{color:'#2288bb'},solid:false});
  const autoSplit=mergeGeneratedPieces(many,1,'Grand bloc');
  const mergedOnly=autoSplit.filter(p=>p.model);
  const waterOnly=autoSplit.filter(p=>p.water);
  assert.equal(mergedOnly.length,2,'300 parts auto-split into two <=256-part structures');
  assert.ok(mergedOnly.every(p=>p.model.parts.length<=256));
  assert.equal(mergedOnly.reduce((s,p)=>s+p.model.parts.length,0),300);
  assert.equal(waterOnly.length,1,'water remains separate');
});

test('buildStructureAssetFromPieces packs a multi-piece selection into one repeatable custom module',()=>{
  const selection=[
    {name:'Socle',primitive:'box',x:10,y:.25,z:4,w:4,h:.5,d:4,yaw:0,color:'#778899',solid:true},
    {name:'Arche',primitive:'arch',x:10,y:2.5,z:4,w:3.6,h:4,d:.8,yaw:90,color:'#d8d0be',solid:true,
      surfaceMaterial:{name:'Brique',color:'#b87766',roughness:.85,metalness:.1}},
    {name:'Escalier',primitive:'stairs',x:12.5,y:1,z:4,w:1.8,h:1.5,d:2.4,yaw:0,color:'#999999',solid:true},
  ];
  assert.equal(buildStructureAssetFromPieces([]),null);
  const asset=buildStructureAssetFromPieces(selection,'Portique custom');
  assert.equal(asset.name,'Portique custom');
  assert.equal(asset.model.kind,'structure');
  assert.equal(asset.model.partCollisions,true);
  assert.equal(asset.model.parts.length,3);
  assert.equal(asset.model.parts[1].shape,'arch');
  assert.equal(asset.model.parts[1].surfaceMaterial?.name,'Brique');
  assert.equal(asset.model.parts[1].surfaceMaterial?.color,'#b87766');
  assert.equal(asset.model.parts[1].surfaceMaterial?.roughness,.85);
  assert.equal(asset.model.parts[2].shape,'stairs');
  assert.ok(asset.w>4&&asset.h>4);

  const customRecipe=normalizeGeneratorRecipe({
    name:'Custom curve',layout:'curve',spacing:6,bend:180,elevation:.3,outputMode:'merged-1',
    rules:[{role:'module',asset,weight:1,yaws:[0]}],
  });
  const generated=generateDecor({recipe:customRecipe,zone,seed:'custom-1'});
  assert.equal(generated.length,1);
  assert.equal(generated[0].model.kind,'structure');
  assert.ok(generated[0].model.parts.length>=6);
  const roundTripped=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces:generated}));
  assert.equal(roundTripped.pieces[0].model.parts.length,generated[0].model.parts.length);
});

test('every preset works cleanly across all output modes (separate, merged-1, merged-3, merged-6)',()=>{
  for(const preset of generatorPresets){
    for(const outputMode of ['separate','merged-1','merged-3','merged-6']){
      const recipe=normalizeGeneratorRecipe({...preset,outputMode});
      const pieces=generateDecor({recipe,zone,seed:'matrix'});
      assert.ok(pieces.length>=1,`${preset.name} / ${outputMode} should produce pieces`);
      const map=parseMap(JSON.stringify({format:'gorilla-lab-map',version:1,pieces}));
      assert.equal(map.pieces.length,pieces.length);
      for(const piece of map.pieces){
        if(!piece.model)continue;
        const geo=createModelUnitGeometry(piece.model,new T.Vector3(piece.w,piece.h,piece.d));
        assert.ok(geo.attributes.position.count>0);
        geo.dispose();
      }
    }
  }
});
