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

export function mineableImpact(assetId,speed){
  if(!Number.isFinite(speed))return false;
  return speed>=(assetId==='spawn-pickaxe'?2.2:5.5);
}

export function recordOreStrike(state,ore){
  if(state.remaining<=0)return false;
  state.strikes++;
  if(state.strikes<(state.strikesPerDrop??ores[ore].strikes))return false;
  state.strikes=0;
  state.remaining--;
  return true;
}
