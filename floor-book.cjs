'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {splitRoom}=require('./model.cjs')
function privateStore(robot,base,externalKey){
 const windows=process.platform==='win32'
 const dir=base||path.join(windows?process.env.LOCALAPPDATA:path.join(require('node:os').homedir(),'Library','Application Support'),'Sweep','Floors')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const keyFile=path.join(dir,'local.key')
 const wrap=(v,open)=>windows?require('./vault.cjs').crypt(v,open):v
 if(!externalKey&&!fs.existsSync(keyFile))fs.writeFileSync(keyFile,wrap(crypto.randomBytes(32),false),{flag:'wx',mode:0o600})
 const key=externalKey||wrap(fs.readFileSync(keyFile),true)
 const name=mid=>path.join(dir,crypto.createHmac('sha256',key).update(JSON.stringify([robot,mid])).digest('hex')+'.floor')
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
  }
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
function book(store){
 let floor,data,rev=0,warning=false,run=false
 function load(mid){
  if(mid===floor)return
  floor=mid;rev++;warning=false;run=false
  try{data=store?.read(mid)}catch{warning=true;data=null}
  if(!data)data={rooms:[],walls:[],edits:{},runs:0,at:0}
 }
 function save(){
  rev++
  if(!store||warning)return
  try{store.write(floor,data)}catch{warning=true}
 }
 function snapshot(){
  if(!data?.at)return null
  return {...data,revision:rev,saved:!!store&&!warning}
 }
 return {
  load,snapshot,
  active:()=>floor,
  reconcile(saved){
   if(!data||!saved?.at)return true
   const merged=structuredClone(data)
   const indexed=new Map(merged.rooms.map(r=>[r.room,r]))
   merged.editTimes??={}
   for(const old of saved.rooms){
    const id=old.room,live=indexed.get(id)
    if(!live||(!live.closed&&old.closed))indexed.set(id,old)
    const edit=saved.edits[id]
    const stamp=saved.editTimes?.[id]??(edit?1:0)
    const current=merged.editTimes[id]??(merged.edits[id]?1:0)
    if(!stamp||stamp<current)continue
    if(stamp===current){
     if(JSON.stringify(edit)!==JSON.stringify(merged.edits[id]))return false
     continue
    }
    if(edit){
     const room=indexed.get(id)
     if(!room.closed)return false
     // Never apply a label from a reused room ID in a different location.
     for(const k of [0,1]){
      const a=old.points.map(p=>p[k]),b=room.points.map(p=>p[k])
      const lo=Math.max(Math.min(...a),Math.min(...b)),hi=Math.min(Math.max(...a),Math.max(...b))
      if(hi-lo<.5*Math.max(Math.max(...a)-Math.min(...a),Math.max(...b)-Math.min(...b)))return false
     }
     if(edit.axis&&!splitRoom(room.points,edit.axis,edit.percent))return false
     merged.edits[id]=edit
    }else delete merged.edits[id]
    merged.editTimes[id]=stamp
   }
   if(indexed.size>80)return false
   merged.rooms=[...indexed.values()]
   if(!merged.walls.length)merged.walls=saved.walls
   merged.at=Math.max(data.at,saved.at)
   merged.runs=Math.max(data.runs,saved.runs)
   if(JSON.stringify(merged)!==JSON.stringify(data)){data=merged;save()}
   return !warning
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
    // Keep names on small changes. Retire the edit if a room ID was reused elsewhere.
    if(prev&&data.edits[line.room]){
     const bounds=(pts,i)=>{const a=pts.map(p=>p[i]);return [Math.min(...a),Math.max(...a)]}
     for(const i of [0,1]){
      const [a,b]=bounds(prev.points,i),[c,d]=bounds(line.points,i)
      if(Math.min(b,d)-Math.max(a,c)<.5*Math.max(b-a,d-c))delete data.edits[line.room]
     }
     const e=data.edits[line.room]
     if(e?.axis&&!splitRoom(line.points,e.axis,e.percent))delete data.edits[line.room]
    }
    rooms.set(line.room,{...line,at:drawing.at})
   }
   data.rooms=[...rooms.values()].sort((a,b)=>b.at-a.at).slice(0,80)
   if(walls.length)data.walls=walls
   data.at=drawing.at
   save()
  },
  edit(q){
   const target=data?.rooms.find(r=>r.room===q.room&&r.closed)
   if(!target||q.revision!==rev)throw Error('Refresh this floor first.')
   if(q.reset===true)delete data.edits[target.room]
   else{
    const names=q.names
    if(!Array.isArray(names)||names.length!==(q.axis?2:1)||names.some(n=>typeof n!=='string'||!n.trim()||n.length>32||/[\x00-\x1f]/.test(n)))throw Error('Enter a short name for each area.')
    if(q.axis&&!splitRoom(target.points,q.axis,q.percent))throw Error('Move the divider to make two connected areas.')
    data.edits[target.room]={names:names.map(n=>n.trim()),...(q.axis?{axis:q.axis,percent:q.percent}:{})}
   }
   data.editTimes??={}
   data.editTimes[q.room]=Math.max(Date.now(),(data.editTimes[q.room]||0)+1)
   save();return snapshot()
  }
 }
}
module.exports={book,privateStore}
