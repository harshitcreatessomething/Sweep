'use strict'
// Settings that live on the Cube. Every change follows the same steps: read the present
// value, compare it with what the owner saw, send one write, read again and report what
// the Cube then says. Nothing is repeated. The write formats come from the pinned
// ecovacs-deebot library. None of them has been tried on a real Cube yet.
const flag=v=>[1,'1',true].includes(v)?true:[0,'0',false].includes(v)?false:null
const whole=(v,low,high)=>{const n=typeof v==='string'&&/^\d{1,4}$/.test(v)?Number(v):v;return Number.isInteger(n)&&n>=low&&n<=high?n:null}
// The Cube may leave out the leading zero. The page needs both digits.
const clock=v=>{
 const m=/^(\d{1,2}):(\d{1,2})$/.exec(typeof v==='string'?v:'')
 return m&&+m[1]<24&&+m[2]<60?m[1].padStart(2,'0')+':'+m[2].padStart(2,'0'):null
}
const simple=(get,set,field='enable')=>({get,read:d=>flag(d?.[field]),ok:v=>typeof v==='boolean',write:v=>[set,{[field]:v?1:0}]})
const choice=(get,set,field,values)=>({get,read:d=>whole(d?.[field],0,1440),ok:v=>values.includes(v),write:v=>[set,{[field]:v}]})
const settings={
 quiet:{get:'getBlock',
  read:d=>{const on=flag(d?.enable),from=clock(d?.start),to=clock(d?.end);return on===null?null:{on,from,to}},
  ok:v=>v&&typeof v==='object'&&Object.keys(v).length===3&&typeof v.on==='boolean'&&[v.from,v.to].every(t=>typeof t==='string'&&clock(t)===t)&&v.from!==v.to,
  write:v=>['setBlock',{enable:v.on?1:0,start:v.from,end:v.to}]},
 childLock:simple('getChildLock','setChildLock','on'),
 volume:{get:'getVolume',read:d=>whole(d?.volume,0,10),ok:v=>Number.isInteger(v)&&v>=0&&v<=10,write:v=>['setVolume',{volume:v}]},
 resume:simple('getBreakPoint','setBreakPoint'),
 carpetBoost:simple('getCarpertPressure','setCarpertPressure'), // Protocol spelling
 autoEmpty:simple('getAutoEmpty','setAutoEmpty'),
 washEvery:choice('getWashInterval','setWashInterval','interval',[10,15,20,25]),
 dryFor:choice('getDryingDuration','setDryingDuration','duration',[120,180,240]),
 // The switch for the Cube's own updates. Sweep knows no confirmed command that installs
 // firmware, so it has none. With the switch on, the Cube may install at once: it has to
 // rest on its dock for that.
 updates:{get:'getOta',rest:v=>v===true,read:d=>flag(d?.supportAuto)?flag(d.autoSwitch):null,ok:v=>typeof v==='boolean',write:v=>['setOta',{autoSwitch:v?1:0}]}
}
// Sound and station jobs. They do not drive the Cube. The station ones make noise and use water.
const jobs={
 Find:{send:['playSound',{sid:30}]},
 Empty:{rest:true,send:['setAutoEmpty',{act:'start'}]},
 Wash:{rest:true,send:['setWashMop',{act:'start'}]},
 Dry:{rest:true,send:['setAirDring',{act:'start'}]}, // Protocol spelling
 StopDrying:{send:['setAirDring',{act:'stop'}]}
}
// Counters of parts the owner has replaced. Only parts that the Cube itself reports.
const PARTS={brush:'Main brush',sideBrush:'Side brush',heap:'Filter',roundMop:'Mop pad',dustBag:'Dust bag',unitCare:'Unit care'}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const say=(userMessage,sent=false)=>{throw Object.assign(Error(),{userMessage,sent})}
const LATER='No confirmation. Read the settings again before you try again.'
// Only an answer without content means that the Cube does not know a request.
const lost=(e,sent)=>e?.absent?null:say('No answer from your Cube. Check that it is online.',sent)

// `read(name,args)` gives the data of one answer. `send(name,data)` writes once. `current()`
// turns false after a Stop, a sign-out or a newer command. `resting()` is a fresh check.
async function verified({look,write,was,value,send,current,resting}){
 const before=await look().catch(e=>lost(e))
 if(before===null)say('Your Cube does not report this setting. Nothing was sent.')
 if(!same(before,was))return {value:before,sent:false,changed:true}
 if(same(before,value))return {value:before,sent:false}
 if(resting&&!await resting())say('The Cube has to be idle on its dock for this. Nothing was sent.')
 if(!current())say('Cancelled. Nothing was sent.')
 try{await send(...write)}catch{say(LATER,true)}
 return {value:await look().catch(()=>null),sent:true}
}
function cube({read,send}){
 const look=key=>async()=>settings[key].read(await read(settings[key].get))
 return {
  async settings(){
   const values={}
   let error
   // A few at a time. A setting that this Cube does not know takes seconds to stay silent.
   const keys=Object.keys(settings)
   await Promise.all([0,1,2].map(async lane=>{
    for(let i=lane;i<keys.length;i+=3)values[keys[i]]=await look(keys[i])().catch(e=>{if(!e?.absent)error=e;return null})
   }))
   if(error&&keys.every(key=>values[key]===null))lost(error,null)
   return Object.fromEntries(keys.map(key=>[key,values[key]??null]))
  },
  change({key,value,was},{current,resting}){
   if(!Object.hasOwn(settings,key)||!settings[key].ok(value))say('Unknown setting.')
   const rule=settings[key]
   return verified({look:look(key),write:rule.write(value),was,value,send,current,resting:rule.rest?.(value)?resting:null})
  },
  async job(name,{current,resting}){
   if(!Object.hasOwn(jobs,name))say('Unknown action.')
   if(jobs[name].rest&&!await resting())say('The Cube has to be idle on its dock for this. Nothing was sent.')
   if(!current())say('Cancelled. Nothing was sent.')
   try{await send(...jobs[name].send)}catch{say('No confirmation. Check the Cube before trying again.',true)}
   return {ack:true}
  },
  async parts(){
   const list=await read('getLifeSpan',[]),out=[]
   for(const p of Array.isArray(list)?list:[]){
    const left=whole(p?.left,0,1e6)??Number(p?.left),total=Number(p?.total)
    if(Object.hasOwn(PARTS,p?.type)&&Number.isFinite(left)&&total>0&&left>=0&&left<=total&&!out.some(o=>o.type===p.type))out.push({type:p.type,name:PARTS[p.type],left:Math.round(left/total*100),raw:left})
   }
   return out
  },
  async renew(type,was,{current}){
   const find=async()=>(await this.parts()).find(p=>p.type===type)??null
   // Percentages are rounded. Only the Cube's own number tells whether the counter went up.
   const shown=part=>{if(!part)return null;const {raw,...rest}=part;return rest}
   if(!Object.hasOwn(PARTS,type))say('Unknown part.')
   const before=await find().catch(e=>lost(e))
   if(!before)say('Your Cube does not report this part. Nothing was sent.')
   if(before.left!==was)return {part:shown(before),sent:false,changed:true}
   if(!current())say('Cancelled. Nothing was sent.')
   try{await send('resetLifeSpan',{type})}catch{say(LATER,true)}
   const after=await find().catch(()=>null)
   return {part:shown(after),sent:true,done:!!after&&after.raw>before.raw&&after.left===100}
  }
 }
}
module.exports={cube,verified,settings,jobs,PARTS}
