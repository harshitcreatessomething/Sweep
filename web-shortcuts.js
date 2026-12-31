// Four fixed requests from the foreground app. Do not turn dictated words
// into selectors, JavaScript, wire commands or a cleaning confirmation.
let shortcutSample,leaving=false
// Use the same Today provider as the hosted card. The server sends history,
// including spot markers. It does not send a list of overdue room IDs.
function dueRooms(history,sent){
 if(typeof insights==='undefined'||!Array.isArray(history)||!cover.rooms?.length||
    !Number.isSafeInteger(cover.floorVersion)||cover.floorVersion<1||
    !floor||floor.previous||cover.waiting||selected||saving||importing)return null
 try{
  const ids=cover.rooms.map(r=>r.id)
  const {state,due,unseen}=insights.today(history,ids,sent)
  if(!Array.isArray(due)||due.length>ids.length)return null
  const order=due.map(r=>r.id)
  if(new Set(order).size!==order.length||order.some(id=>!ids.includes(id)))return null
  if(!order.length&&state==='empty')return {key:'There isn’t enough cleaning history yet.'}
  if(!order.length&&state==='none')return unseen?.length?
   {key:'No rooms are due today. Not seen yet: {0}.',rooms:unseen.map(names).join(', ')}:{key:'No rooms are due today.'}
  if(order.length&&state==='due')return {key:'Due today · {0}',rooms:order.map(names).join(', ')}
 }catch{} // A missing or incompatible Today provider cannot disable Stop.
 return null
}
function rememberShortcutSample(result,sent){
 const age=result.statusAgeMs
 shortcutSample={sent,binding:tabBinding,at:Number.isFinite(age)&&age>=0?sent-age:null,
  version:cover.floorVersion,revision:floor?.revision,due:dueRooms(result.history,sent)}
}
window.sweepShortcut=async(action,room)=>{
 // Never let an unsent stop sound like a sign-in question only.
 const t=window.sweepPhrase
 const unsent=action==='stop'?' '+t('Stop was not sent. Use the button on the Cube.'):''
 if(main.hidden||!tabBinding||leaving||recovering||document.hidden)return t('Sign in and choose your Cube in Sweep.')+unsent
 const sample=shortcutSample
 if(!sample||sample.binding!==tabBinding)return t('Wait for a fresh reading in Sweep.')+unsent
 if(action==='stop'){
  if(panel.hidden)return t('Stop is unavailable. Use the button on the Cube.')
  const button=panel.querySelector('[data-cmd="Stop"]')
  const ack=await operate({target:button})
  if(stopCaution)return t(ack?'Stop sent.':'Stop not confirmed.')+' '+t(stopRisk)
  return t(ack?'Stop acknowledged. Check that the Cube has stopped.':'Check the Cube now. Stop was not confirmed.')
 }
 if(action==='plan')clearPlan()
 if(!['status','due','plan'].includes(action))return t('That shortcut is unavailable.')
 const now=Date.now()
 if(sample.at===null||now<sample.sent||now-sample.sent>=15000||now-sample.at>=75000||!remoteState)
  return t('Wait for a fresh reading in Sweep.')
 if(action==='status'){
  const level=remoteState.battery
  const label=statusLine({...remoteState,jobIds:[]},true)
  const namesOnly=statusLine(remoteState,true).slice(label.length)
  return label.split(' · ').map(key=>t(key)).join(' · ')+namesOnly+
   (Number.isInteger(level)&&level>=0&&level<=100?' · '+t('{0}% battery',level):'')+
   (stopCaution?' · '+t(stopRisk):'')
 }
 if(selected||saving||importing||!floor||floor.previous||cover.waiting||!cover.rooms?.length)
  return t('Open the current floor in Sweep and finish any edits first.')
 if(action==='due'){
  if(!sample.due||sample.version!==cover.floorVersion||sample.revision!==floor.revision)
   return t('The list of rooms due is unavailable.')
  return t(sample.due.key,sample.due.rooms)
 }
 if(avoided.size)return t('Review your avoided rooms in Sweep first.')
 // A replay covers the route view, so a plan would open out of sight.
 if(zoneReview||busy||expect||main.classList.contains('replaying'))return t('Finish the current action in Sweep first.')
 const fold=s=>s.normalize('NFKC').trim().toLowerCase()
 const query=typeof room==='string'&&room.length<=80?fold(room):''
 const matches=cover.rooms.filter(({id})=>query&&[names(id),...(floor.edits?.[id]?.names||[])].some(n=>fold(n)===query))
 if(matches.length!==1)return t('I couldn’t match one room. Choose a room in Sweep.')
 const id=matches[0].id
 if(floor.edits?.[id]?.names?.length>1)return t('The Cube can only clean the whole original room. Choose it in Sweep.')
 chosen=[id]
 view(1,true);routes(false)
 // For a single stop the round trip begins and ends at the requested room.
 // Never invent a dock position.
 $('baseRoom').value=id;routes(false)
 await $('compare').onclick()
 if(sample.binding!==tabBinding||activeView!==1||shownRoute?.ids?.length!==1||shownRoute.ids[0]!==id)
  return t('Check the room selection in Sweep. Nothing started.')
 $('runConsent').checked=false
 const review=$('reviewRun')
 if(!review.hidden)review.open=true
 runReady()
 $('routine').scrollIntoView({block:'start'})
 return t(review.hidden?'Room preview only. Nothing started.':'Review the room plan in Sweep. Nothing started.')
}
