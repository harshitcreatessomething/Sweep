'use strict'
// Receives only already-pushed attributes. No command, cloud fallback or log of payloads.
const {isolated}=require('./geometry.cjs')
const {checks,project}=require('./sensors.cjs')
const events=new Map(Object.entries(checks).map(([key,[get]])=>['on'+get.slice(3),key]))
events.set('onMapInfo_V2','Outlines')
const segment=s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(s)
function observer({did,resource},now=Date.now,onReading=()=>{}){
 if(!segment(did)||!segment(resource))throw Error('Invalid device selection')
 const topics=new Map([...events].map(([name,key])=>['iot/atr/'+name+'/'+did+'/delg6a/'+resource+'/j',key]))
 const seen=new Map()
 let decoding=false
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
   if(ts<now()-60000||ts>now()+5000||ts<=seen.get(key))return false
   const mid=['string','number'].includes(typeof d.mid)&&segment(String(d.mid))&&String(d.mid)!=='0'?String(d.mid):null
   let values,drawing
   if(key==='Outlines'){
    if(decoding||!d.info||!mid||
     (d.using!=null&&String(d.using)!=='1')||(d.serial!=null&&String(d.serial)!=='1'))return false
    decoding=true
    try{
     drawing=await isolated(d.info)
     if(!drawing?.lines.length||ts<now()-60000)return false
     values={complete:drawing.lines.filter(l=>l.closed).length,partial:drawing.partial}
    }finally{decoding=false}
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
  observed:[...seen.keys()].sort(),cloudIndependence:'unverified',motionCommands:0
 })}
}
module.exports={observer,categories:[...events.values()]}
