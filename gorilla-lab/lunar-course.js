import {blackwaterTextures as tile} from './blackwater-textures.js';
import {makePiece,surfacePresets} from './map-format.js';
import {createBuiltinModelTemplates} from './model-assets.js';

export function courseTrigger(id,name,x,y,z,w,h,d,{portal,notice}){
  return makePiece({name,x,y,z,w,h,d,solid:false,model:{
    id:'custom-model-course-'+id,name,kind:'structure',partCollisions:true,
    parts:[{name,shape:'box',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],zone:'trigger',
    ...(portal?{portal}:{}),...(notice?{notice:{text:notice,phase:'enter'}}:{})}],
  }});
}

export function createLunarCourse(){
  const pieces=[];
  const add=piece=>pieces.push(makePiece(piece));
  const box=(name,x,y,z,w,h,d,extra={})=>add({name,x,y,z,w,h,d,material:9,...extra});
  const floor=(name,x,z,w,d,extra={})=>box(name,x,-.18,z,w,.36,d,extra);
  const peg=(name,x,z,color)=>box(name,x,.28,z,.18,.56,.18,{color,material:6});
  const mark=(name,x,z,color)=>box(name,x,.015,z,1.3,.01,.9,{color,material:6,solid:false});
  const light=(name,x,y,z,color)=>box(name,x,y,z,.22,.11,.25,{
    color,solid:false,lamp:{color,power:4,range:4,permanent:true},
  });
  const templates=new Map(createBuiltinModelTemplates().map(model=>[model.assetId,model]));
  const prop=(asset,name,x,y,z,w,h,d,extra={})=>box(name,x,y,z,w,h,d,{
    model:structuredClone(templates.get(asset)),solid:false,...extra,
  });
  const detail=76,width=67,depth=59;
  const crater=Array.from({length:(detail+1)**2},(_,i)=>{
    const x=(i%(detail+1)/detail-.5)*width,z=(Math.floor(i/(detail+1))/detail-.5)*depth;
    const r=Math.hypot((x+14)/11,(z+17)/8);
    if(r>1.3)return 0;
    const bowl=-2.2*(1-Math.min(r,1)**2)**2;
    const rim=.62*Math.max(0,1-Math.abs(r-.9)/.34)**2;
    const roughness=.16*Math.sin(x*2.7)*Math.sin(z*1.9)*Math.max(0,1-r/1.3);
    return Math.round((bowl+rim+roughness)*1000)/1000||0;
  });
  box('Régolithe et cratère',0,-.015,0,width,.25,depth,{color:'#aaa6a9',material:9,texture:tile[2],uvScale:.62,
    ...surfacePresets.moon,surfaceSound:{clip:'regolith'},
    terrain:{detail,seed:193,amplitude:0,heights:crater,projection:'regolith'}});
  for(const [x,z,height,width] of [[-25,12,2,4],[-28,-11,4,5],[-22,-25,2.4,6],[1,-24,3.8,5],[17,-24,2.9,6],[27,8,2.6,4],[25,-13,4,5]]){
    box('Roche de bordure',x,height*.23,z,width,height,width*.76,{primitive:'sphere',color:'#777786',material:9,texture:tile[2]});
  }

  floor('Sas lunaire',0,17,7,5,{texture:tile[6],surfaceSound:{clip:'steel'}});
  for(const x of [-1.25,1.25]){
    box('Montant du sas',x,1.1,17.9,.26,2.2,.36,{material:6,color:'#536b7d',texture:tile[1]});
    light('Signal retour Aqueduc',x,2.31,17.9,'#7cefed');
  }
  box('Linteau du sas',0,2.25,17.9,2.8,.34,.36,{material:6,color:'#536b7d',texture:tile[1]});
  mark('Tapis du retour Aqueduc',0,17.9,'#64d6d4');
  pieces.push(courseTrigger('luna-return','Retour Aqueduc',0,1.0,17.9,2.0,2.1,1.05,{
    portal:'exercise:validation',notice:'Sas de retour • Aqueduc',
  }));
  pieces.push(courseTrigger('luna-welcome','Consignes du site lunaire',0,1.0,13.3,4,2.2,2.2,{
    notice:'LUNE • Bleu : gravité. Ambre : excavation. Violet : adhérence. Sas cyan : retour.',
  }));

  for(const [z,name,color,gravity,clip] of [[7.5,'Piste gravité terrestre','#b7c8ce',1,'steel'],[3.3,'Piste gravité lunaire','#6acde2',.28,'regolith']]){
    box(name,-3,.03,z,11,.06,2.9,{material:6,color,gravity,texture:tile[4],surfaceSound:{clip}});
    for(const x of [-8,-3,2])peg('Repère de distance',x,z-.96,color);
    mark('Départ : '+name,-7.8,z+.66,color);
    prop('spawn-ball','Boule : '+name,-7.8,.22,z+.45,.31,.31,.31);
  }
  pieces.push(courseTrigger('luna-gravity','Protocole gravité',-7,1.05,5.5,3.0,2.1,4.0,{
    notice:'BANCS BLEUS • Même saut ou même lancer sur les 2 pistes. Compare hauteur, portée et chute.',
  }));
  for(const [x,color,params] of [[-15,'#99a5c4',surfacePresets.ice],[-10.5,'#ae88ce',surfacePresets.rubber]]){
    box('Piste '+(params===surfacePresets.ice?'verglacée':'adhérente'),x,.04,-4,4,.08,9,{
      ...params,gravity:.28,material:13,texture:tile[4],color,surfaceSound:{clip:params===surfacePresets.ice?'glass':'rubber'},
    });
    peg('Balise piste violette',x,.7,color);
    prop('spawn-ball','Boule des pistes',x,.24,.25,.32,.32,.32);
  }
  pieces.push(courseTrigger('luna-grip','Protocole adhérence',-12.75,1,1.5,7,2,1.5,{
    notice:'PISTES VIOLETTES • Lance une boule sur chaque piste. Compare freinage et rebond.',
  }));

  const site=(name,x,hardness,color)=>{
    box(name,x,1.25,-8.2,3.8,2.5,5.5,{texture:tile[7],uvScale:.8,material:9,color,
      excavation:{cellSize:.45,radius:.68,hardness}});
    for(const z of [-5.15,-11.25])for(const offset of [-2,2])peg('Balise de galerie',x+offset,z,color);
    mark('Front de taille',x,-4.95,color);
  };
  site('Galerie A · régolithe compact',8,1.0,'#bf954f');
  site('Galerie B · roche plus dure',13,2.4,'#a57651');
  prop('spawn-pickaxe','Pioche de relevé lunaire',10.4,.42,-3.65,.32,.66,.15,{roll:70});
  pieces.push(courseTrigger('luna-mining','Protocole galerie',10.5,1,-2.8,8.2,2.1,1.7,{
    notice:'GALERIES • Pioche en main, vise la paroi et appuie sur V. Ouvre un passage en gardant un toit.',
  }));
  pieces.push(courseTrigger('luna-crater','Protocole du cratère',-10.5,1,-12,6,2.2,2,{
    notice:'CRATÈRE • Compare déplacement, appuis et téléportation sur le versant et sur le fond.',
  }));
  return {format:'gorilla-lab-map',version:1,exercise:'lunar',name:'LUNE 93 — Station de terrain',worldSize:76,
    spawn:{x:0,y:.055,z:14.5,yaw:0},pieces,
    environment:{preset:2,sky:'color',skyColor:'#0a101d',fog:true,fogColor:'#141b2a',fogNear:40,fogFar:75,
      azimuth:-63,elevation:21,sunColor:'#e4eeff',sunPower:2.85,sunRadiance:6,sunDiameter:.9,sunHalo:.07,
      ambientPower:1.2,ambientColor:'#9fa9d8',groundColor:'#696980',shadowRange:41},
  };
}
