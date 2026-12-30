import * as T from 'three';

const clamp=(v,lo,hi,f)=>Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):f;
export function plainBlock(p){
  return p && (!p.primitive||p.primitive==='box')&&!p.model&&!p.water&&!p.terrain&&!p.lamp&&!p.sceneryId&&!p.worldLink&&!p.flight&&!p.excavation;
}
export function normalizeStage(p){
  if(!plainBlock(p))return {};
  if(p.solid===false){
    const text=typeof p.caption?.text==='string'?p.caption.text.trim().slice(0,120):'';
    return text?{caption:{text,duration:clamp(p.caption.duration,1,30,4),phase:p.caption.phase==='exit'?'exit':'enter',once:p.caption.once===true}}:{};
  }
  if(!p.shuttle||p.pitch||p.roll)return {};
  const {x,y,z,seconds,pause}=p.shuttle;
  const v=[x,y,z].map(n=>clamp(n,-100,100,0)),distance=Math.hypot(...v);
  if(distance<.01)return {};
  // Limit peak speed to 3 m/s, including diagonal routes.
  return {shuttle:{x:v[0],y:v[1],z:v[2],seconds:Math.max(distance*Math.PI/6,clamp(seconds,1,180,5)),pause:clamp(pause,0,60,1)}};
}
export function fraction(t,{seconds,pause}){
  const half=seconds+pause,cycle=t%(half*2);
  const a=Math.max(0,(cycle%half-pause)/seconds);
  return .5-.5*Math.cos(Math.PI*(cycle<half?a:1-a));
}
export function advancePlatform(row,t){
  const {piece,collider}=row,{shuttle:s}=piece;
  const f=fraction(t,s),pos=collider.position;
  collider.travel.copy(pos).negate();
  pos.set(piece.x+s.x*f,piece.y+s.y*f,piece.z+s.z*f);
  collider.travel.add(pos);
}
export function carry(surface,rig,previousHead,hands){
  const offset=surface?.travel;
  if(!offset||offset.lengthSq()>.25)return false;
  rig.position.add(offset);previousHead.add(offset);
  for(const state of hands){
    if(!state.tracked)continue;
    state.previousTarget.add(offset);
    if(!state.hand.surface||state.hand.surface===surface)state.previousPalm.add(offset);
  }
  return true;
}
export function createCaption(camera){
  const canvas=document.createElement('canvas');canvas.width=1152;canvas.height=256;
  const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
  const panel=new T.Mesh(new T.PlaneGeometry(1.08,.24),new T.MeshBasicMaterial({
    map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false,fog:false
  }));
  panel.visible=false;panel.renderOrder=9900;panel.frustumCulled=false;
  panel.position.set(0,-.32,-1.55);camera.add(panel);
  return {panel,write(value){
    const str=String(value).replace(/\s+/g,' ').trim().slice(0,120);
    ctx.clearRect(0,0,1152,256);ctx.fillStyle='rgba(6,14,18,.91)';ctx.fillRect(0,0,1152,256);
    ctx.fillStyle='#ffba6a';ctx.fillRect(0,0,9,256);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff9e6';
    ctx.font='bold 43px monospace';
    const lines=[];
    let remaining=str;
    while(remaining){
      let end=remaining.length>40?remaining.lastIndexOf(' ',40):remaining.length;
      if(end<25&&remaining.length>40)end=40;
      lines.push(remaining.slice(0,end));remaining=remaining.slice(end).trimStart();
    }
    lines.forEach((s,i)=>ctx.fillText(s.trim(),576,128+52*(i-(lines.length-1)/2),1072));
    texture.needsUpdate=true;
  }};
}
export function signalCourse(){
  const block=(name,x,y,z,w,h,d,color,extra={})=>({name,x,y,z,w,h,d,color,material:9,solid:true,...extra});
  const message=(name,z,text)=>block(name,0,1.3,z,5,3,2,'#58d8ca',{solid:false,caption:{text,duration:5,once:true}});
  return {format:'gorilla-lab-map',version:1,name:'SIGNAL 03 • Quai de nuit',
    environment:{preset:2,sky:'color',skyColor:'#091516',fog:true,fogColor:'#102426',fogNear:5,fogFar:23,
      ambientColor:'#a0c6c6',ambientPower:1.05,groundColor:'#485053',sunPower:.55},
    spawn:{x:0,y:.06,z:4,yaw:0},
    pieces:[
      block('Quai 01',0,-.25,5,8,.5,6,'#515961'),
      block('Navette',0,-.2,0,3.8,.4,4,'#e69742',{shuttle:{x:0,y:1,z:-8,seconds:6,pause:4}}),
      block('Quai 02',0,.75,-16,8,.5,12,'#515961'),
      block('Grille de récupération',0,-2.25,-6,9,.5,12,'#24292e'),
      ...[-1,1].map(side=>block('Paroi',side*4.1,1,-7,.2,7,30,'#313e42')),
      block('Fond',0,1,-22,8,7,.2,'#25272a'),
      message('Consigne',4,'QUAI 01   /   Montez sur la navette orange.'),
      message('Avertissement',-11,'NE LE QUITTEZ PAS DES YEUX.'),
      block('Retour au quai',-3,-1,-2,1.65,2,8,'#73787c',{primitive:'stairs',yaw:180}),
      block('Plafond',0,4.65,-7,8.4,.3,30,'#384444'),
      ...[4,0,-5,-11,-16,-20].flatMap((z,i)=>{
        const color=i===4?'#ff7754':'#c6fff0';
        return [
          block('Traverse',0,4.32,z,8,.35,.32,'#25272a'),
          block('Tube de sécurité',0,4.06,z,2.1,.10,.15,color,{material:4,solid:false,lamp:{color,power:65,range:8,permanent:true}}),
          ...[-1,1].map(side=>block('Poteau',side*3.86,1,z,.28,6.3,.32,'#464848'))
        ];
      }),
    ],entities:[{name:'Le témoin',look:'sentinelle',x:0,y:1,z:-18,yaw:180,speed:1.55,sight:10,freezeGaze:true,leash:7,hearing:0,route:[]}]};
}
