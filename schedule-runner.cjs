'use strict'
// Stores cleaning schedules and starts them without a browser. Off unless the operator
// switches it on. Everything that decides about a start is one conditional write in the
// archive, so a second server, a restart or a double wake-up cannot send it twice.
const crypto=require('node:crypto')
const rules=require('./schedule.cjs'),insights=require('./insights.cjs'),{envelopes}=require('./sleep.cjs')
const fail=userMessage=>{throw Object.assign(Error(userMessage),{userMessage})}
const moving=s=>['clean','cleaning','working'].includes(s)
const elsewhere='Your schedules changed on another device. Nothing was saved. Try again.'
const later='Sweep’s cloud storage did not answer. Try again in a minute.'
// Why this reading forbids a start. Anything unknown forbids it too.
function forbids(state){
 if(!state)return 'The Cube did not answer.'
 const {clean,dock,battery}=state
 if(clean==='paused')return 'A paused job was waiting.'
 if(clean==='error')return 'The Cube reported a fault.'
 if(moving(clean))return 'The Cube was already cleaning.'
 if(['goCharging','goCharge'].includes(clean))return 'The Cube was on its way to the dock.'
 if(clean!=='idle')return 'The Cube’s status was unknown.'
 if(dock==='not charging')return 'The Cube was not on its dock.'
 if(dock!=='charging')return 'The dock status was unknown.'
 if(state.jobIds?.length||state.zone||state.pendingArea)return 'An unfinished room or spot job was waiting.'
 if(!Number.isFinite(battery))return 'The battery level was unknown.'
 if(battery<20)return 'The battery was at '+battery+'%. A scheduled start needs 20%.'
 return null
}
// The last checks speak to somebody at the screen. Say the same in a report.
function refusal(message=''){
 if(/Map changed/.test(message))return 'Your rooms or floor changed. Check this schedule and save it again.'
 if(/Active floor/.test(message))return 'The Cube did not confirm its floor.'
 if(/already sent|last command/.test(message))return 'Another command had just been sent.'
 return 'The last check before the start did not pass.'
}
// Wall clock of the owner as a time of this server, whose zone is usually UTC. The rules
// for due rooms count calendar days in the zone they run in.
function asLocal(t,zone){const w=rules.wall(t,zone);return new Date(w.y,w.m-1,w.d,w.h,w.i,w.s).getTime()}

function scheduler({enabled,roomRuns,wakeToken,archive,key,origin,owner,hash,boxes,now,start,active,forget,sync,control,sampleStatus,erasedAt,watch=[3000,4000,5000,5000,5000],patience=100}){
 const planId=hash('schedule-v1'),mine=hash('schedule-owner',owner)
 // A key of its own. Nothing else that Sweep stores opens with it, and it opens nothing else.
 const vault=envelopes(Buffer.from(crypto.hkdfSync('sha256',key,origin,'sweep/schedule-sign-in/v1',32)),origin)
 const credIds=Array.from({length:rules.maxItems},(_,n)=>hash('schedule-sign-in-v1',n))
 const scope=(item,cred)=>'schedule-sign-in/'+item.id+'/'+cred.nonce
 const accountOf=(country,uid)=>hash('account-v1',country,uid),loginOf=saved=>hash('schedule-login',saved.country?.toLowerCase(),saved.uid)
 const wait=ms=>new Promise(done=>setTimeout(done,ms))
 let known=null,knownAt=-Infinity   // The last plan that this process saw.
 let alarmed,timer,running=null,tidied=false
 let lastStop=0,lastOff=0,unsavedStop=0,blocked=false
 const pending=new Map()            // Writes that must not be lost while the archive is down.

 // One change at a time in this process. Other processes are kept apart by the version.
 let turn=Promise.resolve()
 const alone=fn=>{const mine=turn.then(fn,fn);turn=mine.catch(()=>{});return mine}
 async function load(){
  const row=await archive.get(planId),plan=row?boxes.open(planId,row.value):null
  if(row&&!plan)throw Error('Unreadable schedules')
  known=plan;knownAt=now()
  return {plan,version:row?.version??null}
 }
 // True only when this exact plan is stored. A lost reply is settled by looking again.
 async function store(plan,expected){
  const version=crypto.randomUUID()
  let stored
  try{stored=await archive.put(planId,boxes.seal(planId,plan),expected,version)}
  catch{stored=(await archive.get(planId))?.version===version}
  if(!stored)return null
  known=plan;knownAt=now()
  return version
 }
 async function commit(change){
  for(let i=0;i<4;i++){
   const {plan,version}=await load(),next=change(plan&&structuredClone(plan))
   if(!next)return {plan,version,changed:false}
   const saved=await store(next,version)
   if(saved)return {plan:next,version:saved,changed:true}
  }
  throw Error('Schedules busy')
 }
 async function setAlarm(plan,version){
  const at=plan&&!blocked?rules.wakeAt(plan,now()):null,seconds=at===null?null:Math.max(1,Math.floor(at/1000))
  const label=version+' '+seconds
  if(alarmed===label)return true
  try{await archive.alarm(planId,seconds,version);alarmed=label;return true}
  catch{alarmed=undefined;return false}
 }
 // The cron wakes the server a little early. Wait here for the exact time.
 function arm(plan){
  clearTimeout(timer);timer=null
  const at=plan&&rules.wakeAt(plan,now()),ms=at-now()
  if(at&&ms<7*60000)timer=setTimeout(()=>void check(),Math.max(0,ms)+20).unref()
 }
 async function after(plan,version){arm(plan);return setAlarm(plan,version)}

 // Stored sign-ins. Each belongs to one schedule and is written once, never updated,
 // because the archive keeps older versions of updated rows for recovery.
 async function putCredential(item,saved,n){
  const cred={n,nonce:crypto.randomUUID(),at:now(),until:now()+rules.consent}
  await archive.erase([credIds[n]])
  const value=vault.seal(scope(item,cred),{saved,until:cred.until}),version=crypto.randomUUID()
  let stored
  try{stored=await archive.put(credIds[n],value,null,version)}
  catch{stored=(await archive.get(credIds[n]))?.version===version}
  if(!stored)fail(elsewhere)
  return cred
 }
 async function credential(item){
  const row=await archive.get(credIds[item.cred.n]),data=row&&vault.open(scope(item,item.cred),row.value)
  return data?.saved?.accessToken&&data.until===item.cred.until&&data.until>now()?data.saved:null
 }
 // Remove every stored sign-in that no schedule uses: an old one, an expired one, or one
 // that a server left behind because it stopped halfway.
 const dropUnused=plan=>{
  const used=new Set((plan?.items||[]).filter(x=>x.cred).map(x=>x.cred.n))
  return archive.erase(credIds.filter((_,n)=>!used.has(n)))
 }
 const tidy=()=>alone(async()=>dropUnused((await load()).plan))
 const tidyNow=()=>tidy().then(()=>{pending.delete('tidy');return true},()=>{pending.set('tidy',tidy);return false})

 // Switch everything off and remove every stored sign-in. The times stay.
 async function clear(match,gone=false){
  return alone(async()=>{
   const {plan,version}=await commit(p=>{
    if(!p||!match(p)||!p.items.some(x=>x.cred||x.run))return null
    for(const item of p.items){
     if(item.run)item.last={slot:item.run.slot,at:now(),kind:item.run.phase==='sending'?'unclear':'stopped',run:item.run.id,
      text:item.run.phase==='sending'?rules.said.unclear:'You switched schedules off before it started.'}
     item.cred=item.run=null;item.skip=null
    }
    return p
   })
   if(plan&&!match(plan))return
   // Also the slots that no schedule names, in case a server stopped halfway.
   await archive.erase(credIds)
   if(plan||gone)if(!await after(plan,version))throw Error('Wake-up not removed')
  })
 }
 async function clearNow(match,gone){
  blocked=true;lastOff=now()
  try{await clear(match,gone);blocked=false;pending.delete('clear');return true}
  catch{pending.set('clear',async()=>{await clear(match,gone);blocked=false});return false}
 }
 const flush=async()=>{
  for(const [name,fn] of [...pending])try{await fn();if(pending.get(name)===fn)pending.delete(name)}catch{}
 }

 // Stop always wins. It takes effect here at once and is never held up by the archive.
 function stopped(){
  if(!enabled)return
  const at=lastStop=unsavedStop=now()
  const save=()=>alone(async()=>{
   const {plan,version}=await commit(p=>p?.items.some(x=>x.cred||x.run)&&!(p.stopAt>=at)?{...p,stopAt:at}:null)
   if(unsavedStop===at)unsavedStop=0
   if(plan)await after(plan,version)
  })
  pending.set('stop',save)
  void save().then(()=>{if(pending.get('stop')===save)pending.delete('stop')},()=>{})
 }

 function finish(itemId,claim,last){
  const save=()=>alone(async()=>{
   const {plan,version}=await commit(p=>{
    const item=p?.items.find(x=>x.id===itemId)
    if(!item||item.run?.id!==claim.id&&item.last?.run!==claim.id)return null
    if(p.stopAt>=claim.at&&['started','unclear','failed'].includes(last.kind))
     last={kind:'stopped',text:'You pressed Stop after the start was sent. Check that the Cube is still.'}
    if(item.run?.id===claim.id)item.run=null
    item.last={slot:claim.slot,at:now(),run:claim.id,...last}
    return p
   })
   if(plan)await after(plan,version)
  })
  pending.set('result '+claim.id,save)
  return save().then(()=>pending.delete('result '+claim.id),()=>{})
 }

 // Open the Cube with the stored sign-in, as a browser would, but without one.
 async function connect(saved,alias){
  const s=start(saved.country.toLowerCase(),saved)
  let kept=false
  try{
   const {devices}=await s.client.handle({op:'restore'}),uid=s.client.identity()
   const device=uid&&devices?.find(d=>d.allowed&&hash('map',s.country,uid,s.client.deviceIdAt(d.index))===alias)
   if(!device)return {problem:'This Cube is no longer in your Yeedi account.'}
   const since=now(),state=await s.client.handle({op:'select',index:device.index})
   const id=hash('live',s.country,uid,s.client.device()),open=active.get(id)
   // A browser opened it in the meantime.
   if(open)return {robot:open}
   const robot={id,country:s.country,archive:s.archive,users:new Set([s]),client:s.client,state,at:now(),since}
   active.set(id,robot);s.robot=robot;kept=true
   return {robot,session:s}
  }finally{if(!kept)s.client.disconnect()}
 }
 async function readyRooms(client){
  await client.prepareSurvey().catch(()=>{})
  for(let i=0;i<80&&!client.coverage()?.signature();i++)await wait(patience)
  return client.coverage()?.signature()??null
 }
 async function dueRooms(r,item,zone){
  await sync(r,true)
  const mid=r.client.floor()?.active(),rows=r.client.floor()?.history()
  if(!rows||r.cloud?.mid!==mid||r.cloud.expected===undefined)return null
  const history=rows.map(run=>({...run,at:asLocal(run.at,zone)})),today=asLocal(now(),zone)
  // A room that Sweep has never seen counts as due. Otherwise nothing would ever begin.
  const due=id=>{const record=insights.roomRecord(history,id,today);return record.due||record.last===null}
  const all=item.rooms||r.client.coverage().snapshot().rooms.map(room=>room.id)
  return all.filter(due)
 }
 // One claimed due time. Returns what to report. Sends at most one start, never two.
 async function run(plan,item){
  const claim=item.run,skip=text=>({kind:'skipped',text})
  const stopSaid={kind:'stopped',text:'You pressed Stop before the start was sent. Nothing was sent.'}
  let session
  try{
   const saved=await credential(item).catch(()=>undefined)
   if(!saved)return skip(saved===null?'The stored sign-in was missing. Turn this schedule on again.':'Sweep’s cloud storage did not answer.')
   const live=[...active.values()].find(r=>hash('map',r.country,r.client.identity(),r.client.device())===item.robot)
   let opened
   try{opened=live?{robot:live}:await connect(saved,item.robot)}
   catch{return skip('Yeedi did not accept the stored sign-in, or the Cube was offline.')}
   if(opened.problem)return skip(opened.problem)
   session=opened.session
   const r=opened.robot,client=r.client
   // Data from before a deletion must never act again, however it came back.
   const erased=await erasedAt(r.country,client.identity()).catch(()=>null)
   if(erased===null)return skip('Sweep’s cloud storage did not answer.')
   if(erased>=item.cred.at||accountOf(r.country,client.identity())!==plan.account)return skip('This schedule belongs to deleted data or another account.')
   const signature=await readyRooms(client)
   if(!signature)return skip('The Cube did not report its rooms.')
   if(signature!==item.floor)return skip(refusal('Map changed'))
   const all=client.coverage().snapshot().rooms.map(room=>room.id)
   let ids=item.rooms||all,note=''
   if(item.due){
    const due=await dueRooms(r,item,plan.zone)
    if(!due)return skip('The cleaning history was not available.')
    if(!due.length)return skip('No room was due.')
    if(item.rooms){ids=due;if(due.length<item.rooms.length)note=' '+due.length+' of '+item.rooms.length+' rooms '+(due.length===1?'was':'were')+' due.'}
   }
   const reason=forbids(await client.handle({op:'read'}).catch(()=>null))
   if(lastStop>=claim.at)return stopSaid
   if(reason)return skip(reason)
   let withdrawn=null
   const job={ids,graph:client.coverage().snapshot().graph,until:now()+30000,
    // The point of no return. This write fails if Stop, an off switch, a deletion or
    // another server came first. After it, a crash is reported as unclear.
    final:()=>alone(async()=>{
     const {changed,plan:latest}=await commit(p=>{
      const x=p?.items.find(x=>x.id===item.id)
      withdrawn=null
      if(!x||!x.cred||x.cred.nonce!==item.cred.nonce||x.run?.id!==claim.id)withdrawn=skip('This schedule was changed or switched off.')
      else if(p.stopAt>=claim.at)withdrawn=stopSaid
      if(withdrawn||x.run.phase==='sending')return null
      x.run.phase='sending'
      return p
     })
     return !withdrawn&&(changed||latest?.items.some(x=>x.run?.id===claim.id&&x.run.phase==='sending'))
    }).catch(()=>{withdrawn=skip('Sweep’s cloud storage did not answer.');return false})}
   const current=()=>active.get(r.id)===r&&r.client===client&&!r.erasing&&!blocked&&!(lastStop>=claim.at)&&!(lastOff>=claim.at)&&
    now()<=claim.slot+rules.grace&&now()>=claim.at&&!rules.inQuiet(plan.quiet,now(),plan.zone)
   let confirmed=true
   try{await control(r,{action:item.rooms?'RoomRun':'HomeRun'},current,now,job)}
   catch(e){
    if(!job.sentAt)return lastStop>=claim.at?stopSaid:withdrawn||skip(now()>claim.slot+rules.grace?rules.said.late:forbids(r.state)||refusal(e.userMessage))
    confirmed=false
   }
   const epoch=r.epoch
   for(const ms of watch){
    await wait(ms)
    const same=()=>r.epoch===epoch&&r.client===client&&active.get(r.id)===r
    if(lastStop>=claim.at)return {kind:'stopped',text:'You pressed Stop after the start was sent. Check that the Cube is still.'}
    if(!same())break
    await sampleStatus(r,now,same)
    if(moving(r.state?.clean)&&r.state.dock==='not charging'){
     const seen=r.state.jobIds||[]
     if(item.rooms&&seen.length&&[...seen].sort().join()!==[...ids].sort().join())return {kind:'unclear',text:'The Cube is cleaning, but it reports other rooms. Check it.'}
     return {kind:'started',text:'The Cube left its dock and is cleaning.'+note}
    }
    if(r.state?.clean==='error'||r.state?.startAlert)return {kind:'failed',text:'The Cube reported a fault after the start. Check it. Sweep did not send it again.'}
   }
   if(confirmed&&r.state?.clean==='idle'&&r.state.dock==='charging')return {kind:'failed',text:'The Cube accepted the start but stayed on its dock. Sweep did not send it again.'}
   return {kind:'unclear',text:'The start was sent, but nothing confirmed it. The Cube may be cleaning. Check it. Sweep did not send it again.'}
  }finally{if(session&&!session.closed)forget(session)}
 }

 // Look once at everything that has come due. Safe to call at any time, from anywhere.
 function check(){
  if(!enabled||blocked||running)return running||Promise.resolve()
  return running=(async()=>{
   const id=crypto.randomUUID()
   let job,expired=[]
   const {plan,version}=await alone(async()=>{
    const result=await commit(p=>{
     if(!p||p.owner!==mine)return null
     if(unsavedStop>(p.stopAt||0))p.stopAt=unsavedStop
     const r=rules.settle(p,now(),id)
     expired=r.expired
     return r.changed?r.plan:null
    })
    // Whichever attempt was stored, the claim is ours only if it carries our number.
    job=result.plan?.owner===mine&&result.plan.items.find(x=>x.run?.id===id)
    await after(result.plan,result.version)
    return result
   })
   if(plan&&plan.owner!==mine)return void await clearNow(()=>true)
   if(!plan&&version===null&&!tidied)await archive.alarm(planId,null,null).catch(()=>{})
   // Leftovers of an expired sign-in, or of a server that stopped while it stored one.
   if(plan&&!tidied||expired.length)await tidyNow()
   tidied=true
   if(job){
    const last=blocked?{kind:'skipped',text:'Schedules were switched off.'}:
     await run(plan,job).catch(()=>({kind:'skipped',text:'Something went wrong before the start.'}))
    await finish(job.id,job.run,last)
   }
  })().catch(()=>{}).finally(()=>{running=null})
 }

 const words=(status,error)=>({status,body:{error}})
 // Requests of the signed-in owner. hosted.cjs has already checked who is asking.
 async function handle(s,q){
  const r=s.robot,country=s.country,account=accountOf(country,s.client.identity())
  const alias=r&&hash('map',country,r.client.identity(),r.client.device()),signature=r?.client.coverage()?.signature()??null
  const show=(plan,extra)=>({status:200,body:{...rules.view(plan?.account===account?plan:null,now(),{alias,signature}),roomRuns,
   ...(plan&&plan.account!==account&&plan.items.some(x=>x.cred)&&{other:true}),...extra}})
  try{
   if(q.do==='list'){
    if(now()-knownAt>15000||now()<knownAt)await alone(load)
    return show(known)
   }
   if(q.do==='off'){
    if(await clearNow(()=>true))return show(known)
    return words(503,'Not confirmed. This server will not start anything, and it keeps trying. Check again until every schedule shows Off.')
   }
   if(blocked)return words(503,later)
   const edit=async change=>{
    const {plan,version}=await alone(()=>commit(p=>{
     if(!p||p.account!==account)fail('Reload Sweep. Your schedules changed.')
     return change(p)
    }))
    return show(plan,{wake:await after(plan,version)})
   }
   const pick=p=>p.items.find(x=>x.id===q.id)||fail('This schedule no longer exists.')
   const resting=x=>{if(x.run)fail('This schedule is starting now. Try again in a minute.');return x}
   if(q.do==='save'||q.do==='on')return await alone(async()=>{
    const {plan:old,version}=await load(),t=now()
    if(old&&old.account!==account&&old.items.some(x=>x.cred))fail('Your other Yeedi account has schedules that are on. Switch those off first.')
    const plan=old?.account===account&&old.owner===mine?structuredClone(old):{v:1,owner:mine,account,login:'',zone:null,quiet:null,pause:null,stopAt:0,items:[]}
    if(s.closed)fail('Sign in again.')
    if(!signature||r.erasing||s.pending||s.hold)fail('Wait until your Cube has confirmed this floor and its rooms.')
    if(!plan.zone){if(!rules.validZone(q.zone))fail('Your browser did not name a time zone.');plan.zone=q.zone}
    let item=q.id===undefined&&q.do==='save'?null:resting(plan.items.find(x=>x.id===q.id)||fail('This schedule no longer exists.'))
    const was=item?.cred
    if(q.do==='save'){
     const rows=r.client.coverage().snapshot().rooms.map(x=>x.id),next=rules.shape(q,rows)
     if(next.rooms&&!roomRuns)fail('Room cleaning is switched off on this server. Choose the whole home.')
     if(rules.quietAt(plan.quiet,next.time))fail('That time is inside your quiet hours.')
     if(!item){
      if(plan.items.length>=rules.maxItems)fail('You can keep up to '+rules.maxItems+' schedules. Delete one first.')
      item={id:crypto.randomUUID(),claimed:0,cred:null,run:null,last:null,skip:null};plan.items.push(item)
     }else rules.touch(plan,item,t)
     Object.assign(item,next,{robot:alias,floor:signature,skip:null,since:t,cred:null})
    }else if(item.robot!==alias)fail('Open the Cube of this schedule first.')
    else if(item.floor!==signature)fail('Your rooms or floor changed. Edit this schedule and save it again.')
    else if(!was)item.since=t
    if(q.store===true){
     const saved=s.client.session()
     if(!saved?.accessToken)fail('Sign in again before you turn on a schedule.')
     // An older Worker cannot wake this server. Say so before anything is stored.
     try{await archive.alarm(hash('schedule-probe'),null,null)}catch{fail('Sweep’s cloud service cannot wake this server yet. It needs its update, or it did not answer.')}
     const used=new Set(plan.items.filter(x=>x.cred&&x!==item).map(x=>x.cred.n))
     if(was)used.add(was.n)
     const n=credIds.findIndex((_,n)=>!used.has(n))
     // With ten schedules on, the old copy has to go first.
     item.cred=await putCredential(item,saved,n<0?was.n:n)
     plan.login=loginOf(saved)
    }else if(q.do==='on')fail('Confirm that Sweep may store your sign-in for this schedule.')
    // Signed out or deleted while this was on its way. Both also clear up behind it.
    const gone=s.closed||r.erasing
    if(gone)pending.set('tidy',tidy)
    const saved=gone?null:await store(plan,version).catch(()=>null)
    if(!saved||!old&&await erasedAt(country,s.client.identity()).catch(()=>Infinity)>=r.since){
     if(saved)await archive.erase([planId,...credIds])
     else pending.set('tidy',tidy)
     return words(400,saved?'Your Sweep data was deleted. Sign in again.':elsewhere)
    }
    if(was&&was.n!==item.cred?.n)await dropUnused(plan).catch(()=>{pending.set('tidy',tidy)})
    return show(plan,{wake:await after(plan,saved)})
   })
   if(q.do==='pauseItem'||q.do==='remove'){
    const result=await edit(p=>{
     const item=resting(pick(p))
     if(q.do==='remove')p.items=p.items.filter(x=>x!==item)
     else{if(!item.cred)return null;item.cred=null;item.skip=null}
     return p
    })
    // The schedule is off either way. Say so if its sign-in could not be removed yet.
    if(!await tidyNow())result.body.kept=true
    return result
   }
   if(q.do==='skip')return await edit(p=>{
    const item=resting(pick(p)),t=now()
    if(q.slot===null){if(!item.skip)return null;item.skip=null;return p}
    if(q.slot!==rules.next(p,item,t)||q.slot<=t)fail('The next run changed. Look at it again.')
    item.skip=q.slot
    return p
   })
   if(q.do==='settings')return await edit(p=>{
    const t=now(),zone=q.zone===undefined?p.zone:q.zone
    if(!rules.validZone(zone))fail('Unknown time zone.')
    const quiet=rules.quietHours(q.quiet),pause=rules.pauseDate(q.pause,zone,t)
    for(const item of p.items){rules.touch(p,item,t);if(zone!==p.zone)item.skip=null}
    return Object.assign(p,{zone,quiet,pause})
   })
   if(q.do==='release'){
    unsavedStop=0;pending.delete('stop')
    return await edit(p=>{
     const t=now()
     for(const item of p.items)rules.touch(p,item,t)
     p.stopAt=0
     return p
    })
   }
   return words(400,'Unknown request.')
  }catch(e){return words(e.userMessage?400:503,e.userMessage||later)}
 }
 const secret=wakeToken?Buffer.from('Bearer '+wakeToken):null
 return {
  enabled,check,flush,stopped,handle,
  busy:()=>!!running&&!!known?.items.some(x=>x.run),
  // The wake-up call carries no data and gets none back.
  wakes(header){
   const given=Buffer.from(typeof header==='string'?header:'')
   return enabled&&!!secret&&given.length===secret.length&&crypto.timingSafeEqual(given,secret)
  },
  async tick(){await flush();if(enabled)await check()},
  // Signing out anywhere takes the stored sign-ins of that account away.
  signedOut(country,uid,saved){
   if(!enabled)return true
   const account=uid&&accountOf(country,uid),login=saved&&loginOf(saved)
   return clearNow(p=>p.account===account||!!login&&p.login===login)
  },
  // Everything that a deletion of this account has to remove. The wake-up goes first.
  async erase(country,uid){
   const {plan,version}=await alone(load)
   if(!plan||plan.account!==accountOf(country,uid))return []
   await archive.alarm(planId,null,version)
   clearTimeout(timer);alarmed=undefined;known=null
   return [planId,...credIds]
  },
  // The operator switched the feature off. Nothing that could start a Cube may remain.
  purge(){
   const work=()=>archive.get(planId).then(row=>row&&clear(()=>true,true))
   return work().catch(()=>{pending.set('clear',work)})
  },
  close(){clearTimeout(timer)}
 }
}
module.exports={scheduler,forbids}
