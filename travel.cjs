'use strict'
const {footprint,learn}=require('./map-engine.cjs')
const {recorder}=require('./recorder.cjs')
const {rooms,optimize}=require('./planner.cjs')
const {job}=require('./readings.cjs')
const moving=s=>['clean','cleaning','working'].includes(s)
function coverage(read,store,clock={}){
 let survey,requested=0
 let graph=0,floorVersion=0,closed=false,mid,grid,projection,catalog=[],revision=0,pending=false,next=0,selected=false
 function recalc(){
  const model={rooms:catalog.map(r=>({id:r.id,center:[r.x,r.y].every(v=>Number.isFinite(v)&&Math.abs(v)<100000)?[r.x,r.y]:null}))}
  projection=grid?learn(model,grid):null
  survey=grid?.survey?learn({rooms:[]},grid.survey):null
  revision++
 }
 function switchTo(id){
  if(id===mid)return
  if(mid)requested=0
  graph++;floorVersion++;mid=id;grid=null;catalog=[];next=0;revision++
  try{grid=store?.read('track:'+mid)}catch{}
  recalc()
 }
 function append(id,points){
  if(closed||mid!==id||!points.length)return
  let fresh=grid?.survey
  if(requested&&points[0].at-requested>180000)requested=0
  if(requested&&points.some(p=>p.at>=requested)){
   fresh={began:requested}
   requested=0
  }
  grid=footprint(grid,points)
  if(fresh)grid.survey={...footprint(fresh,points.filter(p=>p.at>=fresh.began)),began:fresh.began}
  try{store?.write('track:'+mid,grid)}catch{}
  recalc()
 }
 async function refresh(){
  if(pending||closed||Date.now()<next)return
  pending=true;next=Date.now()+90000
  const before=mid
  try{
   const map=await rooms(read)
   if(closed||mid!==before&&mid!==map.mid)return
   if(!mid)switchTo(map.mid)
   if(mid!==map.mid)return
   if(JSON.stringify(map.rooms)!==JSON.stringify(catalog)){
    graph++;catalog=map.rooms;recalc()
   }
  }catch{}finally{pending=false}
 }
 const tracker=recorder({...clock,read:async(name,args)=>{
  if(closed||!selected)throw Error()
  const pos=await read(name,args)
  if(closed||!selected||String(pos?.mid)!==mid)throw Error()
  return pos
 },state:async()=>{
  if(closed||!selected)return 'idle'
  const s=job(await read('getCleanInfo_V2',{})).state
  return moving(s)?s:'idle'
 },save:append,flushMs:12000})
 function state(s){
  selected=moving(s)
  if(selected&&mid&&!closed){if(!tracker.active)void tracker.start().catch(()=>{})}
  else tracker.stop()
 }
 return {
  beginSurvey(at){
   if(closed)throw Error()
   requested=at
   revision++
  },
  activate(id,s){
   if(closed||!id||id==='0')return
   if(mid!==id){tracker.stop(true);switchTo(id)}
   state(s);void refresh()
  },
  state,
  reconcile(id,other){
   if(!other?.last)return true
   if(closed||id!==mid||other.cell!==100)return false
   const newer=grid&&grid.last>=other.last?grid:other
   const cells={...newer.cells}
   for(const [key,value] of Object.entries((newer===grid?other:grid)?.cells||{})){
    if(!cells[key]||cells[key][0]<value[0])cells[key]=[value[0],0]
   }
   if(Object.keys(cells).length>40000)return false
   const combined={...newer,cells}
   const best=[grid?.survey,other.survey].filter(Boolean).sort((a,b)=>b.began-a.began||b.last-a.last)[0]
   if(best)combined.survey=best
   try{store.write('track:'+mid,combined)}catch{return false}
   grid=combined;recalc()
   return true
  },
  snapshot(since){
   if(since===revision)return {revision}
   return {revision,graph,floorVersion,learning:projection,survey,surveyAt:grid?.survey?.began,waiting:!!requested,rooms:catalog.map(({id,name})=>({id,name}))}
  },
  route(q){
   if(!catalog.length||(q.graph===undefined?q.revision!==revision:q.graph!==graph)||!Array.isArray(q.ids)||!q.ids.length||q.ids.length>12||typeof q.base!=='string'||!q.ids.every(id=>typeof id==='string'))throw Error()
   return optimize(catalog,q.ids,q.base,q.focus)
  },
  close(){closed=true;tracker.stop(true);grid=projection=null;catalog=[]}
 }
}
module.exports={coverage}
