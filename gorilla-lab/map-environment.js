export const environmentPresets=['Jour','Coucher de soleil','Nuit'];
export const defaultEnvironment={
  preset:0,sky:'preset',rotation:0,skyTint:'#ffffff',skyColor:'#bfd7e2',skyImage:null,
  fog:true,fogColor:'#c2d6df',fogNear:55,fogFar:135,
  azimuth:-131,elevation:50,sunColor:'#fff0d0',sunPower:3.8,sunDiameter:1.4,sunHalo:1,sunRadiance:9.5,shadowRange:0,
  bloomRadius:.43,bloomThreshold:1.25,bloomSoftness:.01,bloomResolution:.64,
  ambientColor:'#dce9ff',groundColor:'#a59780',ambientPower:1.38,environmentStrength:1,
};
const presets=[
  defaultEnvironment,
  {...defaultEnvironment,preset:1,skyColor:'#ec986e',fogColor:'#ec986e',azimuth:-144,elevation:13,
    sunColor:'#ff9c51',sunPower:3.25,sunRadiance:9,ambientColor:'#d8b6dc',groundColor:'#b37762',ambientPower:1.15},
  {...defaultEnvironment,preset:2,skyColor:'#0b1020',fogColor:'#0b1020',azimuth:-39,elevation:35,
    sunColor:'#879eff',sunPower:.35,sunRadiance:1,ambientColor:'#708edc',groundColor:'#292e44',ambientPower:.35},
];
export function environmentPreset(index){return {...(presets[index]??defaultEnvironment)};}
export const maxSkyFileBytes=5_000_000;
export const maxSkyImageBytes=4*Math.ceil(maxSkyFileBytes/3)+23;
const color=(value,fallback)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
const number=(value,min,max,fallback)=>Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;
export const defaultHorrorEnvironment={
  enabled:false,
  nightEvents:true,nightIntervalMin:28,nightIntervalMax:65,nightDuration:36,nightFade:18,
  nightSkyColor:'#06080f',nightFogColor:'#05060b',nightFogNear:2,nightFogFar:20,
  nightSunPower:.12,nightAmbientPower:.18,
  chaseEffect:true,chaseFadeIn:.7,chaseFadeOut:2.6,
  chaseSkyColor:'#090102',chaseFogColor:'#5e0508',chaseFogNear:1.5,chaseFogFar:17,
  chaseSunPower:.08,chaseAmbientPower:.24,chasePulse:.45,
  analogDesat:.35,torchFlicker:.32,vhsEffect:false,vhsStrength:.4,
};
export function normalizeHorrorEnvironment(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const d=defaultHorrorEnvironment;
  const nightIntervalMin=number(raw.nightIntervalMin,5,300,d.nightIntervalMin);
  const nightFogNear=number(raw.nightFogNear,0,400,d.nightFogNear);
  const chaseFogNear=number(raw.chaseFogNear,0,400,d.chaseFogNear);
  return {
    enabled:raw.enabled===true,
    nightEvents:raw.nightEvents!==false,
    nightIntervalMin,
    nightIntervalMax:Math.max(nightIntervalMin,number(raw.nightIntervalMax,5,600,d.nightIntervalMax)),
    nightDuration:number(raw.nightDuration,5,180,d.nightDuration),
    nightFade:number(raw.nightFade,1,90,d.nightFade),
    nightSkyColor:color(raw.nightSkyColor,d.nightSkyColor),
    nightFogColor:color(raw.nightFogColor,d.nightFogColor),
    nightFogNear,
    nightFogFar:Math.min(400,Math.max(nightFogNear,number(raw.nightFogFar,2,400,d.nightFogFar))),
    nightSunPower:number(raw.nightSunPower,0,12,d.nightSunPower),
    nightAmbientPower:number(raw.nightAmbientPower,0,12,d.nightAmbientPower),
    chaseEffect:raw.chaseEffect!==false,
    chaseFadeIn:number(raw.chaseFadeIn,.1,10,d.chaseFadeIn),
    chaseFadeOut:number(raw.chaseFadeOut,.2,20,d.chaseFadeOut),
    chaseSkyColor:color(raw.chaseSkyColor,d.chaseSkyColor),
    chaseFogColor:color(raw.chaseFogColor,d.chaseFogColor),
    chaseFogNear,
    chaseFogFar:Math.min(400,Math.max(chaseFogNear,number(raw.chaseFogFar,2,400,d.chaseFogFar))),
    chaseSunPower:number(raw.chaseSunPower,0,12,d.chaseSunPower),
    chaseAmbientPower:number(raw.chaseAmbientPower,0,12,d.chaseAmbientPower),
    chasePulse:number(raw.chasePulse,0,1,d.chasePulse),
    analogDesat:number(raw.analogDesat,0,1,d.analogDesat),
    torchFlicker:number(raw.torchFlicker,0,1,d.torchFlicker),
    vhsEffect:raw.vhsEffect===true,
    vhsStrength:number(raw.vhsStrength,0,1,d.vhsStrength),
  };
}
export function normalizeEnvironment(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const preset=Math.round(number(value.preset,0,2,0)),defaults=environmentPreset(preset);
  const encoded=typeof value.skyImage==='string'&&value.skyImage.length<=maxSkyImageBytes
    ?value.skyImage.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+)(={0,2})$/):null;
  const skyImage=encoded&&(encoded[1].length+encoded[2].length)%4===0&&
    Math.floor(encoded[1].length*3/4)<=maxSkyFileBytes?value.skyImage:null;
  const fogNear=number(value.fogNear,0,4095,defaults.fogNear);
  const horror=normalizeHorrorEnvironment(value.horror);
  return {
    preset,sky:value.sky==='color'||value.sky==='image'&&skyImage?value.sky:'preset',
    rotation:number(value.rotation,-360,360,0),skyTint:color(value.skyTint,'#ffffff'),skyColor:color(value.skyColor,defaults.skyColor),skyImage,
    fog:value.fog!==false,fogColor:color(value.fogColor,defaults.fogColor),fogNear,
    fogFar:Math.max(fogNear+1,number(value.fogFar,1,4096,defaults.fogFar)),
    azimuth:number(value.azimuth,-360,360,defaults.azimuth),elevation:number(value.elevation,-89,89,defaults.elevation),
    sunColor:color(value.sunColor,defaults.sunColor),sunPower:number(value.sunPower,0,12,defaults.sunPower),
    sunDiameter:number(value.sunDiameter,.1,12,defaults.sunDiameter),sunHalo:number(value.sunHalo,0,4,defaults.sunHalo),
    sunRadiance:number(value.sunRadiance,.1,100,Math.max(1,number(value.sunPower,0,12,defaults.sunPower)*2.5)),
    bloomRadius:number(value.bloomRadius,0,1,defaults.bloomRadius),
    bloomThreshold:number(value.bloomThreshold,.01,12,defaults.bloomThreshold),
    bloomSoftness:number(value.bloomSoftness,.001,2,defaults.bloomSoftness),
    bloomResolution:number(value.bloomResolution,.25,1,defaults.bloomResolution),
    shadowRange:number(value.shadowRange,0,160,defaults.shadowRange),
    ambientColor:color(value.ambientColor,defaults.ambientColor),groundColor:color(value.groundColor,defaults.groundColor),
    ambientPower:number(value.ambientPower,0,12,defaults.ambientPower),
    environmentStrength:number(value.environmentStrength,0,2,defaults.environmentStrength),
    ...(horror?.enabled?{horror}:{}),
  };
}
