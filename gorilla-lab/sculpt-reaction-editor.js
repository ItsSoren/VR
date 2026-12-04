import {maxReactions,maxReactionActions,reactionActions,reactionDirections,reactionSlotOptions,reactionTypes,
  normalizeSculptReactions} from './sculpt-reactions.js';

export function createSculptReactionEditor(container,{data,edit,preview}){
  let selected=0,model;
  const make=(tag,text)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    return node;
  };
  function button(parent,text,click){
    const node=make('button',text);
    node.type='button';node.onclick=click;parent.append(node);
    return node;
  }
  function field(parent,label,input,change){
    const row=make('label',label);
    row.append(input);parent.append(row);
    input.onchange=change;
    return input;
  }
  function select(parent,label,options,value,change){
    const node=make('select');
    node.replaceChildren(...options.map(([key,name])=>new Option(name,key)));
    node.value=String(value);
    return field(parent,label,node,()=>change(node.value));
  }
  function input(parent,label,value,change,range,maxLength=40){
    const node=make('input');
    if(range){
      node.type='number';[node.min,node.max,node.step]=range;
    }else node.maxLength=maxLength;
    node.value=value;
    return field(parent,label,node,()=>{
      if(!range||Number.isFinite(node.valueAsNumber))change(range?node.valueAsNumber:node.value);
    });
  }
  function commit(change){
    const sculpt=data(),rules=sculpt.reactions??=[];
    change(rules);
    sculpt.reactions=normalizeSculptReactions(rules,sculpt);
    edit();refresh();
  }
  function refresh(){
    const sculpt=data();
    if(sculpt!==model){selected=0;model=sculpt;}
    const rules=sculpt.reactions??[];
    selected=Math.max(0,Math.min(selected,rules.length-1));
    const rule=rules[selected],heading=make('div');
    heading.className='entity-actions';
    container.replaceChildren(heading);
    button(heading,'Ajouter un déclencheur',()=>commit(list=>{
      list.push({type:'proximity',actions:[{type:'animation',slot:3}]});selected=list.length-1;
    })).disabled=rules.length>=maxReactions;
    if(!rule)return;
    const choices=rules.map(({name},i)=>[i,name]);
    select(container,'Déclencheur',choices,selected,value=>{selected=Number(value);refresh();});
    const remove=button(heading,'Supprimer',()=>commit(list=>list.splice(selected,1)));
    remove.title='Supprimer le déclencheur sélectionné';
    button(heading,'Tester la séquence',()=>preview(rule));
    const set=(key,value)=>commit(list=>{list[selected][key]=value;});
    input(container,'Nom',rule.name,value=>set('name',value));
    select(container,'Événement',Object.entries(reactionTypes),rule.type,value=>set('type',value));
    if(rule.type!=='signal')select(container,'Côté d’approche',Object.entries(reactionDirections),rule.direction,value=>set('direction',value));
    input(container,'Délai avant réarmement (s)',rule.cooldown,value=>set('cooldown',value),[.05,60,.05]);
    if(rule.type==='signal'){
      input(container,'Canal écouté',rule.channel,value=>set('channel',value));
    }else if(rule.type==='contact'){
      const volumes=[[-1,'Tous les volumes actifs'],...(sculpt.contacts??[]).map(({name},i)=>[i,name])];
      select(container,'Volume de contact',volumes,rule.contact,value=>set('contact',Number(value)));
    }else{
      input(container,'Rayon (m)',rule.radius,value=>set('radius',value),[.05,30,.05]);
      input(container,'Hauteur (m)',rule.height,value=>set('height',value),[.1,20,.1]);
      for(const [axis,label] of ['X','Y','Z'].entries())input(container,'Centre '+label+' (m)',rule.center[axis],
        value=>commit(list=>{list[selected].center[axis]=value;}),[-20,20,.05]);
    }
    if(rule.type==='use')container.append(make('p','Visez le centre de la zone avec la touche E ou la gâchette VR.'));
    for(const [i,action] of rule.actions.entries()){
      const section=make('fieldset');
      section.append(make('legend',reactionActions[action.type]));container.append(section);
      const change=(key,value)=>commit(list=>{list[selected].actions[i][key]=value;});
      input(section,'Début après le déclenchement (s)',action.at,value=>change('at',value),[0,20,.05]);
      if(action.type!=='push')input(section,'Durée (s)',action.duration,value=>change('duration',value),[.05,20,.05]);
      if(action.type==='animation')select(section,'Animation',reactionSlotOptions(sculpt),action.slot,value=>change('slot',Number(value)));
      if(action.type==='scream'){
        select(section,'Son',[['scream','Cri'],['growl','Grondement']],action.sound,value=>change('sound',value));
        input(section,'Volume (%)',Math.round(action.volume*100),value=>change('volume',value/100),[0,100,5]);
      }
      if(action.type==='camera'){
        input(section,'Secousse PC (%)',Math.round(action.shake*100),value=>change('shake',value/100),[0,100,5]);
        input(section,'Vignette VR (%)',Math.round(action.vr*100),value=>change('vr',value/100),[0,100,5]);
      }
      if(action.type==='message')input(section,'Message',action.text,value=>change('text',value),null,120);
      if(action.type==='push'){
        input(section,'Recul (m/s)',action.speed,value=>change('speed',value),[0,14,.1]);
        input(section,'Soulèvement (m/s)',action.lift,value=>change('lift',value),[0,8,.1]);
      }
      button(section,'Retirer cette action',()=>commit(list=>list[selected].actions.splice(i,1)));
    }
    if(rule.actions.length<maxReactionActions){
      select(container,'Ajouter une action',[['','Choisir…'],...Object.entries(reactionActions)],'',type=>{
        if(!type)return;
        const last=rule.actions.at(-1);
        commit(list=>list[selected].actions.push({type,at:last?Math.min(20,last.at+last.duration):0}));
      });
    }
  }
  return {refresh};
}
