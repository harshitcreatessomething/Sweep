'use strict'
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')

// Some firmwares use arrays prefixed by a layer number. Others send keyed layers.
function layer(data,key){
 if(!Array.isArray(data))return data?.[key]??[]
 const layers=data.filter(a=>Array.isArray(a)&&String(a[0])===key)
 if(layers.length>1)throw Error('Duplicate layer')
 return layers[0]?.slice(1)??[]
}
function decode(info){
 const data=typeof info==='string'?require('./planner.cjs').unpack(info):info
 const lines=[],seen=new Set()
 let count=0,partial=false
 for(const type of ['1','2']){
  const entries=layer(data,type)
  if(!Array.isArray(entries)||entries.length>160)throw Error('Invalid layer')
  for(const record of entries){
   if(typeof record!=='string'||record.length>16384)throw Error('Invalid record')
   const [id,...tokens]=record.replace(/;$/,'').split(';')
   if(!/^\d{1,8}$/.test(id))throw Error('Invalid ID')
   if(type==='2'){
    if(seen.has(Number(id)))throw Error('Duplicate room')
    seen.add(Number(id))
   }
   // The last coordinate of a cut record can itself be cut mid-number.
   const cut=record.length>=2040&&record.length<=2050
   if(cut){tokens.pop();partial=true}
   let points=[]
   const finish=()=>{
    if(points.length>=2){
     const [x,y]=points[0]
     // A complete ring ends one step before its start. Add that last step and nothing longer.
     if(type==='2'&&!cut&&points.length>=4){
      const end=points.at(-1),gap=Math.hypot(end[0]-x,end[1]-y)
      if(gap&&gap<=150)points.push([x,y])
     }
     const last=points.at(-1),closed=type==='2'&&!cut&&points.length>=4&&last[0]===x&&last[1]===y
     if(type==='2'&&!closed)partial=true
     lines.push({room:type==='2'?id:null,closed,points})
    }
    points=[]
   }
   for(const token of tokens){
    const fields=token.split(',')
    if(fields.length<2||fields.length>(type==='1'?3:2)||++count>18000)throw Error('Invalid geometry')
    if(fields[2]==='3-1-0')finish()
    else if(fields[2]!=null&&!/^\d{1,3}(-\d{1,3}){0,3}$/.test(fields[2]))throw Error('Invalid segment')
    const pair=fields.slice(0,2)
    if(!pair.every(x=>/^-?\d{1,6}(\.\d{1,6})?$/.test(x)))throw Error('Invalid coordinate')
    points.push(pair.map(Number))
   }
   if(points.length<2&&type==='2')throw Error('Empty room')
   finish()
   if(lines.length>512)throw Error('Excess paths')
  }
 }
 if(!lines.length)throw Error('No geometry')
 return {lines,partial}
}
if(!isMainThread&&workerData?.sweepGeometry){
 try{parentPort.postMessage(decode(workerData.info))}catch{parentPort.postMessage(null)}
}
function isolated(info){
 return new Promise(resolve=>{
  const w=new Worker(__filename,{workerData:{sweepGeometry:true,info},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:96}})
  let finished=false
  const done=value=>{
   if(finished)return
   finished=true;clearTimeout(timer);void w.terminate();resolve(value)
  }
  const timer=setTimeout(()=>done(null),2200)
  w.once('message',done);w.once('error',()=>done(null));w.once('exit',()=>done(null))
 })
}
module.exports={decode,isolated,layer}
