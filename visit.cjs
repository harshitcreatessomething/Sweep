'use strict'
// A private record of a supervised test beside the Cube. It keeps when a request went out,
// whether the Cube answered and what form the answer had. It leaves out names, places, map
// data, IDs and everything of the sign-in. It lives in memory only and ends by itself.
const LINES=400,LASTS=2*36e5
// Only fields that say on, off, busy or which kind keep their small value.
const PLAIN=/^(?:act|autoSwitch|code|count|duration|enable|enabled|interval|isCharging|mode|motionState|on|repeat|result|state|status|supportAuto|trigger|type|using|volume)$/
// Words of the protocol. Any other word could be a name that somebody chose.
const WORDS=new Set('add alert app ar auto button clean cleaning customArea del dry drying edit empty emptying entrust err error fail go goCharge goCharging idle mw ok pause paused plan returning resume sched schedule spot spotArea start stop vw wash washing workComplete working'.split(' '))
function shape(v,key='',depth=0){
 if(v==null)return String(v)
 if(typeof v==='boolean')return String(v)
 if(typeof v==='number')return PLAIN.test(key)&&Number.isInteger(v)&&v>=0&&v<1e5?String(v):'number'
 if(typeof v==='string'){
  if(PLAIN.test(key)&&(WORDS.has(v)||/^\d{1,3}$/.test(v)))return JSON.stringify(v)
  if(/^[[{]/.test(v)&&v.length<16384)try{return 'text of '+shape(JSON.parse(v),'',depth+1)}catch{}
  return /^-?\d+(?:\.\d+)?$/.test(v)?'digits':v?'text':'empty text'
 }
 if(typeof v!=='object')return typeof v
 if(depth>4)return '…'
 if(Array.isArray(v)){
  if(!v.length)return '[]'
  if(v.some(x=>x&&typeof x==='object'))return '['+v.length+' × '+shape(v[0],'',depth+1)+']'
  return '['+v.slice(0,8).map(x=>shape(x,'',depth+1)).join(', ')+(v.length>8?', … '+v.length:'')+']'
 }
 const keys=Object.keys(v)
 return '{'+keys.slice(0,20).map(k=>(/^[a-z][A-Za-z_]{0,31}$/.test(k)?k:'key')+': '+shape(v[k],k,depth+1)).join(', ')+(keys.length>20?', …':'')+'}'
}
const pressed=q=>[q.op==='control'?q.action:q.op,q.key||q.part||q.do||(q.op==='cubeDo'?q.action:q.act)].filter(v=>typeof v==='string'&&/^[A-Za-z +]{1,20}$/.test(v)).join(' ')
// A record must never get in the way of a command.
const quiet=run=>(...args)=>{try{return run(...args)}catch{}}
function visit(now=Date.now){
 const from=now(),lines=[],last=new Map()
 const add=text=>{
  if(lines.length<LINES)lines.push([(now()-from)/1000,text.slice(0,600)])
 }
 return {
  until:from+LASTS,
  // One request to the Cube. Returns what to do with its answer.
  wire:quiet((name,data)=>{
   const began=now(),write=!/^get/i.test(name)
   if(write)add('SENT   '+name+' '+shape(data))
   return quiet((msg,error)=>{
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
   const facts=['result','outcome','ack','sent','changed','done'].filter(k=>['string','boolean'].includes(typeof reply[k])).map(k=>k+' '+reply[k])
   add('PAGE   '+pressed(q)+': '+(status===200?facts.join(', ')||'ok':status+' '+String(reply.error||'')))
  }),
  text:()=>lines.map(([s,text])=>s.toFixed(1).padStart(7)+'  '+text).join('\n'),
  full:()=>lines.length>=LINES
 }
}
module.exports={visit,shape}
