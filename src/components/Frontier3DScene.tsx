"use client";
import { useEffect, useRef } from "react";

const vertexShader = "#version 300 es\nin vec3 aPosition; in vec3 aColor; uniform mat4 uProjection; uniform mat4 uView; out vec3 vColor; out float vDepth;\nvoid main(){ vec3 p=aPosition; vec4 v=uView*vec4(p,1.); gl_Position=uProjection*v; vDepth=clamp((-v.z-7.)/34.,0.,1.); vColor=aColor; }";
const fragmentShader = "#version 300 es\nprecision highp float; in vec3 vColor; in float vDepth; out vec4 outColor; void main(){ float fog=smoothstep(.08,.95,vDepth); vec3 c=mix(vColor,vec3(.006,.009,.014),fog*.28); outColor=vec4(c,1.); }";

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
function sceneData(){
 const d:number[]=[];
 const towers=[[-9,1,-2,3.8,17,3.2],[-6.3,-.4,-5,2.4,14,2.8],[-3.4,1.5,-4,3.1,19,3.4],[0,-1,-7,3.4,12,2.7],[3.3,1,-4,3,17,3],[6.5,0,-3,3.4,15,3.3],[9.2,2,-5,3,20,3.4],[-11,-1,2,3,12,2.5],[11,-.5,1.8,3,15,2.7],[-4,-3,3,2.6,8,2.6],[5,-3,3,2.8,9,2.8]];
 towers.forEach((t,i)=>{
  const [x,y,z,w,h,depth]=t;
  const base:[number,number,number]=i%4===0?[.035,.043,.055]:i%4===1?[.018,.026,.038]:i%4===2?[.052,.061,.073]:[.024,.033,.047];
  box(d,x,y,z,w,h,depth,base);
  // Real-world architectural massing: concrete piers, recessed glazing and floor bands.
  for(const side of [-1,1]){
   box(d,x+side*(w/2-.055),y,z+depth/2+.055,.14,h,.12,[.075,.088,.105]);
   box(d,x+side*(w/2-.055),y,z-depth/2-.055,.14,h,.12,[.045,.058,.075]);
  }
  for(let floor=1;floor<Math.floor(h/2.5);floor++){
   const yy=y-h/2+floor*2.5;
   box(d,x,yy,z,w+.16,.12,depth+.16,[.095,.108,.125]);
  }
  // Deep-set windows, mullions and occasional balconies on the street-facing facade.
  const cols=Math.max(2,Math.floor(w/.38)), rows=Math.max(3,Math.floor(h/1.05));
  const cellW=(w-.42)/cols, cellH=(h-.72)/rows;
  for(let r=0;r<rows;r++)for(let col=0;col<cols;col++){
   const wx=x-w/2+.21+cellW*(col+.5), wy=y-h/2+.36+cellH*(r+.5);
   const lit=((r*7+col*11+i*5)%13)<3;
   const glass:[number,number,number]=lit?[.24,.19,.12]:((r+col+i)%5===0?[.095,.145,.19]:[.012,.025,.042]);
   box(d,wx,wy,z+depth/2+.018,cellW*.76,cellH*.68,.045,glass);\n   if((r*3+col+i)%4===0) box(d,wx-cellW*.22,wy,z+depth/2+.052,cellW*.10,cellH*.58,.018,[.19,.25,.31]);\n   if((r+col*2+i)%7===0) box(d,wx,wy+cellH*.25,z+depth/2+.054,cellW*.58,.018,.02,[.12,.17,.22]);
   box(d,wx-cellW*.39,wy,z+depth/2+.052,.035,cellH*.72,.055,[.09,.11,.14]);
   box(d,wx+cellW*.39,wy,z+depth/2+.052,.035,cellH*.72,.055,[.09,.11,.14]);
   box(d,wx,wy-cellH*.38,z+depth/2+.052,cellW*.82,.035,.055,[.09,.11,.14]);
   if((r+col+i)%8===0){
    box(d,wx,wy-cellH*.43,z+depth/2+.19,cellW*.88,.055,.34,[.075,.09,.11]);
    box(d,wx,wy-cellH*.22,z+depth/2+.35,cellW*.82,.025,.025,[.16,.19,.22]);
   }
  }
  // Rooftop plant room, parapet and restrained rooftop equipment.
  box(d,x,y+h/2+.28,z,w*.42,.55,depth*.44,[.035,.045,.06]);
  box(d,x,y+h/2+.58,z,w*.72,.10,depth*.74,[.12,.135,.15]);
  box(d,x,y+h/2+.16,z,w+.18,.16,depth+.18,[.38,.39,.37]);
 });

 for(let i=-20;i<=20;i++){line(d,[-18,-5.7,i*.8],[18,-5.7,i*.8],[.012,.025,.038]);line(d,[i*.8,-5.7,-16],[i*.8,-5.7,16],[.012,.025,.038]);}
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
  const attrs=[["aPosition",3,0],["aColor",3,12]] as const;
  attrs.forEach(([name,size,offset])=>{const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,stride,offset);});
  const proj=gl.getUniformLocation(program,"uProjection"),vm=gl.getUniformLocation(program,"uView");
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf=0,px=0,py=0,tx=0,ty=0;
  const pointer=(e:PointerEvent)=>{tx=(e.clientX/innerWidth-.5)*.9;ty=(e.clientY/innerHeight-.5)*.45;};
  window.addEventListener("pointermove",pointer,{passive:true});
  const resize=()=>{const r=Math.min(devicePixelRatio||1,1.5),w=Math.max(1,Math.floor(canvas.clientWidth*r)),h=Math.max(1,Math.floor(canvas.clientHeight*r));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);}};
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
  const draw=()=>{if(!reduced){px+=(tx-px)*.025;py+=(ty-py)*.025;}gl.clearColor(.002,.003,.006,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(proj,false,projection(Math.PI/3,canvas.width/canvas.height,.1,90));gl.uniformMatrix4fv(vm,false,view(px,py,22));gl.drawArrays(gl.TRIANGLES,0,data.length/10);if(!reduced)raf=requestAnimationFrame(draw);};
  raf=requestAnimationFrame(draw);
  return()=>{cancelAnimationFrame(raf);observer.disconnect();window.removeEventListener("pointermove",pointer);gl.deleteBuffer(buffer);gl.deleteProgram(program);};
 },[]);
 return <canvas ref={canvasRef} aria-hidden="true" className="frontier-3d-canvas"/>;
}
