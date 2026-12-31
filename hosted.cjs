'use strict'
// One loopback process behind a dedicated HTTPS reverse proxy. No generic robot RPC.
const http=require('node:http'),crypto=require('node:crypto'),path=require('node:path'),zlib=require('node:zlib')
const {controller}=require('./server.cjs'),{book,privateStore}=require('./floor-book.cjs')
const {subscribe,trustedCA}=require('./map-feed.cjs')
const {page,demo}=require('./web-page.cjs')
const {documents,publicPageRequest,publicLanguage,policy,aboutPolicy}=require('./public-pages.cjs')
const cookie='__Host-sweep'
const {ticketWindow}=require('./sleep.cjs')
const {mergeHistory}=require('./cleaning-history.cjs')
const notifier=require('./notices.cjs')
function create({origin,key,dir,listen=subscribe,now=Date.now,testEmail=null,guests=[],controllers=[],roomRuns=false,zoneRuns=false,cubeSettings=false,enableRemote=false,requireShared=false,archive=null,supportEmail=null,notices=null,aliases=[]}){
 if(!/^https:\/\/[a-z0-9.-]+$/.test(origin)||!Buffer.isBuffer(key)||key.length!==32||!path.isAbsolute(dir))throw Error('Configure host, key and data directory')
 if(testEmail!=null)testEmail=testEmail.trim().toLowerCase()
 const invited=new Map()
 for(const [role,emails] of [['viewer',guests],['controller',controllers]]){
  for(const value of emails){
   const email=value.toLowerCase().trim()
   if(!testEmail||!/^\S+@\S+$/.test(email)||email===testEmail||email.length>254||
      invited.has(email)&&invited.get(email)!==role)throw Error('Invalid guest list')
   invited.set(email,role)
  }
 }
 if(invited.size>10)throw Error('Invalid guest list')
 const remote=enableRemote===true&&!!testEmail
 const zones=remote&&zoneRuns===true
 const cubed=remote&&cubeSettings===true
 const schedules=require('./cube-schedule.cjs')
 const {control,interrupt,sampleStatus,familyAction}=require('./remote.cjs')
 const boxes=require('./sleep.cjs').envelopes(key,origin)
 // Keep the owner's envelope. Older guest tickets lack a grant ID, and
 // old versions must not restore a removed guest on rollback.
 const scopes={owner:'session-v1/',viewer:'household-viewer-v2/',controller:'household-controller-v2/'}
 const scopeFor=role=>scopes[role]+(testEmail||'')
 // Accounts keep separate clients, maps, histories and credentials. Only the
 // command interlock follows the physical Cube across distinct Yeedi accounts.
 const gates=new Map()
 function interlock(did){
  const id=hash('controls',did)
  if(!gates.has(id)){
   const motion=remote&&(archive||requireShared)?require('./motion.cjs').motionGuard(archive,boxes,hash('motion-v1',did),now):null
   gates.set(id,{id,peers:new Set(),motion})
  }
  return gates.get(id)
 }
 const sessions=new Map(),active=new Map(),attempts=new Map(),signedOut=new Map(),starts=new Map()
 const hash=(...fields)=>crypto.createHmac('sha256',key).update(JSON.stringify(fields)).digest('hex')
 const roomView=client=>hash('room-view',client.floor()?.active(),client.floor()?.snapshot()?.edits)
 const pages=new Map()
 const basePage=page({notices:!!notices})
 const plain=testEmail?basePage.replace('Use the same account and region you use in Yeedi.','Private test · Use your invited Yeedi account and region.'):basePage
 const disk=alias=>privateStore(alias,dir,Buffer.from(hash('storage',alias),'hex'))
 // What this server itself keeps for an account: the list of its floor files, and the
 // time of a deletion. A server without a cloud archive has no other place for either.
 const ledger=(country,uid)=>{
  const scope=hash('account-v1',country,uid)
  return privateStore(scope,dir,Buffer.from(hash('storage',scope),'hex'),'.account')
 }
 const alerts=notices?notifier.create({origin,aliases,key,hash,boxes,archive,ledger,erasedAt,now,...(notices===true?{}:notices)}):null
 const marked=alerts?alerts.page(plain):plain
 // The page carries this label. A page that was opened earlier sees another one in its
 // next reading and offers to load the new version.
 const build=hash('page',marked).slice(0,12),html=marked.replace('SWEEP_BUILD',build)
 // With notices off and no archive, only the disk knows this device. Signing out must still
 // remove it, or it would be told again once they are on. An archive keeps the sign-out.
 function dropNotices(s){
  if(archive||!s.client.identity())return
  try{
   const own=ledger(s.country,s.client.identity()),device=notifier.deviceId(hash,s.family)
   for(const name of notifier.ledgerNames)if(own.read(name)?.device===device)own.remove(name)
  }catch{} // An unreadable disk must not hold up a sign-out.
 }
 const filed=(country,uid)=>{try{return ledger(country,uid).read('floors')||[]}catch{return []}}
 function floorStore(country,uid,alias){
  const store=disk(alias),known=new Set()
  return {...store,write(id,value){
   const mid=id.replace(/^track:/,'')
   if(!known.has(mid)){
    const list=filed(country,uid)
    if(!list.some(f=>f.alias===alias&&f.mid===mid))ledger(country,uid).write('floors',[...list,{alias,mid}])
    known.add(mid)
   }
   store.write(id,value)
  }}
 }
 const roster=testEmail&&require('./household.cjs').household({
  owner:testEmail,configured:invited,hash,boxes,archive,now,
  local:()=>privateStore(hash('household',testEmail),dir,Buffer.from(hash('household-storage',testEmail),'hex'),'.household')
 })
 async function entitled(s,plainRead=false){
  const checked=now()
  if(s.closed||s.until<=checked||s.expires<=checked)return false
  if(!s.guest)return true
  // Only polling may reuse a positive archive answer. Local withdrawal
  // closes the session immediately. Never extend freshness by reading.
  if(plainRead&&archive&&checked>=s.confirmedAt&&checked-s.confirmedAt<20000)return true
  const member=await roster.find(s.guest)
  if(s.closed||s.until<=now()||s.expires<=now()||member?.id!==s.grant||member.role!==s.role)return false
  s.confirmedAt=checked
  return true
 }
 function withdraw(id){
  for(const peer of [...sessions.values()])if(peer.guest&&peer.grant===id)forget(peer)
 }
 function start(country,saved,member){
  let mapStore
  const hosted={remote,zones,cubeSettings:cubed,track:()=>mapStore,deviceId:saved?.deviceId||crypto.randomBytes(16).toString('hex'),open(uid,did){
   if(!uid||!did)throw Error()
   const alias=hash('map',country,uid,did)
   mapStore=boxes.cache(alias,floorStore(country,uid,alias))
   return book(mapStore,Date.now)
  }}
  return {guest:member?.email,grant:member?.id,expires:member?.until??Infinity,role:member?.role??'owner',client:controller({read:()=>saved},undefined,true,listen,hosted),country,token:crypto.randomBytes(32).toString('hex'),binding:crypto.randomUUID(),archive:since=>mapStore?.export(since)}
 }
 // Each browser brings its own authenticated backup, even when another
 // connection already owns the receiver. Only the shared live book may merge it.
 function offer(s,value){
  const r=s.robot
  const alias=hash('map',s.country,r.client.identity(),r.client.device())
  s.pending=boxes.unpack(alias,value)
  s.hold=!s.pending
  sift(s)
 }
 // A copy from before the owner deleted everything must not bring it back.
 function sift(s){if(s.pending&&s.erasedAt&&newest(s.pending)<=s.erasedAt)s.pending=null}
 // While the archive is down, nobody knows whether the owner deleted everything. Hold
 // the copy instead of merging it, and ask again. Nothing is lost by waiting.
 async function askErased(s,first){
  if(s.erasedAt!==undefined||!first&&(!s.pending||s.askAgain>now()))return
  s.askAgain=now()+30000
  s.erasedAt=await erasedAt(s.country,s.client.identity()).catch(()=>undefined)
  sift(s)
 }
 function settle(s){
  const old=s.pending,r=s.robot
  if(!old)return !s.hold
  if(s.erasedAt===undefined)return false
  const book=r.client.floor()
  if(!book?.active()||old.mid!==book.active())return false
  if(!book.reconcile(old.floor)||!r.client.coverage()?.reconcile(old.mid,old.grid))return false
  s.pending=null
  return true
 }
 // A floor switch may finish a run after the last save. Merge summaries into
 // that floor's own latest encrypted row, never the new floor's live packet.
 async function flushHistory(r,client,last){
  const queue=client.floor()?.departedHistory
  if(!queue?.size)return true
  const alias=hash('map',r.country,client.identity(),client.device())
  const ready=[...queue].filter(([mid,item])=>mid!==client.floor().active()&&(last||!(item.retry>now())))
  await Promise.all(ready.slice(0,last?8:1).map(async([mid,item])=>{
   const id=hash('archive-v1',alias,mid)
   const current=()=>active.get(r.id)===r&&r.client===client&&client.floor()?.active()!==mid&&queue.get(mid)===item&&!r.erasing
   item.retry=now()+60000
   try{
    for(let attempt=0;attempt<2&&current();attempt++){
     const row=await archive.get(id),old=row&&boxes.unpack(alias,row.value)
     if(!current()||row&&old?.mid!==mid)return
     const floor=old?.floor||{at:0,edits:{},runs:0,walls:[],rooms:[]}
     const history=mergeHistory(floor.history,item.rows)
     if(JSON.stringify(history)!==JSON.stringify(floor.history)){
      const value=boxes.pack(alias,mid,{...floor,history},old?.grid??null)
      // The same rules as for the active floor: known to a deletion, and never after one.
      if(!row&&await deleted(r,client))return void retire(r)
      if(!row)await listFloor(r,client,alias,mid)
      if(!current())return
      if(!await archive.put(id,value,row?.version??null,crypto.randomUUID()))continue
      if(!row&&await deleted(r,client)){
       await archive.erase([id,indexId(r.country,client.identity())])
       return void retire(r)
      }
     }
     if(current())queue.delete(mid)
     return
    }
   }catch{} // Retry at the next minute or shutdown, without changing the active floor.
  }))
  return ![...queue.keys()].some(mid=>mid!==client.floor()?.active())
 }
 // Never read a cloud map until Yeedi has confirmed the active floor. One
 // writer per live Cube. The archive only sees HMAC keys and sealed map blobs.
 async function syncCloud(r,urgent=false,last=false){
  if(!archive)return 'off'
  if(r.erasing)return 'pending'
  const client=r.client,mid=client.floor()?.active()
  if((!mid||mid==='0')&&!client.floor()?.departedHistory?.size)return 'waiting'
  const current=()=>r.client===client&&client.floor()?.active()===mid&&active.get(r.id)===r&&!r.erasing
  if(r.syncing){
   if(!urgent)return 'pending'
   do await r.syncing
   while(last&&r.syncing)
   if(!current()||r.syncing)return 'pending'
  }
  const task=async again=>{
   if(!mid||mid==='0')return 'waiting'
   const alias=hash('map',r.country,client.identity(),client.device())
   const id=hash('archive-v1',alias,mid)
   if(r.cloud?.id!==id)r.cloud={id,mid}
   const c=r.cloud
   // The last chance before shutdown does not wait for the retry time.
   if(!last&&c.retry>now())return c.status
   // Deleted since this server opened the Cube. Neither save nor hand out what it still holds.
   if((c.expected??null)===null&&await deleted(r,client))return retire(r)
   if(!current())return 'waiting'
   if(c.expected===undefined){
    const row=await archive.get(id)
    if(!current())return 'waiting'
    if(row!==null){
     const packet=r.archive()
     if(packet?.version&&packet.version===row.version){
      if(packet.value!==row.value){c.retry=now()+60000;return c.status='conflict'}
      c.saved=c.expected=packet.version
     }else{
     const old=boxes.unpack(alias,row.value),empty=!packet
     if(!row.version||old?.mid!==mid||!settle({robot:r,pending:old,erasedAt:0})){
      c.retry=now()+60000
      // A full or missing disk is not a difference between copies.
      return c.status=packet?.failed?'unavailable':'conflict'
     }
     c.expected=row.version
     if(empty)c.saved=r.archive()?.version
     }
    }else if(c.saved){
     // It was there and is gone: deleted by another process. Do not write it back.
     return retire(r)
    }else c.expected=null
   }
   // Before the first save, and for every row that is already there.
   if(!c.indexed&&(c.expected||r.archive()?.value)){
    await listFloor(r,client,alias,mid)
    c.indexed=true
    if(!current())return 'waiting'
   }
   const packet=r.archive()
   if(!packet)return 'waiting'
   if(packet.failed||client.floor().snapshot()?.saved===false)return 'unavailable'
   if(packet.version===c.saved)return 'saved'
   // Coalesce position samples. A room edit bypasses this delay.
   if(!urgent&&c.next>now())return 'pending'
   const first=c.expected===null
   if(!await archive.put(id,packet.value,c.expected,packet.version)){
    // Another process saved first. Merge its row and try once more now, because
    // this process may be the one that a deploy is about to end.
    if(!current())return 'waiting'
    c.expected=undefined;c.next=0
    return again?'conflict':task(true)
   }
   if(first&&await deleted(r,client)){
    // The deletion overtook this first save.
    await archive.erase([id,indexId(r.country,client.identity())])
    return retire(r)
   }
   c.saved=c.expected=packet.version
   c.next=now()+60000
   if(!current())return 'waiting'
   return r.archive()?.version===packet.version?'saved':'pending'
  }
  r.syncing=task().then(async status=>{
   if(status==='saved'&&current())client.floor().departedHistory?.delete(mid)
   const done=await flushHistory(r,client,last)
   return !done&&status==='saved'?'pending':status
  }).catch(()=>{
   // A timeout may have occurred after a successful commit. Re-read before
   // attempting another conditional write. Never replace unknown ciphertext.
   r.cloud={id:r.cloud?.id,mid:r.cloud?.mid,retry:now()+30000,status:'unavailable'}
   return 'unavailable'
  }).finally(()=>{r.syncing=null})
  return r.syncing
 }
 // Signing out must outlive this process. One sealed row per ticket family, under an
 // opaque key, refuses every copy and renewal of that ticket. Rows never change.
 const unsent=new Map(),revocation=family=>hash('revoked-v1',family)
 async function revoke(family,until){
  if(!archive)return
  unsent.set(family,until)
  const id=revocation(family)
  try{
   // False means that an earlier attempt was stored and only its reply was lost.
   await archive.put(id,boxes.seal(id,{until}),null,crypto.randomUUID())
   unsent.delete(family)
  }catch{} // The minute timer and shutdown try again.
 }
 // Deleting stored data. The index names every floor saved for one account, so that a
 // deletion also reaches Cubes that left the account and floors a Cube no longer
 // reports. The marker keeps older remembered logins and browser copies from
 // bringing the data back.
 const indexId=(country,uid)=>hash('archive-index-v1',country,uid),markerId=(country,uid)=>hash('erased-v1',country,uid)
 const erasures=new Map()
 async function update(id,change){
  for(let i=0;i<3;i++){
   const row=await archive.get(id),old=row&&boxes.open(id,row.value)
   if(row&&!old)return // Sealed with another key. Leave it alone.
   const next=change(old)
   if(!next||await archive.put(id,boxes.seal(id,next),row?row.version:null,crypto.randomUUID()))return
  }
  throw Error('Archive busy')
 }
 async function erasedAt(country,uid){
  const id=markerId(country,uid),row=archive&&await archive.get(id)
  let local=0
  try{local=ledger(country,uid).read('erased')?.at||0}catch{}
  return Math.max(erasures.get(id)||0,local,row&&boxes.open(id,row.value)?.at||0)
 }
 // Has the owner deleted everything since this server opened the Cube?
 const deleted=async(r,client)=>await erasedAt(r.country,client.identity())>=r.since
 // Pin a confirmation to the original Cube, client and cancellation state.
 // A delayed request must not pick up a fresh version after a Stop.
 async function readProof(r){
  const {client,gate}=r
  return {client,halted:gate.halted,ticket:await gate.motion?.observe(true)}
 }
 function changeGuard(r,proof,current){
  const {gate,client}=r,slot=gate.motion?.changes(proof?.ticket)
  const valid=()=>current()&&!gate.erasing&&proof?.client===client&&proof.halted===gate.halted
  const cancel=()=>{throw Object.assign(Error(),{userMessage:'Cancelled. Nothing was sent.'})}
  return {
   async beforeWrite(){
    if(!valid())cancel()
    if(slot){
     try{await slot.beforeWrite(async()=>valid()&&!await deleted(r,client))}
     catch{cancel()}
    }
    if(!valid())cancel()
   },
   async finish(){
    if(!valid())return
    if(!slot)return proof
    const ticket=await slot.finish()
    if(ticket&&valid())return {...proof,ticket}
   }
  }
 }
 const listFloor=(r,client,alias,mid)=>update(indexId(r.country,client.identity()),old=>
  old?.floors?.some(f=>f.alias===alias&&f.mid===mid)?null:{floors:[...(old?.floors||[]),{alias,mid}]})
 // Another server deleted this account's data. End its sessions here as well.
 function retire(r){
  r.erasing=true
  for(const s of [...r.users])forget(s)
  return 'erased'
 }
 const newest=copy=>Math.max(copy.floor?.at||0,copy.floor?.wallsAt||0,copy.grid?.last||0,...Object.values(copy.floor?.editTimes||{}),...(copy.floor?.history||[]).map(run=>run.at))
 const moving=['clean','cleaning','working','goCharging','goCharge','washing']
 async function erase(s){
  const country=s.country,uid=s.client.identity(),marker=markerId(country,uid)
  const mine=x=>x.country===country&&x.client.identity()===uid
  const robots=[...active.values()].filter(mine),busy='Your Cube is busy. Wait until it has finished. Nothing was deleted.'
  const onItsWay=r=>r.gate.pending||r.gate.cubeBusy||r.gate.startUntil>now()||moving.includes(r.state?.clean)
  const release=error=>{for(const r of robots)r.erasing=false;alerts?.release(country,uid);return {error}}
  // Signing out takes Stop away. Never do that to a Cube that is on its way.
  if(robots.some(onItsWay))return {error:busy}
  // Other accounts retain access to their own data and Stop. Nobody can
  // start this Cube until deletion finishes, even with a previous ticket.
  if(robots.some(r=>r.gate.erasing))return {error:busy}
  for(const r of robots)r.gate.erasing=true
  try{return await eraseAccount()}
  finally{for(const r of robots)r.gate.erasing=false}
  async function eraseAccount(){
   for(const r of robots)r.erasing=true
   // The last reading can be a minute old, and the button on the Cube starts it too.
   const fresh=await Promise.all(robots.map(r=>r.client.handle({op:'read'}).then(state=>{r.state=state;r.at=now();return true},()=>false)))
   if(robots.some(onItsWay))return release(busy)
   if(fresh.includes(false)&&!(s.unanswered>now()-300000)){
    // Somebody whose Cube is gone or switched off must still be able to delete.
    s.unanswered=now()
    return release('Your Cube did not answer. Look at it. If it is not cleaning, delete again within five minutes. Nothing was deleted.')
   }
   const floors=new Map(s.devices.map(d=>[hash('map',country,uid,s.client.deviceIdAt(d.index)),new Set()]))
   const add=(alias,mid)=>{
    if(!floors.has(alias))floors.set(alias,new Set())
    if(mid&&mid!=='0')floors.get(alias).add(mid)
   }
   for(const r of robots)add(hash('map',country,uid,r.client.device()),r.client.floor()?.active())
   for(const {alias,mid} of filed(country,uid))add(alias,mid)
   const at=now()
   try{
    await Promise.all([alerts?.hold(country,uid),...robots.map(r=>r.syncing)])
    if(archive){
     await archive.erase([])
     for(const gate of new Set(robots.map(r=>r.gate))){
      if(gate.motion&&!await gate.motion.reserveErase())return release(busy)
     }
     await update(marker,()=>({at}))
     const index=indexId(country,uid),row=await archive.get(index),list=row&&boxes.open(index,row.value)
     // Without a readable list, nobody can say that everything is gone.
     if(row&&!list)throw Error('Unreadable index')
     for(const {alias,mid} of list?.floors||[])add(alias,mid)
     await archive.erase([index,...notifier.archiveIds(hash,country,uid),...[...floors].flatMap(([alias,mids])=>[...mids].map(mid=>hash('archive-v1',alias,mid)))])
    }
    if(roster&&!s.guest){
     const result=await roster.manage({op:'clear'},()=>!s.closed)
     if(result.code!==200)throw Error()
     // The owner's in-app invitations go too. Independently configured
     // accounts and their own maps are not the owner's data to erase.
     for(const peer of [...sessions.values()])if(Number.isFinite(peer.expires))forget(peer)
    }
    ledger(country,uid).write('erased',{at})
   }catch{return release('Sweep could not confirm the deletion. Your data may still be stored. Try again later.')}
   erasures.set(marker,at)
   for(const peer of [...sessions.values()])if(peer===s||!peer.verify&&mine(peer))forget(peer)
   for(const r of robots)if(!r.gate.peers.size)r.gate.motion?.forget()
   for(const [alias,mids] of floors)for(const mid of mids)for(const id of [mid,'track:'+mid])disk(alias).remove(id)
   for(const name of ['floors',...notifier.ledgerNames])ledger(country,uid).remove(name)
   alerts?.release(country,uid)
   return {erased:true,cacheIds:s.devices.map(d=>d.cacheId)}
  }
 }
 const resend=()=>Promise.all([...unsent].map(([family,until])=>until>now()?revoke(family,until):unsent.delete(family)))
 function deviceList(s,devices){
  return devices.map(d=>({...d,cacheId:hash('browser',s.country,s.client.identity(),s.client.deviceIdAt(d.index))}))
 }
 let stopping=false,retired=false
 function forget(s){
  if(s.closed)return
  sessions.delete(s.token)
  if(s.robot){
   const r=s.robot
   r.users.delete(s)
   if(!r.users.size)r.client.floor()?.finishHistory()
   const end=()=>{
    if(r.users.size||active.get(r.id)!==r)return
    // A start that may still arrive outlives the last session. See select.
    const gate=r.gate
    gate.peers.delete(r)
    if(!gate.peers.size&&gate.startUntil>now())starts.set(gate.id,gate.startUntil)
    active.delete(r.id);r.client.disconnect()
   }
   // Changes may still wait for the cloud. Send them before this robot is released.
   // Every session is already closed, and the archive timeout bounds the wait.
   if(!r.users.size&&archive&&!stopping&&!r.erasing)void syncCloud(r,true,true).catch(()=>{}).then(end).catch(()=>{})
   else end()
  }else s.client.disconnect()
  s.closed=true
 }
 function limit(name,max){
  let item=attempts.get(name)
  if(!item||item.until<=now()){
   if(attempts.size>=5000)return false
   attempts.set(name,item={n:0,until:now()+600000})
  }
  return ++item.n<=max
 }
 function tick(){
  for(const [k,v] of signedOut)if(v<=now())signedOut.delete(k)
  for(const [k,v] of attempts)if(v.until<=now())attempts.delete(k)
  for(const [k,v] of starts)if(v<=now())starts.delete(k)
  void resend()
  for(const s of sessions.values())if(s.until<=now())forget(s)
  for(const [id,g] of gates){
   if(g.motion?.blocked()&&archive)void g.motion.flush()
   else if(!g.peers.size&&!g.pending&&!(g.cool>now()||g.startUntil>now()))gates.delete(id)
  }
  for(const r of active.values()){
   if(r.busy||r.gate.pending)continue
   r.busy=true
   const client=r.client,epoch=r.gate.epoch,sample=r.sample=(r.sample||0)+1
   const current=()=>client===r.client&&epoch===r.gate.epoch&&sample===r.sample&&r.users.size
   client.handle({op:'mapFeed',since:-1}).then(async result=>{
    if(!current())return
    r.receiver=result.status
    await sampleStatus(r,now,current)
    if(current()&&r.state)void syncCloud(r)
    // Another server may have deleted this account's data. Notice within a minute.
    if(archive&&current()&&await deleted(r,client).catch(()=>false)&&current())retire(r)
   }).catch(()=>{if(current())r.state=null}).finally(()=>{r.busy=false})
  }
 }
 const timer=setInterval(tick,60000);timer.unref()
 // Fixed documents without any secret. Phones get them compressed, each packed once.
 const sample=demo(),packed=new Map()
 function deliver(req,res,type,text){
  const coding=/\bbr\b/.test(req.headers['accept-encoding'])?'br':/\bgzip\b/.test(req.headers['accept-encoding'])?'gzip':null
  let body=text
  if(coding){
   if(!packed.has(coding))packed.set(coding,new Map())
   const known=packed.get(coding)
   if(!known.has(text))known.set(text,coding==='br'?zlib.brotliCompressSync(text,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:5}}):zlib.gzipSync(text))
   body=known.get(text);res.setHeader('Content-Encoding',coding)
  }
  const vary=res.getHeader('Vary')
  res.setHeader('Vary',(vary?vary+', ':'')+'Accept-Encoding')
  return res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(body)
 }
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  const send=(code,obj={})=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(obj))
  const issue=(token,seconds)=>res.setHeader('Set-Cookie',cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+seconds)
  if(req.headers.host!==new URL(origin).host||req.headers['x-forwarded-proto']!=='https')return send(403)
  if(publicPageRequest(req.method,req.url)){
   const language=publicLanguage(req.headers)
   if(!pages.has(language))pages.set(language,documents({language,notices:!!notices,supportEmail,archive:!!archive,render:origin.endsWith('.onrender.com')}))
   res.setHeader('Content-Security-Policy',req.url==='/about'?aboutPolicy:policy)
   res.setHeader('Content-Language',language)
   res.setHeader('Vary','Accept-Language, Cookie')
   return deliver(req,res,'text/html',pages.get(language)[req.url])
  }
  if(alerts?.known(req.method,req.url))return alerts.serve(req.url,res)
  if(alerts&&req.url==='/')res.setHeader('Content-Security-Policy',alerts.policy(res.getHeader('Content-Security-Policy')))
  if(req.method==='GET'&&req.url==='/')return deliver(req,res,'text/html',html)
  // Plain text, so that a browser never runs it outside the sandbox of the demo window.
  if(req.method==='GET'&&req.url==='/demo')return deliver(req,res,'text/plain',sample)
  if(req.method==='GET'&&req.url==='/health')return send(200,{ok:true})
  if(req.method!=='POST'||req.url!=='/floor'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403)
  let s,locked=false
  try{
   let bytes=''
   req.setEncoding('utf8')
   for await(const chunk of req){bytes+=chunk;if(bytes.length>2000000)return send(413)}
   const q=JSON.parse(bytes)
   if(!q||typeof q.op!=='string')return send(400)
   const parts=req.headers.cookie?.match(/(?:^|; *)__Host-sweep=([a-f0-9]{64})(?:[.]([A-Za-z0-9_-]{1,3500}))?(?:;|$)/)
   const token=parts?.[1]
   function remember(saved,window){
    if(!saved?.accessToken||!window)return false
    window.until=Math.min(window.until,s.expires)
    const ticket=boxes.seal(scopeFor(s.role),{...(s.guest?{guest:s.guest,grant:s.grant}:{}),saved,...window,token:s.token,family:s.family})
    if(ticket.length>3500)return false
    s.ticketUntil=window.until
    issue(s.token+'.'+ticket,Math.ceil((window.until-now())/1000))
    return true
   }
   function establish(previous){
    s.until=Math.min(s.until,s.expires)
    sessions.set(s.token,s)
    s.family=previous?.family||previous?.token||s.token
    s.resumable=!!(s.remember&&!s.verify&&remember(s.client.session(),ticketWindow(now(),previous)))
    if(!s.resumable)issue(s.token,Math.ceil((s.until-now())/1000))
   }
   function ticket(){
    if(!parts?.[2])return null
    for(const role of Object.keys(scopes)){
     const t=boxes.open(scopeFor(role),parts[2])
     if(t?.token===token&&(role==='owner'?!t.guest:!!t.guest&&!!t.grant)&&ticketWindow(now(),t))return {...t,role}
    }
    return null
   }
   s=sessions.get(token)
   if(s&&s.until<=now()){forget(s);s=null}
   if(q.op==='logout'){
    if(s&&s.binding!==q.binding)return send(401)
    const t=ticket()
    // Also reject a racing session restore in this process. The browser
    // cookie is deleted even when Render just lost all in-memory sessions.
    if(t||s?.resumable){
     const family=s?.family||t.family||t.token
     let until=Math.max(signedOut.get(family)||0,s?.ticketUntil||0,t?.until||0)
     for(const peer of sessions.values())if(peer!==s&&peer.family===family){
      until=Math.max(until,peer.ticketUntil||0)
      forget(peer)
     }
     signedOut.set(family,until)
     if(s)forget(s)
     await revoke(family,until)
    }else if(s)forget(s)
    if(alerts&&(s||t))await alerts.leave(s?.family||t.family||t.token,s)
    else if(s)dropNotices(s)
    issue('',0);return send(200)
   }
   const unavailable=()=>send(503,{error:'Unable to confirm household access.'})
   // Interrupts on an open session cannot wait for the archive. The usual
   // binding, selected Cube and role checks still apply below.
   if(s?.guest&&!(q.op==='control'&&interrupt(q.action))){
    try{if(!await entitled(s,q.op==='read')){forget(s);s=null}}
    catch{return unavailable()}
   }
   if(q.op==='session'&&!s&&parts?.[2]){
    const t=ticket()
    if(!t||signedOut.has(t.family||token)){issue('',0);return send(200,{login:true,expired:true})}
    if(sessions.size>=100||!limit(hash('resume',token),6))return send(429)
    if(archive){
     let row
     // Unknown is not permission. Keep the cookie so the browser can retry.
     try{row=await archive.get(revocation(t.family||token))}catch{const tries=attempts.get(hash('resume',token));if(tries)tries.n--;return send(503)}
     if(row){issue('',0);return send(200,{login:true,expired:true})}
    }
    let member
    if(t.guest){
     try{member=await roster.find(t.guest)}catch{return send(503)}
     if(member?.id!==t.grant||member.role!==t.role){issue('',0);return send(200,{login:true,expired:true})}
    }
    s=start(t.saved.country.toLowerCase(),t.saved,member)
    try{
     const result=await s.client.handle({op:'restore'})
     if(!s.client.identity()||!result.devices)throw Error()
     const window=ticketWindow(now(),t)
     if(!window||signedOut.has(t.family||token)||res.destroyed)throw Error()
     let erased
     try{erased=await erasedAt(s.country,s.client.identity())}catch{s.client.disconnect();s=null;return send(503)}
     // This login was remembered before the owner deleted everything.
     if(erased&&(t.absolute??t.until)-30*86400000<=erased){issue('',0);throw Error()}
     s.devices=deviceList(s,result.devices);s.until=window.until;s.remember=true
     if(!await entitled(s)||signedOut.has(t.family||token))throw Error()
     establish(t)
    }catch{s.client.disconnect();return send(200,{login:true,expired:true})}
   }
   // Reissue at most daily on active browser reads. Use this browser's own
   // account session, never the shared receiver belonging to another sign-in.
   function renew(){
    if(!s?.resumable||s.closed||res.destroyed||signedOut.has(s.family))return
    const t=ticket(),window=t&&ticketWindow(now(),t)
    if(!window||t.until>s.ticketUntil)return
    // A response may never have reached the browser. Reissue the existing
    // deadline, without extending it, until the next daily renewal.
    if(s.ticketUntil-now()>6*86400000)window.until=Math.min(window.until,s.ticketUntil)
    if(Math.min(window.until,s.expires)>t.until)remember(t.saved,window)
   }
   if(q.op==='session')renew()
   if(q.op==='session')return send(200,s?{role:s.role,binding:s.binding,devices:s.devices,selected:!!s.robot,cacheId:s.cacheId,verify:s.verify,resumable:s.resumable}:{login:true})
   if(q.op==='login'){
    if(s)return send(409)
    if(typeof q.email!=='string'||q.email.length>254||!/^\S+@\S+$/.test(q.email)||typeof q.country!=='string'||!/^[a-z]{2}$/.test(q.country)||typeof q.password!=='string'||!q.password||q.password.length>512)return send(400)
    if(sessions.size>=100||!limit('all',120)||!limit(hash('ip',req.headers['x-real-ip']),20)||!limit(hash('user',q.email.toLowerCase()),5))return send(429)
    let guest
    if(testEmail&&q.email.toLowerCase()!==testEmail){
     try{guest=await roster.find(q.email.toLowerCase())}catch{return send(503)}
    }
    if(testEmail&&!guest&&q.email.toLowerCase()!==testEmail)return send(400,{error:'Check your test account, region and password.'})
    s=start(q.country,null,guest)
    const result=await s.client.handle({op:'login',country:q.country,email:q.email,password:q.password})
    if(!result.verify&&!s.client.identity())return send(401)
    s.verify=!!result.verify;s.remember=q.remember===true
    s.devices=s.verify?[]:deviceList(s,result.devices)
    s.until=now()+(s.verify?300000:604800000)
    if(s.guest&&!await entitled(s).catch(()=>false)){s.client.disconnect();return send(401)}
    establish()
    return send(200,{...result,role:s.role,devices:s.devices,binding:s.binding,resumable:s.resumable})
   }
   if(!s||q.binding!==s.binding)return send(401)
   if(q.op==='notices'&&alerts){
    const r=s.robot
    if(s.verify||!r||r.erasing)return send(409)
    if(!limit(hash('notices',r.id),60))return send(429)
    if(archive&&await deleted(r,r.client).catch(()=>false))return void retire(r)||send(401)
    const {status,body}=await alerts.request(s,q)
    return send(status,body)
   }
   if(q.op==='settings'){
    const r=s.robot
    if(!remote||s.role==='viewer'||s.verify||!r||!r.users.has(s))return send(403)
    if(Object.keys(q).some(k=>k!=='op'&&k!=='binding'))return send(400)
    // Serialize only these reads. A slow reply must never hold up controls.
    if(r.gate.pending||r.readingSettings)return send(409)
    if(!limit(hash('settings',r.gate.id),24))return send(429)
    const client=r.client,epoch=r.gate.epoch
    const current=()=>sessions.get(token)===s&&s.until>now()&&!res.destroyed&&r.client===client&&r.gate.epoch===epoch
    r.readingSettings=true
    try{
     const result=await client.handle({op:'settings',current})
     if(s.closed||s.until<=now())return send(401)
     if(!current())return send(409)
     return send(200,result)
    }catch{return send(503,{error:'Settings unavailable. Check your Cube.'})}
    finally{r.readingSettings=false}
   }
   if(q.op==='control'){
    const r=s.robot
    if(!remote||!r||s.verify||!r.users.has(s))return send(403)
    if(s.role!=='owner'&&!familyAction(s.role,q))return send(403)
    const zoneRun=q.action==='ZoneRun',planned=zoneRun||q.action==='RoomRun'
    // There is only one reviewed target per session. Consume it synchronously,
    // even if the submission is malformed or a later check fails.
    const plan=planned?s.plan:null
    if(planned)s.plan=null
    const ticket=s.tickets?.get(q.ticket)
    if(!interrupt(q.action)){
     if(!ticket||ticket.until<=now()||ticket.epoch!==r.gate.epoch)return send(400,{error:'Controls expired. Wait for a fresh status.'})
     s.tickets.clear()
     if(!limit(r.gate.id,160))return send(429)
     // A start now would leave a moving Cube without anyone signed in to stop it.
     if(r.erasing||r.gate.erasing)return send(409,{error:r.erasing?'Your Sweep data is being deleted. Nothing was sent.':'Wait for the last command to finish.'})
     // Never let a changed action turn a reviewed spot into a whole-home start.
     if(!planned&&('plan' in q||'corners' in q||'box' in q)){
      s.plan=null
      return send(400,{error:'This control cannot use a cleaning plan.'})
     }
    }
    // Edits and backup reconciliation can race the final Yeedi reads in another tab.
    const sameView=()=>!s.pending&&!s.hold&&!r.erasing&&plan.view===roomView(r.client)&&(!zoneRun||
     ticket.until>now()&&plan.mid===r.client.floor()?.active()&&plan.revision===r.client.floor()?.snapshot()?.revision)
    if(planned){
     if(!(zoneRun?zones:roomRuns)||!plan||plan.action!==q.action||plan.token!==q.plan||plan.robot!==r||plan.client!==r.client||plan.until<=now()||
        plan.epoch!==r.gate.epoch||plan.version!==ticket.motion?.version||ticket.view!==plan.view||plan.graph!==r.client.coverage()?.snapshot().graph||
        zoneRun&&(ticket.revision!==plan.revision||ticket.graph!==plan.graph||
         Object.keys(q).some(k=>!['op','action','binding','ticket','plan','confirm'].includes(k)))||
        q.confirm!==true||!sameView())return send(400,{error:zoneRun?'Review the rectangle again.':'Compare your route again.'})
    }
    // A Stop ends the same job for all accounts on this Cube, and a Pause holds a start
    // that one of them still checks. Share only that fact, never the other account's
    // notices, readings or recipients.
    if(['Stop','StopAll','Pause'].includes(q.action)){
     for(const peer of r.gate.peers){
      peer.startWatch=null
      alerts?.ordered(peer,q.action)
     }
    }else alerts?.ordered(r,q.action)
    // Use the existing account deletion marker as well as the Cube's
    // version. A still-open session may outlive a deletion on another host.
    const authorize=async reserved=>{
     if(s.guest&&!await entitled(s).catch(()=>false))return false
     return !reserved||!await deleted(r,r.client).catch(()=>true)
    }
    const operation=control(r,q,()=>(interrupt(q.action)||!retired&&ticket.until>now())&&sessions.get(token)===s&&s.until>now()&&!res.destroyed&&(!plan||sameView()),now,plan,
     s.guest||archive?authorize:null,ticket?.motion)
    // control dispatches interrupts synchronously, before this storage work.
    const notice=interrupt(q.action)&&r.gate.motion?.cancel(q.action)
    let result
    try{result=await operation}
    catch(e){
     if(!notice)throw e
     r.gate.late={action:'Stop',at:now()}
     return send(400,{error:e.userMessage||'Check the Cube now.',stopUncertain:true})
    }
    if(notice&&(!notice.saved||notice.late)){
     result.stopUncertain=true
     r.gate.late={action:'Stop',at:now()}
    }
    return send(200,{...result,at:now()})
   }
   if(q.op!=='read'){
    if(s.lock)return send(409)
    locked=s.lock=true
   }
   if(q.op==='verify'&&s.verify){
    if(typeof q.code!=='string'||!/^\d{4,10}$/.test(q.code)||!limit(hash('otp',token),5))return send(429)
    const result=await s.client.handle({op:'verify',code:q.code})
    if(!s.client.identity()||s.closed)return send(401)
    if(s.guest&&!await entitled(s).catch(()=>false)){forget(s);return send(401)}
    s.devices=deviceList(s,result.devices);s.verify=false;s.until=now()+604800000;establish()
    return send(200,{...result,role:s.role,devices:s.devices,binding:s.binding,resumable:s.resumable})
   }
   if(s.verify)return send(403)
   if(['household','invite','removeInvite'].includes(q.op)){
    if(!roster||s.guest||!s.robot||s.robot.erasing)return send(403)
    if(!limit(hash('members',testEmail),80))return send(429)
    const own=()=>!s.closed&&s.until>now()&&!s.robot.erasing&&!res.destroyed
    try{
     const {code,body}=await roster.manage(q,own)
     if(code===200&&q.op==='removeInvite')withdraw(q.id)
     if(!own())return send(401)
     return send(code,body)
    }catch{return send(503,{error:'Could not confirm household access. Refresh the list.'})}
   }
   if(q.op==='erase'){
    if(q.confirm!==true)return send(400)
    if(!limit(hash('erase',s.country,s.client.identity()),6))return send(429)
    const result=await erase(s)
    if(!result.erased)return send(409,result)
    issue('',0)
    return send(200,result)
   }
   if(q.op==='select'&&!s.robot){
    if(!s.devices.some(d=>d.index===q.index&&d.allowed))return send(400)
    // Only a browser copy needs this answer. Without one, opening the Cube never waits
    // for the archive.
    const asked=q.backup&&!s.guest?askErased(s,true):null
    const since=now(),state=await s.client.handle({op:'select',index:q.index})
    try{
     if(!await entitled(s)){s.client.disconnect();forget(s);return send(401)}
    }catch{s.client.disconnect();return unavailable()}
    const id=hash('live',s.country,s.client.identity(),s.client.device())
    let robot=active.get(id)
    if(robot){
     // A new verified login can renew a stale backend connection for all tabs.
     if(!robot.state&&!robot.busy&&!robot.gate.pending){
      robot.client.disconnect();robot.cloud=null;robot.startWatch=null;robot.client=s.client;robot.archive=s.archive;robot.state=state;robot.at=now()
      for(const peer of robot.users)peer.client=s.client
     }else{s.client.disconnect();s.client=robot.client}
    }
    else{
     robot={id,gate:interlock(s.client.device()),country:s.country,archive:s.archive,users:new Set(),client:s.client,state,at:now(),since}
     const gate=robot.gate
     if(starts.has(gate.id)){gate.startUntil=starts.get(gate.id);starts.delete(gate.id)}
     gate.peers.add(robot)
     active.set(id,robot)
     alerts?.watch(robot)
    }
    robot.users.add(s);s.robot=robot;s.cacheId=s.devices.find(d=>d.index===q.index).cacheId
    if(asked){
     await asked
     if(s.closed)return send(401)
     offer(s,q.backup)
    }
    return send(200,{selected:true,role:s.role,cacheId:s.cacheId,resumable:s.resumable})
   }
   const r=s.robot
   // Nothing newer than the deletion may leave while it runs. Stop still works above.
   if(!r||r.erasing)return send(409)
   if(s.guest&&(q.op==='edit'||q.op==='restoreMap'))return send(403)
   if(q.op==='restoreMap'){
    if(!limit(hash('restoreMap',s.token),40))return send(429)
    if(q.file===true){
     const alias=hash('map',s.country,r.client.identity(),r.client.device())
     const old=boxes.unpack(alias,q.backup)
     if(!old||s.pending||old.mid!==r.client.floor()?.active()||!settle({robot:r,pending:old,erasedAt:0}))return send(200,{accepted:false})
     s.hold=false
     const cloud=await syncCloud(r,true)
     return send(200,{accepted:true,cloud})
    }
    await askErased(s,true)
    if(s.closed)return send(401)
    offer(s,q.backup)
    return send(200,{accepted:!!s.pending})
   }
   if(q.op==='read'){
    const motion=remote&&s.role!=='viewer'?await r.gate.motion?.observe():undefined
    const feed=await r.client.handle({op:'mapFeed',since:-1})
    await askErased(s)
    const ready=settle(s)
    const cloud=await syncCloud(r)
    const location=await r.client.coverage()?.currentPosition(r.client.floor()?.active())??null
    // Never leave a renewal header on a read that raced with sign-out.
    try{if(!await entitled(s,true)){forget(s);return send(401)}}
    catch{return unavailable()}
    if(r.erasing)return send(409)
    renew()
    const cached=s.pending?.floor
    const floor=r.client.floor()?.snapshot()||(!r.client.floor()?.active()&&cached?.at?{...cached,history:undefined,revision:'previous',saved:true,previous:true}:null)
    const trail=r.client.coverage()?.trail(r.client.floor()?.active())??[]
    const info={cloud,location,trail,history:r.client.floor()?.history()??null,replays:r.client.coverage()?.replays(r.client.floor()?.active())??[],backup:ready?r.archive(q.backupVersion):{held:true},state:r.state,at:r.at,statusAgeMs:Math.max(0,now()-r.at),receiver:feed.status,coverage:r.client.coverage()?.snapshot(q.since)}
    info.role=s.role
    info.build=build
    if(roster&&!s.guest)info.manageHousehold=true
    if(remote)info.canStop=true
    const enabled=remote&&s.role!=='viewer'
    if(enabled)info.remoteEnabled=true
    if(zones&&!s.guest)info.zoneEnabled=true
    if(cubed&&s.role==='owner')info.cubeEnabled=true
    if(s.guest&&info.state?.zone){info.state={...info.state};delete info.state.zone}
    if(remote&&r.gate.late&&now()-r.gate.late.at<60000)info.late=r.gate.late.action
    if(enabled&&!r.gate.pending){
     s.tickets??=new Map()
     for(const [id,t] of s.tickets)if(t.until<now()||t.epoch!==r.gate.epoch)s.tickets.delete(id)
     if(s.tickets.size>=16)s.tickets.delete(s.tickets.keys().next().value)
     info.ticket=crypto.randomUUID()
     s.tickets.set(info.ticket,{motion,until:now()+15000,epoch:r.gate.epoch,view:roomRuns||zones?roomView(r.client):undefined,
      ...(zones&&{revision:floor?.revision,graph:r.client.coverage()?.snapshot().graph})})
    }
    return send(200,floor&&q.revision===floor.revision?{...info,same:true}:{...info,floor})
   }
   if(q.op==='firmware'){
    if(!limit(hash('firmware',r.id),12))return send(429)
    try{return send(200,await r.client.handle({op:'firmware'}))}
    catch{return send(503,{error:'No update details received. Check that your Cube is online.'})}
   }
   if(q.op==='cubeLog'){
    if(s.role!=='owner'||s.verify||!r.users.has(s))return send(403)
    if(!limit(hash('cube-log',r.gate.id),12))return send(429)
    const rows=await r.client.log().catch(()=>null)
    if(sessions.get(token)!==s||s.until<=now())return send(401)
    return rows?send(200,{rows}):send(503,{error:'Yeedi did not send the log. Try again later.'})
   }
   // Settings, sounds and station jobs of the Cube itself. Owner only, one at a time. They
   // never hold back Stop: a Stop ends the wait and drops a change that was not sent yet.
   if(['cube','cubeSet','cubeDo','cubeRenew','cubeZones','cubeZone'].includes(q.op)){
    if(!cubed||s.role!=='owner'||s.verify||!r.users.has(s))return send(403)
    const fields={cube:[],cubeSet:['key','value','was','confirm','pass'],cubeDo:['action','confirm','pass'],cubeRenew:['part','was','confirm','pass'],
     cubeZones:[],cubeZone:['act','kind','corners','line','id','was','view','confirm']}[q.op],reads=['cube','cubeZones'].includes(q.op)
    if(Object.keys(q).some(k=>!['op','binding',...fields].includes(k)))return send(400)
    if(!reads&&q.confirm!==true)return send(400,{error:'Confirm this change first.'})
    // Each answer carries one pass for one change. A request that arrives twice, or after a
    // lost answer, finds its pass used and sends nothing. Zones and schedules compare their
    // whole list instead.
    const passes=['cube','cubeSet','cubeDo','cubeRenew'].includes(q.op),pass=s.cubePass
    if(r.gate.pending||r.gate.cubeBusy)return send(409,{error:'Another request is running. Nothing was sent.',...(passes&&!reads&&{pass:q.pass})})
    if(passes&&!reads){
     s.cubePass=null
     if(!pass||pass.id!==q.pass||pass.robot!==r)return send(400,{error:'Read the settings again first. Nothing was sent.'})
    }
    let proof
    const next=()=>passes&&proof&&current()?{pass:(s.cubePass={id:crypto.randomUUID(),robot:r,proof}).id}:{}
    if(!limit(hash(reads?'cube-read':'cube-write',r.gate.id),reads?20:40))return send(429)
    const client=r.client,epoch=r.gate.epoch
    const current=()=>sessions.get(token)===s&&s.until>now()&&!res.destroyed&&r.client===client&&r.gate.epoch===epoch&&!retired&&!r.erasing
    const resting=async()=>{
     const state=await client.handle({op:'read'}).catch(()=>null)
     return state?.clean==='idle'&&state.dock==='charging'
    }
    r.gate.cubeBusy=true
    try{
     proof=reads?await readProof(r):passes?pass.proof:s.zoneProof
     const {beforeWrite,finish}=changeGuard(r,proof,current)
     const {cube}=client
     if(q.op==='cubeZones'||q.op==='cubeZone'){
      // The page names the floor it shows without learning the ID of the map.
      const mid=client.floor()?.active()
      const view=()=>hash('zone-map',r.id,mid,proof?.halted,proof?.ticket?.version)
      if(!reads&&(!proof||q.view!==view()))return send(400,{error:'The map changed. Read the zones again. Nothing was sent.'})
      const result=reads?await client.cubeZones.list():await client.cubeZones.change(q,{current,resting,beforeWrite})
      if(!reads&&result.result!=='unsure'&&result.result!=='both')proof=await finish()
      else if(!reads&&r.gate.motion)proof=null
      if(sessions.get(token)!==s||s.until<=now())return send(401)
      s.zoneProof=current()&&client.floor()?.active()===mid?proof:null
      return send(200,reads||r.gate.motion&&s.zoneProof?{...result,view:view()}:result)
     }
     const result=q.op==='cube'?{values:await cube.settings(),parts:(await cube.parts().catch(()=>[])).map(({raw,...part})=>part)}:
      q.op==='cubeSet'?await cube.change(q,{current,resting,beforeWrite}):
      q.op==='cubeDo'?await cube.job(q.action,{current,resting,beforeWrite}):await cube.renew(q.part,q.was,{current,beforeWrite})
     if(!reads){
      const unknown=result.sent&&(result.value===null||result.part===null)
      proof=unknown?null:await finish()
     }
     if(sessions.get(token)!==s||s.until<=now())return send(401)
     return send(200,{...result,...next()})
    }catch(e){
     // Refused before anything went out: the owner may press again. After a write without an
     // answer only a new reading gives another pass.
     return send(400,{error:e.userMessage||'No answer from your Cube. Check that it is online.',...(e.sent===false&&sessions.get(token)===s&&next())})
    }
    finally{r.gate.cubeBusy=false}
   }
   // Schedules that the Cube keeps and starts by itself. The page never sends a stored row or
   // an ID of its own: it names one entry of the list it was shown, and that list is used up.
   if(q.op==='cubeSchedule'){
    if(!cubed||s.role!=='owner'||s.verify||!r.users.has(s))return send(403)
    const shown=s.schedules,listing=q.do==='list'
    s.schedules=null
    const {op,binding,...change}=q
    if(listing&&Object.keys(change).length!==1)return send(400)
    if(!listing&&(!shown||shown.robot!==r||shown.client!==r.client||q.version!==shown.token))return send(400,{error:'This list is out of date. Read the schedules again.'})
    if(r.gate.pending||r.gate.cubeBusy)return send(409,{error:'Another request is running. Nothing was sent.'})
    if(!limit(hash(listing?'cube-read':'cube-write',r.gate.id),listing?20:40))return send(429)
    const client=r.client,epoch=r.gate.epoch,{direct}=client.cube
    const open=()=>sessions.get(token)===s&&s.until>now()&&!res.destroyed&&r.client===client&&!r.erasing
    // The real Cube reported that it knows schedules and had none, without a list. That is
    // enough to show an empty one. It is not enough to prove what a change did.
    const rows=async()=>{const {name,data}=schedules.read();return direct.plain(name,data)}
    const shape=got=>Array.isArray(got)?'list':String(got&&typeof got)
    const none=got=>got!==null&&typeof got==='object'&&!Array.isArray(got)&&!Object.keys(got).length
    const present=view=>{
     if(!view.version)return view
     s.schedules={token:crypto.randomUUID(),fingerprint:view.version,robot:r,client,shape:seen,proof}
     return {...view,version:s.schedules.token}
    }
    let seen,proof
    r.gate.cubeBusy=true
    try{
     proof=listing?await readProof(r):shown.proof
     const current=()=>open()&&r.gate.epoch===epoch&&!retired
     const guard=changeGuard(r,proof,current)
     const [first,map]=await Promise.all([rows(),direct.map()]),before=none(first)?[]:first
     seen=shape(first)
     if(!open())return send(401)
     if(listing)return send(200,present(schedules.list(before,map)))
     let command
     try{
      // An empty answer of another kind than the one on the page is no confirmation of it.
      if(none(first)&&seen!==shown.shape)throw Object.assign(Error(),{code:'STALE'})
      command=schedules.build(before,map,{...change,version:shown.fingerprint},schedules.newSid(Date.now(),crypto.randomInt(10)))}
     catch(e){
      if(e.code!=='STALE')throw e
      return send(200,present({...schedules.list(before,map),outcome:'stale'}))
     }
     try{await guard.beforeWrite()}catch{return send(400,{error:'Cancelled. Nothing was sent.'})}
     if(!current())return send(400,{error:'Cancelled. Nothing was sent.'})
     // A lost acknowledgement does not tell whether the Cube kept it. Only the next reading does.
     await direct.send(command.name,command.data).catch(()=>{})
     const after=await rows().catch(()=>null)
     const result=schedules.result(command,after,map,before)
     proof=result.outcome==='unknown'?null:await guard.finish()
     if(!open())return send(401)
     seen=shape(after)
     return send(200,proof?present(result):{outcome:'unknown'})
    }catch(e){return send(400,{error:e.code==='INVALID'?'Check the time, days and rooms. Nothing was sent.':e.code==='UNREADABLE'?'Sweep can’t read the schedules on this Cube. Nothing was changed.':'No answer from your Cube. Check that it is online.'})}
    finally{r.gate.cubeBusy=false}
   }
   if(q.op==='diagnostics'){
    if(!Number.isInteger(q.batch)||q.batch<0||q.batch>=12)return send(400)
    if(!limit(hash('checks',r.id),36))return send(429)
    const checked=await r.client.handle({op:'sensors',batch:q.batch})
    alerts?.parts(r,checked.rows)
    return send(200,checked)
   }
   if(q.op==='zonePlan'){
    if(!zones||s.guest||!r.users.has(s))return send(403)
    s.plan=null
    if(!limit(hash('plans',r.id),45))return send(429)
    const version=(await r.gate.motion?.observe())?.version
    const book=r.client.floor(),mid=book?.active(),floor=book?.snapshot(),map=r.client.coverage()?.snapshot()
    if(r.gate.pending||s.pending||s.hold||!mid||mid==='0'||!floor||!map||map.waiting||
       !Number.isSafeInteger(q.floorRevision)||q.floorRevision!==floor.revision||!Number.isSafeInteger(q.graph)||q.graph!==map.graph||
       Object.keys(q).some(k=>!['op','binding','corners','floorRevision','graph'].includes(k)))return send(400,{error:'Refresh the floor and draw the rectangle again.'})
    const {box,room}=require('./zone.cjs').hostedPlan(q.corners,floor)
    if(!map.rooms.some(item=>item.id===room.room)||!r.client.hasLiveOutline(room))return send(400,{error:'Wait for the Cube to confirm this room.'})
    const token=crypto.randomUUID()
    s.plan={version,action:'ZoneRun',token,box,mid,revision:floor.revision,ids:[room.room],outline:JSON.stringify(room.points),
     graph:q.graph,view:roomView(r.client),epoch:r.gate.epoch,robot:r,client:r.client,until:now()+60000}
    return send(200,{plan:token,box})
   }
   if(q.op==='route'){
    if(!limit(hash('plans',r.id),45))return send(429)
    s.plan=null
    try{
     const version=roomRuns&&!s.guest?(await r.gate.motion?.observe())?.version:undefined
     const route=r.client.coverage().route(q)
     // The room editor can retain old labels while a status check refreshes the
     // control ticket. Only a comparison of the displayed live floor can arm a run.
     const book=r.client.floor(),mid=book?.active()
     const current=mid&&mid!=='0'&&Number.isInteger(q.floorRevision)&&q.floorRevision===book.snapshot()?.revision
     if(current&&roomRuns&&remote&&!s.guest&&!r.gate.pending&&!s.pending&&!s.hold&&Number.isInteger(q.graph)&&!q.avoid?.length){
      const token=crypto.randomUUID()
      s.plan={version,action:'RoomRun',token,ids:[...route.ids],graph:q.graph,view:roomView(r.client),epoch:r.gate.epoch,robot:r,client:r.client,until:now()+60000}
      s.plan.roomProfiles=r.client.coverage().profiles(s.plan.ids)
      return send(200,{...route,plan:token,roomProfiles:s.plan.roomProfiles})
     }
     return send(200,route)
    }catch(e){return send(400,{error:e.userMessage||'Check the selected rooms and their connections, then try again.'})}
   }
   if(q.op==='replay'){
    // Exact positions leave only when a replay is opened, and only of the active floor.
    if(!Number.isSafeInteger(q.run))return send(400)
    if(!limit(hash('replays',r.id),60))return send(429)
    const replay=r.client.coverage()?.replay(r.client.floor()?.active(),q.run)
    return replay?send(200,{replay}):send(404,{error:'This replay is no longer available.'})
   }
   if(q.op==='edit'){
    // This browser's only copy may be of another floor. Leave it alone, and allow
    // edits here once this floor has its own confirmed cloud row to hold them.
    const mid=r.client.floor()?.active(),other=!!(s.pending&&mid&&s.pending.mid!==mid&&r.cloud?.saved&&r.cloud.mid===mid)
    if(!settle(s)&&!other)return send(400,{error:'Saved map differs. This browser copy is protected.'})
    // A tab from before several areas existed shows such a room as one and would save it
    // as one. Only a page that knows areas may replace them. A reset is always a choice.
    if(r.client.floor()?.snapshot()?.edits[q.room]?.cuts&&q.areas!==true&&q.cuts===undefined&&q.reset!==true)return send(409)
    try{
     const floor=r.client.floor().edit(q),backup=other?{held:true}:r.archive()
     const cloud=await syncCloud(r,true)
     if(s.closed)return send(401)
     if(r.erasing)return send(409)
     return send(200,{floor,backup,cloud})
    }catch{return send(409)}
   }
   return send(400)
  }catch(e){return send(400,{error:e.userMessage||'Could not complete the request. Check your Yeedi account and region.'})}
  finally{if(locked)s.lock=false}
 })
 // The host replaces this server. The new one may already take a Stop that this one never
 // sees, so a start, a dock or a move that is still being checked here must not go out.
 server.retire=()=>{retired=true}
 // Before a deploy or an idle stop wipes the disk. Never rejects, bounded by the archive timeout.
 server.sync=()=>Promise.all([resend(),...[...gates.values()].map(g=>g.motion?.flush()),alerts?.sync([...active.values()]),...[...active.values()].map(r=>{
  r.client.floor()?.finishHistory()
  return syncCloud(r,true,true)
 })])
 server.on('close',()=>{stopping=true;clearInterval(timer);for(const s of sessions.values())forget(s)})
 return server
}
// Off by default. The second switch allows one extra read after a fault or a cleaning.
const switched=env=>env.SWEEP_NOTICES==='1'?{extraReads:env.SWEEP_NOTICE_READS==='1'}:null
module.exports={create,switched}
if(require.main===module){
 trustedCA(process.env.SWEEP_MQTT_CA)
 const {SWEEP_HOST:host,SWEEP_KEY:secret}=process.env
 if(!/^[0-9a-f]{64}$/.test(secret||'')||!host)throw Error('Missing host or key')
 create({supportEmail:process.env.SWEEP_SUPPORT_EMAIL,archive:require('./cloud-store.cjs').storage(process.env),origin:'https://'+host,key:Buffer.from(secret,'hex'),dir:'/var/lib/sweep',notices:switched(process.env)}).listen(46175,'127.0.0.1')
}
