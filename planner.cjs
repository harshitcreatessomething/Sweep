'use strict'
const {job}=require('./readings.cjs')
const {decompress}=require('lzma')
const TYPES={1:'Living room',2:'Dining room',3:'Bedroom',4:'Study',5:'Kitchen',6:'Bathroom',7:'Laundry',8:'Lounge',9:'Storage',10:'Kids room',11:'Sunroom',12:'Corridor',13:'Balcony',14:'Gym'}
const reject=message=>{throw Object.assign(new Error(message),{userMessage:message})}
function unpack(value){
 if(Array.isArray(value))return value
 if(typeof value!=='string'||value.length>200000)reject('No complete room list. The robot may deliver rooms through a separate stream.')
 if(/^[{[]/.test(value.trim())){try{return JSON.parse(value)}catch{reject('Room data was cut off. Reload the map.')}}
 const b=Buffer.from(value,'base64')
 if(b.length>=4&&b.readUInt32LE(0)===0xfd2fb528){
  try{return JSON.parse(require('node:zlib').zstdDecompressSync(b,{maxOutputLength:1000000}).toString())}
  catch{reject('Room data could not be decoded. No map changes made.')}
 }
 if(b.length<10||!b.readUInt32LE(5)||b.readUInt32LE(5)>1000000||b.readUInt32LE(1)>33554432||b[0]>=225)reject('Unsupported room data. No map changes made.')
 // In the short header the next four bytes are payload, never a size.
 const candidates=[Buffer.concat([b.subarray(0,9),Buffer.alloc(4),b.subarray(9)])]
 if(b.length>=13&&b.readUInt32LE(9)===0)candidates.unshift(b)
 for(const bytes of candidates){
  try{const d=decompress([...new Int8Array(bytes)]);return JSON.parse(typeof d==='string'?d:Buffer.from(d).toString())}catch{}
 }
 reject('Room data could not be decoded. No map changes made.')
}
async function activeMap(read){
 const map={...await read('getMapInfo_V2',{type:'0'}).catch(()=>({}))}
 const valid=m=>['number','string'].includes(typeof m)&&/^[a-zA-Z0-9_-]{1,64}$/.test(String(m))&&String(m)!=='0'
 if(!valid(map.mid)||(map.using!=null&&Number(map.using)!==1)){
  const cached=await read('getCachedMapInfo').catch(()=>({}))
  const active=Object.values(cached?.info||{}).filter(m=>m&&Number(m.using)===1&&valid(m.mid))
  const current=[...new Map(active.map(m=>[String(m.mid),m])).values()]
  if(current.length>1)reject('Multiple active maps reported. Check the floor in Yeedi.')
  if(current.length===1)map.mid=current[0].mid
  else{
   const pos=await read('getPos_V2',{mid:'0',type:['deebotPos']}).catch(()=>({}))
   if(![undefined,0,'0',false].includes(pos?.deebotPos?.invalid)||!valid(pos?.mid)||current.length>1||String(pos.mid)===String(map.mid)&&Number(map.using)===0)reject('Yeedi did not return one active map ID. Try again while docked. Your saved map is unchanged.')
   map.mid=pos.mid
  }
 }
 return map
}
async function rooms(read,preview=false){
 const map=await activeMap(read)
 let data=await read('getMapSet_V2',{mid:map.mid,type:'ar'})
 // Assemble only complete batches delivered together. Never mix independent requests.
 if(Array.isArray(data)||Array.isArray(data?.packets)){
  const parts=[...(Array.isArray(data)?data:data.packets)]
  const bad=()=>reject('Incomplete room packets. Reload the map while docked.')
  if(!parts.length||parts.length>32||parts.some(p=>!p||typeof p!=='object'||!/^\d{1,2}$/.test(String(p.index))))bad()
  parts.sort((a,b)=>Number(a.index)-Number(b.index))
  const first=parts[0],start=Number(first.index)
  if(![0,1].includes(start)||first.batid==null||!String(first.batid).trim()||String(first.mid)!==String(map.mid))bad()
  let size=0
  for(const [i,p] of parts.entries()){
   if(p.batid!==first.batid||p.mid!==first.mid||p.type!=='ar'||Number(p.serial)!==parts.length||Number(p.index)!==start+i||typeof p.subsets!=='string'||!(p.subsets.length)||(size+=p.subsets.length)>200000)bad()
  }
  data={...first,serial:1,subsets:parts.map(p=>p.subsets).join('')}
 }
 if(!data||data.serial!=null&&Number(data.serial)!==1)reject('Waiting for complete room data. Try reloading the map.')
 if((data.mid!=null&&String(data.mid)!==String(map.mid))||Number(data.serial)>1||data.type&&data.type!=='ar')reject('The room list is incomplete or has changed. No rooms selected.')
 const list=unpack(data.subsets)
 if(!Array.isArray(list)||!list.length||list.length>80)reject('No usable rooms found.')
 const coord=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^-?\d{1,9}(\.\d+)?$/.test(v)?Number(v):null
 const result=list.map(a=>{
  if(!Array.isArray(a)||!['string','number'].includes(typeof a[0])||!/^\d{1,8}$/.test(a[0]))reject('Unrecognized room ID. Recheck your map.')
  return {x:coord(a[5]),y:coord(a[6]),id:String(a[0]),name:String(a[1]||'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,48),links:String(a[3]??'').split(/[-,]/).map(v=>v.trim()).filter(i=>/^\d+$/.test(i))}
 }).sort((a,b)=>Number(a.id)-Number(b.id))
 if(new Set(result.map(a=>Number(a.id))).size!==result.length)reject('Duplicate room IDs. Reload your map.')
 // The robot sends a room type. Use it when the room has no name of its own.
 const types=new Map(list.map(a=>[String(a[0]),TYPES[a[2]]]))
 result.forEach((r,i)=>{if(!r.name)r.name=types.get(r.id)||'Room '+(i+1)})
 const labels=result.map(r=>r.name.toLowerCase())
 const reserved=new Set(labels)
 for(const r of result)if(labels.filter(x=>x===r.name.toLowerCase()).length>1){
  let label=r.name+' #'+r.id
  while(reserved.has(label.toLowerCase()))label+='#'
  reserved.add(label.toLowerCase())
  r.name=label
 }
 const known=new Set(result.map(r=>r.id))
 for(const r of result)r.links=[...new Set(r.links.filter(id=>known.has(id)&&id!==r.id))].sort()
 const response={mid:String(map.mid),rooms:result}
 if(preview){
  const settings={}
  for(const a of list){
   if(typeof a[7]==='string'&&/^[12]-(0|1|1000)-[012]$/.test(a[7])){
    const [passes,speed,water]=a[7].split('-').map(Number)
    settings[String(a[0])]={passes,speed,water}
   }
  }
  if(Object.keys(settings).length)response.roomSettings=settings
 }
 return response
}
// Minimum doorway crossings, including the return to the chosen base room.
function optimize(rooms,ids,base,focus=[],last,avoid=[],first){
 if(first!==undefined&&(typeof first!=='string'||!ids.includes(first)))reject('Choose a first room from this route.')
 if(first!==undefined&&first===last&&ids.length>1)reject('Choose different first and final rooms.')
 if(last!==undefined&&(typeof last!=='string'||!ids.includes(last)))reject('Choose a final room from this route.')
 if(!Array.isArray(focus)||focus.length>12||focus.some(id=>!ids.includes(id)))reject('Choose priority rooms from this route.')
 const targets=new Set(focus)
 const near=new Map(rooms.map(r=>[r.id,new Set()]))
 if(!near.has(base)||!ids.length||ids.length>12||new Set(ids).size!==ids.length||ids.some(i=>!near.has(i)))reject('Select a base and 1–12 rooms.')
 // Exclude rooms before building either direction of each doorway. These
 // restrictions apply to every preview leg, including the return to base.
 if(!Array.isArray(avoid)||avoid.length>near.size)reject('Choose rooms to avoid from this map.')
 for(const id of avoid){
  if(typeof id!=='string'||id===base||ids.includes(id)||!near.delete(id))reject('Only unselected rooms other than the base can be avoided. Choose each room once.')
 }
 for(const r of rooms)if(near.has(r.id))for(const t of r.links)if(near.has(t)&&t!==r.id){near.get(r.id).add(t);near.get(t).add(r.id)}
 // Doorways have equal cost. Search only from possible stops, retaining the
 // predecessor of each room so every leg can show the reported connections.
 // Stable neighbor order keeps equal-length alternatives from flickering.
 for(const [id,links] of near)near.set(id,[...links].sort())
 const dist=new Map(),parents=new Map()
 for(const start of new Set([base,...ids])){
  const hops=new Map([[start,0]]),parent=new Map(),queue=[start]
  for(const room of queue)for(const next of near.get(room)){
   if(hops.has(next))continue
   hops.set(next,hops.get(room)+1)
   parent.set(next,room)
   queue.push(next)
  }
  dist.set(start,hops);parents.set(start,parent)
 }
 const d=(i,j)=>dist.get(i).get(j)??Infinity
 if(ids.some(i=>!Number.isFinite(d(i,base))))reject(avoid.length?'No route connects all selected rooms while avoiding those rooms. Allow a passage or change the selection.':'Incomplete doorway connections. Use your manual order instead.')
 // The baseline uses the same allowed doorways but drops both stop
 // constraints. First and last apply to cleaning order only, not transit.
 const all=(1<<ids.length)-1
 const lastBit=last===undefined?0:1<<ids.indexOf(last)
 const cache=new Map()
 function solve(at,mask){
  if(!mask)return {cost:d(at,base),free:d(at,base),delay:0,priority:0,path:[]}
  const key=at+':'+mask
  if(cache.has(key))return cache.get(key)
  let best={cost:Infinity},free=Infinity
  for(let i=0;i<ids.length;i++)if(mask&(1<<i)){
   const next=solve(ids[i],mask^(1<<i)),leg=d(at,ids[i])
   free=Math.min(free,leg+next.free)
   if(mask===all&&first!==undefined&&ids[i]!==first)continue
   if(lastBit===(1<<i)&&mask!==lastBit)continue
   const cost=leg+next.cost
   // Same round trip? Visit more selected rooms earlier.
   const delay=next.delay+leg*(next.path.length+1)
   const remaining=next.path.reduce((n,id)=>n+Number(targets.has(id)),Number(targets.has(ids[i])))
   const priority=next.priority+leg*remaining
   if(cost<best.cost||cost===best.cost&&(priority<best.priority||priority===best.priority&&delay<best.delay))best={cost,priority,delay,path:[ids[i],...next.path]}
  }
  best.free=free
  cache.set(key,best);return best
 }
 const before=ids.concat(base).reduce((s,i,k)=>s+d(k?ids[k-1]:base,i),0)
 const best=solve(base,all)
 const delay=ids.reduce((s,id,i)=>s+d(i?ids[i-1]:base,id)*(ids.length-i),0)
 let distance=0,priorityBefore=0
 ids.forEach((id,i)=>{distance+=d(i?ids[i-1]:base,id);if(targets.has(id))priorityBefore+=distance})
 const changed=(first!==undefined&&ids[0]!==first)||(lastBit!==0&&ids.at(-1)!==last)||best.cost<before||best.priority<priorityBefore||best.delay<delay
 // A transit room is never added to the selected stop list. The final leg
 // returns to the base, even if it was also selected as a cleaning stop.
 const order=changed?best.path:ids
 let arrival=0
 const legs=order.concat(base).map((to,k)=>{
  const from=k?order[k-1]:base,crossings=d(from,to),via=[]
  for(let room=to;room!==from;){
   room=parents.get(from).get(room)
   if(room!==from)via.push(room)
  }
  arrival+=crossings
  return {from,to,via:via.reverse(),crossings,arrival,kind:k===order.length?'return':'stop'}
 })
 return {
  before,after:best.cost,ids:order,legs,arrivalBefore:delay,arrivalAfter:best.delay,
  ...(avoid.length?{avoid:[...avoid]}:{}),
  ...(first!==undefined?{first}:{}),
  ...(last!==undefined?{last}:{}),
  ...(first!==undefined||last!==undefined?{unconstrained:best.free}:{}),
  ...(targets.size?{priorityBefore,priorityAfter:best.priority}:{})
 }
}
const profiles={
 Thorough:[['WorkMode','mode',0],['WaterInfo','amount',2],['Speed','speed',1],['AdvancedMode','enable',1],['CleanCount','count',2]],
 Daily:[['WorkMode','mode',1],['Speed','speed',0],['AdvancedMode','enable',1],['CleanCount','count',1]],
 Deep:[['WorkMode','mode',1],['Speed','speed',1],['AdvancedMode','enable',1],['CleanCount','count',2]],
 Quiet:[['WorkMode','mode',1],['Speed','speed',1000],['AdvancedMode','enable',0],['CleanCount','count',1]],
 Mop:[['WorkMode','mode',0],['WaterInfo','amount',1],['Speed','speed',0],['AdvancedMode','enable',1],['CleanCount','count',1]]
}
async function apply(send,profile){
 if(!Object.hasOwn(profiles,profile))reject('Unknown routine.')
 const current=await send('getCleanInfo_V2')
 if(job(current).state!=='idle')reject('Wait for an idle robot before applying a routine.')
 const settings=profiles[profile],changed=[]
 // Check every capability before changing any setting.
 const snapshots=new Map()
 for(const [name,key] of settings){
  const value=(await send('get'+name))?.[key]
  if(value==null)reject('Cannot read '+name+'. No settings were changed.')
  snapshots.set(name,value)
 }
 for(const [name,key,v] of settings){
  try{
   const before={[key]:snapshots.get(name)}
   if(before[key]==null)throw Error()
   if(String(before[key])===String(v))continue
   await send('set'+name,{[key]:v})
   changed.push(name)
   const check=await send('get'+name)
   if(String(check[key])!==String(v))throw Error()
  }catch{reject('Could not verify '+name+'. Some settings may have changed. Check Yeedi before starting. No cleaning was started.')}
 }
 return {changed}
}
module.exports={activeMap,rooms,optimize,apply,unpack}

