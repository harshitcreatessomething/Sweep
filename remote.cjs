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
  if(manual&&q.nearby!==true)reject('Confirm you can see the robot.')
 }
 const id=r.epoch=(r.epoch||0)+1
 const client=r.client
 const valid=()=>id===r.epoch&&current()&&r.client===client
 const send=async action=>{
  try{await client.remote(action)}
  catch{reject('No confirmation. Check the Cube before trying again. Use its power button if needed.')}
 }
 r.pending=true
 try{
  if(!halt){
   const start=now()
   if(a==='Start'&&q.survey===true){
    try{await client.prepareSurvey()}catch{reject('No floor ID yet. Mapping was not started.')}
    if(!valid())reject('Mapping cancelled.')
   }
   const state=await client.handle({op:'read'}).catch(()=>null)
   if(!valid()||now()-start>4000||!state)reject('Command cancelled. Check robot status.')
   r.state=state;r.at=now()
   if(a==='Resume'?state.clean!=='paused':a!=='Dock'&&state.clean!=='idle')reject('Robot status changed. Check the current job.')
   if(a==='Dock'&&(state.dock!=='not charging'||!['paused','clean','cleaning','working','idle'].includes(state.clean)))reject('Check the dock and robot status first.')
   if(manual&&state.dock!=='not charging')reject('Place the idle Cube on a clear floor off the dock.')
   if(manual){
    // Stop independently of the browser and of the move acknowledgement.
    const stop=new Promise(resolve=>setTimeout(resolve,350)).then(()=>send('Brake'))
    const results=await Promise.allSettled([send(a),stop])
    if(results.some(x=>x.status==='rejected'))reject('Movement or stop unconfirmed. Check your Cube now and stop it by hand if needed.')
    return {ack:true}
   }
  }
  const began=now()
  await send(a)
  if(a==='Start'&&q.survey===true&&valid())client.coverage()?.beginSurvey(began)
  return {ack:true}
 }finally{
  if(id===r.epoch){
   r.pending=false;r.cool=now()+700
   const refresh=async()=>{
    if(r.epoch!==id||!r.users.size||r.client!==client)return
    const state=await client.handle({op:'read'}).catch(()=>null)
    if(r.epoch===id&&client===r.client){r.state=state;r.at=now()}
   }
   for(const ms of [850,6500,17000])setTimeout(refresh,ms).unref()
  }
 }
}
module.exports={wire,control,interrupt}
