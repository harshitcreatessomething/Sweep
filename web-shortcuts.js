// Four fixed requests from the foreground app. Do not turn dictated words
// into selectors, JavaScript, wire commands or a cleaning confirmation.
let shortcutSample,leaving=false
function rememberShortcutSample(result,sent){
 const age=result.statusAgeMs
 shortcutSample={sent,binding:tabBinding,at:Number.isFinite(age)&&age>=0?sent-age:null,
  due:result.insights?.due}
}
window.sweepShortcut=async(action,room)=>{
 if(main.hidden||!tabBinding||leaving||recovering||document.hidden)return 'Sign in and choose your Cube in Sweep.'
 const sample=shortcutSample
 if(!sample||sample.binding!==tabBinding)return 'Wait for a fresh reading in Sweep.'
 if(action==='stop'){
  if(panel.hidden)return 'Stop is unavailable. Use the button on the Cube.'
  const button=panel.querySelector('[data-cmd="Stop"]')
  const ack=await operate({target:button})
  return ack?'Stop acknowledged. Check that the Cube has stopped.':'Check the Cube now. Stop was not confirmed.'
 }
 if(action==='plan')clearPlan()
 if(!['status','due','plan'].includes(action))return 'That shortcut is unavailable.'
 const now=Date.now()
 if(sample.at===null||now<sample.sent||now-sample.sent>=15000||now-sample.at>=75000||!remoteState)
  return 'Wait for a fresh reading in Sweep.'
 if(action==='status'){
  const level=remoteState.battery
  return statusLine(remoteState,true)+(Number.isInteger(level)&&level>=0&&level<=100?' · '+level+'% battery':'')
 }
 if(selected||saving||importing||!floor||floor.previous||cover.waiting||!cover.rooms?.length)
  return 'Open the current floor in Sweep and finish any edits first.'
 if(action==='due'){
  // Use the Today list only. Missing history is never evidence a room is due.
  const due=sample.due
  if(!Array.isArray(due)||!due.every(id=>cover.rooms.some(r=>r.id===id)))
   return 'The list of rooms due is unavailable.'
  return due.length?'Due today · '+[...new Set(due)].map(names).join(', '):'No rooms are due today.'
 }
 if(avoided.size)return 'Review your avoided rooms in Sweep first.'
 if(zoneReview||busy||expect)return 'Finish the current action in Sweep first.'
 const fold=s=>s.normalize('NFKC').trim().toLowerCase()
 const query=typeof room==='string'&&room.length<=80?fold(room):''
 const matches=cover.rooms.filter(({id})=>query&&[names(id),...(floor.edits?.[id]?.names||[])].some(n=>fold(n)===query))
 if(matches.length!==1)return 'I couldn’t match one room. Choose a room in Sweep.'
 const id=matches[0].id
 if(floor.edits?.[id]?.names?.length>1)return 'The Cube can only clean the whole original room. Choose it in Sweep.'
 chosen=[id]
 view(1,true);routes(false)
 // For a single stop the round trip begins and ends at the requested room.
 // Never invent a dock position.
 $('baseRoom').value=id;routes(false)
 await $('compare').onclick()
 if(sample.binding!==tabBinding||activeView!==1||shownRoute?.ids?.length!==1||shownRoute.ids[0]!==id)
  return 'Check the room selection in Sweep. Nothing started.'
 $('runConsent').checked=false
 const review=$('reviewRun')
 if(!review.hidden)review.open=true
 runReady()
 $('routine').scrollIntoView({block:'start'})
 return review.hidden?'Room preview only. Nothing started.':'Review the room plan in Sweep. Nothing started.'
}
