'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {splitRoom,splitAreas}=require('./model.cjs')
const {history,mergeHistory}=require('./cleaning-history.cjs')
const marks=require('./zone-marks.cjs')
function privateStore(robot,base,externalKey,suffix='.floor'){
 const windows=process.platform==='win32'
 const dir=base||path.join(windows?process.env.LOCALAPPDATA:path.join(require('node:os').homedir(),'Library','Application Support'),'Sweep','Floors')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const keyFile=path.join(dir,'local.key')
 const wrap=(v,open)=>windows?require('./vault.cjs').crypt(v,open):v
 if(!externalKey&&!fs.existsSync(keyFile))fs.writeFileSync(keyFile,wrap(crypto.randomBytes(32),false),{flag:'wx',mode:0o600})
 const key=externalKey||wrap(fs.readFileSync(keyFile),true)
 const name=mid=>path.join(dir,crypto.createHmac('sha256',key).update(JSON.stringify([robot,mid])).digest('hex')+suffix)
 return {
  read(mid){
   const file=name(mid)
   if(!fs.existsSync(file))return null
   const data=fs.readFileSync(file)
   const c=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
   c.setAAD(Buffer.from(path.basename(file)));c.setAuthTag(data.subarray(12,28))
   return JSON.parse(Buffer.concat([c.update(data.subarray(28)),c.final()]))
  },
  write(mid,value){
   const file=name(mid),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv)
   c.setAAD(Buffer.from(path.basename(file)))
   const enc=Buffer.concat([c.update(JSON.stringify(value)),c.final()])
   fs.writeFileSync(file+'.tmp',Buffer.concat([iv,c.getAuthTag(),enc]),{mode:0o600})
   fs.renameSync(file+'.tmp',file)
  },
  remove(mid){fs.rmSync(name(mid),{force:true})}
 }
}
// Only combine observed paths with exactly coincident endpoints. Reject forks,
// self-crossings and backtracking so the editor cannot invent a missing edge.
function stitch(previous,current){
 if(!previous||previous.closed||current.closed)return current
 const a=previous.points,b=current.points
 const same=(p,q)=>p[0]===q[0]&&p[1]===q[1]
 if(a.length+b.length>900)return current
 for(const x of [a,[...a].reverse()])for(const y of [b,[...b].reverse()]){
  if(!same(x.at(-1),y[0]))continue
  const points=x.concat(y.slice(1))
  const closed=same(points[0],points.at(-1))
  const vertices=closed?points.slice(1):points
  if(new Set(vertices.map(v=>v.join(','))).size!==vertices.length)continue
  if(closed&&vertices.length<3)continue
  const side=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
  let valid=true,area=0
  for(let i=1;i<points.length&&valid;i++){
   const p=points[i-1],q=points[i]
   area+=p[0]*q[1]-p[1]*q[0]
   for(let j=i+2;j<points.length;j++){
    if(closed&&i===1&&j===points.length-1)continue
    const r=points[j-1],s=points[j]
    if([0,1].some(k=>Math.max(p[k],q[k])<Math.min(r[k],s[k])||Math.max(r[k],s[k])<Math.min(p[k],q[k])))continue
    if(side(p,q,r)*side(p,q,s)<=0&&side(r,s,p)*side(r,s,q)<=0){valid=false;break}
   }
  }
  if(valid&&(!closed||area))return {...current,closed,points}
 }
 return b.length>=a.length?current:previous
}
const named=(names,count)=>Array.isArray(names)&&names.length===count&&names.every(n=>typeof n==='string'&&n.trim()&&n.length<=32&&!/[\x00-\x1f]/.test(n))
// Two shapes are stored: one cut as {names,axis,percent}, several as {names,cuts}.
function divides(edit,points){
 if(edit.cuts===undefined)return !edit.axis||!!splitRoom(points,edit.axis,edit.percent)
 return !!splitAreas(points,edit.cuts)&&named(edit.names,edit.cuts.length+1)
}
// A label belongs to a place, not only to a room ID that the robot may reuse.
function fits(edit,home,room){
 if(!room?.closed)return false
 for(const k of [0,1]){
  const a=home.map(p=>p[k]),b=room.points.map(p=>p[k])
  const lo=Math.max(Math.min(...a),Math.min(...b)),hi=Math.min(Math.max(...a),Math.max(...b))
  if(hi-lo<.5*Math.max(Math.max(...a)-Math.min(...a),Math.max(...b)-Math.min(...b)))return false
 }
 return divides(edit,room.points)
}
// Names and dividers that no longer fit their room are set aside with the outline they
// belonged to, never dropped. They return when that outline does. A new edit or a reset
// of the room discards them.
function park(data,id,item){
 if(item)(data.parked??={})[id]=item
 else if(data.parked){delete data.parked[id];if(!Object.keys(data.parked).length)delete data.parked}
}
// At most 80 rooms. Drop unnamed ones first, then those not seen for longest.
const trim=(rooms,data)=>{
 const kept=r=>!!(data.edits[r.room]||data.parked?.[r.room])
 return rooms.length<=80?rooms:[...rooms].sort((a,b)=>kept(b)-kept(a)||b.at-a.at).slice(0,80)
}
// A copy stamped by a clock that ran ahead must not outrank live readings.
const when=at=>at<=Date.now()+300000?at:0
function book(store,clock,first=0){
 let floor,data,rev=first,warning=false,run=false
 let runs,sample=0,changed=false
 // Hand off only bounded summaries. A different floor's geometry and track
 // must never be borrowed from the active cache during an archive flush.
 const departedHistory=new Map()
 function finishHistory(){
  sample++
  runs?.close()
 }
 function load(mid){
  if(mid===floor)return
  finishHistory()
  if(changed&&floor&&floor!=='0'){
   departedHistory.set(floor,{rows:data.history})
   if(departedHistory.size>8)departedHistory.delete(departedHistory.keys().next().value)
  }
  changed=false
  floor=mid;rev++;warning=false;run=false
  try{data=store?.read(mid)}catch{warning=true;data=null}
  if(!data)data={rooms:[],walls:[],edits:{},runs:0,at:0}
  if(data.history)data.history=mergeHistory([],data.history)
  // Zones are optional. A floor saved without them stays exactly as it was.
  if(data.zones!==undefined){const zones=marks.stored(data.zones);if(zones)data.zones=zones;else delete data.zones}
  // A saved division that cannot be drawn is set aside like one that no longer fits.
  for(const room of data.rooms||[]){
   const id=room.room,edit=data.edits?.[id]
   if(!room.closed||edit?.cuts===undefined||divides(edit,room.points))continue
   delete data.edits[id]
   if(!data.parked?.[id])park(data,id,{edit,points:room.points,stamp:data.editTimes?.[id]??1})
  }
  if(clock)runs=history(row=>{
   data.history=mergeHistory(data.history,[row]);changed=true
   // History changes the encrypted backup, never the geometry or edit revision.
   save(false)
  },clock)
 }
 function save(revise=true){
  if(revise)rev++
  if(!store||warning)return
  try{store.write(floor,data)}catch{warning=true}
 }
 function snapshot(){
  if(!data?.at)return null
  const {history:_,...drawing}=data
  return {...drawing,revision:rev,saved:!!store&&!warning}
 }
 return {
  load,snapshot,finishHistory,departedHistory,
  history:()=>floor&&floor!=='0'?data?.history||[]:null,
  captureJob(){
   if(!runs)return
   const current=runs,order=++sample
   return job=>{if(current===runs&&sample===order)current.sample(job)}
  },
  captureStats:()=>runs?.captureStats(),
  running:()=>runs?.running()??null,
  active:()=>floor,
  reconcile(saved){
   if(!data||!saved)return true
   const merged=structuredClone(data)
   if(saved.history?.length)merged.history=mergeHistory(data.history,saved.history)
   const zones=marks.merge(merged.zones,saved.zones,when)
   if(zones)merged.zones=zones
   if(!saved.at){
    if(JSON.stringify([merged.history,merged.zones])!==JSON.stringify([data.history,data.zones])){data=merged;save(false)}
    return !warning
   }
   const indexed=new Map(merged.rooms.map(r=>[r.room,r]))
   merged.editTimes??={}
   for(const old of saved.rooms){
    const id=old.room,live=indexed.get(id)
    if(!live||old.closed&&(!live.closed||when(old.at)>when(live.at))){
     const mine=merged.edits[id]
     if(live&&mine&&!fits(mine,live.points,old)){
      const stamp=merged.editTimes[id]??1
      if(!(merged.parked?.[id]?.stamp>=stamp))park(merged,id,{edit:mine,points:live.points,stamp})
      delete merged.edits[id];delete merged.editTimes[id]
     }
     indexed.set(id,old)
    }
    const edit=saved.edits[id],aside=saved.parked?.[id],room=indexed.get(id)
    const stamp=saved.editTimes?.[id]??(edit?1:0)
    const own=merged.parked?.[id]
    // Our own parked label may fit the outline that was just adopted.
    for(const item of [{edit,points:old.points,stamp},...(aside?[aside]:[]),...(own?[own]:[])]){
     const mine=merged.edits[id],current=merged.editTimes[id]??(mine?1:0),kept=merged.parked?.[id]
     if(!item.stamp||item.stamp<current)continue
     if(!item.edit){
      // A reset wins only when newer. With an equal stamp the name was merely set aside.
      if(item.stamp===current)continue
      delete merged.edits[id];merged.editTimes[id]=item.stamp
      if(kept&&kept.stamp<item.stamp)park(merged,id)
     }else if(item.stamp===current&&mine){
      if(JSON.stringify(item.edit)!==JSON.stringify(mine))return false
     }else if(fits(item.edit,item.points,room)){
      merged.edits[id]=item.edit;merged.editTimes[id]=item.stamp
      if(kept&&kept.stamp<=item.stamp)park(merged,id)
     }else if(!kept||kept.stamp<item.stamp)park(merged,id,{edit:item.edit,points:item.points,stamp:item.stamp})
    }
   }
   merged.rooms=trim([...indexed.values()],merged)
   if(saved.walls.length&&(!merged.walls.length||when(saved.wallsAt??saved.at)>when(merged.wallsAt??merged.at))){
    merged.walls=saved.walls
    merged.wallsAt=saved.wallsAt??saved.at
   }
   merged.at=Math.max(data.at,saved.at)
   merged.runs=Math.max(data.runs,saved.runs)
   if(JSON.stringify(merged)!==JSON.stringify(data)){data=merged;save()}
   return !warning
  },
  // What the Cube reported for its zones. A result for a floor left behind is dropped.
  zones(mid,found){
   if(mid!==floor||!data)return
   const next=marks.update(data.zones,found,Date.now())
   const shown=z=>JSON.stringify([z?.go?.list,z?.go?.failed,z?.mop?.list,z?.mop?.failed])
   const changed=shown(next)!==shown(data.zones)
   data.zones=next
   // Before the first drawing there is no floor to store. The next drawing saves both.
   if(data.at)save(changed)
  },
  state(state){
   if(state==='idle')run=false
   if(data&&!run&&['working','cleaning','clean'].includes(state)){
    run=true;data.runs++;save()
   }
  },
  observe(drawing){
   load(drawing.mid)
   const rooms=new Map(data.rooms.map(r=>[r.room,r]))
   const walls=drawing.lines.filter(l=>l.room===null)
   const incoming=drawing.lines.filter(l=>l.room!==null)
   for(const next of incoming){
    const prev=rooms.get(next.room)
    const line=stitch(prev,next)
    if(line===prev)continue
    if(prev?.closed&&!line.closed)continue
    // Keep names on small changes. Set them aside if a room ID was reused elsewhere.
    const id=line.room,edit=data.edits[id],stamp=data.editTimes?.[id]??1,aside=data.parked?.[id]
    const lost=prev&&edit&&!fits(edit,prev.points,line)
    if(lost)delete data.edits[id]
    if(!data.edits[id]&&aside&&fits(aside.edit,aside.points,line)){
     data.edits[id]=aside.edit;(data.editTimes??={})[id]=aside.stamp;park(data,id)
    }
    if(lost)park(data,id,{edit,points:prev.points,stamp})
    rooms.set(line.room,{...line,at:drawing.at})
   }
   data.rooms=trim([...rooms.values()],data).sort((a,b)=>b.at-a.at)
   if(walls.length){data.walls=walls;data.wallsAt=drawing.at}
   data.at=drawing.at
   save()
  },
  edit(q){
   const target=data?.rooms.find(r=>r.room===q.room&&r.closed)
   if(!target||q.revision!==rev)throw Error('Refresh this floor first.')
   if(q.reset===true)delete data.edits[target.room]
   else{
    const names=q.names,several=q.cuts!==undefined
    // One cut keeps the older shape, which every Sweep version can draw.
    if(several&&(q.axis||!Array.isArray(q.cuts)||q.cuts.length<2||!splitAreas(target.points,q.cuts)))throw Error('Move the divider to make connected areas.')
    if(!named(names,several?q.cuts.length+1:q.axis?2:1))throw Error('Enter a short name for each area.')
    if(q.axis&&!splitRoom(target.points,q.axis,q.percent))throw Error('Move the divider to make two connected areas.')
    data.edits[target.room]={names:names.map(n=>n.trim()),...(several?{cuts:q.cuts.map(({part,axis,percent})=>({part,axis,percent}))}:q.axis?{axis:q.axis,percent:q.percent}:{})}
   }
   park(data,q.room)
   data.editTimes??={}
   data.editTimes[q.room]=Math.max(Date.now(),(data.editTimes[q.room]||0)+1)
   save();return snapshot()
  }
 }
}
module.exports={book,privateStore}
