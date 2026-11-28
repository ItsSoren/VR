import {createBuiltinModelTemplates} from './model-assets.js';
import {blackwaterTextures} from './blackwater-textures.js';
const decks=[
  ['Observatoire','#718381',9,'district'],
  ['Confinement','#526856',8,'reactor'],
  ['Génétique','#698781',8,'district'],
  ['Excavation','#464a40',9,'reactor'],
];
export function blackwaterLab(){
  const pieces=[],soundZones=[],route=[];
  const props=createBuiltinModelTemplates();
  const pickup=(asset,name,x,y,z,w,h,d)=>{
    const model=props.find(model=>model.assetId===asset);
    box(name,x,y,z,w,h,d,'#ffffff',9,false,{model,sceneryId:'blackwater-pickup'});
  };
  const box=(name,x,y,z,w,h,d,color,material=9,solid=true,extra={})=>
    pieces.push({name,x,y,z,w,h,d,color,material,solid,...extra});
  const floor=(name,x,y,z,w,d,color,material=9)=>box(name,x,y-.18,z,w,.36,d,color,material,true,{texture:blackwaterTextures[material===13?4:3],uvScale:.95});
  const wall=(name,x,y,z,w,d,color,material=9)=>box(name,x,y+1.88,z,w,3.76,d,color,material,true,{texture:blackwaterTextures[material===8?0:2]});
  const lamp=(x,y,z,color='#bdfff0')=>{
    box('Support de néon',x,y+3.54,z,2.2,.14,.32,'#354440',13,false);
    box('Tube de sécurité',x,y+3.44,z,1.98,.10,.15,color,4,false,{lamp:{color,power:48+((Math.round((x+30)*19+(z+24)*13-y*6)%5)*10),range:9,permanent:true}});
  };
  const sign=(x,y,z,w,name,color)=>{
    box(name,x,y+2.64,z,w,.42,.08,color,14,false);
    for(let i=0;i<3;i++)box('Repère de secteur',x+(i-1)*w*.19,y+2.64,z-.05,.10,.19,.03,'#eef2d4',4,false);
  };
  for(const [i,[name,tint,material,clip]] of decks.entries()){
    const y=-4*i;
    floor(name,0,y,0,30,24,i===3?'#454943':'#737670',9);
    wall('Béton ouest',-15,y,0,.40,24,tint,material);
    wall('Béton nord',0,y,-12,30,.40,tint,material);
    wall('Béton sud',0,y,12,30,.40,tint,material);
    wall('Accès escalier',15,y,0,.40,16,tint,material);
    for(const side of [-1,1]){
      floor('Palier acier',19.7,y,side*9.9,9.4,3.8,'#535955',13);
      wall('Mur de cage',19.7,y,side*12,9.4,.38,'#48524a');
      lamp(12.5,y,side*9.7,side===1?'#dfad72':'#b5f2d7');
    }
    wall('Mur extérieur escalier',24.5,y,0,.36,24,'#4c544d');
    wall('Salle technique',1.5,y,-4.8,.26,10.8,tint,material);
    wall('Cloison basse',1.5,y,6.4,.26,5.3,tint,material);
    wall('Mur des alcôves',-8.5,y,0,.26,13.2,'#3c463e');
    wall('Cloison du couloir',6,y,-2.1,.30,6.2,tint,material);
    wall('Cloison du couloir',6,y,7.2,.30,5.2,tint,material);
    wall('Séparation des salles',-3.5,y,3.6,3.5,.28,tint,material);
    box('Protection de mur',1.68,y+.48,-4.8,.10,.82,10.6,'#456751',14,false);
    sign(5,y,-11.76,2.3,name,['#6aab9d','#ad704b','#79a98d','#c6944e'][i]);
    lamp(-3.6,y,-8.4);
    lamp(7.8,y,8.2,i===2?'#aaffcf':'#d3eacf');
    if(i===0){
      lamp(-11,y,7.6,'#b5f2d7');
      lamp(-10,y,-8.2,'#c9e8d9');
      for(const x of [-12,-9.5,-7]){
        box('Console de surveillance',x,y+.52,-10.3,2,.95,.9,'#475b55',13);
        box('Écran de veille',x,y+1.18,-10.62,1.24,.55,.12,'#6bab9f',10,false);
      }
    }
    if(i===1){
      for(const z of [-8,-3,2]){
        box('Socle de cellule',-12,y+.08,z,4.5,.16,3.6,'#4e4840');
        wall('Fond de cellule',-12,y,z-1.8,4.5,.2,'#464a3d');
        for(let k=0;k<8;k++)box('Barreau oxydé',-14.15+k*.60,y+1.39,z+1.8,.09,2.78,.10,'#795646',6);
      }
    }
    if(i===2){
      for(const z of [-8,-3,2]){
        box('Cuve de culture',-12,y+1.12,z,1.7,2.24,1.7,'#548776',10,true,{primitive:'cylinder'});
        box('Anneau de cuve',-12,y+2.26,z,1.84,.15,1.84,'#3a5049',13,false,{primitive:'cylinder'});
        box('Paillasse',-5.3,y+.53,z,3,1.06,1.15,'#bac1a9',8);
      }
    }
    if(i===3){
      box('Bassin noir',-10,y+.025,4,8,.05,9,'#263d3b',10,false);
      for(const z of [-8,-4,0])box('Pompe hors service',-11,y+.78,z,2.4,1.56,1.8,'#655447',6,true,{primitive:'cylinder'});
      for(let k=0;k<4;k++)box('Conduit galvanisé',-14+k*.55,y+2.8,-4,.25,.25,13,'#566b60',6,false);
      box('Générateur',8,y+.82,-9,3,1.64,2.3,'#6e6944',13);
    }
    for(let k=0;k<5;k++){
      const x=-6+(k%3)*1.05,z=i===0?5+k*.55:-8+k*.62;
      box('Débris de béton',x,y+.10,z,.52,.20,.34,i===1?'#594b3d':'#60675f',9,false,{yaw:23*k});
    }
    soundZones.push({name:'Ventilation '+name,x:0,y:y+1.75,z:0,w:40,h:3.45,d:24,clip,mode:'loop',volume:i===3?.16:.10,fadeDistance:2});
    if(i===3)continue;
    const direction=i%2===0?1:-1;
    for(let step=0;step<14;step++){
      const h=(step+1)*4/14;
      box('Marche de service',(i===1?22.05:17.35),y-h-.09,direction*(-8+(step+.5)*16/14),4.7,.18,16/14+.018,'#545d58',13,true,
        {surfaceSound:{clip:'grating',volume:.48}});
    }
  }
  pickup('spawn-flashlight','Lampe torche de secours',-11,.18,7.6,.33,.22,.22);
  pickup('spawn-flashlight','Lampe du confinement',11,-3.82,9,.33,.22,.22);
  pickup('spawn-flashlight','Lampe du laboratoire',10,-7.82,-8.8,.33,.22,.22);
  pickup('spawn-flashlight','Lampe de maintenance',8,-11.82,8,.33,.22,.22);
  pickup('spawn-cup','Gobelet',-6,.18,7.2,.18,.22,.18);
  pickup('spawn-radio','Talkie de maintenance',11,-11.82,-9,.24,.25,.15);
  for(const p of pieces){
    const tile=p.name.includes('Tube')?5:p.name.includes('Support')?8:p.name.includes('Console')||p.name.includes('Paillasse')?6:p.name.includes('cellule')||p.name.includes('Barreau')?7:p.name.includes('Protection')||p.name.includes('Pompe')||p.name.includes('Générateur')?1:null;
    if(tile!==null){p.texture=blackwaterTextures[tile];if(tile!==5)p.color='#ffffff';}
  }
  box('Dalle de couverture',0,3.93,0,30,.32,24,'#38413c');
  box('Couverture escalier',19.7,3.93,0,9.4,.32,24,'#38413c');
  const at=(x,y,z)=>({x,y,z});
  route.push(at(10,-12,8.8),at(17.35,-12,9.2),at(17.35,-8,-9.2),at(11,-8,-9.2),at(4,-8,-7),
    at(11,-8,-9.2),at(22.05,-8,-9.2),at(22.05,-4,9.2),at(11,-4,9.2),at(11,-4,5),at(11,-4,9.2),
    at(17.35,-4,9.2),at(17.35,0,-9.2),at(11,0,-9.2),at(4,0,-7),at(11,0,-9.2),
    at(17.35,0,-9.2),at(17.35,-4,9.2),at(22.05,-4,9.2),at(22.05,-8,-9.2),at(17.35,-8,-9.2),at(17.35,-12,9.2));
  return {format:'gorilla-lab-map',version:1,name:'BLACKWATER — Laboratoire 04',worldSize:56,
    spawn:at(-10,.04,8.4),environment:{preset:2,sky:'color',skyColor:'#101917',fog:true,fogColor:'#15211f',
      fogNear:9,fogFar:32,sunPower:.18,sunHalo:0,sunRadiance:.1,ambientPower:1.48,ambientColor:'#b6c5b5',groundColor:'#44554c',
      bloomThreshold:2.4,shadowRange:16},
    pieces,soundZones,entities:[{name:'Big Larry',look:'larry',x:10,y:-12,z:8.8,yaw:100,speed:2.15,sight:13,route}]};
}
