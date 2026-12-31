'use strict'
// Schedules from the browser request to the simulated robot: the real hosted.cjs, edge,
// archive client and Worker with SQLite. Synthetic account, rooms and Cube only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto')
const fixture=require('./archive-fixture.cjs'),{cloud,square,d1,browser,hash,host,wait,key,boxes}=fixture
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('./hosted.cjs')
const minute=60000,hour=60*minute,day=24*hour,zone='America/Toronto'
const due=Date.parse('2026-12-23T15:00Z') // Wednesday, 10:00 in Toronto.
const wakeToken='c'.repeat(64)
const rows=[['1','Kitchen',0,'2',0,0,0],['2','Den',0,'1',0,300,0]]
const planId=hash('schedule-v1'),credIds=Array.from({length:10},(_,n)=>hash('schedule-sign-in-v1',n))
// One synthetic home. Every process shares the clock, the archive and the one Cube.
async function home(t,{options={},rooms=rows}={}){
 cloud.reset()
 const net=await d1(t),world={net,sent:[],at:due-hour,starts:()=>world.sent.filter(x=>x.act==='start')}
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:structuredClone(rooms)}
 cloud.data.clean_V2=body=>{
  world.sent.push(body)
  const going=body.act==='start'
  cloud.data.getCleanInfo_V2=going?{state:'clean',cleanState:{content:body.content}}:{state:'idle'}
  cloud.data.getChargeState={isCharging:going?0:1}
  return {}
 }
 world.server=(extra={})=>fixture.boot(t,net.archive(),{now:()=>world.at,app:o=>create({...o,testEmail:'owner@example.invalid',guests:['guest@example.invalid'],
  enableRemote:true,roomRuns:true,schedules:true,wakeToken,scheduleTiming:{watch:[0,0],patience:5},...options,...extra})})
 world.open=async(proc,b=browser(),remember=false)=>{
  await b.open(proc,remember);proc.draw([square('1'),square('2',2000)]);
  for(let i=0;i<50&&!(await b.read(proc)).coverage?.rooms?.length;i++){b.since=undefined;await wait(10)}
  return b
 }
 world.ask=(b,proc,q)=>b.call(proc,{op:'schedule',zone,...q})
 world.add=async(b,proc,q={})=>{
  const r=await world.ask(b,proc,{do:'save',days:[0,1,2,3,4,5,6],time:'10:00',rooms:null,due:false,store:true,...q})
  assert.equal(r.status,200,JSON.stringify(r));return r
 }
 world.wake=(proc,token=wakeToken,name=host)=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:proc.port,path:'/wake',method:'POST',agent:false,headers:{host:name,'x-forwarded-proto':'https',authorization:'Bearer '+token}},res=>{
   let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,text}))
  });req.on('error',reject);req.end()
 })
 world.plan=()=>{const row=net.rows().find(r=>r.id===planId);return row&&boxes.open(planId,row.value)}
 world.creds=()=>net.rows().filter(r=>credIds.includes(r.id)).length
 world.alarm=()=>net.db.prepare('SELECT at FROM sweep_wake').all().map(r=>r.at)
 // Until the claim of every due time has a result.
 world.settled=async(n=0)=>{
  for(let i=0;i<400;i++){const item=world.plan()?.items[n];if(item&&!item.run&&item.last)return item.last;await wait(10)}
  assert.fail('No result '+JSON.stringify(world.plan()?.items))
 }
 // A home whose browser has gone and whose server has gone to sleep.
 world.asleep=async(q={})=>{
  const proc=await world.server(),b=await world.open(proc),r=await world.add(b,proc,q)
  await proc.stop();return {b,r}
 }
 t.after(()=>cloud.reset())
 return world
}
test('a sleeping server wakes, checks and starts the whole home once, without a browser',async t=>{
 const w=await home(t),{r}=await w.asleep()
 assert.equal(r.items[0].next,due);assert.equal(r.wake,true);assert.deepEqual(w.alarm(),[due/1000])
 w.at=due-3*minute
 const proc=await w.server()
 assert.deepEqual(await w.wake(proc),{status:202,text:'{}'});await wait(80)
 assert.deepEqual(w.starts(),[]) // Awake, but not a minute early.
 w.at=due;await w.wake(proc)
 const last=await w.settled()
 assert.equal(last.kind,'started',JSON.stringify(last))
 assert.deepEqual(w.starts().map(({act,content})=>({act,type:content.type})),[{act:'start',type:'auto'}])
 assert.deepEqual(w.alarm(),[(due+day)/1000])
 // Nothing stays signed in on the server after the report.
 await wait(60);cloud.sent.length=0;proc.tick();await wait(60)
 assert.deepEqual(cloud.sent,[]);assert.equal(w.starts().length,1)
})
test('chosen rooms start as one room job in the stored order',async t=>{
 const w=await home(t);await w.asleep({rooms:['2','1']})
 w.at=due;const proc=await w.server();await w.wake(proc)
 assert.equal((await w.settled()).kind,'started')
 assert.deepEqual(w.starts().map(x=>x.content),[{type:'spotArea',value:'2,1'}])
})
test('two servers, a double cron, the minute timer and a clock set back send one start',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due+minute
 const servers=await Promise.all([w.server(),w.server(),w.server()])
 await Promise.all([...servers,...servers].map(proc=>w.wake(proc)))
 for(const proc of servers)proc.tick()
 assert.equal((await w.settled()).kind,'started')
 // The Cube is home again. Everything asks once more, also with an older clock.
 cloud.data.getCleanInfo_V2={state:'idle'};cloud.data.getChargeState={isCharging:1}
 for(const t of [due+2*minute,due-minute,due,due+9*minute,due+hour]){
  w.at=t
  for(const proc of servers){await w.wake(proc);proc.tick()}
  await wait(40)
 }
 assert.equal(w.starts().length,1)
})
test('two servers that read the same plan cannot both claim it',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due
 const servers=[await w.server(),await w.server()],both=Promise.withResolvers()
 let waiting=0
 // Neither claim is written before both servers have decided to start.
 w.net.gate=async body=>{if(body.op==='save'&&body.id===planId&&waiting<2){if(++waiting===2)both.resolve();await both.promise}}
 await Promise.all(servers.map(proc=>w.wake(proc)))
 await both.promise;assert.equal((await w.settled()).kind,'started');await wait(80)
 assert.equal(waiting,2);assert.equal(w.starts().length,1)
 // The loser stops right there. It does not even open the stored sign-in.
 assert.equal(w.net.log.filter(x=>x.op==='read'&&credIds.includes(JSON.parse(x.body).id)).length,1)
})
test('a claim write with a lost reply still starts once',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due;const proc=await w.server()
 let lost=0
 const real=w.net.send
 // The write arrives, the reply does not.
 w.net.gate=body=>{if(body.op==='save'&&body.id===planId&&!lost++)return (w.net.gate=null,real('https://mock.example.workers.dev/v1/floor',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+'f'.repeat(64)},body:JSON.stringify(body)}).then(()=>{throw Error('reply lost')}))}
 await w.wake(proc)
 assert.equal((await w.settled()).kind,'started');assert.equal(lost,1);assert.equal(w.starts().length,1)
})
test('a restart in the middle never sends again',async t=>{
 for(const [phase,kind] of [['checking','skipped'],['sending','unclear']]){
  const w=await home(t);await w.asleep()
  // The state a killed process leaves behind.
  const row=w.net.rows().find(r=>r.id===planId),plan=boxes.open(planId,row.value)
  Object.assign(plan.items[0],{claimed:due,run:{id:crypto.randomUUID(),slot:due,at:due,phase}})
  w.net.db.prepare('UPDATE sweep_floors SET value=?,version=? WHERE id=?').run(boxes.seal(planId,plan),crypto.randomUUID(),planId)
  const proc=await w.server()
  w.at=due+minute;await w.wake(proc);await wait(60)
  assert.ok(w.plan().items[0].run) // Another server may still be at it.
  w.at=due+5*minute;await w.wake(proc)
  assert.equal((await w.settled()).kind,kind);assert.deepEqual(w.starts(),[])
 }
})
test('a missed time is reported and never caught up',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due+11*minute;const proc=await w.server();await w.wake(proc)
 const last=await w.settled()
 assert.equal(last.kind,'missed');assert.equal(last.slot,due);assert.deepEqual(w.starts(),[])
 assert.deepEqual(w.alarm(),[(due+day)/1000])
})
test('every rule of a room run skips with its reason, and unknown means no',async t=>{
 const rules=[
  [()=>{cloud.data.getChargeState={isCharging:0}},/not on its dock/],
  [()=>{cloud.data.getChargeState={}},/dock status was unknown/],
  [()=>{cloud.silent.add('getChargeState')},/dock status was unknown/],
  [()=>{cloud.data.getCleanInfo_V2={state:'clean'}},/already cleaning/],
  [()=>{cloud.data.getCleanInfo_V2={state:'clean',cleanState:{motionState:'paused'}}},/paused job/],
  [()=>{cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'spotArea',value:'1'}}}},/unfinished room or spot/],
  [()=>{cloud.data.getCleanInfo_V2={state:'idle',cleanState:{content:{type:'customArea',value:'0,0,1000,1000'}}}},/unfinished room or spot/],
  [()=>{cloud.data.getCleanInfo_V2={trigger:'alert',state:'idle'}},/fault/],
  [()=>{cloud.data.getCleanInfo_V2={}},/status was unknown/],
  [()=>{cloud.silent.add('getCleanInfo_V2')},/status was unknown/],
  [()=>{cloud.data.getBattery={value:19}},/19%/],
  [()=>{cloud.data.getBattery={value:'x'}},/offline|did not answer/],
  [()=>{cloud.data.getMapInfo_V2={mid:'2',using:1};cloud.data.getMapSet_V2.mid='2'},/rooms or floor changed/],
  [()=>{cloud.data.getMapSet_V2.subsets[1][5]=999},/rooms or floor changed/],
  [()=>{cloud.data.getMapSet_V2.subsets.pop()},/rooms or floor changed/],
  [()=>{cloud.silent.add('getMapSet_V2')},/did not report its rooms/]
 ]
 for(const rooms of [null,['1']])for(const [change,reason] of rules){
  const w=await home(t);await w.asleep({rooms})
  w.at=due;const proc=await w.server();change();await w.wake(proc)
  const last=await w.settled()
  assert.equal(last.kind,'skipped',change.toString());assert.match(last.text,reason,change.toString())
  assert.deepEqual(w.sent,[],change.toString())
  await proc.stop()
 }
})
test('a floor that changes during the last checks stops the start',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due;const proc=await w.server()
 // Rooms and status still look right. Only the final question names another floor.
 let reads=0
 cloud.data.getBattery=()=>{if(++reads===3)cloud.data.getMapInfo_V2={mid:'9',using:1};return {value:64}}
 await w.wake(proc)
 const last=await w.settled()
 assert.equal(last.kind,'skipped');assert.match(last.text,/floor/);assert.deepEqual(w.sent,[])
})
test('an unanswered start is reported and not repeated',async t=>{
 const w=await home(t);await w.asleep()
 w.at=due;const proc=await w.server()
 cloud.silent.add('clean_V2');await w.wake(proc)
 const last=await w.settled()
 assert.equal(last.kind,'unclear');assert.match(last.text,/did not send it again/)
 cloud.silent.clear();w.at=due+5*minute;await w.wake(proc);proc.tick();await wait(80)
 assert.equal(cloud.sent.filter(n=>n==='clean_V2').length,1)
})
test('an accepted start that never leaves the dock is a failure, not a success',async t=>{
 const w=await home(t);await w.asleep()
 let n=0
 cloud.data.clean_V2=()=>{n++;return {}}
 w.at=due;await w.wake(await w.server())
 const last=await w.settled()
 assert.equal(last.kind,'failed');assert.match(last.text,/stayed on its dock/);assert.equal(n,1)
})
test('Stop during a scheduled run holds the next schedules on every server',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc);await w.add(b,proc,{time:'10:30'})
 w.at=due;proc.tick()
 assert.equal((await w.settled()).kind,'started')
 w.at=due+5*minute
 assert.equal((await b.call(proc,{op:'control',action:'Stop'})).ack,true)
 for(let i=0;i<100&&!w.plan().stopAt;i++)await wait(10)
 assert.equal(w.plan().stopAt,w.at)
 const seen=await w.ask(b,proc,{do:'list'})
 assert.equal(seen.heldUntil,w.at+6*hour)
 await proc.stop()
 w.at=due+30*minute;await w.wake(await w.server())
 const last=await w.settled(1)
 assert.equal(last.kind,'skipped');assert.match(last.text,/pressed Stop/);assert.equal(w.starts().length,1)
})
test('Stop just before the due time wins, also while the archive is down',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 w.net.mode='down';w.at=due-5000
 assert.equal((await b.call(proc,{op:'control',action:'Stop'})).ack,true);await wait(20)
 w.net.mode=null;w.at=due;await w.wake(proc)
 assert.match((await w.settled()).text,/pressed Stop/);assert.deepEqual(w.starts(),[])
 for(let i=0;i<50&&!w.plan().stopAt;i++){proc.tick();await wait(10)}
 assert.equal(w.plan().stopAt,due-5000) // Not lost, and stored for the other servers.
 // The owner may lift the hold. That does not start the time that has passed.
 w.at=due+minute;const lifted=await w.ask(b,proc,{do:'release'})
 assert.equal(lifted.heldUntil,null);assert.equal(lifted.items[0].next,due+day)
 proc.tick();await wait(60);assert.deepEqual(w.starts(),[])
})
test('Stop during the last checks cancels, here and from another server',async t=>{
 for(const elsewhere of [false,true]){
  const w=await home(t),proc=await w.server(),b=await w.open(proc)
  await w.add(b,proc)
  const other=elsewhere?await w.server():proc,phone=elsewhere?await w.open(other):b
  const entered=Promise.withResolvers(),release=Promise.withResolvers(),real=global.fetch
  let armed=false
  w.at=due
  // Hold the battery reading of the last check, which comes after the rooms were read again.
  global.fetch=async(url,o)=>{
   const name=JSON.parse(o.body).cmdName
   if(name==='getMapSet_V2')armed=true
   if(armed&&name==='getBattery'){entered.resolve();await release.promise}
   return real(url,o)
  }
  try{
   await w.wake(proc);await entered.promise
   assert.equal((await phone.call(other,{op:'control',action:'Stop'})).ack,true)
   for(let i=0;i<100&&!w.plan().stopAt;i++)await wait(10)
  }finally{release.resolve();global.fetch=real}
  const last=await w.settled()
  assert.equal(last.kind,'stopped',JSON.stringify(last));assert.match(last.text,/Nothing was sent/)
  assert.deepEqual(w.starts(),[],'elsewhere '+elsewhere)
  await proc.stop();if(elsewhere)await other.stop()
 }
})
test('Stop that overtakes a start on its way is reported and nothing follows',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 const left=Promise.withResolvers(),arrive=Promise.withResolvers(),real=global.fetch
 global.fetch=async(url,o)=>{
  const q=JSON.parse(o.body)
  if(q.cmdName==='clean_V2'&&q.payload.body.data.act==='start'){left.resolve();await arrive.promise}
  return real(url,o)
 }
 try{
  w.at=due;await w.wake(proc);await left.promise
  w.at+=500;assert.equal((await b.call(proc,{op:'control',action:'Stop'})).ack,true)
 }finally{arrive.resolve();global.fetch=real}
 const last=await w.settled()
 assert.equal(last.kind,'stopped');assert.match(last.text,/Check that the Cube is still/)
 assert.deepEqual(w.sent.map(x=>x.act),['stop','start'])
 assert.equal((await b.read(proc)).late,'Start')
})
test('one switch stops everything and removes every stored sign-in',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc);await w.add(b,proc,{time:'18:00',rooms:['1']})
 assert.equal(w.creds(),2)
 const off=await w.ask(b,proc,{do:'off'})
 assert.deepEqual(off.items.map(x=>[x.on,x.next]),[[false,null],[false,null]])
 assert.equal(w.creds(),0);assert.deepEqual(w.alarm(),[])
 w.at=due;await w.wake(proc);proc.tick();await wait(60);assert.deepEqual(w.starts(),[])
 // Turning one on again needs a new yes for exactly that one.
 assert.equal((await w.ask(b,proc,{do:'on',id:off.items[0].id})).status,400)
 const on=await w.ask(b,proc,{do:'on',id:off.items[0].id,store:true})
 assert.deepEqual(on.items.map(x=>x.on),[true,false]);assert.equal(w.creds(),1)
 assert.equal(on.items[0].next,due+day) // Not the time that is due right now.
})
test('the switch says so when it cannot confirm, starts nothing meanwhile, and keeps trying',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 w.net.mode='down'
 const r=await w.ask(b,proc,{do:'off'})
 assert.equal(r.status,503);assert.match(r.error,/Not confirmed/)
 w.net.mode=null;w.at=due
 for(let i=0;i<100&&w.creds();i++){proc.tick();await wait(10)}
 assert.equal(w.creds(),0);assert.equal(w.plan().items[0].cred,null);assert.deepEqual(w.starts(),[])
})
test('switching off during the last checks cancels the start',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 const entered=Promise.withResolvers(),release=Promise.withResolvers(),real=global.fetch
 let armed=false
 global.fetch=async(url,o)=>{
  const name=JSON.parse(o.body).cmdName
  if(name==='getMapSet_V2')armed=true
  if(armed&&name==='getBattery'){entered.resolve();await release.promise}
  return real(url,o)
 }
 try{w.at=due;await w.wake(proc);await entered.promise;assert.equal((await w.ask(b,proc,{do:'off'})).status,200)}
 finally{release.resolve();global.fetch=real}
 await wait(120)
 assert.deepEqual(w.starts(),[]);assert.equal(w.creds(),0);assert.notEqual(w.plan().items[0].last.kind,'started')
})
test('switching off after the last write and before the dispatch still cancels',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 const release=Promise.withResolvers(),real=global.fetch
 let armed=false,held=false
 global.fetch=async(url,o)=>{
  const {cmdName,payload}=JSON.parse(o.body)
  if(cmdName==='getMapSet_V2')armed=true
  // The active floor is asked for last, beside the write that announces the start.
  if(armed&&cmdName==='getMapInfo_V2'&&w.plan().items[0].run&&cloud.sent.at(-1)!=='getMapSet_V2'){held=true;await release.promise}
  return real(url,o)
 }
 try{
  w.at=due;await w.wake(proc)
  for(let i=0;i<200&&w.plan().items[0].run?.phase!=='sending';i++)await wait(5)
  assert.ok(held);assert.equal(w.plan().items[0].run.phase,'sending')
  assert.equal((await w.ask(b,proc,{do:'off'})).status,200)
 }finally{release.resolve();global.fetch=real}
 for(let i=0;i<100&&w.plan().items[0].last?.kind==='unclear';i++)await wait(10)
 assert.deepEqual(w.starts(),[]);assert.equal(w.plan().items[0].last.kind,'skipped')
})
test('signing out on any device removes the stored sign-ins, also after a restart',async t=>{
 for(const restart of [false,true]){
  const w=await home(t);let proc=await w.server()
  const b=await w.open(proc),phone=await w.open(proc,browser(),true)
  await w.add(b,proc);assert.equal(w.creds(),1)
  if(restart){await proc.stop();proc=await w.server()}
  // After a restart, only the cookie of this browser says who is signing out.
  const out=await phone.raw(proc,{op:'logout',...(restart&&{binding:undefined})})
  assert.equal(out.status,200);assert.deepEqual(out.body,{})
  assert.equal(w.creds(),0);assert.deepEqual(w.alarm(),[]);assert.equal(w.plan().items[0].cred,null)
  w.at=due;await w.wake(proc);await wait(60);assert.deepEqual(w.starts(),[])
  await proc.stop()
 }
})
test('a sign-out during an outage says that it is not confirmed',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc);w.net.mode='down'
 assert.deepEqual((await b.raw(proc,{op:'logout'})).body,{schedules:'pending'})
 w.net.mode=null
 for(let i=0;i<100&&w.creds();i++){proc.tick();await wait(10)}
 assert.equal(w.creds(),0)
})
test('deleting the Sweep data removes schedules, sign-ins and the wake-up',async t=>{
 for(const switched of [true,false]){
  const w=await home(t);let proc=await w.server(),b=await w.open(proc)
  await w.add(b,proc);await wait(5)
  // Also when the operator has switched the feature off since.
  if(!switched){await proc.stop();proc=await w.server({schedules:false});b=await w.open(proc,b)}
  w.at+=1000
  assert.equal((await b.call(proc,{op:'erase',confirm:true})).erased,true)
  assert.deepEqual(w.net.rows().map(r=>r.id),[hash('erased-v1','ca','fake')]);assert.deepEqual(w.alarm(),[])
  for(const table of ['sweep_previous','sweep_history'])assert.equal(w.net.db.prepare('SELECT count(*) n FROM '+table).get().n,0)
  await proc.stop()
  w.at=due;await w.wake(await w.server());await wait(60);assert.deepEqual(w.starts(),[])
 }
})
test('rows restored from before a deletion cannot start the Cube',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 const old=w.net.rows().filter(r=>r.id===planId||credIds.includes(r.id))
 w.at+=1000;assert.equal((await b.call(proc,{op:'erase',confirm:true})).erased,true)
 for(const r of old)w.net.db.prepare('INSERT INTO sweep_floors VALUES(?,?,?,?)').run(r.id,r.version,r.value,r.updated)
 w.at=due;await w.wake(await w.server())
 assert.match((await w.settled()).text,/deleted data/);assert.deepEqual(w.starts(),[])
})
test('a stored sign-in is sealed with its own key, belongs to one schedule, leaves no older copy and expires',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc),printed=[]
 const {log,error,warn}=console
 for(const name of ['log','error','warn'])console[name]=(...a)=>printed.push(a.join(' '))
 t.after(()=>Object.assign(console,{log,error,warn}))
 const answers=[await w.add(b,proc),await w.ask(b,proc,{do:'list'}),await b.read(proc)]
 const row=w.net.rows().find(r=>credIds.includes(r.id))
 assert.ok(!JSON.stringify(w.net.rows()).includes('synthetic-yeedi-ticket'))
 assert.ok(!JSON.stringify([answers,printed]).includes('synthetic-yeedi-ticket'))
 assert.ok(!JSON.stringify(answers).includes(w.plan().items[0].cred.nonce))
 // The main key does not open it. The derived one opens it only for its own schedule.
 const item=w.plan().items[0],{envelopes}=require('./sleep.cjs'),origin='https://'+host
 const derived=Buffer.from(crypto.hkdfSync('sha256',key,origin,'sweep/schedule-sign-in/v1',32)),name=id=>'schedule-sign-in/'+id+'/'+item.cred.nonce
 assert.equal(envelopes(key,origin).open(name(item.id),row.value),null)
 assert.equal(envelopes(derived,origin).open(name('another'),row.value),null)
 const inside=envelopes(derived,origin).open(name(item.id),row.value)
 assert.equal(inside.until,w.at+30*day);assert.ok(!JSON.stringify(inside).includes('synthetic-password'))
 // The archive's recovery tables keep old versions of updated rows. This one is never updated.
 w.net.db.exec('UPDATE sweep_floors SET updated=updated-90000')
 await w.ask(b,proc,{do:'on',id:item.id,store:true});assert.equal(w.creds(),1)
 for(const table of ['sweep_previous','sweep_history'])assert.equal(w.net.db.prepare('SELECT count(*) n FROM '+table+' WHERE id IN ('+credIds.map(()=>'?').join()+')').get(...credIds).n,0)
 await proc.stop()
 w.at+=31*day;await w.wake(await w.server())
 for(let i=0;i<200&&w.creds();i++)await wait(10)
 assert.equal(w.creds(),0);assert.match(w.plan().items[0].last.text,/expired/);assert.deepEqual(w.starts(),[]);assert.deepEqual(printed,[])
})
test('a rejected sign-in or a Cube that left the account skips with a reason',async t=>{
 const w=await home(t);await w.asleep()
 const real=EcovacsAPI.prototype.loginWithAccountSession
 EcovacsAPI.prototype.loginWithAccountSession=async()=>{throw Error('denied')}
 try{w.at=due;const proc=await w.server();await w.wake(proc);assert.match((await w.settled()).text,/stored sign-in/);await proc.stop()}
 finally{EcovacsAPI.prototype.loginWithAccountSession=real}
 const list=EcovacsAPI.prototype.devices
 EcovacsAPI.prototype.devices=async()=>[{class:'delg6a',did:'another',resource:'r'}]
 try{w.at=due+day;await w.wake(await w.server());for(let i=0;i<200&&w.plan().items[0].last.slot!==due+day;i++)await wait(10);assert.match((await w.settled()).text,/no longer in your Yeedi account/)}
 finally{EcovacsAPI.prototype.devices=list}
 assert.deepEqual(w.sent,[])
})
test('only if due uses the saved runs in the owner’s days and cleans only the due rooms',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 // Without a pattern, a room is due after more than 7 days. Room 2 ran late in the evening,
 // 8 days ago in Toronto and only 7 in UTC.
 const run=(at,rooms)=>({at,seconds:600,area:9,rooms,partial:false,observed:false})
 const save=async list=>{
  const id=fixture.id('1'),row=w.net.rows().find(r=>r.id===id),old=fixture.unpack(row.value)
  w.net.db.prepare('UPDATE sweep_floors SET value=?,version=? WHERE id=?').run(boxes.pack(fixture.alias,'1',{...old.floor,history:list},old.grid),crypto.randomUUID(),id)
 }
 for(let i=0;i<100&&!w.net.rows().some(r=>r.id===fixture.id('1'));i++){await b.read(proc);await wait(10)}
 await w.add(b,proc,{rooms:['1','2'],due:true});await proc.stop()
 await save([run(due-7*day,['1']),run(Date.parse('2026-12-16T03:00Z'),['2'])])
 w.at=due;const second=await w.server();await w.wake(second)
 const last=await w.settled()
 assert.equal(last.kind,'started',JSON.stringify(last));assert.match(last.text,/1 of 2 rooms was due/);assert.equal(w.starts()[0].content.value,'2')
 await second.stop()
 cloud.data.getCleanInfo_V2={state:'idle'};cloud.data.getChargeState={isCharging:1}
 await save([run(due+day-2*hour,['1','2'])])
 w.at=due+day;const third=await w.server();await w.wake(third)
 for(let i=0;i<300&&w.plan().items[0].last.slot!==due+day;i++)await wait(10)
 assert.match((await w.settled()).text,/No room was due/);assert.equal(w.starts().length,1)
})
test('changes at the due time never start under the new settings',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 const {items:[{id}]}=await w.add(b,proc)
 w.at=due+10
 const r=await w.ask(b,proc,{do:'settings',quiet:{from:'22:00',to:'07:00'},pause:null})
 assert.match(r.items[0].last.text,/changed your schedules/);assert.equal(r.items[0].next,due+day)
 proc.tick();await wait(60);assert.deepEqual(w.starts(),[])
 assert.equal((await w.ask(b,proc,{do:'skip',id,slot:due})).status,400)
 assert.equal((await w.ask(b,proc,{do:'skip',id,slot:due+day})).items[0].next,due+2*day)
 assert.equal((await w.ask(b,proc,{do:'skip',id,slot:null})).items[0].next,due+day)
 assert.equal((await w.ask(b,proc,{do:'settings',quiet:null,pause:'2026-12-29'})).items[0].next,Date.parse('2026-12-29T15:00Z'))
 assert.match((await w.ask(b,proc,{do:'settings',quiet:{from:'09:00',to:'11:00'},pause:null})).items[0].next===null?'none':'',/none/)
 assert.match((await w.ask(b,proc,{do:'save',id,days:[1],time:'10:30',rooms:null,store:true})).error,/quiet hours/)
 const off=await w.ask(b,proc,{do:'pauseItem',id});assert.equal(off.items[0].on,false);assert.equal(w.creds(),0)
 assert.deepEqual((await w.ask(b,proc,{do:'remove',id})).items,[])
})
test('two devices cannot both change the same version, and nothing is left behind',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc),other=await w.server(),phone=await w.open(other)
 await w.add(b,proc)
 let once=0
 w.net.gate=async body=>{if(body.op==='save'&&credIds.includes(body.id)&&!once++)await w.add(phone,other,{time:'12:00'})}
 const r=await w.ask(b,proc,{do:'save',days:[1],time:'18:00',rooms:null,store:true})
 assert.equal(r.status,400);assert.match(r.error,/another device/);w.net.gate=null
 for(let i=0;i<20;i++){proc.tick();await wait(5)}
 assert.deepEqual(w.plan().items.map(x=>x.time),['10:00','12:00']);assert.equal(w.creds()<=2,true)
})
test('guests, strangers, other actions and older Workers get nowhere',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc),guest=browser()
 await guest.call(proc,{op:'login',country:'ca',email:'guest@example.invalid',password:'x'});await guest.call(proc,{op:'select',index:0})
 for(const q of [{do:'list'},{do:'off'},{do:'save'}])assert.equal((await w.ask(guest,proc,q)).status,403)
 assert.equal((await guest.read(proc)).scheduleEnabled,undefined);assert.equal((await b.read(proc)).scheduleEnabled,true)
 assert.equal((await browser().raw(proc,{op:'schedule',do:'off'})).status,401)
 // The internal whole-home action of the scheduler is not a control.
 assert.equal((await b.call(proc,{op:'control',action:'HomeRun',ticket:(await b.read(proc)).ticket,confirm:true})).status,400)
 for(const token of ['d'.repeat(64),'',wakeToken+'0'])assert.equal((await w.wake(proc,token)).status,403)
 assert.equal((await w.wake(proc,wakeToken,fixture.custom)).status,404)
 // An older Worker cannot wake the server. Nothing is stored then.
 w.net.gate=body=>body.op==='alarm'?new Response('{}',{status:400}):undefined
 const r=await w.ask(b,proc,{do:'save',days:[1],time:'10:00',rooms:null,store:true})
 assert.equal(r.status,400);assert.match(r.error,/needs its update/);assert.equal(w.creds(),0);assert.equal(w.plan(),undefined)
 assert.deepEqual(w.sent,[])
})
test('room schedules need the room switch, and the whole home does not',async t=>{
 const w=await home(t,{options:{roomRuns:false}}),proc=await w.server(),b=await w.open(proc)
 assert.match((await w.ask(b,proc,{do:'save',days:[1],time:'10:00',rooms:['1'],store:true})).error,/Room cleaning is switched off/)
 assert.equal((await w.add(b,proc)).roomRuns,false)
})
test('with the server switch off there is no route, no page part and no stored sign-in',async t=>{
 const w=await home(t);await w.asleep();assert.equal(w.creds(),1)
 for(const extra of [{schedules:false},{schedules:undefined},{wakeToken:'short'},{enableRemote:false}]){
  const proc=await w.server(extra),b=await w.open(proc)
  assert.equal((await w.wake(proc)).status,404)
  assert.equal((await w.ask(b,proc,{do:'list'})).status,403)
  assert.equal((await b.read(proc)).scheduleEnabled,undefined)
  const page=await new Promise(done=>http.get({host:'127.0.0.1',port:proc.port,path:'/',headers:{host,'x-forwarded-proto':'https'}},r=>{let x='';r.on('data',c=>x+=c);r.on('end',()=>done(x))}))
  assert.match(page,/Weekly reminder/);assert.doesNotMatch(page,/schSwitch|Automatic starts|Cleaning schedules/)
  w.at=due;proc.tick();await wait(40);assert.deepEqual(w.starts(),[]);w.at=due-hour
  await proc.stop()
 }
 const proc=await w.server({schedules:false})
 await proc.server.dropSchedules()
 assert.equal(w.creds(),0);assert.deepEqual(w.alarm(),[]);assert.equal(w.plan().items[0].cred,null)
 assert.deepEqual(w.starts(),[])
})
test('without an archive the feature stays off, whatever the switch says',async t=>{
 cloud.reset()
 const proc=await fixture.boot(t,null,{app:o=>create({...o,testEmail:'owner@example.invalid',enableRemote:true,schedules:true,wakeToken})}),b=browser()
 await b.open(proc);assert.equal((await b.read(proc)).scheduleEnabled,undefined)
})
test('the cron wakes only a due server, with the token and nothing else',async t=>{
 const w=await home(t);await w.asleep()
 const worker=(await import('./cloud/worker.mjs')).default,calls=[],real=global.fetch
 const DB={prepare:sql=>({bind:(...a)=>({first:async()=>w.net.db.prepare(sql).get(...a)||null})})}
 const env={DB,WAKE_URL:'https://sweep-test.onrender.com',WAKE_TOKEN:wakeToken}
 global.fetch=async(url,o)=>{calls.push([url,o.method,o.headers,o.body]);return new Response()}
 try{
  const cron=async(at,e=env)=>{calls.length=0;await worker.scheduled({scheduledTime:at},e);return calls.length}
  assert.equal(await cron(due-10*minute),0)
  for(const at of [due-6*minute,due-minute,due,due+9*minute])assert.equal(await cron(at),1)
  assert.deepEqual(calls[0],['https://sweep-test.onrender.com/wake','POST',{Authorization:'Bearer '+wakeToken},undefined])
  // Long overdue: twice an hour, so that one outage does not end all schedules.
  let n=0;for(let m=60;m<120;m++)n+=await cron(due+m*minute)
  assert.equal(n,2)
  for(const bad of [{WAKE_URL:'http://sweep-test.onrender.com'},{WAKE_URL:'https://evil.example'},{WAKE_TOKEN:''}])assert.equal(await cron(due,{...env,...bad}),0)
  global.fetch=async()=>{throw Error('asleep')};await worker.scheduled({scheduledTime:due},env)
  await worker.scheduled({scheduledTime:due},{...env,DB:{prepare(){throw Error('no table')}}})
 }finally{global.fetch=real}
})
test('a late wake-up write cannot replace a newer time',async t=>{
 const w=await home(t),proc=await w.server(),b=await w.open(proc)
 await w.add(b,proc)
 const old=w.net.rows().find(r=>r.id===planId).version
 await w.add(b,proc,{time:'09:30'});assert.deepEqual(w.alarm(),[due/1000-1800])
 const archive=w.net.archive()
 await archive.alarm(planId,due/1000+9999,old);assert.deepEqual(w.alarm(),[due/1000-1800])
 await archive.alarm(planId,null,old);assert.deepEqual(w.alarm(),[due/1000-1800])
})
test('every new runtime file ships, and the schema can be applied again',()=>{
 for(const file of ['schedule.cjs','schedule-runner.cjs','web-schedule.html']){
  assert.ok(fs.readFileSync(__dirname+'/Dockerfile','utf8').split('\n').find(x=>/^COPY .*hosted\.cjs/.test(x)).split(' ').includes(file))
  assert.ok(fs.readFileSync(__dirname+'/.dockerignore','utf8').split('\n').includes('!'+file))
 }
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:'),sql=fs.readFileSync(__dirname+'/cloud/schema.sql','utf8')
 db.exec(sql);db.exec(sql);db.close()
})
