import {AdditiveBlending,Color,DoubleSide,Mesh,MeshBasicMaterial,NormalBlending,PlaneGeometry,ShaderMaterial} from 'three';

export function createTransitField(piece){
  const style=piece.teleportTo?.style||'energy';
  let material;
  if(style==='hidden'){
    material=new MeshBasicMaterial({visible:false});
  }else if(style==='black'){
    material=new MeshBasicMaterial({color:0x000000,side:DoubleSide,depthWrite:true});
  }else if(style==='darkFog'){
    material=new ShaderMaterial({
      side:DoubleSide,transparent:true,depthWrite:false,blending:NormalBlending,
      uniforms:{time:{value:0},tint:{value:new Color(piece.color==='#ffffff'||!piece.color?'#0a0508':piece.color)}},
      vertexShader:`
        varying vec2 field;
        void main(){field=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
      `,
      fragmentShader:`
        uniform float time;
        uniform vec3 tint;
        varying vec2 field;
        void main(){
          vec2 p=field*2.-1.;
          float dist=length(p);
          float swirl=sin(p.x*4.5+sin(p.y*3.2-time*.65)+time*.45)*cos(p.y*4.0-time*.5);
          float edge=1.-smoothstep(.45,1.02,dist+swirl*.08);
          float core=1.-smoothstep(.0,.72,dist+swirl*.05);
          vec3 col=mix(tint*.35,vec3(0.0),core*.92);
          float alpha=clamp(edge*(.72+core*.28),0.,1.);
          gl_FragColor=vec4(col,alpha);
        }
      `,
    });
  }else{
    material=new ShaderMaterial({
      side:DoubleSide,transparent:true,depthWrite:false,blending:AdditiveBlending,
      uniforms:{time:{value:0},tint:{value:new Color(piece.color==='#ffffff'?'#52edda':piece.color)}},
      vertexShader:`
        varying vec2 field;
        void main(){field=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
      `,
      fragmentShader:`
        uniform float time;
        uniform vec3 tint;
        varying vec2 field;
        void main(){
          vec2 p=field*2.-1.;
          float frame=max(abs(p.x),abs(p.y));
          float rim=smoothstep(.70,.96,frame)*(1.-smoothstep(.97,1.,frame));
          float beam=sin(p.y*11.-time*2.7+sin(p.x*7.+time)*1.75);
          float filament=pow(max(0.,beam),11.)*(1.-abs(p.x)*.50);
          float current=sin(p.x*15.+p.y*7.+time*3.)*.5+.5;
          float fade=(1.-smoothstep(.91,1.,frame));
          float alpha=(.10+.47*rim+.18*filament+.075*current)*fade;
          gl_FragColor=vec4(tint*(.58+.9*rim+filament)+vec3(.2,.48,.54)*filament,alpha);
        }
      `,
    });
  }
  const mesh=new Mesh(new PlaneGeometry(piece.w,piece.h),material);
  mesh.position.set(piece.x,piece.y,piece.z);
  mesh.rotation.y=piece.yaw*Math.PI/180;
  mesh.renderOrder=3;
  if(style==='hidden')mesh.visible=false;
  return mesh;
}
