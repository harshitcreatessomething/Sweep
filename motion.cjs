'use strict'
// Every server for this origin and physical Cube uses one archive row. Its
// random version is a fence: a ticket never learns a replacement version.
// No login, account, room, position or device identifier is in the value.
const {randomUUID}=require('node:crypto')
const cancelled='Command cancelled. Check robot status.'
function refuse(motion){
 const userMessage=motion==='busy'?'Wait for the last command to finish.':cancelled
 throw Object.assign(Error(userMessage),{userMessage,motion})
}
function motionGuard(archive,boxes,id,now){
 let known,loaded=-Infinity,pending=null
 const recent=row=>row?.until>now()
 const reason=row=>row?.kind==='stop'?'stop':row?.kind==='pause'?'pause':row?'busy':undefined
 async function read(){
  const row=await archive.get(id)
  if(!row)return {version:null}
  const data=boxes.open(id,row.value)
  if(!data||data.version!==row.version||!Number.isSafeInteger(data.until)||
     !['start','dock','move','stop','pause','erase','change'].includes(data.kind))throw Error('Invalid motion record')
  return data
 }
 const write=(row,expected)=>archive.put(id,boxes.seal(id,row),expected,row.version)
 function remember(row){known=row;loaded=now()}
 // A cached version can only cause a refusal. A stale write never wins.
 async function observe(fresh=false){
  if(!archive||pending)return
  if(!fresh&&known&&now()>=loaded&&now()-loaded<15000)return known
  try{
   const row=await read()
   if(!pending){remember(row);return row}
  }catch{known=undefined}
 }
 // This runs only after the interrupt is already on the wire. A conflict
 // retries the cancellation write, never a physical command. Superseded
 // attempts cannot clear a newer pending cancellation.
 function cancel(action){
  const state=pending={saved:false,late:false}
  const kind=action==='Stop'||action==='StopAll'?'stop':'pause'
  async function persist(){
   if(!archive)return
   let previous=known
   known=undefined
   for(let i=0;i<4&&pending===state;i++){
    // A Stop changes the version but cannot recall a command already in
    // flight. A later Stop or a delayed retry must preserve its deadline.
    const until=recent(previous)?previous.until:0
    if(until&&previous.kind!=='erase')state.late=true
    const row={version:randomUUID(),kind,until}
    if(await write(row,previous?.version??null)){
     if(pending===state){remember(row);state.saved=true;pending=null}
     return
    }
    previous=await read()
   }
  }
  state.flush=()=>{
   if(!state.work)state.work=persist().catch(()=>{}).finally(()=>{state.work=null})
   return state.work
  }
  void state.flush()
  return state
 }
 // Removing the last signed-in owner also removes their Stop. Take the
 // same slot as motion before marking this account deleted. A racing
 // reservation wins or loses outright. An interrupt can always supersede it.
 async function reserveErase(){
  const previous=await read()
  if(recent(previous))return false
  const row={version:randomUUID(),kind:'erase',until:now()+30000}
  if(!await write(row,previous.version))return false
  remember(row)
  return true
 }
 // A panel gets the version seen on its read, never a replacement at
 // submit time. A move may need a second write. Renew only the first
 // write's own slot, never the version left behind by an interrupt.
 function changes(ticket){
  let held=null
  return {
   async beforeWrite(authorized){
    if(!archive||pending||!ticket||!held&&recent(ticket))refuse()
    const started=now(),row={version:randomUUID(),kind:'change',until:started+11000}
    known=undefined
    if(!await write(row,(held||ticket).version))refuse()
    held=row
    if(!await authorized())refuse()
    const live=await observe(true),elapsed=now()-started
    // Four seconds for checks, then at least the transport timeout (6.5s).
    if(pending||live?.version!==row.version||elapsed<0||elapsed>4000)refuse()
   },
   async finish(){
    if(!held)return ticket
    // Release only after a definitive reply. Lost replies retain the
    // deadline. A delayed release can never clear a newer Stop.
    const done={version:randomUUID(),kind:'change',until:0}
    if(!pending&&await write(done,held.version).catch(()=>false)){
     if(known?.version===held.version)remember(done)
     return done
    }
   }
  }
 }
 async function reserve(ticket,action){
  if(!archive||!ticket||pending)refuse()
  if(recent(ticket))refuse('busy')
  const kind=action==='Dock'?'dock':['Forward','Back','Left','Right'].includes(action)?'move':'start'
  // Allow for the final status deadline until we know the dispatch time.
  const row={version:randomUUID(),kind,until:now()+(kind==='start'?29000:11000)}
  known=undefined
  let accepted
  try{accepted=await write(row,ticket.version)}catch{refuse()}
  if(!accepted){
   const current=await observe(true)
   refuse(reason(current))
  }
  return {
   async verify(){
    // The save can succeed *before* another server records Stop and its
    // response can arrive *after*. Re-read before admitting this send.
    const live=await observe(true)
    if(live?.version!==row.version)refuse(reason(live))
   },
   // A drive or dock can still be in flight for 6.5 s. Shorten its
   // reservation only after the transport confirms it, never on timeout.
   sent(at,confirmed=false){
    if(kind!=='start'&&!confirmed)return
    // Narrow the conservative hold to the actual dispatch. If Stop or a
    // later command won in the meantime this write cannot overwrite it.
    const exact={...row,version:randomUUID(),until:at+(kind==='start'?25000:700)}
    void Promise.resolve().then(()=>write(exact,row.version)).then(ok=>{
     if(ok&&known?.version===row.version)remember(exact)
    }).catch(()=>{})
   }
  }
 }
 return {observe,cancel,reserve,reserveErase,changes,flush:()=>pending?.flush(),blocked:()=>!!pending,
  // A confirmed account erasure removes the last local user of this Cube.
  // Do not recreate an absent row with an old queued cancellation.
  forget:()=>{pending=null;known=undefined}}
}
module.exports={motionGuard}
