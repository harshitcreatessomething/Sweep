// Generate a proposed pass in an isolated worker. The robot never receives lane coordinates.
const previewPanel=$('lanePreview'),laneRoom=$('laneRoom'),laneNote=$('laneNote')
let previewJob=null,previewRevision=null
function resetLanes(note=''){
 const job=previewJob
 previewJob=null
 if(job){
  clearTimeout(job.timer);job.worker?.terminate()
  if(job.url)URL.revokeObjectURL(job.url)
 }
 $('laneDrawing').setAttribute('hidden','')
 $('laneDrawing').replaceChildren()
 laneNote.textContent=note
}
function clearLanes(){
 resetLanes()
 laneRoom.replaceChildren()
 $('laneEdge').checked=false
 previewPanel.open=false
 previewRevision=null
}
function readyLanes(ids){
 clearLanes()
 previewRevision=floor?.revision
 for(const id of ids)laneRoom.add(new Option(names(id)+' (#'+id+')',id))
}
function drawLanes(outline,plan){
 const canvas=$('laneDrawing')
 const [left,bottom,right,top]=plan.box
 const pad=Math.max(right-left,top-bottom)*.055
 canvas.setAttribute('viewBox',[left-pad,-top-pad,right-left+2*pad,top-bottom+2*pad].join(' '))
 function line(points,kind){
  const item=document.createElementNS('http://www.w3.org/2000/svg','polyline')
  item.setAttribute('points',points.map(([x,y])=>x+','+(-y)).join(' '))
  item.setAttribute('class',kind)
  canvas.append(item)
 }
 line(outline,'laneFloor')
 line(plan.path,'lanePath')
 if(plan.lines.length){
  const walls=document.createElementNS('http://www.w3.org/2000/svg','path')
  walls.setAttribute('class','laneWall')
  walls.setAttribute('d',plan.lines.map(([[a,b],[x,y]])=>'M'+a+' '+(-b)+'L'+x+' '+(-y)).join(' '))
  canvas.append(walls)
 }
 canvas.removeAttribute('hidden')
 laneNote.textContent=plan.area.toFixed(1)+' m² swept in simulation · '+Math.round(plan.metres)+' m of travel · '+plan.turns+' turns. '+
  (plan.unreachable>=.05?plan.unreachable.toFixed(1)+' m² outside brush reach. ':'')+
  (plan.lines.length?'Dark lines show reported wall segments.':'No wall segments reported in this room.')
}
function previewPass(){
 resetLanes()
 if(!previewPanel.open||$('routine').hidden||!shownRoute||!laneRoom.options.length)return
 const id=laneRoom.value
 const rooms=floor?.rooms?.filter(r=>String(r.room)===id)
 if(!floor||floor.previous||cover.waiting||selected||previewRevision!==floor.revision||
    !shownRoute.ids.some(i=>String(i)===id)||rooms.length!==1||!rooms[0].closed){
  laneNote.textContent='Waiting for a complete room outline on the current floor.'
  return
 }
 const room={points:rooms[0].points,closed:true}
 const job=previewJob={}
 const fail='Preview unavailable. You can still compare room order.'
 const done=data=>{
  if(previewJob!==job)return
  resetLanes()
  if(!previewPanel.open||previewRevision!==floor?.revision||floor?.previous||cover.waiting||selected)return
  if(data?.path)drawLanes(room.points,data)
  else laneNote.textContent=({outline:'Waiting for a complete room outline.',walls:'Wall data is incomplete.',
   narrow:'This area is too narrow to simulate a pass.',large:'This room is too large for a preview.'})[data?.error]||fail
 }
 try{
  laneNote.textContent='Planning lanes on this device…'
  job.url=URL.createObjectURL(new Blob([/*WORKER_SOURCE*/],{type:'text/javascript'}))
  job.worker=new Worker(job.url)
  job.worker.onmessage=e=>done(e.data)
  job.worker.onerror=e=>{e.preventDefault();done(null)}
  job.timer=setTimeout(()=>done(null),6000)
  job.worker.postMessage({room,walls:floor.walls.map(w=>w.points),edge:$('laneEdge').checked})
 }catch{done(null)}
}
previewPanel.ontoggle=laneRoom.onchange=$('laneEdge').onchange=previewPass
