'use strict'
// Studies a stored floor plan room by room. SIMULATION ONLY: the robot picks its own path
// inside a room, and Sweep has no command to steer it. Runs in its own thread, so a long
// calculation can never delay Stop.
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const CELL=50
// One measured room as an occupancy grid. Everything outside the outline is a wall. A room
// with an incomplete outline is refused, because its missing side would have to be invented.
function raster(room,zones=[]){
 if(room.quality!=='measured')return null
 const xs=room.outline.map(p=>p[0]),ys=room.outline.map(p=>p[1]),x=Math.floor(Math.min(...xs)/CELL)*CELL-CELL,y=Math.floor(Math.min(...ys)/CELL)*CELL-CELL
 const width=Math.ceil((Math.max(...xs)-x)/CELL)+1,height=Math.ceil((Math.max(...ys)-y)/CELL)+1
 if(width*height>1e6)return null
 const {inside}=require('./map-engine.cjs'),data=new Uint8Array(width*height).fill(2)
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  const p=[x+(i+.5)*CELL,y+(j+.5)*CELL]
  if(inside(p,room.outline)&&!zones.some(z=>z.kind==='no-go'&&z.points.length>2&&inside(p,z.points)))data[j*width+i]=1
 }
 return {width,height,cell:CELL,x,y,data}
}
function study(model,samples=[]){
 const {coverage,simulate,missed,inflate}=require('./coverage.cjs'),rooms=[]
 for(const room of model.rooms){
  const grid=raster(room,model.zones)
  if(!grid){rooms.push({id:room.id,name:room.name,ready:false});continue}
  const free=inflate(grid,170),first=free.indexOf(1)
  if(first<0){rooms.push({id:room.id,name:room.name,ready:false});continue}
  const plan=coverage(grid,{x:first%grid.width,y:Math.floor(first/grid.width)},{edge:false}),result=simulate(grid,plan.path,{})
  const own=samples.map(s=>({x:Math.floor((s.x-grid.x)/CELL),y:Math.floor((s.y-grid.y)/CELL),at:s.at})).filter(s=>s.x>=0&&s.y>=0&&s.x<grid.width&&s.y<grid.height&&grid.data[s.y*grid.width+s.x]===1)
  const seen=own.length>2?missed(grid,own,{maxGapMs:20000,maxGapMm:1500}):null
  const place=m=>({at:[Math.round(grid.x+(m.center.x+.5)*CELL),Math.round(grid.y+(m.center.y+.5)*CELL)],area:Math.round(m.areaM2*10)/10})
  rooms.push({id:room.id,name:room.name,ready:true,area:room.area,minutes:Math.round(plan.minutes),turns:plan.turns,percent:Math.round(result.percent),overlap:Math.round(result.overlap),tight:Math.round(result.unreachableM2*10)/10,
   path:plan.path.filter((_,i)=>i%2===0||i===plan.path.length-1).map(p=>[Math.round(grid.x+(p.x+.5)*CELL),Math.round(grid.y+(p.y+.5)*CELL)]),
   last:seen&&{percent:Math.round(seen.percent),confidence:seen.confidence,missed:seen.missed.filter(m=>m.reason==='not visited'&&m.areaM2>=.3).sort((a,b)=>b.areaM2-a.areaM2).slice(0,5).map(place)}})
 }
 return {simulated:true,rooms}
}
function run(model,samples,{timeout=20000}={}){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(__filename,{workerData:{model,samples},resourceLimits:{maxOldGenerationSizeMb:256}})
  const stop=(f,v)=>{clearTimeout(timer);worker.terminate();f(v)},failed=()=>Object.assign(Error(),{userMessage:'This floor plan could not be studied.'})
  const timer=setTimeout(()=>stop(reject,failed()),timeout)
  worker.once('message',v=>v?stop(resolve,v):stop(reject,failed()));worker.once('error',()=>stop(reject,failed()))
 })
}
module.exports={raster,study,run}
if(!isMainThread&&workerData?.model){let result=null;try{result=study(workerData.model,workerData.samples)}catch{}parentPort.postMessage(result)}
