import * as T from 'three';

export const waterPresets={
  calme:{waves:0,waveHeight:0,speed:.45,reflection:.34},
  rides:{waves:.35,waveHeight:.035,speed:.75,reflection:.57},
  agitée:{waves:.92,waveHeight:.17,speed:1.8,reflection:.72},
};
const number=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
const color=(value,fallback)=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)?value:fallback;
export function normalizeWater(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  return {
    color:color(raw.color,'#3693a8'),deep:color(raw.deep,'#123949'),filter:color(raw.filter,'#367d85'),
    opacity:number(raw.opacity,.1,1,.76),clarity:number(raw.clarity,1,120,16),
    waves:number(raw.waves,0,1,.35),waveHeight:number(raw.waveHeight,0,.55,.035),
    speed:number(raw.speed,0,4,.75),wavelength:number(raw.wavelength,.25,18,2),
    direction:number(raw.direction,-360,360,0),reflection:number(raw.reflection,0,1,.57),
    bend:number(raw.bend,-.85,.85,0),detail:Math.round(number(raw.detail,0,48,0)),
    density:number(raw.density,0,2,1),drag:number(raw.drag,.05,10,2.8),
    propulsion:number(raw.propulsion,0,4,1),current:number(raw.current,-3,3,0),
    ceiling:raw.ceiling===true,
  };
}

function bendAt(z,bend){return bend*(z*z*4-.5);}

export function waterVolume(piece){
  const angle=piece.yaw*Math.PI/180;
  const heading=angle+piece.water.direction*Math.PI/180;
  return {piece,config:piece.water,top:piece.y+piece.h*.5,bottom:piece.y-piece.h*.5,
    cos:Math.cos(angle),sin:Math.sin(angle),flowX:Math.sin(heading),flowZ:Math.cos(heading)};
}

export function waterAt(volumes,x,z,low,high=low){
  let best=null;
  for(const volume of volumes){
    if(low>volume.top||high<volume.bottom||best&&best.top>=volume.top)continue;
    const {piece,cos,sin}=volume,dx=x-piece.x,dz=z-piece.z;
    const localZ=(dx*sin+dz*cos)/piece.d;
    if(Math.abs(localZ)>.5)continue;
    const localX=(dx*cos-dz*sin)/piece.w;
    if(Math.abs(localX-bendAt(localZ,volume.config.bend))<=.5)best=volume;
  }
  return best;
}

export function applyWaterMotion(velocity,volume,immersion,dt,gravity){
  const {density,drag,current}=volume.config;
  // Effective average density, with lift proportional to the submerged body.
  const retain=Math.exp(-drag*immersion*dt);
  velocity.x=velocity.x*retain+volume.flowX*current*(1-retain);
  velocity.z=velocity.z*retain+volume.flowZ*current*(1-retain);
  velocity.y=(velocity.y+gravity*(density*1.45*immersion-1)*dt)*retain;
}

export function makeWaterMesh(piece){
  const {water:w}=piece;
  const resolution=w.detail||Math.min(24,Math.max(4,Math.ceil(Math.sqrt(Math.max(piece.w,piece.d))*2)));
  // A flat rectangular surface only needs two triangles. Bends and displacement share the grid.
  const animated=w.waveHeight>0&&w.waves>0;
  const geometry=new T.PlaneGeometry(1,1,animated?resolution:1,animated||w.bend?resolution:1);
  geometry.rotateX(-Math.PI/2);
  const positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    const z=positions.getZ(i);
    positions.setXYZ(i,positions.getX(i)+bendAt(z,w.bend),.5,z);
  }
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometry.boundingSphere.radius+=w.waveHeight/Math.max(.01,Math.min(piece.w,piece.h,piece.d));
  const theta=w.direction*Math.PI/180;
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,transparent:w.opacity<1,depthWrite:w.opacity>=1,fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),
      t:{value:0},size:{value:new T.Vector2(piece.w,piece.d)},heading:{value:new T.Vector2(Math.sin(theta),Math.cos(theta))},
      tint:{value:new T.Color(w.color)},deep:{value:new T.Color(w.deep)},amount:{value:w.waves},height:{value:w.waveHeight/piece.h},
      pace:{value:w.speed},wavelength:{value:w.wavelength},opacity:{value:w.opacity},reflection:{value:w.reflection},
      ceiling:{value:Number(w.ceiling)},
    },
    vertexShader:`
      #include <fog_pars_vertex>
      varying vec2 surfacePoint;
      varying vec3 worldPoint;
      uniform float t, pace, height, amount, wavelength;
      uniform vec2 size, heading;
      void main(){
        vec3 point=position;
        surfacePoint=position.xz*size;
        float phase=dot(surfacePoint,heading)*6.28318/wavelength-t*pace;
        point.y+=sin(phase)*height*amount;
        vec4 mvPosition=modelViewMatrix*vec4(point,1.);
        worldPoint=(modelMatrix*vec4(point,1.)).xyz;
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      varying vec2 surfacePoint;
      varying vec3 worldPoint;
      uniform float t, pace, amount, wavelength, opacity, reflection, ceiling;
      uniform vec2 heading;
      uniform vec3 tint, deep;
      void main(){
        float a=dot(surfacePoint,heading)*6.28318/wavelength-t*pace;
        float b=dot(surfacePoint,vec2(-heading.y,heading.x))*8.7/wavelength+t*pace*.63;
        vec3 normal=normalize(vec3(cos(a)*amount*.19+sin(b)*amount*.075,1.,cos(b)*amount*.12));
        vec3 view=normalize(cameraPosition-worldPoint);
        float fresnel=pow(1.-abs(dot(view,normal)),3.);
        float grain=sin(a*.67+b)*cos(b*.65-a*.3);
        vec3 base=mix(deep,tint,clamp(.60+grain*amount*.20,0.,1.));
        vec2 tiles=abs(fract(worldPoint.xz/vec2(3.,3.8)+normal.xz*.8)-.5);
        float panels=(1.-smoothstep(.16,.245,tiles.x))*(1.-smoothstep(.16,.245,tiles.y));
        vec3 reflected=vec3(.58,.77,.93)+panels*ceiling*.65;
        float spark=pow(max(0.,dot(reflect(-view,normal),normalize(vec3(.42,.85,.25)))),42.);
        vec3 result=mix(base,reflected,clamp(reflection*(.12+fresnel*.77),0.,1.))+spark*reflection*.28;
        if(!gl_FrontFacing)result=mix(result,tint,.38);
        gl_FragColor=vec4(result,clamp(opacity+fresnel*.15,0.,1.));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.userData.water=true;
  mesh.userData.animatedWater=Boolean(w.speed&&w.waves);
  return mesh;
}

export function createWaterVision(){
  const fog=new T.FogExp2('#367d85',.1);
  return (scene,volume)=>{
    if(!volume)return ()=>{};
    const prior=scene.fog;
    fog.color.set(volume.config.filter);
    fog.density=1.65/volume.config.clarity;
    scene.fog=fog;
    return ()=>{scene.fog=prior;};
  };
}
