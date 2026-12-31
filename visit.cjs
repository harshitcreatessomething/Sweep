'use strict'
// A private record of a supervised test beside the Cube. It keeps when a request went out,
// whether the Cube answered and what form the answer had. It leaves out names, places, map
// data, IDs and everything of the sign-in. It lives in memory only and ends by itself.
const {settings,jobs,PARTS}=require('./cube-settings.cjs')
const LINES=400,LASTS=2*36e5
const list=text=>new Set(text.split(' '))
// Fields that say on, off, busy or which kind keep their small value.
const PLAIN=list('act autoSwitch code count duration enable enabled interval isActive isCharging mode motionState on repeat result router state stationState stationStatus status supportAuto trigger type using volume')
// Every other field that the protocol is known to have. Anything else is only counted,
// because a home could use names or IDs as keys.
const FIELDS=list('amount area battery center chargePos cleanState compress content data deebotPos donotClean end filter fwVer header hour id index info infoSize invalid isLow items jsonStr left level links list logs mapId maps mid minute model msid mssid mw name outline pieceIndex pieceValue points pos progress reason rooms schedules serial sid size speed start stats stop subsets time to from total totalCount totalTime traceValue ts value ver version vw wall week weekdays x y a')
// Words of the protocol. Any other word could be a name that somebody chose.
const WORDS=list('add alert app ar auto button clean cleaning customArea del dry drying edit empty emptying entrust err error fail go goCharge goCharging idle mw ok pause paused plan returning resume sched schedule spot spotArea start stop vw wash washing workComplete working')
const PACKED=list('jsonStr value content')
// Small values count only in the answer itself, its rows and these parts. The same field name
// in some other part can mean anything.
const INSIDE=list('content cleanState jsonStr stats')
function shape(v,key='',depth=0,open=true){
 if(v==null)return String(v)
 if(typeof v==='boolean')return String(v)
 if(typeof v==='number')return open&&PLAIN.has(key)&&Number.isInteger(v)&&v>=0&&v<(key==='code'?1e5:2000)?String(v):'number'
 if(typeof v==='string'){
  if(open&&PLAIN.has(key)&&(WORDS.has(v)||/^\d{1,3}$/.test(v)))return JSON.stringify(v)
  if(PACKED.has(key)&&/^[[{]/.test(v)&&v.length<16384)try{return 'text of '+shape(JSON.parse(v),'',depth+1,open&&key==='jsonStr')}catch{}
  return v.length<40&&/^-?\d+(?:\.\d+)?$/.test(v)?'digits':v?'text':'empty text'
 }
 if(typeof v!=='object')return typeof v
 if(depth>4)return '…'
 if(Array.isArray(v)){
  // The first entries tell the form. A map can have a hundred thousand.
  if(!v.length)return '[]'
  if(v[0]&&typeof v[0]==='object')return '['+v.length+' × '+shape(v[0],'',depth+1,open)+']'
  return '['+v.slice(0,8).map(x=>shape(x,'',depth+1)).join(', ')+(v.length>8?', … '+v.length:'')+']'
 }
 const known=[]
 let other=0
 for(const k in v){
  if(PLAIN.has(k)||FIELDS.has(k))known.push(k+': '+shape(v[k],k,depth+1,open&&(v[k]===null||typeof v[k]!=='object'||INSIDE.has(k))))
  else other++
  if(known.length+other>=40)break
 }
 if(other)known.push(other+' other')
 return '{'+known.join(', ')+'}'
}
// Only choices that Sweep itself offers.
const choice={control:q=>q.action,cubeSet:q=>Object.hasOwn(settings,q.key)&&q.key,cubeDo:q=>Object.hasOwn(jobs,q.action)&&q.action,
 cubeRenew:q=>Object.hasOwn(PARTS,q.part)&&q.part,cubeSchedule:q=>q.do,cubeZone:q=>q.act}
const ACTIONS=list('Start Pause Resume Stop StopAll Dock RoomRun ZoneRun Forward Back Left Right Brake Vacuum Quiet Normal Max Low Mid High Once Twice list add edit toggle delete move remove')
const pressed=q=>{
 const what=choice[q.op]?.(q),known=ACTIONS.has(what)||['cubeSet','cubeDo','cubeRenew'].includes(q.op)&&what
 return q.op==='control'?known?what:'control':q.op+(known?' '+what:'')
}
const OUTCOMES=list('true false saved same near both unsure changed confirmed different stale unknown deleted')
// A record must never get in the way of a command.
const quiet=run=>(...args)=>{try{return run(...args)}catch{}}
function visit(now=Date.now){
 const from=now(),until=from+LASTS,lines=[],last=new Map()
 const over=()=>{
  if(now()<until)return lines.length>=LINES
  lines.length=0;last.clear()
  return true
 }
 const add=text=>lines.push([(now()-from)/1000,text.slice(0,600)])
 return {
  until,
  // One request to the Cube. Returns what to do with its answer.
  wire:quiet((name,data)=>{
   if(over())return
   const began=now(),write=!/^get/i.test(name)
   if(write)add('SENT   '+name+' '+shape(data))
   return quiet((msg,error)=>{
    if(over())return
    const body=msg?.resp?.body,errno=Number(msg?.errno)
    const text=error?(/abort|timeout/i.test(error.name)?'no answer in time':/HTTP \d{3}/.exec(error.userMessage)?.[0]||'no connection'):
     body?'code '+shape(Number(body.code),'code')+' '+shape(body.data):
     msg&&'resp' in msg?'the Cube did not answer'+(errno?', error '+errno:''):shape(msg)
    // A reading that stays the same is one line, not one every five seconds.
    if(!write&&last.get(name)===text)return
    last.set(name,text)
    add((write?'ANSWER ':'READ   ')+name+' '+text+', '+(now()-began)+' ms')
   })
  }),
  page:quiet((q,status,reply={})=>{
   if(over())return
   const facts=['result','outcome','ack','sent','changed','done'].filter(k=>OUTCOMES.has(String(reply[k]))).map(k=>k+' '+reply[k])
   const error=/^[A-Za-z0-9 ,.;:()’'%-]{1,200}$/.test(reply.error)&&!/\d{4}/.test(reply.error)?reply.error:''
   add('PAGE   '+pressed(q)+': '+(status===200?facts.join(', ')||'ok':(status+' '+error).trim()))
  }),
  text:()=>{over();return lines.map(([s,text])=>s.toFixed(1).padStart(7)+'  '+text).join('\n')},
  full:()=>lines.length>=LINES
 }
}
module.exports={visit,shape}
