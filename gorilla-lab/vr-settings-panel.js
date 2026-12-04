export function panelButtonAt(items,x,y){
  return items.find(item=>x>=item.x&&x<item.x+item.w&&y>=item.y&&y<item.y+item.h);
}

export function drawQuickSettings(ctx,item,state,actions){
  const {travel,speed,stepVolume,turnWithPanel,quality,preset,hint}=state;
  ctx.fillStyle='#f0f8f2';
  ctx.font='bold 30px system-ui';
  ctx.fillText('Réglages rapides',25,154);
  ctx.fillStyle='#a5c3c0';
  ctx.font='18px system-ui';
  ctx.fillText('Mode de déplacement',25,190);
  const card=(x,y,w,h)=>{
    ctx.fillStyle='#1b303a';
    ctx.fillRect(x,y,w,h);
  };
  card(25,201,588,64);
  for(const [index,name] of ['Appuis Gorilla','Joystick','Téléportation'].entries()){
    item(32+index*193,208,186,50,name,()=>actions.travel(index+1),travel===index+1?'#356f5f':'#294856');
  }
  function control(x,y,title,value,down,up){
    card(x,y,286,99);
    ctx.fillStyle='#f0f8f2';
    ctx.font='bold 19px system-ui';
    ctx.fillText(title,x+13,y+29,258);
    item(x+12,y+43,52,44,'−',down);
    item(x+222,y+43,52,44,'+',up);
    ctx.font='bold 18px system-ui';
    ctx.textAlign='center';
    ctx.fillStyle='#d5f7ea';
    ctx.fillText(value,x+143,y+71,147);
    ctx.textAlign='left';
  }
  control(25,279,'Vitesse du joystick',speed,()=>actions.speed(-1),()=>actions.speed(1));
  control(327,279,'Volume des appuis',stepVolume,()=>actions.volume(-1),()=>actions.volume(1));
  control(25,394,'Préréglage graphique',preset,()=>actions.preset(-1),()=>actions.preset(1));
  card(327,394,286,99);
  ctx.fillStyle='#f0f8f2';
  ctx.font='bold 19px system-ui';
  ctx.fillText('Rotation dans le panneau',340,423,257);
  item(340,437,260,44,turnWithPanel?'Autorisée':'Bloquée',actions.turn,turnWithPanel?'#356f5f':'#294856');
  ctx.fillStyle='#a5c3c0';
  ctx.font='18px system-ui';
  ctx.fillText(hint||quality,25,530,588);
  item(25,565,282,58,'Recentrer',actions.recenter);
  item(326,565,287,58,'Reprendre',actions.close,'#356f5f');
}
