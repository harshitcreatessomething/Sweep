'use strict'
// The rules of cleaning schedules. Pure: no clock, network, key or robot in here.
// A due time is one instant. It is claimed once and never comes back, whatever the
// clock, a restart or a second server does. schedule-runner.cjs stores and starts.
const minute=60000,day=86400000
const grace=10*minute      // A start this late is still a start. Later it is a miss.
const hold=6*60*minute     // Stop keeps every schedule quiet for this long.
const spacing=10*minute    // Between two scheduled starts.
const stuck=3*minute       // A claimed start that nobody finished.
const consent=30*day       // Lifetime of a stored sign-in.
const maxItems=10
const manual=25000         // After a start by hand, like the hold in remote.cjs.
const intent=2*minute      // Time to finish storing a sign-in that was announced.
const fail=userMessage=>{throw Object.assign(Error(userMessage),{userMessage})}

const formats=new Map()
function format(zone){
 let f=formats.get(zone)
 if(!f)formats.set(zone,f=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'}))
 return f
}
function validZone(zone){
 if(typeof zone!=='string'||zone.length>64||!/^[A-Za-z]+(?:[/_+-][A-Za-z0-9]+)*$/.test(zone))return false
 try{format(zone);return true}catch{return false}
}
// Wall clock of one instant in the owner's zone.
function wall(t,zone){
 const p={}
 for(const {type,value} of format(zone).formatToParts(t))p[type]=Number(value)
 return {y:p.year,m:p.month,d:p.day,h:p.hour,i:p.minute,s:p.second}
}
const offset=(t,zone)=>{const w=wall(t,zone);return Date.UTC(w.y,w.m-1,w.d,w.h,w.i,w.s)-Math.floor(t/1000)*1000}
// A time that happens twice in autumn means the first one. A time that is left out in
// spring moves on by the missing hour, so that the day still has its one run.
function instant(zone,y,m,d,h,i){
 const want=Date.UTC(y,m-1,d,h,i),before=offset(want-day,zone),after=offset(want+day,zone)
 const real=[want-before,want-after].filter(t=>t+offset(t,zone)===want)
 return real.length?Math.min(...real):want-before
}
const clock=text=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)?text.split(':').map(Number):null
const calendar=text=>{
 if(typeof text!=='string'||!/^20\d\d-\d\d-\d\d$/.test(text))return null
 const [y,m,d]=text.split('-').map(Number),t=new Date(Date.UTC(y,m-1,d))
 return t.getUTCMonth()===m-1&&t.getUTCDate()===d?[y,m,d]:null
}
// Every due time after `from`, up to and including `to`.
function slots(item,zone,from,to){
 const out=[],[h,i]=clock(item.time)
 if(!(to>from))return out
 const first=wall(from-day,zone),last=to+day
 for(let n=0;;n++){
  const date=new Date(Date.UTC(first.y,first.m-1,first.d+n))
  if(date.getTime()>last+day)return out
  if(!item.days.includes(date.getUTCDay()))continue
  const t=instant(zone,date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate(),h,i)
  if(t>from&&t<=to)out.push(t)
 }
}
function inQuiet(quiet,t,zone){
 if(!quiet)return false
 const w=wall(t,zone),at=w.h*60+w.i,[from,to]=[quiet.from,quiet.to].map(x=>{const [h,i]=clock(x);return h*60+i})
 return from<to?at>=from&&at<to:at>=from||at<to
}
const resumes=plan=>plan.pause?instant(plan.zone,...calendar(plan.pause),0,0):0
// What all servers share about one physical Cube, whoever owns the schedule or pressed
// the button: the last Stop, the last attempt to start it, and a number that grows with
// every cancellation. It outlives the schedules, so deleting one cannot hide an attempt.
const blank=owner=>({v:2,owner,account:'',login:'',zone:null,quiet:null,pause:null,cancel:0,cubes:{},intents:[],items:[]})
const cubeOf=(plan,id)=>plan.cubes[id]??={cancel:0,stopAt:0,attempt:null}
const heldUntil=(plan,cube)=>plan.cubes[cube]?.stopAt?plan.cubes[cube].stopAt+hold:0
// A claim is good only while this has not changed.
const stamp=(plan,item)=>plan.cancel+'.'+(plan.cubes[item.cube]?.cancel||0)
// Another start of the same Cube that is too recent, also an unconfirmed one.
function recent(plan,cube,now,own){
 const a=plan.cubes[cube]?.attempt
 if(!a||a.id===own)return null
 const gap=Math.abs(now-a.at)
 return a.by==='schedule'?gap<spacing?'other':null:gap<manual?'hand':null
}
// Why a due time will not start, as far as the settings alone can say.
function why(plan,item,slot){
 if(slot<resumes(plan))return 'pause'
 if(item.skip===slot)return 'skip'
 const {stopAt}=plan.cubes[item.cube]||{}
 if(stopAt&&slot>=stopAt-grace&&slot<stopAt+hold)return 'stop'
 if(inQuiet(plan.quiet,slot,plan.zone))return 'quiet'
 return null
}
const said={
 skip:'You asked to skip this run.',
 stop:'Stop was pressed, so Sweep did not start.',
 quiet:'It was inside your quiet hours.',
 late:'Sweep was not awake in time. It does not catch up later.',
 other:'Another schedule had just started.',
 hand:'Another start had just been sent.',
 rooms:'Room cleaning is switched off on this server.',
 changed:'You changed your schedules at that time.',
 lost:'Sweep restarted before it sent the start. Nothing was sent.',
 unclear:'Sweep was interrupted while it sent the start. The Cube may be cleaning. Check it. Sweep did not send it again.',
 expired:'The stored sign-in expired. Turn this schedule on again.'
}
const considered=item=>Math.max(item.claimed||0,item.since||0)
// The next due time that would really start, and is not over yet.
function next(plan,item,now){
 if(!item.cred||item.cred.until<=now)return null
 // The same ends as settle(): the last moment of grace still counts, the expiry does not.
 for(const t of slots(item,plan.zone,Math.max(considered(item),now-grace-1),Math.min(item.cred.until-1,now+400*day)))if(!why(plan,item,t))return t
 return null
}
// Take every due time that has come. At most one of them becomes a job. The caller must
// store the returned plan with a conditional write before it does anything else.
function settle(old,now,id,{roomRuns=true}={}){
 const plan=structuredClone(old),ready=[],expired=[]
 let changed=false,job=null
 if(plan.intents.some(x=>Math.abs(now-x.at)>intent)){
  expired.push(...plan.intents.map(x=>x.n));plan.intents=plan.intents.filter(x=>Math.abs(now-x.at)<=intent);changed=true
 }
 const note=(item,slot,kind,text,run)=>{item.last={slot,at:now,kind,text,...(run&&{run})};changed=true}
 for(const item of plan.items){
  if(item.run&&now-item.run.at>stuck){
   const {slot,phase,id:run}=item.run
   item.run=null
   if(phase==='sending')note(item,slot,'unclear',said.unclear,run)
   else note(item,slot,'skipped',said.lost,run)
  }
  if(!item.cred)continue
  if(item.cred.until<=now){
   expired.push(item.cred.n);item.cred=null;item.skip=null
   note(item,null,'off',said.expired)
   continue
  }
  const slot=slots(item,plan.zone,Math.max(considered(item),now-8*day),now).at(-1)
  if(!slot)continue
  const reason=why(plan,item,slot)||(now<heldUntil(plan,item.cube)&&now<=slot+grace?'stop':null)||
   (now>slot+grace?'late':inQuiet(plan.quiet,now,plan.zone)?'quiet':item.rooms&&!roomRuns?'rooms':null)
  item.claimed=slot;changed=true
  if(item.skip!==null&&item.skip<=slot)item.skip=null
  if(reason==='pause')continue
  if(reason)note(item,slot,reason==='late'?'missed':'skipped',said[reason])
  else ready.push([slot,item])
 }
 ready.sort((a,b)=>a[0]-b[0])
 for(const [slot,item] of ready){
  const busy=job||plan.items.some(x=>x.run)?'other':recent(plan,item.cube,now)
  if(busy){note(item,slot,'skipped',said[busy]);continue}
  item.run={id,slot,at:now,phase:'checking',cancel:stamp(plan,item)};job=item
 }
 return {plan,changed,job,expired}
}
// When somebody must look at this plan again, in milliseconds. Null when never.
function wakeAt(plan,now){
 const times=plan.intents.map(x=>x.at+intent+1000)
 for(const item of plan.items){
  if(item.run)times.push(item.run.at+stuck+1000)
  if(!item.cred)continue
  times.push(item.cred.until)
  const t=next(plan,item,now)
  if(t)times.push(t)
 }
 return times.length?Math.min(...times):null
}
// The owner changed something. A due time that has just come belongs to the old
// settings, so it is reported and never starts under the new ones.
function touch(plan,item,now){
 if(item.cred){
  const slot=slots(item,plan.zone,Math.max(considered(item),now-grace),now).at(-1)
  if(slot&&!why(plan,item,slot)){item.claimed=slot;item.last={slot,at:now,kind:'skipped',text:said.changed}}
 }
 item.since=now
}
function shape(q,catalog){
 const days=q?.days
 if(!Array.isArray(days)||!days.length||days.length>7||new Set(days).size!==days.length||!days.every(d=>Number.isInteger(d)&&d>=0&&d<=6))fail('Choose at least one day.')
 if(typeof q.time!=='string'||!clock(q.time))fail('Choose a time.')
 const rooms=q.rooms??null
 if(rooms!==null&&(!Array.isArray(rooms)||!rooms.length||rooms.length>12||new Set(rooms).size!==rooms.length||!rooms.every(id=>typeof id==='string'&&/^\d{1,8}$/.test(id)&&catalog.includes(id))))fail('Choose 1 to 12 rooms from the current map.')
 return {days:[...days].sort(),time:q.time,rooms:rooms&&[...rooms],due:q.due===true}
}
function quietHours(q){
 if(q==null)return null
 if(!clock(q.from)||!clock(q.to)||q.from===q.to)fail('Choose two different times for quiet hours.')
 return {from:q.from,to:q.to}
}
function pauseDate(q,zone,now){
 if(q==null)return null
 const date=calendar(q)
 if(!date)fail('Choose a date.')
 const t=instant(zone,...date,0,0)
 if(t<=now||t>now+366*day)fail('Choose a date after today, within one year.')
 return q
}
const quietAt=(quiet,time)=>{
 if(!quiet)return false
 const [a,b]=[quiet.from,quiet.to]
 return a<b?time>=a&&time<b:time>=a||time<b
}
// What a browser may see. No robot key, sign-in reference or claim.
function view(plan,now,{alias,signature,cube,roomRuns=true}={}){
 if(!plan)return {zone:null,quiet:null,pause:null,heldUntil:null,items:[]}
 const held=heldUntil(plan,cube)
 return {zone:plan.zone,quiet:plan.quiet,pause:resumes(plan)>now?plan.pause:null,heldUntil:held>now?held:null,
  items:plan.items.map(item=>{
   const on=!!item.cred&&item.cred.until>now,here=item.robot===alias
   return {id:item.id,days:item.days,time:item.time,rooms:item.rooms,due:item.due,on,here,
    until:on?item.cred.until:null,next:item.rooms&&!roomRuns?null:next(plan,item,now),roomsOff:!!item.rooms&&!roomRuns,skip:on&&item.skip>now?item.skip:null,starting:!!item.run,
    quiet:quietAt(plan.quiet,item.time),changed:!!(here&&signature&&signature!==item.floor),
    last:item.last?{slot:item.last.slot,at:item.last.at,kind:item.last.kind,text:item.last.text,args:item.last.args||[]}:null}
  })}
}
module.exports={blank,cubeOf,heldUntil,stamp,recent,manual,intent,grace,hold,spacing,stuck,consent,maxItems,validZone,wall,instant,slots,inQuiet,next,why,settle,wakeAt,touch,shape,quietHours,pauseDate,quietAt,view,said}
