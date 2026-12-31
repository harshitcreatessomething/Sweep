'use strict'
// The hosted remote has its own narrow vocabulary. Never accept a cloud payload.
const moves={Forward:'forward',Back:'backward',Left:'SpinLeft',Right:'SpinRight',Brake:'stop'}
const settings=['Vacuum','Vac + mop','Quiet','Normal','Max','Low','Mid','High','Once','Twice']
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
async function sampleStatus(r,now,current){
 const watch=r.startWatch?.until>now()?r.startWatch:null
 const state=await r.client.handle({op:'read',startCheck:!!watch}).catch(()=>null)
 if(!current())return
 if(watch&&state&&watch.until>now()){
  if(state.clean==='error')watch.alert=true
  for(const code of state.faults||[])if(watch.codes.size<32)watch.codes.add(code)
  if(watch.codes.size)state.startFaults=[...watch.codes]
  if(watch.alert)state.startAlert=true
 }
 r.state=state;r.at=now()
}
async function control(r,q,current,now,plan){
 const a=q.action,halt=interrupt(a),manual=Object.hasOwn(moves,a)
 // HomeRun is a scheduled clean of the whole home. It has a plan and keeps the rules of
 // a room run. No browser can name it, because only the scheduler hands over its plan.
 const zoneRun=a==='ZoneRun',homeRun=a==='HomeRun',planned=a==='RoomRun'||zoneRun||homeRun,starting=planned||a==='Start'||a==='Resume'
 if(planned&&(!plan||!Array.isArray(plan.ids)||!plan.ids.length||plan.ids.length>(homeRun?80:12)||
  new Set(plan.ids).size!==plan.ids.length||!plan.ids.every(i=>typeof i==='string'&&/^\d{1,8}$/.test(i))))reject('Compare your route again.')
 if(zoneRun&&(plan.action!==a||plan.ids.length!==1||require('./zone.cjs').hostedBox(plan.box).some((v,i)=>v!==plan.box[i])))reject('Review the rectangle again.')
 if(!planned&&!allowed.includes(a))reject('Unknown control.')
 if(!halt){
  if(r.pending||r.cool>now())reject('Wait for the last command to finish.')
  if(starting&&r.startUntil>now())reject('A start was already sent. Check the Cube before trying again.')
  // Older pages confirmed proximity only. Never start a move without the
  // operator also authorizing its conditional second brake.
  if(manual&&q.allowLateBrake!==true)reject('Confirm the extra brake for late moves. Reload Drive if needed.')
  if(manual&&q.nearby!==true)reject('Confirm you can see the robot.')
 }
 const id=r.epoch=(r.epoch||0)+1
 r.startWatch=null
 const client=r.client
 const valid=()=>id===r.epoch&&current()&&r.client===client
 const send=async action=>{
  try{await client.remote(action,planned?plan:undefined)}
  catch{reject('No confirmation. Check the Cube before trying again. Use its power button if needed.')}
 }
 if(halt)r.halted=id
 // An interrupt may finish first. Keep the gate closed until all earlier
 // operations (including the independent steering brake) settle as well.
 r.pending=(r.pending||0)+1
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
   const elapsed=now()-start
   if(!valid()||elapsed<0||elapsed>4000||!state)reject('Command cancelled. Check robot status.')
   r.state=state;r.at=now()
   if(a==='Resume'?state.clean!=='paused':a!=='Dock'&&state.clean!=='idle')reject('Robot status changed. Check the current job.')
   if(starting&&!['charging','not charging'].includes(state.dock))reject('Dock status unavailable. Refresh before starting.')
   if(a==='Dock'&&(state.dock!=='not charging'||!['paused','clean','cleaning','working','idle'].includes(state.clean)))reject('Check the dock and robot status first.')
   if(planned){
    if(plan.until<=now()||state.dock!=='charging'||state.jobIds?.length||state.zone||state.pendingArea||state.battery<20||!Number.isFinite(state.battery))reject((zoneRun?'Spot':'Room')+' cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job.')
    // A scheduled start asks its stored plan for the last word, on every server.
    const [,agreed]=await Promise.all([client.checkActiveFloor(floor,zoneRun?plan:undefined),plan.final?.()])
    if(plan.final&&agreed!==true)reject('This scheduled start was withdrawn.')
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
  if(starting)r.startUntil=began+25000
  if(planned)plan.sentAt=began
  const results=await Promise.allSettled((parts[a]||[a]).map(send))
  // A stop overtook this command, which may still have reached the Cube last.
  // Never stop again automatically. Tell the owner instead.
  const late=(starting||a==='Dock')&&r.halted>id
  if(late)r.late={action:homeRun?'Start':a,at:now()}
  const failed=results.find(x=>x.status==='rejected')
  if(failed)throw failed.reason
  if(['Pause','Stop','StopAll'].includes(a)&&valid())r.startUntil=0
  // Only a confirmed newer stop, pause or start settles that question.
  if(!late&&(starting||['Pause','Stop','StopAll'].includes(a))&&r.late?.at<began)r.late=null
  if(!halt&&!valid())reject('Control interrupted. Check the Cube before trying again.')
  if(starting)r.startWatch={until:now()+25000,codes:new Set()}
  if(a==='Start'&&q.survey===true)client.coverage()?.beginSurvey(began)
  return {ack:true}
 }finally{
  r.pending--
  if(!r.pending){
   r.cool=now()+700
   const epoch=r.epoch
   const refresh=async()=>{
    if(r.epoch!==epoch||!r.users.size||r.client!==client)return
    const request=r.sample=(r.sample||0)+1
    await sampleStatus(r,now,()=>request===r.sample&&r.epoch===epoch&&client===r.client&&r.users.size)
   }
   const delays=r.startWatch?[850,4000,8000,13000,17000,21500]:[850,6500,17000]
   for(const ms of delays)setTimeout(refresh,ms).unref()
  }
 }
}
module.exports={wire,control,interrupt,sampleStatus}
