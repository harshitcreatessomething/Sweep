'use strict'
// Explicit opt-in only. This is a local observer account, never the robot's identity.
const fs=require('node:fs'),crypto=require('node:crypto')
const {observer}=require('./local-feed.cjs')
// A made-up robot must say so, and a real one can never be labeled as made up.
const simulated=env=>env.SWEEP_LOCAL_APPROVED==='simulated'
const approved=env=>/^SIMULATED/.test(env.SWEEP_LOCAL_DID||'')?simulated(env):env.SWEEP_LOCAL_APPROVED==='readonly-no-forwarding'
const seconds=env=>Math.min(900,Math.max(90,Number(env.SWEEP_LOCAL_SECONDS)||90))
function listen(env,connect=require('mqtt').connect,duration=seconds(env)*1000,hooks={}){
 const {SWEEP_LOCAL_USER:username,SWEEP_LOCAL_PASSWORD:password,SWEEP_LOCAL_CA:file,
 SWEEP_LOCAL_NAME:servername,SWEEP_LOCAL_DID:did,SWEEP_LOCAL_RESOURCE:resource}=env
 if(!approved(env)||!username||!password||!file||
  !/^[a-zA-Z0-9.-]{1,253}$/.test(servername||'')||!fs.statSync(file).isFile()||fs.statSync(file).size>32768)throw Error()
 const ca=fs.readFileSync(file,'utf8').trim()
 if(!/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----$/.test(ca)||!new crypto.X509Certificate(ca).ca)throw Error()
 const feed=observer({did,resource},Date.now,item=>{if(!hooks.signal?.aborted)hooks.reading?.(item)},counts=>hooks.rejected?.(counts))
 return new Promise(resolve=>{
  const client=connect('mqtts://127.0.0.1:8883',{
   username,password,ca,servername,clientId:crypto.randomUUID()+'@USER/sweep',
   clean:true,protocolVersion:4,reconnectPeriod:0,connectTimeout:6000,
   minVersion:'TLSv1.2',rejectUnauthorized:true,resubscribe:false
  })
  let closed=false,ready=false,outgoingPublishes=0
  // MQTT.js emits packetsend for outgoing frames. Never log topics or bodies.
  client.on('packetsend',packet=>{
   if(packet?.cmd==='publish'){
    outgoingPublishes++
    finish('unexpected outgoing publish')
   }
  })
  const pending=new Set()
  const stop=()=>finish('closed')
  hooks.signal?.addEventListener('abort',stop,{once:true})
  const timer=duration===null?null:setTimeout(()=>finish(ready?'listening completed':'subscription unavailable'),duration)
  function finish(status){
   if(closed)return
   closed=true;clearTimeout(timer);hooks.signal?.removeEventListener('abort',stop);client.end(true)
   // Allow up to four queued outline decodes to finish before the final report.
   void Promise.allSettled(pending).then(()=>resolve({status,...simulated(env)&&{simulated:true},outgoingPublishes,...feed.report()}))
  }
  client.on('error',()=>finish('connection failed'))
  client.once('close',()=>finish('connection closed'))
  client.once('connect',()=>{
   client.subscribe(feed.topics,{qos:0},(err,grants)=>{
    if(err||grants?.length!==feed.topics.length||grants.some(g=>g.qos!==0))return finish('subscription rejected')
    if(closed)return
    ready=true;hooks.ready?.()
   })
  })
  client.on('message',(topic,bytes,packet)=>{
   if(!ready||closed)return
   // Retain only in-flight decodes, even when the dashboard stays open for days.
   const task=feed.receive(topic,bytes,packet)
   pending.add(task)
   const done=()=>pending.delete(task)
   task.then(done,done)
  })
 })
}
if(require.main===module){
 Promise.resolve().then(()=>listen(process.env)).then(result=>{
  console.log(JSON.stringify(result,null,2))
  if(result.status!=='listening completed')process.exitCode=1
 }).catch(()=>{console.error('Local observer unavailable. Check approved configuration.');process.exitCode=1})
}
module.exports={listen,simulated,seconds}
