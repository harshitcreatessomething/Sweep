'use strict'
// Receives only already-pushed attributes. No command, cloud fallback or log of payloads.
const {isolated}=require('./geometry.cjs')
const {checks,project}=require('./sensors.cjs')
const events=new Map(Object.entries(checks).map(([key,[get]])=>['on'+get.slice(3),key]))
events.set('onMapInfo_V2','Outlines')
// Other push names with evidence in Bumper or the pinned client library. Same fields, still one device.
for(const [name,key] of [['onPos','Position'],['onCleanInfo','Cleaning'],['reportStats','Coverage'],['onLastTimeStats','Coverage'],['onMapTrace','Trace']])events.set(name,key)
const segment=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(s)
function observer({did,resource},now=Date.now,onReading=()=>{},onRejected=()=>{}){
 if(!segment(did)||!segment(resource))throw Error('Invalid device selection')
 const topics=new Map([...events].map(([name,key])=>['iot/atr/'+name+'/'+did+'/delg6a/'+resource+'/j',key]))
 const seen=new Map(),rejected={clock:0}
 // A burst may contain separate rooms. Keep one worker and at most three
 // waiting messages per device. Never queue ordinary telemetry behind maps.
 let tail=Promise.resolve(),outstanding=0
 async function receive(topic,bytes,packet){
  if(!topics.has(topic)||!Buffer.isBuffer(bytes)||bytes.length>240000||packet?.retain!==false||packet.dup)return false
  try{
   const {header,body}=JSON.parse(bytes.toString('utf8'))
   if(body?.code!=null&&![0,'0'].includes(body.code))return false
   const d=body?.data??body,key=topics.get(topic)
   if(!d||typeof d!=='object'||(Array.isArray(d)!==(key==='Consumables')))return false
   let ts=Number(header?.ts)
   if(!Number.isFinite(ts)||ts<=0)return false
   ts=Math.floor(ts>=1e17?ts/1e6:ts>=1e14?ts/1000:ts<1e11?ts*1000:ts)
   // A robot without internet time can have a wrong clock. Never accept it as fresh, but do not hide it as silence.
   if(ts<now()-60000||ts>now()+5000){rejected.clock++;onRejected({...rejected});return false}
   if(ts<=seen.get(key))return false
   const mid=['string','number'].includes(typeof d.mid)&&segment(String(d.mid))&&String(d.mid)!=='0'?String(d.mid):null
   let values,drawing
   if(key==='Outlines'){
    if(outstanding>=4||!d.info||!mid||
     (d.using!=null&&String(d.using)!=='1')||(d.serial!=null&&String(d.serial)!=='1'))return false
    const previous=tail
    let release
    tail=new Promise(done=>{release=done})
    outstanding++
    try{
     await previous
     if(ts<=seen.get(key)||ts<now()-60000)return false
     drawing=await isolated(d.info)
     if(!drawing?.lines.length||ts<now()-60000)return false
     values={complete:drawing.lines.filter(l=>l.closed).length,partial:drawing.partial}
     onReading({key,ts,values,mid,drawing})
     seen.set(key,ts)
     return true
    }finally{outstanding--;release()}
   }else{
    values=project(key,d)
    if(!Object.keys(values).length)return false
    if(key==='Battery'&&!/^(100|[0-9]{1,2})$/.test(String(values.value??values.level??values.battery)))return false
    if(key==='Charging'&&!['charging','not charging','returning'].includes(values.reading))return false
    if(key==='Position'&&!['x','y'].every(k=>Number.isFinite(values['deebotPos.'+k])&&Math.abs(values['deebotPos.'+k])<100000))return false
   }
   onReading({key,ts,values,mid,drawing})
   seen.set(key,ts)
   return true
  }catch{return false}
 }
 return {topics:[...topics.keys()],receive,report:()=>({
  observed:[...seen.keys()].sort(),rejected:{...rejected},origin:'unverified',cloudIndependence:'unverified'
 })}
}
module.exports={observer,categories:[...new Set(events.values())]}
