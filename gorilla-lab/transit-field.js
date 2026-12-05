import {AdditiveBlending,Color,DoubleSide,Mesh,PlaneGeometry,ShaderMaterial} from 'three';

export function createTransitField(piece){
  const mesh=new Mesh(new PlaneGeometry(piece.w,piece.h),new ShaderMaterial({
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
  }));
  mesh.position.set(piece.x,piece.y,piece.z);
  mesh.rotation.y=piece.yaw*Math.PI/180;
  mesh.renderOrder=3;
  return mesh;
}
