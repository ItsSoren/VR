import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMap} from '../gorilla-lab/map-format.js';
import {createValidationCourse,VALIDATION_STATIONS,LUNAR_STATIONS} from '../gorilla-lab/validation-course.js';
import {createLunarCourse} from '../gorilla-lab/lunar-course.js';

const map=parseMap(createValidationCourse());
const tolerance=1e-8;
const min=(p,axis)=>p[axis]-p[{x:'w',y:'h',z:'d'}[axis]]/2;
const max=(p,axis)=>p[axis]+p[{x:'w',y:'h',z:'d'}[axis]]/2;
const same=(a,b)=>assert.ok(Math.abs(a-b)<tolerance,`expected ${a} to meet ${b}`);
const byName=name=>{
  const piece=map.pieces.find(p=>p.name===name);
  assert.ok(piece,name);
  return piece;
};
const spans=(piece,axis,c)=>min(piece,axis)<=c+tolerance&&max(piece,axis)>=c-tolerance;

test('Aqueduc exports eight plaques, sixty-one distinct scenarios and portable textures',()=>{
  const tests=VALIDATION_STATIONS.flatMap(s=>s.tests);
  assert.equal(VALIDATION_STATIONS.length,8);
  assert.equal(tests.length,61);
  assert.equal(new Set(tests.map(t=>t.id)).size,61);
  for(const station of VALIDATION_STATIONS){
    const plaque=byName('Plaque '+station.id);
    assert.match(plaque.texture,/^data:image\/png/);
  }
  assert.ok(new Set(map.pieces.map(p=>p.texture).filter(Boolean)).size>=16);
  assert.deepEqual(parseMap(JSON.stringify(map)),map);
});

test('exterior walls tie into the continuous radier, adjoining walls and roof',()=>{
  const shell=map.pieces.filter(p=>p.name.startsWith('Parement extérieur'));
  const base=byName('Radier étanche'),roof=byName('Toiture béton continue');
  assert.equal(shell.length,4);
  for(const wall of shell){
    assert.ok(spans(base,'y',min(wall,'y')),'foundation overlap');
    same(max(wall,'y'),min(roof,'y'));
    for(const axis of ['x','z']){
      for(const joined of [base,roof])assert.ok(spans(joined,axis,min(wall,axis))&&spans(joined,axis,max(wall,axis)));
    }
  }
  for(const x of shell.slice(0,2))for(const z of shell.slice(2)){
    assert.ok(spans(x,'z',z.z)&&spans(z,'x',x.x)&&spans(x,'y',0)&&spans(z,'y',0));
  }
  const spawn=map.spawn;
  const dry=byName('Dalle d’accueil');
  assert.ok(spans(dry,'x',spawn.x)&&spans(dry,'z',spawn.z)&&spawn.y-max(dry,'y')<.06);
});

test('both pool exits and belvedere have flush treads and reachable landings',()=>{
  for(const [name,count,bottom,top] of [
    ['Marche du belvédère',10,'Couloir principal','Massif du palier'],
    ['Sortie du bassin calme',8,'Fond du bassin calme','Passerelle entre bassins'],
    ['Sortie du bassin agité',11,'Fond du bassin agité','Coursive nord des bassins'],
  ]){
    const stairs=map.pieces.filter(p=>p.name.startsWith(name+' '));
    assert.equal(stairs.length,count);
    const lower=byName(bottom),upper=byName(top);
    for(const step of stairs){
      same(min(step,'y'),max(lower,'y'));
      assert.ok(step.solid&&step.d>=.39);
      assert.ok(spans(lower,'x',step.x)&&spans(upper,'x',step.x));
    }
    for(let i=1;i<stairs.length;i++){
      same(max(stairs[i],'z'),min(stairs[i-1],'z'));
      assert.ok(max(stairs[i],'y')-max(stairs[i-1],'y')<=.205);
    }
    same(max(stairs.at(-1),'y'),max(upper,'y'));
    same(min(stairs.at(-1),'z'),max(upper,'z'));
    assert.ok(upper.d>=2);
  }
  assert.equal(map.pieces.filter(p=>p.name==='Garde-corps du belvédère').length,3);
  const ramp=byName('Rampe du belvédère'),landing=byName('Massif du palier');
  assert.ok(ramp.solid&&ramp.primitive==='ramp');
  same(min(ramp,'y'),max(byName('Couloir principal'),'y'));
  same(max(ramp,'y'),max(landing,'y'));
  same(min(ramp,'z'),max(landing,'z'));
});

test('all hands-on stations survive map normalization',()=>{
  const waters=map.pieces.filter(p=>p.water).map(p=>p.water);
  assert.equal(waters[0].waveHeight,0);
  assert.ok(waters[1].waveHeight>0&&waters[1].surfaceImage&&waters[1].affectProps);
  assert.deepEqual(waters.map(w=>w.contactSound),['pool','heavy']);
  assert.ok(waters[0].contactParticles<waters[1].contactParticles);
  const pits=map.pieces.filter(p=>p.terrain?.diggable).map(p=>p.terrain);
  assert.deepEqual(pits.map(p=>p.digResetSeconds),[12,0]);
  assert.deepEqual(pits.map(p=>p.ore),['copper','quartz']);
  const console=byName('Bureau de contrôle');
  assert.equal(console.model.parts.filter(p=>p.reaction?.mode==='key').length,41);
  assert.ok(console.model.parts.some(p=>p.reaction?.mode==='power'));
  assert.ok(console.model.parts.some(p=>p.reaction?.mode==='dial'));
  const signaled=map.entities[0].sculpt.reactions.find(r=>r.type==='signal').channel;
  assert.equal(map.pieces.find(p=>p.name.startsWith('Interphone orange')).model.parts[1].reaction.signal,signaled);
  const options=console.model.parts.find(p=>p.reaction?.mode==='terminal').reaction.options;
  assert.ok(options.some(option=>option.action==='signal'&&option.value===signaled));
  assert.ok(options.some(option=>option.action==='quality'&&option.value==='Vitrine'));
  assert.ok(options.some(option=>option.action==='portal'&&option.value==='exercise:lunar'));
  assert.equal(map.entities[0].sculpt.reactions.find(r=>r.type==='use').direction,'front');
  assert.equal(map.entities[1].sculpt.reactions.find(r=>r.type==='enter').actions[1].at,.35);
});

test('the lunar field course round-trips with excavatable volumes, gravity tracks and a return portal',()=>{
  const lunar=parseMap(createLunarCourse());
  assert.equal(lunar.exercise,'lunar');
  const volumes=lunar.pieces.filter(piece=>piece.excavation);
  assert.equal(volumes.length,2);
  assert.ok(volumes[0].excavation.hardness<volumes[1].excavation.hardness);
  assert.ok(lunar.pieces.some(piece=>piece.terrain&&piece.gravity<.5));
  assert.ok(lunar.pieces.some(piece=>piece.model?.parts.some(part=>part.portal==='exercise:validation')));
  const scenarios=[...VALIDATION_STATIONS,...LUNAR_STATIONS].flatMap(station=>station.tests);
  assert.equal(new Set(scenarios.map(test=>test.id)).size,scenarios.length);
  assert.deepEqual(parseMap(JSON.stringify(lunar)),lunar);
});
