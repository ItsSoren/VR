import * as T from 'three';
import {normalizeOre,terrainDigSettings} from './mining.js';
import {normalizeModelPack,createModelUnitGeometry,createModelMaterial,disposeModelMaterial,modelDimensions} from './model-pack.js';

export const maxTerrainDetail=512;
export const maxTerrainCellDetail=2;
export const defaultTerrainTextureDensity=1/2.6**2;
export const maxTerrainRules=10000;
export const maxTerrainDensity=20;
export const maxTerrainRuleInstances=1_000_000;
export const maxTerrainPropSize=10_000;
export const maxTerrainColliders=10_000;
export const maxTerrainRuleColors=10;
export const maxTerrainSizeVariation=10;
const maxTextureDensity=10_000;
const defaultDetail = 16;
const maxSculptHeight = 10_000;
const grids = new WeakMap();
const clamp = T.MathUtils.clamp;
const lerp = T.MathUtils.lerp;
const smooth = t => t * t * (3 - 2 * t);

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

function validVegetationModel(raw) {
  if(!raw)return null;
  const normalized=normalizeModelPack({version:1,models:[raw]});
  return normalized.models[0]?.parts.length ? normalized.models[0] : null;
}
const texturePattern=/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\r\n]+$/i;
function terrainDetail(value,fallback=defaultDetail){
  return Math.round(bounded(value,1,maxTerrainDetail,fallback));
}

function readVegetationDensity(value,name,area,legacyRate,legacyMax){
  if(Number.isFinite(value[name+'Density']))return bounded(value[name+'Density'],0,maxTerrainDensity,0);
  const legacy=bounded(value[name],0,1,0);
  if(!legacy)return 0;
  const count=Math.max(1,Math.round(Math.min(legacyMax,area*legacyRate)*legacy));
  return bounded(count/area,0,maxTerrainDensity,0);
}

const distributionKinds=['grass','shrub','model'];
const fitModes=['keep','fit','stretch'];
const colorPattern=/^#[a-f\d]{6}$/i;

export const maxTerrainOctaves=20;
function normalizeTerrainScatter(raw={}){
  const ordered=(a,b)=>a<=b?[a,b]:[b,a];
  const [minHeight,maxHeight]=ordered(bounded(raw.minHeight,-300,300,-300),bounded(raw.maxHeight,-300,300,300));
  const [minX,maxX]=ordered(bounded(raw.minX,0,100,0),bounded(raw.maxX,0,100,100));
  const [minZ,maxZ]=ordered(bounded(raw.minZ,0,100,0),bounded(raw.maxZ,0,100,100));
  return {minHeight,maxHeight,minX,maxX,minZ,maxZ,maxSlope:bounded(raw.maxSlope,0,90,90),
    yaw:bounded(raw.yaw,-360,360,0),yawVariation:bounded(raw.yawVariation,0,360,360)};
}
function normalizeReliefArea(raw){
  return raw?{x:bounded(raw.x,-256,256,0),z:bounded(raw.z,-256,256,0),
    radius:bounded(raw.radius,.1,512,5),blend:bounded(raw.blend,0,1,.5)}:null;
}
export function normalizeTerrainRule(rule={}){
  const model=validVegetationModel(rule.model);
  const kind=model?'model':rule.kind==='shrub'?'shrub':'grass';
  const color=kind==='grass'?'#527a34':kind==='shrub'?'#36583c':'#ffffff';
  const palette=(Array.isArray(rule.colors)?rule.colors:[rule.colorA,rule.colorB])
    .slice(0,maxTerrainRuleColors).map(value=>colorPattern.test(value)?value:color);
  while(palette.length<2)palette.push(palette.at(-1)??color);
  return {
    kind,model,density:bounded(rule.density,0,maxTerrainDensity,1),
    colors:palette,
    seed:Math.round(bounded(rule.seed,0,2147483647,1)),
    size:bounded(rule.size,.05,maxTerrainPropSize,1),
    fit:fitModes.includes(rule.fit)?rule.fit:'keep',
    collidable:rule.collidable===true,
    variation:bounded(rule.variation,0,maxTerrainSizeVariation,0),
    ...(Number.isFinite(rule.groundOffset)&&Math.abs(rule.groundOffset)>1e-6?{groundOffset:bounded(rule.groundOffset,-10,10,0)}:{}),
    ...(Number.isInteger(rule.chunks)&&rule.chunks>=1?{chunks:Math.min(12,rule.chunks)}:{}),
    ...(Number.isFinite(rule.viewDistance)&&rule.viewDistance>0?{viewDistance:bounded(rule.viewDistance,1,500,0)}:{}),
    ...(typeof rule.lod==='boolean'?{lod:rule.lod}:{}),
    ...(Number.isFinite(rule.lodRange)&&rule.lodRange>0?{lodRange:bounded(rule.lodRange,4,200,20)}:{}),
    ...(typeof rule.optional==='boolean'?{optional:rule.optional}:{}),
    ...(rule.alignMode==='slope'||rule.alignMode==='angle'?{alignMode:rule.alignMode}:{}),
    ...(Number.isFinite(rule.alignPitch)&&Math.abs(rule.alignPitch)>1e-4?{alignPitch:bounded(rule.alignPitch,-90,90,0)}:{}),
    ...(Number.isFinite(rule.alignRoll)&&Math.abs(rule.alignRoll)>1e-4?{alignRoll:bounded(rule.alignRoll,-90,90,0)}:{}),
    ...(Number.isFinite(rule.alignBlend)&&rule.alignBlend<0.9999?{alignBlend:bounded(rule.alignBlend,0,1,1)}:{}),
    ...(rule.scatter?{scatter:normalizeTerrainScatter(rule.scatter)}:{}),
  };
}

function readTerrainRules(value,area){
  if(Array.isArray(value.rules))return value.rules.slice(0,maxTerrainRules)
    .filter(rule=>rule&&typeof rule==='object'&&distributionKinds.includes(rule.kind))
    .filter(rule=>rule.kind!=='model'||validVegetationModel(rule.model))
    .map(normalizeTerrainRule);
  return [['grass',5,3200,.42],['shrub',.17,48,.85]].flatMap(([kind,rate,limit,cube])=>{
    const density=readVegetationDensity(value,kind,area,rate,limit);
    const model=value[kind+'Model'];
    if(!density&&!model&&!(kind==='grass'&&value.grassTexture))return [];
    return [normalizeTerrainRule({kind,model,density,seed:value.seed,
      size:bounded(value[kind+'Size'],.1,5,1)*(model?cube:1),fit:model?'stretch':'keep',variation:.38,...(kind==='grass'&&value.grassTexture&&!model?{colorA:'#ffffff',colorB:'#ffffff'}:{})})];
  });
}

const holeSets = new WeakMap();
const cellDetailMaps = new WeakMap();
const subHoleSets = new WeakMap();
const triHoleSets = new WeakMap();
function normalizeHoles(raw, detail) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const limit = detail * detail;
  const set = new Set();
  for (const v of raw) {
    if (Number.isInteger(v) && v >= 0 && v < limit) set.add(v);
  }
  return set.size ? Array.from(set).sort((a, b) => a - b) : null;
}
function normalizeCellDetail(raw, detail) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const limit = detail * detail;
  const map = new Map();
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const [idx, lvl] = entry;
    if (Number.isInteger(idx) && idx >= 0 && idx < limit && (lvl === 1 || lvl === 2)) {
      const prev = map.get(idx) ?? 0;
      if (lvl > prev) map.set(idx, lvl);
    }
  }
  return map.size ? Array.from(map.entries()).sort((a, b) => a[0] - b[0]) : null;
}
const subHolePattern = /^(\d+):(\d+):(\d+)$/;
function normalizeSubHoles(raw, detail, cellDetail) {
  if (!Array.isArray(raw) || !raw.length || !Array.isArray(cellDetail) || !cellDetail.length) return null;
  const limit = detail * detail;
  const detailMap = new Map(cellDetail);
  const set = new Set();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const match = subHolePattern.exec(entry);
    if (!match) continue;
    const cellIdx = Number(match[1]), sr = Number(match[2]), sc = Number(match[3]);
    if (cellIdx < 0 || cellIdx >= limit) continue;
    const level = detailMap.get(cellIdx);
    if (!level) continue;
    const n = 1 << level;
    if (sr < 0 || sr >= n || sc < 0 || sc >= n) continue;
    set.add(`${cellIdx}:${sr}:${sc}`);
  }
  return set.size ? Array.from(set).sort() : null;
}
const triHolePattern = /^(\d+):(\d+):(\d+):([01])$/;
function normalizeTriHoles(raw, detail, cellDetail) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const limit = detail * detail;
  const detailMap = Array.isArray(cellDetail) && cellDetail.length ? new Map(cellDetail) : null;
  const set = new Set();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const match = triHolePattern.exec(entry);
    if (!match) continue;
    const cellIdx = Number(match[1]), sr = Number(match[2]), sc = Number(match[3]), tri = Number(match[4]);
    if (cellIdx < 0 || cellIdx >= limit) continue;
    const level = detailMap ? (detailMap.get(cellIdx) ?? 0) : 0;
    const n = 1 << level;
    if (sr < 0 || sr >= n || sc < 0 || sc >= n) continue;
    set.add(`${cellIdx}:${sr}:${sc}:${tri}`);
  }
  return set.size ? Array.from(set).sort() : null;
}
function holeSetFor(terrain) {
  const holes = terrain?.holes;
  if (!Array.isArray(holes) || !holes.length) return null;
  let set = holeSets.get(holes);
  if (!set) {
    set = new Set(holes);
    holeSets.set(holes, set);
  }
  return set;
}
function cellDetailMapFor(terrain) {
  const cellDetail = terrain?.cellDetail;
  if (!Array.isArray(cellDetail) || !cellDetail.length) return null;
  let map = cellDetailMaps.get(cellDetail);
  if (!map) {
    map = new Map();
    for (const entry of cellDetail) {
      if (Array.isArray(entry) && entry.length >= 2 && (entry[1] === 1 || entry[1] === 2)) {
        map.set(entry[0], entry[1]);
      }
    }
    cellDetailMaps.set(cellDetail, map);
  }
  return map.size ? map : null;
}
function subHoleSetFor(terrain) {
  const subHoles = terrain?.subHoles;
  if (!Array.isArray(subHoles) || !subHoles.length) return null;
  let set = subHoleSets.get(subHoles);
  if (!set) {
    set = new Set(subHoles);
    subHoleSets.set(subHoles, set);
  }
  return set;
}
function triHoleSetFor(terrain) {
  const triHoles = terrain?.triHoles;
  if (!Array.isArray(triHoles) || !triHoles.length) return null;
  let set = triHoleSets.get(triHoles);
  if (!set) {
    set = new Set(triHoles);
    triHoleSets.set(triHoles, set);
  }
  return set;
}
export function getTerrainCellLevel(terrain, cellIdx) {
  const map = cellDetailMapFor(terrain);
  return map ? (map.get(cellIdx) ?? 0) : 0;
}
export function isTerrainSubHole(terrain, cellIdx, sr, sc) {
  const set = subHoleSetFor(terrain);
  return set ? set.has(`${cellIdx}:${sr}:${sc}`) : false;
}
export function isTerrainTriHole(terrain, cellIdx, sr, sc, tri) {
  if (holeSetFor(terrain)?.has(cellIdx)) return true;
  if (getTerrainCellLevel(terrain, cellIdx) >= 1 && subHoleSetFor(terrain)?.has(`${cellIdx}:${sr}:${sc}`)) return true;
  const set = triHoleSetFor(terrain);
  return set ? set.has(`${cellIdx}:${sr}:${sc}:${tri}`) : false;
}
export function terrainCellFlipped(piece, col, row) {
  if (!piece?.terrain) return false;
  const grid = gridFor(piece);
  return flippedCell(col, row, grid.diagonalSeed, grid.layout);
}
function triCentroidLocal(col, row, sr, sc, n, w, d, detail, flipped, tri) {
  let tfx, tfz;
  if (flipped) {
    tfx = tri === 0 ? 1 / 3 : 2 / 3;
    tfz = tri === 0 ? 2 / 3 : 1 / 3;
  } else {
    tfx = tri === 0 ? 1 / 3 : 2 / 3;
    tfz = tri === 0 ? 1 / 3 : 2 / 3;
  }
  return [
    ((col + (sc + tfx) / n) / detail - 0.5) * w,
    ((row + (sr + tfz) / n) / detail - 0.5) * d,
  ];
}
function remapHoles(holes, oldDetail, newDetail) {
  if (!Array.isArray(holes) || !holes.length) return null;
  const set = new Set();
  const oldLimit = oldDetail * oldDetail;
  for (const idx of holes) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= oldLimit) continue;
    const oldRow = Math.floor(idx / oldDetail);
    const oldCol = idx % oldDetail;
    const centerCol = clamp(Math.floor(((oldCol + 0.5) / oldDetail) * newDetail), 0, newDetail - 1);
    const centerRow = clamp(Math.floor(((oldRow + 0.5) / oldDetail) * newDetail), 0, newDetail - 1);
    set.add(centerRow * newDetail + centerCol);
    if (newDetail > oldDetail) {
      const c0 = Math.max(0, Math.ceil((oldCol / oldDetail) * newDetail - 0.5));
      const c1 = Math.min(newDetail - 1, Math.floor(((oldCol + 1) / oldDetail) * newDetail - 0.5 - 1e-9));
      const r0 = Math.max(0, Math.ceil((oldRow / oldDetail) * newDetail - 0.5));
      const r1 = Math.min(newDetail - 1, Math.floor(((oldRow + 1) / oldDetail) * newDetail - 0.5 - 1e-9));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          set.add(r * newDetail + c);
        }
      }
    }
  }
  return set.size ? Array.from(set).sort((a, b) => a - b) : null;
}
function isLocalHole(piece, holes, localX, localZ, subHoles = subHoleSetFor(piece?.terrain), cellDetailMap = cellDetailMapFor(piece?.terrain), triHoles = triHoleSetFor(piece?.terrain)) {
  if (!holes && !subHoles && !triHoles) return false;
  const u = localX / piece.w + 0.5;
  const v = localZ / piece.d + 0.5;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  const detail = piece.terrain.detail;
  const gx = u * detail, gz = v * detail;
  const col = Math.floor(gx), row = Math.floor(gz);
  const cellIdx = row * detail + col;
  if (holes?.has(cellIdx)) return true;
  const level = cellDetailMap ? (cellDetailMap.get(cellIdx) ?? 0) : 0;
  const fx = gx - col, fz = gz - row;
  if (level >= 1) {
    const n = 1 << level;
    const sfx = fx * n, sfz = fz * n;
    const sc = Math.min(n - 1, Math.floor(sfx));
    const sr = Math.min(n - 1, Math.floor(sfz));
    if (subHoles?.has(`${cellIdx}:${sr}:${sc}`)) return true;
    if (triHoles) {
      const lfx = sfx - sc, lfz = sfz - sr;
      const tri = (lfx + lfz <= 1) ? 0 : 1;
      return triHoles.has(`${cellIdx}:${sr}:${sc}:${tri}`);
    }
    return false;
  }
  if (triHoles) {
    const grid = gridFor(piece);
    const flipped = flippedCell(col, row, grid.diagonalSeed, grid.layout);
    const tri = flipped ? (fx <= fz ? 0 : 1) : (fx + fz <= 1 ? 0 : 1);
    return triHoles.has(`${cellIdx}:0:0:${tri}`);
  }
  return false;
}

export function normalizeTerrain(value = {},area=1) {
  const detail=terrainDetail(value?.detail);
  const heights = value?.heights,ore=normalizeOre(value?.ore);
  const dig=value?.diggable===true?terrainDigSettings(value):null;
  const holes=normalizeHoles(value?.holes,detail);
  const cellDetail=normalizeCellDetail(value?.cellDetail,detail);
  const subHoles=normalizeSubHoles(value?.subHoles,detail,cellDetail);
  const triHoles=normalizeTriHoles(value?.triHoles,detail,cellDetail);
  return {
    detail,
    ...(holes?{holes}:{}),
    ...(cellDetail?{cellDetail}:{}),
    ...(subHoles?{subHoles}:{}),
    ...(triHoles?{triHoles}:{}),
    ...(dig&&ore?{ore,oreYield:Math.round(bounded(value.oreYield,1,24,6))}:{}),
    ...(dig?{diggable:true,digResetSeconds:Math.round(bounded(value.digResetSeconds,0,3600,60)),
      digHardness:dig.hardness,digRadius:dig.radius,digDepth:dig.depth}:{}),
    ...(['varied','irregular','staggered'].includes(value?.triangulation)?{triangulation:value.triangulation}:{}),
    ...(value?.thickness>0?{thickness:bounded(value.thickness,0,100,0)}:{}),
    seed: Math.round(bounded(value?.seed, 0, 2147483647, 1)),
    amplitude: bounded(value?.amplitude, 0, 10_000, 0),
    frequency: bounded(value?.frequency, .00001, 100, .12),
    octaves:Math.round(bounded(value?.octaves,1,maxTerrainOctaves,3)),
    roughness:bounded(value?.roughness,0,1,.42),
    ridge:bounded(value?.ridge,0,1,0),
    edgeFade:bounded(value?.edgeFade,0,1,0),
    ...(value?.reliefArea?{reliefArea:normalizeReliefArea(value.reliefArea)}:{}),
    rules:readTerrainRules(value??{},area),
    ...(['triplanar','regolith'].includes(value?.projection)||dig&&value?.projection==='flat'?{projection:value.projection}:dig?{projection:'triplanar'}:{}),
    ...(value?.projection==='regolith'||value?.regolith?{regolith:{
      scale2:bounded(value?.regolith?.scale2,.05,2,.39),
      blend:bounded(value?.regolith?.blend,0,1,.26),
      contrast:bounded(value?.regolith?.contrast,0,1,.43),
      veinScale:bounded(value?.regolith?.veinScale,.01,.5,.073),
      ...(value?.regolith?.scale3!==undefined?{scale3:bounded(value.regolith.scale3,.02,1,.14)}:{}),
      ...(value?.regolith?.tintNoise!==undefined?{tintNoise:bounded(value.regolith.tintNoise,0,1,.28)}:{}),
      ...(typeof value?.regolith?.tintColor==='string'&&colorPattern.test(value.regolith.tintColor)?{tintColor:value.regolith.tintColor.toLowerCase()}:{}),
    }}:{}),
    textureDensity:bounded(value?.textureDensity,.0001,maxTextureDensity,defaultTerrainTextureDensity),
    grassTexture:typeof value?.grassTexture==='string'&&value.grassTexture.length<500000&&texturePattern.test(value.grassTexture)?value.grassTexture:null,
    heights: Array.isArray(heights) && heights.length === (detail + 1) ** 2
      ? Array.from(heights, height => bounded(height, -maxSculptHeight, maxSculptHeight, 0))
      : null,
  };
}

// The brush, physics, and vegetation all sample the mesh's triangle split.
function alternateDiagonal(col,row,seed){return seed!==undefined&&hash(col,row,seed)>.5;}
function terrainLayout(terrain,detail=terrain.detail){
  const {triangulation,seed}=terrain;
  if(triangulation!=='irregular'&&triangulation!=='staggered')return null;
  const stride=detail+1,size=stride**2;
  const x=new Float32Array(size),z=new Float32Array(size);
  for(let row=0;row<=detail;row++)for(let col=0;col<=detail;col++){
    const i=row*stride+col;
    const inside=row>0&&row<detail&&col>0&&col<detail;
    const spread=inside&&triangulation==='irregular';
    x[i]=col+(spread?(2*hash(col,row,seed)-1)*.20:inside ? .25*(row%2?1:-1) : 0);
    z[i]=row+(spread?(2*hash(col,row,seed+417)-1)*.20:0);
  }
  return {x,z,staggered:triangulation==='staggered'};
}

function flippedCell(col,row,seed,layout){
  return layout?.staggered?row%2===1:alternateDiagonal(col,row,seed);
}

const triangleHit={a:0,b:0,c:0,u:0,v:0};
function hitTriangle(x,z,layout,a,b,c){
  const dx=x-layout.x[a],dz=z-layout.z[a];
  const bx=layout.x[b]-layout.x[a],bz=layout.z[b]-layout.z[a];
  const cx=layout.x[c]-layout.x[a],cz=layout.z[c]-layout.z[a];
  const inv=1/(bx*cz-bz*cx);
  const u=(dx*cz-dz*cx)*inv,v=(bx*dz-bz*dx)*inv;
  if(u< -1e-6||v< -1e-6||u+v>1+1e-6)return false;
  triangleHit.a=a;triangleHit.b=b;triangleHit.c=c;triangleHit.u=u;triangleHit.v=v;
  return true;
}

function hitCell(x,z,layout,stride,col,row,seed){
  const a=row*stride+col,b=a+1,c=a+stride,d=c+1;
  return flippedCell(col,row,seed,layout)
    ? hitTriangle(x,z,layout,a,c,d)||hitTriangle(x,z,layout,a,d,b)
    : hitTriangle(x,z,layout,a,c,b)||hitTriangle(x,z,layout,d,b,c);
}

function findTriangle(x,z,detail,seed,layout){
  const stride=detail+1,col=Math.min(detail-1,Math.floor(x)),row=Math.min(detail-1,Math.floor(z));
  if(hitCell(x,z,layout,stride,col,row,seed))return true;
  for(let r=Math.max(0,row-1);r<=Math.min(detail-1,row+1);r++){
    for(let c=Math.max(0,col-1);c<=Math.min(detail-1,col+1);c++){
      if((c!==col||r!==row)&&hitCell(x,z,layout,stride,c,r,seed))return true;
    }
  }
  return false;
}

function sampleGrid(heights, detail, x, z, diagonalSeed, layout) {
  const gx = clamp(x, 0, detail), gz = clamp(z, 0, detail);
  if(layout&&findTriangle(gx,gz,detail,diagonalSeed,layout)){
    const {a,b,c,u,v}=triangleHit;
    return heights[a]+(heights[b]-heights[a])*u+(heights[c]-heights[a])*v;
  }
  const col = Math.min(detail - 1, Math.floor(gx)), row = Math.min(detail - 1, Math.floor(gz));
  const u = gx - col, v = gz - row, stride = detail + 1;
  const i = row * stride + col;
  const a = heights[i], b = heights[i + 1], c = heights[i + stride], d = heights[i + stride + 1];
  if(alternateDiagonal(col,row,diagonalSeed)){
    return u>=v?a+(b-a)*u+(d-b)*v:a+(d-c)*u+(c-a)*v;
  }
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export function resizeTerrain(terrain, requestedDetail) {
  const detail=terrainDetail(requestedDetail,terrain.detail);
  if (detail === terrain.detail) return terrain;
  const holes=remapHoles(terrain.holes,terrain.detail,detail);
  const {holes:_oldHoles,...rest}=terrain;
  const nextBase=holes?{...rest,detail,holes}:{...rest,detail};
  if (!terrain.heights) return { ...nextBase, heights: null };
  const stride = detail + 1;
  const ratio = terrain.detail / detail;
  const previous=terrainLayout(terrain),next=terrainLayout(terrain,detail);
  const seed=terrain.triangulation?terrain.seed:undefined;
  const heights = Array.from({ length: stride ** 2 }, (_, i) =>
    sampleGrid(terrain.heights,terrain.detail,(next?.x[i]??i%stride)*ratio,(next?.z[i]??Math.floor(i/stride))*ratio,seed,previous));
  return { ...nextBase, heights };
}

function hash(x, z, seed) {
  let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed + 1, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x, z, seed) {
  const col = Math.floor(x), row = Math.floor(z);
  const u = smooth(x - col), v = smooth(z - row);
  const north = lerp(hash(col, row, seed), hash(col + 1, row, seed), u);
  const south = lerp(hash(col, row + 1, seed), hash(col + 1, row + 1, seed), u);
  return 2 * lerp(north, south, v) - 1;
}

function gridFor(piece) {
  const { w, d, terrain } = piece;
  const { detail, seed, amplitude, frequency, octaves, roughness, ridge, edgeFade, reliefArea, heights } = terrain;
  const cached = grids.get(piece);
  const sameNoise = cached && cached.w === w && cached.d === d && cached.detail === detail &&
    cached.triangulation===terrain.triangulation && cached.seed === seed && cached.amplitude === amplitude && cached.frequency === frequency &&
    cached.octaves === octaves && cached.roughness === roughness && cached.ridge === ridge && cached.edgeFade === edgeFade && cached.reliefArea === reliefArea;
  if (sameNoise && cached.heights === heights) return cached;

  const stride = detail + 1;
  const layout=sameNoise?cached.layout:terrainLayout(terrain);
  const procedural = sameNoise ? cached.procedural : new Float64Array(stride ** 2);
  if (!sameNoise && amplitude) {
    for (let row = 0; row <= detail; row++) {
      for (let col = 0; col <= detail; col++) {
        const i=row*stride+col;
        const localX=((layout?.x[i]??col)/detail-.5)*w,localZ=((layout?.z[i]??row)/detail-.5)*d;
        let mask=1;
        if(reliefArea){
          const distance=Math.hypot(localX-reliefArea.x,localZ-reliefArea.z);
          if(distance>=reliefArea.radius)continue;
          if(reliefArea.blend)mask=smooth(Math.min(1,(reliefArea.radius-distance)/(reliefArea.radius*reliefArea.blend)));
        }
        const x=localX*frequency,z=localZ*frequency;
        let height=0,weight=1,total=0;
        for(let octave=0;octave<octaves;octave++){
          const n=noise(x*2**octave,z*2**octave,seed+octave*13);
          height+=weight*lerp(n,1-2*Math.abs(n),ridge);
          total+=weight;weight*=roughness;
        }
        const fade=edgeFade?Math.pow(Math.max(0,Math.min(1,(.5-Math.abs(col/detail-.5))*2,
          (.5-Math.abs(row/detail-.5))*2)),edgeFade*2):1;
        // Preserve previously saved terrain shapes when users have not enabled new noise controls.
        const classic=octaves===3&&roughness===.42&&ridge===0&&edgeFade===0;
        procedural[row*stride+col]=mask*(classic
          ? amplitude*(.62*noise(x,z,seed)+.26*noise(x*2.03,z*2.03,seed+13)
              +.12*noise(x*4.13,z*4.13,seed+37))
          : amplitude*height/total*fade);
      }
    }
  }
  const surface = heights ? procedural.map((height, i) => height + heights[i]) : procedural;
  const grid = { w, d, detail, seed, layout, triangulation:terrain.triangulation, diagonalSeed:terrain.triangulation?seed:undefined, amplitude, frequency, octaves, roughness, ridge, edgeFade, reliefArea, heights, procedural, surface };
  grids.set(piece, grid);
  return grid;
}

function localHeight(grid, x, z) {
  const { detail, w, d, surface } = grid;
  return sampleGrid(surface, detail, (x / w + .5) * detail, (z / d + .5) * detail, grid.diagonalSeed,grid.layout);
}

export function terrainQuarterYaw(yaw=0){
  return (Math.round(yaw/90)%4+4)%4*90;
}

function terrainAxes(piece){
  const yaw=terrainQuarterYaw(piece.yaw);
  return {cos:[1,0,-1,0][yaw/90],sin:[0,1,0,-1][yaw/90]};
}

function terrainLocalXZ(piece,x,z){
  const {cos,sin}=terrainAxes(piece),dx=x-piece.x,dz=z-piece.z;
  return [cos*dx-sin*dz,sin*dx+cos*dz];
}

function terrainWorldSize(piece){
  return terrainQuarterYaw(piece.yaw)%180?{w:piece.d,d:piece.w}:{w:piece.w,d:piece.d};
}

export function isTerrainHole(piece, x, z) {
  const terrain = piece?.terrain;
  const holes = holeSetFor(terrain);
  const subHoles = subHoleSetFor(terrain);
  const triHoles = triHoleSetFor(terrain);
  if ((!holes && !subHoles && !triHoles) || !(piece.w > 0) || !(piece.d > 0)) return false;
  const [localX, localZ] = terrainLocalXZ(piece, x, z);
  return isLocalHole(piece, holes, localX, localZ, subHoles, cellDetailMapFor(terrain), triHoles);
}

export function terrainHeight(piece, x, z) {
  return piece.y+localHeight(gridFor(piece),...terrainLocalXZ(piece,x,z));
}

const seamTolerance=.25;
export function terrainSeam(piece,neighbor){
  if(!piece?.terrain||!neighbor?.terrain||piece===neighbor)return null;
  let best=null;
  const size=terrainWorldSize(piece),neighborSize=terrainWorldSize(neighbor);
  for(const [axis,along,length,span] of [['x','z','w','d'],['z','x','d','w']]){
    const lo=Math.max(piece[along]-size[span]/2,neighbor[along]-neighborSize[span]/2);
    const hi=Math.min(piece[along]+size[span]/2,neighbor[along]+neighborSize[span]/2);
    if(hi-lo<.05)continue;
    for(const side of [-1,1]){
      const edge=neighbor[axis]-side*neighborSize[length]/2;
      const delta=edge-(piece[axis]+side*size[length]/2);
      if(Math.abs(delta)<=seamTolerance&&(!best||Math.abs(delta)<Math.abs(best.delta)))
        best={axis,along,length,span,lo,hi,side,edge,delta};
    }
  }
  return best;
}

export function stitchTerrain(piece,neighbor,width=1.5){
  const seam=terrainSeam(piece,neighbor);
  if(!seam)return null;
  const {axis,along,length,span,lo,hi,side,edge,delta}=seam;
  let terrain=piece.terrain;
  if(Math.abs(terrainWorldSize(piece)[span]-terrainWorldSize(neighbor)[span])<1e-6&&Math.abs(piece[along]-neighbor[along])<1e-6){
    const source=neighbor.terrain.detail;
    const aligned=Math.ceil(terrain.detail/source)*source;
    if(aligned<=maxTerrainDetail)terrain=resizeTerrain(terrain,aligned);
  }
  const placed={...piece,[axis]:piece[axis]+delta,terrain};
  const {detail,procedural,heights,surface,layout}=gridFor(placed);
  const offsets=heights?.slice()??Array((detail+1)**2).fill(0);
  const band=Math.max(width,terrainWorldSize(placed)[length]/detail);
  const {cos,sin}=terrainAxes(placed);
  let clipped=false;
  for(let row=0;row<=detail;row++)for(let col=0;col<=detail;col++){
    const i=row*(detail+1)+col;
    const dx=((layout?.x[i]??col)/detail-.5)*placed.w,dz=((layout?.z[i]??row)/detail-.5)*placed.d;
    const x=placed.x+cos*dx+sin*dz,z=placed.z-sin*dx+cos*dz;
    const alongValue=along==='x'?x:z;
    if(alongValue<lo-1e-6||alongValue>hi+1e-6)continue;
    const distance=Math.max(0,side*(edge-(axis==='x'?x:z)));
    if(distance>band)continue;
    const reference=axis==='x'?terrainHeight(neighbor,edge,z):terrainHeight(neighbor,x,edge);
    const target=lerp(surface[i],reference-placed.y,smooth(1-distance/band))-procedural[i];
    offsets[i]=clamp(target,-maxSculptHeight,maxSculptHeight);
    clipped||=offsets[i]!==target;
  }
  return {piece:{...placed,terrain:{...terrain,heights:offsets}},clipped};
}

function neighborHeight(grid, col, row) {
  const { detail, surface } = grid;
  const stride = detail + 1;
  const x0 = Math.max(0, col - 1), x1 = Math.min(detail, col + 1);
  const z0 = Math.max(0, row - 1), z1 = Math.min(detail, row + 1);
  let total = 0, count = 0;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (x === col && z === row) continue;
      total += surface[z * stride + x];
      count++;
    }
  }
  return total / count;
}

export function sculptTerrain(piece, x, z, { mode, radius, strength, target, reuseOffsets=false, changedVertices,
  excavationDepth, originalOffsets } = {}) {
  if (!piece?.terrain || ![x, z, radius].every(Number.isFinite) || radius <= 0) return false;
  if (mode === 'subdivide') {
    const { detail } = piece.terrain;
    const { w, d } = piece;
    const [localX, localZ] = terrainLocalXZ(piece, x, z);
    const nearestX = clamp(localX, -w / 2, w / 2), nearestZ = clamp(localZ, -d / 2, d / 2);
    if ((localX - nearestX) ** 2 + (localZ - nearestZ) ** 2 >= radius ** 2) return false;
    const dx = w / detail, dz = d / detail;
    const gx = (localX / w + 0.5) * detail, gz = (localZ / d + 0.5) * detail;
    const c0 = Math.max(0, Math.floor(gx - radius / dx));
    const c1 = Math.min(detail - 1, Math.floor(gx + radius / dx));
    const r0 = Math.max(0, Math.floor(gz - radius / dz));
    const r1 = Math.min(detail - 1, Math.floor(gz + radius / dz));
    const curDetail = cellDetailMapFor(piece.terrain);
    const nextDetail = curDetail ? new Map(curDetail) : new Map();
    const curHoles = holeSetFor(piece.terrain);
    const nextHoles = curHoles ? new Set(curHoles) : new Set();
    const curSubHoles = subHoleSetFor(piece.terrain);
    const nextSubHoles = curSubHoles ? new Set(curSubHoles) : new Set();
    const curTriHoles = triHoleSetFor(piece.terrain);
    const nextTriHoles = curTriHoles ? new Set(curTriHoles) : new Set();
    const rSq = radius * radius;
    let changed = false;
    for (let row = r0; row <= r1; row++) {
      const cz = ((row + 0.5) / detail - 0.5) * d;
      for (let col = c0; col <= c1; col++) {
        const cx = ((col + 0.5) / detail - 0.5) * w;
        if ((cx - localX) ** 2 + (cz - localZ) ** 2 > rSq) continue;
        const cellIdx = row * detail + col;
        const prevLevel = nextDetail.get(cellIdx) ?? 0;
        if (prevLevel >= maxTerrainCellDetail) continue;
        const newLevel = prevLevel + 1;
        nextDetail.set(cellIdx, newLevel);
        const prefix = `${cellIdx}:`;
        if (prevLevel === 0) {
          if (nextHoles.delete(cellIdx)) {
            const n = 1 << newLevel;
            for (let sr = 0; sr < n; sr++) {
              for (let sc = 0; sc < n; sc++) {
                nextSubHoles.add(`${prefix}${sr}:${sc}`);
              }
            }
          }
          const t0 = nextTriHoles.delete(`${prefix}0:0:0`);
          const t1 = nextTriHoles.delete(`${prefix}0:0:1`);
          if (t0 || t1) {
            const flipped = terrainCellFlipped(piece, col, row);
            const n = 1 << newLevel;
            for (let sr = 0; sr < n; sr++) {
              for (let sc = 0; sc < n; sc++) {
                let d0 = false, d1 = false;
                for (const ctri of [0, 1]) {
                  const tfx = ctri === 0 ? 1 / 3 : 2 / 3;
                  const tfz = ctri === 0 ? 1 / 3 : 2 / 3;
                  const fx = (sc + tfx) / n, fz = (sr + tfz) / n;
                  const parentTri = flipped ? (fx <= fz ? 0 : 1) : (fx + fz <= 1 ? 0 : 1);
                  if ((parentTri === 0 && t0) || (parentTri === 1 && t1)) {
                    if (ctri === 0) d0 = true; else d1 = true;
                  }
                }
                if (d0 && d1) nextSubHoles.add(`${prefix}${sr}:${sc}`);
                else if (d0) nextTriHoles.add(`${prefix}${sr}:${sc}:0`);
                else if (d1) nextTriHoles.add(`${prefix}${sr}:${sc}:1`);
              }
            }
          }
        } else {
          const oldN = 1 << prevLevel;
          const toAdd = [];
          const triToAdd = [];
          for (let sr = 0; sr < oldN; sr++) {
            for (let sc = 0; sc < oldN; sc++) {
              if (nextSubHoles.delete(`${prefix}${sr}:${sc}`)) {
                toAdd.push(
                  `${prefix}${sr * 2}:${sc * 2}`,
                  `${prefix}${sr * 2}:${sc * 2 + 1}`,
                  `${prefix}${sr * 2 + 1}:${sc * 2}`,
                  `${prefix}${sr * 2 + 1}:${sc * 2 + 1}`,
                );
              }
              const t0 = nextTriHoles.delete(`${prefix}${sr}:${sc}:0`);
              const t1 = nextTriHoles.delete(`${prefix}${sr}:${sc}:1`);
              if (t0 || t1) {
                for (let dr = 0; dr < 2; dr++) {
                  for (let dc = 0; dc < 2; dc++) {
                    let d0 = false, d1 = false;
                    for (const ctri of [0, 1]) {
                      const tfx = ctri === 0 ? 1 / 3 : 2 / 3;
                      const tfz = ctri === 0 ? 1 / 3 : 2 / 3;
                      const fx = (dc + tfx) / 2, fz = (dr + tfz) / 2;
                      const parentTri = (fx + fz <= 1) ? 0 : 1;
                      if ((parentTri === 0 && t0) || (parentTri === 1 && t1)) {
                        if (ctri === 0) d0 = true; else d1 = true;
                      }
                    }
                    const nr = sr * 2 + dr, nc = sc * 2 + dc;
                    if (d0 && d1) toAdd.push(`${prefix}${nr}:${nc}`);
                    else if (d0) triToAdd.push(`${prefix}${nr}:${nc}:0`);
                    else if (d1) triToAdd.push(`${prefix}${nr}:${nc}:1`);
                  }
                }
              }
            }
          }
          for (const k of toAdd) nextSubHoles.add(k);
          for (const k of triToAdd) nextTriHoles.add(k);
        }
        changed = true;
      }
    }
    if (!changed) return false;
    if (nextDetail.size) piece.terrain.cellDetail = Array.from(nextDetail.entries()).sort((a, b) => a[0] - b[0]);
    else delete piece.terrain.cellDetail;
    if (nextHoles.size) piece.terrain.holes = Array.from(nextHoles).sort((a, b) => a - b);
    else delete piece.terrain.holes;
    if (nextSubHoles.size) piece.terrain.subHoles = Array.from(nextSubHoles).sort();
    else delete piece.terrain.subHoles;
    if (nextTriHoles.size) piece.terrain.triHoles = Array.from(nextTriHoles).sort();
    else delete piece.terrain.triHoles;
    return true;
  }
  if (mode === 'simplify') {
    const { detail } = piece.terrain;
    const { w, d } = piece;
    const [localX, localZ] = terrainLocalXZ(piece, x, z);
    const nearestX = clamp(localX, -w / 2, w / 2), nearestZ = clamp(localZ, -d / 2, d / 2);
    if ((localX - nearestX) ** 2 + (localZ - nearestZ) ** 2 >= radius ** 2) return false;
    const dx = w / detail, dz = d / detail;
    const gx = (localX / w + 0.5) * detail, gz = (localZ / d + 0.5) * detail;
    const c0 = Math.max(0, Math.floor(gx - radius / dx));
    const c1 = Math.min(detail - 1, Math.floor(gx + radius / dx));
    const r0 = Math.max(0, Math.floor(gz - radius / dz));
    const r1 = Math.min(detail - 1, Math.floor(gz + radius / dz));
    const curDetail = cellDetailMapFor(piece.terrain);
    if (!curDetail?.size) return false;
    const nextDetail = new Map(curDetail);
    const curHoles = holeSetFor(piece.terrain);
    const nextHoles = curHoles ? new Set(curHoles) : new Set();
    const curSubHoles = subHoleSetFor(piece.terrain);
    const nextSubHoles = curSubHoles ? new Set(curSubHoles) : new Set();
    const curTriHoles = triHoleSetFor(piece.terrain);
    const nextTriHoles = curTriHoles ? new Set(curTriHoles) : new Set();
    const rSq = radius * radius;
    let changed = false;
    for (let row = r0; row <= r1; row++) {
      const cz = ((row + 0.5) / detail - 0.5) * d;
      for (let col = c0; col <= c1; col++) {
        const cx = ((col + 0.5) / detail - 0.5) * w;
        if ((cx - localX) ** 2 + (cz - localZ) ** 2 > rSq) continue;
        const cellIdx = row * detail + col;
        const prevLevel = nextDetail.get(cellIdx) ?? 0;
        if (prevLevel <= 0) continue;
        const newLevel = prevLevel - 1;
        const oldN = 1 << prevLevel;
        const prefix = `${cellIdx}:`;
        if (newLevel === 0) {
          nextDetail.delete(cellIdx);
          let triHoleCount = 0;
          const totalTris = oldN * oldN * 2;
          for (let sr = 0; sr < oldN; sr++) {
            for (let sc = 0; sc < oldN; sc++) {
              if (nextSubHoles.delete(`${prefix}${sr}:${sc}`)) triHoleCount += 2;
              if (nextTriHoles.delete(`${prefix}${sr}:${sc}:0`)) triHoleCount++;
              if (nextTriHoles.delete(`${prefix}${sr}:${sc}:1`)) triHoleCount++;
            }
          }
          if (triHoleCount * 2 >= totalTris) nextHoles.add(cellIdx);
        } else {
          nextDetail.set(cellIdx, newLevel);
          const newN = 1 << newLevel;
          const toAdd = [];
          for (let pr = 0; pr < newN; pr++) {
            for (let pc = 0; pc < newN; pc++) {
              let childTris = 0;
              for (let dr = 0; dr < 2; dr++) {
                for (let dc = 0; dc < 2; dc++) {
                  const sr = pr * 2 + dr, sc = pc * 2 + dc;
                  if (nextSubHoles.delete(`${prefix}${sr}:${sc}`)) childTris += 2;
                  if (nextTriHoles.delete(`${prefix}${sr}:${sc}:0`)) childTris++;
                  if (nextTriHoles.delete(`${prefix}${sr}:${sc}:1`)) childTris++;
                }
              }
              if (childTris >= 4) toAdd.push(`${prefix}${pr}:${pc}`);
            }
          }
          for (const k of toAdd) nextSubHoles.add(k);
        }
        changed = true;
      }
    }
    if (!changed) return false;
    if (nextDetail.size) piece.terrain.cellDetail = Array.from(nextDetail.entries()).sort((a, b) => a[0] - b[0]);
    else delete piece.terrain.cellDetail;
    if (nextHoles.size) piece.terrain.holes = Array.from(nextHoles).sort((a, b) => a - b);
    else delete piece.terrain.holes;
    if (nextSubHoles.size) piece.terrain.subHoles = Array.from(nextSubHoles).sort();
    else delete piece.terrain.subHoles;
    if (nextTriHoles.size) piece.terrain.triHoles = Array.from(nextTriHoles).sort();
    else delete piece.terrain.triHoles;
    return true;
  }
  if (mode === 'hole' || mode === 'fill') {
    const { detail } = piece.terrain;
    const { w, d } = piece;
    const [localX, localZ] = terrainLocalXZ(piece, x, z);
    const nearestX = clamp(localX, -w / 2, w / 2), nearestZ = clamp(localZ, -d / 2, d / 2);
    if ((localX - nearestX) ** 2 + (localZ - nearestZ) ** 2 >= radius ** 2) return false;
    const dx = w / detail, dz = d / detail;
    const gx = (localX / w + 0.5) * detail, gz = (localZ / d + 0.5) * detail;
    const c0 = Math.max(0, Math.floor(gx - radius / dx));
    const c1 = Math.min(detail - 1, Math.floor(gx + radius / dx));
    const r0 = Math.max(0, Math.floor(gz - radius / dz));
    const r1 = Math.min(detail - 1, Math.floor(gz + radius / dz));
    const current = holeSetFor(piece.terrain);
    const next = current ? new Set(current) : new Set();
    const curSub = subHoleSetFor(piece.terrain);
    const nextSub = curSub ? new Set(curSub) : new Set();
    const curTri = triHoleSetFor(piece.terrain);
    const nextTri = curTri ? new Set(curTri) : new Set();
    const cellDetailMap = cellDetailMapFor(piece.terrain);
    const rSq = radius * radius;
    let changed = false;
    let subChanged = false;
    let triChanged = false;
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const idx = row * detail + col;
        const level = cellDetailMap ? (cellDetailMap.get(idx) ?? 0) : 0;
        const prefix = `${idx}:`;
        if (level >= 1) {
          const n = 1 << level;
          for (let sr = 0; sr < n; sr++) {
            for (let sc = 0; sc < n; sc++) {
              const subKey = `${prefix}${sr}:${sc}`;
              for (let tri = 0; tri < 2; tri++) {
                const [tcx, tcz] = triCentroidLocal(col, row, sr, sc, n, w, d, detail, false, tri);
                if ((tcx - localX) ** 2 + (tcz - localZ) ** 2 > rSq) continue;
                const triKey = `${subKey}:${tri}`;
                const otherKey = `${subKey}:${1 - tri}`;
                if (mode === 'hole') {
                  if (next.has(idx) || nextSub.has(subKey) || nextTri.has(triKey)) continue;
                  if (nextTri.delete(otherKey)) {
                    nextSub.add(subKey);
                    subChanged = true;
                    triChanged = true;
                  } else {
                    nextTri.add(triKey);
                    triChanged = true;
                  }
                } else {
                  if (next.delete(idx)) {
                    changed = true;
                    for (let er = 0; er < n; er++) {
                      for (let ec = 0; ec < n; ec++) {
                        if (er !== sr || ec !== sc) nextSub.add(`${prefix}${er}:${ec}`);
                      }
                    }
                    nextTri.add(otherKey);
                    subChanged = true;
                    triChanged = true;
                  } else if (nextSub.delete(subKey)) {
                    nextTri.add(otherKey);
                    subChanged = true;
                    triChanged = true;
                  } else if (nextTri.delete(triKey)) {
                    triChanged = true;
                  }
                }
              }
            }
          }
        } else {
          const flipped = terrainCellFlipped(piece, col, row);
          const subKey = `${prefix}0:0`;
          for (let tri = 0; tri < 2; tri++) {
            const [tcx, tcz] = triCentroidLocal(col, row, 0, 0, 1, w, d, detail, flipped, tri);
            if ((tcx - localX) ** 2 + (tcz - localZ) ** 2 > rSq) continue;
            const triKey = `${subKey}:${tri}`;
            const otherKey = `${subKey}:${1 - tri}`;
            if (mode === 'hole') {
              if (next.has(idx) || nextTri.has(triKey)) continue;
              if (nextTri.delete(otherKey)) {
                next.add(idx);
                changed = true;
                triChanged = true;
              } else {
                nextTri.add(triKey);
                triChanged = true;
              }
            } else {
              if (next.delete(idx)) {
                nextTri.add(otherKey);
                changed = true;
                triChanged = true;
              } else if (nextTri.delete(triKey)) {
                triChanged = true;
              }
            }
          }
        }
      }
    }
    if (!changed && !subChanged && !triChanged) return false;
    if (changed) {
      if (next.size) piece.terrain.holes = Array.from(next).sort((a, b) => a - b);
      else delete piece.terrain.holes;
    }
    if (subChanged) {
      if (nextSub.size) piece.terrain.subHoles = Array.from(nextSub).sort();
      else delete piece.terrain.subHoles;
    }
    if (triChanged) {
      if (nextTri.size) piece.terrain.triHoles = Array.from(nextTri).sort();
      else delete piece.terrain.triHoles;
    }
    return true;
  }
  if (!['raise', 'lower', 'smooth', 'flatten'].includes(mode) ||
      !Number.isFinite(strength) || strength <= 0) return false;

  const grid = gridFor(piece);
  const { detail, w, d, surface, procedural,layout } = grid;
  const [localX,localZ]=terrainLocalXZ(piece,x,z);
  const nearestX = clamp(localX, -w / 2, w / 2), nearestZ = clamp(localZ, -d / 2, d / 2);
  if ((localX - nearestX) ** 2 + (localZ - nearestZ) ** 2 >= radius ** 2) return false;

  const gx = (localX / w + .5) * detail, gz = (localZ / d + .5) * detail;
  const dx = w / detail, dz = d / detail;
  const x0 = Math.max(0, Math.ceil(gx - radius / dx-(layout ? .25 : 0))), x1 = Math.min(detail, Math.floor(gx + radius / dx+(layout ? .25 : 0)));
  const z0 = Math.max(0, Math.ceil(gz - radius / dz-(layout ? .25 : 0))), z1 = Math.min(detail, Math.floor(gz + radius / dz+(layout ? .25 : 0)));
  const flat = Number.isFinite(target) ? target - piece.y : localHeight(grid, localX, localZ);
  const stride = detail + 1;
  const reuse=reuseOffsets&&grid.heights&&(mode==='raise'||mode==='lower');
  const offsets = (reuse?grid.heights:grid.heights?.slice()) ?? new Array(stride ** 2).fill(0);
  const limitExcavation=mode==='lower'&&Number.isFinite(excavationDepth)&&excavationDepth>0;
  let touched = false, changed = false;

  function stamp(col, row, weight) {
    touched = true;
    const i = row * stride + col;
    const previous = offsets[i];
    let offset;
    if (mode === 'raise' || mode === 'lower') {
      offset = previous + (mode === 'raise' ? 1 : -1) * strength * weight;
      if(limitExcavation)offset=Math.max(offset,(originalOffsets?.[i]??0)-excavationDepth);
    } else {
      const wanted = mode === 'flatten' ? flat : neighborHeight(grid, col, row);
      offset = lerp(surface[i], wanted, Math.min(1, strength) * weight) - procedural[i];
    }
    offset = clamp(offset, -maxSculptHeight, maxSculptHeight);
    if (Math.abs(offset - previous) < 1e-7) return;
    offsets[i] = offset;
    if(reuse)surface[i]=procedural[i]+offset;
    changedVertices?.push(i);
    changed = true;
  }

  for (let row = z0; row <= z1; row++) {
    for (let col = x0; col <= x1; col++) {
      const i=row*stride+col;
      const r = Math.hypot(((layout?.x[i]??col)-gx)*dx,((layout?.z[i]??row)-gz)*dz) / radius;
      if (r < 1) stamp(col, row, smooth(1 - r));
    }
  }
  // A small brush still affects the nearest vertex between coarse-grid samples.
  if (!touched) {
    const x = clamp(gx, 0, detail), z = clamp(gz, 0, detail);
    const col = Math.min(detail - 1, Math.floor(x)), row = Math.min(detail - 1, Math.floor(z));
    const u = x - col, v = z - row;
    if(layout&&findTriangle(x,z,detail,grid.diagonalSeed,layout)){
      const {a,b,c,u,v}=triangleHit;
      const i=1-u-v>=Math.max(u,v)?a:u>=v?b:c;
      stamp(i%stride,Math.floor(i/stride),1);
    }else{
    const onFirstTriangle = u + v <= 1;
    const diagonal = onFirstTriangle ? 1 - u - v : u + v - 1;
    const right = onFirstTriangle ? u : 1 - v;
    const bottom = onFirstTriangle ? v : 1 - u;
    if (diagonal >= Math.max(right, bottom)) {
      const corner = Number(!onFirstTriangle);
      stamp(col + corner, row + corner, 1);
    } else if (right >= bottom) {
      stamp(col + 1, row, 1);
    } else {
      stamp(col, row + 1, 1);
    }
    }
  }
  if (changed) piece.terrain.heights = offsets;
  return changed;
}

export function applyTerrainProjection(material,piece,options={}){
  const regolith=piece.terrain?.projection==='regolith';
  if(!regolith&&piece.terrain?.projection!=='triplanar')return;
  const transform=material.onBeforeCompile,previousKey=material.customProgramCacheKey();
  const angle=T.MathUtils.degToRad(piece.uvRotation??0);
  const repeats=Math.sqrt(piece.terrain.textureDensity??defaultTerrainTextureDensity)/(piece.uvScale??1);
  const reg=piece.terrain?.regolith??{};
  const fastRegolith=regolith&&(options?.fast??(reg.quality==='fast'))===true;
  const regScale2=bounded(reg.scale2,.05,2,.39);
  const regScale3=bounded(reg.scale3,.02,1,.14);
  const regBlend=bounded(reg.blend,0,1,.26);
  const regContrast=bounded(reg.contrast,0,1,.43);
  const regVeinScale=bounded(reg.veinScale,.01,.5,.073);
  const regTintNoise=bounded(reg.tintNoise,0,1,.28);
  const regTintColor=new T.Color(colorPattern.test(reg.tintColor??'')?reg.tintColor:'#8f8048');
  material.onBeforeCompile=function(shader,renderer){
    Object.assign(shader.uniforms,{
      terrainRepeat:{value:repeats},
      terrainUvBasis:{value:new T.Vector2(Math.cos(angle),Math.sin(angle))},
      terrainUvOffset:{value:new T.Vector2(piece.uvOffsetX??0,piece.uvOffsetY??0)},
      terrainHalfSize:{value:new T.Vector2(piece.w/2,piece.d/2)},
      regolithScale2:{value:regScale2},
      regolithScale3:{value:regScale3},
      regolithBlend:{value:regBlend},
      regolithContrast:{value:regContrast},
      regolithVeinScale:{value:regVeinScale},
      regolithTintNoise:{value:regTintNoise},
      regolithTintColor:{value:regTintColor},
    });
    const varyings='varying vec3 terrainPoint; varying vec3 terrainNormal;\n';
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nterrainPoint=position; terrainNormal=normal;');
    const normalChunk=T.ShaderChunk.normal_fragment_maps.replace(
      'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
      fastRegolith
        ? `vec3 mapN=texture2D(normalMap,terrainUv(vec2(terrainPoint.x+terrainHalfSize.x,terrainHalfSize.y-terrainPoint.z))).xyz*2.0-1.0;`
        : `vec3 nTriGeo=cross(dFdx(terrainPoint),dFdy(terrainPoint));
      vec3 nTriFace=dot(nTriGeo,nTriGeo)>1e-10?normalize(nTriGeo):normalize(terrainNormal);
      vec3 nWeight=pow(abs(nTriFace),vec3(6.0));
      nWeight/=max(.0001,nWeight.x+nWeight.y+nWeight.z);
      vec3 nPos=terrainPoint;
      vec3 nY=texture2D(normalMap,terrainUv(vec2(nPos.x+terrainHalfSize.x,terrainHalfSize.y-nPos.z))).xyz*2.0-1.0;
      vec2 nUvX=terrainUv(vec2(nPos.z+terrainHalfSize.y,nPos.y));
      vec2 nUvZ=terrainUv(vec2(nPos.x+terrainHalfSize.x,nPos.y));
      vec2 nDxX=dFdx(nUvX),nDyX=dFdy(nUvX),nDxZ=dFdx(nUvZ),nDyZ=dFdy(nUvZ);
      vec3 nX=nWeight.x>0.02?textureGrad(normalMap,nUvX,nDxX,nDyX).xyz*2.0-1.0:nY;
      vec3 nZ=nWeight.z>0.02?textureGrad(normalMap,nUvZ,nDxZ,nDyZ).xyz*2.0-1.0:nY;
      ${regolith?`
      vec2 nMacro=nPos.xz;
      vec2 nAlt=mat2(.79,.61,-.61,.79)*nMacro*regolithScale2;
      vec2 nAlt3=mat2(.34,-.94,.94,.34)*nMacro*regolithScale3;
      float nVeins=regolithVeins(nMacro);
      float nVeins3=regolithVeins3(nMacro);
      vec3 nMixed=mix(nY,texture2D(normalMap,terrainUv(nAlt)+.371).xyz*2.0-1.0,clamp(regolithBlend+nVeins*.29,0.,1.));
      nMixed=mix(nMixed,texture2D(normalMap,terrainUv(nAlt3)+.193).xyz*2.0-1.0,clamp(regolithBlend*.65*nVeins3,0.,.65));
      vec3 mapN=nX*nWeight.x+nMixed*nWeight.y+nZ*nWeight.z;
      `:'vec3 mapN=nX*nWeight.x+nY*nWeight.y+nZ*nWeight.z;'}`
    );
    shader.fragmentShader=varyings+`
      uniform float terrainRepeat,regolithScale2,regolithScale3,regolithBlend,regolithContrast,regolithVeinScale,regolithTintNoise;
      uniform vec3 regolithTintColor;
      uniform vec2 terrainUvBasis,terrainUvOffset,terrainHalfSize;
      vec2 terrainUv(vec2 value){
        vec2 r=terrainUvBasis;
        return mat2(r.x,r.y,-r.y,r.x)*value*terrainRepeat+terrainUvOffset;
      }
      float regolithVeins(vec2 macro){
        return smoothstep(-.85,.85,sin(macro.x*regolithVeinScale+sin(macro.y*regolithVeinScale*.78))+sin(macro.y*regolithVeinScale*1.25-macro.x*regolithVeinScale*.29)*.68);
      }
      float regolithVeins3(vec2 macro){
        return smoothstep(-.75,.75,sin(macro.x*regolithVeinScale*.43-macro.y*regolithVeinScale*.31)+cos(macro.y*regolithVeinScale*.59+macro.x*regolithVeinScale*.22)*.6);
      }
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #ifdef USE_MAP
        vec3 p=terrainPoint;
        vec4 ySample=texture2D(map,terrainUv(vec2(p.x+terrainHalfSize.x,terrainHalfSize.y-p.z)));
        ${fastRegolith?`
        vec2 macro=p.xz;
        vec2 alt=mat2(.79,.61,-.61,.79)*macro*regolithScale2;
        float veins=regolithVeins(macro);
        vec4 mixedDust=mix(ySample,texture2D(map,terrainUv(alt)+.371),clamp(regolithBlend+veins*.29,0.,1.));
        mixedDust.rgb*=mix(1.,.74+veins*.43,clamp(regolithContrast,0.,1.));
        float tintMask=smoothstep(.08,.92,.5+.5*(sin(macro.x*regolithVeinScale+sin(macro.y*regolithVeinScale*.73))*.6+sin(macro.y*regolithVeinScale*1.31-macro.x*regolithVeinScale*.41)*.4));
        float tintPeak=max(regolithTintColor.r,max(regolithTintColor.g,regolithTintColor.b));
        vec3 safeTint=tintPeak>.08?clamp(regolithTintColor*min(2.6,max(1.,.85/tintPeak)),0.,1.):regolithTintColor;
        vec3 tintFactor=mix(vec3(1.),safeTint,tintMask);
        mixedDust.rgb*=mix(vec3(1.),tintFactor*mix(.92,1.06,tintMask),clamp(regolithTintNoise,0.,1.));
        diffuseColor*=mixedDust;
        `:`
        vec3 triGeo=cross(dFdx(terrainPoint),dFdy(terrainPoint));
        vec3 triFace=dot(triGeo,triGeo)>1e-10?normalize(triGeo):normalize(terrainNormal);
        vec3 weight=pow(abs(triFace),vec3(6.0));
        weight/=max(.0001,weight.x+weight.y+weight.z);
        vec2 uvX=terrainUv(vec2(p.z+terrainHalfSize.y,p.y));
        vec2 uvZ=terrainUv(vec2(p.x+terrainHalfSize.x,p.y));
        vec2 dxX=dFdx(uvX),dyX=dFdy(uvX),dxZ=dFdx(uvZ),dyZ=dFdy(uvZ);
        vec4 xSample=weight.x>0.02?textureGrad(map,uvX,dxX,dyX):ySample;
        vec4 zSample=weight.z>0.02?textureGrad(map,uvZ,dxZ,dyZ):ySample;
        ${regolith?`
        vec2 macro=p.xz;
        vec2 alt=mat2(.79,.61,-.61,.79)*macro*regolithScale2;
        vec2 alt3=mat2(.34,-.94,.94,.34)*macro*regolithScale3;
        float veins=regolithVeins(macro);
        float veins3=regolithVeins3(macro);
        vec4 mixedDust=mix(ySample,texture2D(map,terrainUv(alt)+.371),clamp(regolithBlend+veins*.29,0.,1.));
        mixedDust=mix(mixedDust,texture2D(map,terrainUv(alt3)+.193),clamp(regolithBlend*.65*veins3,0.,.65));
        mixedDust.rgb*=mix(1.,.74+veins*.43,clamp(regolithContrast,0.,1.));
        float n1=sin(macro.x*regolithVeinScale+sin(macro.y*regolithVeinScale*.73))*.5;
        float n2=sin(macro.y*regolithVeinScale*1.31-macro.x*regolithVeinScale*.41)*.32;
        float n3=sin((macro.x*.27+macro.y*.33)*regolithVeinScale*1.9+cos(macro.x*regolithVeinScale*.52))*.18;
        float tintMask=smoothstep(.08,.92,.5+.5*(n1+n2+n3));
        float tintPeak=max(regolithTintColor.r,max(regolithTintColor.g,regolithTintColor.b));
        vec3 safeTint=tintPeak>.08?clamp(regolithTintColor*min(2.6,max(1.,.85/tintPeak)),0.,1.):regolithTintColor;
        vec3 tintFactor=mix(vec3(1.),safeTint,tintMask);
        mixedDust.rgb*=mix(vec3(1.),tintFactor*mix(.92,1.06,tintMask),clamp(regolithTintNoise,0.,1.));
        diffuseColor*=xSample*weight.x+mixedDust*weight.y+zSample*weight.z;
        `:'diffuseColor*=xSample*weight.x+ySample*weight.y+zSample*weight.z;'}`}
      #endif
    `).replace('#include <normal_fragment_maps>',normalChunk);
    transform.call(this,shader,renderer);
  };
  material.customProgramCacheKey=()=>previousKey+(fastRegolith?'|terrain-regolith-fast':regolith?'|terrain-regolith':'|terrain-triplanar');
}

export function reducedTerrainGeometry(piece,detail){
  const grid=gridFor(piece),terrain={...piece.terrain,detail,amplitude:0};
  const layout=terrainLayout(terrain),stride=detail+1;
  terrain.heights=Array.from({length:stride**2},(_,i)=>{
    const x=((layout?.x[i]??i%stride)/detail-.5)*piece.w;
    const z=((layout?.z[i]??Math.floor(i/stride))/detail-.5)*piece.d;
    return localHeight(grid,x,z);
  });
  return terrainGeometry({...piece,terrain});
}
function subCellRawY(grid, col, row, fx, fz) {
  const { detail, surface, layout, diagonalSeed } = grid;
  const stride = detail + 1;
  if (!layout) {
    return sampleGrid(surface, detail, col + fx, row + fz, diagonalSeed, null);
  }
  const a = row * stride + col, b = a + 1, c = a + stride, d = c + 1;
  const gx = lerp(lerp(layout.x[a], layout.x[b], fx), lerp(layout.x[c], layout.x[d], fx), fz);
  const gz = lerp(lerp(layout.z[a], layout.z[b], fx), lerp(layout.z[c], layout.z[d], fx), fz);
  return sampleGrid(surface, detail, gx, gz, diagonalSeed, layout);
}
function neighborCellLevel(cellDetailMap, detail, col, row) {
  if (col < 0 || col >= detail || row < 0 || row >= detail) return 0;
  return cellDetailMap.get(row * detail + col) ?? 0;
}
function subCellEdgeY(grid, col, row, level, neighborLevel, edge, tIndex, n) {
  const step = 1 << (level - neighborLevel);
  const s0 = Math.floor(tIndex / step) * step;
  const s1 = s0 === n ? n : Math.min(n, s0 + step);
  const f0 = s0 / n, f1 = s1 / n;
  const t = s1 === s0 ? 0 : (tIndex - s0) / (s1 - s0);
  const sample = (f) => {
    if (edge === 'top') return subCellRawY(grid, col, row, f, 0);
    if (edge === 'bottom') return subCellRawY(grid, col, row, f, 1);
    if (edge === 'left') return subCellRawY(grid, col, row, 0, f);
    return subCellRawY(grid, col, row, 1, f);
  };
  if (s1 === s0) return sample(f0);
  return lerp(sample(f0), sample(f1), t);
}
function subCellVertexY(grid, cellDetailMap, col, row, level, sr, sc, n) {
  const detail = grid.detail;
  if (sr === 0) {
    const nTop = neighborCellLevel(cellDetailMap, detail, col, row - 1);
    if (nTop < level) return subCellEdgeY(grid, col, row, level, nTop, 'top', sc, n);
  } else if (sr === n) {
    const nBot = neighborCellLevel(cellDetailMap, detail, col, row + 1);
    if (nBot < level) return subCellEdgeY(grid, col, row, level, nBot, 'bottom', sc, n);
  }
  if (sc === 0) {
    const nLeft = neighborCellLevel(cellDetailMap, detail, col - 1, row);
    if (nLeft < level) return subCellEdgeY(grid, col, row, level, nLeft, 'left', sr, n);
  } else if (sc === n) {
    const nRight = neighborCellLevel(cellDetailMap, detail, col + 1, row);
    if (nRight < level) return subCellEdgeY(grid, col, row, level, nRight, 'right', sr, n);
  }
  return subCellRawY(grid, col, row, sc / n, sr / n);
}

export function terrainGeometry(piece) {
  const {w,d,terrain}=piece;
  const grid=gridFor(piece);
  const {detail,layout,diagonalSeed}=grid;
  const holes=holeSetFor(terrain);
  const cellDetailMap=cellDetailMapFor(terrain);
  const subHoles=subHoleSetFor(terrain);
  const triHoles=triHoleSetFor(terrain);
  const stride=detail+1,topCount=stride**2;
  const thickness=terrain.thickness??0,sideCount=thickness?4*detail:0;
  const baseCount=topCount*(thickness?2:1)+4*sideCount;
  const limit=detail*detail;
  let skippedBaseCells=0;
  let extraVerts=0;
  let subTopIndices=0;
  const subCellEntries=[];
  if(cellDetailMap){
    for(const [cellIdx,level] of cellDetailMap){
      if(cellIdx<0||cellIdx>=limit)continue;
      skippedBaseCells++;
      if(holes?.has(cellIdx))continue;
      const n=1<<level;
      const row=Math.floor(cellIdx/detail),col=cellIdx%detail;
      const vertsPerLayer=(n+1)*(n+1);
      const topStart=baseCount+extraVerts;
      extraVerts+=vertsPerLayer;
      const botStart=thickness?baseCount+extraVerts:-1;
      if(thickness)extraVerts+=vertsPerLayer;
      let solidSubTris=0;
      const prefix=`${cellIdx}:`;
      for(let sr=0;sr<n;sr++)for(let sc=0;sc<n;sc++){
        if(subHoles?.has(`${prefix}${sr}:${sc}`))continue;
        if(!triHoles?.has(`${prefix}${sr}:${sc}:0`))solidSubTris++;
        if(!triHoles?.has(`${prefix}${sr}:${sc}:1`))solidSubTris++;
      }
      subTopIndices+=solidSubTris*3;
      subCellEntries.push({cellIdx,col,row,level,n,topStart,botStart});
    }
  }
  const count=baseCount+extraVerts;
  const positions=new Float32Array(count*3),uvs=new Float32Array(count*2);
  const IndexArray=count>65536?Uint32Array:Uint16Array;
  let baseHoleCount=0;
  if(holes){
    for(const idx of holes)if(idx>=0&&idx<limit&&!cellDetailMap?.has(idx))baseHoleCount++;
  }
  let baseTriHoleCount=0;
  if(triHoles){
    for(const key of triHoles){
      const match=triHolePattern.exec(key);
      if(!match)continue;
      const cellIdx=Number(match[1]);
      if(cellIdx<0||cellIdx>=limit||holes?.has(cellIdx)||cellDetailMap?.has(cellIdx))continue;
      if(Number(match[2])===0&&Number(match[3])===0)baseTriHoleCount++;
    }
  }
  const baseTopIndices=(detail**2-baseHoleCount-skippedBaseCells)*6-baseTriHoleCount*3;
  const index=new IndexArray((baseTopIndices+subTopIndices)*(thickness?2:1)+sideCount*6);
  const repeats=Math.sqrt(terrain.textureDensity??defaultTerrainTextureDensity);
  let cursor=0;
  for(let row=0;row<=detail;row++)for(let col=0;col<=detail;col++){
    const a=row*stride+col;
    const x=(layout?.x[a]??col)/detail,z=(layout?.z[a]??row)/detail;
    positions[3*a]=(x-.5)*w;positions[3*a+2]=(z-.5)*d;
    uvs[2*a]=x*w*repeats;uvs[2*a+1]=(1-z)*d*repeats;
    if(row>=detail||col>=detail)continue;
    const cellIdx=row*detail+col;
    if(holes?.has(cellIdx)||cellDetailMap?.has(cellIdx))continue;
    const skip0=triHoles?triHoles.has(`${cellIdx}:0:0:0`):false;
    const skip1=triHoles?triHoles.has(`${cellIdx}:0:0:1`):false;
    const b=a+1,c=a+stride,opposite=c+1;
    if(flippedCell(col,row,diagonalSeed,layout)){
      if(!skip0){index[cursor++]=a;index[cursor++]=c;index[cursor++]=opposite;}
      if(!skip1){index[cursor++]=a;index[cursor++]=opposite;index[cursor++]=b;}
    }else{
      if(!skip0){index[cursor++]=a;index[cursor++]=c;index[cursor++]=b;}
      if(!skip1){index[cursor++]=opposite;index[cursor++]=b;index[cursor++]=c;}
    }
  }
  const sides=[];
  if(thickness){
    positions.copyWithin(topCount*3,0,topCount*3);
    uvs.copyWithin(topCount*2,0,topCount*2);
    for(let i=0;i<baseTopIndices;i+=3){
      index[cursor++]=topCount+index[i];
      index[cursor++]=topCount+index[i+2];
      index[cursor++]=topCount+index[i+1];
    }
    const edge=(start,step)=>{
      for(let i=0;i<detail;i++){
        const a=start+i*step,b=a+step,k=topCount*2+sides.length*4;
        sides.push([a,b]);
        for(let j=0;j<4;j++){
          const e=j%2?b:a;
          positions[3*(k+j)]=positions[3*e];
          positions[3*(k+j)+2]=positions[3*e+2];
          const length=Math.abs(step)===1?w:d;
          uvs[2*(k+j)]=(i+j%2)/detail*length*repeats;
          uvs[2*(k+j)+1]=j<2?thickness*repeats:0;
        }
        index.set([k,k+1,k+2,k+1,k+3,k+2],cursor);
        cursor+=6;
      }
    };
    edge(0,1);edge(detail,stride);edge(topCount-1,-1);edge(topCount-stride,-stride);
  }
  if(subCellEntries.length){
    for(const sub of subCellEntries){
      const {cellIdx,col,row,n,topStart,botStart}=sub;
      const subStride=n+1;
      const a0=row*stride+col,b0=a0+1,c0=a0+stride,d0=c0+1;
      const ax=layout?.x[a0]??col,az=layout?.z[a0]??row;
      const bx=layout?.x[b0]??(col+1),bz=layout?.z[b0]??row;
      const cx=layout?.x[c0]??col,cz=layout?.z[c0]??(row+1);
      const dx=layout?.x[d0]??(col+1),dz=layout?.z[d0]??(row+1);
      for(let sr=0;sr<=n;sr++){
        const fz=sr/n;
        for(let sc=0;sc<=n;sc++){
          const fx=sc/n;
          const gx=lerp(lerp(ax,bx,fx),lerp(cx,dx,fx),fz);
          const gz=lerp(lerp(az,bz,fx),lerp(cz,dz,fx),fz);
          const x=gx/detail,z=gz/detail;
          const vi=topStart+sr*subStride+sc;
          positions[3*vi]=(x-.5)*w;
          positions[3*vi+2]=(z-.5)*d;
          uvs[2*vi]=x*w*repeats;
          uvs[2*vi+1]=(1-z)*d*repeats;
          if(thickness&&botStart>=0){
            const bi=botStart+sr*subStride+sc;
            positions[3*bi]=positions[3*vi];
            positions[3*bi+2]=positions[3*vi+2];
            uvs[2*bi]=uvs[2*vi];
            uvs[2*bi+1]=uvs[2*vi+1];
          }
        }
      }
      const prefix=`${cellIdx}:`;
      for(let sr=0;sr<n;sr++)for(let sc=0;sc<n;sc++){
        const subKey=`${prefix}${sr}:${sc}`;
        if(subHoles?.has(subKey))continue;
        const skip0=triHoles?triHoles.has(`${subKey}:0`):false;
        const skip1=triHoles?triHoles.has(`${subKey}:1`):false;
        const sa=topStart+sr*subStride+sc,sb=sa+1,scv=sa+subStride,sd=scv+1;
        if(!skip0){index[cursor++]=sa;index[cursor++]=scv;index[cursor++]=sb;}
        if(!skip1){index[cursor++]=sd;index[cursor++]=sb;index[cursor++]=scv;}
        if(thickness&&botStart>=0){
          const ba=botStart+sr*subStride+sc,bb=ba+1,bcv=ba+subStride,bd=bcv+1;
          if(!skip0){index[cursor++]=ba;index[cursor++]=bb;index[cursor++]=bcv;}
          if(!skip1){index[cursor++]=bd;index[cursor++]=bcv;index[cursor++]=bb;}
        }
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('uv',new T.BufferAttribute(uvs,2));
  geometry.setIndex(new T.BufferAttribute(index,1));
  geometry.userData.terrainSides=sides;
  if(subCellEntries.length)geometry.userData.terrainSubCells=subCellEntries;
  updateTerrainGeometry(geometry,piece);
  return geometry;
}

const terrainFaces=new WeakMap();
function terrainVertexFaces(geometry){
  if(terrainFaces.has(geometry))return terrainFaces.get(geometry);
  const indices=geometry.index.array,count=geometry.attributes.position.count;
  const offsets=new Uint32Array(count+1),faces=new Uint32Array(indices.length);
  for(const vertex of indices)offsets[vertex+1]++;
  for(let i=1;i<offsets.length;i++)offsets[i]+=offsets[i-1];
  const cursor=offsets.slice();
  for(let i=0;i<indices.length;i++)faces[cursor[indices[i]]++]=i-i%3;
  const links={offsets,faces,indices};
  terrainFaces.set(geometry,links);
  return links;
}

function markTerrainRange(attribute,first,last){
  let start=first*3,end=(last+1)*3;
  for(const range of attribute.updateRanges){
    start=Math.min(start,range.start);
    end=Math.max(end,range.start+range.count);
  }
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(start,end-start);
  attribute.needsUpdate=true;
}

function updateLocalTerrainGeometry(geometry,surface,vertices){
  const {position,normal}=geometry.attributes;
  const {offsets,faces,indices}=terrainVertexFaces(geometry);
  const affected=new Set(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  const sum=new T.Vector3(),sphere=geometry.boundingSphere,bounds=geometry.boundingBox;
  let first=Infinity,last=-1,normalFirst=Infinity,normalLast=-1;
  for(const i of vertices){
    position.setY(i,surface[i]);
    first=Math.min(first,i);last=Math.max(last,i);
    a.fromBufferAttribute(position,i);
    if(sphere)sphere.radius=Math.max(sphere.radius,a.distanceTo(sphere.center));
    bounds?.expandByPoint(a);
    for(let n=offsets[i];n<offsets[i+1];n++){
      const face=faces[n];
      affected.add(indices[face]);affected.add(indices[face+1]);affected.add(indices[face+2]);
    }
  }
  for(const vertex of affected){
    sum.set(0,0,0);
    for(let n=offsets[vertex];n<offsets[vertex+1];n++){
      const face=faces[n];
      a.fromBufferAttribute(position,indices[face]);
      b.fromBufferAttribute(position,indices[face+1]);
      c.fromBufferAttribute(position,indices[face+2]);
      sum.add(c.sub(b).cross(a.sub(b)));
    }
    sum.normalize();
    normal.setXYZ(vertex,sum.x,sum.y,sum.z);
    normalFirst=Math.min(normalFirst,vertex);normalLast=Math.max(normalLast,vertex);
  }
  markTerrainRange(position,first,last);
  markTerrainRange(normal,normalFirst,normalLast);
}

export function updateTerrainGeometry(geometry, piece, changedVertices) {
  const grid=gridFor(piece),{surface}=grid,{position}=geometry.attributes;
  const thickness=piece.terrain.thickness??0,topCount=surface.length;
  const subCells=geometry.userData.terrainSubCells;
  if(!subCells?.length&&!thickness&&geometry.index&&changedVertices?.length&&changedVertices.length<topCount/5){
    updateLocalTerrainGeometry(geometry,surface,changedVertices);
    return;
  }
  for(let i=0;i<topCount;i++){
    position.setY(i,surface[i]);
    if(thickness)position.setY(topCount+i,surface[i]-thickness);
  }
  geometry.userData.terrainSides.forEach(([a,b],i)=>{
    const k=topCount*2+i*4;
    position.setY(k,surface[a]);position.setY(k+1,surface[b]);
    position.setY(k+2,surface[a]-thickness);position.setY(k+3,surface[b]-thickness);
  });
  if(subCells?.length){
    const cellDetailMap=cellDetailMapFor(piece.terrain)??new Map();
    for(const sub of subCells){
      const {col,row,level,n,topStart,botStart}=sub;
      const subStride=n+1;
      for(let sr=0;sr<=n;sr++)for(let sc=0;sc<=n;sc++){
        const y=subCellVertexY(grid,cellDetailMap,col,row,level,sr,sc,n);
        const k=sr*subStride+sc;
        position.setY(topStart+k,y);
        if(thickness&&botStart>=0)position.setY(botStart+k,y-thickness);
      }
    }
  }
  geometry.computeVertexNormals();
  markTerrainRange(position,0,position.count-1);
  const normal=geometry.attributes.normal;
  markTerrainRange(normal,0,normal.count-1);
  geometry.computeBoundingSphere();
  if(geometry.boundingBox)geometry.computeBoundingBox();
}

// Matches the diagonal and vertices written by terrainGeometry(), including at steep crests.
function terrainLocalNormal(grid,localX,localZ,out){
  const {detail,w,d,surface,layout}=grid;
  const u=clamp((localX/w+.5)*detail,0,detail);
  const v=clamp((localZ/d+.5)*detail,0,detail);
  if(layout&&findTriangle(u,v,detail,grid.diagonalSeed,layout)){
    const {a,b,c}=triangleHit;
    const bx=(layout.x[b]-layout.x[a])*w/detail,bz=(layout.z[b]-layout.z[a])*d/detail,by=surface[b]-surface[a];
    const cx=(layout.x[c]-layout.x[a])*w/detail,cz=(layout.z[c]-layout.z[a])*d/detail,cy=surface[c]-surface[a];
    return out.set(by*cz-bz*cy,bz*cx-bx*cz,bx*cy-by*cx).normalize();
  }
  const col=Math.min(detail-1,Math.floor(u)),row=Math.min(detail-1,Math.floor(v));
  const stride=detail+1, i=row*stride+col;
  if(alternateDiagonal(col,row,grid.diagonalSeed)){
    const lower=u-col>=v-row;
    const dx=lower?surface[i+1]-surface[i]:surface[i+stride+1]-surface[i+stride];
    const dz=lower?surface[i+stride+1]-surface[i+1]:surface[i+stride]-surface[i];
    return out.set(-dx*detail/w,1,-dz*detail/d).normalize();
  }
  const lower=u-col+v-row<=1;
  const dx=lower?surface[i+1]-surface[i]:surface[i+stride+1]-surface[i+stride];
  const dz=lower?surface[i+stride]-surface[i]:surface[i+stride+1]-surface[i+1];
  return out.set(-dx*detail/w,1,-dz*detail/d).normalize();
}

function terrainNormal(piece,x,z,out){
  const [localX,localZ]=terrainLocalXZ(piece,x,z),{cos,sin}=terrainAxes(piece);
  terrainLocalNormal(gridFor(piece),localX,localZ,out);
  const nx=out.x,nz=out.z;
  return out.set(cos*nx+sin*nz,out.y,-sin*nx+cos*nz);
}

export function terrainCollider(piece, mesh) {
  const {w,d}=terrainWorldSize(piece);
  return {
    mesh, heightfield: true, thickness:piece.terrain.thickness??0,
    solidGround:!(piece.terrain.thickness>0)&&!piece.terrain.twoSided,
    xMin:piece.x-w/2,xMax:piece.x+w/2,
    zMin:piece.z-d/2,zMax:piece.z+d/2,
    height: (x, z) => terrainHeight(piece, x, z),
    isHole: (x, z) => isTerrainHole(piece, x, z),
    normalAt: (x,z,out) => terrainNormal(piece,x,z,out),
    friction: piece.grip, gravity: piece.gravity, bounce: piece.bounce,
    zone: true, type: piece.material,
  };
}

function grassGeometry() {
  const positions = [];
  for (let i = 0; i < 5; i++) {
    const angle = i * 2.4, dx = Math.cos(angle), dz = Math.sin(angle);
    const x = dx * .105, z = dz * .105;
    positions.push(x + dz * .028, 0, z - dx * .028, x - dz * .028, 0, z + dx * .028,
      x + dx * .16, .27 + (i % 3) * .07, z + dz * .16);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(Array.from({length:5},()=>[0,0,1,0,.5,1]).flat(),2));
  geometry.computeVertexNormals();
  return geometry;
}

function shrubGeometry() {
  return new T.IcosahedronGeometry(.34, 0).scale(1.25, 1, 1.15).translate(0, .28, 0);
}

export function terrainRuleDimensions(dimensions,fit,size){
  if(fit==='stretch')return new T.Vector3().setScalar(size);
  const factor=fit==='fit'?Math.min(1,size/Math.max(dimensions.x,dimensions.y,dimensions.z,1e-5)):size;
  return dimensions.clone().multiplyScalar(factor);
}

// Density is based on the horizontal footprint. Altitude and slope are measured on the actual mesh.
function scatterPlan(piece,rule,grid,budget){
  const filter=rule.scatter;
  if(!filter)return {requested:Math.round(piece.w*piece.d*rule.density),positions:null,area:piece.w*piece.d};
  const holes=holeSetFor(piece.terrain);
  const subHoles=subHoleSetFor(piece.terrain);
  const triHoles=triHoleSetFor(piece.terrain);
  const cellDetailMap=cellDetailMapFor(piece.terrain);
  const hasHoles=Boolean(holes||subHoles||triHoles);
  const x0=(filter.minX/100-.5)*piece.w,x1=(filter.maxX/100-.5)*piece.w;
  const z0=(filter.minZ/100-.5)*piece.d,z1=(filter.maxZ/100-.5)*piece.d;
  const area=(x1-x0)*(z1-z0),positions=[],normal=new T.Vector3();
  if(!area||!rule.density)return {requested:0,positions,area};
  const slopeCos=Math.cos(T.MathUtils.degToRad(filter.maxSlope));
  const slopeActive=filter.maxSlope<90,altitudeActive=filter.minHeight>-300||filter.maxHeight<300;
  const accept=(x,z)=>{
    if(hasHoles&&isLocalHole(piece,holes,x,z,subHoles,cellDetailMap,triHoles))return false;
    if(altitudeActive){
      const h=piece.y+localHeight(grid,x,z);
      if(h<filter.minHeight||h>filter.maxHeight)return false;
    }
    return !slopeActive||terrainLocalNormal(grid,x,z,normal).y>=slopeCos-1e-7;
  };
  let eligible=1;
  if(slopeActive||altitudeActive){
    let passed=0;
    const resolution=32;
    for(let row=0;row<resolution;row++)for(let col=0;col<resolution;col++)
      if(accept(lerp(x0,x1,(col+.5)/resolution),lerp(z0,z1,(row+.5)/resolution)))passed++;
    eligible=passed/resolution**2;
  }
  const requested=Math.round(area*eligible*rule.density),target=Math.min(requested,budget);
  const attempts=slopeActive||altitudeActive?Math.min(budget*4,Math.ceil(target/Math.max(eligible,.001))*3):target;
  for(let i=0;i<attempts&&positions.length<target;i++){
    const x=lerp(x0,x1,hash(i,27,rule.seed)),z=lerp(z0,z1,hash(i,27,rule.seed+1));
    if(accept(x,z))positions.push([x,z]);
  }
  return {requested,positions,area:area*eligible};
}

const grassNamePattern=/grass|herbe|gazon|pelouse|touffe|brin|lawn|tuft|blade|weed|clover|trefle|fern|fougere/i;
const defaultLazyVegetationThreshold=16000;
const defaultVrGrassCullDistance=28;

export function isGrassLikeRule(rule,scaledHeight=0){
  if(rule?.kind==='grass')return true;
  if(rule?.kind!=='model')return false;
  if(rule.preset==='grass'||rule.tag==='grass')return true;
  const modelName=`${rule.model?.name??''} ${rule.model?.id??''}`;
  if(grassNamePattern.test(modelName))return true;
  return !rule.collidable&&scaledHeight>0&&scaledHeight<=1.0;
}

function modelPartMaterialKey(part){
  if(!part||part.shape==='asset')return null;
  if(part.surface==='windows'&&!part.texture)return null;
  return JSON.stringify([
    part.surface??'plain',
    part.finish??'original',
    part.color??'#ffffff',
    part.texture??null,
    part.texture?1:Boolean(part.uv),
    part.normalMap??null,
    part.normalStrength??1,
    part.surfaceMaterial??null,
    part.effect??null,
    part.paint??null,
    part.stickers??null,
  ]);
}

export function enforceCutoutFoliage(material,model){
  const mats=Array.isArray(material)?material:[material];
  const parts=model?.parts??[];
  mats.forEach((mat,i)=>{
    if(!mat||!mat.map)return;
    const part=parts.length===mats.length?parts[i]:parts[0];
    const explicitOpacity=(typeof part?.surfaceMaterial?.opacity==='number'&&part.surfaceMaterial.opacity<1)||
      (part?.surfaceMaterial?.transmission??0)>0||(mat.transmission??0)>0;
    if(explicitOpacity)return;
    const apply=()=>{
      // Guard against detectImageAlpha() downsampling thin foliage blades to 64x64 and
      // misclassifying cutout alpha textures as blended translucent (depthWrite:false),
      // which causes grass draw-through sorting bugs and severe Quest 3 overdraw.
      if(!mat.transparent&&mat.depthWrite!==false&&mat.alphaTest>=0.45)return;
      if(!mat.transparent&&mat.alphaTest===0)return;
      mat.alphaTest=0.45;
      mat.transparent=false;
      mat.depthWrite=true;
      if((mat.roughness??0.7)>=0.6&&(mat.metalness??0)<0.1&&(mat.clearcoat??0)<0.1){
        if('envMapIntensity' in mat&&mat.envMapIntensity!==0)mat.envMapIntensity=0;
        if('specularIntensity' in mat&&mat.specularIntensity!==0.08)mat.specularIntensity=0.08;
        if(mat.roughness<0.94)mat.roughness=0.94;
      }
      mat.needsUpdate=true;
    };
    apply();
    if(mat.userData?.textureReady){
      mat.userData.textureReady=mat.userData.textureReady.then(apply);
    }
  });
}

function collapseIdenticalModelMaterials(geometry,material,model){
  if(!Array.isArray(material)||material.length<=1||!geometry?.groups?.length)return material;
  const parts=model?.parts;
  if(!parts||parts.length!==material.length)return material;
  const firstKey=modelPartMaterialKey(parts[0]);
  if(!firstKey)return material;
  for(let i=1;i<parts.length;i++){
    if(modelPartMaterialKey(parts[i])!==firstKey)return material;
  }
  const kept=material[0];
  for(let i=1;i<material.length;i++){
    const dup=material[i];
    if(dup&&dup!==kept){
      if(dup.map&&dup.map!==kept.map&&!dup.map.userData?.sharedModelSurface)dup.map.dispose();
      dup.dispose();
    }
  }
  geometry.clearGroups();
  return kept;
}

function hasPhysicalOnlyFeature(mat,part){
  if((part?.surfaceMaterial?.transmission??0)>0||(mat.transmission??0)>0)return true;
  if((part?.surfaceMaterial?.clearcoat??0)>0||(mat.clearcoat??0)>0)return true;
  if((part?.surfaceMaterial?.sheen??0)>0||(mat.sheen??0)>0)return true;
  if((part?.surfaceMaterial?.iridescence??0)>0||(mat.iridescence??0)>0)return true;
  if((part?.surfaceMaterial?.anisotropy??0)>0||(mat.anisotropy??0)>0)return true;
  return false;
}

function canSimplifyToLambert(mat,part){
  if(!mat||mat.isMeshLambertMaterial||mat.isMeshBasicMaterial||!mat.isMeshStandardMaterial)return false;
  if(part?.effect||part?.paint||part?.stickers?.length||part?.normalMap)return false;
  if(mat.normalMap||mat.emissiveMap||mat.roughnessMap||mat.metalnessMap||mat.aoMap||mat.bumpMap)return false;
  if(mat.emissiveIntensity>0&&mat.emissive&&mat.emissive.getHex()>0)return false;
  if((part?.surfaceMaterial?.opacity??1)<1||mat.opacity<1)return false;
  if(hasPhysicalOnlyFeature(mat,part))return false;
  if((mat.metalness??0)>=0.1)return false;
  if((mat.roughness??0.7)<0.6)return false;
  return true;
}

function canSimplifyPhysicalToStandard(mat,part){
  if(!mat||!mat.isMeshPhysicalMaterial)return false;
  if(part?.effect||part?.paint||part?.stickers?.length)return false;
  if(hasPhysicalOnlyFeature(mat,part))return false;
  return true;
}

export function simplifyVegetationMaterial(material,model){
  const parts=model?.parts??[];
  const convert=(mat,i)=>{
    const part=parts.length===(Array.isArray(material)?material.length:1)?parts[i]:parts[0];
    let next=null;
    if(canSimplifyToLambert(mat,part)){
      next=new T.MeshLambertMaterial({
        color:mat.color?mat.color.clone():new T.Color('#ffffff'),
        map:mat.map??null,
        vertexColors:Boolean(mat.vertexColors),
        side:mat.side,
        shadowSide:mat.shadowSide,
        alphaTest:mat.alphaTest,
        transparent:mat.transparent,
        depthWrite:mat.depthWrite,
        opacity:mat.opacity,
        fog:mat.fog,
      });
    }else if(canSimplifyPhysicalToStandard(mat,part)){
      next=new T.MeshStandardMaterial({
        color:mat.color?mat.color.clone():new T.Color('#ffffff'),
        map:mat.map??null,
        normalMap:mat.normalMap??null,
        normalScale:mat.normalScale?mat.normalScale.clone():new T.Vector2(1,1),
        emissive:mat.emissive?mat.emissive.clone():new T.Color('#000000'),
        emissiveMap:mat.emissiveMap??null,
        emissiveIntensity:mat.emissiveIntensity??1,
        roughness:mat.roughness??1,
        metalness:mat.metalness??0,
        roughnessMap:mat.roughnessMap??null,
        metalnessMap:mat.metalnessMap??null,
        aoMap:mat.aoMap??null,
        bumpMap:mat.bumpMap??null,
        envMapIntensity:mat.envMapIntensity??1,
        vertexColors:Boolean(mat.vertexColors),
        side:mat.side,
        shadowSide:mat.shadowSide,
        alphaTest:mat.alphaTest,
        transparent:mat.transparent,
        depthWrite:mat.depthWrite,
        opacity:mat.opacity,
        fog:mat.fog,
      });
    }
    if(!next)return mat;
    next.userData={...mat.userData};
    if(mat.userData?.textureReady){
      next.userData.textureReady=mat.userData.textureReady.then(()=>{
        next.map=mat.map??null;
        if('normalMap' in next&&mat.normalMap)next.normalMap=mat.normalMap;
        if('envMapIntensity' in next&&'envMapIntensity' in mat)next.envMapIntensity=mat.envMapIntensity;
        if('roughness' in next&&'roughness' in mat)next.roughness=mat.roughness;
        next.alphaTest=mat.alphaTest;
        next.transparent=mat.transparent;
        next.depthWrite=mat.depthWrite;
        next.side=mat.side;
        next.shadowSide=mat.shadowSide;
        next.needsUpdate=true;
        mat.dispose();
      });
    }else{
      mat.dispose();
    }
    return next;
  };
  return Array.isArray(material)?material.map((m,i)=>convert(m,i)):convert(material,0);
}

function sortChunkIndicesWithOrder(indices,collisions,seed){
  const n=indices.length;
  if(n<=2)return {sorted:indices instanceof Int32Array?indices:Int32Array.from(indices),order:null};
  const keys=new Float64Array(n);
  for(let i=0;i<n;i++){
    const orig=indices[i];
    keys[i]=(orig<collisions?0:2)+hash(orig,97,seed);
  }
  const order=new Int32Array(n);
  for(let i=0;i<n;i++)order[i]=i;
  order.sort((a,b)=>keys[a]-keys[b]);
  const sorted=new Int32Array(n);
  for(let i=0;i<n;i++)sorted[i]=indices[order[i]];
  return {sorted,order};
}

function sortChunkIndices(indices,collisions,seed){
  return sortChunkIndicesWithOrder(indices,collisions,seed).sorted;
}

function populateChunkInstances(plants,piece,grid){
  const {seed,variation,flatPositions,sourceIndices,scatter,colors,fullCount,alignMode,alignPitch=0,alignRoll=0,alignBlend=1}=plants.userData;
  const w=piece.w,d=piece.d;
  const matArray=plants.instanceMatrix.array;
  const colArray=plants.instanceColor?.array;
  const tint=colArray&&colors?.length?new T.Color():null;
  const minScale=Math.max(.05,1-variation);
  const degToRad=Math.PI/180;
  const yawBase=scatter?scatter.yaw:0;
  const yawVar=scatter?scatter.yawVariation:0;
  const useAlign=alignMode==='slope'||(alignMode==='angle'&&(alignPitch||alignRoll));
  const upVec=useAlign?new T.Vector3(0,1,0):null;
  const nVec=useAlign?new T.Vector3():null;
  const qSlope=useAlign?new T.Quaternion():null;
  const qYaw=useAlign?new T.Quaternion():null;
  const qTilt=useAlign?new T.Quaternion():null;
  const eulerTilt=alignMode==='angle'?new T.Euler(alignPitch*degToRad,0,alignRoll*degToRad,'XYZ'):null;
  const posVec=useAlign?new T.Vector3():null;
  const sclVec=useAlign?new T.Vector3():null;
  const tmpMat=useAlign?new T.Matrix4():null;
  for(let i=0;i<fullCount;i++){
    const orig=sourceIndices?sourceIndices[i]:i;
    const x=flatPositions?flatPositions[i*2]:(hash(orig,27,seed)-.5)*.96*w;
    const z=flatPositions?flatPositions[i*2+1]:(hash(orig,27,seed+1)-.5)*.96*d;
    const y=localHeight(grid,x,z);
    const angle=scatter?(yawBase+hash(orig,27,seed+2)*yawVar)*degToRad:hash(orig,27,seed+2)*Math.PI*2;
    const scale=lerp(minScale,1+variation,hash(orig,27,seed+3));
    const o=i*16;
    if(useAlign){
      qYaw.setFromAxisAngle(upVec,angle);
      if(alignMode==='slope'){
        terrainLocalNormal(grid,x,z,nVec);
        if(alignBlend<0.999){nVec.lerp(upVec,1-alignBlend).normalize();}
        qSlope.setFromUnitVectors(upVec,nVec).multiply(qYaw);
      }else{
        qTilt.setFromEuler(eulerTilt);
        qSlope.copy(qTilt).multiply(qYaw);
      }
      posVec.set(x,y,z);sclVec.setScalar(scale);
      tmpMat.compose(posVec,qSlope,sclVec);
      matArray.set(tmpMat.elements,o);
    }else{
      const cos=Math.cos(angle)*scale,sin=Math.sin(angle)*scale;
      matArray[o]=cos;matArray[o+1]=0;matArray[o+2]=-sin;matArray[o+3]=0;
      matArray[o+4]=0;matArray[o+5]=scale;matArray[o+6]=0;matArray[o+7]=0;
      matArray[o+8]=sin;matArray[o+9]=0;matArray[o+10]=cos;matArray[o+11]=0;
      matArray[o+12]=x;matArray[o+13]=y;matArray[o+14]=z;matArray[o+15]=1;
    }
    if(tint){
      const position=hash(orig,41,seed)*(colors.length-1),cIdx=Math.floor(position);
      tint.copy(colors[cIdx]).lerp(colors[cIdx+1],position-cIdx);
      const co=i*3;
      colArray[co]=tint.r;colArray[co+1]=tint.g;colArray[co+2]=tint.b;
    }
  }
  plants.instanceMatrix.needsUpdate=true;
  if(plants.instanceColor)plants.instanceColor.needsUpdate=true;
  plants.computeBoundingSphere();
}

function materializeVegetationChunk(plants,piece){
  const data=plants.userData;
  if(data.built||!piece)return;
  const fullCount=data.fullCount;
  const {sorted,order}=sortChunkIndicesWithOrder(data.sourceIndices,data.collisionCount,data.seed);
  data.sourceIndices=sorted;
  if(data.rawChunkPositions){
    const raw=data.rawChunkPositions;
    const flat=new Float32Array(fullCount*2);
    for(let k=0;k<fullCount;k++){
      const src=order?order[k]:k;
      flat[k*2]=raw[src*2];flat[k*2+1]=raw[src*2+1];
    }
    data.flatPositions=flat;
    data.rawChunkPositions=null;
  }
  const matAttr=new T.InstancedBufferAttribute(new Float32Array(fullCount*16),16);
  matAttr.setUsage(T.DynamicDrawUsage);
  plants.instanceMatrix=matAttr;
  plants.instanceColor=new T.InstancedBufferAttribute(new Float32Array(fullCount*3),3);
  plants.count=fullCount;
  data.built=true;
  populateChunkInstances(plants,piece,gridFor(piece));
}

export function resolveVegetationChunks(rule, count, terrainSize = 0) {
  if (Number.isInteger(rule?.chunks) && rule.chunks >= 1) return Math.min(12, rule.chunks);
  const auto = count >= 8000 ? 6 : count >= 2000 ? 4 : count >= 400 ? 2 : 1;
  if (terrainSize >= 128 && count >= 400) {
    if (terrainSize >= 200 && count >= 50000) return 20;
    if (terrainSize >= 200 && count >= 2000) return 12;
    if (count >= 8000) return Math.max(auto, 10);
    if (count >= 2000) return Math.max(auto, 8);
    return Math.max(auto, 4);
  }
  return auto;
}

const _cullLocal = new T.Vector3();
export function updateVegetationVisibility(group, cameraWorldPos, terrainObject, fogFar = 0, stats = null, lodScale = 1, inVR = false, maxChunkBuilds = Infinity, showOptional = true, enableLod = true) {
  if (!group || !cameraWorldPos) return;
  const target = terrainObject ?? group.parent;
  if (target) {
    _cullLocal.copy(cameraWorldPos);
    target.worldToLocal(_cullLocal);
  } else {
    _cullLocal.copy(cameraWorldPos);
  }
  const hasFogLimit = Number.isFinite(fogFar) && fogFar > 0;
  const fogCap = hasFogLimit ? (inVR ? fogFar : fogFar + 1) : 0;
  const densityMult = Number.isFinite(lodScale) ? Math.max(0.25, Math.min(1, lodScale)) : 1;
  const piece = group.userData.piece;
  let builtThisCall = 0;
  for (const child of group.children) {
    const data = child.userData;
    const fullCount = data.fullCount ?? child.count;
    if (stats) {
      stats.chunksTotal++;
      stats.instancesTotal += fullCount;
    }
    const ruleDist = data.viewDistance ?? 0;
    const isGrass = data.isGrass ?? (child.name === 'grass');
    const isOptional = typeof data.optional === 'boolean' ? data.optional : isGrass;
    if (isOptional && !showOptional) {
      if (child.visible) child.visible = false;
      continue;
    }
    let maxDist = ruleDist > 0 ? ruleDist : fogCap;
    // In VR, tiny grass blades past 28m vanish into sub-pixel shimmer while wasting Adreno fillrate;
    // the 3-layer regolith ground texture carries distant grass cleanly.
    if (inVR && isGrass && ruleDist <= 0) {
      maxDist = maxDist > 0 ? Math.min(maxDist, defaultVrGrassCullDistance) : defaultVrGrassCullDistance;
    }
    if (maxDist <= 0 && densityMult >= 1) {
      if (data.built === false) {
        if (builtThisCall >= maxChunkBuilds) {
          if (child.visible) child.visible = false;
          continue;
        }
        materializeVegetationChunk(child, piece);
        builtThisCall++;
      }
      if (!child.visible) child.visible = true;
      if (child.count !== fullCount) child.count = fullCount;
      if (stats) {
        stats.chunksVisible++;
        stats.instancesVisible += fullCount;
      }
      continue;
    }
    let ratio = densityMult;
    if (maxDist > 0) {
      const center = data.chunkCenter;
      const bounds = data.chunkBounds;
      let edgeDist;
      if (bounds) {
        const cx = clamp(_cullLocal.x, bounds.minX, bounds.maxX);
        const cz = clamp(_cullLocal.z, bounds.minZ, bounds.maxZ);
        edgeDist = Math.hypot(_cullLocal.x - cx, _cullLocal.z - cz);
      } else {
        const radius = data.chunkRadius ?? 0;
        edgeDist = Math.max(0, Math.hypot(_cullLocal.x - center.x, _cullLocal.z - center.z) - radius);
      }
      if (edgeDist > maxDist) {
        if (child.visible) child.visible = false;
        continue;
      }
      // Explicit per-rule LOD checkbox (`data.lod`), falling back to grass-only auto LOD when unset.
      // Continuous per-blade ramp (no chunk/packet popping) using shuffled chunk instance order:
      // 0..5m (0..0.25): 100%, 10m (0.50): 75%, 15m (0.75): 50%, 20m (1.00): 25%, >=25m (1.25): 0%.
      const applyLod = enableLod && (typeof data.lod === 'boolean' ? data.lod : isGrass);
      if (applyLod) {
        const lodRange = Number.isFinite(data.lodRange) && data.lodRange > 0 ? data.lodRange : 20;
        const lodDist = edgeDist <= 0 ? 0 : Math.hypot(_cullLocal.x - center.x, _cullLocal.z - center.z);
        const frac = lodDist / lodRange;
        if (frac >= 1.25) {
          if (child.visible) child.visible = false;
          continue;
        }
        if (frac > 0.25) {
          ratio *= Math.max(0, Math.min(1, 1.25 - frac));
        }
      }
    }
    if (data.built === false) {
      if (builtThisCall >= maxChunkBuilds) {
        if (child.visible) child.visible = false;
        continue;
      }
      materializeVegetationChunk(child, piece);
      builtThisCall++;
    }
    if (!child.visible) child.visible = true;
    const minCount = data.collisionCount ?? 0;
    const nextCount = ratio >= 1 ? fullCount : Math.max(minCount, Math.max(1, Math.round(fullCount * ratio)));
    if (child.count !== nextCount) child.count = nextCount;
    if (stats) {
      stats.chunksVisible++;
      stats.instancesVisible += nextCount;
    }
  }
}

export function terrainVegetation(piece,options={}) {
  const group=new T.Group(),grid=gridFor(piece);
  const holes=holeSetFor(piece.terrain);
  const subHoles=subHoleSetFor(piece.terrain);
  const triHoles=triHoleSetFor(piece.terrain);
  const cellDetailMap=cellDetailMapFor(piece.terrain);
  const hasHoles=Boolean(holes||subHoles||triHoles);
  group.userData.distribution=[];
  group.userData.piece=piece;
  const terrainSize=Math.max(piece.w,piece.d);
  const lazyThreshold=Number.isFinite(options.lazyThreshold)?options.lazyThreshold:defaultLazyVegetationThreshold;
  let remaining=maxTerrainRuleInstances,remainingColliders=maxTerrainColliders;
  for(const [index,rule] of (piece.terrain.rules??[]).entries()){
    const {requested,positions,area}=scatterPlan(piece,rule,grid,remaining);
    const count=positions?positions.length:Math.min(requested,remaining);
    const collisions=rule.collidable?Math.min(count,remainingColliders):0;
    const gridN=resolveVegetationChunks(rule,count,terrainSize);
    remaining-=count;
    remainingColliders-=collisions;
    group.userData.distribution[index]={requested,count,area,collisions,chunks:gridN*gridN};
    if(!count)continue;
    const grass=rule.kind==='grass';
    const dimensions=rule.model?terrainRuleDimensions(modelDimensions(rule.model),rule.fit,rule.size):null;
    const geometry=rule.model?createModelUnitGeometry(rule.model,dimensions):grass?grassGeometry():shrubGeometry();
    if(dimensions)geometry.scale(...dimensions);
    else geometry.scale(rule.size,rule.size,rule.size);
    geometry.computeBoundingBox();
    geometry.translate(0,-geometry.boundingBox.min.y+(rule.groundOffset??0),0);
    geometry.computeBoundingBox();
    const scaledHeight=geometry.boundingBox.max.y-geometry.boundingBox.min.y;
    const isGrass=isGrassLikeRule(rule,scaledHeight);
    let material=rule.model?createModelMaterial(rule.model):
      new T.MeshLambertMaterial({color:'#ffffff',side:grass?T.DoubleSide:T.FrontSide,flatShading:true});
    if(rule.model){
      material=collapseIdenticalModelMaterials(geometry,material,rule.model);
      enforceCutoutFoliage(material,rule.model);
      material=simplifyVegetationMaterial(material,rule.model);
    }
    if(grass&&piece.terrain.grassTexture){
      const map=new T.TextureLoader().load(piece.terrain.grassTexture);
      map.colorSpace=T.SRGBColorSpace;material.map=map;material.userData.ownTexture=true;
    }
    const colors=rule.colors.map(value=>new T.Color(value));
    const useLazy=!rule.collidable&&count>lazyThreshold;
    const chunkMap=new Map();
    const halfW=piece.w*.5,halfD=piece.d*.5;
    for(let i=0;i<count;i++){
      const x=positions?positions[i][0]:(hash(i,27,rule.seed)-.5)*.96*piece.w;
      const z=positions?positions[i][1]:(hash(i,27,rule.seed+1)-.5)*.96*piece.d;
      if(!positions&&hasHoles&&isLocalHole(piece,holes,x,z,subHoles,cellDetailMap,triHoles))continue;
      const col=gridN===1?0:Math.max(0,Math.min(gridN-1,Math.floor(((x+halfW)/Math.max(piece.w,1e-6))*gridN)));
      const row=gridN===1?0:Math.max(0,Math.min(gridN-1,Math.floor(((z+halfD)/Math.max(piece.d,1e-6))*gridN)));
      const key=row*gridN+col;
      let entry=chunkMap.get(key);
      if(!entry){
        entry={list:[],minX:x,maxX:x,minZ:z,maxZ:z,collisions:0};
        chunkMap.set(key,entry);
      }else{
        if(x<entry.minX)entry.minX=x;if(x>entry.maxX)entry.maxX=x;
        if(z<entry.minZ)entry.minZ=z;if(z>entry.maxZ)entry.maxZ=z;
      }
      if(i<collisions)entry.collisions++;
      entry.list.push(i);
    }
    for(const entry of chunkMap.values()){
      const chunkCount=entry.list.length;
      const chunkCenter=new T.Vector3((entry.minX+entry.maxX)*.5,0,(entry.minZ+entry.maxZ)*.5);
      const chunkRadius=Math.hypot((entry.maxX-entry.minX)*.5,(entry.maxZ-entry.minZ)*.5);
      const chunkBounds={minX:entry.minX,maxX:entry.maxX,minZ:entry.minZ,maxZ:entry.maxZ};
      if(useLazy){
        const plants=new T.InstancedMesh(geometry,material,0);
        plants.name=rule.kind;
        plants.visible=false;
        plants.receiveShadow=!isGrass;
        let rawChunkPositions=null;
        if(positions){
          rawChunkPositions=new Float32Array(chunkCount*2);
          for(let k=0;k<chunkCount;k++){
            const pair=positions[entry.list[k]];
            rawChunkPositions[k*2]=pair[0];rawChunkPositions[k*2+1]=pair[1];
          }
        }
        plants.userData={
          ruleIndex:index,seed:rule.seed,variation:rule.variation,
          collidable:false,collisionCount:0,fullCount:chunkCount,
          requestedCount:requested,built:false,isGrass,colors,
          rawChunkPositions,flatPositions:null,
          sourceIndices:Int32Array.from(entry.list),
          scatter:rule.scatter,viewDistance:rule.viewDistance??0,lod:rule.lod,lodRange:rule.lodRange??20,optional:rule.optional,
          alignMode:rule.alignMode,alignPitch:rule.alignPitch,alignRoll:rule.alignRoll,alignBlend:rule.alignBlend,
          chunkCenter,chunkRadius,chunkBounds,
        };
        group.add(plants);
        continue;
      }
      // Deterministic spatial thinning: keep colliders first, shuffle remaining instances
      // so LOD count reductions thin uniformly across the whole chunk without edge popping.
      const indices=sortChunkIndices(entry.list,collisions,rule.seed);
      const plants=new T.InstancedMesh(geometry,material,chunkCount);
      plants.name=rule.kind;
      let flatPositions=null;
      if(positions){
        flatPositions=new Float32Array(chunkCount*2);
        for(let k=0;k<chunkCount;k++){
          const pair=positions[indices[k]];
          flatPositions[k*2]=pair[0];flatPositions[k*2+1]=pair[1];
        }
      }
      plants.userData={
        ruleIndex:index,seed:rule.seed,variation:rule.variation,
        collidable:rule.collidable,collisionCount:entry.collisions,fullCount:chunkCount,
        requestedCount:requested,built:true,isGrass,colors,
        flatPositions,sourceIndices:indices,
        scatter:rule.scatter,viewDistance:rule.viewDistance??0,lod:rule.lod,lodRange:rule.lodRange??20,optional:rule.optional,
        alignMode:rule.alignMode,alignPitch:rule.alignPitch,alignRoll:rule.alignRoll,alignBlend:rule.alignBlend,
        chunkCenter,chunkRadius,chunkBounds,
      };
      plants.instanceMatrix.setUsage(T.DynamicDrawUsage);
      plants.instanceColor=new T.InstancedBufferAttribute(new Float32Array(chunkCount*3),3);
      plants.receiveShadow=!isGrass;
      populateChunkInstances(plants,piece,grid);
      group.add(plants);
    }
  }
  return group;
}

export function updateTerrainVegetation(group,piece){
  group.userData.piece=piece;
  const grid=gridFor(piece);
  for(const plants of group.children){
    if(plants.userData.built===false)continue;
    populateChunkInstances(plants,piece,grid);
  }
}

export function terrainInstanceBoxes(piece,group){
  const result=[],matrix=new T.Matrix4(),scale=new T.Vector3();
  const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),terrainQuarterYaw(piece.yaw)*Math.PI/180);
  const origin=new T.Vector3(piece.x,piece.y,piece.z),minHalf=new T.Vector3(.005,.005,.005);
  for(const mesh of group?.children??[]){
    if(!mesh.userData.collidable)continue;
    const bounds=mesh.geometry.boundingBox;
    const center=bounds.getCenter(new T.Vector3());
    const half=bounds.getSize(new T.Vector3()).multiplyScalar(.5);
    for(let i=0;i<mesh.userData.collisionCount;i++){
      mesh.getMatrixAt(i,matrix);
      const position=new T.Vector3(),quaternion=new T.Quaternion();
      matrix.decompose(position,quaternion,scale);
      position.add(center.clone().multiply(scale).applyQuaternion(quaternion));
      position.applyQuaternion(yaw).add(origin);
      quaternion.premultiply(yaw);
      result.push({position,quaternion,half:half.clone().multiply(scale).max(minHalf)});
    }
  }
  return result;
}

export function disposeVegetation(group) {
  if (!group) return;
  const geometries=new Set(),materials=new Set();
  for (const plants of group.children) {
    if(plants.geometry)geometries.add(plants.geometry);
    if(plants.material)materials.add(plants.material);
    plants.dispose();
  }
  for(const geometry of geometries)geometry.dispose();
  for(const material of materials){
    if(material?.userData?.ownTexture)material.map?.dispose();
    disposeModelMaterial(material);
  }
  group.clear();
  group.removeFromParent();
}
