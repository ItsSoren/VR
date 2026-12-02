import {Vector3,Color} from 'three';

const cellSize=.18;
const cell=value=>Math.floor(value/cellSize);
const key=(x,y,z)=>x+','+y+','+z;
const stampBins=new WeakMap();

export function sculptBrushAxes(normal,angle,u,v){
  u.set(0,Math.abs(normal.y)<.95?1:0,Math.abs(normal.y)<.95?0:1).cross(normal).normalize();
  u.applyAxisAngle(normal,angle*Math.PI/180);
  v.crossVectors(normal,u);
}

export function buildSculptPaintLayers(zones,slots){
  return zones.flatMap((zone,i)=>{
    const material=slots.get(i);
    if(material===undefined||!zone.stamps.length)return [];
    // Paint strokes append immutable stamps. Reuse earlier spatial bins during a stroke and a sculpt.
    const stamps=zone.stamps;
    let cached=stampBins.get(stamps);
    if(!cached||cached.count>stamps.length||stamps[cached.count-1]!==cached.last){
      cached={bins:new Map(),count:0,last:undefined};
      stampBins.set(stamps,cached);
    }
    const {bins}=cached;
    for(let i=cached.count;i<stamps.length;i++){
      const stamp=stamps[i];
      const [x,y,z,nx,ny,nz,size,shape=0,hardness=1,opacity=1,angle=0,blend=0,rgb]=stamp;
      const radius=Math.abs(size),normal=new Vector3(nx,ny,nz).normalize();
      const u=new Vector3(),v=new Vector3();
      sculptBrushAxes(normal,angle,u,v);
      const event={x,y,z,radius,normal,u,v,shape,hardness,opacity,erase:size<0,blend,color:rgb===undefined?null:new Color(rgb)};
      const extent=shape===2?radius*Math.SQRT2:radius;
      for(let a=cell(x-extent);a<=cell(x+extent);a++){
        for(let b=cell(y-extent);b<=cell(y+extent);b++){
          for(let c=cell(z-extent);c<=cell(z+extent);c++){
            const id=key(a,b,c);
            let list=bins.get(id);
            if(!list){list=[];bins.set(id,list);}
            list.push(event);
          }
        }
      }
    }
    cached.count=stamps.length;cached.last=stamps.at(-1);
    return [{index:i,material,bins}];
  });
}

function paintStrength(event,point,normal){
  const dx=point.x-event.x,dy=point.y-event.y,dz=point.z-event.z;
  const {u,v,normal:n,radius,shape,hardness,opacity}=event;
  if(n.dot(normal)<.23)return 0;
  const h=Math.abs(dx*u.x+dy*u.y+dz*u.z)/radius;
  const k=Math.abs(dx*v.x+dy*v.y+dz*v.z)/radius;
  const depth=(dx*n.x+dy*n.y+dz*n.z)/radius;
  const planar=shape===2?Math.max(h,k):shape===3?h+k:Math.hypot(h,shape===1?k*2:k);
  const distance=Math.hypot(planar,depth);
  if(distance>1)return 0;
  const t=distance<=hardness?1:(1-distance)/(1-hardness);
  return opacity*t*t*(3-2*t);
}

function coverage(stamps,point,normal){
  let value=0;
  for(const event of stamps??[]){
    const target=event.blend?.5:event.erase?0:1;
    value+=(target-value)*paintStrength(event,point,normal);
  }
  return value;
}

export function sampleSculptColor(layer,point,normal,target,offset){
  const stamps=layer.bins.get(key(cell(point.x),cell(point.y),cell(point.z)));
  for(const event of stamps??[]){
    const strength=paintStrength(event,point,normal);
    if(!strength)continue;
    const add=event.erase?0:strength;
    target[offset]=(1-strength)*target[offset]+event.color.r*add;
    target[offset+1]=(1-strength)*target[offset+1]+event.color.g*add;
    target[offset+2]=(1-strength)*target[offset+2]+event.color.b*add;
    target[offset+3]=(1-strength)*target[offset+3]+add;
  }
}

export function sampleSculptPaint(layers,point,normal,target,offset){
  const id=key(cell(point.x),cell(point.y),cell(point.z));
  for(const {index,bins} of layers)target[offset+index]=coverage(bins.get(id),point,normal);
}

export function paintedSculptMaterial(layers,point,normal){
  const id=key(cell(point.x),cell(point.y),cell(point.z));
  for(let i=layers.length-1;i>=0;i--){
    const {bins,material}=layers[i];
    if(coverage(bins.get(id),point,normal)>=.5)return material;
  }
}
