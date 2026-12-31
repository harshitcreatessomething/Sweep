'use strict'
// Common Ecovacs codes from the pinned adapter. The exact hardware varies,
// so retain the reported number and never infer a part for an unknown code.
function startResult(watch,state,deadline=false){
 const faultNames={
  101:'low battery',102:'Cube lifted',103:'drive wheel problem',104:'dirty drop sensors',
  105:'Cube stuck',108:'side brush tangled',109:'main brush tangled',110:'dust bin missing',
  111:'bumper stuck',114:'dust bin full',126:'water tank missing',301:'clean water tank empty',
  302:'dirty water tank full',303:'clean water tank missing',304:'dirty water tank missing',
  305:'dirty water tank full',312:'dust bag full',1024:'low battery',2036:'obstacle detected'
 }
 const codes=values=>Array.isArray(values)?values.filter(n=>Number.isSafeInteger(n)&&n>0&&![100,1021,1061,1071,1094].includes(n)):[]
 if(state){
  watch.latest=state
  const seen=[...codes(state.startFaults),...codes(state.faults)]
  if(seen.length)watch.codes=[...new Set([...(watch.codes||[]),...seen])].slice(-8)
  if(state.startAlert||state.clean==='error')watch.alertSeen=true
 }
 const last=watch.latest||{},active=codes(last.faults)
 const running=['clean','cleaning','working'].includes(last.clean)
 const reported=active.length?active:watch.codes||[]
 const fault=reported.length||watch.alertSeen
 const cleared=fault&&!active.length&&last.clean!=='error'&&Array.isArray(last.faults)
 const details=reported.map(n=>(faultNames[n]||'code')+' ('+n+')').join(', ')
 const warning=fault?' '+(cleared?'A brief fault cleared':'The Cube reported a fault')+(details?' — '+details:'')+'.':''
 const room=watch.roomIds?.length
 const ids=last.jobIds||[]
 const mismatch=room&&ids.length&&ids.join()!==watch.roomIds.join()
 const paused=['paused','pause'].includes(last.clean),docked=last.dock==='charging'
 const zone=watch.box,confirmedBox=Array.isArray(last.zone)&&last.zone.length===4
 const other=zone&&(ids.length||confirmedBox&&zone.some((v,i)=>v!==last.zone[i]))
 const order=mismatch?' Different room order reported (room mismatch).':other?' Different area reported.':''
 if(running&&docked&&!watch.started){
  const text=deadline?'Start unconfirmed after 25 seconds.':'Checking for cleaning…'
  return {text:text+' The Cube reports cleaning but is still on the dock.'+order+warning+' Check the Cube in person.',alert:true,done:deadline}
 }
 if(running||watch.started){
  if(running)watch.started=true
  const note=order||(room&&!ids.length?' The Cube has not confirmed the rooms.':zone&&!confirmedBox?' The Cube has not confirmed the spot.':'')
  // While waiting for room IDs the observed job can pause or end.
  const status=paused?(docked?' It is now paused on the dock.':' It is now paused.'):
   docked?' The Cube is now on the dock.':running?'':last.clean==='idle'?' The Cube is now idle.':' Current cleaning status unconfirmed.'
  const alert=!!(fault||note||status)
  const confirmed=zone?confirmedBox||ids.length:!room||ids.length
  return {text:'Cleaning started.'+status+note+warning+(alert?' Check the Cube now.':''),alert,done:!!(deadline||confirmed)}
 }
 if(last.preparing&&!deadline)return {text:'The Cube is getting ready at its station. It can leave the dock at any moment.'+warning+' Do not press again.',alert:!!fault,done:false}
 if(!deadline)return {text:'Checking for cleaning…'+warning,alert:!!fault,done:false}
 // A Cube that washes its mop first may still leave the dock. One with a fault off the dock has.
 const known=paused||last.clean==='idle'&&!last.preparing||last.clean==='error'&&last.dock!=='not charging'
 const detail=paused?(docked?' An earlier job is still paused on the dock.':' The job is still paused.'):
  last.preparing?' It is still getting ready at its station.':
  last.clean==='idle'?(docked?' It stayed idle on the dock.':' It stayed idle.'):
  last.clean==='washing'?' It is washing the mop.':''
 const step=active.some(n=>n===101||n===1024)?'Let the Cube charge.':
  active.some(n=>n===108||n===109)?'With the Cube switched off, check the brush for tangles.':
  fault?'Open '+(watch.checksLabel||'Checks')+' to review the fault.':paused?'Review the paused job before starting another one.':
  docked&&known?'Check that the path off the dock is clear.':'Check the Cube in person.'
 return {text:(known?'The Cube did not start.':'Start unconfirmed after 25 seconds.')+detail+warning+' '+step,alert:true,done:true}
}
