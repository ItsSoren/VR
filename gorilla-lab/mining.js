export const ores=Object.freeze({
  copper:{name:'Cuivre',color:'#b8754d',highlight:'#e6ab74',strikes:2},
  quartz:{name:'Quartz',color:'#7298ab',highlight:'#c5edf0',strikes:3},
});

export function normalizeOre(value){
  return typeof value==='string'&&Object.hasOwn(ores,value)?value:'';
}

export function normalizeDeposit(value){
  const ore=normalizeOre(value?.ore);
  if(!ore)return null;
  const count=(input,max,fallback)=>Number.isFinite(input)?Math.round(Math.min(max,Math.max(1,input))):fallback;
  return {ore,reserve:count(value.reserve,24,6),strikesPerDrop:count(value.strikesPerDrop,12,ores[ore].strikes)};
}

export const oreDropAsset=ore=>'ore-'+ore;

const range=(value,min,max,fallback)=>Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;

export function terrainDigSettings(terrain){
  return {
    hardness:range(terrain?.digHardness,1,10,4),
    radius:range(terrain?.digRadius,.15,8,.85),
    depth:range(terrain?.digDepth,.15,30,2),
  };
}

function strikeThreshold(hardness){
  return 4+range(hardness,1,10,4)*.75;
}

export function mineableImpact(assetId,speed,hardness){
  return assetId==='spawn-pickaxe'&&Number.isFinite(speed)&&speed>=strikeThreshold(hardness);
}

export function digImpactStrength(speed,hardness){
  const excess=speed-strikeThreshold(hardness);
  return Number.isFinite(excess)&&excess>=0?Math.min(.36,.09+excess*.026):0;
}

export function recordOreStrike(state,ore){
  if(state.remaining<=0)return false;
  state.strikes++;
  if(state.strikes<(state.strikesPerDrop??ores[ore].strikes))return false;
  state.strikes=0;
  state.remaining--;
  return true;
}
