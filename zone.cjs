'use strict'
// Clean one rectangle on the floor. This is the finest path control known for Yeedi robots:
// the robot drives lanes inside the rectangle. Its safety sensors, no-go lines and no-mop
// zones stay in charge. Not confirmed on a physical Cube yet.
const {inside}=require('./map-engine.cjs')
// The Yeedi app does not offer a side shorter than one metre. Longer than this is a whole-room job.
const LEAST=1000,MOST=10000,STEP=100
const fail=message=>{throw Object.assign(Error(message),{userMessage:message})}
// Two opposite corners in the robot's millimetres. A short side grows around its middle.
function rectangle(corners){
 if(!Array.isArray(corners)||corners.length!==4||!corners.every(v=>Number.isFinite(v)&&Math.abs(v)<100000))fail('Draw the area on the map again.')
 const side=(a,b)=>{
  const low=Math.min(a,b),high=Math.max(a,b)
  if(high-low>MOST)fail('This area is longer than 10 m. Choose rooms instead.')
  const middle=(low+high)/2,half=Math.max(high-low,LEAST)/2
  return [Math.round(middle-half),Math.round(middle+half)]
 }
 const [x0,x1]=side(corners[0],corners[2]),[y0,y1]=side(corners[1],corners[3])
 return [x0,y0,x1,y1]
}
// Square metres inside the rectangle that are known floor: measured rooms and driven floor.
function known(box,model,learned){
 const [x0,y0,x1,y1]=box,rooms=model.rooms.filter(r=>r.quality==='measured'),driven=new Set()
 for(const [x,y,n] of [...(learned?.rooms||[]).flatMap(r=>r.runs),...(learned?.loose||[])])for(let i=0;i<n;i++)driven.add((x+i)+','+y)
 let count=0
 for(let x=x0+STEP/2;x<x1;x+=STEP)for(let y=y0+STEP/2;y<y1;y+=STEP)
  if(driven.has(Math.floor(x/(learned?.cell||STEP))+','+Math.floor(y/(learned?.cell||STEP)))||rooms.some(r=>inside([x,y],r.outline)))count++
 return Math.round(count*STEP*STEP/1e5)/10
}
function plan(corners,model,learned){
 const box=rectangle(corners),floor=known(box,model,learned)
 if(floor<0.5)fail('That area is not on the known floor. Draw it over a colored part of the map.')
 return {box,floor,size:[(box[2]-box[0])/1000,(box[3]-box[1])/1000]}
}
// Hosted spot cleaning never expands a tap, rounds a coordinate or infers a
// room from the travel grid. The four reviewed millimetre values are final.
function hostedBox(corners){
 if(!Array.isArray(corners)||corners.length!==4||!corners.every(Number.isSafeInteger))fail('Draw the area on the map again.')
 if(Math.abs(corners[2]-corners[0])<LEAST||Math.abs(corners[3]-corners[1])<LEAST)fail('Make each side at least 1 m.')
 return rectangle(corners)
}
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function touches(a,b,c,d){
 for(let k=0;k<2;k++)if(Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k]))return false
 return side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0
}
function simpleRing(points){
 const n=points.length-1
 if(n<3||n>4095||points[0].some((v,k)=>points[n][k]!==v))return false
 for(let i=0;i<n;i++){
  const a=points[i],b=points[i+1],c=points[(i+2)%n]
  if(!side(a,b,c)&&(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<=0)return false
  for(let j=i+2;j<n;j++)if((i||j!==n-1)&&touches(a,b,points[j],points[j+1]))return false
 }
 return true
}
function hostedPlan(corners,floor){
 const box=hostedBox(corners),[x,y,u,v]=box,outline=[[x,y],[u,y],[u,v],[x,v],[x,y]]
 const redraw=()=>fail('Draw the rectangle inside one complete room, clear of walls and room edges.')
 let room
 // A connected rectangle is wholly inside a simple polygon if a point is
 // inside and no boundary reaches the rectangle. Checking only corners
 // would miss a notch, a narrow passage or a wall entirely inside the box.
 for(const line of [...floor.rooms,...floor.walls]){
  const p=line.points
  if(!Array.isArray(p)||p.length<2||!p.every(t=>Array.isArray(t)&&t.length===2&&t.every(n=>Number.isFinite(n)&&Math.abs(n)<1e6)))redraw()
  for(let i=1;i<p.length;i++){
   const a=p[i-1],b=p[i]
   if(a[0]>=x&&a[0]<=u&&a[1]>=y&&a[1]<=v)redraw()
   for(let j=1;j<outline.length;j++)if(touches(a,b,outline[j-1],outline[j]))redraw()
  }
  if(line.room!=null&&line.closed===true&&inside(outline[0],p)){
   if(room||typeof line.room!=='string'||!/^\d{1,8}$/.test(line.room)||!simpleRing(p))redraw()
   room=line
  }
 }
 if(!room)redraw()
 if(require('./zone-marks.cjs').spot(floor,box).noGo)fail('This spot overlaps a no-go area set in the Yeedi app. Draw it outside that area.')
 return {box,room}
}
const command=box=>['clean_V2',{act:'start',content:{type:'customArea',value:box.join(',')}}]
module.exports={rectangle,known,plan,command,hostedBox,hostedPlan}
