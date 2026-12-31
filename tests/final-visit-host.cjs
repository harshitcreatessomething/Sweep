'use strict'
// Standalone release review. Node 24, loopback only, no Sweep or Yeedi credentials.
// map-mock replaces login, devices and fetch before the hosted server loads.
const {test}=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http')
const {cloud}=require('../map-mock.cjs')
const {EcovacsAPI}=require('ecovacs-deebot')
const {create}=require('../hosted.cjs')
const owner='owner@example.invalid',viewer='viewer@example.invalid',helper='helper@example.invalid'
const select={op:'select',index:0},read={op:'read'},stop={op:'control',action:'Stop'}
const record={op:'visit',do:'start'},copy={op:'visit',do:'read'}
const turn=()=>new Promise(done=>setImmediate(done))

async function rig(t){
 cloud.reset()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-final-'))
 const hosts=new Set(),fakeFetch=global.fetch
 const w={time:100000,attempts:[],delivered:[],moving:false,expired:new Set()}
 let serial=0
 // Give a second verified login a different synthetic connection to the same Cube.
 t.mock.method(EcovacsAPI.prototype,'connect',async function(email){
  this.uid=this.accountUid=email===owner?'owner':'member'
  this.loginAccessToken='synthetic'
  this.user_access_token='mock-'+(++serial)
 })
 t.mock.method(EcovacsAPI.prototype,'loginWithAccountSession',async function(){
  if(w.noRestore)throw Error('refused by simulated login')
  this.uid=this.accountUid
  this.user_access_token='mock-'+(++serial)
 })
 cloud.data.getCleanInfo_V2=()=>({state:w.moving?'clean':'idle'})
 cloud.data.getChargeState=()=>({isCharging:w.moving?0:1})
 cloud.data.clean_V2=({act})=>{
  w.delivered.push(act)
  w.moving=act==='start'
  return {}
 }
 global.fetch=async(url,opts)=>{
  const q=JSON.parse(opts.body),name=q.cmdName,act=q.payload?.body.data?.act
  if(name==='clean_V2')w.attempts.push(act)
  if(w.held?.name===name&&name){
   const h=w.held;w.held=null;h.entered.resolve();await h.release.promise
  }
  if(w.expired.has(q.auth?.token))return {ok:true,json:async()=>({ret:'fail',errno:3,error:'auth error'})}
  return fakeFetch(url,opts)
 }
 w.hold=async(name,start,during)=>{
  const h=w.held={name,entered:Promise.withResolvers(),release:Promise.withResolvers()}
  const first=start()
  try{
   await Promise.race([h.entered.promise,first.then(()=>assert.fail('did not reach '+name))])
   await during()
  }finally{h.release.resolve()}
  return first
 }
 const close=server=>new Promise(done=>server.close(()=>{hosts.delete(server);done()}))
 w.launch=async()=>{
  const server=create({origin:'https://visit.invalid',dir,key:Buffer.alloc(32,3),now:()=>w.time,
   testEmail:owner,guests:[viewer],controllers:[helper],enableRemote:true,cubeSettings:true,
   listen:()=>({snapshot:()=>({status:'mock'}),close(){}})})
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
  hosts.add(server)
  return server
 }
 w.restart=async()=>{await close(w.server);w.server=await w.launch()}
 w.phone=async(email=owner,remember=false,fixedHost)=>{
  let cookie='',binding
  const ask=q=>new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:(fixedHost||w.server).address().port,method:'POST',path:'/floor',
    headers:{host:'visit.invalid',origin:'https://visit.invalid',cookie,'x-forwarded-proto':'https','content-type':'application/json'}},res=>{
    let raw=''
    res.setEncoding('utf8').on('data',b=>raw+=b).on('end',()=>{
     cookie=res.headers['set-cookie']?.[0].split(';')[0]??cookie
     const body=JSON.parse(raw)
     binding=body.binding??binding
     resolve({...body,status:res.statusCode})
    })
   })
   req.on('error',reject);req.end(JSON.stringify({binding,...q}))
  })
  const login=await ask({op:'login',country:'ca',email,password:'made-up',remember})
  assert.equal(login.status,200)
  assert.equal(login.resumable,remember)
  assert.equal((await ask(select)).selected,true)
  return ask
 }
 w.start=async phone=>phone({op:'control',action:'Start',ticket:(await phone(read)).ticket})
 w.advance=async ms=>{
  w.time+=ms;t.mock.timers.tick(ms)
  for(let n=0;n<5;n++)await turn()
 }
 t.after(async()=>{
  for(const s of hosts)await close(s)
  t.mock.timers.reset();global.fetch=fakeFetch;cloud.reset()
  fs.rmSync(dir,{recursive:true,force:true})
 })
 t.mock.timers.enable({apis:['setTimeout','setInterval']})
 w.server=await w.launch()
 return w
}

for(const recording of [false,true])test('cold idle host, immediate Start and Stop, recording '+recording,async t=>{
 const w=await rig(t),a=await w.phone()
 if(recording)assert.equal((await a(record)).on,true)
 assert.equal((await a(read)).state.clean,'idle')
 assert.deepEqual(w.attempts,[])
 assert.equal((await w.start(a)).ack,true)
 await w.advance(1000)
 assert.equal((await a(read)).state.clean,'clean')
 assert.equal((await a(stop)).ack,true)
 await w.advance(1000)
 assert.equal((await a(read)).state.clean,'idle')
 await w.advance(30000)
 assert.deepEqual(w.attempts,['start','stop'])
 assert.deepEqual(w.delivered,w.attempts)
 const log=await a(copy)
 assert.equal(log.on,recording)
 if(recording)assert.equal(log.text.match(/SENT   clean_V2/g)?.length,2)
})

test('viewer and controller cannot start, copy, replace or end an owner record',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record);await a(stop)
 for(const email of [viewer,helper]){
  const b=await w.phone(email)
  for(const op of [copy,record,{op:'visit',do:'end'}]){
   const r=await b(op)
   assert.equal(r.status,403);assert.equal(r.text,undefined)
  }
  assert.equal((await b(stop)).ack,true)
 }
 const log=await a(copy)
 assert.equal(log.text.match(/SENT   clean_V2/g)?.length,1)
 assert.deepEqual(w.delivered,['stop','stop','stop'])
})

test('second phone interrupts Start during preflight even while recording',async t=>{
 const w=await rig(t),a=await w.phone(),b=await w.phone()
 await a(record)
 const r=await w.hold('getBattery',()=>w.start(a),async()=>assert.equal((await b(stop)).ack,true))
 assert.equal(r.status,400)
 assert.deepEqual(w.delivered,['stop'])
 assert.match((await b(copy)).text,/PAGE   Stop: ack true/)
})

test('a Start already dispatched can land after Stop, both phones see late warning',async t=>{
 const w=await rig(t),a=await w.phone(),b=await w.phone()
 await a(record)
 const r=await w.hold('clean_V2',()=>w.start(a),async()=>assert.equal((await b(stop)).ack,true))
 assert.equal(r.status,400)
 assert.deepEqual(w.attempts,['start','stop'])
 assert.deepEqual(w.delivered,['stop','start'])
 assert.equal(w.moving,true)
 for(const phone of [a,b])assert.equal((await phone(read)).late,'Start')
 await w.advance(1000)
 assert.equal((await b(stop)).ack,true)
 assert.deepEqual(w.delivered,['stop','start','stop'])
 assert.equal((await a(read)).late,undefined)
})

test('a fresh owner connection should not discard working Stop in favour of expired authorization',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record);await w.start(a);await w.advance(1000)
 assert.equal((await a(read)).state.clean,'clean')
 w.expired.add('mock-1')
 const failed=await a(stop)
 assert.equal(failed.status,400)
 assert.match(failed.error,/No confirmation.*power button/)
 assert.equal(w.moving,true)
 // The old sample is non-null. A second phone selects successfully using a fresh login.
 const b=await w.phone()
 await b(read)
 const second=await b(stop)
 assert.deepEqual(w.attempts,['start','stop','stop'])
 assert.deepEqual([second.status,w.moving,w.delivered],[200,false,['start','stop']])
})

test('when stale status is null, renewal keeps recording even before first page poll',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record);await w.start(a)
 w.expired.add('mock-1')
 await w.advance(1000)
 assert.equal((await a(read)).state,null)
 const b=await w.phone()
 // The first phone may have to stop immediately after the second renews the connection.
 assert.equal((await a(stop)).ack,true)
 await b(read)
 assert.equal((await b(stop)).ack,true)
 assert.deepEqual(w.delivered,['start','stop','stop'])
 const log=(await b(copy)).text
 assert.match(log,/PAGE   Start: ack true/)
 assert.equal(log.match(/PAGE   Stop: ack true/g)?.length,2)
 assert.equal(log.match(/SENT   clean_V2 .*stop/g)?.length,2)
})

for(const mode of ['temporary','remembered','revoked'])test('restart while cleaning, '+mode+' sign-in',async t=>{
 const w=await rig(t),a=await w.phone(owner,mode!=='temporary')
 await a(record);await w.start(a)
 w.noRestore=mode==='revoked'
 await w.restart()
 assert.equal((await a(stop)).status,401)
 assert.equal(w.moving,true)
 const session=await a({op:'session'})
 assert.deepEqual(w.attempts,['start'])
 if(mode==='remembered'){
  assert.equal(session.role,'owner')
  assert.equal((await a(stop)).status,403) // not selected yet
  assert.equal((await a(select)).selected,true)
  assert.equal((await a(read)).state.clean,'clean')
  assert.equal((await a(copy)).on,false)
  assert.equal((await a(stop)).ack,true)
  assert.deepEqual(w.delivered,['start','stop'])
 }else{
  assert.equal(session.login,true)
  assert.deepEqual(w.delivered,['start'])
 }
})

// Without the retirement a pending Start can still go out: the known gap during a deploy (HOSTING.md).
for(const retire of [true])test('overlapping hosts, old host retired before releasing preflight = '+retire,async t=>{
 const w=await rig(t),a=await w.phone(),b=await w.phone(owner,false,await w.launch())
 const r=await w.hold('getBattery',()=>w.start(a),async()=>{
  if(retire)w.server.retire()
  assert.equal((await b(stop)).ack,true)
 })
 assert.deepEqual([r.status,w.delivered],[400,['stop']])
})

test('an unrelated request field and unknown Cube fields must not enter copied text',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record)
 cloud.data.clean_V2=()=>({state:'idle',extra:{GuestWifi:1,type:'OrchidRoom'},x:12345,ssid:'SyntheticSSID'})
 assert.equal((await a({...stop,key:'OwnerAlias'})).ack,true)
 assert.deepEqual(w.attempts,['stop'])
 const log=(await a(copy)).text
 assert.match(log,/PAGE   Stop/)
 assert.doesNotMatch(log,/GuestWifi|OrchidRoom|OwnerAlias|SyntheticSSID|12345|made-up|mock-1|example.invalid/)
})

test('an owner must still be able to delete the record at the visit rate limit',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record)
 for(let n=1;n<60;n++)assert.equal((await a(copy)).on,true)
 assert.equal((await a(copy)).status,429)
 assert.equal((await a(stop)).ack,true)
 const ended=await a({op:'visit',do:'end'})
 await w.advance(600001)
 const after=await a(copy)
 assert.deepEqual([ended.status,after.on,w.delivered],[200,false,['stop']])
})

test('restoring a session cannot select the moving Cube without a battery reading',async t=>{
 const w=await rig(t),a=await w.phone(owner,true)
 await w.start(a)
 await w.restart()
 assert.equal((await a({op:'session'})).role,'owner')
 cloud.silent.add('getBattery')
 const failed=await a(select)
 assert.equal(failed.status,400)
 assert.match(failed.error,/battery/i)
 assert.equal((await a(stop)).status,403)
 assert.deepEqual(w.attempts,['start'])
 assert.equal(w.moving,true)
 cloud.silent.clear()
 assert.equal((await a(select)).selected,true)
 assert.equal((await a(stop)).ack,true)
 assert.deepEqual(w.delivered,['start','stop'])
})

test('Stop bypasses a recorded settings read with its reply held open',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record)
 const result=await w.hold('getBlock',()=>a({op:'cube'}),async()=>{
  assert.equal((await a(stop)).ack,true)
  assert.deepEqual(w.delivered,['stop'])
 })
 assert.equal(result.status,200)
 const log=(await a(copy)).text
 assert.match(log,/SENT +clean_V2 .*stop[\s\S]*READ +getBlock/)
})

test('a normal owner schedule listing must not copy map keys or room labels',async t=>{
 const w=await rig(t),a=await w.phone(),mid='TestFloor987',name='{"state":"RoomCanary"}'
 await a(record)
 cloud.data.getMapInfo_V2={}
 cloud.data.getCachedMapInfo={info:{[mid]:{mid,using:1}}}
 cloud.data.getMapSet_V2={subsets:[['1',name,0,'',0,12674,27654]]}
 cloud.data.getSched_V2=[]
 const list=await a({op:'cubeSchedule',do:'list'})
 assert.equal(list.status,200)
 assert.equal(list.rooms[0].name,name)
 assert.deepEqual(cloud.writes(),[])
 const log=(await a(copy)).text
 assert.doesNotMatch(log,/TestFloor987|RoomCanary|12674|27654/)
})

for(const recording of [false,true])test('bounded recording work at the status deadline, recording '+recording,async t=>{
 const w=await rig(t),a=await w.phone()
 if(recording)await a(record)
 // Model a slow but still timely status check. Charge the synthetic clock 2 ms
 // only if the summary walks an irrelevant 100,000-element array to its end.
 // Keep the four-second safety check. Never send on stale data to make this pass.
 let scans=0
 const extra=Array(100000).fill(0)
 Object.defineProperty(extra,extra.length-1,{get(){w.time+=2;scans++;return 0}})
 cloud.data.getCleanInfo_V2=()=>{w.time+=3999;return {state:'idle',extra}}
 const result=await w.start(a)
 const halt=await a(stop)
 assert.equal(halt.ack,true)
 if(scans)assert.deepEqual([result.error,w.delivered],['Command cancelled. Check robot status.',['stop']])
 assert.deepEqual([scans,result.status,w.delivered],[0,200,['start','stop']])
})

for(const action of ['Stop','Pause'])test('eight-second warning needs a real hosted sample by the ten-second poll: '+action,async t=>{
 // 8c765c0 checks the sample timestamp, not the browser clock. Use the real
 // post-command timers with a fast Cube which acknowledges but keeps cleaning.
 const w=await rig(t)
 w.moving=true
 const a=await w.phone()
 cloud.data.clean_V2=()=>({})
 const r=await a({op:'control',action})
 assert.equal(r.ack,true)
 const samples=[]
 let prev=0
 for(const ms of [850,5000,6500,8000,10000,15000,17000,20000]){
  await w.advance(ms-prev)
  prev=ms
  const frame=await a(read)
  assert.equal(frame.state.clean,'clean')
  samples.push([ms,frame.at-r.at])
 }
 assert.deepEqual(w.attempts,[action.toLowerCase()])
 t.diagnostic('elapsed and sample milliseconds '+JSON.stringify(samples))
 assert.ok(samples.some(([elapsed,at])=>elapsed<=10000&&at>=8000),'no qualifying sample at the first poll after 8 s')
})

// Follow-up for c67ab20. Run with node --test --test-name-pattern=renewal: tests/final-visit-host.cjs
test('renewal: an uncertain Start retains its 25 second guard across a successful swap',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record)
 cloud.silent.add('clean_V2')
 assert.equal((await w.start(a)).status,400)
 cloud.silent.clear()
 w.expired.add('mock-1')
 const b=await w.phone()
 await w.advance(1000)
 for(const phone of [a,b])assert.match((await w.start(phone)).error,/already sent/)
 assert.deepEqual(w.attempts,['start'])
 await w.advance(23900)
 assert.match((await w.start(b)).error,/already sent/)
 assert.equal((await a(stop)).ack,true)
 assert.deepEqual(w.attempts,['start','stop'])
 assert.deepEqual(w.delivered,['stop'])
 assert.match((await b(copy)).text,/SENT +clean_V2 .*stop/)
})

test('renewal: a second selection cannot replace an in-flight Start or issue a duplicate',async t=>{
 const w=await rig(t),a=await w.phone()
 cloud.silent.add('clean_V2')
 assert.equal((await a(stop)).status,400)
 cloud.silent.clear()
 await w.advance(800)
 let b
 const first=await w.hold('clean_V2',()=>w.start(a),async()=>{
  b=await w.phone()
  assert.equal((await b(read)).ticket,undefined)
  assert.equal((await w.start(b)).status,400)
  assert.deepEqual(w.attempts,['stop','start'])
 })
 assert.equal(first.ack,true)
 await w.advance(1000)
 assert.match((await w.start(b)).error,/already sent/)
 assert.equal((await b(stop)).ack,true)
 assert.deepEqual(w.delivered,['start','stop'])
})

for(const held of ['control','minute poll'])test('renewal: fresh login during an expired '+held+' must retain a working Stop path',async t=>{
 const w=await rig(t)
 w.moving=true
 const a=await w.phone()
 w.expired.add('mock-1')
 // Establish a real failed command while the cached status is still non-null.
 assert.equal((await a(stop)).status,400)
 let b
 const poll=held==='minute poll'
 if(poll)await w.advance(20000) // finish the five post-command readings before holding tick()
 const first=await w.hold(poll?'getBattery':'clean_V2',
  ()=>poll?w.advance(40000):a(stop),
  async()=>{b=await w.phone()})
 if(!poll)assert.equal(first.status,400)
 await w.advance(1000)
 const next=await b(stop)
 assert.deepEqual(w.attempts,poll?['stop','stop']:['stop','stop','stop'])
 // A new explicit press, after the old request has settled. Never retry automatically.
 assert.deepEqual([next.status,w.moving,w.delivered],[200,false,['stop']])
})

test('renewal: a failed status preflight on an expired connection must not discard the fresh owner',async t=>{
 const w=await rig(t),a=await w.phone()
 w.expired.add('mock-1')
 const r=await w.start(a)
 assert.equal(r.status,400)
 assert.match(r.error,/Command cancelled/)
 assert.deepEqual(w.attempts,[])
 // Simulate a job already running when a second phone signs in.
 w.moving=true
 const b=await w.phone()
 const latest=(await b(read)).state?.clean
 const result=await b(stop)
 assert.deepEqual(w.attempts,['stop'])
 assert.deepEqual([latest,result.status,w.delivered],['clean',200,['stop']])
})

test('renewal: a distinct account on this Cube cannot supply the owner connection or read the record',async t=>{
 const w=await rig(t),a=await w.phone()
 await a(record)
 w.expired.add('mock-1')
 assert.equal((await a(stop)).status,400)
 const other=await w.phone(helper)
 assert.equal((await other(copy)).status,403)
 assert.equal((await a(stop)).status,400)
 assert.equal((await other(stop)).ack,true)
 assert.equal((await a(stop)).status,400)
 const b=await w.phone()
 assert.equal((await a(stop)).ack,true)
 assert.equal((await b(copy)).on,true)
 assert.deepEqual(w.delivered,['stop','stop'])
})

for(const late of [false,true])test('handoff: fresh owner Stop after an expired Stop, Start reply '+(late?'last':'first'),async t=>{
 const w=await rig(t),a=await w.phone()
 // Hold only the answer. The simulated Cube has already received Start.
 const fetch=global.fetch,entered=Promise.withResolvers(),release=Promise.withResolvers()
 global.fetch=async(url,opts)=>{
  const q=JSON.parse(opts.body),answer=await fetch(url,opts)
  if(q.cmdName==='clean_V2'&&q.payload.body.data.act==='start'){
   entered.resolve()
   await release.promise
  }
  return answer
 }
 const first=w.start(a)
 let b
 try{
  await Promise.race([entered.promise,first.then(()=>assert.fail('Start never sent'))])
  assert.equal(w.moving,true)
  if(!late){release.resolve();assert.equal((await first).ack,true)}
  w.expired.add('mock-1')
  assert.equal((await a(stop)).status,400)
  b=await w.phone()
  assert.deepEqual(w.delivered,['start'])
 }finally{release.resolve()}
 if(late)assert.equal((await first).status,400)
 await w.advance(1000)
 if(late)assert.equal((await b(read)).late,'Start')
 const next=await b(stop)
 assert.deepEqual(w.attempts,['start','stop','stop'])
 assert.deepEqual([next.status,w.moving,w.delivered],[200,false,['start','stop']])
})

test('handoff: one owner, whole-home, fast Stop, Start, Pause, Resume, Stop and Dock',async t=>{
 const w=await rig(t),a=await w.phone()
 let motion='idle',charging=1
 cloud.data.getCleanInfo_V2=()=>({state:motion==='idle'?'idle':'clean',cleanState:{motionState:motion}})
 cloud.data.getChargeState=()=>({isCharging:charging})
 cloud.data.clean_V2=({act,content})=>{
  if(act==='start')assert.equal(content.type,'auto')
  w.delivered.push(act)
  motion=({start:'working',pause:'pause',resume:'working',stop:'idle'})[act]
  charging=0
  return {}
 }
 cloud.data.charge=({act})=>{w.delivered.push(act);motion='goCharging';return {}}
 const press=async(action,expected)=>{
  const {ticket}=await a(read)
  assert.equal((await a({op:'control',action,ticket})).ack,true,action)
  await w.advance(1000)
  const {state}=await a(read)
  assert.deepEqual([state.clean,state.dock],[expected,'not charging'],action)
 }
 await a(record)
 await press('Start','clean')
 await press('Stop','idle')
 await press('Start','clean')
 await press('Pause','paused')
 await w.advance(5000)
 await press('Resume','clean')
 await press('Stop','idle')
 await press('Dock','goCharging')
 motion='idle';charging=1
 await w.advance(6500)
 const {state}=await a(read)
 assert.deepEqual([state.clean,state.dock],['idle','charging'])
 assert.deepEqual(w.delivered,['start','stop','start','pause','resume','stop','go'])
})
