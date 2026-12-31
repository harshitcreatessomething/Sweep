'use strict'
// Which status changes deserve a notice, and what it says. Pure rules, no network.
// They only report what was read. They never claim that a room or a home is clean.
const gap=300000 // Two readings further apart do not show when something happened.
const startWait=25000,startSilent=120000,twin=90000,lowBattery=20,lowPart=5
const moving=s=>['clean','cleaning','working'].includes(s)
const known=s=>moving(s)||['idle','paused','pause','goCharge','goCharging','washing','error'].includes(s)
const flat=codes=>codes.some(n=>n===101||n===1024)
// The same informational codes that start-result.js leaves out.
const faults=values=>(Array.isArray(values)?values:[]).filter(n=>Number.isSafeInteger(n)&&n>0&&![100,1021,1061,1071,1094].includes(n))

// Takes one reading of one Cube. m is what is remembered about it and is changed here.
// watch is the start that Sweep sent and still checks, see remote.cjs.
function step(m,state,at,watch){
 const events=[],say=(kind,group,from,more)=>events.push({kind,group,from,at,...more})
 if(!watch)m.start=null
 else if(watch.until!==m.watched){m.watched=watch.until;m.start={at:watch.until-startWait}}
 const s=state?.clean,dock=state?.dock,battery=Number.isFinite(state?.battery)?state.battery:null
 if(!known(s)){
  // A missing reading proves nothing about a run or a fault. Only a start waits for an answer.
  if(m.start&&at-m.start.at>=startSilent){say('start','start',m.start.at,{saw:'silent',codes:[]});m.start=null}
  return events
 }
 const fresh=at>=m.at&&at-m.at<=gap
 if(!fresh){m.run=null;m.ordered=null}
 m.at=at
 const codes=[...new Set([...faults(state.startFaults),...faults(state.faults)])]
 const run=m.run
 if(s==='error'){
  if(run)run.fault=true
  if(!m.fault){
   m.fault=at
   // While a start is checked, its own notice below carries the fault.
   if(fresh&&!m.start)say(flat(codes)?'battery':'fault',flat(codes)?'run':'fault',at,{codes,battery,docked:dock==='charging'})
  }
 }else m.fault=null
 if(moving(s)){
  if(!run)m.run={at:m.start?.at??at,sent:!!m.start,left:false,fault:false,battery:null,rooms:[]}
  m.start=null
  const r=m.run
  r.fault=false
  if(dock!=='charging'){r.left=true;if(battery!==null)r.battery=battery}
  for(const id of state.jobIds||[])if(r.rooms.length<12&&!r.rooms.includes(id))r.rooms.push(id)
  if(m.ordered&&at-m.ordered>30000)m.ordered=null
 }else if(run){
  if(dock!=='charging'&&battery!==null)run.battery=battery
  const left=run.battery??battery,low=left!==null&&left<lowBattery,more={battery:left,docked:dock==='charging',rooms:run.rooms}
  // Going to the dock is not the end. The Cube also does that to wash its mop.
  if(s==='idle'){
   const asked=m.ordered&&at-m.ordered<600000
   if(!asked&&!run.fault){
    if(run.left)say(low?'battery':'finished','run',run.at,more)
    else if(run.sent)say('start','start',run.at,{saw:'dock',codes})
   }
   m.run=m.ordered=null
  }else if(['paused','pause'].includes(s)&&dock==='charging'&&low&&run.left){
   say('battery','run',run.at,more)
   m.run=null
  }
 }
 if(m.start&&at-m.start.at>=startWait&&!(['washing','goCharge','goCharging'].includes(s)&&at-m.start.at<600000)){
  const seen=[...new Set([...faults([...(watch?.codes||[])]),...codes])]
  say('start','start',m.start.at,{saw:s==='idle'?(dock==='charging'?'docked':'idle'):s==='error'?'error':['paused','pause'].includes(s)?'paused':'other',codes:seen})
  m.start=null
 }
 return events
}
// A command that the owner sent from Sweep. They know that the run ends, so stay quiet.
function ordered(m,action,at){
 m.start=null
 m.ordered=['Stop','StopAll','Dock'].includes(action)?at:null
}

const partSteps={
 'Main brush':'Replace the brush if the bristles are bent or worn.',
 'Side brush':'Replace it if the arms are bent or broken.',
 'Filter':'Replace it if it is torn or stays clogged.',
 'Mop pad':'Replace it if it is worn or stays dirty.',
 'Air freshener':'Replace the capsule when the scent is gone.'
}
// Unit care is wiping, not a part to replace, so it gets no notice.
function wear(m,values,at){
 const events=[]
 for(const [name,left] of Object.entries(values||{})){
  if(!Object.hasOwn(partSteps,name)||!Number.isFinite(left))continue
  const group='part:'+name,last=m.sent[group]
  if(left>lowPart*2){if(last&&!last.clear)m.sent[group]={at,clear:true}}
  else if(left<=lowPart&&(!last||last.clear))events.push({kind:'part',group,from:0,at,part:name,left})
 }
 return events
}

// Was this event already told, by this server, by one before a restart, or by one beside it?
function told(sent,e){
 const last=sent[e.group]
 if(!last||last.clear)return false
 return last.at>=e.from||Math.abs(e.at-last.at)<twin&&(e.group!=='fault'||(last.codes||'')===e.codes.join())
}
// Two servers may both have seen the Cube. Keep the newer view and every sent notice.
function merge(a,b){
 if(!a||!b)return structuredClone(a||b||{sent:{}})
 const next=structuredClone((b.at||0)>=(a.at||0)?b:a)
 next.sent={}
 for(const x of [a,b])for(const [group,s] of Object.entries(x.sent||{}))if(!(next.sent[group]?.at>=s.at))next.sent[group]={...s}
 return next
}

// Names as in start-result.js. Steps are general, because the hardware varies.
const fixes={
 101:['low battery','Put the Cube on its dock and let it charge.'],
 102:['Cube lifted','Put it flat on the floor.'],
 103:['drive wheel problem','Switch the Cube off and check the wheels for hair or cords.'],
 104:['dirty drop sensors','Wipe the sensors under the Cube with a dry, soft cloth.'],
 105:['Cube stuck','Free the Cube and put it on open floor.'],
 108:['side brush tangled','Switch the Cube off and clear the side brush.'],
 109:['main brush tangled','Switch the Cube off and clear the main brush.'],
 110:['dust bin missing','Put the dust bin back in.'],
 111:['bumper stuck','Tap the front bumper and check that it moves freely.'],
 114:['dust bin full','Empty the dust bin.'],
 126:['water tank missing','Put the water tank back in.'],
 301:['clean water tank empty','Fill the clean water tank.'],
 302:['dirty water tank full','Empty the dirty water tank.'],
 303:['clean water tank missing','Put the clean water tank back in.'],
 304:['dirty water tank missing','Put the dirty water tank back in.'],
 305:['dirty water tank full','Empty the dirty water tank.'],
 312:['dust bag full','Replace the dust bag.'],
 1024:['low battery','Put the Cube on its dock and let it charge.'],
 2036:['obstacle detected','Clear the floor around the Cube.']
}
// The selected language travels with the sealed subscription. Old rows and
// unsupported values use the original English. Never translate a room name.
const table=require('./ios/Sweep.swiftpm/SweepText.json')
const languages=['en','fr','es','de','hi','gu']
const language=code=>languages.includes(code)?code:'en'
function fault(codes,t){
 const code=codes.find(n=>Object.hasOwn(fixes,n))
 if(code)return {text:t('It reported: {0} ({1}).',t(fixes[code][0]),code),step:t(fixes[code][1]),stuck:code===105}
 return {text:codes.length?t('It reported code {0}.',codes[0]):t('It reported a fault.'),step:t('Look at the Cube, then open Checks in Sweep.'),stuck:false}
}
// Nothing here names an account, a device or a place, except rooms that the owner allowed.
function notice(e,showRooms,code){
 const index=languages.indexOf(language(code))-1
 const t=(key,...args)=>(table[key]?.[index]||key).replace(/\{(\d+)\}/g,(_,i)=>args[i])
 if(e.kind==='test')return {title:t('Test notice from Sweep'),body:t('Notices reach this device.')}
 const listed=names=>names.length>3?t('{0} and {1} more',names.slice(0,3).join(', '),names.length-3):names.join(', ')
 const rooms=showRooms&&e.names?.length?' '+t('Rooms in the job: {0}.',listed(e.names)):''
 const level=Number.isFinite(e.battery)?' '+t('Battery {0}%.',e.battery):''
 if(e.kind==='finished')return {title:t('Cleaning ended'),body:t(e.docked?'The Cube is idle on its dock.':'The Cube is idle, but not reported on its dock.')+level+rooms}
 if(e.kind==='battery')return {title:t('Battery too low to continue'),body:t('The Cube stopped.')+level+' '+t('The job may not be complete.')+' '+t(e.docked?'Let it charge, then check Sweep.':'Put it on its dock to charge.')+rooms}
 if(e.kind==='fault'){
  const f=fault(e.codes,t)
  return {title:t(f.stuck?'The Cube is stuck':'The Cube needs help'),body:f.text+' '+f.step}
 }
 if(e.kind==='part')return {title:t('{0}: {1}% left',t(e.part),e.left),body:t(partSteps[e.part])+' '+t('Turn the Cube off first.')}
 if(e.saw==='silent')return {title:t('Start not confirmed'),body:t('Sweep sent the start, but got no answer from the Cube. Look at the Cube before you start again.')}
 const f=e.codes.length||e.saw==='error'?fault(e.codes,t):null
 const saw={docked:'It stayed idle on its dock.',idle:'It stayed idle.',paused:'It is still paused.',dock:'It reported cleaning, but was not seen off its dock.'}[e.saw]||''
 return {title:t('Cleaning did not start'),body:[t(saw),f?f.text+' '+f.step:t(e.saw==='paused'?'Finish or stop the paused job first.':e.saw==='idle'?'Look at the Cube.':'Check that the way off the dock is clear.')].filter(Boolean).join(' ')}
}
module.exports={step,faults,ordered,wear,told,merge,notice,fixes,language}
