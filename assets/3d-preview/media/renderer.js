import { getScene } from "./geometry.js";

const vertex = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute float aShade;
attribute float aGroup;
attribute vec3 aExpansion;
uniform mat4 uCamera;
uniform mat4 uLight;
uniform vec3 uDeform;
varying vec3 vPos, vNormal;
varying vec4 vShadow;
varying float vShade, vGroup;
void main() {
  vec4 p=vec4(aPos,1.0);
  // Shared by the visible, depth and selection passes.
  if (aGroup>.5 && aGroup<1.5) {
    p.y += uDeform.x;
    p.x -= uDeform.y;
  } else if (aGroup>1.5 && aGroup<2.5) {
    p.y += .44*uDeform.x;
    p.xyz += uDeform.z*aExpansion;
  }
  gl_Position=uCamera*p;
  vPos=aPos;
  vNormal=aNormal;
  vShadow=uLight*p;
  vShade=aShade;
  vGroup=aGroup;
}`;
const depthFragment=`
precision highp float;
void main() {
  float d=gl_FragCoord.z;
  gl_FragColor=vec4(floor(d*255.0)/255.0,fract(d*255.0),0.0,1.0);
}`;
const fragment = `
precision highp float;
uniform vec3 uEye, uSun;
uniform vec3 uPrimary, uSecondary, uMatrix;
uniform bool uTissue, uPicking;
uniform float uActive, uMapSize;
uniform float uProgress;
uniform sampler2D uShadow;
varying vec3 vPos, vNormal;
varying vec4 vShadow;
varying float vShade,vGroup;
float grain(vec3 p){
  p=fract(p*.1031); p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float shadow(vec3 n) {
  vec3 q=vShadow.xyz*.5+.5;
  if(q.x<.01||q.y<.01||q.x>.99||q.y>.99)return 1.0;
  float lit=0.0;
  float bias=.00034+.00065*(1.0-clamp(dot(n,uSun),0.0,1.0));
  for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
    vec2 rg=texture2D(uShadow,q.xy+vec2(float(i),float(j))*1.45/uMapSize).rg;
    lit+=step(q.z-bias,rg.x+rg.y/255.0);
  }
  return lit/25.0;
}
void main(){
  if(uPicking) {
    vec3 id = vGroup < 1.5 ? vec3(1,0,0) : (vGroup < 2.5 ? vec3(0,1,0) : vec3(0,0,1));
    gl_FragColor=vec4(id, 1.0);
    return;
  }
  vec3 n=normalize(vNormal);
  if(dot(n,uEye)<0.0)n=-n;
  float light=shadow(n);
  if(vGroup<.5) {
    float floorShade=1.0-(1.0-light)*.125;
    gl_FragColor=vec4(vec3(floorShade),1.0);
    return;
  }
  vec3 base = vGroup < 1.5 ? uPrimary : (vGroup < 2.5 ? uSecondary : uMatrix);
  float roughness = .64;
  if (uTissue && vGroup < 1.5) {
    // The cut face exposes darker nuclei inside the rose-colored epithelium.
    base = mix(vec3(.41,.16,.28), base, smoothstep(.34,.55,vShade));
    base = mix(base, vec3(.99,.83,.79), smoothstep(.62,.82,vShade)*.62);
  } else if (uTissue && vGroup < 2.5) {
    base = mix(base, vec3(.28,.69,.67), smoothstep(.32,.48,vShade)*.50);
    roughness = .49;
  } else if (!uTissue && vGroup > 1.5) {
    base = mix(base * vec3(.78,.71,.63), vec3(.99,.73,.31), smoothstep(.33,.60,vShade));
    vec3 detail = vShade < .4 ? vec3(.79,.38,.09) : (vShade > .56 ? vec3(.96,.69,.24) : vec3(.54,.64,.65));
    base = mix(base,detail,smoothstep(2.0,3.0,uProgress));
    roughness = .46;
  } else {
    base *= .83 + .29*vShade;
  }
  // Side lighting and the shadow map reveal the shape of the actual mesh.
  float diffuse = max(dot(n,uSun),0.0);
  float facing = max(dot(n,uEye),0.0);
  float sky = .5+.5*n.y;
  float illumination = .56+.18*sky+.38*light*diffuse;
  float highlight = pow(max(dot(n,normalize(uSun+uEye)),0.0),mix(55.0,16.0,roughness));
  vec3 color = base*illumination;
  color += vec3(1.0,.95,.90)*highlight*light*.13;
  color += base*.055*pow(1.0-facing,2.0);
  color += vec3(.012)*(grain(floor(vPos*115.0))-.5);
  if (!uTissue && vGroup>1.5) {
    float context = 1.0-smoothstep(.0,1.0,abs(uProgress-1.0));
    color = mix(color,vec3(.96,.96,.94),.52*context);
  }
  if (uActive > .5 && abs(vGroup-uActive) > .4) {
    color = mix(color, vec3(.97,.97,.96), .67);
  }
  gl_FragColor = vec4(clamp(color,0.0,1.0),1.0);
}`;
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const lerp = (a,b,t) => a+(b-a)*t;
const clamp = (value,min,max) => Math.min(max, Math.max(min,value));

function camera(right, up, eye, w, h, target) {
  return new Float32Array([
    right[0]*w,up[0]*h,-eye[0]/9,0,
    right[1]*w,up[1]*h,-eye[1]/9,0,
    right[2]*w,up[2]*h,-eye[2]/9,0,
    -dot(right,target)*w,-dot(up,target)*h,dot(eye,target)/9,1
  ]);
}
function axes(yaw,pitch){
  const sa=Math.sin(yaw),ca=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
  return [[ca,0,-sa],[-sa*sp,cp,-ca*sp],[sa*cp,sp,ca*cp]];
}
function program(gl, vs, fs) {
  const stages = [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]].map(([type,src])=>{
    const sh=gl.createShader(type);
    gl.shaderSource(sh,src); gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  });
  const p=gl.createProgram();
  stages.forEach(sh=>gl.attachShader(p,sh));gl.linkProgram(p);
  stages.forEach(sh=>gl.deleteShader(sh));
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
  return p;
}
export function createRenderer(canvas,kind){
  const gl=canvas.getContext("webgl",{alpha:false,antialias:true,depth:true,preserveDrawingBuffer:false});
  if(!gl)throw new Error("WebGL unavailable");
  const scene=getScene(kind), main=program(gl,vertex,fragment), depth=program(gl,vertex,depthFragment);
  const mesh=gl.createBuffer(), floor=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,mesh);gl.bufferData(gl.ARRAY_BUFFER,scene.vertices,gl.STATIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,scene.indices,gl.STATIC_DRAW);
  const expansionBuffer = scene.expansion ? gl.createBuffer() : null;
  if (expansionBuffer) {
    gl.bindBuffer(gl.ARRAY_BUFFER,expansionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,scene.expansion,gl.STATIC_DRAW);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,floor);
  const ground=[[-7,-7],[-7,7],[7,-7],[7,-7],[-7,7],[7,7]].flatMap(([x,z])=>[x,scene.floor,z,0,1,0,1,0]);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(ground),gl.STATIC_DRAW);
  const count=scene.indices.length;
  const size=1024, target=gl.createFramebuffer(),tex=gl.createTexture(),zbuf=gl.createRenderbuffer();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.NEAREST);
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,zbuf);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,zbuf);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error("Shadow target unavailable");
  gl.enable(gl.DEPTH_TEST);gl.clearColor(1,1,1,1);
  function bind(program,buffer) {
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [attr,n,offset] of [["aPos",3,0],["aNormal",3,3],["aShade",1,6],["aGroup",1,7]]) {
      const slot=gl.getAttribLocation(program,attr);
      if(slot<0)continue;
      gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,n,gl.FLOAT,false,32,offset*4);
    }
    const expansion = gl.getAttribLocation(program,"aExpansion");
    if (expansion >= 0) {
      if (buffer === mesh && expansionBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER,expansionBuffer);
        gl.enableVertexAttribArray(expansion);
        gl.vertexAttribPointer(expansion,3,gl.FLOAT,false,0,0);
      } else {
        gl.disableVertexAttribArray(expansion);
        gl.vertexAttrib3f(expansion,0,0,0);
      }
    }
  }
  const sun=axes(-.85,.99);
  const light=camera(...sun,.34,.34,[0,0,0]);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(main);
  gl.uniform1i(gl.getUniformLocation(main,"uTissue"),kind==="tissue");
  gl.uniform3fv(gl.getUniformLocation(main,"uPrimary"),scene.colors[0]);
  gl.uniform3fv(gl.getUniformLocation(main,"uSecondary"),scene.colors[1]);
  gl.uniform3fv(gl.getUniformLocation(main,"uMatrix"),scene.colors[2]);
  const pickMode = gl.getUniformLocation(main,"uPicking");
  gl.uniformMatrix4fv(gl.getUniformLocation(main,"uLight"),false,light);
  gl.uniform3fv(gl.getUniformLocation(main,"uSun"),sun[2]);gl.uniform1f(gl.getUniformLocation(main,"uMapSize"),size);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(gl.getUniformLocation(main,"uShadow"),0);
  const deform = new Float32Array(3);
  const depthDeform = gl.getUniformLocation(depth,"uDeform");
  const viewDeform = gl.getUniformLocation(main,"uDeform");
  const depthCamera = gl.getUniformLocation(depth,"uCamera");
  const viewProgress = gl.getUniformLocation(main,"uProgress");
  let progress = 0, frame = scene.frames[0], shadowDirty = true;
  let orbitYaw = 0, orbitPitch = 0, active = 0, magnification = 1;
  let view, half, aspect;

  function setProgress(value, snapCamera = true) {
    if (!Number.isFinite(value)) return;
    const previous = progress;
    progress = clamp(value,0,scene.frames.length-1);
    const lo = Math.floor(progress), hi = Math.ceil(progress);
    const a = scene.frames[lo], b = scene.frames[hi];
    const t = progress-lo;
    const blend = t*t*(3-2*t);
    frame = {
      target: a.target.map((v,i) => lerp(v,b.target[i],blend)),
      // Geometric interpolation gives a constant perceived rate of magnification.
      half: Math.exp(lerp(Math.log(a.half),Math.log(b.half),blend)),
      yaw: lerp(a.yaw,b.yaw,blend), pitch: lerp(a.pitch,b.pitch,blend)
    };
    const amounts = ["lift","separation","expansion"];
    amounts.forEach((key,i) => {
      const amount = Math.fround(lerp(a[key] || 0,b[key] || 0,blend));
      if (deform[i] !== amount) shadowDirty = true;
      deform[i] = amount;
    });
    if (snapCamera && progress !== previous) {
      // Retain the examined pose at the start of travel, relaxing its offsets
      // proportionally over the remaining distance to the next authored view.
      const stop = progress > previous ? Math.floor(previous)+1 : Math.ceil(previous)-1;
      const retain = Math.max(0,1-Math.abs((progress-previous)/(stop-previous)));
      orbitYaw *= retain;
      orbitPitch *= retain;
      magnification = Math.pow(magnification,retain);
    }
    active = 0;
    render();
  }

  function updateShadow() {
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.useProgram(depth);
    gl.uniformMatrix4fv(depthCamera,false,light);
    gl.uniform3fv(depthDeform,deform);
    bind(depth,mesh);
    gl.viewport(0,0,size,size);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.useProgram(main);
    shadowDirty = false;
  }

  function render(){
    if (shadowDirty) updateShadow();
    const ratio=Math.min(2,window.devicePixelRatio||1);
    const w=Math.max(2,Math.round(canvas.clientWidth*ratio)),h=Math.max(2,Math.round(canvas.clientHeight*ratio));
    if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
    view=axes(frame.yaw+orbitYaw,clamp(frame.pitch+orbitPitch,.08,1.34));
    aspect=w/h;
    half=Math.max(frame.half,frame.half*aspect/1.5)/magnification;
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(gl.getUniformLocation(main,"uCamera"),false,camera(...view,1/half,aspect/half,frame.target));
    gl.uniform3fv(viewDeform,deform);
    gl.uniform1f(viewProgress,progress);
    gl.uniform3fv(gl.getUniformLocation(main,"uEye"),view[2]);gl.uniform1f(gl.getUniformLocation(main,"uActive"),active);
    bind(main,floor);gl.drawArrays(gl.TRIANGLES,0,6);
    bind(main,mesh);gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
  }
  function pick(clientX,clientY) {
    const bounds = canvas.getBoundingClientRect();
    const x = Math.floor((clientX-bounds.left)*canvas.width/bounds.width);
    const y = canvas.height-1-Math.floor((clientY-bounds.top)*canvas.height/bounds.height);
    if (x<0 || x>=canvas.width || y<0 || y>=canvas.height) return 0;
    // Draw the group identifier only at the requested pixel. The normal frame is
    // restored before the browser composites, so selection never flashes onscreen.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x,y,1,1);
    gl.uniform1i(pickMode,1);
    gl.clearColor(0,0,0,1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bind(main,mesh);
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
    const pixel = new Uint8Array(4);
    gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    gl.uniform1i(pickMode,0);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(1,1,1,1);
    render();
    const strongest = Math.max(pixel[0],pixel[1],pixel[2]);
    return strongest === 0 ? 0 : pixel.indexOf(strongest) + 1;
  }
  function zoom(factor) {
    magnification = Math.min(1.8,Math.max(.75,magnification*factor));
    render();
  }
  function getLandmark() {
    const chapter = Math.round(progress);
    const {anchor,label} = scene.frames[chapter];
    // Hide the leader line while the camera travels, and outside the annotated orientation.
    if (!anchor || Math.abs(progress-chapter)>.045 || Math.abs(orbitYaw)>.32 || Math.abs(orbitPitch)>.22) return null;
    const delta = anchor.map((v,i) => v-frame.target[i]);
    const x = .5+.5*dot(view[0],delta)/half;
    const y = .5-.5*dot(view[1],delta)*aspect/half;
    return x>.06 && x<.94 && y>.09 && y<.91 ? {x,y,label} : null;
  }
  function reset(){orbitYaw=0;orbitPitch=0;active=0;magnification=1;render();}
  function rotate(x,y){
    orbitYaw = Math.atan2(Math.sin(orbitYaw+x),Math.cos(orbitYaw+x));
    orbitPitch=clamp(frame.pitch+orbitPitch+y,.08,1.34)-frame.pitch;
    render();
  }
  function focus(i){active=i;render();}
  function dispose(){gl.deleteBuffer(mesh);gl.deleteBuffer(indexBuffer);if(expansionBuffer)gl.deleteBuffer(expansionBuffer);gl.deleteBuffer(floor);gl.deleteTexture(tex);gl.deleteFramebuffer(target);gl.deleteRenderbuffer(zbuf);gl.deleteProgram(depth);gl.deleteProgram(main); gl.getExtension("WEBGL_lose_context")?.loseContext();}
  render();
  return {render,reset,rotate,focus,pick,zoom,setProgress,getLandmark,dispose};
}
