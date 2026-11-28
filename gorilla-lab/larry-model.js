import * as T from 'three';
import {MarchingCubes} from 'three/addons/objects/MarchingCubes.js';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {sculptRig} from './sculpt-rig.js';
import {sculptJoints} from './sculpt-format.js';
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
  const geometry=mergeVertices(raw,.0001),points=geometry.attributes.position,uv=[];
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
    const face=y>.875&&z<-.10&&Math.abs(x)<.133;
    uv.push(face?.5+x*3.50:.5+x*.92+z*.22,face?.68+(y-.875)*1.10:.08+Math.min(.50,y*.49));
  }
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  raw.dispose();m.geometry.dispose();
  return geometry;
}
export function createLarryRig(){
  surface??=larrySurface();
  const pivots=sculptJoints.map(([, ,p])=>[p[0]*.83,p[1]*.87,p[2]-.018]);
  const rig=sculptRig({color:'#baaaa0',pivots},surface.clone());
  if(larryTexture&&typeof document!=='undefined'){
    albedo??=new T.TextureLoader().load(larryTexture);
    albedo.colorSpace=T.SRGBColorSpace;
    rig.mesh.material.map=albedo;
  }
  return rig;
}
