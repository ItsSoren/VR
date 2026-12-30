const libraryKey='gorilla-lab-surface-materials-v1';
const maxLibraryMaterials=64;
const range=(value,fallback,min=0,max=1)=>Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;

export const surfaceMaterialPresets=Object.freeze({
  concrete:Object.freeze({name:'Béton mat',color:'#b3aba1',roughness:.92}),
  ceramic:Object.freeze({name:'Céramique vernie',color:'#f0ebe1',roughness:.29,clearcoat:.85,clearcoatRoughness:.12}),
  metal:Object.freeze({name:'Métal brossé',color:'#a9b5bf',roughness:.32,metalness:.86,anisotropy:.45}),
  rubber:Object.freeze({name:'Caoutchouc',color:'#343638',roughness:.81}),
  glass:Object.freeze({name:'Verre',color:'#c5e1e6',roughness:.14,clearcoat:.60,clearcoatRoughness:.10,opacity:.38}),
  iridescent:Object.freeze({name:'Prisme irisé',color:'#dce6f2',roughness:.18,metalness:.25,clearcoat:.9,clearcoatRoughness:.08,iridescence:.92,iridescenceIOR:1.45}),
});

export function normalizeSurfaceMaterial(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const iridescence=range(raw.iridescence,0);
  return {
    name:typeof raw.name==='string'?raw.name.trim().slice(0,48)||'Matériau':'Matériau',
    color:/^#[0-9a-f]{6}$/i.test(raw.color??'')?raw.color.toLowerCase():'#ffffff',
    roughness:range(raw.roughness,.70),metalness:range(raw.metalness,0),
    clearcoat:range(raw.clearcoat,0),clearcoatRoughness:range(raw.clearcoatRoughness,.20),
    anisotropy:range(raw.anisotropy,0),opacity:range(raw.opacity,1,.10),
    ...(iridescence>0||raw.iridescence!==undefined?{iridescence,iridescenceIOR:range(raw.iridescenceIOR,1.35,1,2.3)}:{})
  };
}

export function applySurfaceMaterial(material,config){
  const surface=normalizeSurfaceMaterial(config);
  if(!surface)return material;
  material.color.set(surface.color);
  material.roughness=surface.roughness;
  material.metalness=surface.metalness;
  material.clearcoat=surface.clearcoat;
  material.clearcoatRoughness=surface.clearcoatRoughness;
  material.anisotropy=surface.anisotropy;
  if('iridescence' in material){
    material.iridescence=surface.iridescence??0;
    material.iridescenceIOR=surface.iridescenceIOR??1.35;
    material.iridescenceThicknessRange=[120,420];
  }
  if('envMapIntensity' in material){
    const glossy=Math.max(surface.metalness,surface.clearcoat,surface.iridescence??0,Math.max(0,1-surface.roughness));
    material.envMapIntensity=glossy<=.18?.05:Math.min(1,glossy);
  }
  material.opacity=surface.opacity;
  material.transparent=surface.opacity<1;
  material.depthWrite=!material.transparent;
  material.needsUpdate=true;
  return material;
}

function readLibrary(){
  try{
    const materials=JSON.parse(localStorage.getItem(libraryKey)??'[]');
    return Array.isArray(materials)?materials.slice(0,maxLibraryMaterials).map(normalizeSurfaceMaterial).filter(Boolean):[];
  }catch{return [];}
}

export function createSurfaceMaterialEditor({container,current,apply}){
  const prefix='surface-material';
  const make=(tag,text)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    return node;
  };
  const presets=make('select'),picker=make('label','Préréglages et bibliothèque');
  presets.dataset.materialSource='';picker.append(presets);
  const fields=make('div');fields.className='fields';
  const inputs=new Map();
  for(const [key,label,type] of [
    ['name','Nom du matériau','text'],['color','Teinte','color'],
    ['roughness','Rugosité','number'],['metalness','Métallité','number'],
    ['clearcoat','Vernis','number'],['clearcoatRoughness','Rugosité du vernis','number'],
    ['anisotropy','Aspect brossé','number'],['iridescence','Iridescence prisme','number'],['opacity','Opacité','number'],
  ]){
    const row=make('label',label),input=make('input');
    input.type=type;input.id=prefix+'-'+key;input.dataset.materialField=key;
    if(type==='text')input.maxLength=48;
    if(type==='number')Object.assign(input,{min:key==='opacity'?'.10':'0',max:'1',step:'.01'});
    input.onchange=()=>{
      const material=current();
      if(!material)return;
      const value=type==='number'?input.valueAsNumber:input.value;
      if(type==='number'&&!Number.isFinite(value)){refresh();return;}
      apply(normalizeSurfaceMaterial({...material,[key]:value}));
      refresh();
    };
    row.append(input);fields.append(row);inputs.set(key,input);
  }
  const status=make('p');status.setAttribute('role','status');
  const controls=make('div');controls.className='piece-actions';
  const save=make('button','Enregistrer sous ce nom'),manual=make('button','Créer un matériau'),reset=make('button','Rétablir le matériau de base');
  save.type=manual.type=reset.type='button';
  controls.append(manual,save,reset);
  container.append(picker,fields,controls,status);
  let library=[];
  function refresh(){
    library=readLibrary();
    const stock=make('optgroup');stock.label='Préréglages';
    stock.append(...Object.entries(surfaceMaterialPresets).map(([id,value])=>new Option(value.name,'preset:'+id)));
    presets.replaceChildren(new Option('Choisir un matériau',''),stock);
    if(library.length){
      const saved=make('optgroup');saved.label='Mes matériaux';
      saved.append(...library.map((value,i)=>new Option(value.name,'saved:'+i)));
      presets.append(saved);
    }
    const selected=normalizeSurfaceMaterial(current());
    fields.hidden=save.hidden=reset.hidden=!selected;
    manual.hidden=Boolean(selected);
    if(selected)for(const [key,input] of inputs)input.value=selected[key]??(key==='iridescence'?0:'');
  }
  presets.onchange=()=>{
    if(!presets.value)return;
    const [group,id]=presets.value.split(':');
    const material=group==='preset'?surfaceMaterialPresets[id]:library[Number(id)];
    if(material)apply(normalizeSurfaceMaterial(material));
    status.textContent='';refresh();
  };
  manual.onclick=()=>{apply(normalizeSurfaceMaterial({}));status.textContent='';refresh();inputs.get('name').focus();};
  reset.onclick=()=>{apply(null);status.textContent='';refresh();};
  save.onclick=()=>{
    const material=normalizeSurfaceMaterial(current());
    if(!material)return;
    const currentLibrary=readLibrary();
    const index=currentLibrary.findIndex(entry=>entry.name.toLowerCase()===material.name.toLowerCase());
    if(index<0&&currentLibrary.length>=maxLibraryMaterials){
      status.textContent='Bibliothèque pleine. Réutilise un nom pour mettre à jour un matériau.';return;
    }
    if(index<0)currentLibrary.push(material);
    else currentLibrary[index]=material;
    try{
      localStorage.setItem(libraryKey,JSON.stringify(currentLibrary));
      status.textContent='Matériau enregistré pour les deux ateliers.';
      refresh();
    }catch{status.textContent='La bibliothèque locale est indisponible.';}
  };
  return {refresh};
}
