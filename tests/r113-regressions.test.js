import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {parseMap,makePiece} from '../gorilla-lab/map-format.js';
import {encodeRoomMapLink,decodeRoomMapDocument,splitRoomMap,receiveMapFragment} from '../gorilla-lab/room-map-link.js';
import {prepareProgressiveMap,decodeMapCore,putMapImage} from '../gorilla-lab/progressive-map.js';
import {connectMaps} from '../gorilla-lab/custom-maps.js';
import {poolRoom} from '../gorilla-lab/pool-room.js';
import {mapCode} from '../gorilla-lab/cloud-link.js';
import {surfaceMaterialPresets} from '../gorilla-lab/surface-materials.js';
import {penetration,handContact,palmContact,solve,boxCollider} from '../gorilla-lab/physics.js';
import {applySwimStroke,swimStickDirection} from '../gorilla-lab/swim-stroke.js';
import {createPlayerStep} from '../gorilla-lab/player-step.js';
import {screenPixelRatio} from '../gorilla-lab/screen-render.js';

const tinyPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const mediaPng='data:image/png;base64,'+'A'.repeat(320)+'==';
const normalPng='data:image/png;base64,'+'B'.repeat(320)+'==';

function withMockDom(t){
  const prevDoc=globalThis.document,prevWin=globalThis.window;
  const note={textContent:''};
  globalThis.document={
    querySelector:sel=>sel==='#map-note'?note:{value:''},
    createElementNS:()=>({
      width:64,height:64,
      addEventListener(type,fn){if(type==='load')this._onLoad=fn;},
      removeEventListener(){},
      set src(_){queueMicrotask(()=>this._onLoad?.());},
    }),
  };
  globalThis.window={dispatchEvent(){}};
  t.after(async()=>{
    await new Promise(r=>setTimeout(r,10));
    globalThis.document=prevDoc;
    globalThis.window=prevWin;
  });
  return {note};
}

function makeMockArena(){
  const standard=Array.from({length:17},()=>new T.MeshStandardMaterial({color:'#ffffff'}));
  const lambert=Array.from({length:17},()=>new T.MeshLambertMaterial({color:'#ffffff'}));
  return {
    boxes:[],
    environment:null,
    bakeLightmap(){},
    setEnvironment(env){this.environment=env;},
    mapMaterial:(i,level)=>(level>=4?standard:lambert)[i]??standard[0],
  };
}

test('arch, worldUv, normalMap, normalStrength, and surfaceMaterial survive parseMap, room link, and progressive transfer',async()=>{
  const ceramic={...surfaceMaterialPresets.ceramic,name:'Céramique test',color:'#dce8e8',roughness:.24,clearcoat:.82,clearcoatRoughness:.13};
  const metal={...surfaceMaterialPresets.metal,name:'Inox test',color:'#cdd8de',roughness:.22,metalness:.9,anisotropy:.45};
  const authored={
    format:'gorilla-lab-map',version:1,name:'R113 Serialization',worldSize:120,
    spawn:{x:0,y:.2,z:4,yaw:0},
    pieces:[
      makePiece({name:'Arche A',x:0,y:2,z:0,w:6,h:4,d:1.2,yaw:45,primitive:'arch',worldUv:true,
        texture:mediaPng,normalMap:normalPng,normalStrength:1.35,surfaceMaterial:ceramic}),
      makePiece({name:'Arche B',x:8,y:2,z:0,w:6,h:4,d:1.2,yaw:90,primitive:'arch',worldUv:true,
        texture:mediaPng,normalMap:normalPng,normalStrength:.65,surfaceMaterial:ceramic}),
      makePiece({name:'Barre inox',x:-4,y:1,z:0,w:.2,h:2,d:.2,primitive:'cylinder',worldUv:true,
        normalMap:tinyPng,normalStrength:2.25,surfaceMaterial:metal}),
    ],
  };

  const parsed=parseMap(authored);
  const expectedJson=JSON.stringify(parsed);
  assert.equal(parsed.pieces[0].primitive,'arch');
  assert.equal(parsed.pieces[0].worldUv,true);
  assert.equal(parsed.pieces[0].normalMap,normalPng);
  assert.equal(parsed.pieces[0].normalStrength,1.35);
  assert.deepEqual(parsed.pieces[0].surfaceMaterial,{...ceramic,metalness:0,anisotropy:0,opacity:1});

  // 1) encodeRoomMapLink / decodeRoomMapDocument (both invite & room modes + fragmentation)
  for(const forRoom of [false,true]){
    const encoded=await encodeRoomMapLink(parsed,forRoom);
    assert.ok(encoded,'expected encoded link for forRoom='+forRoom);
    const decoded=parseMap(await decodeRoomMapDocument(encoded));
    assert.equal(JSON.stringify(decoded),expectedJson);
  }

  // 2) prepareProgressiveMap / decodeMapCore / putMapImage (shared + legacy)
  const progressive=prepareProgressiveMap(parsed);
  assert.ok(progressive?.shared,'expected shared deduplicated progressive plan');
  assert.equal(progressive.images.length,2);
  assert.equal(progressive.shared.images.length,1);

  const sharedCore=await decodeMapCore(await progressive.shared.core);
  const sharedRestored=parseMap(sharedCore.map);
  // normalMap, normalStrength, surfaceMaterial, arch, worldUv must already be intact on core
  assert.equal(sharedRestored.pieces[0].primitive,'arch');
  assert.equal(sharedRestored.pieces[0].worldUv,true);
  assert.equal(sharedRestored.pieces[0].normalMap,normalPng);
  assert.equal(sharedRestored.pieces[0].normalStrength,1.35);
  assert.deepEqual(sharedRestored.pieces[0].surfaceMaterial,parsed.pieces[0].surfaceMaterial);
  assert.equal(sharedRestored.pieces[0].texture,null);
  const aliases=new Map((sharedCore.aliases??[]).map(([i,...rest])=>[i,rest]));
  for(const item of progressive.shared.images){
    for(const idx of [item.index,...(aliases.get(item.index)??[])]){
      assert.equal(putMapImage(sharedRestored,idx,item.source),true);
    }
  }
  assert.equal(JSON.stringify(sharedRestored),expectedJson);

  const legacyCore=await decodeMapCore(await progressive.core);
  const legacyRestored=parseMap(legacyCore.map);
  for(const item of progressive.images){
    assert.equal(putMapImage(legacyRestored,item.index,item.source),true);
  }
  assert.equal(JSON.stringify(legacyRestored),expectedJson);
});

test('full 404-piece Pool Room survives room link fragmentation, progressive room sync, and applies surfaceMaterial in-game',async t=>{
  withMockDom(t);
  const parsed=parseMap(poolRoom());
  const expectedJson=JSON.stringify(parsed);
  const expectedId=mapCode('custom-'+mapCode(expectedJson));
  assert.ok(parsed.pieces.length>=300);

  // Room link + fragmentation round-trip
  const encoded=await encodeRoomMapLink(parsed,true);
  assert.ok(encoded);
  const fragments=splitRoomMap(encoded);
  assert.ok(fragments&&fragments.length>=2);
  const transfer={};
  let reassembled=null;
  for(const frame of fragments)reassembled=receiveMapFragment(frame,transfer);
  assert.equal(reassembled,encoded);
  assert.equal(JSON.stringify(parseMap(await decodeRoomMapDocument(reassembled))),expectedJson);

  // Progressive sync through connectMaps (loadRoomCore + loadRoomImage) at low quality level (2)
  const scene=new T.Scene(),arena=makeMockArena();
  let level=2;
  const maps=connectMaps({scene,arena,boot:new T.Vector3(),onReset(){},onVisual(){},getLevel:()=>level,defaultObjects:[]});
  const progressive=prepareProgressiveMap(parsed);
  assert.ok(progressive?.shared);
  const count=await maps.loadRoomCore(await progressive.shared.core,expectedId,()=>true);
  assert.equal(count,progressive.shared.images.length);
  assert.equal(maps.roomMapId,expectedId);
  for(const image of progressive.shared.images){
    assert.equal(maps.loadRoomImage(image.index,image.source,expectedId),true);
  }
  assert.equal(maps.roomMapId,null);
  assert.equal(mapCode(maps.signature),expectedId);
  assert.equal(JSON.stringify(maps.currentMap),expectedJson);

  // Verify surfaceMaterial & normalScale actually applied to rendered meshes
  const meshes=[];
  scene.traverse(obj=>{if(obj.isMesh&&Number.isInteger(obj.userData.mapIndex))meshes.push(obj);});
  const archIndex=parsed.pieces.findIndex(p=>p.primitive==='arch');
  const archMesh=meshes.find(m=>m.userData.mapIndex===archIndex);
  assert.ok(archMesh,'expected rendered arch mesh');
  assert.equal(archMesh.material.isMeshPhysicalMaterial,true);
  assert.ok(archMesh.material.clearcoat>.8,'ceramic arch must retain clearcoat');
  assert.equal(archMesh.material.normalScale.x,.85);

  const glassIndex=parsed.pieces.findIndex(p=>p.name==='Verrière');
  const glassMesh=meshes.find(m=>m.userData.mapIndex===glassIndex);
  assert.ok(glassMesh,'expected rendered skylight glass mesh');
  assert.equal(glassMesh.material.isMeshPhysicalMaterial,true);
  assert.equal(glassMesh.material.transparent,true);
  assert.equal(glassMesh.material.opacity,.2);
  assert.equal(glassMesh.material.map,null);

  // refreshMaterials must preserve surfaceMaterial on custom maps
  level=8;
  maps.refreshMaterials();
  assert.equal(glassMesh.material.map,null);
  assert.equal(archMesh.material.isMeshPhysicalMaterial,true);
  maps.reset();
});

test('arch 3-box colliders allow free pass-through and block piers and lintel at 0, 90, and 45 degrees',t=>{
  withMockDom(t);
  for(const yaw of [0,90,45]){
    const scene=new T.Scene(),arena=makeMockArena();
    const maps=connectMaps({scene,arena,boot:new T.Vector3(),onReset(){},onVisual(){},getLevel:()=>6,defaultObjects:[]});
    const w=6,h=5,d=1.2;
    const cx=2,cy=2.5,cz=-3;
    maps.load({
      format:'gorilla-lab-map',version:1,name:'Arch '+yaw,spawn:{x:0,y:.1,z:4,yaw:0},
      pieces:[makePiece({name:'Arche',x:cx,y:cy,z:cz,w,h,d,yaw,primitive:'arch',solid:true,surfaceSound:{clip:'ceramic',volume:.7,minImpact:1}})],
    });
    assert.equal(arena.boxes.length,3,'solid arch must produce 3 colliders at yaw='+yaw);
    assert.ok(arena.boxes.every(b=>b.sound?.clip==='ceramic'),'surfaceSound must attach to all 3 arch boxes');

    const q=new T.Quaternion().setFromEuler(new T.Euler(0,T.MathUtils.degToRad(yaw),0,'YXZ'));
    const toWorld=(lx,ly,lz)=>new T.Vector3(lx,ly,lz).applyQuaternion(q).add(new T.Vector3(cx,cy,cz));
    const hit=new T.Vector3(),normal=new T.Vector3();

    // 1) Player & hand sweep straight through the arch opening (local x=0, y=-0.4, z from +2 to -2)
    const start=toWorld(0,-.4,2),end=toWorld(0,-.4,-2);
    assert.equal(handContact(start,end,.18,arena.boxes,hit,normal),null,'player must pass freely through arch opening at yaw='+yaw);
    assert.equal(palmContact(start,end,q,arena.boxes,hit,normal),null,'VR palm must pass freely through arch opening at yaw='+yaw);
    const mid=toWorld(0,-.4,0);
    for(const box of arena.boxes)assert.equal(penetration(mid,.18,box,normal),0);

    // 2) Left and right piers must block both player spheres and VR palms
    for(const pierX of [-w*.42,w*.42]){
      const pStart=toWorld(pierX,0,2),pEnd=toWorld(pierX,0,-2);
      assert.ok(handContact(pStart,pEnd,.18,arena.boxes,hit,normal),'player must collide with pier at x='+pierX+' yaw='+yaw);
      assert.ok(palmContact(pStart,pEnd,q,arena.boxes,hit,normal),'VR palm must collide with pier at x='+pierX+' yaw='+yaw);
      const inside=toWorld(pierX,0,0);
      const pos=inside.clone(),vel=new T.Vector3();
      solve(pos,.18,arena.boxes,vel,0,0,1/60);
      assert.ok(pos.distanceTo(inside)>.2,'solver must push player out of pier at yaw='+yaw);
    }

    // 3) Top lintel must block a high sweep through x=0, y=+0.39*h
    const lStart=toWorld(0,h*.39,2),lEnd=toWorld(0,h*.39,-2);
    assert.ok(handContact(lStart,lEnd,.18,arena.boxes,hit,normal),'player must collide with top lintel at yaw='+yaw);
    assert.ok(palmContact(lStart,lEnd,q,arena.boxes,hit,normal),'VR palm must collide with top lintel at yaw='+yaw);

    // 4) Non-solid arch generates zero colliders
    maps.load({
      format:'gorilla-lab-map',version:1,name:'Arch nonsolid',spawn:{x:0,y:.1,z:4,yaw:0},
      pieces:[makePiece({name:'Arche',x:cx,y:cy,z:cz,w,h,d,yaw,primitive:'arch',solid:false})],
    });
    assert.equal(arena.boxes.length,0);
    maps.reset();
  }
});

test('VR gaze swimming, desktop 3D gaze swimming, and smooth ledge exit work across pitch and depth regimes',()=>{
  // Breaststroke lateral asymmetry: outward sweep produces stronger thrust than inward recovery
  const leftOut=new T.Vector3(),leftIn=new T.Vector3();
  applySwimStroke(leftOut,new T.Vector3(2,0,0),0,'left',1,1/72,0);
  applySwimStroke(leftIn,new T.Vector3(-2,0,0),0,'left',1,1/72,0);
  assert.ok(leftOut.x>Math.abs(leftIn.x)*2.5);
  const rightOut=new T.Vector3(),rightIn=new T.Vector3();
  applySwimStroke(rightOut,new T.Vector3(-2,0,0),0,'right',1,1/72,0);
  applySwimStroke(rightIn,new T.Vector3(2,0,0),0,'right',1,1/72,0);
  assert.ok(Math.abs(rightOut.x)>rightIn.x*2.5);

  // Invalid inputs (too slow, tracking spike, bad dt, NaN) are safely rejected
  const v=new T.Vector3();
  assert.equal(applySwimStroke(v,new T.Vector3(.1,0,0),0,'left',1,1/72),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,10,0),0,'left',1,1/72),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,0,-2),0,'left',1,0),false);
  assert.equal(applySwimStroke(v,new T.Vector3(0,0,-2),0,'left',1,.2),false);
  assert.equal(applySwimStroke(v,new T.Vector3(NaN,0,0),0,'left',1,1/72),false);
  assert.equal(v.length(),0);

  // Desktop 3D gaze swimming: forward (z=-1) follows pitch; strafe (x=1, z=0) remains horizontal
  const strafe=swimStickDirection(new T.Vector3(),1,0,Math.PI/3,Math.sin(1.1));
  assert.ok(strafe.y===0);
  assert.ok(Math.abs(strafe.length()-1)<1e-9);
  const backUp=swimStickDirection(new T.Vector3(),0,1,0,Math.sin(Math.PI/4));
  assert.ok(backUp.y<-.6&&backUp.z>.6,'backward input while looking up dives backward');
  const clamped=swimStickDirection(new T.Vector3(),0,-1,0,NaN);
  assert.ok(clamped.y===0);
  assert.equal(clamped.z,-1);

  // Smooth surface ledge exit (Pool Room geometry: waterHeight = -0.10, deck top = +0.225, minFeet = -0.58)
  const tryStep=createPlayerStep();
  const deckHalf=new T.Vector3(5,1.0125,5);
  const deck={position:new T.Vector3(0,-1.80+1.0125,-6),quaternion:new T.Quaternion(),half:deckHalf,min:deckHalf.clone().negate(),shape:boxCollider(deckHalf)};
  const waterHeight=-.10,minFeet=waterHeight-.48;

  // Near surface: feet at -0.35 (0.25m under water, rise = 0.575 <= 0.64) smoothly climbs ledge
  const moveNear=new T.Vector3(0,0,-.12);
  const stepped=tryStep({position:new T.Vector3(0,.52,-.84),feetY:-.35,headHeight:.87,movement:moveNear,boxes:[deck],swimming:true,minFeet});
  assert.equal(stepped,true,'swimmer near surface should step onto pool deck');
  assert.ok(moveNear.y>.55&&moveNear.y<.62);

  // Deep underwater: feet at -0.80 < minFeet (-0.58) must NOT teleport onto deck
  const moveDeep=new T.Vector3(0,0,-.12);
  assert.equal(tryStep({position:new T.Vector3(0,.07,-.84),feetY:-.80,headHeight:.87,movement:moveDeep,boxes:[deck],swimming:true,minFeet}),false);

  // Blocked by low ceiling directly above deck edge: must NOT clip through ceiling
  const ceilHalf=new T.Vector3(5,.2,5);
  const ceiling={position:new T.Vector3(0,.90,-6),quaternion:new T.Quaternion(),half:ceilHalf,min:ceilHalf.clone().negate(),shape:boxCollider(ceilHalf)};
  const moveBlocked=new T.Vector3(0,0,-.12);
  assert.equal(tryStep({position:new T.Vector3(0,.52,-.84),feetY:-.35,headHeight:.87,movement:moveBlocked,boxes:[deck,ceiling],swimming:true,minFeet}),false);
});

test('VR native XR path and mobile pixel budget invariants hold',()=>{
  const mainSource=readFileSync(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
  assert.match(mainSource,/const vrPostRendered=false;/);
  assert.match(mainSource,/renderWaterReflection\([^)]*!wetView&&!inVR&&!mobileScreen/);
  assert.match(mainSource,/const useScreenBloom=!inVR&&!worldFade\.visible&&settings\.bloom/);
  assert.match(mainSource,/renderPath:'native-xr'/);
  assert.match(mainSource,/swimStickDirection\(scratch,scratch\.x,scratch\.z,yaw,Math\.sin\(pitch\)\)/);

  // Mobile pixel budget never exceeds 1.4M pixels or min(dpr, 1.65)
  for(const [w,h,dpr] of [[390,844,3],[430,932,3],[1024,1366,2],[360,640,1]]){
    for(let level=1;level<=10;level++){
      const ratio=screenPixelRatio(level,dpr,true,w,h);
      assert.ok(ratio>0&&ratio<=Math.min(dpr,1.65)+1e-9);
      assert.ok(w*h*ratio*ratio<=1_400_000+1,'mobile budget exceeded at '+w+'x'+h+' Q'+level);
    }
  }
  // Desktop pixel ratio scales monotonically from Q1 to Q10
  let prev=0;
  for(let level=1;level<=10;level++){
    const ratio=screenPixelRatio(level,2,false,1920,1080);
    assert.ok(ratio>prev&&ratio<=1.75+1e-9);
    prev=ratio;
  }
});

test('syncActiveMapLinks handles 404-piece Pool Room, localStorage quota errors, IndexedDB rejections, and map reset cleanly',async()=>{
  const mainSource=readFileSync(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
  const match=mainSource.match(/function syncActiveMapLinks\(\)\{[\s\S]*?\n\}/);
  assert.ok(match,'syncActiveMapLinks must exist in main.js');
  const fnSource=match[0];
  assert.match(mainSource,/import\s*\{[^}]*\bclearLocalMap\b[^}]*\}\s*from\s*'\.\/map-storage\.js'/);

  // Build an isolated harness executing the exact syncActiveMapLinks function from main.js
  const runHarness=new Function(
    'maps','localStorage','writeLocalMap','clearLocalMap','worldProject','worldCard','worldMap','startingMap','mapQuery','document',
    fnSource+'\nreturn syncActiveMapLinks;'
  );

  const pool=parseMap(poolRoom());
  const storage=new Map();
  let quotaError=false;
  const mockStorage={
    setItem(k,v){if(quotaError)throw new DOMException('Quota exceeded','QuotaExceededError');storage.set(k,v);},
    removeItem(k){storage.delete(k);},
  };
  let idbWrites=0,idbClears=0,idbReject=false,lastWrittenKey=null,lastWrittenValue=null;
  const mockWrite=async(k,v)=>{idbWrites++;lastWrittenKey=k;lastWrittenValue=v;if(idbReject)throw Error('IDB blocked');};
  const mockClear=async k=>{idbClears++;lastWrittenKey=k;lastWrittenValue=null;if(idbReject)throw Error('IDB blocked');};
  const links=[{href:'./editor.html'},{href:'./editor.html?old=1'}];
  const mockDoc={querySelectorAll:()=>links};

  // 1) Normal 404-piece Pool Room handoff: compact plan in localStorage (no base64 textures), full map in IndexedDB
  let maps={active:true,currentMap:pool};
  let sync=runHarness(maps,mockStorage,mockWrite,mockClear,null,null,null,false,new URLSearchParams('exercise=poolroom'),mockDoc);
  sync();
  const planRaw=storage.get('gorilla-lab-active-floor-plan');
  assert.ok(planRaw&&planRaw.length<120_000,'floor plan in localStorage must stay compact without base64 textures');
  assert.equal(JSON.parse(planRaw).pieces.length,pool.pieces.length);
  assert.equal(lastWrittenKey,'gorilla-lab-editor-from-game');
  assert.equal(JSON.parse(lastWrittenValue).pieces.length,pool.pieces.length);
  assert.ok(links.every(l=>l.href==='./editor.html?fromGame=1'));

  // 2) localStorage QuotaExceededError must NOT throw and must STILL write full map to IndexedDB
  quotaError=true;
  const writesBefore=idbWrites;
  assert.doesNotThrow(()=>sync());
  assert.equal(idbWrites,writesBefore+1,'IndexedDB handoff must still run when localStorage throws QuotaExceededError');
  assert.ok(links.every(l=>l.href==='./editor.html?fromGame=1'));

  // 3) IndexedDB rejection must NOT cause unhandledRejection
  let unhandled=null;
  const onUnhandled=err=>{unhandled=err;};
  process.once('unhandledRejection',onUnhandled);
  idbReject=true;
  assert.doesNotThrow(()=>sync());
  await new Promise(r=>setTimeout(r,20));
  process.removeListener('unhandledRejection',onUnhandled);
  assert.equal(unhandled,null,'IndexedDB rejection must be caught cleanly');

  // 4) Map reset (maps.active=false) clears both localStorage & IndexedDB and resets editor links even after worldProject or ?exercise
  quotaError=false;idbReject=false;
  maps={active:false,currentMap:null};
  sync=runHarness(maps,mockStorage,mockWrite,mockClear,{maps:[]},'card-1',pool,false,new URLSearchParams('exercise=poolroom'),mockDoc);
  assert.doesNotThrow(()=>sync());
  assert.equal(storage.has('gorilla-lab-active-floor-plan'),false);
  assert.equal(idbClears,1);
  assert.ok(links.every(l=>l.href==='./editor.html'));

  // 5) Active worldProject with matching worldMap links to project card
  maps={active:true,currentMap:pool};
  sync=runHarness(maps,mockStorage,mockWrite,mockClear,{maps:[]},'card-1',pool,false,new URLSearchParams('project=1'),mockDoc);
  sync();
  assert.ok(links.every(l=>l.href==='./editor.html?project=1&card=card-1'));
});
