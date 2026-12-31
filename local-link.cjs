'use strict'
// Sweep's connection to a robot on a local broker. It takes the place of the vendor cloud below
// the controller: same request, same answer envelope. Every check above it stays the same.
// There is no path from here to the cloud. A lost link is an error, and nothing is sent twice.
const crypto=require('node:crypto'),Cmd=require('ecovacs-deebot/library/command')
const fail=message=>Object.assign(Error(message),{userMessage:message})
const AWAY='The Cube is not connected to this PC. Nothing was sent. Use the button on the Cube if you need to stop it.'
const LOST='The local connection ended before the Cube answered. Check the Cube. Nothing is sent again.'
const SILENT='No answer from the Cube. Check it. Use the button on the Cube if you need to stop it.'
// `connect(options)` returns an MQTT client. `robot` is only for a broker that does not report
// who is connected, such as Bumper in the lab.
function link({connect,robot=null,wait=5000,simulated=false,now=Date.now}){
 const id=crypto.randomUUID(),me=id+'/USER/sweep',pending=new Map(),listeners=new Set()
 let online=false,closed=false,clock=null,known=robot
 const counts={late:0,unanswered:0}
 const mine=()=>known.did+'/'+known.class+'/'+known.resource
 const client=connect({clientId:id+'@USER/sweep',protocolVersion:4,clean:true,reconnectPeriod:0,resubscribe:false,
  // Never keep a command for a later connection.
  queueQoSZero:false})
 function state(value){
  if(online===value)return
  online=value
  if(!online){clock=null;for(const p of [...pending.values()])p.no(fail(LOST))}
  for(const l of listeners)l.state?.(online)
 }
 client.on('error',()=>state(false))
 client.on('close',()=>state(false))
 client.on('connect',()=>client.subscribe(['$sweep/robot','iot/p2p/+/+/+/+/'+me+'/p/+/+','iot/atr/+/+/+/+/+'],{qos:0},error=>{if(!error&&robot)state(true)}))
 client.on('message',(topic,bytes,packet)=>{
  if(closed||packet?.retain)return
  if(topic==='$sweep/robot'){
   const {online:here,...who}=JSON.parse(bytes)
   // A new connection of the same robot ends every open question to the old one.
   state(false)
   if(here)known=who
   return state(here)
  }
  if(!online||!known)return
  const words=topic.split('/')
  if(words[1]==='atr'){
   if(words.slice(3,6).join('/')===mine())for(const l of listeners)l.message?.(topic,bytes,packet)
   return
  }
  const asked=pending.get(words[10])
  if(words.slice(3,6).join('/')!==mine()||!asked||asked.name!==words[2]){counts.late++;return}
  let answer
  try{answer=JSON.parse(bytes.toString('utf8'))}catch{return}
  if(!answer||typeof answer!=='object')return
  // The answer belongs to a question that was just asked, so it shows the robot's clock.
  const at=stamp(answer.header?.ts),took=now()-asked.at
  const offset=Math.round(asked.at+took/2-at)
  // The quickest answer is the most exact one. Follow the robot when it corrects its clock.
  if(at&&(!clock||took<=clock.took||Math.abs(offset-clock.offset)>took+2000))clock={took,offset}
  asked.ok({ret:'ok',resp:answer})
 })
 function send(name,data={},signal){
  if(!/^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(name))return Promise.reject(fail('Unknown request.'))
  if(closed||!online||!client.connected)return Promise.reject(fail(AWAY))
  if(signal?.aborted)return Promise.reject(signal.reason)
  // Built by the pinned client, so the robot gets the same words as over the cloud.
  const payload=JSON.stringify(Cmd.getCommandPayload(new Cmd(name,structuredClone(data))))
  return new Promise((resolve,reject)=>{
   const key=crypto.randomBytes(6).toString('hex')
   const end=(done,value)=>{
    if(!pending.delete(key))return
    clearTimeout(timer);signal?.removeEventListener('abort',stop);done(value)
   }
   const stop=()=>end(reject,signal.reason)
   // The cloud reports a question without an answer in the same way.
   const timer=setTimeout(()=>{counts.unanswered++;name.startsWith('get')?end(resolve,{ret:'ok',resp:null}):end(reject,fail(SILENT))},wait)
   pending.set(key,{name,at:now(),ok:v=>end(resolve,v),no:e=>end(reject,e)})
   signal?.addEventListener('abort',stop,{once:true})
   client.publish(['iot/p2p',name,me,mine(),'q',key,'j'].join('/'),payload,{qos:0},error=>{if(error)end(reject,fail(LOST))})
  })
 }
 return {send,simulated,
  check(){if(closed||!online)throw fail(AWAY)},
  robot:()=>online?known:null,
  // A robot without internet time can be hours off. Judge its messages by its own clock.
  time(ts){const at=stamp(ts);return at&&clock?at+clock.offset:0},
  status:()=>({mode:'local',simulated,online,clock:clock&&clock.offset,...counts}),
  listen(l){listeners.add(l);l.state?.(online);return ()=>listeners.delete(l)},
  close(){closed=true;state(false);listeners.clear();client.end(true)}
 }
}
// Milliseconds from any of the units seen in robot messages. A robot that never got the time
// starts in 1970, so small numbers are milliseconds as well.
function stamp(value){
 const n=Number(value)
 return Number.isFinite(n)&&n>0?Math.floor(n>=1e17?n/1e6:n>=1e14?n/1000:n>=1e9&&n<1e11?n*1000:n):0
}
// What the controller asks of an account. The code proves that the caller is the operator.
function account(link,code){
 const digest=v=>crypto.createHash('sha256').update(String(v)).digest(),good=v=>crypto.timingSafeEqual(digest(v),digest(code))
 return Object.assign(()=>{
  let open=false
  const enter=v=>{if(!good(v))throw fail('Wrong code for this PC. Nothing was opened.');open=true}
  return {uid:'local',
   async connect(_,password){enter(password)},
   async restoreAccountSession(saved){enter(saved?.code)},
   getAccountSession:()=>null,
   async devices(){
    if(!open)throw fail('Open Sweep with its private link.')
    const found=link.robot()
    if(!found)throw fail('No Cube has connected to this PC yet.')
    return [{...found,nick:link.simulated?'Simulated Cube':'Yeedi Cube'}]
   },
   getDeviceObj:d=>({link,ecovacs:{did:d.did,vacuum:{did:d.did,class:d.class,resource:d.resource}}})
  }
 },{simulated:link.simulated})
}
module.exports={link,account,stamp}
