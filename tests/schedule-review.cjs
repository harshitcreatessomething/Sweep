'use strict'
// Second review of draft #55 at 270f467e94e0255672badea8c42d6f07847e1fe7.
// Run with Node 24 from the root of that checkout after npm ci --ignore-scripts.
// node --test tests/schedule-review.cjs
// Uses only the project's fake Cube, two loopback servers and local SQLite.
// Tests assert the desired outcome. An assertion failure identifies a regression.
// R1, R4, R7, M1 and M2 concern Stop. R3 checks Off and logout.
// R2, R2b and R5 cover sign-in storage. T1–T4 check spacing between attempts.
// Each test has a fresh home. Never run the tests concurrently within one process.
const assert=require('node:assert/strict')
const {test}=require('node:test')
const {home,due,minute,day,planId,credIds}=require('../schedule-fixture.cjs')
const {cloud,wait,hash}=require('../archive-fixture.cjs')
const save={do:'save',days:[0,1,2,3,4,5,6],time:'10:00',rooms:null,store:true}
const attempts=()=>cloud.sent.filter(name=>name==='clean_V2').length
const actions=w=>w.sent.map(s=>s.act).join(', ')
const planSave=q=>q.op==='save'&&q.id===planId
const erasing=q=>q.op==='erase'&&q.ids.includes(credIds[0])
const sending=w=>w.plan()?.items.some(x=>x.run?.phase==='sending')
async function pair(w){
 const a=await w.server(),ba=await w.open(a),b=await w.server(),bb=await w.open(b)
 return {a,b,ba,bb}
}
async function stop(w,b,p){
 const result=await b.call(p,{op:'control',action:'Stop'})
 assert.equal(result.ack,true)
 assert.equal(result.hold,undefined)
 assert.equal(w.cube().stopAt,w.at)
}
async function wake(w,p,at=due){
 w.at=at
 assert.equal((await w.wake(p)).status,202)
}
// Pause one operation. The before-write case stops at the in-memory archive.
// The reply case must be installed before boot, when the archive captures send.
function barrier(){
 const seen=Promise.withResolvers(),resume=Promise.withResolvers()
 return {
  async pause(){seen.resolve();await resume.promise},
  async during(fn){
   let timeout
   try{
    await Promise.race([seen.promise,new Promise((_,reject)=>{
     timeout=setTimeout(()=>reject(Error('Fixture missed the archive operation')),3500)
    })])
    await fn()
   }finally{clearTimeout(timeout);resume.resolve()}
  }
 }
}
function before(w,match){
 const gate=barrier()
 w.net.gate=async q=>{
  if(!match(q))return
  w.net.gate=null
  await gate.pause()
 }
 return gate
}
function afterWrite(w,match=sending){
 const gate=barrier(),send=w.net.send
 let seen=false
 w.net.send=async(url,o)=>{
  const reply=await send(url,o)
  if(!seen&&planSave(JSON.parse(o.body))&&match(w)){
   seen=true
   await gate.pause()
  }
  return reply
 }
 return gate
}
for(const race of [true,false])test(race?'R1 delayed release cannot lift a newer Stop':'R6 control, release finishes before next Stop',async t=>{
 const w=await home(t),{a,ba,b,bb}=await pair(w)
 await w.add(ba,a)
 w.at=due-minute
 await stop(w,ba,a)
 await wait(40)
 w.at+=1000
 const newer=async()=>{w.at+=1000;await stop(w,bb,b)}
 if(race){
  const gate=before(w,planSave),request=w.ask(ba,a,{do:'release'})
  await gate.during(newer)
  await request
 }else{
  assert.equal((await w.ask(ba,a,{do:'release'})).status,200)
  await newer()
 }
 await wake(w,a)
 await w.settled()
 assert.equal(w.starts().length,0,'Newer Stop should hold for six hours. Received '+actions(w))
})
for(const [name,op] of [['R2','off'],['R2b','pauseItem'],['R5','save']])test(name+' delayed '+op+' must preserve a newer confirmed sign-in',async t=>{
 const w=await home(t),{a,ba,b,bb}=await pair(w)
 const first=op==='save'?null:await w.add(ba,a,{time:op==='off'?'10:00':'11:00'})
 const id=first?.items[0].id
 w.at+=1000
 const gate=before(w,erasing)
 const pending=w.ask(ba,a,op==='save'?{...save,time:'11:00'}:op==='off'?{do:op}:{do:op,id})
 await gate.during(async()=>{
  w.at+=1000
  const newer=op==='off'?await w.ask(bb,b,{do:'on',id,store:true}):await w.add(bb,b)
  assert.equal(newer.status,200)
  assert.equal(w.creds(),1)
 })
 await pending
 const i=w.plan().items.findIndex(x=>x.time==='10:00')
 assert.ok(i>=0&&w.plan().items[i].cred,'A confirmed schedule should still be on')
 await wake(w,a)
 const last=await w.settled(i)
 assert.equal(w.starts().length,1,'Newer schedule was shown as on. Result: '+last.text)
})
for(const action of ['off','logout'])test('R3 a save already received must respect a later '+action,async t=>{
 const w=await home(t),{a,ba,b,bb}=await pair(w)
 await w.add(bb,b,{time:'11:00'})
 const gate=before(w,q=>q.op==='read'&&q.id===planId),pending=w.ask(ba,a,save)
 await gate.during(async()=>{
  w.at+=1000
  const result=action==='off'?await w.ask(bb,b,{do:'off'}):await bb.call(b,{op:'logout'})
  assert.equal(result.status,200)
  assert.equal(w.creds(),0)
 })
 const reply=await pending
 await wake(w,a)
 if(w.plan().items.some(x=>x.time==='10:00'&&x.cred))await w.settled(w.plan().items.findIndex(x=>x.time==='10:00'))
 assert.deepEqual([w.creds(),w.starts().length],[0,0],'Pending save returned '+reply.status+' after '+action+' and received '+actions(w))
})
test('R4 Off must preserve a warning for a scheduled start still in transit at Stop',async t=>{
 const w=await home(t)
 await w.asleep()
 const gate=afterWrite(w),a=await w.server(),b=await w.server(),bb=await w.open(b)
 await wake(w,a)
 await gate.during(async()=>{
  w.at+=100
  assert.equal((await w.ask(bb,b,{do:'off'})).status,200)
  w.at+=100
  await stop(w,bb,b)
  assert.equal(w.starts().length,0)
 })
 await wait(350)
 if(w.starts().length)assert.equal((await bb.read(b)).late,'Start','Missing warning after '+actions(w))
})
test('R7 a failed marker read must not remove the plan or the Stop hold',async t=>{
 const w=await home(t),{a,ba,b,bb}=await pair(w)
 await w.add(bb,b,{time:'11:00'})
 w.at=due-minute
 await stop(w,bb,b)
 await wait(40)
 w.at+=1000
 const marker=hash('erased-v1','ca','fake')
 let outage=false
 w.net.gate=q=>{
  if(q.op==='read'&&q.id===marker){outage=true;w.net.gate=null;throw Error('One read unavailable')}
 }
 const reply=await w.ask(ba,a,{...save,time:'12:00'})
 assert.ok(outage)
 const previousPreserved=!!w.plan()?.items.some(x=>x.time==='11:00')
 w.at+=1000
 await w.add(bb,b)
 await wake(w,b)
 await w.settled(w.plan().items.findIndex(x=>x.time==='10:00'))
 assert.deepEqual([previousPreserved,w.starts().length],[true,0],'No deletion requested. Response: '+reply.error+'. Received '+actions(w))
})
for(const beforeCommit of [true,false])test(beforeCommit?'M1 Stop before manual Start write cancels it':'M2 Stop after manual Start write warns if it may still dispatch',async t=>{
 const w=await home(t)
 const reply=beforeCommit?null:afterWrite(w,w=>w.cube()?.attempt?.by==='hand')
 const {a,b,ba,bb}=await pair(w)
 await w.add(ba,a)
 const ticket=(await ba.read(a)).ticket
 const gate=reply||before(w,planSave)
 const pending=ba.call(a,{op:'control',action:'Start',ticket})
 await gate.during(async()=>{
  w.at+=100
  await stop(w,bb,b)
  assert.equal(w.starts().length,0)
 })
 await pending
 if(beforeCommit)assert.equal(w.starts().length,0,'Manual start overtook an acknowledged Stop: '+actions(w))
 else if(w.starts().length)assert.equal((await bb.read(b)).late,'Start','Missing warning after '+actions(w))
})
for(const action of ['Start','Pause'])test((action==='Start'?'T1':'T2')+' scheduled spacing survives a subsequent '+action,async t=>{
 const w=await home(t),a=await w.server(),ba=await w.open(a)
 await w.add(ba,a)
 await w.add(ba,a,{time:'10:01'})
 cloud.silent.add('clean_V2')
 await wake(w,a)
 assert.equal((await w.settled()).kind,'unclear')
 assert.equal(attempts(),1)
 w.at+=30000
 if(action==='Pause')cloud.silent.delete('clean_V2')
 const r=await ba.call(a,{op:'control',action,ticket:(await ba.read(a)).ticket})
 if(action==='Start')assert.match(r.error,/No confirmation/)
 else assert.equal(r.ack,true)
 assert.equal(attempts(),2)
 await wait(40)
 await a.stop()
 const b=await w.server()
 await wake(w,b,due+minute)
 const result=await w.settled(1)
 assert.equal(attempts(),2,'Second schedule ran a minute after the first. '+result.text)
})
test('T3 ten minutes must elapse between scheduled dispatches',async t=>{
 const w=await home(t),gate=afterWrite(w),a=await w.server(),ba=await w.open(a)
 await w.add(ba,a)
 await w.add(ba,a,{time:'10:10'})
 cloud.silent.add('clean_V2')
 await wake(w,a)
 await gate.during(()=>{w.at+=1900})
 assert.equal((await w.settled()).kind,'unclear')
 assert.equal(attempts(),1)
 await wake(w,a,due+10*minute)
 await w.settled(1)
 assert.equal(attempts(),1,'Only 598.1 seconds elapsed between dispatches')
})
test('T4 manual attempt protects all servers for 25 seconds from dispatch',async t=>{
 const w=await home(t),gate=afterWrite(w,w=>w.cube()?.attempt?.by==='hand')
 const a=await w.server(),b=await w.server(),ba=await w.open(a)
 await w.add(ba,a)
 cloud.silent.add('clean_V2')
 w.at=due-25000
 const pending=ba.call(a,{op:'control',action:'Start',ticket:(await ba.read(a)).ticket})
 await gate.during(()=>{w.at+=2000})
 assert.match((await pending).error,/No confirmation/)
 assert.equal(attempts(),1)
 await wake(w,b)
 await w.settled()
 assert.equal(attempts(),1,'Only 23 seconds elapsed since manual dispatch')
})
for(const bound of ['expiry','grace'])for(const delta of [-1,0,1])test('Control: '+bound+' '+delta+' ms at dispatch',async t=>{
 const w=await home(t),expiry=bound==='expiry'
 if(expiry)w.at=due-30*day+1000
 await w.asleep()
 const gate=afterWrite(w),p=await w.server()
 await wake(w,p,expiry?due:due+10*minute-1000)
 await gate.during(()=>{w.at+=1000+delta})
 const allowed=expiry?delta<0:delta<=0
 assert.equal((await w.settled()).kind,allowed?'started':'skipped')
 assert.equal(w.starts().length,Number(allowed))
})
test('Control: 40 duplicate wakes, restart and clock rewind produce one attempt',async t=>{
 const w=await home(t)
 await w.asleep()
 const a=await w.server(),b=await w.server()
 cloud.silent.add('clean_V2')
 await Promise.all(Array.from({length:20},(_,i)=>wake(w,i%2?a:b)))
 assert.equal((await w.settled()).kind,'unclear')
 await a.stop()
 await b.stop()
 const c=await w.server()
 await wake(w,c,due-minute)
 await wait(60)
 await Promise.all(Array.from({length:20},()=>wake(w,c,due+30000)))
 await wait(150)
 assert.equal(attempts(),1)
})
