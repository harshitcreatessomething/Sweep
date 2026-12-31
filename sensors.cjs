'use strict'
// Fixed read operations from the CC client. No device IDs, map geometry or network details in reports.
const checks={
 Battery:['getBattery','value level battery isLow'],
 Charging:['getChargeState','isCharging mode state status'],
 Faults:['getError','code'],
 Cleaning:['getCleanInfo_V2','state status content.type cleanState.motionState cleanState.content.type'],
 Map:['getMapState','state progress'],
 Localization:['getRelocationState','state status'],
 Position:['getPos_V2','deebotPos.x deebotPos.y deebotPos.a chargePos.x chargePos.y chargePos.a',{type:['chargePos','deebotPos'],mid:'0'}],
 Carpet:['getCarpetInfo','enable type mode state autoBoost boost'],
 Station:['getStationState','state content.type content.motionState'],
 Water:['getWaterInfo','enable amount state type sweepType'],
 Suction:['getSpeed','speed'],
 Coverage:['getStats','area time type'],
 Passes:['getCleanCount','count'],
 Pattern:['getAdvancedMode','enable'],
 Mode:['getWorkMode','mode'],
 Resume:['getBreakPoint','enable'],
 'Auto-empty':['getAutoEmpty','enable status'],
 'Wash interval':['getWashInterval','interval'],
 'Mop drying':['getAirDring','status'], // Protocol spelling
 'Drying duration':['getDryingDuration','duration'],
 'Lifetime':['getTotalStats','area time count'],
 Consumables:['getLifeSpan','',[]],
 Trace:['getMapTrace_V2','index serial',{type:'0'}]
}
function charging(data){
 const v=data?.isCharging
 if([1,'1',true].includes(v))return 'charging'
 if([0,'0',false].includes(v))return 'not charging'
 // Never fall through from a malformed charging flag to a positive dock signal.
 if(data&&Object.hasOwn(data,'isCharging'))return
 return data?.state??data?.status
}
function faultCodes(value){
 const raw=Array.isArray(value)?value:[value]
 const codes=new Set()
 let invalid=false
 for(const item of raw){
  if(!['number','string'].includes(typeof item)||!/^-?\d{1,10}$/.test(String(item))){invalid=true;continue}
  if(Number(item)!==0)codes.add(Number(item))
  if(codes.size===32)break
 }
 // Empty or zero means clear. Malformed input cannot certify "no faults".
 return invalid&&!codes.size?{}:{code:[...codes]}
}
function position(point){
 if(![undefined,0,'0',false].includes(point?.invalid))return
 const result={}
 for(const key of ['x','y','a']){
  const v=point?.[key]
  if(typeof v!=='number'&&!(typeof v==='string'&&/^-?\d{1,5}(?:\.\d+)?$/.test(v)))continue
  if(Math.abs(v)<100000)result[key]=Number(v)
 }
 if(result.x!=null&&result.y!=null)return result
}
function project(key,data){
 if(key==='Faults')return faultCodes(data?.code)
 if(key==='Consumables')return require('./readings.cjs').parts(data)
 const out={}
 if(key==='Position'){
  const dock=Array.isArray(data?.chargePos)?data.chargePos.length===1?data.chargePos[0]:null:data?.chargePos
  data={chargePos:position(dock),deebotPos:position(data?.deebotPos)}
 }
 for(const field of checks[key][1].split(' ')){
  const v=field.split('.').reduce((o,k)=>o?.[k],data)
  if(key==='Battery'){
   if(field==='isLow'){
    if(![0,1,'0','1',true,false].includes(v))continue
   }else if(!['number','string'].includes(typeof v)||!/^(?:100|[0-9]{1,2})$/.test(String(v)))continue
  }
  if(key==='Water'&&['type','sweepType'].includes(field)&&!Number.isSafeInteger(v)&&!(typeof v==='string'&&/^\d{1,4}$/.test(v)))continue
  if(['Coverage','Lifetime'].includes(key)&&field!=='type'&&!(Number.isFinite(v)&&v>=0||typeof v==='string'&&/^\d{1,12}(?:\.\d+)?$/.test(v)))continue
  if(typeof v==='boolean'||Number.isFinite(v)||(typeof v==='string'&&/^[a-zA-Z0-9_. -]{1,30}$/.test(v)))out[field]=v
 }
 if(key==='Trace'&&typeof data?.info==='string'&&data.info.length)out.traceCharacters=data.info.length
 if(key==='Charging'){
  const status=charging(data)
  if(status===undefined&&data&&Object.hasOwn(data,'isCharging'))return {}
  if(['charging','not charging','returning'].includes(status))out.reading=status
 }
 if(key==='Cleaning'){
  const {state}=require('./readings.cjs').job(data)
  if(['paused','goCharging','washing','error','clean','idle','working','cleaning'].includes(state))out.reading=state
 }
 if(key==='Station'){
  if([0,'0',false].includes(out.state))out.reading='Idle'
  if([1,'1',true].includes(out.state))out.reading=[2,'2'].includes(out['content.type'])?'Drying':[3,'3'].includes(out['content.type'])?'Self-cleaning':'Active'
 }
 if(key==='Mop drying'&&[1,2,'1','2'].includes(out.status))out.reading=Number(out.status)===1?'Drying':'Idle'
 if(key==='Pattern'&&[0,1,'0','1'].includes(out.enable))out.setting=['Quick','Full'][out.enable]
 return out
}
module.exports={checks,charging,project}
