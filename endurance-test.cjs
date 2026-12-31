'use strict'
// Run separately with Node 24: node endurance-test.cjs
// Synthetic users, clock, Cube, archive network and push service.
// The event loop, loopback edge/host, local files, Worker SQL and notification handling run normally.
const {test}=require('node:test'),assert=require('node:assert/strict')
const {monitorEventLoopDelay,performance}=require('node:perf_hooks')
const {setImmediate:turn}=require('node:timers/promises')
const {cloud,square,d1,boot,browser,hash,boxes}=require('./archive-fixture.cjs')
const {pack}=require('./map-mock.cjs')
const {service}=require('./notice-fixture.cjs')
const {create}=require('./hosted.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const text=require('./ios/Sweep.swiftpm/SweepText.json')
const roles=['owner','controller','viewer'],languages=['en','fr','es','de','hi','gu']
const start=Date.UTC(2026,0,12,8),hour=3600,cycle=540
// Decimal MB from bytes, milliseconds from nanoseconds.
const million=n=>+(n/1e6).toFixed(2)
const blank=()=>({read:0,save:0,erase:0,failed:0,notices:0,positions:0,polls:0,rss:0,heap:0})

// One minute at the dock and eight minutes cleaning, forty times.
// All three receivers see the same position. A docked Cube has no new cleaning trail.
function position(second){
 const step=(second%cycle-60)/3,moving=step>=0,row=Math.floor(step/16),column=step%16
 const x=moving?250+500*(row%2?15-column:column):250,y=moving?200+400*row:200
 cloud.data.getCleanInfo_V2={state:moving?'clean':'idle'}
 cloud.data.getChargeState={isCharging:moving?0:1}
 let reads=0
 cloud.data.getPos_V2=()=>{
  reads++
  return {mid:'1',deebotPos:{x,y,invalid:0}}
 }
 return ()=>{if(moving)assert.equal(reads,3,'each receiver must read the same moving position at second '+second)}
}
async function join(proc,push){
 const people=[]
 for(const role of roles){
  const b=browser(),email=role+'@example.invalid'
  if(people.length){
   const grant=await people[0].call(proc,{op:'invite',email,role,hours:24})
   assert.equal(grant.status,200)
  }
  const auth=await b.call(proc,{op:'login',country:'ca',email,password:'synthetic',remember:true})
  assert.equal(auth.role,role)
  const selected=await b.call(proc,{op:'select',index:0})
  assert.equal(selected.role,role)
  assert.equal(selected.resumable,true)
  b.push=push.browser(role)
  people.push(b)
 }
 assert.equal(new Set(people.map(b=>b.binding)).size,3)
 proc.draw([square('1',0,0,4000),square('2',4000,0,4000)])
 return people
}

test('six simulated hours on one Cube with three household accounts and notices',async t=>{
 const push=service(),net=await d1(t)
 let stats=blank(),maxRow=0
 // Do not measure unbounded test logs. Count each actual Worker request, including misses.
 net.log={push({op,status,size}){
  stats[op]++
  if(status!==200)stats.failed++
  maxRow=Math.max(maxRow,size||0)
 }}
 // Keep the real event-loop clock running. Tick Date, the host's minute interval
 // and the recorder's three-second waits together, without sleeping for six hours.
 t.mock.timers.enable({apis:['Date','setInterval','setTimeout'],now:start})
 net.db.function('unixepoch',()=>Math.floor(Date.now()/1000))
 cloud.reset()
 const login=EcovacsAPI.prototype.connect
 t.mock.method(EcovacsAPI.prototype,'connect',async function(email){
  await login.call(this)
  this.uid=this.accountUid=email.split('@')[0]
 })
 cloud.data.getMapSet_V2={mid:'1',type:'ar',subsets:pack([
  ['1','Den','0','2',0,2000,2000],['2','Kitchen','0','1',1,6000,2000]
 ])}
 position(0)
 const proc=await boot(t,net.archive(),{app:args=>create({...args,
  testEmail:'owner@example.invalid',enableRemote:true,notices:{send:push.send}})})
 const people=await join(proc,push)
 const lag=monitorEventLoopDelay({resolution:10}),began=performance.now()
 t.after(()=>lag.disable())
 const totals={read:0,save:0,erase:0,positions:0,polls:0,notices:0}
 const changes=()=>net.db.prepare('SELECT total_changes() AS n').get().n
 let writes=0,finished=0
 for(let h=0;h<6;h++){
  lag.enable()
  await Promise.all(people.map(async(b,i)=>{
   b.lang=(h+i)%languages.length
   const sub=await b.call(proc,{op:'notices',do:'on',subscription:b.push,language:languages[b.lang]})
   assert.equal(sub.on,true)
  }))
  for(let s=h*hour+1;s<=(h+1)*hour;s++){
   const check=s%3===0?position(s):null
   if(check)stats.positions++
   t.mock.timers.tick(1000)
   if(check){
    await turn() // Drain recorder, status and in-memory promises before moving the clock.
    check()
   }
   if(s%5)continue
   await Promise.all(people.map(async(b,i)=>{
    const r=await b.call(proc,{op:'read',since:b.since,revision:b.floor?.revision,backupVersion:b.version})
    stats.polls++
    assert.equal(r.status,200)
    assert.equal(r.role,roles[i])
    assert.ok(['saved','pending'].includes(r.cloud),r.cloud)
    assert.equal(r.state.clean,cloud.data.getCleanInfo_V2.state)
    assert.ok(r.location)
    assert.ok(r.trail.length<=100)
    b.since=r.coverage.revision
    if(s%cycle===0){
     assert.equal(r.history.length,Math.min(finished+1,30))
     // The first observed run can predate the first idle poll on this floor.
     if(finished)assert.equal(r.history[0].partial,false)
     assert.equal(r.history[0].at,start+(finished*cycle+60)*1000)
     assert.equal(r.replays.length,Math.min(finished+1,6))
    }
   }))
   if(s%cycle===0){
    finished++
    assert.equal(push.log.length,3)
    for(const [i,b] of people.entries()){
     const title='Cleaning ended'
     assert.deepEqual(push.titles(roles[i]),[b.lang?text[title][b.lang-1]:title])
    }
    stats.notices+=push.log.length
    push.log.length=0
   }
   assert.deepEqual(cloud.writes(),[])
   cloud.sent.length=0
   const memory=process.memoryUsage()
   stats.rss=Math.max(stats.rss,memory.rss)
   stats.heap=Math.max(stats.heap,memory.heapUsed)
  }
  lag.disable()
  // Optional separate retention check. The default run never forces a collection.
  let retainedHeapMB
  if(global.gc){global.gc();retainedHeapMB=million(process.memoryUsage().heapUsed)}
  assert.ok(lag.count>0)
  assert.equal(stats.failed,0)
  assert.equal(stats.erase,0)
  assert.equal(stats.positions,1200)
  assert.equal(stats.polls,2160)
  const changed=changes()
  assert.equal(changed-writes,stats.save) // One UTC day. No rotation triggers or retries.
  writes=changed
  for(const k in totals)totals[k]+=stats[k]
  const calls=stats.read+stats.save+stats.erase
  console.log(JSON.stringify({hour:h+1,workerRequests:calls,reads:stats.read,saves:stats.save,
   erases:stats.erase,notices:stats.notices,peakRssMB:million(stats.rss),peakHeapMB:million(stats.heap),retainedHeapMB,
   loopP99ms:million(lag.percentile(99)),loopMaxMs:million(lag.max)}))
  stats=blank()
  lag.reset()
 }
 assert.equal(Date.now(),start+6*hour*1000)
 assert.equal(finished,40)
 assert.equal(totals.notices,120)
 assert.deepEqual(cloud.writes(),[])
 // Three sealed account maps for one physical device, with real coverage and bounded histories.
 const maps=net.rows()
 for(const role of roles){
  const alias=hash('map','ca',role,'fake'),id=hash('archive-v1',alias,'1')
  const packet=boxes.unpack(alias,maps.find(row=>row.id===id)?.value)
  assert.equal(packet?.floor.rooms.length,2)
  assert.equal(packet.floor.history.length,30)
  assert.equal(packet.grid.paths.length,6)
  assert.ok(Object.keys(packet.grid.cells).length>500)
 }
 const peak=process.resourceUsage().maxRSS*1024
 const db=net.db.prepare('SELECT page_count*page_size AS bytes FROM pragma_page_count,pragma_page_size').get().bytes
 const requests=totals.read+totals.save+totals.erase
 console.log(JSON.stringify({runs:finished,...totals,workerRequests:requests,wallSeconds:+((performance.now()-began)/1000).toFixed(1),
  processPeakRssMB:million(peak),databaseMB:million(db),longestValueBytes:maxRow}))
 // D1 planning estimate. Each read/save uses one primary-key lookup.
 // Budget one index row and one base row per probe or change. No scans or deletes in this run.
 const daily={workerRequests:requests*4,d1ReadBudget:requests*8,d1WriteBudget:writes*8}
 console.log('Four repetitions per day',JSON.stringify(daily))
 assert.ok(peak<512e6,'Process exceeded 512 MB')
 assert.ok(daily.workerRequests<100000&&daily.d1ReadBudget<5e6&&daily.d1WriteBudget<100000)
 assert.ok(db<500e6&&maxRow<=1900000)
})
