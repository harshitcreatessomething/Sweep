'use strict'
// No-go lines, no-go areas and no-mop areas as the Cube reports them. Read only: nothing
// here can write a zone. The page runs a copy of this file, so require stays inside functions.
//
// Where each detail of the format comes from. "Library" is ecovacs-deebot 1.0.0-alpha.26.
//   PROVEN  The owner's Cube answers for no-go lines and no-mop zones with data
//           (docs/HARDWARE-CAPABILITIES.md line 21). The report does not show the rows.
//   LIBRARY The read is getMapSet_V2 {mid,type}: library/commands/map.js lines 168-175.
//           'vw' is virtual walls and 'mw' is no-mop: library/tools.js line 383 and
//           library/mapTemplate.js lines 40-41. The reply carries mid, type and subsets, and
//           subsets is compressed JSON: library/managers/mapManager.js lines 552-573.
//           Coordinates are millimetres as a flat x,y list: library/mapTemplate.js lines
//           209-216, which reads them from the older getMapSubSet reply.
//   ASSUMED One V2 row is [id, x1, y1, x2, y2, ...], as map-engine.cjs already reads it. The
//           library only parses room rows. Two points are a line, three or more an area.
// Anything else is "Zones could not be read". A zone is never guessed or repaired.
const zoneMarks=(()=>{
 const KEYS=[['go','vw'],['mop','mw']]
 const TEXT=20000,ZONES=40,POINTS=16,FAR=100000
 const bad=()=>{throw Error('Zones could not be read.')}
 const good=v=>Number.isFinite(v)&&Math.abs(v)<FAR
 const number=v=>typeof v==='number'?v:typeof v==='string'&&/^-?\d{1,6}(\.\d{1,3})?$/.test(v)?Number(v):NaN
 const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
 function meet(a,b,c,d){
  for(let k=0;k<2;k++)if(Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k]))return false
  return turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0
 }
 // A line has two points that are apart. An area is a simple shape with a size.
 function shape(points,mop){
  const n=points.length
  if(n===2)return !mop&&Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1])>=50
  let area=0
  for(let i=0;i<n;i++){
   const a=points[i],b=points[(i+1)%n]
   area+=a[0]*b[1]-a[1]*b[0]
   if(a[0]===b[0]&&a[1]===b[1])return false
   for(let j=i+2;j<n;j++)if((i||j!==n-1)&&meet(a,b,points[j],points[(j+1)%n]))return false
  }
  return n>2&&Math.abs(area)>=20000
 }
 // One reply for one type of the active map. Returns [{id,points}], or throws.
 function rows(reply,mid,type){
  if(!reply||typeof reply!=='object'||Array.isArray(reply))bad()
  if(!['string','number'].includes(typeof reply.mid)||String(reply.mid)!==mid||reply.type!==type)bad()
  if(reply.serial!=null&&String(reply.serial)!=='1')bad() // One part of a longer list.
  let list=reply.subsets
  if(typeof list==='string'){
   if(list.length>TEXT)bad()
   try{list=list===''?[]:require('./map-engine.cjs').json(list)}catch{bad()}
  }
  if(!Array.isArray(list)||list.length>ZONES)bad()
  const seen=new Set()
  return list.map(row=>{
   if(!Array.isArray(row)||row.length<5||row.length>1+POINTS*2||row.length%2!==1)bad()
   if(!['string','number'].includes(typeof row[0])||!/^\d{1,8}$/.test(row[0])||seen.has(String(row[0])))bad()
   const id=String(row[0])
   seen.add(id)
   const values=row.slice(1).map(number)
   if(!values.every(good))bad()
   const points=Array.from({length:values.length/2},(_,i)=>[values[i*2],values[i*2+1]])
   if(!shape(points,type==='mw'))bad()
   return {id,points}
  })
 }
 const decode=(reply,mid,type)=>rows(reply,mid,type).map(row=>row.points)
 // Both reads of the active floor. One may fail without hiding the other.
 async function read(send,mid){
  const found={}
  await Promise.all(KEYS.map(async([key,type])=>{
   try{found[key]={list:decode(await send('getMapSet_V2',{mid,type}),mid,type)}}
   catch{found[key]={failed:true}}
  }))
  return found
 }
 // Stored with a floor as {go:{at,list,failed},mop:{...}}. `at` is the last good read.
 function stored(value){
  const out={}
  for(const [key] of KEYS){
   const item=value?.[key]
   if(!item||!Number.isSafeInteger(item.at)||item.at<0||!Array.isArray(item.list)||item.list.length>ZONES)continue
   if(!item.list.every(p=>Array.isArray(p)&&p.length>=2&&p.length<=POINTS&&
     p.every(q=>Array.isArray(q)&&q.length===2&&q.every(good))&&shape(p,key==='mop')))continue
   out[key]={at:item.at,list:item.list,...(item.failed===true&&{failed:true})}
  }
  return Object.keys(out).length?out:undefined
 }
 // A failed read keeps what was read before and says so.
 function update(old,found,at){
  const out={...old}
  for(const [key] of KEYS)if(found[key])out[key]=found[key].failed?
   {at:old?.[key]?.at||0,list:old?.[key]?.list||[],failed:true}:{at,list:found[key].list}
  return out
 }
 // Two copies of a floor: the newer good read of each type wins.
 function merge(mine,theirs,when){
  const other=stored(theirs),out={...mine}
  for(const [key] of KEYS){
   const a=mine?.[key],b=other?.[key]
   if(b&&(!a||when(b.at)>when(a.at)))out[key]={at:b.at,list:b.list,...(a?a.failed&&{failed:true}:b.failed&&{failed:true})}
  }
  return Object.keys(out).length?out:undefined
 }

 // ---- What the page and the planner ask.
 const list=floor=>KEYS.flatMap(([key])=>(floor?.zones?.[key]?.list||[]).map(points=>({key,line:points.length===2,points})))
 const failed=floor=>KEYS.some(([key])=>floor?.zones?.[key]?.failed)
 const name=zone=>zone.key==='mop'?'No-mop area':zone.line?'No-go line':'No-go area'
 function within([x,y],ring){
  let hit=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
   const [a,b]=ring[i],[c,d]=ring[j]
   if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))hit=!hit
  }
  return hit
 }
 // Does the segment pass through the inside of the box? Touching its edge is not enough.
 function crosses(a,b,[x0,y0,x1,y1]){
  let from=0,to=1
  for(const [start,step,low,high] of [[a[0],b[0]-a[0],x0+1,x1-1],[a[1],b[1]-a[1],y0+1,y1-1]]){
   if(!step){if(start<low||start>high)return false;continue}
   const one=(low-start)/step,two=(high-start)/step
   from=Math.max(from,Math.min(one,two));to=Math.min(to,Math.max(one,two))
   if(from>to)return false
  }
  return true
 }
 const meetsBox=(zone,box)=>zone.points.some((p,i)=>(i||!zone.line)&&crosses(zone.points.at(i-1),p,box))||
  !zone.line&&within([(box[0]+box[2])/2,(box[1]+box[3])/2],zone.points)
 // What one spot rectangle [x0,y0,x1,y1] overlaps.
 function spot(floor,box){
  const hit=list(floor).filter(zone=>meetsBox(zone,box))
  return {noGo:hit.some(z=>z.key==='go'&&!z.line),line:hit.some(z=>z.line),noMop:hit.some(z=>z.key==='mop')}
 }
 function clearOf(p,ring,gap){
  return ring.every((b,i)=>{
   const a=ring.at(i-1),dx=b[0]-a[0],dy=b[1]-a[1],size=dx*dx+dy*dy
   const t=size?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/size)):0
   return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)>=gap
  })
 }
 // Is a point outside this zone and at least this far from its edge?
 const away=(points,p,gap)=>(points.length<3||!within(p,points))&&clearOf(p,points,gap)
 // Is part of a room behind this no-go zone? A line or an edge along a wall or a doorway
 // does not count: 10 cm of the room must be affected.
 function blocks(zone,ring){
  const deep=p=>within(p,ring)&&clearOf(p,ring,100)
  const xs=zone.points.map(p=>p[0]),ys=zone.points.map(p=>p[1])
  if(zone.line){
   const [a,b]=zone.points,steps=Math.min(2000,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/50))
   for(let i=0;i<=steps;i++)if(deep([a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps]))return true
   return false
  }
  const rx=ring.map(p=>p[0]),ry=ring.map(p=>p[1])
  const left=Math.max(Math.min(...xs),Math.min(...rx)),right=Math.min(Math.max(...xs),Math.max(...rx))
  const low=Math.max(Math.min(...ys),Math.min(...ry)),high=Math.min(Math.max(...ys),Math.max(...ry))
  const step=Math.max(50,(right-left)/120,(high-low)/120)
  for(let x=left+step/2;x<right;x+=step)for(let y=low+step/2;y<high;y+=step)
   if(within([x,y],zone.points)&&deep([x,y]))return true
  return false
 }
 // The chosen room IDs that have a no-go zone inside. Rooms without an outline are unknown.
 function blocked(floor,ids){
  const zones=list(floor).filter(z=>z.key==='go')
  return ids.filter(id=>{
   const room=floor?.rooms?.find(r=>r.closed&&String(r.room)===String(id))
   return !!room&&zones.some(z=>blocks(z,room.points))
  })
 }
 function words(zones,count){
  return ['No-go line','No-go area','No-mop area'].flatMap(kind=>{
   const n=zones.filter(z=>name(z)===kind).length
   const term=kind.toLowerCase()
   return n?[count?count(n,term,term+'s'):n+' '+term+(n>1?'s':'')]:[]
  }).join(', ')
 }
 return {ZONES,rows,away,within,decode,read,stored,update,merge,list,failed,name,spot,blocked,words}
})()
if(typeof module!=='undefined')module.exports=zoneMarks
