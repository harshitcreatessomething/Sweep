'use strict'
// The hosted remote has its own narrow vocabulary. Never accept a cloud payload.
const moves={Forward:'forward',Back:'backward',Left:'SpinLeft',Right:'SpinRight',Brake:'stop'}
const settings=['Vacuum','Vac + mop','Quiet','Normal','Max','Low','Mid','High','Once','Twice']
const allowed=['Start','Resume','Pause','Stop','Dock',...settings,...Object.keys(moves)]
const interrupt=a=>['Stop','Pause','Brake'].includes(a)
function reject(userMessage){throw Object.assign(Error(),{userMessage})}
function wire(action,actions){
 if(!allowed.includes(action))reject('Unknown control.')
 if(Object.hasOwn(moves,action))return ['move',{act:moves[action]}]
 return actions[action]
}
async function control(r,q,current,now){
 const a=q.action,halt=interrupt(a),manual=Object.hasOwn(moves,a)
 if(!allowed.includes(a))reject('Unknown control.')
 if(!halt){
  if(r.pending||r.cool>now())reject('Wait for the last command to finish.')
  if(['Start','Resume'].includes(a)&&r.startUntil>now())reject('A start was already sent. Check the Cube before trying again.')
  if(manual&&q.nearby!==true)reject('Confirm you can see the robot.')
 }
 const id=r.epoch=(r.epoch||0)+1
 const client=r.client
 const valid=()=>id===r.epoch&&current()&&r.client===client
 const send=async action=>{
  try{await client.remote(action)}
  catch{reject('No confirmation. Check the Cube before trying again. Use its power button if needed.')}
 }
 if(halt)r.halt={id,action:a==='Brake'?'Stop':a}
 // An interrupt may finish first. Keep the gate closed until all earlier
 // operations (including the independent steering brake) settle as well.
 r.pending=(r.pending||0)+1
 try{
  if(!halt){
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
   if(['Start','Resume'].includes(a)&&!['charging','not charging'].includes(state.dock))reject('Dock status unavailable. Refresh before starting.')
   if(a==='Dock'&&(state.dock!=='not charging'||!['paused','clean','cleaning','working','idle'].includes(state.clean)))reject('Check the dock and robot status first.')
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
  if(a==='Start'||a==='Resume')r.startUntil=began+25000
  // The drive tab shows Brake from its last status. That can be older than a
  // cleaning started elsewhere, which only Stop ends.
  const results=await Promise.allSettled((a==='Brake'?['Brake','Stop']:[a]).map(send))
  // Stop or Pause may have overtaken this command on its way to the Cube. The
  // gate is still closed, so no newer job can exist. Halt once more.
  if(['Start','Resume','Dock'].includes(a)&&r.halt?.id>id)await send(r.halt.action)
  const failed=results.find(x=>x.status==='rejected')
  if(failed)throw failed.reason
  if((a==='Pause'||a==='Stop')&&valid())r.startUntil=0
  if(!halt&&!valid())reject('Control interrupted. Check the Cube before trying again.')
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
    const state=await client.handle({op:'read'}).catch(()=>null)
    if(request===r.sample&&r.epoch===epoch&&client===r.client&&r.users.size){r.state=state;r.at=now()}
   }
   for(const ms of [850,6500,17000])setTimeout(refresh,ms).unref()
  }
 }
}
module.exports={wire,control,interrupt}
