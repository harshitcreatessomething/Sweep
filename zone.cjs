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
const command=box=>['clean_V2',{act:'start',content:{type:'customArea',value:box.join(',')}}]
module.exports={rectangle,known,plan,command}
