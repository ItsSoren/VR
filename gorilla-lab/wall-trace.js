import {makePiece,maxObjectSize,maxWorldHeight} from './map-format.js';
import {normalizeModelPack} from './model-pack.js';
import {validateSketch} from './custom-shape.js';

export function traceWall(points,{width,height,base,repeat=1,alternate=false,limit,color='#d7dce0'}){
  if(points.length<2)return [];
  const traceId=globalThis.crypto.randomUUID().slice(0,13);
  const first=points[0],last=points.at(-1),dx=last.x-first.x,dz=last.z-first.z;
  const length=Math.hypot(dx,dz);
  if(repeat>1&&length<.01)throw Error('Écarte les deux extrémités pour répéter le tracé.');
  const path=Array.from({length:repeat},(_,copy)=>points.slice(copy?1:0).map(({x,z})=>{
    if(alternate&&copy%2){
      const offset=((x-first.x)*dz-(z-first.z)*dx)/length;
      x-=2*offset*dz/length;
      z+=2*offset*dx/length;
    }
    return {x:x+copy*dx,z:z+copy*dz};
  })).flat();
  const normals=path.slice(1).map((point,i)=>{
    const x=point.x-path[i].x,z=point.z-path[i].z,length=Math.hypot(x,z);
    if(length<.1)throw Error('Écarte les points du tracé d’au moins 10 cm.');
    return {x:-z/length,z:x/length};
  });
  const ends=path.map(({x,z},i)=>{
    const a=normals[Math.max(0,i-1)],b=normals[Math.min(i,normals.length-1)];
    const divisor=1+a.x*b.x+a.z*b.z;
    if(divisor<.2)throw Error('Ouvre davantage cet angle du tracé.');
    const m=width*.5/divisor,u=m*(a.x+b.x),v=m*(a.z+b.z);
    return [[x+u,z+v],[x-u,z-v]];
  });
  if(Math.abs(base+height) > maxWorldHeight||Math.abs(base)>maxWorldHeight)throw Error('Le tracé dépasse la hauteur de la carte.');
  return ends.slice(1).map(([left,right],i)=>{
    const [startLeft,startRight]=ends[i],outline=[startLeft,left,right,startRight];
    const xs=outline.map(([x])=>x),zs=outline.map(([,z])=>z);
    const x=(Math.min(...xs)+Math.max(...xs))*.5,z=(Math.min(...zs)+Math.max(...zs))*.5;
    const w=Math.max(...xs)-Math.min(...xs),d=Math.max(...zs)-Math.min(...zs);
    if(w>maxObjectSize||d>maxObjectSize||outline.some(([x,z])=>Math.abs(x)>limit||Math.abs(z)>limit))
      throw Error('Une section dépasse la zone de construction.');
    const profile={mode:'extrude',depth:1,bevel:0,points:outline.map(([u,v])=>[(u-x)/w,(v-z)/d])};
    const invalid=validateSketch(profile);
    if(invalid)throw Error('Réduis la largeur ou espace les points dans les angles. '+invalid);
    const name='Mur tracé '+(i+1);
    const model={id:'custom-model-wall-'+traceId+'-'+(i+1),name,kind:'structure',hitbox:{mode:'auto',shape:'convex',precision:16},
      parts:[{name:'Section',shape:'custom',profile,rotation:[90,0,0],scale:[1,1,1],color,
        uv:{projection:'metric',scale:1}}]};
    const [normalized]=normalizeModelPack({version:1,models:[model]}).models;
    return makePiece({name,x,y:base+height*.5,z,w,h:height,d,model:normalized,color,solid:true});
  });
}
