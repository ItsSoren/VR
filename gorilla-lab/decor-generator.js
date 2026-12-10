const roles=['module','wall','floor','light'];
const layouts=['grid','rows','maze'];
const numeric=(v,min,max,fallback)=>Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
const name=(v,fallback)=>typeof v==='string'&&v.trim()?v.trim().slice(0,40):fallback;
export const generatorIdPattern=/^gen-[a-z0-9-]{1,45}$/;
export const generatorRuleLimit=24;
export const generatorGroupLimit=24;

function normalizeAsset(asset){
  if(!asset||typeof asset!=='object'||Array.isArray(asset))return null;
  const keys=['name','w','h','d','yaw','pitch','roll','primitive','material','color','grip','gravity','bounce','solid',
    'texture','normalMap','normalStrength','uvScale','uvRotation','uvOffsetX','uvOffsetY','worldUv','water',
    'model','modelTextureScale','lamp','surfaceMaterial','surfaceSound'];
  const piece=Object.fromEntries(keys.filter(key=>Object.hasOwn(asset,key)).map(key=>[key,asset[key]]));
  piece.name=name(piece.name,'Module');
  for(const key of ['w','h','d'])piece[key]=numeric(piece[key],.05,64,1);
  if(JSON.stringify(piece).length>2_500_000)return null;
  return piece;
}
export function normalizeGeneratorRecipe(raw){
  if(!raw||!Array.isArray(raw.rules)||raw.rules.length>generatorRuleLimit)throw Error('Recette de générateur invalide.');
  const rules=raw.rules.map(rule=>{
    const asset=normalizeAsset(rule?.asset);
    if(!asset)throw Error('Module de générateur invalide ou trop volumineux.');
    const yaws=Array.isArray(rule.yaws)?[...new Set(rule.yaws.filter(yaw=>[0,90,180,270].includes(yaw)))]:[];
    const role=roles.includes(rule.role)?rule.role:'module';
    return {role,asset,weight:numeric(rule.weight,0,100,1),required:role==='module'&&rule.required===true,
      yaws:yaws.length?yaws:[0]};
  });
  return {name:name(raw.name,'Mon générateur'),layout:layouts.includes(raw.layout)?raw.layout:'grid',
    spacing:numeric(raw.spacing,2,64,5),gap:numeric(raw.gap,0,32,1),
    density:numeric(raw.density,0,1,.65),lights:Math.round(numeric(raw.lights,0,12,3)),rules};
}
export function normalizeGeneratorZone(raw={}){
  raw=raw??{};
  const w=numeric(raw.w,2,512,24),d=numeric(raw.d,2,512,24);
  const x=numeric(raw.x,-1023+w/2,1023-w/2,0),z=numeric(raw.z,-1023+d/2,1023-d/2,0);
  const reserves=(Array.isArray(raw.reserves)?raw.reserves:[]).slice(0,12).flatMap(rect=>{
    if(!rect||!['x','z','w','d'].every(key=>Number.isFinite(rect[key])))return [];
    const width=numeric(rect.w,.1,w,1),depth=numeric(rect.d,.1,d,1);
    return [{x:numeric(rect.x,x-(w-width)/2,x+(w-width)/2,x),
      z:numeric(rect.z,z-(d-depth)/2,z+(d-depth)/2,z),w:width,d:depth}];
  });
  return {x,z,w,d,y:numeric(raw.y,-19000,19000,0),reserves};
}
export function normalizeMapGenerators(raw){
  if(!Array.isArray(raw))return [];
  const ids=new Set();
  return raw.slice(0,generatorGroupLimit).flatMap(entry=>{
    if(typeof entry?.id!=='string'||!generatorIdPattern.test(entry.id)||ids.has(entry.id))return [];
    try{
      const normalized={id:entry.id,recipe:normalizeGeneratorRecipe(entry.recipe),
        zone:normalizeGeneratorZone(entry.zone),seed:String(entry.seed??'').slice(0,64)};
      ids.add(entry.id);
      return [normalized];
    }catch{return [];}
  });
}

function seededRandom(seed){
  let state=2166136261;
  for(const char of String(seed))state=Math.imul(state^char.codePointAt(0),16777619)>>>0;
  return ()=>{
    state=(state+0x6d2b79f5)>>>0;
    let value=Math.imul(state^(state>>>15),state|1);
    value^=value+Math.imul(value^(value>>>7),value|61);
    return ((value^(value>>>14))>>>0)/4294967296;
  };
}
function weighted(rules,random){
  const total=rules.reduce((sum,rule)=>sum+rule.weight,0);
  let rest=random()*total;
  return rules.find(rule=>(rest-=rule.weight)<0);
}
function overlaps(a,b,gap=0){return Math.abs(a.x-b.x)*2<a.w+b.w+gap&&Math.abs(a.z-b.z)*2<a.d+b.d+gap;}

const floor={name:'Dalle du secteur',primitive:'box',w:1,h:.2,d:1,material:9,color:'#aaa291',solid:true};
const wall={name:'Cloison du secteur',primitive:'box',w:1,h:2.65,d:.2,material:9,color:'#ded099',solid:true};
const light={name:'Néon du secteur',primitive:'box',w:1.55,h:.1,d:.28,material:14,color:'#fff1c8',
  solid:false,lamp:{color:'#fff1c8',power:35,range:6}};
const moduleRule=(asset,weight=1,yaws=[0])=>({role:'module',asset,weight,yaws});
function facade(id,title,height,surface,tint){
  const element=(name,position,scale,color,material='plain')=>
    ({name,shape:'box',position,scale,color,surface:material});
  return {
    name:title,w:4.2,h:height,d:1.15,
    model:{id:'custom-model-gen-'+id,name:title,kind:'structure',parts:[
      element('Maçonnerie',[0,0,0],[4.2,height,1.05],tint,surface),
      element('Corniche',[0,height/2-.085,.045],[4.2,.17,1.1],'#a69480'),
      element('Porte',[0,-height/2+.92,.54],[.93,1.84,.12],'#354952'),
      ...[-1.28,1.28].flatMap(x=>[
        element('Cadre',[x,.16,.54],[1.02,1.07,.12],'#ded4be'),
        element('Vitre',[x,.16,.61],[.83,.9,.03],'#759eae'),
        element('Traverse',[x,.16,.64],[.83,.04,.04],'#ded4be'),
      ]),
    ]},
  };
}
export const generatorPresets=[
  normalizeGeneratorRecipe({name:'Rue des façades',layout:'rows',spacing:6,gap:1.2,density:1,rules:[
    moduleRule(facade('brick','Façade brique',3.2,'concrete','#b87561')),
    moduleRule(facade('stone','Façade pierre',3.8,'ceramic','#d5c3a5'),.8),
    moduleRule(facade('slate','Façade ardoise',2.8,'grid','#8299a1'),.5),
    {role:'floor',asset:{...floor,name:'Chaussée',material:0,color:'#b6b9b8'},weight:1},
  ]}),
  normalizeGeneratorRecipe({name:'Labyrinthe de bureaux',layout:'maze',spacing:4,gap:.8,density:.24,lights:3,rules:[
    {role:'wall',asset:wall,weight:1},{role:'floor',asset:floor,weight:1},{role:'light',asset:light,weight:1},
    moduleRule({name:'Caisse',w:.65,h:.65,d:.65,material:5,color:'#a88860'},2,[0,90]),
    moduleRule({name:'Colonne',w:.4,h:2,d:.4,material:9,color:'#d2b88e'}),
  ]}),
  normalizeGeneratorRecipe({name:'Poolrooms — Labyrinthe d’arches',layout:'maze',spacing:9,gap:1.6,density:.38,lights:2,rules:[
    {role:'wall',asset:{name:'Cloison carrelée',primitive:'arch',w:1,h:5.4,d:.9,material:8,color:'#e6efef',solid:true,uvScale:.35,worldUv:true},weight:3},
    {role:'wall',asset:{name:'Mur carrelé',primitive:'box',w:1,h:5.4,d:.9,material:8,color:'#e9f1f1',solid:true,uvScale:.35,worldUv:true},weight:1},
    {role:'floor',asset:{name:'Fond carrelé',primitive:'box',w:1,h:.45,d:1,material:8,color:'#b7d5d6',solid:true,uvScale:.35,worldUv:true},weight:1},
    {role:'light',asset:{name:'Dalle froide',primitive:'box',w:1.3,h:.08,d:1.6,material:8,color:'#eef9ff',solid:false,lamp:{color:'#eef9ff',power:12,range:14}},weight:1},
    moduleRule({name:'Colonne carrelée',primitive:'cylinder',w:1.0,h:5.4,d:1.0,material:8,color:'#eaf2f1',uvScale:.35,worldUv:true},2,[0]),
    moduleRule({name:'Îlot carrelé',primitive:'box',w:2.7,h:1.8,d:2.7,material:8,color:'#f0f5f4',uvScale:.35,worldUv:true},1,[0,90]),
  ]}),
];

export function generateDecor({recipe,zone,seed},limit=512){
  const random=seededRandom(seed),pieces=[];
  const choose=role=>weighted(recipe.rules.filter(rule=>rule.role===role),random)?.asset;
  const add=piece=>{
    if(pieces.length>=limit)throw Error('La génération dépasse le nombre de pièces disponibles. Réduis la zone ou augmente le pas.');
    pieces.push(piece);
  };
  const emit=(asset,placement)=>add({...asset,pitch:0,yaw:0,roll:0,solid:true,...placement});
  const isMaze=recipe.layout==='maze',isRows=recipe.layout==='rows';
  const columns=Math.max(1,Math.floor(zone.w/recipe.spacing));
  const rows=Math.max(1,Math.floor(zone.d/(recipe.spacing*(isRows?1.5:1))));
  if(columns*rows>2048)throw Error('Zone trop grande pour ce pas. Augmente l’espacement.');
  const width=zone.w/columns,depth=zone.d/rows;
  const left=zone.x-zone.w/2,front=zone.z-zone.d/2;
  const cells=Array.from({length:columns*rows},(_,index)=>{
    const col=index%columns,row=Math.floor(index/columns);
    return {col,row,x:left+(col+.5)*width,z:front+(row+.5)*depth,index,w:width,d:depth};
  });
  const base=choose('floor')??(isMaze?floor:null);
  if(base)emit(base,{x:zone.x,z:zone.z,y:zone.y-base.h/2,w:zone.w,d:zone.d});
  if(isMaze){
    // A shuffled depth-first traversal cuts a route to every cell.
    const visited=new Set([0]),opened=new Set(),stack=[cells[0]];
    const edge=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
    while(stack.length){
      const cell=stack.at(-1),options=[];
      if(cell.col>0)options.push(cell.index-1);
      if(cell.col<columns-1)options.push(cell.index+1);
      if(cell.row>0)options.push(cell.index-columns);
      if(cell.row<rows-1)options.push(cell.index+columns);
      const unseen=options.filter(index=>!visited.has(index));
      if(!unseen.length){stack.pop();continue;}
      const next=unseen[Math.floor(random()*unseen.length)];
      visited.add(next);opened.add(edge(cell.index,next));stack.push(cells[next]);
    }
    const addWall=(x,z,length,yaw,inside=false)=>{
      const asset=choose('wall')??wall;
      const thickness=Math.min(asset.d,width*.16,depth*.16);
      const footprint={x,z,w:yaw?thickness:length,d:yaw?length:thickness};
      if(inside&&zone.reserves.some(rect=>overlaps(footprint,rect)))return;
      emit(asset,{x,z,y:zone.y+asset.h/2,w:length+thickness,d:thickness,yaw,solid:true});
    };
    for(const cell of cells){
      if(cell.row===0&&cell.col!==0)addWall(cell.x,front,width,0);
      if(cell.col===0)addWall(left,cell.z,depth,90);
      if(cell.col===columns-1)addWall(left+zone.w,cell.z,depth,90);
      else if(!opened.has(edge(cell.index,cell.index+1)))addWall(cell.x+width/2,cell.z,depth,90,true);
      if(cell.row===rows-1){
        if(cell.col!==columns-1)addWall(cell.x,front+zone.d,width,0);
      }else if(!opened.has(edge(cell.index,cell.index+columns)))addWall(cell.x,cell.z+depth/2,width,0,true);
      if(recipe.lights&&(cell.index+1)%recipe.lights===0){
        const asset=choose('light')??light;
        emit(asset,{x:cell.x,z:cell.z,y:zone.y+2.55,solid:false});
      }
    }
  }

  const candidates=cells.slice();
  for(let i=candidates.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
  }
  const modules=recipe.rules.filter(rule=>rule.role==='module');
  const occupied=new Set();
  const placement=(rule,cell)=>{
    const directions=rule.yaws.slice();
    while(directions.length){
      const yaw=directions.splice(Math.floor(random()*directions.length),1)[0]+(isRows&&cell.row%2?180:0);
      const turned=yaw%180!==0,w=turned?rule.asset.d:rule.asset.w,d=turned?rule.asset.w:rule.asset.d;
      const z=cell.z+(isRows?(cell.row%2?1:-1)*depth*.22:0);
      const footprint={x:cell.x,z,w,d};
      const aisle=isMaze?Math.max(1.15,recipe.gap):recipe.gap;
      if(w+aisle>width||Math.abs(z-cell.z)*2+d+aisle>depth||zone.reserves.some(rect=>overlaps(footprint,rect)))continue;
      // Keep at least one full side of each corridor clear in maze cells.
      if(isMaze&&Math.min(w,d)>Math.min(width,depth)*.24)continue;
      return {x:cell.x,z,y:zone.y+rule.asset.h/2,yaw:yaw%360,solid:rule.asset.solid!==false};
    }
    return null;
  };
  for(const rule of modules.filter(rule=>rule.required)){
    let placed=false;
    for(const cell of candidates){
      if(occupied.has(cell.index))continue;
      const pose=placement(rule,cell);
      if(pose){emit(rule.asset,pose);occupied.add(cell.index);placed=true;break;}
    }
    if(!placed)throw Error('Aucun emplacement libre pour « '+rule.asset.name+' ».');
  }
  for(const cell of candidates){
    if(occupied.has(cell.index)||random()>=recipe.density)continue;
    const pool=modules.slice();
    while(pool.length){
      const rule=weighted(pool,random);
      if(!rule)break;
      const pose=placement(rule,cell);
      if(pose){emit(rule.asset,pose);break;}
      pool.splice(pool.indexOf(rule),1);
    }
  }
  return pieces;
}
