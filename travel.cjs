'use strict'
const {footprint,learn}=require('./map-engine.cjs')
const {recorder}=require('./recorder.cjs')
const {rooms,optimize}=require('./planner.cjs')
const {job}=require('./readings.cjs')
const moving=s=>['clean','cleaning','working'].includes(s)
function coverage(read,store,clock={}){
 let survey,requested=0
 // Ephemeral, one reader per robot. Never add idle positions to the cleaning record.
 const now=clock.now||Date.now
 let latest=null,positionRead=null,requestedAt=-Infinity
 // In-memory only. Sample the existing shared position reader; never
 // persist a sequence of exact coordinates in map backups or request extras.
 let track=[],generation=0
 function clearTrack(){track=[];generation++}
 function observe(p){
  const age=now()-p.at
  if(age<0||age>=15000)return
  const last=track.at(-1)
  if(last&&p.at<=last.at)return
  if(last&&p.x===last.x&&p.y===last.y)track.pop()
  track.push(p)
  track=track.filter(q=>p.at-q.at<300000).slice(-100)
 }
 function trail(active){
  if(closed||!selected||!tracker.active||!mid||mid!==active||requested)return []
  const at=now()
  track=track.filter(p=>p.at<=at&&at-p.at<300000)
  return track.map(({x,y,at:start})=>({x,y,age:at-start}))
 }
 function locationRead(){
  if(positionRead)return positionRead
  const version=floorVersion,run=generation,started=now()
  requestedAt=started
  const task=Promise.resolve().then(()=>{
   if(closed||version!==floorVersion)throw Error()
   return read('getPos_V2',{mid:'0',type:['chargePos','deebotPos']})
  }).then(data=>{
   if(closed||version!==floorVersion||String(data?.mid)!==mid)throw Error()
   const raw=data.deebotPos,point=Array.isArray(raw)&&raw.length===1?raw[0]:raw
   if([undefined,0,'0',false].includes(point?.invalid)&&[point?.x,point?.y].every(v=>Number.isFinite(v)&&Math.abs(v)<100000)){
    latest={x:point.x,y:point.y,at:started}
    if(run===generation&&selected&&tracker.active)observe(latest)
   }
   return {...data,deebotPos:point}
  }).finally(()=>{if(positionRead===task)positionRead=null})
  positionRead=task
  return task
 }
 function location(active){
  if(closed||!mid||mid!==active)return null
  if(!positionRead&&now()-requestedAt>=4500)void locationRead().catch(()=>{})
  const age=latest?now()-latest.at:Infinity
  return age>=0&&age<120000?{x:latest.x,y:latest.y,age}:null
 }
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
  latest=positionRead=null;requestedAt=-Infinity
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
  const pos=await locationRead()
  if(closed||!selected||String(pos?.mid)!==mid)throw Error()
  return pos
 },state:async()=>{
  if(closed||!selected)return 'idle'
  const s=job(await read('getCleanInfo_V2',{})).state
  return moving(s)?s:'idle'
 },save:append,flushMs:12000})
 function state(s){
  selected=moving(s)
  if(selected&&mid&&!closed){
   if(!tracker.active){
    clearTrack()
    const run=generation
    void tracker.start().catch(()=>{}).finally(()=>{if(generation===run)clearTrack()})
   }
  }else{clearTrack();tracker.stop()}
 }
 return {
  location,trail,
  async currentPosition(active){
   // Share the in-flight poll. On fast connections the first frame can
   // already show the Cube, while an outage never stalls a frame for >450 ms.
   const prior=location(active)
   if(!positionRead||closed||!mid||mid!==active)return prior
   let timer
   try{
    await Promise.race([positionRead,new Promise(resolve=>{timer=setTimeout(resolve,450)})])
   }catch{}finally{clearTimeout(timer)}
   return location(active)
  },
  beginSurvey(at){
   if(closed)throw Error()
   clearTrack();requested=at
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
   let count=Object.keys(cells).length
   for(const [key,value] of Object.entries((newer===grid?other:grid)?.cells||{})){
    // The same limit as one recording. Refusing here would block every later save.
    if(!cells[key]&&count++>=40000)continue
    if(!cells[key]||cells[key][0]<value[0])cells[key]=[value[0],0]
   }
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
  matches(map,version){
   return !closed&&version===graph&&catalog.length>0&&map.mid===mid&&
    JSON.stringify(catalog)===JSON.stringify(map.rooms)
  },
  route(q){
   if(!catalog.length||(q.graph===undefined?q.revision!==revision:q.graph!==graph)||!Array.isArray(q.ids)||!q.ids.length||q.ids.length>12||typeof q.base!=='string'||!q.ids.every(id=>typeof id==='string'))throw Error()
   return optimize(catalog,q.ids,q.base,q.focus,q.last,q.avoid,q.first)
  },
  close(){closed=true;latest=null;clearTrack();tracker.stop(true);grid=projection=null;catalog=[]}
 }
}
module.exports={coverage}
