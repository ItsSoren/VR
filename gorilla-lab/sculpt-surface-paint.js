const cellSize=.18;
const cell=value=>Math.floor(value/cellSize);
const key=(x,y,z)=>x+','+y+','+z;

export function buildSculptPaintLayers(zones,slots){
  return zones.flatMap((zone,i)=>{
    const material=slots.get(i);
    if(material===undefined||!zone.stamps.length)return [];
    const bins=new Map();
    for(const stamp of zone.stamps){
      const [x,y,z,,,,size]=stamp,r=Math.abs(size);
      for(let a=cell(x-r);a<=cell(x+r);a++){
        for(let b=cell(y-r);b<=cell(y+r);b++){
          for(let c=cell(z-r);c<=cell(z+r);c++){
            const id=key(a,b,c);
            let list=bins.get(id);
            if(!list){list=[];bins.set(id,list);}
            list.push(stamp);
          }
        }
      }
    }
    return [{material,bins}];
  });
}

export function paintedSculptMaterial(layers,point,normal){
  const id=key(cell(point.x),cell(point.y),cell(point.z));
  for(let i=layers.length-1;i>=0;i--){
    const {bins,material}=layers[i];
    const stamps=bins.get(id);
    if(!stamps)continue;
    for(let j=stamps.length-1;j>=0;j--){
      const [x,y,z,nx,ny,nz,r]=stamps[j];
      if((point.x-x)**2+(point.y-y)**2+(point.z-z)**2>r*r||normal.x*nx+normal.y*ny+normal.z*nz<.23)continue;
      if(r>0)return material;
      break;
    }
  }
  return undefined;
}
