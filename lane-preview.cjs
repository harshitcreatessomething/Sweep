'use strict'
// A room-sized thought experiment. No coordinates leave the preview worker.
// Millimetres in and out, with 50 mm cells for the offline lane planner.
const cross=(x,y,u,v)=>x*v-y*u
const side=(p,q,r)=>cross(q[0]-p[0],q[1]-p[1],r[0]-p[0],r[1]-p[1])
function simple(points){
 const n=points.length-1
 for(let i=0;i<n;i++){
  const a=points[i],b=points[i+1],c=points[(i+2)%n]
  if(a[0]===b[0]&&a[1]===b[1])return false
  if(!side(a,b,c)&&(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<=0)return false
  for(let j=i+2;j<n;j++){
   if(!i&&j===n-1)continue
   const p=points[j],q=points[j+1]
   if(Math.max(a[0],b[0])<Math.min(p[0],q[0])||Math.max(p[0],q[0])<Math.min(a[0],b[0])||
      Math.max(a[1],b[1])<Math.min(p[1],q[1])||Math.max(p[1],q[1])<Math.min(a[1],b[1]))continue
   if(side(a,b,p)*side(a,b,q)<=0&&side(p,q,a)*side(p,q,b)<=0)return false
  }
 }
 return true
}
function contains(points,p){
 let inside=false
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  if(Math.abs(side(a,b,p))<1e-6&&p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&
      p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]))return true
  if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1]))inside=!inside
 }
 return inside
}
// A single wall segment can pass in and out of the same concave room.
function clipped(points,a,b){
 const dx=b[0]-a[0],dy=b[1]-a[1],cuts=[0,1],out=[]
 const at=t=>[a[0]+t*dx,a[1]+t*dy]
 if(!dx&&!dy)return out
 for(let i=1;i<points.length;i++){
  const p=points[i-1],q=points[i],vx=q[0]-p[0],vy=q[1]-p[1]
  const d=cross(dx,dy,vx,vy)
  if(!d){
   if(!side(a,b,p))for(const v of [p,q]){
    const t=dx?(v[0]-a[0])/dx:(v[1]-a[1])/dy
    if(t>0&&t<1)cuts.push(t)
   }
   continue
  }
  const t=cross(p[0]-a[0],p[1]-a[1],vx,vy)/d
  const u=cross(p[0]-a[0],p[1]-a[1],dx,dy)/d
  if(t>0&&t<1&&u>=0&&u<=1)cuts.push(t)
 }
 cuts.sort((a,b)=>a-b)
 for(let i=1;i<cuts.length;i++){
  const l=cuts[i-1],h=cuts[i]
  if(h-l>1e-10&&contains(points,at((l+h)/2)))out.push([at(l),at(h)])
 }
 return out
}
function previewLanes({room,walls,edge=false},planner){
 const cell=50,points=room?.points
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6)
 if(room?.closed!==true||!Array.isArray(points)||points.length<4||points.length>4096||
    !points.every(valid)||!points[0].every((v,i)=>v===points.at(-1)[i])||!simple(points))return {error:'outline'}
 if(!Array.isArray(walls)||walls.length>2048||walls.reduce((n,w)=>n+(w?.length??Infinity),0)>16000||
    !walls.every(w=>Array.isArray(w)&&w.length>=2&&w.every(valid)))return {error:'walls'}
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.max(...ys),bottom=Math.min(...ys)
 const width=Math.ceil((right-left)/cell),height=Math.ceil((top-bottom)/cell)
 if(width*height>100000||Math.max(width,height)>800)return {error:'large'}
 if(!width||!height)return {error:'outline'}
 const data=new Uint8Array(width*height),grid={width,height,cell,data}
 // Scanline fill. Concavities stay empty and open outlines are never completed.
 for(let row=0;row<height;row++){
  const y=bottom+(row+.5)*cell,hits=[]
  for(let k=1;k<points.length;k++){
   const [x0,y0]=points[k-1],[x1,y1]=points[k]
   if((y0>y)!==(y1>y))hits.push(x0+(x1-x0)*(y-y0)/(y1-y0))
  }
  hits.sort((a,b)=>a-b)
  if(hits.length%2)return {error:'outline'}
  for(let k=0;k<hits.length;k+=2){
   const from=Math.ceil((hits[k]-left)/cell-.5),to=Math.ceil((hits[k+1]-left)/cell-.5)
   data.fill(1,row*width+from,row*width+to)
  }
 }
 // Mark cells cut by the boundary as unknown, even if their centres are
 // inside. This keeps a sub-cell sliver from widening a tight passage.
 function mark(a,b,value){
  const x=(a[0]-left)/cell,y=(a[1]-bottom)/cell
  const dx=(b[0]-a[0])/cell,dy=(b[1]-a[1])/cell
  if(!value&&(!dx&&Number.isInteger(x)||!dy&&Number.isInteger(y)))return
  const cuts=[0,1]
  for(const [v,d] of [[x,dx],[y,dy]]){
   for(let l=Math.floor(Math.min(v,v+d))+1;l<Math.max(v,v+d);l++)cuts.push((l-v)/d)
  }
  cuts.sort((a,b)=>a-b)
  for(let k=1;k<cuts.length;k++){
   if(cuts[k]-cuts[k-1]<1e-12)continue
   const t=(cuts[k]+cuts[k-1])/2
   const col=Math.floor(x+dx*t),row=Math.floor(y+dy*t)
   if(col>=0&&col<width&&row>=0&&row<height)data[row*width+col]=value
  }
 }
 for(let i=1;i<points.length;i++)mark(points[i-1],points[i],0)
 const lines=[]
 for(const wall of walls)for(let k=1;k<wall.length;k++){
  for(const segment of clipped(points,wall[k-1],wall[k])){
   if(lines.length>=8000)return {error:'large'}
   lines.push(segment)
   mark(...segment,2)
  }
 }
 // Use the largest connected patch that can fit the simulated body.
 const open=planner.inflate(grid,170)
 let start=-1,size=0
 for(let i=0;i<open.length;i++)if(open[i]){
  const queue=[i];open[i]=0
  for(let k=0;k<queue.length;k++){
   const p=queue[k]
   for(const q of [p-width,p+width,p%width?p-1:-1,(p+1)%width?p+1:-1]){
    if(open[q]){open[q]=0;queue.push(q)}
   }
  }
  if(queue.length>size){size=queue.length;start=i}
 }
 if(start<0)return {error:'narrow'}
 const plan=planner.coverage(grid,{x:start%width,y:Math.floor(start/width)},{edge:edge===true})
 const report=planner.simulate(grid,plan.path)
 // Remove only collinear, same-direction steps. A shortcut could cross a wall.
 const path=[]
 for(let k=0;k<plan.path.length;k++){
  const a=plan.path[k-1],b=plan.path[k],c=plan.path[k+1]
  if(a&&c&&2*b.x===a.x+c.x&&2*b.y===a.y+c.y)continue
  path.push([left+(b.x+.5)*cell,bottom+(b.y+.5)*cell])
 }
 if(path.length<2)return {error:'narrow'}
 return {path,lines,box:[left,bottom,right,top],metres:plan.lengthMm/1000,turns:plan.turns,
         area:report.areaM2,unreachable:report.unreachableM2}
}
module.exports={previewLanes}
