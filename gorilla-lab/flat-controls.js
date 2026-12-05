// Les gestes de déplacement et de visée utilisent deux contacts indépendants sur écran tactile.
export function createFlatControls({canvas,enabled,onLook,onAction,onMenu,onStick,tapToInteract=true}){
  const movement={x:0,z:0};
  let left=null,right=null,mouse=false,jump=false;
  function clear(){
    left=right=null;mouse=jump=false;movement.x=movement.z=0;
    onStick?.(0,0);
  }
  canvas.onpointerdown=e=>{
    if(!enabled())return;
    if(e.pointerType==='touch'){
      const bounds=canvas.getBoundingClientRect();
      if(e.clientX-bounds.left<bounds.width*.46){
        if(left)return;
        left={id:e.pointerId,x:e.clientX,y:e.clientY};
      }else{
        if(right)return;
        right={id:e.pointerId,x:e.clientX,y:e.clientY,total:0};
      }
      e.preventDefault();
    }else{
      if(e.button!==0&&e.button!==2)return;
      mouse=true;
    }
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!enabled())return;
    if(left&&e.pointerId===left.id){
      const {x,z}=touchStick(e.clientX-left.x,e.clientY-left.y,movement);
      onStick?.(x,z);
    }else if(right&&e.pointerId===right.id){
      const x=e.clientX-right.x,y=e.clientY-right.y;
      right.x=e.clientX;right.y=e.clientY;right.total+=Math.abs(x)+Math.abs(y);
      onLook(x,y,.0058);
    }else if(mouse&&e.pointerType!=='touch')onLook(e.movementX,e.movementY,.004);
  };
  function end(e,activate){
    if(left&&e.pointerId===left.id){movement.x=movement.z=0;left=null;onStick?.(0,0);}
    if(right&&e.pointerId===right.id){
      if(tapToInteract&&activate&&right.total<12&&enabled())onAction('interact');
      right=null;
    }
    if(e.pointerType!=='touch')mouse=false;
  }
  canvas.onpointerup=e=>end(e,true);
  canvas.onpointercancel=canvas.onlostpointercapture=e=>end(e,false);
  canvas.oncontextmenu=e=>e.preventDefault();
  document.querySelectorAll('[data-flat-action]').forEach(button=>{
    button.onclick=()=>{
      if(!enabled())return;
      const action=button.dataset?.flatAction;
      if(action==='jump')jump=true;
      else if(action==='menu')onMenu();
      else if(action)onAction(action);
    };
  });
  return {movement,clear,consumeJump(){const value=jump;jump=false;return value;}};
}

export function touchStick(dx,dy,out){
  const length=Math.hypot(dx,dy);
  const magnitude=Math.max(0,Math.min(1,(length-6)/46));
  out.x=length?dx/length*magnitude:0;
  out.z=length?dy/length*magnitude:0;
  return out;
}


const oneShotKeys=new Set(['KeyC','KeyE','KeyF','KeyG','KeyL','KeyT','KeyV','KeyX','Space']);

// Une action brève survit jusqu’à la prochaine image, même si la touche est déjà relâchée.
export function createKeyboardState(){
  const held=new Set(),pressed=new Set();
  return {
    held,pressed,
    down(code,repeat=false){
      if(oneShotKeys.has(code)){if(!repeat)pressed.add(code);}
      else held.add(code);
    },
    up(code){held.delete(code);},
    clear(){held.clear();pressed.clear();},
  };
}
