import {
  buildStructureAssetFromPieces,
  generateDecor,
  generatorGroupLimit,
  generatorPresets,
  generatorRuleLimit,
  normalizeGeneratorRecipe,
  normalizeGeneratorZone,
} from './decor-generator.js';

const shelfKey='gorilla-decor-generators-v1';
const round=n=>Math.round(n*100)/100;
const roleLabels={module:'Module',wall:'Cloison',floor:'Sol',light:'Luminaire'};
const primitiveTags={arch:'Arche',stairs:'Escalier',vault:'Voûte',cylinder:'Colonne',ramp:'Rampe',sphere:'Sphère',cone:'Cône',torus:'Anneau',capsule:'Capsule',box:'Bloc'};
const socketSpecs=[['N','N','Nord'],['S','S','Sud'],['E','E','Est'],['O','W','Ouest']];
const quickPrimitives={
  arch:{name:'Arche',primitive:'arch',w:4,h:4.5,d:.9,material:8,color:'#e6efef',solid:true,uvScale:.35,worldUv:true},
  stairs:{name:'Escalier',primitive:'stairs',w:3,h:2.4,d:4.2,material:9,color:'#d8d5cc',solid:true},
  vault:{name:'Voûte',primitive:'vault',w:5,h:3,d:5,material:8,color:'#dfe9e9',solid:true,uvScale:.35,worldUv:true},
  cylinder:{name:'Colonne',primitive:'cylinder',w:.9,h:4.5,d:.9,material:9,color:'#e8e3d9',solid:true},
  box:{name:'Bloc',primitive:'box',w:2.4,h:2.6,d:2.4,material:9,color:'#cbd3d7',solid:true},
};
const defaults={
  name:'Full Custom',layout:'grid',spacing:6,gap:.8,density:1,lights:0,
  complexity:5,levels:1,bend:0,elevation:0,twist:0,scaleJitter:0,posJitter:0,
  outputMode:'merged-1',rules:[],
};
const percentFields=new Set(['density','scaleJitter']);
const sliderFields=['complexity','levels','spacing','density','gap','lights','bend','elevation','twist','scaleJitter','posJitter'];
const recipeFields=['name','layout','outputMode',...sliderFields];
const zoneFields=['x','z','w','d','y'];

export function createDecorGeneratorEditor(dialog,api){
  const find=id=>dialog.querySelector('#generator-'+id);
  let recipe,zone,active,preview=[],drag=null,mode='zone',scale,origin,request,activePresetKey='',previewTimer=null;
  let shelf=[];
  try{shelf=JSON.parse(localStorage.getItem(shelfKey)??'[]').slice(0,20).map(normalizeGeneratorRecipe);}
  catch{}
  const canvas=find('plan'),ctx=canvas.getContext('2d');
  const layoutPills=[...dialog.querySelectorAll('[data-gen-layout]')];
  const outputPills=[...dialog.querySelectorAll('[data-gen-output]')];
  const primButtons=[...dialog.querySelectorAll('[data-gen-prim]')];

  const message=(text,error=false)=>{
    const el=find('status');
    el.textContent=text;
    el.dataset.error=String(error);
  };

  function cancelPendingRefresh(){
    if(previewTimer!==null){clearTimeout(previewTimer);previewTimer=null;}
  }

  function clearLivePreview(){
    cancelPendingRefresh();
    api.preview3D?.(null);
  }

  function formatBadge(key,value){
    if(key==='complexity')return String(Math.round(value));
    if(key==='levels')return String(Math.round(value));
    if(key==='spacing'||key==='gap'||key==='posJitter')return round(value)+' m';
    if(key==='density'||key==='scaleJitter')return Math.round(value)+'%';
    if(key==='lights')return value<=0?'Off':'1/'+Math.round(value);
    if(key==='bend'||key==='twist')return Math.round(value)+'°';
    if(key==='elevation')return (value>0?'+':'')+round(value)+' m';
    return String(round(value));
  }

  function updateBadge(key,rawValue){
    const badge=find(key+'-val');
    if(badge)badge.textContent=formatBadge(key,rawValue);
  }

  function updateDeformBadge(){
    const activeDeforms=Boolean(recipe.bend||recipe.elevation||recipe.twist||recipe.scaleJitter||recipe.posJitter);
    const badge=find('deforms-badge');
    if(badge)badge.hidden=!activeDeforms;
  }

  function updatePerfPill(){
    const pill=find('perf');
    if(!pill)return;
    const objects=preview.length;
    if(!objects){
      pill.textContent='0 élément → 0 objet · ~0 appel GPU';
      pill.dataset.level='good';
      return;
    }
    const merged=recipe.outputMode&&recipe.outputMode!=='separate';
    const rawElements=merged
      ?Math.max(objects,preview.reduce((sum,piece)=>sum+(piece.sourceCount??piece.model?.parts?.length??1),0))
      :objects;
    const elWord=rawElements>1?'éléments':'élément';
    const objWord=objects>1?'objets':'objet';
    const callWord=objects>1?'appels':'appel';
    pill.textContent=`${rawElements} ${elWord} → ${objects} ${objWord} · ~${objects} ${callWord} GPU`;
    pill.dataset.level=objects<=12?'good':objects<=60?'warn':'heavy';
  }

  function syncSelectionButtons(){
    const single=api.selection?.()??null;
    const groupPieces=api.selectionGroupPieces?.()??(single?[single]:[]);
    const singleBtn=find('selection-add');
    const groupBtn=find('selection-group-add');
    if(singleBtn)singleBtn.disabled=!single;
    if(groupBtn){
      groupBtn.disabled=!groupPieces.length;
      groupBtn.textContent=groupPieces.length
        ?`+ Sélection (${groupPieces.length}) → 1 module`
        :'+ Sélection → 1 module';
    }
  }

  function updatePresetPills(){
    const container=find('preset-pills');
    if(!container)return;
    container.replaceChildren();
    const entries=[
      ...generatorPresets.map((entry,i)=>({key:'preset:'+i,label:entry.name,entry})),
      ...shelf.map((entry,i)=>({key:'saved:'+i,label:'★ '+entry.name,entry})),
    ];
    for(const item of entries){
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='gen-pill';
      btn.textContent=item.label;
      btn.title=item.entry.name;
      btn.setAttribute('aria-pressed',String(activePresetKey===item.key));
      btn.onclick=()=>{
        activePresetKey=item.key;
        find('recipes').value=item.key;
        loadRecipe(item.entry,true);
      };
      container.append(btn);
    }
  }

  function updateShelf(){
    find('recipes').replaceChildren(new Option('Choisir une recette',''),
      ...generatorPresets.map((entry,i)=>new Option(entry.name,'preset:'+i)),
      ...shelf.map((entry,i)=>new Option('★ '+entry.name,'saved:'+i)));
    if(activePresetKey)find('recipes').value=activePresetKey;
    updatePresetPills();
  }

  function updateGroups(){
    find('groups').replaceChildren(new Option('Nouvelle génération',''),
      ...api.groups().map(entry=>new Option(entry.recipe.name+' · '+entry.seed,entry.id)));
    find('groups').value=active??'';
    find('detach').disabled=!active;
    find('apply').textContent=active?'Régénérer le groupe':'Créer dans la carte';
  }

  function setSliderValue(input,value){
    if(input.type==='range'){
      const max=Number(input.max);
      if(Number.isFinite(max)&&value>max)input.max=String(Math.ceil(value));
      const min=Number(input.min);
      if(Number.isFinite(min)&&value<min)input.min=String(Math.floor(value));
    }
    input.value=String(round(value));
  }

  function updateFields(){
    for(const key of recipeFields){
      const input=find(key);
      if(!input)continue;
      const val=recipe[key];
      const displayVal=percentFields.has(key)?val*100:val;
      if(input.type==='range')setSliderValue(input,displayVal);
      else input.value=typeof displayVal==='number'?String(round(displayVal)):displayVal;
      if(sliderFields.includes(key))updateBadge(key,displayVal);
    }
    for(const key of zoneFields){
      const input=find(key);
      if(input)input.value=String(round(zone[key]));
    }
    for(const btn of layoutPills)btn.setAttribute('aria-pressed',String(btn.dataset.genLayout===recipe.layout));
    for(const btn of outputPills)btn.setAttribute('aria-pressed',String(btn.dataset.genOutput===(recipe.outputMode??'separate')));
    find('reserves').textContent=zone.reserves.length+' zone(s) à garder libre(s)';
    find('remove-reserve').disabled=!zone.reserves.length;
    const lightsEnabled=recipe.layout==='maze'||recipe.layout==='jigsaw';
    find('lights').disabled=!lightsEnabled;
    const lightsWrap=find('lights-wrap');
    if(lightsWrap)lightsWrap.style.opacity=lightsEnabled?'1':'.45';
    updateDeformBadge();
    updatePresetPills();
  }

  function assetTag(asset){
    if(asset.model)return 'Modèle ('+(asset.model.parts?.length??1)+')';
    return primitiveTags[asset.primitive??'box']??'Bloc';
  }

  function renderRules(){
    const list=find('rules');
    list.replaceChildren();
    if(!recipe.rules.length){
      const empty=document.createElement('div');
      empty.className='gen-rules-empty';
      empty.textContent='Recette vide. Ajoute une primitive (+ Arche, Escalier, Voûte…), un modèle Foundry, ou convertis ta sélection 3D en 1 module répétable.';
      list.append(empty);
      return;
    }
    const isJigsaw=recipe.layout==='jigsaw';
    recipe.rules.forEach((rule,i)=>{
      const card=document.createElement('div');
      card.className='gen-rule-card';

      const head=document.createElement('div');
      head.className='gen-rule-head';
      const title=document.createElement('span');
      title.className='gen-rule-name';
      title.textContent=rule.asset.name;
      title.title=rule.asset.name;
      const tag=document.createElement('span');
      tag.className='gen-rule-tag';
      tag.textContent=assetTag(rule.asset);
      const remove=document.createElement('button');
      remove.type='button';
      remove.className='gen-rule-del';
      remove.textContent='×';
      remove.title='Retirer '+rule.asset.name;
      remove.setAttribute('aria-label','Retirer '+rule.asset.name);
      remove.onclick=()=>{recipe.rules.splice(i,1);renderRules();refresh();};
      head.append(title,tag,remove);

      const grid=document.createElement('div');
      grid.className='gen-rule-grid';

      const roleWrap=document.createElement('label');
      roleWrap.textContent='Rôle';
      const role=document.createElement('select');
      for(const [id,label] of Object.entries(roleLabels))role.add(new Option(label,id));
      role.value=rule.role;
      role.setAttribute('aria-label','Rôle de '+rule.asset.name);
      role.onchange=()=>{rule.role=role.value;renderRules();refresh();};
      roleWrap.append(role);

      const weightWrap=document.createElement('label');
      weightWrap.textContent='Poids';
      const weight=document.createElement('input');
      Object.assign(weight,{type:'number',min:0,max:100,step:.1,value:rule.weight});
      weight.setAttribute('aria-label','Poids de '+rule.asset.name);
      weight.onchange=()=>{
        rule.weight=Number.isFinite(weight.valueAsNumber)?Math.min(100,Math.max(0,weight.valueAsNumber)):rule.weight;
        weight.value=rule.weight;refresh();
      };
      weightWrap.append(weight);

      const yawsWrap=document.createElement('label');
      yawsWrap.textContent='Angle';
      const yaws=document.createElement('select');
      yaws.add(new Option('0°','0'));
      yaws.add(new Option('0° / 180°','0,180'));
      yaws.add(new Option('Quarts de tour','0,90,180,270'));
      const orientations=(rule.yaws??[0]).join(',');
      if(![...yaws.options].some(option=>option.value===orientations))yaws.add(new Option((rule.yaws??[0]).join('° / ')+'°',orientations));
      yaws.value=orientations;
      yaws.disabled=rule.role!=='module';
      yaws.setAttribute('aria-label','Orientations de '+rule.asset.name);
      yaws.onchange=()=>{rule.yaws=yaws.value.split(',').map(Number);refresh();};
      yawsWrap.append(yaws);

      const reqWrap=document.createElement('label');
      reqWrap.className='gen-inline-check';
      reqWrap.title='Rendre obligatoire';
      const required=document.createElement('input');
      Object.assign(required,{type:'checkbox',checked:Boolean(rule.required),disabled:rule.role!=='module'});
      required.setAttribute('aria-label','Rendre obligatoire '+rule.asset.name);
      required.onchange=()=>{rule.required=required.checked;refresh();};
      reqWrap.append(required,document.createTextNode('Oblig.'));

      grid.append(roleWrap,weightWrap,yawsWrap,reqWrap);
      card.append(head,grid);

      if(isJigsaw&&rule.role==='module'){
        const socketsRow=document.createElement('div');
        socketsRow.className='gen-sockets';
        const lbl=document.createElement('span');
        lbl.className='gen-sockets-label';
        lbl.textContent='Connecteurs Jigsaw';
        socketsRow.append(lbl);
        const fallbackSockets=['arch','vault'].includes(rule.asset.primitive)?['N','S']:['N','E','S','W'];
        const currentSockets=new Set(Array.isArray(rule.sockets)?rule.sockets:fallbackSockets);
        for(const [label,dir,full] of socketSpecs){
          const btn=document.createElement('button');
          btn.type='button';
          btn.className='gen-socket-btn';
          btn.textContent=label;
          btn.title='Connecteur '+full;
          btn.setAttribute('aria-pressed',String(currentSockets.has(dir)));
          btn.onclick=()=>{
            const next=new Set(Array.isArray(rule.sockets)?rule.sockets:fallbackSockets);
            if(next.has(dir))next.delete(dir);else next.add(dir);
            rule.sockets=['N','E','S','W'].filter(code=>next.has(code));
            renderRules();
            refresh();
          };
          socketsRow.append(btn);
        }
        card.append(socketsRow);
      }

      list.append(card);
    });
  }

  function draw(){
    const w=canvas.width,h=canvas.height;
    if(!drag||!origin){
      scale=Math.min(w/Math.max(24,zone.w*1.35),h/Math.max(24,zone.d*1.35));
      origin={x:zone.x,z:zone.z};
    }
    ctx.fillStyle='#0e1a22';ctx.fillRect(0,0,w,h);
    const interval=scale<5?10:scale<14?5:1;
    const project=(x,z)=>[w/2+(x-origin.x)*scale,h/2+(z-origin.z)*scale];
    ctx.strokeStyle='#1f3440';ctx.beginPath();
    for(let i=Math.ceil((origin.x-w/(2*scale))/interval)*interval;i<=origin.x+w/(2*scale);i+=interval){
      const [x]=project(i,0);ctx.moveTo(x,0);ctx.lineTo(x,h);
    }
    for(let i=Math.ceil((origin.z-h/(2*scale))/interval)*interval;i<=origin.z+h/(2*scale);i+=interval){
      const [,y]=project(0,i);ctx.moveTo(0,y);ctx.lineTo(w,y);
    }
    ctx.stroke();
    function rect(item,fill,stroke){
      const [x,y]=project(item.x,item.z);
      ctx.save();ctx.translate(x,y);ctx.rotate(-(item.yaw||0)*Math.PI/180);
      ctx.fillStyle=fill;ctx.strokeStyle=stroke;
      const a=item.w*scale,b=item.d*scale;
      ctx.fillRect(-a/2,-b/2,a,b);ctx.strokeRect(-a/2,-b/2,a,b);
      ctx.restore();
    }
    api.context(active).forEach(item=>rect(item,'#81939a20','#8399a54c'));
    rect(zone,'#4e9e9b18','#8be3dc');
    preview.forEach(item=>rect(item,item.lamp?'#f4cf67cc':item.model?'#56c4d855':'#6ba7b677',item.lamp?'#ffe899':'#90e0ee'));
    zone.reserves.forEach(item=>rect(item,'#fdac5233','#ffbb77'));
    if(drag?.end)rect(rectangle(drag.start,drag.end),'#ffffff16','#ffffff');
  }

  function inputs(){
    for(const key of recipeFields){
      const input=find(key);
      if(!input)continue;
      if(key==='name'||key==='layout'||key==='outputMode')recipe[key]=input.value;
      else if(Number.isFinite(input.valueAsNumber)){
        recipe[key]=percentFields.has(key)?input.valueAsNumber/100:input.valueAsNumber;
      }
    }
    for(const key of zoneFields){
      const input=find(key);
      if(input&&Number.isFinite(input.valueAsNumber))zone[key]=input.valueAsNumber;
    }
    const normalized=normalizeGeneratorRecipe(recipe);
    Object.assign(recipe,{...normalized,rules:recipe.rules});
    zone=normalizeGeneratorZone(zone);
    return {recipe:normalized,zone,seed:find('seed').value.trim().slice(0,64)};
  }

  function refresh(){
    cancelPendingRefresh();
    preview=[];
    try{
      request=inputs();
      updateFields();
      if(!active&&api.groups().length>=generatorGroupLimit)throw Error('La carte contient déjà 24 groupes de génération.');
      if(!recipe.rules.length&&recipe.layout!=='maze')throw Error('Ajoute au moins un module ci-dessus pour générer un aperçu.');
      preview=generateDecor(request,api.capacity(active));
      if(!preview.length)throw Error('Aucune pièce prévue. Vérifie les modules, leur taille et le pas.');
      message(preview.length+' objet(s) prêt(s).'+(active?' Le groupe sélectionné sera remplacé.':' Orbite la vue 3D pour inspecter.'));
    }catch(error){
      message(error.message,true);
    }
    find('apply').disabled=!preview.length;
    updatePerfPill();
    draw();
    if(dialog.open)api.preview3D?.(preview.length?preview:null,zone);
  }

  function scheduleRefresh(){
    cancelPendingRefresh();
    previewTimer=setTimeout(()=>{
      previewTimer=null;
      if(dialog.open)refresh();
    },80);
  }

  function add(asset,extraRule={}){
    if(!asset)return message('Sélectionne un module à ajouter.',true);
    if(recipe.rules.length>=generatorRuleLimit)return message('La recette contient déjà 24 règles.',true);
    const defaultSockets=recipe.layout==='jigsaw'?['N','S','E','W']:undefined;
    recipe.rules.push({
      asset:structuredClone(asset),role:'module',weight:1,yaws:[0,90,180,270],required:false,
      ...(defaultSockets?{sockets:defaultSockets}:{}),
      ...extraRule,
    });
    renderRules();
    refresh();
  }

  for(const key of sliderFields){
    const input=find(key);
    if(!input)continue;
    input.addEventListener('input',()=>{
      if(Number.isFinite(input.valueAsNumber))updateBadge(key,input.valueAsNumber);
      scheduleRefresh();
    });
    input.addEventListener('change',refresh);
  }
  for(const key of ['name','layout','outputMode','seed',...zoneFields]){
    const input=find(key);
    if(!input)continue;
    input.addEventListener('change',()=>{
      if(key==='layout'){
        recipe.layout=input.value;
        renderRules();
      }
      refresh();
    });
    if(key==='seed'||key==='name')input.addEventListener('input',scheduleRefresh);
  }

  for(const btn of layoutPills){
    btn.onclick=()=>{
      const next=btn.dataset.genLayout;
      if(!next)return;
      find('layout').value=next;
      recipe.layout=next;
      if(next==='curve'&&!recipe.bend&&!recipe.elevation){
        recipe.bend=180;
        const deforms=find('deforms');
        if(deforms)deforms.open=true;
      }
      updateFields();
      renderRules();
      refresh();
    };
  }

  for(const btn of outputPills){
    btn.onclick=()=>{
      const next=btn.dataset.genOutput;
      if(!next)return;
      find('outputMode').value=next;
      recipe.outputMode=next;
      updateFields();
      refresh();
    };
  }

  for(const btn of primButtons){
    btn.onclick=()=>{
      const key=btn.dataset.genPrim;
      const asset=quickPrimitives[key];
      if(!asset)return;
      const sockets=key==='arch'||key==='stairs'||key==='vault'?['N','S']:['N','S','E','W'];
      add(asset,recipe.layout==='jigsaw'?{sockets}:{});
    };
  }

  find('deforms-reset').onclick=()=>{
    Object.assign(recipe,{bend:0,elevation:0,twist:0,scaleJitter:0,posJitter:0});
    updateFields();
    refresh();
  };

  function loadRecipe(next,autoOpenDeforms=false){
    recipe=structuredClone(normalizeGeneratorRecipe(next));
    if(autoOpenDeforms){
      const hasDeforms=Boolean(recipe.bend||recipe.elevation||recipe.twist||recipe.scaleJitter||recipe.posJitter);
      const deforms=find('deforms');
      if(deforms)deforms.open=hasDeforms;
    }
    updateFields();
    renderRules();
    refresh();
  }

  find('recipes').onchange=()=>{
    const val=find('recipes').value;
    activePresetKey=val;
    const [kind,index]=val.split(':');
    if(kind)loadRecipe((kind==='saved'?shelf:generatorPresets)[+index],true);
  };

  find('new').onclick=()=>{
    activePresetKey='';
    find('recipes').value='';
    loadRecipe(defaults,false);
    message('Mode Full Custom prêt : ajoute tes propres primitives, modèles Foundry ou une sélection 3D.');
  };

  find('groups').onchange=()=>{
    active=find('groups').value||null;
    activePresetKey='';
    const entry=api.groups().find(item=>item.id===active);
    if(entry){
      zone=structuredClone(entry.zone);
      find('seed').value=entry.seed;
      loadRecipe(entry.recipe,true);
    }
    updateGroups();
    refresh();
  };

  find('source-add').onclick=()=>add(api.asset(find('source').value));
  find('selection-add').onclick=()=>add(api.selection());
  find('selection-group-add').onclick=()=>{
    const pieces=api.selectionGroupPieces?.()??(api.selection()?[api.selection()]:[]);
    if(!pieces.length)return message('Sélectionne une ou plusieurs pièces dans la vue 3D.',true);
    try{
      const baseName=pieces.length===1?pieces[0].name:(pieces[0].name+' +'+ (pieces.length-1)).slice(0,36);
      const asset=buildStructureAssetFromPieces(pieces,baseName);
      if(!asset)throw Error('Impossible de convertir cette sélection en module.');
      add(asset);
      message(`Sélection (${pieces.length} pièce${pieces.length>1?'s':''}) convertie en 1 module répétable !`);
    }catch(error){
      message(error.message,true);
    }
  };

  find('remove-reserve').onclick=()=>{zone.reserves.pop();refresh();};
  find('zone-center').onclick=()=>{
    const target=api.initialZone?.();
    if(target){
      zone=normalizeGeneratorZone({...zone,x:target.x,z:target.z,y:target.y});
      updateFields();
      refresh();
    }
  };
  find('seed-random').onclick=()=>{find('seed').value=String(crypto.getRandomValues(new Uint32Array(1))[0]);refresh();};

  find('save').onclick=()=>{
    try{
      const normalized=inputs().recipe;
      const next=[normalized,...shelf.filter(item=>item.name!==normalized.name)].slice(0,20);
      localStorage.setItem(shelfKey,JSON.stringify(next));
      shelf=next;
      activePresetKey='saved:0';
      updateShelf();
      message('Recette enregistrée dans la bibliothèque.');
    }catch(error){message(error.message,true);}
  };

  find('export').onclick=()=>{
    try{
      const data={format:'gorilla-lab-generator',version:1,recipe:inputs().recipe};
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='generateur.gorilla.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
    }catch(error){message(error.message,true);}
  };

  find('import').onclick=()=>find('file').click();
  find('file').onchange=async event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    try{
      if(file.size>8_000_000)throw Error('Recette de plus de 8 Mo.');
      const data=JSON.parse(await file.text());
      if(data.format!=='gorilla-lab-generator'||data.version!==1)throw Error('Choisis un fichier de recette Gorilla Lab.');
      if(dialog.open){activePresetKey='';loadRecipe(normalizeGeneratorRecipe(data.recipe),true);}
    }catch(error){if(dialog.open)message(error.message,true);}
  };

  find('apply').onclick=()=>{
    refresh();
    if(!preview.length)return;
    try{
      clearLivePreview();
      api.apply(active,request,preview);
      dialog.close();
    }catch(error){message(error.message,true);}
  };

  find('detach').onclick=()=>{
    if(!active)return;
    clearLivePreview();
    api.detach(active);
    dialog.close();
  };

  find('close').onclick=()=>{
    clearLivePreview();
    dialog.close();
  };

  dialog.addEventListener('close',clearLivePreview);

  for(const key of ['zone','reserve'])find('draw-'+key).onclick=()=>setMode(key);
  function setMode(next){
    mode=next;
    for(const key of ['zone','reserve'])find('draw-'+key).setAttribute('aria-pressed',String(key===mode));
  }
  function coordinates(event){
    const rect=canvas.getBoundingClientRect();
    return {
      x:origin.x+((event.clientX-rect.left)*canvas.width/rect.width-canvas.width/2)/scale,
      z:origin.z+((event.clientY-rect.top)*canvas.height/rect.height-canvas.height/2)/scale,
    };
  }
  function rectangle(a,b){
    return {x:round((a.x+b.x)/2),z:round((a.z+b.z)/2),w:round(Math.abs(a.x-b.x)),d:round(Math.abs(a.z-b.z))};
  }
  canvas.onpointerdown=event=>{
    if(event.button!==0||drag)return;
    drag={id:event.pointerId,start:coordinates(event)};canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove=event=>{
    if(drag?.id!==event.pointerId)return;
    drag.end=coordinates(event);draw();
  };
  canvas.onpointerup=event=>{
    if(drag?.id!==event.pointerId)return;
    const box=rectangle(drag.start,coordinates(event));drag=null;
    if(mode==='zone'&&box.w>=2&&box.d>=2)zone={...zone,...box};
    if(mode==='reserve'&&box.w>=.1&&box.d>=.1&&zone.reserves.length<12)zone.reserves.push(box);
    zone=normalizeGeneratorZone(zone);updateFields();refresh();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(drag){drag=null;draw();}};

  return {
    open(){
      active=api.selectionGroup();
      const entry=api.groups().find(group=>group.id===active);
      zone=normalizeGeneratorZone(entry?.zone??api.initialZone());
      activePresetKey=entry?'':'preset:0';
      recipe=structuredClone(normalizeGeneratorRecipe(entry?.recipe??generatorPresets[0]));
      find('seed').value=entry?.seed??'1';
      find('source').replaceChildren(
        new Option('Modèle Foundry…',''),
        ...api.assets().map(model=>new Option(model.name,model.id))
      );
      syncSelectionButtons();
      setMode('zone');
      updateShelf();
      updateGroups();
      updateFields();
      renderRules();
      const deforms=find('deforms');
      if(deforms)deforms.open=Boolean(recipe.bend||recipe.elevation||recipe.twist||recipe.scaleJitter||recipe.posJitter);
      if(!dialog.open)dialog.show();
      refresh();
    },
    syncSelection(){
      if(dialog.open)syncSelectionButtons();
    },
    close(){
      clearLivePreview();
      if(dialog.open)dialog.close();
    },
  };
}
