const ceramic='data:image/png;base64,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';

export function poolRoom(){
  const pieces=[];
  const tile=(name,x,y,z,w,h,d,color='#e3f3f6')=>pieces.push({name,x,y,z,w,h,d,material:8,color,texture:ceramic,uvScale:.18});
  tile('Fond carrelé',0,-3.55,-29,23,.5,65,'#87bec6');
  tile('Promenade gauche',-10.7,-.08,-29,2.5,.55,65);
  tile('Promenade droite',10.7,-.08,-29,2.5,.55,65);
  tile('Quai du départ',0,-.08,2,20,.55,4.6);
  tile('Quai lointain',0,-.08,-60,20,.55,4.6);
  tile('Passerelle',0,-.046,-29,1.65,.52,60,'#edf6f9');
  for(const x of [-12.2,12.2])tile('Mur latéral',x,1.45,-29,.48,10.1,65);
  for(const z of [3.9,-61.9])tile('Mur du bassin',0,1.45,z,24,.55+9.55,.42);
  for(let i=0;i<12;i++){
    const z=1-i*5.45;
    for(const x of [-11.45,11.45]){
      tile('Pilier',x,2.7,z,.74,5.35,.9,'#d2e9ef');
    }
    if(i===3||i===8)continue; // open skylights between the ceiling runs
    tile('Voûte carrelée',0,5.55,z,24,.35,5.46,'#cbdeea');
    for(const x of [-7.5,0,7.5]){
      pieces.push({name:'Dalle lumineuse froide',x,y:5.32,z,w:1.2,h:.07,d:1.5,solid:false,
        color:'#e2faff',material:8,lamp:{power:8,range:8,color:'#cbedff'}});
    }
  }
  for(const x of [-5.05,5.05]){
    for(let step=0;step<5;step++){
      tile('Marche du bassin',x,-.23-step*.22,-1-step*.62,2.35,.45,1.35,'#a7cdd2');
    }

    pieces.push({name:'Eau du bassin',x,y:-1.78,z:-29,w:8.58,h:3,d:59.3,solid:false,
      water:{color:'#50afbb',deep:'#074057',filter:'#287e89',clarity:14,waves:.24,waveHeight:.026,
        speed:.63,reflection:.7,density:1,propulsion:1,direction:0,ceiling:true}});
  }
  return {format:'gorilla-lab-map',version:1,name:'Pool room — Bassin 04',worldSize:68,pieces,
    spawn:{x:0,y:.23,z:1.6,yaw:0},environment:{preset:0,sky:'color',skyColor:'#70baff',fog:true,
      fogColor:'#aecbda',fogNear:14,fogFar:59,sunPower:1.8,ambientPower:2.5,ambientColor:'#d9f0ff',
      groundColor:'#7199a8',sunHalo:.3,bloomThreshold:1.7}};
}
