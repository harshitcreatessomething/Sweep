'use strict'
// Notices about a Cube by standard Web Push. Off unless the server sets SWEEP_NOTICES=1.
// hosted.cjs calls in here at a few points. This file reads no status by itself.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const push=require('./web-push.cjs'),rules=require('./notice-rules.cjs'),files=require('./notice-files.cjs')
const {checks}=require('./sensors.cjs')
const most=5,late=600000,ttl=3600,names=['0','1','2','3','4'].map(n=>'notice-'+n),memo='notice-seen',all=[...names,memo]
const batch=key=>Math.floor(Object.keys(checks).indexOf(key)/2)
// Opaque archive keys. Deleting an account's data always names them, also while the switch is off.
const archiveIds=(hash,country,uid)=>all.map(name=>hash('notices-v1',country,uid,name))
// The sign-out row of hosted.cjs, so a load sees a sign-out.
const deviceId=(hash,family)=>hash('revoked-v1',family)

function create({origin,aliases=[],key,hash,boxes,archive,ledger,erasedAt,now=Date.now,send=push.post,extraReads=false}){
 const keys=push.vapid(key,origin),self=crypto.randomUUID(),accounts=new Map(),out=new Set()
 const card=fs.readFileSync(path.join(__dirname,'web-notices.html'),'utf8').replace(/\r\n/g,'\n').replace('/*SLEEPS*/',String(origin.endsWith('.onrender.com'))).replace('/*READS*/',String(extraReads))
 const deviceOf=family=>deviceId(hash,family)
 function account(country,uid){
  const id=hash('notice-account',country,uid)
  if(!accounts.has(id))accounts.set(id,{id,country,uid,queue:[],tail:Promise.resolve(),held:false})
  return accounts.get(id)
 }
 // One change at a time per account, so that tabs and robots cannot overtake each other.
 function serial(a,task){
  const run=a.tail.then(task)
  a.tail=run.catch(()=>{})
  return run
 }
 const place=(a,name)=>hash('notices-v1',a.country,a.uid,name)
 async function get(a,name){
  if(!archive)return {value:ledger(a.country,a.uid).read(name),version:null}
  const row=await archive.get(place(a,name))
  return {value:row&&boxes.open(place(a,name),row.value),version:row?.version??null}
 }
 async function put(a,name,value,row){
  if(a.held)throw Error('Deleting')
  if(!archive){ledger(a.country,a.uid).write(name,value);return true}
  const began=now(),id=place(a,name)
  if(!await archive.put(id,boxes.seal(id,value),row.version,crypto.randomUUID()))return false
  // A deletion on another server may have overtaken a new row.
  if(row.version===null&&await erasedAt(a.country,a.uid)>=began){await archive.erase([id]);throw Error('Deleted')}
  return true
 }
 async function drop(a,list){
  if(!list.length)return
  if(archive)await archive.erase(list.map(name=>place(a,name)))
  else for(const name of list)ledger(a.country,a.uid).remove(name)
 }
 // Always the stored rows. Another server may have changed them, and this happens rarely.
 async function load(a){
  const [erased,...rows]=await Promise.all([erasedAt(a.country,a.uid),...all.map(name=>get(a,name))])
  const seen=rows.pop(),subs=new Map(),gone=[],slots={}
  await Promise.all(rows.map(async(row,i)=>{
   const sub=row.value
   slots[names[i]]=row
   if(!sub)return
   if(sub.at<=erased||out.has(sub.device)||archive&&await archive.get(sub.device))gone.push(names[i])
   else subs.set(names[i],sub)
  }))
  if(gone.length){await drop(a,gone);for(const name of gone)slots[name]={value:null,version:null}}
  return {subs,seen,slots}
 }
 async function remove(a,match){
  const {subs}=await load(a),list=[...subs].filter(([,sub])=>match(sub)).map(([name])=>name)
  // The last device takes the memory of sent notices with it.
  if(list.length)await drop(a,list.length===subs.size?[...list,memo]:list)
 }

 // What one Cube was last seen doing. Kept beside the robot, and stored only for
 // accounts that have a device with notices.
 const robotId=r=>hash('map',r.country,r.client.identity(),r.client.device())
 async function save(a,id,m,event){
  for(let i=0;i<3;i++){
   const {subs,seen}=await load(a)
   if(!subs.size)return []
   const stored=seen.value?.robots?.[id],last=event&&stored?.sent?.[event.group]
   // Ours, when the first try was stored and only its answer was lost.
   const mine=last&&last.by===self&&last.at===event.at
   if(event&&!mine&&rules.told(stored?.sent||{},event)){m.sent[event.group]=last;return []}
   const next=rules.merge(stored,m)
   if(event)next.sent[event.group]={at:event.at,codes:(event.codes||[]).join(),by:self}
   if(mine||await put(a,memo,{robots:{...seen.value?.robots,[id]:next}},seen)){
    if(event)m.sent[event.group]=next.sent[event.group]
    return [...subs.values()]
   }
  }
  throw Error('Busy')
 }
 async function deliver(a,sub,e){
  const {title,body}=rules.notice(e,sub.names,sub.language)
  let status=0
  try{status=await send(push.message(sub,JSON.stringify({title,body,tag:e.tag}),{keys,now:now(),ttl,urgent:['fault','start','battery'].includes(e.kind)}))}catch{}
  if(status===404||status===410)await serial(a,()=>remove(a,s=>s.endpoint===sub.endpoint)).catch(()=>{})
  return status
 }
 // First store that this event was told, then send it. A crash between the two loses a
 // notice and never repeats one. Nothing is sent about an event older than ten minutes.
 async function flush(a){
  for(const e of [...a.queue]){
   if(now()-e.at>late||a.held){a.queue.splice(a.queue.indexOf(e),1);continue}
   if(e.busy)continue
   e.busy=true
   try{
    let to
    if(e.to){
     const {subs}=await serial(a,()=>load(a))
     to=[...subs.values()].filter(s=>e.to.includes(s.endpoint))
    }else to=await serial(a,()=>rules.told(e.m.sent,e)?[]:save(a,e.robot,e.m,e))
    e.to=[]
    await Promise.all(to.map(async sub=>{
     if(a.held||out.has(sub.device))return
     // Only these two answers say that the service did not take it. Anything else is final.
     if([429,503].includes(await deliver(a,sub,e)))e.to.push(sub.endpoint)
    }))
    if(!e.to.length)a.queue.splice(a.queue.indexOf(e),1)
   }catch{} // The archive did not answer. The next reading tries again.
   finally{e.busy=false}
  }
 }
 async function rows(r,key){
  const client=r.client,result=await client.handle({op:'sensors',batch:batch(key)}).catch(()=>null)
  return r.client===client&&r.users.size&&!r.erasing?result?.rows?.find(row=>row.key===key)?.values:null
 }
 function roomNames(r,ids=[]){
  const edits=r.client.floor()?.snapshot()?.edits||{},rooms=r.client.coverage()?.snapshot().rooms||[]
  return ids.map(id=>edits[id]?.names?.join(' / ')||rooms.find(x=>x.id===id)?.name||'Room '+id).map(n=>String(n).slice(0,40))
 }
 function queue(r,events){
  const a=account(r.country,r.client.identity()),m=r.notices.m
  for(const e of events)a.queue.push({...e,m,robot:robotId(r),names:roomNames(r,e.rooms),tag:crypto.randomBytes(8).toString('hex')})
 }
 async function reading(r,{state,at,watch}){
  const n=r.notices,a=account(r.country,r.client.identity()),mark=()=>JSON.stringify([!!n.m.run,!!n.m.fault,n.m.run?.rooms])
  const before=mark(),events=rules.step(n.m,state,at,watch)
  if(extraReads)for(const e of events){
   if(e.kind==='fault'&&!e.codes.length)e.codes=rules.faults((await rows(r,'Faults'))?.code)
   if(['finished','battery'].includes(e.kind)&&!(at-n.m.partsAt<72000000)){
    n.m.partsAt=at
    events.push(...rules.wear(n.m,await rows(r,'Consumables'),at))
   }
  }
  queue(r,events)
  if(!events.length&&mark()!==before)await serial(a,()=>save(a,robotId(r),n.m)).catch(()=>{})
  await flush(a)
 }
 // Called with every shared status reading, also with a failed one. Never throws and
 // never holds up the caller.
 function observe(r,state){
  const n=r.notices??={m:{sent:{}},waiting:[]}
  n.waiting.push({state:state&&structuredClone(state),at:now(),watch:r.startWatch})
  n.waiting.splice(0,n.waiting.length-20)
  if(n.busy)return n.busy
  return n.busy=(async()=>{
   if(!n.loaded){
    const a=account(r.country,r.client.identity()),{seen}=await serial(a,()=>load(a))
    n.m=rules.merge(seen.value?.robots?.[robotId(r)],n.m)
    n.loaded=true
   }
   while(n.waiting.length&&!r.erasing)await reading(r,n.waiting.shift())
  })().catch(()=>{}).finally(()=>{n.busy=null})
 }

 const fail=(status,error)=>({status,body:{error}})
 // The page's requests. Only for a signed-in browser with an open Cube.
 async function request(s,q){
  const a=account(s.country,s.client.identity()),device=deviceOf(s.family)
  const is=sub=>sub.device===device||typeof q.endpoint==='string'&&sub.endpoint===q.endpoint
  try{
   if(q.do==='state'){
    const {subs}=await serial(a,()=>load(a)),mine=[...subs.values()].find(sub=>sub.endpoint===q.endpoint)
    const erased=await erasedAt(a.country,a.uid)
    return {status:200,body:{key:keys.publicKey,account:a.id,on:!!mine,names:!!mine?.names,
     // This browser had them on for this account, and nobody deleted that since.
     again:!mine&&q.mark?.account===a.id&&Number.isSafeInteger(q.mark.at)&&q.mark.at>erased&&q.mark.at<=now()}}
   }
   if(q.do==='on'){
    const found=push.subscription(q.subscription)
    if(!found)return fail(400,'Sweep does not support this browser’s notice service.')
    return await serial(a,async()=>{
     for(let i=0;i<3;i++){
      const {subs,slots}=await load(a)
      const slot=[...subs].find(([,sub])=>sub.endpoint===found.endpoint)?.[0]||[...subs].find(([,sub])=>sub.device===device)?.[0]||names.find(name=>!subs.has(name))
      if(!slot)return fail(400,'Notices are already on for '+most+' devices. Turn them off on one of those first.')
      const at=now()
      if(s.closed)return fail(400,'Sign in again.')
      // Another address: erase the old row first, so that no recovery copy keeps it.
      if(slots[slot].version&&slots[slot].value?.endpoint!==found.endpoint){await drop(a,[slot]);slots[slot]={value:null,version:null}}
      if(await put(a,slot,{...found,device,names:q.names===true,language:rules.language(q.language),at},slots[slot])){
       // Signed out while this was being stored.
       if(s.closed){await drop(a,[slot]);return fail(400,'Sign in again.')}
       return {status:200,body:{on:true,at,account:a.id,names:q.names===true}}
      }
     }
     throw Error('Busy')
    })
   }
   if(q.do==='off'){await serial(a,()=>remove(a,is));return {status:200,body:{on:false}}}
   if(q.do==='test'){
    const {subs}=await serial(a,()=>load(a)),sub=[...subs.values()].find(is)
    if(!sub)return fail(400,'Notices are off on this device.')
    let status=0
    try{status=await send(push.message(sub,JSON.stringify({...rules.notice({kind:'test'},false,sub.language),tag:'test'}),{keys,now:now(),ttl:60,urgent:true}))}catch{}
    if([404,410].includes(status)){await serial(a,()=>remove(a,x=>x.endpoint===sub.endpoint));return fail(400,'This browser no longer accepts notices. Turn them on again.')}
    return status>=200&&status<300?{status:200,body:{sent:true}}:fail(503,'The notice service did not take the test. Try again later.')
   }
  }catch{return fail(503,'Sweep could not store this. Try again.')}
  return fail(400,'Unknown request.')
 }
 return {
  observe,request,keys,
  watch(r){r.observed=state=>observe(r,state);observe(r,r.state)},
  ordered(r,action){if(r.notices)rules.ordered(r.notices.m,action,now())},
  // Part life from Checks that the owner just ran.
  parts(r,list){
   const row=list?.find(x=>x.key==='Consumables'&&x.status==='reported')
   if(!row||!r.notices?.loaded)return
   queue(r,rules.wear(r.notices.m,row.values,now()))
   void flush(account(r.country,r.client.identity()))
  },
  // Signing out on one device. The browser drops its own subscription as well.
  async leave(family,s){
   out.add(deviceOf(family))
   if(!s?.client.identity())return
   const a=account(s.country,s.client.identity())
   await serial(a,()=>remove(a,sub=>sub.device===deviceOf(family))).catch(()=>{})
  },
  // Around a deletion of everything: nothing may be written while it runs.
  async hold(country,uid){const a=account(country,uid);a.held=true;a.queue.length=0;await a.tail},
  release(country,uid){account(country,uid).held=false},
  // Before a restart, so that a run in progress is not forgotten.
  sync:robots=>Promise.all(robots.filter(r=>r.notices?.loaded).map(r=>{
   const a=account(r.country,r.client.identity())
   return serial(a,()=>save(a,robotId(r),r.notices.m)).catch(()=>{})
  })),
  known:files.known,serve:files.serve,
  policy:base=>files.policy(base,[origin,...aliases]),
  page:html=>html.replace('<title>','<link rel="manifest" href="'+files.paths.manifest+'"><link rel="apple-touch-icon" href="'+files.icon+'">\n<title>').replace(/<\/html>\s*$/,()=>card+'</html>')
 }
}
module.exports={create,archiveIds,deviceId,ledgerNames:all,most}
