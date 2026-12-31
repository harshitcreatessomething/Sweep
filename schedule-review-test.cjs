'use strict'
// Codex's independent review of the schedules, S1 to S12. Fifteen of these failed at 093ab6c.
// All network requests use the synthetic map-mock transport or loopback. The stop time is
// read from the record of the Cube, and the rules get a complete plan. The rest is unchanged.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {cloud,wait}=require('./archive-fixture.cjs')
const {home,due,zone,minute,hour,day,planId,credIds}=require('./schedule-fixture.cjs')
const attempts=()=>cloud.sent.filter(s=>s==='clean_V2').length
const pause=async()=>wait(350)
async function interrupt(w,action,phone,other){
 if(action==='Stop'){
  assert.equal((await phone.call(other,{op:'control',action:'Stop'})).ack,true)
  // The app replies before the hold is persisted. Do not race that write.
  for(let i=0;i<200&&!w.cube()?.stopAt;i++)await wait(5)
  assert.equal(w.cube().stopAt,w.at)
 }else if(action==='logout'){
  const out=await phone.raw(other,{op:'logout'})
  assert.equal(out.status,200);assert.notEqual(out.body.schedules,'pending');assert.equal(w.creds(),0)
 }else if(action==='settings'){
  const settings=await w.ask(phone,other,{do:'settings',pause:'2026-12-25'})
  assert.equal(settings.status,200);assert.equal(w.plan().pause,'2026-12-25')
 }else{
  assert.equal((await w.ask(phone,other,{do:'off'})).status,200);assert.equal(w.creds(),0)
 }
}
for(const action of ['Stop','off','logout','settings','same-process Stop']){
 test('S1 '+action+' before the final floor response must block dispatch',async t=>{
  const w=await home(t),proc=await w.server(),b=await w.open(proc)
  await w.add(b,proc)
  const other=action==='same-process Stop'?proc:await w.server()
  const phone=other===proc?b:await w.open(other)
  const release=Promise.withResolvers(),real=global.fetch
  let armed=false,held=false
  global.fetch=async(url,o)=>{
   const {cmdName}=JSON.parse(o.body)
   if(cmdName==='getMapSet_V2')armed=true
   if(armed&&cmdName==='getMapInfo_V2'&&w.plan().items[0].run&&cloud.sent.at(-1)!=='getMapSet_V2'){
    held=true;await release.promise
   }
   return real(url,o)
  }
  try{
   w.at=due;assert.equal((await w.wake(proc)).status,202)
   for(let i=0;i<200&&!held;i++)await wait(5)
   assert.ok(held,'Could not intercept the final floor read')
   // Give any concurrent archive write time to finish. If the write was moved
   // after the floor read, this still checks that the later write cancels.
   for(let i=0;i<30&&w.plan().items[0].run?.phase!=='sending';i++)await wait(5)
   w.at+=200
   assert.equal(w.starts().length,0)
   await interrupt(w,other===proc?'Stop':action,phone,other)
   assert.equal(w.starts().length,0)
  }finally{release.resolve();global.fetch=real}
  await pause()
  assert.equal(w.starts().length,0,'Received '+w.sent.map(x=>x.act).join(', '))
 })
}
test('S2 operator disables room runs between save and scheduled start',async t=>{
 const w=await home(t);await w.asleep({rooms:['1']})
 const proc=await w.server({roomRuns:false})
 w.at=due;assert.equal((await w.wake(proc)).status,202);await pause()
 assert.equal(w.starts().length,0)
})
test('S3 manual Start on B has no confirmation two seconds before A wakes',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc),other=await w.server(),phone=await w.open(other)
 await w.add(b,proc)
 w.at=due-2000
 cloud.silent.add('clean_V2')
 const r=await phone.call(other,{op:'control',action:'Start',ticket:(await phone.read(other)).ticket})
 assert.match(r.error,/No confirmation/);assert.equal(attempts(),1)
 w.at=due;assert.equal((await w.wake(proc)).status,202);await pause()
 assert.equal(attempts(),1)
})
test('S4 deleting first schedule must preserve spacing before second start',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 const r=await w.add(b,proc);await w.add(b,proc,{time:'10:01'})
 cloud.silent.add('clean_V2')
 w.at=due;await w.wake(proc);assert.equal((await w.settled()).kind,'unclear')
 assert.equal(attempts(),1)
 w.at+=5000
 assert.equal((await w.ask(b,proc,{do:'remove',id:r.items[0].id})).status,200)
 w.at=due+minute;assert.equal((await w.wake(proc)).status,202);await pause()
 assert.equal(attempts(),1)
})
test('S5 interrupted first save must leave no stored sign-in after restart with schedules off',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 w.net.gate=body=>{if(body.op==='save'&&body.id===planId)throw Error('offline')}
 const r=await w.ask(b,proc,{do:'save',days:[1],time:'10:00',rooms:null,store:true})
 assert.ok(r.status>=400);assert.equal(w.plan(),undefined)
 w.net.gate=null;await proc.stop()
 const next=await w.server({schedules:false})
 await next.server.dropSchedules()
 for(let i=0;i<3;i++){next.tick();await wait(20)}
 assert.equal(w.creds(),0)
})
test('S6 Stop before first schedule should preserve the six-hour hold',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 w.at=due-2*minute
 await interrupt(w,'Stop',b,proc)
 w.at=due-minute;await w.add(b,proc)
 w.at=due;assert.equal((await w.wake(proc)).status,202);await pause()
 assert.equal(w.starts().length,0)
})
test('S7 consent expires while checking the floor',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 w.at=due-30*day+1000;await w.add(b,proc);await proc.stop()
 assert.equal(w.plan().items[0].cred.until,due+1000)
 const p=await w.server(),real=global.fetch
 global.fetch=async(url,o)=>{
  if(JSON.parse(o.body).cmdName==='getMapSet_V2')w.at=due+1500
  return real(url,o)
 }
 try{
  w.at=due;assert.equal((await w.wake(p)).status,202);await pause()
  assert.equal(w.at,due+1500)
  assert.equal(w.starts().length,0)
 }finally{global.fetch=real}
})
for(const action of ['Stop','off','logout'])test('S8 first save races '+action+' on another server',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc),other=await w.server(),phone=await w.open(other)
 let seen=false
 const waiting=Promise.withResolvers(),release=Promise.withResolvers()
 w.net.gate=async body=>{
  if(body.op!=='save'||!credIds.includes(body.id)||seen)return
  seen=true;waiting.resolve();await release.promise
 }
 const first=w.ask(b,proc,{do:'save',days:[0,1,2,3,4,5,6],time:'10:00',rooms:null,store:true})
 try{
  await Promise.race([waiting.promise,wait(1200)])
  assert.ok(seen,'Could not intercept first sign-in save')
  await interrupt(w,action,phone,other)
 }finally{release.resolve();w.net.gate=null}
 await first
 w.at=due;assert.equal((await w.wake(proc)).status,202);await pause()
 assert.equal(w.starts().length,0)
 if(action!=='Stop')assert.equal(w.creds(),0)
})
test('S9 control case, a changed room must block a scheduled room start',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc,{rooms:['1']})
 cloud.data.getMapSet_V2.subsets[0][5]=120
 w.at=due;await w.wake(proc)
 assert.equal((await w.settled()).kind,'skipped')
 assert.equal(w.starts().length,0)
})
for(const [label,delta] of [['rewind',-minute],['beyond late window',11*minute]])test('S10 '+label+' during checks',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc);await proc.stop()
 const p=await w.server(),real=global.fetch
 global.fetch=async(url,o)=>{
  if(JSON.parse(o.body).cmdName==='getMapSet_V2')w.at=due+delta
  return real(url,o)
 }
 try{
  w.at=due;assert.equal((await w.wake(p)).status,202)
  const result=await w.settled()
  assert.equal(w.at,due+delta)
  assert.equal(w.starts().length,0);assert.equal(result.kind,'skipped')
 }finally{global.fetch=real}
})
test('S11 preview must omit a time exactly at consent expiry',()=>{
 const {next,settle,blank}=require('./schedule.cjs')
 const item={days:[3],time:'10:00',since:due-hour,cred:{n:0,until:due}}
 const plan={...blank('review'),zone,items:[item]}
 assert.equal(settle(plan,due,'review').job,null)
 assert.equal(next(plan,item,due-1000),null)
})
test('S12 preview must match the last allowed millisecond of grace',()=>{
 const {next,settle,blank,grace}=require('./schedule.cjs')
 const item={days:[0,1,2,3,4,5,6],time:'10:00',since:due-hour,cred:{n:0,until:due+3*day}}
 const plan={...blank('review'),zone,items:[item]}
 assert.equal(settle(plan,due+grace,'review').job.run.slot,due)
 assert.equal(next(plan,item,due+grace),due)
})
