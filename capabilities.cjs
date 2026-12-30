'use strict'
// What can this exact robot tell us? Every entry is a documented read. Results are reduced
// to outcomes, field names, types and sizes, so a report can be shared without a home map,
// room names, positions, account data or device identifiers.
const READS=[
 // area, command, arguments (a function gets {mid,room,msid,piece}), needs movement to hold data
 ['Status','getBattery'],['Status','getChargeState'],['Status','getCleanInfo_V2'],['Status','getCleanInfo'],['Status','getError'],['Status','getSleep'],['Status','getWorkState'],
 ['Status','getStats',{},true],['Status','getTotalStats'],['Status','getOta'],['Status','getNetInfo'],['Status','getTimeZone'],
 ['Map','getMapState'],['Map','getRelocationState'],['Map','getMultiMapState'],['Map','getCachedMapInfo'],
 ['Map','getMapInfo_V2',{type:'0'}],['Map','getMapInfo_V2',c=>({mid:c.mid,type:'0'}),false,'with map ID'],['Map','getMapInfo_V2',c=>({mid:c.mid,type:'1'}),false,'walls only'],['Map','getMapInfo_V2',c=>({mid:c.mid,type:'2'}),false,'rooms only'],
 ['Map','getMajorMap'],['Map','getMinorMap',c=>c.piece==null?null:{mid:c.mid,type:'ol',pieceIndex:c.piece}],['Map','getMinorMap',c=>({mid:c.mid,type:'ol',pieceIndex:27}),false,'center tile'],
 ['Map','getMapSet_V2',c=>({mid:c.mid,type:'ar'}),false,'rooms'],['Map','getMapSet_V2',c=>({mid:c.mid,type:'vw'}),false,'virtual walls'],['Map','getMapSet_V2',c=>({mid:c.mid,type:'mw'}),false,'no-mop zones'],
 ['Map','getMapSet',c=>({mid:c.mid,type:'ar'})],['Map','getMapSubSet',c=>c.room==null?null:{mid:c.mid,msid:c.msid??null,mssid:c.room,type:'ar'}],['Map','getAIMap',c=>({mid:c.mid}),true],
 ['Position','getPos_V2',{mid:'0',type:['chargePos','deebotPos']}],['Position','getPos',['chargePos','deebotPos']],
 ['Position','getMapTrace_V2',{type:'0'},true],['Position','getMapTrace',{pointCount:200,traceStart:0},true],
 ['Settings','getSpeed'],['Settings','getWaterInfo'],['Settings','getWorkMode'],['Settings','getCleanCount'],['Settings','getAdvancedMode'],['Settings','getCarpetInfo'],['Settings','getCarpertPressure'],['Settings','getCleanPreference'],
 ['Settings','getCustomAreaMode'],['Settings','getSweepMode'],['Settings','getBreakPoint'],['Settings','getTrueDetect'],['Settings','getRecognization'],['Settings','getBorderSpin'],['Settings','getMoveupWarning'],['Settings','getSafeProtect'],
 ['Settings','getChildLock'],['Settings','getBlock'],['Settings','getVolume'],['Settings','getSched_V2',{type:1}],['Settings','getSched'],['Settings','getQuickCommand',{type:'custom'}],['Settings','getVoiceAssistantState'],
 ['Station','getStationState'],['Station','getStationInfo'],['Station','getAutoEmpty'],['Station','getWashInterval'],['Station','getWashInfo'],['Station','getAirDring'],['Station','getDryingDuration'],
 ['Parts','getLifeSpan',[],false,'all parts'],['Parts','getLifeSpan',['brush','sideBrush','heap','roundMop','dustBag','unitCare'],false,'named parts'],['Parts','getDusterRemind'],['Parts','getThreeModuleStatus'],['Parts','getDrivingWheel']
].map(([area,name,args={},moves=false,note=''])=>({area,name,args,moves,note}))
const READ=/^get[A-Z][A-Za-z_0-9]*$/
if(!READS.every(r=>READ.test(r.name)))throw Error('Capability checks are read-only.')

// Values that describe a mode or a format, never a place, a person or a device.
const PLAIN=new Set('state status enable type using serial index outlineVer version built angle progress mode count speed amount level isLow isCharging pieceWidth pieceHeight cellWidth cellHeight pixel infoSize totalCount compress motionState code on interval duration ver'.split(' '))
const KEY=/^[A-Za-z_][A-Za-z0-9_]{0,31}$/
function shape(value,depth=0,key=''){
 if(value===null)return 'null'
 if(Array.isArray(value)){
  const kinds=[...new Set(value.slice(0,20).map(v=>JSON.stringify(shape(v,depth+1,key))))].slice(0,3).map(s=>JSON.parse(s))
  return {list:value.length,of:depth>3?'…':kinds}
 }
 if(typeof value==='object'){
  if(depth>3)return 'object'
  const out={};let hidden=0
  for(const [k,v] of Object.entries(value).slice(0,40))if(KEY.test(k))out[k]=shape(v,depth+1,k);else hidden++
  if(hidden)out['(other keys)']=hidden
  return out
 }
 if(PLAIN.has(key)&&(typeof value==='number'||typeof value==='boolean'||/^[A-Za-z0-9_.-]{1,16}$/.test(value)))return value
 return typeof value==='string'?'text('+value.length+')':typeof value
}
// `reply` is the cloud envelope. A relayed command that the robot does not know comes back
// as "ok" with no response at all, so it must not be read as success.
function outcome(reply){
 const ok=reply?.ret==='ok'||reply?.result==='ok',body=reply?.resp?.body,errno=Number(reply?.errno)||undefined
 if(ok&&reply.resp==null)return {outcome:'no answer'}
 if(!ok)return {outcome:'cloud error',code:errno}
 if(body?.code===20003||body?.code===20011)return {outcome:'refused',code:body.code}
 if(body?.code!==0)return {outcome:'robot error',code:Number(body?.code)||undefined}
 const data=body.data
 const empty=data==null||typeof data==='object'&&!Object.keys(data).length||data===''
 return {outcome:empty?'empty':'answered',data}
}
const CLASSES={answered:'Confirmed working',empty:'Supported but currently unavailable','no answer':'Unsupported',refused:'Unsupported','robot error':'Unknown','cloud error':'Unknown',failed:'Unknown',skipped:'Unknown'}
function classify(row){
 if(row.moves&&(row.outcome==='empty'||row.outcome==='answered'&&row.blank))return 'Requires a controlled movement test'
 // The robot knows the request and confirms the map, yet leaves the map itself out.
 if(row.outcome==='answered'&&row.blank)return 'Supported but currently unavailable'
 return CLASSES[row.outcome]
}
// `exchange(name,args)` returns the envelope of one read.
async function survey(exchange,context={},{sleep=()=>{},onRow=()=>{}}={}){
 const rows=[]
 for(const check of READS){
  const row={area:check.area,command:check.name,...(check.note&&{note:check.note}),moves:check.moves}
  const args=typeof check.args==='function'?context.mid?check.args(context):null:structuredClone(check.args)
  if(args===null)row.outcome='skipped'
  else{
   const started=Date.now()
   try{
    const {data,...result}=outcome(await exchange(check.name,args));Object.assign(row,result)
    if(data!==undefined)row.fields=shape(data)
    // An answer can still hold nothing yet, such as a trace with no points.
    row.blank=!!data&&typeof data==='object'&&(check.name==='getMapInfo_V2'?!data.info:check.moves&&(Number(data.infoSize)===0||Number(data.totalCount)===0||data.info===''||data.traceValue===''))
    if(check.name==='getMajorMap'&&data?.value)context.piece=String(data.value).split(',').findIndex(c=>c.trim()&&c.trim()!=='1295764014'&&c.trim()!=='0')
    if(context.piece===-1)delete context.piece
    if(check.name==='getMapSet'&&data?.msid!=null)context.msid=data.msid
   }catch(e){row.outcome='failed';row.reason=e?.name==='TimeoutError'?'timed out':'no reply'}
   row.ms=Date.now()-started
  }
  row.result=classify(row)
  rows.push(row);onRow(row);await sleep()
 }
 // One silent answer can be a lost message. Ask those again before calling them unsupported.
 for(const [i,check] of READS.entries())if(rows[i].outcome==='no answer'){
  const row=rows[i],args=typeof check.args==='function'?check.args(context):structuredClone(check.args)
  row.asked=2
  try{const {data,...result}=outcome(await exchange(check.name,args));if(result.outcome!=='no answer'){Object.assign(row,result);if(data!==undefined)row.fields=shape(data);row.result=classify(row);onRow(row)}}catch{}
  await sleep()
 }
 return rows
}
module.exports={READS,shape,outcome,classify,survey}
