'use strict'
// Adds, moves and deletes the no-go and no-mop zones that live on the Cube.
//
// The write is setMapSubSet, as AddMapSubSet and DeleteMapSubSet of the pinned library send
// it (ecovacs-deebot library/commands/map.js lines 246-272). `value` is a text such as
// "[x1,y1,x2,y2]" in millimetres, the format that library/mapTemplate.js lines 209-216 reads.
// NOT CONFIRMED on the owner's Cube. It never answered the older getMapSet and getMapSubSet
// reads, so it may not answer this write either. A missing answer therefore says nothing.
// Only reading the zones again with getMapSet_V2 decides whether a change worked.
//
// Order: the map in use is the map on screen, the zones are the ones the page showed, the
// Cube rests, then one write. A move adds the new zone first and deletes the old one only
// when the new one is really there. No write is ever repeated.
const marks=require('./zone-marks.cjs')
const TYPES={go:'vw',mop:'mw'}
const SIDE=300,MARGIN=1000,CLEAR=500
// The Cube may round a corner to its own grid.
const ROUNDED=50
const say=userMessage=>{throw Object.assign(Error(),{userMessage})}
const text=v=>JSON.stringify(v)
const listed=list=>Array.isArray(list)?text(list.map(text).sort()):null
const close=(a,b)=>a.length===b.length&&b.every(p=>a.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<=ROUNDED))
// Only a line and an upright rectangle can be moved here. Other shapes can be deleted.
const upright=points=>points.length===2||points.length===4&&points.every((p,i)=>{
 const q=points[(i+1)%4],k=(i+(points[0][0]===points[1][0]?0:1))%2
 return p[k]===q[k]
})
// Typed fields from the page become points here. The page never sends a payload.
function wanted({act,kind,corners,line,id}){
 const bad=()=>say('Draw the zone again.')
 if(!['add','move','remove'].includes(act)||!Object.hasOwn(TYPES,kind))bad()
 if(act==='add'?id!==undefined:typeof id!=='string'||!/^\d{1,8}$/.test(id))bad()
 if(act==='remove')return corners===undefined&&line===undefined?null:bad()
 const v=corners??line
 if(corners!==undefined&&line!==undefined||!Array.isArray(v)||v.length!==4||!v.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<100000))bad()
 const [a,b,c,d]=v
 if(line!==undefined){
  if(kind!=='go')bad()
  if(Math.hypot(c-a,d-b)<SIDE)say('Each side needs at least 30 cm.')
  return [[a,b],[c,d]]
 }
 if(c-a<SIDE||d-b<SIDE)say('Each side needs at least 30 cm.')
 return [[a,b],[a,d],[c,d],[c,b]]
}
function inside(points,lines){
 const all=lines.flatMap(l=>l.points)
 if(!all.length)say('Wait for a confirmed room outline.')
 return [0,1].every(k=>{
  const values=all.map(p=>p[k]),low=Math.min(...values)-MARGIN,high=Math.max(...values)+MARGIN
  return points.every(p=>p[k]>=low&&p[k]<=high)
 })
}
function editor({read,send,map,floor,refresh}){
 async function active(){
  const {mid}=floor()
  if(!mid||mid==='0')say('Wait for a confirmed room outline.')
  if(String((await map(read)).mid)!==mid)say('The map changed. Read the zones again. Nothing was sent.')
  return mid
 }
 const look=async(mid,kind)=>{
  try{return marks.rows(await read('getMapSet_V2',{mid,type:TYPES[kind]}),mid,TYPES[kind]).map(z=>({...z,edit:upright(z.points)}))}
  catch{return null}
 }
 // The dock and the Cube, as far as the Cube reports them for this map.
 async function places(mid){
  const data=await read('getPos_V2',{mid:'0',type:['chargePos','deebotPos']}).catch(()=>null)
  if(String(data?.mid)!==mid)return []
  return [data.chargePos,data.deebotPos].map(v=>Array.isArray(v)&&v.length===1?v[0]:v)
   .filter(p=>[undefined,0,'0',false].includes(p?.invalid)&&[p?.x,p?.y].every(n=>typeof n==='number'&&Number.isFinite(n)))
   .map(p=>[p.x,p.y])
 }
 return {
  async list(){
   const mid=await active()
   const [go,mop,near]=await Promise.all([look(mid,'go'),look(mid,'mop'),places(mid)])
   return {go,mop,dock:near.length>0}
  },
  async change(q,{current,resting}){
   const points=wanted(q),mid=await active(),type=TYPES[q.kind]
   const [before,near]=await Promise.all([look(mid,q.kind),points&&q.kind==='go'?places(mid):null])
   if(!before)say('Zones could not be read. Nothing was sent.')
   if(listed(before)!==listed(q.was)){refresh(mid);return {list:before,result:'changed'}}
   const old=q.act==='add'?null:before.find(z=>z.id===q.id)
   if(old===undefined)say('Draw the zone again.')
   if(points){
    if(old&&(!old.edit||old.points.length!==points.length))say('This shape can only be deleted here.')
    if(!inside(points,floor().lines))say('This is too far from the rooms on this map. Nothing was sent.')
    if(near&&!near.every(p=>marks.away(points,p,CLEAR)))say('This is too close to the dock or the Cube and could trap it. Keep at least 50 cm away. Nothing was sent.')
    // The page says so before the owner draws. A position that is missing only now is new.
    if(near&&!near.length&&q.dock!==false)say('The position of the dock could not be read. Read the zones again. Nothing was sent.')
    if(before.some(z=>close(z.points,points)))return {list:before,result:'same'}
    if(before.length>=marks.ZONES)say('The Cube has no room for another zone. Delete one first.')
   }
   if(!await resting())say('The Cube has to be idle on its dock for this. Nothing was sent.')
   if(!current())say('Cancelled. Nothing was sent.')
   try{
    const known=new Set(before.map(z=>z.id)),added=list=>!!list?.some(z=>!known.has(z.id)&&close(z.points,points))
    if(points){
     await send('setMapSubSet',{act:'add',mid,type,value:text(points.flat())}).catch(()=>{})
     const list=await look(mid,q.kind)
     if(!added(list))return {list,result:'unsure'}
     if(!old)return {list,result:'saved'}
     const still=list.find(z=>z.id===old.id)
     if(!still)return {list,result:'saved'}
     // Never delete by an ID that now means something else.
     if(text(still)!==text(old))return {list,result:'unsure'}
     if(!current())return {list,result:'both'}
    }
    await send('setMapSubSet',{act:'del',mid,mssid:old.id,type}).catch(()=>{})
    const list=await look(mid,q.kind)
    if(!list||points&&!added(list))return {list,result:'unsure'}
    return {list,result:!list.some(z=>z.id===old.id)?'saved':points?'both':'unsure'}
   }finally{refresh(mid)}
  }
 }
}
module.exports={editor}
