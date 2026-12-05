export function createMobileGame({enabled,settingsPanel,openSettings,stopInput}){
  if(!enabled)return null;
  const node=id=>document.getElementById(id);
  const start=node('mobile-start'),play=node('mobile-play'),mapName=node('mobile-map-name');
  const bar=node('mobile-bar'),performance=node('mobile-performance'),stick=node('mobile-stick');
  const kit=node('mobile-kit'),kitToggle=node('mobile-kit-toggle');
  const action=node('touch-interact'),jump=node('touch-jump'),dive=node('touch-dive'),fire=node('touch-fire');
  const [lamp,tool,mode,weapon]=['lamp','tool','mode','weapon'].map(key=>kit.querySelector('[data-flat-action="'+key+'"]'));
  const camera=kit.querySelector('[data-flat-action="camera"]');
  const mine=kit.querySelector('[data-flat-action="mine"]');
  const playerTools=Array.from(kit.querySelectorAll('button')).filter(button=>button!==camera&&button!==mode&&button!==mine);
  let started=false,firstFrame=false,ascending=false,diving=false,nextUpdate=0;
  document.body.classList.add('mobile-game','mobile-blocked');
  settingsPanel.hidden=true;openSettings.hidden=true;
  openSettings.textContent='Réglages';
  start.hidden=false;bar.hidden=false;

  function showKit(show){
    kit.hidden=!show;kitToggle.setAttribute('aria-expanded',String(show));
  }
  function synchronize(){
    const showStart=!started&&settingsPanel.hidden;
    start.hidden=!showStart;
    document.body.classList.toggle('mobile-blocked',showStart||!settingsPanel.hidden);
    openSettings.hidden=!started||!settingsPanel.hidden;
    if(showStart||!settingsPanel.hidden){
      showKit(false);clear();
    }
  }
  function clear(){ascending=diving=false;stopInput();}
  play.onclick=()=>{
    started=true;synchronize();node('game').focus({preventScroll:true});
  };
  node('mobile-start-settings').onclick=()=>{settingsPanel.hidden=false;synchronize();node('close-settings').focus({preventScroll:true});};
  kitToggle.onclick=()=>showKit(kit.hidden);
  for(const [button,hold] of [[jump,value=>{ascending=value;}],[dive,value=>{diving=value;}]]) {
    button.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='touch'||!started||!settingsPanel.hidden)return;
      button.setPointerCapture(event.pointerId);hold(true);
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>hold(false));
  }
  function stickMoved(x,z){
    stick.style.setProperty('--stick-x',(x*31).toFixed(1)+'px');
    stick.style.setProperty('--stick-y',(z*31).toFixed(1)+'px');
  }
  function update({time, name, fps, quality, auto, swimming, holding, driving, torch, hasTool, toolMode, hasWeapon, spectating,canMine}){
    if(time<nextUpdate)return;
    nextUpdate=time+85;
    if(!firstFrame){
      firstFrame=true;play.disabled=false;
    }
    write(mapName,name||'Arène Gorilla Lab');
    write(performance,fps?fps+' FPS · '+(auto?'Auto ':'Q ')+quality:'Mesure FPS…');
    write(action,driving?'Descendre':hasTool?'Utiliser':holding?'Lâcher':'Interagir');
    write(jump,swimming?'Remonter':'Sauter');
    action.hidden=jump.hidden=spectating;
    dive.hidden=!swimming||spectating;fire.hidden=!hasWeapon||spectating;
    document.body.classList.toggle('mobile-secondary',!dive.hidden||!fire.hidden);
    for(const button of playerTools)button.hidden=spectating;
    camera.hidden=!spectating;
    mode.hidden=!hasTool||spectating;
    mine.hidden=!canMine||hasTool||hasWeapon||spectating;
    if(hasTool)write(mode,toolMode);
    pressed(lamp,torch);pressed(tool,hasTool);pressed(weapon,hasWeapon);
    if(!swimming)diving=false;
  }
  return {synchronize,clear,stickMoved,update,get playing(){return started&&settingsPanel.hidden;},get ascending(){return ascending;},get diving(){return diving;}};
}

function write(node,text){if(node.textContent!==text)node.textContent=text;}
function pressed(node,value){const state=String(value);if(node.getAttribute('aria-pressed')!==state)node.setAttribute('aria-pressed',state);}
