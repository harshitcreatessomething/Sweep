'use strict'
// The hosted remote has its own narrow vocabulary. Never accept a cloud payload.
const moves={Forward:'forward',Back:'backward',Left:'SpinLeft',Right:'SpinRight',Brake:'stop'}
const settings=['Vacuum','Vac + mop','Quiet','Normal','Max','Low','Mid','High','Once','Twice']
// The Stop exception is deliberately narrower than the interrupt set.
// A ticket never promotes a household member to mapping or manual driving.
function familyAction(role,q){
 if(q.action==='Stop')return true
 return role==='controller'&&q.survey!==true&&['Start','Resume','Pause','Dock',...settings].includes(q.action)
}
const commands=['Start','Resume','Pause','Stop','Dock',...settings,...Object.keys(moves)]
// Every action sends the one command it names, once. StopAll is the exception by
// design: Stop on the steering screen ends a manual move and a cleaning, because
// the last status cannot tell which of them is running. It repeats neither.
const parts={StopAll:['Brake','Stop']}
const allowed=[...commands,...Object.keys(parts)]
const interrupt=a=>['Stop','Pause','Brake','StopAll'].includes(a)
function reject(userMessage){throw Object.assign(Error(),{userMessage})}
function wire(action,actions){
 if(!commands.includes(action))reject('Unknown control.')
 if(Object.hasOwn(moves,action))return ['move',{act:moves[action]}]
 return actions[action]
}
// All tabs share one status sample. A brief alert can clear between page
// polls, so retain the evidence for this start only, separately from live codes.
const wait=25000,prepare=300000
async function sampleStatus(r,now,current){
 const gate=r.gate||r,prep=gate.prep?.until>now()?gate.prep:null
 const watch=r.startWatch?.until>now()&&(!r.gate||r.startWatch.epoch===r.gate.epoch)?r.startWatch:null
 const state=await r.client.handle({op:'read',startCheck:!!(watch||prep)}).catch(()=>null)
 if(!current())return
 if(watch&&state&&watch.until>now()){
  if(state.clean==='error')watch.alert=true
  for(const code of state.faults||[])if(watch.codes.size<32)watch.codes.add(code)
  if(watch.codes.size)state.startFaults=[...watch.codes]
  if(watch.alert)state.startAlert=true
 }
 // Seen on a real Cube: it accepts a start, prepares at the station for over a minute and
 // reports idle until it leaves. That is neither a failed start nor, after a Stop, an end.
 if(prep&&state&&gate.prep===prep){
  if(state.station==='busy'&&state.clean==='idle'&&state.dock==='charging'){
   state.preparing=true;prep.busy=now()
   const until=Math.min(now()+wait,prep.until)
   if(gate.startUntil)gate.startUntil=Math.max(gate.startUntil,until)
   if(r.startWatch?.epoch===gate.epoch)r.startWatch.until=Math.max(r.startWatch.until,until)
  }else if(state.dock==='not charging'||!['idle','unknown',undefined].includes(state.clean)||state.station==='free'&&now()-(prep.busy||prep.at)>wait)gate.prep=null
 }
 if(state)delete state.station
 r.state=state;r.at=now()
 r.observed?.(state)
}
async function control(r,q,current,now,plan,authorize){
 const gate=r.gate||r
 const a=q.action,halt=interrupt(a),manual=Object.hasOwn(moves,a)
 const zoneRun=a==='ZoneRun',planned=a==='RoomRun'||zoneRun,starting=planned||a==='Start'||a==='Resume'
 if(planned&&(!plan||!Array.isArray(plan.ids)||!plan.ids.length||plan.ids.length>12||
  new Set(plan.ids).size!==plan.ids.length||!plan.ids.every(i=>typeof i==='string'&&/^\d{1,8}$/.test(i))))reject('Compare your route again.')
 if(zoneRun&&(plan.action!==a||plan.ids.length!==1||require('./zone.cjs').hostedBox(plan.box).some((v,i)=>v!==plan.box[i])))reject('Review the rectangle again.')
 if(!planned&&!allowed.includes(a))reject('Unknown control.')
 if(!halt){
  if(gate.pending||gate.cool>now())reject('Wait for the last command to finish.')
  if(starting&&gate.startUntil>now())reject('A start was already sent. Check the Cube before trying again.')
  // Older pages confirmed proximity only. Never start a move without the
  // operator also authorizing its conditional second brake.
  if(manual&&q.allowLateBrake!==true)reject('Confirm the extra brake for late moves. Reload Drive if needed.')
  if(manual&&q.nearby!==true)reject('Confirm you can see the robot.')
 }
 const id=gate.epoch=(gate.epoch||0)+1
 r.startWatch=null
 const client=r.client
 const valid=()=>id===gate.epoch&&current()&&r.client===client
 const send=async action=>{
  // An answer to an older command says nothing about a newer one that failed.
  const order=r.order=(r.order||0)+1
  try{
   await client.remote(action,planned?plan:undefined)
   if(order>(r.failedOrder||0))r.failed=false
  }catch{r.failed=true;r.failedOrder=Math.max(order,r.failedOrder||0);reject('No confirmation. Check the Cube before trying again. Use its power button if needed.')}
 }
 if(halt)gate.halted=id
 // An interrupt may finish first. Keep the gate closed until all earlier
 // operations (including the independent steering brake) settle as well.
 gate.pending=(gate.pending||0)+1
 try{
  if(!halt){
   let floor
   if(planned){
    floor=await client.checkRooms(plan)
    if(!valid()||plan.until<=now()||zoneRun&&floor!==plan.mid)reject(zoneRun?'Plan expired. Review the rectangle again.':'Plan expired. Compare again.')
   }
   const start=now()
   if(a==='Start'&&q.survey===true){
    try{await client.prepareSurvey()}catch{reject('No floor ID yet. Mapping was not started.')}
    if(!valid())reject('Mapping cancelled.')
   }
   const state=await client.handle({op:'read'}).catch(()=>null)
   if(!state)r.failed=true
   const elapsed=now()-start
   if(authorize&&(!await authorize()||now()-start>4000))reject('Household access or status changed. Nothing was sent.')
   if(!valid()||elapsed<0||elapsed>4000||!state)reject('Command cancelled. Check robot status.')
   r.state=state;r.at=now()
   if(a==='Resume'?state.clean!=='paused':a!=='Dock'&&state.clean!=='idle')reject('Robot status changed. Check the current job.')
   if(starting&&!['charging','not charging'].includes(state.dock))reject('Dock status unavailable. Refresh before starting.')
   if(a==='Dock'&&(state.dock!=='not charging'||!['paused','clean','cleaning','working','idle'].includes(state.clean)))reject('Check the dock and robot status first.')
   if(planned){
    if(plan.until<=now()||state.dock!=='charging'||state.jobIds?.length||state.zone||state.pendingArea||state.battery<20||!Number.isFinite(state.battery))reject((zoneRun?'Spot':'Room')+' cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job.')
    await client.checkActiveFloor(floor,zoneRun?plan:undefined)
    const checked=now()
    if(!valid()||plan.until<=checked||checked<start||checked-start>4000)reject('Plan or status expired. Compare again.')
   }
   if(manual&&state.dock!=='not charging')reject('Place the idle Cube on a clear floor off the dock.')
   if(manual){
    // Stop independently of the browser and of the move acknowledgement.
    let braked=false,followUp
    const move=send(a).finally(()=>{
     // This move settled after its brake was sent, so it may also have reached
     // the Cube after it. Brake again now, whether or not the first brake has
     // been answered. This follows a late move. It never repeats a failed brake.
     if(braked)followUp=Promise.allSettled([send('Brake')])
    })
    const stop=new Promise(resolve=>setTimeout(resolve,350)).then(()=>{braked=true;return send('Brake')})
    const results=await Promise.allSettled([move,stop])
    if(followUp)results.push(...await followUp)
    if(results.some(x=>x.status==='rejected'))reject('Movement or stop unconfirmed. Check your Cube now and stop it by hand if needed.')
    if(!valid())reject('Control interrupted. Check the Cube before trying again.')
    return {ack:true}
   }
  }
  const began=now()
  // A fresh browser ticket cannot establish that a delayed start failed.
  // Hold across tabs even if the acknowledgement was lost.
  if(starting){gate.startUntil=began+wait;gate.prep={at:began,until:began+prepare}}
  const results=await Promise.allSettled((parts[a]||[a]).map(send))
  // A stop overtook this command, which may still have reached the Cube last.
  // Never stop again automatically. Tell the owner instead.
  const late=(starting||a==='Dock')&&gate.halted>id
  if(late)gate.late={action:a,at:now()}
  const failed=results.find(x=>x.status==='rejected')
  if(failed)throw failed.reason
  if(['Pause','Stop','StopAll'].includes(a)&&valid())gate.startUntil=0
  // Only a confirmed newer stop, pause or start settles that question.
  if(!late&&(starting||['Pause','Stop','StopAll'].includes(a))&&gate.late?.at<began)gate.late=null
  if(!halt&&!valid())reject('Control interrupted. Check the Cube before trying again.')
  if(starting)r.startWatch={epoch:id,until:now()+wait,codes:new Set()}
  if(a==='Start'&&q.survey===true)client.coverage()?.beginSurvey(began)
  return {ack:true}
 }finally{
  gate.pending--
  if(!gate.pending){
   gate.cool=now()+700
   for(const peer of gate.peers||[])peer.settled?.()
   const epoch=gate.epoch
   // A Stop can finish before another account's pending Start. Each account
   // samples through its own client, whichever request settled last.
   for(const peer of gate.peers||[r]){
    const source=peer.client
    const current=()=>gate.epoch===epoch&&peer.users.size&&peer.client===source&&!peer.erasing
    const refresh=async()=>{
     if(!current())return
     const request=peer.sample=(peer.sample||0)+1
     await sampleStatus(peer,now,()=>request===peer.sample&&current())
     // Look again soon until it has left or the station has been free for a while.
     if(!peer.follow&&current()&&(peer.gate||peer).prep?.busy){
      peer.follow=true
      setTimeout(()=>{peer.follow=false;void refresh()},5000).unref()
     }
    }
    const watching=peer.startWatch?.epoch===epoch
    // After a stop, a reading later than eight seconds tells whether it had an effect.
    for(const ms of watching?[850,4000,8000,13000,17000,21500]:halt?[850,4500,8300,13000,17000]:[850,6500,17000])setTimeout(refresh,ms).unref()
   }
  }
 }
}
module.exports={wire,control,interrupt,sampleStatus,familyAction}
