import { cornerNormals } from '../geometry/normals.mjs';
import { motionBounds } from '../runtime/motion-bounds.mjs';
import { frameAt, multiply, pickFrame } from '../runtime/scene.mjs';

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

export function cameraFor(bounds,aspect,yaw,elevation,zoom=1,perspective=false) {
  const [lo,hi]=bounds, center=lo.map((x,k)=>(x+hi[k])/2);
  const half=hi.map((x,k)=>(x-lo[k])/2);
  const radius=Math.max(Math.hypot(...half),1e-9);
  const eye=[Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation)];
  const x=[Math.cos(yaw),0,-Math.sin(yaw)];
  const y=[-Math.sin(yaw)*Math.sin(elevation),Math.cos(elevation),-Math.cos(yaw)*Math.sin(elevation)];
  // Circular framing avoids zoom jumps as the user orbits the assembly.
  const span=radius*1.12/zoom;
  const w=span*Math.max(1,aspect),h=span*Math.max(1,1/aspect),d=radius*5;
  if(perspective){
    // Same picture size at the centre as the parallel view, 35 degree lens.
    const D=radius*1.12/Math.sin(17.5*Math.PI/180),near=D-radius*1.02,far=D+radius*1.02,a=(far+near)/(far-near),b=-2*far*near/(far-near),m=[];
    for(let i=0;i<3;i++)m.push(x[i]*D/w,y[i]*D/h,-eye[i]*a,-eye[i]);
    const c=D+dot(eye,center);
    m.push(-dot(x,center)*D/w,-dot(y,center)*D/h,c*a+b,c);
    return {center,eye,x,y,w,h,d:D,m,perspective:true};
  }
  const m=[];
  for(let i=0;i<3;i++)m.push(x[i]/w,y[i]/h,-eye[i]/d,0);
  m.push(-dot(x,center)/w,-dot(y,center)/h,dot(eye,center)/d,1);
  return {center,eye,x,y,w,h,d,m};
}
export function rayAt(cam,x,y) {
  if(cam.perspective)return {origin:cam.center.map((v,i)=>v+cam.eye[i]*cam.d),
    direction:cam.eye.map((v,i)=>-v*cam.d+cam.x[i]*cam.w*x+cam.y[i]*cam.h*y)};
  return {origin:cam.center.map((v,i)=>v+cam.x[i]*cam.w*x+cam.y[i]*cam.h*y+cam.eye[i]*cam.d),
    direction:cam.eye.map(v=>-v)};
}

const vertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
uniform mat4 clip;
uniform mat4 shadowClip;
uniform mat3 rotation;
out vec3 N;
out vec3 bary;
out vec3 lightSpace;
void main() {
  gl_Position=clip*vec4(pos,1.);
  N=rotation*normal;
  lightSpace=(shadowClip*vec4(pos,1.)).xyz*.5+.5;
  bary=vec3(0.); bary[gl_VertexID%3]=1.;
}`;
const pixel=`#version 300 es
precision highp float;
in vec3 N;
in vec3 bary;
in vec3 lightSpace;
uniform vec3 tint;
uniform vec3 viewDir;
uniform vec3 lightDir;
uniform sampler2D shadowMap;
uniform float useShadow;
uniform float wire;
uniform float highlight;
uniform vec3 surface; // metalness, roughness, 1 when declared in source
out vec4 outputColor;
float occlusion(float nl) {
  if (useShadow<0.5 || any(lessThan(lightSpace,vec3(0.))) || any(greaterThan(lightSpace,vec3(1.))))return 1.;
  vec2 stepUV=1./vec2(textureSize(shadowMap,0));
  float cov=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    float d=texture(shadowMap,lightSpace.xy+stepUV*vec2(float(i),float(j))).r;
    cov+=step(lightSpace.z-.00048-.0011*(1.-nl),d);
  }
  return .37+.63*cov/9.;
}
void main(){
 vec3 n=normalize(N);
 float nl=max(0.,dot(n,lightDir));
 float visibility=occlusion(nl);
 float edge=1.-max(0.,dot(n,viewDir));
 vec3 base=pow(tint,vec3(2.2));
 vec3 h=normalize(lightDir+viewDir);
 vec3 fill=normalize(vec3(.7,.36,-.55));
 float sheen=pow(max(0.,dot(n,h)),38.)*.39*visibility;
 float band=pow(max(0.,dot(n,normalize(viewDir+fill))),16.)*.19;
 vec3 value=base*(.34+.19*n.y+nl*.79*visibility+.32*max(0.,dot(n,fill)))+
   vec3(.76,.89,1.)*(sheen+band+.21*pow(edge,3.)) +vec3(.006,.01,.016);
 if(surface.z>.5){
   // Preview of declared metalness and roughness under a fixed studio sky.
   float m=surface.x,r=max(surface.y,.05),a=r*r,a2=a*a;
   float nv=max(dot(n,viewDir),.001),nh=max(dot(n,h),0.),vh=max(dot(viewDir,h),0.);
   vec3 f0=mix(vec3(.04),base,m),f=f0+(1.-f0)*pow(1.-vh,5.);
   float q=nh*nh*(a2-1.)+1.,k=(r+1.)*(r+1.)/8.;
   float spec=a2/(3.14159*q*q)*.25/((nl*(1.-k)+k)*(nv*(1.-k)+k));
   vec3 refl=reflect(-viewDir,n);
   float blur=mix(.04,.9,r);
   vec3 sky=mix(vec3(.10,.11,.12),vec3(.92,.96,1.),smoothstep(-blur,blur,refl.y-.05));
   sky+=vec3(.9)*(1.-r)*smoothstep(.72-blur*.5,.80+blur*.2,dot(refl,fill));
   vec3 fe=f0+(max(vec3(1.-r),f0)-f0)*pow(1.-nv,5.);
   value=base*(1.-m)*(.36+.17*n.y+nl*.85*visibility+.26*max(0.,dot(n,fill)))
     +f*min(spec,24.)*nl*visibility*1.4+sky*fe*mix(.55,1.,visibility);
 }
 vec3 rgb=pow(max(value,vec3(0.)),vec3(1./2.2));
 rgb=mix(rgb,vec3(1.,.58,.12),highlight*(.39+.43*edge));
 vec3 t=smoothstep(vec3(0.),fwidth(bary)*1.05,bary);
 rgb=mix(vec3(.05,.125,.15),mix(rgb,vec3(.86,.95,.96),.18*wire),mix(1.,min(min(t.x,t.y),t.z),.8*wire));
 outputColor=vec4(rgb,1.);
}`;
const depthVertex=`#version 300 es
layout(location=0) in vec3 pos;
uniform mat4 clip;
void main(){gl_Position=clip*vec4(pos,1.);}`;
const depthPixel=`#version 300 es
precision highp float;
void main(){}`;

// Dialect 0.6: one draw call per distinct mesh. Each instance carries its pose,
// color with opacity, [metalness, roughness, declared, glow] and highlight.
const STRIDE=25;
const instancedVertex=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
layout(location=2) in mat4 model;
layout(location=6) in vec4 color;
layout(location=7) in vec4 look;
layout(location=8) in float selected;
uniform mat4 clip;
uniform mat4 shadowClip;
out vec3 N;
out vec3 bary;
out vec3 lightSpace;
flat out vec4 tintA;
flat out vec4 lookA;
flat out float highlight;
void main() {
  vec4 world=model*vec4(pos,1.);
  gl_Position=clip*world;
  N=mat3(model)*normal;
  lightSpace=(shadowClip*world).xyz*.5+.5;
  bary=vec3(0.); bary[gl_VertexID%3]=1.;
  tintA=color; lookA=look; highlight=selected;
}`;
const swap=(text,from,to)=>{if(!text.includes(from))throw Error('Shader source changed: '+from);return text.replace(from,to)};
const instancedPixel=[
  ['uniform vec3 tint;','flat in vec4 tintA;'],['uniform float highlight;','flat in float highlight;'],
  [/uniform vec3 surface;[^\n]*/.exec(pixel)[0],'flat in vec4 lookA;'],
  ['void main(){','void main(){\n vec3 tint=tintA.rgb,surface=lookA.xyz;'],
  [' vec3 rgb=pow(max(value',' value=mix(value,base*1.6,lookA.w);\n vec3 rgb=pow(max(value'],
  ['outputColor=vec4(rgb,1.);','outputColor=vec4(rgb,mix(tintA.a,1.,.6*highlight));']
].reduce((text,[from,to])=>swap(text,from,to),pixel);
const instancedDepth=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=2) in mat4 model;
uniform mat4 clip;
void main(){gl_Position=clip*(model*vec4(pos,1.));}`;

function program(gl,v,f) {
  const p=gl.createProgram();
  if(!p)throw Error('Graphics program allocation failed.');
  try {
    for(const [type,source] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
      const s=gl.createShader(type);
      if(!s)throw Error('Shader allocation failed.');
      try {
        gl.shaderSource(s,source);gl.compileShader(s);
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(p,s);
      }finally{gl.deleteShader(s);}
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    return p;
  } catch(e){gl.deleteProgram(p);throw e;}
}

function renderData(mesh) {
  const normals=cornerNormals(mesh), data=new Float32Array(mesh.indices.length*6);
  mesh.indices.forEach((vertex,i)=>{data.set(mesh.positions[vertex],i*6);data.set(normals[i],i*6+3);});
  return data;
}

function gpuMesh(gl,mesh) {
  const data=renderData(mesh);
  const vao=gl.createVertexArray(), buffer=gl.createBuffer();
  try{
    if(!vao || !buffer)throw Error('Graphics memory unavailable.');
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for(let k=0;k<2;k++){
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k,3,gl.FLOAT,false,24,k*12);
    }
    gl.bindVertexArray(null);
    if(gl.getError()!==gl.NO_ERROR || gl.isContextLost())throw Error('Graphics upload failed.');
    return {vao,buffer,count:mesh.indices.length,bytes:data.byteLength};
  }catch(e){gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);throw e;}
}

function release(gl,bank,keep=null) {
  for(const [mesh,entry] of bank){if(keep?.get(mesh)===entry)continue;gl.deleteVertexArray(entry.vao);gl.deleteBuffer(entry.buffer);}
  bank.clear();
}

export class View {
  constructor(canvas) {
    this.canvas=canvas;
    this.bank=new Map();
    this.shading='solid';
    this.camera={yaw:.48,elevation:.68,zoom:1};
    this.last=null;
    this.gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
    if (this.gl) this.init();
  }
  init(){
    const g=this.gl;
    this.main=program(g,vertex,pixel);this.depth=program(g,depthVertex,depthPixel);
    this.locs=Object.fromEntries(['clip','shadowClip','rotation','viewDir','lightDir','useShadow','wire','highlight','surface','tint','shadowMap']
      .map(k=>[k,g.getUniformLocation(this.main,k)]));
    this.depthClip=g.getUniformLocation(this.depth,'clip');
    this.many=program(g,instancedVertex,instancedPixel);this.manyDepth=program(g,instancedDepth,depthPixel);
    this.manyLocs=Object.fromEntries(['clip','shadowClip','viewDir','lightDir','useShadow','wire','shadowMap'].map(k=>[k,g.getUniformLocation(this.many,k)]));
    this.manyDepthClip=g.getUniformLocation(this.manyDepth,'clip');
    this.instances=g.createBuffer();this.batch=null;
    this.shadowSize=1024;
    this.depthTexture=g.createTexture();this.fb=g.createFramebuffer();
    g.bindTexture(g.TEXTURE_2D,this.depthTexture);
    g.texImage2D(g.TEXTURE_2D,0,g.DEPTH_COMPONENT24,this.shadowSize,this.shadowSize,0,g.DEPTH_COMPONENT,g.UNSIGNED_INT,null);
    for(const key of [g.TEXTURE_MAG_FILTER,g.TEXTURE_MIN_FILTER])g.texParameteri(g.TEXTURE_2D,key,g.NEAREST);
    for(const key of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,key,g.CLAMP_TO_EDGE);
    g.bindFramebuffer(g.FRAMEBUFFER,this.fb);
    g.framebufferTexture2D(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.TEXTURE_2D,this.depthTexture,0);
    g.drawBuffers([g.NONE]);g.readBuffer(g.NONE);
    this.shadows=g.checkFramebufferStatus(g.FRAMEBUFFER)===g.FRAMEBUFFER_COMPLETE;
    g.bindFramebuffer(g.FRAMEBUFFER,null);
    g.enable(g.DEPTH_TEST);g.enable(g.CULL_FACE);g.cullFace(g.BACK);
    g.clearColor(0,0,0,0);
    this.bank=new Map();this.last=null;
  }
  get ready(){return Boolean(this.gl&&!this.gl.isContextLost());}
  stage(snapshot,reuse=false) {
    const bank=new Map(),g=this.gl;
    if(this.ready)try{
      for(const part of snapshot.parts)
        if(!bank.has(part.mesh))bank.set(part.mesh,(reuse&&this.bank.get(part.mesh))||gpuMesh(g,part.mesh));
    }catch(e){release(g,bank,this.bank);throw e;}
    return bank;
  }
  cancel(bank){if(this.gl)release(this.gl,bank,bank===this.bank?null:this.bank);}
  adopt(bank){
    const old=this.bank;this.bank=bank;if(old!==bank)release(this.gl,old,bank);this.last=null;
  }
  commitStagedFrame(next,bank,time,key,previous){
    const old=this.bank,oldLast=this.last;
    this.bank=bank;this.last=null;
    try{
      if(!this.ready)throw Error('WebGL context unavailable.');
      this.draw(next,time,key);
      if(!this.ready||!this.last||this.gl.getError()!==this.gl.NO_ERROR)throw Error('Staged frame failed.');
    }catch(e){
      this.bank=old;this.last=oldLast;release(this.gl,bank,old);
      if(previous?.snapshot&&this.ready){try{this.draw(previous.snapshot,previous.time,previous.key);if(!this.ready||!this.last||this.gl.getError()!==this.gl.NO_ERROR)this.last=null}catch{this.last=null}}
      else this.last=null;
      throw e;
    }
    release(this.gl,old,bank);
  }

  get bytes(){let n=0;for(const b of this.bank.values())n+=b.bytes;return n;}
  draw(snapshot,time,key){
    if(!this.ready){this.last=null;return;}
    const g=this.gl, canvas=this.canvas;
    const scale=Math.min(devicePixelRatio||1,2,2600/Math.max(1,canvas.clientWidth,canvas.clientHeight));
    const width=Math.max(1,Math.round(canvas.clientWidth*scale));
    const height=Math.max(1,Math.round(canvas.clientHeight*scale));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const frame=this.last&&!snapshot.animated&&this.last.snapshot===snapshot&&this.last.frame.time===time?this.last.frame:frameAt(snapshot,time);
    const {yaw,elevation,zoom,perspective}=this.camera;
    const camera=cameraFor(motionBounds(snapshot),width/height,yaw,elevation,zoom,perspective);
    const light=cameraFor(motionBounds(snapshot),1,-.83,1.07,.85);
    const items=frame.items;
    if(snapshot.scale==='large'){this.drawMany(snapshot,frame,key,camera,light,width,height);return;}
    if(this.shadows){
      g.bindFramebuffer(g.FRAMEBUFFER,this.fb);g.viewport(0,0,this.shadowSize,this.shadowSize);
      g.useProgram(this.depth);
      g.clear(g.DEPTH_BUFFER_BIT);
      for(const {part,model} of items){
        const r=this.bank.get(part.mesh);
        g.bindVertexArray(r.vao);g.uniformMatrix4fv(this.depthClip,false,multiply(light.m,model));
        g.drawArrays(g.TRIANGLES,0,r.count);
      }
    }
    g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,width,height);
    g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
    g.useProgram(this.main);
    const u=this.locs;
    g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,this.depthTexture);
    g.uniform1i(u.shadowMap,0);g.uniform1f(u.useShadow,this.shadows?1:0);
    g.uniform1f(u.wire,this.shading==='wire'?1:0);
    g.uniform3fv(u.viewDir,camera.eye);g.uniform3fv(u.lightDir,light.eye);
    for(const {part,model:m} of items){
      const r=this.bank.get(part.mesh);g.bindVertexArray(r.vao);
      g.uniformMatrix4fv(u.clip,false,multiply(camera.m,m));
      g.uniformMatrix4fv(u.shadowClip,false,multiply(light.m,m));
      g.uniformMatrix3fv(u.rotation,false,[...m.slice(0,3),...m.slice(4,7),...m.slice(8,11)]);
      g.uniform3fv(u.tint,[1,3,5].map(i=>parseInt(part.color.slice(i,i+2),16)/255));
      g.uniform3f(u.surface,...(part.material??[0,.65]),part.material?1:0);
      g.uniform1f(u.highlight,key===part.id?1:0);
      g.drawArrays(g.TRIANGLES,0,r.count);
    }
    g.bindVertexArray(null);
    if(!this.ready||g.getError()!==g.NO_ERROR){this.last=null;throw Error('Graphics draw failed.')}
    this.last={frame,camera,snapshot};
  }
  // Sort instances by mesh: opaque groups first, then see-through parts.
  prepareBatch(snapshot,frame,key){
    const old=this.batch;
    if(old&&old.snapshot===snapshot&&old.frame===frame&&old.key===key)return old;
    const opaque=new Map(),clear=[];
    for(const item of frame.items){
      if((item.part.material?.[2]??1)<1)clear.push(item);
      else if(opaque.has(item.part.mesh))opaque.get(item.part.mesh).push(item);
      else opaque.set(item.part.mesh,[item]);
    }
    const data=new Float32Array((frame.items.length)*STRIDE),groups=[];let n=0;
    const put=({part,model})=>{
      const m=part.material,at=n++*STRIDE;
      data.set(model,at);
      data.set([1,3,5].map(i=>parseInt(part.color.slice(i,i+2),16)/255),at+16);
      data.set([m?.[2]??1,m?.[0]??0,m?.[1]??.65,m?1:0,part.glow??0,key===part.id?1:0],at+19);
    };
    for(const [mesh,list] of opaque){groups.push({mesh,first:n,count:list.length});list.forEach(put);}
    const last=clear.map(item=>{const center=item.bounds[0].map((v,i)=>(v+item.bounds[1][i])/2),group={mesh:item.part.mesh,first:n,count:1,center,solid:item.part.material[2]>=.5};put(item);return group;});
    const g=this.gl;g.bindBuffer(g.ARRAY_BUFFER,this.instances);g.bufferData(g.ARRAY_BUFFER,data,g.DYNAMIC_DRAW);
    return this.batch={snapshot,frame,key,groups,last};
  }
  drawGroup({mesh,first,count}){
    const g=this.gl,r=this.bank.get(mesh);
    g.bindVertexArray(r.vao);g.bindBuffer(g.ARRAY_BUFFER,this.instances);
    for(const [location,size,offset] of [[2,4,0],[3,4,4],[4,4,8],[5,4,12],[6,4,16],[7,4,20],[8,1,24]]){
      g.enableVertexAttribArray(location);g.vertexAttribDivisor(location,1);
      g.vertexAttribPointer(location,size,g.FLOAT,false,STRIDE*4,(first*STRIDE+offset)*4);
    }
    g.drawArraysInstanced(g.TRIANGLES,0,r.count,count);
  }
  drawMany(snapshot,frame,key,camera,light,width,height){
    const g=this.gl,u=this.manyLocs,{groups,last}=this.prepareBatch(snapshot,frame,key);
    if(this.shadows){
      g.bindFramebuffer(g.FRAMEBUFFER,this.fb);g.viewport(0,0,this.shadowSize,this.shadowSize);
      g.useProgram(this.manyDepth);g.clear(g.DEPTH_BUFFER_BIT);g.uniformMatrix4fv(this.manyDepthClip,false,light.m);
      for(const group of groups)this.drawGroup(group);
      for(const group of last)if(group.solid)this.drawGroup(group);
    }
    g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,width,height);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
    g.useProgram(this.many);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,this.depthTexture);
    g.uniform1i(u.shadowMap,0);g.uniform1f(u.useShadow,this.shadows?1:0);g.uniform1f(u.wire,this.shading==='wire'?1:0);
    g.uniform3fv(u.viewDir,camera.eye);g.uniform3fv(u.lightDir,light.eye);
    g.uniformMatrix4fv(u.clip,false,camera.m);g.uniformMatrix4fv(u.shadowClip,false,light.m);
    for(const group of groups)this.drawGroup(group);
    if(last.length){
      g.enable(g.BLEND);g.blendFuncSeparate(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA,g.ONE,g.ONE_MINUS_SRC_ALPHA);g.depthMask(false);
      for(const group of [...last].sort((a,b)=>dot(a.center,camera.eye)-dot(b.center,camera.eye)))this.drawGroup(group);
      g.depthMask(true);g.disable(g.BLEND);
    }
    g.bindVertexArray(null);
    if(!this.ready||g.getError()!==g.NO_ERROR){this.last=null;throw Error('Graphics draw failed.')}
    this.last={frame,camera,snapshot};
  }
  hit(x,y){
    if(!this.last||!this.ready)return null;
    const ray=rayAt(this.last.camera,x,y);
    return pickFrame(this.last.frame,ray.origin,ray.direction);
  }
  dispose(){
    if(this.gl){
      this.cancel(this.bank);
      this.gl.deleteFramebuffer(this.fb);this.gl.deleteTexture(this.depthTexture);
      this.gl.deleteBuffer(this.instances);this.gl.deleteProgram(this.many);this.gl.deleteProgram(this.manyDepth);
      this.gl.deleteProgram(this.main);this.gl.deleteProgram(this.depth);
    }
    this.last=null;
  }
}
