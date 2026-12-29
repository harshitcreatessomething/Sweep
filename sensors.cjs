'use strict'
// Fixed read operations from the CC client. No device IDs, map geometry or network details in reports.
const checks={
 Battery:['getBattery','value level battery isLow'],
 Charging:['getChargeState','isCharging mode'],
 Faults:['getError','code'],
 Cleaning:['getCleanInfo_V2','state status content.type'],
 Map:['getMapState','state progress'],
 Localization:['getRelocationState','state status'],
 Position:['getPos_V2','deebotPos.x deebotPos.y deebotPos.rotate chargePos.x chargePos.y',{type:['chargePos','deebotPos'],mid:'0'}],
 Carpet:['getCarpetInfo','enable type mode state autoBoost boost'],
 Station:['getStationState','state content.type content.motionState'],
 Water:['getWaterInfo','enable amount state'],
 Suction:['getSpeed','speed'],
 Coverage:['getStats','area time'],
 Passes:['getCleanCount','count'],
 Pattern:['getAdvancedMode','enable'],
 Mode:['getWorkMode','mode'],
 Resume:['getBreakPoint','enable'],
 Trace:['getMapTrace_V2','index serial',{type:'0'}]
}
function charging(data){
 const v=data?.isCharging
 if([1,'1',true].includes(v))return 'charging'
 if([0,'0',false].includes(v))return 'not charging'
 return data?.state??data?.status
}
function project(key,data){
 const out={}
 for(const field of checks[key][1].split(' ')){
  const v=field.split('.').reduce((o,k)=>o?.[k],data)
  if(typeof v==='boolean'||Number.isFinite(v)||(typeof v==='string'&&/^[a-zA-Z0-9_. -]{1,30}$/.test(v)))out[field]=v
  if(field==='code'&&Array.isArray(v))out.code=v.filter(Number.isInteger).slice(0,32)
 }
 if(key==='Trace'&&typeof data.info==='string')out.traceCharacters=data.info.length
 if(key==='Charging'&&charging(data)&&Object.keys(out).length)out.reading=charging(out)
 if(key==='Pattern'&&[0,1].includes(out.enable))out.setting=['Quick','Full'][out.enable]
 return out
}
module.exports={checks,charging,project}
