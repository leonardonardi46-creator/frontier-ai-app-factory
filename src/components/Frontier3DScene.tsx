"use client";
import { useEffect, useRef } from "react";

const vertexShader = "#version 300 es\nin vec3 aPosition; in vec3 aColor; in vec3 aPivot; in float aAnimated; uniform mat4 uProjection; uniform mat4 uView; uniform float uTime; out vec3 vColor; out float vDepth; out vec3 vWorld;\nvoid main(){ vec3 p=aPosition; if(aAnimated>0.5){ float a=sin(uTime*.42)*.13; vec3 q=p-aPivot; p=vec3(q.x*cos(a)-q.z*sin(a),q.y+sin(uTime*1.25)*.20,q.x*sin(a)+q.z*cos(a))+aPivot; } vWorld=p; vec4 v=uView*vec4(p,1.); gl_Position=uProjection*v; vDepth=clamp((-v.z-7.)/34.,0.,1.); vColor=aColor; }";
const fragmentShader = "#version 300 es\nprecision highp float; in vec3 vColor; in float vDepth; in vec3 vWorld; uniform float uTime; out vec4 outColor; void main(){ float fog=smoothstep(.08,.95,vDepth); vec3 c=mix(vColor,vec3(.018,.035,.075),fog*.78); float t=uTime; vec3 lightPos=vec3(sin(t*.317+sin(t*.071)*1.73)*10.0,3.8+sin(t*.463+cos(t*.113))*4.8,cos(t*.239+sin(t*.053)*1.91)*8.0); float radius=length(vWorld-lightPos); float core=exp(-radius*radius*.42); float spill=exp(-radius*radius*.055); float movingWash=exp(-dot(vWorld.xz-lightPos.xz,vWorld.xz-lightPos.xz)*.095)*exp(-abs(vWorld.y-lightPos.y)*.115); float flicker=.88+.12*sin(t*8.7+vWorld.x*1.7+vWorld.z*.8); c+=vec3(.04,1.0,.13)*(core*1.15+spill*.28+movingWash*.20)*flicker; float streak=exp(-pow(length(vWorld.xz-lightPos.xz)*.62,2.0))*exp(-abs(vWorld.y-lightPos.y)*.055); c+=vec3(.025,.72,.10)*streak*.32; outColor=vec4(c,1.); }";

function projection(fov:number,aspect:number,near:number,far:number){
 const f=1/Math.tan(fov/2),nf=1/(near-far);
 return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0]);
}
function view(x:number,y:number,z:number){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1]);}
function box(out:number[],x:number,y:number,z:number,w:number,h:number,d:number,c:[number,number,number],pivot:[number,number,number]=[0,0,0],animated=false){
 const x0=x-w/2,x1=x+w/2,y0=y-h/2,y1=y+h/2,z0=z-d/2,z1=z+d/2;
 const faces=[[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]]];
 const order=[0,1,2,0,2,3];
 for(const face of faces)for(const i of order){const p=face[i];out.push(p[0],p[1],p[2],c[0],c[1],c[2],pivot[0],pivot[1],pivot[2],animated?1:0);}
}
function line(out:number[],a:[number,number,number],b:[number,number,number],c:[number,number,number]){
 const dx=Math.abs(b[0]-a[0]), dz=Math.abs(b[2]-a[2]);
 box(out,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,Math.max(dx,.018),.018,Math.max(dz,.018),c);
}
function triangle(out:number[],a:[number,number,number],b:[number,number,number],c:[number,number,number],color:[number,number,number],pivot:[number,number,number],animated:boolean){
 for(const p of [a,b,c])out.push(p[0],p[1],p[2],color[0],color[1],color[2],pivot[0],pivot[1],pivot[2],animated?1:0);
}
function flyingCraft(out:number[],cx:number,cy:number,cz:number,scale:number,pivot:[number,number,number]){
 const P=(x:number,y:number,z:number):[number,number,number]=>[cx+x*scale,cy+y*scale,cz+z*scale];
 const nose=P(0,0,1.8),tail=P(0,0,-1.15),left=P(-1.9,0,-.55),right=P(1.9,0,-.55),top=P(0,.34,-.05),bottom=P(0,-.2,-.05);
 const hull:[number,number,number][]=[[.18,.035,.28],[.48,.08,.42],[.12,.66,.92],[.95,.16,.32]];
 triangle(out,nose,left,top,[.32,.08,.34],pivot,true);
 triangle(out,nose,top,right,[.48,.10,.42],pivot,true);
 triangle(out,left,tail,top,[.12,.07,.2],pivot,true);
 triangle(out,tail,right,top,[.2,.06,.24],pivot,true);
 triangle(out,nose,bottom,left,[.06,.15,.25],pivot,true);
 triangle(out,nose,right,bottom,[.08,.22,.32],pivot,true);
 triangle(out,left,bottom,tail,[.035,.09,.16],pivot,true);
 triangle(out,right,tail,bottom,[.035,.09,.16],pivot,true);
 triangle(out,top,P(-.36,.18,.1),P(.36,.18,.1),[.08,.52,.7],pivot,true);
 // Swept neon wings and engine nacelles.
 box(out,cx-1.05*scale,cy-.02*scale,cz-.48*scale,.95*scale,.045*scale,.42*scale,[.02,.68,.9],pivot,true);
 box(out,cx+1.05*scale,cy-.02*scale,cz-.48*scale,.95*scale,.045*scale,.42*scale,[.02,.68,.9],pivot,true);
 box(out,cx,cy-.13*scale,cz-1.02*scale,.52*scale,.12*scale,.24*scale,[.9,.08,.48],pivot,true);
}
function sceneData(){
 const d:number[]=[];
 const towers=[[-9,1,-2,3.8,17,3.2],[-6.3,-.4,-5,2.4,14,2.8],[-3.4,1.5,-4,3.1,19,3.4],[0,-1,-7,3.4,12,2.7],[3.3,1,-4,3,17,3],[6.5,0,-3,3.4,15,3.3],[9.2,2,-5,3,20,3.4],[-11,-1,2,3,12,2.5],[11,-.5,1.8,3,15,2.7],[-4,-3,3,2.6,8,2.6],[5,-3,3,2.8,9,2.8]];
 towers.forEach((t,i)=>{
  const [x,y,z,w,h,depth]=t;
  const base:[number,number,number]=i%3===0?[.025,.075,.15]:i%3===1?[.055,.055,.13]:[.025,.11,.19];
  box(d,x,y,z,w,h,depth,base);
  // Architectural facade: recessed glazing, structural corner piers and floor slabs.
  for(const side of [-1,1]){
   box(d,x+side*(w/2-.055),y,z+depth/2+.055,.10,h,.10,[.12,.22,.34]);
   box(d,x+side*(w/2-.055),y,z-depth/2-.055,.10,h,.10,[.08,.15,.25]);
  }
  for(let floor=1;floor<Math.floor(h/2.5);floor++){
   const yy=y-h/2+floor*2.5;
   box(d,x,yy,z,w+.10,.075,depth+.10,[.12,.23,.34]);
  }
  // Rooftop mechanical penthouse and antenna mast vary by building.
  box(d,x,y+h/2+.32,z,w*.34,.48,depth*.38,[.055,.12,.21]);
  box(d,x+w*.16,y+h/2+.88,z,.055,.72,.055,[.08,.62,.82]);
  for(let r=0;r<Math.floor(h/.82);r++)for(let c=0;c<Math.floor(w/.48);c++){
   const lit=((r*7+c*11+i*5)%9)<3,neon=(c+i)%7===0;
   const color:[number,number,number]=neon?[.03,.72,.95]:lit?(i%2?[.75,.12,.58]:[.08,.56,.78]):[.04,.18,.29];
   box(d,x-w/2+.28+c*.48,y-h/2+.48+r*.82,z+depth/2+.025,.11,.25,.035,color);
  }
  box(d,x,y+h/2+.18,z,w*.64,.22,depth*.72,[.06,.65,.88]);
 });
 const p:[number,number,number]=[.45,1.65,2.5];
 flyingCraft(d,p[0],p[1],p[2],.78,p);
 const p2:[number,number,number]=[-5,3,-1],p3:[number,number,number]=[7,4,-2];
 flyingCraft(d,p2[0],p2[1],p2[2],.25,p2);flyingCraft(d,p3[0],p3[1],p3[2],.20,p3);
 for(let i=-20;i<=20;i++){line(d,[-18,-5.7,i*.8],[18,-5.7,i*.8],[.035,.25,.38]);line(d,[i*.8,-5.7,-16],[i*.8,-5.7,16],[.035,.25,.38]);}
 for(let i=0;i<42;i++){const x=-12+(i%14)*1.85,y=-3+Math.floor(i/14)*2.2,z=-8-(i%4)*1.2;box(d,x,y,z,.035,1.25,.04,i%3?[.02,.55,.82]:[.8,.08,.5]);}
 return new Float32Array(d);
}

export default function Frontier3DScene(){
 const canvasRef=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const canvas=canvasRef.current;if(!canvas)return;
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:true,powerPreference:"low-power"});if(!gl)return;
  const shader=(type:number,src:string)=>{const s=gl.createShader(type);if(!s)throw new Error("shader");gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)||"shader");return s;};
  let program:WebGLProgram;
  try{program=gl.createProgram()!;gl.attachShader(program,shader(gl.VERTEX_SHADER,vertexShader));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragmentShader));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error("link");}catch{return;}
  gl.useProgram(program);
  const data=sceneData(),buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  const stride=40;
  const attrs=[["aPosition",3,0],["aColor",3,12],["aPivot",3,24],["aAnimated",1,36]] as const;
  attrs.forEach(([name,size,offset])=>{const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,stride,offset);});
  const proj=gl.getUniformLocation(program,"uProjection"),vm=gl.getUniformLocation(program,"uView"),tm=gl.getUniformLocation(program,"uTime");
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf=0,px=0,py=0,tx=0,ty=0;
  const pointer=(e:PointerEvent)=>{tx=(e.clientX/innerWidth-.5)*.9;ty=(e.clientY/innerHeight-.5)*.45;};
  window.addEventListener("pointermove",pointer,{passive:true});
  const resize=()=>{const r=Math.min(devicePixelRatio||1,1.5),w=Math.max(1,Math.floor(canvas.clientWidth*r)),h=Math.max(1,Math.floor(canvas.clientHeight*r));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);}};
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
  const draw=(now:number)=>{if(!reduced){px+=(tx-px)*.025;py+=(ty-py)*.025;}gl.clearColor(.012,.025,.055,.96);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(proj,false,projection(Math.PI/3,canvas.width/canvas.height,.1,90));gl.uniformMatrix4fv(vm,false,view(px,py,22));gl.uniform1f(tm,reduced?0:now*.001);gl.drawArrays(gl.TRIANGLES,0,data.length/10);if(!reduced)raf=requestAnimationFrame(draw);};
  raf=requestAnimationFrame(draw);
  return()=>{cancelAnimationFrame(raf);observer.disconnect();window.removeEventListener("pointermove",pointer);gl.deleteBuffer(buffer);gl.deleteProgram(program);};
 },[]);
 return <canvas ref={canvasRef} aria-hidden="true" className="frontier-3d-canvas"/>;
}
