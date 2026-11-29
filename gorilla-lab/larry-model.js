import * as T from 'three';
import {MarchingCubes} from 'three/addons/objects/MarchingCubes.js';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {sculptRig} from './sculpt-rig.js';
import {sculptJoints} from './sculpt-format.js';
import {defaultSculptClips} from './sculpt-motion.js';
import {larryTexture} from './blackwater-textures.js';

let surface,albedo;
function larrySurface(){
  const n=42,m=new MarchingCubes(n,undefined,false,false,16000);
  const ellipsoids=[[0,.68,.02,.235,.33,.166],[0,1.02,-.095,.135,.175,.139],[0,.945,-.16,.112,.096,.105],
    [0,.44,.034,.174,.15,.135]];
  for(const side of [-1,1]){
    ellipsoids.push([side*.223,.81,.015,.115,.137,.108],[side*.291,.62,.025,.086,.21,.085],
      [side*.335,.405,-.038,.074,.19,.081],[side*.36,.22,-.095,.099,.108,.099],
      [side*.105,.303,.045,.087,.18,.087],[side*.122,.14,.028,.072,.124,.076],
      [side*.122,.061,-.004,.088,.060,.109]);
  }
  const blend=(a,b)=>{const h=Math.max(.035-Math.abs(a-b),0)/.035;return Math.min(a,b)-h*h*.00875;};
  m.isolation=0;
  for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const wx=(x/n-.5)*1.42,wy=y/n*1.36-.07,wz=(z/n-.5)*.85;
    let shape=10;
    for(const [px,py,pz,rx,ry,rz] of ellipsoids){
      shape=blend(shape,(Math.hypot((wx-px)/rx,(wy-py)/ry,(wz-pz)/rz)-1)*Math.min(rx,ry,rz));
    }
    m.field[x+y*n+z*n*n]=-shape+.004*Math.sin(wx*69+wy*83)*Math.sin(wz*67+wy*31);
  }
  m.update();
  const raw=new T.BufferGeometry(),position=m.geometry.attributes.position.array.slice(0,m.count*3);
  raw.setAttribute('position',new T.BufferAttribute(position,3));
  raw.scale(.71,.68,.425).translate(0,.61,0);
  const geometry=mergeVertices(raw,.0001);
  geometry.computeVertexNormals();
  raw.dispose();m.geometry.dispose();
  return geometry;
}
export function applyLarryTexture(mesh){
  const points=mesh.geometry.attributes.position,uv=[];
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
    const front=T.MathUtils.smoothstep(-z,.035,.145)*T.MathUtils.smoothstep(y,.81,.94);
    const headU=T.MathUtils.clamp(.5+x*3.45,.02,.98);
    const headV=T.MathUtils.clamp(.66+(y-.87)*1.19,.59,.995);
    uv.push(T.MathUtils.lerp(.5+x*.91+z*.23,headU,front),
      T.MathUtils.lerp(.05+Math.min(.47,y*.45),headV,front));
  }
  mesh.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  if(larryTexture&&typeof document!=='undefined'){
    albedo??=new T.TextureLoader().load(larryTexture);
    albedo.colorSpace=T.SRGBColorSpace;
    albedo.anisotropy=8;
    const material=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
    material.map=albedo;
    material.needsUpdate=true;
  }
}
const larryPivots=()=>sculptJoints.map(([, ,p])=>[p[0]*.83,p[1]*.87,p[2]-.018]);
export function createLarryRig(){
  surface??=larrySurface();
  const rig=sculptRig({color:'#d4c6bf',pivots:larryPivots()},surface.clone());
  applyLarryTexture(rig.mesh);
  return rig;
}
export function sculptPreset(look){
  surface??=larrySurface();
  const larry=look==='larry',vigie=look==='vigie';
  const name=larry?'Big Larry':vigie?'Vigie':'Sentinelle';
  const scale=larry?[1,1,1]:vigie?[.91,1.23,1.06]:[1.29,1.13,1.24];
  return {name:name+' - copie',sculpt:{base:'sphere',
    ...(larry?{skinTexture:'larry'}:{}),
    vertices:Array.from(surface.attributes.position.array,(v,i)=>Math.round(v*scale[i%3]*1000)),
    indices:Array.from(surface.index.array),
    pivots:larryPivots().map(p=>p.map((v,i)=>v*scale[i])),
    color:larry?'#d4c6bf':vigie?'#3a493b':'#594f55',
    clips:defaultSculptClips()}};
}
