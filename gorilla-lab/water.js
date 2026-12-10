import * as T from 'three';

export const waterPresets={
  calme:{waves:0,waveHeight:0,speed:.45,reflection:.82,opacity:.32,roughness:.09,foam:0,rippleStrength:0},
  rides:{waves:.35,waveHeight:.045,speed:.75,reflection:.78,opacity:.52,roughness:.17,foam:0,rippleStrength:.55},
  agitée:{waves:.92,waveHeight:.23,speed:1.8,reflection:.86,opacity:.83,roughness:.24,foam:.65,foamThreshold:.32,rippleStrength:.75,spread:1,irregularity:1},
  ocean:{waves:1,waveHeight:.65,speed:1.35,wavelength:8,reflection:.9,opacity:.92,roughness:.18,foam:.72,foamThreshold:.30,rippleStrength:.85,rippleScale:.65,spread:1,irregularity:1},
};
export const advancedWaterLimits={waveHeight:[0,3],speed:[0,12],wavelength:[.12,64],
  detail:[0,96],clarity:[.25,300],density:[0,4],drag:[.02,25],propulsion:[0,10],current:[-8,8],verticalCurrent:[-8,8]};
export const waterContactSounds=['pool','stream','heavy','none'];
const number=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
const color=(value,fallback)=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)?value:fallback;
export function normalizeWater(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  return {
    color:color(raw.color,'#3693a8'),deep:color(raw.deep,'#123949'),filter:color(raw.filter,'#367d85'),
    opacity:number(raw.opacity,.1,1,.76),clarity:number(raw.clarity,...advancedWaterLimits.clarity,16),
    waves:number(raw.waves,0,1,.35),waveHeight:number(raw.waveHeight,...advancedWaterLimits.waveHeight,.035),
    speed:number(raw.speed,...advancedWaterLimits.speed,.75),wavelength:number(raw.wavelength,...advancedWaterLimits.wavelength,2),
    spread:number(raw.spread,0,1,.75),irregularity:number(raw.irregularity,0,1,.85),seed:Math.round(number(raw.seed,0,999,14)),
    diagonal:raw.diagonal==='aligned'?'aligned':'alternating',
    direction:number(raw.direction,-360,360,0),reflection:number(raw.reflection,0,1,.57),
    foam:number(raw.foam,0,1,0),foamThreshold:number(raw.foamThreshold,.08,.82,.40),
    caustics:number(raw.caustics,0,1,.55),
    rippleStrength:number(raw.rippleStrength,0,1,.55),rippleScale:number(raw.rippleScale,.08,3,.42),
    reflectionColor:color(raw.reflectionColor,'#688b9e'),roughness:number(raw.roughness,.05,1,.35),
    bend:number(raw.bend,-.85,.85,0),detail:Math.round(number(raw.detail,...advancedWaterLimits.detail,0)),
    density:number(raw.density,...advancedWaterLimits.density,1),drag:number(raw.drag,...advancedWaterLimits.drag,2.8),
    propulsion:number(raw.propulsion,...advancedWaterLimits.propulsion,1),current:number(raw.current,...advancedWaterLimits.current,0),
    ...(Number.isFinite(raw.currentDirection)?{currentDirection:number(raw.currentDirection,-360,360,0)}:{}),
    ...(raw.verticalCurrent?{verticalCurrent:number(raw.verticalCurrent,...advancedWaterLimits.verticalCurrent,0)}:{}),
    ...(raw.affectProps===true?{affectProps:true}:{}),
    ceiling:raw.ceiling===true,
    ...(raw.localReflection===true?{localReflection:true}:{}),
    ...(raw.advanced===true?{advanced:true}:{}),
    ...(typeof raw.surfaceImage==='string'&&raw.surfaceImage.length<=850_000&&
      /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\r\n]+$/i.test(raw.surfaceImage)?{surfaceImage:raw.surfaceImage}:{}),
    surfaceScale:number(raw.surfaceScale,.1,50,2),surfaceMix:number(raw.surfaceMix,0,1,.55),
    contactParticles:number(raw.contactParticles,0,2,.8),contactVolume:number(raw.contactVolume,0,1,.6),
    contactSound:waterContactSounds.includes(raw.contactSound)?raw.contactSound:'pool',
  };
}

const waveTau=6.283185307179586;
function bendAt(z,bend){return bend*(z*z*4-.5);}
const waveAmplitude=piece=>Math.min(piece.water.waveHeight*piece.water.waves,piece.h*.95);
function waterGrid(piece){
  const {w,d,water}=piece,animated=waveAmplitude(piece)>0;
  const resolution=length=>water.detail||Math.min(96,Math.max(4,Math.ceil(Math.sqrt(length)*2),
    animated?Math.ceil(length/water.wavelength*6):0));
  return [animated?resolution(w):1,animated||water.bend?resolution(d):1];
}
// Independent crossing waves. Keep these coefficients shared by CPU and GPU.
const crossWaves=[
  [.94,.342,1.31,1.21,.26,1.17],
  [-.57,.822,.76,.82,.18,2.38],
  [.22,-.976,1.74,1.62,.13,3.54],
  [-.96,-.28,.53,.71,.11,5.31],
  [.48,-.877,2.17,1.48,.08,7.83],
];
function waveTerms(headingX,headingZ,config,wavelength){
  const k=waveTau/wavelength;
  return [[headingX*k,headingZ*k,config.speed,1-.76*config.spread,0],
    ...crossWaves.map(([s,c,frequency,pace,weight,phase])=>[
      (headingX*c+headingZ*s)*k*frequency,(headingZ*c-headingX*s)*k*frequency,
      config.speed*pace,weight*config.spread,phase+config.seed*.193*frequency,
    ])];
}
function waveModulation(terms,config){
  const k=Math.hypot(terms[0][0],terms[0][1]);
  return [[.197*k,.129*k,config.speed*.21,config.seed*.731],
    [-.083*k,.223*k,-config.speed*.14,config.seed*.419+1.6]];
}
const waveShader=`
  uniform float t;
  uniform vec4 waveTerms[6];
  uniform float waveOffsets[6];
  uniform vec4 waveModulation[2];
  uniform float irregularity;
  vec3 swellAt(vec2 point) {
    float p=dot(point,waveModulation[0].xy)-t*waveModulation[0].z+waveModulation[0].w;
    float q=dot(point,waveModulation[1].xy)-t*waveModulation[1].z+waveModulation[1].w;
    float packet=sin(p)*sin(q);
    float envelope=1.-irregularity*.34*(1.-packet);
    vec2 envelopeSlope=irregularity*.34*(cos(p)*sin(q)*waveModulation[0].xy+sin(p)*cos(q)*waveModulation[1].xy);
    vec3 wave=vec3(0.);
    for(int i=0;i<6;i++){
      vec4 term=waveTerms[i];
      float phase=dot(point,term.xy)-t*term.z+waveOffsets[i];
      float skew=cos(float(i)*1.75)*(1.-.09*float(i));
      phase+=irregularity*(1.9*sin(p)+1.2*skew*sin(q))*skew;
      vec2 phaseSlope=term.xy+irregularity*skew*(1.9*cos(p)*waveModulation[0].xy+1.2*skew*cos(q)*waveModulation[1].xy);
      wave+=term.w*vec3(sin(phase)*envelope,cos(phase)*phaseSlope*envelope+sin(phase)*envelopeSlope);
    }
    return wave;
  }
`;
function waterCell(z,rows,bend){
  const index=Math.max(0,Math.min(rows-1,Math.floor((z+.5)*rows)));
  const z0=index/rows-.5,z1=(index+1)/rows-.5;
  const v=(z-z0)*rows,b0=bendAt(z0,bend),b1=bendAt(z1,bend);
  return {index,z0,z1,v,b0,b1,offset:b0+(b1-b0)*v};
}

function waveSurface(volume,localX,localZ,time,cell){
  const {top,amplitude,columns,piece,terms,modulation,config}=volume;
  if(!amplitude)return top;
  // Match PlaneGeometry's two triangles in each cell, including the bent row positions.
  const {z0,z1,v,b0,b1,offset}=cell;
  const x=localX-offset,index=Math.max(0,Math.min(columns-1,Math.floor((x+.5)*columns)));
  const x0=index/columns-.5,x1=(index+1)/columns-.5,u=T.MathUtils.clamp((x-x0)*columns,0,1);
  const wave=(x,z)=>{
    const mx=x*piece.w,mz=z*piece.d,r=config.irregularity;
    const phase=([kx,kz,speed,offset])=>mx*kx+mz*kz-time*speed+offset;
    const p=Math.sin(phase(modulation[0])),q=Math.sin(phase(modulation[1]));
    let sum=0;
    for(let i=0;i<terms.length;i++){
      const [kx,kz,speed,weight,offset]=terms[i],skew=Math.cos(i*1.75)*(1-.09*i);
      sum+=weight*Math.sin(mx*kx+mz*kz-time*speed+offset+r*(1.9*p+1.2*skew*q)*skew);
    }
    return sum*amplitude*(1-r*.34*(1-p*q));
  };
  if(config.diagonal==='alternating'&&(index+cell.index)%2){
    const a=wave(x0+b0,z0),c=wave(x1+b1,z1);
    return top+(u<=v?(1-v)*a+(v-u)*wave(x0+b1,z1)+u*c:
      (1-u)*a+(u-v)*wave(x1+b0,z0)+v*c);
  }
  const b=wave(x0+b1,z1),d=wave(x1+b0,z0);
  if(u+v<=1)return top+(1-u-v)*wave(x0+b0,z0)+v*b+u*d;
  return top+(1-u)*b+(1-v)*d+(u+v-1)*wave(x1+b1,z1);
}

export function waterSurfaceHeight(volume,x,z,time=0){
  const {piece,cos,sin,rows,config}=volume,dx=x-piece.x,dz=z-piece.z;
  const localZ=T.MathUtils.clamp((dx*sin+dz*cos)/piece.d,-.5,.5);
  return waveSurface(volume,(dx*cos-dz*sin)/piece.w,localZ,time,waterCell(localZ,rows,config.bend));
}

export function waterVolume(piece){
  const angle=piece.yaw*Math.PI/180;
  const localHeading=piece.water.direction*Math.PI/180;
  const heading=angle+(piece.water.currentDirection??piece.water.direction)*Math.PI/180;
  const [columns,rows]=waterGrid(piece);
  const wavelength=piece.water.spread>0?Math.max(piece.water.wavelength,5*Math.max(piece.w/columns,piece.d/rows)):piece.water.wavelength;
  const scale=waveTau/wavelength;
  const terms=waveTerms(Math.sin(localHeading),Math.cos(localHeading),piece.water,wavelength);
  return {piece,config:piece.water,top:piece.y+piece.h*.5,bottom:piece.y-piece.h*.5,
    amplitude:waveAmplitude(piece),columns,rows,terms,modulation:waveModulation(terms,piece.water),phaseX:Math.sin(localHeading)*scale,phaseZ:Math.cos(localHeading)*scale,
    cos:Math.cos(angle),sin:Math.sin(angle),flowX:Math.sin(heading),flowZ:Math.cos(heading)};
}

export function waterAt(volumes,x,z,low,high=low,time=0){
  let best=null,bestHeight=-Infinity;
  for(const volume of volumes){
    if(low>volume.top+volume.amplitude||high<volume.bottom||bestHeight>=volume.top+volume.amplitude)continue;
    const {piece,cos,sin,rows}=volume,dx=x-piece.x,dz=z-piece.z;
    const localZ=(dx*sin+dz*cos)/piece.d;
    if(Math.abs(localZ)>.5)continue;
    const localX=(dx*cos-dz*sin)/piece.w,cell=waterCell(localZ,rows,volume.config.bend);
    if(Math.abs(localX-cell.offset)>.5)continue;
    const surface=waveSurface(volume,localX,localZ,time,cell);
    if(low<=surface&&surface>bestHeight){best=volume;bestHeight=surface;}
  }
  return best;
}

export function applyWaterMotion(velocity,volume,immersion,dt,gravity){
  const {density,drag,current,verticalCurrent=0}=volume.config;
  // Effective average density, with lift proportional to the submerged body.
  const retain=Math.exp(-drag*immersion*dt);
  velocity.x=velocity.x*retain+volume.flowX*current*(1-retain);
  velocity.z=velocity.z*retain+volume.flowZ*current*(1-retain);
  velocity.y=(velocity.y+gravity*(density*1.45*immersion-1)*dt)*retain+verticalCurrent*(1-retain);
}

export function applyPropWater(body,volume,seconds,gravity,surface){
  const radius=Math.max(.035,body.radius);
  const fraction=T.MathUtils.clamp((surface-body.mesh.position.y+radius)/(2*radius),0,1);
  if(!fraction)return false;
  const {current,verticalCurrent,density}=volume.config;
  if(body.sleeping&&!current&&!verticalCurrent&&density*fraction<.7)return false;
  applyWaterMotion(body.velocity,volume,fraction,seconds,gravity);
  // The object solver applies gravity after the fluid changes velocity.
  body.velocity.y+=gravity*seconds;
  body.sleeping=false;
  return true;
}

export function makeWaterMesh(piece,textures){
  const {water:w}=piece,amplitude=waveAmplitude(piece);
  const {columns,rows,terms,modulation}=waterVolume(piece);
  const geometry=new T.PlaneGeometry(1,1,columns,rows);
  if(w.diagonal==='alternating'){
    const indices=geometry.index.array;
    for(let z=0;z<rows;z++)for(let x=0;x<columns;x++){
      if((x+z)%2===0)continue;
      const i=(z*columns+x)*6,[a,b,d,,c]=indices.subarray(i,i+6);
      indices.set([a,b,c,a,c,d],i);
    }
  }
  geometry.rotateX(-Math.PI/2);
  const positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    const z=positions.getZ(i);
    positions.setXYZ(i,positions.getX(i)+bendAt(z,w.bend),.5,z);
  }
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  geometry.boundingSphere.radius+=amplitude/piece.h;
  const theta=w.direction*Math.PI/180;
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,clipping:true,transparent:w.opacity<1,depthWrite:w.opacity>=1,fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),
      t:{value:0},waveTerms:{value:terms.map(term=>new T.Vector4(...term.slice(0,4)))},
      waveOffsets:{value:terms.map(term=>term[4])},
      waveModulation:{value:modulation.map(term=>new T.Vector4(...term))},irregularity:{value:w.irregularity},size:{value:new T.Vector2(piece.w,piece.d)},heading:{value:new T.Vector2(Math.sin(theta),Math.cos(theta))},
      tint:{value:new T.Color(w.color)},deep:{value:new T.Color(w.deep)},amount:{value:w.waves},height:{value:amplitude/piece.h},
      surfaceImage:{value:null},surfaceScale:{value:w.surfaceScale},surfaceMix:{value:0},
      pace:{value:w.speed},wavelength:{value:w.wavelength},opacity:{value:w.opacity},reflection:{value:w.reflection},
      waveMeters:{value:amplitude},foam:{value:w.foam},foamThreshold:{value:w.foamThreshold},rippleStrength:{value:w.rippleStrength},rippleScale:{value:w.rippleScale},reflectionTint:{value:new T.Color(w.reflectionColor??'#688b9e')},roughness:{value:w.roughness??.35},
      ceiling:{value:Number(w.ceiling)},
      sunDirection:{value:new T.Vector3(.42,.85,.25).normalize()},sunTint:{value:new T.Color(1,1,1)},sunPower:{value:2},envRotation:{value:new T.Vector2(1,0)},environmentWeight:{value:1},localEnvironment:{value:0},waterEnvironment:{value:null},reflectionAtlas:{value:new T.Vector3(1,1,4)},useEnvironment:{value:0},
      sceneReflection:{value:null},sceneReflectionMatrix:{value:new T.Matrix4()},sceneReflectionMix:{value:0},sceneReflectionBlur:{value:.7},
    },
    vertexShader:`
      #include <fog_pars_vertex>
      #include <clipping_planes_pars_vertex>
      varying vec2 surfacePoint;
      varying vec3 worldPoint;
      varying float surfaceLevel;
      varying vec3 waveSample;
      varying vec3 worldAxisX, worldAxisZ;
      ${waveShader}
      uniform float height;
      uniform vec2 size;
      void main(){
        vec3 point=position;
        surfacePoint=position.xz*size;
        surfaceLevel=modelMatrix[3].y+modelMatrix[1].y*.5;
        waveSample=swellAt(surfacePoint);
        point.y+=waveSample.x*height;
        vec4 mvPosition=modelViewMatrix*vec4(point,1.);
        worldPoint=(modelMatrix*vec4(point,1.)).xyz;
        worldAxisX=normalize(modelMatrix[0].xyz);
        worldAxisZ=normalize(modelMatrix[2].xyz);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
        #include <clipping_planes_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      #include <clipping_planes_pars_fragment>
      varying vec2 surfacePoint;
      varying vec3 worldPoint;
      varying float surfaceLevel;
      varying vec3 waveSample;
      varying vec3 worldAxisX, worldAxisZ;
      uniform float t, irregularity;
      uniform float pace, amount, wavelength, opacity, reflection, ceiling, waveMeters, roughness;
      uniform float foam, foamThreshold, rippleStrength, rippleScale;
      uniform vec2 heading;
      uniform vec3 tint, deep, reflectionTint;
      uniform sampler2D surfaceImage;
      uniform float surfaceScale, surfaceMix;
      uniform sampler2D waterEnvironment;
      uniform vec3 reflectionAtlas;
      uniform float useEnvironment, environmentWeight, sunPower, localEnvironment;
      uniform vec3 sunDirection, sunTint;
      uniform vec2 envRotation;
      uniform sampler2D sceneReflection;
      uniform mat4 sceneReflectionMatrix;
      uniform float sceneReflectionMix, sceneReflectionBlur;
      #define ENVMAP_TYPE_CUBE_UV
      #define CUBEUV_TEXEL_WIDTH reflectionAtlas.x
      #define CUBEUV_TEXEL_HEIGHT reflectionAtlas.y
      #define CUBEUV_MAX_MIP reflectionAtlas.z
      #include <cube_uv_reflection_fragment>
      // Smooth lattice noise is evaluated in metres; adjacent crests never share a tiled mask.
      float waterHash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float waterNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(waterHash(i),waterHash(i+vec2(1.,0.)),f.x),
          mix(waterHash(i+vec2(0.,1.)),waterHash(i+vec2(1.,1.)),f.x),f.y);
      }
      void main(){
        #include <clipping_planes_fragment>
        float a=dot(surfacePoint,heading)*6.28318/wavelength-t*pace;
        float b=dot(surfacePoint,vec2(-heading.y,heading.x))*8.7/wavelength+t*pace*.63;
        vec3 waves=waveSample;
        vec2 slope=clamp(waves.yz*waveMeters,vec2(-.9),vec2(.9));
        // Fade fine ripples when they become smaller than the screen can resolve.
        float nearRipples=1.-smoothstep(6.,33.,distance(cameraPosition,worldPoint));
        vec2 driftField=vec2(
          sin(dot(surfacePoint,vec2(.83,-.47))+t*pace*.42+waves.x*2.4),
          cos(dot(surfacePoint,vec2(.39,.91))-t*pace*.29+waves.y*.6));
        // Non-uniform optical ripples: independently moving, locally warped bands.
        vec2 ripplePoint=surfacePoint/rippleScale+driftField*(.4+irregularity*.55);
        float ripplePatch=waterNoise(ripplePoint*.19+vec2(t*pace*.04,-t*pace*.03));
        float r1=dot(ripplePoint,vec2(5.1,3.13))-t*pace*1.6+ripplePatch*5.;
        float r2=dot(ripplePoint,vec2(-7.63,4.49))+t*pace*.9-ripplePatch*3.;
        float r3=dot(ripplePoint,vec2(-3.21,6.56))+t*pace*1.2+ripplePatch*2.;
        vec2 smallRipples=vec2(.78,.46)*sin(r1)+vec2(-.64,.38)*sin(r2)+vec2(-.32,.75)*sin(r3);
        float resolved=1.-smoothstep(.6,2.7,max(fwidth(r1),max(fwidth(r2),fwidth(r3))));
        vec2 opticalSlope=slope+smallRipples*amount*nearRipples*resolved*rippleStrength*(.035+.15*ripplePatch);
        vec3 normal=normalize(vec3(0.,1.,0.)-worldAxisX*opticalSlope.x-worldAxisZ*opticalSlope.y);
        vec3 view=normalize(cameraPosition-worldPoint);
        float grazing=1.-clamp(abs(dot(view,normal)),0.,1.);
        float fresnel=.0204+.9796*pow(grazing,3.6);
        float swell=waves.x;
        vec2 drift=vec2(sin(b*.53+swell*2.7),cos(a*.31-swell*2.1))*.12;
        vec2 grainUv=surfacePoint/surfaceScale+drift;
        float ripples=(ripplePatch-.5)*2.;
        vec3 base=mix(deep,tint,clamp(.43-grazing*.26+(swell*.12+ripples*.016)*amount,0.,1.));
        if(surfaceMix>0.){
          vec3 big=texture2D(surfaceImage,grainUv+heading*t*.027*pace).rgb;
          vec3 fine=texture2D(surfaceImage,mat2(.8,.6,-.6,.8)*grainUv*2.7-heading*t*.018*pace).rgb;
          base=mix(base,base*(.55+mix(big,fine,.34)),surfaceMix);
        }
        vec3 reflectedDirection=reflect(-view,normal);
        float horizon=1.-clamp(reflectedDirection.y,0.,1.);
        vec3 reflected=mix(reflectionTint*.76,reflectionTint*.34,horizon);
        if(useEnvironment>0.){
          vec3 envDir=vec3(reflectedDirection.x*envRotation.x-reflectedDirection.z*envRotation.y,reflectedDirection.y,reflectedDirection.z*envRotation.x+reflectedDirection.x*envRotation.y);
          vec3 sky=textureCubeUV(waterEnvironment,envDir,roughness).rgb;
          // Keep sky luminance and cloud detail instead of multiplying by a dark blue tint.
          reflected=mix(reflected,sky*mix(vec3(1.),reflectionTint,.26),mix(mix(.96,.12,ceiling),.98,localEnvironment)*environmentWeight);
        }
        float highlight=pow(max(0.,dot(reflectedDirection,sunDirection)),mix(240.,24.,roughness))*min(4.,sunPower*.65)*(1.-ceiling*.86);
        float panelGlow=ceiling*max(0.,reflectedDirection.y)*.32
          *smoothstep(.15,.55,reflectedDirection.y)*(.24+.12*swell);
        if(gl_FrontFacing&&sceneReflectionMix>0.){
          vec4 projected=sceneReflectionMatrix*vec4(worldPoint.x,surfaceLevel,worldPoint.z,1.);
          if(projected.w>0.){
            vec2 uv=projected.xy/projected.w+opticalSlope*.016+vec2(ripples,swell)*amount*.003;
            vec2 interior=smoothstep(vec2(.015),vec2(.09),uv)*(1.-smoothstep(vec2(.91),vec2(.985),uv));
            // 9-tap circular Gaussian blur scaled by reflection quality and roughness.
            // Rough surfaces also blend toward the prefiltered environment map.
            vec2 blur=vec2(.0042,.0064)*sceneReflectionBlur*(1.+roughness*1.4);
            vec4 localReflected=(texture2D(sceneReflection,uv)*4.
              +(texture2D(sceneReflection,uv+vec2(blur.x,0.))
               +texture2D(sceneReflection,uv-vec2(blur.x,0.))
               +texture2D(sceneReflection,uv+vec2(0.,blur.y))
               +texture2D(sceneReflection,uv-vec2(0.,blur.y)))*2.
              +texture2D(sceneReflection,uv+vec2(blur.x,blur.y))
              +texture2D(sceneReflection,uv+vec2(-blur.x,blur.y))
              +texture2D(sceneReflection,uv+vec2(blur.x,-blur.y))
              +texture2D(sceneReflection,uv+vec2(-blur.x,-blur.y)))/16.;
            // Sky and sun remain per-frame analytic reflections; the planar target contains only geometry.
            reflected=mix(reflected,localReflected.rgb/max(localReflected.a,.001),
              localReflected.a*sceneReflectionMix*interior.x*interior.y*(1.-roughness*.58));
          }
        }
        float mirrorWeight=clamp(reflection*(.10+.90*fresnel),0.,1.);
        if(!gl_FrontFacing){
          base=mix(base,deep,.53);
          mirrorWeight=max(mirrorWeight,reflection*smoothstep(.22,.62,grazing));
        }
        // Straight-alpha energy split: reflected light is opaque, but water
        // underneath it remains transmissive at normal viewing angles.
        float absorbed=(1.-mirrorWeight)*opacity;
        float surfaceAlpha=clamp(absorbed+mirrorWeight,0.,1.);
        vec3 result=(base*absorbed+reflected*mirrorWeight)/max(.001,surfaceAlpha);
        result+=sunTint*reflection*highlight*.62+reflectionTint*reflection*panelGlow;
        if(gl_FrontFacing&&foam>0.&&waveMeters>0.){
          // Broken, elongated whitecaps follow the wave crest rather than floating
          // as circular white stamps. Two anisotropic noise samples, no extra pass.
          vec2 across=vec2(-heading.y,heading.x);
          vec2 foamPoint=vec2(dot(surfacePoint,heading),dot(surfacePoint,across))/max(.35,wavelength);
          foamPoint+=vec2(-t*pace*.18,t*pace*.025);
          vec2 warp=vec2(waterNoise(foamPoint*vec2(1.4,.9)+vec2(4.2,9.7)),waterNoise(foamPoint*vec2(.9,1.7)+vec2(13.1,2.8)))-.5;
          vec2 warped=foamPoint+warp*.42;
          float foamPatch=waterNoise(warped*vec2(2.3,.95)+vec2(17.3,5.1));
          float foamDetail=waterNoise(warped*vec2(6.8,2.9)+vec2(3.7,11.4));
          float crestLevel=swell+(foamPatch-.5)*.14+(foamDetail-.5)*.06;
          float crestAA=clamp(fwidth(crestLevel),.022,.16);
          float crest=smoothstep(foamThreshold+.05-crestAA,foamThreshold+.26+crestAA,crestLevel);
          float strand=waterNoise(warped*vec2(24.,5.4)+driftField*.45);
          float strandAA=min(.18,fwidth(strand));
          float lace=1.-smoothstep(.04,.18+strandAA,abs(strand-.50));
          float wisps=smoothstep(.38,.78,foamDetail);
          float breakup=smoothstep(.40,.72,foamPatch)*mix(.35,1.,wisps);
          float mask=foam*crest*breakup*lace*smoothstep(.025,.18,waveMeters)
            *(1.-smoothstep(30.,100.,distance(cameraPosition,worldPoint)));
          result=mix(result,vec3(.80,.88,.88),mask);
          surfaceAlpha=mix(surfaceAlpha,1.,mask);
        }
        gl_FragColor=vec4(result,surfaceAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
        #ifdef USE_FOG
          // Match the fog on transparent water for both fog modes.
          gl_FragColor.a=mix(gl_FragColor.a,1.,fogFactor);
        #endif
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  const {uniforms}=material;
  mesh.userData.water=true;
  mesh.userData.animatedWater=Boolean(w.speed&&(w.waves||w.surfaceImage));
  if(w.surfaceImage&&textures){
    const entry=textures.acquire(w.surfaceImage,material);
    mesh.userData.textureEntry=entry;
    material.uniforms.surfaceImage.value=entry.texture;
  }
  mesh.onBeforeRender=(renderer,scene)=>{
    const probe=mesh.userData.bakedReflection;
    const local=Boolean(probe&&(renderer.xr?.isPresenting||uniforms.sceneReflectionMix.value<.01));
    const environment=local?probe:scene.environment;
    const sun=scene.userData.labSun;
    if(sun){uniforms.sunDirection.value.copy(sun.direction);uniforms.sunTint.value.copy(sun.color);uniforms.sunPower.value=sun.power;}
    const yaw=local?0:scene.environmentRotation?.y??0;uniforms.envRotation.value.set(Math.cos(yaw),Math.sin(yaw));
    uniforms.localEnvironment.value=Number(local);
    uniforms.environmentWeight.value=T.MathUtils.clamp(scene.environmentIntensity??1,0,1);
    const image=environment?.image;
    const usable=environment?.mapping===T.CubeUVReflectionMapping&&image?.width>0&&image.height>=64;
    uniforms.useEnvironment.value=Number(Boolean(usable));
    if(!usable)uniforms.waterEnvironment.value=null;
    if(usable){
      uniforms.waterEnvironment.value=environment;
      uniforms.reflectionAtlas.value.set(1/image.width,1/image.height,Math.log2(image.height/4));
    }
    if(w.surfaceImage&&mesh.userData.textureEntry)uniforms.surfaceMix.value=uniforms.surfaceImage.value.image?w.surfaceMix:0;
  };
  return mesh;
}

export function createWaterVision(){
  const uniforms={waterTint:{value:new T.Color()},wetAmount:{value:0},elapsed:{value:0}};
  const veil=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms,transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:`
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 vUv;
      uniform vec3 waterTint;
      uniform float wetAmount,elapsed;
      void main(){
        vec2 p=vUv-.5;
        float edge=smoothstep(.18,.70,length(p));
        float sway=sin(p.x*19.+p.y*7.+elapsed*1.1)*sin(p.y*24.-elapsed*.83);
        float alpha=(.25+.20*edge+.012*sway)*wetAmount;
        gl_FragColor=vec4(waterTint,alpha);
        #include <colorspace_fragment>
      }
    `,
  }));
  veil.name='Underwater absorption';
  veil.frustumCulled=false;
  veil.renderOrder=8;
  // The far-field background and marine fog must use the same color.
  // Use dedicated objects, never mutate the map's atmosphere or reflection atlas.
  const marineColor=new T.Color(),marineFog=new T.Fog('#367d85',.15,10),
    marineExpFog=new T.FogExp2('#367d85',.1);
  let activeScene=null,priorFog=null,priorBackground=null,priorSun=null,priorSunVisible=false;
  const restore=()=>{
    veil.visible=false;
    if(!activeScene)return;
    activeScene.fog=priorFog;
    activeScene.background=priorBackground;
    if(priorSun)priorSun.visible=priorSunVisible;
    priorSun=null;
    activeScene=null;priorFog=null;priorBackground=null;
  };
  return (scene,volume,depth=.45,time=0)=>{
    restore();
    const first=veil.parent!==scene;
    if(first)scene.add(veil);
    uniforms.wetAmount.value=0;
    if(!volume){if(first)veil.visible=false;return restore;}
    const strength=T.MathUtils.smoothstep(Math.max(0,depth),0,.45);
    const {filter,clarity}=volume.config;
    uniforms.waterTint.value.set(filter);
    uniforms.wetAmount.value=strength;
    uniforms.elapsed.value=time;
    veil.visible=true;
    activeScene=scene;priorFog=scene.fog;priorBackground=scene.background;
    priorSun=scene.userData.labSunDisk??null;
    if(priorSun){priorSunVisible=priorSun.visible;priorSun.visible=false;}
    // At the surface the air tint transitions to the water tint, but the fog
    // range is marine as soon as the eye is submerged. Distant openings and
    // finite surface edges cannot reveal an unrelated terrestrial panorama.
    marineColor.copy(priorFog?.color??uniforms.waterTint.value)
      .lerp(uniforms.waterTint.value,T.MathUtils.smoothstep(Math.max(0,depth),0,.18));
    const safeClarity=Math.max(.25,Number.isFinite(clarity)?clarity:16);
    const waterFar=Math.max(.2,safeClarity*.65);
    if(priorFog?.isFogExp2){
      marineExpFog.color.copy(marineColor);marineExpFog.density=1.65/safeClarity;
      scene.fog=marineExpFog;
    }else{
      marineFog.color.copy(marineColor);marineFog.near=Math.min(.4,waterFar*.2);marineFog.far=waterFar;
      scene.fog=marineFog;
    }
    scene.background=marineColor;
    return restore;
  };
}

export function createWaterCausticsState(){
  return {
    time:{value:0},
    level:{value:-1e6},
    strength:{value:0},
    bounds:{value:new T.Vector4(1,-1,1,-1)},
    tint:{value:new T.Color('#8ff4ff')},
  };
}

const causticsWhite=new T.Color('#ffffff');
export function syncWaterCausticsState(state,waters){
  if(!waters?.length){
    state.strength.value=0;state.level.value=-1e6;
    state.bounds.value.set(1,-1,1,-1);
    return;
  }
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,top=-Infinity,maxStrength=0;
  let tintColor='#8ff4ff';
  for(const vol of waters){
    const {piece,config}=vol,c=config.caustics??.55;
    if(c<=0)continue;
    const rx=Math.abs(piece.w*vol.cos)+Math.abs(piece.d*vol.sin);
    const rz=Math.abs(piece.w*vol.sin)+Math.abs(piece.d*vol.cos);
    minX=Math.min(minX,piece.x-rx*.5);maxX=Math.max(maxX,piece.x+rx*.5);
    minZ=Math.min(minZ,piece.z-rz*.5);maxZ=Math.max(maxZ,piece.z+rz*.5);
    if(vol.top>top){top=vol.top;tintColor=config.color||tintColor;}
    if(c>maxStrength)maxStrength=c;
  }
  if(maxStrength<=0||!Number.isFinite(minX)){
    state.strength.value=0;state.level.value=-1e6;state.bounds.value.set(1,-1,1,-1);return;
  }
  state.strength.value=maxStrength;
  state.level.value=top;
  state.bounds.value.set(minX,maxX,minZ,maxZ);
  state.tint.value.set(tintColor).lerp(causticsWhite,.45);
}

export function applyWaterCaustics(material,state){
  if(!material||material.userData?.causticsPatched)return material;
  const previousCompile=material.onBeforeCompile;
  const previousKey=material.customProgramCacheKey;
  material.userData={...material.userData,causticsPatched:true};
  material.customProgramCacheKey=()=>`${previousKey?previousKey.call(material):''}|caustics-v1`;
  material.onBeforeCompile=(shader,renderer)=>{
    if(previousCompile)previousCompile.call(material,shader,renderer);
    shader.uniforms.uCausticsTime=state.time;
    shader.uniforms.uCausticsLevel=state.level;
    shader.uniforms.uCausticsStrength=state.strength;
    shader.uniforms.uCausticsBounds=state.bounds;
    shader.uniforms.uCausticsTint=state.tint;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        varying vec3 vCausticsPos;
        varying float vCausticsUp;`)
      .replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
        vec4 cWorld=modelMatrix*vec4(transformed,1.0);
        vCausticsPos=cWorld.xyz;
        vCausticsUp=normalize(mat3(modelMatrix)*objectNormal).y;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying vec3 vCausticsPos;
        varying float vCausticsUp;
        uniform float uCausticsTime,uCausticsLevel,uCausticsStrength;
        uniform vec4 uCausticsBounds;
        uniform vec3 uCausticsTint;
        float causticNet(vec2 p,float t){
          vec2 a=p*1.45+vec2(t*.55,-t*.42);
          vec2 b=mat2(.8,-.6,.6,.8)*p*1.95+vec2(-t*.48,t*.63);
          float w1=abs(sin(a.x+sin(a.y*1.2+t*.5))+cos(a.y+cos(a.x*1.1-t*.4)));
          float w2=abs(sin(b.x-cos(b.y*1.3-t*.6))+cos(b.y+sin(b.x*1.2+t*.45)));
          float c=1.-min(w1,w2)*.55;
          return pow(clamp(c,0.,1.),4.5);
        }`)
      .replace('#include <dithering_fragment>',`
        if(uCausticsStrength>.001&&vCausticsPos.y<uCausticsLevel
          &&vCausticsPos.x>=uCausticsBounds.x&&vCausticsPos.x<=uCausticsBounds.y
          &&vCausticsPos.z>=uCausticsBounds.z&&vCausticsPos.z<=uCausticsBounds.w){
          float cDepth=uCausticsLevel-vCausticsPos.y;
          float cDist=1.-smoothstep(24.,58.,distance(cameraPosition,vCausticsPos));
          float cFade=smoothstep(0.,.22,cDepth)*exp(-cDepth*.20)*cDist*(.30+.70*clamp(vCausticsUp,0.,1.));
          vec2 cUv=vCausticsPos.xz+vec2(vCausticsPos.y*.35,-vCausticsPos.y*.25);
          float cPattern=causticNet(cUv,uCausticsTime);
          gl_FragColor.rgb+=uCausticsTint*cPattern*cFade*uCausticsStrength*.38;
        }
        #include <dithering_fragment>`);
  };
  material.needsUpdate=true;
  return material;
}
