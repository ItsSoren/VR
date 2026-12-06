import {generateDecor,generatorGroupLimit,generatorPresets,generatorRuleLimit,normalizeGeneratorRecipe,normalizeGeneratorZone}
  from './decor-generator.js';

const shelfKey='gorilla-decor-generators-v1';
const round=n=>Math.round(n*100)/100;
const roleLabels={module:'Module',wall:'Cloison',floor:'Sol',light:'Luminaire'};
const defaults={name:'Nouveau générateur',layout:'grid',spacing:6,gap:.8,density:1,lights:3,rules:[]};
export function createDecorGeneratorEditor(dialog,api){
  const find=id=>dialog.querySelector('#generator-'+id);
  const fields=['name','layout','spacing','gap','density','lights','seed','x','z','w','d','y'];
  let recipe,zone,active,preview=[],drag=null,mode='zone',scale,origin,request;
  let shelf=[];
  try{shelf=JSON.parse(localStorage.getItem(shelfKey)??'[]').slice(0,20).map(normalizeGeneratorRecipe);}
  catch{}
  const canvas=find('plan'),ctx=canvas.getContext('2d');
  const message=(text,error=false)=>{find('status').textContent=text;find('status').dataset.error=String(error);};

  function updateShelf(){
    find('recipes').replaceChildren(new Option('Choisir une recette',''),
      ...generatorPresets.map((entry,i)=>new Option(entry.name,'preset:'+i)),
      ...shelf.map((entry,i)=>new Option(entry.name,'saved:'+i)));
  }
  function updateGroups(){
    find('groups').replaceChildren(new Option('Nouvelle génération',''),
      ...api.groups().map(entry=>new Option(entry.recipe.name+' · '+entry.seed,entry.id)));
    find('groups').value=active??'';
    find('detach').disabled=!active;
    find('apply').textContent=active?'Régénérer le groupe':'Créer les pièces';
  }
  function updateFields(){
    for(const key of fields){
      if(key!=='seed')find(key).value=key in recipe?(key==='density'?recipe[key]*100:recipe[key]):round(zone[key]);
    }
    find('reserves').textContent=zone.reserves.length+' zone(s) à garder libre(s)';
    find('remove-reserve').disabled=!zone.reserves.length;
    find('lights').disabled=recipe.layout!=='maze';
  }
  function cell(parent,element){
    const td=document.createElement('td');td.append(element);parent.append(td);
  }
  function renderRules(){
    const table=find('rules');
    table.replaceChildren();
    recipe.rules.forEach((rule,i)=>{
      const row=document.createElement('tr');
      const label=document.createElement('span');
      label.textContent=rule.asset.name;
      cell(row,label);
      const role=document.createElement('select');
      for(const [id,title] of Object.entries(roleLabels))role.add(new Option(title,id));
      role.value=rule.role;role.setAttribute('aria-label','Rôle de '+rule.asset.name);
      role.onchange=()=>{rule.role=role.value;renderRules();refresh();};
      cell(row,role);
      const weight=document.createElement('input');
      Object.assign(weight,{type:'number',min:0,max:100,step:.1,value:rule.weight});
      weight.setAttribute('aria-label','Poids de '+rule.asset.name);
      weight.onchange=()=>{
        rule.weight=Number.isFinite(weight.valueAsNumber)?Math.min(100,Math.max(0,weight.valueAsNumber)):rule.weight;
        weight.value=rule.weight;refresh();
      };
      cell(row,weight);
      const yaws=document.createElement('select');
      yaws.add(new Option('0°','0'));yaws.add(new Option('0° / 180°','0,180'));yaws.add(new Option('Quarts de tour','0,90,180,270'));
      const orientations=rule.yaws.join(',');
      if(![...yaws.options].some(option=>option.value===orientations))yaws.add(new Option(rule.yaws.join('° / ')+'°',orientations));
      yaws.value=orientations;yaws.disabled=rule.role!=='module';
      yaws.setAttribute('aria-label','Orientations de '+rule.asset.name);
      yaws.onchange=()=>{rule.yaws=yaws.value.split(',').map(Number);refresh();};
      cell(row,yaws);
      const required=document.createElement('input');
      Object.assign(required,{type:'checkbox',checked:rule.required,disabled:rule.role!=='module'});
      required.setAttribute('aria-label','Rendre obligatoire '+rule.asset.name);
      required.onchange=()=>{rule.required=required.checked;refresh();};
      cell(row,required);
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='Retirer';remove.setAttribute('aria-label','Retirer '+rule.asset.name);
      remove.onclick=()=>{recipe.rules.splice(i,1);renderRules();refresh();};
      cell(row,remove);
      table.append(row);
    });
  }
  function draw(){
    const w=canvas.width,h=canvas.height;
    if(!drag||!origin){
      scale=Math.min(w/Math.max(24,zone.w*1.35),h/Math.max(24,zone.d*1.35));
      origin={x:zone.x,z:zone.z};
    }
    ctx.fillStyle='#13222b';ctx.fillRect(0,0,w,h);
    const interval=scale<5?10:scale<14?5:1;
    const project=(x,z)=>[w/2+(x-origin.x)*scale,h/2+(z-origin.z)*scale];
    ctx.strokeStyle='#263c47';ctx.beginPath();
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
    preview.forEach(item=>rect(item,item.lamp?'#f4cf67cc':'#6ba7b677',item.lamp?'#ffe899':'#90d4d6'));
    zone.reserves.forEach(item=>rect(item,'#fdac5233','#ffbb77'));
    if(drag?.end)rect(rectangle(drag.start,drag.end),'#ffffff16','#ffffff');
  }
  function inputs(){
    for(const key of fields){
      if(key==='seed')continue;
      const input=find(key),obj=key in recipe?recipe:zone;
      if(['name','layout'].includes(key))obj[key]=input.value;
      else if(Number.isFinite(input.valueAsNumber))obj[key]=input.valueAsNumber/(key==='density'?100:1);
    }
    const normalized=normalizeGeneratorRecipe(recipe);
    Object.assign(recipe,{...normalized,rules:recipe.rules});
    zone=normalizeGeneratorZone(zone);
    return {recipe:normalized,zone,seed:find('seed').value.trim().slice(0,64)};
  }
  function refresh(){
    preview=[];
    try{
      request=inputs();
      updateFields();
      if(!active&&api.groups().length>=generatorGroupLimit)throw Error('La carte contient déjà 24 groupes de génération.');
      preview=generateDecor(request,api.capacity(active));
      if(!preview.length)throw Error('Aucune pièce prévue. Vérifie les modules, leur taille et l’espacement.');
      message(preview.length+' pièce(s) prévues.'+(active?' Le groupe sélectionné sera remplacé.':''));
    }catch(error){message(error.message,true);}
    find('apply').disabled=!preview.length;
    draw();
  }
  function add(asset){
    if(!asset)return message('Sélectionne un module à ajouter.',true);
    if(recipe.rules.length>=generatorRuleLimit)return message('La recette contient déjà 24 règles.',true);
    recipe.rules.push({asset,role:'module',weight:1,yaws:[0],required:false});renderRules();refresh();
  }
  for(const key of fields)find(key).addEventListener('change',refresh);
  function loadRecipe(next){
    recipe=structuredClone(next);
    updateFields();renderRules();refresh();
  }
  find('recipes').onchange=()=>{
    const [kind,index]=find('recipes').value.split(':');
    if(kind)loadRecipe((kind==='saved'?shelf:generatorPresets)[+index]);
  };
  find('new').onclick=()=>{find('recipes').value='';loadRecipe(defaults);};
  find('groups').onchange=()=>{
    active=find('groups').value||null;
    const entry=api.groups().find(item=>item.id===active);
    if(entry){zone=structuredClone(entry.zone);find('seed').value=entry.seed;loadRecipe(entry.recipe);}
    updateGroups();refresh();
  };
  find('source-add').onclick=()=>add(api.asset(find('source').value));
  find('selection-add').onclick=()=>add(api.selection());
  find('remove-reserve').onclick=()=>{zone.reserves.pop();refresh();};
  find('seed-random').onclick=()=>{find('seed').value=String(crypto.getRandomValues(new Uint32Array(1))[0]);refresh();};
  find('save').onclick=()=>{
    try{
      const normalized=inputs().recipe;
      const next=[normalized,...shelf.filter(item=>item.name!==normalized.name)].slice(0,20);
      localStorage.setItem(shelfKey,JSON.stringify(next));shelf=next;updateShelf();find('recipes').value='saved:0';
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
      if(dialog.open)loadRecipe(normalizeGeneratorRecipe(data.recipe));
    }catch(error){if(dialog.open)message(error.message,true);}
  };
  find('apply').onclick=()=>{
    refresh();
    if(!preview.length)return;
    try{
      api.apply(active,request,preview);
      dialog.close();
    }catch(error){message(error.message,true);}
  };
  find('detach').onclick=()=>{
    if(!active)return;
    api.detach(active);dialog.close();
  };
  find('close').onclick=()=>dialog.close();
  for(const key of ['zone','reserve'])find('draw-'+key).onclick=()=>setMode(key);
  function setMode(next){
    mode=next;
    for(const key of ['zone','reserve'])find('draw-'+key).setAttribute('aria-pressed',String(key===mode));
  }
  function coordinates(event){
    const rect=canvas.getBoundingClientRect();
    return {x:origin.x+((event.clientX-rect.left)*canvas.width/rect.width-canvas.width/2)/scale,
      z:origin.z+((event.clientY-rect.top)*canvas.height/rect.height-canvas.height/2)/scale};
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
      recipe=structuredClone(entry?.recipe??generatorPresets[0]);
      find('seed').value=entry?.seed??'1';
      find('source').replaceChildren(new Option('Choisir dans la bibliothèque',''),...api.assets().map(model=>new Option(model.name,model.id)));
      find('selection-add').disabled=!api.selection();
      setMode('zone');updateShelf();updateGroups();updateFields();renderRules();
      dialog.showModal();refresh();
    },
  };
}
