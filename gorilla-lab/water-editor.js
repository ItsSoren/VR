import {normalizeWater,waterPresets,advancedWaterLimits} from './water.js';

const sections=[
  ['Dimensions',[
    ['w','Largeur (m)',.1,512,.1],['d','Longueur (m)',.1,512,.1],['h','Profondeur (m)',.1,256,.05],
    ['bend','Courbure latérale',-.85,.85,.01],['detail','Subdivisions · 0 = auto',0,48,1],['yaw','Orientation du volume (°)',-360,360,1],
  ]],
  ['Surface',[
    ['color','Couleur de surface'],['deep','Couleur profonde'],['opacity','Opacité',.1,1,.01],
    ['waves','Force des vagues',0,1,.01],['waveHeight','Hauteur des vagues (m)',0,.55,.005],
    ['speed','Vitesse de l’animation',0,4,.05],['wavelength','Longueur d’onde (m)',.25,18,.05],
    ['direction','Direction dominante (°)',-360,360,1],['spread','Croisement des vagues',0,1,.05],['irregularity','Irrégularité des vagues',0,1,.05],['seed','Variante des vagues',0,999,1],['reflection','Intensité des reflets',0,1,.01],
    ['reflectionColor','Teinte des reflets'],['roughness','Flou des reflets',.05,1,.01],
    ['rippleStrength','Micro-rides : intensité',0,1,.05],['rippleScale','Micro-rides : taille (m)',.08,3,.02],
    ['foam','Écume : intensité',0,1,.05],['foamThreshold','Écume : seuil de crête',.08,.82,.02],
  ['caustics','Caustiques sous-marines',0,1,.05],
    ['surfaceScale','Taille du motif (m)',.1,50,.05],['surfaceMix','Intensité du motif',0,1,.05],
  ]],
  ['Vision sous l’eau',[
    ['filter','Teinte sous l’eau'],['clarity','Visibilité (m)',1,120,1],
  ]],
  ['Nage',[
    ['density','Flottabilité',0,2,.05],['drag','Résistance de l’eau',.05,10,.05],
    ['propulsion','Puissance des mouvements',0,4,.05],['current','Courant horizontal (m/s)',-3,3,.05],
    ['currentDirection','Direction du courant (°)',-360,360,1],
    ['verticalCurrent','Courant vertical (m/s)',-3,3,.05],
  ]],
  ['Effets au contact',[
    ['contactParticles','Intensité des éclaboussures',0,2,.05],
    ['contactVolume','Volume des éclaboussures',0,1,.05],
  ]],
];
const transforms=new Set(['w','h','d','yaw']);

export function createWaterEditor({container,current,preview,remember,sync,triangles}){
  const make=(tag,name)=>{
    const element=document.createElement(tag);
    if(name)element.textContent=name;
    return element;
  };
  const test=make('button','Plonger dans l’aperçu');
  const actions=make('div');actions.className='piece-actions';actions.append(test);
  const body=make('div'),info=make('p');
  const presets=make('select');
  presets.append(new Option('Choisir un préréglage',''),new Option('Miroir calme','calme'),
    new Option('Rides légères','rides'),new Option('Eau agitée','agitée'),new Option('Océan / houle','ocean'));
  const presetLabel=make('label','Surface');presetLabel.append(presets);body.append(presetLabel);
  const diagonal=make('select'),diagonalLabel=make('label','Disposition des triangles');
  diagonal.append(new Option('Diagonales alternées','alternating'),new Option('Diagonales alignées','aligned'));
  diagonalLabel.append(diagonal);
  diagonal.onchange=()=>{
    const piece=current();if(!piece?.water)return;
    remember();piece.water.diagonal=diagonal.value;sync();
  };
  const fields=new Map(),normalLimits=new Map();
  const advanced=make('input');advanced.type='checkbox';
  const advancedLabel=make('label','Plages avancées');advancedLabel.prepend(advanced);body.append(advancedLabel);
  const texture=make('input'),textureLabel=make('label','Importer une texture de surface');
  texture.type='file';texture.accept='image/png,image/jpeg,image/webp';textureLabel.append(texture);
  const removeTexture=make('button','Retirer la texture de surface');
  const props=make('input');props.type='checkbox';
  const propsLabel=make('label','Le courant et la flottabilité affectent les objets');propsLabel.prepend(props);
  const ceiling=make('input');ceiling.type='checkbox';
  const localReflection=make('input');localReflection.type='checkbox';
  const localReflectionLabel=make('label','Reflets locaux précalculés (VR, coût initial)');localReflectionLabel.prepend(localReflection);
  const contactSound=make('select'),contactSoundLabel=make('label','Son au contact');
  contactSound.dataset.water='contactSound';
  contactSound.append(new Option('Piscine','pool'),new Option('Ruisseau','stream'),
    new Option('Eau profonde','heavy'),new Option('Silencieux','none'));
  contactSoundLabel.append(contactSound);
  for(const [i,[title,settings]] of sections.entries()){
    const section=make('details');
    section.open=i<2;
    section.append(make('summary',title));
    const group=make('div');group.className='fields';
    for(const [key,label,min,max,step] of settings){
      const input=make('input');input.dataset.water=key;
      if(min===undefined)input.type='color';
      else{Object.assign(input,{type:'number',min,max,step});normalLimits.set(key,[min,max]);}
      const row=make('label',label);row.append(input);group.append(row);fields.set(key,input);
      input.onchange=()=>{
        const piece=current();
        if(!piece?.water)return;
        const value=input.type==='color'?input.value:input.valueAsNumber;
        if(input.type==='color'||Number.isFinite(value)){
          remember();
          if(transforms.has(key)){
            const next=Math.min(max,Math.max(min,value));
            if(key==='h')piece.y+=(piece.h-next)*.5;
            piece[key]=next;
          }
          else piece.water=normalizeWater({...piece.water,[key]:value});
          sync();
        }
        refresh();
      };
    }
    section.append(group);
    if(i===0)section.append(diagonalLabel);
    if(i===1){
      const label=make('label',' Rehaut lumineux en intérieur');label.prepend(ceiling);section.append(label,localReflectionLabel,textureLabel,removeTexture);
    }
    if(title==='Nage')section.append(propsLabel);
    if(title==='Effets au contact')section.append(contactSoundLabel);
    body.append(section);
  }
  body.append(info);container.append(actions,body);
  test.onclick=()=>{const piece=current();if(piece?.water)test.textContent=preview(piece)?'Revenir à la vue précédente':'Plonger dans l’aperçu';};
  presets.onchange=()=>{
    const piece=current(),preset=waterPresets[presets.value];
    if(!piece?.water||!preset)return;
    remember();piece.water=normalizeWater({...piece.water,...preset});presets.value='';sync();
  };
  advanced.onchange=()=>{
    const piece=current();
    if(!piece?.water)return;
    remember();piece.water.advanced=advanced.checked;sync();
  };
  texture.onchange=async()=>{
    const piece=current(),file=texture.files?.[0];
    if(!piece?.water||!file)return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choisis un PNG, JPG ou WebP.');
      const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas');
      const ratio=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
      canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      try{canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);}finally{bitmap.close();}
      const source=canvas.toDataURL('image/webp',.84);
      if(source.length>850_000)throw Error('Texture trop volumineuse.');
      if(current()!==piece)return;
      remember();piece.water.surfaceImage=source;sync();
    }catch(error){info.textContent=error.message;}
    finally{texture.value='';}
  };
  removeTexture.onclick=()=>{
    const piece=current();
    if(!piece?.water?.surfaceImage)return;
    remember();delete piece.water.surfaceImage;sync();
  };
  props.onchange=()=>{
    const piece=current();
    if(!piece?.water)return;
    remember();piece.water.affectProps=props.checked;sync();
  };
  localReflection.onchange=()=>{
    const piece=current();if(!piece?.water)return;
    remember();piece.water=normalizeWater({...piece.water,localReflection:localReflection.checked});sync();
  };
  ceiling.onchange=()=>{
    const piece=current();if(!piece?.water)return;
    remember();piece.water.ceiling=ceiling.checked;sync();
  };
  contactSound.onchange=()=>{
    const piece=current();if(!piece?.water)return;
    remember();piece.water=normalizeWater({...piece.water,contactSound:contactSound.value});sync();
  };
  function refresh(){
    const piece=current(),water=piece?.water;
    body.hidden=test.hidden=!water;
    if(!water)return;
    for(const [key,input] of fields){
      const value=transforms.has(key)?piece[key]:water[key]??(key==='currentDirection'?water.direction:0);
      input.value=value;
      if(advancedWaterLimits[key]){
        const [min,max]=water.advanced?advancedWaterLimits[key]:normalLimits.get(key);
        input.min=Math.min(min,value);input.max=Math.max(max,value);
      }
    }
    advanced.checked=Boolean(water.advanced);removeTexture.disabled=!water.surfaceImage;
    props.checked=Boolean(water.affectProps);
    contactSound.value=water.contactSound??'pool';
    ceiling.checked=water.ceiling;localReflection.checked=Boolean(water.localReflection);diagonal.value=water.diagonal;
    info.textContent=triangles()+' triangles pour cette surface. La profondeur délimite la zone de nage.';
  }
  return {refresh,resetPreview(){test.textContent='Plonger dans l’aperçu';}};
}
