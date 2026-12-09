// Optional GPU integration check: npm run build; npm install --no-save --package-lock=false playwright-core
// Set CHROME_PATH to the path of an installed Chrome/Chromium executable if needed.
// Simulates the WebXR session, not physical headset tracking or driver behaviour.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const source=await readFile(new URL('../gorilla-lab/main.js',import.meta.url),'utf8');
const bundle=await build({stdin:{contents:source+"\nwindow.menuProbe=()=>({open:panel.mesh.visible,beam:panelRayMesh.visible,cursor:cursor.visible,depth:panel.mesh.material.depthTest,cursorDepth:cursor.material.depthTest,size:cursor.scale.x});",resolveDir:fileURLToPath(new URL('../gorilla-lab',import.meta.url))},bundle:true,format:'iife',define:{__LAB_RELEASE__:JSON.stringify('R106')},write:false});
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    const mime={html:'text/html; charset=utf-8',js:'text/javascript',json:'application/json',png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
    res.setHeader('content-type',mime[path.split('.').at(-1)]||'application/octet-stream');
    res.end(path==='game-lab-r39.js'?bundle.outputFiles[0].contents:await readFile(new URL('../'+path,import.meta.url)));
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome'),headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:960,height:600}});
const errors=[];
page.on('pageerror',e=>errors.push(String(e)));
page.on('console',m=>{if(m.type()==='error'&&/Gorilla Lab WebXR|THREE|GL_INVALID/i.test(m.text()))errors.push(m.text());});
await page.addInitScript(()=>{
  window.xrProbe={frames:[],session:null,load:false};
  window.addEventListener('gorilla-map-load',()=>xrProbe.load=true);
  Object.defineProperty(window,'XRWebGLBinding',{value:undefined,configurable:true});
  WebGL2RenderingContext.prototype.makeXRCompatible=async()=>{};
  const matrix=(x,y,z)=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]);
  const transform=(x,y,z)=>({matrix:matrix(x,y,z),position:{x,y,z,w:1},orientation:{x:0,y:0,z:0,w:1}});
  const near=.035,far=210,aspect=1.2,f=1/Math.tan(Math.PI/4);
  const projectionMatrix=new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0]);
  const pose={transform:transform(0,1.65,0),views:[
    {eye:'left',transform:transform(-.032,1.65,0),projectionMatrix},
    {eye:'right',transform:transform(.032,1.65,0),projectionMatrix},
  ]};
  class Layer{
    constructor(session,gl){
      this.gl=gl;this.framebufferWidth=640;this.framebufferHeight=256;this.ignoreDepthValues=true;this.fixedFoveation=0;
      const prev=gl.getParameter(gl.FRAMEBUFFER_BINDING),texPrev=gl.getParameter(gl.TEXTURE_BINDING_2D),rbPrev=gl.getParameter(gl.RENDERBUFFER_BINDING);
      this.framebuffer=gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
      this.color=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.color);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,640,256,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.color,0);
      this.depth=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,640,256);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Mock XR framebuffer incomplete');
      gl.bindFramebuffer(gl.FRAMEBUFFER,prev);gl.bindTexture(gl.TEXTURE_2D,texPrev);gl.bindRenderbuffer(gl.RENDERBUFFER,rbPrev);
    }
    getViewport(v){return {x:v.eye==='left'?0:320,y:0,width:320,height:256};}
    sample(){
      const gl=this.gl,p=new Uint8Array(4),values=[],prev=gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
      for(const base of [0,320]){
        const eye=[];
        for(const x of [80,160,240])for(const y of [64,128,192]){
          gl.readPixels(base+x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);eye.push([...p]);
        }
        values.push(eye);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,prev);
      return values;
    }
  }
  Object.defineProperty(window,'XRWebGLLayer',{value:Layer,configurable:true});
  class Session extends EventTarget{
    get inputSources(){return xrProbe.controllers??[];}renderState={};enabledFeatures=['local-floor'];visibilityState='visible';frameRate=72;supportedFrameRates=[72];environmentBlendMode='opaque';ended=false;
    updateRenderState(s){Object.assign(this.renderState,s);}
    requestReferenceSpace(){return Promise.resolve({});}
    requestAnimationFrame(cb){
      return window.requestAnimationFrame(t=>{
        if(this.ended)return;
        cb(t,{session:this,getViewerPose:()=>pose,getPose:space=>space?.pose??null});
        if(!this.ended&&xrProbe.frames.length<12)xrProbe.frames.push(this.renderState.baseLayer.sample());
      });
    }
    cancelAnimationFrame(id){window.cancelAnimationFrame(id);}
    async end(){this.ended=true;this.dispatchEvent(new Event('end'));}
  }
  Object.defineProperty(navigator,'xr',{value:{
    isSessionSupported:async()=>true,requestSession:async()=>{xrProbe.frames=[];return xrProbe.session=new Session();}
  },configurable:true});
});
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/index.html?exercise=validation');
  await page.waitForFunction(()=>xrProbe.load&&document.querySelector('#game')?.dataset.loading!=='true',{},{timeout:30000});
  await page.locator('#vr').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Session VR active');
  await page.evaluate(()=>{
    const transform={position:{x:0,y:1.55,z:-.22,w:1},orientation:{x:0,y:0,z:0,w:1}};
    const space={pose:{transform}};
    const gamepad={buttons:Array.from({length:6},()=>({pressed:false,value:0,touched:false})),axes:[0,0,0,0]};
    gamepad.buttons[5].pressed=true;
    xrProbe.controllers=[{handedness:'right',gripSpace:space,targetRaySpace:space,gamepad}];
  });
  await page.waitForFunction(()=>{const p=window.menuProbe();return p.open&&p.beam&&p.cursor;},{},{timeout:12000});
  const p=await page.evaluate(()=>window.menuProbe());
  assert.equal(p.depth,true);assert.equal(p.cursorDepth,true);assert.ok(p.size>.015&&p.size<.04);
  assert.deepEqual(errors,[]);
  console.log('XR tracked controller: visible ray, cursor, panel depth',p);
  await page.evaluate(()=>xrProbe.session.end());
}finally{await browser.close();server.close();}
