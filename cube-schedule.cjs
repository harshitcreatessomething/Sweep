'use strict'
// Data only. No session, timers, wake service, or transport. The server supplies
// the current Cube's actual getSched_V2 data array, active map and fresh add ID.
// Reference: https://github.com/marvinformatics/bumper-app/pull/11 (8b555a2).
// A different robot accepted that format. A Cube write is still unverified.
const {createHash}=require('node:crypto')
const read=()=>({name:'getSched_V2',data:{type:1}})
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype
const isSid=x=>typeof x==='string'&&/^\d{14}$/.test(x)
const roomId=x=>typeof x==='string'&&/^(0|[1-9]\d{0,7})$/.test(x)
const integer=(x,max)=>Number.isInteger(x)&&x>=0&&x<=max
const pad=n=>String(n).padStart(2,'0')
function refuse(code='INVALID'){
 throw Object.assign(Error('Check the schedules on the Cube again.'),{code})
}
function newSid(milliseconds,digit){
 if(!Number.isSafeInteger(milliseconds)||!/^\d{13}$/.test(String(milliseconds))||!integer(digit,9))refuse()
 return String(milliseconds)+digit
}
// Key order may change in transit. Include every stored field, including
// fields the UI never receives, and preserve array order and literal jsonStr.
function canonical(x,depth=0){
 if(depth>24)refuse('UNREADABLE')
 if(JSON.isRawJSON(x))return x.rawJSON
 if(Array.isArray(x))return '['+x.map(v=>canonical(v,depth+1)).join(',')+']'
 if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}'
 if(x===null||['string','boolean'].includes(typeof x)||Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER)return JSON.stringify(x)
 refuse('UNREADABLE')
}
function mapInfo(map){
 const mid=map?.mid
 if(typeof mid==='number'&&(!Number.isSafeInteger(mid)||mid<1))return null
 if(!['number','string'].includes(typeof mid)||!/^[a-zA-Z0-9_-]{1,64}$/.test(String(mid))||String(mid)==='0')return null
 const rooms=map.rooms??[]
 if(!Array.isArray(rooms)||rooms.length>80||rooms.some(r=>!object(r)||!roomId(r.id)||typeof r.name!=='string')||
    new Set(rooms.map(r=>r.id)).size!==rooms.length)return null
 // The host can bind a stable floor revision or geometry digest to the
 // review, even if the same room identifiers and names are reused.
 const revision=map.revision??null
 if(revision!==null&&!Number.isSafeInteger(revision)&&!(typeof revision==='string'&&revision.length<=128))return null
 return {mid:String(mid),revision,rooms:rooms.map(({id,name})=>({id,name}))}
}
function selection(ids){
 return Array.isArray(ids)&&ids.length>0&&ids.length<=12&&ids.every(roomId)&&new Set(ids).size===ids.length
}
// Re-encoding an ambiguous JSON object could silently discard an unknown key.
function planOf(raw){
 if(typeof raw!=='string'||raw.length>16384)return null
 try{
  // Node 24 can preserve numeric extensions even beyond JS precision.
  const plan=JSON.parse(raw,(_,v,context)=>typeof v==='number'?JSON.rawJSON(context.source):v)
  const keys=text=>text.match(/"(?:[^"\\]|\\.)*"|:/g)?.filter(t=>t===':').length
  if(!object(plan)||plan.router!=='plan'||!object(plan.content)||keys(raw)!==keys(canonical(plan)))return null
  return plan
 }catch{return null}
}
function parse(row,map){
 if(!object(row)||!isSid(row.sid)||!integer(row.hour,23)||!integer(row.minute,59)||!integer(row.enable,1)||
    typeof row.repeat!=='string'||!/^[01]{7}$/.test(row.repeat)||
    !['string','number'].includes(typeof row.mid)||!object(row.content)||row.content.name!=='clean')return null
 const target=planOf(row.content.jsonStr)?.content
 let rooms=null
 if(target?.type==='spotArea'&&typeof target.value==='string'){
  rooms=target.value.split(',')
  if(!selection(rooms))return null
 }else if(target?.type!=='auto'||Object.hasOwn(target,'value'))return null
 const days=Array.from(row.repeat,(v,i)=>v==='1'?i:-1).filter(i=>i>=0)
 const onMap=!!map&&String(row.mid)===map.mid&&(!rooms||rooms.every(id=>map.rooms.some(r=>r.id===id)))
 // All zeroes describe a one-time job. Its date is outside the weekly
 // editor's contract. Keep the row intact and refuse even a forged toggle.
 const once=days.length===0
 return {sid:row.sid,time:pad(row.hour)+':'+pad(row.minute),days,enabled:row.enable===1,rooms,editable:onMap&&!once,...(once&&{once,onMap})}
}
function inspect(rows,map){
 // An unanswered or malformed request must never look like an empty Cube.
 if(!Array.isArray(rows)||rows.length>256)refuse('UNREADABLE')
 const floor=mapInfo(map),seen=new Set(),duplicates=new Set()
 for(const row of rows){
  // A malformed numeric duplicate must not make the string ID look unique.
  const id=typeof row?.sid==='number'?String(row.sid):row?.sid
  if(seen.has(id))duplicates.add(id)
  seen.add(id)
 }
 const items=[]
 for(const row of rows){
  const item=parse(row,floor)
  if(item&&!duplicates.has(item.sid))items.push(item)
 }
 const version=createHash('sha256').update(canonical([rows,floor])).digest('hex')
 const unsupported=rows.length-items.length
 return {floor,view:{version,items,rooms:floor?.rooms||[],canAdd:!!floor&&!unsupported,unsupported}}
}
function list(rows,map){return inspect(rows,map).view}

function updateTarget(data,rooms){
 const plan=data.content?planOf(data.content.jsonStr):{router:'plan',content:{}}
 const target=plan.content
 if(rooms===null){
  target.type='auto'
  delete target.value;delete target.subtype;delete target.areaName
 }else{
  target.type='spotArea';target.value=rooms.join(',')
  if(!Object.hasOwn(target,'subtype'))target.subtype='0'
  if(!Object.hasOwn(target,'areaName'))target.areaName=''
 }
 data.content={...data.content,name:'clean',jsonStr:JSON.stringify(plan)}
}
// The caller consumes the session's one-use review before doing any work.
// 'version' must come from that review. Never take raw rows or a new ID from the page.
function build(rows,map,change,sid){
 const {floor,view}=inspect(rows,map)
 if(!object(change)||change.confirm!==true)refuse()
 if(change.version!==view.version)refuse('STALE')
 const op=change.do,add=op==='add',edit=op==='edit',toggle=op==='toggle'
 if(!add&&!edit&&!toggle&&op!=='delete')refuse()
 const keys=['do','confirm','version',...(!add?['sid']:[]),...(add||edit?['time','days','rooms']:[]),...(toggle?['enabled']:[])]
 if(Object.keys(change).length!==keys.length||!keys.every(k=>Object.hasOwn(change,k)))refuse()
 const item=view.items.find(i=>i.sid===change.sid)
 if(!floor||(!add&&!item?.editable))refuse('STALE')
 const command=data=>({name:'setSched_V2',data})
 if(op==='delete')return command({act:'del',sid:item.sid})
 let data
 if(add){
  if(!view.canAdd||!isSid(sid)||rows.some(r=>r.sid===sid))refuse()
  data={act:'add',sid,mid:floor.mid,enable:1,state:0,trigger:'app'}
 }else{
  data=structuredClone(rows.find(row=>row.sid===item.sid))
  data.act='mod'
 }
 if(toggle){
  if(typeof change.enabled!=='boolean'||change.enabled===item.enabled)refuse()
  data.enable=Number(change.enabled)
  return command(data)
 }
 const {time,days,rooms}=change
 if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!Array.isArray(days)||!days.length||
    days.length>7||!days.every(i=>integer(i,6))||new Set(days).size!==days.length)refuse()
 if(rooms!==null&&(!selection(rooms)||rooms.some(id=>!floor.rooms.some(r=>r.id===id))))refuse()
 const [hour,minute]=time.split(':').map(Number)
 const repeat=Array.from({length:7},(_,i)=>days.includes(i)?1:0).join('')
 const retarget=add||canonical(rooms)!==canonical(item.rooms)
 if(!retarget&&time===item.time&&repeat===data.repeat)refuse()
 Object.assign(data,{hour,minute,repeat})
 if(retarget)updateTarget(data,rooms)
 return command(data)
}

// A write acknowledgement proves nothing about storage. Compare requested
// fields to a separate read, allowing metadata added by the Cube on creation.
// Every other schedule has to be there too. A list that lost one is not a full list.
function result(command,rows,map,before=[]){
 try{
  const view=list(rows,map),{act,sid,...expected}=command.data
  if(command.name!=='setSched_V2'||!isSid(sid)||!['add','mod','del'].includes(act))refuse()
  const matches=rows.filter(r=>r?.sid===sid)
  if(before.some(old=>old?.sid!==sid&&!rows.some(r=>r?.sid===old?.sid)))refuse('UNREADABLE')
  let outcome='different'
  if(act==='del'){
   if(!matches.length)outcome=view.unsupported?'unknown':'confirmed'
  }else if(matches.length===1&&view.items.some(i=>i.sid===sid)){
   const actual=matches[0]
   const same=Object.keys(expected).every(k=>{
    // The Cube may report the same map as a number.
    if(k==='mid')return String(actual.mid)===expected.mid
    if(k!=='content')return Object.hasOwn(actual,k)&&canonical(actual[k])===canonical(expected[k])
    return Object.keys(expected.content).every(key=>key==='jsonStr'?
     canonical(planOf(actual.content.jsonStr))===canonical(planOf(expected.content.jsonStr)):
     Object.hasOwn(actual.content,key)&&canonical(actual.content[key])===canonical(expected.content[key]))
   })
   if(same)outcome='confirmed'
  }
  return {...view,outcome}
 }catch{return {outcome:'unknown'}}
}
module.exports={read,newSid,list,build,result}
