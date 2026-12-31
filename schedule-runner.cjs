'use strict'
// Stores cleaning schedules and starts them without a browser. Off unless the operator
// switches it on. Everything that decides about a start is one conditional write in the
// archive, so a second server, a restart or a double wake-up cannot send it twice.
const crypto=require('node:crypto')
const rules=require('./schedule.cjs'),insights=require('./insights.cjs'),{envelopes}=require('./sleep.cjs')
const fail=userMessage=>{throw Object.assign(Error(userMessage),{userMessage})}
const moving=s=>['clean','cleaning','working'].includes(s)
const elsewhere='Your schedules changed on another device. Nothing was saved. Try again.'
const altered='This schedule was changed or switched off.'
const later='Sweep’s cloud storage did not answer. Try again in a minute.'
// Why this reading forbids a start. Anything unknown forbids it too.
function forbids(state){
 if(!state)return 'The Cube did not answer.'
 const {clean,dock,battery}=state
 if(clean==='paused')return 'A paused job was waiting.'
 if(clean==='error')return 'The Cube was reporting a fault.'
 if(moving(clean))return 'The Cube was already cleaning.'
 if(['goCharging','goCharge'].includes(clean))return 'The Cube was on its way to the dock.'
 if(clean!=='idle')return 'The Cube’s status was unknown.'
 if(dock==='not charging')return 'The Cube was not on its dock.'
 if(dock!=='charging')return 'The dock status was unknown.'
 if(state.jobIds?.length||state.zone||state.pendingArea)return 'An unfinished room or spot job was waiting.'
 if(!Number.isFinite(battery))return 'The battery level was unknown.'
 if(battery<20)return ['The battery was at {0}%. A scheduled start needs 20%.',battery]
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

function scheduler({enabled,roomRuns,wakeToken,archive,key,origin,owner,hash,boxes,now,start,active,admit,ordered,forget,sync,control,sampleStatus,erasedAt,watch=[3000,4000,5000,5000,5000],patience=100,answer=2500}){
 const planId=hash('schedule-v1'),mine=hash('schedule-owner',owner)
 // A key of its own. Nothing else that Sweep stores opens with it, and it opens nothing else.
 const vault=envelopes(Buffer.from(crypto.hkdfSync('sha256',key,origin,'sweep/schedule-sign-in/v1',32)),origin)
 const credIds=Array.from({length:rules.maxItems},(_,n)=>hash('schedule-sign-in-v1',n))
 const scope=(item,cred)=>'schedule-sign-in/'+item.id+'/'+cred.nonce
 const accountOf=(country,uid)=>hash('account-v1',country,uid),loginOf=saved=>hash('schedule-login',saved.country?.toLowerCase(),saved.uid)
 const wait=ms=>new Promise(done=>setTimeout(done,ms))
 let known=null,knownAt=-Infinity   // The last plan that this process saw.
 let alarmed,timer,running=null,tidied=false
 let lastOff=0,blocked=false,own=null
 // Presses of Stop and Pause in this process, by Cube. They work before they are stored.
 const presses=new Map(),unsaved=new Map()
 const pressed=(item,since)=>(presses.get(item.cube)??-1)>=since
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
 // Remove every stored sign-in that no schedule uses. One that is just being stored was
 // announced in the plan before, so a server that stops halfway leaves nothing unknown.
 const dropUnused=plan=>{
  const used=new Set([...(plan?.items||[]).filter(x=>x.cred).map(x=>x.cred.n),
   ...(plan?.intents||[]).filter(x=>Math.abs(now()-x.at)<=rules.intent).map(x=>x.n)])
  return archive.erase(credIds.filter((_,n)=>!used.has(n)))
 }
 const tidy=()=>alone(async()=>dropUnused((await load()).plan))
 const tidyNow=()=>tidy().then(()=>{pending.delete('tidy');return true},()=>{pending.set('tidy',tidy);return false})

 // Switch everything off and remove every stored sign-in. The times stay. The number of
 // cancellations always grows, also when nothing is stored yet, so that a save or a start
 // that another server began earlier finds a newer record and gives up.
 async function clear(match,leave=true){
  return alone(async()=>{
   const {plan,version}=await commit(p=>{
    if(!p&&!leave||p&&!match(p))return null
    p??=rules.blank(mine);p.cancel++;p.intents=[]
    for(const item of p.items){
     if(item.run)item.last={slot:item.run.slot,at:now(),kind:item.run.phase==='sending'?'unclear':'stopped',run:item.run.id,
      text:item.run.phase==='sending'?rules.said.unclear:'You switched schedules off before it started.'}
     item.cred=item.run=null;item.skip=null
    }
    return p
   })
   if(plan&&!match(plan))return
   // Every place, also one that a server filled and never named.
   await archive.erase(credIds)
   if(plan&&!await after(plan,version))throw Error('Wake-up not removed')
  })
 }
 async function clearNow(match){
  blocked=true;lastOff=now()
  try{await clear(match);blocked=false;pending.delete('clear');return true}
  catch{pending.set('clear',async()=>{await clear(match);blocked=false});return false}
 }
 const flush=async()=>{
  for(const [name,fn] of [...pending])try{await fn();if(pending.get(name)===fn)pending.delete(name)}catch{}
 }

 // Stop always wins. It takes effect here at once, cancels a start on every server and
 // holds the schedules of this Cube. Pause only cancels a start on its way. The answer
 // says whether that is stored, and whether another server had already sent its start.
 function stopped(cube,hold=true){
  if(!enabled)return Promise.resolve({saved:true,late:false})
  const at=now(),name='press '+cube
  presses.set(cube,at);if(hold)unsaved.set(cube,at)
  let late=false
  const save=()=>alone(async()=>{
   const {plan,version}=await commit(p=>{
    const run=p?.items.find(x=>x.cube===cube&&x.run)?.run
    if(!hold&&!run)return null
    p??=rules.blank(mine)
    const c=rules.cubeOf(p,cube)
    if(hold&&c.stopAt>=at)return null
    late=run?.phase==='sending'&&run.id!==own
    c.cancel++;if(hold)c.stopAt=at
    return p
   })
   if(unsaved.get(cube)===at)unsaved.delete(cube)
   if(plan)await after(plan,version)
  })
  if(hold)pending.set(name,save)
  const done=save().then(()=>{if(pending.get(name)===save)pending.delete(name);return {saved:true,late}},()=>({saved:false,late:false}))
  return Promise.race([done,wait(answer).then(()=>({saved:false,late:false}))])
 }
 // A start by hand. Its time is stored before it is sent, so that no other server starts
 // the same Cube behind it. False means that another start is too recent. Somebody is
 // there to watch, so an archive that does not answer cannot forbid this one.
 function announce(cube){
  const at=now(),id=crypto.randomUUID(),name='attempt '+cube
  let free=true
  const save=()=>alone(()=>commit(p=>{
   p??=rules.blank(mine)
   const c=rules.cubeOf(p,cube)
   if(c.attempt?.id===id||now()-at>rules.manual)return null
   free=!(c.attempt&&Math.abs(at-c.attempt.at)<rules.manual)
   if(!free)return null
   c.attempt={at,by:'hand',id}
   return p
  }))
  pending.set(name,save)
  const done=save().then(()=>{if(pending.get(name)===save)pending.delete(name);return free},()=>true)
  return Promise.race([done,wait(answer).then(()=>true)])
 }
 // A confirmed Stop or Pause ends the hold after a start, as it does in remote.cjs.
 function settled(cube,at){
  if(enabled)void alone(()=>commit(p=>{
   const c=p?.cubes[cube]
   if(!c?.attempt||c.attempt.at>at)return null
   c.attempt=null
   return p
  })).catch(()=>{})
 }

 function finish(itemId,claim,last,sent){
  const save=()=>alone(async()=>{
   const {plan,version}=await commit(p=>{
    const item=p?.items.find(x=>x.id===itemId)
    if(!item||item.run?.id!==claim.id&&item.last?.run!==claim.id)return null
    const cube=p.cubes[item.cube]
    // Announced but never sent. It must not keep anybody from starting.
    if(!sent&&cube?.attempt?.id===claim.id)cube.attempt=null
    if(cube?.stopAt>=claim.at&&['started','unclear','failed'].includes(last.kind))
     last={kind:'stopped',text:'Stop was pressed after the start was sent. Check that the Cube is still.'}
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
   const robot=admit(s.client,s.country,s.archive,state,since)
   robot.users.add(s);s.robot=robot;kept=true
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
  const claim=item.run,skip=reason=>{const [text,...args]=[reason].flat();return {kind:'skipped',text,...(args.length&&{args})}}
  const stopSaid={kind:'stopped',text:'Stop was pressed before the start was sent. Nothing was sent.'}
  if(item.rooms&&!roomRuns)return skip(rules.said.rooms)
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
   let ids=item.rooms||all,part=null
   if(item.due){
    const due=await dueRooms(r,item,plan.zone)
    if(!due)return skip('The cleaning history was not available.')
    if(!due.length)return skip('No room was due.')
    if(item.rooms){ids=due;if(due.length<item.rooms.length)part=[due.length,item.rooms.length]}
   }
   const reason=forbids(await client.handle({op:'read'}).catch(()=>null))
   if(pressed(item,claim.at))return stopSaid
   if(reason)return skip(reason)
   let withdrawn=null
   const job={ids,graph:client.coverage().snapshot().graph,until:now()+30000,
    // The point of no return, after the last question to the Cube. One conditional write
    // decides on the newest settings: it fails if a Stop, an off switch, a sign-out, a new
    // setting, a deletion or another start came first. A crash after it is unclear.
    final:async()=>{
     const asked=now()
     const agreed=await alone(async()=>{
      const {changed,plan:latest}=await commit(p=>{
       const x=p?.items.find(x=>x.id===item.id),t=now()
       withdrawn=null
       if(!x||p.owner!==mine||x.run?.id!==claim.id)withdrawn=skip(altered)
       else if(p.cubes[x.cube]?.stopAt>=claim.at)withdrawn=stopSaid
       else if(rules.stamp(p,x)!==claim.cancel||!x.cred||x.cred.nonce!==item.cred.nonce)withdrawn=skip(altered)
       else if(x.cred.until<=t)withdrawn=skip(rules.said.expired)
       else{
        const reason=x.rooms&&!roomRuns?'rooms':rules.why(p,x,claim.slot)||(t>claim.slot+rules.grace?'late':rules.inQuiet(p.quiet,t,p.zone)?'quiet':null)||rules.recent(p,x.cube,t,claim.id)
        if(reason)withdrawn=skip(rules.said[reason]||altered)
        else if(t<claim.at)withdrawn=skip(altered)
       }
       if(withdrawn||x.run.phase==='sending')return null
       x.run.phase='sending'
       rules.cubeOf(p,x.cube).attempt={at:t,by:'schedule',id:claim.id}
       return p
      })
      return !withdrawn&&(changed||!!latest?.items.some(x=>x.run?.id===claim.id&&x.run.phase==='sending'))
     }).catch(()=>false)
     // An answer this old could hide a Stop that came after it. Send nothing then.
     if(!withdrawn&&(!agreed||now()-asked>2000||now()<asked)){withdrawn=skip('Sweep’s cloud storage did not answer.');return false}
     return agreed
    }}
   const current=()=>active.get(r.id)===r&&r.client===client&&!r.erasing&&!r.gate.erasing&&!blocked&&!pressed(item,claim.at)&&!(lastOff>=claim.at)&&
    item.cred.until>now()&&now()<=claim.slot+rules.grace&&now()>=claim.at&&!rules.inQuiet(plan.quiet,now(),plan.zone)
   let confirmed=true
   ordered(r,'Start');own=claim.id
   try{await control(r,{action:item.rooms?'RoomRun':'HomeRun'},current,now,job)}
   catch(e){
    if(!job.sentAt)return pressed(item,claim.at)?stopSaid:withdrawn||skip(item.cred.until<=now()?rules.said.expired:now()>claim.slot+rules.grace?rules.said.late:now()<claim.at||lastOff>=claim.at?altered:forbids(r.state)||refusal(e.userMessage))
    confirmed=false
   }
   claim.sent=true
   const epoch=r.gate.epoch
   for(const ms of watch){
    await wait(ms)
    const same=()=>r.gate.epoch===epoch&&r.client===client&&active.get(r.id)===r
    if(pressed(item,claim.at))return {kind:'stopped',text:'Stop was pressed after the start was sent. Check that the Cube is still.'}
    if(!same())break
    await sampleStatus(r,now,same)
    if(moving(r.state?.clean)&&r.state.dock==='not charging'){
     const seen=r.state.jobIds||[]
     if(item.rooms&&seen.length&&[...seen].sort().join()!==[...ids].sort().join())return {kind:'unclear',text:'The Cube is cleaning, but it reports other rooms. Check it.'}
     return part?{kind:'started',text:'The Cube left its dock and is cleaning. Due rooms: {0} of {1}.',args:part}:{kind:'started',text:'The Cube left its dock and is cleaning.'}
    }
    if(r.state?.clean==='error'||r.state?.startAlert)return {kind:'failed',text:'The Cube reported a fault after the start. Check it. Sweep did not send it again.'}
   }
   if(confirmed&&r.state?.clean==='idle'&&r.state.dock==='charging')return {kind:'failed',text:'The Cube accepted the start but stayed on its dock. Sweep did not send it again.'}
   return {kind:'unclear',text:'The start was sent, but nothing confirmed it. The Cube may be cleaning. Check it. Sweep did not send it again.'}
  }finally{own=null;if(session&&!session.closed)forget(session)}
 }

 // Look once at everything that has come due. Safe to call at any time, from anywhere.
 function check(){
  if(!enabled||blocked||running)return running||Promise.resolve()
  return running=(async()=>{
   const id=crypto.randomUUID()
   let job,expired=[]
   const {plan}=await alone(async()=>{
    const result=await commit(p=>{
     if(!p||p.owner!==mine)return null
     for(const [cube,at] of unsaved){const c=rules.cubeOf(p,cube);if(at>c.stopAt){c.stopAt=at;c.cancel++}}
     const r=rules.settle(p,now(),id,{roomRuns})
     expired=r.expired
     return r.changed?r.plan:null
    })
    // Whichever attempt was stored, the claim is ours only if it carries our number.
    job=result.plan?.owner===mine&&result.plan.items.find(x=>x.run?.id===id)
    await after(result.plan,result.version)
    return result
   })
   if(plan&&plan.owner!==mine)return void await clearNow(()=>true)
   if(!plan&&!tidied)await archive.alarm(planId,null,null).catch(()=>{})
   // Leftovers of an expired sign-in, or of a server that stopped while it stored one.
   if(!tidied||expired.length)await tidyNow()
   tidied=true
   if(job){
    const last=blocked?{kind:'skipped',text:'Schedules were switched off.'}:
     await run(plan,job).catch(()=>({kind:'skipped',text:'Something went wrong before the start.'}))
    await finish(job.id,job.run,last,job.run.sent===true)
   }
  })().catch(()=>{}).finally(()=>{running=null})
 }

 // A save that failed halfway: forget its place and remove what it may have stored.
 const release=async()=>{
  const {plan}=await commit(p=>p?.intents.length?{...p,intents:[]}:null)
  await dropUnused(plan)
 }
 const words=(status,error)=>({status,body:{error}})
 // Requests of the signed-in owner. hosted.cjs has already checked who is asking.
 async function handle(s,q){
  const r=s.robot,country=s.country,account=accountOf(country,s.client.identity())
  const cube=r?.gate.id,alias=r&&hash('map',country,r.client.identity(),r.client.device()),signature=r?.client.coverage()?.signature()??null
  const show=(plan,extra)=>({status:200,body:{...rules.view(plan?.account===account?plan:null,now(),{alias,signature,cube,roomRuns}),roomRuns,
   ...(plan?.account&&plan.account!==account&&plan.items.some(x=>x.cred)&&{other:true}),...extra}})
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
    // Another account or owner starts with an empty list, but not with an empty memory of the Cube.
    const plan=old?.owner===mine&&[account,''].includes(old.account)?structuredClone(old):{...rules.blank(mine),...(old&&{cancel:old.cancel,cubes:structuredClone(old.cubes)})}
    plan.account=account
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
      if(plan.items.length>=rules.maxItems)fail('You can keep up to ten schedules. Delete one first.')
      item={id:crypto.randomUUID(),claimed:0,cred:null,run:null,last:null,skip:null};plan.items.push(item)
     }else rules.touch(plan,item,t)
     Object.assign(item,next,{robot:alias,cube,floor:signature,skip:null,since:t,cred:null})
    }else if(item.robot!==alias)fail('Open the Cube of this schedule first.')
    else if(item.floor!==signature)fail('Your rooms or floor changed. Edit this schedule and save it again.')
    else if(item.rooms&&!roomRuns)fail('Room cleaning is switched off on this server. Choose the whole home.')
    else if(!was)item.since=t
    let expected=version
    if(q.store===true){
     const saved=s.client.session()
     if(!saved?.accessToken)fail('Sign in again before you turn on a schedule.')
     // An older Worker cannot wake this server. Say so before anything is stored.
     try{await archive.alarm(hash('schedule-probe'),null,null)}catch{fail('Sweep’s cloud service cannot wake this server yet. It needs its update, or it did not answer.')}
     const used=new Set(plan.items.filter(x=>x.cred&&x!==item).map(x=>x.cred.n))
     if(was)used.add(was.n)
     const n=credIds.findIndex((_,n)=>!used.has(n))
     // Name the place first. Whatever happens next, every server knows what to remove.
     // The conditional write also refuses this save if anything was cancelled meanwhile.
     const place=n<0?was.n:n,first=structuredClone(old?.owner===mine?old:{...plan,account:old?.account??'',items:[]})
     first.intents=[...first.intents.filter(x=>x.n!==place),{n:place,at:t}]
     expected=await store(first,version).catch(()=>null)
     if(!expected)fail(elsewhere)
     plan.intents=plan.intents.filter(x=>x.n!==place)
     try{item.cred=await putCredential(item,saved,place)}
     catch(e){pending.set('tidy',()=>alone(release));throw e}
     plan.login=loginOf(saved)
    }else if(q.do==='on')fail('Confirm that Sweep may store your sign-in for this schedule.')
    // Signed out or deleted while this was on its way. Both also clear up behind it.
    const gone=s.closed||r.erasing
    const saved=gone?null:await store(plan,expected).catch(()=>null)
    if(!saved||await erasedAt(country,s.client.identity()).catch(()=>Infinity)>=r.since){
     if(saved)await archive.erase([planId,...credIds])
     else if(item.cred)await release().catch(()=>{pending.set('tidy',()=>alone(release))})
     return words(400,saved?'Your Sweep data was deleted. Sign in again.':elsewhere)
    }
    // Another server may have tidied between the two writes. A schedule without its sign-in is off.
    if(item.cred&&await archive.get(credIds[item.cred.n]).catch(()=>true)===null){
     await commit(p=>{const x=p?.items.find(x=>x.id===item.id);if(!x)return null;x.cred=null;return p})
     fail(elsewhere)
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
    p.cancel++
    return Object.assign(p,{zone,quiet,pause})
   })
   if(q.do==='release'){
    unsaved.delete(cube);pending.delete('press '+cube)
    return await edit(p=>{
     const t=now()
     for(const item of p.items)if(item.cube===cube)rules.touch(p,item,t)
     rules.cubeOf(p,cube).stopAt=0
     return p
    })
   }
   return words(400,'Unknown request.')
  }catch(e){return words(e.userMessage?400:503,e.userMessage||later)}
 }
 const secret=wakeToken?Buffer.from('Bearer '+wakeToken):null
 return {
  enabled,check,flush,stopped,announce,settled,handle,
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
   // Without an account the record belongs to a first schedule that is still being saved.
   return clearNow(p=>!p.account||p.account===account||!!login&&p.login===login)
  },
  // Everything that a deletion of this account has to remove. The wake-up goes first.
  async erase(country,uid){
   const {plan,version}=await alone(load)
   if(!plan||plan.account&&plan.account!==accountOf(country,uid))return []
   // A start that another server has just sent must not lose its record.
   if(plan.items.some(x=>x.run)||Object.values(plan.cubes).some(c=>c.attempt&&Math.abs(now()-c.attempt.at)<rules.manual))throw Error('Start on its way')
   await archive.alarm(planId,null,version)
   clearTimeout(timer);alarmed=undefined;known=null
   // Nothing that still waits for the archive may write the record back afterwards.
   pending.clear();unsaved.clear()
   return [planId,...credIds]
  },
  // The operator switched the feature off. Nothing that could start a Cube may remain.
  purge(){
   // Even without a plan, a place may still hold what an interrupted server stored.
   const work=()=>clear(()=>true,false)
   return work().catch(()=>{pending.set('clear',work)})
  },
  close(){clearTimeout(timer)}
 }
}
module.exports={scheduler,forbids}
