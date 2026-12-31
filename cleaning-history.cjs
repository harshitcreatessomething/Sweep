'use strict'
// A shared status poll can take a minute. Leave room for its network deadline,
// but never add a sleep interval to cleaning time or infer a job from a gap.
const maxGap=75000,limit=30,maxRooms=80
const room=id=>typeof id==='string'&&/^\d{1,8}$/.test(id)
const timestamp=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000
const metric=n=>Number.isFinite(n)&&n>=0&&n<1e12
function reading(value){
 if(typeof value==='string'&&/^\d{1,12}(?:\.\d+)?$/.test(value))value=Number(value)
 return metric(value)?value:null
}

function history(onFinish,now=Date.now){
 let run,last,previous,segment=0,request=0,accepted=0
 const moving=s=>['clean','cleaning','working'].includes(s)
 const terminal=s=>['idle','goCharge','goCharging'].includes(s)
 const recent=at=>timestamp(at)&&at>=last&&at-last<=maxGap
 function finish(partial){
  if(!run)return
  const {at,seconds,area,rooms,elapsed,joinedLate,spot}=run
  run=null
  const observed=seconds===null&&elapsed>0
  onFinish({at,seconds:observed?elapsed/1000:seconds,area,rooms:[...rooms],partial:partial||joinedLate,observed,...(spot&&{spot})})
 }
 function close(){
  previous=last=undefined
  finish(true)
 }
 function sample(job){
  const at=now(),state=job?.state
  if(!recent(at))close()
  if(!timestamp(at))return
  if(moving(state)){
   if(!run)run={at,rooms:new Set(),seconds:null,area:null,elapsed:0,joinedLate:!terminal(previous)}
   if(moving(previous))run.elapsed+=at-last
   else segment++
   // A drawn rectangle names no rooms. Without this mark it would read as a whole-home run.
   if(job.zone)run.spot=true
   if(Array.isArray(job.ids))for(const id of job.ids){
    if(run.rooms.size>=maxRooms)break
    if(room(id))run.rooms.add(id)
   }
  }else if(terminal(state))finish(false)
  // Washing the mop at the station is part of the same run. It adds no cleaning time.
  else if(!['paused','pause','washing'].includes(state))return close()
  last=at;previous=state
 }
 // Bind an already-requested diagnostic read to this moving segment. A delayed
 // response after a pause, a run change or a newer read must not replace totals.
 function captureStats(){
  const began=now(),current=run,part=segment,id=++request
  if(!run||!moving(previous)||!recent(began))return ()=>{}
  return values=>{
   const at=now()
   if(run!==current||part!==segment||!moving(previous)||id<=accepted||
    !recent(at)||at<began||at-began>15000)return
   accepted=id
   run.seconds=reading(values?.time)??run.seconds
   run.area=reading(values?.area)??run.area
  }
 }
 return {sample,captureStats,running:()=>run?.at??null,stats:values=>captureStats()(values),close}
}

// Accept only this summary schema from encrypted backups. No room names,
// coordinates or extra fields survive a merge. Prefer a complete observation
// over a fragment with the same first-sighting time, regardless of sync order.
function mergeHistory(local,other,now=Date.now()){
 const byTime=new Map()
 const rank=r=>8*Number(!r.partial)+4*Number(r.seconds!==null&&!r.observed)+2*Number(r.area!==null)+Number(r.seconds!==null)
 for(const source of [local,other]){
  if(!Array.isArray(source))continue
  for(const raw of source){
   if(!raw)continue
   const {at,seconds,area,rooms,partial,observed,spot}=raw
   if(!timestamp(at)||at>now||typeof partial!=='boolean'||typeof observed!=='boolean'||
    !(seconds===null||metric(seconds))||observed&&!(seconds>0)||!(area===null||metric(area))||
    !Array.isArray(rooms)||rooms.length>maxRooms||!rooms.every(room))continue
   const row={at,seconds,area,rooms:[...new Set(rooms)],partial,observed,...(spot===true&&{spot})}
   const old=byTime.get(at)
   if(!old||rank(row)>rank(old)||rank(row)===rank(old)&&JSON.stringify(row)>JSON.stringify(old))byTime.set(at,row)
   if(byTime.size>limit)byTime.delete(Math.min(...byTime.keys()))
  }
 }
 return [...byTime.values()].sort((a,b)=>b.at-a.at)
}
module.exports={history,mergeHistory}
