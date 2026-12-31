'use strict'
const fs=require('node:fs'),crypto=require('node:crypto')
const {isolated}=require('./geometry.cjs')

// Public trust anchor fingerprint from both signed YEEDI 1.5.0 CA resources.
const PIN='5FBDADFB97457E60F9AC6B4982C3A998D5D292043BCD7D832ED7897497FC49AC'
// A single, independently authenticated CA. Never learn trust from the broker.
function trustedCA(file=require('node:path').join(__dirname,'ca.pem'),pin=PIN){
 if(!file||!pin||fs.statSync(file).size>32768)throw Error('Missing CA')
 const pem=fs.readFileSync(file,'utf8').trim()
 if(!/^-----BEGIN CERTIFICATE-----[a-zA-Z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem))throw Error('Expected one public certificate')
 const ca=new crypto.X509Certificate(pem)
 // The vendor root is X.509 v1, predating Basic Constraints. Only that exact
 // self-signed trust anchor may omit the extension. TLS still verifies the host and chain.
 const legacy=ca.fingerprint256.replaceAll(':','')===PIN&&ca.subject===ca.issuer&&ca.verify(ca.publicKey)
 if((!ca.ca&&!legacy)||ca.fingerprint256.replaceAll(':','')!==pin.replaceAll(':','').toUpperCase()||
    Date.parse(ca.validFrom)>Date.now()||Date.parse(ca.validTo)<Date.now())throw Error('Untrusted CA')
 return ca.toString()
}

function subscribe(session,activeFloor,options={}){
 const {vacuum:v,serverAddress:host,resource,username,secret}=session
 // `local` is Sweep's own connection to a robot on this PC. It replaces the vendor broker only.
 const {connect=require('mqtt').connect,trust=trustedCA,decode=isolated,local}=options
 let client,timer,dead=false,queued=null,processing=false,inflight=null,lastRun=0
 let nextRead=0,polling=false,brokerIssue=''
 let leave,status='Connecting',revision=0,latest,previous,stamp=0,accepted=0
 const result={
  snapshot(since){
   // The browser checks this local snapshot. Only an open inspection asks for
   // an occasional cloud read, and a quiet broker never causes a command.
   if(!dead&&options.readOutline&&!polling&&Date.now()>=nextRead){
    nextRead=Date.now()+90000;polling=true
    const before=revision
    void Promise.resolve().then(()=>options.readOutline()).then(data=>{
     if(dead||!data||before!==revision||queued||processing)return
     accept(data,0,'Map read')
    }).catch(()=>{}).finally(()=>{polling=false})
   }
   return {status:brokerIssue||status,revision,...(latest&&since!==revision?{drawing:latest}:{})}
  },
  close(){dead=true;clearTimeout(timer);queued=latest=previous=null;client?.end(true);leave?.()}
 }
 if(!local&&(!/^mq(?:-[a-z]{2})?\.ecouser\.net$/.test(host)||session.serverPort!==8883||!username||!secret||!resource)||
    ![resource??'local',v?.did,v?.class,v?.resource].every(x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,160}$/.test(x))){
  status='Unsupported broker or device';return result
 }
 let ca
 if(!local)try{ca=trust(process.env.SWEEP_MQTT_CA,PIN)}
 catch{brokerIssue='MQTT needs a verified CA · Checking map responses';return result}
 const topic='iot/atr/onMapInfo_V2/'+v.did+'/'+v.class+'/'+v.resource+'/j'
 function schedule(){
  if(dead||processing||timer||!queued)return
  timer=setTimeout(()=>{timer=null;void processNext()},Math.max(0,lastRun+(options.interval??2000)-Date.now()))
 }
 async function processNext(){
  if(dead||!queued)return
  const item=queued;queued=null;processing=true;inflight=item.hash;lastRun=Date.now()
  try{
   const drawing=await decode(item.info)
   if(dead)return
   if(!drawing){status='Incomplete outline received';return}
   const mid=item.source==='Map read'?item.mid:await activeFloor()
   if(dead)return
   if(String(mid)!==item.mid){status='Different floor ignored';return}
   if(item.time&&item.time<accepted)return
   previous=item.hash;accepted=item.time||accepted
   latest={...drawing,source:item.source,mid:item.mid,at:Date.now()}
   nextRead=Date.now()+90000
   options.onDrawing?.(latest,item.info)
   revision++
   if(item.source==='Push')status='Receiving outlines'
  }catch{if(!dead)status='Could not confirm active floor'}
  finally{processing=false;inflight=null;schedule()}
 }
 function receive(name,bytes,packet){
  if(dead||name!==topic||packet?.retain||!Buffer.isBuffer(bytes)||bytes.length>240000)return
  try{
   const msg=JSON.parse(bytes.toString('utf8')),data=msg.body?.data??msg.body
   if(msg.body?.code!=null&&String(msg.body.code)!=='0')return
   const t=local?local.time(msg.header?.ts):Number(msg.header?.ts)
   const time=t>1e12?t:t>1e9?t*1000:0
   if(time&&(time<stamp||time>Date.now()+300000||time<Date.now()-600000))return
   accept(data,time,'Push')
  }catch{status='Malformed push ignored'}
 }
 function accept(data,time,source){
   if(!data||data.using!=null&&String(data.using)!=='1'||
     data.serial!=null&&String(data.serial)!=='1'||!['number','string'].includes(typeof data.mid)||
     !/^[a-zA-Z0-9_-]{1,64}$/.test(data.mid)||String(data.mid)==='0'||!data.info)return
   const mid=String(data.mid)
   const encoded=JSON.stringify([mid,data.info])
   if(encoded.length>240000)return
   const hash=crypto.createHash('sha256').update(encoded).digest('hex')
   if(time)stamp=time
   if(hash===queued?.hash)return
   if(hash===inflight||hash===previous&&!processing){queued=null;return}
   queued={mid,hash,info:data.info,time,source}
   schedule()
 }
 if(local){
  leave=local.listen({message:receive,state(online){if(!dead)status=online?'Listening for outlines':'Disconnected'}})
  return result
 }
 try{
  client=connect('mqtts://'+host+':8883',{
   ca,servername:host,rejectUnauthorized:true,minVersion:'TLSv1.2',
   username,password:secret,clientId:username+'/'+resource,protocolVersion:4,
   clean:true,keepalive:60,connectTimeout:12000,reconnectPeriod:30000,resubscribe:false
  })
  client.on('error',err=>{
   if(dead)return
   if(/CERT|ISSUER|TLS|VERIFY|SELF_SIGNED/.test(String(err.code))||[4,5].includes(err.code)){
    status=[4,5].includes(err.code)?'Broker sign-in rejected':'Broker certificate rejected'
    client.options.reconnectPeriod=0;client.end(true)
   }else status='Broker unavailable'
  })
  client.on('reconnect',()=>{if(!dead)status='Reconnecting'})
  client.on('close',()=>{if(!dead&&client.options.reconnectPeriod)status='Disconnected'})
  client.on('connect',()=>{
   if(dead)return
   // The push check also counts other message names. Only the outline topic is ever read.
   client.subscribe(options.observe?topic.replace('onMapInfo_V2','+'):topic,{qos:0},(error,granted)=>{
    if(dead)return
    status=error||granted?.[0]?.qos!==0?'Subscription rejected':'Listening for outlines'
   })
  })
  client.on('message',(name,bytes,packet)=>{const word=String(name).split('/')[2];if(/^[A-Za-z_0-9]{2,40}$/.test(word))options.observe?.(word,bytes?.length||0);receive(name,bytes,packet)})
 }catch{status='Broker unavailable'}
 return result
}
module.exports={subscribe,trustedCA}
