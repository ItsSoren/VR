import {normalizeWater,waterPresets} from './water.js';

const sections=[
  ['Dimensions',[
    ['w','Largeur (m)',.1,512,.1],['d','Longueur (m)',.1,512,.1],['h','Profondeur (m)',.1,256,.05],
    ['bend','Courbure latérale',-.85,.85,.01],['detail','Subdivisions · 0 = auto',0,48,1],['yaw','Orientation du volume (°)',-360,360,1],
  ]],
  ['Surface',[
    ['color','Couleur de surface'],['deep','Couleur profonde'],['opacity','Opacité',.1,1,.01],
    ['waves','Force des vagues',0,1,.01],['waveHeight','Hauteur des vagues (m)',0,.55,.005],
    ['speed','Vitesse de l’animation',0,4,.05],['wavelength','Longueur d’onde (m)',.25,18,.05],
    ['direction','Direction des vagues et du courant (°)',-360,360,1],['reflection','Intensité des reflets',0,1,.01],
  ]],
  ['Vision sous l’eau',[
    ['filter','Teinte sous l’eau'],['clarity','Visibilité (m)',1,120,1],
  ]],
  ['Nage',[
    ['density','Flottabilité',0,2,.05],['drag','Résistance de l’eau',.05,10,.05],
    ['propulsion','Puissance des mouvements',0,4,.05],['current','Courant (m/s)',-3,3,.05],
  ]],
];
const transforms=new Set(['w','h','d','yaw']);

export function createWaterEditor({container,current,place,preview,remember,sync,triangles}){
  const make=(tag,name)=>{
    const element=document.createElement(tag);
    if(name)element.textContent=name;
    return element;
  };
  const add=make('button','Placer un volume d’eau');
  const test=make('button','Plonger dans l’aperçu');
  const actions=make('div');actions.className='piece-actions';actions.append(add,test);
  const body=make('div'),info=make('p');
  const presets=make('select');
  presets.append(new Option('Choisir un préréglage',''),new Option('Miroir calme','calme'),
    new Option('Rides légères','rides'),new Option('Eau agitée','agitée'));
  const presetLabel=make('label','Surface');presetLabel.append(presets);body.append(presetLabel);
  const fields=new Map();
  const ceiling=make('input');ceiling.type='checkbox';
  for(const [i,[title,settings]] of sections.entries()){
    const section=make('details');
    section.open=i<2;
    section.append(make('summary',title));
    const group=make('div');group.className='fields';
    for(const [key,label,min,max,step] of settings){
      const input=make('input');input.dataset.water=key;
      if(min===undefined)input.type='color';
      else Object.assign(input,{type:'number',min,max,step});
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
    if(i===1){
      const label=make('label',' Reflets de dalles lumineuses');label.prepend(ceiling);section.append(label);
    }
    body.append(section);
  }
  body.append(info);container.append(actions,body);
  add.onclick=place;
  test.onclick=()=>{const piece=current();if(piece?.water)test.textContent=preview(piece)?'Revenir à la vue précédente':'Plonger dans l’aperçu';};
  presets.onchange=()=>{
    const piece=current(),preset=waterPresets[presets.value];
    if(!piece?.water||!preset)return;
    remember();piece.water=normalizeWater({...piece.water,...preset});presets.value='';sync();
  };
  ceiling.onchange=()=>{
    const piece=current();if(!piece?.water)return;
    remember();piece.water.ceiling=ceiling.checked;sync();
  };
  function refresh(){
    const piece=current(),water=piece?.water;
    body.hidden=test.hidden=!water;
    if(!water)return;
    for(const [key,input] of fields)input.value=transforms.has(key)?piece[key]:water[key];
    ceiling.checked=water.ceiling;
    info.textContent=triangles()+' triangles pour cette surface. La profondeur délimite la zone de nage.';
  }
  return {refresh,resetPreview(){test.textContent='Plonger dans l’aperçu';}};
}
